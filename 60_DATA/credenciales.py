# -*- coding: utf-8 -*-
"""Credenciales locales para scripts de auditoria/datos (2026-11-30).

El repo es PUBLICO: la clave de admin NUNCA se escribe en el codigo.
Orden de lectura:
  1. Variables de entorno ADIS_USUARIO / ADIS_CLAVE
  2. 60_DATA/credenciales.local.json  {"usuario": "...", "clave": "..."}
     (ese archivo esta en .gitignore — vive solo en esta computadora)

Uso tipico en un script:
    import sys, pathlib
    sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / '60_DATA'))
    from credenciales import obtener
    USUARIO, CLAVE = obtener()
(los scripts que ya viven EN 60_DATA pueden hacer `from credenciales import obtener` directo)
"""
import json
import os
import sys
from pathlib import Path

_LOCAL = Path(__file__).resolve().parent / 'credenciales.local.json'


def obtener():
    u = os.environ.get('ADIS_USUARIO')
    c = os.environ.get('ADIS_CLAVE')
    if u and c:
        return u, c
    if _LOCAL.exists():
        d = json.loads(_LOCAL.read_text(encoding='utf-8'))
        return d['usuario'], d['clave']
    sys.exit('Faltan credenciales: crea 60_DATA/credenciales.local.json '
             '{"usuario": "...", "clave": "..."} o define las variables de '
             'entorno ADIS_USUARIO / ADIS_CLAVE.')
