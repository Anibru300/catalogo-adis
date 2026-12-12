# RESUMEN DE SESIÓN — 2026-12-11

> **Etapa Móvil del Panel ADIS:** el panel ahora es una **app instalable (PWA)**
> con aviso de **"Instalar aplicación"** después del login (diálogo nativo en
> Android/Chrome y guía visual de 2 pasos en iPhone/Safari), sesión persistente
> al cerrar y reabrir la app, y **interfaz táctil completa para celular**
> (360–430 px) para capturar gastos, ingresos, ventas, cotizaciones, inventario
> y compras.
>
> Además: **limpieza de Apps Script** (diagnóstico temporal de `traducir` y
> endpoint one-time `reparar_esquema`) y documentación actualizada con la
> **rotación de `ADMIN_CLAVE` marcada como realizada**.
>
> **ESTADO AL CIERRE DEL DÍA: 100 % DESPLEGADO Y PROBADO POR EL DUEÑO.**
> Commit `445a04f` en `main` (GitHub Pages en vivo). El dueño pegó
> `admin/apps-script.gs`, creó **Nueva versión** (misma URL) y borró el archivo
> temporal del editor; se verificó en vivo (login OK, `reparar_esquema` retirado,
> `traducir` limpio, Control I/E 9/9, Traspaso 22/22, Gasto+Proveedor 7/7).
> **Prueba real en el celular del dueño: ✅ "Todo funcionó bien, las navegaciones
> correctas y hasta cierto punto es intuitiva".**
>
> Pruebas: **39/39** móvil+PWA · **20/20** cotizador i18n · **27/27** traspaso ·
> **21/21** movimientos · **12/12** kardex · **10/10** datalist · **19/19**
> regresión en vivo · **9/9** Control I/E en vivo · **22/22** traspaso en vivo ·
> **7/7** gasto+proveedor en vivo · Node **40/40 + 28/28 + 11/11** · 0 errores JS.

---

## 1. QUÉ SE PIDIÓ

1. Hacer la siguiente etapa de la mejora para celular: que tras entrar con
   usuario y contraseña aparezca una notificación / apartado para **instalar la
   aplicación en el celular**, de modo que el dueño pueda hacer sus ingresos,
   gastos, cotizaciones y todo el control de su negocio desde su teléfono.
2. Ayudar con la limpieza pendiente en Apps Script.
3. La rotación de `ADMIN_CLAVE` **ya la había hecho el dueño** → actualizar los
   documentos que aún la marcaban como pendiente.

---

## 2. APP INSTALABLE (PWA) + AVISO POST-LOGIN

### Archivos nuevos
- **`00_CORE/design-system/pwa/manifest-admin.webmanifest`**
  - `name`: "Panel ADIS · Administración" · `short_name`: "Panel ADIS".
  - **`scope: "./admin.html"`** y `start_url: "./admin.html?origen=pwa"`:
    la app y el Service Worker quedan limitados **exclusivamente al panel**; el
    sitio público jamás es interceptado y el enlace "← Página pública" se abre
    fuera de la ventana de la app.
  - `display: "standalone"` (pantalla completa, sin barra del navegador),
    `theme_color: "#0F0F0F"`, `background_color: "#F6F3EC"`.
  - **Atajos del ícono** (pulsación larga en Android): Nuevo gasto, Nueva
    cotización y Registrar ingreso (`?tab=expenses|proposal|cobros`).
- **`00_CORE/design-system/pwa/admin-sw.js`** (Service Worker)
  - Precache del cascarón (`admin.html`, manifest, logo normal e íconos) con
    caché versionada `adis-admin-v1`.
  - **Nunca** intercepta métodos distintos de `GET` ni dominios externos
    (`script.google.com`, traductores, CDNs): saldos, stock y folios siempre
    van a la red.
  - Navegación al panel: *network-first* (recibe despliegues nuevos al instante)
    con respaldo en caché si no hay señal.
- **`00_CORE/design-system/pwa/icons/`** + **`50_BUILD/generar_iconos_pwa.py`**
  - Íconos 192×192, 512×512, 512×512 *maskable* (zona segura 70 %) y 180×180
    (`apple-touch-icon`), generados con Pillow desde **`LOGO ADIS normal.png`**
    sobre fondo `#060606`. Usan el logo permanente (no el navideño), así no hay
    que cambiar el ícono de la app en enero.
- **`00_CORE/shared_js/admin_pwa.js`** (parte 4 del `MANIFIESTO` de `build_admin.py`)
  - Registra el SW con `{ scope: './admin.html' }`.
  - **`ofrecerInstalacionPWA()`** se dispara desde `enterApp()` tras login o
    restauración de sesión:
    - **Android / Chrome / Edge:** captura `beforeinstallprompt` y muestra la
      tarjeta *"📱 Lleva tu negocio en el bolsillo"* con **[Instalar aplicación]**
      (abre el diálogo nativo) y **"Ahora no"** (lo guarda en
      `localStorage.adis_pwa_aviso_cerrado` para no interrumpir en cada login).
    - **iPhone / iPad (Safari o Chrome iOS):** Apple no permite abrir el diálogo
      por código; el aviso abre una guía visual de 3 pasos con íconos:
      **Compartir ⎋ → "Agregar a pantalla de inicio" → Agregar**.
    - **Modo `standalone`:** si ya se abrió como app, no muestra el aviso.
    - Botón permanente **"📲 Instalar aplicación"** en **Ayuda** por si se cerró
      el aviso y se quiere instalar después.
    - Lee `?tab=` de la URL al entrar para abrir directo la sección del atajo.

### Sesión persistente (`00_CORE/shared_js/admin_core.js`)
- `adis_admin_token` y `adis_admin_user` migran de `sessionStorage` a
  **`localStorage`** (`leerSesionLocal()` / `guardarSesionLocal()`), con
  migración automática del valor viejo. En iOS, `sessionStorage` se borraba al
  cerrar la app instalada y obligaba a entrar de nuevo cada vez.
- La seguridad no cambia: el token sigue **expirando en 8 h en el servidor**,
  `logout()` lo revoca en Apps Script y `manejarSesion()` manda al login si el
  servidor responde `TOKEN_INVALIDO`.

### Integración en el build
- `50_BUILD/build_admin.py --public`: ensambla `admin/index.html`, inyecta
  `00_CORE/config/plataforma.json` en `public/admin.html` y copia los 6 archivos
  PWA a `public/` **sin necesidad de tener montada la unidad `G:`** (Drive).
- `10_SITIO_PUBLICO/sitio/build.py` ahora llama a `build_admin.py --public`
  (misma salida que antes para el sitio completo).

---

## 3. MEJORA TÁCTIL Y RESPONSIVE DEL PANEL (360–430 px)

Auditoría previa con Playwright a 360×800 y 430×932: había 144 px de padding
horizontal anidado (solo 216 px útiles), inputs a 14.4 px (zoom automático en
iOS), partidas con el nombre del producto aplastado a 31 px, tablas de OC que
ensanchaban la página a 518 px, y formularios que abrían fuera de la pantalla.

Cambios aplicados (todo en fuentes modulares; escritorio >1220 px intacto):

1. **Navegación inferior `#bottomNav`** (solo ≤768 px):
   - **Resumen** · **Gastos** · **＋ Capturar** (botón central dorado que abre la
     hoja `#capturaSheet`: *Nueva venta · Registrar ingreso/cobro · Registrar
     gasto · Nueva cotización · Entrada/salida de material*) · **Cotizar** · **Menú**.
   - Respeta `env(safe-area-inset-bottom)` (iPhones con notch / barra de gestos).
   - Menú móvil tipo acordeón (un solo grupo abierto a la vez) y botón **🔍** en
     el header para abrir el buscador Ctrl+K con el dedo.
2. **Avisos `#notice` como toast inferior:** ya no tapan el botón ☰ del header y
   se ven junto al pulgar. `confirma()` ahora tiñe de rojo pulsante el botón
   pulsado **sin cambiar su texto** (evita deformar filas de tablas).
3. **Legibilidad y táctil:**
   - Todos los `input, select, textarea` a **16 px** en ≤768 px (elimina el
     auto-zoom de iOS) y `inputmode="decimal"` en montos/cantidades/precios.
   - Botones, chips, buscador y acciones con área táctil **≥44 px**.
   - Paddings compactos (~326 px útiles en 360 px) y KPIs `.pnl-cards` en
     **2 columnas** con montos en una sola línea.
4. **Partidas multi-producto (`.item-row` en Ventas y Movimientos, `.g-inv-fila`
   en Gastos→Inventario):** tarjeta de 2 filas — producto a todo el ancho arriba;
   cantidad, costo y borrar (46 px) abajo. Corregida también la cuadrícula de
   salida/ajuste (3 elementos en plantilla de 4 columnas).
5. **Tablas y gráficas:** `.table-scroll` en Órdenes de Compra, Recepción,
   Alertas (Resumen/P&L) y Retiros agrupados; anchos inline de filtros anulados
   en móvil para envolver en 2 columnas; contención de `<canvas>` para que
   Analytics/Control I/E no desborden; `overflow-x: clip` como red de seguridad.
6. **Inventario:** al tocar un producto (≤950 px) baja suavemente a la ficha y
   kardex; `showAdjustForm()` (±) y `showProductForm()` desplazan el formulario
   a la vista.
7. **Cotizador:**
   - Barra adhesiva inferior `#propMobileBar`: **[💾 Guardar] [🟢 WhatsApp] [⬇️ PDF]**.
   - Vista previa plegable (**👁️ Vista previa / ✏️ Editar**) con documento fluido
     en pantalla (1–2 columnas en vez de 4 fijas, sin desbordamiento horizontal).
     La impresión y el PDF A4 siguen usando su render independiente intacto.
   - Botones **"📷 Tomar"** (`capture="environment"`) y **"🖼️ Galería"** en fotos
     del Cotizador y galería de Inventario (compresión 1280 px existente).

---

## 4. LIMPIEZA DE APPS SCRIPT

- **Respaldo previo:** `backups/apps_script_pre_limpieza_20261211.gs`.
- **`00_CORE/backend/core.gs` → `admin/apps-script.gs`** (regenerado con
  `python 50_BUILD/concat_backend.py`, `node --check` OK):
  1. **`traducir`:** eliminado el diagnóstico temporal `diag = {}`
     (`gtx_1`/`gtx_2`/`mymemory`) que devolvía `detalle` en el `ok:false`. Si
     todos los proveedores fallan, ahora registra `log_('traducir_error', ...)`
     en la hoja Log y responde `{ok:false}` limpio (el frontend ya tiene su
     propio respaldo).
  2. **`reparar_esquema`:** eliminado el handler one-time (post `70d8570`, usado
     una sola vez el 2026-09-13). El script `scripts/auditoria/reparar_esquema.py`
     se movió a `ARCHIVO_ADIS/scripts_oneoff/reparar_esquema.py` con nota de retiro.
  3. Se conservan `autorizarDrive()`, `probarTraductor()` y `admin_purge` intactos.
  - Sin cambios de esquema en Sheets ni permisos OAuth nuevos.
- **✅ DESPLEGADO Y VERIFICADO EN PRODUCCIÓN (noche del 2026-12-11):** el dueño
  pegó `admin/apps-script.gs`, publicó **Nueva versión** y eliminó el archivo
  suelto de reparación del editor. Verificado contra la URL `/exec` en vivo:
  login OK, `reparar_esquema` → `TIPO_DESCONOCIDO`, `traducir` OK sin `detalle`,
  `test_fase0_regresion.py` 19/19, `test_control_ie.py --api` 9/9,
  `test_traspaso_api.py` 22/22 y `test_gasto_proveedor_api.py` 7/7.

---

## 5. DOCUMENTACIÓN ACTUALIZADA (ROTACIÓN DE CLAVE ✅)

- Rotación de `ADMIN_CLAVE` marcada como **realizada (confirmado 2026-12-11)** en:
  `00_CORE/auth/README.md`, `00_CORE/CONTEXTO_GLOBAL.md` (§1, §4, §15),
  `docs/ADMIN_ARCHITECTURE.md`, `docs/RESUMEN_SESION_2026-12-07.md`,
  `docs/RESUMEN_SESION_2026-11-30.md` y `99_DOCUMENTACION/ANALISIS_DOCS_LEGACY.md`.
- `admin/GUIA_CONFIGURACION.md`: eliminada la instrucción obsoleta de clave
  hardcodeada (→ Script Properties), aclarado "Nueva implementación" (solo la
  primera vez; siempre **Nueva versión** para actualizar) y actualizada la ruta
  del repo y `plataforma.json`.
- `00_CORE/backend/GUIA_DESPLIEGUE.md`: estado actual del despliegue y nueva
  suite móvil. `00_CORE/design-system/UI.md` y `README.md`: breakpoints móviles
  y arquitectura PWA.

---

## 6. VERIFICACIÓN

| Prueba | Resultado |
|---|---|
| **`scripts/auditoria/test_panel_movil_pwa.py` (NUEVA)** | **39/39 PASS** (manifest/íconos, SW real con scope `./admin.html` sin cachear API, prompt Android, "Ahora no" + botón en Ayuda, guía iOS, standalone, sesión tras reload, 20 pestañas sin overflow a 360px, inputs ≥16px, táctil ≥44px, toast sin tapar menú, captura de gasto/ingreso/venta/traspaso/ajuste/OC/cotización) |
| Capturas visuales revisadas | `screenshots/movil_0_aviso_instalar.png`, `movil_0b_guia_ios.png`, `movil_1_resumen.png` … `movil_6_cotizador_preview.png` |
| `test_cotizador_i18n.py` | **20/20 PASS** |
| `test_traspaso_ui.py` / `test_movimientos_ui.py` / `test_kardex_ui.py` / `test_datalist_proveedores.py` | **27/27 · 21/21 · 12/12 · 10/10 PASS** |
| `test_cotizador_precio_final.py` / `test_pdf_historial.py` | **TODO PASS** |
| Harness Node (`run_etapa1.js`, `run_etapa2.js`, `run_cotizador_fix.js`) | **40/40 · 28/28 · 11/11 PASS** |
| Escritorio 1440×900 (`screenshots/desktop_check_1440.png`) | Sin cambios visuales (bottomNav oculto, menú horizontal, inputs 14.4px) |
| **`test_fase0_regresion.py` contra producción (solo lectura)** | **19/19 PASS** (login con la clave rotada + 16 pestañas + logout, 0 errores JS) |

---

## 7. PUESTA EN MARCHA — CHECKLIST FINAL (TODO COMPLETADO ✅)

- [x] **Paso 1 — Limpieza en Apps Script:** código pegado, **Nueva versión**
  publicada (misma URL `/exec`) y archivo temporal «reparación» borrado del
  editor. Verificado en vivo (ver §4 y §6).
- [x] **Paso 2 — Publicar el panel en internet:** commit `445a04f` pusheado a
  `main`; GitHub Pages sirviendo `admin.html`, `manifest-admin.webmanifest`,
  `admin-sw.js` e `icons/` (HTTP 200) y auditoría en vivo `AUDITORIA PASS`.
- [x] **Paso 3 — Instalar y probar en el celular:** probado por el dueño el
  2026-12-11. Navegación e instalación funcionando correctamente.

### Cómo usarla a diario (referencia rápida para el dueño)
1. Abrir el ícono **Panel ADIS** en la pantalla de inicio del celular (o entrar a
   `https://xn--adis-diseo-19a.com/admin.html`).
2. Usar la barra inferior: **Resumen · Gastos · ＋ Capturar · Cotizar · Menú**.
3. Si cierra el aviso de instalación en otro dispositivo, el botón **Instalar
   aplicación** queda disponible en la pestaña **Ayuda**.

---

## 8. ¿DÓNDE NOS QUEDAMOS Y POR DÓNDE CONTINUAR MAÑANA (2026-12-12)

**Punto de partida:** plataforma estable, repo limpio y al día con `main`, backend
en producción = `admin/apps-script.gs` del repo, y app móvil en uso por el dueño.
**No hay ningún despliegue ni corrección urgente pendiente.**

### Prioridad sugerida para retomar

1. **Escuchar el uso real del dueño en el celular (primero):**
   - El dueño comentó que es *"hasta cierto punto intuitiva"*: en la próxima
     sesión conviene preguntarle **qué paso le resultó menos claro** al capturar
     un gasto, una venta o una cotización desde el teléfono, y pulir ese flujo
     específico (textos, orden de campos o atajos) antes de agregar cosas nuevas.
2. **Fotos de cotizaciones en Google Drive (siguiente mejora funcional recomendada):**
   - **Situación actual:** al guardar una cotización, `quote` guarda `datos` JSON
     en Sheets **sin fotos** (límite de 50k caracteres por celda). Las fotos solo
     viven en `localStorage` (`adis_prop_draft`) del navegador que las creó. Si el
     dueño cotiza con fotos en el celular y abre el historial en la computadora
     (o al revés), el PDF del historial sale **sin fotos**.
   - **Objetivo:** reutilizar el patrón de `upload_foto` (Drive, carpeta propia
     `ADIS FOTOS COTIZACIONES`), guardar las URLs en `datos.fotos` al hacer
     `saveProposal()`, y que `pdfDesdeHistorial()` / `loadProposalFromQuote()`
     carguen esas URLs en cualquier dispositivo (con compresión 1280 px previa y
     respaldo local si falla la red).
   - **Nota técnica:** revisar `04_COTIZADOR/admin/cotizador_pro.js`
     (`fileToDataURL`, `saveProposal`, `pdfDesdeHistorial`, `aseguraTraducciones_`)
     y `00_CORE/backend/core.gs` (`upload_foto`, handler `quote`).
3. **Tareas de mantenimiento con fecha u opcionales (sin prisa):**
   - **Enero 2027:** revertir el logo navideño del sitio público al normal
     (paso a paso listo en `RESUMEN_SESION_2026-12-07.md` §10.4). El ícono de la
     app y el PDF de cotización **ya usan el logo normal**, no requieren cambio.
   - **Cotizador EN:** revisar el tono de los textos por defecto en inglés
     (garantía / logística) antes de enviar la primera propuesta formal a USA.
   - **Opcional:** regenerar los catálogos PDF del sitio público desde los datos
     actuales.
