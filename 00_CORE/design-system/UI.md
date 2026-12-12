# UI — Guia del sistema de diseno

## Archivos
- `sitio-publico.css` (89 KB): CSS completo del sitio, extraido VERBATIM de `generar_web.py` en M1.
  El generador lo lee y minifica a `public/style.css`. NO editar a mano `public/style.css`.
- `admin.css`: estilos del **panel administrativo**. Fuente unica que incrusta
  `50_BUILD/build_admin.py` en `admin/index.html` → `public/admin.html`.
- `pwa/`: archivos de la **app instalable (PWA) del panel** (`manifest-admin.webmanifest`,
  `admin-sw.js` e `icons/` generados con `python 50_BUILD/generar_iconos_pwa.py`
  desde `public/LOGO ADIS normal.png`). Se copian a `public/` con
  `python 50_BUILD/build_admin.py --public` (o en el build completo).

## Mapa de contenidos del sitio publico (`sitio-publico.css`)
- Tokens `:root` (linea 1): `--gold #C5A059`, `--gold-light #E8D5A3`, `--black #0F0F0F`,
  `--dark #1A1A1A`, `--gray #2A2A2A`, `--light #F5F5F5`, `--white #FFFFFF`. Tipografia: Montserrat.
- Base y reset · header/topbar/mega-menu · heroes y breadcrumbs · tarjetas de
  producto/categoria · carruseles y lightbox · calculadora · modales · chatbot y
  buscador · tablas · formularios · badges · footer y bottom-nav · responsive.

## Panel admin (`admin.css`)
- Tokens `:root`: `--gold:#B08C3D`, `--gold-strong:#8A6D2F`, `--bg:#F6F3EC`,
  `--surface:#FFFFFF`, `--ink:#29241A`. Tema claro con acentos dorados.
- **Breakpoints del panel:**
  - `>1220px`: menu horizontal de escritorio (`nav.menu` con dropdowns).
  - `≤1220px`: hamburguesa `#menuToggle` + buscador `#menuSearchBtn` (Ctrl+K).
  - `≤1150px`: Cotizador apilado; vista previa plegable (`#pBtnPreview` / `.preview-abierta`).
  - `≤950px`: Inventario en 1 columna; al tocar producto baja a `#invPhoto`/kardex.
  - `≤768px` (**modo app celular**):
    - Barra inferior `#bottomNav` (Resumen · Gastos · ＋ Capturar · Cotizar · Menú)
      con hoja de captura rápida `#capturaSheet` y `env(safe-area-inset-bottom)`.
    - `#notice` como toast inferior (no tapa el header).
    - Todos los inputs a `16px` (evita auto-zoom de iOS); objetivos táctiles ≥44px.
    - Partidas `.item-row` y `.g-inv-fila` en tarjeta de 2 filas (producto a todo
      el ancho; cantidad/costo/borrar abajo).
    - Tablas con scroll interno (`.table-scroll`), KPIs `.pnl-cards` en 2 columnas.
    - Cotizador con barra adhesiva `#propMobileBar` (Guardar · WhatsApp · PDF).
  - `≤480px`: oculta `#userEmail` en el header.
- **PWA:** `manifest-admin.webmanifest` y `admin-sw.js` usan **`scope: './admin.html'`**
  para no interceptar el sitio público. El Service Worker solo cachea el cascarón
  estático (nunca `script.google.com` ni CDNs). Aviso post-login en
  `00_CORE/shared_js/admin_pwa.js` (prompt nativo en Android; guía visual en iOS).

## Reglas de uso
1. Dorado = acento (~10%); superficies neutras el resto.
2. Estilos del sitio publico → `sitio-publico.css`. Estilos del panel → `admin.css`.
   Nunca editar a mano `public/style.css`, `admin/index.html` ni `public/admin.html`.
3. Probar cambios del panel en escritorio (1440px) y celular (360px / 390px) con
   `python scripts/auditoria/test_panel_movil_pwa.py`.
