#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""One-off (2026-11-30): registra los movimientos que el dueno mando por
WhatsApp la noche del 30/11/2026 (despues del reconteo).

Movimientos (todos fecha 2026-11-30, confirmados con el dueno):
  GASTOS USD (metodo Efectivo, tc de Config):
    1. $40  Gasolina y combustible (operativo)   — gasolina del carro del NEGOCIO
    2. $12  Alimentos de trabajo (operativo)     — comida
    3. $20  Materiales para obra (costo_directo) — marcadores para un trabajo
    4. $20  Gastos personales (retiro)           — comida para la casa (personal)
    5. $140 Mantenimiento (operativo)            — espejo del carro del NEGOCIO
  GASTO MXN:
    6. $2,100 Gastos personales (retiro) — manutencion de la hija (leche y panales)
  VENTA (efectivo, PAGADA):
    7. 10 lambrin Brasilia @ $320 + 2 esquineros Brasilia @ $200 = $3,600 MXN
       (reparto confirmado por el dueno; stock Nogales: Brasilia 14->4, esq 5->3)
  COMPRA (efectivo):
    8. 7 lambrin BLANCOS @ $140 = $980 MXN -> producto NUEVO LAM-042
       "Lambrin Blanco" + gasto Compra de mercancia (inventario) + entrada a
       Nogales + pago. Sin factura (compra directa).

Idempotente: aborta si ya existen gastos con la marca "WhatsApp 2026-11-30".

Uso:
  python 60_DATA/registrar_movimientos_2026-11-30.py            # dry-run
  python 60_DATA/registrar_movimientos_2026-11-30.py --aplicar  # escribe
"""
import json
import re
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

try:
    sys.stdout.reconfigure(encoding="utf-8")
except Exception:
    pass

ROOT = Path(__file__).resolve().parents[1]
API_URL = None
for cand in ["00_CORE/shared_js/admin_core.js", "00_CORE/shared_js/admin_core.src.js"]:
    p = ROOT / cand
    if p.exists():
        m = re.search(r"API_URL:\s*'([^']+)'", p.read_text(encoding="utf-8"))
        if m:
            API_URL = m.group(1)
            break
if not API_URL:
    sys.exit("No encontre API_URL")

from credenciales import obtener
USUARIO, CLAVE = obtener()

FECHA = "2026-11-30"
MARCA = "WhatsApp 2026-11-30"
MONEDA_BASE_TC = 18.5  # solo para mostrar equivalentes en el plan

GASTOS = [
    {"monto": 40,  "moneda": "USD", "categoria": "Gasolina y combustible",
     "naturaleza": "operativo", "descripcion": f"Gasolina del carro del negocio — {MARCA}"},
    {"monto": 12,  "moneda": "USD", "categoria": "Alimentos de trabajo",
     "naturaleza": "operativo", "descripcion": f"Comida — {MARCA}"},
    {"monto": 20,  "moneda": "USD", "categoria": "Materiales para obra",
     "naturaleza": "costo_directo", "descripcion": f"Marcadores para un trabajo — {MARCA}"},
    {"monto": 20,  "moneda": "USD", "categoria": "Gastos personales",
     "naturaleza": "retiro", "descripcion": f"Comida para la casa (personal) — {MARCA}"},
    {"monto": 140, "moneda": "USD", "categoria": "Mantenimiento",
     "naturaleza": "operativo", "descripcion": f"Espejo del carro del negocio — {MARCA}"},
    {"monto": 2100, "moneda": "MXN", "categoria": "Gastos personales",
     "naturaleza": "retiro", "descripcion": f"Manutencion de la hija: leche y panales — {MARCA}"},
]

VENTA_ITEMS = [  # (codigo, cantidad, precio_unit)
    ("LAM-005", 10, 320),   # lambrin Brasilia
    ("LAM-041", 2, 200),    # esquinero Brasilia
]
VENTA_TOTAL = 3600

COMPRA_BLANCO = {"codigo": "LAM-042", "nombre": "Lambrín Blanco", "cantidad": 7,
                 "costo_unit": 140.0, "monto": 980}


def post(payload):
    req = urllib.request.Request(
        API_URL, data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "text/plain;charset=utf-8"}, method="POST")
    with urllib.request.urlopen(req, timeout=90) as r:
        return json.loads(r.read().decode("utf-8"))


def get(action, token):
    url = f"{API_URL}?action={action}&token={urllib.parse.quote(token)}"
    with urllib.request.urlopen(url, timeout=90) as r:
        return json.loads(r.read().decode("utf-8"))


def main():
    aplicar = "--aplicar" in sys.argv
    print(f"=== MOVIMIENTOS WHATSAPP {FECHA} — {'APLICAR (produccion)' if aplicar else 'DRY-RUN'} ===\n")

    d = post({"tipo": "login", "usuario": USUARIO, "clave": CLAVE})
    if not d.get("ok"):
        sys.exit(f"Login fallo: {d}")
    tok = d["token"]
    print("✓ login")

    # ---- Datos base ---------------------------------------------------------
    almacenes = {str(a["nombre"]): str(a["id"]) for a in get("almacenes", tok).get("almacenes", [])
                 if str(a.get("activo")) != "no"}
    ALM_NOG = almacenes["Nogales"]
    prods = get("productos", tok).get("productos", [])
    por_codigo = {str(p.get("codigo")).upper(): p for p in prods}

    def stock_de(pid, aid):
        return sum(float(s.get("cantidad") or 0) for s in get("stock", tok).get("stock", [])
                   if str(s.get("producto_id")) == pid and str(s.get("almacen_id")) == aid)

    # ---- Pre-chequeos -------------------------------------------------------
    gastos = get("gastos", tok).get("gastos", [])
    ya = [g for g in gastos if MARCA in str(g.get("descripcion", ""))]
    if ya:
        sys.exit(f"⛔ ABORTA: ya existen gastos con la marca '{MARCA}': "
                 f"{[(g.get('folio'), g.get('descripcion')) for g in ya]}")
    ventas = get("ventas", tok).get("ventas", [])
    yav = [v for v in ventas if MARCA in str(v.get("notas", ""))]
    if yav:
        sys.exit(f"⛔ ABORTA: ya existe venta con la marca '{MARCA}': "
                 f"{[(v.get('folio'), v.get('total')) for v in yav]}")
    print("✓ sin registros previos con la marca (idempotente)")

    p_bras = por_codigo.get("LAM-005")
    p_esq = por_codigo.get("LAM-041")
    if not p_bras or not p_esq:
        sys.exit("⛔ ABORTA: no encuentro LAM-005 / LAM-041")
    st_bras = stock_de(str(p_bras["id"]), ALM_NOG)
    st_esq = stock_de(str(p_esq["id"]), ALM_NOG)
    if st_bras < 10 or st_esq < 2:
        sys.exit(f"⛔ ABORTA: stock insuficiente (Brasilia {st_bras:g}, esquinero {st_esq:g})")
    print(f"✓ stock para la venta: Brasilia {st_bras:g} (salen 10) · esquinero {st_esq:g} (salen 2)")

    if "LAM-042" in por_codigo:
        sys.exit("⛔ ABORTA: LAM-042 ya existe — revisar si la compra ya se registro")

    suma_venta = sum(c * pr for _, c, pr in VENTA_ITEMS)
    assert abs(suma_venta - VENTA_TOTAL) < 1e-9, "el reparto no suma 3600"

    # ---- Plan ---------------------------------------------------------------
    print("\nPLAN:")
    for g in GASTOS:
        base = g["monto"] * (MONEDA_BASE_TC if g["moneda"] == "USD" else 1)
        print(f"  gasto ${g['monto']} {g['moneda']} (~${base:,.0f} MXN) | {g['categoria']} ({g['naturaleza']}) | {g['descripcion'][:50]} + pago Efectivo")
    print(f"  venta: 10 lambrin Brasilia @ $320 + 2 esquineros @ $200 = ${VENTA_TOTAL} MXN efectivo (PAGADA)")
    print(f"  compra: crear LAM-042 'Lambrin Blanco' + gasto ${COMPRA_BLANCO['monto']} (inventario) "
          f"+ entrada 7 pzas a Nogales + pago Efectivo")

    if not aplicar:
        print("\n(dry-run: nada se escribio — corre con --aplicar)")
        return

    ok = True
    folios = []

    # ---- 1) Gastos + pagos ----------------------------------------------------
    print("\n== GASTOS ==")
    for g in GASTOS:
        r = post({"tipo": "gasto", "token": tok, "fecha": FECHA,
                  "categoria": g["categoria"], "descripcion": g["descripcion"],
                  "monto": g["monto"], "moneda": g["moneda"], "naturaleza": g["naturaleza"]})
        if not r.get("ok"):
            ok = False
            print(f"  ✗ gasto {g['descripcion'][:40]}: {r.get('error')}")
            continue
        folio_g, id_g = r.get("folio"), r.get("id")
        folios.append(folio_g)
        rp = post({"tipo": "gasto_pago", "token": tok, "gasto_id": id_g,
                   "monto": g["monto"], "moneda": g["moneda"], "metodo": "Efectivo",
                   "notas": MARCA})
        bien = rp.get("ok")
        ok &= bool(bien)
        print(f"  {'✓' if bien else '✗'} {folio_g} ${g['monto']} {g['moneda']} {g['categoria']} + pago")

    # ---- 2) Venta + cobro ------------------------------------------------------
    print("\n== VENTA ==")
    items = [{"producto_id": str(por_codigo[c]["id"]), "cantidad": cant, "precio": precio}
             for c, cant, precio in VENTA_ITEMS]
    r = post({"tipo": "venta", "token": tok, "fecha": FECHA, "cliente": "Cliente en general",
              "almacen_id": ALM_NOG, "moneda": "MXN", "items": items,
              "notas": f"Venta mostrador efectivo — {MARCA}"})
    if not r.get("ok"):
        ok = False
        print(f"  ✗ venta RECHAZADA: {r.get('error')}")
        folio_v, id_v = None, None
    else:
        folio_v, id_v = r.get("folio"), r.get("id")
        folios.append(folio_v)
        print(f"  ✓ venta {folio_v} total ${r.get('total')} utilidad ${r.get('utilidad')}")
        rc = post({"tipo": "registrar_cobro", "token": tok, "venta_id": id_v,
                   "fecha": FECHA, "monto": VENTA_TOTAL, "moneda": "MXN",
                   "metodo": "Efectivo", "notas": MARCA})
        bien = rc.get("ok") and rc.get("estado_pago") == "PAGADA"
        ok &= bool(bien)
        folios.append(rc.get("folio"))
        print(f"  {'✓' if bien else '✗'} cobro {rc.get('folio')} ${VENTA_TOTAL} → {rc.get('estado_pago')}")

    # ---- 3) Compra lambrin blanco ----------------------------------------------
    print("\n== COMPRA LAMBRIN BLANCO ==")
    r = post({"tipo": "save_product", "token": tok, "codigo": COMPRA_BLANCO["codigo"],
              "nombre": COMPRA_BLANCO["nombre"], "categoria": "Lambrin WPC",
              "subcategoria": "Lambrin Interior", "costo": COMPRA_BLANCO["costo_unit"],
              "precio": 0, "unidad": "pieza", "moneda": "MXN",
              "notas": f"Alta por compra de 7 pzas @ $140 el {FECHA} ({MARCA})"})
    if not r.get("ok"):
        ok = False
        print(f"  ✗ producto LAM-042: {r.get('error')}")
        id_blanco = None
    else:
        id_blanco = r["id"]
        print(f"  ✓ producto LAM-042 Lambrin Blanco (id {id_blanco})")
        r = post({"tipo": "gasto", "token": tok, "fecha": FECHA,
                  "categoria": "Compra de mercancía",
                  "descripcion": f"Compra 7 lambrin blancos @ $140 (compra directa, sin factura) — {MARCA}",
                  "monto": COMPRA_BLANCO["monto"], "moneda": "MXN", "naturaleza": "inventario",
                  "almacen_id": ALM_NOG,
                  "items_inventario": [{"producto_id": id_blanco,
                                        "cantidad": COMPRA_BLANCO["cantidad"],
                                        "costo_unit": COMPRA_BLANCO["costo_unit"]}]})
        if not r.get("ok"):
            ok = False
            print(f"  ✗ gasto compra: {r.get('error')}")
        else:
            folio_c, id_c = r.get("folio"), r.get("id")
            folios.append(folio_c)
            print(f"  ✓ gasto {folio_c} ${COMPRA_BLANCO['monto']} + entrada 7 pzas a Nogales")
            rp = post({"tipo": "gasto_pago", "token": tok, "gasto_id": id_c,
                       "monto": COMPRA_BLANCO["monto"], "moneda": "MXN",
                       "metodo": "Efectivo", "notas": MARCA})
            bien = rp.get("ok")
            ok &= bool(bien)
            print(f"  {'✓' if bien else '✗'} pago {rp.get('folio')}")

    # ---- Verificacion ------------------------------------------------------------
    print("\n== VERIFICACION ==")
    esp = {str(p_bras["id"]): 4, str(p_esq["id"]): 3}
    if id_blanco:
        esp[id_blanco] = 7
    for pid, e in esp.items():
        a = stock_de(pid, ALM_NOG)
        bien = abs(a - e) < 1e-9
        ok &= bien
        nom = next((p.get("nombre") for p in prods if str(p.get("id")) == pid), pid)
        print(f"  {'✓' if bien else '✗'} stock {nom}: {a:g} (esperado {e:g})")

    if folio_v:
        v2 = next((v for v in get("ventas", tok).get("ventas", []) if str(v.get("folio")) == folio_v), {})
        bien = str(v2.get("estado_pago")) == "PAGADA" and abs(float(v2.get("total") or 0) - VENTA_TOTAL) < 0.01
        ok &= bien
        print(f"  {'✓' if bien else '✗'} venta {folio_v}: total={v2.get('total')} estado={v2.get('estado_pago')}")

    g2 = [g for g in get("gastos", tok).get("gastos", []) if MARCA in str(g.get("descripcion", ""))]
    n_esp = len(GASTOS) + 1
    bien = len(g2) == n_esp and all(abs(float(g.get("pagado") or 0) - float(g.get("monto") or 0)) < 0.01 for g in g2)
    ok &= bien
    print(f"  {'✓' if bien else '✗'} gastos con marca: {len(g2)}/{n_esp}, todos pagados al 100%")

    print(f"\nFolios: {', '.join(str(f) for f in folios if f)}")
    print(f"{'✅ MOVIMIENTOS REGISTRADOS Y VERIFICADOS' if ok else '⚠️ REVISAR: algo no cuadra'}")


if __name__ == "__main__":
    main()
