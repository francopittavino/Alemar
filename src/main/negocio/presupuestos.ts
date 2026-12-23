import type { DatabaseSync } from 'node:sqlite'
import { leerConfig, precioContado, precioLista, r2, valorCuota, type ConfigPrecios } from './precios'

export interface ItemNuevo {
  producto_id?: number | null
  descripcion?: string | null // obligatoria si no hay producto
  cantidad: number
  precio_contado?: number | null // si falta, se usa el del producto
}

export interface PresupuestoNuevo {
  cliente_id?: number | null
  nombre_cliente?: string | null
  vehiculo?: string | null
  titulo?: string | null
  son_opciones: boolean
  descuento?: number | null
  nota?: string | null
  items: ItemNuevo[]
}

export interface PresupuestoCreado {
  id: number
  numero: number
  titulo: string | null
  cliente: string
  vehiculo: string | null
  son_opciones: boolean
  descuento: number
  items: { descripcion: string; codigo: string | null; cantidad: number; contado: number; lista: number; cuota: number }[]
  total_contado: number | null
  total_lista: number | null
  validez_dias: number
}

const hoy = (): string => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** Arma los ítems con precios resueltos, sin guardar nada (sirve para mostrar la vista previa). */
export function resolverItems(db: DatabaseSync, items: ItemNuevo[]) {
  const cfg = leerConfig<ConfigPrecios>(db, 'precios')
  return items.map((it, i) => {
    if (!(it.cantidad > 0)) throw new Error(`Ítem ${i + 1}: la cantidad tiene que ser mayor a 0`)
    if (it.producto_id != null) {
      const p = db
        .prepare('SELECT id, codigo, nombre, costo, iva FROM productos WHERE id = ? AND activo = 1')
        .get(it.producto_id) as { id: number; codigo: string | null; nombre: string; costo: number | null; iva: number } | undefined
      if (!p) throw new Error(`Ítem ${i + 1}: no existe el producto ${it.producto_id}`)
      const contado = it.precio_contado ?? precioContado(db, cfg, p.id)
      if (contado == null) throw new Error(`Ítem ${i + 1}: "${p.nombre}" no tiene precio cargado; indicá el precio`)
      return { producto_id: p.id, codigo: p.codigo, descripcion: p.nombre, cantidad: it.cantidad, contado, costo: p.costo, iva: p.iva }
    }
    if (!it.descripcion?.trim()) throw new Error(`Ítem ${i + 1}: falta el producto o la descripción`)
    if (it.precio_contado == null || it.precio_contado <= 0)
      throw new Error(`Ítem ${i + 1}: "${it.descripcion}" no está en la lista; hace falta su precio contado`)
    return { producto_id: null, codigo: null, descripcion: it.descripcion.trim(), cantidad: it.cantidad, contado: it.precio_contado, costo: null, iva: 21 }
  })
}

export function crearPresupuesto(db: DatabaseSync, p: PresupuestoNuevo): PresupuestoCreado {
  if (!p.items.length) throw new Error('El presupuesto necesita al menos un ítem')
  const cfg = leerConfig<ConfigPrecios>(db, 'precios')
  const items = resolverItems(db, p.items)
  const descuento = Math.min(100, Math.max(0, p.descuento ?? 0))
  const factor = 1 - descuento / 100

  let nombre = p.nombre_cliente?.trim() || 'Consumidor final'
  if (p.cliente_id != null) {
    const c = db.prepare('SELECT nombre FROM clientes WHERE id = ? AND activo = 1').get(p.cliente_id) as { nombre: string } | undefined
    if (!c) throw new Error(`No existe el cliente ${p.cliente_id}`)
    nombre = c.nombre
  }

  const totalContado = r2(items.reduce((s, i) => s + i.contado * i.cantidad, 0) * factor)

  db.exec('BEGIN')
  try {
    const { n } = db.prepare("SELECT COALESCE(MAX(numero), 0) + 1 AS n FROM operaciones WHERE tipo = 'presupuesto'").get() as { n: number }
    const op = db
      .prepare(
        `INSERT INTO operaciones (tipo, numero, fecha, cliente_id, nombre, vehiculo, titulo, modo_precio, descuento, total, son_opciones, estado, nota)
         VALUES ('presupuesto', ?, ?, ?, ?, ?, ?, 'contado', ?, ?, ?, 'abierto', ?)`
      )
      .run(n, hoy(), p.cliente_id ?? null, nombre, p.vehiculo ?? null, p.titulo ?? null, descuento, totalContado, p.son_opciones ? 1 : 0, p.nota ?? null)
    const ins = db.prepare(
      `INSERT INTO operacion_items (operacion_id, producto_id, codigo, descripcion, cantidad, precio_contado, precio_unitario, costo, iva)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    for (const i of items) ins.run(op.lastInsertRowid, i.producto_id, i.codigo, i.descripcion, i.cantidad, i.contado, i.contado, i.costo, i.iva)
    db.exec('COMMIT')

    const filas = items.map((i) => {
      const contado = r2(i.contado * i.cantidad * factor)
      const lista = precioLista(cfg, contado)
      return { descripcion: i.descripcion, codigo: i.codigo, cantidad: i.cantidad, contado, lista, cuota: valorCuota(cfg, lista) }
    })
    const sumar = !p.son_opciones || items.length < 2
    return {
      id: Number(op.lastInsertRowid),
      numero: n,
      titulo: p.titulo ?? null,
      cliente: nombre,
      vehiculo: p.vehiculo ?? null,
      son_opciones: p.son_opciones,
      descuento,
      items: filas,
      total_contado: sumar ? totalContado : null,
      total_lista: sumar ? filas.reduce((s, f) => s + f.lista, 0) : null,
      validez_dias: cfg.validezPresupuesto
    }
  } catch (e) {
    db.exec('ROLLBACK')
    throw e
  }
}
