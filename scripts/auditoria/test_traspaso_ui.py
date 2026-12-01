#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Pruebas UI — Inventario: traspaso integrado + filtros de existencia (2026-11-30).

Abre public/admin.html con Playwright y un BACKEND SIMULADO (page.route) que
replica el endpoint 'traspaso' (todo-o-nada, folio TRA-, par salida+entrada):

  A. Filtros nuevos de la tabla de inventario:
     1. Filtro "Solo con existencia" / "Sin existencia" (total o por almacen)
     2. La tabla YA NO tiene columna de miniatura (td.inv-thumb)
  B. Traspaso INTEGRADO en "Movimiento de material" (tipo = traspaso):
     3. El boton independiente "⇄ Traspaso" ya NO existe en el toolbar
     4. Tipo traspaso: almacen pasa a ser ORIGEN + aparece DESTINO (auto-distinto)
     5. Buscador solo muestra productos con existencia en el ORIGEN
     6. Validaciones cliente: cantidad > disponible bloquea sin POST
     7. Traspaso de 2 productos: UN solo POST con payload correcto + notice folio
     8. Historial: doc_tipo TRASPASO se muestra como "🔀 TRA-..."
     9. Traslado rapido por chip (.wh-chip) sigue usando el endpoint (1 POST)
    10. Cambiar origen reubica el destino (nunca iguales)
Sin escrituras reales: todo interceptado.

Uso: python test_traspaso_ui.py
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
         'costo': 99.57, 'precio': 0, 'moneda': 'MXN', 'estado': 'activo', 'unidad': 'pieza', 'stock_minimo': 0, 'foto': '', 'notas': ''},
        {'id': 'P2', 'codigo': 'LAM-005', 'nombre': 'Lambrín Brasilia', 'categoria': 'Lambrin WPC',
         'costo': 99.57, 'precio': 0, 'moneda': 'MXN', 'estado': 'activo', 'unidad': 'pieza', 'stock_minimo': 0, 'foto': '', 'notas': ''},
        {'id': 'P3', 'codigo': 'VIG-001', 'nombre': 'Viga PVC Nogal', 'categoria': 'Vigas',
         'costo': 120, 'precio': 220, 'moneda': 'MXN', 'estado': 'activo', 'unidad': 'pieza', 'stock_minimo': 0, 'foto': '', 'notas': ''},
    ],
    'almacenes': [{'id': 'A1', 'nombre': 'Nogales', 'activo': 'si'}, {'id': 'A2', 'nombre': 'Decosonora', 'activo': 'si'}],
    'stock': {'P1|A1': 14, 'P2|A1': 14, 'P1|A2': 2},
    'movs': [], 'folio_mov': 1, 'folio_tra': 1,
    'config': {'moneda_base': 'MXN', 'tipo_cambio': '18.5'},
}
capturas = []

def aplicar_traspaso(body):
    """Replica la logica del endpoint 'traspaso': valida todo, luego mueve."""
    ori, dest = str(body.get('almacen_origen_id')), str(body.get('almacen_destino_id'))
    ids = [str(a['id']) for a in S['almacenes']]
    if ori not in ids or dest not in ids:
        return {'ok': False, 'error': {'code': 'NO_ENCONTRADO', 'message': 'almacen'}}
    if ori == dest:
        return {'ok': False, 'error': {'code': 'VALIDACION', 'message': 'origen=destino'}}
    items = body.get('items') or []
    if not items:
        return {'ok': False, 'error': {'code': 'VALIDACION', 'message': 'sin items'}}
    for it in items:  # todo-o-nada: pre-valida
        cant = float(it.get('cantidad') or 0)
        if S['stock'].get(str(it.get('producto_id')) + '|' + ori, 0) - cant < 0:
            return {'ok': False, 'error': {'code': 'STOCK_INSUFICIENTE', 'message': 'sin stock'}}
    folio = 'TRA-2026-%04d' % S['folio_tra']; S['folio_tra'] += 1
    nom = {a['id']: a['nombre'] for a in S['almacenes']}
    stock_nuevo = {}
    for it in items:
        pid, cant = str(it.get('producto_id')), float(it.get('cantidad'))
        prod = next(p for p in S['productos'] if str(p['id']) == pid)
        for tipo, aid in (('salida', ori), ('entrada', dest)):
            k = pid + '|' + aid
            ant = S['stock'].get(k, 0)
            post = ant - cant if tipo == 'salida' else ant + cant
            S['stock'][k] = post
            if tipo == 'entrada': stock_nuevo[pid] = post
            S['movs'].append({'fecha': (body.get('fecha') or HOY) + ' 14:00', 'tipo': tipo,
                              'producto_id': pid, 'producto': prod['nombre'], 'almacen_id': aid,
                              'almacen': nom[aid], 'cantidad': cant, 'costo_unit': prod['costo'],
                              'moneda': 'MXN', 'referencia': 'Traspaso: %s → %s' % (nom[ori], nom[dest]),
                              'proveedor': '', 'notas': body.get('notas') or 'Traspaso entre almacenes',
                              'id': 'MOV-2026-%05d' % S['folio_mov'], 'usuario': 'Adis',
                              'existencia_anterior': ant, 'existencia_posterior': post,
                              'documento_tipo': 'TRASPASO', 'documento_id': folio, 'lote': ''})
            S['folio_mov'] += 1
    return {'ok': True, 'folio': folio, 'stock_nuevo': stock_nuevo, 'alertas': []}

def mock_api(route):
    req = route.request
    if req.method == 'POST':
        body = json.loads(req.post_data or '{}')
        t = body.get('tipo')
        if t == 'login':
            route.fulfill(content_type='application/json', body=json.dumps({'ok': True, 'token': 'mock'}))
        elif t == 'traspaso':
            capturas.append(body)
            route.fulfill(content_type='application/json', body=json.dumps(aplicar_traspaso(body)))
        else:
            capturas.append(body)
            route.fulfill(content_type='application/json', body=json.dumps({'ok': True}))
        return
    qs = urllib.parse.parse_qs(urllib.parse.urlparse(req.url).query)
    base = (qs.get('action') or [''])[0].split('&')[0]
    if base == 'productos': data = {'ok': True, 'productos': S['productos']}
    elif base == 'almacenes': data = {'ok': True, 'almacenes': S['almacenes']}
    elif base == 'stock':
        det = [{'producto_id': k.split('|')[0], 'almacen_id': k.split('|')[1], 'cantidad': v, 'producto': '', 'almacen': ''}
               for k, v in S['stock'].items() if v]
        data = {'ok': True, 'stock': det}
    elif base == 'movimientos': data = {'ok': True, 'movimientos': S['movs']}
    elif base == 'proveedores': data = {'ok': True, 'proveedores': []}
    elif base == 'proyectos': data = {'ok': True, 'proyectos': []}
    elif base == 'config': data = {'ok': True, **S['config']}
    elif base == 'ventas': data = {'ok': True, 'ventas': []}
    elif base == 'gastos': data = {'ok': True, 'gastos': []}
    elif base == 'clientes': data = {'ok': True, 'clientes': []}
    elif base == 'reviews_admin': data = {'ok': True, 'reviews': []}
    elif base == 'cxp': data = {'ok': True, 'cxp': [], 'pagos': []}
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

    page.evaluate('''() => showTab('inventory')''')
    page.wait_for_timeout(600)

    # ---- A. Filtros nuevos de inventario ------------------------------------
    reg('A1: filtro de existencia existe (#invFExist)', page.locator('#invFExist').count() == 1)
    reg('A2: tabla SIN columna de miniatura', page.locator('#invTable td.inv-thumb').count() == 0
        and page.locator('.inv-table-wrap th').first.inner_text().lower() == 'código')  # th se renderiza en mayusculas (CSS)
    filas_todas = page.locator('#invTable tr').count()
    page.select_option('#invFExist', 'con')
    page.wait_for_timeout(300)
    txt = page.locator('#invTable').inner_text()
    reg('A3: "Solo con existencia" oculta el producto sin stock (total)',
        'Viga PVC Nogal' not in txt and 'Lambrín Río' in txt, '%d filas' % page.locator('#invTable tr').count())
    page.select_option('#invFExist', 'sin')
    page.wait_for_timeout(300)
    txt = page.locator('#invTable').inner_text()
    reg('A4: "Sin existencia" muestra solo el producto sin stock',
        'Viga PVC Nogal' in txt and 'Lambrín Río' not in txt)
    page.select_option('#invAlmacen', 'A2')  # Decosonora: solo P1 tiene 2
    page.select_option('#invFExist', 'con')
    page.wait_for_timeout(300)
    txt = page.locator('#invTable').inner_text()
    reg('A5: filtro por almacen: con existencia en Decosonora = solo Río',
        'Lambrín Río' in txt and 'Lambrín Brasilia' not in txt)
    page.select_option('#invAlmacen', '')
    page.select_option('#invFExist', '')
    page.wait_for_timeout(300)
    reg('A6: sin filtros vuelven todos los productos', page.locator('#invTable tr').count() == filas_todas)

    # ---- B. Traspaso integrado en Movimiento de material ---------------------
    reg('B1: el boton "⇄ Traspaso" ya NO existe en el toolbar',
        page.locator('button:has-text("⇄ Traspaso")').count() == 0)
    page.evaluate('''() => { const g = document.querySelector('.tab[data-tab="inventory"]').closest('details.mgroup'); if (g) g.open = true; }''')
    page.click('.tab:has-text("Movimiento de material")')
    page.wait_for_selector('#mTipoMov', timeout=5000)
    opciones = page.locator('#mTipoMov option').all_inner_texts()
    reg('B2: el tipo de movimiento incluye "Traspaso"', any('Traspaso' in o for o in opciones), str(opciones)[:120])
    page.select_option('#mTipoMov', 'traspaso')
    page.wait_for_timeout(300)
    reg('B3: almacen pasa a ser ORIGEN + aparece DESTINO',
        'origen' in page.locator('#mAlmacenLbl').inner_text().lower() and page.locator('#mDestino').count() == 1)
    reg('B4: fecha default hoy con max=hoy', page.locator('#mFecha').get_attribute('value') == HOY
        and page.locator('#mFecha').get_attribute('max') == HOY)
    reg('B5: destino auto-distinto del origen', page.locator('#mAlmacen').input_value() != page.locator('#mDestino').input_value())

    # buscador solo muestra productos con stock en origen
    page.fill('#mSearch', 'viga')
    page.wait_for_timeout(300)
    reg('B6: buscador: producto SIN stock en origen no aparece', 'Sin existencia' in page.locator('#mSearchResults').inner_text())
    page.fill('#mSearch', 'lambrín')
    page.wait_for_selector('#mSearchResults .sr-item[onclick]', timeout=5000)
    reg('B7: buscador: muestra existencia en origen', 'en origen: 14' in page.locator('#mSearchResults').inner_text())

    # agregar 2 productos y capturar cantidades
    page.click('#mSearchResults .sr-item[onclick] >> nth=0')
    page.fill('#mSearch', 'brasilia')
    page.wait_for_selector('#mSearchResults .sr-item[onclick]', timeout=5000)
    page.click('#mSearchResults .sr-item[onclick] >> nth=0')
    page.wait_for_timeout(200)
    cants = page.locator('#mItems .item-row input[type=number]')
    reg('B8: 2 productos agregados', cants.count() == 2, '%d filas' % cants.count())
    cants.nth(0).fill('4'); cants.nth(0).press('Tab')
    cants.nth(1).fill('2'); cants.nth(1).press('Tab')
    page.wait_for_timeout(200)
    reg('B9: total de piezas calculado', 'Piezas: 6' in page.locator('#mTotalTxt').inner_text())

    # validacion cliente: cantidad > disponible
    cants.nth(0).fill('99'); cants.nth(0).press('Tab')
    page.wait_for_timeout(200)
    disp_val = page.locator('#mItems .item-row').nth(1).locator('input').nth(2).input_value()  # nth(0)=fila encabezado
    reg('B10: avisa "insuficiente" si cantidad > disponible', 'insuficiente' in disp_val, disp_val)
    page.click('button:has-text("Aplicar traspaso")')
    page.wait_for_timeout(300)
    reg('B11: guardar bloqueado con notice (sin POST)', len(capturas) == 0 and 'suficiente' in page.locator('#notice').inner_text(),
        page.locator('#notice').inner_text()[:80])
    page.locator('#mItems .item-row input[type=number]').nth(0).fill('4')
    page.locator('#mItems .item-row input[type=number]').nth(0).press('Tab')
    page.wait_for_timeout(200)

    # traspaso correcto: UN solo POST con payload correcto
    page.fill('#mNotas', 'Prueba UI traspaso')
    page.click('button:has-text("Aplicar traspaso")')
    page.wait_for_timeout(1200)
    reg('B12: exactamente 1 POST al backend', len(capturas) == 1, '%d posts' % len(capturas))
    pay = capturas[-1] if capturas else {}
    reg('B13: payload: tipo traspaso + almacenes + fecha + notas',
        pay.get('tipo') == 'traspaso' and pay.get('almacen_origen_id') == 'A1' and pay.get('almacen_destino_id') == 'A2'
        and pay.get('fecha') == HOY and pay.get('notas') == 'Prueba UI traspaso', str(pay)[:140])
    reg('B14: payload: 2 items sin costo (el backend lo toma del producto)',
        len(pay.get('items') or []) == 2 and all('costo_unit' not in i for i in pay['items'])
        and [i.get('cantidad') for i in pay['items']] == [4.0, 2.0], str(pay.get('items'))[:120])
    reg('B15: notice con folio TRA- y ruta', 'TRA-2026-0001' in page.locator('#notice').inner_text()
        and 'Nogales → Decosonora' in page.locator('#notice').inner_text(), page.locator('#notice').inner_text()[:100])

    # historial: doc TRASPASO con emoji
    page.wait_for_timeout(600)
    movtxt = page.locator('#movTable').inner_text()
    reg('B16: historial muestra "🔀 TRA-2026-0001" (4 filas del traspaso)', '🔀 TRA-2026-0001' in movtxt and movtxt.count('TRA-2026-0001') >= 4)

    # traslado rapido por chip usa el endpoint traspaso
    capturas.clear()
    page.wait_for_selector('#invTable .wh-chip', timeout=5000)
    page.locator('#invTable .wh-chip').first.click()
    page.wait_for_selector('#tCant', timeout=5000)
    page.fill('#tCant', '3')
    page.click('button:has-text("Aplicar traslado")')
    page.wait_for_timeout(1200)
    reg('B17: chip: 1 solo POST', len(capturas) == 1, '%d posts' % len(capturas))
    pay = capturas[-1] if capturas else {}
    reg('B18: chip: payload tipo traspaso 1 item', pay.get('tipo') == 'traspaso' and len(pay.get('items') or []) == 1
        and pay['items'][0].get('cantidad') == 3.0, str(pay)[:120])
    reg('B19: chip: notice con folio TRA-', 'TRA-2026-0002' in page.locator('#notice').inner_text(), page.locator('#notice').inner_text()[:100])

    # origen = destino: cambiar origen reubica destino
    page.evaluate('''() => { const g = document.querySelector('.tab[data-tab="inventory"]').closest('details.mgroup'); if (g) g.open = true; }''')
    page.click('.tab:has-text("Movimiento de material")')
    page.wait_for_selector('#mTipoMov', timeout=5000)
    page.select_option('#mTipoMov', 'traspaso')
    page.wait_for_timeout(200)
    page.select_option('#mAlmacen', 'A2')  # destino estaba en A2: debe reubicarse
    page.wait_for_timeout(200)
    reg('B20: cambiar origen reubica destino (nunca iguales)', page.locator('#mDestino').input_value() != 'A2')

    reg('Z: sin errores JS en toda la suite', len(errores) == 0, errores[:2])
    browser.close()

total = len(resultados); fallos = [r for r in resultados if not r[1]]
print('\n== RESUMEN TRASPASO+FILTROS UI: %d/%d exitosas ==' % (total - len(fallos), total))
for nombre, ok, det in fallos: print('  FALLA:', nombre, '—', det)
sys.exit(1 if fallos else 0)
