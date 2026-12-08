# 📝 04_COTIZADOR — Cotizaciones

> NIVEL 2 · Lee primero `00_CORE/CONTEXTO_GLOBAL.md` (§7 folios).
> **Deuda reconocida**: coexisten DOS cotizadores en el panel (simple y
> profesional). Este módulo documenta ambos tal cual existen hoy.
> Fuente: `admin/index.html`, `admin/apps-script.gs`,
> `scripts/auditoria/test_fase3_api.py` (quote), `test_cotizador_precio_final.py`,
> `test_flujo_cotizador.py`. Formato visual: `Formato de Cotizacion nuevo.docx`
> (archivado en `C:\Users\Carlos\Desktop\ARCHIVO_ADIS\documentos\`).

## IDENTIDAD

- **Objetivo**: crear cotizaciones profesionales con folio consecutivo
  (ADIS-AAAA-NNN), formato fiel al documento comercial de la empresa (secciones
  01–09), exportables a PDF y WhatsApp, y convertibles en proyecto al aprobarse.
- **Responsabilidad**: hoja Cotizaciones; tabs `proposal` (editor) y `quotes`
  (historial); el endpoint público no existe — todo con token.
- **Problema que resuelve**: cotizar con imagen profesional, numeración
  oficial y trazabilidad de estados (Activa → Aprobada/Vencida/Cancelada;
  Aprobada → Vencida).

## ALCANCE

- **Hace**: editor con datos del cliente/obra, casillas de tipo de proyecto,
  partidas con autollenado del catálogo, **precio final único** (sin desglose
  en el PDF; las partidas son uso interno), foto del proyecto + hasta 6 fotos de
  producto (canvas JPEG 0.82 ≤1280px), IVA opcional, folio, guardar/cargar
  borradores, PDF multipágina real (html2canvas+jsPDF con cortes limpios),
  imprimir, WhatsApp (móvil: share con PDF / escritorio: descarga + chat),
  historial con estados y aprobación.
- **NO hace**: persistir fotos en Sheets (viven en localStorage del navegador
  que creó la cotización — deuda), facturar (06), gestionar el proyecto (05).
- **Pertenecen aquí**: hoja Cotizaciones, editor, historial, PDF.

## DATOS

- **Hojas**: `Cotizaciones` (ENC_COTIZ: fecha, cliente, telefono, ciudad, items,
  total, notas, folio, proyecto, ubicacion, moneda, subtotal, iva, estado,
  datos, id, usuario). Esquema: `apps-script.gs` L79.
- **Campos importantes**: `datos` = JSON string con el estado completo del
  cotizador (secciones 01–09); `estado` (Activa/Aprobada/Vencida/Cancelada);
  `folio` ADIS-AAAA-NNN.
- **Consume**: Productos del ERP (para partidas/autollenado), Clientes/Leads (03),
  Config (`folio_cotizacion`).
- **Genera**: filas Cotizaciones; folios; al aprobar → proyecto (05).

## DEPENDENCIAS

- **DEPENDE DE**: `00_CORE`; `01_EXISTENCIAS` (productos/precios para partidas);
  `03_COMERCIAL` (cliente/lead — `matchLead` L1460 relaciona el lead con el
  cliente del directorio).
- **ALIMENTA A**: `05_PROYECTOS` (`crear_proyecto_desde_cotizacion` crea el
  proyecto al aprobar, sin recapturar datos).
- **COMPARTE CON**: 03 (cliente/lead), 08 (cotizaciones viejas pendientes
  aparecen en alertas).

## REGLAS DE NEGOCIO

1. Folio consecutivo bajo LockService; **re-guardar no consume folio nuevo** (se
   respeta el folio existente). FIX 2026-11-07: re-guardar con folio existente
   **actualiza la fila** (antes duplicaba la cotización en el historial);
   conserva fecha de creación, id y estado originales.
2. La sección 03 del documento es **"INVERSIÓN TOTAL DEL PROYECTO"** — el PDF no
   muestra tabla de partidas (decisión del dueño, 2026-09-05). FIX 2026-11-07:
   con IVA marcado sí muestra desglose SUBTOTAL / IVA (tasa%) / TOTAL; el precio
   capturado es la BASE y el total se calcula (×1.16 con tasa 16). Casilla
   "🧾 Agregar IVA" + tasa editable en el formulario (sección 03).
3. Las fotos **no viajan a Sheets** (límite 50k chars/celda): van a localStorage
   (`adis_prop_draft`). Cargar una cotización guardada en otro equipo no recupera fotos.
   FIX 2026-11-07: fotos de proyecto **hasta 3** (`fotosProyecto`, migración
   automática de la foto única vieja); fotos de producto hasta **12**.
   Si el borrador local no cabe (cuota), el panel avisa en lugar de fallar en silencio.
4. El handler `quote` es **retrocompatible**: acepta el payload simple (tab quotes)
   y el profesional (tab proposal). No romper el formato simple hasta unificar.
5. Cotizaciones ∈ HOJAS_BORRABLES (se pueden borrar filas desde el panel).

## API / BACKEND

| Endpoint | Tipo | Detalle |
|---|---|---|
| `quotes` | GET | Historial completo |
| `quote` | POST | Guardar cotización (ambos formatos); devuelve `{ok, folio}` |
| `set_estado_quote` | POST | Cambiar estado (borrador/enviada/aprobada/vencida) |
| `crear_proyecto_desde_cotizacion` | POST | `{quote_id}` → crea proyecto ligado (05) |
| `traducir` | POST | `{texto}` → `{ok, traduccion}` proxy ES→EN de Google (gtx) server-side; **requiere redeploy** (permiso external_request). Sin él el frontend cae a MyMemory |

- Handlers: `apps-script.gs` L812–835, L1399–1419, L1446–1473.
- Errores: `VALIDACION` ("necesita al menos un cliente o un producto"),
  `NO_ENCONTRADO`.

## FRONTEND (tabs `proposal` y `quotes`)

- **Editor profesional**: estado `prop` (global); `defaultProp` L1419,
  `initProposal` L1433, borrador localStorage `schedulePropDraft` L1441,
  `renderItemRows` L1561, `calcTotals` L1588, `buildProposalHTML` L1616
  (documento secciones 01–09), `renderProposal` L1695, `saveProposal` L1698,
  `syncFormToProp` L1723, `descargarPDF` L1744 + `buildProposalPDF` L1842
  (html2canvas + jsPDF, cortes keep-together), `printProposal` L1756,
  `sendProposalWhatsApp` L1886, `loadProposalFromQuote` L1921, `newProposal` L1935.
- **PDF directo desde el historial (2026-11-25)**: cada fila del tab `quotes`
  tiene botones 👁️ Ver / ⬇️ PDF / ✏️ Editar (`loadQuotes` en
  `cotizador_simple.js`). La lógica vive en `cotizador_pro.js`:
  `propDesdeQuote(q)` (helper puro que construye `prop` desde la fila SIN tocar
  la UI ni el editor; reutilizado por `loadProposalFromQuote`) y
  `pdfDesdeHistorial(rev, modo)` ('ver' abre pestaña nueva con `<embed>` del
  blob; 'descargar' hace `doc.save`). El editor visible y su borrador NO se
  modifican (prop se restaura en `finally`). Prueba:
  `scripts/auditoria/test_pdf_historial.py` (8/8).
- **Cotizador simple** (historial): `quoteData` L1354, `saveQuote` L1358,
  `quoteText` L1363, `sendQuoteWhatsApp` L1372, `printQuote` L1373, `loadQuotes`
  L1386, `aprobarQuote` L1405.
- **Fotos**: `fileToDataURL` L1498, `setFotoProyecto` L1513, `setFotoProducto`
  L1527, `renderFotosGrid` L1533.
- **Bilingüe ES/EN del documento (2026-12-01, auto-traducción 2026-12-07)**:
  toggle 🇲🇽ES/🇺🇸EN en el toolbar (`setPropLang`/`pintaLangToggle_`) que fija
  `prop.idioma`. Textos fijos del documento del diccionario `PROP_I18N` vía
  `qpT()` (listas paralelas `TIPOS_PROYECTO_EN`, `GARANTIA_*_EN`,
  `LOGISTICA_EN`). **Los datos capturados en ES se traducen solos** al poner EN:
  `traduceESEN_` con cadena **backend (proxy Google vía endpoint `traducir`) →
  MyMemory gratis (de=, cuota 50k chars/día) → gtx directo → ES original** (sin
  red jamás bloquea la cotización). Cache por campo
  `{src,dst}` en `prop.traducciones` (persiste en `datos`): si el origen cambia
  se invalida y re-traduce (debounce `programaRetraduccion_` desde
  `scheduleProp`). Lecturas del documento: `txtDoc_(campo)` / `txtFotoDoc_`.
  Nombres de persona (cliente/elaboró) NO se traducen. Los exports esperan las
  traducciones (`aseguraTraducciones_` en descargarPDF/imprimir/WhatsApp/
  pdfDesdeHistorial). Defaults `formaPago`/`alcanceExtra` con versión EN
  (`DEF_*_EN`) si el campo sigue idéntico al default ES. Gemelo manual `_en`
  (v1, 2026-12-07) sigue mandando si existe en datos viejos. La UI del
  formulario queda 100% en español. Cotizador SIMPLE (legado) solo en ES.
  **Calidad (2026-12-07 noche)**: correcciones de dominio
  `CORRECCIONES_TRAD_` (regex por palabra, fácil de ampliar con lo que reporte
  el dueño) y botón **🧐 Revisar traducción** (solo visible en EN): panel con el
  ES original y el EN editable por campo; guarda `{src,dst,manual:true}` en el
  cache — la máquina no lo pisa mientras el origen no cambie.

## PERMISOS

Token admin para todo. Sin endpoints públicos. El PDF/documento puede compartirse
por WhatsApp a terceros (es el propósito).

## ARCHIVOS

| Archivo | Responsabilidad |
|---|---|
| `admin/index.html` L1354–1430 (simple), L1419–1941 (profesional) | ambos cotizadores |
| `admin/apps-script.gs` L79, L812–835, L1399–1473 | esquema + handlers |
| `scripts/auditoria/test_cotizador_precio_final.py` | precio final único + IVA + fotos (suite vigente) |
| `scripts/auditoria/test_pdf_historial.py` | PDF directo desde historial: botones, editor intacto (8/8) |
| `scripts/auditoria/test_cotizador_i18n.py` | bilingüe ES/EN + auto-traducción + revisión manual + fallback backend (20/20) |
| `scripts/auditoria/cap_cotizador_i18n.py` | capturas visuales ES/EN + PDF EN real en `screenshots/pdf_check/` |
| `scripts/auditoria/harness_node/run_cotizador_fix.js` | re-guardar no duplica (sandbox Node) |
| ~~`scripts/auditoria/test_flujo_cotizador.py`~~ | OBSOLETO 2026-11-07 (tabla de partidas eliminada) |
| `scripts/auditoria/test_fase3_api.py` | `quote`/`set_estado_quote` en vivo |
| `ARCHIVO_ADIS\documentos\Formato de Cotizacion nuevo.docx` | referencia de diseño (fuente) |

## INTEGRACIONES

- Sheets (Cotizaciones) · Apps Script · CDN jsPDF/html2canvas (`cargarScriptCDN`
  L1778) · WhatsApp (`waNum` +52/+1 L1767) · productos del ERP · localStorage.

## QUÉ NO MODIFICAR

- El formato plano de éxito de `quote` (`{ok, folio}`) y la retrocompatibilidad
  del payload.
- La regla "precio final único en el PDF" (decisión del dueño).
- El algoritmo de folios (Core) y la no-consumición de folio al re-guardar.
- ENC_COTIZ: columnas nuevas solo al final.

## PRUEBAS

- `python scripts/auditoria/test_cotizador_precio_final.py`
- `python scripts/auditoria/test_cotizador_i18n.py` (bilingüe; tras modificar el cotizador)
- Tras redeploy del backend: probar `traducir` en vivo (el fallback a MyMemory
  funciona igual mientras no haya redeploy).
- `node scripts/auditoria/harness_node/run_cotizador_fix.js`
- `python scripts/auditoria/test_fase3_api.py` (quote en vivo; tras redeploy).
- Casos críticos: folio consecutivo sin duplicar, re-guardar conserva folio,
  PDF sin hojas en blanco ni fotos partidas, IVA correcto (2 placas × $850 + IVA
  = $1,972.00 MXN), WhatsApp con número +52/+1.
- Tras modificar: las 3 suites + regresión fase0.

## EJEMPLOS DE INTERACCIÓN

1. **Aprobación (04→05)**: historial → `aprobarQuote`/`set_estado_quote`
  (aprobada) → `crear_proyecto_desde_cotizacion` → proyecto con cliente,
  cotizacion_id y folio PRY- nuevo, sin recapturar.
2. **Alerta (08←04)**: `alertas` detecta cotizaciones pendientes viejas y las
   muestra en el dashboard y en Resultados.
3. **Lead → cotización (03→04)**: `matchLead` pre-llena datos del cliente desde
   el lead convertido.
