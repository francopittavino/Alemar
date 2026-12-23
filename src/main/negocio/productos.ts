import type { DatabaseSync } from 'node:sqlite'
import { calcularContado, leerConfig, precioContado, precioLista, r2, stockActual, type ConfigPrecios } from './precios'
import { coincide } from './texto'

export interface FiltroProductos {
  texto?: string
  categoriaId?: number | null
  marca?: string | null
  proveedorId?: number | null
  estado?: 'todos' | 'con_stock' | 'sin_stock' | 'bajo_minimo' | 'sin_contar' | 'sin_costo' | 'precio_fijo' | 'combos' | 'deshabilitados'
}

export interface ProductoListado {
  id: number
  codigo: string | null
  nombre: string
  categoria: string | null
  categoria_id: number | null
  marca: string | null
  proveedor: string | null
  proveedor_id: number | null
  costo: number | null
  margen: number | null // el propio
  margen_efectivo: number | null // % real de ganancia sobre el costo con IVA
  precio_fijo: number | null
  contado: number | null
  lista: number | null
  stock: number | null
  stock_minimo: number | null
  es_combo: boolean
  activo: boolean
  precio_actualizado: string | null
  foto: string | null
}

export function listarProductos(db: DatabaseSync, f: FiltroProductos = {}): ProductoListado[] {
  const cfg = leerConfig<ConfigPrecios>(db, 'precios')
  const where: string[] = [f.estado === 'deshabilitados' ? 'p.activo = 0' : 'p.activo = 1']
  const vals: (string | number)[] = []
  if (f.categoriaId) (where.push('p.categoria_id = ?'), vals.push(f.categoriaId))
  if (f.marca) (where.push('lower(p.marca) = lower(?)'), vals.push(f.marca))
  if (f.proveedorId) (where.push('p.proveedor_id = ?'), vals.push(f.proveedorId))
  if (f.estado === 'combos') where.push('p.es_combo = 1')
  if (f.estado === 'sin_costo') where.push('p.costo IS NULL AND p.es_combo = 0')
  if (f.estado === 'precio_fijo') where.push('p.precio_fijo IS NOT NULL')
  if (f.estado === 'sin_contar') where.push('p.stock_inicial IS NULL AND p.es_combo = 0')
  const filas = db
    .prepare(
      `SELECT p.id, p.codigo, p.nombre, p.categoria_id, c.nombre AS categoria, p.marca, p.proveedor_id, pr.nombre AS proveedor,
              p.costo, p.iva, p.margen, c.margen AS margen_categoria, p.precio_fijo, p.stock_minimo, p.es_combo, p.activo,
              p.precio_actualizado, p.codigo_proveedor,
              (SELECT archivo FROM producto_fotos f WHERE f.producto_id = p.id ORDER BY orden, id LIMIT 1) AS foto
       FROM productos p LEFT JOIN categorias c ON c.id = p.categoria_id LEFT JOIN proveedores pr ON pr.id = p.proveedor_id
       WHERE ${where.join(' AND ')} ORDER BY c.nombre, p.nombre`
    )
    .all(...vals) as unknown as (Omit<ProductoListado, 'es_combo' | 'activo' | 'contado' | 'lista' | 'stock' | 'margen_efectivo'> & {
    iva: number
    margen_categoria: number | null
    es_combo: number
    activo: number
    codigo_proveedor: string | null
  })[]

  const res: ProductoListado[] = []
  for (const p of filas) {
    if (f.texto && !coincide([p.codigo, p.codigo_proveedor, p.nombre, p.marca, p.categoria, p.proveedor].join(' '), f.texto)) continue
    const contado = p.es_combo ? precioContado(db, cfg, p.id) : calcularContado(cfg, p)
    const stock = stockActual(db, p.id)
    if (f.estado === 'con_stock' && !(stock != null && stock > 0)) continue
    if (f.estado === 'sin_stock' && !(stock != null && stock <= 0)) continue
    if (f.estado === 'bajo_minimo' && !(stock != null && p.stock_minimo != null && stock < p.stock_minimo)) continue
    const costoIva = p.costo == null ? null : p.costo * (1 + p.iva / 100)
    res.push({
      id: p.id,
      codigo: p.codigo,
      nombre: p.nombre,
      categoria: p.categoria,
      categoria_id: p.categoria_id,
      marca: p.marca,
      proveedor: p.proveedor,
      proveedor_id: p.proveedor_id,
      costo: p.costo,
      margen: p.margen,
      margen_efectivo: contado != null && costoIva ? r2((contado / costoIva - 1) * 100) : null,
      precio_fijo: p.precio_fijo,
      contado,
      lista: contado == null ? null : precioLista(cfg, contado),
      stock,
      stock_minimo: p.stock_minimo,
      es_combo: !!p.es_combo,
      activo: !!p.activo,
      precio_actualizado: p.precio_actualizado,
      foto: p.foto
    })
  }
  return res
}

export interface Catalogos {
  categorias: { id: number; nombre: string; margen: number | null; productos: number }[]
  marcas: string[]
  proveedores: { id: number; nombre: string; bonificacion: number; lista_con_iva: boolean }[]
}

export function catalogos(db: DatabaseSync): Catalogos {
  return {
    categorias: db
      .prepare(
        `SELECT c.id, c.nombre, c.margen, (SELECT count(*) FROM productos p WHERE p.categoria_id = c.id AND p.activo = 1) AS productos
         FROM categorias c ORDER BY c.nombre`
      )
      .all() as unknown as Catalogos['categorias'],
    marcas: (
      db.prepare(`SELECT DISTINCT marca FROM productos WHERE activo = 1 AND marca IS NOT NULL AND marca <> '' ORDER BY marca`).all() as {
        marca: string
      }[]
    ).map((m) => m.marca),
    proveedores: (
      db.prepare('SELECT id, nombre, bonificacion, lista_con_iva FROM proveedores WHERE activo = 1 ORDER BY nombre').all() as {
        id: number
        nombre: string
        bonificacion: number
        lista_con_iva: number
      }[]
    ).map((p) => ({ ...p, lista_con_iva: !!p.lista_con_iva }))
  }
}

export function crearProveedor(db: DatabaseSync, nombre: string): number {
  const n = nombre.trim()
  if (!n) throw new Error('Poné el nombre del proveedor.')
  const existe = db.prepare('SELECT id FROM proveedores WHERE lower(nombre) = lower(?) AND activo = 1').get(n) as { id: number } | undefined
  if (existe) return existe.id
  return Number(db.prepare('INSERT INTO proveedores (nombre) VALUES (?)').run(n).lastInsertRowid)
}

export interface DatosProducto {
  id?: number
  codigo: string | null
  nombre: string
  categoria_id: number | null
  marca: string | null
  proveedor_id: number | null
  costo: number | null
  iva: number
  margen: number | null
  precio_fijo: number | null
  stock_minimo: number | null
  activo: boolean
}

export function obtenerProducto(db: DatabaseSync, id: number): DatosProducto & { stock_inicial: number | null; es_combo: boolean } {
  const p = db
    .prepare(
      `SELECT id, codigo, nombre, categoria_id, marca, proveedor_id, costo, iva, margen, precio_fijo, stock_minimo, stock_inicial, activo, es_combo
       FROM productos WHERE id = ?`
    )
    .get(id) as (Omit<DatosProducto, 'activo'> & { stock_inicial: number | null; es_combo: number; activo: number }) | undefined
  if (!p) throw new Error('No existe ese producto.')
  return { ...p, activo: !!p.activo, es_combo: !!p.es_combo }
}

export function guardarProducto(db: DatabaseSync, d: DatosProducto): number {
  const nombre = d.nombre?.trim()
  if (!nombre) throw new Error('El producto necesita un nombre.')
  const codigo = d.codigo?.trim() || null
  if (codigo) {
    const otro = db.prepare('SELECT id FROM productos WHERE upper(codigo) = upper(?) AND activo = 1 AND id <> ?').get(codigo, d.id ?? 0)
    if (otro) throw new Error(`Ya hay otro producto con el código ${codigo}.`)
  }
  const vals = [codigo, nombre, d.categoria_id, d.marca?.trim() || null, d.proveedor_id, d.costo, d.iva ?? 21, d.margen, d.precio_fijo, d.stock_minimo, d.activo ? 1 : 0]
  if (d.id) {
    const antes = db.prepare('SELECT costo, precio_fijo FROM productos WHERE id = ?').get(d.id) as { costo: number | null; precio_fijo: number | null }
    db.prepare(
      `UPDATE productos SET codigo = ?, nombre = ?, categoria_id = ?, marca = ?, proveedor_id = ?, costo = ?, iva = ?, margen = ?,
       precio_fijo = ?, stock_minimo = ?, activo = ? WHERE id = ?`
    ).run(...vals, d.id)
    if (antes.costo !== d.costo || antes.precio_fijo !== d.precio_fijo) {
      db.prepare(`UPDATE productos SET precio_actualizado = datetime('now','localtime') WHERE id = ?`).run(d.id)
      db.prepare('INSERT INTO cambios_precio (producto_id, costo_antes, costo_despues, fijo_antes, fijo_despues) VALUES (?, ?, ?, ?, ?)').run(
        d.id,
        antes.costo,
        d.costo,
        antes.precio_fijo,
        d.precio_fijo
      )
    }
    return d.id
  }
  return Number(
    db
      .prepare(
        `INSERT INTO productos (codigo, nombre, categoria_id, marca, proveedor_id, costo, iva, margen, precio_fijo, stock_minimo, activo, precio_actualizado)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now','localtime'))`
      )
      .run(...vals).lastInsertRowid
  )
}

export function historialPrecios(db: DatabaseSync, productoId: number): {
  fecha: string
  origen: string
  costo_antes: number | null
  costo_despues: number | null
  contado_antes: number | null
  contado_despues: number | null
}[] {
  return db
    .prepare(
      `SELECT h.fecha, COALESCE(i.archivo, CASE i.tipo WHEN 'aumento' THEN 'Aumento en masa' END,
                       'Compra N° ' || o.numero || COALESCE(' · ' || o.nombre, ''), 'Cambio a mano') AS origen,
              h.costo_antes, h.costo_despues, h.contado_antes, h.contado_despues
       FROM cambios_precio h LEFT JOIN importaciones i ON i.id = h.importacion_id
       LEFT JOIN operaciones o ON o.id = h.operacion_id
       WHERE h.producto_id = ? ORDER BY h.fecha DESC, h.id DESC LIMIT 50`
    )
    .all(productoId) as never
}

export function guardarMargenCategoria(db: DatabaseSync, id: number, margen: number | null): void {
  db.prepare('UPDATE categorias SET margen = ? WHERE id = ?').run(margen, id)
}
