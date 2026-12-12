/* ---------- COTIZADOR PROFESIONAL (formato propuesta ADIS) ---------- */
const TIPOS_PROYECTO = ['Centro de TV decorativo','Puerta oculta','Isla de cocina','Remodelación de cocina','Remodelación de baño','Muro decorativo','Barra decorativa','Plafón decorativo','Fachada / muro exterior','Revestimiento de columnas','Nichos decorativos','Área comercial'];
const GARANTIA_COBERTURA = ['7 meses de garantía en la instalación a partir de la entrega del proyecto.','Correcciones dentro de cobertura sin costo de mano de obra.','Materiales sujetos a la garantía y plazos de cada fabricante.','Toda solicitud se evalúa conforme a las condiciones de garantía.'];
const GARANTIA_NO_CUBRE = ['Golpes, accidentes o mal uso; desgaste normal de materiales.','Humedad, filtraciones o fugas ajenas a nuestra instalación.','Modificaciones o reparaciones realizadas por terceros.','Movimientos, asentamientos o problemas estructurales del inmueble.','Daños por condiciones externas al trabajo realizado por ADIS.'];
const LOGISTICA = [['PROTECCIÓN DEL ESPACIO','Barreras contra polvo y residuos; protección de pisos, muebles y superficies; delimitación del área de trabajo.'],['HORARIOS Y COORDINACIÓN','Programación previa de días y horarios, coordinación de cuadrilla y comunicación de avances relevantes.'],['ORDEN Y LIMPIEZA','Recolección de residuos y limpieza del área al final de cada jornada y al concluir el proyecto.'],['SUPERVISIÓN Y ENTREGA','Supervisión durante la instalación, inspección final y entrega del proyecto conforme a lo acordado.']];

/* ----- BILINGÜE 2026-12-01: documento de la cotización en ES o EN -----
   El idioma vive en prop.idioma y se guarda dentro del JSON 'datos' de la
   fila (sin cambio de esquema en Sheets): al cargar una cotización del
   historial, el documento/PDF/WhatsApp salen en su idioma original.
   Los textos libres capturados a mano tienen gemelo opcional *_en: si se
   llenó y el documento va en EN, se usa la versión inglesa; si no, sale
   el texto tal cual se escribió. */
const TIPOS_PROYECTO_EN = ['Decorative TV center','Hidden door','Kitchen island','Kitchen remodeling','Bathroom remodeling','Decorative wall','Decorative bar','Decorative ceiling','Exterior facade / wall','Column cladding','Decorative niches','Commercial space'];
const GARANTIA_COBERTURA_EN = ['7-month warranty on the installation, starting from the delivery of the project.','Corrections within warranty coverage at no labor cost.','Materials are subject to the warranty and terms of each manufacturer.','Every request is evaluated according to the warranty conditions.'];
const GARANTIA_NO_CUBRE_EN = ['Blows, accidents or misuse; normal wear and tear of materials.','Moisture, leaks or seepage unrelated to our installation.','Modifications or repairs performed by third parties.','Movements, settling or structural problems of the property.','Damage caused by conditions external to the work performed by ADIS.'];
const LOGISTICA_EN = [['SPACE PROTECTION','Dust and debris barriers; protection of floors, furniture and surfaces; delimitation of the work area.'],['SCHEDULING & COORDINATION','Prior scheduling of days and working hours, crew coordination and communication of relevant progress.'],['ORDER & CLEANLINESS','Debris collection and cleaning of the area at the end of every workday and upon project completion.'],['SUPERVISION & DELIVERY','Supervision during the installation, final inspection and delivery of the project as agreed.']];
const DEF_FORMA_PAGO = '50% al iniciar la instalación · 50% al finalizar el proyecto, contra entrega.';
const DEF_FORMA_PAGO_EN = '50% upon installation start · 50% upon project completion, against delivery.';
const DEF_ALCANCE_EXTRA = 'La propuesta contempla exclusivamente lo especificado. Modificaciones o trabajos adicionales se autorizan previamente y se cotizan por separado.';
const DEF_ALCANCE_EXTRA_EN = 'This proposal covers exclusively what is specified. Modifications or additional work are previously authorized and quoted separately.';
const PROP_I18N = {
  docTitle:{ES:'PROPUESTA DE REMODELACIÓN',EN:'REMODELING PROPOSAL'},
  quoteNo:{ES:'COTIZACIÓN N.º',EN:'QUOTE NO.'},
  fecha:{ES:'FECHA',EN:'DATE'},
  slogan:{ES:'Creando espacios, reinventando hogares.',EN:'Creating spaces, reinventing homes.'},
  sec01:{ES:'01 · DATOS DEL CLIENTE Y DEL PROYECTO',EN:'01 · CLIENT & PROJECT INFORMATION'},
  cliente:{ES:'CLIENTE',EN:'CLIENT'},
  proyecto:{ES:'PROYECTO',EN:'PROJECT'},
  ubicacion:{ES:'UBICACIÓN',EN:'LOCATION'},
  vigencia:{ES:'VIGENCIA',EN:'VALIDITY'},
  elaboro:{ES:'ELABORÓ',EN:'PREPARED BY'},
  diasNat:{ES:'días naturales',EN:'calendar days'},
  sec02:{ES:'02 · ALCANCE DEL PROYECTO',EN:'02 · PROJECT SCOPE'},
  fotoBox:{ES:'FOTOGRAFÍA / RENDER DEL PROYECTO',EN:'PROJECT PHOTO / RENDER'},
  fotoBoxHint:{ES:'(se mostrará aquí la imagen que subas en la sección 02 del formulario)',EN:'(the image uploaded in form section 02 will be shown here)'},
  otro:{ES:'Otro:',EN:'Other:'},
  area:{ES:'ÁREA A TRANSFORMAR',EN:'AREA TO TRANSFORM'},
  materiales:{ES:'MATERIALES PRINCIPALES',EN:'MAIN MATERIALS'},
  descBreve:{ES:'DESCRIPCIÓN BREVE DEL PROYECTO',EN:'BRIEF PROJECT DESCRIPTION'},
  sec03:{ES:'03 · INVERSIÓN TOTAL DEL PROYECTO',EN:'03 · TOTAL PROJECT INVESTMENT'},
  subtotal:{ES:'SUBTOTAL',EN:'SUBTOTAL'},
  iva:{ES:'IVA',EN:'VAT'},
  total:{ES:'TOTAL',EN:'TOTAL'},
  notaInversion:{ES:'La inversión contempla los materiales, insumos, preparación, instalación y servicios especificados en esta propuesta.',EN:'The investment includes the materials, supplies, preparation, installation and services specified in this proposal.'},
  sec04:{ES:'04 · FOTOGRAFÍAS DE PRODUCTOS Y MATERIALES',EN:'04 · PRODUCT & MATERIAL PHOTOS'},
  fotosVacio:{ES:'Aquí se mostrarán las fotos de productos que subas en la sección 04 del formulario.',EN:'Photos of the products uploaded in form section 04 will be shown here.'},
  sec05:{ES:'05 · ESPECIFICACIONES TÉCNICAS Y NOTAS',EN:'05 · TECHNICAL SPECIFICATIONS & NOTES'},
  especVacio:{ES:'Acabados, medidas, marcas, colores u observaciones relevantes para el cliente.',EN:'Finishes, dimensions, brands, colors or remarks relevant to the client.'},
  sec06:{ES:'06 · CONDICIONES COMERCIALES',EN:'06 · COMMERCIAL TERMS'},
  formaPago:{ES:'FORMA DE PAGO',EN:'PAYMENT TERMS'},
  tiempoEntrega:{ES:'TIEMPO DE ENTREGA',EN:'DELIVERY TIME'},
  tiempoTxt:{ES:'Duración estimada: {d} días de trabajo. Puede variar por condiciones del área o modificaciones autorizadas.',EN:'Estimated duration: {d} working days. It may vary depending on site conditions or authorized changes.'},
  vigenciaCot:{ES:'VIGENCIA DE LA COTIZACIÓN',EN:'QUOTE VALIDITY'},
  vigenciaTxt:{ES:'Vigente por {d} días naturales a partir de la fecha de emisión; después de ese plazo, precios y condiciones se confirman por escrito.',EN:'Valid for {d} calendar days from the issue date; after that period, prices and conditions must be confirmed in writing.'},
  alcanceTrab:{ES:'ALCANCE Y TRABAJOS ADICIONALES',EN:'SCOPE & ADDITIONAL WORK'},
  sec07:{ES:'07 · GARANTÍA ADIS',EN:'07 · ADIS WARRANTY'},
  cobertura:{ES:'COBERTURA',EN:'COVERAGE'},
  noCubre:{ES:'LA GARANTÍA NO CUBRE',EN:'WARRANTY DOES NOT COVER'},
  sec08:{ES:'08 · LOGÍSTICA PREMIUM ADIS',EN:'08 · ADIS PREMIUM LOGISTICS'},
  sec09:{ES:'09 · ACEPCIÓN DE LA PROPUESTA',EN:'09 · PROPOSAL ACCEPTANCE'},
  aceptaTxt:{ES:'Con la firma de este documento, el cliente acepta el alcance, la inversión y las condiciones descritas en la presente cotización.',EN:'By signing this document, the client accepts the scope, investment and conditions described in this quote.'},
  firmaCliente:{ES:'CLIENTE',EN:'CLIENT'},
  firmaAdis:{ES:'ADIS DISEÑOS & REMODELACIONES',EN:'ADIS DESIGNS & REMODELING'},
  nombre:{ES:'NOMBRE',EN:'NAME'},
  firma:{ES:'FIRMA',EN:'SIGNATURE'},
  firmaFecha:{ES:'FECHA',EN:'DATE'},
  footThanks:{ES:'GRACIAS POR CONFIAR EN ADIS',EN:'THANK YOU FOR TRUSTING ADIS'}
};
function qpT(k){ const e = PROP_I18N[k]; if (!e) return k; return prop.idioma === 'EN' ? e.EN : e.ES; }

/* ----- traducción automática ES→EN de los datos capturados (2026-12-07) -----
   Solo afecta al DOCUMENTO (vista previa / PDF / imprimir / WhatsApp): la
   captura sigue 100% en español. Cadena de traductores gratuitos SIN API key
   (Google gtx → MyMemory); si no hay red, el texto sale en español — jamás
   bloquea la cotización. Cada campo cachea {src,dst} en prop.traducciones
   (persiste en el JSON 'datos'): si el texto origen cambia, el cache se
   invalida solo y se retraduce. Los nombres de persona (cliente/elaboró) NO
   se traducen. */
const CAMPOS_TRADUCIBLES_ = ['proyecto','ubicacion','otroTipo','area','materiales','descripcion','especificaciones'];
/* Correcciones de dominio aplicadas DESPUES de la traduccion automatica
   (palabra completa, insensible a mayusculas). Agregar aqui las que reporte
   el dueno; el boton 'Revisar traduccion' permite corregir una por una. */
const CORRECCIONES_TRAD_ = [
  [/\blambrin\b/gi, 'fluted wall panel'],
  [/\blambrín\b/gi, 'fluted wall panel'],
  [/\bzoclos\b/gi, 'baseboards'],
  [/\bzócalos\b/gi, 'baseboards'],
  [/\bplafon\b/gi, 'ceiling panel'],
  [/\bplafón\b/gi, 'ceiling panel']
];
function aplicaCorreccionesTrad_(t){
  CORRECCIONES_TRAD_.forEach(function(c){ t = t.replace(c[0], c[1]); });
  return t;
}
async function traduceESEN_(texto){
  // 1) Backend (Apps Script) como proxy de Google: mejor calidad, sin CORS.
  //    Si el backend aun no tiene el endpoint (sin redeploy), cae al paso 2.
  try {
    const r = await apiPost({ tipo: 'traducir', texto: texto });
    if (r && r.ok && r.traduccion) return aplicaCorreccionesTrad_(r.traduccion);
  } catch (e) {}
  // 2) MyMemory: SÍ permite CORS desde navegador; 'de' (email valido) sube la
  //    cuota anonima de 5,000 a 50,000 chars/dia.
  const q = encodeURIComponent(texto);
  try {
    const r2 = await fetch('https://api.mymemory.translated.net/get?q=' + q + '&langpair=es|en&de=adis.remodelacion@gmail.com');
    if (r2.ok) {
      const d2 = await r2.json();
      const t2 = d2 && d2.responseData && d2.responseData.translatedText;
      if (t2 && !d2.quotaFinished) return aplicaCorreccionesTrad_(t2);
    }
  } catch (e) {}
  // 3) gtx directo: mejor calidad pero normalmente bloquea CORS en pagina.
  try {
    const r3 = await fetch('https://translate.googleapis.com/translate_a/single?client=gtx&sl=es&tl=en&dt=t&q=' + q);
    if (r3.ok) {
      const d3 = await r3.json();
      const t3 = (d3 && d3[0] ? d3[0] : []).map(x => x && x[0]).join('');
      if (t3) return aplicaCorreccionesTrad_(t3);
    }
  } catch (e) {}
  return texto; // sin red: el texto sale en español (jamás bloquea la cotización)
}
function txtDoc_(campo){
  const valor = String(prop[campo] == null ? '' : prop[campo]);
  if (prop.idioma !== 'EN' || !valor) return valor;
  const twin = prop[campo + '_en']; // compat: gemelo manual de la v1 (2026-12-07)
  if (twin) return twin;
  const c = (prop.traducciones || {})[campo];
  return (c && c.src === valor) ? c.dst : valor; // sin traducir aun: sale ES
}
function txtFotoDoc_(f, i){
  const valor = (f && f.desc) || '';
  if (prop.idioma !== 'EN' || !valor) return valor;
  const c = (prop.traducciones || {})['fotoDesc' + i];
  return (c && c.src === valor) ? c.dst : valor;
}
let __trCola = Promise.resolve();
function aseguraTraducciones_(){
  if (prop.idioma !== 'EN') return Promise.resolve();
  const ref = prop;
  const pend = [];
  const add = (campo, valor) => {
    valor = String(valor == null ? '' : valor).trim();
    if (!valor || ref[campo + '_en']) return;
    const c = (ref.traducciones || {})[campo];
    if (c && c.src === valor && c.manual) return; // correccion manual: no se toca
    if (!(c && c.src === valor)) pend.push([campo, valor]);
  };
  CAMPOS_TRADUCIBLES_.forEach(c => add(c, ref[c]));
  if (ref.formaPago && ref.formaPago !== DEF_FORMA_PAGO) add('formaPago', ref.formaPago);
  if (ref.alcanceExtra && ref.alcanceExtra !== DEF_ALCANCE_EXTRA) add('alcanceExtra', ref.alcanceExtra);
  (ref.fotos || []).forEach((f, i) => add('fotoDesc' + i, f && f.desc));
  if (!pend.length) return Promise.resolve();
  __trCola = __trCola.then(async () => {
    for (const p of pend) {
      const dst = await traduceESEN_(p[1]);
      if (prop !== ref) continue; // el editor cambio mientras traducia
      if (!ref.traducciones) ref.traducciones = {};
      ref.traducciones[p[0]] = { src: p[1], dst: dst };
      schedulePropDraft(); renderProposal();
    }
  });
  return __trCola;
}

/* ----- revision manual de la traduccion (boton 'Revisar traduccion', EN) ----- */
const ETIQUETAS_TRAD_ = { proyecto:'Proyecto', ubicacion:'Ubicación', otroTipo:'Otro tipo', area:'Área a transformar', materiales:'Materiales principales', descripcion:'Descripción breve', especificaciones:'Especificaciones / notas', formaPago:'Forma de pago (personalizada)', alcanceExtra:'Alcance (personalizado)' };
function camposTraduciblesAhora_(){
  const ref = prop; const lista = [];
  CAMPOS_TRADUCIBLES_.forEach(c => {
    const v = String(ref[c] == null ? '' : ref[c]).trim();
    if (v) lista.push({ campo: c, label: ETIQUETAS_TRAD_[c] || c, src: v, dst: txtDoc_(c) });
  });
  if (ref.formaPago && ref.formaPago !== DEF_FORMA_PAGO) lista.push({ campo:'formaPago', label: ETIQUETAS_TRAD_.formaPago, src: ref.formaPago, dst: txtDoc_('formaPago') });
  if (ref.alcanceExtra && ref.alcanceExtra !== DEF_ALCANCE_EXTRA) lista.push({ campo:'alcanceExtra', label: ETIQUETAS_TRAD_.alcanceExtra, src: ref.alcanceExtra, dst: txtDoc_('alcanceExtra') });
  (ref.fotos || []).forEach((f, i) => {
    const v = f && String(f.desc || '').trim();
    if (v) lista.push({ campo:'fotoDesc'+i, label:'Foto '+(i+1)+' — descripción', src: v, dst: txtFotoDoc_(f, i) });
  });
  return lista;
}
function abrirRevisionTrad_(){
  if (prop.idioma !== 'EN') { notice('Primero pon el documento en inglés (🇺🇸 EN).', false); return; }
  const lista = camposTraduciblesAhora_();
  if (!lista.length) { notice('No hay textos por revisar.', false); return; }
  cerrarRevisionTrad_();
  const ov = document.createElement('div');
  ov.id = 'revTradOverlay';
  ov.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.45);z-index:9999;display:flex;align-items:center;justify-content:center;';
  ov.innerHTML = '<div style="background:#fff;border-radius:12px;max-width:640px;width:92%;max-height:85vh;overflow:auto;padding:1.2rem 1.4rem;" onclick="event.stopPropagation()">' +
    '<h3 style="margin:0 0 0.3rem;color:#8a6d2f;">🧐 Revisar traducción al inglés</h3>' +
    '<p class="muted" style="font-size:0.75rem;margin-top:0;">Corrige lo que necesites; tus correcciones se guardan con la cotización y la traducción automática no las pisa.</p>' +
    lista.map(it =>
      '<div style="margin-top:0.8rem;">' +
      '<label style="font-size:0.72rem;font-weight:700;color:#8a6d2f;">'+esc(it.label)+'</label>' +
      '<div class="muted" style="font-size:0.72rem;white-space:pre-wrap;">ES: '+esc(it.src)+'</div>' +
      '<textarea data-campo="'+esc(it.campo)+'" rows="2" style="width:100%;font-size:0.78rem;margin-top:0.2rem;">'+esc(it.dst)+'</textarea>' +
      '</div>').join('') +
    '<div style="margin-top:1rem;display:flex;gap:0.6rem;justify-content:flex-end;">' +
    '<button class="btn" onclick="cerrarRevisionTrad_()">Cancelar</button>' +
    '<button class="btn btn-solid" onclick="guardarRevisionTrad_()">💾 Guardar correcciones</button>' +
    '</div></div>';
  ov.addEventListener('click', cerrarRevisionTrad_);
  document.body.appendChild(ov);
}
function cerrarRevisionTrad_(){ const ov = $('revTradOverlay'); if (ov) ov.remove(); }
function guardarRevisionTrad_(){
  const ov = $('revTradOverlay'); if (!ov) return;
  const lista = camposTraduciblesAhora_();
  if (!prop.traducciones) prop.traducciones = {};
  ov.querySelectorAll('textarea[data-campo]').forEach(ta => {
    const campo = ta.getAttribute('data-campo');
    const it = lista.find(x => x.campo === campo);
    if (!it) return;
    const dst = ta.value.trim();
    if (dst && dst !== it.src) prop.traducciones[campo] = { src: it.src, dst: dst, manual: true };
    else delete prop.traducciones[campo]; // vacio o igual al ES: se quita el override
  });
  cerrarRevisionTrad_();
  renderProposal(); schedulePropDraft();
  notice('Correcciones de traducción guardadas.');
}

function defaultProp(){
  return { folio:'', savedFolio:'', savedId:'', fecha:new Date().toISOString().slice(0,10), cliente:'', telefono:'', proyecto:'', ubicacion:'',
    elaboro:'Josías Espinoza · Gerente', vigencia:30, idioma:'ES',
    fotoProyecto:null, fotosProyecto:[{data:null},{data:null},{data:null}],
    tipos:[], otroTipo:'', area:'', materiales:'', descripcion:'', descripcion_en:'',
    moneda:'MXN', costo:'', precioFinal:'', items:[], incluirIva:false, tasaIva:16,
    fotos:[{data:null,desc:''},{data:null,desc:''},{data:null,desc:''}],
    especificaciones:'', especificaciones_en:'',
    formaPago: DEF_FORMA_PAGO,
    tiempoEntrega:'', alcanceExtra: DEF_ALCANCE_EXTRA, alcanceExtra_en:'',
    incluirGarantia:true, incluirLogistica:true, incluirAceptacion:true, traducciones:{} };
}
function setPropLang(l){
  prop.idioma = (l === 'EN') ? 'EN' : 'ES';
  pintaLangToggle_();
  renderProposal(); schedulePropDraft();
  aseguraTraducciones_(); // traduce los datos capturados y re-renderiza al llegar
}
function pintaLangToggle_(){
  const es = $('pLangEs'), en = $('pLangEn');
  if (es) es.classList.toggle('on', prop.idioma !== 'EN');
  if (en) en.classList.toggle('on', prop.idioma === 'EN');
  const rv = $('pRevTrad');
  if (rv) rv.style.display = prop.idioma === 'EN' ? '' : 'none';
}
let prop = defaultProp();
let propTimer = null;

function initProposal(){
  try {
    const d = JSON.parse(localStorage.getItem('adis_prop_draft') || 'null');
    if (d && d.items) { prop = Object.assign(defaultProp(), d); limpiaPlaceholdersFotos_(); }
  } catch (e) {}
  renderTiposChk(); applyPropToForm(); renderItemRows(); renderFotoProy(); renderFotosGrid(); renderProposal();
}
// FIX 2026-11-07: borradores/cotizaciones viejas traen fotoProyecto unica; se migra
// a las 3 ranuras nuevas (fotosProyecto) y se normaliza el arreglo.
function migraFotosProyecto_(){
  if (!Array.isArray(prop.fotosProyecto)) prop.fotosProyecto = [];
  while (prop.fotosProyecto.length < 3) prop.fotosProyecto.push({data:null});
  if (prop.fotosProyecto.length > 3) prop.fotosProyecto.length = 3; // tope duro "hasta 3"
  if (prop.fotoProyecto && !prop.fotosProyecto.some(f => f && f.data)) prop.fotosProyecto[0].data = prop.fotoProyecto;
  prop.fotoProyecto = null;
}
// AUDITORIA 2026-11-07 (B1): Sheets guarda fotos como texto placeholder
// '(foto guardada en el borrador local...)'. Si se toma como imagen real, el
// documento/PDF muestra un icono de imagen rota y el borrador local se
// sobrescribe con el placeholder (pérdida de las fotos reales).
function esPlaceholderFoto_(s){ return typeof s === 'string' && s.charAt(0) === '('; }
function limpiaPlaceholdersFotos_(){
  migraFotosProyecto_();
  (prop.fotosProyecto || []).forEach(f => { if (f && esPlaceholderFoto_(f.data)) f.data = null; });
  (prop.fotos || []).forEach(f => { if (f && esPlaceholderFoto_(f.data)) f.data = null; });
  if (esPlaceholderFoto_(prop.fotoProyecto)) prop.fotoProyecto = null;
}
let __quotaAvisado = false;
function avisoQuotaDraft_(){
  if (__quotaAvisado) return;
  __quotaAvisado = true;
  notice('⚠️ El borrador local no se pudo guardar (las fotos pesan demasiado). Descarga el PDF como respaldo.', false);
}
let __trTimer = null;
// En EN, si el usuario edita un texto ya traducido, el cache queda invalido
// (src no coincide); este debounce dispara la re-traduccion sin saturar teclas.
function programaRetraduccion_(){
  clearTimeout(__trTimer);
  __trTimer = setTimeout(() => { __trTimer = null; aseguraTraducciones_(); }, 600);
}
function scheduleProp(){ schedulePropDraft(); renderProposal(); programaRetraduccion_(); }
function schedulePropDraft(){
  clearTimeout(propTimer);
  propTimer = setTimeout(()=>{ try { localStorage.setItem('adis_prop_draft', JSON.stringify(prop)); } catch (e) { avisoQuotaDraft_(); } }, 400);
}

function applyPropToForm(){
  $('pCliente').value = prop.cliente; $('pTelefono').value = prop.telefono;
  $('pProyecto').value = prop.proyecto; $('pUbicacion').value = prop.ubicacion;
  $('pFecha').value = prop.fecha; $('pVigencia').value = prop.vigencia; $('pElaboro').value = prop.elaboro;
  $('pOtroTipo').value = prop.otroTipo; $('pArea').value = prop.area; $('pMateriales').value = prop.materiales;
  $('pDescripcion').value = prop.descripcion; $('pMoneda').value = prop.moneda;
  const pf = $('pPrecioFinal'); if (pf) pf.value = prop.precioFinal;
  const ct = $('pCosto'); if (ct && document.activeElement !== ct) ct.value = prop.costo;
  const iv = $('pIncluirIva'); if (iv) iv.checked = !!prop.incluirIva;
  const tv = $('pTasaIva'); if (tv) tv.value = prop.tasaIva;
  $('pEspec').value = prop.especificaciones; $('pFormaPago').value = prop.formaPago;
  $('pTiempoEntrega').value = prop.tiempoEntrega; $('pAlcanceExtra').value = prop.alcanceExtra;
  $('pIncluirGarantia').checked = prop.incluirGarantia; $('pIncluirLogistica').checked = prop.incluirLogistica;
  $('pIncluirAceptacion').checked = prop.incluirAceptacion;
  const pde = $('pDescripcionEn'); if (pde) pde.value = prop.descripcion_en || '';
  const pee = $('pEspecEn'); if (pee) pee.value = prop.especificaciones_en || '';
  const pae = $('pAlcanceExtraEn'); if (pae) pae.value = prop.alcanceExtra_en || '';
  pintaLangToggle_();
}

let matchLeadTimer = null;
function poblarDatalistClientes_(){
  const dl = $('pClientesList');
  if (!dl || !Array.isArray(clientesCache)) return;
  const opciones = clientesCache.map(c => '<option value="'+esc(c.nombre||'')+'">').join('');
  if (dl.innerHTML !== opciones) dl.innerHTML = opciones;
}
function matchLead(){
  const q = prop.cliente.trim().toLowerCase();
  prop.clienteId = ''; // se reasigna solo si hay coincidencia exacta con un cliente
  poblarDatalistClientes_();
  if (q.length < 3) return;
  // AUDITORIA 2026-11-07 (B6): debounce — antes llamaba la API en cada tecla
  clearTimeout(matchLeadTimer);
  matchLeadTimer = setTimeout(function(){ matchLeadBusca_(q); }, 350);
}
function matchLeadBusca_(q){
  // FASE 3: autocompletar tambien desde clientes registrados (con prioridad).
  // Solo con COINCIDENCIA EXACTA: el partial match llenaba telefono/ciudad de
  // un cliente equivocado sin que el usuario lo notara.
  const c = clientesCache.find(x => String(x.nombre||'').toLowerCase() === q);
  if (c && document.activeElement === $('pCliente')) {
    prop.clienteId = c.id;
    if (c.telefono && !$('pTelefono').value) { prop.telefono = c.telefono; $('pTelefono').value = c.telefono; }
    if (c.ciudad && !$('pUbicacion').value) { prop.ubicacion = c.ciudad; $('pUbicacion').value = c.ciudad; }
    renderProposal();
    return;
  }
  apiGet('leads').then(d=>{
    if (!d || !d.ok) return;
    const l = d.leads.find(x => String(x.nombre||'').toLowerCase() === q);
    if (l && document.activeElement === $('pCliente')) {
      if (l.telefono && !$('pTelefono').value) { prop.telefono = l.telefono; $('pTelefono').value = l.telefono; }
      if (l.ciudad && !$('pUbicacion').value) { prop.ubicacion = l.ciudad; $('pUbicacion').value = l.ciudad; }
      renderProposal();
    }
  }).catch(()=>{});
}

/* ----- alcance: tipos y foto ----- */
function renderTiposChk(){
  $('pTipos').innerHTML = TIPOS_PROYECTO.map((t,i)=>
    '<label><input type="checkbox" '+(prop.tipos.indexOf(t)!==-1?'checked':'')+' onchange="toggleTipo('+i+',this.checked)"> '+esc(t)+'</label>'
  ).join('');
}
function toggleTipo(i, on){
  const t = TIPOS_PROYECTO[i];
  const ix = prop.tipos.indexOf(t);
  if (on && ix === -1) prop.tipos.push(t);
  if (!on && ix !== -1) prop.tipos.splice(ix,1);
  scheduleProp();
}

function fileToDataURL(file, cb){
  const r = new FileReader();
  r.onerror = ()=>notice('No se pudo leer la imagen. Intenta con otra foto.', false);
  r.onload = e => {
    const img = new Image();
    img.onerror = ()=>notice('La imagen está dañada o no es válida. Intenta con otra.', false);
    img.onload = () => {
      const max = 1280; let w = img.width, h = img.height;
      if (Math.max(w,h) > max) { const s = max/Math.max(w,h); w = Math.round(w*s); h = Math.round(h*s); }
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      c.getContext('2d').drawImage(img, 0, 0, w, h);
      cb(c.toDataURL('image/jpeg', 0.82));
    };
    img.src = e.target.result;
  };
  r.readAsDataURL(file);
}
function setFotoProyecto(idx, input){
  const f = input.files && input.files[0];
  if (!f) return;
  fileToDataURL(f, url => { migraFotosProyecto_(); prop.fotosProyecto[idx].data = url; renderFotoProy(); renderProposal(); schedulePropDraft(); });
  input.value = '';
}
/* Etapa Móvil: alterna el atributo capture antes de abrir el selector nativo.
   En iOS/Android, capture="environment" abre la cámara trasera directo;
   sin capture abre la galería/archivos. */
function prepararCamara_(inputId, usarCamara){
  const inp = $(inputId);
  if (!inp) return;
  if (usarCamara) inp.setAttribute('capture', 'environment');
  else inp.removeAttribute('capture');
}
function renderFotoProy(){
  migraFotosProyecto_();
  const g = $('pFotoProyGrid'); if (!g) return;
  g.innerHTML = prop.fotosProyecto.map((f,i)=>
    '<div class="photo-slot'+(f && f.data?' filled':'')+'">' +
    (f && f.data ? '<img src="'+f.data+'" alt="Proyecto"><button class="del" aria-label="Quitar foto" onclick="prop.fotosProyecto['+i+'].data=null;renderFotoProy();renderProposal();schedulePropDraft()">✕</button>'
            : '<div class="ph-add"><b>Foto '+(i+1)+'</b><div class="ph-add-btns">' +
              '<label for="pFotoProy'+i+'" onclick="prepararCamara_(\'pFotoProy'+i+'\',true)">📷 Tomar</label>' +
              '<label for="pFotoProy'+i+'" onclick="prepararCamara_(\'pFotoProy'+i+'\',false)">🖼️ Galería</label></div></div>') +
    '<input type="file" id="pFotoProy'+i+'" accept="image/*" onchange="setFotoProyecto('+i+',this)">' +
    '</div>').join('');
}

function setFotoProducto(idx, input){
  const f = input.files && input.files[0];
  if (!f) return;
  fileToDataURL(f, url => { if (!prop.fotos[idx]) prop.fotos[idx] = {data:null,desc:''}; prop.fotos[idx].data = url; renderFotosGrid(); renderProposal(); schedulePropDraft(); });
  input.value = '';
}
function renderFotosGrid(){
  $('pFotosGrid').innerHTML = prop.fotos.map((f,i)=>
    '<div class="photo-slot'+(f && f.data?' filled':'')+'">' +
    (f && f.data ? '<img src="'+f.data+'" alt="Foto de producto"><button class="del" aria-label="Quitar foto" onclick="prop.fotos['+i+'].data=null;renderFotosGrid();renderProposal();schedulePropDraft()">✕</button>'
            : '<div class="ph-add"><b>Foto '+(i+1)+'</b><div class="ph-add-btns">' +
              '<label for="pFoto'+i+'" onclick="prepararCamara_(\'pFoto'+i+'\',true)">📷 Tomar</label>' +
              '<label for="pFoto'+i+'" onclick="prepararCamara_(\'pFoto'+i+'\',false)">🖼️ Galería</label></div></div>') +
    '<input type="file" id="pFoto'+i+'" accept="image/*" onchange="setFotoProducto('+i+',this)">' +
    '<input placeholder="Descripción:" value="'+esc((f && f.desc) || '')+'" oninput="prop.fotos['+i+'].desc=this.value;scheduleProp()">' +
    '</div>'
  ).join('');
}
function addFotoSlot(){ if (prop.fotos.length >= 12) { notice('Máximo 12 fotos de productos.', false); return; } prop.fotos.push({data:null,desc:''}); renderFotosGrid(); schedulePropDraft(); }

/* Etapa Móvil: muestra/oculta la vista previa del documento bajo el formulario */
function alternarPreviewProp(){
  const lay = $('propLayout'), btn = $('pBtnPreview');
  if (!lay) return;
  const abierta = lay.classList.toggle('preview-abierta');
  if (btn) {
    btn.setAttribute('aria-expanded', abierta ? 'true' : 'false');
    btn.textContent = abierta ? '✏️ Editar' : '👁️ Vista previa';
  }
  if (abierta) setTimeout(()=>{ const p = $('propPreview'); if (p) p.scrollIntoView({behavior:'smooth', block:'start'}); }, 60);
}

/* ----- partidas ----- */
function parseNum(v){ return parseFloat(String(v==null?'':v).replace(/[^0-9.]/g,'')) || 0; }
function productOptionsHTML(sel){
  const cats = [];
  biz.productos.forEach(p => { const c = p.categoria || 'General'; if (cats.indexOf(c) === -1) cats.push(c); });
  let h = '<option value="">— Partida manual —</option>';
  cats.forEach(c => {
    h += '<optgroup label="'+esc(c)+'">';
    biz.productos.filter(p => (p.categoria||'General') === c).forEach(p => {
      const id = p.id || '';
      h += '<option value="'+esc(id)+'"'+(sel===id?' selected':'')+'>'+esc((p.codigo||'')+' · '+(p.nombre||''))+'</option>';
    });
    h += '</optgroup>';
  });
  return h;
}
function renderItemRows(){
  const body = $('pItems'); if (!body) return; // la tabla de partidas se elimino del formulario
  body.innerHTML = prop.items.map((it,i)=>
    '<tr>' +
    '<td><select onchange="itemProduct('+i+',this.value)">'+productOptionsHTML(it.pid)+'</select></td>' +
    '<td><input value="'+esc(it.descripcion)+'" placeholder="Descripción / especificaciones" oninput="prop.items['+i+'].descripcion=this.value;updItem('+i+');scheduleProp()"></td>' +
    '<td><input type="number" inputmode="decimal" min="0" step="any" value="'+it.cantidad+'" oninput="prop.items['+i+'].cantidad=parseFloat(this.value)||0;updItem('+i+');scheduleProp()"></td>' +
    '<td><input value="'+esc(it.unidad)+'" oninput="prop.items['+i+'].unidad=this.value;updItem('+i+');scheduleProp()"></td>' +
    '<td><input type="number" min="0" step="any" value="'+it.precio+'" oninput="prop.items['+i+'].precio=parseFloat(this.value)||0;updItem('+i+');scheduleProp()"></td>' +
    '<td class="imp" id="pImp'+i+'"></td>' +
    '<td><button class="del" onclick="prop.items.splice('+i+',1);renderItemRows();scheduleProp()">✕</button></td>' +
    '</tr>'
  ).join('');
  updateTotalsUI();
}
function itemProduct(i, pid){
  const it = prop.items[i];
  it.pid = pid;
  const p = biz.productos.find(x => String(x.id||'') === String(pid));
  if (p) {
    it.codigo = p.codigo || ''; it.descripcion = p.nombre || '';
    it.unidad = (p.unidad || 'PZS').toUpperCase(); it.precio = parseNum(p.precio);
  }
  renderItemRows(); scheduleProp();
}
function updItem(i){ const it = prop.items[i]; $('pImp'+i).textContent = fmtMoney((Number(it.cantidad)||0)*(Number(it.precio)||0)); updateTotalsUI(); }
function addPropItem(){ prop.items.push({pid:'',codigo:'',descripcion:'',cantidad:1,unidad:'PZS',precio:0}); renderItemRows(); schedulePropDraft(); }
function calcTotals(){
  // FIX 2026-11-07: el precio capturado es la BASE; con IVA marcado se suma la
  // tasa (default 16%). Sin IVA, el total es el precio tal cual.
  const tasa = Number(prop.tasaIva)||0;
  const ivaDe = sub => prop.incluirIva ? sub * tasa / 100 : 0;
  const manual = parseFloat(prop.precioFinal);
  if (isFinite(manual) && manual > 0) { const iva = ivaDe(manual); return { subtotal: manual, iva: iva, total: manual + iva }; }
  const sub = prop.items.reduce((s,it)=> s + (String(it.descripcion).trim() ? (Number(it.cantidad)||0)*(Number(it.precio)||0) : 0), 0);
  const iva = ivaDe(sub);
  return { subtotal: sub, iva: iva, total: sub + iva };
}
function updateTotalsUI(){
  // Solo actualiza textos: NUNCA re-renderiza inputs (destruiria el foco al teclear)
  const t = calcTotals();
  const el = $('pTotalTxt'); if (el) el.textContent = fmtMoney(t.total) + ' ' + prop.moneda;
  const dEl = $('pDesgloseTxt');
  if (dEl) dEl.textContent = t.iva > 0
    ? ('Subtotal ' + fmtMoney(t.subtotal) + ' + IVA (' + (Number(prop.tasaIva)||0) + '%) ' + fmtMoney(t.iva))
    : '';
  renderUtilidad();
}
function renderUtilidad(){
  const el = $('pUtil'); if (!el) return;
  const c = parseFloat(prop.costo);
  if (!isFinite(c) || c <= 0) { el.textContent = ''; el.className = ''; return; }
  const t = calcTotals();
  // AUDITORIA 2026-11-07 (B2): la utilidad se calcula sobre el SUBTOTAL
  // (sin IVA): el IVA es traslado, no ingreso del negocio.
  const u = t.subtotal - c;
  el.textContent = 'Utilidad estimada: ' + fmtMoney(u) + ' ' + prop.moneda + ' (' + (t.subtotal ? Math.round(u / t.subtotal * 100) : 0) + '%)';
  el.className = u >= 0 ? 'gold' : 'stock-alert';
}

/* ----- vista previa / documento ----- */
function qpFecha(f){ if(!f) return '__ / __ / ______'; const d = new Date(f+'T12:00:00'); if(isNaN(d)) return esc(f); return String(d.getDate()).padStart(2,'0')+' / '+String(d.getMonth()+1).padStart(2,'0')+' / '+d.getFullYear(); }
function qpFolio(){ return prop.savedFolio || 'ADIS-'+(prop.fecha?String(new Date(prop.fecha+'T12:00:00').getFullYear()):new Date().getFullYear())+'-_______'; }

function buildProposalHTML(){
  const t = calcTotals();
  const en = prop.idioma === 'EN';
  // Textos libres: traduccion automatica cacheada (prop.traducciones); mientras
  // llega (o sin red), sale el texto ES original. Gemelo manual _en (v1) manda si existe.
  const descripcionDoc = txtDoc_('descripcion');
  const especDoc = txtDoc_('especificaciones');
  // Defaults traducidos: solo si el campo sigue EXACTAMENTE con el texto default ES;
  // si el dueño lo personalizó, pasa por la traducción automática como cualquier texto.
  const pagoDoc = en ? (prop.formaPago === DEF_FORMA_PAGO ? DEF_FORMA_PAGO_EN : txtDoc_('formaPago')) : prop.formaPago;
  const alcanceDoc = en ? (prop.alcanceExtra === DEF_ALCANCE_EXTRA ? DEF_ALCANCE_EXTRA_EN : txtDoc_('alcanceExtra')) : prop.alcanceExtra;
  const coberturaDoc = en ? GARANTIA_COBERTURA_EN : GARANTIA_COBERTURA;
  const noCubreDoc = en ? GARANTIA_NO_CUBRE_EN : GARANTIA_NO_CUBRE;
  const logisticaDoc = en ? LOGISTICA_EN : LOGISTICA;
  const tiposDoc = en ? TIPOS_PROYECTO_EN : TIPOS_PROYECTO;
  const checks = TIPOS_PROYECTO.map((tp, i) => '<span class="'+(prop.tipos.indexOf(tp)!==-1?'on':'')+'">'+esc(tiposDoc[i])+'</span>').join('');
  const fotosLlenas = prop.fotos.map((f, i) => ({ f: f, i: i })).filter(x => x.f && x.f.data);
  migraFotosProyecto_();
  const fotosProy = prop.fotosProyecto.filter(f => f.data);
  let h = '<div class="qp">';
  h += '<div class="qp-header"><div>' +
    '<img src="LOGO%20ADIS%20normal.webp" onerror="this.onerror=null;this.src=\'LOGO%20ADIS%20normal.png\'" alt="ADIS">' +
    '<div class="qp-brand" style="margin-top:0.3rem;">ADIS | DISEÑOS &amp; REMODELACIONES</div>' +
    '<div class="qp-slogan">'+esc(qpT('slogan'))+'</div></div>' +
    '<div class="qp-doc"><b>'+esc(qpT('docTitle'))+'</b><br>'+esc(qpT('quoteNo'))+' <b>'+esc(qpFolio())+'</b><br>'+esc(qpT('fecha'))+': <b>'+qpFecha(prop.fecha)+'</b></div></div>';

  h += '<div class="qp-sec"><div class="qp-sec-t">'+esc(qpT('sec01'))+'</div>' +
    '<table class="qp-table qp-kv"><tbody>' +
    '<tr><td>'+esc(qpT('cliente'))+'</td><td>'+esc(prop.cliente)+'</td></tr>' +
    '<tr><td>'+esc(qpT('proyecto'))+'</td><td>'+esc(txtDoc_('proyecto'))+'</td></tr>' +
    '<tr><td>'+esc(qpT('ubicacion'))+'</td><td>'+esc(txtDoc_('ubicacion'))+'</td></tr>' +
    '<tr><td>'+esc(qpT('vigencia'))+'</td><td>'+esc(String(prop.vigencia||30))+' '+esc(qpT('diasNat'))+'</td></tr>' +
    '<tr><td>'+esc(qpT('elaboro'))+'</td><td>'+esc(prop.elaboro)+'</td></tr>' +
    '</tbody></table></div>';

  h += '<div class="qp-sec"><div class="qp-sec-t">'+esc(qpT('sec02'))+'</div>' +
    (fotosProy.length
      ? '<div class="qp-fotos">' + fotosProy.map(f => '<div class="qp-foto"><img src="'+f.data+'" alt="Proyecto"></div>').join('') + '</div>'
      : '<div class="qp-photo-box">'+esc(qpT('fotoBox'))+'<br><span style="font-size:0.55rem;">'+esc(qpT('fotoBoxHint'))+'</span></div>') +
    '<div class="qp-checks">'+checks+'</div>' +
    (prop.otroTipo ? '<div style="font-size:0.64rem; color:#333; margin:0.15rem 0;">'+esc(qpT('otro'))+' <b>'+esc(txtDoc_('otroTipo'))+'</b></div>' : '') +
    '<table class="qp-table qp-kv"><tbody>' +
    '<tr><td>'+esc(qpT('area'))+'</td><td>'+esc(txtDoc_('area'))+'</td></tr>' +
    '<tr><td>'+esc(qpT('materiales'))+'</td><td>'+esc(txtDoc_('materiales'))+'</td></tr>' +
    '<tr><td>'+esc(qpT('descBreve'))+'</td><td>'+esc(descripcionDoc)+'</td></tr>' +
    '</tbody></table></div>';

  h += '<div class="qp-sec"><div class="qp-sec-t">'+esc(qpT('sec03'))+'</div>' +
    '<table class="qp-table qp-kv"><tbody>' +
    '<tr><td style="width:22%;">USD</td><td>'+(prop.moneda==='USD' && t.total ? '<b>'+fmtMoney(t.total)+' USD</b>' : '—')+'</td></tr>' +
    '<tr><td>MXN</td><td>'+(prop.moneda==='MXN' && t.total ? '<b>'+fmtMoney(t.total)+' MXN</b>' : '—')+'</td></tr>' +
    '</tbody></table>' +
    (t.iva > 0
      ? '<table class="qp-table qp-kv" style="margin-top:0.4rem;"><tbody>' +
        '<tr><td style="width:22%;">'+esc(qpT('subtotal'))+'</td><td>'+fmtMoney(t.subtotal)+' '+esc(prop.moneda)+'</td></tr>' +
        '<tr><td>'+esc(qpT('iva'))+' ('+(Number(prop.tasaIva)||0)+'%)</td><td>'+fmtMoney(t.iva)+' '+esc(prop.moneda)+'</td></tr>' +
        '<tr><td><b>'+esc(qpT('total'))+'</b></td><td><b>'+fmtMoney(t.total)+' '+esc(prop.moneda)+'</b></td></tr>' +
        '</tbody></table>'
      : '') +
    '<div class="qp-moneda">'+esc(qpT('notaInversion'))+'</div></div>';

  h += '<div class="qp-sec"><div class="qp-sec-t">'+esc(qpT('sec04'))+'</div>' +
    (fotosLlenas.length
      ? '<div class="qp-fotos">' + fotosLlenas.map(x => '<div class="qp-foto"><img src="'+x.f.data+'" alt=""><p>'+esc(txtFotoDoc_(x.f, x.i))+'</p></div>').join('') + '</div>'
      : '<div class="qp-photo-box">'+esc(qpT('fotosVacio'))+'</div>') + '</div>';

  h += '<div class="qp-sec"><div class="qp-sec-t">'+esc(qpT('sec05'))+'</div>' +
    '<div class="qp-notes">'+(especDoc ? esc(especDoc) : '<span style="color:#999;">'+esc(qpT('especVacio'))+'</span>')+'</div></div>';

  h += '<div class="qp-sec"><div class="qp-sec-t">'+esc(qpT('sec06'))+'</div><div class="qp-cond">' +
    '<div><b>'+esc(qpT('formaPago'))+'</b>'+esc(pagoDoc)+'</div>' +
    '<div><b>'+esc(qpT('tiempoEntrega'))+'</b>'+esc(qpT('tiempoTxt').replace('{d}', esc(prop.tiempoEntrega||'____')))+'</div>' +
    '<div><b>'+esc(qpT('vigenciaCot'))+'</b>'+esc(qpT('vigenciaTxt').replace('{d}', esc(String(prop.vigencia||30))))+'</div>' +
    '<div><b>'+esc(qpT('alcanceTrab'))+'</b>'+esc(alcanceDoc)+'</div>' +
    '</div></div>';

  if (prop.incluirGarantia) {
    h += '<div class="qp-sec"><div class="qp-sec-t">'+esc(qpT('sec07'))+'</div><div class="qp-cond">' +
      '<div><b>'+esc(qpT('cobertura'))+'</b>'+coberturaDoc.map(x=>esc(x)).join('<br>')+'</div>' +
      '<div><b>'+esc(qpT('noCubre'))+'</b>'+noCubreDoc.map(x=>esc(x)).join('<br>')+'</div>' +
      '</div></div>';
  }
  if (prop.incluirLogistica) {
    h += '<div class="qp-sec"><div class="qp-sec-t">'+esc(qpT('sec08'))+'</div><div class="qp-qp-4 qp-4col">' +
      logisticaDoc.map(x => '<div style="border:1px solid #e2d3ac; border-left:3px solid #C5A059; padding:0.45rem 0.55rem; font-size:0.62rem; color:#333;"><b style="color:#8a6d2f; display:block; margin-bottom:0.2rem;">'+esc(x[0])+'</b>'+esc(x[1])+'</div>').join('') +
      '</div></div>';
  }
  if (prop.incluirAceptacion) {
    h += '<div class="qp-sec"><div class="qp-sec-t">'+esc(qpT('sec09'))+'</div>' +
      '<div class="qp-acepta">'+esc(qpT('aceptaTxt'))+'</div>' +
      '<div class="qp-firmas">' +
      '<div class="qp-firma"><b>'+esc(qpT('firmaCliente'))+'</b><br>'+esc(qpT('nombre'))+': '+esc(prop.cliente)+'<br>'+esc(qpT('firma'))+': ______________________________<br>'+esc(qpT('firmaFecha'))+': ____ / ____ / ______</div>' +
      '<div class="qp-firma"><b>'+esc(qpT('firmaAdis'))+'</b><br>'+esc(qpT('nombre'))+': '+esc(prop.elaboro)+'<br>'+esc(qpT('firma'))+': ______________________________<br>'+esc(qpT('firmaFecha'))+': ____ / ____ / ______</div>' +
      '</div></div>';
  }

  h += '<div class="qp-foot"><b>'+esc(qpT('footThanks'))+'</b><br>' +
    'México: +52 631 120 4943 &nbsp;&nbsp;|&nbsp;&nbsp; USA: +1 520 839 2877 &nbsp;&nbsp;|&nbsp;&nbsp; adis-diseño.com &nbsp;&nbsp;|&nbsp;&nbsp; adis.remodelacion@gmail.com<br>' +
    'Nogales, Sonora &nbsp;·&nbsp; Rio Rico, AZ &nbsp;—&nbsp; '+esc(qpT('slogan'))+'</div>';
  h += '</div>';
  return h;
}
function renderProposal(){ const el = $('propPreview'); if (el) el.innerHTML = buildProposalHTML(); updateTotalsUI(); }

/* ----- acciones ----- */
function saveProposal(){
  syncFormToProp();
  if (!prop.cliente.trim()) { notice('Falta el nombre del cliente (sección 01).', false); return; }
  if (!(parseFloat(prop.precioFinal) > 0) && !prop.items.some(it => String(it.descripcion).trim())) { notice('Escribe el precio final de la cotización (sección 03).', false); return; }
  const t = calcTotals();
  const datos = Object.assign({}, prop, {
    fotoProyecto: '',
    fotosProyecto: prop.fotosProyecto.map(f => ({ data: f.data ? '(foto guardada en el borrador local del navegador)' : '' })),
    fotos: prop.fotos.map(f => ({ data: f.data ? '(foto en borrador local)' : '', desc: f.desc }))
  });
  apiPost({ tipo:'quote', folio: prop.savedFolio || '', id: prop.savedId || '', cliente: prop.cliente, telefono: prop.telefono,
    ciudad: prop.ubicacion, proyecto: prop.proyecto, ubicacion: prop.ubicacion, moneda: prop.moneda,
    cliente_id: prop.clienteId || '',
    items: prop.items.map(it => ({ codigo: it.codigo, descripcion: it.descripcion, cantidad: it.cantidad, unidad: it.unidad, precio: it.precio })),
    subtotal: t.subtotal, iva: t.iva, total: t.total, notas: String(prop.especificaciones == null ? '' : prop.especificaciones).slice(0, 500), datos: datos })
    .then(d => {
      if (d && d.ok) {
        prop.savedFolio = d.folio || prop.savedFolio;
        notice('Cotización <b>' + esc(prop.savedFolio) + '</b> guardada en Google Sheets.');
        loadQuotes(); renderProposal(); schedulePropDraft();
      } else notice(errMsg(d, 'No se pudo guardar.'), false);
    }).catch(()=>notice('Error de conexión al guardar.', false));
}
/* Blindaje: vuelca el formulario visible en prop, para que el documento / PDF /
   WhatsApp SIEMPRE reflejen lo que hay en pantalla (nunca datos de una
   cotizacion anterior quedados en el borrador del navegador). */
function syncFormToProp(){
  const v = id => { const el = document.getElementById(id); return el ? el.value : ''; };
  prop.cliente = v('pCliente'); prop.telefono = v('pTelefono');
  prop.proyecto = v('pProyecto'); prop.ubicacion = v('pUbicacion');
  prop.fecha = v('pFecha') || prop.fecha; prop.vigencia = parseInt(v('pVigencia')) || 30;
  prop.elaboro = v('pElaboro'); prop.otroTipo = v('pOtroTipo');
  prop.area = v('pArea'); prop.materiales = v('pMateriales');
  prop.descripcion = v('pDescripcion'); prop.moneda = v('pMoneda') || 'MXN';
  prop.precioFinal = v('pPrecioFinal'); prop.costo = v('pCosto');
  prop.especificaciones = v('pEspec'); prop.formaPago = v('pFormaPago');
  prop.tiempoEntrega = v('pTiempoEntrega'); prop.alcanceExtra = v('pAlcanceExtra');
  prop.descripcion_en = v('pDescripcionEn'); prop.especificaciones_en = v('pEspecEn');
  prop.alcanceExtra_en = v('pAlcanceExtraEn');
  const ivaChk = document.getElementById('pIncluirIva');
  if (ivaChk) prop.incluirIva = ivaChk.checked;
  const tasaTxt = parseFloat(v('pTasaIva'));
  if (isFinite(tasaTxt) && tasaTxt >= 0) prop.tasaIva = tasaTxt;
  const chk = id => { const el = document.getElementById(id); return el ? el.checked : true; };
  prop.incluirGarantia = chk('pIncluirGarantia'); prop.incluirLogistica = chk('pIncluirLogistica');
  prop.incluirAceptacion = chk('pIncluirAceptacion');
  const grid = document.getElementById('pTipos');
  if (grid) {
    const boxes = grid.querySelectorAll('input[type=checkbox]');
    prop.tipos = [];
    boxes.forEach((b, i) => { if (b.checked && TIPOS_PROYECTO[i]) prop.tipos.push(TIPOS_PROYECTO[i]); });
  }
}
async function descargarPDF(){
  syncFormToProp();
  if (!(parseFloat(prop.precioFinal) > 0) && !calcTotals().total) { notice('Escribe el precio final de la cotización (sección 03) antes de descargar.', false); return; }
  try {
    notice('Generando PDF…');
    await aseguraTraducciones_(); // el PDF sale completo en EN (espera las traducciones)
    await cargarPdfLibs();
    const doc = await buildProposalPDF();
    const folio = prop.savedFolio || qpFolio();
    doc.save('Propuesta-ADIS-' + String(folio).replace(/[^A-Za-z0-9-]/g, '') + '.pdf');
    notice('PDF descargado.', true);
  } catch (e) { notice('No se pudo generar el PDF (revisa tu conexión).', false); logCliente('error','pdf_cotizador', String((e && e.message) || e).slice(0, 150)); }
}
async function printProposal(){
  syncFormToProp();
  if (!(parseFloat(prop.precioFinal) > 0) && !calcTotals().total) { notice('Escribe el precio final de la cotización (sección 03) antes de imprimir.', false); return; }
  await aseguraTraducciones_();
  $('printArea').innerHTML = buildProposalHTML();
  document.body.classList.add('imprimiendo');
  const limpiar = ()=>document.body.classList.remove('imprimiendo');
  window.onafterprint = limpiar;
  setTimeout(()=>{ window.print(); setTimeout(limpiar, 2000); }, 80);
}

/* Normaliza un telefono a formato internacional para que funcione wa.me:
   10 digitos = Mexico (+52) · 11 empezando en 1 = EEUU · ya con lada = igual */
function waNum(tel){
  let d = String(tel || '').replace(/\D/g, '');
  if (d.indexOf('00') === 0) d = d.slice(2);
  if (d.length === 12 && d.indexOf('521') === 0) return '52' + d.slice(3);
  if (d.length === 12 && d.indexOf('52') === 0) return d;
  if (d.length === 11 && d.charAt(0) === '1') return d;
  if (d.length === 10) return '52' + d;
  // AUDITORIA 2026-11-07 (B7): longitudes raras generaban wa.me/<basura>;
  // mejor caer al numero por defecto de Config.
  return '';
}

/* Carga perezosa de jsPDF + html2canvas (solo cuando se va a generar PDF) */
function cargarScriptCDN(src){
  return new Promise(function(res, rej){
    const s = document.createElement('script');
    s.src = src;
    s.onload = function(){ res(); };
    s.onerror = function(){ rej(new Error('Sin conexion al CDN: ' + src)); };
    document.head.appendChild(s);
  });
}
function cargarJsPDF(){
  if (window.jspdf && window.jspdf.jsPDF) return Promise.resolve(window.jspdf.jsPDF);
  return cargarScriptCDN('https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js')
    .then(function(){ if (window.jspdf && window.jspdf.jsPDF) return window.jspdf.jsPDF; throw new Error('jsPDF no cargo'); });
}
let __pdfLibs = null;
function cargarPdfLibs(){
  if (!__pdfLibs) __pdfLibs = Promise.all([
    cargarJsPDF(),
    window.html2canvas ? Promise.resolve() : cargarScriptCDN('https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js')
  ]);
  return __pdfLibs;
}

/* Busca cortes de pagina en filas casi en blanco (para no partir texto/fotos).
   protegidos: rangos Y que NO se pueden cortar (bloques que deben quedar juntos). */
function cortesDePaginaPDF(canvas, pagePx, protegidos){
  try {
    const ctx = canvas.getContext('2d');
    const cortes = [];
    let y = 0;
    while (y + pagePx < canvas.height) {
      const limite = y + pagePx;
      const margen = Math.floor(pagePx * 0.12);
      const datos = ctx.getImageData(0, limite - margen, canvas.width, margen).data;
      let mejor = limite, mejorScore = -1;
      for (let fila = margen - 1; fila >= 0; fila--) {
        let blancos = 0, total = 0;
        for (let x = 0; x < canvas.width; x += 4) {
          const k = (fila * canvas.width + x) * 4;
          total++;
          if (datos[k] > 238 && datos[k+1] > 238 && datos[k+2] > 238) blancos++;
        }
        const score = blancos / total;
        if (score > mejorScore) { mejorScore = score; mejor = limite - margen + fila; }
        if (score > 0.995) break;
      }
      // Keep-together: jamas cortar dentro de un bloque protegido (fotos, firmas)
      for (let p = 0; p < protegidos.length; p++) {
        const r = protegidos[p];
        if (mejor > r.y0 && mejor < r.y1) {
          if (r.y0 > y + pagePx * 0.3) mejor = r.y0; // cortar justo antes del bloque
          else mejor = Math.min(r.y1, y + pagePx);  // o justo despues (clamped: nunca exceder la pagina)
        }
      }
      if (mejor <= y) mejor = limite; // seguridad anti-bucle
      cortes.push(mejor);
      y = mejor;
    }
    return cortes;
  } catch (e) { return []; }
}

/* Genera el PDF desde el MISMO documento completo de la vista previa / impresion
   (secciones 01-09, fotos, garantia, logistica, firmas) — nunca un resumen. */
async function buildProposalPDF(){
  const jsPDF = window.jspdf.jsPDF;
  let holder = document.getElementById('pdfRenderHolder');
  if (!holder) {
    holder = document.createElement('div');
    holder.id = 'pdfRenderHolder';
    holder.style.cssText = 'position:fixed;left:-10000px;top:0;width:820px;background:#fff;z-index:-1;';
    document.body.appendChild(holder);
  }
  holder.innerHTML = buildProposalHTML();
  // AUDITORIA 2026-11-07 (B9): esperar a que las imagenes (logo, fotos) carguen
  // de verdad en vez de una espera fija de 250 ms que dejaba el PDF sin logo.
  await new Promise(function(res){
    const imgs = holder.querySelectorAll('img');
    let pend = imgs.length;
    if (!pend) return setTimeout(res, 60);
    const listo = function(){ if (--pend <= 0) res(); };
    imgs.forEach(function(im){
      if (im.complete) return listo();
      im.addEventListener('load', listo, { once: true });
      im.addEventListener('error', listo, { once: true });
    });
    setTimeout(res, 2000); // red de seguridad
  });
  const canvas = await window.html2canvas(holder.firstElementChild, { scale: 2, backgroundColor: '#ffffff', useCORS: true, logging: false });
  const rootEl = holder.firstElementChild;
  const M = 10, PW = 215.9, PH = 279.4, W = PW - 2 * M, H = PH - 2 * M;
  const doc = new jsPDF({ unit: 'mm', format: 'letter' });
  const pagePx = Math.max(1, Math.floor(canvas.width * H / W));
  // Bloques que deben quedar JUNTOS en una pagina: cada foto con su leyenda
  // (FIX 2026-11-07: antes se protegia todo el bloque .qp-fotos y, cuando era
  // mas alto que 0.85 pagina, se partia una foto de su descripcion) y las firmas.
  // Se miden ANTES de limpiar el holder (fuera del DOM los rects dan 0).
  const escala = canvas.width / rootEl.offsetWidth;
  const rootTop = rootEl.getBoundingClientRect().top;
  const protegidos = [];
  rootEl.querySelectorAll('.qp-fotos .qp-foto, .qp-firmas').forEach(function (el) {
    const r = el.getBoundingClientRect();
    const y0 = (r.top - rootTop) * escala;
    const y1 = (r.bottom - rootTop) * escala;
    if (y1 - y0 < pagePx * 0.85) protegidos.push({ y0: y0, y1: y1 });
  });
  holder.innerHTML = '';
  const cortes = cortesDePaginaPDF(canvas, pagePx, protegidos);
  const trozos = cortes.concat([canvas.height]);
  let y0 = 0, first = true;
  for (let i = 0; i < trozos.length; i++) {
    const sliceH = trozos[i] - y0;
    if (sliceH <= 0) continue;
    const c2 = document.createElement('canvas');
    c2.width = canvas.width; c2.height = sliceH;
    c2.getContext('2d').drawImage(canvas, 0, y0, canvas.width, sliceH, 0, 0, canvas.width, sliceH);
    if (!first) doc.addPage();
    doc.addImage(c2.toDataURL('image/jpeg', 0.92), 'JPEG', M, M, W, sliceH * W / canvas.width);
    y0 = trozos[i];
    first = false;
  }
  return doc;
}
async function sendProposalWhatsApp(){
  syncFormToProp();
  if (!(parseFloat(prop.precioFinal) > 0) && !calcTotals().total) { notice('Escribe el precio final de la cotización (sección 03) antes de enviar.', false); return; }
  const t = calcTotals();
  const dest = waNum(prop.telefono) || CONFIG.WHATSAPP;
  const folio = prop.savedFolio || qpFolio();
  const en = prop.idioma === 'EN';
  await aseguraTraducciones_();
  let txt = '*' + (en ? 'ADIS PROPOSAL ' : 'PROPUESTA ADIS ') + folio + '*\n';
  txt += (en ? 'Client: ' : 'Cliente: ') + (prop.cliente || '-') + '\n';
  if (prop.proyecto) txt += (en ? 'Project: ' : 'Proyecto: ') + txtDoc_('proyecto') + '\n';
  if (prop.ubicacion) txt += (en ? 'Location: ' : 'Ubicacion: ') + txtDoc_('ubicacion') + '\n';
  txt += (en ? 'Total investment: ' : 'Inversion total: ') + fmtMoney(t.total) + ' ' + prop.moneda + (t.iva > 0 ? (en ? ' (VAT included)' : ' (IVA incluido)') : '') + '\n';
  txt += (en ? 'Valid for: ' : 'Vigencia: ') + (prop.vigencia || 30) + (en ? ' days\n\n' : ' dias\n\n');
  txt += en
    ? 'Attached is the full PDF proposal with details, photos and terms. I remain attentive to your comments!'
    : 'Te adjunto la propuesta completa en PDF con el detalle, fotos y condiciones. Quedo atento(a) a tus comentarios!';
  // Hibrido: en movil el PDF va ADJUNTO en el menu Compartir (eliges WhatsApp -> contacto);
  // en computadora se descarga el PDF y se abre el chat directo al numero con el mensaje.
  const esMovil = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
  try {
    await cargarPdfLibs();
    const doc = await buildProposalPDF();
    const nombre = 'Propuesta-ADIS-' + String(folio).replace(/[^A-Za-z0-9-]/g, '') + '.pdf';
    if (esMovil && navigator.canShare) {
      const blob = doc.output('blob');
      const file = new File([blob], nombre, { type: 'application/pdf' });
      if (navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], text: txt, title: 'Propuesta ADIS ' + folio });
        return;
      }
    }
    doc.save(nombre);
    notice('PDF descargado. Adjuntalo en el chat de WhatsApp que se abre ahora.', true);
  } catch (e) {
    if (e && e.name === 'AbortError') return; // el usuario cancelo el menu Compartir
    notice('No se pudo generar el PDF; se abre WhatsApp con el mensaje de todos modos.', false);
  }
  window.open('https://wa.me/' + dest + '?text=' + encodeURIComponent(txt), '_blank');
}
/* Construye el objeto prop desde una fila del historial SIN tocar la UI.
   AUDITORIA 2026-11-07 (B1): si la cotización cargada es la MISMA que la del
   editor actual, conservar las fotos reales del borrador local (Sheets solo
   guarda placeholders; sin esto, cargar borraba las fotos para siempre). */
function propDesdeQuote(q){
  const folioPrevio = prop.savedFolio;
  const prevProy = (prop.fotosProyecto || []).map(f => f && f.data).filter(d => d && !esPlaceholderFoto_(d));
  const prevProd = (prop.fotos || []).map(f => f && f.data).filter(d => d && !esPlaceholderFoto_(d));
  const d = JSON.parse(q.datos);
  if (!d || !d.items) return null;
  const nueva = Object.assign(defaultProp(), d);
  const vieja = prop;
  prop = nueva; // limpiaPlaceholdersFotos_ opera sobre el global
  limpiaPlaceholdersFotos_();
  prop = vieja;
  if (String(q.folio) === String(folioPrevio)) {
    (nueva.fotosProyecto || []).forEach(f => { if (f && !f.data && prevProy.length) f.data = prevProy.shift(); });
    (nueva.fotos || []).forEach(f => { if (f && !f.data && prevProd.length) f.data = prevProd.shift(); });
  }
  nueva.savedFolio = q.folio || nueva.savedFolio;
  nueva.savedId = q.id || '';
  nueva.clienteId = q.cliente_id || nueva.clienteId || '';
  return nueva;
}
function loadProposalFromQuote(idx){
  const q = quotesCache[idx];
  if (!q || !q.datos) { notice('Esta cotización no tiene datos completos para cargar (guárdala de nuevo con el Cotizador).', false); return; }
  try {
    const nueva = propDesdeQuote(q);
    if (!nueva) throw 0;
    prop = nueva;
    renderTiposChk(); applyPropToForm(); renderItemRows(); renderFotoProy(); renderFotosGrid(); renderProposal(); schedulePropDraft();
    showTab('proposal');
    notice('Cotización ' + (q.folio || '') + ' cargada en el editor.');
  } catch (e) { notice('No se pudo leer la cotización guardada.', false); }
}
/* PDF directo desde el historial: genera el documento con los datos guardados
   sin cambiar de pestaña ni tocar el borrador/editor visible.
   modo: 'ver' (pestaña nueva) | 'descargar'. */
async function pdfDesdeHistorial(rev, modo){
  const q = quotesCache[rev];
  if (!q || !q.datos) { notice('Esta cotización no tiene datos completos para generar PDF (guárdala de nuevo con el Cotizador).', false); return; }
  const prevProp = prop;
  let ventana = null;
  if (modo === 'ver') {
    ventana = window.open('about:blank', '_blank');
    if (!ventana) { notice('El navegador bloqueó la pestaña nueva. Permite pop-ups para este sitio o usa “Descargar PDF”.', false); return; }
  }
  try {
    const nueva = propDesdeQuote(q);
    if (!nueva) throw new Error('sin datos');
    prop = nueva;
    if (!(parseFloat(prop.precioFinal) > 0) && !calcTotals().total) throw new Error('sin total');
    await aseguraTraducciones_(); // el PDF del historial sale en EN completo
    await cargarPdfLibs();
    const doc = await buildProposalPDF();
    if (modo === 'ver') {
      if (ventana.closed) { notice('La pestaña se cerró antes de terminar; usa “Descargar PDF”.', false); return; }
      const url = doc.output('bloburl');
      ventana.document.open();
      ventana.document.write('<!doctype html><html><head><meta charset="utf-8"><title>' + esc(q.folio || 'Cotización') + ' — ADIS</title></head>' +
        '<body style="margin:0;height:100vh;"><embed src="' + url + '" type="application/pdf" width="100%" height="100%"></body></html>');
      ventana.document.close();
      notice('PDF ' + (q.folio || '') + ' abierto en pestaña nueva.', true);
    } else {
      doc.save('Cotizacion-' + String(q.folio || '').replace(/[^A-Za-z0-9-]/g, '') + '.pdf');
      notice('PDF ' + (q.folio || '') + ' descargado.', true);
    }
  } catch (e) {
    if (ventana) ventana.close();
    notice('No se pudo generar el PDF (revisa tu conexión).', false);
    logCliente('error', 'pdf_historial', String((e && e.message) || e).slice(0, 150));
  } finally {
    prop = prevProp; // el editor visible y su borrador no se tocan
  }
}
function newProposal(){
  if (!confirma('newprop', 'Empezar una cotización nueva (se limpia el formulario; lo guardado en Sheets no se toca).')) return;
  prop = defaultProp();
  try { localStorage.removeItem('adis_prop_draft'); } catch (e) {}
  renderTiposChk(); applyPropToForm(); renderItemRows(); renderFotoProy(); renderFotosGrid(); renderProposal();
}

