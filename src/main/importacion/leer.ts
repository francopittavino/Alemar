// Convierte lo que manda un proveedor (Excel, CSV, filas pegadas o PDF) en tablas de texto.
// No interpreta precios: eso lo hace el plan de importación con el mapeo de columnas que elige el usuario.
import { readFile } from 'node:fs/promises'
import { basename, extname } from 'node:path'
import * as XLSX from 'xlsx'
import { leerNumero, norm } from '../negocio/texto'

export type Celda = string | number | null

export interface Tabla {
  nombre: string // hoja, o "PDF"
  columnas: string[]
  filas: Celda[][]
}

export interface ArchivoLeido {
  archivo: string
  tablas: Tabla[]
}

// ---------- Planillas ----------

const PALABRAS_ENCABEZADO =
  /c[oó]d|art[ií]culo|descrip|producto|detalle|precio|costo|lista|contado|marca|rubro|categor|stock|importe|neto|iva|final/i

/** Busca la fila de encabezados entre las primeras; si no hay, inventa "Columna A", "Columna B"... */
function armarTabla(nombre: string, crudas: Celda[][]): Tabla | null {
  const filas = crudas
    .map((f) => f.map((c) => (typeof c === 'string' ? c.trim() || null : c ?? null)))
    .filter((f) => f.some((c) => c != null && c !== ''))
  if (!filas.length) return null
  const ancho = Math.max(...filas.map((f) => f.length))
  let iEnc = filas.slice(0, 15).findIndex(
    (f) => f.filter((c) => typeof c === 'string' && PALABRAS_ENCABEZADO.test(c) && c.length < 40).length >= 2
  )
  let columnas: string[]
  if (iEnc >= 0) {
    columnas = Array.from({ length: ancho }, (_, i) => String(filas[iEnc][i] ?? '').trim() || `Columna ${letra(i)}`)
  } else {
    iEnc = -1
    columnas = Array.from({ length: ancho }, (_, i) => `Columna ${letra(i)}`)
  }
  const datos = filas.slice(iEnc + 1).map((f) => Array.from({ length: ancho }, (_, i) => f[i] ?? null))
  return { nombre, columnas, filas: datos }
}

const letra = (i: number): string =>
  i < 26 ? String.fromCharCode(65 + i) : letra(Math.floor(i / 26) - 1) + String.fromCharCode(65 + (i % 26))

function leerPlanilla(buf: Buffer | string, tipo: 'buffer' | 'string', opciones: XLSX.ParsingOptions = {}): Tabla[] {
  const libro = XLSX.read(buf, { type: tipo, raw: false, cellDates: false, ...opciones })
  const tablas: Tabla[] = []
  for (const hoja of libro.SheetNames) {
    const crudas = XLSX.utils.sheet_to_json<Celda[]>(libro.Sheets[hoja], { header: 1, raw: true, defval: null })
    const t = armarTabla(hoja, crudas)
    if (t && t.filas.length) tablas.push(t)
  }
  return tablas
}

/** Filas copiadas de Excel (separadas por tabulador) o un CSV pegado. */
export function leerTexto(texto: string): Tabla[] {
  const limpio = texto.replace(/^\ufeff/, '')
  const primera = limpio.split(/\r?\n/, 1)[0] ?? ''
  const sep = primera.includes('\t') ? '\t' : (primera.match(/;/g)?.length ?? 0) >= (primera.match(/,/g)?.length ?? 0) ? ';' : ','
  const tablas = leerPlanilla(limpio, 'string', { FS: sep, raw: true } as XLSX.ParsingOptions)
  return tablas.map((t) => ({ ...t, nombre: 'Datos pegados' }))
}

// ---------- PDF ----------

interface Trozo {
  x: number
  y: number
  texto: string
}

const RE_PRECIO = /^\$\s*-?[\d.,]*\d$|^-?\d{1,3}([.,]\d{3})+([.,]\d{1,2})?$/
const RE_CODIGO = /^(?=.*\d)[A-Z0-9][A-Z0-9.\-/_]{2,29}$/i

/**
 * El código de un renglón: preferimos los que mezclan letras y números (DBN109, ETY7782).
 * Solo números vale si es largo y no parece un año (66029239999 sí; 2022 no).
 */
function elegirCodigo(trozos: Trozo[]): Trozo | undefined {
  const candidatos = trozos.filter((t) => RE_CODIGO.test(t.texto) && !RE_PRECIO.test(t.texto))
  return (
    candidatos.find((t) => /[A-Z]/i.test(t.texto)) ??
    candidatos.find((t) => /^\d{5,}$/.test(t.texto) && !/^(19|20)\d{2}((19|20)\d{2})?$/.test(t.texto))
  )
}

/**
 * Lee las listas en PDF que tienen una fila por producto: código, descripción y uno o más precios.
 * Agrupa el texto por renglón; un renglón con código y precio es un producto, y los renglones sin precio
 * pegados a él (descripciones en dos líneas) se suman a su descripción.
 */
async function leerPdf(buf: Buffer): Promise<Tabla[]> {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const tarea = getDocument({ data: new Uint8Array(buf), verbosity: 0 })
  const doc = await tarea.promise
  const productos: { codigo: string; descripcion: string; precios: { x: number; v: string }[] }[] = []
  const encabezados: { x: number; texto: string }[][] = []

  for (let n = 1; n <= doc.numPages; n++) {
    const pagina = await doc.getPage(n)
    const contenido = await pagina.getTextContent()
    const trozos: Trozo[] = []
    for (const it of contenido.items) {
      if (!('str' in it)) continue
      // Los íconos de las fuentes vienen como caracteres de uso privado: se descartan.
      const texto = it.str.replace(/[\uE000-\uF8FF\u0000-\u001F\u00AD]/g, '').trim()
      if (texto) trozos.push({ x: it.transform[4], y: it.transform[5], texto })
    }
    // Renglones: trozos a la misma altura (±2.5 pt), de arriba hacia abajo.
    const renglones: { y: number; trozos: Trozo[] }[] = []
    for (const t of trozos.sort((a, b) => b.y - a.y)) {
      const r = renglones.find((r) => Math.abs(r.y - t.y) <= 2.5)
      if (r) r.trozos.push(t)
      else renglones.push({ y: t.y, trozos: [t] })
    }
    renglones.forEach((r) => r.trozos.sort((a, b) => a.x - b.x))

    const anclas = renglones
      .map((r) => {
        const precios = r.trozos.filter((t) => RE_PRECIO.test(t.texto))
        const codigo = elegirCodigo(r.trozos)
        return precios.length && codigo ? { r, precios, codigo } : null
      })
      .filter((a) => a != null)
    if (!anclas.length) continue

    // Distancia típica entre productos, para saber qué renglones sueltos son parte de una descripción.
    const saltos = anclas
      .slice(1)
      .map((a, i) => anclas[i].r.y - a.r.y)
      .filter((d) => d > 0)
      .sort((a, b) => a - b)
    const salto = saltos.length ? saltos[Math.floor(saltos.length / 2)] : 20
    const cerca = Math.max(4, Math.min(12, salto * 0.45))

    const extra = new Map<(typeof anclas)[number], Trozo[][]>()
    for (const r of renglones) {
      if (anclas.some((a) => a.r === r)) continue
      if (r.trozos.some((t) => RE_PRECIO.test(t.texto))) continue
      let mejor: (typeof anclas)[number] | null = null
      for (const a of anclas) if (Math.abs(a.r.y - r.y) <= cerca && (!mejor || Math.abs(a.r.y - r.y) < Math.abs(mejor.r.y - r.y))) mejor = a
      if (!mejor) continue
      const limite = mejor.precios[0].x
      const partes = r.trozos.filter((t) => t.x < limite - 2)
      if (partes.length) extra.set(mejor, [...(extra.get(mejor) ?? []), partes])
    }

    for (const a of anclas) {
      const limite = a.precios[0].x
      const propios = a.r.trozos.filter((t) => t !== a.codigo && t.x < limite && !RE_PRECIO.test(t.texto))
      const lineas = [...(extra.get(a) ?? []), propios].map((ts) => ({ y: ts[0]?.y ?? a.r.y, ts }))
      lineas.sort((p, q) => q.y - p.y)
      const descripcion = lineas
        .flatMap((l) => l.ts.map((t) => t.texto))
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim()
      productos.push({ codigo: a.codigo.texto, descripcion, precios: a.precios.map((p) => ({ x: p.x, v: p.texto })) })
    }

    // Encabezados de las columnas de precio: lo escrito sobre ellas, arriba del primer producto.
    const primera = anclas[0]
    encabezados.push(
      renglones
        .filter((r) => r.y > primera.r.y && r.y - primera.r.y < 60)
        .flatMap((r) => r.trozos.filter((t) => !RE_PRECIO.test(t.texto) && !RE_CODIGO.test(t.texto)))
        .map((t) => ({ x: t.x, texto: t.texto }))
    )
  }
  await tarea.destroy()
  if (!productos.length) return []

  // Un producto puede aparecer varias veces (índice y ficha): queda el primero.
  const vistos = new Set<string>()
  const unicos = productos.filter((p) => {
    const k = p.codigo.toUpperCase()
    if (vistos.has(k)) return false
    vistos.add(k)
    return true
  })

  const cantPrecios = Math.max(...unicos.map((p) => p.precios.length))
  // Posición media de cada columna de precio, para ponerle nombre.
  const xs = Array.from({ length: cantPrecios }, (_, i) => {
    const v = unicos.filter((p) => p.precios.length === cantPrecios).map((p) => p.precios[i].x)
    return v.reduce((s, x) => s + x, 0) / Math.max(1, v.length)
  })
  const nombres = xs.map((x, i) => {
    const textos = encabezados
      .flat()
      .filter((t) => {
        const d = Math.abs(t.x - x)
        return d < 45 && xs.every((x2, j) => j === i || Math.abs(t.x - x2) > d)
      })
      .map((t) => t.texto)
    const unicosTxt = [...new Set(textos)].slice(0, 3).join(' ').trim()
    return unicosTxt || `Precio ${i + 1}`
  })

  return [
    {
      nombre: 'PDF',
      columnas: ['Código', 'Descripción', ...nombres],
      filas: unicos.map((p) => [
        p.codigo,
        p.descripcion,
        ...Array.from({ length: cantPrecios }, (_, i) => p.precios[i]?.v ?? null)
      ])
    }
  ]
}

// ---------- Entrada ----------

export async function leerArchivo(ruta: string): Promise<ArchivoLeido> {
  const ext = extname(ruta).toLowerCase()
  const buf = await readFile(ruta)
  let tablas: Tabla[]
  if (ext === '.pdf') tablas = await leerPdf(buf)
  else if (ext === '.csv' || ext === '.txt' || ext === '.tsv') tablas = leerTexto(buf.toString('utf8'))
  else tablas = leerPlanilla(buf, 'buffer')
  return { archivo: basename(ruta), tablas }
}

// ---------- Mapeo automático ----------

export type Campo = 'codigo' | 'nombre' | 'categoria' | 'marca' | 'costo' | 'contado' | 'lista' | 'stock'

/** Adivina qué es cada columna por su encabezado (y por el contenido, para el código). */
export function adivinarMapeo(t: Tabla): Partial<Record<Campo, number>> {
  const m: Partial<Record<Campo, number>> = {}
  const usar = (campo: Campo, i: number): void => {
    if (m[campo] == null && !Object.values(m).includes(i)) m[campo] = i
  }
  const reglas: [Campo, RegExp][] = [
    ['codigo', /c[oó]d|^art[ií]culo$|^sku$|^ref/],
    ['contado', /contado|efectivo|transferencia/],
    ['lista', /lista|cuotas|tarjeta|p\.?\s*v(ent)?a|p[uú]blico|final/],
    ['costo', /sin iva|costo|neto|mayorista|precio|importe/],
    ['nombre', /descrip|producto|detalle|art[ií]culo|nombre/],
    ['categoria', /categor|rubro|familia|l[ií]nea/],
    ['marca', /marca|fabricante/],
    ['stock', /stock|existencia|cantidad/]
  ]
  for (const [campo, re] of reglas) {
    const i = t.columnas.findIndex((c) => re.test(norm(c)))
    if (i >= 0) usar(campo, i)
  }
  // Sin encabezados: el código es la primera columna con valores tipo código; la descripción, la de texto más largo.
  if (m.codigo == null) {
    const i = t.columnas.findIndex((_, i) => t.filas.slice(0, 20).filter((f) => RE_CODIGO.test(String(f[i] ?? ''))).length >= 3)
    if (i >= 0) usar('codigo', i)
  }
  if (m.nombre == null) {
    const largos = t.columnas.map((_, i) => t.filas.slice(0, 20).reduce((s, f) => s + (typeof f[i] === 'string' && leerNumero(f[i]) == null ? String(f[i]).length : 0), 0))
    const i = largos.indexOf(Math.max(...largos))
    if (largos[i] > 0) usar('nombre', i)
  }
  if (m.costo == null && m.contado == null && m.lista == null) {
    const i = t.columnas.findIndex((_, i) => i !== m.codigo && t.filas.slice(0, 20).filter((f) => leerNumero(f[i]) != null).length >= 3)
    if (i >= 0) usar('costo', i)
  }
  return m
}

/** Categoría sugerida por el nombre del archivo: "Defensas - diciembre 2026.pdf" → "Defensas". */
export const categoriaDelArchivo = (archivo: string): string =>
  basename(archivo, extname(archivo))
    .split(/\s+[-–|]\s+/)[0]
    .trim()
