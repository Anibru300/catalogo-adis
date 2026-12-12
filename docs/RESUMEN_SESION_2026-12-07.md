# RESUMEN DE SESIÓN — 2026-12-07

> Cotizador profesional **bilingüe ES/EN**: toggle de idioma en el documento,
> textos libres con gemelo inglés opcional, idioma persistido por cotización
> (editable después sin pasos extra). Sin cambio de esquema en Sheets.
> Tests: **20/20** i18n (con traducción automática + revisión manual) ·
> **27/27** regresión traspaso/filtros · **24** PASS precio final ·
> PDF real EN generado · 0 errores JS.
>
> **Noche:** endpoint `traducir` desplegado y verificado end-to-end en
> producción (commit `0a5659d`) + logo navideño en sitio, icono móvil y login
> admin (commit `ea69cfe`).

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
~~**El backend NO cambió**~~ — **ACTUALIZACIÓN (noche, §8): el backend SÍ se
redeployó con el endpoint `traducir` en producción.**
Pendiente del dueño (heredados): ~~rotar `ADMIN_CLAVE`~~ ✅ **REALIZADO**
(confirmado por el dueño el 2026-12-11) y borrar el archivo «reparación» del
editor de Apps Script (incluido en la limpieza del 2026-12-11, ver
`RESUMEN_SESION_2026-12-11.md`).

## 8. DESPLIEGUE DEL BACKEND — ENDPOINT `traducir` (noche del 07→08)

Se pasó el endpoint `traducir` de la hoja de ruta (§6.1) a **producción**.
Commit `0a5659d` (push a `main`).

### Incidentes resueltos durante el deploy (orden real)
1. **Error «could not save» al ejecutar `probarTraductor`**: la función se
   había pegado rota en el editor — `encodeURIComponent` partido en dos líneas
   (`encodeURICompone`/`nt`). Se corrigió la fuente en `core.gs`.
2. **`UrlFetchApp.fetch` sin permiso**: falta el scope `script.external_request`.
   Se habilitó el manifiesto (`appsscript.json`) en el proyecto con `oauthScopes`
   (ojo: el scope de correo es `script.send_mail` con GUION BAJO; con puntos
   Google responde 400 invalid_scope). Primera corrida autorizó el permiso.
3. **gtx devuelve 429 desde Apps Script**: rate-limit del endpoint gratuito a
   las IPs de Google. Se agregó **fallback a MyMemory dentro del backend**
   (reintento gtx → MyMemory → ok:false), con `fuente` en la respuesta.
4. **MyMemory: «Argumento no válido» en UrlFetchApp**: la pipe cruda de
   `langpair=es|en` no es URL válida para UrlFetchApp (navegador/curl la
   toleran). Fix: `langpair=es%7Cen`.
5. Login bloqueado durante la depuración (rate-limit 5 intentos/10 min por
   usuario): los intentos con curl fallaban por **codificación UTF-8 de la ñ**
   en la clave; con Python (`ensure_ascii=False` + charset=utf-8) el login
   pasó. Las credenciales y Script Properties siempre estuvieron bien.

### Estado verificado (end-to-end contra la URL /exec)
- Login: OK · `traducir`: OK vía MyMemory ("Kitchen remodel with WPC
  wainscoting"), texto largo OK, texto vacío → `traduccion:''` seguro.
- Diagnóstico temporal: `ok:false` incluye `detalle` con el error por
  proveedor (gtx_1/gtx_2/mymemory) — quitar cuando ya no haga falta.
- Manifiesto del proyecto: `oauthScopes` con spreadsheets/drive.file/
  send_mail/external_request (solo vive en el proyecto de Apps Script).
- Respaldo: `backups/apps_script_pre_traductor_20261207.gs`.

## 9. LOGO NAVIDEÑO (misma noche)

Commit `ea69cfe` (push a `main` → Pages publica solo `public/`).

- `public/LOGO ADIS.png` (512px) y `.webp` (320px) reemplazados por la versión
  navideña (`assets/logo de navidad.jpeg`, gorrito de Santa + guirnalda, fondo
  negro que integra con el tema oscuro #0F0F0F del sitio). Al conservar el
  nombre del archivo, **todas las páginas ES/EN, favicon, og:image y JSON-LD
  quedaron navideños sin regenerar HTML**.
- **Icono móvil**: al 2026-12-07 no había PWA ni manifest (el shortcut usaba el
  mismo PNG). **Actualización 2026-12-11**: ya existe PWA instalable del panel
  con íconos propios generados desde el logo permanente (`LOGO ADIS normal.png`),
  independientes del logo de temporada (ver `RESUMEN_SESION_2026-12-11.md`).
- Versión normal resguardada como `LOGO ADIS normal.png/.webp`: la usa el
  **PDF de cotización** (`cotizador_pro.js`, documento formal). El **login del
  panel admin** quedó navideño (a petición del dueño).
- `admin/index.html` y `public/admin.html` reensamblados
  (`50_BUILD/build_admin.py`).
- **Reversión en enero**: restaurar los archivos `LOGO ADIS normal.*` sobre
  `LOGO ADIS.png/.webp` (y revertir la línea del login en `plantilla.html` si
  se quiere normal ahí también). Ver §10.

## 10. PLAYBOOK — CÓMO LO HICIMOS Y CÓMO REVERTIR

### 10.1 Qué se logró hoy (checklist)
| # | Logro | Commit | Dónde se ve |
|---|-------|--------|-------------|
| 1 | Cotizador bilingüe ES/EN (mañana) | anteriores | Panel admin → Cotizador, toggle 🇲🇽/🇺🇸 |
| 2 | Traducción automática de datos capturados | anteriores | Al poner EN se traduce solo (MyMemory) |
| 3 | Revisión manual de traducción 🧐 | anteriores | Botón en el Cotizador (solo en EN) |
| 4 | **Endpoint `traducir` en el backend** | `0a5659d` | Cadena: backend Google → MyMemory → gtx directo → ES original |
| 5 | **Logo navideño** | `ea69cfe` | Sitio web, icono móvil, login admin |
| 6 | PDF de cotización con logo normal | — | Documento formal, sin gorrito de Santa |

### 10.2 Cómo está montado el traductor (para no perder el hilo)
```
Frontend cotizador (cotizador_pro.js)
  └─ POST {tipo:'traducir', token, texto}
       └─ Apps Script: doPost → 'traducir' (core.gs, línea ~1228)
            ├─ intento 1: gtx de Google  ──► 429 típico desde IPs de Google
            ├─ reintento gtx tras 800 ms
            └─ fallback: MyMemory (langpair=es%7Cen — la pipe VA CODIFICADA)
                 └─ éxito → {ok:true, traduccion, fuente:'mymemory'}
       └─ si ok:false → el frontend cae a su propio MyMemory/gtx (capa extra)
```
Textos que NO se traducen: nombres de persona (cliente/elaboró).

### 10.3 Cómo redeployar el backend (procedimiento estándar)
1. Editar la fuente en `00_CORE/backend/core.gs` (NUNCA solo el artefacto).
2. `python 50_BUILD/concat_backend.py` → regenera `admin/apps-script.gs`.
   Validar: `node --check` copiando el .gs a .js.
3. Copiar TODO `admin/apps-script.gs` y pegarlo en el editor de Apps Script
   (borrar lo anterior), Ctrl+S hasta que diga «Guardado».
4. Implementar → Administrar implementaciones → ✏️ → **Nueva versión** →
   Implementar (así la URL /exec NO cambia).
5. Si el código nuevo usa un permiso nuevo (p.ej. `UrlFetchApp`), la primera
   ejecución pedirá autorización: Revisar permisos → cuenta → Configuración
   avanzada → «Ir a... (no seguro)» → Permitir.
6. Verificar: correr `probarTraductor` del editor y leer la hoja `Log`
   (pestaña de la SPREADSHEET, no del editor); o probar el endpoint con login
   + POST `traducir` (script Python con UTF-8 limpio, ver §8 incidente 5).

### 10.4 CÓMO DEVOLVER EL LOGO NORMAL EN ENERO

**Sitio web + icono móvil** (desde la raíz del repo, Git Bash):
```bash
cd "C:\Users\Carlos\Desktop\Adis Diseño plataforma"
# 1. Restaurar los dos archivos que el sitio referencia
cp "public/LOGO ADIS normal.png"  "public/LOGO ADIS.png"
cp "public/LOGO ADIS normal.webp" "public/LOGO ADIS.webp"
# 2. (Opcional, recomendado) quitar la versión navideña del repo
git rm "assets/logo de navidad.jpeg"
# 3. Publicar: el workflow de GitHub Pages publica solo public/ al hacer push
git add -A && git commit -m "revert: logo normal (fin de temporada navideña)"
git push
```
Con eso, TODAS las páginas ES/EN, favicon, og:image, JSON-LD y el icono de
shortcut móvil vuelven a lo normal — **sin regenerar ningún HTML** (las
páginas referencian el archivo por nombre).

**Login del panel admin** (si también se quiere normal):
- `admin/plantilla.html` línea 19: cambiar `LOGO%20ADIS.webp` →
  `LOGO%20ADIS%20normal.webp` (y el fallback `.png` → `LOGO%20ADIS%20normal.png`)
- Reensamblar: `python 50_BUILD/build_admin.py` → copia `admin/index.html` a
  `public/admin.html` → commit + push.

**PDF de cotización**: ya usa el logo normal (`LOGO ADIS normal.*` en
`cotizador_pro.js`) — no tocar.

**Para la próxima temporada**: el archivo original sigue en
`assets/logo de navidad.jpeg` en el historial de git (commit `ea69cfe`) aunque
se borre de la rama — recuperar con `git show ea69cfe:"assets/logo de navidad.jpeg" > "logo de navidad.jpeg"`.

### 10.5 Pendientes heredados (no olvidar)
- ~~Rotar `ADMIN_CLAVE`~~ ✅ **REALIZADO** (confirmado 2026-12-11). Mantener la
  costumbre de rotarla periódicamente (GUIA_DESPLIEGUE §2): vive en Script
  Properties del proyecto — nunca en el repo.
- ~~Quitar el diagnóstico temporal del endpoint `traducir`~~ ✅ **HECHO en código
  el 2026-12-11** (ahora solo deja `log_('traducir_error', ...)` en la bitácora;
  se activa al pegar `admin/apps-script.gs` y redeployar).
- Borrar del editor de Apps Script cualquier archivo temporal de «reparación»
  (paso manual incluido en la guía del 2026-12-11).
