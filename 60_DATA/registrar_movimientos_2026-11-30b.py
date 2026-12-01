#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""One-off (2026-11-30, segunda tanda): movimientos que faltaron del WhatsApp
del dueno.

  1. COBRO de VEN-2026-0002 (2 Onix, $190 USD, del 26/nov): el dueno confirma
     "190 dls entrada" — ya recibio el dinero (efectivo). La venta queda
     PAGADA y CxC vacia ("no hay nada pendiente de cobro").
     NOTA: las ventas del 26 NO se re-registran: VEN-2026-0001 ya esta
     CANCELADA (no cuenta en nada) y VEN-2026-0002 ES la venta real; las
     ventas son historico protegido (no se borran, regla 5 del sistema).
  2. VENTA DE HOY: 2 Onix @ $95 + 1 Cuarzo @ $80 = $270 USD, efectivo,
     cobrada ("Hoy entrada 270 dls"). Stock Nogales: Onix 7->5, Cuarzo 5->4.
     (Las 4 hojas Onix vendidas en total = 2 del 26 (salieron del stock
     viejo, ya puesto a cero) + 2 de hoy (del lote de la factura).)
  3. Gasto gas $30 USD (Gasolina y combustible, operativo, efectivo).
  4. Gasto desayuno $300 MXN (Alimentos de trabajo, operativo, efectivo).

Idempotente: aborta si VEN-2026-0002 ya tiene cobros o si ya existen los
gastos con la marca "WhatsApp 2026-11-30 (2)".

Uso:
  python 60_DATA/registrar_movimientos_2026-11-30b.py            # dry-run
  python 60_DATA/registrar_movimientos_2026-11-30b.py --aplicar  # escribe
"""
import json
import re
import sys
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

MARCA = "WhatsApp 2026-11-30 (2)"
FOLIO_V2 = "VEN-2026-0002"
COBRO_V2 = {"monto": 190, "moneda": "USD", "fecha": "2026-11-26"}

VENTA_HOY = {"fecha": "2026-11-30", "moneda": "USD", "total": 270,
             "items": [("HJPVC6", 2, 95), ("HJPVC10", 1, 80)]}  # Onix, Cuarzo

GASTOS = [
    {"monto": 30, "moneda": "USD", "categoria": "Gasolina y combustible",
     "naturaleza": "operativo", "fecha": "2026-11-30",
     "descripcion": f"Gasolina del carro del negocio — {MARCA}"},
    {"monto": 300, "moneda": "MXN", "categoria": "Alimentos de trabajo",
     "naturaleza": "operativo", "fecha": "2026-11-30",
     "descripcion": f"Desayuno — {MARCA}"},
]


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
    print(f"=== MOVIMIENTOS WHATSAPP (2a tanda) — {'APLICAR (produccion)' if aplicar else 'DRY-RUN'} ===\n")

    d = post({"tipo": "login", "usuario": USUARIO, "clave": CLAVE})
    if not d.get("ok"):
        sys.exit(f"Login fallo: {d}")
    tok = d["token"]
    print("✓ login")

    almacenes = {str(a["nombre"]): str(a["id"]) for a in get("almacenes", tok).get("almacenes", [])
                 if str(a.get("activo")) != "no"}
    ALM_NOG = almacenes["Nogales"]
    prods = get("productos", tok).get("productos", [])
    por_codigo = {str(p.get("codigo")).upper(): p for p in prods}

    def stock_de(pid, aid):
        return sum(float(s.get("cantidad") or 0) for s in get("stock", tok).get("stock", [])
                   if str(s.get("producto_id")) == pid and str(s.get("almacen_id")) == aid)

    # ---- Pre-chequeos -------------------------------------------------------
    cxc = get("cxc", tok).get("cxc", [])
    x2 = next((c for c in cxc if str(c.get("folio")) == FOLIO_V2), None)
    if not x2:
        sys.exit(f"⛔ ABORTA: {FOLIO_V2} no aparece en CxC (¿ya cobrada?)")
    if abs(float(x2.get("saldo") or 0) - COBRO_V2["monto"]) > 0.01:
        sys.exit(f"⛔ ABORTA: saldo de {FOLIO_V2} = {x2.get('saldo')} (esperado {COBRO_V2['monto']})")
    print(f"✓ {FOLIO_V2}: saldo {x2.get('saldo')} {x2.get('moneda')} por cobrar")

    gastos = get("gastos", tok).get("gastos", [])
    ya = [g for g in gastos if MARCA in str(g.get("descripcion", ""))]
    if ya:
        sys.exit(f"⛔ ABORTA: ya existen gastos con la marca '{MARCA}'")
    ventas = get("ventas", tok).get("ventas", [])
    yav = [v for v in ventas if MARCA in str(v.get("notas", ""))]
    if yav:
        sys.exit(f"⛔ ABORTA: ya existe venta con la marca '{MARCA}'")
    print("✓ sin registros previos de esta tanda")

    p_onix = por_codigo.get("HJPVC6")
    p_cuarzo = por_codigo.get("HJPVC10")
    st_onix = stock_de(str(p_onix["id"]), ALM_NOG)
    st_cuarzo = stock_de(str(p_cuarzo["id"]), ALM_NOG)
    if st_onix < 2 or st_cuarzo < 1:
        sys.exit(f"⛔ ABORTA: stock insuficiente (Onix {st_onix:g}, Cuarzo {st_cuarzo:g})")
    print(f"✓ stock: Onix {st_onix:g} (salen 2) · Cuarzo {st_cuarzo:g} (sale 1)")

    suma = sum(c * p for _, c, p in VENTA_HOY["items"])
    assert abs(suma - VENTA_HOY["total"]) < 1e-9, "el reparto no suma 270"

    print("\nPLAN:")
    print(f"  1) cobro {FOLIO_V2}: $190 USD efectivo (fecha 2026-11-26) → PAGADA, CxC vacia")
    print(f"  2) venta hoy: 2 Onix @ $95 + 1 Cuarzo @ $80 = $270 USD efectivo → PAGADA")
    for g in GASTOS:
        print(f"  3) gasto ${g['monto']} {g['moneda']} | {g['categoria']} ({g['naturaleza']}) + pago Efectivo")

    if not aplicar:
        print("\n(dry-run: nada se escribio — corre con --aplicar)")
        return

    ok = True
    folios = []

    # ---- 1) Cobro de VEN-2026-0002 -------------------------------------------
    print("\n== COBRO VEN-2026-0002 ==")
    r = post({"tipo": "registrar_cobro", "token": tok, "venta_id": x2.get("venta_id"),
              "fecha": COBRO_V2["fecha"], "monto": COBRO_V2["monto"],
              "moneda": COBRO_V2["moneda"], "metodo": "Efectivo",
              "notas": f"Cobro de la venta del 26 (efectivo) — {MARCA}"})
    bien = r.get("ok") and r.get("estado_pago") == "PAGADA"
    ok &= bool(bien)
    folios.append(r.get("folio"))
    print(f"  {'✓' if bien else '✗'} cobro {r.get('folio')} $190 USD → {r.get('estado_pago')}")

    # ---- 2) Venta de hoy + cobro ----------------------------------------------
    print("\n== VENTA HOY (2 Onix + 1 Cuarzo) ==")
    items = [{"producto_id": str(por_codigo[c]["id"]), "cantidad": cant, "precio": precio}
             for c, cant, precio in VENTA_HOY["items"]]
    r = post({"tipo": "venta", "token": tok, "fecha": VENTA_HOY["fecha"],
              "cliente": "Cliente en general", "almacen_id": ALM_NOG,
              "moneda": VENTA_HOY["moneda"], "items": items,
              "notas": f"Venta mostrador efectivo — {MARCA}"})
    if not r.get("ok"):
        ok = False
        print(f"  ✗ venta RECHAZADA: {r.get('error')}")
        folio_v, id_v = None, None
    else:
        folio_v, id_v = r.get("folio"), r.get("id")
        folios.append(folio_v)
        print(f"  ✓ venta {folio_v} total ${r.get('total')} USD utilidad_base ${r.get('utilidad')}")
        rc = post({"tipo": "registrar_cobro", "token": tok, "venta_id": id_v,
                   "fecha": VENTA_HOY["fecha"], "monto": VENTA_HOY["total"],
                   "moneda": "USD", "metodo": "Efectivo", "notas": MARCA})
        bien = rc.get("ok") and rc.get("estado_pago") == "PAGADA"
        ok &= bool(bien)
        folios.append(rc.get("folio"))
        print(f"  {'✓' if bien else '✗'} cobro {rc.get('folio')} $270 USD → {rc.get('estado_pago')}")

    # ---- 3) Gastos -------------------------------------------------------------
    print("\n== GASTOS ==")
    for g in GASTOS:
        r = post({"tipo": "gasto", "token": tok, "fecha": g["fecha"],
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

    # ---- Verificacion ------------------------------------------------------------
    print("\n== VERIFICACION ==")
    cxc2 = get("cxc", tok).get("cxc", [])
    pend = [c for c in cxc2 if float(c.get("saldo") or 0) > 0.01 and str(c.get("estado_pago")) != "CANCELADA"]
    bien = len(pend) == 0
    ok &= bien
    print(f"  {'✓' if bien else '✗'} CxC: {len(pend)} venta(s) con saldo pendiente (esperado 0)")

    for pid, e, nom in [(str(p_onix["id"]), 5, "Onix"), (str(p_cuarzo["id"]), 4, "Cuarzo")]:
        a = stock_de(pid, ALM_NOG)
        bien = abs(a - e) < 1e-9
        ok &= bien
        print(f"  {'✓' if bien else '✗'} stock {nom}: {a:g} (esperado {e:g})")

    v2 = next((v for v in get("ventas", tok).get("ventas", []) if str(v.get("folio")) == FOLIO_V2), {})
    bien = str(v2.get("estado_pago")) == "PAGADA"
    ok &= bien
    print(f"  {'✓' if bien else '✗'} {FOLIO_V2}: {v2.get('estado_pago')}")

    print(f"\nFolios: {', '.join(str(f) for f in folios if f)}")
    print(f"{'✅ TANDA 2 REGISTRADA Y VERIFICADA' if ok else '⚠️ REVISAR: algo no cuadra'}")


if __name__ == "__main__":
    main()
