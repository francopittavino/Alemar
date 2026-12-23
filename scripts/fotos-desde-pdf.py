"""Saca las fotos de productos de las listas de precios en PDF de Alemar y las carga en la base.

Cada producto tiene en el PDF una página de ficha con "Código XXX" arriba y su foto grande.
La foto se asigna al producto con ese código (comparando solo letras y números).
No toca los productos que ya tienen fotos. Con --probar solo muestra qué haría.

Uso:  python -I scripts/fotos-desde-pdf.py [--probar] [--datos CARPETA] lista1.pdf lista2.pdf ...
      (CARPETA = datos de la app; por defecto %APPDATA%/alemar)
Requiere: pip install pymupdf
"""
import argparse
import os
import re
import sqlite3
import sys

import pymupdf

RE_CODIGO = re.compile(r'^C.digo\s+(\S+)\s*$')
MAX_FOTOS = 3


def norm(c: str) -> str:
    return re.sub(r'[^A-Z0-9]', '', c.upper())


def fotos_de_pdf(ruta: str):
    """{codigo: [(bytes, ext), ...]} de las páginas de ficha."""
    doc = pymupdf.open(ruta)
    res = {}
    for pag in doc:
        codigo = None
        for b in pag.get_text('blocks'):
            m = RE_CODIGO.match(b[4].strip())
            if m and b[1] < 160:  # el código de la ficha está en el encabezado
                codigo = m.group(1)
        if not codigo:
            continue
        vistas = set()
        for img in pag.get_image_info(xrefs=True):
            ancho = img['bbox'][2] - img['bbox'][0]
            if not img['xref'] or ancho < 150 or img['xref'] in vistas:  # fuera el logo y los íconos
                continue
            vistas.add(img['xref'])
            datos = doc.extract_image(img['xref'])
            res.setdefault(codigo, []).append((datos['image'], datos['ext']))
    return res


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument('pdfs', nargs='+')
    ap.add_argument('--datos', default=os.path.join(os.environ.get('APPDATA', ''), 'alemar'))
    ap.add_argument('--probar', action='store_true')
    a = ap.parse_args()

    db = sqlite3.connect(os.path.join(a.datos, 'alemar.db'))
    productos = {}
    for pid, codigo in db.execute('SELECT id, codigo FROM productos WHERE codigo IS NOT NULL AND activo = 1'):
        productos.setdefault(norm(codigo), pid)
    con_fotos = {r[0] for r in db.execute('SELECT DISTINCT producto_id FROM producto_fotos')}
    carpeta = os.path.join(a.datos, 'fotos')
    os.makedirs(carpeta, exist_ok=True)

    cargadas, sin_producto, ya = 0, [], 0
    for ruta in a.pdfs:
        for codigo, fotos in fotos_de_pdf(ruta).items():
            pid = productos.get(norm(codigo))
            if pid is None:
                sin_producto.append(codigo)
                continue
            if pid in con_fotos:
                ya += 1
                continue
            for i, (datos, ext) in enumerate(fotos[:MAX_FOTOS]):
                archivo = f'pdf-{norm(codigo).lower()}-{i + 1}.{"jpg" if ext == "jpeg" else ext}'
                if not a.probar:
                    with open(os.path.join(carpeta, archivo), 'wb') as f:
                        f.write(datos)
                    db.execute('INSERT INTO producto_fotos (producto_id, archivo, orden) VALUES (?, ?, ?)', (pid, archivo, i))
            con_fotos.add(pid)
            cargadas += 1
        print(f'{os.path.basename(ruta)}: listo')
    if not a.probar:
        db.commit()
    print(f'Productos con fotos nuevas: {cargadas}' + (' (prueba, no se guardó nada)' if a.probar else ''))
    print(f'Ya tenían fotos: {ya}')
    if sin_producto:
        print(f'Códigos del PDF que no están en el catálogo ({len(sin_producto)}): {", ".join(sin_producto)}')


if __name__ == '__main__':
    sys.exit(main())
