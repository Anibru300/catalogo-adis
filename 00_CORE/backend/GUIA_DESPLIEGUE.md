# Guía de despliegue del backend (Apps Script)

Fuente modular: `00_CORE/backend/core.gs` + `09_MARKETING/backend/analitica.gs`.
Artefacto a pegar: `admin/apps-script.gs` (regenerado con `python 50_BUILD/concat_backend.py`).

> ⚠️ La URL del webapp NO debe cambiar nunca. Si cambia, actualizar
> `00_CORE/config/plataforma.json` (`url_backend`) y redeployar el sitio.

## 1. Preparar el artefacto (en la PC, ya automatizado)

```bash
"C:\Users\Carlos\AppData\Local\Programs\Python\Python313\python" 50_BUILD/concat_backend.py
# Validar sintaxis (node no acepta .gs directo):
cp admin/apps-script.gs /tmp/check.js && node --check /tmp/check.js && echo OK
```

Debe imprimir `admin/apps-script.gs regenerado (2 partes, N lineas)` y `OK`.

## 1b. Permiso nuevo al redeploy (2026-12-07): solicitudes externas

El endpoint `traducir` (proxy ES→EN del cotizador) usa `UrlFetchApp` → Apps
Script pedirá autorizar el permiso **«Conectar con un servicio externo»**
(external_request) en el primer deploy después de este cambio. Es un clic extra
en la pantalla de autorización; sin él el panel sigue funcionando (la
traducción cae a MyMemory).

## 2. (OBLIGATORIO) Credenciales en Script Properties — modelo fail-closed

**Desde 2026-11-30 NO hay clave por defecto en el código** (el repo es público y
la clave original estuvo expuesta). Las credenciales viven ÚNICAMENTE en las
**Script Properties**; si `ADMIN_CLAVE` no existe, el login se rechaza siempre
(`NO_PERMITIDO` con instrucción). Cambiar una property toma efecto **inmediato,
sin redeploy** (se lee en cada ejecución).

1. Abre el proyecto Apps Script (desde la hoja de cálculo: **Extensiones > Apps Script**).
2. **Configuración del proyecto (⚙️) > Propiedades del script > Agregar propiedad**:
   | Propiedad | Valor |
   |---|---|
   | `ADMIN_USUARIO` | el usuario (ej. `Adis`) |
   | `ADMIN_CLAVE` | **clave fuerte, que no haya estado en el repo** |
3. Guarda. Entra al panel con la clave nueva para confirmar.
4. Actualiza `60_DATA/credenciales.local.json` (gitignored, solo en la PC local)
   con la misma clave — los ~40 scripts de `60_DATA/` y `scripts/auditoria/`
   la leen de ahí vía `60_DATA/credenciales.py` (o de las env vars
   `ADIS_USUARIO`/`ADIS_CLAVE`). NINGÚN script lleva ya la clave en el código.

**Para rotar la clave en el futuro:** edita la property `ADMIN_CLAVE` + el
archivo `credenciales.local.json`. Nada más (sin redeploy, sin tocar código).

## 3. Desplegar (misma URL)

1. En el editor Apps Script, borra **todo** el contenido del archivo y pega
   **todo** `admin/apps-script.gs`.
2. **Implementar > Administrar implementaciones > lápiz ✏️ (editar) > Versión: Nueva versión > Implementar.**
   - NUNCA uses "Nueva implementación" (cambia la URL y rompe sitio + panel + tests).
3. Verifica la URL: debe seguir siendo la de `plataforma.json`:
   `https://script.google.com/macros/s/AKfycbxq47t5I3eSqPmJ7zCnk47_RlHGfIwov8mcI1tJ92yNVvSsUXHU5Pe7DQ2Nx_h1wPP2/exec`

## 4. Verificación post-despliegue

```bash
cd scripts/auditoria
"C:\Users\Carlos\AppData\Local\Programs\Python\Python313\python" test_fase0_regresion.py
```
Debe dar **todas las comprobaciones PASS + 0 errores JS** (hace login real y recorre
las pestañas contra el backend desplegado). Los tests leen la clave de
`60_DATA/credenciales.local.json` (vía `60_DATA/credenciales.py`); si rotaste la clave,
solo actualiza ese archivo.

Suite adicional sin escrituras (UI móvil + PWA, backend simulado):
```bash
"C:\Users\Carlos\AppData\Local\Programs\Python\Python313\python" scripts/auditoria/test_panel_movil_pwa.py
```
Debe dar **39/39 PASS**.

## 5. Autorizaciones (si Google las pide)

Al implementar, Google pedirá autorizar el acceso a Sheets/Cache/Lock/Properties.
Usa la cuenta dueña de la hoja (`ing.carlosurbina300`). Si el proyecto pasó por
la pantalla de "app no verificada", usa **Avanzado > Ir a … (no seguro)** — es el
proyecto propio, no un tercero.

## Estado de este despliegue (actualizado 2026-12-11)

- **Credenciales:** fail-closed en Script Properties (sin fallback en código);
  rotación de `ADMIN_CLAVE` **completada** (confirmado por el dueño 2026-12-11).
- **Último despliegue en producción: 2026-12-11 (noche)** — incluye `traducir`
  (proxy Google → MyMemory) **ya sin diagnóstico temporal** (`detalle` retirado;
  registra `traducir_error` en Log) y **sin** el handler one-time `reparar_esquema`.
  El dueño pegó `admin/apps-script.gs`, creó **Nueva versión** (misma URL) y borró
  el archivo temporal de reparación del editor.
- **Verificación post-despliegue superada (2026-12-11):** `test_fase0_regresion.py`
  19/19 · `test_control_ie.py --api` 9/9 · `test_traspaso_api.py` 22/22 ·
  `test_gasto_proveedor_api.py` 7/7 · `auditoria_pdf_historial_prod.py` PASS.
  **El backend desplegado está 100 % al día con `core.gs` + `analitica.gs`.**
