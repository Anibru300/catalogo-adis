# 00_CORE/design-system — Sistema de diseno global

- **Sitio publico:** `sitio-publico.css` (leido y minificado por el generador a
  `public/style.css`). Tokens `:root`: `--gold:#C5A059 --gold-light:#E8D5A3
  --black:#0F0F0F --dark:#1A1A1A --gray:#2A2A2A --light:#F5F5F5 --white:#FFFFFF`;
  tipografia Montserrat.
- **Panel admin:** `admin.css` (ensamblado en `admin/index.html` por
  `50_BUILD/build_admin.py`). Incluye el modo app móvil (`≤768px`) y la PWA
  instalable en `pwa/` (ver `UI.md`).
