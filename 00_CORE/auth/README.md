# 00_CORE/auth — Autenticacion y autorizacion

**Estado: documentado (implementacion en los monolitos).**

- Backend: `apps-script.gs` login/logout/me (L780-797); token UUID 8h CacheService;
  limite 5 intentos/10 min.
- Frontend: `localStorage` `adis_admin_token`/`adis_admin_user` (migrado desde
  `sessionStorage` en la Etapa Móvil 2026-12-11 para que la PWA instalada no
  pierda la sesión al cerrarse; `leerSesionLocal()` migra el valor viejo).
  `manejarSesion()` re-login automatico si el servidor responde `TOKEN_INVALIDO`.
- Rol unico (admin plano). Endpoints publicos: login, logout, lead, track, reviews.

**Rotación de `ADMIN_CLAVE`: ✅ REALIZADA** (confirmada por el dueño el 2026-12-11).
La clave vive únicamente en Script Properties (modelo fail-closed). Para futuras
rotaciones: editar la property `ADMIN_CLAVE` + `60_DATA/credenciales.local.json`
(sin redeploy). Ver `00_CORE/backend/GUIA_DESPLIEGUE.md` §2 y `CONTEXTO_GLOBAL.md` §4.
