# RESUMEN DE SESIÓN — 2026-12-07

> Cotizador profesional **bilingüe ES/EN**: toggle de idioma en el documento,
> textos libres con gemelo inglés opcional, idioma persistido por cotización
> (editable después sin pasos extra). Sin cambio de esquema en Sheets.
> Tests: **20/20** i18n (con traducción automática + revisión manual) ·
> **27/27** regresión traspaso/filtros · **24** PASS precio final ·
> PDF real EN generado · 0 errores JS.

---

## 1. QUÉ SE PIDIÓ

El dueño quiere cotizar clientes de USA: capturar igual (en español) pero que
la cotización (documento/PDF/WhatsApp) salga **correctamente traducida al
inglés**. Decisión conjunta:

- **Idioma por cotización** (no solo en la salida): se guarda y al editar una
  cotización EN después no cuesta trabajo (el toggle se restaura solo).
- **Textos libres con traducción manual opcional**: campos «(EN)» junto a
  descripción/especificaciones/alcance; nada de APIs externas.

## 2. IMPLEMENTACIÓN

### `04_COTIZADOR/admin/cotizador_pro.js`
- `prop.idioma` ('ES' default) + toggle `setPropLang`/`pintaLangToggle_`.
- Diccionario `PROP_I18N` (~50 claves ES/EN) vía `qpT()`: cubre encabezado,
  secciones 01–09, condiciones, garantía, logística, firmas, footer, IVA→VAT.
- Listas paralelas en inglés: `TIPOS_PROYECTO_EN`, `GARANTIA_COBERTURA_EN`,
  `GARANTIA_NO_CUBRE_EN`, `LOGISTICA_EN`.
- Defaults con versión EN (`DEF_FORMA_PAGO_EN`, `DEF_ALCANCE_EXTRA_EN`):
  se sustituyen **solo si el campo sigue idéntico al default ES** (si el dueño
  escribió algo personalizado, sale tal cual).
- Gemelos opcionales `descripcion_en` / `especificaciones_en` /
  `alcanceExtra_en`: si están llenos y el documento va en EN, se usan; si no,
  el texto libre sale en el idioma en que se escribió.
- `buildProposalHTML()` reescrito bilingüe (vista previa, imprimir y PDF usan
  la MISMA función, así que los 3 salen traducidos).
- Mensaje de WhatsApp bilingüe.

### `admin/plantilla.html`
- Toggle 🇲🇽ES/🇺🇸EN en el toolbar del Cotizador («Idioma del documento»).
- 3 textareas opcionales «— inglés» en las secciones 02, 05 y 06.

### `00_CORE/design-system/admin.css`
- Estilos de `.lang-toggle` (píldora dorada, patrón del sitio).

### Persistencia (sin cambio de esquema)
`idioma` y los `_en` viajan dentro del JSON `datos` que ya guarda el handler
`quote` en ENC_COTIZ. `propDesdeQuote` los restaura → `loadProposalFromQuote`
(edición) y `pdfDesdeHistorial` (PDF desde historial) regeneran en el idioma
original de la cotización. La UI del formulario sigue en español.

## 3. VERIFICACIÓN

- **Nuevo** `scripts/auditoria/test_cotizador_i18n.py` — **15/15 PASS**
  (backend simulado): toggle y default ES, traducción de secciones, gemelo EN
  usado / texto sin gemelo tal cual, default de forma de pago sustituido,
  POST con `datos.idioma='EN'`, carga desde historial restaura toggle EN,
  «Nueva» vuelve a ES, 0 errores JS.
- **Regresiones**: `test_traspaso_ui.py` 27/27 · `test_cotizador_precio_final.py`
  24 PASS · 0 errores JS en todas.
- **Visual**: `screenshots/cot_i18n_1_es.png`, `cot_i18n_2_en.png` y PDF real
  en inglés `screenshots/pdf_check/cot_i18n_propuesta_en.pdf` (2 páginas,
  revisado: todo traducido, IVA→VAT (16%), gemelos EN aplicados).
- `node --check` del JS ensamblado: OK. Build: `admin/index.html` +
  `public/admin.html` (config inyectada desde `00_CORE/config/plataforma.json`).

## 4. NOTAS / LIMITES

- El **cotizador SIMPLE** (legado, solo historial viejo) sigue solo en español.
- Los nombres de producto NO aparecen en el documento profesional (precio
  final único, decisión del dueño), así que no hizo falta traducirlos.
- Leyendas de fotos de producto (`fotos[].desc`): salen tal cual se escriban.
- La primera vez que se ponga EN conviene revisar los textos default EN
  (garantía/logística) por si el dueño quiere ajustar el tono.

## 5. MEJORA EN CALIENTE — TRADUCCIÓN AUTOMÁTICA (misma noche)

Tras probarlo, el dueño pidió que al darle clic a EN **los datos capturados en
español también se traduzcan solos** (nombre del proyecto, descripciones,
materiales…), que la edición posterior refleje el idioma original guardado, y
que **la captura se quede 100% en español** (sin campos «— inglés»: se
quitaron) — únicamente el visualizador/exportación cambia de idioma.

### Implementación
- `traduceESEN_()`: MyMemory (gratis, SÍ con CORS; `de=adis.remodelacion@gmail.com`
  sube la cuota a 50k chars/día) → gtx de Google de respaldo (mejor calidad
  pero **bloquea CORS en fetch de página** — verificado con curl vs Playwright).
  Sin red: devuelve el ES original; jamás bloquea la cotización.
- Cache `{src,dst}` por campo en `prop.traducciones` (persiste en `datos`):
  regenerar PDF del historial **no vuelve a llamar al traductor** (0 llamadas,
  verificado en test). Si el texto origen cambia → cache inválido →
  re-traducción con debounce 600 ms (`programaRetraduccion_` desde `scheduleProp`).
- Se traducen: proyecto, ubicación, otro tipo, área, materiales, descripción,
  especificaciones, formaPago/alcanceExtra personalizados y leyendas de fotos.
  **Nombres de persona (cliente/elaboró) NO se traducen.**
- Los exports **esperan** las traducciones: `aseguraTraducciones_()` en
  `descargarPDF`, `printProposal`, `sendProposalWhatsApp` y `pdfDesdeHistorial`
  (la cola `__trCola` serializa y cancela si el editor cambió de prop).

### Verificación
- `test_cotizador_i18n.py` reescrito — **17/17 PASS** (traductores simulados
  con page.route): A4 traduce datos capturados, A5 captura intacta en ES y sin
  campos EN, B2 cache persistido, B6 0 llamadas al traductor al reabrir,
  B7 editar re-traduce, 0 errores JS.
- Regresiones: traspaso 27/27 · precio final 24 PASS.
- **Real con red**: PDF EN con "Kitchen remodeling", "Carrara marble PVC
  panel, WPC baseboards", "Matte finish, invisible grout lines." — todo
  traducido por MyMemory; captura intacta en español; 0 errores JS
  (`screenshots/pdf_check/cot_i18n_propuesta_en.pdf`).

## 6. CALIDAD DE TRADUCCIÓN (segunda mejora en caliente)

El dueño reportó traducciones incorrectas ocasionales de MyMemory. Tres capas
para asegurar la calidad:

1. **Backend como proxy de Google** (nuevo endpoint `traducir` en `core.gs` →
   `apps-script.gs`): el endpoint gtx da mejor calidad pero **bloquea CORS
   desde el navegador** (verificado: curl sí, fetch de página no); desde Apps
   Script con `UrlFetchApp` no aplica CORS ni API key. **Requiere redeploy**:
   pedirá el permiso «Conectar con un servicio externo» (§1b de la guía).
   Hasta que se redeploye, el frontend cae solo a MyMemory (compatibilidad
   hacia atrás verificada en test B4).
2. **Correcciones de dominio** `CORRECCIONES_TRAD_` (regex por palabra) aplicadas
   tras cualquier traducción: lambrín→fluted wall panel, zócalos→baseboards,
   plafón→ceiling panel. Fácil de ampliar con lo que reporte el dueño.
3. **Revisión manual** 🧐: botón «Revisar traducción» (visible solo en EN) abre
   un panel con cada campo (ES original + EN editable); las correcciones se
   guardan con la cotización (`{src,dst,manual:true}`) y la máquina no las pisa
   mientras el origen no cambie.

Cadena final: backend Google → MyMemory → gtx directo → texto ES original.

### Verificación
- `test_cotizador_i18n.py` ampliado — **20/20 PASS**: backend consultado
  primero (B1), corrección manual aplicada e intocable (B2/B3), fallback a
  MyMemory sin endpoint (B4), manual persistida en datos y al reabrir (C2/C4).
- Regresiones: traspaso 27/27 · precio final 24 PASS · `node --check` del
  backend OK · artefacto regenerado con `concat_backend.py` (cambio aplicado
  en la fuente `00_CORE/backend/core.gs`, no solo en el artefacto).
- Respaldo: `backups/apps_script_pre_traductor_20261207.gs`.

## 7. DESPLIEGUE

Solo frontend (Pages): con el push a `main` el workflow publica `public/`.
**El backend NO cambió** — no requiere redeploy de Apps Script.
Pendiente del dueño (heredados): rotar `ADMIN_CLAVE` (GUIA_DESPLIEGUE §2) y
borrar el archivo «reparación» del editor de Apps Script.
