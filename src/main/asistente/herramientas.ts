import type Anthropic from '@anthropic-ai/sdk'
import type { DatabaseSync } from 'node:sqlite'
import { z } from 'zod'
import { leerConfig, precioContado, precioLista, stockActual, valorCuota, type ConfigPrecios } from '../negocio/precios'
import { crearPresupuesto, resolverItems } from '../negocio/presupuestos'
import { aplicarAumento, planAumento, type OpcionesAumento } from '../negocio/listas'
import { coincide, norm } from '../negocio/texto'
import {
  anularOperacion,
  buscarProveedores,
  calcularTotales,
  cambiarEstadoPresupuesto,
  datosParaEditar,
  guardarOperacion,
  listarOperaciones,
  mediosPago,
  obtenerOperacion,
  resumenInicio,
  saldoCliente,
  type DatosOperacion,
  type ItemOperacion,
  type PagoOperacion
} from '../negocio/operaciones'
import { crearProveedor, guardarProducto, obtenerProducto } from '../negocio/productos'
import * as cuentas from '../negocio/cuentas'

/** Pide al usuario que confirme una acción que modifica datos. Devuelve true si la aprueba. */
export type Confirmar = (accion: { titulo: string; detalle: string[] }) => Promise<boolean>

interface Herramienta<S extends z.ZodType> {
  nombre: string
  descripcion: string
  esquema: S
  /** Las que escriben en la base piden confirmación antes de ejecutarse. */
  escribe: boolean
  ejecutar: (db: DatabaseSync, input: z.infer<S>, confirmar: Confirmar) => Promise<unknown> | unknown
}

const def = <S extends z.ZodType>(h: Herramienta<S>): Herramienta<S> => h

const pesos = (n: number | null | undefined): string =>
  n == null ? '—' : '$' + Math.round(n).toLocaleString('es-AR')

const hoy = (): string => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
const FECHA = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe('YYYY-MM-DD, por defecto hoy')
const ITEM = z.object({
  producto_id: z.number().int().optional(),
  descripcion: z.string().optional(),
  cantidad: z.number().positive(),
  precio_contado: z.number().positive().optional().describe('Solo si el usuario indicó un precio distinto o el ítem no está en el catálogo')
})

function buscarId(db: DatabaseSync, tabla: 'categorias' | 'proveedores', nombre: string): number {
  const filas = db.prepare(`SELECT id, nombre FROM ${tabla}`).all() as { id: number; nombre: string }[]
  const f = filas.find((x) => norm(x.nombre) === norm(nombre)) ?? filas.find((x) => coincide(x.nombre, nombre))
  if (!f) throw new Error(`No encontré ${tabla === 'categorias' ? 'la categoría' : 'el proveedor'} "${nombre}". Hay: ${filas.map((x) => x.nombre).join(', ')}`)
  return f.id
}

/** Ítems de venta con el precio contado del catálogo (o el indicado). */
function itemsDe(db: DatabaseSync, items: z.infer<typeof ITEM>[]): ItemOperacion[] {
  return resolverItems(db, items).map((i) => ({ producto_id: i.producto_id, codigo: i.codigo, descripcion: i.descripcion, cantidad: i.cantidad, precio_contado: i.contado }))
}

/** Pagos por nombre de medio. Un único pago sin importe cubre el total. */
function pagosDe(db: DatabaseSync, pagos: { medio: string; importe?: number }[], total: number): PagoOperacion[] {
  const medios = mediosPago(db)
  return pagos.map((p) => {
    const m = medios.find((x) => norm(x.nombre) === norm(p.medio)) ?? medios.find((x) => coincide(x.nombre, p.medio))
    if (!m) throw new Error(`No hay un medio de pago "${p.medio}". Hay: ${medios.map((x) => x.nombre).join(', ')}`)
    if (p.importe == null && pagos.length > 1) throw new Error('Con varios pagos, indicá el importe de cada uno.')
    return { medio_id: m.id, importe: p.importe ?? total }
  })
}

const HERRAMIENTAS = [
  def({
    nombre: 'preguntar',
    descripcion:
      'Hacele una pregunta al usuario cuando te falta un dato para seguir. Se muestra con botones de opciones y un campo para escribir otra cosa. ' +
      'Usala SIEMPRE que tengas que preguntar algo (no escribas la pregunta como texto). Dale 2 a 5 opciones concretas y cortas, sacadas de los datos ' +
      '(ej: los productos que encontraste, los medios de pago, los clientes parecidos). La respuesta llega como resultado de esta herramienta.',
    esquema: z.object({
      pregunta: z.string().min(1).describe('Corta, una línea'),
      opciones: z.array(z.string().min(1).max(80)).min(2).max(5).describe('Respuestas posibles, cortas')
    }),
    escribe: false,
    ejecutar() {
      throw new Error('La pregunta la maneja el asistente.') // nunca se ejecuta: index.ts la intercepta
    }
  }),

  def({
    nombre: 'buscar_productos',
    descripcion:
      'Busca productos del catálogo por palabras (nombre, código, marca, categoría o vehículo). Todas las palabras tienen que aparecer. ' +
      'Devuelve precio contado (efectivo/transferencia), precio de lista (hasta 6 cuotas), valor de la cuota y stock. ' +
      'Probá variantes si no encontrás (ej: "hilux", "tapa hilux", "toyota"). Los precios son con IVA incluido.',
    esquema: z.object({
      texto: z.string().describe('Palabras a buscar, ej: "tapa rigida hilux"'),
      limite: z.number().int().min(1).max(60).optional().describe('Máximo de resultados (por defecto 25)')
    }),
    escribe: false,
    ejecutar(db, { texto, limite }) {
      const cfg = leerConfig<ConfigPrecios>(db, 'precios')
      const filas = db
        .prepare(
          `SELECT p.id, p.codigo, p.nombre, p.marca, c.nombre AS categoria FROM productos p
           LEFT JOIN categorias c ON c.id = p.categoria_id WHERE p.activo = 1`
        )
        .all() as { id: number; codigo: string | null; nombre: string; marca: string | null; categoria: string | null }[]
      const hallados = filas.filter((p) => coincide([p.codigo, p.nombre, p.marca, p.categoria].join(' '), texto))
      return {
        total_encontrados: hallados.length,
        productos: hallados.slice(0, limite ?? 25).map((p) => {
          const contado = precioContado(db, cfg, p.id)
          const lista = contado == null ? null : precioLista(cfg, contado)
          return {
            id: p.id,
            codigo: p.codigo,
            nombre: p.nombre,
            marca: p.marca,
            categoria: p.categoria,
            contado,
            lista,
            cuota: lista == null ? null : valorCuota(cfg, lista),
            stock: stockActual(db, p.id) ?? 'sin contar'
          }
        })
      }
    }
  }),

  def({
    nombre: 'buscar_clientes',
    descripcion: 'Busca clientes por nombre, teléfono, documento o localidad. Devuelve sus vehículos.',
    esquema: z.object({ texto: z.string() }),
    escribe: false,
    ejecutar(db, { texto }) {
      const filas = db
        .prepare('SELECT id, nombre, documento, condicion_iva, telefono, localidad FROM clientes WHERE activo = 1')
        .all() as { id: number; nombre: string; documento: string | null; condicion_iva: string; telefono: string | null; localidad: string | null }[]
      const veh = db.prepare('SELECT modelo, anio, patente FROM vehiculos WHERE cliente_id = ?')
      return filas
        .filter((c) => coincide([c.nombre, c.documento, c.telefono, c.localidad].join(' '), texto))
        .slice(0, 20)
        .map((c) => ({ ...c, vehiculos: veh.all(c.id) }))
    }
  }),

  def({
    nombre: 'ver_cliente',
    descripcion: 'Ficha completa de un cliente: datos, vehículos, saldo de cuenta corriente y sus últimas operaciones.',
    esquema: z.object({ cliente_id: z.number().int() }),
    escribe: false,
    ejecutar(db, { cliente_id }) {
      const c = db.prepare('SELECT * FROM clientes WHERE id = ?').get(cliente_id)
      if (!c) throw new Error(`No existe el cliente ${cliente_id}`)
      return {
        cliente: c,
        vehiculos: db.prepare('SELECT * FROM vehiculos WHERE cliente_id = ?').all(cliente_id),
        saldo_cuenta_corriente: saldoCliente(db, cliente_id),
        ultimas_operaciones: db
          .prepare(
            `SELECT id, tipo, numero, fecha, titulo, total, estado, anulada FROM operaciones
             WHERE cliente_id = ? ORDER BY fecha DESC, id DESC LIMIT 15`
          )
          .all(cliente_id)
      }
    }
  }),

  def({
    nombre: 'crear_cliente',
    descripcion:
      'Da de alta un cliente nuevo. Antes buscalo con buscar_clientes para no duplicarlo.',
    esquema: z.object({
      nombre: z.string().min(1),
      telefono: z.string().optional(),
      tipo_doc: z.enum(['CUIT', 'CUIL', 'DNI']).optional(),
      documento: z.string().optional(),
      condicion_iva: z
        .enum(['RI', 'MT', 'EX', 'CF'])
        .optional()
        .describe('RI responsable inscripto, MT monotributo, EX exento, CF consumidor final (por defecto)'),
      localidad: z.string().optional(),
      vehiculo: z.string().optional().describe('Modelo del vehículo, ej: "Toyota Hilux D/C 2020"')
    }),
    escribe: true,
    async ejecutar(db, c, confirmar) {
      const ok = await confirmar({
        titulo: 'Crear cliente',
        detalle: [
          c.nombre,
          [c.tipo_doc, c.documento].filter(Boolean).join(' '),
          c.condicion_iva ? `IVA: ${c.condicion_iva}` : '',
          c.telefono ? `Tel: ${c.telefono}` : '',
          c.localidad ?? '',
          c.vehiculo ? `Vehículo: ${c.vehiculo}` : ''
        ].filter(Boolean)
      })
      if (!ok) return { cancelado: true, mensaje: 'El usuario no confirmó la creación del cliente.' }
      db.exec('BEGIN')
      try {
        const r = db
          .prepare('INSERT INTO clientes (nombre, telefono, tipo_doc, documento, condicion_iva, localidad) VALUES (?, ?, ?, ?, ?, ?)')
          .run(c.nombre, c.telefono ?? null, c.tipo_doc ?? null, c.documento ?? null, c.condicion_iva ?? 'CF', c.localidad ?? null)
        if (c.vehiculo) db.prepare('INSERT INTO vehiculos (cliente_id, modelo) VALUES (?, ?)').run(r.lastInsertRowid, c.vehiculo)
        db.exec('COMMIT')
        return { cliente_id: Number(r.lastInsertRowid) }
      } catch (e) {
        db.exec('ROLLBACK')
        throw e
      }
    }
  }),

  def({
    nombre: 'agregar_vehiculo',
    descripcion: 'Agrega un vehículo a un cliente existente.',
    esquema: z.object({
      cliente_id: z.number().int(),
      modelo: z.string().min(1),
      anio: z.string().optional(),
      patente: z.string().optional()
    }),
    escribe: true,
    async ejecutar(db, v, confirmar) {
      const c = db.prepare('SELECT nombre FROM clientes WHERE id = ?').get(v.cliente_id) as { nombre: string } | undefined
      if (!c) throw new Error(`No existe el cliente ${v.cliente_id}`)
      const ok = await confirmar({ titulo: 'Agregar vehículo', detalle: [c.nombre, [v.modelo, v.anio, v.patente].filter(Boolean).join(' · ')] })
      if (!ok) return { cancelado: true }
      const r = db
        .prepare('INSERT INTO vehiculos (cliente_id, modelo, anio, patente) VALUES (?, ?, ?, ?)')
        .run(v.cliente_id, v.modelo, v.anio ?? null, v.patente ?? null)
      return { vehiculo_id: Number(r.lastInsertRowid) }
    }
  }),

  def({
    nombre: 'crear_presupuesto',
    descripcion:
      'Crea y guarda un presupuesto. Usá producto_id de buscar_productos; el precio sale solo del catálogo. ' +
      'Para algo que no está en el catálogo, mandá descripcion + precio_contado (solo si el usuario dio el precio). ' +
      'son_opciones=true cuando son alternativas para elegir (no se suman); false cuando es un combo que se suma. ' +
      'Se guarda directamente.',
    esquema: z.object({
      cliente_id: z.number().int().optional().describe('Si el cliente está cargado'),
      nombre_cliente: z.string().optional().describe('Si no está cargado; vacío = consumidor final'),
      vehiculo: z.string().optional(),
      titulo: z.string().optional().describe('Corto, ej: "Tapas rígidas · Toyota Hilux"'),
      son_opciones: z.boolean(),
      descuento: z.number().min(0).max(100).optional().describe('% sobre el total'),
      nota: z.string().optional(),
      items: z
        .array(
          z.object({
            producto_id: z.number().int().optional(),
            descripcion: z.string().optional(),
            cantidad: z.number().positive(),
            precio_contado: z.number().positive().optional().describe('Solo si el usuario indicó un precio distinto o el ítem no está en el catálogo')
          })
        )
        .min(1)
    }),
    escribe: true,
    async ejecutar(db, p, confirmar) {
      const cfg = leerConfig<ConfigPrecios>(db, 'precios')
      const items = resolverItems(db, p.items) // valida antes de mostrar la vista previa
      const f = 1 - (p.descuento ?? 0) / 100
      const cliente =
        p.cliente_id != null
          ? (db.prepare('SELECT nombre FROM clientes WHERE id = ?').get(p.cliente_id) as { nombre: string } | undefined)?.nombre
          : p.nombre_cliente
      const ok = await confirmar({
        titulo: `Presupuesto${p.titulo ? ' · ' + p.titulo : ''}`,
        detalle: [
          `Cliente: ${cliente || 'Consumidor final'}${p.vehiculo ? ' · ' + p.vehiculo : ''}`,
          ...items.map((i) => {
            const contado = i.contado * i.cantidad * f
            return `${i.cantidad !== 1 ? i.cantidad + ' × ' : ''}${i.descripcion}: contado ${pesos(contado)} · lista ${pesos(precioLista(cfg, contado))}`
          }),
          p.son_opciones && items.length > 1 ? 'Son opciones para elegir (sin total)' : `Total contado: ${pesos(items.reduce((s, i) => s + i.contado * i.cantidad, 0) * f)}`,
          p.descuento ? `Descuento: ${p.descuento}%` : '',
          p.nota ?? ''
        ].filter(Boolean)
      })
      if (!ok) return { cancelado: true, mensaje: 'El usuario no confirmó el presupuesto. Preguntale qué quiere cambiar.' }
      return crearPresupuesto(db, p)
    }
  }),

  def({
    nombre: 'editar_cliente',
    descripcion: 'Cambia datos de un cliente existente. Mandá solo los campos que cambian.',
    esquema: z.object({
      cliente_id: z.number().int(),
      nombre: z.string().min(1).optional(),
      telefono: z.string().optional(),
      email: z.string().optional(),
      tipo_doc: z.enum(['CUIT', 'CUIL', 'DNI']).optional(),
      documento: z.string().optional(),
      condicion_iva: z.enum(['RI', 'MT', 'EX', 'CF']).optional(),
      domicilio: z.string().optional(),
      localidad: z.string().optional(),
      nota: z.string().optional()
    }),
    escribe: true,
    ejecutar(db, { cliente_id, ...campos }) {
      if (!db.prepare('SELECT 1 FROM clientes WHERE id = ?').get(cliente_id)) throw new Error(`No existe el cliente ${cliente_id}`)
      const pares = Object.entries(campos).filter(([, v]) => v !== undefined)
      if (!pares.length) return { cambios: 0 }
      db.prepare(`UPDATE clientes SET ${pares.map(([k]) => `${k} = ?`).join(', ')} WHERE id = ?`).run(...pares.map(([, v]) => (v as string).trim() || null), cliente_id)
      return { cliente_id, cambios: pares.length }
    }
  }),

  def({
    nombre: 'guardar_producto',
    descripcion:
      'Da de alta un producto nuevo (sin producto_id) o cambia uno existente (con producto_id: mandá solo los campos que cambian). ' +
      'Antes de crear, buscalo con buscar_productos para no duplicarlo. ' +
      'El precio contado sale de costo + IVA + margen; si el negocio fija el precio a mano, usá precio_fijo (contado, con IVA). ' +
      'La categoría tiene que existir; el proveedor se crea si no existe.',
    esquema: z.object({
      producto_id: z.number().int().optional(),
      nombre: z.string().min(1).optional(),
      codigo: z.string().optional(),
      categoria: z.string().optional().describe('Nombre de la categoría, ej: "Tapas rígidas"'),
      marca: z.string().optional(),
      proveedor: z.string().optional(),
      costo: z.number().positive().nullable().optional().describe('Costo sin IVA'),
      iva: z.number().optional().describe('% de IVA, por defecto 21'),
      margen: z.number().nullable().optional().describe('% de ganancia propio; null = el de la categoría'),
      precio_fijo: z.number().positive().nullable().optional().describe('Precio contado fijo con IVA; null = calculado'),
      stock: z.number().min(0).optional().describe('Solo al crear: stock con el que arranca'),
      stock_minimo: z.number().min(0).nullable().optional(),
      habilitado: z.boolean().optional()
    }),
    escribe: true,
    ejecutar(db, p) {
      const categoriaId = p.categoria === undefined ? undefined : buscarId(db, 'categorias', p.categoria)
      let proveedorId: number | null | undefined
      if (p.proveedor !== undefined) {
        const pr = buscarProveedores(db, p.proveedor, 5).find((x) => norm(x.nombre) === norm(p.proveedor!))
        proveedorId = pr?.id ?? crearProveedor(db, p.proveedor.trim())
      }
      const base = p.producto_id
        ? obtenerProducto(db, p.producto_id)
        : { codigo: null, nombre: '', categoria_id: null, marca: null, proveedor_id: null, costo: null, iva: 21, margen: null, precio_fijo: null, stock_minimo: null, activo: true }
      if (!p.producto_id && !p.nombre) throw new Error('Para crear un producto hace falta el nombre.')
      const id = guardarProducto(db, {
        id: p.producto_id,
        codigo: p.codigo ?? base.codigo,
        nombre: p.nombre ?? base.nombre,
        categoria_id: categoriaId ?? base.categoria_id,
        marca: p.marca ?? base.marca,
        proveedor_id: proveedorId ?? base.proveedor_id,
        costo: p.costo === undefined ? base.costo : p.costo,
        iva: p.iva ?? base.iva,
        margen: p.margen === undefined ? base.margen : p.margen,
        precio_fijo: p.precio_fijo === undefined ? base.precio_fijo : p.precio_fijo,
        stock_minimo: p.stock_minimo === undefined ? base.stock_minimo : p.stock_minimo,
        activo: p.habilitado ?? base.activo
      })
      if (!p.producto_id && p.stock != null) db.prepare('UPDATE productos SET stock_inicial = ? WHERE id = ?').run(p.stock, id)
      const cfg = leerConfig<ConfigPrecios>(db, 'precios')
      const contado = precioContado(db, cfg, id)
      return { producto_id: id, creado: !p.producto_id, contado, lista: contado == null ? null : precioLista(cfg, contado), stock: stockActual(db, id) ?? 'sin contar' }
    }
  }),

  def({
    nombre: 'crear_venta',
    descripcion:
      'Registra una venta (descuenta stock y cobra). Dos formas: con desde_presupuesto_id pasa ese presupuesto a venta con los precios de hoy ' +
      '(si eran opciones, mandá items con lo que eligió el cliente); o con items, igual que en crear_presupuesto. ' +
      'modo_precio: "contado" (efectivo/transferencia) o "lista" (tarjeta en cuotas). ' +
      'pagos: medio por nombre (ej: "Efectivo", "Transferencia", "Mercado Pago 6 cuotas"); si hay un solo pago sin importe, cubre el total. ' +
      'Sin cliente cargado tiene que quedar pagada justa; con cliente cargado lo que falte queda en su cuenta corriente (pagos vacío = todo a cuenta). ' +
      'Si el usuario no dijo cómo paga, preguntá antes.',
    esquema: z.object({
      desde_presupuesto_id: z.number().int().optional(),
      cliente_id: z.number().int().optional(),
      nombre_cliente: z.string().optional(),
      vehiculo: z.string().optional(),
      modo_precio: z.enum(['contado', 'lista']),
      descuento: z.number().min(0).max(100).optional(),
      nota: z.string().optional(),
      items: z.array(ITEM).optional(),
      pagos: z.array(z.object({ medio: z.string(), importe: z.number().positive().optional() })),
      fecha: FECHA.optional()
    }),
    escribe: true,
    ejecutar(db, v) {
      let d: DatosOperacion
      if (v.desde_presupuesto_id) {
        const pr = db.prepare("SELECT tipo FROM operaciones WHERE id = ?").get(v.desde_presupuesto_id) as { tipo: string } | undefined
        if (pr?.tipo !== 'presupuesto') throw new Error(`No existe el presupuesto ${v.desde_presupuesto_id}`)
        d = datosParaEditar(db, v.desde_presupuesto_id, true)
        if (v.items?.length) d.items = itemsDe(db, v.items)
        if (v.cliente_id !== undefined) d.cliente_id = v.cliente_id
      } else {
        if (!v.items?.length) throw new Error('Faltan los productos de la venta.')
        d = {
          tipo: 'venta', fecha: hoy(), cliente_id: v.cliente_id ?? null, nombre: v.nombre_cliente ?? null, vehiculo: v.vehiculo ?? null,
          titulo: null, modo_precio: v.modo_precio, descuento: 0, son_opciones: false, nota: null, items: itemsDe(db, v.items), pagos: []
        }
      }
      d.modo_precio = v.modo_precio
      d.son_opciones = false
      if (v.descuento !== undefined) d.descuento = v.descuento
      if (v.nota) d.nota = v.nota
      if (v.vehiculo) d.vehiculo = v.vehiculo
      if (v.fecha) d.fecha = v.fecha
      const total = calcularTotales(db, d).total
      d.pagos = pagosDe(db, v.pagos, total)
      const r = guardarOperacion(db, d)
      const o = obtenerOperacion(db, r.id)
      return { id: r.id, numero: r.numero, total: o.totales.total, pagado: o.pagado, saldo: o.saldo }
    }
  }),

  def({
    nombre: 'crear_compra',
    descripcion:
      'Registra una compra a un proveedor (suma stock y, por defecto, actualiza el costo de los productos). ' +
      'costo = costo unitario SIN IVA. con_iva=true (factura A) suma el IVA al total. ' +
      'pagos: lo que se le pagó en el momento (medio por nombre); lo que falta queda en la cuenta del proveedor. Los combos no se compran.',
    esquema: z.object({
      proveedor: z.string().describe('Nombre del proveedor (se crea si no existe)'),
      comprobante: z.string().optional().describe('N° de factura o remito'),
      con_iva: z.boolean().optional().describe('Por defecto true'),
      actualizar_costos: z.boolean().optional().describe('Por defecto true'),
      items: z
        .array(z.object({ producto_id: z.number().int().optional(), descripcion: z.string().optional(), cantidad: z.number().positive(), costo: z.number().positive() }))
        .min(1),
      pagos: z.array(z.object({ medio: z.string(), importe: z.number().positive().optional() })).optional(),
      nota: z.string().optional(),
      fecha: FECHA.optional()
    }),
    escribe: true,
    ejecutar(db, c) {
      const pr = buscarProveedores(db, c.proveedor, 5).find((x) => norm(x.nombre) === norm(c.proveedor)) ?? buscarProveedores(db, c.proveedor, 1)[0]
      const proveedorId = pr?.id ?? crearProveedor(db, c.proveedor.trim())
      const prod = db.prepare('SELECT codigo, nombre FROM productos WHERE id = ?')
      const items: ItemOperacion[] = c.items.map((it, i) => {
        if (it.producto_id) {
          const p = prod.get(it.producto_id) as { codigo: string | null; nombre: string } | undefined
          if (!p) throw new Error(`Ítem ${i + 1}: no existe el producto ${it.producto_id}`)
          return { producto_id: it.producto_id, codigo: p.codigo, descripcion: p.nombre, cantidad: it.cantidad, precio_contado: it.costo }
        }
        if (!it.descripcion?.trim()) throw new Error(`Ítem ${i + 1}: falta el producto o la descripción`)
        return { producto_id: null, descripcion: it.descripcion.trim(), cantidad: it.cantidad, precio_contado: it.costo }
      })
      const d: DatosOperacion = {
        tipo: 'compra', fecha: c.fecha ?? hoy(), cliente_id: null, nombre: null, vehiculo: null, titulo: null, modo_precio: 'contado',
        descuento: 0, son_opciones: false, nota: c.nota ?? null, items, pagos: [], proveedor_id: proveedorId,
        comprobante: c.comprobante ?? null, con_iva: c.con_iva ?? true, actualizar_costos: c.actualizar_costos ?? true
      }
      const total = calcularTotales(db, d).total
      d.pagos = pagosDe(db, c.pagos ?? [], total)
      const r = guardarOperacion(db, d)
      const o = obtenerOperacion(db, r.id)
      return { id: r.id, numero: r.numero, proveedor: o.nombre, total: o.totales.total, pagado: o.pagado, queda_debiendo: o.saldo }
    }
  }),

  def({
    nombre: 'listar_operaciones',
    descripcion:
      'Lista ventas, presupuestos o compras, de la más nueva a la más vieja. ' +
      'estado: presupuestos abierto/vendido/perdido; ventas y compras con_saldo; anuladas para ver las anuladas. mes: YYYY-MM.',
    esquema: z.object({
      tipo: z.enum(['venta', 'presupuesto', 'compra']),
      estado: z.enum(['abierto', 'vendido', 'perdido', 'con_saldo', 'anuladas']).optional(),
      texto: z.string().optional().describe('Cliente, proveedor, vehículo, producto'),
      mes: z.string().regex(/^\d{4}-\d{2}$/).optional(),
      limite: z.number().int().min(1).max(50).optional()
    }),
    escribe: false,
    ejecutar(db, f) {
      return listarOperaciones(db, { tipo: f.tipo, texto: f.texto ?? '', mes: f.mes ?? null, estado: f.estado ?? '' })
        .slice(0, f.limite ?? 20)
        .map((o) => ({ id: o.id, numero: o.numero, fecha: o.fecha, nombre: o.nombre, vehiculo: o.vehiculo, resumen: o.resumen, total: o.total, saldo: o.saldo, estado: o.anulada ? 'anulada' : o.estado }))
    }
  }),

  def({
    nombre: 'ver_operacion',
    descripcion: 'Detalle de una venta, presupuesto o compra: ítems con precios, pagos, saldo y estado.',
    esquema: z.object({ operacion_id: z.number().int() }),
    escribe: false,
    ejecutar(db, { operacion_id }) {
      const o = obtenerOperacion(db, operacion_id)
      const { totales, ...resto } = o
      return {
        ...resto,
        items: totales.items.map((i) => ({ producto_id: i.producto_id, descripcion: i.descripcion, cantidad: i.cantidad, contado: i.contado_total, lista: i.lista_total, cuota: i.cuota })),
        comprobantes: db.prepare('SELECT tipo_cbte, punto_venta, numero, cae, estado FROM comprobantes WHERE operacion_id = ?').all(operacion_id)
      }
    }
  }),

  def({
    nombre: 'cambiar_estado_presupuesto',
    descripcion: 'Marca un presupuesto como perdido o lo reabre. (Para venderlo usá crear_venta con desde_presupuesto_id.)',
    esquema: z.object({ presupuesto_id: z.number().int(), estado: z.enum(['abierto', 'perdido']) }),
    escribe: true,
    ejecutar(db, { presupuesto_id, estado }) {
      const o = obtenerOperacion(db, presupuesto_id)
      if (o.tipo !== 'presupuesto') throw new Error('Eso no es un presupuesto.')
      cambiarEstadoPresupuesto(db, presupuesto_id, estado)
      return { ok: true }
    }
  }),

  def({
    nombre: 'anular_operacion',
    descripcion: 'Anula (o recupera, con anular=false) una venta, presupuesto o compra. Anular una venta devuelve el stock y reabre su presupuesto. Solo si el usuario lo pidió.',
    esquema: z.object({ operacion_id: z.number().int(), anular: z.boolean() }),
    escribe: true,
    ejecutar(db, { operacion_id, anular }) {
      anularOperacion(db, operacion_id, anular)
      return { ok: true }
    }
  }),

  def({
    nombre: 'buscar_proveedores',
    descripcion: 'Busca proveedores por nombre. Devuelve cuánto se les debe.',
    esquema: z.object({ texto: z.string() }),
    escribe: false,
    ejecutar(db, { texto }) {
      return buscarProveedores(db, texto, 15)
    }
  }),

  def({
    nombre: 'registrar_cobro_o_pago',
    descripcion:
      'Cobro de un cliente (lado=cliente) o pago a un proveedor (lado=proveedor) a cuenta de su saldo, fuera de una venta o compra. ' +
      'pagos: medio por nombre; si hay un solo pago sin importe, cubre todo el saldo. Lo cobrado con tarjeta entra con la comisión descontada.',
    esquema: z.object({
      lado: z.enum(['cliente', 'proveedor']),
      id: z.number().int().describe('cliente_id o proveedor_id'),
      pagos: z.array(z.object({ medio: z.string(), importe: z.number().positive().optional() })).min(1),
      nota: z.string().optional(),
      fecha: FECHA.optional()
    }),
    escribe: true,
    ejecutar(db, m) {
      const saldo = m.lado === 'cliente' ? saldoCliente(db, m.id) : cuentas.cuentaCorriente(db, 'proveedor', m.id).saldo
      if (m.pagos.length === 1 && m.pagos[0].importe == null && !(saldo > 0)) throw new Error('No tiene saldo pendiente: indicá el importe.')
      const r = cuentas.registrarMovimiento(db, { lado: m.lado, id: m.id, fecha: m.fecha ?? hoy(), nota: m.nota ?? null, pagos: pagosDe(db, m.pagos, saldo) })
      return { ...r, saldo_antes: saldo, saldo_ahora: cuentas.cuentaCorriente(db, m.lado, m.id).saldo }
    }
  }),

  def({
    nombre: 'ajustar_cuenta',
    descripcion: 'Ajuste o nota de crédito en la cuenta de un cliente o proveedor: importe negativo baja lo que debe, positivo lo sube. No mueve plata ni stock. Solo si el usuario lo pidió.',
    esquema: z.object({ lado: z.enum(['cliente', 'proveedor']), id: z.number().int(), importe: z.number(), motivo: z.string().min(1), fecha: FECHA.optional() }),
    escribe: true,
    ejecutar(db, a) {
      const r = cuentas.registrarAjusteCuenta(db, { lado: a.lado, id: a.id, fecha: a.fecha ?? hoy(), importe: a.importe, nota: a.motivo })
      return { ...r, saldo_ahora: cuentas.cuentaCorriente(db, a.lado, a.id).saldo }
    }
  }),

  def({
    nombre: 'ver_cuenta_corriente',
    descripcion: 'Movimientos y saldo de la cuenta corriente de un cliente o proveedor (últimos 30).',
    esquema: z.object({ lado: z.enum(['cliente', 'proveedor']), id: z.number().int() }),
    escribe: false,
    ejecutar(db, { lado, id }) {
      const cc = cuentas.cuentaCorriente(db, lado, id)
      return { ...cc, movimientos: cc.movimientos.slice(-30) }
    }
  }),

  def({
    nombre: 'cargar_gasto_o_ingreso',
    descripcion:
      'Carga un gasto del negocio (alquiler, sueldos, servicios, impuestos, fletes, publicidad, retiro de socios…) o un ingreso que no es venta. ' +
      'cuenta: de dónde sale / dónde entra la plata (Caja = efectivo, Banco, Mercado Pago…). Por defecto Caja.',
    esquema: z.object({
      tipo: z.enum(['gasto', 'ingreso']),
      rubro: z.string().min(1),
      importe: z.number().positive(),
      cuenta: z.string().optional(),
      nota: z.string().optional(),
      fecha: FECHA.optional()
    }),
    escribe: true,
    ejecutar(db, g) {
      const lista = cuentas.cuentasCaja(db).map((c) => c.cuenta)
      const cuenta = g.cuenta ? (lista.find((c) => norm(c) === norm(g.cuenta!)) ?? lista.find((c) => coincide(c, g.cuenta!))) : 'Caja'
      if (!cuenta) throw new Error(`No hay una cuenta "${g.cuenta}". Hay: ${lista.join(', ')}`)
      const rubro = cuentas.rubros(db, g.tipo).find((r) => norm(r) === norm(g.rubro)) ?? g.rubro
      return cuentas.registrarGastoIngreso(db, { tipo: g.tipo, fecha: g.fecha ?? hoy(), rubro, cuenta, importe: g.importe, nota: g.nota ?? null })
    }
  }),

  def({
    nombre: 'pasar_entre_cuentas',
    descripcion: 'Pasa plata de una cuenta a otra (ej: depositar efectivo de Caja en Banco).',
    esquema: z.object({ desde: z.string(), hacia: z.string(), importe: z.number().positive(), nota: z.string().optional(), fecha: FECHA.optional() }),
    escribe: true,
    ejecutar(db, p) {
      const lista = cuentas.cuentasCaja(db).map((c) => c.cuenta)
      const buscar = (n: string): string => {
        const c = lista.find((x) => norm(x) === norm(n)) ?? lista.find((x) => coincide(x, n))
        if (!c) throw new Error(`No hay una cuenta "${n}". Hay: ${lista.join(', ')}`)
        return c
      }
      return cuentas.registrarPase(db, { fecha: p.fecha ?? hoy(), desde: buscar(p.desde), hacia: buscar(p.hacia), importe: p.importe, nota: p.nota ?? null })
    }
  }),

  def({
    nombre: 'ver_caja',
    descripcion: 'Saldo de cada cuenta (Caja/efectivo, Banco, Mercado Pago…) y, si se pasan fechas, los movimientos de ese período.',
    esquema: z.object({ desde: FECHA.optional(), hasta: FECHA.optional(), cuenta: z.string().optional() }),
    escribe: false,
    ejecutar(db, f) {
      const saldos = cuentas.cuentasCaja(db)
      if (!f.desde) return { saldos }
      const m = cuentas.movimientosCaja(db, { desde: f.desde, hasta: f.hasta ?? f.desde, cuenta: f.cuenta ?? null })
      return { saldos, entradas: m.entradas, salidas: m.salidas, movimientos: m.movimientos.slice(0, 60) }
    }
  }),

  def({
    nombre: 'informe_del_mes',
    descripcion: 'Resultado de un mes: vendido, IVA, costo, comisiones, gastos, ganancia y margen; gastos por rubro, ventas por categoría, lo más vendido y los últimos 6 meses.',
    esquema: z.object({ mes: z.string().regex(/^\d{4}-\d{2}$/).describe('YYYY-MM') }),
    escribe: false,
    ejecutar(db, { mes }) {
      return cuentas.informeMes(db, mes)
    }
  }),

  def({
    nombre: 'estado_del_negocio',
    descripcion: 'Resumen de hoy y del mes: ventas, lo que deben los clientes, lo que se debe a proveedores, efectivo en caja, presupuestos abiertos y productos para pedir.',
    esquema: z.object({}),
    escribe: false,
    ejecutar(db) {
      return resumenInicio(db)
    }
  }),

  def({
    nombre: 'aumentar_precios',
    descripcion:
      'Sube (o baja, con porcentaje negativo) los precios de un grupo de productos: por categoría, marca y/o proveedor. ' +
      'Aumenta el costo y el precio fijo (o solo uno, según aplicar_a). Se aplica directamente: usala solo si el usuario lo pidió explícitamente. ' +
      'Para actualizar con la lista de precios que mandó un proveedor (archivo), decile que use "Actualizar con lista de precios" en Productos.',
    esquema: z.object({
      porcentaje: z.number().refine((n) => n !== 0 && n > -90 && n < 500, 'Porcentaje fuera de rango').describe('Ej: 8 para +8 %, -5 para bajar 5 %'),
      categoria: z.string().optional().describe('Nombre de la categoría, ej: "Tapas rígidas"'),
      marca: z.string().optional().describe('Ej: "Steel Tiger"'),
      proveedor: z.string().optional(),
      aplicar_a: z.enum(['ambos', 'costo', 'precio']).optional().describe('ambos (por defecto), solo costo o solo precio fijo')
    }),
    escribe: true,
    async ejecutar(db, a, confirmar) {
      const op: OpcionesAumento = {
        porcentaje: a.porcentaje,
        categoriaId: a.categoria ? buscarId(db, 'categorias', a.categoria) : null,
        marca: a.marca ?? null,
        proveedorId: a.proveedor ? buscarId(db, 'proveedores', a.proveedor) : null,
        aplicarA: a.aplicar_a ?? 'ambos'
      }
      const plan = planAumento(db, op)
      const cambian = plan.filas.filter((f) => f.accion === 'actualizar')
      if (!cambian.length) return { actualizados: 0, mensaje: 'Ningún producto de ese grupo tiene costo o precio fijo para ajustar.' }
      const filtro = [a.categoria, a.marca, a.proveedor].filter(Boolean).join(' · ') || 'TODOS los productos'
      const ok = await confirmar({
        titulo: `${a.porcentaje > 0 ? 'Subir' : 'Bajar'} ${Math.abs(a.porcentaje)} % los precios`,
        detalle: [
          `${filtro}: ${cambian.length} producto${cambian.length === 1 ? '' : 's'}`,
          ...cambian.slice(0, 4).map((f) => `${f.nombre}: ${pesos(f.contado[0])} → ${pesos(f.contado[1])}`),
          ...(cambian.length > 4 ? [`y ${cambian.length - 4} más`] : []),
          ...(plan.resumen.bajoCosto ? [`Atención: ${plan.resumen.bajoCosto} quedarían por debajo del costo con IVA`] : [])
        ]
      })
      if (!ok) return { cancelado: true, mensaje: 'El usuario no confirmó el aumento.' }
      return aplicarAumento(db, op, cambian.map((f) => f.fila))
    }
  }),

  def({
    nombre: 'resumen_ventas',
    descripcion: 'Totales de ventas entre dos fechas (inclusive): cantidad, total vendido y los productos más vendidos.',
    esquema: z.object({
      desde: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe('YYYY-MM-DD'),
      hasta: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe('YYYY-MM-DD')
    }),
    escribe: false,
    ejecutar(db, { desde, hasta }) {
      const t = db
        .prepare("SELECT COUNT(*) AS ventas, COALESCE(SUM(total), 0) AS total FROM operaciones WHERE tipo = 'venta' AND anulada = 0 AND fecha BETWEEN ? AND ?")
        .get(desde, hasta)
      const top = db
        .prepare(
          `SELECT i.descripcion, SUM(i.cantidad) AS cantidad, SUM(i.cantidad * i.precio_unitario) AS importe
           FROM operacion_items i JOIN operaciones o ON o.id = i.operacion_id
           WHERE o.tipo = 'venta' AND o.anulada = 0 AND o.fecha BETWEEN ? AND ?
           GROUP BY i.descripcion ORDER BY importe DESC LIMIT 10`
        )
        .all(desde, hasta)
      return { ...t, mas_vendidos: top }
    }
  })
]

/** Definiciones para la API, en orden fijo (para que el prompt caching funcione). */
export const TOOLS: Anthropic.Beta.Messages.BetaTool[] = HERRAMIENTAS.map((h) => {
  const { $schema: _, ...schema } = z.toJSONSchema(h.esquema) as Record<string, unknown>
  return { name: h.nombre, description: h.descripcion, input_schema: schema as Anthropic.Beta.Messages.BetaTool.InputSchema }
})

export const ESQUEMA_PREGUNTA = HERRAMIENTAS[0].esquema

export const ES_ESCRITURA = new Set(HERRAMIENTAS.filter((h) => h.escribe).map((h) => h.nombre))

export async function ejecutarHerramienta(
  db: DatabaseSync,
  nombre: string,
  input: unknown,
  confirmar: Confirmar
): Promise<{ ok: true; resultado: unknown } | { ok: false; error: string }> {
  const h = HERRAMIENTAS.find((x) => x.nombre === nombre)
  if (!h) return { ok: false, error: `Herramienta desconocida: ${nombre}` }
  const v = h.esquema.safeParse(input)
  if (!v.success) return { ok: false, error: 'Datos inválidos: ' + z.prettifyError(v.error) }
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return { ok: true, resultado: await h.ejecutar(db, v.data as any, confirmar) }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) }
  }
}
