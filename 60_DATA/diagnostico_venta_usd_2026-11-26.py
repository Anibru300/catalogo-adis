#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Diagnostico (SOLO LECTURA) — venta USD con utilidad negativa reportada 2026-11-26.

El dueno vendio 2 hojas a $95 USD c/u (almacen Nogales) y la utilidad salio
en -18,685. Hipotesis: core.gs convierte el COSTO con la moneda de la VENTA
(USD) en vez de la moneda del PRODUCTO (MXN) -> costo inflado x tipo_cambio.

Este script NO escribe nada: login + GET ventas/productos/config/movimientos
y verifica la hipotesis numerica contra cada venta en USD.
"""
import json, re, sys, pathlib, urllib.request, urllib.parse

try:
    sys.stdout.reconfigure(encoding='utf-8')
except Exception:
    pass

ROOT = pathlib.Path(__file__).resolve().parents[1]
src = (ROOT / '00_CORE' / 'shared_js' / 'admin_core.js').read_text(encoding='utf-8')
API_URL = re.search(r"API_URL:\s*'([^']+)'", src).group(1)
from credenciales import obtener
USUARIO, CLAVE = obtener()


def post(payload):
    req = urllib.request.Request(API_URL, data=json.dumps(payload).encode('utf-8'),
                                 headers={'Content-Type': 'text/plain;charset=utf-8'})
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.loads(r.read().decode('utf-8'))


def get(action, token):
    url = API_URL + '?' + urllib.parse.urlencode({'action': action, 'token': token})
    with urllib.request.urlopen(url, timeout=60) as r:
        return json.loads(r.read().decode('utf-8'))


tok = post({'tipo': 'login', 'usuario': USUARIO, 'clave': CLAVE})
assert tok.get('ok'), tok
token = tok['token']

cfg = get('config', token)
tc = float(cfg.get('tipo_cambio') or 18.5)
print(f"Tipo de cambio config: {tc}\n")

prods = {str(p['id']): p for p in get('productos', token).get('productos', [])}
ventas = get('ventas', token).get('ventas', [])
print(f"Ventas totales: {len(ventas)}\n")

print("== Ventas en USD (o con utilidad negativa) ==")
for v in ventas:
    moneda = str(v.get('moneda') or '')
    util = float(v.get('utilidad_base') or 0)
    if moneda == 'USD' or util < 0:
        print(json.dumps({k: v.get(k) for k in
              ['fecha', 'folio', 'cliente', 'almacen', 'items', 'total', 'moneda',
               'tipo_cambio', 'total_base', 'costo_total_base', 'utilidad_base', 'id']},
              ensure_ascii=False))
        # recomputar con la hipotesis del bug: costo del producto en SU moneda
        try:
            items = json.loads(v.get('items_json') or '[]')
        except Exception:
            items = []
        if items:
            costo_real = 0.0
            for it in items:
                p = prods.get(str(it.get('producto_id')), {})
                c = float(p.get('costo') or 0)
                pm = str(p.get('moneda') or 'MXN')
                cb = c * float(it.get('cantidad') or 0) * (tc if pm == 'USD' else 1)
                costo_real += cb
            total_base = float(v.get('total_base') or 0)
            print(f"  -> costo_real_base (moneda del producto): {costo_real:,.2f} | "
                  f"utilidad_real: {total_base - costo_real:,.2f}")
        print()

print("== Ultimos 5 movimientos ==")
movs = get('movimientos', token).get('movimientos', [])
for m in movs[-5:]:
    print(f"  {m.get('fecha')} | {m.get('tipo')} | {m.get('producto')} | {m.get('almacen')} | "
          f"cant={m.get('cantidad')} | {m.get('documento_tipo')} {m.get('documento_id')} | {m.get('id')}")

# duplicados recientes por doble clic (mismo doc_id+producto+tipo en el mismo minuto)
print("\n== Posibles duplicados (mismo documento+producto+tipo) ==")
vistos = {}
for m in movs:
    k = (m.get('documento_id'), m.get('producto_id'), m.get('tipo'))
    vistos.setdefault(k, []).append(m)
for k, lst in vistos.items():
    if len(lst) > 1 and k[0]:
        ids = [x.get('id') for x in lst]
        print(f"  {k[0]} | {k[2]} | x{len(lst)} -> {ids}")
