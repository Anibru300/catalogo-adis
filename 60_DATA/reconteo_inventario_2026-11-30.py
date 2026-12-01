#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""One-off (2026-11-30): RECONTEO FISICO — inventario desde cero con las
facturas Teknostep 28024798 + 28024799 como unicas existencias.

Decisiones del dueno (2026-11-30):
  - TODAS las existencias de TODOS los almacenes quedan en CERO, salvo lo
    de las dos facturas.
  - Factura 28024798 (46 placas marmol digital, $20,757.04): se registra
    como gasto "Compra de mercancia" (naturaleza inventario) con pago
    tarjeta de debito, y sus entradas van TODAS al almacen Nogales.
    Onix se queda con 7 (las 2 vendidas el 26 NO se descuentan: el dueno
    confirma existencias tal cual la factura).
  - Factura 28024799 (lambrin): ya registrada (GAS-2026-0060) y su stock
    en Nogales coincide EXACTO con la factura (Rio 14, Brasilia 14,
    angulos 5+5) -> se EXCLUYE de la puesta a cero para no duplicar su
    kardex; el estado final es identico al pedido.

Como se hace la puesta a cero: el endpoint 'movimiento' no acepta
cantidad<=0 (validacion planItem), asi que cada renglon con existencia
recibe una SALIDA por el total (doc AJUSTE, referencia RECONTEO-2026-11-30)
-> existencia 0 con rastro completo en el kardex.

Costo placas marmol: $389 + IVA 16% = $451.24 c/u (RESICO: IVA no
acreditable = costo real, mismo criterio que F-28024799).
46 x $451.24 = $20,757.04 EXACTO = total de la factura.

Uso:
  python 60_DATA/reconteo_inventario_2026-11-30.py            # dry-run
  python 60_DATA/reconteo_inventario_2026-11-30.py --aplicar  # escribe en produccion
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
FACTURA = "28024798"
MONTO_TOTAL = 20757.04
COSTO_MARMOL = 451.24          # 389 + IVA, por placa
REF_RECONTEO = "RECONTEO-2026-11-30"
NOTA_CERO = ("Reconteo fisico 2026-11-30: puesta a cero. Existencias oficiales = "
             "facturas Teknostep 28024798 y 28024799 unicamente.")

# Factura 28024798 -> productos del ERP (ids verificados en vivo 2026-11-30)
MARMOL = [
    ("HJPVC10",  "24635921", "Cuarzo",          5),
    ("HJPVC4",   "86081f45", "ARENA",           5),
    ("HJPVC17",  "c8fdf45e", "Perla",           6),
    ("HJPVC-121","e0649e25", "Jaspe",           3),
    ("HJPVC1",   "aa8a8958", "AGATA",           2),
    ("HJPVC8",   "c8af8923", "Topacio",         7),
    ("HJPVC9",   "615b791d", "ZAFIRO",          3),
    ("HJPVC5",   "0b83d902", "Carrara Oscuro",  3),
    ("HJPVC6",   "91550c11", "Onix",            7),  # dueno: 7 tal cual factura
    ("HJPVC11",  "f80f4636", "Grafito",         3),
    ("HJPVC7",   "dc51a1f4", "OBSIDIANA",       2),
]
# Factura 28024799 (ya registrada GAS-2026-0060): se respeta su stock en Nogales
LAMBRIN_NOGALES = {"LAM-015": 14, "LAM-005": 14, "LAM-040": 5, "LAM-041": 5}

DESCRIPCION = ("Compra de material Teknostep — Factura 28024798: 46 placas tipo marmol "
               "digital 1220x2440x3mm (Cuarzo 5, Arena 5, Perla 6, Jaspe 3, Agata 2, "
               "Topacio 7, Zafiro 3, Carrara Oscuro 3, Onix 7, Grafito 3, Obsidiana 2). "
               "OV 28033440, PUE tarjeta de debito. Registrada en reconteo 2026-11-30.")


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
    print(f"=== RECONTEO INVENTARIO {FECHA} — {'APLICAR (produccion)' if aplicar else 'DRY-RUN'} ===\n")

    d = post({"tipo": "login", "usuario": USUARIO, "clave": CLAVE})
    if not d.get("ok"):
        sys.exit(f"Login fallo: {d}")
    tok = d["token"]
    print("✓ login")

    # ---- Datos base ---------------------------------------------------------
    almacenes = {str(a["nombre"]): str(a["id"]) for a in get("almacenes", tok).get("almacenes", [])
                 if str(a.get("activo")) != "no"}
    if "Nogales" not in almacenes:
        sys.exit("⛔ ABORTA: no encontre el almacen Nogales")
    ALM_NOG = almacenes["Nogales"]
    nom_alm = {v: k for k, v in almacenes.items()}

    prods = get("productos", tok).get("productos", [])
    por_codigo = {str(p.get("codigo")).upper(): p for p in prods}
    por_id = {str(p.get("id")): p for p in prods}

    stock = get("stock", tok).get("stock", [])
    filas = []  # (producto_id, almacen_id, cantidad)
    for s in stock:
        c = float(s.get("cantidad") or 0)
        if c > 0:
            filas.append((str(s.get("producto_id")), str(s.get("almacen_id")), c))

    # Respaldo SIEMPRE (dry-run y aplicar)
    respaldo = ROOT / "60_DATA" / "respaldo_reconteo_2026-11-30.json"
    respaldo.write_text(json.dumps({
        "fecha": FECHA, "stock_previo": [
            {"producto_id": pid, "producto": por_id.get(pid, {}).get("nombre"),
             "codigo": por_id.get(pid, {}).get("codigo"),
             "almacen": nom_alm.get(aid, aid), "cantidad": c} for pid, aid, c in filas],
        "costos_previos": {str(p.get("codigo")): p.get("costo") for p in prods},
    }, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"✓ respaldo guardado: {respaldo.name} ({len(filas)} renglones con existencia)")

    # ---- Pre-chequeos -------------------------------------------------------
    gastos = get("gastos", tok).get("gastos", [])
    ya = [g for g in gastos if FACTURA in str(g.get("descripcion", ""))]
    if ya:
        sys.exit(f"⛔ ABORTA: ya existe gasto con la factura {FACTURA}: "
                 f"{[(g.get('folio'), g.get('monto'), g.get('estado')) for g in ya]}")

    for cod, pid, nombre, _ in MARMOL:
        p = por_codigo.get(cod.upper())
        if not p or str(p.get("id")) != pid:
            sys.exit(f"⛔ ABORTA: producto {cod} ({nombre}) no coincide (id esperado {pid}, "
                     f"encontrado {p and p.get('id')})")
    print("✓ los 11 productos marmol verificados (codigo + id)")

    ids_lambrin = {}
    for cod, esperada in LAMBRIN_NOGALES.items():
        p = por_codigo.get(cod.upper())
        if not p:
            sys.exit(f"⛔ ABORTA: no encontre {cod}")
        ids_lambrin[cod] = str(p["id"])
        actual = sum(c for pid, aid, c in filas if pid == str(p["id"]) and aid == ALM_NOG)
        if abs(actual - esperada) > 1e-9:
            sys.exit(f"⛔ ABORTA: {cod} en Nogales tiene {actual:g} y la factura 28024799 dice "
                     f"{esperada}. Revisar antes de reconteo.")
    print("✓ lambrin F-28024799 intacto en Nogales (14/14/5/5) — se excluye del cero")

    # ---- Plan ---------------------------------------------------------------
    excluir = {(ids_lambrin[c], ALM_NOG) for c in LAMBRIN_NOGALES}
    a_cero = [(pid, aid, c) for pid, aid, c in filas if (pid, aid) not in excluir]
    print(f"\nPLAN:")
    print(f"  1) Puesta a cero: {len(a_cero)} renglones (salida por el total, ref {REF_RECONTEO}):")
    for pid, aid, c in a_cero:
        p = por_id.get(pid, {})
        print(f"     · {str(p.get('nombre'))[:34]:34s} | {nom_alm.get(aid, aid):10s} | {c:g} → 0")
    print(f"  2) Gasto 'Compra de mercancia' (inventario) ${MONTO_TOTAL} F-{FACTURA} → Nogales:")
    for cod, pid, nombre, cant in MARMOL:
        print(f"     · {nombre:16s} x{cant} @ ${COSTO_MARMOL}")
    print(f"  3) Pago total ${MONTO_TOTAL} (Tarjeta de debito)")
    esperado_final = {(pid, ALM_NOG): cant for _, pid, _, cant in MARMOL}
    esperado_final.update({(ids_lambrin[c], ALM_NOG): q for c, q in LAMBRIN_NOGALES.items()})
    print(f"  4) Estado final esperado: {len(esperado_final)} renglones, "
          f"{sum(esperado_final.values()):g} piezas en total; TODO lo demas en 0")

    if not aplicar:
        print("\n(dry-run: nada se escribio — corre con --aplicar para registrar)")
        return

    # ---- Fase 1: puesta a cero ----------------------------------------------
    print("\n== FASE 1: puesta a cero ==")
    fallos = 0
    for pid, aid, c in a_cero:
        p = por_id.get(pid, {})
        r = post({"tipo": "movimiento", "token": tok, "tipo_mov": "salida",
                  "producto_id": pid, "almacen_id": aid, "cantidad": c,
                  "fecha": FECHA, "referencia": REF_RECONTEO, "notas": NOTA_CERO})
        if r.get("ok"):
            print(f"  ✓ {str(p.get('nombre'))[:30]:30s} {nom_alm.get(aid, aid):10s} -{c:g} → 0")
        else:
            fallos += 1
            print(f"  ✗ FALLO {p.get('nombre')} en {nom_alm.get(aid, aid)}: {r.get('error')}")
        time.sleep(0.3)
    if fallos:
        sys.exit(f"⛔ {fallos} salidas fallaron — NO se registro el gasto. Revisa y re-corre.")

    # ---- Fase 2: gasto + entradas F-28024798 ---------------------------------
    print("\n== FASE 2: gasto F-28024798 + entradas a Nogales ==")
    items = [{"producto_id": pid, "cantidad": cant, "costo_unit": COSTO_MARMOL}
             for _, pid, _, cant in MARMOL]
    r = post({"tipo": "gasto", "token": tok, "fecha": FECHA,
              "categoria": "Compra de mercancía", "descripcion": DESCRIPCION,
              "monto": MONTO_TOTAL, "moneda": "MXN", "naturaleza": "inventario",
              "proveedor": "Teknostep",
              "almacen_id": ALM_NOG, "items_inventario": items})
    if not r.get("ok"):
        sys.exit(f"⛔ gasto RECHAZADO (las salidas de la fase 1 ya quedaron): {r}")
    folio_g, id_g = r.get("folio"), r.get("id")
    print(f"✓ gasto {folio_g} con {len(items)} entradas")

    # ---- Fase 3: pago ---------------------------------------------------------
    r = post({"tipo": "gasto_pago", "token": tok, "gasto_id": id_g,
              "monto": MONTO_TOTAL, "moneda": "MXN", "metodo": "Tarjeta de débito",
              "notas": f"Pago total factura {FACTURA} Teknostep (PUE)"})
    if not r.get("ok"):
        sys.exit(f"⛔ pago RECHAZADO (el gasto {folio_g} quedo pendiente): {r}")
    print(f"✓ pago {r.get('folio', 'PAG-?')} por ${MONTO_TOTAL}")

    # ---- Verificacion final ----------------------------------------------------
    print("\n== VERIFICACION FINAL ==")
    ok = True
    stock2 = get("stock", tok).get("stock", [])
    actuales = {}
    for s in stock2:
        c = float(s.get("cantidad") or 0)
        if c > 0:
            actuales[(str(s.get("producto_id")), str(s.get("almacen_id")))] = c
    for clave, esperada in sorted(esperado_final.items(), key=lambda kv: -kv[1]):
        pid, aid = clave
        actual = actuales.get(clave, 0)
        bien = abs(actual - esperada) < 1e-9
        ok &= bien
        p = por_id.get(pid, {})
        print(f"  {'✓' if bien else '✗'} {str(p.get('nombre'))[:30]:30s} {nom_alm.get(aid, aid):10s} "
              f"{actual:g} (esperado {esperada:g})")
    sobrantes = {k: v for k, v in actuales.items() if k not in esperado_final}
    if sobrantes:
        ok = False
        print("  ✗ RENGLONES FUERA DEL PLAN (deberian estar en 0):")
        for (pid, aid), c in sobrantes.items():
            print(f"     · {por_id.get(pid, {}).get('nombre')} en {nom_alm.get(aid, aid)}: {c:g}")
    else:
        print("  ✓ ningun otro renglon con existencia (todo lo demas en 0)")

    g2 = next((g for g in get("gastos", tok).get("gastos", []) if str(g.get("folio")) == folio_g), {})
    pagada = abs(float(g2.get("pagado") or 0) - MONTO_TOTAL) < 0.01
    ok &= pagada
    print(f"  {'✓' if pagada else '✗'} gasto {folio_g}: pagado={g2.get('pagado')} de {MONTO_TOTAL}")

    prods2 = get("productos", tok).get("productos", [])
    for cod, pid, nombre, _ in MARMOL:
        pr = next((x for x in prods2 if str(x.get("id")) == pid), {})
        bien = abs(float(pr.get("costo") or 0) - COSTO_MARMOL) < 0.01
        ok &= bien
        if not bien:
            print(f"  ✗ costo {cod}: ${pr.get('costo')} (esperado ${COSTO_MARMOL})")
    print(f"  ✓ costos marmol actualizados a ${COSTO_MARMOL}" if ok else "")

    total_pzas = sum(actuales.values())
    print(f"\n  Total piezas en existencia: {total_pzas:g} (esperado 84 = 46 marmol + 38 lambrin)")
    ok &= abs(total_pzas - 84) < 1e-9
    print(f"\n{'✅ RECONTEO APLICADO Y VERIFICADO' if ok else '⚠️ REVISAR: algo no cuadra'} — {folio_g}")


if __name__ == "__main__":
    main()
