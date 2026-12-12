#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Ensambla admin/index.html desde la plantilla y las partes modulares (M4).

Partes (en orden de concatenacion — respeta el orden original del script):
  ver MANIFIESTO abajo. Salida byte-identica al monolito original.

Uso:
  python 50_BUILD/build_admin.py            -> genera admin/index.html
  python 50_BUILD/build_admin.py --public   -> ademas inyecta config de
      00_CORE/config/plataforma.json, escribe public/admin.html y copia los
      archivos PWA (manifest, SW e iconos) a public/ (sin requerir Drive).
"""
import json
import pathlib
import re
import shutil
import sys

ROOT = pathlib.Path(__file__).resolve().parents[1]
PLANTILLA = ROOT / 'admin' / 'plantilla.html'
SALIDA = ROOT / 'admin' / 'index.html'
PWA_SRC = ROOT / '00_CORE' / 'design-system' / 'pwa'

# (ruta relativa al repo). El ORDEN es funcional: los statements de nivel
# superior (state/lets/addEventListener) deben ejecutarse en este orden.
MANIFIESTO = [
    '00_CORE/shared_js/admin_core.js',
    '08_RESULTADOS/admin/dashboard.js',
    '00_CORE/shared_js/admin_nav.js',
    '00_CORE/shared_js/admin_pwa.js',
    '09_MARKETING/admin/flujo.js',
    '09_MARKETING/admin/estadisticas.js',
    '03_COMERCIAL/admin/comercial.js',
    '04_COTIZADOR/admin/cotizador_simple.js',
    '04_COTIZADOR/admin/cotizador_pro.js',
    '09_MARKETING/admin/resenas.js',
    '01_EXISTENCIAS/admin/existencias.js',
    '02_COMPRAS/admin/compras.js',
    '05_PROYECTOS/admin/proyectos.js',
    '06_VENTAS_COBROS/admin/ventas.js',
    '07_GASTOS_PAGOS/admin/gastos.js',
    '08_RESULTADOS/admin/resultados.js',
    '11_SISTEMA/admin/sistema.js',
]

# Archivos estaticos de la PWA que se copian tal cual a public/
PWA_ARCHIVOS = [
    'manifest-admin.webmanifest',
    'admin-sw.js',
    'icons/admin-192.png',
    'icons/admin-512.png',
    'icons/admin-maskable-512.png',
    'icons/apple-touch-icon.png',
]


def ensamblar():
    css = (ROOT / '00_CORE' / 'design-system' / 'admin.css').read_bytes().decode('utf-8')
    js = ''.join((ROOT / rel).read_bytes().decode('utf-8') for rel in MANIFIESTO)
    html = PLANTILLA.read_bytes().decode('utf-8')
    assert '/*__ADMIN_CSS__*/' in html and '/*__ADMIN_JS__*/' in html, 'plantilla sin marcadores'
    html = html.replace('/*__ADMIN_CSS__*/', css, 1).replace('/*__ADMIN_JS__*/', js, 1)
    SALIDA.write_bytes(html.encode('utf-8'))  # bytes: preserva CRLF
    print(f'admin/index.html ensamblado ({len(MANIFIESTO)} partes + CSS)')


def publicar():
    """Copia admin/index.html a public/admin.html con config inyectada + PWA."""
    config = json.loads((ROOT / '00_CORE' / 'config' / 'plataforma.json').read_text(encoding='utf-8'))
    admin_html = SALIDA.read_bytes().decode('utf-8')
    admin_html = re.sub(r"(API_URL:\s*')[^']*(')", lambda m: m.group(1) + config['url_backend'] + m.group(2), admin_html, count=1)
    admin_html = re.sub(r"(WHATSAPP:\s*')[^']*(')", lambda m: m.group(1) + config['whatsapp'] + m.group(2), admin_html, count=1)
    destino_public = ROOT / 'public'
    destino_public.mkdir(parents=True, exist_ok=True)
    (destino_public / 'admin.html').write_bytes(admin_html.encode('utf-8'))
    print('admin.html copiado al sitio (config inyectada desde 00_CORE/config/plataforma.json)')

    for rel in PWA_ARCHIVOS:
        origen = PWA_SRC / rel
        if not origen.exists():
            raise FileNotFoundError(f'Falta archivo PWA: {origen} (corre 50_BUILD/generar_iconos_pwa.py)')
        destino = destino_public / rel
        destino.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(origen, destino)
    print(f'PWA del panel publicada ({len(PWA_ARCHIVOS)} archivos -> public/)')


if __name__ == '__main__':
    ensamblar()
    if '--public' in sys.argv[1:]:
        publicar()
