import type Anthropic from '@anthropic-ai/sdk'
import type { DatabaseSync } from 'node:sqlite'
import { z } from 'zod'
import { leerConfig, precioContado, precioLista, stockActual, valorCuota, type ConfigPrecios } from '../negocio/precios'
import { crearPresupuesto, resolverItems } from '../negocio/presupuestos'
import { aplicarAumento, planAumento, type OpcionesAumento } from '../negocio/listas'
import { coincide, norm } from '../negocio/texto'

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

const HERRAMIENTAS = [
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
      const saldo = db
        .prepare(
          `SELECT COALESCE(SUM(CASE o.tipo
              WHEN 'venta' THEN o.total - COALESCE((SELECT SUM(importe) FROM operacion_pagos WHERE operacion_id = o.id), 0)
              WHEN 'cobro' THEN -o.total WHEN 'ajuste_cliente' THEN o.total ELSE 0 END), 0) AS s
           FROM operaciones o WHERE o.cliente_id = ? AND o.anulada = 0`
        )
        .get(cliente_id) as { s: number }
      return {
        cliente: c,
        vehiculos: db.prepare('SELECT * FROM vehiculos WHERE cliente_id = ?').all(cliente_id),
        saldo_cuenta_corriente: (c as { saldo_inicial: number }).saldo_inicial + saldo.s,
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
      'Da de alta un cliente nuevo. Antes buscalo con buscar_clientes para no duplicarlo. El usuario confirma antes de guardar.',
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
    descripcion: 'Agrega un vehículo a un cliente existente. El usuario confirma antes de guardar.',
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
      'El usuario ve una vista previa y confirma antes de guardar.',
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
    nombre: 'listar_presupuestos',
    descripcion: 'Lista presupuestos, del más nuevo al más viejo, filtrando por estado y/o texto (cliente, vehículo, título).',
    esquema: z.object({
      estado: z.enum(['abierto', 'vendido', 'perdido']).optional(),
      texto: z.string().optional(),
      limite: z.number().int().min(1).max(50).optional()
    }),
    escribe: false,
    ejecutar(db, { estado, texto, limite }) {
      const filas = db
        .prepare(
          `SELECT id, numero, fecha, nombre, vehiculo, titulo, total, son_opciones, estado FROM operaciones
           WHERE tipo = 'presupuesto' AND anulada = 0 AND (? IS NULL OR estado = ?) ORDER BY fecha DESC, id DESC`
        )
        .all(estado ?? null, estado ?? null) as { nombre: string; vehiculo: string; titulo: string }[]
      return filas.filter((o) => !texto || coincide([o.nombre, o.vehiculo, o.titulo].join(' '), texto)).slice(0, limite ?? 20)
    }
  }),

  def({
    nombre: 'ver_operacion',
    descripcion: 'Detalle de una venta, presupuesto o compra: ítems, pagos y comprobante fiscal si tiene.',
    esquema: z.object({ operacion_id: z.number().int() }),
    escribe: false,
    ejecutar(db, { operacion_id }) {
      const o = db.prepare('SELECT * FROM operaciones WHERE id = ?').get(operacion_id)
      if (!o) throw new Error(`No existe la operación ${operacion_id}`)
      return {
        operacion: o,
        items: db.prepare('SELECT * FROM operacion_items WHERE operacion_id = ?').all(operacion_id),
        pagos: db.prepare('SELECT * FROM operacion_pagos WHERE operacion_id = ?').all(operacion_id),
        comprobantes: db.prepare('SELECT tipo_cbte, punto_venta, numero, cae, estado FROM comprobantes WHERE operacion_id = ?').all(operacion_id)
      }
    }
  }),

  def({
    nombre: 'aumentar_precios',
    descripcion:
      'Sube (o baja, con porcentaje negativo) los precios de un grupo de productos: por categoría, marca y/o proveedor. ' +
      'Aumenta el costo y el precio fijo (o solo uno, según aplicar_a). El usuario ve cuántos productos cambian y confirma. ' +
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
      const buscarId = (tabla: 'categorias' | 'proveedores', nombre?: string): number | null => {
        if (!nombre) return null
        const filas = db.prepare(`SELECT id, nombre FROM ${tabla}`).all() as { id: number; nombre: string }[]
        const f = filas.find((x) => norm(x.nombre) === norm(nombre)) ?? filas.find((x) => coincide(x.nombre, nombre))
        if (!f) throw new Error(`No encontré ${tabla === 'categorias' ? 'la categoría' : 'el proveedor'} "${nombre}". Hay: ${filas.map((x) => x.nombre).join(', ')}`)
        return f.id
      }
      const op: OpcionesAumento = {
        porcentaje: a.porcentaje,
        categoriaId: buscarId('categorias', a.categoria),
        marca: a.marca ?? null,
        proveedorId: buscarId('proveedores', a.proveedor),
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
