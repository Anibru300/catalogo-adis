#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Diagnostico complementario (SOLO LECTURA): lotes de hoy, stock Onix/Cuarzo, estado_pago de ventas."""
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
token = tok['token']

movs = get('movimientos', token).get('movimientos', [])
print("== Movimientos de hoy 2026-11-26 ==")
for m in movs:
    if str(m.get('fecha', '')).startswith('2026-11-26'):
        print(f"  {m.get('fecha')} | {m.get('tipo'):7} | {m.get('producto'):12} | {m.get('almacen'):10} | "
              f"cant={m.get('cantidad')} | ant={m.get('existencia_anterior')} post={m.get('existencia_posterior')} | "
              f"{m.get('documento_tipo')} {m.get('documento_id')} | {m.get('id')}")

prods = get('productos', token).get('productos', [])
stock = get('stock', token).get('stock', [])
alm = {a['id']: a['nombre'] for a in get('almacenes', token).get('almacenes', [])}
print("\n== Stock actual Onix / Cuarzo ==")
for p in prods:
    if str(p.get('nombre', '')).lower() in ('onix', 'cuarzo'):
        for s in stock:
            if str(s.get('producto_id')) == str(p['id']) and float(s.get('cantidad') or 0) != 0:
                print(f"  {p['nombre']} ({p['id']}) | {alm.get(s['almacen_id'], s['almacen_id'])}: {s['cantidad']} | costo={p.get('costo')} {p.get('moneda')}")

print("\n== Ventas: estado_pago ==")
for v in get('ventas', token).get('ventas', []):
    print(f"  {v.get('folio')} | {v.get('total')} {v.get('moneda')} | estado_pago={v.get('estado_pago')} | id={v.get('id')}")
