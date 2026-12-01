/* =====================================================================
   ONE-OFF — Backfill proveedor "Teknostep" en movimientos de GAS-2026-0060
   =====================================================================
   Contexto: la compra Teknostep (factura 28024799) se registró el
   2026-11-25 con el gasto GAS-2026-0060, que generó 4 movimientos de
   entrada a Nogales. Como el campo "proveedor" del gasto se agregó
   DESPUÉS, esos 4 movimientos tienen la columna proveedor vacía
   (Teknostep solo va en las notas).

   Qué hace: recorre la hoja Movimientos y, en las filas cuyo
   documento_id es GAS-2026-0060 y cuya columna proveedor está VACÍA,
   escribe "Teknostep". No toca ninguna otra fila ni columna.
   Es idempotente: si se corre dos veces, la segunda no cambia nada.

   CÓMO CORRERLO (2 minutos, NO requiere redeploy ni nueva versión):
   1. Abre la hoja de Google del ERP → Extensiones → Apps Script.
   2. Pega TODO este archivo al final del código (archivo core.gs) o en
      un archivo nuevo (botón + → Script) — como prefieras.
   3. En el selector de funciones (arriba) elige
      "backfillProveedorTeknostep" y presiona ▶ Ejecutar.
   4. La primera vez pedirá autorización (la misma cuenta de siempre).
   5. Revisa el Registro (Logger): debe decir cuántas filas actualizó
      (esperado: 4) y listarlas.
   6. Verifica en el panel: Inventario → Kardex de LAM-015 → la columna
      Proveedor ya debe decir "Teknostep".
   7. Borra esta función del editor (ya no se necesita).
   ===================================================================== */

function backfillProveedorTeknostep() {
  var DOC_ID     = 'GAS-2026-0060';
  var PROVEEDOR  = 'Teknostep';
  var NOMBRE_HOJA = 'Movimientos';

  var lock = LockService.getScriptLock();
  lock.waitLock(30000); // misma disciplina que el backend: nada se escribe sin lock
  try {
    var hoja = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(NOMBRE_HOJA);
    if (!hoja) throw new Error('No existe la hoja "' + NOMBRE_HOJA + '".');

    var datos = hoja.getDataRange().getValues();
    var enc   = datos[0].map(String);
    var cDocId = enc.indexOf('documento_id');
    var cProv  = enc.indexOf('proveedor');
    var cId    = enc.indexOf('id');
    var cProd  = enc.indexOf('producto');
    var cTipo  = enc.indexOf('tipo');
    if (cDocId < 0 || cProv < 0) throw new Error('No encontré las columnas documento_id/proveedor en el encabezado.');

    var actualizados = 0;
    for (var i = 1; i < datos.length; i++) {
      var esDelGasto = String(datos[i][cDocId]).trim() === DOC_ID;
      var sinProveedor = String(datos[i][cProv]).trim() === '';
      if (esDelGasto && sinProveedor) {
        hoja.getRange(i + 1, cProv + 1).setValue(PROVEEDOR);
        actualizados++;
        Logger.log('Fila ' + (i + 1) + ' · ' + datos[i][cId] + ' · ' +
                   datos[i][cTipo] + ' · ' + datos[i][cProd] + ' → proveedor "' + PROVEEDOR + '"');
      }
    }

    if (actualizados === 0) {
      Logger.log('Nada que hacer: no hay movimientos de ' + DOC_ID + ' con proveedor vacío ' +
                 '(¿ya se corrió antes?).');
    } else {
      Logger.log('LISTO: ' + actualizados + ' movimiento(s) de ' + DOC_ID +
                 ' actualizados con proveedor "' + PROVEEDOR + '".');
    }
  } finally {
    lock.releaseLock();
  }
}
