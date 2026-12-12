/* ----- montos: miles con coma + signo de pesos fijo (ver .monto-wrap en CSS) ----- */
// Mientras escribe: 2500 -> 2,500 ; 532022 -> 5,320.22 ; solo un punto decimal
function mascaraMonto(el){
  let v = String(el.value).replace(/[^\d.]/g,'');
  const dot = v.indexOf('.');
  const ent = (dot===-1 ? v : v.slice(0,dot)).replace(/\B(?=(\d{3})+(?!\d))/g,',');
  const dec = dot===-1 ? '' : v.slice(dot+1).replace(/\./g,'').slice(0,2);
  el.value = ent + (dot!==-1 ? '.'+dec : '');
}
// Leer un campo con comas como numero real (parseFloat('2,500') daria 2 — por eso existe esto)
function leerMonto(id){ return parseFloat(String($(id).value).replace(/,/g,''))||0; }
function fmtNum_(n){ return (Number(n)||0).toLocaleString('en-US',{maximumFractionDigits:2}); }

/* ----- otros ingresos (reembolsos, venta de activos...) ----- */
function addIngreso(){
  let concepto = $('ingConcepto') ? $('ingConcepto').value : '';
  if (concepto==='__otra__') concepto = $('ingConceptoOtra').value.trim();
  let categoria = $('ingCategoria') ? $('ingCategoria').value : '';
  if (categoria==='__otra__') categoria = $('ingCategoriaOtra').value.trim();
  if (!categoria) categoria = 'Otros';
  const monto=leerMonto('ingMonto');
  if (!concepto || !monto) { notice(concepto?'Falta el monto.':'Elige el concepto (o escribe uno nuevo).', false); return; }
  notice('⏳ Guardando ingreso…', true);
  apiPost({tipo:'ingreso', fecha:$('ingFecha').value, concepto, categoria,
    monto, moneda:$('ingMoneda').value, metodo:$('ingMetodo').value, notas:$('ingNotas').value.trim(),
    tipo_ingreso: ($('ingTipo') ? $('ingTipo').value : 'venta')}).then(d=>{
    notice(d&&d.ok
      ? '✅ Ingreso correcto — folio '+(d.folio||'—')+' · '+fmtMoney(monto)+' '+$('ingMoneda').value+'. Ya está en tus Ventas del mes.'
      : errMsg(d,'No se pudo guardar.'), !!(d&&d.ok));
    if(d&&d.ok){ $('ingMonto').value=''; $('ingNotas').value='';
      if ($('ingTipo')) $('ingTipo').selectedIndex=0;
      if ($('ingConcepto')) $('ingConcepto').selectedIndex=0;
      if ($('ingConceptoOtra')) { $('ingConceptoOtra').value=''; $('ingConceptoOtra').style.display='none'; }
      if ($('ingCategoria')) $('ingCategoria').value='Venta de mercancía';
      if ($('ingCategoriaOtra')) { $('ingCategoriaOtra').value=''; $('ingCategoriaOtra').style.display='none'; }
      loadCXC(); }
  }).catch(()=>notice('Error de conexión. Revisa tu internet e intenta de nuevo.', false));
}

/* ----- catalogo de categorias (configurable desde INVENTARIO > Configuracion) ----- */
// Fallback local: si el backend aun no devuelve categorias (redeploy pendiente),
// la lista desplegable sigue teniendo las opciones que el dueño usa siempre.
const CAT_GASTOS_FALLBACK = ['Compra de mercancía','Materiales para obra','Gasolina y combustible','Viáticos','Alimentos de trabajo','Nómina','Renta','Servicios','Paquetería','Papelería','Mantenimiento','Contabilidad','Publicidad y marketing','Plataformas y software','Equipo y maquinaria','Muestrarios','Gastos personales','Gastos médicos personales','Retiros del propietario','Otros'];
const CAT_INGRESOS_FALLBACK = ['Venta de mercancía','Servicios de instalación','Anticipo de cliente','Cobro de proyecto','Otros ingresos operativos','Aportación del propietario','Otros'];
function poblarCategorias(){
  // Union: las de uso diario del dueño siempre presentes, mas las del catalogo
  // configurable (backend), sin duplicar. El campo sigue aceptando texto libre.
  const unir = (base, cfgList) => {
    const out = base.slice(), vistos = base.map(c=>c.toLowerCase());
    (cfgList||[]).forEach(c=>{ const x=String(c).trim(); if (x && vistos.indexOf(x.toLowerCase())===-1){ vistos.push(x.toLowerCase()); out.push(x); } });
    return out;
  };
  const cg = unir(CAT_GASTOS_FALLBACK, biz.config && biz.config.categorias_gastos);
  const ci = unir(CAT_INGRESOS_FALLBACK, biz.config && biz.config.categorias_ingresos);
  if ($('gCategoria')) { // select desplegable (el datalist no se abre igual en todos los navegadores)
    const prev = $('gCategoria').value;
    $('gCategoria').innerHTML = cg.map(c=>'<option value="'+esc(c)+'">'+esc(c)+'</option>').join('') +
      '<option value="__otra__">✏️ Otra (escribir...)</option>';
    if (prev && (cg.indexOf(prev)!==-1 || prev==='__otra__')) $('gCategoria').value = prev;
  }
  if ($('ingConcepto')) { // mismo formato: lista desplegable + 'Otra'
    const prevI = $('ingConcepto').value;
    $('ingConcepto').innerHTML = ci.map(c=>'<option value="'+esc(c)+'">'+esc(c)+'</option>').join('') +
      '<option value="__otra__">✏️ Otra (escribir...)</option>';
    if (prevI === '__otra__') $('ingConcepto').value = '__otra__';
  }
  if ($('ingCategoria')) { // categoría contable del ingreso (mismo patrón: lista + 'Otra')
    const prevC = $('ingCategoria').value;
    $('ingCategoria').innerHTML = ci.map(c=>'<option value="'+esc(c)+'">'+esc(c)+'</option>').join('') +
      '<option value="__otra__">✏️ Otra (escribir...)</option>';
    if (prevC && (ci.indexOf(prevC)!==-1 || prevC==='__otra__')) $('ingCategoria').value = prevC;
    else $('ingCategoria').value = 'Venta de mercancía'; // default
  }
  if ($('gCatList')) $('gCatList').innerHTML = cg.map(c=>'<option value="'+esc(c)+'"></option>').join('');
  if ($('ingCatList')) $('ingCatList').innerHTML = ci.map(c=>'<option value="'+esc(c)+'"></option>').join('');
}
// "Otra" en el select de categoria: muestra el campo para escribirla
function categoriaGastoCambiada(){
  const sel=$('gCategoria'), otra=$('gCategoriaOtra');
  if (!sel || !otra) return;
  const esOtra = sel.value==='__otra__';
  otra.style.display = esOtra ? '' : 'none';
  if (esOtra) otra.focus();
  sugerirNaturalezaGasto_();
}
/* ----- FASE 0-1: naturaleza del gasto (operativo / costo directo / inventario / inversion / retiro) ----- */
const NAT_GASTO_OPTS = {
  operativo:'Gasto operativo',
  costo_directo:'Costo directo de proyecto',
  inventario:'Compra de inventario',
  inversion:'Inversión o adquisición de activo',
  retiro:'Retiro del propietario',
  por_clasificar:'Otro movimiento por clasificar'
};
const TIPO_INGRESO_OPTS = {
  venta:'Venta / cobro operativo',
  otro:'Otro ingreso',
  reembolso:'Reembolso',
  aportacion:'Aportación del propietario',
  prestamo:'Préstamo recibido',
  anticipo:'Anticipo de cliente'
};
function opcionesNaturaleza_(actual){
  actual = actual || 'por_clasificar';
  return Object.keys(NAT_GASTO_OPTS).map(k=>'<option value="'+k+'"'+(k===actual?' selected':'')+'>'+NAT_GASTO_OPTS[k]+'</option>').join('');
}
function opcionesTipoIngreso_(actual){
  actual = actual || 'venta';
  return Object.keys(TIPO_INGRESO_OPTS).map(k=>'<option value="'+k+'"'+(k===actual?' selected':'')+'>'+TIPO_INGRESO_OPTS[k]+'</option>').join('');
}
// Sugerencia local categoria -> naturaleza (usada si el backend aun no tiene mapa_naturalezas)
const NAT_SUGERIDA = {'Compra de mercancía':'inventario','Materiales para obra':'costo_directo','Gasolina y combustible':'operativo','Viáticos':'operativo','Alimentos de trabajo':'operativo','Nómina':'operativo','Renta':'operativo','Servicios':'operativo','Paquetería':'operativo','Papelería':'operativo','Mantenimiento':'operativo','Contabilidad':'operativo','Publicidad y marketing':'operativo','Plataformas y software':'operativo','Equipo y maquinaria':'inversion','Muestrarios':'inversion','Gastos personales':'retiro','Gastos médicos personales':'retiro','Retiros del propietario':'retiro','Otros':'por_clasificar'};
// Sugerencia por categoria: mapa_naturalezas del backend -> NAT_SUGERIDA local -> 'por_clasificar'.
// El usuario SIEMPRE puede cambiar el select manualmente.
function sugerirNaturalezaGasto_(){
  const sel = $('gNaturaleza'); if (!sel) return;
  let cat = $('gCategoria') ? $('gCategoria').value : '';
  if (cat==='__otra__') cat = $('gCategoriaOtra') ? $('gCategoriaOtra').value.trim() : '';
  const mapa = biz.config && biz.config.mapa_naturalezas;
  let sug = (mapa && cat && NAT_GASTO_OPTS[mapa[cat]]) ? mapa[cat]
    : (cat && NAT_GASTO_OPTS[NAT_SUGERIDA[cat]] ? NAT_SUGERIDA[cat] : 'por_clasificar');
  sel.value = sug;
}
/* ----- ETAPA 2: entrada a inventario desde el gasto (naturaleza=inventario) ----- */
function gNaturalezaCambiada(){
  const sel = $('gNaturaleza');
  if ($('gInvBox')) $('gInvBox').style.display = (sel && sel.value==='inventario') ? '' : 'none';
}
function gInvAgregarFila(){
  const box = $('gInvItems');
  if (!box) return;
  const div = document.createElement('div');
  div.className = 'row g-inv-fila';
  div.style.alignItems = 'flex-end';
  div.innerHTML =
    '<div class="g-inv-prod"><label>Producto</label><div style="display:flex;gap:0.4rem;align-items:center;">'+
    '<input type="hidden" class="gInvPid"><span class="gInvNom muted" style="flex:1;font-size:0.85rem;min-width:0;">— elegir —</span>'+
    '<button class="btn btn-sm" type="button" onclick="gInvElegir(this)">Elegir…</button></div></div>'+
    '<div class="g-inv-cant"><label>Cantidad *</label><input type="number" inputmode="decimal" class="gInvCant" min="0" step="any" placeholder="0"></div>'+
    '<div class="g-inv-costo"><label>Costo por pieza</label><input type="text" class="gInvCosto" inputmode="decimal" placeholder="0.00" oninput="mascaraMonto(this)"></div>'+
    '<div class="g-inv-del"><label>&nbsp;</label><button class="btn btn-danger btn-sm" type="button" onclick="this.closest(\'.g-inv-fila\').remove()" title="Quitar" aria-label="Quitar producto">✕</button></div>';
  box.appendChild(div);
}
function gInvElegir(btn){
  elegirProducto(pid=>{
    const fila = btn.closest('.g-inv-fila');
    const p = (biz.productos||[]).filter(x=>String(x.id)===String(pid))[0];
    if (!p || !fila) return;
    fila.querySelector('.gInvPid').value = p.id;
    const nom = fila.querySelector('.gInvNom');
    nom.textContent = (p.codigo ? p.codigo+' · ' : '')+p.nombre;
    nom.classList.remove('muted');
  });
}
// Lee las filas de la seccion inventario. Devuelve {items, almacen_id, error}.
function gInvLeerItems(){
  const out = { items: [], almacen_id: '', error: '' };
  if (!$('gInvActiva') || !$('gInvActiva').checked) return out;
  out.almacen_id = $('gInvAlmacen') ? $('gInvAlmacen').value : '';
  if (!out.almacen_id) { out.error = 'Elige el almacén destino.'; return out; }
  const filas = document.querySelectorAll('#gInvItems .g-inv-fila');
  for (let i = 0; i < filas.length; i++) {
    const f = filas[i];
    const pid = f.querySelector('.gInvPid').value;
    const cantTxt = f.querySelector('.gInvCant').value;
    if (!pid && !cantTxt) continue; // fila vacía
    const cant = Number(cantTxt);
    if (!pid) { out.error = 'Cada fila con cantidad necesita un producto (botón “Elegir…”).'; return out; }
    if (!isFinite(cant) || cant <= 0) { out.error = 'La cantidad debe ser mayor que cero.'; return out; }
    const it = { producto_id: pid, cantidad: cant };
    const costoTxt = f.querySelector('.gInvCosto').value.trim().replace(/,/g, '');
    if (costoTxt) {
      const costo = Number(costoTxt);
      if (!isFinite(costo) || costo < 0) { out.error = 'Costo inválido.'; return out; }
      it.costo_unit = costo;
    }
    out.items.push(it);
  }
  if (!out.items.length) out.error = 'Agrega al menos un producto con cantidad.';
  return out;
}
// Categoría de ingreso: muestra/oculta el campo "Otra" y sugiere el tipo de ingreso (el usuario lo puede cambiar)
function categoriaIngresoCambiada_(){
  const sel=$('ingCategoria'), otra=$('ingCategoriaOtra');
  if (sel && otra) {
    const esOtra = sel.value==='__otra__';
    otra.style.display = esOtra ? '' : 'none';
    if (esOtra) otra.focus();
  }
  const t = $('ingTipo'); if (!t || !sel) return;
  const cat = sel.value==='__otra__' ? (otra ? otra.value.trim() : '') : sel.value;
  const sug = cat==='Aportación del propietario' ? 'aportacion'
    : cat==='Anticipo de cliente' ? 'anticipo'
    : cat==='Otros ingresos operativos' ? 'otro' : 'venta';
  t.value = sug;
}
function pintarCategoriasConfig(){
  const box = (id, tipo, lista) => {
    if (!$(id)) return;
    $(id).innerHTML = '<p class="muted" style="margin:0.3rem 0;">'+(tipo==='gastos'?'Gastos':'Ingresos')+':</p><div>' +
      (lista.length ? lista.map(c=>
        '<span style="display:inline-block;border:1px solid #3a3428;border-radius:10px;padding:1px 8px;margin:2px;font-size:0.75rem;">'+esc(c)+
        ' <a href="javascript:void(0)" data-tipo="'+tipo+'" data-cat="'+esc(c)+'" onclick="quitarCategoria(this)" style="color:#e37c7c;text-decoration:none;">✕</a></span>'
      ).join('') : '<span class="muted">(sin categorías)</span>') + '</div>';
  };
  box('catGastosBox', 'gastos', (biz.config.categorias_gastos)||[]);
  box('catIngresosBox', 'ingresos', (biz.config.categorias_ingresos)||[]);
}
function agregarCategoria(){
  const nombre=$('catNombre').value.trim(), clase=$('catTipo').value;
  if (!nombre) { notice('Escribe el nombre de la categoría.', false); return; }
  apiPost({tipo:'categoria', accion:'agregar', clase, nombre}).then(d=>{
    notice(d&&d.ok?'Categoría agregada.':errMsg(d,'No se pudo agregar.'), !!(d&&d.ok));
    if(d&&d.ok){
      biz.config[clase==='ingresos'?'categorias_ingresos':'categorias_gastos'] = d.categorias;
      $('catNombre').value='';
      pintarCategoriasConfig(); poblarCategorias();
    }
  });
}
// doble paso sin confirm(): el ✕ pide confirmacion a si mismo
function quitarCategoria(el){
  const clase=el.dataset.tipo, nombre=el.dataset.cat;
  if (el.dataset.confirm!=='1') {
    el.dataset.confirm='1'; el.textContent='¿Seguro?';
    setTimeout(()=>{ if(el.isConnected){ el.dataset.confirm=''; el.textContent='✕'; } }, 3000);
    return;
  }
  apiPost({tipo:'categoria', accion:'quitar', clase, nombre}).then(d=>{
    notice(d&&d.ok?('Categoría "'+nombre+'" eliminada del catálogo.'):errMsg(d), !!(d&&d.ok));
    if(d&&d.ok){
      biz.config[clase==='ingresos'?'categorias_ingresos':'categorias_gastos'] = d.categorias;
      pintarCategoriasConfig(); poblarCategorias();
    }
  });
}

/* ----- datalist de proveedores: sugiere los del directorio (Compras >
   Proveedores) pero el campo sigue aceptando texto libre. Lo usan el campo
   Proveedor del gasto (gProveedor) y el del formulario de producto (pProv). ----- */
function cargarProvList(){
  if (!$('provList')) return;
  apiGet('proveedores').then(d=>{
    if (d&&d.ok){ provCache = d.proveedores || []; pintarProvList(); }
  }).catch(()=>{});
}
function pintarProvList(){
  if (!$('provList')) return;
  $('provList').innerHTML = (provCache||[]).filter(p=>String(p.activo)!=='no')
    .map(p=>'<option value="'+esc(p.nombre)+'"></option>').join('');
}

/* ----- gastos ----- */
function limpiarFormGasto(){
  $('gMonto').value=''; $('gDesc').value=''; $('gCategoriaOtra').value='';
  if ($('gProveedor')) $('gProveedor').value='';
  if ($('gCategoria')) $('gCategoria').selectedIndex = 0;
  if ($('gNaturaleza')) $('gNaturaleza').value = 'por_clasificar';
  if ($('gInvActiva')) { $('gInvActiva').checked = false; $('gInvDetalle').style.display = 'none'; }
  if ($('gInvItems')) $('gInvItems').innerHTML = '';
  gNaturalezaCambiada();
  categoriaGastoCambiada();
}
function addExpense(){
  let cat = $('gCategoria') ? $('gCategoria').value : '';
  if (cat==='__otra__') cat = $('gCategoriaOtra').value.trim();
  const monto=leerMonto('gMonto');
  if (!cat || !monto) { notice(cat?'Falta el monto.':'Elige la categoría (o escribe la nueva).', false); return; }
  // categoría nueva escrita a mano: agregarla a la lista de la sesión para no repetir
  if (cat && CAT_GASTOS_FALLBACK.map(c=>c.toLowerCase()).indexOf(cat.toLowerCase())===-1) {
    CAT_GASTOS_FALLBACK.push(cat);
    poblarCategorias();
  }
  notice('⏳ Guardando gasto…', true);
  const monedaG = $('gMoneda').value;
  const inv = ($('gInvBox') && $('gInvBox').style.display !== 'none') ? gInvLeerItems() : { items: [] };
  if (inv.error) { notice(inv.error, false); return; }
  const conInv = inv.items.length > 0;
  apiPost({tipo:'gasto', fecha:$('gFecha').value, categoria:cat, descripcion:$('gDesc').value.trim(),
    monto, moneda:monedaG, naturaleza: ($('gNaturaleza') ? $('gNaturaleza').value : 'por_clasificar'),
    proveedor: ($('gProveedor') ? $('gProveedor').value.trim() : ''),
    ...(conInv ? { almacen_id: inv.almacen_id, items_inventario: inv.items } : {})}).then(d=>{
    if (!(d&&d.ok)) { notice(errMsg(d,'No se pudo guardar.'), false); logCliente('error','gasto', errMsg(d,'respuesta sin ok')+' | categoria='+cat+' monto='+monto); return; }
    // Regla del negocio: todo gasto capturado queda PAGADO de inmediato.
    // Lo pendiente de pago se maneja en Gastos fijos (programados).
    notice('⏳ Registrando el pago…', true);
    apiPost({tipo:'gasto_pago', gasto_id:d.id, fecha:fLocal(), monto, moneda:monedaG,
      metodo:$('gMetodo')?$('gMetodo').value:'Transferencia', notas:''}).then(p=>{
      notice(p&&p.ok
        ? '✅ Gasto y pago registrados — '+(d.folio||'—')+' · '+(p.folio||'—')+' · '+fmtMoney(monto)+' '+monedaG+(conInv?' · 📦 mercancía en inventario.':'.')
        : '⚠️ El gasto '+(d.folio||'—')+' se guardó, pero el PAGO falló: ve a "Cuentas por pagar" y dale clic en Pagar.',
        !!(p&&p.ok));
      limpiarFormGasto(); loadBiz();
    }).catch(()=>{
      notice('⚠️ El gasto '+(d.folio||'—')+' se guardó, pero el PAGO no pudo registrarse (conexión). Ve a "Cuentas por pagar" y dale clic en Pagar.', false);
      logCliente('error','gasto_pago_auto', 'gasto '+(d.folio||'—')+' (id='+d.id+') sin pago: error de conexion');
      limpiarFormGasto(); loadBiz();
    });
  }).catch(()=>{ notice('Error de conexión. Revisa tu internet e intenta de nuevo.', false); logCliente('error','gasto_red', 'sin respuesta del servidor | categoria='+cat+' monto='+monto); });
}
// FASE 5: gasto != pago. Cada gasto lleva folio GAS-, estado (ACTIVA/CANCELADA) y pagos parciales.
let gastosCache = [];
function renderExpenses(list){
  gastosCache = list || [];
  if (!list.length) { $('expTable').innerHTML='<tr><td colspan="9" class="muted">Sin gastos registrados.</td></tr>'; return; }
  $('expTable').innerHTML = list.slice().reverse().map(g=>{
    const est = g.estado || 'ACTIVA';
    const cancelada = est==='CANCELADA';
    const pagado = Number(g.pagado)||0;
    const saldo = Math.max(0, (Number(g.monto)||0) - pagado);
    const colE = cancelada ? '#9a9a9a' : '#e8b96a';
    const acciones = g.id && !cancelada
      ? (saldo>0.001 ? '<button class="btn btn-sm" onclick="showPagoForm(\''+g.id+'\')">Pagar</button> ' : '') +
        '<button class="btn btn-sm" onclick="showGastoEditForm(\''+g.id+'\')">✏️ Editar</button> ' +
        '<button class="btn btn-danger btn-sm" onclick="cancelarGasto(\''+g.id+'\', this)">Cancelar</button>'
      : (cancelada ? '<span class="muted">cancelado</span>' : '');
    return '<tr><td class="gold">'+esc(g.folio||'—')+'</td><td>'+esc(g.fecha)+'</td><td>'+esc(g.categoria)+'</td><td>'+esc(g.descripcion)+'</td>' +
      '<td class="gold">'+fmtMoney(g.monto)+' '+esc(g.moneda)+'</td>' +
      '<td style="color:#7ce3a1;">'+fmtMoney(pagado)+'</td>' +
      '<td>'+(saldo>0.001&&!cancelada?'<span class="gold">'+fmtMoney(saldo)+'</span>':'—')+'</td>' +
      '<td><span style="color:'+colE+';font-weight:600;font-size:0.72rem;">'+esc(est)+'</span></td>' +
      '<td style="white-space:nowrap;">'+acciones+'</td></tr>';}).join('');
}
function renderCXP(d){
  const porPagar = Number(d && d.por_pagar_base)||0;
  const conSaldo = cxpCache.filter(x=>x.saldo_base>0.001).length;
  const pagadas = cxpCache.filter(x=>x.estado_pago==='PAGADA').length;
  if ($('cxpDash')) $('cxpDash').innerHTML =
    '<div class="pnl-card '+(porPagar?'bad':'good')+'"><div class="k">Por pagar ('+esc((d&&d.moneda_base)||'MXN')+')</div><div class="v">'+fmtMoney(porPagar)+'</div></div>' +
    '<div class="pnl-card"><div class="k">Gastos con saldo</div><div class="v">'+conSaldo+'</div></div>' +
    '<div class="pnl-card good"><div class="k">Gastos pagados</div><div class="v">'+pagadas+'</div></div>';
  if (!$('cxpTable')) return;
  const orden = cxpCache.slice().sort((a,b)=>(Number(b.saldo_base>0.001))-(Number(a.saldo_base>0.001)));
  $('cxpTable').innerHTML = orden.length ? orden.map(x=>{
    const col = x.estado_pago==='PAGADA'?'#7ce3a1':(x.estado_pago==='PARCIAL'?'#e8b96a':'#e37c7c');
    return '<tr><td class="gold">'+esc(x.folio||'—')+'</td><td>'+esc(x.fecha)+'</td><td>'+esc(x.categoria)+'</td>' +
      '<td>'+fmtMoney(x.total)+' '+esc(x.moneda)+'</td><td style="color:#7ce3a1;">'+fmtMoney(x.pagado)+'</td>' +
      '<td class="gold">'+fmtMoney(x.saldo)+'</td>' +
      '<td><span style="color:'+col+';font-weight:600;font-size:0.72rem;">'+esc(x.estado_pago)+'</span></td>' +
      '<td style="white-space:nowrap;">'+(x.saldo>0.001?'<button class="btn btn-sm" onclick="showPagoForm(\''+x.gasto_id+'\')">Pagar</button>':'')+'</td></tr>';
  }).join('') : '<tr><td colspan="8" class="muted">Sin gastos pendientes de pago.</td></tr>';
  $('pagosTable').innerHTML = pagosCache.length ? pagosCache.map(p=>
    '<tr><td class="gold">'+esc(p.folio||'—')+'</td><td>'+esc(p.fecha)+'</td><td>'+esc(p.gasto_folio||'—')+'</td>' +
    '<td>'+esc(p.categoria||'—')+'</td><td class="gold">'+fmtMoney(p.monto)+' '+esc(p.moneda)+'</td><td>'+esc(p.metodo||'—')+'</td></tr>').join('')
    : '<tr><td colspan="6" class="muted">Sin pagos registrados.</td></tr>';
}
function showPagoForm(gastoId){
  const x = cxpCache.filter(g=>String(g.gasto_id)===String(gastoId))[0];
  if (!x) { notice('Recarga la pestaña para ver el saldo actualizado.', false); return; }
  $('pagoForms').innerHTML = '<div class="card-box"><p style="margin-bottom:0.5rem;"><strong>Registrar pago — '+esc(x.folio)+'</strong> <span class="muted">'+esc(x.categoria)+' · saldo '+fmtMoney(x.saldo)+' '+esc(x.moneda)+'</span></p><div class="row">' +
    '<div><label>Fecha</label><input type="date" id="pgFecha" value="'+fLocal()+'"></div>' +
    '<div><label>Monto *</label><div class="monto-wrap"><span class="monto-sign">$</span><input type="text" inputmode="decimal" class="monto" id="pgMonto" value="'+fmtNum_(x.saldo)+'" oninput="mascaraMonto(this)"></div></div>' +
    '<div><label>Moneda</label><select id="pgMoneda"><option value="'+esc(x.moneda)+'">'+esc(x.moneda)+'</option><option value="MXN">MXN</option><option value="USD">USD</option></select></div>' +
    '<div><label>Método</label><select id="pgMetodo"><option>Efectivo</option><option>Transferencia</option><option>Tarjeta</option><option>Depósito</option><option>Otro</option></select></div>' +
    '</div><label>Notas</label><input id="pgNotas">' +
    '<div class="toolbar" style="margin-top:1rem;"><button class="btn btn-solid btn-sm" onclick="savePago(\''+x.gasto_id+'\')">Guardar pago</button> ' +
    '<button class="btn btn-sm" onclick="$(\'pagoForms\').innerHTML=\'\'">Cerrar</button></div></div>';
  $('pagoForms').scrollIntoView({behavior:'smooth', block:'nearest'});
  notice('👇 Completa los datos del pago abajo y dale clic en "Guardar pago".', true);
}
function savePago(gastoId){
  const monto = leerMonto('pgMonto');
  if (monto <= 0) { notice('El monto debe ser mayor que cero.', false); return; }
  notice('⏳ Registrando pago…', true);
  apiPost({tipo:'gasto_pago', gasto_id:gastoId, fecha:$('pgFecha').value, monto,
    moneda:$('pgMoneda').value, metodo:$('pgMetodo').value, notas:$('pgNotas').value.trim()}).then(d=>{
    notice(d&&d.ok?('Pago '+(d.folio||'')+' registrado. Gasto ahora: '+d.estado_pago+'.'):errMsg(d), !!(d&&d.ok));
    if(d&&d.ok){ $('pagoForms').innerHTML=''; loadBiz(); }
  }).catch(()=>notice('Error de conexión.', false));
}
// doble paso sin confirm(): el boton pide confirmacion a si mismo
function cancelarGasto(id, btn){
  if (btn.dataset.confirm !== '1') {
    btn.dataset.confirm = '1'; btn.textContent = '¿Seguro? Clic de nuevo';
    setTimeout(()=>{ if (btn.isConnected){ btn.dataset.confirm=''; btn.textContent='Cancelar'; } }, 4000);
    return;
  }
  notice('⏳ Cancelando gasto…', false);
  apiPost({tipo:'gasto_cancelar', id}).then(d=>{
    notice(d&&d.ok?'Gasto cancelado (baja lógica; queda en el historial).':errMsg(d), !!(d&&d.ok));
    if(d&&d.ok) loadBiz();
  }).catch(()=>{ notice('Error de conexión. Intenta de nuevo.', false); logCliente('error','cancelar_gasto', 'id='+id); });
}



/* ----- gastos fijos (programados) ----- */
let fijosCache = [];
let fijosAvisados = false; // el aviso global de vencimientos se muestra 1 vez por sesion

function loadFijos(){
  if (!$('fijosTable')) return;
  apiGet('gastos_fijos').then(d=>{
    fijosCache = (d && d.fijos) || [];
    renderFijos();
    avisarVencimientosFijos();
  }).catch(()=>{ $('fijosTable').innerHTML='<tr><td colspan="8" class="muted">No se pudo cargar. Intenta de nuevo.</td></tr>'; });
}

// dias desde hoy hasta la fecha (negativo = vencido). Base local, sin sorpasas de horario.
function diasHasta_(fecha){
  if (!fecha || !/^\d{4}-\d{2}-\d{2}$/.test(String(fecha))) return null;
  const hoy = new Date(); hoy.setHours(0,0,0,0);
  const d = new Date(String(fecha)+'T00:00:00');
  return Math.round((d - hoy) / 86400000);
}

function alertaFijo_(f){
  const dias = diasHasta_(f.proxima_fecha);
  if (dias === null) return {txt:'<span class="muted">sin fecha</span>', nivel:0, dias};
  if (dias < 0)  return {txt:'🔴 Vencido hace '+(-dias)+' día'+(-dias===1?'':'s'), nivel:2, dias};
  if (dias === 0) return {txt:'🔴 Vence HOY', nivel:2, dias};
  if (dias <= 3) return {txt:'🟠 Por vencer en '+dias+' día'+(dias===1?'':'s'), nivel:1, dias};
  return {txt:'🟢 En '+dias+' días', nivel:0, dias};
}

function renderFijos(){
  if (!$('fijosTable')) return;
  const orden = fijosCache.slice().sort((a,b)=>{
    const ea = String(a.estado)==='CANCELADA' ? 1 : 0, eb = String(b.estado)==='CANCELADA' ? 1 : 0;
    if (ea !== eb) return ea - eb;
    return String(a.proxima_fecha||'').localeCompare(String(b.proxima_fecha||''));
  });
  const activos = orden.filter(f=>String(f.estado)!=='CANCELADA');
  const vencidos = activos.filter(f=>alertaFijo_(f).nivel===2).length;
  const porVencer = activos.filter(f=>alertaFijo_(f).nivel===1).length;
  if ($('fijosDash')) $('fijosDash').innerHTML =
    '<div class="pnl-card '+(vencidos?'bad':'good')+'"><div class="k">🔴 Vencidos</div><div class="v">'+vencidos+'</div></div>' +
    '<div class="pnl-card '+(porVencer?'bad':'')+'"><div class="k">🟠 Por vencer (≤3 días)</div><div class="v">'+porVencer+'</div></div>' +
    '<div class="pnl-card"><div class="k">Gastos fijos activos</div><div class="v">'+activos.length+'</div></div>';
  if (!orden.length) { $('fijosTable').innerHTML='<tr><td colspan="8" class="muted">Sin gastos fijos. Programa el primero arriba (renta, internet, nómina...).</td></tr>'; return; }
  const FREC_TXT = {semanal:'Cada semana', quincenal:'Cada 2 semanas', mensual:'Cada mes', anual:'Cada año'};
  $('fijosTable').innerHTML = orden.map(f=>{
    const cancelado = String(f.estado)==='CANCELADA';
    const al = alertaFijo_(f);
    const acciones = cancelado ? '<span class="muted">cancelado</span>'
      : '<button class="btn btn-sm" onclick="generarFijo(\''+f.id+'\', this)">Generar gasto</button> ' +
        '<button class="btn btn-danger btn-sm" onclick="quitarFijo(\''+f.id+'\', this)">Cancelar</button>';
    return '<tr'+(cancelado?' style="opacity:0.5;"':'')+'><td><strong>'+esc(f.concepto)+'</strong>'+(f.notas?'<br><span class="muted">'+esc(f.notas)+'</span>':'')+'</td>' +
      '<td>'+esc(f.categoria)+'</td>' +
      '<td class="gold">'+fmtMoney(f.monto)+' '+esc(f.moneda)+'</td>' +
      '<td>'+esc(FREC_TXT[f.frecuencia]||f.frecuencia)+'</td>' +
      '<td>'+esc(f.proxima_fecha||'—')+'</td>' +
      '<td style="font-weight:600;font-size:0.78rem;white-space:nowrap;">'+al.txt+'</td>' +
      '<td>'+(f.gasto_folio_ultimo?'<span class="muted">'+esc(f.gasto_folio_ultimo)+'</span>':'—')+'</td>' +
      '<td style="white-space:nowrap;">'+acciones+'</td></tr>';
  }).join('');
}

// Aviso una sola vez por sesion si hay vencidos o proximos a vencer
function avisarVencimientosFijos(){
  if (fijosAvisados) return;
  fijosAvisados = true;
  const activos = fijosCache.filter(f=>String(f.estado)!=='CANCELADA');
  const vencidos = activos.filter(f=>alertaFijo_(f).nivel===2);
  const proximos = activos.filter(f=>alertaFijo_(f).nivel===1);
  if (vencidos.length) {
    notice('🔴 Gastos fijos VENCIDOS: '+vencidos.map(f=>esc(f.concepto)).join(', ')+'. Ve a Dinero → Gastos fijos.', false);
  } else if (proximos.length) {
    notice('🟠 Pronto vence(n): '+proximos.map(f=>esc(f.concepto)+' ('+esc(f.proxima_fecha)+')').join(', ')+'.', true);
  }
}

function addFijo(){
  const concepto=$('fConcepto').value.trim(), monto=leerMonto('fMonto');
  if (!concepto || !monto) { notice('Falta el concepto o el monto.', false); return; }
  if (!$('fProxima').value) { notice('Elige la fecha del próximo pago.', false); return; }
  notice('⏳ Guardando gasto fijo…', true);
  apiPost({tipo:'gasto_fijo', accion:'agregar', concepto, categoria:$('fCategoria').value.trim(),
    monto, moneda:$('fMoneda').value, frecuencia:$('fFrecuencia').value,
    proxima_fecha:$('fProxima').value, notas:$('fNotas').value.trim()}).then(d=>{
    notice(d&&d.ok
      ? '✅ Gasto fijo correcto — '+esc(concepto)+'. Próximo pago: '+(d.proxima_fecha||$('fProxima').value)+'.'
      : errMsg(d,'No se pudo guardar.'), !!(d&&d.ok));
    if(d&&d.ok){ $('fConcepto').value=''; $('fMonto').value=''; $('fNotas').value=''; $('fCategoria').value=''; loadFijos(); }
  }).catch(()=>notice('Error de conexión. Revisa tu internet e intenta de nuevo.', false));
}

// doble paso sin confirm(): el boton pide confirmacion a si mismo
function generarFijo(id, btn){
  if (btn.dataset.confirm!=='1') {
    btn.dataset.confirm='1'; btn.textContent='¿Seguro? Genera el gasto';
    setTimeout(()=>{ if (btn.isConnected){ btn.dataset.confirm=''; btn.textContent='Generar gasto'; } }, 3000);
    return;
  }
  notice('⏳ Generando gasto…', true);
  apiPost({tipo:'gasto_fijo', accion:'generar', id}).then(d=>{
    notice(d&&d.ok
      ? '✅ Gasto '+(d.folio||'—')+' generado (quedó POR PAGAR). Próximo pago programado: '+d.proxima_fecha+'.'
      : errMsg(d,'No se pudo generar.'), !!(d&&d.ok));
    if(d&&d.ok) loadFijos();
  }).catch(()=>notice('Error de conexión. Intenta de nuevo.', false));
}

// doble paso sin confirm(): el boton pide confirmacion a si mismo
function quitarFijo(id, btn){
  if (btn.dataset.confirm!=='1') {
    btn.dataset.confirm='1'; btn.textContent='¿Seguro?';
    setTimeout(()=>{ if (btn.isConnected){ btn.dataset.confirm=''; btn.textContent='Cancelar'; } }, 3000);
    return;
  }
  apiPost({tipo:'gasto_fijo', accion:'quitar', id}).then(d=>{
    notice(d&&d.ok?'Gasto fijo cancelado (se conserva en el historial).':errMsg(d), !!(d&&d.ok));
    if(d&&d.ok) loadFijos();
  }).catch(()=>notice('Error de conexión. Intenta de nuevo.', false));
}


/* ----- edicion de gasto e ingreso capturados ----- */
function opcionesCategoria_(lista, actual) {
  const cats = lista.concat(['__otra__']);
  return cats.map(c => c==='__otra__'
    ? '<option value="__otra__">✏️ Otra (escribir...)</option>'
    : '<option value="'+esc(c)+'"'+(c===actual?' selected':'')+'>'+esc(c)+'</option>').join('');
}
function categoriasGastoActual_(){
  const unir = (base, cfgList) => {
    const out = base.slice(), vistos = base.map(c=>c.toLowerCase());
    ((cfgList)||[]).forEach(c=>{ const x=String(c).trim(); if (x && vistos.indexOf(x.toLowerCase())===-1){ vistos.push(x.toLowerCase()); out.push(x); } });
    return out;
  };
  return unir(CAT_GASTOS_FALLBACK, biz.config && biz.config.categorias_gastos);
}
function categoriasIngresoActual_(){
  const unir = (base, cfgList) => {
    const out = base.slice(), vistos = base.map(c=>c.toLowerCase());
    ((cfgList)||[]).forEach(c=>{ const x=String(c).trim(); if (x && vistos.indexOf(x.toLowerCase())===-1){ vistos.push(x.toLowerCase()); out.push(x); } });
    return out;
  };
  return unir(CAT_INGRESOS_FALLBACK, biz.config && biz.config.categorias_ingresos);
}
function editCategoriaCambiada_(selId, otraId){
  const sel=$(selId), otra=$(otraId);
  if (!sel||!otra) return;
  const esOtra = sel.value==='__otra__';
  otra.style.display = esOtra ? '' : 'none';
  if (esOtra) otra.focus();
}
function showGastoEditForm(id){
  const g = gastosCache.filter(x=>String(x.id)===String(id))[0];
  if (!g) { notice('Recarga la pestaña para editar este gasto.', false); return; }
  const cats = categoriasGastoActual_();
  $('pagoForms').innerHTML = '<div class="card-box"><p style="margin-bottom:0.5rem;"><strong>✏️ Editar gasto — '+esc(g.folio||'—')+'</strong></p><div class="row">' +
    '<div><label>Fecha</label><input type="date" id="geFecha" value="'+esc(String(g.fecha||'').slice(0,10))+'"></div>' +
    '<div><label>Categoría *</label><select id="geCategoria" onchange="editCategoriaCambiada_(\'geCategoria\',\'geCategoriaOtra\')">'+opcionesCategoria_(cats, g.categoria)+'</select>' +
      '<input id="geCategoriaOtra" placeholder="Escribe la categoría..." value="'+esc(cats.indexOf(g.categoria)===-1?g.categoria:'')+'" style="display:'+(cats.indexOf(g.categoria)===-1?'':'none')+';margin-top:0.4rem;"></div>' +
    '<div><label>Monto *</label><div class="monto-wrap"><span class="monto-sign">$</span><input type="text" inputmode="decimal" class="monto" id="geMonto" value="'+fmtNum_(g.monto)+'" oninput="mascaraMonto(this)"></div></div>' +
    '<div><label>Moneda</label><select id="geMoneda"><option value="MXN"'+(g.moneda==='MXN'?' selected':'')+'>MXN</option><option value="USD"'+(g.moneda==='USD'?' selected':'')+'>USD</option></select></div>' +
    '<div><label>Tipo de movimiento</label><select id="geNaturaleza">'+opcionesNaturaleza_(g.naturaleza)+'</select></div>' +
    '</div><label>Descripción</label><input id="geDesc" value="'+esc(g.descripcion||'')+'">' +
    '<div class="toolbar" style="margin-top:1rem;"><button class="btn btn-solid btn-sm" onclick="saveGastoEdit(\''+g.id+'\')">💾 Guardar cambios</button> ' +
    '<button class="btn btn-sm" onclick="$(\'pagoForms\').innerHTML=\'\'">Cerrar</button></div></div>';
  $('pagoForms').scrollIntoView({behavior:'smooth', block:'nearest'});
}
function saveGastoEdit(id){
  let cat = $('geCategoria').value;
  if (cat==='__otra__') cat = $('geCategoriaOtra').value.trim();
  const monto = leerMonto('geMonto');
  if (!cat || !monto) { notice(cat?'Falta el monto.':'Elige la categoría.', false); return; }
  notice('⏳ Guardando cambios…', true);
  apiPost({tipo:'gasto_editar', id, fecha:$('geFecha').value, categoria:cat,
    descripcion:$('geDesc').value.trim(), monto, moneda:$('geMoneda').value,
    naturaleza: ($('geNaturaleza') ? $('geNaturaleza').value : undefined)}).then(d=>{
    notice(d&&d.ok?('✅ Gasto actualizado — '+cat+' · '+fmtMoney(monto)+' '+$('geMoneda').value+'.'):errMsg(d,'No se pudo editar.'), !!(d&&d.ok));
    if(d&&d.ok){ $('pagoForms').innerHTML=''; loadBiz(); }
  }).catch(()=>notice('Error de conexión. Intenta de nuevo.', false));
}
function showIngresoEditForm(id){
  const c = (typeof cobrosCache!=='undefined' ? cobrosCache : []).filter(x=>String(x.id)===String(id))[0];
  if (!c) { notice('Recarga la pestaña para editar este ingreso.', false); return; }
  const cats = categoriasIngresoActual_();
  const concepto = c.cliente || '';
  const catIng = c.categoria || 'Otros'; // ingresos capturados antes de la categoría: 'Otros'
  $('cobForms').innerHTML = '<div class="card-box"><p style="margin-bottom:0.5rem;"><strong>✏️ Editar ingreso — '+esc(c.folio||'—')+'</strong></p><div class="row">' +
    '<div><label>Fecha</label><input type="date" id="ieFecha" value="'+esc(String(c.fecha||'').slice(0,10))+'"></div>' +
    '<div><label>Concepto / Categoría *</label><select id="ieConcepto" onchange="editCategoriaCambiada_(\'ieConcepto\',\'ieConceptoOtra\')">'+opcionesCategoria_(cats, concepto)+'</select>' +
      '<input id="ieConceptoOtra" placeholder="Escribe el concepto..." value="'+esc(cats.indexOf(concepto)===-1?concepto:'')+'" style="display:'+(cats.indexOf(concepto)===-1?'':'none')+';margin-top:0.4rem;"></div>' +
    '<div><label>Categoría</label><select id="ieCategoria" onchange="editCategoriaCambiada_(\'ieCategoria\',\'ieCategoriaOtra\')">'+opcionesCategoria_(cats, catIng)+'</select>' +
      '<input id="ieCategoriaOtra" placeholder="Escribe la categoría..." value="'+esc(cats.indexOf(catIng)===-1?catIng:'')+'" style="display:'+(cats.indexOf(catIng)===-1?'':'none')+';margin-top:0.4rem;"></div>' +
    '<div><label>Monto *</label><div class="monto-wrap"><span class="monto-sign">$</span><input type="text" inputmode="decimal" class="monto" id="ieMonto" value="'+fmtNum_(c.monto)+'" oninput="mascaraMonto(this)"></div></div>' +
    '<div><label>Moneda</label><select id="ieMoneda"><option value="MXN"'+(c.moneda==='MXN'?' selected':'')+'>MXN</option><option value="USD"'+(c.moneda==='USD'?' selected':'')+'>USD</option></select></div>' +
    '<div><label>Método</label><select id="ieMetodo">'+['Efectivo','Transferencia','Tarjeta','Depósito','Otro'].map(m=>'<option'+(c.metodo===m?' selected':'')+'>'+m+'</option>').join('')+'</select></div>' +
    '<div><label>Tipo de ingreso</label><select id="ieTipo">'+opcionesTipoIngreso_(c.tipo)+'</select></div>' +
    '</div><label>Notas</label><input id="ieNotas" value="'+esc(c.notas||'')+'">' +
    '<div class="toolbar" style="margin-top:1rem;"><button class="btn btn-solid btn-sm" onclick="saveIngresoEdit(\''+c.id+'\')">💾 Guardar cambios</button> ' +
    '<button class="btn btn-sm" onclick="$(\'cobForms\').innerHTML=\'\'">Cerrar</button></div></div>';
  $('cobForms').scrollIntoView({behavior:'smooth', block:'nearest'});
}
function saveIngresoEdit(id){
  let concepto = $('ieConcepto').value;
  if (concepto==='__otra__') concepto = $('ieConceptoOtra').value.trim();
  let categoria = $('ieCategoria') ? $('ieCategoria').value : '';
  if (categoria==='__otra__') categoria = $('ieCategoriaOtra').value.trim();
  if (!categoria) categoria = 'Otros';
  const monto = leerMonto('ieMonto');
  if (!concepto || !monto) { notice(concepto?'Falta el monto.':'Elige el concepto.', false); return; }
  const cEx = (typeof cobrosCache!=='undefined' ? cobrosCache : []).filter(x=>String(x.id)===String(id))[0];
  notice('⏳ Guardando cambios…', true);
  apiPost({tipo:'ingreso_editar', id, fecha:$('ieFecha').value, concepto, categoria, monto,
    moneda:$('ieMoneda').value, metodo:$('ieMetodo').value, notas:$('ieNotas').value.trim(),
    tipo_ingreso: ($('ieTipo') ? $('ieTipo').value : (cEx && String(cEx.tipo)==='otro' ? 'otro' : 'venta'))}).then(d=>{
    notice(d&&d.ok?('✅ Ingreso actualizado — '+concepto+' · '+fmtMoney(monto)+' '+$('ieMoneda').value+'.'):errMsg(d,'No se pudo editar.'), !!(d&&d.ok));
    if(d&&d.ok){ $('cobForms').innerHTML=''; loadCXC(); }
  }).catch(()=>notice('Error de conexión. Intenta de nuevo.', false));
}


/* ----- FASE 0-1: retiros del propietario (seccion dentro del tab de Gastos) ----- */
function loadRetiros(){
  if (!$('retirosBox')) return;
  const desde = ($('retDesde') && $('retDesde').value) || '';
  const hasta = ($('retHasta') && $('retHasta').value) || '';
  const agrupar = ($('retAgrupar') && $('retAgrupar').value) || 'total';
  const tBody = $('retirosTable'), gBody = $('retirosGrupos'), tot = $('retirosTotal');
  if (tBody) tBody.innerHTML = '<tr><td colspan="6" class="muted">Cargando…</td></tr>';
  apiGet('retiros&desde=' + encodeURIComponent(desde) + '&hasta=' + encodeURIComponent(hasta) + '&agrupar=' + agrupar).then(d=>{
    if (!d || !d.ok) {
      if (tot) tot.innerHTML = '<p class="muted">'+esc(errMsg(d,'Sin acceso.'))+'</p>';
      if (tBody) tBody.innerHTML = '<tr><td colspan="6" class="muted">Sin datos.</td></tr>';
      if (gBody) gBody.innerHTML = '';
      return;
    }
    const base = d.moneda_base || (biz.config && biz.config.moneda_base) || 'MXN';
    const f = n => fmtMoney(n) + ' ' + base;
    if (tot) tot.innerHTML =
      '<div class="pnl-card bad"><div class="k">Total retirado ('+esc(base)+')</div><div class="v">'+f(d.total_base)+'</div></div>' +
      '<div class="pnl-card"><div class="k">Movimientos</div><div class="v">'+fmtNum_(d.total_movimientos)+'</div></div>';
    const rets = d.retiros || [];
    if (tBody) tBody.innerHTML = rets.length ? rets.map(r=>
      '<tr><td class="gold">'+esc(r.folio||'—')+'</td><td>'+esc(r.fecha)+'</td>' +
      '<td>'+esc(r.descripcion||r.categoria||'—')+'</td>' +
      '<td class="gold">'+fmtMoney(r.monto)+' '+esc(r.moneda||'')+'</td>' +
      '<td>'+esc(r.metodo||'—')+'</td>' +
      '<td class="muted">'+f(r.monto_base)+'</td></tr>').join('')
      : '<tr><td colspan="6" class="muted">Sin retiros en el rango.</td></tr>';
    const grupos = d.grupos || [];
    if (gBody) gBody.innerHTML = grupos.length
      ? '<p class="muted" style="margin:0.3rem 0;">Agrupado por '+esc(agrupar)+':</p><div class="table-scroll"><table><tbody>' + grupos.map(g=>
        '<tr><td>'+esc(g.periodo)+'</td><td style="text-align:right;" class="muted">'+fmtNum_(g.movimientos)+' mov.</td>' +
        '<td style="text-align:right;" class="gold">'+f(g.monto_base)+'</td></tr>').join('') + '</tbody></table></div>'
      : '';
  }).catch(()=>{
    if (tot) tot.innerHTML = '<p class="muted">Error de conexión.</p>';
    if (tBody) tBody.innerHTML = '<tr><td colspan="6" class="muted">Error de conexión.</td></tr>';
  });
}
