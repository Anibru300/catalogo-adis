#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Capturas visuales — Cotizador bilingüe ES/EN (2026-12-01).

Abre public/admin.html con backend simulado, llena una cotización de ejemplo
(con gemelos EN) y deja capturas del documento en ambos idiomas + el PDF EN
real en screenshots/pdf_check/ para inspección visual.

Uso: python cap_cotizador_i18n.py
"""
import functools, http.server, json, pathlib, sys, threading, urllib.parse

from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parents[2]
ADMIN = ROOT / 'public'
SALIDA = ROOT / 'screenshots'
(SALIDA / 'pdf_check').mkdir(parents=True, exist_ok=True)

S = {
    'productos': [
        {'id': 'P1', 'codigo': 'LAM-015', 'nombre': 'Lambrín Río', 'categoria': 'Lambrin WPC',
         'costo': 99.57, 'precio': 150, 'moneda': 'MXN', 'estado': 'activo', 'unidad': 'pieza',
         'stock_minimo': 0, 'foto': '', 'notas': ''},
    ],
    'config': {'moneda_base': 'MXN', 'tipo_cambio': '18.5'},
}

def mock_api(route):
    req = route.request
    if req.method == 'POST':
        body = json.loads(req.post_data or '{}')
        if body.get('tipo') == 'login':
            route.fulfill(content_type='application/json', body=json.dumps({'ok': True, 'token': 'mock'}))
        else:
            route.fulfill(content_type='application/json', body=json.dumps({'ok': True}))
        return
    qs = urllib.parse.parse_qs(urllib.parse.urlparse(req.url).query)
    base = (qs.get('action') or [''])[0].split('&')[0]
    if base == 'productos': data = {'ok': True, 'productos': S['productos']}
    elif base == 'quotes': data = {'ok': True, 'quotes': []}
    elif base == 'config': data = {'ok': True, **S['config']}
    else: data = {'ok': True, base: []}
    route.fulfill(content_type='application/json', body=json.dumps(data))

handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(ADMIN))
server = http.server.HTTPServer(('127.0.0.1', 0), handler)
threading.Thread(target=server.serve_forever, daemon=True).start()
BASE = 'http://127.0.0.1:%d/admin.html' % server.server_address[1]

errores = []
with sync_playwright() as p:
    browser = p.chromium.launch()
    page = browser.new_context(accept_downloads=True).new_page()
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
    page.wait_for_timeout(500)
    page.evaluate('''() => document.querySelectorAll('#tab-proposal details.prop-sec').forEach(d => d.open = true)''')

    # datos de ejemplo
    page.fill('#pCliente', 'John Smith')
    page.fill('#pTelefono', '+1 520 555 0123')
    page.fill('#pProyecto', 'Remodelación de cocina')
    page.fill('#pUbicacion', 'Rio Rico, AZ')
    page.fill('#pPrecioFinal', '8500')
    page.check('#pIncluirIva')
    page.fill('#pTiempoEntrega', '7')
    page.fill('#pArea', 'Muro principal de sala, 12 m²')
    page.fill('#pMateriales', 'Placa PVC mármol Carrara, zócalos WPC')
    page.fill('#pDescripcion', 'Instalación de panel decorativo con iluminación LED en muro principal.')
    page.fill('#pEspec', 'Acabado mate, rejuntes invisibles.')
    # (traducción automática: ya no hay campos EN; el traductor gratuito hace el trabajo)
    page.evaluate('''() => { prop.tipos = [TIPOS_PROYECTO[5], TIPOS_PROYECTO[0]]; renderProposal(); }''')
    page.wait_for_timeout(400)

    page.screenshot(path=str(SALIDA / 'cot_i18n_1_es.png'), full_page=False)
    page.click('#pLangEn')
    page.wait_for_timeout(500)
    page.screenshot(path=str(SALIDA / 'cot_i18n_2_en.png'), full_page=False)

    # panel de revision de traduccion
    page.click('#pRevTrad')
    page.wait_for_selector('#revTradOverlay textarea[data-campo]', timeout=5000)
    page.wait_for_timeout(400)
    page.screenshot(path=str(SALIDA / 'cot_i18n_3_revision.png'), full_page=False)
    page.click('button:has-text("Cancelar")')
    page.wait_for_timeout(300)

    # PDF real en EN (jsPDF + html2canvas por CDN)
    try:
        with page.expect_download(timeout=45000) as dl:
            page.click('button:has-text("⬇️ Descargar PDF")')
        ruta = SALIDA / 'pdf_check' / 'cot_i18n_propuesta_en.pdf'
        dl.value.save_as(str(ruta))
        print('PDF EN generado:', ruta, ruta.stat().st_size, 'bytes')
    except Exception as e:
        print('PDF EN: no generado (%s)' % str(e)[:120])

    print('Errores JS:', errores if errores else 'ninguno')
    browser.close()
