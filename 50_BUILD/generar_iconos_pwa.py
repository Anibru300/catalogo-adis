#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Genera los iconos PNG de la PWA del panel a partir del logo permanente ADIS.

Usa `public/LOGO ADIS normal.png` (logo formal, sin decoracion de temporada)
sobre fondo oscuro #060606 para que el icono de la app no cambie al alternar
el logo navideño del sitio publico.

Salida: 00_CORE/design-system/pwa/icons/ (publicados a public/icons/ por build_admin.py --public)
Uso: python 50_BUILD/generar_iconos_pwa.py
"""
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / 'public' / 'LOGO ADIS normal.png'
OUT = ROOT / '00_CORE' / 'design-system' / 'pwa' / 'icons'
BG = (6, 6, 6)  # negro del fondo del logo ADIS


def componer(size: int, escala: float) -> Image.Image:
    """Logo centrado ocupando `escala` del ancho del lienzo cuadrado."""
    lienzo = Image.new('RGB', (size, size), BG)
    logo = Image.open(SRC).convert('RGB')
    ancho = int(round(size * escala))
    alto = int(round(logo.height * ancho / logo.width))
    logo = logo.resize((ancho, alto), Image.Resampling.LANCZOS)
    x = (size - ancho) // 2
    y = (size - alto) // 2
    lienzo.paste(logo, (x, y))
    return lienzo


def main():
    if not SRC.exists():
        raise SystemExit(f'No se encontro el logo fuente: {SRC}')
    OUT.mkdir(parents=True, exist_ok=True)
    # Zona segura maskable de Android = circulo central del 80%: 70% deja margen
    # para que ni las letras ni el monograma queden recortados en circulo/squircle.
    variantes = [
        ('admin-192.png', 192, 0.92),
        ('admin-512.png', 512, 0.92),
        ('admin-maskable-512.png', 512, 0.70),
        ('apple-touch-icon.png', 180, 0.90),
    ]
    for nombre, size, escala in variantes:
        destino = OUT / nombre
        componer(size, escala).save(destino, format='PNG', optimize=True)
        print(f'  {destino.relative_to(ROOT)} ({size}x{size})')


if __name__ == '__main__':
    main()
