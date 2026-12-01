# RESUMEN DE SESIÓN — 2026-11-30

> Jornada de cierre de pendientes: **fix crítico de moneda en venta USD**
> (deploy + reparación de datos verificados en producción), **datalist de
> proveedores** publicado y **backfill Teknostep** ejecutado.
> Commits: `8e361e9` (fix USD) + `378d724` (datalist) + `43084a6` (backfill).

---

## 1. FIX CRÍTICO — VENTA USD CON UTILIDAD NEGATIVA FALSA (`8e361e9`)

### El bug
El handler `venta` de `core.gs` convertía el **costo** con la moneda de la
**venta** en vez de la moneda **del producto**. Venta en USD de producto con
costo MXN → costo inflado ×18.5.

- **VEN-2026-0002** (Onix x2 @ $95 USD, costo $600 MXN c/u): reportaba
  utilidad **−18,685** siendo la real **+2,315**. P&L de noviembre mal.
- VEN-2026-0001 (misma mercancía, primer intento): ya estaba CANCELADA
  (el P&L la excluye, FASE 6) — daño solo cosmético.

### El fix (backend, `core.gs` handler `venta`)
- Costo convertido **por partida** con `validarMoneda(p.moneda)`; solo el
  `total` de la venta se convierte con `monedaV`.
- El MOV de salida y la compensación etiquetan `costo_unit` con la moneda
  del producto (antes: moneda de la venta).
- Caso límite conocido documentado (regla 8 de `06_VENTAS_COBROS/CONTEXTO.md`):
  la entrada manual/por gasto actualiza "último costo" sin convertir si la
  moneda del documento difiere de la del producto (hoy todas las compras
  son MXN; no reportado).
- Lección 9 en `CONTEXTO_GLOBAL.md` §15: todo `aBase()` recibe la moneda de
  donde SALIÓ el número.

### Verificación (todo en producción)
- `test_venta_usd_api.py` nuevo: **RED 10/14 antes del redeploy** (reprodujo
  el bug exacto: −18,685) → **14/14 GREEN después**. Limpieza OK (ventas TEST
  CANCELADAS identificables "PRUEBA VENTA USD", stock restaurado).
- **Reparación de datos** (`60_DATA/reparar_ventas_usd_2026-11-26.gs`,
  ejecutada por el dueño en el editor): VEN-2026-0001 → costo 1,200 /
  utilidad 5,830; VEN-2026-0002 → costo 1,200 / utilidad **2,315**; 3
  movimientos (MOV-00059/60/61) moneda USD → MXN.
- **P&L 2026-11 verificado**: costos 1,200 (antes 22,200), utilidad bruta
  61,565 sobre ingresos 62,765.

## 2. DATALIST DE PROVEEDORES (`378d724`, publicado)

- `<datalist id="provList">` global: lo puebla `cargarProvList()` al entrar
  (`admin_core.js`) y `pintarProvList()` al cambiar el directorio
  (`compras.js`); excluye inactivos.
- Campos con sugerencias (siguen aceptando texto libre): **Proveedor del
  gasto** (`gProveedor`) y **Proveedor del producto** (`pProv`).
- Era el pendiente anotado por el dueño el 2026-11-25.
- `test_datalist_proveedores.py` **10/10 PASS** (backend simulado, 0 errores JS).

## 3. BACKFILL TEKNOSTEP (`43084a6`, ejecutado)

- `60_DATA/backfill_proveedor_teknostep.gs` corrido por el dueño en el editor:
  los 4 movimientos de GAS-2026-0060 (MOV-00007..00010) ahora tienen
  proveedor **"Teknostep"** → el kardex de LAM-015/LAM-005/ángulos lo muestra.
- Verificado remoto: los 4 con `proveedor='Teknostep'`.

## 4. ESTADO FINAL

- Repo limpio, todo pusheado (`c88cda2..43084a6` → main). Pages desplegado.
- Backend en producción = `admin/apps-script.gs` del repo (redeploy hecho).
- El dueño debe **borrar el archivo "reparacion"** del editor de Apps Script
  (los one-offs ya corrieron; son idempotentes pero no deben quedar).

## 5. CIERRE DE PENDIENTES 2 Y 3 (misma jornada, por la noche)

- **Pendiente 3 (categorías de transición): YA ESTABA RESUELTO.** Verificado
  contra producción: Config tiene exactamente las 20 categorías de gasto + 7
  de ingreso nuevas, cero viejas. El dry-run de
  `actualizar_categorias_etapa1.py` confirma: nada que agregar/quitar/mapear.
  El pendiente estaba desactualizado.
- **Pendiente 2 (catálogo duplicado): RESUELTO con limpieza mínima.**
  Hallazgos: `public/catalogos/` pesaba 79 MB; 60 MB eran 2 PDFs huérfanos
  (`catalogo.pdf` + `catalogo_adis.pdf`, ningún página los enlazaba) →
  **eliminados**. El sitio enlazaba `catalogo_persianas-y-cortinas.pdf`
  **inexistente (404 al cliente)** → el generador (`paginas.py`) ahora solo
  enlaza el PDF de una categoría **si el archivo existe** (tarjeta del index
  y botón del hero de categoría). Rebuild verificado: 0 links PDF rotos en
  todo el sitio (ES+EN), las 10 categorías con PDF conservan su botón,
  Persianas queda sin botón hasta que se publique su PDF. Drift gate
  `verificar_fuentes.py`: **FUENTES CONSISTENTES (258/258)**.
  Los 10 PDFs vigentes se conservan como snapshots estáticos 2025 (sin
  precios, riesgo bajo); regenerarlos desde datos actuales queda como
  proyecto opcional documentado en `10_SITIO_PUBLICO/CONTEXTO.md`.

## 6. RECONTEO FÍSICO — INVENTARIO DESDE CERO (noche)

Decisión del dueño: **todas las existencias de todos los almacenes a CERO**;
las únicas existencias oficiales son las de las facturas Teknostep
28024798 y 28024799. Script: `60_DATA/reconteo_inventario_2026-11-30.py`
(dry-run + `--aplicar`; respaldo previo en `respaldo_reconteo_2026-11-30.json`).

- **Puesta a cero**: 25 renglones (salida por el total, ref
  `RECONTEO-2026-11-30`) — incluye los lotes duplicados ×3 de Rio rico y los
  productos viejos (KAYLI, DALMATA, ISA, Adler, KL*…). Nota técnica: el
  endpoint `movimiento` rechaza cantidad≤0, por eso la puesta a cero es
  SALIDA por el total (kardex con rastro completo), no ajuste a 0.
- **Compra F-28024798 registrada**: gasto **GAS-2026-0065** "Compra de
  mercancía" (naturaleza inventario) **$20,757.04** + pago total
  **PAG-2026-0054** (tarjeta de débito, PUE). 46 placas mármol digital
  (11 modelos) @ **$451.24** c/IVA → entradas TODAS a **Nogales**, proveedor
  Teknostep en el kardex, último costo de los 11 productos actualizado.
  Onix quedó con **7** (decisión del dueño: tal cual factura, sin descontar
  las 2 vendidas el 26).
- **F-28024799 (lambrín)**: ya estaba registrada (GAS-2026-0060) y su stock
  coincidía exacto (14/14/5/5) → se excluyó del cero para no duplicar kardex.
- **Verificación final**: 15 renglones con existencia, **84 piezas** en total
  (46 mármol + 38 lambrín), TODO lo demás en 0, gasto PAGADA, costos
  actualizados. 100% conforme.

## 7. MOVIMIENTOS WHATSAPP DEL DUEÑO (noche 30/11)

Script: `60_DATA/registrar_movimientos_2026-11-30.py` (idempotente, marca
"WhatsApp 2026-11-30"). Decisiones confirmadas con el dueño: reparto de la
venta (lambrín $320 + esquinero $200), montos sin moneda = MXN, carro = del
negocio.

- **6 gastos + sus pagos** (efectivo): GAS-2026-0066 gasolina $40 USD
  (operativo) · 0067 comida $12 USD (operativo) · 0068 marcadores $20 USD
  (costo_directo) · 0069 comida casa $20 USD (retiro) · 0070 espejo del carro
  $140 USD (operativo) · 0071 manutención hija $2,100 MXN (retiro).
- **Venta VEN-2026-0007**: 10 lambrín Brasilia @ $320 + 2 esquineros @ $200 =
  **$3,600 MXN efectivo**, cobro **COB-2026-0001** (¡primer folio COB!) →
  PAGADA. Utilidad $2,469.74 (cálculo correcto post-fix USD). Stock:
  Brasilia 14→4, esquinero 5→3.
- **Compra directa**: 7 lambrín blancos @ $140 = $980 → producto nuevo
  **LAM-042 Lambrín Blanco** + GAS-2026-0072 (inventario) + entrada a Nogales
  + pago. Stock final Nogales: 79 piezas (84 − 12 vendidas + 7 blancos).

### Tanda 2 (movimientos que faltaban)

Script: `60_DATA/registrar_movimientos_2026-11-30b.py`. El dueño confirmó:
las únicas ventas Onix fueron 4 hojas en total (2 del 26 + 2 de hoy) y **no
hay nada pendiente de cobro**.

- **Cobro COB-2026-0002**: $190 USD efectivo (fecha 26/nov) → VEN-2026-0002
  **PAGADA**. No se re-registró la venta: ya ERA la venta real (las ventas son
  histórico protegido; VEN-2026-0001 quedó CANCELADA y no cuenta en nada).
- **Venta VEN-2026-0008** (hoy): 2 Onix @ $95 + 1 Cuarzo @ $80 = **$270 USD**
  efectivo, cobro **COB-2026-0003** → PAGADA. Utilidad $3,641.28 MXN (el fix
  de moneda calculando perfecto: 270×18.5 − 3×451.24). Stock: Onix 7→5,
  Cuarzo 5→4.
- **GAS-2026-0073** gas $30 USD (operativo) y **GAS-2026-0074** desayuno
  $300 MXN (operativo), ambos con pago efectivo.
- **CxC queda en CERO** — sin cuentas por cobrar.
- Auditoría de consistencia corrida: cadena de kardex íntegra en los 44 pares
  producto-almacén (jamás existencia negativa); stock = suma exacta de
  movimientos. Los únicos "descuadres" son 40 movimientos huérfanos de las
  pruebas FASE de septiembre (productos de test ya borrados; stock 0, ruido
  histórico sin efecto).

## 8. PENDIENTES HEREDADOS (lo que queda)

1. 🔴 **Rotar `ADMIN_CLAVE`**: código ya listo (fail-closed, commit `52af429`);
   falta que el dueño cree las Script Properties con la clave nueva + actualice
   `60_DATA/credenciales.local.json` + redeploy. Pasos en `00_CORE/backend/GUIA_DESPLIEGUE.md` §2.
2. Fotos de cotización solo visibles en el navegador que las creó.
3. (Opcional) Regenerar los catálogos PDF desde los datos actuales del sitio.
