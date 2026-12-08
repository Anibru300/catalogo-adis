#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Pruebas UI — Cotizador bilingüe ES/EN con traducción automática (2026-12-07).

Abre public/admin.html con Playwright y backends SIMULADOS (page.route):
el API de Apps Script (endpoint 'quote') y los traductores gratuitos
(translate.googleapis.com gtx / api.mymemory.translated.net).

  A. Toggle de idioma + traducción automática de los datos capturados:
     1. Existe el toggle (#pLangEs/#pLangEn) y arranca en ES activo
     2. Documento ES por default
     3. Al pasar a EN: títulos/secciones en inglés (IVA->VAT)
     4. Los datos capturados en ES (proyecto, descripción) se traducen solos
     5. La CAPTURA sigue en español: los inputs no cambian, sin campos EN
     6. Forma de pago default sustituida por la versión EN
     7. Volver a ES restaura todo en español (textos originales)
  B. Persistencia:
     8. Guardar en EN: POST datos.idioma='EN' y cache datos.traducciones
     9. Cargar del historial: toggle EN restaurado y documento EN con las
        traducciones persistidas (sin llamar otra vez al traductor)
    10. Los exports esperan las traducciones: aseguraTraducciones_() resuelve
        con txtDoc_('proyecto') ya en inglés
    11. 'Nueva' limpia y vuelve el toggle a ES
Sin escrituras reales: todo interceptado.

Uso: python test_cotizador_i18n.py
"""
import json, sys, pathlib, threading, functools, http.server, urllib.parse, datetime
from playwright.sync_api import sync_playwright

try:
    sys.stdout.reconfigure(encoding='utf-8')
except Exception:
    pass

ADMIN = pathlib.Path(__file__).resolve().parents[2] / 'public'
HOY = datetime.date.today().isoformat()
resultados = []
def reg(nombre, ok, detalle=''):
    resultados.append((nombre, ok, detalle))
    print(('  PASS ' if ok else '  FAIL ') + nombre + (' — ' + str(detalle)[:160] if detalle else ''))

# ---------------- backend simulado (Apps Script) ----------------
S = {
    'productos': [
        {'id': 'P1', 'codigo': 'LAM-015', 'nombre': 'Lambrín Río', 'categoria': 'Lambrin WPC',
         'costo': 99.57, 'precio': 150, 'moneda': 'MXN', 'estado': 'activo', 'unidad': 'pieza',
         'stock_minimo': 0, 'foto': '', 'notas': ''},
    ],
    'config': {'moneda_base': 'MXN', 'tipo_cambio': '18.5'},
    'quotes': [], 'folio_q': 900,
}
posts = []

def mock_api(route):
    req = route.request
    if req.method == 'POST':
        body = json.loads(req.post_data or '{}')
        t = body.get('tipo')
        if t == 'login':
            route.fulfill(content_type='application/json', body=json.dumps({'ok': True, 'token': 'mock'}))
        elif t == 'quote':
            posts.append(body)
            folio = body.get('folio') or ('ADIS-2026-%03d' % S['folio_q'])
            if not body.get('folio'):
                S['folio_q'] += 1
                S['quotes'].append({'fecha': HOY, 'folio': folio, 'cliente': body.get('cliente'),
                                    'telefono': body.get('telefono'), 'total': body.get('total'),
                                    'estado': 'Activa', 'id': 'Q' + folio[-3:], 'datos': json.dumps(body.get('datos')),
                                    'cliente_id': body.get('cliente_id') or ''})
            route.fulfill(content_type='application/json', body=json.dumps({'ok': True, 'folio': folio}))
        else:
            route.fulfill(content_type='application/json', body=json.dumps({'ok': True}))
        return
    qs = urllib.parse.parse_qs(urllib.parse.urlparse(req.url).query)
    base = (qs.get('action') or [''])[0].split('&')[0]
    if base == 'productos': data = {'ok': True, 'productos': S['productos']}
    elif base == 'quotes': data = {'ok': True, 'quotes': S['quotes']}
    elif base == 'clientes': data = {'ok': True, 'clientes': []}
    elif base == 'leads': data = {'ok': True, 'leads': []}
    elif base == 'config': data = {'ok': True, **S['config']}
    elif base == 'proveedores': data = {'ok': True, 'proveedores': []}
    elif base == 'proyectos': data = {'ok': True, 'proyectos': []}
    else: data = {'ok': True, base: []}
    route.fulfill(content_type='application/json', body=json.dumps(data))

# ---------------- traductores simulados ----------------
TRADUCCIONES = {
    'Cocina moderna': 'Modern kitchen',
    'Instalación de panel decorativo': 'Decorative panel installation',
    'Acabado mate sin traducir': 'Untranslated matte finish',
    'Muro principal de sala, 12 m²': 'Main living room wall, 12 m²',
}
llamadas_traductor = []

def mock_traduccion(route):
    url = route.request.url
    q = urllib.parse.parse_qs(urllib.parse.urlparse(url).query).get('q', [''])[0]
    llamadas_traductor.append(q)
    trad = TRADUCCIONES.get(q, 'EN:' + q)
    if 'mymemory' in url:
        body = json.dumps({'responseData': {'translatedText': trad}, 'quotaFinished': False})
    else:  # gtx: [[["trad","orig",null,null,3]],null,"es",...]
        body = json.dumps([[[trad, q, None, None, 3]], None, 'es'])
    route.fulfill(content_type='application/json', body=body)

# ---------------- servidor estatico ----------------
handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(ADMIN))
server = http.server.HTTPServer(('127.0.0.1', 0), handler)
threading.Thread(target=server.serve_forever, daemon=True).start()
BASE = 'http://127.0.0.1:%d/admin.html' % server.server_address[1]

errores = []
with sync_playwright() as p:
    browser = p.chromium.launch()
    page = browser.new_context().new_page()
    page.route('**//script.google.com/**', mock_api)
    page.route('**//translate.googleapis.com/**', mock_traduccion)
    page.route('**//api.mymemory.translated.net/**', mock_traduccion)
    page.on('pageerror', lambda e: errores.append('pageerror: %s' % e))
    page.on('console', lambda m: errores.append('console.error: %s' % m.text) if m.type == 'error' else None)
    page.goto(BASE)
    page.wait_for_timeout(600)
    page.fill('#loginUser', 'Adis')
    page.fill('#loginPass', 'x')
    page.click('#loginView button[type="submit"], #loginView .btn-solid')
    page.wait_for_selector('#appView:not(.hidden)', timeout=10000)
    page.wait_for_timeout(1200)

    page.evaluate('''() => showTab('proposal')''')
    page.wait_for_timeout(600)
    page.evaluate('''() => document.querySelectorAll('#tab-proposal details.prop-sec').forEach(d => d.open = true)''')
    page.wait_for_timeout(300)

    # ---- A. Toggle + traducción automática ------------------------------------
    reg('A1: toggle existe y arranca en ES',
        page.locator('#pLangEs').count() == 1 and page.locator('#pLangEn').count() == 1
        and 'on' in (page.locator('#pLangEs').get_attribute('class') or '')
        and 'on' not in (page.locator('#pLangEn').get_attribute('class') or ''))
    reg('A2: documento por default en español',
        'PROPUESTA DE REMODELACIÓN' in page.locator('#propPreview').inner_text()
        and 'CONDICIONES COMERCIALES' in page.locator('#propPreview').inner_text())

    # captura 100% en español
    page.fill('#pCliente', 'John Smith')
    page.fill('#pPrecioFinal', '10000')
    page.fill('#pProyecto', 'Cocina moderna')
    page.fill('#pArea', 'Muro principal de sala, 12 m²')
    page.fill('#pDescripcion', 'Instalación de panel decorativo')
    page.fill('#pEspec', 'Acabado mate sin traducir')
    page.wait_for_timeout(400)

    page.click('#pLangEn')
    page.wait_for_timeout(1500)  # llegan las traducciones y re-renderiza
    txt = page.locator('#propPreview').inner_text()
    reg('A3: documento EN traduce títulos y secciones',
        'REMODELING PROPOSAL' in txt and 'QUOTE NO.' in txt and 'PROJECT SCOPE' in txt
        and 'COMMERCIAL TERMS' in txt and 'ADIS WARRANTY' in txt
        and 'PROPUESTA DE REMODELACIÓN' not in txt, txt[:90].replace('\n', ' '))
    reg('A4: datos capturados en ES se traducen solos en el documento',
        'Modern kitchen' in txt and 'Decorative panel installation' in txt
        and 'Cocina moderna' not in txt and 'Instalación de panel decorativo' not in txt)
    reg('A5: la CAPTURA sigue en español (inputs intactos, sin campos EN)',
        page.locator('#pProyecto').input_value() == 'Cocina moderna'
        and page.locator('#pDescripcion').input_value() == 'Instalación de panel decorativo'
        and page.locator('#pDescripcionEn').count() == 0)
    reg('A6: forma de pago default sustituida por versión EN',
        '50% upon installation start' in txt and '50% al iniciar la instalación' not in txt)
    reg('A7: toggle visual queda EN activo',
        'on' in (page.locator('#pLangEn').get_attribute('class') or ''))

    page.click('#pLangEs')
    page.wait_for_timeout(500)
    txt = page.locator('#propPreview').inner_text()
    reg('A8: volver a ES restaura el documento con los textos originales',
        'PROPUESTA DE REMODELACIÓN' in txt and 'Cocina moderna' in txt
        and 'Instalación de panel decorativo' in txt)

    # ---- B. Persistencia y exports ---------------------------------------------
    page.click('#pLangEn')
    page.wait_for_timeout(1200)
    page.click('button:has-text("💾 Guardar cotización")')
    page.wait_for_timeout(1500)
    reg('B1: guardado hace exactamente 1 POST quote', len(posts) == 1, '%d posts' % len(posts))
    datos = (posts[-1] or {}).get('datos') or {}
    tr = datos.get('traducciones') or {}
    reg('B2: POST datos.idioma="EN" y cache de traducciones persistido',
        datos.get('idioma') == 'EN' and (tr.get('proyecto') or {}).get('dst') == 'Modern kitchen'
        and (tr.get('descripcion') or {}).get('src') == 'Instalación de panel decorativo',
        str(datos.get('idioma')))
    reg('B3: notice confirma folio guardado', 'ADIS-2026-900' in page.locator('#notice').inner_text(),
        page.locator('#notice').inner_text()[:80])

    # exports: las traducciones están listas antes de generar
    listo = page.evaluate('''async () => { await aseguraTraducciones_(); return txtDoc_('proyecto'); }''')
    reg('B4: aseguraTraducciones_() resuelve con el proyecto ya en inglés', listo == 'Modern kitchen', listo)

    # cargar del historial (editor primero en ES): restaura EN con cache persistido
    n_llamadas = len(llamadas_traductor)
    page.click('#pLangEs')
    page.wait_for_timeout(200)
    page.evaluate('''() => loadProposalFromQuote(0)''')
    page.wait_for_timeout(800)
    txt = page.locator('#propPreview').inner_text()
    reg('B5: cargar cotización EN restaura toggle EN y documento en inglés',
        'on' in (page.locator('#pLangEn').get_attribute('class') or '')
        and 'REMODELING PROPOSAL' in txt and 'Modern kitchen' in txt)
    reg('B6: el cache persistido evita re-traducir (0 llamadas al traductor)',
        len(llamadas_traductor) == n_llamadas, '%d llamadas' % (len(llamadas_traductor) - n_llamadas))

    # editar el texto origen invalida el cache y re-traduce
    page.fill('#pProyecto', 'Baño principal')
    page.wait_for_timeout(1500)
    txt = page.locator('#propPreview').inner_text()
    reg('B7: editar el texto ES re-traduce automáticamente',
        'EN:Baño principal' in txt and 'Cocina moderna' not in txt)

    # nueva cotización: toggle vuelve a ES
    page.click('button:has-text("🆕 Nueva")')
    page.wait_for_timeout(300)
    page.click('button:has-text("🆕 Nueva")')
    page.wait_for_timeout(400)
    reg('B8: "Nueva" limpia y vuelve el toggle a ES',
        'on' in (page.locator('#pLangEs').get_attribute('class') or '')
        and page.locator('#pCliente').input_value() == ''
        and 'PROPUESTA DE REMODELACIÓN' in page.locator('#propPreview').inner_text())

    reg('Z: sin errores JS en toda la suite', len(errores) == 0, errores[:2])
    browser.close()

total = len(resultados); fallos = [r for r in resultados if not r[1]]
print('\n== RESUMEN COTIZADOR BILINGÜE (traducción automática): %d/%d exitosas ==' % (total - len(fallos), total))
for nombre, ok, det in fallos: print('  FALLA:', nombre, '—', det)
sys.exit(1 if fallos else 0)
