#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Pruebas UI — Datalist de proveedores (2026-11-26).

Abre public/admin.html con Playwright y BACKEND SIMULADO (page.route):
  1. Tras login, #provList se puebla con el directorio (endpoint proveedores)
     y excluye a los inactivos (activo='no')
  2. El campo Proveedor del gasto (gProveedor) tiene list="provList" y sigue
     aceptando texto libre (llega en el payload)
  3. El campo Proveedor del producto (pProv) tambien usa el datalist
  4. pintarProvList() refleja altas del directorio sin recargar
  5. Un valor del directorio viaja intacto en el payload del gasto
Sin escrituras reales.

Uso: python test_datalist_proveedores.py
"""
import json, sys, pathlib, threading, functools, http.server, urllib.parse
from playwright.sync_api import sync_playwright

try:
    sys.stdout.reconfigure(encoding='utf-8')
except Exception:
    pass

ADMIN = pathlib.Path(__file__).resolve().parents[2] / 'public'
resultados = []
def reg(nombre, ok, detalle=''):
    resultados.append((nombre, ok, detalle))
    print(('  PASS ' if ok else '  FAIL ') + nombre + (' — ' + str(detalle)[:160] if detalle else ''))

# ---------------- backend simulado ----------------
S = {
    'productos': [
        {'id': 'P1', 'codigo': 'LAM-015', 'nombre': 'Lambrín Río', 'categoria': 'Lambrin WPC',
         'costo': 99.57, 'precio': 0, 'moneda': 'MXN', 'estado': 'activo', 'unidad': 'pieza',
         'stock_minimo': 0, 'foto': '', 'notas': '', 'proveedor': 'Teknostep'},
    ],
    'almacenes': [{'id': 'A1', 'nombre': 'Nogales', 'activo': 'si'}],
    'stock': {'P1|A1': 14},
    'proveedores': [
        {'id': 'V1', 'nombre': 'Teknostep', 'activo': 'si'},
        {'id': 'V2', 'nombre': 'Home Depot', 'activo': 'si'},
        {'id': 'V3', 'nombre': 'Proveedor Viejo', 'activo': 'no'},
    ],
    'config': {'moneda_base': 'MXN', 'tipo_cambio': '18.5'},
}
capturas = []

def mock_api(route):
    req = route.request
    if req.method == 'POST':
        body = json.loads(req.post_data or '{}')
        capturas.append(body)
        t = body.get('tipo')
        if t == 'login':
            route.fulfill(content_type='application/json', body=json.dumps({'ok': True, 'token': 'mock'}))
        else:
            route.fulfill(content_type='application/json', body=json.dumps({'ok': True, 'folio': 'GAS-2026-9999', 'id': 'mock'}))
        return
    qs = urllib.parse.parse_qs(urllib.parse.urlparse(req.url).query)
    base = (qs.get('action') or [''])[0].split('&')[0]
    if base == 'productos': data = {'ok': True, 'productos': S['productos']}
    elif base == 'almacenes': data = {'ok': True, 'almacenes': S['almacenes']}
    elif base == 'stock':
        det = [{'producto_id': k.split('|')[0], 'almacen_id': k.split('|')[1], 'cantidad': v, 'producto': '', 'almacen': ''}
               for k, v in S['stock'].items() if v]
        data = {'ok': True, 'stock': det}
    elif base == 'proveedores': data = {'ok': True, 'proveedores': S['proveedores']}
    elif base == 'movimientos': data = {'ok': True, 'movimientos': []}
    elif base == 'proyectos': data = {'ok': True, 'proyectos': []}
    elif base == 'config': data = {'ok': True, **S['config']}
    elif base == 'gastos': data = {'ok': True, 'gastos': []}
    elif base == 'clientes': data = {'ok': True, 'clientes': []}
    elif base == 'cxp': data = {'ok': True, 'cxp': [], 'pagos': []}
    else: data = {'ok': True, base: []}
    route.fulfill(content_type='application/json', body=json.dumps(data))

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

    # 1. datalist poblado desde el directorio, sin inactivos
    ops = page.locator('#provList option').all_inner_texts()
    vals = page.evaluate("Array.from(document.querySelectorAll('#provList option')).map(o=>o.value)")
    reg('datalist #provList existe tras login', page.locator('#provList').count() == 1)
    reg('datalist trae Teknostep y Home Depot', 'Teknostep' in vals and 'Home Depot' in vals, str(vals))
    reg('datalist excluye inactivos (Proveedor Viejo)', 'Proveedor Viejo' not in vals, str(vals))

    # 2. campo del gasto con list= y texto libre
    page.evaluate('showTab("expenses")')
    page.wait_for_selector('#gProveedor', timeout=8000)
    reg('gProveedor tiene list="provList"', page.get_attribute('#gProveedor', 'list') == 'provList')
    capturas.clear()
    page.fill('#gMonto', '500')
    page.fill('#gProveedor', 'Ferretería El Tornillo')  # NO esta en el directorio: texto libre
    page.fill('#gDesc', 'Prueba datalist texto libre')
    page.click('#tab-expenses button[type="submit"], #tab-expenses .btn-solid')
    page.wait_for_timeout(800)
    pay = next((c for c in capturas if c.get('tipo') == 'gasto'), {})
    reg('texto libre llega en el payload', pay.get('proveedor') == 'Ferretería El Tornillo', str(pay.get('proveedor')))

    # 3. valor del directorio llega intacto
    capturas.clear()
    page.fill('#gMonto', '300')
    page.fill('#gProveedor', 'Teknostep')
    page.click('#tab-expenses button[type="submit"], #tab-expenses .btn-solid')
    page.wait_for_timeout(800)
    pay = next((c for c in capturas if c.get('tipo') == 'gasto'), {})
    reg('valor del directorio llega en el payload', pay.get('proveedor') == 'Teknostep', str(pay.get('proveedor')))

    # 4. campo proveedor del producto tambien usa el datalist
    page.evaluate('showTab("inventory")')
    page.wait_for_timeout(400)
    page.evaluate("showProductForm('P1')")
    page.wait_for_selector('#pProv', timeout=8000)
    reg('pProv tiene list="provList"', page.get_attribute('#pProv', 'list') == 'provList')
    reg('pProv conserva el valor del producto', page.input_value('#pProv') == 'Teknostep', page.input_value('#pProv'))

    # 5. alta en el directorio se refleja sin recargar (pintarProvList)
    page.evaluate("provCache.push({id:'V9', nombre:'Nuevo Prov SA', activo:'si'}); pintarProvList();")
    vals2 = page.evaluate("Array.from(document.querySelectorAll('#provList option')).map(o=>o.value)")
    reg('alta de proveedor se refleja en el datalist', 'Nuevo Prov SA' in vals2 and len(vals2) == 3, str(vals2))

    reg('sin errores JS', len(errores) == 0, errores[:2])
    browser.close()

total = len(resultados); fallos = [r for r in resultados if not r[1]]
print('\n== RESUMEN DATALIST PROVEEDORES UI: %d/%d exitosas ==' % (total - len(fallos), total))
sys.exit(1 if fallos else 0)
