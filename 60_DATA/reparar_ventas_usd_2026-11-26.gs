/* =====================================================================
   ONE-OFF — Reparar costo/utilidad de VEN-2026-0001 y VEN-2026-0002
   =====================================================================
   Contexto: el handler 'venta' convertía el COSTO con la moneda de la
   VENTA en vez de la moneda DEL PRODUCTO (bug corregido en core.gs el
   2026-11-26). Las dos ventas en USD del 26 quedaron con el costo
   inflado ×18.5 en la hoja:

     VEN-2026-0001 (CANCELADA): costo_total_base 22,200 → 1,200
                                utilidad_base -15,170 → 5,830 (cosmético)
     VEN-2026-0002 (PENDIENTE): costo_total_base 22,200 → 1,200
                                utilidad_base -18,685 → 2,315 (afecta P&L)

   Además los movimientos de esas ventas quedaron con la columna moneda
   en 'USD' aunque el costo_unit (600) está en MXN → se corrige a la
   moneda del producto.

   Qué hace: recalcula costo_total_base desde items_json × costo del
   producto con la MONEDA DEL PRODUCTO y el tipo_cambio de la propia
   venta, y ajusta utilidad_base = total_base − costo_total_base.
   Idempotente: si se corre dos veces, la segunda deja los mismos valores.

   CÓMO CORRERLO (2 minutos, NO requiere redeploy ni nueva versión):
   1. Abre la hoja de Google del ERP → Extensiones → Apps Script.
   2. Pega TODO este archivo en un archivo nuevo (botón + → Script).
   3. En el selector de funciones (arriba) elige
      "repararVentasUsd20261126" y presiona ▶ Ejecutar.
   4. La primera vez pedirá autorización (la misma cuenta de siempre).
   5. Revisa el Registro (Logger): debe listar las 2 ventas corregidas
      y los movimientos ajustados.
   6. Verifica en el panel: Ventas → VEN-2026-0002 debe mostrar utilidad
      +2,315 y el Estado de resultados de noviembre ya cuadra.
   7. Borra esta función del editor (ya no se necesita).
   ===================================================================== */

function repararVentasUsd20261126() {
  var FOLIOS = ['VEN-2026-0001', 'VEN-2026-0002'];

  var lock = LockService.getScriptLock();
  lock.waitLock(30000); // misma disciplina que el backend
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var hV = ss.getSheetByName('Ventas');
    var hM = ss.getSheetByName('Movimientos');
    var hP = ss.getSheetByName('Productos');
    if (!hV || !hM || !hP) throw new Error('Faltan hojas Ventas/Movimientos/Productos.');

    // Mapa producto_id -> {costo, moneda} (columnas H=8 costo, L=12 moneda)
    var prodMoneda = {}, prodCosto = {};
    hP.getDataRange().getValues().slice(1).forEach(function (r) {
      prodCosto[String(r[0])] = Number(r[7]) || 0;
      prodMoneda[String(r[0])] = String(r[11] || 'MXN').toUpperCase();
    });
    var tcCfg = 18.5;
    var hC = ss.getSheetByName('Config');
    if (hC) hC.getDataRange().getValues().forEach(function (r) {
      if (String(r[0]) === 'tipo_cambio') tcCfg = Number(r[1]) || 18.5;
    });
    function aBase_(monto, moneda, tc) {
      if (moneda === 'USD') return monto * tc;
      if (moneda === 'MXN') return monto; // moneda base del negocio
      return monto;
    }

    // ---- 1) Ventas: columnas 5 total, 6 moneda, 7 tc, 8 total_base,
    //         9 costo_total_base, 10 utilidad_base, 13 folio, 19 items_json
    var datosV = hV.getDataRange().getValues();
    var corregidas = 0;
    for (var i = 1; i < datosV.length; i++) {
      var folio = String(datosV[i][12]);
      if (FOLIOS.indexOf(folio) === -1) continue;
      var tc = Number(datosV[i][6]) || tcCfg;
      var items = [];
      try { items = JSON.parse(String(datosV[i][18]) || '[]'); } catch (e) {}
      if (!items.length) { Logger.log('⚠ ' + folio + ': sin items_json, NO se toca.'); continue; }
      var costoBase = 0;
      items.forEach(function (it) {
        var pid = String(it.producto_id);
        costoBase += aBase_((prodCosto[pid] || 0) * (Number(it.cantidad) || 0), prodMoneda[pid] || 'MXN', tc);
      });
      var totalBase = Number(datosV[i][7]) || 0;
      var costoAntes = Number(datosV[i][8]) || 0;
      var utilAntes = Number(datosV[i][9]) || 0;
      hV.getRange(i + 1, 9).setValue(costoBase);
      hV.getRange(i + 1, 10).setValue(totalBase - costoBase);
      corregidas++;
      Logger.log('✔ ' + folio + ': costo_total_base ' + costoAntes + ' → ' + costoBase +
                 ' | utilidad_base ' + utilAntes + ' → ' + (totalBase - costoBase));
    }

    // ---- 2) Movimientos de esas ventas: moneda = moneda del producto
    //         (columnas 3 producto_id, 9 moneda, 17 documento_id)
    var datosM = hM.getDataRange().getValues();
    var movs = 0;
    for (var j = 1; j < datosM.length; j++) {
      if (FOLIOS.indexOf(String(datosM[j][16])) === -1) continue;
      var monedaProd = prodMoneda[String(datosM[j][2])] || 'MXN';
      if (String(datosM[j][8]) !== monedaProd) {
        Logger.log('✔ MOV ' + datosM[j][11] + ' (' + datosM[j][1] + ' ' + datosM[j][3] +
                   '): moneda ' + datosM[j][8] + ' → ' + monedaProd);
        hM.getRange(j + 1, 9).setValue(monedaProd);
        movs++;
      }
    }

    Logger.log('LISTO: ' + corregidas + ' venta(s) corregida(s), ' + movs + ' movimiento(s) ajustados. (Esperado: 2 y 3)');
  } finally {
    lock.releaseLock();
  }
}
