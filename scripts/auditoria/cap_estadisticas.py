# -*- coding: utf-8 -*-
"""Smoke test de los dashboards de Negocio (analytics) y Sitio web (flow).

Requiere: servidor local con el admin construido (ej. desde la raiz del repo:
python -m http.server 8000  →  http://localhost:8000/admin/index.html).

Verifica:
  1. Tab Negocio: KPIs financieros y 3 graficas Chart.js (ventas, gastos, flujo).
  2. Tab Sitio web: KPIs de visitas y 2 graficas Chart.js (diario, origen).
  3. Los canvas tienen contenido dibujado (no estan vacios).
  4. 0 errores JS al abrir ambos tabs.

Salida: captura en screenshots/ y PASS/FAIL por chequeo.
"""
import sys
import time
from pathlib import Path

from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / '60_DATA'))
from credenciales import obtener
USUARIO, CLAVE = obtener()

BASE = Path(__file__).resolve().parents[2]
URL = "http://localhost:8000/admin/index.html"
DEST = BASE / "screenshots"
DEST.mkdir(exist_ok=True)

resultados = []
errors = []


def check(nombre, ok, detalle=""):
    resultados.append((nombre, ok))
    print(("PASS " if ok else "FAIL ") + nombre + (f" — {detalle}" if detalle else ""))


with sync_playwright() as pw:
    b = pw.chromium.launch()
    page = b.new_page(viewport={"width": 1440, "height": 900})
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(URL, wait_until="domcontentloaded")
    page.fill("#loginUser", USUARIO)
    page.fill("#loginPass", CLAVE)
    page.press("#loginPass", "Enter")
    page.wait_for_function("getComputedStyle(document.getElementById('loginView')).display==='none'", timeout=30000)

    # --- Tab Negocio (finanzas) ---
    page.evaluate("typeof showTab==='function' && showTab('analytics')")
    page.wait_for_function("document.querySelectorAll('#estKpis .pnl-card').length >= 1", timeout=45000)
    check("Negocio: KPIs cargados", page.evaluate("document.querySelectorAll('#estKpis .pnl-card').length") >= 2,
          f"{page.evaluate('document.querySelectorAll(\'#estKpis .pnl-card\').length')} tarjetas")
    for cid in ["estVentasBar", "estGastosBar", "estFlujoBar"]:
        try:
            page.wait_for_function(f"window.Chart && !!Chart.getChart('{cid}')", timeout=45000)
            check(f"Negocio: grafica {cid}", True)
        except Exception:
            check(f"Negocio: grafica {cid}", False)
    if not errors:
        pixels = page.evaluate("""() => {
          const c = document.getElementById('estVentasBar');
          const ctx = c.getContext('2d');
          const d = ctx.getImageData(0, 0, c.width, c.height).data;
          let n = 0;
          for (let i = 3; i < d.length; i += 4) if (d[i] > 0) n++;
          return n;
        }""")
        check("Negocio: grafica de ventas dibujada (pixeles > 0)", pixels > 1000, f"{pixels} px")

    # --- Graficas nuevas de evolucion 12 meses (requieren endpoint finanzas_mensual) ---
    for cid in ["estFinanzasBar", "estGastosMesBar"]:
        existe_canvas = page.evaluate(f"!!document.getElementById('{cid}')")
        check(f"Negocio: canvas {cid} en el DOM", existe_canvas)
        creada = page.evaluate(f"window.Chart && !!Chart.getChart('{cid}')")
        if creada:
            pixels = page.evaluate(f"""() => {{
              const c = document.getElementById('{cid}');
              const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
              let n = 0;
              for (let i = 3; i < d.length; i += 4) if (d[i] > 0) n++;
              return n;
            }}""")
            check(f"Negocio: grafica {cid} dibujada (pixeles > 0)", pixels > 1000, f"{pixels} px")
        else:
            print(f"SKIP {cid} — endpoint finanzas_mensual aun no despleado (se activa con el redeploy)")
    page.screenshot(path=str(DEST / "check_estadisticas.png"), full_page=True)

    # --- Tab Sitio web (analitica) ---
    page.evaluate("typeof showTab==='function' && showTab('flow')")
    page.wait_for_function("document.querySelectorAll('#flowKpis .pnl-card').length >= 2", timeout=45000)
    check("Sitio web: KPIs cargados", page.evaluate("document.querySelectorAll('#flowKpis .pnl-card').length") >= 2,
          f"{page.evaluate('document.querySelectorAll(\'#flowKpis .pnl-card\').length')} tarjetas")
    for cid in ["flowChartDiario", "flowChartOrigen"]:
        try:
            page.wait_for_function(f"window.Chart && !!Chart.getChart('{cid}')", timeout=45000)
            check(f"Sitio web: grafica {cid}", True)
        except Exception:
            check(f"Sitio web: grafica {cid}", False)
    page.screenshot(path=str(DEST / "check_sitio_web.png"), full_page=True)
    b.close()

check("0 errores JS", len(errors) == 0, "; ".join(errors[:3]))

fallos = [n for n, ok in resultados if not ok]
print()
print(f"TOTAL: {len(resultados) - len(fallos)}/{len(resultados)} PASS")
sys.exit(1 if fallos else 0)
