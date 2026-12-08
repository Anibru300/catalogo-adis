#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Pruebas UI — Cotizador bilingüe ES/EN del documento (2026-12-01).

Abre public/admin.html con Playwright y un BACKEND SIMULADO (page.route) que
replica el endpoint 'quote' (folio ADIS-, re-guardado con folio existente):

  A. Toggle de idioma en el toolbar del Cotizador:
     1. Existe el toggle (#pLangEs/#pLangEn) y arranca en ES activo
     2. Documento ES por default (titulos en español)
     3. Al pasar a EN, el documento cambia a ingles (titulos, secciones, IVA->VAT)
     4. Gemelo EN: descripcion_en se usa en EN; descripcion ES no aparece
     5. Sin gemelo EN: el texto libre sale tal cual se escribio (español)
     6. Forma de pago default se sustituye por la version EN en documento EN
     7. Toggle de regreso a ES restaura el documento en español
  B. Persistencia:
     8. Guardar con idioma EN: POST datos.idioma === 'EN' y trae los *_en
     9. Cargar del historial una cotización EN restaura el toggle EN y el
        documento en ingles (editable sin pasos extra)
    10. 'Nueva' limpia y vuelve el toggle a ES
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

# ---------------- backend simulado ----------------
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

    # ---- A. Toggle de idioma -------------------------------------------------
    reg('A1: toggle de idioma existe y arranca en ES',
        page.locator('#pLangEs').count() == 1 and page.locator('#pLangEn').count() == 1
        and 'on' in (page.locator('#pLangEs').get_attribute('class') or '')
        and 'on' not in (page.locator('#pLangEn').get_attribute('class') or ''))
    reg('A2: documento por default en español',
        'PROPUESTA DE REMODELACIÓN' in page.locator('#propPreview').inner_text()
        and 'CONDICIONES COMERCIALES' in page.locator('#propPreview').inner_text())

    # captura bilingüe
    page.fill('#pCliente', 'John Smith')
    page.fill('#pPrecioFinal', '10000')
    page.fill('#pDescripcion', 'Texto español de prueba')
    page.fill('#pDescripcionEn', 'English test description')
    page.fill('#pEspec', 'Notas tecnicas en español sin gemelo')
    page.wait_for_timeout(400)

    page.click('#pLangEn')
    page.wait_for_timeout(400)
    txt = page.locator('#propPreview').inner_text()
    reg('A3: documento EN traduce titulos y secciones',
        'REMODELING PROPOSAL' in txt and 'QUOTE NO.' in txt and 'PROJECT SCOPE' in txt
        and 'COMMERCIAL TERMS' in txt and 'ADIS WARRANTY' in txt
        and 'PROPUESTA DE REMODELACIÓN' not in txt, txt[:90].replace('\n', ' '))
    reg('A4: gemelo EN se usa en el documento EN',
        'English test description' in txt and 'Texto español de prueba' not in txt)
    reg('A5: texto libre SIN gemelo sale tal cual (español)',
        'Notas tecnicas en español sin gemelo' in txt)
    reg('A6: forma de pago default se sustituye por version EN',
        '50% upon installation start' in txt and '50% al iniciar la instalación' not in txt)
    reg('A7: toggle visual queda EN activo',
        'on' in (page.locator('#pLangEn').get_attribute('class') or ''))

    page.click('#pLangEs')
    page.wait_for_timeout(400)
    txt = page.locator('#propPreview').inner_text()
    reg('A8: volver a ES restaura el documento en español',
        'PROPUESTA DE REMODELACIÓN' in txt and 'CONDICIONES COMERCIALES' in txt
        and 'Texto español de prueba' in txt)

    # ---- B. Persistencia por cotización --------------------------------------
    page.click('#pLangEn')
    page.wait_for_timeout(200)
    page.click('button:has-text("💾 Guardar cotización")')
    page.wait_for_timeout(1200)
    reg('B1: guardado hace exactamente 1 POST quote', len(posts) == 1, '%d posts' % len(posts))
    datos = (posts[-1] or {}).get('datos') or {}
    reg('B2: POST datos.idioma === "EN" y trae gemelos _en',
        datos.get('idioma') == 'EN' and datos.get('descripcion_en') == 'English test description'
        and 'especificaciones_en' in datos, str(datos.get('idioma')))
    reg('B3: notice confirma folio guardado', 'ADIS-2026-900' in page.locator('#notice').inner_text(),
        page.locator('#notice').inner_text()[:80])

    # cambiar el editor a ES y cargar la cotización EN del historial
    page.click('#pLangEs')
    page.wait_for_timeout(200)
    page.evaluate('''() => loadProposalFromQuote(0)''')
    page.wait_for_timeout(600)
    txt = page.locator('#propPreview').inner_text()
    reg('B4: cargar cotización EN restaura toggle EN y documento en inglés',
        'on' in (page.locator('#pLangEn').get_attribute('class') or '')
        and 'REMODELING PROPOSAL' in txt and 'English test description' in txt)
    reg('B5: campos EN del formulario se rellenan al cargar',
        page.locator('#pDescripcionEn').input_value() == 'English test description')

    # nueva cotización: toggle vuelve a ES (confirma() = doble clic en <5s)
    page.click('button:has-text("🆕 Nueva")')
    page.wait_for_timeout(300)
    page.click('button:has-text("🆕 Nueva")')
    page.wait_for_timeout(400)
    reg('B6: "Nueva" limpia y vuelve el toggle a ES',
        'on' in (page.locator('#pLangEs').get_attribute('class') or '')
        and page.locator('#pCliente').input_value() == ''
        and 'PROPUESTA DE REMODELACIÓN' in page.locator('#propPreview').inner_text())

    reg('Z: sin errores JS en toda la suite', len(errores) == 0, errores[:2])
    browser.close()

total = len(resultados); fallos = [r for r in resultados if not r[1]]
print('\n== RESUMEN COTIZADOR BILINGÜE: %d/%d exitosas ==' % (total - len(fallos), total))
for nombre, ok, det in fallos: print('  FALLA:', nombre, '—', det)
sys.exit(1 if fallos else 0)
