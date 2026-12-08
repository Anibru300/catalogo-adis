/*************************************************************************
 * ADIS — Backend integral (FASE 0: cimientos de arquitectura)
 *
 * Cambios de la Fase 0 respecto a la version anterior:
 *  - LockService en TODAS las operaciones criticas (folios, stock, ventas,
 *    importaciones, borrados): imposible folios duplicados o stock perdido
 *    por concurrencia.
 *  - Manejo global de errores: cualquier excepcion devuelve JSON consistente
 *    {ok:false, error:{code, message}}. Nunca HTML de Google.
 *  - Config con cache por ejecucion (una sola lectura de la hoja por
 *    request; invalidacion inmediata al escribir).
 *  - Inventario transaccional: cada movimiento registra id MOV-AAAA-NNNNN,
 *    usuario, existencia anterior/posterior y documento origen. La
 *    existencia SIEMPRE es consecuencia de movimientos trazables.
 *  - Stock negativo bloqueado (salida > existencia = error STOCK_INSUFICIENTE).
 *  - Folios imposibles de duplicar: VEN-AAAA-NNNN (ventas), MOV (movimientos),
 *    ADIS-AAAA-NNN (cotizaciones, igual que antes).
 *  - Borrado por ID estable (ya no por indice de fila) en reseñas y gastos;
 *    compatibilidad temporal con el parametro viejo `row`.
 *  - Venta multi-hoja con compensacion best-effort (Sheets no tiene ACID):
 *    si falla tras mover stock, se revierten los movimientos y se registra.
 *  - Track protegido: rate-limit por huella (120 eventos/10 min),
 *    deduplicacion (45 s) y archivo de retencion (Visitas_Archivo) en vez
 *    de borrar historial.
 *  - Login con limite de intentos (5 / 10 min) y cierre de sesion real
 *    (tipo 'logout' revoca el token).
 *  - El usuario admin ya NO se escribe en el Log (trazabilidad sin exponer
 *    credenciales).
 *  - HOJAS_BORRABLES ya no incluye Ventas ni Movimientos (historico
 *    financiero/inventario protegido).
 *
 * INSTRUCCIONES (resumen; guia completa en admin/GUIA_CONFIGURACION.md):
 *  1. Extensiones > Apps Script, borra el contenido y pega TODO este archivo.
 *  2. Credenciales: configura las Script Properties ADMIN_USUARIO y ADMIN_CLAVE
 *     (Proyecto > Configuracion > Propiedades del script; guia paso a paso en
 *     00_CORE/backend/GUIA_DESPLIEGUE.md). OBLIGATORIO: sin ellas el login
 *     queda deshabilitado (fail-closed, 2026-11-30: el repo es publico y la
 *     clave vieja estuvo expuesta; ya no hay clave por defecto en el codigo).
 *  3. Despliega: Implementar > Administrar implementaciones > (✏️) > Nueva
 *     VERSION > Implementar. ASI LA URL NO CAMBIA. Si creas "nueva
 *     implementacion", la URL cambia y hay que replicarla en 4 archivos.
 *************************************************************************/

// ======= CREDENCIALES DEL ADMINISTRADOR =======
// UNICA fuente: Script Properties del proyecto (ADMIN_USUARIO / ADMIN_CLAVE).
// 2026-11-30 (rotacion): se elimino la clave por defecto del codigo — el repo
// es publico y la clave anterior estuvo expuesta. FAIL-CLOSED: si la property
// ADMIN_CLAVE no existe, el login se rechaza siempre (ver handler 'login').
// Configurar/rotar: Proyecto > Configuracion > Propiedades del script
// (guia en 00_CORE/backend/GUIA_DESPLIEGUE.md). El cambio de property toma
// efecto inmediato, SIN redeploy (se lee en cada ejecucion).
var ADMIN_USUARIO = PropertiesService.getScriptProperties().getProperty('ADMIN_USUARIO') || 'Adis';
var ADMIN_CLAVE   = PropertiesService.getScriptProperties().getProperty('ADMIN_CLAVE')   || '';
// ================================================================================

var SHEET_LEADS    = 'Leads';
var SHEET_QUOTES   = 'Cotizaciones';
var SHEET_REVIEWS  = 'Reseñas';
var SHEET_PRODUCTS = 'Productos';
var SHEET_WAREHOUSES = 'Almacenes';
var SHEET_STOCK    = 'Stock';
var SHEET_MOVES    = 'Movimientos';
var SHEET_SALES    = 'Ventas';
var SHEET_EXPENSES = 'Gastos';
var SHEET_CONFIG   = 'Config';
var SHEET_LOG      = 'Log';
var SHEET_VISITS   = 'Visitas';
var SHEET_VISITS_ARCHIVE = 'Visitas_Archivo';
var SHEET_PROVIDERS  = 'Proveedores';
var SHEET_CLIENTS    = 'Clientes';
var SHEET_PROJECTS   = 'Proyectos';
var SHEET_COBROS     = 'Cobros';
var SHEET_PAGOS      = 'Pagos';
var SHEET_PROY_MOVS  = 'Proyectos_Movs';
var SHEET_PO         = 'OrdenesCompra';
var SHEET_RECEP      = 'Recepciones';
var SHEET_GASTOS_FIJOS = 'GastosFijos';
var VISITS_MAX_FILAS = 5000;   // activas; el excedente se ARCHIVA (no se borra)
var TOKEN_MINUTOS  = 8 * 60;

// Limpieza administrativa permitida. Ventas/Movimientos/Gastos/Stock NO se pueden
// borrar: son historico financiero e inventario (usar cancelaciones logicas y
// movimientos, no deleciones). FASE 0 (2026-11-06): Gastos y Stock salen de la
// lista tras proteccion de registros financieros.
var HOJAS_BORRABLES = [SHEET_LEADS, SHEET_QUOTES, SHEET_REVIEWS, SHEET_VISITS];

var MONEDAS = ['MXN', 'USD'];
var TIPOS_MOVIMIENTO = ['entrada', 'salida', 'ajuste'];
// FASE 1 (2026-11-06): naturaleza financiera del gasto. La categoria sigue siendo
// descriptiva; la naturaleza determina el tratamiento contable. 'por_clasificar'
// es el valor seguro por defecto: nunca se asume una clasificacion que pueda
// distorsionar los resultados cuando falta informacion.
var NATURALEZAS_GASTO = ['operativo', 'costo_directo', 'inventario', 'inversion', 'retiro', 'por_clasificar'];
// Vocabulario ampliado del tipo de ingreso (hoja Cobros, col 14). Solo 'venta'
// entra a ventas del P&L; 'otro'/'reembolso' van a otros resultados; los demas
// son financiamiento (entran al flujo de efectivo, NO al estado de resultados).
var TIPOS_INGRESO = ['venta', 'otro', 'reembolso', 'aportacion', 'prestamo', 'anticipo'];

/* ----- Esquemas (columnas NUEVAS siempre se agregan al final; nunca se
   renombran ni reordenan las existentes para no romper datos vivos) ----- */
var ENC_COTIZ = ['fecha', 'cliente', 'telefono', 'ciudad', 'items', 'total', 'notas',
  'folio', 'proyecto', 'ubicacion', 'moneda', 'subtotal', 'iva', 'estado', 'datos', 'id', 'usuario', 'cliente_id'];
var ENC_PROD = ['id', 'codigo', 'nombre', 'descripcion', 'categoria', 'subcategoria', 'proveedor',
  'costo', 'precio', 'unidad', 'stock_minimo', 'moneda', 'foto', 'estado', 'notas', 'fecha_actualizacion',
  'foto_2', 'foto_3', 'foto_4'];
var ENC_MOV = ['fecha', 'tipo', 'producto_id', 'producto', 'almacen_id', 'almacen', 'cantidad',
  'costo_unit', 'moneda', 'referencia', 'notas',
  'id', 'usuario', 'existencia_anterior', 'existencia_posterior', 'documento_tipo', 'documento_id',
  'proveedor', 'lote'];
var ENC_VENTAS = ['fecha', 'cliente', 'almacen', 'items', 'total', 'moneda', 'tipo_cambio',
  'total_base', 'costo_total_base', 'utilidad_base', 'notas', 'id', 'folio', 'usuario',
  'cliente_id', 'proyecto_id', 'estado_pago', 'almacen_id', 'items_json'];
var ENC_GASTOS = ['fecha', 'categoria', 'descripcion', 'monto', 'moneda', 'tipo_cambio', 'monto_base',
  'id', 'usuario', 'folio', 'estado', 'pagado', 'naturaleza', // col 13 FASE 1: ver NATURALEZAS_GASTO
  'entrada_inventario', 'items_json']; // cols 14-15 ETAPA 2: marca SI + JSON de partidas aplicadas
var ENC_PAGOS = ['id', 'folio', 'gasto_id', 'gasto_folio', 'categoria', 'fecha', 'monto', 'moneda',
  'monto_base', 'metodo', 'notas', 'usuario'];
var ENC_PROY_MOVS = ['id', 'proyecto_id', 'tipo', 'monto', 'moneda', 'tipo_cambio', 'monto_base',
  'fecha', 'descripcion', 'usuario'];
var ENC_RESENAS = ['fecha', 'nombre', 'estrellas', 'texto', 'activa', 'id', 'usuario'];
var ENC_PROV = ['id', 'nombre', 'contacto', 'telefono', 'email', 'direccion', 'notas', 'activo', 'fecha'];
var ENC_CLIENTES = ['id', 'nombre', 'telefono', 'email', 'ciudad', 'direccion', 'notas', 'origen', 'fecha', 'activo'];
var ENC_PROY = ['id', 'folio', 'nombre', 'cliente_id', 'cliente', 'cotizacion_id', 'cotizacion_folio',
  'ubicacion', 'fecha_inicio', 'fecha_fin', 'presupuesto', 'moneda', 'estado', 'notas', 'usuario', 'fecha_actualizacion'];
var ENC_COBROS = ['id', 'folio', 'venta_id', 'venta_folio', 'cliente', 'proyecto_id', 'fecha', 'monto',
  'moneda', 'monto_base', 'metodo', 'notas', 'usuario', 'tipo', 'categoria']; // col 15 ETAPA 1: categoria del ingreso; tipo: ver TIPOS_INGRESO
var ENC_OC = ['id', 'folio', 'proveedor_id', 'proveedor', 'fecha', 'fecha_esperada', 'almacen_id', 'almacen',
  'moneda', 'subtotal', 'iva', 'descuento', 'total', 'estado', 'notas', 'usuario', 'fecha_actualizacion', 'partidas'];
var ENC_RECEP = ['id', 'oc_id', 'oc_folio', 'fecha', 'items', 'usuario'];
var ENC_VISITS = ['fecha', 'hora', 'pagina', 'seccion', 'origen', 'referrer', 'idioma',
  'dispositivo', 'navegador', 'ancho', 'ua'];
// Gastos fijos (programados): se repiten semanal/quincenal/mensual/anual y el
// panel alerta cuando están por vencer. Generar uno crea un gasto GAS- normal.
var ENC_GASTOS_FIJOS = ['id', 'concepto', 'categoria', 'monto', 'moneda', 'frecuencia',
  'proxima_fecha', 'notas', 'estado', 'gasto_folio_ultimo', 'creado'];

/* ============================ UTILIDADES ============================ */

function json(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

// Error de negocio: se convierte en {ok:false, error:{code, message}}.
// Todo error LANZADO dentro de handlers debe ser AdisError o sera ERROR_INTERNO.
function AdisError(code, message) {
  var e = new Error(message);
  e.adis = true;
  e.code = code;
  return e;
}
function err_(code, message) { return { ok: false, error: { code: code, message: message } }; }

// Todo endpoint pasa por aqui: errores SIEMPRE como JSON consistente,
// nunca stack traces ni HTML de Google al frontend.
function conErrores(fn) {
  try { return fn(); }
  catch (err) {
    try { log_('error_interno', String((err && err.message) || err).slice(0, 300)); } catch (e) {}
    if (err && err.adis) return json(err_(err.code, err.message));
    return json(err_('ERROR_INTERNO', 'Error interno del servidor. Intenta de nuevo.'));
  }
}

// Lock para operaciones criticas. El lock cubre la operacion completa
// (validar + escribir) para que dos ejecuciones concurrentes no interfieran.
function conLock(fn) {
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try { return fn(); }
  finally { lock.releaseLock(); }
}

function ss() { return SpreadsheetApp.getActiveSpreadsheet(); }

// Obtiene la hoja y garantiza el esquema: si falta, crea; si existen
// columnas nuevas al final, las agrega (migracion aditiva, sin tocar las
// existentes). Corrige el bug de la extension condicional de Cotizaciones.
function hoja(nombre, encabezados) {
  var libro = ss();
  var h = libro.getSheetByName(nombre);
  if (!h) {
    h = libro.insertSheet(nombre);
    h.appendRow(encabezados);
    h.setFrozenRows(1);
    return h;
  }
  var ultima = h.getLastColumn();
  var fila1 = ultima ? h.getRange(1, 1, 1, ultima).getValues()[0] : [];
  for (var i = 0; i < encabezados.length; i++) {
    var actual = i < fila1.length ? String(fila1[i]) : '';
    if (actual === '') h.getRange(1, i + 1).setValue(encabezados[i]);
    else if (actual !== encabezados[i]) {
      // Esquema divergente en posicion existente: NO se sobreescribe (protege datos).
      // Se registra en Log para revision manual.
      try { log_('esquema_divergente', nombre + ' col ' + (i + 1) + ': "' + actual + '" vs "' + encabezados[i] + '"'); } catch (e) {}
    }
  }
  return h;
}

function ahora_() {
  return Utilities.formatDate(new Date(), 'America/Hermosillo', 'yyyy-MM-dd HH:mm');
}
function hoy_() {
  return Utilities.formatDate(new Date(), 'America/Hermosillo', 'yyyy-MM-dd');
}
// Fecha YYYY-MM-DD valida o null (nunca aceptar formatos sueltos del cliente:
// rompian los filtros por rango del estado de resultados).
function validarFecha(f) {
  f = String(f || '').trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(f) ? f : null;
}
// Normaliza un valor de celda que puede venir como Date (Sheets convierte las
// fechas al guardarlas) o como texto, a 'yyyy-MM-dd'. Vacio si no es fecha util.
// Usa la zona horaria DE LA HOJA (no asumir Hermosillo: la hoja del dueño
// tiene otra tz y formatear con la incorrecta mueve las fechas un dia).
function fechaISO_(v) {
  if (!v) return '';
  if (Object.prototype.toString.call(v) === '[object Date]') {
    if (isNaN(v.getTime())) return '';
    return Utilities.formatDate(v, ss().getSpreadsheetTimeZone(), 'yyyy-MM-dd');
  }
  var s = String(v).trim();
  return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : '';
}
function validarMoneda(m) {
  m = String(m || '').trim().toUpperCase();
  if (!m) return cfg('moneda_base', 'MXN');
  if (MONEDAS.indexOf(m) === -1) throw AdisError('VALIDACION', 'Moneda no soportada: ' + m + ' (' + MONEDAS.join('/') + ').');
  return m;
}
// FASE 1: valida la naturaleza financiera de un gasto/ingreso. Valor seguro por
// defecto 'por_clasificar' (nunca se asume clasificacion que distorsione).
function validarNaturaleza(n) {
  n = String(n || '').trim();
  return NATURALEZAS_GASTO.indexOf(n) !== -1 ? n : 'por_clasificar';
}
// FASE 1: normaliza el campo naturaleza de una fila de Gastos ya leida.
function naturalezaDe(g) {
  return validarNaturaleza(g && g.naturaleza);
}
// FASE 1: vocabulario del tipo de ingreso; default 'venta' (retrocompatible).
function validarTipoIngreso(t) {
  t = String(t || '').trim();
  return TIPOS_INGRESO.indexOf(t) !== -1 ? t : 'venta';
}
function padN(n, d) { var s = String(n); while (s.length < d) s = '0' + s; return s; }

function filasComoObjetos(nombre) {
  var h = ss().getSheetByName(nombre);
  if (!h) return [];
  var valores = h.getDataRange().getValues();
  if (valores.length < 2) return [];
  var encabezados = valores[0].map(function (e) { return String(e); });
  // Las fechas Date de Sheets se almacenan como medianoche en la zona horaria
  // DEL SPREADSHEET; leerlas con otra zona (p.ej. Hermosillo fija) las
  // desplazaba al dia anterior y rompia los filtros por rango (meses sin el
  // dia 01 en P&L, flujo_caja y alertas). Formatear siempre en la TZ de la hoja.
  var tzHoja = ss().getSpreadsheetTimeZone();
  var filas = [];
  for (var i = 1; i < valores.length; i++) {
    var obj = {};
    for (var c = 0; c < encabezados.length; c++) {
      var v = valores[i][c];
      if (v instanceof Date) v = Utilities.formatDate(v, tzHoja, 'yyyy-MM-dd HH:mm');
      obj[encabezados[c]] = v;
    }
    filas.push(obj);
  }
  return filas;
}

function nuevoId() { return Utilities.getUuid().slice(0, 8); }

function digestHex(str) {
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, String(str), Utilities.Charset.UTF_8);
  return bytes.map(function (b) {
    var v = (b < 0 ? b + 256 : b).toString(16);
    return v.length === 1 ? '0' + v : v;
  }).join('');
}

/* --- Clasificadores para el tracker de visitas (pestaña Flujo) --- */
var USUARIO_ACTUAL = 'sistema';
function log_(accion, detalle) {
  try {
    hoja(SHEET_LOG, ['fecha', 'usuario', 'accion', 'detalle'])
      .appendRow([ahora_(), USUARIO_ACTUAL, accion, String(detalle || '').slice(0, 500)]);
  } catch (err) {}
}

function esTokenValido(token) {
  if (!token) return false;
  return CacheService.getScriptCache().get('adis_token_' + token) === '1';
}
function crearToken() {
  var token = Utilities.getUuid();
  CacheService.getScriptCache().put('adis_token_' + token, '1', TOKEN_MINUTOS * 60);
  return token;
}
function revocarToken(token) {
  if (token) CacheService.getScriptCache().remove('adis_token_' + token);
}
function exigirToken(data) {
  if (!esTokenValido(data && data.token)) {
    throw AdisError('TOKEN_INVALIDO', 'Sesión no válida o expirada. Vuelve a entrar.');
  }
  USUARIO_ACTUAL = ADMIN_USUARIO;
}

/* ---------- Config con cache por ejecucion ----------
   Una sola lectura de la hoja por request. Invalidacion: inmediata al
   escribir con cfgSet (actualiza cache + hoja). Entre requests siempre se
   relee: no hay configuracion obsoleta mas alla de la vida de un request. */
var CONFIG_MEMO = null;
function cfgMemo() {
  if (!CONFIG_MEMO) {
    CONFIG_MEMO = {};
    filasComoObjetos(SHEET_CONFIG).forEach(function (f) { CONFIG_MEMO[String(f.clave)] = String(f.valor); });
  }
  return CONFIG_MEMO;
}
function cfg(clave, defecto) {
  var m = cfgMemo();
  return m[clave] !== undefined ? m[clave] : defecto;
}
// Precondicion: llamar dentro de conLock (el handler publico 'config' lo hace).
function cfgSet(clave, valor) {
  var h = hoja(SHEET_CONFIG, ['clave', 'valor']);
  var datos = h.getDataRange().getValues();
  for (var i = 1; i < datos.length; i++) {
    if (String(datos[i][0]) === clave) {
      h.getRange(i + 1, 2).setValue(valor);
      cfgMemo()[clave] = String(valor);
      return;
    }
  }
  h.appendRow([clave, valor]);
  cfgMemo()[clave] = String(valor);
}

/* ---------- Folios consecutivos (imposibles de duplicar) ----------
   Precondicion: llamar DENTRO de conLock. Reserva el numero incrementando
   el contador ANTES de usarlo: si la escritura posterior falla queda un
   hueco en la numeracion (aceptable) pero JAMAS un duplicado. */
function siguienteFolio(prefijo, claveCfg, digitos) {
  var n = Math.round(Number(cfg(claveCfg, '1'))) || 1;
  if (n < 1) n = 1;
  cfgSet(claveCfg, String(n + 1));
  return prefijo + '-' + Utilities.formatDate(new Date(), 'America/Hermosillo', 'yyyy') + '-' + padN(n, digitos);
}

// Convierte un monto a la moneda base. tc = unidades de moneda base por 1 USD
function aBase(monto, moneda, tc) {
  monto = Number(monto) || 0;
  moneda = moneda || cfg('moneda_base', 'MXN');
  var base = cfg('moneda_base', 'MXN');
  tc = Number(tc) || Number(cfg('tipo_cambio', '18.5')) || 1;
  if (moneda === base) return monto;
  if (moneda === 'USD' && base === 'MXN') return monto * tc;
  if (moneda === 'MXN' && base === 'USD') return monto / tc;
  return monto;
}

/* ---------- Stock: snapshot por ejecucion ----------
   Una sola lectura de la hoja Stock por request; los movimientos sucesivos
   (p.ej. una venta de 10 items) se calculan sobre el snapshot y persiste
   cada escritura. Esto elimina el N+1 de lecturas y garantiza que dentro
   de una misma operacion cada movimiento vea el anterior. */
var STOCK_SNAP = null;
function snapStock() {
  if (!STOCK_SNAP) {
    STOCK_SNAP = { map: {}, filas: {} };
    filasComoObjetos(SHEET_STOCK).forEach(function (s, i) {
      var k = String(s.producto_id) + '|' + String(s.almacen_id);
      STOCK_SNAP.map[k] = Number(s.cantidad) || 0;
      STOCK_SNAP.filas[k] = i + 2;
    });
  }
  return STOCK_SNAP;
}
function stockSnapDe(productoId, almacenId) {
  var k = String(productoId) + '|' + String(almacenId);
  var s = snapStock();
  return { cantidad: s.map[k] || 0, fila: s.filas[k] || null };
}
function ponerStockSnap(productoId, almacenId, cantidad) {
  var k = String(productoId) + '|' + String(almacenId);
  var s = snapStock();
  s.map[k] = cantidad;
  var h = hoja(SHEET_STOCK, ['producto_id', 'almacen_id', 'cantidad']);
  if (s.filas[k]) h.getRange(s.filas[k], 3).setValue(cantidad);
  else { h.appendRow([productoId, almacenId, cantidad]); s.filas[k] = h.getLastRow(); }
}

/* ---------- Movimiento de inventario trazable (REGLA CENTRAL DEL SISTEMA) ----------
   La existencia SOLO cambia mediante esta funcion. Registra:
   id MOV-AAAA-NNNNN, usuario, tipo, existencia anterior/posterior y
   documento origen (doc_tipo/doc_id). Stock negativo = excepcion.
   Precondicion: llamar dentro de conLock. */
function aplicarMovimiento(m) {
  var anterior = stockSnapDe(m.producto_id, m.almacen_id).cantidad;
  var posterior;
  if (m.tipo === 'entrada') {
    posterior = anterior + m.cantidad;
  } else if (m.tipo === 'salida') {
    posterior = anterior - m.cantidad;
    if (posterior < 0) {
      throw AdisError('STOCK_INSUFICIENTE',
        'Existencia insuficiente de "' + (m.producto || m.producto_id) + '": hay ' + anterior +
        ', se piden ' + m.cantidad + '.');
    }
  } else if (m.tipo === 'ajuste') {
    if (m.cantidad < 0) throw AdisError('VALIDACION', 'El ajuste no puede fijar una cantidad negativa.');
    posterior = m.cantidad;
  } else {
    throw AdisError('TIPO_MOVIMIENTO_INVALIDO', 'Tipo de movimiento no permitido: ' + m.tipo);
  }
  ponerStockSnap(m.producto_id, m.almacen_id, posterior);
  var movId = siguienteFolio('MOV', 'folio_movimiento', 5);
  hoja(SHEET_MOVES, ENC_MOV).appendRow([
    m.fecha || ahora_(), m.tipo, m.producto_id, m.producto || '', m.almacen_id, m.almacen || '',
    m.cantidad, m.costo_unit || '', m.moneda || cfg('moneda_base', 'MXN'), m.referencia || '', m.notas || '',
    movId, USUARIO_ACTUAL, anterior, posterior, m.doc_tipo || 'AJUSTE', m.doc_id || '', m.proveedor || '',
    m.lote || ''
  ]);
  return posterior;
}

/* Productos activos cuyo stock TOTAL quedo en o bajo su minimo.
   Se consulta despues de movimientos y ventas: el panel muestra el aviso
   y, si existe la Script Property ALERTAS_EMAIL, se manda correo al dueño. */
function alertasStockBajo() {
  var prods = filasComoObjetos(SHEET_PRODUCTS);
  var stockR = filasComoObjetos(SHEET_STOCK);
  var alertas = [];
  prods.forEach(function (p) {
    if (String(p.estado) === 'inactivo') return;
    var min = Number(p.stock_minimo) || 0;
    if (min <= 0) return;
    var total = stockR.filter(function (s) { return String(s.producto_id) === String(p.id); })
      .reduce(function (sum, s) { return sum + (Number(s.cantidad) || 0); }, 0);
    if (total <= min) alertas.push({ codigo: p.codigo || '', producto: p.nombre || '', stock: total, minimo: min });
  });
  return alertas;
}
function notificarAlertasStock(contexto, alertas) {
  if (!alertas || !alertas.length) return;
  try {
    var dest = PropertiesService.getScriptProperties().getProperty('ALERTAS_EMAIL');
    if (!dest) {
      log_('alertas_stock_sin_email', alertas.length + ' alerta(s) tras ' + contexto +
        '. Define la propiedad ALERTAS_EMAIL para recibir correo.');
      return;
    }
    var cuerpo = 'Quedaron en o bajo su mínimo tras: ' + contexto + '\n\n' +
      alertas.map(function (a) { return '• ' + a.codigo + ' ' + a.producto + ': ' + a.stock + ' (mínimo ' + a.minimo + ')'; }).join('\n') +
      '\n\n— Panel ADIS';
    MailApp.sendEmail(dest, 'Stock bajo: ' + alertas.length + ' producto(s) — ADIS', cuerpo);
    log_('alertas_stock_enviadas', alertas.length + ' a ' + dest + ' (' + contexto + ')');
  } catch (eA) { log_('alertas_stock_error', String(eA)); }
}

// Localiza la fila de un registro por su ID estable (columna 'id').
// Devuelve el numero de fila de la hoja o null. Nunca confia en indices del cliente.
function filaPorId(nombreHoja, id) {
  if (!id) return null;
  var h = ss().getSheetByName(nombreHoja);
  if (!h) return null;
  var valores = h.getDataRange().getValues();
  if (valores.length < 2) return null;
  var enc = valores[0].map(String);
  var colId = enc.indexOf('id');
  if (colId === -1) return null;
  for (var i = 1; i < valores.length; i++) {
    if (String(valores[i][colId]) === String(id)) return i + 1;
  }
  return null;
}

/* ---------- Finanzas: catalogo de categorias + estado de resultados ----------
   Catalogo configurable en hoja Config (separado por comas). Los defaults
   reproducen la lista historica del panel. */
var CATEGORIAS_GASTOS_DEFAULT = 'Compra de mercancía,Materiales para obra,Gasolina y combustible,Viáticos,Alimentos de trabajo,Nómina,Renta,Servicios,Paquetería,Papelería,Mantenimiento,Contabilidad,Publicidad y marketing,Plataformas y software,Equipo y maquinaria,Muestrarios,Gastos personales,Gastos médicos personales,Retiros del propietario,Otros';
var CATEGORIAS_INGRESOS_DEFAULT = 'Venta de mercancía,Servicios de instalación,Anticipo de cliente,Cobro de proyecto,Otros ingresos operativos,Aportación del propietario,Otros';
// FASE 1: lee la hoja Gastos GARANTIZANDO el esquema (crea la columna
// 'naturaleza' al final si aun no existe). Sin esto, un GET puro leeria sin el
// encabezado y una clasificacion temprana quedaria en una columna ciega.
function gastos_() {
  hoja(SHEET_EXPENSES, ENC_GASTOS);
  return filasComoObjetos(SHEET_EXPENSES);
}
// ETAPA 1 (2026-11-06): igual para Cobros (columna 'categoria', col 15).
function cobros_() {
  hoja(SHEET_COBROS, ENC_COBROS);
  return filasComoObjetos(SHEET_COBROS);
}
function listaCfg_(clave, defecto) {
  return String(cfg(clave, defecto)).split(',').map(function (s) { return s.trim(); })
    .filter(function (s) { return !!s; });
}
// FASE 1: lee el mapeo categoria -> naturaleza (claves 'nat_<categoria>' en Config).
function mapaNaturalezas_() {
  var mapa = {};
  filasComoObjetos(SHEET_CONFIG).forEach(function (f) {
    var k = String(f.clave || '');
    if (k.indexOf('nat_') === 0 && String(f.valor || '')) mapa[k.slice(4)] = validarNaturaleza(f.valor);
  });
  return mapa;
}
function normalizarCategoria_(nombre) {
  var n = String(nombre || '').trim().replace(/\s+/g, ' ');
  if (!n) return '';
  return n.charAt(0).toUpperCase() + n.slice(1);
}

/* Estado de resultados de UN mes (mes = 'YYYY-MM' o vacio = todos).
   Ventas (no canceladas) = ingresos contables; Gastos (no cancelados) =
   egresos. Sin filtro de proyecto, los cobros SIN venta_id son "otros
   ingresos" (reembolsos, venta de activos) y se suman a ingresos SIN doble
   conteo: los cobros ligados a ventas ya estan contados via hoja Ventas.
   Reutilizado por GET estado_resultados y GET finanzas_mensual. */
function calcularEstadoResultados(mes, proyFiltro) {
  var desde = mes ? mes + '-01' : null;
  var hasta = null;
  if (mes && /^\d{4}-\d{2}$/.test(mes)) {
    var partes = mes.split('-');
    // FASE 0 (2026-11-06): calcular el ultimo dia al MEDIODIA para que ningun
    // desfase de zona horaria (script vs hoja vs Hermosillo) lo mueva de dia:
    // el bug hacia que los filtros mensuales pierdan el ultimo dia del mes.
    var fin = new Date(Number(partes[0]), Number(partes[1]), 0, 12, 0, 0);
    hasta = Utilities.formatDate(fin, 'America/Hermosillo', 'yyyy-MM-dd');
  }
  var enRango = function (fecha) {
    if (!desde || !hasta) return true;
    var f = fechaISO_(fecha) || String(fecha).slice(0, 10); // FASE 0: normalizar
    return f >= desde && f <= hasta;
  };
  var ventas = filasComoObjetos(SHEET_SALES).filter(function (v) {
    if (String(v.estado_pago) === 'CANCELADA') return false; // FASE 6: las anuladas no son ingreso
    if (proyFiltro && String(v.proyecto_id) !== proyFiltro) return false;
    return enRango(v.fecha);
  });
  var gastos;
  if (proyFiltro) { // FASE 6: en vista por proyecto, los gastos son los movimientos tipo 'gasto' del proyecto
    gastos = filasComoObjetos('Proyectos_Movs').filter(function (m) {
      return String(m.proyecto_id) === proyFiltro && String(m.tipo) === 'gasto' && enRango(m.fecha);
    }).map(function (m) {
      return { categoria: String(m.descripcion || 'Gasto de proyecto').slice(0, 40), monto_base: Number(m.monto_base) || 0, estado: 'ACTIVA' };
    });
  } else {
    gastos = gastos_().filter(function (g) {
      return enRango(g.fecha) && String(g.estado) !== 'CANCELADA';
    });
  }
  var ingresosExtra = 0, numIngresosExtra = 0, ventasExtra = 0, numVentasExtra = 0;
  var otrosResultados = 0, numOtrosResultados = 0; // FASE 1: reembolsos/otros ingresos
  var financiamientoIn = 0; // FASE 1: aportaciones/prestamos/anticipos (NO son ingreso del P&L)
  if (!proyFiltro) { // cobros sin venta: tipo 'venta' suman a ventas; 'otro'/'reembolso'
    // a otros resultados; 'aportacion'/'prestamo'/'anticipo' son financiamiento
    // (entran al flujo de efectivo, nunca al estado de resultados).
    cobros_().forEach(function (c) {
      if (String(c.venta_id || '') !== '') return;
      if (!enRango(c.fecha)) return;
      var t = validarTipoIngreso(c.tipo);
      var m = Number(c.monto_base) || 0;
      if (t === 'otro' || t === 'reembolso') { otrosResultados += m; numOtrosResultados++; }
      else if (t === 'aportacion' || t === 'prestamo' || t === 'anticipo') { financiamientoIn += m; }
      else { ventasExtra += m; numVentasExtra++; }
    });
  }
  var ingresos = otrosResultados + ventasExtra, costos = 0;
  ventas.forEach(function (v) { ingresos += Number(v.total_base) || 0; costos += Number(v.costo_total_base) || 0; });
  // FASE 1: la naturaleza financiera manda el tratamiento contable. Retiros del
  // propietario, compras de inventario e inversiones NO son gasto del periodo;
  // se reportan aparte. 'por_clasificar' nunca se asume como operativo.
  var porCategoria = {};
  var totalGastos = 0, totalRetiros = 0, totalInventario = 0, totalInversion = 0, totalSinClasificar = 0;
  gastos.forEach(function (g) {
    var m = Number(g.monto_base) || 0;
    if (!proyFiltro) {
      var nat = naturalezaDe(g);
      if (nat === 'retiro') { totalRetiros += m; return; }
      if (nat === 'inventario') { totalInventario += m; return; }
      if (nat === 'inversion') { totalInversion += m; return; }
      if (nat === 'por_clasificar') { totalSinClasificar += m; return; }
    }
    totalGastos += m;
    var cat = g.categoria || 'Otro';
    porCategoria[cat] = (porCategoria[cat] || 0) + m;
  });
  var utilBruta = ingresos - costos;
  var utilOperativa = utilBruta - totalGastos;
  var utilNeta = utilOperativa + otrosResultados; // impuestos: 0 por ahora (campo explicito)
  var advertencia = '';
  if (ventasExtra > 0) advertencia = 'Utilidad bruta provisional: ' + numVentasExtra +
    ' ingreso(s) tipo "venta" sin costo de venta capturado.';
  else if (totalSinClasificar > 0) advertencia = totalSinClasificar.toFixed(2) + ' ' +
    cfg('moneda_base', 'MXN') + ' de gastos sin clasificar (naturaleza "por_clasificar"). El resultado puede variar al clasificarlos.';
  return { ok: true, mes: mes || 'Todos', moneda_base: cfg('moneda_base', 'MXN'),
    proyecto_id: proyFiltro || '',
    ingresos: ingresos, ventas_extra: ventasExtra, num_ventas_extra: numVentasExtra,
    ingresos_extra: otrosResultados, num_ingresos_extra: numOtrosResultados,
    otros_resultados: otrosResultados, num_otros_resultados: numOtrosResultados,
    financiamiento_entrante: financiamientoIn,
    costos: costos, utilidad_bruta: utilBruta,
    gastos: porCategoria, total_gastos: totalGastos,
    retiros: totalRetiros, inventario: totalInventario, inversiones: totalInversion,
    sin_clasificar: totalSinClasificar,
    utilidad_operativa: utilOperativa,
    utilidad_neta: utilNeta, impuestos: 0,
    num_ventas: ventas.length + numVentasExtra,
    margen_bruto: ingresos ? (utilBruta / ingresos * 100) : 0,
    margen_neto: ingresos ? (utilNeta / ingresos * 100) : 0,
    margen_operativo: ingresos ? (utilOperativa / ingresos * 100) : 0,
    // ETAPA 1: sin costos de venta completos este NO es un estado de resultados
    // confiable: el resultado es provisional y jamas debe presentarse como
    // utilidad neta. Los reportes de dinero real viven en 'control_ie'.
    provisional: true,
    resultado_provisional: utilNeta,
    motivo_provisional: 'Etapa 1: costos de venta no capturados. Este resultado es provisional y NO es utilidad neta.',
    advertencia: advertencia };
}

/* ============================ GET (lectura) ============================ */

function doGet(e) {
  return conErrores(function () { return doGetInterno(e); });
}

function doGetInterno(e) {
  var action = (e && e.parameter && e.parameter.action) || '';
  var token = e && e.parameter && e.parameter.token;

  if (action === 'reviews') { // publico: solo lo que se publica en el sitio
    var resenias = filasComoObjetos(SHEET_REVIEWS)
      .filter(function (r) { return String(r.activa).toLowerCase() !== 'no'; })
      .map(function (r) { return { nombre: r.nombre, estrellas: r.estrellas, texto: r.texto, fecha: r.fecha }; });
    return json({ ok: true, reviews: resenias });
  }

  exigirToken({ token: token });

  if (action === 'visitas') {
    var hV = ss().getSheetByName(SHEET_VISITS);
    if (!hV) return json({ ok: true, visitas: [] });
    return json({ ok: true, visitas: filasComoObjetos(SHEET_VISITS) });
  }

  if (action === 'me') return json({ ok: true, usuario: ADMIN_USUARIO });
  if (action === 'leads') return json({ ok: true, leads: filasComoObjetos(SHEET_LEADS) });
  if (action === 'quotes') return json({ ok: true, quotes: filasComoObjetos(SHEET_QUOTES) });
  if (action === 'reviews_admin') return json({ ok: true, reviews: filasComoObjetos(SHEET_REVIEWS) });

  if (action === 'config') {
    return json({
      ok: true,
      moneda_base: cfg('moneda_base', 'MXN'),
      tipo_cambio: cfg('tipo_cambio', '18.5'),
      alertas_email: PropertiesService.getScriptProperties().getProperty('ALERTAS_EMAIL') || '',
      categorias_gastos: listaCfg_('categorias_gastos', CATEGORIAS_GASTOS_DEFAULT),
      categorias_ingresos: listaCfg_('categorias_ingresos', CATEGORIAS_INGRESOS_DEFAULT),
      mapa_naturalezas: mapaNaturalezas_() // FASE 1: sugerencia categoria -> naturaleza
    });
  }
  if (action === 'productos') {
    return json({ ok: true, productos: filasComoObjetos(SHEET_PRODUCTS) }); // activos e inactivos
  }
  if (action === 'almacenes') {
    return json({ ok: true, almacenes: filasComoObjetos(SHEET_WAREHOUSES).filter(function (a) { return String(a.activo) !== 'no'; }) });
  }
  if (action === 'stock') {
    var productos = filasComoObjetos(SHEET_PRODUCTS);
    var almacenes = filasComoObjetos(SHEET_WAREHOUSES);
    var mapaP = {}, mapaA = {};
    productos.forEach(function (p) { mapaP[String(p.id)] = p.nombre || ''; });
    almacenes.forEach(function (a) { mapaA[String(a.id)] = a.nombre || ''; });
    var detalle = filasComoObjetos(SHEET_STOCK).map(function (s) {
      return { producto_id: s.producto_id, producto: mapaP[String(s.producto_id)] || '',
        almacen_id: s.almacen_id, almacen: mapaA[String(s.almacen_id)] || '',
        cantidad: Number(s.cantidad) || 0 };
    });
    return json({ ok: true, stock: detalle });
  }
  if (action === 'movimientos') {
    // Filtros opcionales: producto_id, desde/hasta (AAAA-MM-DD), tipo, almacen_id.
    // Con cualquier filtro devuelve hasta 500; sin filtros, ultimos 100 como antes.
    var filtroPid = e.parameter.producto_id;
    var fDesde = validarFecha(e.parameter.desde);
    var fHasta = validarFecha(e.parameter.hasta);
    var fTipo = String(e.parameter.tipo || '').trim().toLowerCase();
    var fAlm = e.parameter.almacen_id;
    var hayFiltro = !!(filtroPid || fDesde || fHasta || fTipo || fAlm);
    var movsFil = filasComoObjetos(SHEET_MOVES).filter(function (m) {
      if (filtroPid && String(m.producto_id) !== String(filtroPid)) return false;
      if (fTipo && String(m.tipo).toLowerCase() !== fTipo) return false;
      if (fAlm && String(m.almacen_id) !== String(fAlm)) return false;
      if (fDesde && String(m.fecha).slice(0, 10) < fDesde) return false;
      if (fHasta && String(m.fecha).slice(0, 10) > fHasta) return false;
      return true;
    });
    return json({ ok: true, movimientos: hayFiltro ? movsFil.slice(-500) : movsFil.slice(-100) });
  }
  // Agregado por mes (exacto, sin límite de filas) + últimas 100 para listados
  if (action === 'ventas') {
    var vs = filasComoObjetos(SHEET_SALES);
    var porMes = {};
    vs.forEach(function (v) {
      if (String(v.estado_pago) === 'CANCELADA') return; // FASE 0: coherente con cxc/estado_resultados
      var m = String(v.fecha || '').slice(0, 7);
      if (m.length !== 7) return;
      porMes[m] = (porMes[m] || 0) + (Number(v.total) || 0);
    });
    return json({ ok: true, porMes: porMes, ventas: vs.slice(-100) });
  }
  if (action === 'gastos') return json({ ok: true, gastos: gastos_() });
  if (action === 'gastos_fijos') {
    var fijosL = filasComoObjetos(SHEET_GASTOS_FIJOS).map(function (f) {
      f.proxima_fecha = fechaISO_(f.proxima_fecha); // Sheets la devuelve como Date
      return f;
    });
    return json({ ok: true, fijos: fijosL });
  }
  if (action === 'logs') { // bitacora: ultimos 300 registros, mas nuevos primero
    var hL = ss().getSheetByName(SHEET_LOG);
    if (!hL || hL.getLastRow() < 2) return json({ ok: true, logs: [] });
    var ultimaL = hL.getLastRow(), desdeL = Math.max(2, ultimaL - 299);
    var encL = hL.getRange(1, 1, 1, hL.getLastColumn()).getValues()[0].map(String);
    var valsL = hL.getRange(desdeL, 1, ultimaL - desdeL + 1, encL.length).getValues();
    var logsL = valsL.map(function (fila) {
      var o = {};
      encL.forEach(function (c, ix) { o[c] = fila[ix]; });
      return o;
    }).reverse();
    return json({ ok: true, logs: logsL });
  }

  if (action === 'estado_resultados') {
    return json(calcularEstadoResultados(e.parameter.mes, String(e.parameter.proyecto_id || '')));
  }

  // Finanzas 12 meses: ingresos vs egresos + gastos por categoria, un solo
  // request (el panel no hace 12 llamadas a estado_resultados).
  if (action === 'finanzas_mensual') {
    var ahoraFm = new Date();
    var mesesFm = [];
    for (var iFm = 11; iFm >= 0; iFm--) {
      var dFm = new Date(ahoraFm.getFullYear(), ahoraFm.getMonth() - iFm, 1);
      mesesFm.push(dFm.getFullYear() + '-' + (dFm.getMonth() + 1 < 10 ? '0' : '') + (dFm.getMonth() + 1));
    }
    var serieFm = mesesFm.map(function (mFm) {
      var rFm = calcularEstadoResultados(mFm, '');
      return { mes: mFm, ingresos: rFm.ingresos, gastos: rFm.total_gastos, por_categoria: rFm.gastos };
    });
    return json({ ok: true, moneda_base: cfg('moneda_base', 'MXN'), meses: serieFm });
  }

  // FASE 6: alertas priorizadas del negocio (stock, cobros, pagos, cotizaciones, compras)
  if (action === 'alertas') {
    var alertas = [];
    var stockA = filasComoObjetos(SHEET_STOCK);
    var productosA = filasComoObjetos(SHEET_PRODUCTS);
    var existencias = {};
    stockA.forEach(function (s) {
      var k = String(s.producto_id);
      existencias[k] = (existencias[k] || 0) + (Number(s.cantidad) || 0);
    });
    productosA.forEach(function (p) {
      if (String(p.estado) === 'inactivo') return;
      var ex = existencias[String(p.id)] || 0;
      var min = Number(p.stock_minimo) || 0;
      if (ex < 0) alertas.push({ prioridad: 'CRITICA', tipo: 'stock_negativo', detalle: p.nombre + ': existencia ' + ex + ' (revisar movimientos)' });
      else if (min > 0 && ex <= min) alertas.push({ prioridad: 'ALTA', tipo: 'stock_bajo', detalle: p.nombre + ': ' + ex + ' en existencia (mínimo ' + min + ')' });
      else if (ex === 0) alertas.push({ prioridad: 'ALTA', tipo: 'stock_cero', detalle: p.nombre + ': sin existencia' });
      if (!(Number(p.precio) > 0)) alertas.push({ prioridad: 'ALTA', tipo: 'sin_precio', detalle: p.nombre + ': sin precio de venta' });
      if (!(Number(p.costo) > 0)) alertas.push({ prioridad: 'MEDIA', tipo: 'sin_costo', detalle: p.nombre + ': sin costo (la utilidad no se calcula bien)' });
    });
    var hace30 = Utilities.formatDate(new Date(Date.now() - 30 * 864e5), 'America/Hermosillo', 'yyyy-MM-dd');
    var cobrosA = cobros_();
    filasComoObjetos(SHEET_SALES).forEach(function (v) {
      if (String(v.estado_pago) === 'CANCELADA' || !v.id) return;
      var cobrado = 0;
      cobrosA.forEach(function (c) { if (String(c.venta_id) === String(v.id)) cobrado += Number(c.monto_base) || 0; });
      var totalV = Number(v.total_base) || 0;
      if (totalV - cobrado > 0.001 && String(v.fecha).slice(0, 10) < hace30)
        alertas.push({ prioridad: 'ALTA', tipo: 'cxc_vencida', detalle: 'Venta ' + (v.folio || '') + ' · ' + (v.cliente || '') + ': saldo ' + (totalV - cobrado).toFixed(2) + ' desde ' + String(v.fecha).slice(0, 10) });
    });
    var pagosA = filasComoObjetos(SHEET_PAGOS);
    gastos_().forEach(function (g) {
      if (String(g.estado) === 'CANCELADA' || !g.id) return;
      var pagado = 0;
      pagosA.forEach(function (p) { if (String(p.gasto_id) === String(g.id)) pagado += Number(p.monto_base) || 0; });
      var totalG = Number(g.monto_base) || 0;
      if (totalG - pagado > 0.001 && String(g.fecha).slice(0, 10) < hace30)
        alertas.push({ prioridad: 'MEDIA', tipo: 'cxp_vencida', detalle: 'Gasto ' + (g.folio || '') + ' · ' + (g.categoria || '') + ': saldo ' + (totalG - pagado).toFixed(2) + ' desde ' + String(g.fecha).slice(0, 10) });
    });
    filasComoObjetos(SHEET_QUOTES).forEach(function (q) {
      if (String(q.estado) === 'Pendiente' && String(q.fecha).slice(0, 10) < hace30)
        alertas.push({ prioridad: 'MEDIA', tipo: 'quote_vieja', detalle: 'Cotización ' + (q.folio || '') + ' · ' + (q.cliente || '') + ' sigue Pendiente desde ' + String(q.fecha).slice(0, 10) });
    });
    filasComoObjetos(SHEET_PO).forEach(function (oc) {
      var stOC = String(oc.estado);
      if (stOC === 'ENVIADA' || stOC === 'AUTORIZADA' || stOC === 'PARCIAL')
        alertas.push({ prioridad: 'MEDIA', tipo: 'oc_por_recibir', detalle: 'OC ' + (oc.folio || '') + ' · ' + (oc.proveedor || '') + ': estado ' + stOC });
    });
    var pesoAlerta = { CRITICA: 0, ALTA: 1, MEDIA: 2 };
    alertas.sort(function (a, b) { return pesoAlerta[a.prioridad] - pesoAlerta[b.prioridad]; });
    return json({ ok: true, alertas: alertas, hoy: hoy_() });
  }

  if (action === 'clientes') {
    return json({ ok: true, clientes: filasComoObjetos(SHEET_CLIENTS).filter(function (c) { return String(c.activo) !== 'no'; }) });
  }
  if (action === 'proveedores') {
    return json({ ok: true, proveedores: filasComoObjetos(SHEET_PROVIDERS).filter(function (p) { return String(p.activo) !== 'no'; }) });
  }
  if (action === 'oc') {
    var listaOC = filasComoObjetos(SHEET_PO);
    var receps = filasComoObjetos(SHEET_RECEP);
    var recibidoPorOC = {};
    receps.forEach(function (r) {
      var its = [];
      try { its = JSON.parse(r.items || '[]'); } catch (e) {}
      its.forEach(function (it) {
        var k = String(r.oc_id) + '|' + String(it.producto_id);
        recibidoPorOC[k] = (recibidoPorOC[k] || 0) + (Number(it.cantidad) || 0);
      });
    });
    listaOC = listaOC.map(function (oc) {
      var partidas = [];
      try { partidas = JSON.parse(oc.partidas || '[]'); } catch (e) {}
      partidas = partidas.map(function (pt) {
        var rec = recibidoPorOC[String(oc.id) + '|' + String(pt.producto_id)] || 0;
        return { producto_id: pt.producto_id, producto: pt.producto, cantidad: pt.cantidad,
          costo_unit: pt.costo_unit, recibido: rec, pendiente: Math.max(0, (Number(pt.cantidad) || 0) - rec) };
      });
      return { id: oc.id, folio: oc.folio, proveedor_id: oc.proveedor_id, proveedor: oc.proveedor,
        fecha: oc.fecha, fecha_esperada: oc.fecha_esperada, almacen_id: oc.almacen_id, almacen: oc.almacen,
        moneda: oc.moneda, subtotal: Number(oc.subtotal) || 0, iva: Number(oc.iva) || 0,
        descuento: Number(oc.descuento) || 0, total: Number(oc.total) || 0, estado: oc.estado,
        notas: oc.notas, partidas: partidas };
    });
    return json({ ok: true, oc: listaOC });
  }

  if (action === 'proyectos') {
    var movsProyectos = filasComoObjetos(SHEET_PROY_MOVS);
    var listaProy = filasComoObjetos(SHEET_PROJECTS).map(function (p) {
      // cobrado del proyecto = cobros de ventas vinculadas
      var cobrado = 0, cobradoBase = 0;
      var ventasProy = filasComoObjetos(SHEET_SALES).filter(function (v) { return String(v.proyecto_id) === String(p.id) && String(v.estado_pago) !== 'CANCELADA'; });
      var cobros = cobros_();
      ventasProy.forEach(function (v) {
        cobros.forEach(function (c) {
          if (String(c.venta_id) === String(v.id)) { cobrado += Number(c.monto) || 0; cobradoBase += Number(c.monto_base) || 0; }
        });
      });
      // FASE 6: gastos/ingresos directos del proyecto (Proyectos_Movs)
      var gastosProy = 0, ingresosProy = 0;
      movsProyectos.forEach(function (m) {
        if (String(m.proyecto_id) !== String(p.id)) return;
        if (String(m.tipo) === 'gasto') gastosProy += Number(m.monto_base) || 0;
        if (String(m.tipo) === 'ingreso') ingresosProy += Number(m.monto_base) || 0;
      });
      return { id: p.id, folio: p.folio, nombre: p.nombre, cliente_id: p.cliente_id, cliente: p.cliente,
        cotizacion_id: p.cotizacion_id, cotizacion_folio: p.cotizacion_folio, ubicacion: p.ubicacion,
        fecha_inicio: p.fecha_inicio, fecha_fin: p.fecha_fin, presupuesto: Number(p.presupuesto) || 0,
        moneda: p.moneda, estado: p.estado, notas: p.notas, ventas_count: ventasProy.length,
        cobrado: cobrado, cobrado_base: cobradoBase,
        gastos_real: gastosProy, ingresos_extra: ingresosProy,
        utilidad_real: cobradoBase + ingresosProy - gastosProy };
    });
    return json({ ok: true, proyectos: listaProy });
  }
  if (action === 'cxc') { // cuentas por cobrar: ventas (no canceladas) vs cobros reales
    var ventasCx = filasComoObjetos(SHEET_SALES).filter(function (v) { return String(v.estado_pago) !== 'CANCELADA' && v.id; });
    var cobrosCx = cobros_();
    var cxc = ventasCx.map(function (v) {
      var cobrado = 0, cobradoBase = 0, ultimoCobro = '';
      cobrosCx.forEach(function (c) {
        if (String(c.venta_id) === String(v.id)) {
          cobrado += Number(c.monto) || 0; cobradoBase += Number(c.monto_base) || 0;
          if (String(c.fecha) > ultimoCobro) ultimoCobro = String(c.fecha);
        }
      });
      var total = Number(v.total) || 0, totalBase = Number(v.total_base) || 0;
      return { venta_id: v.id, folio: v.folio, fecha: v.fecha, cliente: v.cliente, moneda: v.moneda,
        total: total, cobrado: cobrado, saldo: Math.max(0, total - cobrado),
        total_base: totalBase, cobrado_base: cobradoBase, saldo_base: Math.max(0, totalBase - cobradoBase),
        sobrepago: (totalBase - cobradoBase) < -0.001, // FASE 0: no ocultar sobrecobros por TC
        estado_pago: v.estado_pago || (cobrado >= total && total > 0 ? 'PAGADA' : (cobrado > 0 ? 'PARCIAL' : 'PENDIENTE')),
        ultimo_cobro: ultimoCobro, proyecto_id: v.proyecto_id || '' };
    });
    var porCobrar = cxc.reduce(function (s, x) { return s + x.saldo_base; }, 0);
    return json({ ok: true, cxc: cxc, por_cobrar_base: porCobrar, moneda_base: cfg('moneda_base', 'MXN'),
      cobros: cobrosCx.slice(-100).reverse() });
  }

  if (action === 'pagos') {
    return json({ ok: true, pagos: filasComoObjetos(SHEET_PAGOS).slice(-200).reverse(),
      moneda_base: cfg('moneda_base', 'MXN') });
  }
  if (action === 'cxp') { // cuentas por pagar: gastos (no cancelados) vs pagos reales
    var gastosCp = gastos_().filter(function (g) { return g.id && String(g.estado) !== 'CANCELADA'; });
    var pagosCp = filasComoObjetos(SHEET_PAGOS);
    var cxp = gastosCp.map(function (g) {
      var pagadoP = 0, pagadoBaseP = 0, ultimoPago = '';
      pagosCp.forEach(function (p) {
        if (String(p.gasto_id) === String(g.id)) {
          pagadoP += Number(p.monto) || 0; pagadoBaseP += Number(p.monto_base) || 0;
          if (String(p.fecha) > ultimoPago) ultimoPago = String(p.fecha);
        }
      });
      var totalCp = Number(g.monto) || 0, totalBaseCp = Number(g.monto_base) || 0;
      return { gasto_id: g.id, folio: g.folio, fecha: g.fecha, categoria: g.categoria,
        descripcion: g.descripcion || '', moneda: g.moneda, total: totalCp, pagado: pagadoP,
        saldo: Math.max(0, totalCp - pagadoP), total_base: totalBaseCp, pagado_base: pagadoBaseP,
        saldo_base: Math.max(0, totalBaseCp - pagadoBaseP), estado: g.estado || 'ACTIVA',
        sobrepago: (totalBaseCp - pagadoBaseP) < -0.001, // FASE 0: no ocultar sobrepagos por TC
        estado_pago: (pagadoBaseP >= totalBaseCp - 0.001 && totalBaseCp > 0) ? 'PAGADA' : (pagadoBaseP > 0 ? 'PARCIAL' : 'PENDIENTE'),
        ultimo_pago: ultimoPago };
    });
    var porPagar = cxp.reduce(function (s, x) { return s + x.saldo_base; }, 0);
    return json({ ok: true, cxp: cxp, por_pagar_base: porPagar, moneda_base: cfg('moneda_base', 'MXN'),
      pagos: pagosCp.slice(-100).reverse() });
  }
  if (action === 'flujo_caja') { // FASE 5: efectivo REAL = cobros entrados - pagos salidos
    var desdeFc = String(e.parameter.desde || ''), hastaFc = String(e.parameter.hasta || '');
    if (!desdeFc || !hastaFc) {
      var ahoraFc = new Date();
      var yFc = ahoraFc.getFullYear(), mFc = ahoraFc.getMonth() + 1;
      desdeFc = yFc + '-' + (mFc < 10 ? '0' : '') + mFc + '-01';
      hastaFc = Utilities.formatDate(ahoraFc, 'America/Hermosillo', 'yyyy-MM-dd');
    }
    var enRangoFc = function (fecha) { var f = fechaISO_(fecha) || String(fecha).slice(0, 10); return f >= desdeFc && f <= hastaFc; };
    var cobrosFc = cobros_().filter(function (c) { return enRangoFc(c.fecha); });
    var pagosFc = filasComoObjetos(SHEET_PAGOS).filter(function (p) { return enRangoFc(p.fecha); });
    // FASE 1: actividad del flujo (operacion / inversion / financiamiento).
    var natPorGastoFc = {};
    filasComoObjetos(SHEET_EXPENSES).forEach(function (g) { natPorGastoFc[String(g.id)] = naturalezaDe(g); });
    var actividadDePago = function (p) {
      var nat = natPorGastoFc[String(p.gasto_id)] || 'por_clasificar';
      if (nat === 'retiro') return 'financiamiento';
      if (nat === 'inversion') return 'inversion';
      return 'operacion';
    };
    var actividadDeCobro = function (c) {
      var t = validarTipoIngreso(c.tipo);
      if (t === 'aportacion' || t === 'prestamo' || t === 'anticipo') return 'financiamiento';
      return 'operacion';
    };
    var porActividad = { operacion: { entradas: 0, salidas: 0 }, inversion: { entradas: 0, salidas: 0 }, financiamiento: { entradas: 0, salidas: 0 } };
    var porDiaFc = {};
    cobrosFc.forEach(function (c) {
      var f = String(c.fecha).slice(0, 10);
      porDiaFc[f] = porDiaFc[f] || { fecha: f, entradas: 0, salidas: 0 };
      porDiaFc[f].entradas += Number(c.monto_base) || 0;
    });
    pagosFc.forEach(function (p) {
      var f = String(p.fecha).slice(0, 10);
      porDiaFc[f] = porDiaFc[f] || { fecha: f, entradas: 0, salidas: 0 };
      porDiaFc[f].salidas += Number(p.monto_base) || 0;
      porActividad[actividadDePago(p)].salidas += Number(p.monto_base) || 0;
    });
    cobrosFc.forEach(function (c) {
      porActividad[actividadDeCobro(c)].entradas += Number(c.monto_base) || 0;
    });
    var diasFc = Object.keys(porDiaFc).sort().map(function (k) { return porDiaFc[k]; });
    var entradasFc = cobrosFc.reduce(function (s, c) { return s + (Number(c.monto_base) || 0); }, 0);
    var salidasFc = pagosFc.reduce(function (s, p) { return s + (Number(p.monto_base) || 0); }, 0);
    var movsFc = cobrosFc.map(function (c) {
      return { tipo: 'entrada', fecha: c.fecha, folio: c.folio || '',
        concepto: (c.cliente || '') + (c.venta_folio ? ' · ' + c.venta_folio : ''),
        monto_base: Number(c.monto_base) || 0, metodo: c.metodo || '' };
    }).concat(pagosFc.map(function (p) {
      return { tipo: 'salida', fecha: p.fecha, folio: p.folio || '',
        concepto: (p.categoria || '') + (p.gasto_folio ? ' · ' + p.gasto_folio : ''),
        monto_base: Number(p.monto_base) || 0, metodo: p.metodo || '' };
    })).sort(function (a, b) { return String(a.fecha) < String(b.fecha) ? 1 : -1; }).slice(0, 100);
    return json({ ok: true, desde: desdeFc, hasta: hastaFc, moneda_base: cfg('moneda_base', 'MXN'),
      entradas: entradasFc, salidas: salidasFc, neto: entradasFc - salidasFc,
      por_actividad: porActividad,
      num_cobros: cobrosFc.length, num_pagos: pagosFc.length, dias: diasFc, movimientos: movsFc });
  }

  // FASE 1: reporte independiente de retiros del propietario (naturaleza='retiro').
  // No toca el estado de resultados; alimenta el reporte de retiros del panel.
  if (action === 'retiros') {
    var desdeR = validarFecha(e.parameter.desde), hastaR = validarFecha(e.parameter.hasta);
    var agruparR = String(e.parameter.agrupar || 'total'); // dia | mes | anio | total
    var metodoPorGastoR = {};
    filasComoObjetos(SHEET_PAGOS).forEach(function (p) {
      if (!metodoPorGastoR[String(p.gasto_id)]) metodoPorGastoR[String(p.gasto_id)] = p.metodo || '';
    });
    var retirosR = gastos_().filter(function (g) {
      if (String(g.estado) === 'CANCELADA') return false;
      if (naturalezaDe(g) !== 'retiro') return false;
      var f = fechaISO_(g.fecha) || String(g.fecha).slice(0, 10);
      if (desdeR && f < desdeR) return false;
      if (hastaR && f > hastaR) return false;
      return true;
    }).map(function (g) {
      return { id: g.id, folio: g.folio, fecha: g.fecha, categoria: g.categoria,
        descripcion: g.descripcion || '', monto: Number(g.monto) || 0, moneda: g.moneda,
        monto_base: Number(g.monto_base) || 0, metodo: metodoPorGastoR[String(g.id)] || '', usuario: g.usuario || '' };
    });
    var claveR = function (f) {
      var s = fechaISO_(f) || String(f).slice(0, 10);
      if (agruparR === 'dia') return s;
      if (agruparR === 'mes') return s.slice(0, 7);
      if (agruparR === 'anio') return s.slice(0, 4);
      return 'total';
    };
    var gruposR = {};
    retirosR.forEach(function (r) {
      var k = claveR(r.fecha);
      gruposR[k] = gruposR[k] || { periodo: k, movimientos: 0, monto_base: 0 };
      gruposR[k].movimientos++;
      gruposR[k].monto_base += r.monto_base;
    });
    return json({ ok: true, moneda_base: cfg('moneda_base', 'MXN'),
      desde: desdeR || '', hasta: hastaR || '', agrupar: agruparR,
      total_movimientos: retirosR.length,
      total_base: retirosR.reduce(function (s, r) { return s + r.monto_base; }, 0),
      retiros: retirosR.reverse(),
      grupos: Object.keys(gruposR).sort().map(function (k) { return gruposR[k]; }) });
  }

  // ETAPA 1 (2026-11-06): reporte principal CONTROL DE INGRESOS Y EGRESOS.
  // Efectivo REAL: cobros recibidos vs pagos salidos. Incluye TODOS los
  // movimientos (retiros, compras de inventario e inversiones incluidos) en la
  // variacion neta: el objetivo es saber en que se usa el dinero, no la
  // rentabilidad. Sin cambios de estructura: solo lee Cobros, Pagos y Gastos.
  if (action === 'control_ie') {
    var desdeCI = validarFecha(e.parameter.desde), hastaCI = validarFecha(e.parameter.hasta);
    if (!desdeCI || !hastaCI) {
      var ahoraCI = new Date();
      var yCI = ahoraCI.getFullYear(), mCI = ahoraCI.getMonth() + 1;
      desdeCI = yCI + '-' + (mCI < 10 ? '0' : '') + mCI + '-01';
      hastaCI = Utilities.formatDate(ahoraCI, 'America/Hermosillo', 'yyyy-MM-dd');
    }
    var enRangoCI = function (fecha) {
      var f = fechaISO_(fecha) || String(fecha).slice(0, 10);
      return f >= desdeCI && f <= hastaCI;
    };
    // Filtros opcionales (reporte, no restriccion de captura)
    var filtroNatCI = String(e.parameter.naturaleza || '').trim();
    if (filtroNatCI && NATURALEZAS_GASTO.indexOf(filtroNatCI) === -1) filtroNatCI = '';
    var filtroCatCI = String(e.parameter.categoria || '').trim();
    var filtroMonCI = String(e.parameter.moneda || '').trim().toUpperCase();
    if (filtroMonCI && MONEDAS.indexOf(filtroMonCI) === -1) filtroMonCI = '';
    // Naturaleza/categoria vienen del gasto ligado al pago (no del texto del pago)
    var gastoPorIdCI = {};
    gastos_().forEach(function (g) { gastoPorIdCI[String(g.id)] = g; });
    var sumBaseCI = function (arr) { return arr.reduce(function (s, x) { return s + (Number(x.monto_base) || 0); }, 0); };

    // Egresos: el dinero que salio son los PAGOS (una sola vez; la hoja Gastos
    // solo aporta naturaleza/categoria del gasto ligado, NUNCA se suma: no hay
    // doble conteo). Los totales GENERALES siempre ignoran los filtros de
    // naturaleza/categoria (rango y moneda si aplican, a ambos lados por igual)
    // para no producir indicadores enganosos; el detalle filtrado va aparte.
    var mapEgresoCI = function (p) {
      var g = gastoPorIdCI[String(p.gasto_id)];
      return { folio: p.folio || '', fecha: p.fecha, gasto_folio: p.gasto_folio || '',
        categoria: g && g.categoria ? String(g.categoria) : String(p.categoria || 'Otro'),
        descripcion: g ? String(g.descripcion || '') : '',
        naturaleza: g ? naturalezaDe(g) : 'por_clasificar',
        monto: Number(p.monto) || 0, moneda: p.moneda, monto_base: Number(p.monto_base) || 0, metodo: p.metodo || '' };
    };
    var enBaseCI = function (p) {
      if (!enRangoCI(p.fecha)) return false;
      if (filtroMonCI && String(p.moneda) !== filtroMonCI) return false;
      return true;
    };
    var egresosGeneralCI = filasComoObjetos(SHEET_PAGOS).filter(enBaseCI).map(mapEgresoCI);
    var egresosMovsCI = egresosGeneralCI.filter(function (m) {
      if (filtroNatCI && m.naturaleza !== filtroNatCI) return false;
      if (filtroCatCI && m.categoria !== filtroCatCI) return false;
      return true;
    });
    var ingresosMovsCI = cobros_().filter(function (c) {
      if (!enRangoCI(c.fecha)) return false;
      if (filtroMonCI && String(c.moneda) !== filtroMonCI) return false;
      return true;
    }).map(function (c) {
      return { folio: c.folio || '', fecha: c.fecha, concepto: String(c.cliente || ''),
        tipo: validarTipoIngreso(c.tipo), categoria: String(c.categoria || ''),
        monto: Number(c.monto) || 0, moneda: c.moneda,
        monto_base: Number(c.monto_base) || 0, metodo: c.metodo || '' };
    });
    var porNatCI = {}, porCatCI = {}, porConcCI = {}, nPorNatCI = {};
    egresosGeneralCI.forEach(function (m) {
      porNatCI[m.naturaleza] = (porNatCI[m.naturaleza] || 0) + m.monto_base;
      nPorNatCI[m.naturaleza] = (nPorNatCI[m.naturaleza] || 0) + 1;
      porCatCI[m.categoria] = (porCatCI[m.categoria] || 0) + m.monto_base;
      var conc = m.descripcion || m.categoria;
      porConcCI[conc] = (porConcCI[conc] || 0) + m.monto_base;
    });
    var totalEgresosCI = sumBaseCI(egresosGeneralCI); // general del periodo (sin filtros nat/cat)
    var totalFiltradoCI = sumBaseCI(egresosMovsCI);
    var pctCatCI = {};
    Object.keys(porCatCI).forEach(function (k) {
      pctCatCI[k] = totalEgresosCI > 0 ? Math.round(porCatCI[k] / totalEgresosCI * 1000) / 10 : 0;
    });
    // Comparativo mensual: ultimos 12 meses cerrando en el mes de 'hasta'.
    // Incluye TODOS los egresos (dinero que salio, cualquiera sea su naturaleza).
    var mensualCI = [];
    // parseF es local de otro handler: se replica aqui (mediodia = sin DST).
    var refCI = hastaCI
      ? new Date(Number(hastaCI.slice(0, 4)), Number(hastaCI.slice(5, 7)) - 1, Number(hastaCI.slice(8, 10)), 12)
      : new Date();
    for (var iCI = 11; iCI >= 0; iCI--) {
      var dCI = new Date(refCI.getFullYear(), refCI.getMonth() - iCI, 1);
      var mesCI = dCI.getFullYear() + '-' + (dCI.getMonth() + 1 < 10 ? '0' : '') + (dCI.getMonth() + 1);
      mensualCI.push({ mes: mesCI, ingresos: 0, egresos: 0, neto: 0 });
    }
    var idxMesCI = {};
    mensualCI.forEach(function (m, ix) { idxMesCI[m.mes] = ix; });
    var acumMesCI = function (fecha, campo, monto) {
      var f = fechaISO_(fecha) || String(fecha).slice(0, 10);
      var ix = idxMesCI[f.slice(0, 7)];
      if (ix !== undefined) mensualCI[ix][campo] += Number(monto) || 0;
    };
    cobros_().forEach(function (c) {
      if (filtroMonCI && String(c.moneda) !== filtroMonCI) return;
      acumMesCI(c.fecha, 'ingresos', c.monto_base);
    });
    filasComoObjetos(SHEET_PAGOS).forEach(function (p) {
      if (filtroMonCI && String(p.moneda) !== filtroMonCI) return;
      acumMesCI(p.fecha, 'egresos', p.monto_base);
    });
    mensualCI.forEach(function (m) { m.neto = m.ingresos - m.egresos; });

    var totalIngresosCI = sumBaseCI(ingresosMovsCI);
    // ETAPA 1: ingresos por categoria (la categoria se guarda en Cobros col 15).
    var porCatIngCI = {};
    ingresosMovsCI.forEach(function (m) {
      var k = m.categoria || 'Sin categoría';
      porCatIngCI[k] = (porCatIngCI[k] || 0) + m.monto_base;
    });
    return json({ ok: true, desde: desdeCI, hasta: hastaCI, moneda_base: cfg('moneda_base', 'MXN'),
      filtros: { naturaleza: filtroNatCI, categoria: filtroCatCI, moneda: filtroMonCI },
      ingresos: { total_base: totalIngresosCI, movimientos: ingresosMovsCI.length,
        por_categoria: porCatIngCI,
        detalle: ingresosMovsCI.sort(function (a, b) { return String(a.fecha) < String(b.fecha) ? 1 : -1; }).slice(0, 200) },
      egresos: { total_base: totalEgresosCI, movimientos: egresosGeneralCI.length,
        filtrado: { activo: !!(filtroNatCI || filtroCatCI), naturaleza: filtroNatCI,
          categoria: filtroCatCI, total_base: totalFiltradoCI, movimientos: egresosMovsCI.length },
        por_naturaleza: porNatCI, num_por_naturaleza: nPorNatCI,
        por_categoria: porCatCI, porcentaje_categoria: pctCatCI,
        principales_conceptos: Object.keys(porConcCI).sort(function (a, b) { return porConcCI[b] - porConcCI[a]; })
          .slice(0, 10).map(function (k) { return { concepto: k, monto_base: porConcCI[k] }; }),
        detalle: egresosMovsCI.sort(function (a, b) { return String(a.fecha) < String(b.fecha) ? 1 : -1; }).slice(0, 200) },
      variacion_neta: totalIngresosCI - totalEgresosCI,
      retiros: { total_base: porNatCI.retiro || 0, movimientos: nPorNatCI.retiro || 0 },
      pendientes_clasificar: { total_base: porNatCI.por_clasificar || 0, movimientos: nPorNatCI.por_clasificar || 0 },
      mensual: mensualCI,
      nota: 'Efectivo real: incluye retiros, compras de inventario e inversiones en la variacion neta. No es un estado de resultados. Los totales son GENERALES del periodo; los filtros de naturaleza/categoria solo acotan el detalle.' });
  }

  throw AdisError('ACCION_DESCONOCIDA', 'Acción desconocida: ' + action);
}

/* ============================ POST (escritura) ============================ */

function doPost(e) {
  return conErrores(function () {
    var data = {};
    try { data = JSON.parse(e.postData.contents); }
    catch (err) { throw AdisError('JSON_INVALIDO', 'El cuerpo de la petición no es JSON válido.'); }
    return doPostInterno(data);
  });
}

function doPostInterno(data) {
  var tipo = data.tipo || data.type || '';

  /* ----- publicos (sin token) ----- */

  if (tipo === 'login') {
    // Fail-closed (2026-11-30): sin Script Property ADMIN_CLAVE no hay login.
    // No cuenta como intento fallido para no bloquear al dueño mientras la configura.
    if (!ADMIN_CLAVE) {
      throw AdisError('NO_PERMITIDO', 'Login deshabilitado: configura la Script Property ADMIN_CLAVE (Proyecto > Configuración > Propiedades del script).');
    }
    var cacheL = CacheService.getScriptCache();
    var intentos = Number(cacheL.get('login_fail_' + data.usuario)) || 0;
    if (intentos >= 5) {
      throw AdisError('DEMASIADOS_INTENTOS', 'Demasiados intentos fallidos. Espera 10 minutos e intenta de nuevo.');
    }
    if (data.usuario === ADMIN_USUARIO && data.clave === ADMIN_CLAVE) {
      cacheL.remove('login_fail_' + data.usuario);
      return json({ ok: true, token: crearToken() });
    }
    cacheL.put('login_fail_' + data.usuario, String(intentos + 1), 600);
    throw AdisError('CREDENCIALES_INVALIDAS', 'Usuario o contraseña incorrectos.');
  }

  if (tipo === 'logout') { // revoca el token propio; siempre responde ok
    revocarToken(data.token);
    return json({ ok: true });
  }

  if (tipo === 'lead') {
    if (data.empresa) return json({ ok: true }); // honeypot: spam, se ignora
    hoja(SHEET_LEADS, ['fecha', 'nombre', 'telefono', 'email', 'ciudad', 'metros', 'producto', 'mensaje', 'pagina', 'idioma'])
      .appendRow([ahora_(), data.nombre || '', data.telefono || '', data.email || '', data.ciudad || '',
        data.metros || '', data.producto || '', data.mensaje || '', data.pagina || '', data.idioma || '']);
    return json({ ok: true });
  }

  if (tipo === 'track') return trackProtegido(data);

  /* ----- a partir de aqui se exige token valido ----- */
  exigirToken(data);

  // Bitacora de errores del panel: el frontend reporta fallos con contexto para
  // poder diagnosticar sin adivinar. Nunca lanza (es solo logging) y trunca.
  if (tipo === 'log_cliente') {
    try {
      log_('cliente_' + String(data.nivel || 'info').slice(0, 20),
        '[' + String(data.contexto || '').slice(0, 80) + '] ' + String(data.detalle || '').slice(0, 400));
    } catch (eL) {}
    return json({ ok: true });
  }

  // TRADUCCION ES->EN del cotizador (2026-12-07): proxy server-side.
  // Cadena de proveedores: primero el traductor gtx de Google; si responde
  // 429/5xx (rate-limit frecuente desde las IPs de Apps Script, verificado
  // 2026-12-07), se reintenta una vez y luego se hace fallback a MyMemory.
  // Solo si AMBOS fallan se devuelve ok:false (el frontend ya tiene su
  // propio fallback, pero asi casi siempre llega traduccion en un solo paso).
  // Requiere el permiso external_request (ya autorizado en el proyecto).
  if (tipo === 'traducir') {
    var txtOri = String(data.texto == null ? '' : data.texto).slice(0, 1000);
    if (!txtOri.trim()) return json({ ok: true, traduccion: '' });
    function traducirGtx_(texto) {
      var urlG = 'https://translate.googleapis.com/translate_a/single?client=gtx&sl=es&tl=en&dt=t&q=' + encodeURIComponent(texto);
      var resG = UrlFetchApp.fetch(urlG, { muteHttpExceptions: true, validateHttpsCertificates: true });
      var codeG = resG.getResponseCode();
      if (codeG !== 200) throw AdisError('HTTP_' + codeG, 'gtx respondio ' + codeG);
      var dG = JSON.parse(resG.getContentText());
      var tradG = (dG && dG[0] ? dG[0] : []).map(function (x) { return x && x[0]; }).join('');
      if (!tradG) throw AdisError('VACIO', 'gtx respondio 200 sin traduccion');
      return tradG;
    }
    function traducirMyMemory_(texto) {
      var urlM = 'https://api.mymemory.translated.net/get?q=' + encodeURIComponent(texto) + '&langpair=es%7Cen'; // la pipe '|' cruda es Argumento invalido en UrlFetchApp: va codificada
      var resM = UrlFetchApp.fetch(urlM, { muteHttpExceptions: true, validateHttpsCertificates: true });
      var codeM = resM.getResponseCode();
      if (codeM !== 200) throw AdisError('HTTP_' + codeM, 'mymemory respondio ' + codeM);
      var dM = JSON.parse(resM.getContentText());
      var tradM = dM && dM.responseData && String(dM.responseData.translatedText || '');
      // MyMemory devuelve mensajes de error como texto traducido: se descartan
      if (!tradM || tradM.indexOf('MYMEMORY WARNING') !== -1 || tradM.indexOf('QUERY LENGTH LIMIT') !== -1) {
        throw AdisError('VACIO', 'mymemory sin traduccion util');
      }
      return tradM;
    }
    var traducido = null, fuente = '', diag = {};
    try { traducido = traducirGtx_(txtOri); fuente = 'google'; }
    catch (eT1) { diag.gtx_1 = String((eT1 && eT1.message) || eT1).slice(0, 120); }
    if (!traducido) {
      Utilities.sleep(800); // pausa breve antes del reintento/proveedor alterno
      try { traducido = traducirGtx_(txtOri); fuente = 'google'; }
      catch (eT2) { diag.gtx_2 = String((eT2 && eT2.message) || eT2).slice(0, 120); }
    }
    if (!traducido) {
      try { traducido = traducirMyMemory_(txtOri); fuente = 'mymemory'; }
      catch (eT3) { diag.mymemory = String((eT3 && eT3.message) || eT3).slice(0, 120); }
    }
    // Diagnostico temporal (2026-12-08): revela que proveedor falla y como.
    if (!traducido) return json({ ok: false, detalle: diag });
    return json({ ok: true, traduccion: traducido, fuente: fuente });
  }

  if (tipo === 'upload_foto') {
    // Subida de fotografia de producto a la carpeta de Drive del negocio.
    // La carpeta se crea sola la primera vez y su ID se recuerda en
    // Script Properties (FOTOS_FOLDER_ID). Requiere permiso drive.file.
    var b64 = String(data.foto_base64 || '').replace(/^data:image\/[a-zA-Z]+;base64,/, '');
    if (!b64) throw AdisError('VALIDACION', 'No llegó ninguna imagen.');
    if (b64.length > 8 * 1024 * 1024) {
      throw AdisError('FOTO_MUY_GRANDE', 'La imagen es demasiado grande (máximo ~6 MB). Intenta con una foto más pequeña.');
    }
    var bytesFoto = Utilities.base64Decode(b64);
    var props = PropertiesService.getScriptProperties();
    var carpeta = null;
    var folderId = props.getProperty('FOTOS_FOLDER_ID');
    if (folderId) {
      try { carpeta = DriveApp.getFolderById(folderId); } catch (e1) { carpeta = null; }
    }
    if (!carpeta) {
      carpeta = DriveApp.createFolder('ADIS FOTOS PRODUCTOS');
      carpeta.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
      props.setProperty('FOTOS_FOLDER_ID', carpeta.getId());
    }
    var nombreBase = String(data.nombre || 'producto').replace(/[^\w\-]+/g, '_').slice(0, 60) || 'producto';
    var stamp = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyyMMdd-HHmmss');
    var archivo = carpeta.createFile(Utilities.newBlob(bytesFoto, 'image/jpeg', nombreBase + '_' + stamp + '.jpg'));
    archivo.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    log_('foto', nombreBase + ' → ' + archivo.getId());
    return json({ ok: true, foto: 'https://drive.google.com/thumbnail?id=' + archivo.getId() + '&sz=w1200' });
  }

  if (tipo === 'localizar_fotos') {
    // Sincronizador Drive→catálogo: tras bajar la foto a la carpeta local del
    // catálogo, este endpoint reescribe los campos foto..foto_4 del producto
    // con la ruta local (la hoja vuelve a ser consistente con el sitio web).
    var filaLF = filaPorId(SHEET_PRODUCTS, data.id);
    if (!filaLF) throw AdisError('NO_ENCONTRADO', 'Producto no encontrado.');
    var hpLF = ss().getSheetByName(SHEET_PRODUCTS);
    ['foto', 'foto_2', 'foto_3', 'foto_4'].forEach(function (campoLF) {
      if (data[campoLF] !== undefined) {
        var colLF = ENC_PROD.indexOf(campoLF) + 1;
        if (colLF > 0) hpLF.getRange(filaLF, colLF).setValue(String(data[campoLF] || ''));
      }
    });
    hpLF.getRange(filaLF, ENC_PROD.indexOf('fecha_actualizacion') + 1).setValue(ahora_());
    log_('fotos_localizadas', String(data.id));
    return json({ ok: true });
  }

  if (tipo === 'config_alertas') {
    // Configura desde el panel el correo que recibe las alertas de stock bajo
    // (Script Property ALERTAS_EMAIL). Vacío = solo bitácora, sin correos.
    var emailA = String(data.email || '').trim();
    if (emailA && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailA)) {
      throw AdisError('VALIDACION', 'Escribe un correo válido o deja el campo vacío.');
    }
    var propsA = PropertiesService.getScriptProperties();
    if (emailA) propsA.setProperty('ALERTAS_EMAIL', emailA);
    else propsA.deleteProperty('ALERTAS_EMAIL');
    log_('alertas_email', emailA ? 'configurado: ' + emailA : 'desactivado');
    return json({ ok: true, email: emailA });
  }

  if (tipo === 'limpiar_fotos_drive') {
    // Manda a la papelera los archivos de la carpeta de fotos que NINGUN producto
    // referencia en foto..foto_4 (huérfanos de pruebas). dry_run por defecto:
    // solo reporta; con data.ejecutar=true realmente los borra.
    var propsF = PropertiesService.getScriptProperties();
    var folderIdF = propsF.getProperty('FOTOS_FOLDER_ID');
    if (!folderIdF) return json({ ok: true, dry_run: true, total: 0, candidatos: [] });
    var enUso = {};
    filasComoObjetos(SHEET_PRODUCTS).forEach(function (pF) {
      ['foto', 'foto_2', 'foto_3', 'foto_4'].forEach(function (cF) {
        var mF = /[?&]id=([\w-]+)/.exec(String(pF[cF] || ''));
        if (mF) enUso[mF[1]] = true;
      });
    });
    var dryRun = data.ejecutar ? false : true;
    var candidatos = [];
    var archivos = DriveApp.getFolderById(folderIdF).getFiles();
    while (archivos.hasNext()) {
      var aF = archivos.next();
      if (!enUso[aF.getId()]) {
        candidatos.push(aF.getName() + ' (' + Math.round(aF.getSize() / 1024) + ' KB)');
        if (!dryRun) aF.setTrashed(true);
      }
    }
    log_('limpiar_fotos_drive', (dryRun ? 'simulacion: ' : 'papelera: ') + candidatos.length + ' archivo(s)');
    return json({ ok: true, dry_run: dryRun, total: candidatos.length, candidatos: candidatos.slice(0, 50) });
  }

  if (tipo === 'quote') return conLock(function () {
    var hCot = hoja(SHEET_QUOTES, ENC_COTIZ); // esquema garantizado (corrige extension condicional)
    var cliente = String(data.cliente || '').trim();
    if (!cliente && !(data.items || []).length) {
      throw AdisError('VALIDACION', 'La cotización necesita al menos un cliente o un producto.');
    }
    // Folio ADIS-AAAA-NNN bajo lock: imposible duplicar por concurrencia.
    // Se respeta si se re-guarda una cotizacion cargada (placeholder '___').
    var folio = data.folio ? String(data.folio) : '';
    var esNueva = (!folio || folio.indexOf('___') !== -1);
    if (esNueva) folio = siguienteFolio('ADIS', 'folio_cotizacion', 3);
    var items = (data.items || []).map(function (it) {
      return (it.codigo ? it.codigo + ' ' : '') + (it.descripcion || it.nombre || '') +
        ' x' + (it.cantidad || 1) + ' ' + (it.unidad || '') + ' @' + (it.precio || 0);
    }).join(' | ');
    // FIX 2026-11-07: re-guardar una cotizacion cargada ACTUALIZA su fila en vez
    // de agregar un duplicado con el mismo folio. Se localiza por folio y se
    // conservan fecha de creacion, id y estado originales.
    var filaExistente = null, valsCot = null;
    if (!esNueva) {
      valsCot = hCot.getDataRange().getValues();
      var colFolioCot = valsCot.length ? valsCot[0].map(String).indexOf('folio') : -1;
      if (colFolioCot !== -1) {
        for (var iF = valsCot.length - 1; iF >= 1; iF--) {
          if (String(valsCot[iF][colFolioCot]) === folio) { filaExistente = iF + 1; break; }
        }
      }
    }
    if (filaExistente) {
      var vAnt = valsCot[filaExistente - 1];
      hCot.getRange(filaExistente, 1, 1, ENC_COTIZ.length).setValues([[vAnt[0], cliente,
        data.telefono || '', data.ciudad || data.ubicacion || '', items, data.total || 0,
        data.notas || '', folio, data.proyecto || '', data.ubicacion || '',
        validarMoneda(data.moneda || 'MXN'), data.subtotal || 0, data.iva || 0,
        data.estado || String(vAnt[13]) || 'Activa', JSON.stringify(data.datos || {}),
        vAnt[15], USUARIO_ACTUAL, data.cliente_id || String(vAnt[17]) || '']]);
      log_('cotizacion_actualizada', folio + ' · ' + cliente + ' · ' + (data.moneda || '') + ' ' + (data.total || 0));
      return json({ ok: true, folio: folio });
    }
    hCot.appendRow([ahora_(), cliente, data.telefono || '', data.ciudad || data.ubicacion || '',
      items, data.total || 0, data.notas || '', folio, data.proyecto || '', data.ubicacion || '',
      validarMoneda(data.moneda || 'MXN'), data.subtotal || 0, data.iva || 0, data.estado || 'Activa',
      JSON.stringify(data.datos || {}), nuevoId(), USUARIO_ACTUAL, data.cliente_id || '']);
    log_('cotizacion', folio + ' · ' + cliente + ' · ' + (data.moneda || '') + ' ' + (data.total || 0));
    return json({ ok: true, folio: folio });
  });

  if (tipo === 'review') return conLock(function () {
    var nombre = String(data.nombre || '').trim(), texto = String(data.texto || '').trim();
    if (!nombre || !texto) throw AdisError('VALIDACION', 'La reseña necesita nombre y texto.');
    var estrellas = Math.round(Number(data.estrellas));
    if (!isFinite(estrellas) || estrellas < 1 || estrellas > 5) {
      throw AdisError('VALIDACION', 'Las estrellas deben ser un número de 1 a 5.');
    }
    hoja(SHEET_REVIEWS, ENC_RESENAS)
      .appendRow([ahora_(), nombre, estrellas, texto, 'si', nuevoId(), USUARIO_ACTUAL]);
    return json({ ok: true });
  });

  if (tipo === 'delete_review') return conLock(function () {
    var fila = filaPorId(SHEET_REVIEWS, data.id);
    if (!fila && Number(data.row) > 1) { // compatibilidad temporal con frontend viejo
      var hr = ss().getSheetByName(SHEET_REVIEWS);
      if (hr && Number(data.row) <= hr.getLastRow()) fila = Number(data.row);
    }
    if (!fila) throw AdisError('NO_ENCONTRADO', 'Reseña no encontrada.');
    var h = ss().getSheetByName(SHEET_REVIEWS);
    var enc = h.getRange(1, 1, 1, h.getLastColumn()).getValues()[0].map(String);
    var colActiva = enc.indexOf('activa');
    if (colActiva === -1) throw AdisError('ERROR_INTERNO', 'Esquema de reseñas sin columna activa.');
    h.getRange(fila, colActiva + 1).setValue('no'); // baja logica, historico preservado
    log_('resena_eliminada', 'id=' + (data.id || '') + ' fila=' + fila);
    return json({ ok: true });
  });

  /* ---------- Config ---------- */
  if (tipo === 'config') return conLock(function () {
    if (data.moneda_base) cfgSet('moneda_base', validarMoneda(data.moneda_base));
    if (data.tipo_cambio) {
      var tc = Number(data.tipo_cambio);
      if (!isFinite(tc) || tc <= 0) throw AdisError('VALIDACION', 'El tipo de cambio debe ser mayor que cero.');
      cfgSet('tipo_cambio', String(tc));
    }
    if (data.folio_cotizacion) {
      var fc = Math.round(Number(data.folio_cotizacion));
      if (!isFinite(fc) || fc < 1) throw AdisError('VALIDACION', 'El folio debe ser un entero mayor o igual a 1.');
      cfgSet('folio_cotizacion', String(fc));
    }
    // FASE 1: mapeo categoria -> naturaleza sugerida (Config, claves nat_*).
    if (data.mapa_naturalezas && typeof data.mapa_naturalezas === 'object') {
      Object.keys(data.mapa_naturalezas).forEach(function (cat) {
        var v = data.mapa_naturalezas[cat];
        if (v === null || v === '') { cfgSet('nat_' + String(cat).trim(), ''); return; }
        cfgSet('nat_' + String(cat).trim(), validarNaturaleza(v));
      });
    }
    return json({ ok: true, moneda_base: cfg('moneda_base', 'MXN'), tipo_cambio: cfg('tipo_cambio', '18.5') });
  });

  /* ---------- Productos ---------- */
  if (tipo === 'save_product') return conLock(function () {
    var hp = hoja(SHEET_PRODUCTS, ENC_PROD);
    var codigo = String(data.codigo || '').trim();
    if (!String(data.nombre || '').trim()) throw AdisError('VALIDACION', 'El producto necesita nombre.');
    if (!codigo) throw AdisError('VALIDACION', 'El código no puede estar vacío.');
    var monedaP = validarMoneda(data.moneda || 'MXN');
    var vals = hp.getDataRange().getValues();
    var filaExistente = null;
    for (var i = 1; i < vals.length; i++) {
      if (data.id && String(vals[i][0]) === String(data.id)) filaExistente = i + 1;
      else if (String(vals[i][1]).toLowerCase() === codigo.toLowerCase()) {
        throw AdisError('CODIGO_DUPLICADO', 'El código ' + codigo + ' ya existe en otro producto.');
      }
    }
    var fila = [data.id || nuevoId(), codigo, String(data.nombre).trim(), data.descripcion || '',
      data.categoria || '', data.subcategoria || '', data.proveedor || '',
      Number(data.costo) || 0, Number(data.precio) || 0, data.unidad || 'pieza',
      Number(data.stock_minimo) || 0, monedaP, data.foto || '',
      data.estado === 'inactivo' ? 'inactivo' : 'activo', data.notas || '', ahora_(),
      data.foto_2 || '', data.foto_3 || '', data.foto_4 || ''];
    if (filaExistente) hp.getRange(filaExistente, 1, 1, ENC_PROD.length).setValues([fila]);
    else hp.appendRow(fila);
    log_(filaExistente ? 'producto_editado' : 'producto_creado', codigo + ' - ' + data.nombre);
    return json({ ok: true, id: fila[0] });
  });

  /* ---------- Reparacion one-time (post 70d8570) ----------
     La version desplegada previa al fix escribia foto_2..4 en las posiciones 14-16,
     pisando estado/notas/fecha_actualizacion con vacios en cada save_product.
     Este endpoint SOLO rellena celdas vacias (nunca sobrescribe valores existentes)
     y aprovecha para extender los encabezados de la hoja a las 19 columnas. */
  if (tipo === 'reparar_esquema') return conLock(function () {
    var datosR = data.datos || {}; // {codigo: {estado, notas}}
    var hr = hoja(SHEET_PRODUCTS, ENC_PROD);
    var valsR = hr.getDataRange().getValues();
    var encR = valsR[0].map(String);
    var iCodR = encR.indexOf('codigo'), iEstR = encR.indexOf('estado'),
        iNotR = encR.indexOf('notas'), iFecR = encR.indexOf('fecha_actualizacion');
    var reparados = 0;
    for (var i = 1; i < valsR.length; i++) {
      var codR = String(valsR[i][iCodR] || '').trim();
      var mR = datosR[codR] || {};
      var celda = {};
      if (iEstR >= 0 && !String(valsR[i][iEstR] || '').trim())
        celda[iEstR + 1] = mR.estado || 'activo'; // fallback: activo
      if (iNotR >= 0 && !String(valsR[i][iNotR] || '').trim() && mR.notas)
        celda[iNotR + 1] = mR.notas;
      if (iFecR >= 0 && !String(valsR[i][iFecR] || '').trim())
        celda[iFecR + 1] = ahora_();
      var colsR = Object.keys(celda).map(Number);
      if (colsR.length) {
        var minR = Math.min.apply(null, colsR), maxR = Math.max.apply(null, colsR);
        var filaVals = valsR[i].slice(minR - 1, maxR);
        colsR.forEach(function (c) { filaVals[c - minR] = celda[c]; });
        hr.getRange(i + 1, minR, 1, maxR - minR + 1).setValues([filaVals]);
        reparados++;
      }
    }
    /* Limpieza final: la version pre-fix dejo encabezados duplicados
       'estado/notas/fecha_actualizacion' en las columnas 17-19 (escritos por
       hoja() con el esquema viejo). Se renombran a foto_2/3/4 SOLO si la
       columna entera esta vacia (nunca se pisan datos). */
    var encF = hr.getRange(1, 1, 1, ENC_PROD.length).getValues()[0].map(String);
    ['foto_2', 'foto_3', 'foto_4'].forEach(function (nombreF, ixF) {
      var colF = ENC_PROD.length - 3 + ixF + 1; // 17, 18, 19
      if (encF[colF - 1] !== nombreF) {
        var nFilasF = Math.max(hr.getLastRow() - 1, 1);
        var vaciaF = hr.getRange(2, colF, nFilasF, 1).getValues()
          .every(function (filaF) { return !String(filaF[0] || '').trim(); });
        if (vaciaF) hr.getRange(1, colF).setValue(nombreF);
        else log_('reparar_bloqueado', 'col ' + colF + ' (' + nombreF + ') tiene datos; no se renombro');
      }
    });
    log_('reparar_esquema', reparados + ' filas reparadas');
    return json({ ok: true, reparados: reparados, filas: valsR.length - 1 });
  });

  /* ---------- Actualizacion de precios/costos por lote (FASE 1) ----------
     Dos pasadas: primero se valida TODO, despues se escribe (si un precio
     es invalido no se actualiza nada). Columnas resueltas por nombre de
     encabezado, no por posicion. */
  if (tipo === 'update_precios') return conLock(function () {
    var itemsP = data.items || [];
    if (!itemsP.length) throw AdisError('VALIDACION', 'No hay precios para actualizar.');
    if (itemsP.length > 200) throw AdisError('VALIDACION', 'Máximo 200 productos por actualización.');
    var hp = hoja(SHEET_PRODUCTS, ENC_PROD);
    var valores = hp.getDataRange().getValues();
    var enc = valores[0].map(String);
    var colId = enc.indexOf('id'), colPrecio = enc.indexOf('precio'),
        colCosto = enc.indexOf('costo'), colFecha = enc.indexOf('fecha_actualizacion');
    // pasada 1: validar y localizar filas
    var plan = [];
    itemsP.forEach(function (it) {
      var filaP = null;
      for (var i = 1; i < valores.length; i++) {
        if (String(valores[i][colId]) === String(it.id)) { filaP = i + 1; break; }
      }
      if (!filaP) return; // producto inexistente: se omite (se reporta en actualizados)
      if (it.precio !== undefined && it.precio !== null && it.precio !== '') {
        var pr = Number(it.precio);
        if (!isFinite(pr) || pr < 0) throw AdisError('VALIDACION', 'Precio inválido (debe ser >= 0).');
      }
      if (it.costo !== undefined && it.costo !== null && it.costo !== '') {
        var co = Number(it.costo);
        if (!isFinite(co) || co < 0) throw AdisError('VALIDACION', 'Costo inválido (debe ser >= 0).');
      }
      plan.push({ fila: filaP, precio: it.precio, costo: it.costo });
    });
    // pasada 2: escribir
    plan.forEach(function (paso) {
      if (paso.precio !== undefined && paso.precio !== null && paso.precio !== '')
        hp.getRange(paso.fila, colPrecio + 1).setValue(Number(paso.precio));
      if (paso.costo !== undefined && paso.costo !== null && paso.costo !== '')
        hp.getRange(paso.fila, colCosto + 1).setValue(Number(paso.costo));
      hp.getRange(paso.fila, colFecha + 1).setValue(ahora_());
    });
    log_('precios_actualizados', plan.length + ' productos');
    return json({ ok: true, actualizados: plan.length });
  });

  if (tipo === 'delete_product') return conLock(function () {
    var fila = filaPorId(SHEET_PRODUCTS, data.id);
    if (!fila) throw AdisError('NO_ENCONTRADO', 'Producto no encontrado.');
    var hp = ss().getSheetByName(SHEET_PRODUCTS);
    hp.getRange(fila, ENC_PROD.indexOf('estado') + 1).setValue('inactivo'); // baja logica, nunca se borra
    hp.getRange(fila, ENC_PROD.indexOf('fecha_actualizacion') + 1).setValue(ahora_());
    log_('producto_desactivado', String(data.id));
    return json({ ok: true });
  });

  if (tipo === 'restore_product') return conLock(function () {
    var filaR = filaPorId(SHEET_PRODUCTS, data.id);
    if (!filaR) throw AdisError('NO_ENCONTRADO', 'Producto no encontrado.');
    var hpr = ss().getSheetByName(SHEET_PRODUCTS);
    hpr.getRange(filaR, 14).setValue('activo');
    hpr.getRange(filaR, 16).setValue(ahora_());
    log_('producto_recuperado', String(data.id));
    return json({ ok: true });
  });

  /* ---------- Importacion masiva (una sola ejecucion bajo lock) ---------- */
  if (tipo === 'import_productos') return conLock(function () {
    if (data.reset) {
      [SHEET_PRODUCTS, SHEET_STOCK, SHEET_MOVES].forEach(function (n) {
        var h = ss().getSheetByName(n);
        if (h) h.clearContents();
      });
      STOCK_SNAP = null;
      hoja(SHEET_PRODUCTS, ENC_PROD);
      hoja(SHEET_STOCK, ['producto_id', 'almacen_id', 'cantidad']);
      hoja(SHEET_MOVES, ENC_MOV);
      log_('reset_base', 'Pestañas de productos/stock/movimientos reiniciadas');
    }
    var himp = hoja(SHEET_PRODUCTS, ENC_PROD);
    var codigosVistos = {};
    var count = 0, errores = [];
    (data.rows || []).forEach(function (r) {
      if (!r.nombre) return;
      var cod = String(r.codigo || '').trim();
      if (!cod) { errores.push('Sin codigo: ' + r.nombre); return; }
      if (codigosVistos[cod.toLowerCase()]) { errores.push('Duplicado en import: ' + cod); return; }
      codigosVistos[cod.toLowerCase()] = true;
      himp.appendRow([nuevoId(), cod, r.nombre, r.descripcion || '', r.categoria || '', r.subcategoria || '',
        r.proveedor || '', Number(r.costo) || 0, Number(r.precio) || 0, r.unidad || 'pieza',
        Number(r.stock_minimo) || 0, r.moneda || 'MXN', r.foto || '', r.estado || 'activo',
        r.notas || '', ahora_(), r.foto_2 || '', r.foto_3 || '', r.foto_4 || '']);
      count++;
    });
    // Stock por almacen: cada existencia inicial es un MOVIMIENTO trazable (doc IMPORTACION)
    var mapaCodigoId = {}, mapaCodigoNom = {};
    himp.getDataRange().getValues().forEach(function (f, i) {
      if (i === 0) return;
      mapaCodigoId[String(f[1]).toLowerCase()] = String(f[0]);
      mapaCodigoNom[String(f[1]).toLowerCase()] = String(f[2]);
    });
    var stockCount = 0;
    (data.stock || []).forEach(function (s) {
      if (!s.codigo || !s.almacen) return;
      var halm = hoja(SHEET_WAREHOUSES, ['id', 'nombre', 'ubicacion', 'activo']);
      var almRows = halm.getDataRange().getValues();
      var almId = null;
      for (var a = 1; a < almRows.length; a++) {
        if (String(almRows[a][1]).toLowerCase() === String(s.almacen).toLowerCase() && String(almRows[a][3]) !== 'no') {
          almId = String(almRows[a][0]); break;
        }
      }
      if (!almId) { almId = nuevoId(); halm.appendRow([almId, s.almacen, '', 'si']); }
      var clave = String(s.codigo).toLowerCase();
      var prodId = mapaCodigoId[clave];
      if (!prodId) { errores.push('Stock sin producto: ' + s.codigo); return; }
      aplicarMovimiento({ tipo: 'ajuste', producto_id: prodId, producto: mapaCodigoNom[clave],
        almacen_id: almId, almacen: s.almacen, cantidad: Number(s.cantidad) || 0,
        moneda: 'MXN', referencia: 'Importación inicial', notas: 'Carga desde Excel',
        doc_tipo: 'IMPORTACION', doc_id: 'INICIAL' });
      stockCount++;
    });
    log_('importacion_masiva', count + ' productos, ' + stockCount + ' existencias');
    return json({ ok: true, importados: count, stock: stockCount, errores: errores });
  });

  /* ---------- Borrado administrativo de una fila (protegido) ---------- */
  if (tipo === 'delete_row') return conLock(function () {
    var nombreHoja = String(data.sheet || '');
    if (HOJAS_BORRABLES.indexOf(nombreHoja) === -1) {
      throw AdisError('NO_PERMITIDO', 'Esta hoja no admite borrado (histórico protegido).');
    }
    var hb = ss().getSheetByName(nombreHoja);
    var filaB = Number(data.row);
    if (!hb || !isFinite(filaB) || filaB <= 1 || filaB > hb.getLastRow()) {
      throw AdisError('NO_ENCONTRADO', 'Fila no encontrada.');
    }
    hb.deleteRow(filaB);
    log_('fila_eliminada', nombreHoja + ' fila ' + filaB);
    return json({ ok: true });
  });

  /* ---------- Almacenes ---------- */
  if (tipo === 'save_almacen') return conLock(function () {
    if (!String(data.nombre || '').trim()) throw AdisError('VALIDACION', 'El almacén necesita nombre.');
    var ha = hoja(SHEET_WAREHOUSES, ['id', 'nombre', 'ubicacion', 'activo']);
    if (data.id) {
      var va = ha.getDataRange().getValues();
      for (var k = 1; k < va.length; k++) {
        if (String(va[k][0]) === String(data.id)) {
          ha.getRange(k + 1, 1, 1, 4).setValues([[data.id, String(data.nombre).trim(), data.ubicacion || '', 'si']]);
          return json({ ok: true, id: data.id });
        }
      }
      throw AdisError('NO_ENCONTRADO', 'Almacén no encontrado.');
    }
    var ida = nuevoId();
    ha.appendRow([ida, String(data.nombre).trim(), data.ubicacion || '', 'si']);
    return json({ ok: true, id: ida });
  });

  if (tipo === 'delete_almacen') return conLock(function () {
    var filaA = filaPorId(SHEET_WAREHOUSES, data.id);
    if (!filaA) throw AdisError('NO_ENCONTRADO', 'Almacén no encontrado.');
    ss().getSheetByName(SHEET_WAREHOUSES).getRange(filaA, 4).setValue('no');
    return json({ ok: true });
  });

  /* ---------- Entrada / salida / ajuste de inventario ----------
     Simple: producto_id + cantidad (como antes, retrocompatible).
     LOTE: items:[{producto_id, cantidad, costo_unit?}] aplicados todos bajo el
     MISMO lock con folio LOTE-AAAA-NNNN compartido (documento_tipo/documento_id).
     Campos comunes opcionales: fecha (AAAA-MM-DD, no futura), referencia (factura/
     remision), proveedor, moneda, notas y proyecto_id (salida ligada a obra). */
  if (tipo === 'movimiento') return conLock(function () {
    if (TIPOS_MOVIMIENTO.indexOf(data.tipo_mov) === -1) {
      throw AdisError('TIPO_MOVIMIENTO_INVALIDO', 'Tipo de movimiento no permitido: ' + data.tipo_mov);
    }
    var esAjuste = data.tipo_mov === 'ajuste';
    var alm = filasComoObjetos(SHEET_WAREHOUSES).filter(function (a) { return String(a.id) === String(data.almacen_id); })[0] || {};
    if (!alm.id) throw AdisError('NO_ENCONTRADO', 'Almacén no encontrado.');

    // Fecha: la capturada en el formulario (pasado permitido, futuro no)
    var fechaMov = ahora_();
    var fRecibida = validarFecha(data.fecha);
    if (data.fecha && !fRecibida) throw AdisError('VALIDACION', 'Fecha inválida (usa formato AAAA-MM-DD).');
    if (fRecibida && fRecibida > hoy_()) throw AdisError('VALIDACION', 'La fecha del movimiento no puede ser futura.');
    if (fRecibida) fechaMov = fRecibida + ' ' + ahora_().slice(11);

    var monedaMov = validarMoneda(data.moneda);
    var prodsMov = filasComoObjetos(SHEET_PRODUCTS);
    function prodMov(id) {
      return prodsMov.filter(function (p) { return String(p.id) === String(id); })[0] || null;
    }

    // Documento origen: el PROYECTO (obra) tiene prioridad; si no hay proyecto
    // pero es lote multi-producto, documento = LOTE (el folio tambien va en la
    // columna 'lote' de cada movimiento para agruparlos aunque tengan proyecto).
    var loteId = '';
    var itemsMov = (Array.isArray(data.items) && data.items.length) ? data.items : null;
    if (itemsMov) {
      if (esAjuste) throw AdisError('VALIDACION', 'El ajuste solo admite un producto a la vez (cantidad exacta).');
      if (itemsMov.length > 100) throw AdisError('VALIDACION', 'Máximo 100 productos por operación.');
      loteId = siguienteFolio('LOTE', 'folio_lote', 4);
    }
    var docTipo = 'AJUSTE', docId = '';
    if (data.proyecto_id) {
      if (!filaPorId(SHEET_PROJECTS, data.proyecto_id)) throw AdisError('NO_ENCONTRADO', 'Proyecto no encontrado.');
      docTipo = 'PROYECTO'; docId = String(data.proyecto_id);
    } else if (loteId) {
      docTipo = 'LOTE'; docId = loteId;
    }

    // PRE-VALIDACION completa del plan (nada se escribe si algo esta mal)
    var plan = [];
    function planItem(productoId, cantidad, costoItem) {
      var prod = prodMov(productoId);
      if (!prod) throw AdisError('NO_ENCONTRADO', 'Producto no encontrado: ' + productoId);
      var cant = Math.abs(Number(cantidad));
      if (!isFinite(cant) || cant <= 0) throw AdisError('VALIDACION', 'La cantidad debe ser mayor que cero (' + (prod.nombre || productoId) + ').');
      var costo = (costoItem !== undefined && costoItem !== '') ? costoItem : (data.costo_unit || prod.costo || '');
      plan.push({ tipo: data.tipo_mov, producto_id: prod.id, producto: prod.nombre,
        almacen_id: data.almacen_id, almacen: alm.nombre, cantidad: cant,
        costo_unit: costo, moneda: monedaMov, fecha: fechaMov,
        referencia: data.referencia || '', notas: data.notas || '', proveedor: data.proveedor || '',
        lote: loteId, doc_tipo: docTipo, doc_id: docId });
    }
    if (itemsMov) itemsMov.forEach(function (it) { planItem(it.producto_id, it.cantidad, it.costo_unit); });
    else planItem(data.producto_id, data.cantidad, data.costo_unit);

    // Salida: verificar stock TOTAL por producto+almacen ANTES de mover nada
    // (el lote es todo-o-nada: no se descuenta a medias).
    if (data.tipo_mov === 'salida') {
      var consumo = {};
      plan.forEach(function (m) {
        var k = String(m.producto_id) + '|' + String(m.almacen_id);
        consumo[k] = (consumo[k] || 0) + m.cantidad;
      });
      Object.keys(consumo).forEach(function (k) {
        var partes = k.split('|');
        var ant = stockSnapDe(partes[0], partes[1]).cantidad;
        if (ant - consumo[k] < 0) {
          var nom = plan.filter(function (m) { return String(m.producto_id) === partes[0]; })[0].producto;
          throw AdisError('STOCK_INSUFICIENTE', 'Existencia insuficiente de "' + nom + '": hay ' + ant + ', se piden ' + consumo[k] + '.');
        }
      });
    }

    // APLICAR: cada item trazable con su MOV-AAAA-NNNNN; entrada con costo
    // actualiza el ultimo costo del producto (igual que la recepcion de OC).
    var stockNuevo = {};
    plan.forEach(function (m) {
      stockNuevo[String(m.producto_id)] = aplicarMovimiento(m);
      if (m.tipo === 'entrada' && m.costo_unit !== '' && isFinite(Number(m.costo_unit))) {
        var filaP = filaPorId(SHEET_PRODUCTS, m.producto_id);
        if (filaP) {
          var hp = ss().getSheetByName(SHEET_PRODUCTS);
          hp.getRange(filaP, 8).setValue(Number(m.costo_unit)); // ultimo costo
          hp.getRange(filaP, ENC_PROD.indexOf('fecha_actualizacion') + 1).setValue(ahora_());
        }
      }
    });
    log_('movimiento_' + data.tipo_mov + (loteId ? '_lote' : ''),
      (loteId ? loteId + ' · ' : '') +
      plan.map(function (m) { return m.producto + ' x' + m.cantidad; }).join(', ') +
      ' en ' + alm.nombre + (docTipo === 'PROYECTO' ? ' · Proyecto ' + docId : ''));
    var alertasMov = alertasStockBajo();
    notificarAlertasStock('movimiento ' + data.tipo_mov + (loteId ? ' ' + loteId : ''), alertasMov);
    return json({ ok: true, stock_nuevo: stockNuevo, lote: loteId, alertas: alertasMov });
  });

  /* ---------- Traspaso entre almacenes (2026-11-25) ----------
     Multi-producto, todo-o-nada bajo UN lock: pre-valida el stock TOTAL en el
     almacen ORIGEN antes de escribir nada; cada partida genera el par
     salida(origen)+entrada(destino) con doc_tipo TRASPASO y folio TRA-AAAA-NNNN
     compartido. El costo del producto NO cambia (la entrada usa el costo actual).
     Si algo falla a mitad, compensa lo ya aplicado (patron VENTA). */
  if (tipo === 'traspaso') return conLock(function () {
    var almOrig = filasComoObjetos(SHEET_WAREHOUSES).filter(function (a) { return String(a.id) === String(data.almacen_origen_id); })[0] || {};
    if (!almOrig.id) throw AdisError('NO_ENCONTRADO', 'Almacén origen no encontrado.');
    var almDest = filasComoObjetos(SHEET_WAREHOUSES).filter(function (a) { return String(a.id) === String(data.almacen_destino_id); })[0] || {};
    if (!almDest.id) throw AdisError('NO_ENCONTRADO', 'Almacén destino no encontrado.');
    if (String(almOrig.id) === String(almDest.id)) throw AdisError('VALIDACION', 'El almacén origen y el destino deben ser distintos.');

    // Fecha: pasado permitido, futuro no (misma regla que 'movimiento')
    var fechaT = ahora_();
    var fT = validarFecha(data.fecha);
    if (data.fecha && !fT) throw AdisError('VALIDACION', 'Fecha inválida (usa formato AAAA-MM-DD).');
    if (fT && fT > hoy_()) throw AdisError('VALIDACION', 'La fecha del traspaso no puede ser futura.');
    if (fT) fechaT = fT + ' ' + ahora_().slice(11);

    var mapaProdT = {};
    filasComoObjetos(SHEET_PRODUCTS).forEach(function (p) { mapaProdT[String(p.id)] = p; });
    // validarPartidasOC: producto existe, cantidad > 0, sin repetidos, máx 100.
    // costo_unit se fuerza al costo actual del producto: el traspaso NO cambia costos.
    var itemsT = (Array.isArray(data.items) ? data.items : []).map(function (it) {
      var prodT = mapaProdT[String(it.producto_id)] || {};
      return { producto_id: it.producto_id, cantidad: it.cantidad, costo_unit: Number(prodT.costo) || 0 };
    });
    if (!itemsT.length) throw AdisError('VALIDACION', 'El traspaso necesita al menos un producto.');
    var partidasT = validarPartidasOC(itemsT, mapaProdT);

    // PRE-VALIDACION todo-o-nada: stock TOTAL por producto en el ORIGEN antes
    // de mover nada (los items vienen sin duplicados, garantizado arriba).
    partidasT.forEach(function (pt) {
      var antT = stockSnapDe(pt.producto_id, almOrig.id).cantidad;
      if (antT - pt.cantidad < 0) {
        throw AdisError('STOCK_INSUFICIENTE', 'Existencia insuficiente de "' + pt.producto + '" en ' + almOrig.nombre + ': hay ' + antT + ', se piden ' + pt.cantidad + '.');
      }
    });

    var folioT = siguienteFolio('TRA', 'folio_traspaso', 4);
    var refT = 'Traspaso: ' + almOrig.nombre + ' → ' + almDest.nombre;
    var notasT = String(data.notas || '').trim() || 'Traspaso entre almacenes';
    var monedaT = validarMoneda(data.moneda);
    var aplicadosT = []; // rastro para compensar si algo falla a mitad
    var stockNuevoT = {};
    try {
      partidasT.forEach(function (pt) {
        var baseT = { producto_id: pt.producto_id, producto: pt.producto,
          cantidad: pt.cantidad, costo_unit: pt.costo_unit, moneda: monedaT,
          fecha: fechaT, referencia: refT, notas: notasT,
          doc_tipo: 'TRASPASO', doc_id: folioT };
        aplicarMovimiento(Object.assign({ tipo: 'salida', almacen_id: almOrig.id, almacen: almOrig.nombre }, baseT));
        aplicadosT.push({ tipo: 'salida', m: baseT, almacen_id: almOrig.id, almacen: almOrig.nombre });
        stockNuevoT[String(pt.producto_id)] = aplicarMovimiento(Object.assign({ tipo: 'entrada', almacen_id: almDest.id, almacen: almDest.nombre }, baseT));
        aplicadosT.push({ tipo: 'entrada', m: baseT, almacen_id: almDest.id, almacen: almDest.nombre });
      });
    } catch (errT) {
      aplicadosT.reverse().forEach(function (a) {
        try {
          aplicarMovimiento({ tipo: a.tipo === 'salida' ? 'entrada' : 'salida',
            producto_id: a.m.producto_id, producto: a.m.producto,
            almacen_id: a.almacen_id, almacen: a.almacen,
            cantidad: a.m.cantidad, costo_unit: '', moneda: a.m.moneda, fecha: a.m.fecha,
            referencia: 'Reversión ' + folioT, notas: 'Compensación por error en traspaso',
            doc_tipo: 'COMPENSACION', doc_id: folioT });
        } catch (eCT) {
          log_('error_compensacion', folioT + ' · ' + String((eCT && eCT.message) || eCT).slice(0, 200));
        }
      });
      throw errT;
    }
    log_('traspaso', folioT + ' · ' + partidasT.length + ' partida(s) · ' + almOrig.nombre + ' → ' + almDest.nombre);
    var alertasT = alertasStockBajo();
    notificarAlertasStock('traspaso ' + folioT, alertasT);
    return json({ ok: true, folio: folioT, stock_nuevo: stockNuevoT, alertas: alertasT });
  });

  /* ---------- Venta (atomica bajo lock + compensacion best-effort) ----------
     Sheets no tiene transacciones ACID: la estrategia es (1) hacer TODA la
     validacion antes de escribir, (2) aplicar movimientos + venta dentro de
     un solo lock, y (3) si algo falla despues de mover stock, revertir cada
     movimiento aplicado (COMPENSACION) y registrarlo en el Log. Limite
     documentado: si la compensacion tambien falla (causa externa, p.ej.
     cuota de Google), el Log queda con 'error_compensacion' para correccion
     manual. */
  if (tipo === 'venta') return conLock(function () {
    var almacenV = filasComoObjetos(SHEET_WAREHOUSES)
      .filter(function (a) { return String(a.id) === String(data.almacen_id); })[0] || {};
    if (!almacenV.id) throw AdisError('VALIDACION', 'Selecciona un almacén válido.');
    // FASE 4: vinculos opcionales con cliente y proyecto (validados)
    var clienteIdV = data.cliente_id ? String(data.cliente_id) : '';
    if (clienteIdV && !filaPorId(SHEET_CLIENTS, clienteIdV)) throw AdisError('NO_ENCONTRADO', 'Cliente no encontrado.');
    var proyectoIdV = data.proyecto_id ? String(data.proyecto_id) : '';
    if (proyectoIdV && !filaPorId(SHEET_PROJECTS, proyectoIdV)) throw AdisError('NO_ENCONTRADO', 'Proyecto no encontrado.');
    var items = data.items || [];
    if (!items.length) throw AdisError('VALIDACION', 'La venta necesita al menos un producto.');

    var prods = filasComoObjetos(SHEET_PRODUCTS);
    var mapaProd = {};
    prods.forEach(function (p) { mapaProd[String(p.id)] = p; });

    // Validacion completa ANTES de tocar nada (incluye agregacion por producto)
    var agregados = {};
    items.forEach(function (it) {
      var p = mapaProd[String(it.producto_id)];
      if (!p) throw AdisError('NO_ENCONTRADO', 'Producto no encontrado: ' + it.producto_id);
      var cant = Number(it.cantidad);
      if (!isFinite(cant) || cant <= 0) throw AdisError('VALIDACION', 'Cantidad inválida para ' + p.nombre + '.');
      agregados[String(p.id)] = (agregados[String(p.id)] || 0) + cant;
    });
    Object.keys(agregados).forEach(function (pid) {
      var disponible = stockSnapDe(pid, data.almacen_id).cantidad;
      if (disponible < agregados[pid]) {
        var nom = (mapaProd[pid] || {}).nombre || pid;
        throw AdisError('STOCK_INSUFICIENTE',
          'Stock insuficiente de "' + nom + '": hay ' + disponible + ', se piden ' + agregados[pid] + '.');
      }
    });

    var fechaV = validarFecha(data.fecha) || hoy_();
    var folioV = siguienteFolio('VEN', 'folio_venta', 4);
    var ventaId = nuevoId();
    var aplicados = [];
    try {
      var tc = Number(data.tipo_cambio) || Number(cfg('tipo_cambio', '18.5')) || 1;
      var monedaV = validarMoneda(data.moneda || cfg('moneda_base', 'MXN'));
      // FIX 2026-11-26 (venta USD): el COSTO de cada partida esta expresado en
      // la moneda DEL PRODUCTO (p.moneda), no en la de la venta. Antes se
      // convertia el costo total con monedaV y una venta en USD inflaba el
      // costo x tipo_cambio (utilidad negativa falsa: VEN-2026-0002 reporto
      // -18,685 cuando la real era +2,315). Se convierte por partida con la
      // moneda del producto; el total de la venta si va con monedaV.
      var total = 0, costoBase = 0, nombres = [];
      items.forEach(function (it) {
        var p = mapaProd[String(it.producto_id)];
        var precio = Number(it.precio);
        if (!isFinite(precio) || precio < 0) precio = Number(p.precio) || 0;
        var costo = Number(p.costo) || 0;
        var monedaP = validarMoneda(p.moneda); // moneda del COSTO del producto
        var cant = Number(it.cantidad);
        total += precio * cant;
        costoBase += aBase(costo * cant, monedaP, tc);
        nombres.push(p.nombre + ' x' + cant);
        aplicarMovimiento({ tipo: 'salida', producto_id: p.id, producto: p.nombre,
          almacen_id: data.almacen_id, almacen: almacenV.nombre, cantidad: cant,
          costo_unit: costo, moneda: monedaP,
          referencia: 'Venta ' + folioV, notas: data.cliente || '',
          doc_tipo: 'VENTA', doc_id: folioV });
        aplicados.push({ p: p, cant: cant, costo: costo, moneda: monedaP });
      });
      var totalBase = aBase(total, monedaV, tc);
      hoja(SHEET_SALES, ENC_VENTAS).appendRow([fechaV, data.cliente || '', almacenV.nombre, nombres.join(' | '),
        total, monedaV, tc, totalBase, costoBase, totalBase - costoBase, data.notas || '',
        ventaId, folioV, USUARIO_ACTUAL, clienteIdV, proyectoIdV, 'PENDIENTE', String(data.almacen_id),
        JSON.stringify(items.map(function (it2) {
          var p2 = mapaProd[String(it2.producto_id)] || {};
          return { producto_id: p2.id || it2.producto_id, producto: p2.nombre || '', cantidad: Number(it2.cantidad) || 0 };
        }))]);
      log_('venta_registrada', folioV + ' · ' + (data.cliente || 'mostrador') + ' · ' + items.length + ' items');
      var alertasV = alertasStockBajo();
      notificarAlertasStock('venta ' + folioV, alertasV);
      return json({ ok: true, id: ventaId, folio: folioV, total: total, utilidad: totalBase - costoBase, alertas: alertasV });
    } catch (errV) {
      // Compensacion: revertir el stock movido para no dejar venta a medias.
      aplicados.forEach(function (a) {
        try {
          aplicarMovimiento({ tipo: 'entrada', producto_id: a.p.id, producto: a.p.nombre,
            almacen_id: data.almacen_id, almacen: almacenV.nombre, cantidad: a.cant,
            costo_unit: a.costo, moneda: a.moneda,
            referencia: 'Reversión ' + folioV, notas: 'Compensación por error al registrar la venta',
            doc_tipo: 'COMPENSACION', doc_id: folioV });
        } catch (eC) {
          log_('error_compensacion', folioV + ' · ' + String((eC && eC.message) || eC).slice(0, 200));
        }
      });
      throw errV;
    }
  });

  /* ---------- Gasto ---------- */
  // ETAPA 2: entrada de mercancia de un gasto (naturaleza=inventario) al stock.
  // Un MOV de entrada por partida vinculado al folio GAS- (doc_tipo GASTO),
  // actualiza el ultimo costo del producto y marca el gasto (cols 14/15).
  // Precondicion: conLock. Idempotente: rechaza si el folio ya tiene entradas.
  // Usada por 'gasto' (items_inventario al capturar) y 'gasto_inventario'
  // (gastos existentes, p.ej. carga retroactiva). NO toca montos ni pagos.
  // proveedor (opcional, 5to param, 2026-11-25): va a la columna 'proveedor'
  // del MOVIMIENTO para que el kardex del producto lo muestre directo.
  function aplicarEntradaInvGasto(hG, filaG, almacenId, itemsIn, proveedor) {
    hoja(SHEET_EXPENSES, ENC_GASTOS); // ETAPA 2: garantizar cols 14/15 antes de escribir
    var folioG = String(hG.getRange(filaG, 10).getValue());
    var yaHay = filasComoObjetos(SHEET_MOVES).some(function (m) {
      return String(m.documento_tipo) === 'GASTO' && String(m.documento_id) === folioG;
    });
    if (yaHay) throw AdisError('NO_PERMITIDO', 'El gasto ' + folioG + ' ya tiene entradas de inventario registradas.');
    var almG = filasComoObjetos(SHEET_WAREHOUSES).filter(function (a) { return String(a.id) === String(almacenId); })[0] || {};
    if (!almG.id) throw AdisError('NO_ENCONTRADO', 'Almacén destino no encontrado.');
    var mapaProdG = {};
    filasComoObjetos(SHEET_PRODUCTS).forEach(function (p) { mapaProdG[String(p.id)] = p; });
    // costo_unit opcional por partida: si falta, toma el ultimo costo del producto
    var itemsNorm = (itemsIn || []).map(function (it) {
      var prod = mapaProdG[String(it.producto_id)] || {};
      return { producto_id: it.producto_id, cantidad: it.cantidad,
        costo_unit: (it.costo_unit !== undefined && it.costo_unit !== '') ? it.costo_unit : (Number(prod.costo) || 0) };
    });
    var partidasG = validarPartidasOC(itemsNorm, mapaProdG);
    var fechaGI = String(hG.getRange(filaG, 1).getValue());
    var monedaGI = String(hG.getRange(filaG, 5).getValue()) || cfg('moneda_base', 'MXN');
    var descGI = String(hG.getRange(filaG, 3).getValue()) || '';
    var stockNuevoG = {};
    partidasG.forEach(function (pt) {
      stockNuevoG[String(pt.producto_id)] = aplicarMovimiento({ tipo: 'entrada',
        producto_id: pt.producto_id, producto: pt.producto, almacen_id: almG.id, almacen: almG.nombre,
        cantidad: pt.cantidad, costo_unit: pt.costo_unit, moneda: monedaGI, fecha: fechaGI,
        referencia: 'Gasto ' + folioG, notas: 'Entrada de mercancía · ' + descGI.slice(0, 120),
        proveedor: proveedor || '',
        doc_tipo: 'GASTO', doc_id: folioG });
      var filaProdG = filaPorId(SHEET_PRODUCTS, pt.producto_id);
      if (filaProdG) {
        var hpG = ss().getSheetByName(SHEET_PRODUCTS);
        hpG.getRange(filaProdG, 8).setValue(pt.costo_unit); // ultimo costo
        hpG.getRange(filaProdG, ENC_PROD.indexOf('fecha_actualizacion') + 1).setValue(ahora_());
      }
    });
    hG.getRange(filaG, 14).setValue('SI');
    hG.getRange(filaG, 15).setValue(JSON.stringify(partidasG));
    log_('gasto_inventario', folioG + ' · ' + partidasG.length + ' entradas en ' + almG.nombre);
    return stockNuevoG;
  }

  if (tipo === 'gasto') return conLock(function () {
    var categoria = String(data.categoria || '').trim();
    if (!categoria) throw AdisError('VALIDACION', 'El gasto necesita una categoría.');
    var monto = Number(data.monto);
    if (!isFinite(monto) || monto <= 0) throw AdisError('VALIDACION', 'El monto debe ser mayor que cero.');
    var monedaG = validarMoneda(data.moneda || cfg('moneda_base', 'MXN'));
    var tcg = Number(data.tipo_cambio) || Number(cfg('tipo_cambio', '18.5')) || 1;
    var fechaG = validarFecha(data.fecha) || hoy_();
    var naturalezaG = validarNaturaleza(data.naturaleza); // FASE 1 (default seguro: por_clasificar)
    // ETAPA 2: si pide entrada a inventario, la naturaleza debe ser 'inventario'
    var quiereInv = (Array.isArray(data.items_inventario) && data.items_inventario.length) || false;
    if (quiereInv && naturalezaG !== 'inventario') {
      throw AdisError('VALIDACION', 'Para entrar mercancía a inventario la naturaleza debe ser "inventario".');
    }
    if (quiereInv) { // pre-validar TODO antes de crear el gasto (sin folios ni filas huérfanas)
      var almPrev = filasComoObjetos(SHEET_WAREHOUSES).filter(function (a) { return String(a.id) === String(data.almacen_id); })[0] || {};
      if (!almPrev.id) throw AdisError('NO_ENCONTRADO', 'Almacén destino no encontrado.');
      var mapaPrev = {};
      filasComoObjetos(SHEET_PRODUCTS).forEach(function (p) { mapaPrev[String(p.id)] = p; });
      var itemsPrev = data.items_inventario.map(function (it) {
        var prod = mapaPrev[String(it.producto_id)] || {};
        return { producto_id: it.producto_id, cantidad: it.cantidad,
          costo_unit: (it.costo_unit !== undefined && it.costo_unit !== '') ? it.costo_unit : (Number(prod.costo) || 0) };
      });
      validarPartidasOC(itemsPrev, mapaPrev);
    }
    var folioG = siguienteFolio('GAS', 'folio_gasto', 4);
    var idG = nuevoId();
    var hGastos = hoja(SHEET_EXPENSES, ENC_GASTOS);
    hGastos.appendRow([fechaG, categoria, data.descripcion || '',
      monto, monedaG, tcg, aBase(monto, monedaG, tcg), idG, USUARIO_ACTUAL, folioG, 'ACTIVA', 0, naturalezaG]);
    var stockNuevoInv = null;
    if (quiereInv) {
      stockNuevoInv = aplicarEntradaInvGasto(ss().getSheetByName(SHEET_EXPENSES),
        hGastos.getLastRow(), data.almacen_id, data.items_inventario, data.proveedor);
    }
    log_('gasto_registrado', folioG + ' · ' + categoria + ' - ' + monto + ' ' + monedaG + ' · ' + naturalezaG +
      (quiereInv ? ' · entrada a inventario' : ''));
    return json({ ok: true, folio: folioG, id: idG, stock_nuevo: stockNuevoInv });
  });

  // FASE 5: pago parcial/total de un gasto (gasto != pago; flujo de efectivo real)
  if (tipo === 'gasto_pago' || tipo === 'registrar_pago') return conLock(function () {
    var filaGP = filaPorId(SHEET_EXPENSES, data.gasto_id);
    if (!filaGP) throw AdisError('NO_ENCONTRADO', 'Gasto no encontrado.');
    var hGP = ss().getSheetByName(SHEET_EXPENSES);
    var estadoGP = String(hGP.getRange(filaGP, 11).getValue()) || 'ACTIVA';
    if (estadoGP === 'CANCELADA') throw AdisError('NO_PERMITIDO', 'El gasto está cancelado; no admite pagos.');
    var folioGP = String(hGP.getRange(filaGP, 10).getValue()) || '';
    var monedaGP = String(hGP.getRange(filaGP, 5).getValue()) || 'MXN';
    var tcgGP = Number(hGP.getRange(filaGP, 6).getValue()) || 1;
    var montoP = Number(data.monto);
    if (!isFinite(montoP) || montoP <= 0) throw AdisError('VALIDACION', 'El monto del pago debe ser mayor que cero.');
    var monedaP = validarMoneda(data.moneda || monedaGP);
    var tcP = Number(data.tipo_cambio) || Number(cfg('tipo_cambio', '18.5')) || 1;
    var pagadoPrev = 0, pagadoPrevBase = 0;
    filasComoObjetos(SHEET_PAGOS).forEach(function (p) {
      if (String(p.gasto_id) === String(data.gasto_id)) {
        pagadoPrevBase += Number(p.monto_base) || 0;
        if (String(p.moneda) === monedaGP) pagadoPrev += Number(p.monto) || 0;
      }
    });
    var totalBaseGP = Number(hGP.getRange(filaGP, 7).getValue()) || 0;
    var montoBaseP = aBase(montoP, monedaP, tcP);
    if (pagadoPrevBase + montoBaseP > totalBaseGP + 0.001) {
      throw AdisError('VALIDACION', 'El pago excede el saldo pendiente del gasto ' + folioGP + '.');
    }
    var folioP = siguienteFolio('PAG', 'folio_pago', 4);
    hoja(SHEET_PAGOS, ENC_PAGOS).appendRow([nuevoId(), folioP, String(data.gasto_id), folioGP,
      String(hGP.getRange(filaGP, 2).getValue()), validarFecha(data.fecha) || hoy_(),
      montoP, monedaP, montoBaseP, data.metodo || '', data.notas || '', USUARIO_ACTUAL]);
    // columna pagado en la moneda del gasto (si el pago es en otra moneda, equivalente aproximado)
    var sumaPagado = pagadoPrev + (String(monedaP) === monedaGP ? montoP : (tcgGP ? montoBaseP / tcgGP : montoBaseP));
    hGP.getRange(filaGP, 12).setValue(Math.round(sumaPagado * 100) / 100);
    var estadoPagoGP = (pagadoPrevBase + montoBaseP >= totalBaseGP - 0.001 && totalBaseGP > 0) ? 'PAGADA' : 'PARCIAL';
    log_('pago_registrado', folioP + ' · ' + folioGP + ' · ' + montoP + ' ' + monedaP + ' · ' + estadoPagoGP);
    return json({ ok: true, folio: folioP, estado_pago: estadoPagoGP });
  });

  // FASE 5: cancelar gasto (baja logica; nunca borrado fisico ni con pagos)
  if (tipo === 'gasto_cancelar') return conLock(function () {
    var filaGC = filaPorId(SHEET_EXPENSES, data.id);
    if (!filaGC) throw AdisError('NO_ENCONTRADO', 'Gasto no encontrado.');
    var hGC = ss().getSheetByName(SHEET_EXPENSES);
    if (String(hGC.getRange(filaGC, 11).getValue()) === 'CANCELADA') return json({ ok: true, ya_cancelada: true });
    var pagadoGC = 0;
    filasComoObjetos(SHEET_PAGOS).forEach(function (p) {
      if (String(p.gasto_id) === String(data.id)) pagadoGC += Number(p.monto_base) || 0;
    });
    if (pagadoGC > 0.001) throw AdisError('NO_PERMITIDO', 'El gasto tiene pagos registrados; no puede cancelarse (los pagos son efectivo ya salido).');
    hGC.getRange(filaGC, 11).setValue('CANCELADA');
    log_('gasto_cancelado', 'id=' + (data.id || ''));
    return json({ ok: true });
  });

  // Edicion de un gasto capturado (categoria, monto, descripcion, fecha, moneda).
  // No aplica a cancelados; el monto nunca puede quedar por debajo de lo pagado.
  if (tipo === 'gasto_editar') return conLock(function () {
    hoja(SHEET_EXPENSES, ENC_GASTOS); // FASE 1: garantizar columna naturaleza
    var filaE = filaPorId(SHEET_EXPENSES, data.id);
    if (!filaE) throw AdisError('NO_ENCONTRADO', 'Gasto no encontrado.');
    var hE = ss().getSheetByName(SHEET_EXPENSES);
    if (String(hE.getRange(filaE, 11).getValue()) === 'CANCELADA') throw AdisError('NO_PERMITIDO', 'El gasto está cancelado; no puede editarse.');
    var categoriaE = String(data.categoria || '').trim();
    if (!categoriaE) throw AdisError('VALIDACION', 'El gasto necesita una categoría.');
    var montoE = Number(data.monto);
    if (!isFinite(montoE) || montoE <= 0) throw AdisError('VALIDACION', 'El monto debe ser mayor que cero.');
    var monedaE = validarMoneda(data.moneda || hE.getRange(filaE, 5).getValue() || 'MXN');
    var fechaE = validarFecha(data.fecha) || String(hE.getRange(filaE, 1).getValue());
    // FASE 0: nunca reescribir el historico. El tipo de cambio y monto_base
    // originales se conservan salvo que cambie monto o moneda; en ese caso se
    // recalcula con el TC original del registro (o uno explicito) y se deja
    // constancia en la bitacora.
    var montoOrigE = Number(hE.getRange(filaE, 4).getValue());
    var monedaOrigE = String(hE.getRange(filaE, 5).getValue()) || 'MXN';
    var tcOrigE = Number(hE.getRange(filaE, 6).getValue()) || Number(cfg('tipo_cambio', '18.5')) || 1;
    var cambioMontarioE = (montoE !== montoOrigE) || (monedaE !== monedaOrigE);
    var tcE = cambioMontarioE ? (Number(data.tipo_cambio) || tcOrigE) : tcOrigE;
    var montoBaseOrigE = Number(hE.getRange(filaE, 7).getValue()) || 0;
    var montoBaseE = cambioMontarioE ? aBase(montoE, monedaE, tcE) : montoBaseOrigE;
    var pagadoBaseE = 0;
    filasComoObjetos(SHEET_PAGOS).forEach(function (p) {
      if (String(p.gasto_id) === String(data.id)) pagadoBaseE += Number(p.monto_base) || 0;
    });
    if (pagadoBaseE > montoBaseE + 0.001) {
      throw AdisError('VALIDACION', 'El monto no puede ser menor a lo ya pagado (' + pagadoBaseE.toFixed(2) + ' ' + cfg('moneda_base', 'MXN') + ').');
    }
    hE.getRange(filaE, 1).setValue(fechaE);
    hE.getRange(filaE, 2).setValue(categoriaE);
    hE.getRange(filaE, 3).setValue(String(data.descripcion || '').slice(0, 300));
    hE.getRange(filaE, 4).setValue(montoE);
    hE.getRange(filaE, 5).setValue(monedaE);
    hE.getRange(filaE, 6).setValue(tcE);
    hE.getRange(filaE, 7).setValue(montoBaseE);
    if (data.naturaleza) hE.getRange(filaE, 13).setValue(validarNaturaleza(data.naturaleza)); // FASE 1
    log_('gasto_editado', String(hE.getRange(filaE, 10).getValue()) + ' · ' + categoriaE + ' · ' + montoE + ' ' + monedaE +
      (cambioMontarioE ? ' · monto_base recalculado (TC ' + tcE + ')' : ''));
    return json({ ok: true });
  });

  // FASE 1: reclasificar solo la naturaleza financiera de un gasto (operativo,
  // costo_directo, inventario, inversion, retiro, por_clasificar). No toca
  // montos, fechas ni folios; queda en la bitacora. Uso: revision historica.
  if (tipo === 'gasto_clasificar') return conLock(function () {
    hoja(SHEET_EXPENSES, ENC_GASTOS); // FASE 1: garantizar encabezado antes de escribir col 13
    var filaCl = filaPorId(SHEET_EXPENSES, data.id);
    if (!filaCl) throw AdisError('NO_ENCONTRADO', 'Gasto no encontrado.');
    var hCl = ss().getSheetByName(SHEET_EXPENSES);
    if (String(hCl.getRange(filaCl, 11).getValue()) === 'CANCELADA') throw AdisError('NO_PERMITIDO', 'El gasto está cancelado.');
    var natCl = validarNaturaleza(data.naturaleza);
    var natAntCl = validarNaturaleza(hCl.getRange(filaCl, 13).getValue());
    hCl.getRange(filaCl, 13).setValue(natCl);
    log_('gasto_clasificado', String(hCl.getRange(filaCl, 10).getValue()) + ' · ' + natAntCl + ' → ' + natCl);
    return json({ ok: true, folio: hCl.getRange(filaCl, 10).getValue(), naturaleza: natCl });
  });

  // ETAPA 2: registrar en el stock la mercancia de un gasto EXISTENTE
  // (naturaleza=inventario). Mismo camino que al capturar: entradas MOV-
  // vinculadas al folio GAS-, actualizacion de ultimo costo y marca cols 14/15.
  // Idempotente: un gasto solo admite una entrada de inventario.
  if (tipo === 'gasto_inventario') return conLock(function () {
    hoja(SHEET_EXPENSES, ENC_GASTOS); // ETAPA 2: garantizar cols 14/15
    var filaGI = filaPorId(SHEET_EXPENSES, data.id);
    if (!filaGI) throw AdisError('NO_ENCONTRADO', 'Gasto no encontrado.');
    var hGI = ss().getSheetByName(SHEET_EXPENSES);
    if (String(hGI.getRange(filaGI, 11).getValue()) === 'CANCELADA') throw AdisError('NO_PERMITIDO', 'El gasto está cancelado.');
    if (validarNaturaleza(hGI.getRange(filaGI, 13).getValue()) !== 'inventario') {
      throw AdisError('NO_PERMITIDO', 'Solo los gastos con naturaleza "inventario" admiten entrada a stock (reclasifícalo primero con gasto_clasificar).');
    }
    var stockGI = aplicarEntradaInvGasto(hGI, filaGI, data.almacen_id, data.items || data.items_inventario, data.proveedor);
    return json({ ok: true, folio: String(hGI.getRange(filaGI, 10).getValue()), stock_nuevo: stockGI });
  });

  // Edicion de un ingreso capturado a mano (sin venta ligada).
  if (tipo === 'ingreso_editar') return conLock(function () {
    hoja(SHEET_COBROS, ENC_COBROS); // ETAPA 1: garantizar columna categoria
    var filaI = filaPorId(SHEET_COBROS, data.id);
    if (!filaI) throw AdisError('NO_ENCONTRADO', 'Ingreso no encontrado.');
    var hI = ss().getSheetByName(SHEET_COBROS);
    if (String(hI.getRange(filaI, 3).getValue())) throw AdisError('NO_PERMITIDO', 'Este cobro pertenece a una venta; no puede editarse aquí.');
    var conceptoI = String(data.concepto || '').trim();
    if (!conceptoI) throw AdisError('VALIDACION', 'El ingreso necesita un concepto.');
    var montoI = Number(data.monto);
    if (!isFinite(montoI) || montoI <= 0) throw AdisError('VALIDACION', 'El monto debe ser mayor que cero.');
    var monedaI = validarMoneda(data.moneda || hI.getRange(filaI, 9).getValue() || 'MXN');
    var fechaI = validarFecha(data.fecha) || String(hI.getRange(filaI, 7).getValue());
    // FASE 0: conservar monto_base si no cambia monto/moneda (no reescribir
    // historico con el TC actual). Si cambia, recalcular con TC explicito o el
    // de Config, dejando constancia en bitacora.
    var montoOrigI = Number(hI.getRange(filaI, 8).getValue());
    var monedaOrigI = String(hI.getRange(filaI, 9).getValue()) || 'MXN';
    var cambioMontarioI = (montoI !== montoOrigI) || (monedaI !== monedaOrigI);
    var tcI = Number(data.tipo_cambio) || Number(cfg('tipo_cambio', '18.5')) || 1;
    var montoBaseI = cambioMontarioI ? aBase(montoI, monedaI, tcI) : (Number(hI.getRange(filaI, 10).getValue()) || 0);
    hI.getRange(filaI, 5).setValue(conceptoI);
    hI.getRange(filaI, 7).setValue(fechaI);
    hI.getRange(filaI, 8).setValue(montoI);
    hI.getRange(filaI, 9).setValue(monedaI);
    hI.getRange(filaI, 10).setValue(montoBaseI);
    hI.getRange(filaI, 11).setValue(data.metodo || '');
    hI.getRange(filaI, 12).setValue(String(data.notas || '').slice(0, 300));
    hI.getRange(filaI, 14).setValue(validarTipoIngreso(data.tipo_ingreso)); // FASE 1: vocabulario amplio
    if (data.categoria !== undefined) hI.getRange(filaI, 15).setValue(String(data.categoria || '').slice(0, 60)); // ETAPA 1
    log_('ingreso_editado', String(hI.getRange(filaI, 2).getValue()) + ' · ' + conceptoI + ' · ' + montoI + ' ' + monedaI +
      (cambioMontarioI ? ' · monto_base recalculado (TC ' + tcI + ')' : ''));
    return json({ ok: true });
  });

  /* ---------- Gastos fijos (programados: renta, internet, nómina...) ----------
     Se repiten semanal/quincenal/mensual/anual. El panel alerta los vencimientos
     (calculo 100% cliente, sin triggers). "generar" crea un gasto GAS- normal
     (queda por pagar, se liquida con el flujo Pagar existente) y programa la
     siguiente ocurrencia. */
  if (tipo === 'gasto_fijo') return conLock(function () {
    var hF = hoja(SHEET_GASTOS_FIJOS, ENC_GASTOS_FIJOS);
    var FRECUENCIAS = ['semanal', 'quincenal', 'mensual', 'anual'];
    var TZ = 'America/Hermosillo';
    function parseF(fecha) {
      var p = String(fecha).split('-');
      return new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]), 12); // mediodia: sin corrimientos DST
    }
    function unPaso(d, frec) {
      if (frec === 'semanal') d.setDate(d.getDate() + 7);
      else if (frec === 'quincenal') d.setDate(d.getDate() + 14);
      else if (frec === 'mensual') d.setMonth(d.getMonth() + 1);
      else d.setFullYear(d.getFullYear() + 1);
      return d;
    }
    // Primera fecha > hoy empezando desde `desde` (si `desde` ya pasó, salta hasta el futuro)
    function siguienteOcurrencia(desde, frec) {
      var d = parseF(desde), hoyMs = parseF(hoy_()).getTime(), guard = 500;
      while (d.getTime() <= hoyMs && guard-- > 0) unPaso(d, frec);
      return Utilities.formatDate(d, TZ, 'yyyy-MM-dd');
    }

    if (data.accion === 'quitar') {
      var filaQ = filaPorId(SHEET_GASTOS_FIJOS, data.id);
      if (!filaQ) throw AdisError('NO_ENCONTRADO', 'Gasto fijo no encontrado.');
      if (String(hF.getRange(filaQ, 9).getValue()) === 'CANCELADA') return json({ ok: true, ya_cancelada: true });
      hF.getRange(filaQ, 9).setValue('CANCELADA');
      log_('gasto_fijo_cancelado', String(hF.getRange(filaQ, 2).getValue()));
      return json({ ok: true });
    }

    if (data.accion === 'generar') {
      var filaGf = filaPorId(SHEET_GASTOS_FIJOS, data.id);
      if (!filaGf) throw AdisError('NO_ENCONTRADO', 'Gasto fijo no encontrado.');
      if (String(hF.getRange(filaGf, 9).getValue()) === 'CANCELADA') throw AdisError('NO_PERMITIDO', 'El gasto fijo está cancelado.');
      var conceptoGf = String(hF.getRange(filaGf, 2).getValue() || '').trim();
      var categoriaGf = String(hF.getRange(filaGf, 3).getValue() || '').trim() || 'Gastos fijos';
      var montoGf = Number(hF.getRange(filaGf, 4).getValue());
      if (!isFinite(montoGf) || montoGf <= 0) throw AdisError('VALIDACION', 'El gasto fijo no tiene un monto válido.');
      var monedaGf = validarMoneda(hF.getRange(filaGf, 5).getValue() || cfg('moneda_base', 'MXN'));
      var frecGf = String(hF.getRange(filaGf, 6).getValue() || 'mensual');
      if (FRECUENCIAS.indexOf(frecGf) === -1) frecGf = 'mensual';
      var proximaGf = fechaISO_(hF.getRange(filaGf, 7).getValue()) || hoy_();
      var tcGf = Number(cfg('tipo_cambio', '18.5')) || 1;
      var folioGf = siguienteFolio('GAS', 'folio_gasto', 4);
      hoja(SHEET_EXPENSES, ENC_GASTOS).appendRow([hoy_(), categoriaGf,
        '(Gasto fijo) ' + conceptoGf, montoGf, monedaGf, tcGf,
        aBase(montoGf, monedaGf, tcGf), nuevoId(), USUARIO_ACTUAL, folioGf, 'ACTIVA', 0, 'operativo']);
      // 'operativo' es seguro aqui: un gasto fijo es por definicion un gasto
      // recurrente del negocio (renta, servicios, nomina); editable despues.
      var siguienteGf = siguienteOcurrencia(proximaGf, frecGf);
      // Si la proxima fecha aun es futura (generaron antes de la fecha), la
      // ocurrencia generada ES esa: programar la SIGUIENTE para no duplicarla.
      if (siguienteGf === proximaGf) {
        var dPaso = parseF(proximaGf);
        unPaso(dPaso, frecGf);
        siguienteGf = Utilities.formatDate(dPaso, TZ, 'yyyy-MM-dd');
      }
      // guardar como TEXTO (formato '@') para que Sheets no la convierta a Date
      hF.getRange(filaGf, 7).setNumberFormat('@').setValue(siguienteGf);   // proxima_fecha
      hF.getRange(filaGf, 10).setValue(folioGf);                           // gasto_folio_ultimo
      log_('gasto_fijo_generado', folioGf + ' · ' + conceptoGf + ' · próximo ' + siguienteGf);
      return json({ ok: true, folio: folioGf, proxima_fecha: siguienteGf });
    }

    // accion default: agregar
    var conceptoF = String(data.concepto || '').trim();
    if (!conceptoF) throw AdisError('VALIDACION', 'El gasto fijo necesita un concepto (ej. Renta del local).');
    var montoF = Number(data.monto);
    if (!isFinite(montoF) || montoF <= 0) throw AdisError('VALIDACION', 'El monto debe ser mayor que cero.');
    var frecF = String(data.frecuencia || 'mensual');
    if (FRECUENCIAS.indexOf(frecF) === -1) throw AdisError('VALIDACION', 'Frecuencia no soportada: ' + frecF);
    var proximaF = validarFecha(data.proxima_fecha) || siguienteOcurrencia(hoy_(), frecF);
    hF.appendRow([nuevoId(), conceptoF, String(data.categoria || '').trim() || 'Gastos fijos',
      montoF, validarMoneda(data.moneda || cfg('moneda_base', 'MXN')), frecF, proximaF,
      data.notas || '', 'ACTIVA', '', hoy_()]);
    // la fecha debe quedar como TEXTO: si Sheets la convierte a Date, al leerla
    // con otra zona horaria se mueve un dia (bug 2026-10-31 vs 2026-11-01)
    hF.getRange(hF.getLastRow(), 7).setNumberFormat('@').setValue(proximaF);
    log_('gasto_fijo_agregado', conceptoF + ' · ' + montoF + ' · ' + frecF + ' · próximo ' + proximaF);
    return json({ ok: true, proxima_fecha: proximaF });
  });

  // FASE 5: delete_gasto queda como alias de CANCELAR (baja logica trazable, no fisica)
  if (tipo === 'delete_gasto') return conLock(function () {
    var filaG = filaPorId(SHEET_EXPENSES, data.id);
    if (!filaG && Number(data.row) > 1) { // compatibilidad temporal con frontend viejo
      var hg0 = ss().getSheetByName(SHEET_EXPENSES);
      if (hg0 && Number(data.row) <= hg0.getLastRow()) {
        // validar que la fila legacy corresponde al id enviado (o no hay id)
        var idFila = String(hg0.getRange(Number(data.row), 8).getValue() || '');
        if (!data.id || idFila === String(data.id)) filaG = Number(data.row);
      }
    }
    if (!filaG) throw AdisError('NO_ENCONTRADO', 'Gasto no encontrado.');
    var hGx = ss().getSheetByName(SHEET_EXPENSES);
    if (String(hGx.getRange(filaG, 11).getValue()) === 'CANCELADA') return json({ ok: true, ya_cancelada: true });
    var pagadoG = 0;
    filasComoObjetos(SHEET_PAGOS).forEach(function (p) {
      if (String(p.gasto_id) === String(data.id)) pagadoG += Number(p.monto_base) || 0;
    });
    if (pagadoG > 0.001) throw AdisError('NO_PERMITIDO', 'El gasto tiene pagos registrados; no puede cancelarse.');
    hGx.getRange(filaG, 11).setValue('CANCELADA');
    log_('gasto_cancelado', 'id=' + (data.id || '') + ' (via delete_gasto)');
    return json({ ok: true, cancelada: true });
  });

  /* ---------- Clientes (FASE 3) ---------- */
  if (tipo === 'save_cliente') return conLock(function () {
    var nombreC = String(data.nombre || '').trim();
    if (!nombreC) throw AdisError('VALIDACION', 'El cliente necesita nombre.');
    var telC = String(data.telefono || '').trim();
    var hc = hoja(SHEET_CLIENTS, ENC_CLIENTES);
    if (data.id) {
      var filaC = filaPorId(SHEET_CLIENTS, data.id);
      if (!filaC) throw AdisError('NO_ENCONTRADO', 'Cliente no encontrado.');
      hc.getRange(filaC, 1, 1, ENC_CLIENTES.length).setValues([[data.id, nombreC, telC, data.email || '',
        data.ciudad || '', data.direccion || '', data.notas || '', 'manual', ahora_(), 'si']]);
      log_('cliente_editado', nombreC);
      return json({ ok: true, id: data.id });
    }
    // dedup por telefono entre clientes activos (mismo telefono = mismo cliente)
    if (telC) {
      var existentes = filasComoObjetos(SHEET_CLIENTS);
      for (var ic = 0; ic < existentes.length; ic++) {
        if (String(existentes[ic].activo) !== 'no' && String(existentes[ic].telefono) === telC) {
          throw AdisError('CLIENTE_DUPLICADO', 'Ya existe un cliente con ese teléfono: ' + existentes[ic].nombre);
        }
      }
    }
    var idC = nuevoId();
    hc.appendRow([idC, nombreC, telC, data.email || '', data.ciudad || '', data.direccion || '',
      data.notas || '', data.origen === 'lead' ? 'lead' : 'manual', ahora_(), 'si']);
    log_('cliente_creado', nombreC + (telC ? ' · ' + telC : ''));
    return json({ ok: true, id: idC });
  });

  if (tipo === 'delete_cliente') return conLock(function () {
    var filaDC = filaPorId(SHEET_CLIENTS, data.id);
    if (!filaDC) throw AdisError('NO_ENCONTRADO', 'Cliente no encontrado.');
    ss().getSheetByName(SHEET_CLIENTS).getRange(filaDC, 10).setValue('no');
    log_('cliente_desactivado', String(data.id));
    return json({ ok: true });
  });

  // Estados de cotizacion: Activa -> Aprobada/Vencida/Cancelada; Aprobada -> Vencida
  if (tipo === 'set_estado_quote') return conLock(function () {
    var transQ = { Activa: ['Aprobada', 'Vencida', 'Cancelada'], Aprobada: ['Vencida'], Vencida: [], Cancelada: [] };
    var filaQ = filaPorId(SHEET_QUOTES, data.id);
    if (!filaQ) throw AdisError('NO_ENCONTRADO', 'Cotización no encontrada (solo las nuevas tienen ID estable).');
    var hQ = ss().getSheetByName(SHEET_QUOTES);
    var encQ = hQ.getRange(1, 1, 1, hQ.getLastColumn()).getValues()[0].map(String);
    var colEstado = encQ.indexOf('estado');
    var estadoQ = String(hQ.getRange(filaQ, colEstado + 1).getValue()) || 'Activa';
    var nuevoQ = String(data.estado || '');
    if ((transQ[estadoQ] || []).indexOf(nuevoQ) === -1) {
      throw AdisError('NO_PERMITIDO', 'No se puede pasar de ' + estadoQ + ' a ' + nuevoQ + '.');
    }
    hQ.getRange(filaQ, colEstado + 1).setValue(nuevoQ);
    log_('cotizacion_estado', String(hQ.getRange(filaQ, 8).getValue()) + ': ' + estadoQ + ' -> ' + nuevoQ);
    return json({ ok: true, estado: nuevoQ });
  });

  /* ================= PROYECTOS + COBROS (FASE 4) ================= */

  // FASE 6: movimiento financiero directo de un proyecto (gasto/ingreso/presupuesto)
  // El tipo de movimiento va en 'mov_tipo' (nunca en 'tipo': ese ya es el
  // discriminador de la operacion 'proyecto_mov').
  if (tipo === 'proyecto_mov') return conLock(function () {
    var filaPM = filaPorId(SHEET_PROJECTS, data.proyecto_id);
    if (!filaPM) throw AdisError('NO_ENCONTRADO', 'Proyecto no encontrado.');
    var tipoPM = String(data.mov_tipo || data.movimiento || '').toLowerCase();
    if (['gasto', 'ingreso', 'presupuesto'].indexOf(tipoPM) === -1) {
      throw AdisError('VALIDACION', 'Tipo de movimiento inválido (gasto/ingreso/presupuesto).');
    }
    var montoPM = Number(data.monto);
    if (!isFinite(montoPM) || montoPM <= 0) throw AdisError('VALIDACION', 'El monto debe ser mayor que cero.');
    var monedaPM = validarMoneda(data.moneda || cfg('moneda_base', 'MXN'));
    var tcPM = Number(data.tipo_cambio) || Number(cfg('tipo_cambio', '18.5')) || 1;
    hoja(SHEET_PROY_MOVS, ENC_PROY_MOVS).appendRow([nuevoId(), String(data.proyecto_id), tipoPM, montoPM,
      monedaPM, tcPM, aBase(montoPM, monedaPM, tcPM), validarFecha(data.fecha) || hoy_(),
      data.descripcion || '', USUARIO_ACTUAL]);
    // 'presupuesto' ajusta el presupuesto base del proyecto (columna 11)
    if (tipoPM === 'presupuesto') {
      var hPM = ss().getSheetByName(SHEET_PROJECTS);
      var previoPM = Number(hPM.getRange(filaPM, 11).getValue()) || 0;
      hPM.getRange(filaPM, 11).setValue(previoPM + montoPM);
    }
    log_('proyecto_mov', tipoPM + ' · ' + montoPM + ' ' + monedaPM + ' · proyecto ' + String(data.proyecto_id));
    return json({ ok: true });
  });

  // Crea un proyecto desde una cotizacion Aprobada (sin recapturar datos)
  if (tipo === 'crear_proyecto_desde_cotizacion') return conLock(function () {
    var filaCot = filaPorId(SHEET_QUOTES, data.quote_id);
    if (!filaCot) throw AdisError('NO_ENCONTRADO', 'Cotización no encontrada.');
    var hCot2 = ss().getSheetByName(SHEET_QUOTES);
    var encCot2 = hCot2.getRange(1, 1, 1, hCot2.getLastColumn()).getValues()[0].map(String);
    var vCot = {};
    hCot2.getRange(filaCot, 1, 1, encCot2.length).getValues()[0].forEach(function (val, ic2) { vCot[encCot2[ic2]] = val; });
    var estadoCot = String(vCot.estado || 'Activa');
    if (estadoCot !== 'Aprobada') throw AdisError('NO_PERMITIDO', 'La cotización debe estar APROBADA para crear el proyecto (está: ' + estadoCot + ').');
    // idempotencia: si ya tiene proyecto, se devuelve el existente
    var existentes = filasComoObjetos(SHEET_PROJECTS);
    for (var ip = 0; ip < existentes.length; ip++) {
      if (String(existentes[ip].cotizacion_id) === String(data.quote_id)) {
        return json({ ok: true, id: existentes[ip].id, folio: existentes[ip].folio, ya_existia: true });
      }
    }
    var datosCot = {};
    try { datosCot = JSON.parse(String(vCot.datos || '{}')); } catch (e) {}
    var nombreProy = String(datosCot.proyecto || '').trim() || ('Proyecto ' + String(vCot.folio));
    var folioProy = siguienteFolio('PRY', 'folio_proyecto', 4);
    var idProy = nuevoId();
    hoja(SHEET_PROJECTS, ENC_PROY).appendRow([idProy, folioProy, nombreProy, String(vCot.cliente_id || ''),
      String(vCot.cliente || ''), String(data.quote_id), String(vCot.folio || ''),
      String(datosCot.ubicacion || vCot.ubicacion || ''), hoy_(), '', Number(vCot.total) || 0,
      String(vCot.moneda || 'MXN'), 'ACTIVO', data.notas || '', USUARIO_ACTUAL, ahora_()]);
    log_('proyecto_creado', folioProy + ' · ' + nombreProy + ' · desde ' + vCot.folio);
    return json({ ok: true, id: idProy, folio: folioProy });
  });

  if (tipo === 'save_proyecto') return conLock(function () {
    var nombreP2 = String(data.nombre || '').trim();
    if (!nombreP2) throw AdisError('VALIDACION', 'El proyecto necesita nombre.');
    var hPr = hoja(SHEET_PROJECTS, ENC_PROY);
    if (data.id) {
      var filaPr = filaPorId(SHEET_PROJECTS, data.id);
      if (!filaPr) throw AdisError('NO_ENCONTRADO', 'Proyecto no encontrado.');
      hPr.getRange(filaPr, 1, 1, ENC_PROY.length).setValues([[data.id, String(hPr.getRange(filaPr, 2).getValue()),
        nombreP2, data.cliente_id || '', data.cliente || '', data.cotizacion_id || '', data.cotizacion_folio || '',
        data.ubicacion || '', validarFecha(data.fecha_inicio) || hoy_(), validarFecha(data.fecha_fin) || '',
        Number(data.presupuesto) || 0, validarMoneda(data.moneda || 'MXN'), data.estado || 'ACTIVO',
        data.notas || '', USUARIO_ACTUAL, ahora_()]]);
      log_('proyecto_editado', nombreP2);
      return json({ ok: true, id: data.id });
    }
    var folioP2 = siguienteFolio('PRY', 'folio_proyecto', 4);
    var idP2 = nuevoId();
    hPr.appendRow([idP2, folioP2, nombreP2, data.cliente_id || '', data.cliente || '', data.cotizacion_id || '',
      data.cotizacion_folio || '', data.ubicacion || '', validarFecha(data.fecha_inicio) || hoy_(),
      validarFecha(data.fecha_fin) || '', Number(data.presupuesto) || 0, validarMoneda(data.moneda || 'MXN'),
      'ACTIVO', data.notas || '', USUARIO_ACTUAL, ahora_()]);
    log_('proyecto_creado', folioP2 + ' · ' + nombreP2);
    return json({ ok: true, id: idP2, folio: folioP2 });
  });

  if (tipo === 'cambiar_estado_proyecto') return conLock(function () {
    var transP = { ACTIVO: ['TERMINADO', 'CANCELADO'], TERMINADO: [], CANCELADO: [] };
    var filaPE = filaPorId(SHEET_PROJECTS, data.id);
    if (!filaPE) throw AdisError('NO_ENCONTRADO', 'Proyecto no encontrado.');
    var hPE = ss().getSheetByName(SHEET_PROJECTS);
    var estadoPE = String(hPE.getRange(filaPE, 13).getValue()) || 'ACTIVO'; // col 13 = estado (ENC_PROY); 12 es moneda
    var nuevoPE = String(data.estado || '').toUpperCase();
    if ((transP[estadoPE] || []).indexOf(nuevoPE) === -1) {
      throw AdisError('NO_PERMITIDO', 'No se puede pasar de ' + estadoPE + ' a ' + nuevoPE + '.');
    }
    hPE.getRange(filaPE, 13).setValue(nuevoPE); // col 13 = estado (12 es moneda)
    if (nuevoPE === 'TERMINADO') hPE.getRange(filaPE, 10).setValue(hoy_());
    hPE.getRange(filaPE, 16).setValue(ahora_());
    log_('proyecto_estado', String(hPE.getRange(filaPE, 2).getValue()) + ': ' + estadoPE + ' -> ' + nuevoPE);
    return json({ ok: true, estado: nuevoPE });
  });

  // Cobro: dinero REAL recibido contra una venta. Diferencia venta (contable)
  // de cobro (efectivo). Actualiza estado_pago PENDIENTE/PARCIAL/PAGADA.
  if (tipo === 'registrar_cobro') return conLock(function () {
    var filaV = filaPorId(SHEET_SALES, data.venta_id);
    if (!filaV) throw AdisError('NO_ENCONTRADO', 'Venta no encontrada (solo ventas nuevas con ID admiten cobros).');
    var hV2 = ss().getSheetByName(SHEET_SALES);
    var estadoV = String(hV2.getRange(filaV, 17).getValue()) || 'PENDIENTE';
    if (estadoV === 'CANCELADA') throw AdisError('NO_PERMITIDO', 'La venta está cancelada; no admite cobros.');
    var folioV2 = String(hV2.getRange(filaV, 13).getValue());
    var totalV = Number(hV2.getRange(filaV, 5).getValue()) || 0;
    var monedaV2 = String(hV2.getRange(filaV, 6).getValue()) || 'MXN';
    var tc2 = Number(hV2.getRange(filaV, 7).getValue()) || Number(cfg('tipo_cambio', '18.5')) || 1;
    var montoC = Number(data.monto);
    if (!isFinite(montoC) || montoC <= 0) throw AdisError('VALIDACION', 'El monto del cobro debe ser mayor que cero.');
    var monedaC = validarMoneda(data.moneda || monedaV2);
    // cobrado previo en la moneda de la venta (aproximacion via monto_base si moneda distinta)
    var cobradoPrev = 0, cobradoPrevBase = 0;
    filasComoObjetos(SHEET_COBROS).forEach(function (c) {
      if (String(c.venta_id) === String(data.venta_id)) {
        cobradoPrevBase += Number(c.monto_base) || 0;
        if (String(c.moneda) === monedaV2) cobradoPrev += Number(c.monto) || 0;
      }
    });    var totalBaseV = Number(hV2.getRange(filaV, 8).getValue()) || 0;
    var montoBaseC = aBase(montoC, monedaC, tc2);
    if (cobradoPrevBase + montoBaseC > totalBaseV + 0.001) {
      throw AdisError('VALIDACION', 'El cobro excede el saldo pendiente de la venta ' + folioV2 + '.');
    }
    var folioCob = siguienteFolio('COB', 'folio_cobro', 4);
    hoja(SHEET_COBROS, ENC_COBROS).appendRow([nuevoId(), folioCob, String(data.venta_id), folioV2,
      String(hV2.getRange(filaV, 2).getValue()), String(hV2.getRange(filaV, 15).getValue()) || '',
      validarFecha(data.fecha) || hoy_(), montoC, monedaC, montoBaseC,
      data.metodo || '', data.notas || '', USUARIO_ACTUAL]);
    var nuevoEstadoV = (cobradoPrevBase + montoBaseC >= totalBaseV - 0.001 && totalBaseV > 0) ? 'PAGADA' : 'PARCIAL';
    hV2.getRange(filaV, 17).setValue(nuevoEstadoV);
    log_('cobro_registrado', folioCob + ' · ' + folioV2 + ' · ' + montoC + ' ' + monedaC + ' · ' + nuevoEstadoV);
    return json({ ok: true, folio: folioCob, estado_pago: nuevoEstadoV });
  });

  // Otro ingreso: dinero REAL recibido que NO viene de una venta (reembolso,
  // venta de activos, etc.). Se asienta en Cobros sin venta_id: flujo_caja lo
  // cuenta como entrada y estado_resultados lo suma a ingresos sin doble conteo.
  if (tipo === 'ingreso') return conLock(function () {
    var conceptoI = String(data.concepto || '').trim();
    if (!conceptoI) throw AdisError('VALIDACION', 'El ingreso necesita un concepto.');
    var montoI = Number(data.monto);
    if (!isFinite(montoI) || montoI <= 0) throw AdisError('VALIDACION', 'El monto debe ser mayor que cero.');
    var monedaI = validarMoneda(data.moneda || cfg('moneda_base', 'MXN'));
    var tcI = Number(data.tipo_cambio) || Number(cfg('tipo_cambio', '18.5')) || 1;
    var fechaI = validarFecha(data.fecha) || hoy_();
    var folioI = siguienteFolio('ING', 'folio_ingreso', 4);
    var tipoI = validarTipoIngreso(data.tipo_ingreso); // FASE 1: ver TIPOS_INGRESO
    var catI = String(data.categoria || '').trim().slice(0, 60); // ETAPA 1: categoria del ingreso
    hoja(SHEET_COBROS, ENC_COBROS).appendRow([nuevoId(), folioI, '', '',
      conceptoI, '', fechaI, montoI, monedaI, aBase(montoI, monedaI, tcI),
      data.metodo || '', data.notas || '', USUARIO_ACTUAL, tipoI, catI]);
    log_('ingreso_registrado', folioI + ' · ' + conceptoI + ' · ' + montoI + ' ' + monedaI + ' · ' + tipoI +
      (catI ? ' · ' + catI : ''));
    return json({ ok: true, folio: folioI });
  });

  // Catalogo configurable de categorias (gastos / ingresos) en hoja Config.
  // Solo afecta las sugerencias del panel; los datos ya capturados no se tocan.
  // OJO: el campo `clase` (no `tipo`) indica gastos|ingresos; `tipo` es el
  // despachador del endpoint y no se puede reusar.
  if (tipo === 'categoria') return conLock(function () {
    var esIngC = String(data.clase) === 'ingresos';
    var claveC = esIngC ? 'categorias_ingresos' : 'categorias_gastos';
    var defectoC = esIngC ? CATEGORIAS_INGRESOS_DEFAULT : CATEGORIAS_GASTOS_DEFAULT;
    var nombreC = normalizarCategoria_(data.nombre);
    if (!nombreC) throw AdisError('VALIDACION', 'Escribe el nombre de la categoría.');
    var listaC = listaCfg_(claveC, defectoC);
    var existeC = listaC.some(function (x) { return x.toLowerCase() === nombreC.toLowerCase(); });
    if (data.accion === 'quitar') {
      if (!existeC) throw AdisError('NO_ENCONTRADO', 'La categoría no está en el catálogo.');
      listaC = listaC.filter(function (x) { return x.toLowerCase() !== nombreC.toLowerCase(); });
    } else {
      if (existeC) throw AdisError('VALIDACION', 'Esa categoría ya existe.');
      listaC.push(nombreC);
    }
    cfgSet(claveC, listaC.join(','));
    log_('categoria_' + (data.accion === 'quitar' ? 'eliminada' : 'agregada'),
      (esIngC ? 'ingresos' : 'gastos') + ': ' + nombreC);
    return json({ ok: true, tipo: esIngC ? 'ingresos' : 'gastos', categorias: listaC });
  });

  // Anulacion de venta: cancela y REGRESA la mercancia al almacen (trazable)
  if (tipo === 'anular_venta') return conLock(function () {
    var filaAV = filaPorId(SHEET_SALES, data.id);
    if (!filaAV) throw AdisError('NO_ENCONTRADO', 'Venta no encontrada.');
    var hAV = ss().getSheetByName(SHEET_SALES);
    var estadoAV = String(hAV.getRange(filaAV, 17).getValue()) || 'PENDIENTE';
    if (estadoAV === 'CANCELADA') return json({ ok: true, ya_cancelada: true });
    var almacenIdAV = String(hAV.getRange(filaAV, 18).getValue());
    if (!almacenIdAV) throw AdisError('NO_PERMITIDO', 'Esta venta es antigua (sin almacén registrado) y no puede anularse automáticamente.');
    var folioAV = String(hAV.getRange(filaAV, 13).getValue());
    var almacenAV = filasComoObjetos(SHEET_WAREHOUSES).filter(function (a) { return String(a.id) === almacenIdAV; })[0] || {};
    // reingresar mercancia: los items se guardan como texto "Nombre xN"; sin
    // producto_id no es posible revertir automaticamente -> se exige venta nueva
    var itemsTxt = String(hAV.getRange(filaAV, 4).getValue() || '');
    if (!itemsTxt) throw AdisError('NO_PERMITIDO', 'Venta sin partidas; no se puede anular automáticamente.');
    // Las ventas nuevas guardan items_json (columna 19) para anulacion con reversa
    var itemsJsonAV = String(hAV.getRange(filaAV, 19).getValue());
    var partidasAV = [];
    try { partidasAV = JSON.parse(itemsJsonAV); } catch (e) {}
    if (!partidasAV.length || !partidasAV[0].producto_id) {
      throw AdisError('NO_PERMITIDO', 'Esta venta fue registrada sin partidas estructuradas; revierte el stock manualmente con un movimiento de entrada documentado.');
    }
    partidasAV.forEach(function (it) {
      aplicarMovimiento({ tipo: 'entrada', producto_id: it.producto_id, producto: it.producto || it.nombre || '',
        almacen_id: almacenIdAV, almacen: almacenAV.nombre || '', cantidad: Number(it.cantidad) || 0,
        moneda: String(hAV.getRange(filaAV, 6).getValue()) || 'MXN',
        referencia: 'Anulación ' + folioAV, notas: data.motivo || 'Venta anulada',
        doc_tipo: 'DEVOLUCION', doc_id: folioAV });
    });
    hAV.getRange(filaAV, 17).setValue('CANCELADA');
    log_('venta_anulada', folioAV + (data.motivo ? ' · ' + data.motivo : ''));
    return json({ ok: true, estado: 'CANCELADA' });
  });

  /* ================= COMPRAS (FASE 2) ================= */

  if (tipo === 'save_proveedor') return conLock(function () {
    var nombreP = String(data.nombre || '').trim();
    if (!nombreP) throw AdisError('VALIDACION', 'El proveedor necesita nombre.');
    var hpr2 = hoja(SHEET_PROVIDERS, ENC_PROV);
    if (data.id) {
      var filaProv = filaPorId(SHEET_PROVIDERS, data.id);
      if (!filaProv) throw AdisError('NO_ENCONTRADO', 'Proveedor no encontrado.');
      hpr2.getRange(filaProv, 1, 1, ENC_PROV.length).setValues([[data.id, nombreP, data.contacto || '',
        data.telefono || '', data.email || '', data.direccion || '', data.notas || '', 'si', ahora_()]]);
      log_('proveedor_editado', nombreP);
      return json({ ok: true, id: data.id });
    }
    var idProv = nuevoId();
    hpr2.appendRow([idProv, nombreP, data.contacto || '', data.telefono || '', data.email || '',
      data.direccion || '', data.notas || '', 'si', ahora_()]);
    log_('proveedor_creado', nombreP);
    return json({ ok: true, id: idProv });
  });

  if (tipo === 'delete_proveedor') return conLock(function () {
    var filaDP = filaPorId(SHEET_PROVIDERS, data.id);
    if (!filaDP) throw AdisError('NO_ENCONTRADO', 'Proveedor no encontrado.');
    ss().getSheetByName(SHEET_PROVIDERS).getRange(filaDP, 8).setValue('no');
    log_('proveedor_desactivado', String(data.id));
    return json({ ok: true });
  });

  // Validacion comun de partidas de una OC (usada por save_oc)
  function validarPartidasOC(itemsIn, mapaProd) {
    if (!itemsIn || !itemsIn.length) throw AdisError('VALIDACION', 'La orden de compra necesita al menos un producto.');
    if (itemsIn.length > 100) throw AdisError('VALIDACION', 'Máximo 100 partidas por orden de compra.');
    var vistos = {};
    return itemsIn.map(function (it) {
      var p = mapaProd[String(it.producto_id)];
      if (!p) throw AdisError('NO_ENCONTRADO', 'Producto no encontrado: ' + it.producto_id);
      var cant = Number(it.cantidad), costo = Number(it.costo_unit);
      if (!isFinite(cant) || cant <= 0) throw AdisError('VALIDACION', 'Cantidad inválida para ' + p.nombre + '.');
      if (!isFinite(costo) || costo < 0) throw AdisError('VALIDACION', 'Costo inválido para ' + p.nombre + '.');
      if (vistos[String(p.id)]) throw AdisError('VALIDACION', 'Producto repetido en la orden: ' + p.nombre + '.');
      vistos[String(p.id)] = true;
      return { producto_id: p.id, producto: p.nombre, cantidad: cant, costo_unit: costo };
    });
  }
  function totalesOC(partidas, ivaPct, descuento) {
    var subtotal = partidas.reduce(function (s, p) { return s + p.cantidad * p.costo_unit; }, 0);
    var iva = subtotal * (Number(ivaPct) || 0) / 100;
    var total = subtotal + iva - (Number(descuento) || 0);
    if (total < 0) throw AdisError('VALIDACION', 'El total de la orden no puede ser negativo.');
    return { subtotal: subtotal, iva: iva, total: total };
  }

  if (tipo === 'save_oc') return conLock(function () {
    var prodsOC = filasComoObjetos(SHEET_PRODUCTS);
    var mapaProdOC = {};
    prodsOC.forEach(function (p) { mapaProdOC[String(p.id)] = p; });
    var partidas = validarPartidasOC(data.items, mapaProdOC);
    var prov = filasComoObjetos(SHEET_PROVIDERS).filter(function (p) { return String(p.id) === String(data.proveedor_id) && String(p.activo) !== 'no'; })[0] || {};
    if (!prov.id) throw AdisError('NO_ENCONTRADO', 'Selecciona un proveedor válido.');
    var almOC = filasComoObjetos(SHEET_WAREHOUSES).filter(function (a) { return String(a.id) === String(data.almacen_id); })[0] || {};
    if (!almOC.id) throw AdisError('NO_ENCONTRADO', 'Selecciona un almacén destino válido.');
    var monedaOC = validarMoneda(data.moneda || cfg('moneda_base', 'MXN'));
    var t = totalesOC(partidas, data.iva_pct, data.descuento);
    var fechaOC = validarFecha(data.fecha) || hoy_();
    var esperada = validarFecha(data.fecha_esperada);
    var hOC = hoja(SHEET_PO, ENC_OC);
    if (data.id) { // solo se puede editar en BORRADOR
      var filaOC = filaPorId(SHEET_PO, data.id);
      if (!filaOC) throw AdisError('NO_ENCONTRADO', 'Orden de compra no encontrada.');
      var hojaOC = ss().getSheetByName(SHEET_PO);
      var estadoActual = String(hojaOC.getRange(filaOC, 14).getValue());
      if (estadoActual !== 'BORRADOR') throw AdisError('NO_PERMITIDO', 'Solo se pueden editar órdenes en BORRADOR.');
      hojaOC.getRange(filaOC, 1, 1, ENC_OC.length).setValues([[data.id, hojaOC.getRange(filaOC, 2).getValue(),
        prov.id, prov.nombre, fechaOC, esperada || '', almOC.id, almOC.nombre, monedaOC,
        t.subtotal, t.iva, Number(data.descuento) || 0, t.total, 'BORRADOR', data.notas || '',
        USUARIO_ACTUAL, ahora_(), JSON.stringify(partidas)]]);
      log_('oc_editada', hojaOC.getRange(filaOC, 2).getValue());
      return json({ ok: true, id: data.id });
    }
    var folioOC = siguienteFolio('OC', 'folio_oc', 4);
    var idOC = nuevoId();
    hOC.appendRow([idOC, folioOC, prov.id, prov.nombre, fechaOC, esperada || '', almOC.id, almOC.nombre,
      monedaOC, t.subtotal, t.iva, Number(data.descuento) || 0, t.total, 'BORRADOR', data.notas || '',
      USUARIO_ACTUAL, ahora_(), JSON.stringify(partidas)]);
    log_('oc_creada', folioOC + ' · ' + prov.nombre + ' · ' + monedaOC + ' ' + t.total);
    return json({ ok: true, id: idOC, folio: folioOC });
  });

  if (tipo === 'cambiar_estado_oc') return conLock(function () {
    var filaE = filaPorId(SHEET_PO, data.id);
    if (!filaE) throw AdisError('NO_ENCONTRADO', 'Orden de compra no encontrada.');
    var hE = ss().getSheetByName(SHEET_PO);
    var estadoE = String(hE.getRange(filaE, 14).getValue());
    var nuevoE = String(data.estado || '').toUpperCase();
    var transiciones = { BORRADOR: ['AUTORIZADA', 'CANCELADA'], AUTORIZADA: ['ENVIADA', 'CANCELADA'],
      ENVIADA: ['CANCELADA'], PARCIAL: ['CANCELADA'], RECIBIDA: [], CANCELADA: [] };
    if ((transiciones[estadoE] || []).indexOf(nuevoE) === -1) {
      throw AdisError('NO_PERMITIDO', 'No se puede pasar de ' + estadoE + ' a ' + nuevoE + '.');
    }
    hE.getRange(filaE, 14).setValue(nuevoE);
    hE.getRange(filaE, 17).setValue(ahora_());
    log_('oc_estado', hE.getRange(filaE, 2).getValue() + ': ' + estadoE + ' -> ' + nuevoE);
    return json({ ok: true, estado: nuevoE });
  });

  // Recepcion de mercancia: NO modifica stock a mano; genera una ENTRADA por
  // partida vinculada a la OC (doc_tipo ORDEN_COMPRA). Recepcion parcial: el
  // estado pasa a PARCIAL hasta completar, luego RECIBIDA.
  if (tipo === 'recibir_oc') return conLock(function () {
    var filaR = filaPorId(SHEET_PO, data.oc_id);
    if (!filaR) throw AdisError('NO_ENCONTRADO', 'Orden de compra no encontrada.');
    var hR = ss().getSheetByName(SHEET_PO);
    var estadoR = String(hR.getRange(filaR, 14).getValue());
    if (['AUTORIZADA', 'ENVIADA', 'PARCIAL'].indexOf(estadoR) === -1) {
      throw AdisError('NO_PERMITIDO', 'La orden ' + estadoR + ' no admite recepciones.');
    }
    var folioR = String(hR.getRange(filaR, 2).getValue());
    var almacenIdR = String(hR.getRange(filaR, 7).getValue());
    var almacenNomR = String(hR.getRange(filaR, 8).getValue());
    var partidasR = [];
    try { partidasR = JSON.parse(String(hR.getRange(filaR, 18).getValue()) || '[]'); } catch (e) {}
    var itemsIn = data.items || [];
    if (!itemsIn.length) throw AdisError('VALIDACION', 'Indica qué productos estás recibiendo.');
    // recepciones previas para calcular pendiente real
    var recibidoPrev = {};
    filasComoObjetos(SHEET_RECEP).forEach(function (r) {
      if (String(r.oc_id) !== String(data.oc_id)) return;
      var its = [];
      try { its = JSON.parse(r.items || '[]'); } catch (e) {}
      its.forEach(function (it) {
        recibidoPrev[String(it.producto_id)] = (recibidoPrev[String(it.producto_id)] || 0) + (Number(it.cantidad) || 0);
      });
    });
    var mapaPartidas = {};
    partidasR.forEach(function (pt) { mapaPartidas[String(pt.producto_id)] = pt; });
    var recibidosAhora = [];
    itemsIn.forEach(function (it) {
      var pt = mapaPartidas[String(it.producto_id)];
      if (!pt) throw AdisError('VALIDACION', 'El producto no pertenece a esta orden de compra.');
      var cant = Number(it.cantidad);
      if (!isFinite(cant) || cant <= 0) throw AdisError('VALIDACION', 'Cantidad inválida para ' + pt.producto + '.');
      var yaRec = recibidoPrev[String(pt.producto_id)] || 0;
      if (yaRec + cant > Number(pt.cantidad)) {
        throw AdisError('VALIDACION', 'Excede lo pendiente de ' + pt.producto + ': pidió ' + pt.cantidad +
          ', ya recibió ' + yaRec + ', intenta recibir ' + cant + '.');
      }
      recibidosAhora.push({ producto_id: pt.producto_id, producto: pt.producto, cantidad: cant, costo_unit: pt.costo_unit });
    });
    // aplicar entradas trazables + actualizar ultimo costo
    recibidosAhora.forEach(function (rc) {
      aplicarMovimiento({ tipo: 'entrada', producto_id: rc.producto_id, producto: rc.producto,
        almacen_id: almacenIdR, almacen: almacenNomR, cantidad: rc.cantidad, costo_unit: rc.costo_unit,
        moneda: String(hR.getRange(filaR, 9).getValue()) || 'MXN',
        referencia: 'OC ' + folioR, notas: 'Recepción de compra',
        doc_tipo: 'ORDEN_COMPRA', doc_id: folioR });
      var filaProd = filaPorId(SHEET_PRODUCTS, rc.producto_id);
      if (filaProd) {
        var hp2 = ss().getSheetByName(SHEET_PRODUCTS);
        hp2.getRange(filaProd, 8).setValue(rc.costo_unit); // ultimo costo
        hp2.getRange(filaProd, ENC_PROD.indexOf('fecha_actualizacion') + 1).setValue(ahora_());
      }
    });
    hoja(SHEET_RECEP, ENC_RECEP).appendRow([nuevoId(), data.oc_id, folioR, ahora_(),
      JSON.stringify(recibidosAhora), USUARIO_ACTUAL]);
    // nuevo estado
    var completo = partidasR.every(function (pt) {
      var ya = (recibidoPrev[String(pt.producto_id)] || 0) +
        recibidosAhora.filter(function (r) { return String(r.producto_id) === String(pt.producto_id); })
          .reduce(function (s, r) { return s + r.cantidad; }, 0);
      return ya >= Number(pt.cantidad);
    });
    var nuevoEstado = completo ? 'RECIBIDA' : 'PARCIAL';
    hR.getRange(filaR, 14).setValue(nuevoEstado);
    hR.getRange(filaR, 17).setValue(ahora_());
    log_('oc_recepcion', folioR + ': ' + recibidosAhora.length + ' partidas, estado ' + nuevoEstado);
    return json({ ok: true, estado: nuevoEstado, folio: folioR });
  });

  /* ---------- Purgar datos de prueba (solo admin, operacion de arranque) ----------
     Requiere confirmacion explicita. Borra TODO lo que no sea inventario real:
     cotizaciones, ventas, cobros, pagos, gastos, proyectos, movs de proyectos,
     OC, recepciones, clientes, proveedores, movimientos de inventario de
     prueba (2020-* / notas de limpieza) y productos TEST. Conserva: leads,
     resenas, visitas, log, almacenes, productos reales, stock real y los
     movimientos reales de inventario. Reinicia todos los folios a 1. */
  if (tipo === 'admin_purge') return conLock(function () {
    if (String(data.confirm) !== 'PURGAR') {
      throw AdisError('VALIDACION', 'Operacion sensible: envia confirm:"PURGAR" para ejecutarla.');
    }
    var borrados = {};
    var vaciar = function (nombre) {
      var h = ss().getSheetByName(nombre);
      if (!h) { borrados[nombre] = 0; return; }
      var n = Math.max(0, h.getLastRow() - 1);
      if (n > 0) h.deleteRows(2, n);
      borrados[nombre] = n;
    };
    // Hojas 100% de prueba en esta etapa: se vacian por completo
    ['Cotizaciones', 'Ventas', 'Cobros', 'Pagos', 'Gastos', 'Proyectos',
     'Proyectos_Movs', 'OrdenesCompra', 'Recepciones', 'Clientes', 'Proveedores']
      .forEach(vaciar);
    // Movimientos de inventario: conservar los reales; quitar pruebas (2020-*, limpiezas)
    var hM = ss().getSheetByName(SHEET_MOVES);
    var movsBorrados = 0;
    if (hM && hM.getLastRow() > 1) {
      var valsM = hM.getDataRange().getValues();
      var encM = valsM[0].map(String);
      var colFechaM = encM.indexOf('fecha'), colNotasM = encM.indexOf('notas');
      for (var iM = valsM.length - 1; iM >= 1; iM--) {
        var fM = String(valsM[iM][colFechaM] || '').slice(0, 10);
        var nM = String(valsM[iM][colNotasM] || '');
        if (fM.indexOf('2020-') === 0 || nM.indexOf('Limpieza') !== -1 || nM.indexOf('alerta F6') !== -1) {
          hM.deleteRow(iM + 1); movsBorrados++;
        }
      }
    }
    borrados['Movimientos(test)'] = movsBorrados;
    // Productos TEST y su stock huerfano
    var hP = ss().getSheetByName(SHEET_PRODUCTS);
    var prodBorrados = 0, idsProd = {};
    if (hP && hP.getLastRow() > 1) {
      var valsP = hP.getDataRange().getValues();
      for (var iP = valsP.length - 1; iP >= 1; iP--) {
        var codP = String(valsP[iP][1] || '');
        if (codP.toUpperCase().indexOf('TEST') === 0) { hP.deleteRow(iP + 1); prodBorrados++; }
        else idsProd[String(valsP[iP][0])] = true;
      }
    }
    borrados['Productos(test)'] = prodBorrados;
    var hS = ss().getSheetByName(SHEET_STOCK);
    var stockBorrados = 0;
    if (hS && hS.getLastRow() > 1) {
      var valsS = hS.getDataRange().getValues();
      for (var iS = valsS.length - 1; iS >= 1; iS--) {
        if (!idsProd[String(valsS[iS][0])]) { hS.deleteRow(iS + 1); stockBorrados++; }
      }
    }
    borrados['Stock(huerfano)'] = stockBorrados;
    // Reiniciar folios para arranque real
    var folios = ['folio_cotizacion', 'folio_venta', 'folio_movimiento', 'folio_proyecto',
      'folio_gasto', 'folio_pago', 'folio_cobro', 'folio_oc', 'folio_lote', 'folio_traspaso'];
    folios.forEach(function (f) { cfgSet(f, '1'); });
    STOCK_SNAP = null;
    log_('purge_pruebas', 'PURGAR ejecutado: ' + JSON.stringify(borrados));
    return json({ ok: true, purgado: borrados });
  });

  throw AdisError('TIPO_DESCONOCIDO', 'Tipo desconocido: ' + tipo);
}

/* Funcion de mantenimiento (se corre a mano desde el editor, una sola vez
   tras el redeploy): crea la carpeta de fotos y, sobre todo, FUERZA la
   pantalla de autorizacion de Google Drive que el despliegue solo no dispara.
   Sin esto, upload_foto falla con ERROR_INTERNO la primera vez. */
function autorizarDrive() {
  var p = PropertiesService.getScriptProperties();
  var id = p.getProperty('FOTOS_FOLDER_ID');
  if (id) { Logger.log('Ya autorizado. Carpeta: ' + id); return; }
  var f = DriveApp.createFolder('ADIS FOTOS PRODUCTOS');
  f.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  p.setProperty('FOTOS_FOLDER_ID', f.getId());
  Logger.log('Autorizacion OK. Carpeta creada: ' + f.getId());
}

/* Prueba manual del endpoint 'traducir' (cotizador ES->EN, 2026-12-07).
   Correla desde el editor una sola vez para verificar que UrlFetchApp
   puede salir al traductor de Google; el resultado queda en el Log.
   OJO: al correrla por primera vez Apps Script pedira autorizar el
   permiso external_request (redeploy solo no basta para eso). */
function probarTraductor() {
  try {
    var url = 'https://translate.googleapis.com/translate_a/single?client=gtx&sl=es&tl=en&dt=t&q=' +
      encodeURIComponent('Remodelación de cocina');
    var r = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
    log_('test_traductor', 'OK codigo=' + r.getResponseCode() + ' | ' + String(r.getContentText()).slice(0, 150));
  } catch (e) {
    log_('test_traductor', 'FALLO: ' + String((e && e.message) || e).slice(0, 200));
  }
}

/* ---------- Tracking protegido (anti-abuso + retencion con archivo) ----------
   Defensas: rate-limit por huella (120 eventos / 10 min), deduplicacion de
   eventos repetidos (45 s) y, al superar el tope de filas activas, el
   excedente se MUEVE a Visitas_Archivo (historial preservado, nunca borrado). */
function origenDe_(ref) {
  var r = String(ref || '').toLowerCase();
  if (!r) return 'Directo / sin dato';
  if (r.indexOf('google.') !== -1) return 'Google';
  if (r.indexOf('facebook.') !== -1 || r.indexOf('fb.') !== -1 || r.indexOf('fbwatch') !== -1) return 'Facebook';
  if (r.indexOf('instagram.') !== -1) return 'Instagram';
  if (r.indexOf('whatsapp') !== -1) return 'WhatsApp';
  if (r.indexOf('youtube.') !== -1) return 'YouTube';
  if (r.indexOf('tiktok.') !== -1) return 'TikTok';
  if (r.indexOf('bing.') !== -1) return 'Bing';
  return 'Otro sitio';
}
function dispositivoDe_(ua) {
  var u = String(ua || '').toLowerCase();
  if (!u) return 'Sin dato';
  if (u.indexOf('ipad') !== -1 || u.indexOf('tablet') !== -1) return 'Tableta';
  if (u.indexOf('mobi') !== -1 || u.indexOf('iphone') !== -1 || u.indexOf('android') !== -1) return 'Móvil';
  return 'Escritorio';
}
function navegadorDe_(ua) {
  var u = String(ua || '').toLowerCase();
  if (!u) return 'Sin dato';
  if (u.indexOf('edg') !== -1) return 'Edge';
  if (u.indexOf('opr') !== -1 || u.indexOf('opera') !== -1) return 'Opera';
  if (u.indexOf('crios') !== -1) return 'Chrome (iOS)';
  if (u.indexOf('chrome') !== -1) return 'Chrome';
  if (u.indexOf('firefox') !== -1) return 'Firefox';
  if (u.indexOf('safari') !== -1) return 'Safari';
  if (u.indexOf('trident') !== -1 || u.indexOf('msie') !== -1) return 'Internet Explorer';
  return 'Otro';
}

// Bitacora: quien (sin credenciales), que, cuando. Best-effort: si el Log
// falla no se rompe la operacion principal, pero queda registrado en Log.
function trackProtegido(data) {
  var cache = CacheService.getScriptCache();
  var fp = digestHex(String(data.ua || '') + '|' + String(data.idioma || '') + '|' + String(data.ancho || ''));

  var rl = Number(cache.get('trk_rl_' + fp)) || 0;
  if (rl >= 120) return { ok: true }; // se descarta silenciosamente (anti-abuso)
  cache.put('trk_rl_' + fp, String(rl + 1), 600);

  var dedup = 'trk_dp_' + digestHex(String(data.pagina || '') + '|' + String(data.seccion || '') + '|' + fp);
  if (cache.get(dedup)) return { ok: true };
  cache.put(dedup, '1', 45);

  var pagina = String(data.pagina || '').slice(0, 180);
  var seccion = String(data.seccion || '').slice(0, 120);
  if (!pagina && !seccion) return { ok: true }; // evento vacio, no ocupa fila

  return conLock(function () {
    hoja(SHEET_VISITS, ENC_VISITS).appendRow([
      hoy_(),
      Utilities.formatDate(new Date(), 'America/Hermosillo', 'HH:mm'),
      pagina,
      seccion,
      origenDe_(data.referrer),
      String(data.referrer || '').slice(0, 180),
      String(data.idioma || '').slice(0, 20),
      dispositivoDe_(data.ua),
      navegadorDe_(data.ua),
      Number(data.ancho) || 0,
      String(data.ua || '').slice(0, 200)
    ]);
    // Retencion: el excedente se ARCHIVA (no se borra historial)
    var hV = ss().getSheetByName(SHEET_VISITS);
    var last = hV ? hV.getLastRow() : 0;
    if (last > VISITS_MAX_FILAS + 1) {
      var excedente = last - VISITS_MAX_FILAS - 1;
      var valores = hV.getRange(2, 1, excedente, hV.getLastColumn()).getValues();
      var arch = hoja(SHEET_VISITS_ARCHIVE, ENC_VISITS);
      arch.getRange(arch.getLastRow() + 1, 1, valores.length, valores[0].length).setValues(valores);
      hV.deleteRows(2, excedente);
      log_('visitas_archivadas', excedente + ' filas movidas a ' + SHEET_VISITS_ARCHIVE);
    }
    return { ok: true };
  });
}
