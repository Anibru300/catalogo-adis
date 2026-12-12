/* =====================================================================
   PWA DEL PANEL ADIS (Etapa Móvil 2026-12-11)
   - Registra admin-sw.js con alcance EXCLUSIVO ./admin.html (el sitio
     público nunca pasa por este Service Worker).
   - Muestra el aviso "Instalar aplicación" después del login:
     · Android / Chrome / Edge: diálogo nativo (beforeinstallprompt).
     · iPhone / iPad (Safari / Chrome iOS): guía visual Compartir → Agregar
       a pantalla de inicio (Apple no permite abrir el diálogo por código).
   - Si el usuario elige "Ahora no", no se le vuelve a interrumpir en cada
     login; queda el botón permanente en Ayuda → "Instalar app en mi celular".
   ===================================================================== */
let pwaPromptDiferido = null;

function esStandalonePWA(){
  return window.matchMedia('(display-mode: standalone)').matches ||
         window.matchMedia('(display-mode: window-controls-overlay)').matches ||
         window.navigator.standalone === true;
}
function esIOSPWA(){
  return /iphone|ipad|ipod/i.test(navigator.userAgent) ||
         (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}
function pwaYaInstalada(){
  return esStandalonePWA() || localStorage.getItem('adis_pwa_instalada') === '1';
}

/* Registro del Service Worker (solo en admin.html servido por http/https) */
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('admin-sw.js', { scope: './admin.html' }).catch(() => {});
  });
}

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  pwaPromptDiferido = e;
  localStorage.removeItem('adis_pwa_instalada');
  actualizarTarjetaInstalarPWA();
  // Si el evento llega despues del login (carga lenta del SW), ofrecerlo ahora.
  const app = $('appView');
  if (app && !app.classList.contains('hidden')) ofrecerInstalacionPWA(false);
});

window.addEventListener('appinstalled', () => {
  pwaPromptDiferido = null;
  localStorage.setItem('adis_pwa_instalada', '1');
  cerrarAvisoInstalacionPWA(false);
  actualizarTarjetaInstalarPWA();
  notice('✅ ¡Panel ADIS instalado! Ya tienes el ícono en tu pantalla de inicio.', true);
});

/* Llamado desde enterApp() tras login o restauración de sesión válida */
function ofrecerInstalacionPWA(forzar){
  if (pwaYaInstalada()) { cerrarAvisoInstalacionPWA(false); return; }
  if (!forzar && localStorage.getItem('adis_pwa_aviso_cerrado') === '1') return;
  // En escritorio Firefox/Safari no existe beforeinstallprompt: solo mostramos
  // el aviso automatico si hay prompt nativo disponible o es un dispositivo iOS.
  if (!pwaPromptDiferido && !esIOSPWA() && !forzar) return;
  if ($('pwaInstallBanner')) return;

  const banner = document.createElement('div');
  banner.id = 'pwaInstallBanner';
  banner.className = 'pwa-banner';
  banner.setAttribute('role', 'dialog');
  banner.setAttribute('aria-label', 'Instalar Panel ADIS en tu dispositivo');
  const accion = pwaPromptDiferido
    ? '<button type="button" class="btn btn-solid" onclick="instalarPWA()">📲 Instalar aplicación</button>'
    : '<button type="button" class="btn btn-solid" onclick="mostrarGuiaInstalacionIOS()">📲 Ver cómo instalar (2 pasos)</button>';
  banner.innerHTML =
    '<div class="pwa-banner-ico"><img src="icons/admin-192.png" alt="" width="46" height="46"></div>' +
    '<div class="pwa-banner-txt">' +
      '<b>Lleva tu negocio en el bolsillo</b>' +
      '<span>Instala el <strong>Panel ADIS</strong> en tu celular: entra con un toque, sin barra del navegador.</span>' +
    '</div>' +
    '<div class="pwa-banner-acc">' + accion +
      '<button type="button" class="btn btn-sm" onclick="cerrarAvisoInstalacionPWA(true)">Ahora no</button>' +
    '</div>';
  document.body.appendChild(banner);
}

function cerrarAvisoInstalacionPWA(recordar){
  const b = $('pwaInstallBanner');
  if (b) b.remove();
  if (recordar) localStorage.setItem('adis_pwa_aviso_cerrado', '1');
}

async function instalarPWA(){
  if (!pwaPromptDiferido) {
    if (esIOSPWA()) { mostrarGuiaInstalacionIOS(); return; }
    ofrecerInstalacionPWA(true);
    return;
  }
  const promptEvt = pwaPromptDiferido;
  pwaPromptDiferido = null;
  cerrarAvisoInstalacionPWA(false);
  try {
    promptEvt.prompt();
    const eleccion = await promptEvt.userChoice;
    if (eleccion && eleccion.outcome === 'dismissed') {
      // No insistir automaticamente en cada login si lo rechazo.
      localStorage.setItem('adis_pwa_aviso_cerrado', '1');
    }
  } catch (e) {}
  actualizarTarjetaInstalarPWA();
}

function mostrarGuiaInstalacionIOS(){
  cerrarAvisoInstalacionPWA(false);
  if ($('pwaIosOverlay')) return;
  const ov = document.createElement('div');
  ov.id = 'pwaIosOverlay';
  ov.className = 'pwa-ios-overlay';
  ov.innerHTML =
    '<div class="pwa-ios-box" role="dialog" aria-label="Cómo instalar en iPhone o iPad">' +
      '<div class="pwa-ios-head"><b>📱 Instalar Panel ADIS en tu iPhone</b>' +
        '<button type="button" class="btn btn-sm" onclick="cerrarGuiaInstalacionIOS()" aria-label="Cerrar">✕</button></div>' +
      '<ol class="pwa-ios-pasos">' +
        '<li><span class="pwa-ios-n">1</span><div>Abre <b>'+location.hostname+'/admin.html</b> en <b>Safari</b> (o Chrome) y toca el botón <b>Compartir</b> ' +
          '<span class="pwa-ios-sym" aria-label="Compartir"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 16V3m0 0L7 8m5-5 5 5"/><path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/></svg></span> en la barra inferior.</div></li>' +
        '<li><span class="pwa-ios-n">2</span><div>Desliza la lista y elige <b>«Agregar a pantalla de inicio»</b> ' +
          '<span class="pwa-ios-sym"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="3" y="3" width="18" height="18" rx="4"/><path d="M12 8v8M8 12h8"/></svg></span>.</div></li>' +
        '<li><span class="pwa-ios-n">3</span><div>Toca <b>Agregar</b> (arriba a la derecha). Verás el ícono de <b>Panel ADIS</b> junto a tus apps: ábrelo y entra con tu usuario y contraseña.</div></li>' +
      '</ol>' +
      '<p class="muted" style="margin:0.6rem 0 0;font-size:0.8rem;">Consejo: una vez instalada, la app recuerda tu sesión (hasta 8 horas) igual que en la computadora.</p>' +
    '</div>';
  ov.addEventListener('click', (e) => { if (e.target === ov) cerrarGuiaInstalacionIOS(); });
  document.body.appendChild(ov);
}
function cerrarGuiaInstalacionIOS(){
  const ov = $('pwaIosOverlay');
  if (ov) ov.remove();
}

/* Boton permanente en Ayuda: refleja si ya esta instalada o da la opcion manual */
function actualizarTarjetaInstalarPWA(){
  const caja = $('ayudaPwaInstalar');
  if (!caja) return;
  if (pwaYaInstalada()) {
    caja.innerHTML = '<h3 class="flow-h">📱 App del Panel ADIS</h3>' +
      '<p style="margin:0.2rem 0 0;color:#1e7a46;font-weight:600;">✅ Ya estás usando la app instalada (o ya la agregaste a tu pantalla de inicio).</p>';
    return;
  }
  const accion = pwaPromptDiferido
    ? '<button type="button" class="btn btn-solid" onclick="instalarPWA()">📲 Instalar aplicación</button>'
    : '<button type="button" class="btn btn-solid" onclick="' + (esIOSPWA() ? 'mostrarGuiaInstalacionIOS()' : 'ofrecerInstalacionPWA(true)') + '">📲 Ver cómo instalar</button>';
  caja.innerHTML = '<h3 class="flow-h">📱 Lleva el panel en tu celular (app instalable)</h3>' +
    '<p style="margin:0.2rem 0 0.7rem;">Instálalo en la pantalla de inicio de tu teléfono para capturar gastos, ingresos, ventas y cotizaciones como una app, a pantalla completa.</p>' +
    accion;
}

/* Atajos del icono de la app (admin.html?tab=expenses, ?tab=proposal, ?tab=cobros) */
function tabInicialDesdeURL(){
  try {
    const pedida = new URLSearchParams(location.search).get('tab');
    if (pedida && typeof CMDK_TABS !== 'undefined' && CMDK_TABS.some(t => t[0] === pedida)) return pedida;
  } catch (e) {}
  return 'dash';
}
