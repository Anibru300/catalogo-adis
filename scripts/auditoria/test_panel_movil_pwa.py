#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Pruebas UI — Etapa Móvil del Panel + PWA instalable (2026-12-11).

Abre public/admin.html con Playwright en viewports de celular (360x800,
390x844 iPhone y 430x932) con BACKEND SIMULADO (page.route): cero escrituras
reales en produccion.

Cubre:
  1. Archivos PWA estaticos: manifest valido (scope ./admin.html), iconos
     192/512/maskable/180 con dimensiones reales, SW y meta tags en admin.html.
  2. Service Worker real en Chromium: registrado con scope exclusivo del panel
     y SIN cachear respuestas del API de Apps Script.
  3. Aviso "Instalar aplicacion" post-login:
     · Android/Chrome: abre el prompt nativo (beforeinstallprompt simulado).
     · "Ahora no": no vuelve a interrumpir al recargar; boton manual en Ayuda.
     · iPhone (Safari): muestra guia Compartir -> Agregar a pantalla de inicio.
     · Modo standalone (app ya instalada): no muestra aviso.
  4. Sesion persistente en localStorage tras recargar la pagina.
  5. Las 20 pestanas del panel a 360px sin desbordamiento horizontal de pagina,
     inputs >=16px (sin auto-zoom de iOS) y objetivos tactiles >=44px.
  6. Flujos completos de captura a 360px con taps tactiles:
     Resumen (KPIs 2 col), hoja Capturar, Gasto, Ingreso, Venta multi-producto,
     Traspaso, Inventario (seleccion + ajuste visible), Compras (OC) y
     Cotizador (barra adhesiva + vista previa sin overflow + guardar).
  7. Capturas visuales en screenshots/movil_*.png y 0 errores JS.

Uso: python scripts/auditoria/test_panel_movil_pwa.py
"""
import json
import sys
import pathlib
import threading
import functools
import http.server
import urllib.parse

from PIL import Image
from playwright.sync_api import sync_playwright

try:
    sys.stdout.reconfigure(encoding='utf-8')
except Exception:
    pass

ROOT = pathlib.Path(__file__).resolve().parents[2]
PUBLIC = ROOT / 'public'
SHOTS = ROOT / 'screenshots'
SHOTS.mkdir(exist_ok=True)
HOY = __import__('datetime').date.today().isoformat()

resultados = []
def reg(nombre, ok, detalle=''):
    resultados.append((nombre, bool(ok), detalle))
    print(('  PASS ' if ok else '  FAIL ') + nombre + (' — ' + str(detalle)[:170] if detalle else ''))

# ---------------- 1. Verificacion estatica de archivos PWA ----------------
print('--- 1. Archivos PWA ---')
manifest_path = PUBLIC / 'manifest-admin.webmanifest'
manifest = json.loads(manifest_path.read_text(encoding='utf-8')) if manifest_path.exists() else {}
reg('P1: manifest-admin.webmanifest existe y es JSON valido', bool(manifest))
reg('P2: scope exclusivo ./admin.html y start_url dentro del panel',
    manifest.get('scope') == './admin.html' and str(manifest.get('start_url', '')).startswith('./admin.html'),
    '%s | %s' % (manifest.get('scope'), manifest.get('start_url')))
reg('P3: display standalone y nombre Panel ADIS',
    manifest.get('display') == 'standalone' and 'ADIS' in manifest.get('short_name', ''))

iconos_esperados = {'admin-192.png': (192, 192), 'admin-512.png': (512, 512),
                    'admin-maskable-512.png': (512, 512), 'apple-touch-icon.png': (180, 180)}
iconos_ok = True
det_iconos = []
for nombre, dims in iconos_esperados.items():
    f = PUBLIC / 'icons' / nombre
    if not f.exists():
        iconos_ok = False; det_iconos.append(nombre + ' falta'); continue
    real = Image.open(f).size
    det_iconos.append('%s=%sx%s' % (nombre, real[0], real[1]))
    if real != dims:
        iconos_ok = False
reg('P4: iconos PNG existen con sus dimensiones exactas', iconos_ok, ', '.join(det_iconos))

admin_html = (PUBLIC / 'admin.html').read_text(encoding='utf-8')
reg('P5: admin.html enlaza manifest, apple-touch-icon y viewport-fit=cover',
    'rel="manifest" href="manifest-admin.webmanifest"' in admin_html
    and 'rel="apple-touch-icon"' in admin_html and 'viewport-fit=cover' in admin_html)
reg('P6: Service Worker admin-sw.js publicado con guarda de origen',
    (PUBLIC / 'admin-sw.js').exists() and 'url.origin !== self.location.origin' in (PUBLIC / 'admin-sw.js').read_text(encoding='utf-8'))

# ---------------- Backend simulado ----------------
S = {
    'productos': [
        {'id': 'P1', 'codigo': 'LAM-015', 'nombre': 'Lambrín Río', 'categoria': 'Lambrin WPC',
         'costo': 99.57, 'precio': 320, 'moneda': 'MXN', 'estado': 'activo', 'unidad': 'pieza',
         'stock_minimo': 2, 'foto': '', 'notas': '', 'proveedor': 'Teknostep'},
        {'id': 'P2', 'codigo': 'LAM-005', 'nombre': 'Lambrín Brasilia', 'categoria': 'Lambrin WPC',
         'costo': 99.57, 'precio': 320, 'moneda': 'MXN', 'estado': 'activo', 'unidad': 'pieza',
         'stock_minimo': 0, 'foto': '', 'notas': ''},
        {'id': 'P3', 'codigo': 'VIG-001', 'nombre': 'Viga PVC Nogal', 'categoria': 'Vigas',
         'costo': 120, 'precio': 220, 'moneda': 'MXN', 'estado': 'activo', 'unidad': 'pieza',
         'stock_minimo': 0, 'foto': '', 'notas': ''},
    ],
    'almacenes': [{'id': 'A1', 'nombre': 'Nogales', 'activo': 'si'}, {'id': 'A2', 'nombre': 'Decosonora', 'activo': 'si'}],
    'stock': {'P1|A1': 14, 'P2|A1': 4, 'P1|A2': 2},
    'movs': [], 'folio_mov': 1,
    'config': {'moneda_base': 'MXN', 'tipo_cambio': '18.5'},
    'categorias_gasto': ['Compra de mercancía', 'Gasolina', 'Comida', 'Renta'],
    'categorias_ingreso': ['Venta de mercancía', 'Otro ingreso'],
}
posts = []

def mock_api(route):
    req = route.request
    if req.method == 'POST':
        body = json.loads(req.post_data or '{}')
        t = body.get('tipo')
        posts.append(body)
        if t == 'login':
            data = {'ok': True, 'token': 'tok-movil-123'}
        elif t == 'quote':
            data = {'ok': True, 'folio': 'ADIS-2026-901'}
        elif t == 'gasto':
            data = {'ok': True, 'folio': 'GAS-2026-0099'}
        elif t == 'ingreso':
            data = {'ok': True, 'folio': 'ING-2026-0015'}
        elif t == 'venta':
            data = {'ok': True, 'folio': 'VEN-2026-0009'}
        elif t == 'traspaso':
            data = {'ok': True, 'folio': 'TRA-2026-0003', 'stock_nuevo': {}}
        elif t == 'movimiento':
            data = {'ok': True, 'folio': 'MOV-2026-00099', 'stock_nuevo': 12}
        else:
            data = {'ok': True}
        route.fulfill(content_type='application/json', body=json.dumps(data))
        return
    qs = urllib.parse.parse_qs(urllib.parse.urlparse(req.url).query)
    base = (qs.get('action') or [''])[0].split('&')[0]
    if base == 'me': data = {'ok': True, 'usuario': 'Adis'}
    elif base == 'productos': data = {'ok': True, 'productos': S['productos']}
    elif base == 'almacenes': data = {'ok': True, 'almacenes': S['almacenes']}
    elif base == 'stock':
        det = [{'producto_id': k.split('|')[0], 'almacen_id': k.split('|')[1], 'cantidad': v, 'producto': '', 'almacen': ''}
               for k, v in S['stock'].items() if v]
        data = {'ok': True, 'stock': det}
    elif base == 'movimientos': data = {'ok': True, 'movimientos': S['movs']}
    elif base == 'proveedores': data = {'ok': True, 'proveedores': [{'id': 'PR1', 'nombre': 'Teknostep', 'activo': 'si'}]}
    elif base == 'proyectos': data = {'ok': True, 'proyectos': []}
    elif base == 'config': data = {'ok': True, **S['config'], 'categorias_gasto': S['categorias_gasto'],
                                   'categorias_ingreso': S['categorias_ingreso']}
    elif base == 'ventas': data = {'ok': True, 'ventas': []}
    elif base == 'gastos': data = {'ok': True, 'gastos': []}
    elif base == 'clientes': data = {'ok': True, 'clientes': []}
    elif base == 'reviews_admin': data = {'ok': True, 'reviews': []}
    elif base == 'cxp': data = {'ok': True, 'cxp': [], 'pagos': []}
    elif base == 'cxc': data = {'ok': True, 'cxc': [], 'por_cobrar_base': 0}
    elif base == 'estado_resultados':
        data = {'ok': True, 'moneda_base': 'MXN', 'ingresos': 12500, 'num_ventas': 3, 'ingresos_extra': 0,
                'resultado_provisional': 4200, 'total_gastos': 1800, 'inventario': 5000, 'retiros': 0}
    elif base == 'flujo_caja': data = {'ok': True, 'neto': 6700, 'dias': []}
    elif base == 'alertas': data = {'ok': True, 'alertas': [{'prioridad': 'MEDIA', 'detalle': 'LAM-015 cerca del mínimo'}]}
    elif base == 'control_ie':
        data = {'ok': True, 'ingresos': {'total': 12500, 'detalle': [], 'por_categoria': {}},
                'egresos': {'total': 6800, 'detalle': [], 'por_naturaleza': {}}, 'neto': 5700, 'mensual': []}
    else: data = {'ok': True, base: []}
    route.fulfill(content_type='application/json', body=json.dumps(data))

class HandlerSilencioso(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass

handler = functools.partial(HandlerSilencioso, directory=str(PUBLIC))
server = http.server.HTTPServer(('127.0.0.1', 0), handler)
threading.Thread(target=server.serve_forever, daemon=True).start()
BASE = 'http://127.0.0.1:%d/admin.html' % server.server_address[1]

INIT_SIN_ZOOM_CDN = """
  window.Chart = function(){ this.destroy = function(){}; };
  window.__pwaPromptCalled = false;
  window.dispararPromptPWA = function(outcome) {
    const e = new Event('beforeinstallprompt');
    e.prompt = function(){ window.__pwaPromptCalled = true; };
    e.userChoice = Promise.resolve({ outcome: outcome || 'accepted' });
    window.dispatchEvent(e);
  };
"""

def nuevo_contexto(browser, ancho=390, alto=844, ios=False, standalone=False):
    ua = ('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 '
          '(KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1') if ios else None
    ctx = browser.new_context(viewport={'width': ancho, 'height': alto}, is_mobile=True,
                              has_touch=True, device_scale_factor=2, user_agent=ua)
    ctx.add_init_script(INIT_SIN_ZOOM_CDN)
    if standalone:
        ctx.add_init_script("""
          const mmOrig = window.matchMedia.bind(window);
          window.matchMedia = function(q) {
            if (q && q.indexOf('display-mode: standalone') !== -1) {
              return { matches: true, media: q, addListener(){}, removeListener(){}, addEventListener(){}, removeEventListener(){} };
            }
            return mmOrig(q);
          };
        """)
    ctx.route('**//script.google.com/**', mock_api)
    return ctx

def hacer_login(page):
    page.goto(BASE)
    page.wait_for_selector('#loginUser', timeout=8000)
    page.fill('#loginUser', 'Adis')
    page.fill('#loginPass', 'clave-movil')
    page.tap('#loginView .btn-solid')
    page.wait_for_selector('#appView:not(.hidden)', timeout=8000)
    page.wait_for_timeout(900)

def sin_overflow(page):
    return page.evaluate('''() => ({
        doc: document.documentElement.scrollWidth,
        body: document.body.scrollWidth,
        win: window.innerWidth
    })''')

# ---------------- Ejecucion Playwright ----------------
errores = []
def vigilar(page):
    page.on('pageerror', lambda e: errores.append('pageerror: %s' % e))
    page.on('console', lambda m: errores.append('console.error: %s' % m.text) if m.type == 'error' else None)

try:
    with sync_playwright() as p:
        browser = p.chromium.launch()

        # ===== 2, 3 y 4. PWA en Android (390x844): SW, prompt post-login y sesion =====
        print('--- 2/3/4. PWA Android, Service Worker y sesion persistente (390x844) ---')
        ctx = nuevo_contexto(browser, 390, 844)
        page = ctx.new_page()
        vigilar(page)
        hacer_login(page)
        page.evaluate('() => window.dispararPromptPWA("accepted")')
        page.wait_for_selector('#pwaInstallBanner', timeout=4000)
        reg('A1: tras login aparece el aviso "Instalar aplicación"', page.locator('#pwaInstallBanner').is_visible())
        page.wait_for_timeout(450)  # deja terminar la animacion de entrada (0.3s)
        page.screenshot(path=str(SHOTS / 'movil_0_aviso_instalar.png'))
        page.tap('#pwaInstallBanner button:has-text("Instalar aplicación")')
        page.wait_for_timeout(300)
        reg('A2: boton Instalar abre el prompt nativo y cierra el aviso',
            page.evaluate('() => window.__pwaPromptCalled') is True and page.locator('#pwaInstallBanner').count() == 0)

        sw_scope = page.evaluate('''async () => {
            if (!('serviceWorker' in navigator)) return 'sin-sw';
            const reg = await Promise.race([
                navigator.serviceWorker.ready,
                new Promise(r => setTimeout(() => r(null), 4000))
            ]);
            return reg ? reg.scope : 'no-registrado';
        }''')
        reg('A3: Service Worker registrado con scope exclusivo ./admin.html',
            sw_scope.endswith('/admin.html'), sw_scope)
        cache_urls = page.evaluate('''async () => {
            const keys = await caches.keys();
            const out = [];
            for (const k of keys) {
                const c = await caches.open(k);
                (await c.keys()).forEach(r => out.push(r.url));
            }
            return out;
        }''')
        reg('A4: precache del cascarón listo y SIN llamadas a Apps Script',
            len(cache_urls) >= 4 and not any('script.google.com' in u for u in cache_urls),
            '%d URLs en caché' % len(cache_urls))

        # Sesion persistente: recargar entra directo sin pasar por login
        page.reload()
        page.wait_for_selector('#appView:not(.hidden)', timeout=8000)
        page.wait_for_timeout(1000)
        reg('A5: sesión persiste tras recargar (localStorage) sin pedir login de nuevo',
            page.locator('#loginView.hidden').count() == 1 and page.evaluate('() => !!localStorage.getItem("adis_admin_token")'))
        reg('A6: no vuelve a mostrar el aviso en cada entrada una vez instalada/cerrada',
            page.locator('#pwaInstallBanner').count() == 0)
        ctx.close()

        # "Ahora no" recuerda la decision y deja boton manual en Ayuda
        ctx = nuevo_contexto(browser, 390, 844)
        page = ctx.new_page(); vigilar(page)
        hacer_login(page)
        page.evaluate('() => window.dispararPromptPWA("dismissed")')
        page.wait_for_selector('#pwaInstallBanner', timeout=4000)
        page.tap('#pwaInstallBanner button:has-text("Ahora no")')
        page.evaluate('() => showTab("ayuda")')
        page.wait_for_timeout(200)
        reg('A7: "Ahora no" cierra el aviso y deja botón manual en Ayuda',
            page.locator('#pwaInstallBanner').count() == 0
            and page.locator('#ayudaPwaInstalar button:has-text("Instalar")').count() == 1)
        ctx.close()

        # ===== iPhone (Safari): guia Compartir -> Agregar a pantalla de inicio =====
        print('--- 3b. Aviso en iPhone (Safari) ---')
        ctx = nuevo_contexto(browser, 390, 844, ios=True)
        page = ctx.new_page(); vigilar(page)
        hacer_login(page)
        page.wait_for_selector('#pwaInstallBanner', timeout=4000)
        reg('I1: en iPhone aparece aviso con guía (sin prompt nativo)',
            'Ver cómo instalar' in page.locator('#pwaInstallBanner').inner_text())
        page.tap('#pwaInstallBanner button:has-text("Ver cómo instalar")')
        page.wait_for_selector('#pwaIosOverlay', timeout=3000)
        txt_ios = page.locator('#pwaIosOverlay').inner_text()
        reg('I2: guía iOS explica Compartir → Agregar a pantalla de inicio',
            'Compartir' in txt_ios and 'Agregar a pantalla de inicio' in txt_ios)
        page.screenshot(path=str(SHOTS / 'movil_0b_guia_ios.png'))
        page.tap('#pwaIosOverlay button[aria-label="Cerrar"]')
        reg('I3: guía iOS se cierra correctamente', page.locator('#pwaIosOverlay').count() == 0)
        ctx.close()

        # ===== Standalone: app ya instalada =====
        ctx = nuevo_contexto(browser, 390, 844, standalone=True)
        page = ctx.new_page(); vigilar(page)
        hacer_login(page)
        page.evaluate('() => window.dispararPromptPWA("accepted")')
        page.wait_for_timeout(900)
        reg('S1: en modo standalone (app instalada) NO muestra el aviso de instalar',
            page.locator('#pwaInstallBanner').count() == 0)
        ctx.close()

        # ===== 5. Auditoria de las 20 pestanas a 360x800 =====
        print('--- 5. Auditoría responsive de las 20 pestañas (360x800) ---')
        ctx = nuevo_contexto(browser, 360, 800)
        page = ctx.new_page(); vigilar(page)
        hacer_login(page)
        reg('M1: barra de navegación inferior visible en celular', page.locator('#bottomNav').is_visible())
        bb_menu = page.locator('#menuToggle').bounding_box()
        bb_bn = page.locator('#bottomNav button').first.bounding_box()
        reg('M2: objetivos táctiles del shell ≥44px (menú ☰ y barra inferior)',
            bb_menu['width'] >= 44 and bb_menu['height'] >= 44 and bb_bn['height'] >= 44,
            'menú=%sx%s, bottomNav=%spx' % (round(bb_menu['width']), round(bb_menu['height']), round(bb_bn['height'])))

        tabs = ['dash','leads','clientes','quotes','proposal','inventory','oc','sales','proyectos',
                'cobros','fijos','expenses','control','pnl','reviews','analytics','flujocaja','flow','logs','ayuda']
        overflow_tabs, inputs_chicos = [], []
        for t in tabs:
            page.evaluate('(t) => showTab(t)', t)
            page.wait_for_timeout(220)
            m = sin_overflow(page)
            if m['doc'] > m['win'] or m['body'] > m['win']:
                overflow_tabs.append('%s(%s/%s)' % (t, m['doc'], m['win']))
            chicos = page.evaluate('''() => {
                const vis = el => !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length);
                return Array.from(document.querySelectorAll('input:not([type=checkbox]):not([type=radio]):not([type=file]):not([type=hidden]), select, textarea'))
                    .filter(vis)
                    .filter(el => parseFloat(getComputedStyle(el).fontSize) < 16)
                    .map(el => (el.id || el.className || el.tagName) + ':' + getComputedStyle(el).fontSize);
            }''')
            if chicos:
                inputs_chicos.append('%s→%s' % (t, ','.join(chicos[:3])))
        reg('M3: 0 desbordamiento horizontal de página en las 20 pestañas a 360px',
            len(overflow_tabs) == 0, ', '.join(overflow_tabs))
        reg('M4: todos los inputs visibles ≥16px (sin auto-zoom de iOS)', len(inputs_chicos) == 0, ', '.join(inputs_chicos))

        # Toast #notice no tapa el boton de menu
        page.evaluate('() => { showTab("dash"); notice("Aviso de prueba táctil", true); }')
        page.wait_for_timeout(150)
        r_menu = page.locator('#menuToggle').bounding_box()
        r_notice = page.locator('#notice').bounding_box()
        no_tapa = (r_notice['y'] >= r_menu['y'] + r_menu['height']) or (r_notice['y'] + r_notice['height'] <= r_menu['y'])
        reg('M5: aviso flotante (#notice) ya no tapa el botón de menú ☰', no_tapa,
            'notice.y=%s, menú.bottom=%s' % (round(r_notice['y']), round(r_menu['y'] + r_menu['height'])))

        # ===== 6. Flujos completos de captura a 360x800 =====
        print('--- 6. Flujos de captura en celular (360x800) ---')
        # Resumen: KPIs en 2 columnas
        page.evaluate('() => { showTab("dash"); document.getElementById("notice").innerHTML = ""; }')
        page.wait_for_timeout(700)
        ys = page.evaluate('''() => Array.from(document.querySelectorAll('#dashKpis .pnl-card')).slice(0, 3)
            .map(c => Math.round(c.getBoundingClientRect().top))''')
        reg('F1: Resumen muestra KPIs en 2 columnas en celular', len(ys) >= 3 and ys[0] == ys[1] and ys[2] > ys[0], str(ys))
        page.screenshot(path=str(SHOTS / 'movil_1_resumen.png'))

        # Hoja Capturar -> Registrar gasto
        page.tap('#bnCapturar')
        page.wait_for_selector('#capturaSheet:not(.hidden)', timeout=3000)
        reg('F2: botón central ＋ Capturar abre la hoja de acciones', page.locator('#capturaSheet').is_visible())
        page.tap('#capturaSheet button:has-text("Registrar gasto")')
        page.wait_for_timeout(400)
        reg('F3: Capturar → Registrar gasto abre el formulario de gasto', page.locator('#tab-expenses').is_visible())
        page.fill('#gMonto', '450.50')
        page.fill('#gDesc', 'Gasolina prueba móvil')
        page.select_option('#gNaturaleza', 'operativo')
        posts.clear()
        page.tap('#tab-expenses button:has-text("💾 Guardar gasto")')
        page.wait_for_timeout(600)
        gastos_post = [x for x in posts if x.get('tipo') == 'gasto']
        reg('F4: guardar gasto desde celular envía monto y descripción correctos',
            len(gastos_post) == 1 and gastos_post[0].get('monto') == 450.5 and 'Gasolina' in gastos_post[0].get('descripcion', ''),
            str(gastos_post[-1].get('folio', '') if gastos_post else 'sin POST'))
        page.screenshot(path=str(SHOTS / 'movil_2_gasto.png'))

        # Gasto con entrada a inventario: filas apiladas sin desbordar
        page.select_option('#gNaturaleza', 'inventario')
        page.check('#gInvActiva')
        page.tap('#gInvDetalle button:has-text("+ Agregar producto")')
        page.wait_for_timeout(250)
        m_ginv = sin_overflow(page)
        w_ginv = page.locator('.g-inv-fila .g-inv-prod').bounding_box()['width']
        reg('F4b: fila de entrada a inventario desde gasto cabe en 360px sin desbordar',
            m_ginv['doc'] <= m_ginv['win'] and w_ginv > 240, 'ancho producto=%spx' % round(w_ginv))
        page.select_option('#gNaturaleza', 'operativo')

        # Capturar -> Registrar ingreso
        page.tap('#bnCapturar')
        page.tap('#capturaSheet button:has-text("Registrar ingreso")')
        page.wait_for_timeout(400)
        page.fill('#ingMonto', '1200')
        posts.clear()
        page.tap('#tab-cobros button:has-text("💾 Guardar ingreso")')
        page.wait_for_timeout(600)
        ing_post = [x for x in posts if x.get('tipo') == 'ingreso']
        reg('F5: guardar ingreso desde celular envía monto 1200', len(ing_post) == 1 and ing_post[0].get('monto') == 1200)

        # Capturar -> Nueva venta (2 productos: nombre legible, sin aplastar)
        page.tap('#bnCapturar')
        page.tap('#capturaSheet button:has-text("Nueva venta")')
        page.wait_for_timeout(400)
        page.fill('#sSearch', 'Lambrín')
        page.wait_for_timeout(250)
        page.locator('#sSearchResults .sr-item').first.tap()
        page.fill('#sSearch', 'Brasilia')
        page.wait_for_timeout(250)
        page.locator('#sSearchResults .sr-item').first.tap()
        page.wait_for_timeout(250)
        w_prod = page.locator('#sItems .item-row input').first.bounding_box()['width']
        m_venta = sin_overflow(page)
        reg('F6: partida de venta a 360px muestra el producto a ancho completo (>240px) sin desbordar',
            w_prod > 240 and m_venta['doc'] <= m_venta['win'], 'input producto=%spx' % round(w_prod))
        page.select_option('#sAlmacen', 'A1')
        posts.clear()
        page.tap('#tab-sales button:has-text("💾 Guardar venta")')
        page.wait_for_timeout(600)
        v_post = [x for x in posts if x.get('tipo') == 'venta']
        reg('F7: guardar venta multi-producto desde celular', len(v_post) == 1 and len(v_post[0].get('items', [])) == 2)
        page.screenshot(path=str(SHOTS / 'movil_3_venta.png'))

        # Capturar -> Movimiento de material (traspaso)
        page.tap('#bnCapturar')
        page.tap('#capturaSheet button:has-text("Entrada / salida de material")')
        page.wait_for_selector('#mTipoMov', timeout=4000)
        page.select_option('#mTipoMov', 'traspaso')
        page.fill('#mSearch', 'Lambrín Río')
        page.wait_for_timeout(250)
        page.locator('#mSearchResults .sr-item').first.tap()
        page.wait_for_timeout(200)
        m_mov = sin_overflow(page)
        reg('F8: formulario de traspaso cabe en 360px sin desbordar', m_mov['doc'] <= m_mov['win'])
        posts.clear()
        page.tap('#mApplyBtn')
        page.wait_for_timeout(600)
        t_post = [x for x in posts if x.get('tipo') == 'traspaso']
        reg('F9: aplicar traspaso desde celular envía 1 POST atómico', len(t_post) == 1 and t_post[0].get('almacen_origen_id') != t_post[0].get('almacen_destino_id'))

        # Inventario: seleccion baja a la ficha y ajuste abre a la vista
        page.evaluate('() => showTab("inventory")')
        page.wait_for_timeout(600)
        page.evaluate('() => window.scrollTo(0, 0)')
        page.locator('#invTable tr[data-pid="P1"]').tap()
        page.wait_for_timeout(800)
        y_scroll = page.evaluate('() => window.scrollY')
        reg('F10: al tocar un producto en celular baja a su ficha/kardex', y_scroll > 150, 'scrollY=%s' % round(y_scroll))
        page.evaluate('() => showAdjustForm("P1")')
        page.wait_for_timeout(700)
        bb_adj = page.locator('#bizForms .card-box').bounding_box()
        reg('F11: formulario de ajuste (±) queda visible en pantalla al abrirse',
            bb_adj is not None and bb_adj['y'] < 750, 'top=%s' % (round(bb_adj['y']) if bb_adj else 'n/a'))
        page.screenshot(path=str(SHOTS / 'movil_4_inventario.png'))

        # Compras: tabla de OC con scroll interno
        page.evaluate('() => { showTab("oc"); showOCForm(); }')
        page.wait_for_timeout(500)
        page.evaluate('() => { addOCItem("P1"); addOCItem("P2"); }')
        page.wait_for_timeout(300)
        m_oc = sin_overflow(page)
        reg('F12: tabla de Orden de Compra hace scroll interno sin ensanchar la página',
            m_oc['doc'] <= m_oc['win'] and page.locator('#ocItems .table-scroll').count() == 1,
            'doc=%s/%s' % (m_oc['doc'], m_oc['win']))
        page.screenshot(path=str(SHOTS / 'movil_5_compras.png'))

        # Cotizador: barra adhesiva + preview plegable sin overflow + guardar
        page.evaluate('() => showTab("proposal")')
        page.wait_for_timeout(500)
        reg('F13: Cotizador en celular oculta preview inicial y muestra barra adhesiva de acciones',
            not page.locator('#propPreview').is_visible() and page.locator('#propMobileBar').is_visible())
        page.fill('#pCliente', 'Cliente Móvil')
        page.fill('#pPrecioFinal', '18500')
        page.tap('#pBtnPreview')
        page.wait_for_timeout(500)
        prev_overflow = page.evaluate('''() => { const p = document.getElementById('propPreview');
            return { visible: p.offsetHeight > 0, sw: p.scrollWidth, cw: p.clientWidth }; }''')
        reg('F14: botón 👁️ Vista previa despliega el documento sin desbordamiento horizontal',
            prev_overflow['visible'] and prev_overflow['sw'] <= prev_overflow['cw'] + 2,
            'scrollWidth=%s clientWidth=%s' % (prev_overflow['sw'], prev_overflow['cw']))
        page.screenshot(path=str(SHOTS / 'movil_6_cotizador_preview.png'))
        posts.clear()
        page.tap('#propMobileBar button:has-text("💾 Guardar")')
        page.wait_for_timeout(700)
        q_post = [x for x in posts if x.get('tipo') == 'quote']
        reg('F15: guardar cotización desde la barra adhesiva del celular',
            len(q_post) == 1 and 'ADIS-2026-901' in page.locator('#notice').inner_text(),
            page.locator('#notice').inner_text()[:80])

        reg('Z: sin errores JS en toda la suite móvil/PWA', len(errores) == 0, errores[:3])
        ctx.close()
        browser.close()
finally:
    server.shutdown()

total = len(resultados)
fallos = [r for r in resultados if not r[1]]
print('\n== RESUMEN PANEL MÓVIL + PWA: %d/%d exitosas ==' % (total - len(fallos), total))
for nombre, ok, det in fallos:
    print('  FALLA:', nombre, '—', det)
sys.exit(1 if fallos else 0)
