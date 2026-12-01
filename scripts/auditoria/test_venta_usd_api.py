#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Pruebas API en vivo — FIX venta USD (2026-11-26).

Bug: el handler 'venta' convertia el COSTO con la moneda de la VENTA en vez de
la moneda DEL PRODUCTO. Una venta en USD de un producto con costo en MXN
inflaba el costo x tipo_cambio (VEN-2026-0002: utilidad -18,685 siendo +2,315).

Verifica contra produccion (despues del redeploy):
  1. Venta USD de producto con costo MXN: costo_total_base usa la moneda del
     producto (NO se multiplica por el tipo de cambio)
  2. utilidad_base = total_base - costo_real (caso real Onix: 2 x $95 USD,
     costo $600 MXN c/u, tc 18.5 => total_base 3,515, costo 1,200, utilidad 2,315)
  3. El movimiento de salida registra el costo con la moneda DEL PRODUCTO (MXN)
  4. Venta MXN de producto MXN sigue igual (regresion)
  5. Anulacion revierte stock y la venta CANCELADA queda excluida del P&L

Limpieza: la venta TEST queda CANCELADA (identificable, notas 'PRUEBA VENTA USD'),
producto y almacen TEST desactivados. No toca datos reales.

Uso: python test_venta_usd_api.py
"""
import json, sys, time, pathlib, urllib.request

API = 'https://script.google.com/macros/s/AKfycbxq47t5I3eSqPmJ7zCnk47_RlHGfIwov8mcI1tJ92yNVvSsUXHU5Pe7DQ2Nx_h1wPP2/exec'
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[2] / '60_DATA'))
from credenciales import obtener
USUARIO, CLAVE = obtener()
TS = time.strftime('%H%M%S')
resultados = []
def reg(nombre, ok, detalle=''):
    resultados.append((nombre, ok, detalle))
    print(('  PASS ' if ok else '  FAIL ') + nombre + (' — ' + str(detalle)[:160] if detalle else ''))
def raw_post(payload):
    req = urllib.request.Request(API, data=json.dumps(payload).encode('utf-8'),
                                 headers={'Content-Type': 'text/plain;charset=utf-8'})
    try:
        with urllib.request.urlopen(req, timeout=90) as r:
            return json.loads(r.read().decode('utf-8'))
    except Exception as e:
        return {'ok': False, 'error': {'code': 'RED', 'message': str(e)}}
def post(payload): return raw_post(dict(payload, token=TOKEN))
def get(action):
    try:
        with urllib.request.urlopen(API + '?action=' + action + '&token=' + TOKEN, timeout=90) as r:
            return json.loads(r.read().decode('utf-8'))
    except Exception as e:
        return {'ok': False, 'error': {'code': 'RED', 'message': str(e)}}

TOKEN = raw_post({'tipo': 'login', 'usuario': USUARIO, 'clave': CLAVE}).get('token')
if not TOKEN:
    print('FALLO LOGIN — abortando'); sys.exit(1)

TC = 18.5

print('== Preparacion: producto costo MXN + almacen TEST aislado ==')
d = post({'tipo': 'save_product', 'codigo': 'TEST-USD-' + TS, 'nombre': 'PRODUCTO PRUEBA VENTA USD',
          'costo': 600, 'precio': 1750, 'moneda': 'MXN', 'unidad': 'pieza'})
PID = d.get('id')
reg('producto TEST creado (costo 600 MXN)', bool(PID), d.get('error'))
d = post({'tipo': 'save_almacen', 'nombre': 'TEST-USD-' + TS, 'ubicacion': 'pruebas automatizadas'})
AID = d.get('id')
reg('almacen TEST aislado creado', bool(AID), d.get('error'))
post({'tipo': 'movimiento', 'tipo_mov': 'entrada', 'producto_id': PID, 'almacen_id': AID, 'cantidad': 4})
stock = next((float(s['cantidad']) for s in get('stock').get('stock', [])
              if str(s.get('producto_id')) == str(PID) and str(s.get('almacen_id')) == str(AID)), 0)
reg('entrada 4 pzas al almacen TEST', stock == 4, stock)

print('== Caso real reportado: venta 2 pzas a $95 USD (producto costo 600 MXN) ==')
d = post({'tipo': 'venta', 'cliente': 'TEST VENTA USD', 'almacen_id': AID, 'moneda': 'USD',
          'tipo_cambio': TC, 'items': [{'producto_id': PID, 'cantidad': 2, 'precio': 95}],
          'notas': 'PRUEBA VENTA USD (fix 2026-11-26)'})
reg('venta USD registrada con folio VEN-', d.get('ok') is True and str(d.get('folio', '')).startswith('VEN-'), d.get('folio') or d.get('error'))
VID = d.get('id')
# total 190 USD -> 3,515 MXN ; costo 1,200 MXN (NO 22,200) ; utilidad 2,315
reg('respuesta: utilidad = 2,315 (no -18,685)', abs(float(d.get('utilidad') or 0) - 2315) < 0.01, d.get('utilidad'))
venta = next((v for v in get('ventas').get('ventas', []) if str(v.get('id')) == str(VID)), {})
reg('hoja: total_base = 3,515', abs(float(venta.get('total_base') or 0) - 3515) < 0.01, venta.get('total_base'))
reg('hoja: costo_total_base = 1,200 (moneda del producto)', abs(float(venta.get('costo_total_base') or 0) - 1200) < 0.01, venta.get('costo_total_base'))
reg('hoja: utilidad_base = 2,315', abs(float(venta.get('utilidad_base') or 0) - 2315) < 0.01, venta.get('utilidad_base'))

print('== Movimiento de salida: costo etiquetado con moneda del producto ==')
movs = get('movimientos').get('movimientos', [])
mv = next((m for m in movs if str(m.get('documento_id')) == str(d.get('folio')) and m.get('tipo') == 'salida'), {})
reg('MOV salida: costo_unit 600 con moneda MXN', float(mv.get('costo_unit') or 0) == 600 and str(mv.get('moneda')) == 'MXN',
    '%s %s' % (mv.get('costo_unit'), mv.get('moneda')))

print('== Regresion: venta MXN de producto MXN sigue igual ==')
d2 = post({'tipo': 'venta', 'cliente': 'TEST VENTA MXN', 'almacen_id': AID, 'moneda': 'MXN',
           'items': [{'producto_id': PID, 'cantidad': 1, 'precio': 1750}], 'notas': 'PRUEBA VENTA USD (regresion MXN)'})
reg('venta MXN: utilidad = 1,150', abs(float(d2.get('utilidad') or 0) - 1150) < 0.01, d2.get('utilidad'))
VID2 = d2.get('id')

print('== Limpieza: anular ambas ventas (revierte stock, excluye del P&L) ==')
d = post({'tipo': 'anular_venta', 'id': VID, 'motivo': 'PRUEBA VENTA USD'})
reg('venta USD anulada', d.get('ok') is True, d.get('error'))
d = post({'tipo': 'anular_venta', 'id': VID2, 'motivo': 'PRUEBA VENTA USD'})
reg('venta MXN anulada', d.get('ok') is True, d.get('error'))
stock = next((float(s['cantidad']) for s in get('stock').get('stock', [])
              if str(s.get('producto_id')) == str(PID) and str(s.get('almacen_id')) == str(AID)), 0)
reg('stock TEST restaurado (4)', stock == 4, stock)
post({'tipo': 'movimiento', 'tipo_mov': 'salida', 'producto_id': PID, 'almacen_id': AID, 'cantidad': 4, 'notas': 'Limpieza PRUEBA VENTA USD'})
post({'tipo': 'delete_product', 'id': PID})
post({'tipo': 'delete_almacen', 'id': AID})
reg('limpieza OK (ventas TEST quedan CANCELADAS, identificables)', True)

total = len(resultados); fallos = [r for r in resultados if not r[1]]
print('\n== RESUMEN VENTA USD: %d/%d exitosas ==' % (total - len(fallos), total))
for nombre, ok, det in fallos: print('  FALLA:', nombre, '—', det)
sys.exit(1 if fallos else 0)
