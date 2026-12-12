/* =====================================================================
   CONFIGURACION — Completa estos valores (ver admin/GUIA_CONFIGURACION.md)
   ===================================================================== */
const CONFIG = {
  API_URL: 'https://script.google.com/macros/s/AKfycbxq47t5I3eSqPmJ7zCnk47_RlHGfIwov8mcI1tJ92yNVvSsUXHU5Pe7DQ2Nx_h1wPP2/exec',   // URL de la app web de Apps Script
  LOOKER_STUDIO_URL: '',                    // Enlace de inserción del informe de Looker Studio
  WHATSAPP: '15208392877'
};

/* Sesion persistente en localStorage: en una PWA instalada (sobre todo iOS)
   sessionStorage se borra al cerrar la app. El token sigue expirando en 8 h
   en el servidor y logout() lo revoca alla. Se migra sessionStorage viejo. */
function leerSesionLocal(clave){
  try {
    let v = localStorage.getItem(clave);
    if (!v) {
      const viejo = sessionStorage.getItem(clave);
      if (viejo) { localStorage.setItem(clave, viejo); sessionStorage.removeItem(clave); v = viejo; }
    }
    return v || '';
  } catch (e) { try { return sessionStorage.getItem(clave) || ''; } catch (e2) { return ''; } }
}
function guardarSesionLocal(clave, valor){
  try { localStorage.setItem(clave, valor); sessionStorage.removeItem(clave); }
  catch (e) { try { sessionStorage.setItem(clave, valor); } catch (e2) {} }
}
function borrarSesionLocal(){
  try { localStorage.removeItem('adis_admin_token'); localStorage.removeItem('adis_admin_user'); } catch (e) {}
  try { sessionStorage.removeItem('adis_admin_token'); sessionStorage.removeItem('adis_admin_user'); } catch (e) {}
}
let token = leerSesionLocal('adis_admin_token') || null;
let usuario = leerSesionLocal('adis_admin_user') || '';
let products = [];
let quoteItems = [];
let starRating = 5;

/* ---------- helpers ---------- */
function $(id){ return document.getElementById(id); }
function notice(text, ok=true){
  $('notice').innerHTML = '<div class="msg ' + (ok?'ok':'err') + '">' + text + '</div>';
  setTimeout(()=>{ $('notice').innerHTML=''; }, 5000);
}
function fmtMoney(n){ return '$' + (Number(n)||0).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2}); }
function esc(s){ return String(s==null?'':s).replace(/[&<>"']/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
// FASE 0: mensaje de error utilizable venga como string (backend viejo) o como
// objeto {code, message} (backend nuevo). Centraliza el formato para el usuario.
function errMsg(d, fallback){
  if (d && d.error) {
    if (typeof d.error === 'string') return d.error;
    if (d.error.message) return d.error.message;
  }
  return fallback || 'Error. Intenta de nuevo.';
}
// FASE 0: si el backend rechaza el token, avisar y volver al login.
function manejarSesion(d){
  if (d && d.error && typeof d.error === 'object' && d.error.code === 'TOKEN_INVALIDO'){
    notice('Tu sesión expiró. Entra de nuevo.', false);
    setTimeout(logout, 1200);
  }
  return d;
}
/* ---------- bitacora de errores: reportar al backend para diagnosticar ----------
   Sin esto, un fallo en el celular/computadora del dueño desaparecia sin dejar
   rastro. Ahora todo error del panel queda en la hoja Log (Sistema > Bitacora).
   Fire-and-forget: jamas interrumpe al usuario; solo con sesion activa. */
function logCliente(nivel, contexto, detalle){
  try {
    if (!token) return;
    apiPost({tipo:'log_cliente', nivel:String(nivel).slice(0,20), contexto:String(contexto).slice(0,80),
      detalle:String(detalle).slice(0,450)}).catch(()=>{});
  } catch (e) {}
}
window.addEventListener('error', ev=>logCliente('error','js',
  (ev.message||'error desconocido')+' @ '+String(ev.filename||'').split('/').pop()+':'+(ev.lineno||'')));
window.addEventListener('unhandledrejection', ev=>logCliente('error','promesa',
  String((ev.reason && (ev.reason.message||ev.reason)) || ev.reason).slice(0,300)));
function _fetchJson(url, opciones, reintento){
  return fetch(url, opciones)
    .then(function(r){ return r.json().catch(function(){ return null; }); })
    .then(function(d){
      /* respuesta no-JSON (propagación/302 a HTML): reintentar una vez antes de fallar */
      if (d === null && !reintento){
        return new Promise(function(res){ setTimeout(function(){ res(_fetchJson(url, opciones, true)); }, 2500); });
      }
      if (d === null) {
        let desc = url.slice(-60);
        try { if (opciones && opciones.method==='POST') desc = 'POST '+(JSON.parse(opciones.body||'{}').tipo||''); } catch (eP) {}
        logCliente('error','api_no_json', desc+': el servidor respondio HTML o vacio (tipico de Apps Script sin redeploy o con error de ejecucion)');
      }
      return manejarSesion(d);
    });
}
function apiGet(action){
  return _fetchJson(CONFIG.API_URL + '?action=' + action + '&token=' + encodeURIComponent(token));
}
function apiPost(payload){
  payload.token = token;
  return _fetchJson(CONFIG.API_URL, {method:'POST', headers:{'Content-Type':'text/plain;charset=utf-8'}, body:JSON.stringify(payload)});
}

/* ---------- autenticacion (usuario/contraseña, validada en el servidor) ---------- */
function login(){
  const u = $('loginUser').value.trim(), p = $('loginPass').value;
  if (!u || !p) { $('loginStatus').textContent = 'Escribe usuario y contraseña.'; return; }
  $('loginStatus').textContent = 'Verificando…';
  fetch(CONFIG.API_URL, {method:'POST', headers:{'Content-Type':'text/plain;charset=utf-8'},
    body: JSON.stringify({tipo:'login', usuario:u, clave:p})})
    .then(r=>r.json())
    .then(d=>{
      if (d && d.ok) {
        token = d.token; usuario = u;
        guardarSesionLocal('adis_admin_token', token);
        guardarSesionLocal('adis_admin_user', u);
        enterApp(u);
      } else {
        $('loginStatus').textContent = errMsg(d, 'Usuario o contraseña incorrectos.');
        $('loginPass').value = '';
      }
    })
    .catch(()=>{ $('loginStatus').textContent = 'No se pudo conectar con el servidor.'; });
}
function enterApp(u){
  $('loginView').classList.add('hidden');
  $('appView').classList.remove('hidden');
  $('userEmail').textContent = 'Sesión: ' + u;
  // B5 (2026-11-07): loadProducts() eliminado — el cotizador simple esta
  // archivado y su fetch a products.json (inexistente en admin/) daba 404 en
  // cada login.
  loadLeads(); loadQuotes(); loadReviewsAdmin(); loadBiz(); loadClientes(); loadFijos();
  cargarProvList(); // datalist de proveedores (gasto y producto)
  initProposal();
  $('sFecha').value = new Date().toISOString().slice(0,10);
  $('gFecha').value = fLocal();
  $('ingFecha').value = fLocal();
  $('pnlMes').value = new Date().toISOString().slice(0,7);
  showTab(typeof tabInicialDesdeURL === 'function' ? tabInicialDesdeURL() : 'dash');
  if (typeof actualizarTarjetaInstalarPWA === 'function') actualizarTarjetaInstalarPWA();
  if (typeof ofrecerInstalacionPWA === 'function') setTimeout(()=>ofrecerInstalacionPWA(false), 600);
}
function logout(){
  try { apiPost({tipo:'logout'}); } catch(e) {} // FASE 0: revocar token en el servidor (best-effort)
  token = null; usuario = '';
  borrarSesionLocal();
  if (typeof cerrarAvisoInstalacionPWA === 'function') cerrarAvisoInstalacionPWA(false);
  $('appView').classList.add('hidden');
  $('loginView').classList.remove('hidden');
  $('loginPass').value = '';
}

/* ---------- tabs ---------- */
/* ---------- Salir del panel: cierra sesión (si hay) y vuelve al sitio público ---------- */
function salirDelPanel() {
  try { if (leerSesionLocal('adis_admin_token')) logout(); } catch (e) {}
  borrarSesionLocal();
  window.location.href = './';
}

/* ---------- Desplazar suavemente a un formulario recien abierto (movil) ---------- */
function scrollAFormulario(id){
  const el = typeof id === 'string' ? $(id) : id;
  if (!el) return;
  setTimeout(()=>{
    try { el.scrollIntoView({behavior:'smooth', block:'start'}); } catch (e) { el.scrollIntoView(); }
  }, 60);
}

/* ---------- FASE 7: confirmación en dos pasos (sin confirm()) ----------
   Marca el boton pulsado con un borde/fondo rojo pulsante SIN cambiar su
   texto (asi no se deforman las filas de las tablas ni cambia su tamano),
   y el aviso flotante indica "vuelve a hacer clic para CONFIRMAR". */
const _confPend = new Map();
function confirma(key, msg){
  const ev = (typeof event !== 'undefined') ? event : null;
  const btn = ev && ev.currentTarget && ev.currentTarget.tagName === 'BUTTON' ? ev.currentTarget : null;
  if (_confPend.has(key)) {
    const prev = _confPend.get(key);
    clearTimeout(prev.timer);
    if (prev.btn && prev.btn.isConnected) prev.btn.classList.remove('btn-confirmando');
    _confPend.delete(key);
    return true;
  }
  const entrada = { btn: btn, timer: null };
  if (btn) btn.classList.add('btn-confirmando');
  entrada.timer = setTimeout(()=>{
    _confPend.delete(key);
    if (entrada.btn && entrada.btn.isConnected) entrada.btn.classList.remove('btn-confirmando');
  }, 5000);
  _confPend.set(key, entrada);
  notice('⚠️ ' + msg + ' — Vuelve a tocar el botón para CONFIRMAR.', true);
  return false;
}

