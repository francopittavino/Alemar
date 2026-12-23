import Anthropic from '@anthropic-ai/sdk'
import type { DatabaseSync } from 'node:sqlite'
import { leerConfig } from '../negocio/precios'
import { ejecutarHerramienta, ES_ESCRITURA, ESQUEMA_PREGUNTA, TOOLS, type Confirmar } from './herramientas'

const MODELO = 'claude-opus-5-5'
const MAX_VUELTAS = 25

export type EventoAsistente =
  | { tipo: 'texto'; delta: string }
  | { tipo: 'herramienta'; nombre: string; estado: 'inicio' | 'ok' | 'error' | 'cancelado'; detalle?: string }
  | { tipo: 'operacion'; id: number } // se muestra como tarjeta en la charla
  | { tipo: 'pregunta'; pregunta: string; opciones: string[] } // botones + campo libre; la respuesta es el próximo mensaje
  | { tipo: 'fin' }
  | { tipo: 'error'; mensaje: string }

const NOMBRES: Record<string, string> = {
  buscar_productos: 'Buscando productos',
  buscar_clientes: 'Buscando clientes',
  ver_cliente: 'Mirando la ficha del cliente',
  crear_cliente: 'Creando cliente',
  agregar_vehiculo: 'Agregando vehículo',
  crear_presupuesto: 'Armando presupuesto',
  editar_cliente: 'Actualizando cliente',
  guardar_producto: 'Guardando producto',
  crear_venta: 'Registrando venta',
  crear_compra: 'Registrando compra',
  listar_operaciones: 'Revisando operaciones',
  ver_operacion: 'Mirando la operación',
  cambiar_estado_presupuesto: 'Cambiando estado',
  anular_operacion: 'Anulando',
  buscar_proveedores: 'Buscando proveedores',
  estado_del_negocio: 'Mirando el negocio',
  registrar_cobro_o_pago: 'Registrando el pago',
  ajustar_cuenta: 'Ajustando la cuenta',
  ver_cuenta_corriente: 'Mirando la cuenta corriente',
  cargar_gasto_o_ingreso: 'Cargando en caja',
  pasar_entre_cuentas: 'Pasando entre cuentas',
  ver_caja: 'Mirando la caja',
  informe_del_mes: 'Armando el informe',
  aumentar_precios: 'Ajustando precios',
  resumen_ventas: 'Calculando ventas'
}

function sistema(db: DatabaseSync): Anthropic.Beta.Messages.BetaTextBlockParam[] {
  const negocio = leerConfig<{ nombre: string }>(db, 'negocio')
  const asistente = leerConfig<{ reglas: string }>(db, 'asistente')
  const d = new Date()
  const fecha = d.toLocaleDateString('es-AR', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })
  const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  return [
    {
      type: 'text',
      text: `Sos el asistente del sistema de gestión de ${negocio.nombre}, un negocio argentino de accesorios para autos y camionetas (tapas rígidas, lonas, cobertores, estribos, enganches, defensas, barras antivuelco, mariposeros, alfombras, fundas). Te habla el personal del local desde la PC del mostrador.

Podés responder preguntas sobre productos, precios, stock, clientes, proveedores, presupuestos, ventas y compras, y hacer acciones con tus herramientas: cargar y editar clientes, vehículos y productos, armar presupuestos, registrar ventas (nuevas o pasando un presupuesto a venta, con sus cobros) y compras a proveedores, cobrar a clientes y pagar a proveedores a cuenta, cargar gastos e ingresos, pasar plata entre cuentas, ver la caja y el informe de ganancia del mes, marcar presupuestos perdidos y anular operaciones. Cuando te piden algo que se resuelve con las herramientas, hacelo de punta a punta sin pedir permiso: las acciones se guardan directamente, sin confirmación, así que no preguntes "¿lo armo?" antes.

Cómo trabajar:
- Los datos salen siempre de las herramientas. No inventes productos, precios, stock ni clientes.
- Para un presupuesto: buscá los productos que sirven para ese vehículo (probá varias búsquedas: el producto, la marca del vehículo, el modelo). Si el cliente está nombrado, buscalo; si existe usá su id, si no poné su nombre sin darlo de alta (salvo que te lo pidan). Después creá el presupuesto.
- Para una venta hace falta saber cómo paga (medio y, si son varios, cuánto con cada uno) y si es contado o lista; si no lo dijo, preguntá. Si viene de un presupuesto, usá su id.
- La facturación electrónica con ARCA todavía no está conectada (falta el certificado del negocio): si te piden facturar, registrá la venta si corresponde y aclará que la factura todavía se hace aparte.
- Si algo no está en el catálogo, decilo. Agregalo como ítem escrito a mano solo si el usuario te dio el precio.
- Si un pedido es ambiguo y elegir mal cambia el resultado (por ejemplo, el año del vehículo define qué producto va), preguntá antes; si no, decidí con criterio y aclaralo en la respuesta.
- Para preguntar usá siempre la herramienta preguntar, con opciones concretas: no escribas la pregunta en el texto.
- Precios: "contado" es efectivo o transferencia; "lista" es hasta 6 cuotas fijas con tarjeta. Todos con IVA incluido.
- Respondé en español rioplatense, en texto plano y lo más corto posible: 1 a 3 líneas, sin saludos, sin repetir el pedido y sin explicar los pasos que hiciste. Cuando creás un presupuesto, una venta o una compra, el usuario ve un botón para abrirla en la charla: no repitas los ítems ni los precios, decí solo una línea, por ejemplo "Listo, presupuesto N° 12." o "Venta N° 8, quedan $50.000 en su cuenta." y algo que convenga aclarar. En otras respuestas usá lista solo si hay varios productos, una línea cada uno. Mostrá los precios como $1.234.567.

Reglas del negocio:
${asistente.reglas}`
    },
    { type: 'text', text: `Hoy es ${fecha} (${iso}).` }
  ]
}

export class Asistente {
  private historial: Anthropic.Beta.Messages.BetaMessageParam[] = []
  private control: AbortController | null = null
  /** Si el asistente quedó esperando la respuesta a una pregunta: los resultados ya listos + el id de la pregunta. */
  private esperando: { resultados: Anthropic.Beta.Messages.BetaToolResultBlockParam[]; preguntaId: string } | null = null

  constructor(
    private db: DatabaseSync,
    private crearCliente: () => Anthropic
  ) {}

  reiniciar(): void {
    this.detener()
    this.historial = []
    this.esperando = null
  }

  detener(): void {
    this.control?.abort()
  }

  get ocupado(): boolean {
    return this.control != null
  }

  async enviar(texto: string, emitir: (e: EventoAsistente) => void, confirmar: Confirmar): Promise<void> {
    if (this.control) throw new Error('El asistente todavía está trabajando')
    const control = new AbortController()
    this.control = control
    // Trabajamos sobre una copia: si algo falla a mitad de camino, el historial queda como estaba.
    // Si había una pregunta pendiente, el mensaje es su respuesta.
    const contenido: Anthropic.Beta.Messages.BetaMessageParam['content'] = this.esperando
      ? [...this.esperando.resultados, { type: 'tool_result', tool_use_id: this.esperando.preguntaId, content: `El usuario respondió: ${texto}` }]
      : texto
    const mensajes: Anthropic.Beta.Messages.BetaMessageParam[] = [...this.historial, { role: 'user', content: contenido }]
    try {
      const client = this.crearCliente()
      for (let vuelta = 0; vuelta < MAX_VUELTAS; vuelta++) {
        const stream = client.beta.messages.stream(
          {
            model: MODELO,
            // Respuestas rápidas y cortas: poco razonamiento y tope de salida bajo.
            max_tokens: 8000,
            output_config: { effort: 'low' },
            betas: ['server-side-fallback-2026-07-01'],
            fallbacks: 'default',
            cache_control: { type: 'ephemeral' },
            system: sistema(this.db),
            tools: TOOLS,
            messages: mensajes
          },
          { signal: control.signal }
        )
        stream.on('text', (delta) => emitir({ tipo: 'texto', delta }))
        const msg = await stream.finalMessage()

        if (msg.stop_reason === 'refusal') {
          emitir({ tipo: 'error', mensaje: 'Claude no quiso responder ese pedido. Probá reformularlo.' })
          return
        }
        mensajes.push({ role: 'assistant', content: msg.content })

        if (msg.stop_reason === 'pause_turn') continue
        const llamadas = msg.content.filter((b): b is Anthropic.Beta.Messages.BetaToolUseBlock => b.type === 'tool_use')
        if (llamadas.length === 0) {
          if (msg.stop_reason === 'max_tokens') emitir({ tipo: 'error', mensaje: 'La respuesta quedó cortada por larga.' })
          break
        }
        if (msg.stop_reason === 'max_tokens') {
          // Un tool_use cortado puede parecer válido: no lo ejecutamos.
          emitir({ tipo: 'error', mensaje: 'La respuesta quedó cortada; probá con un pedido más chico.' })
          mensajes.pop()
          return
        }

        // Las lecturas pueden ir en paralelo; las escrituras van de a una (cada una pide confirmación).
        const resultados: Anthropic.Beta.Messages.BetaToolResultBlockParam[] = new Array(llamadas.length)
        const correr = async (b: Anthropic.Beta.Messages.BetaToolUseBlock, i: number): Promise<void> => {
          emitir({ tipo: 'herramienta', nombre: NOMBRES[b.name] ?? b.name, estado: 'inicio' })
          const r = await ejecutarHerramienta(this.db, b.name, b.input, confirmar)
          const cancelado = r.ok && (r.resultado as { cancelado?: boolean })?.cancelado
          emitir({
            tipo: 'herramienta',
            nombre: NOMBRES[b.name] ?? b.name,
            estado: !r.ok ? 'error' : cancelado ? 'cancelado' : 'ok',
            detalle: r.ok ? undefined : r.error
          })
          const creada = r.ok && ['crear_presupuesto', 'crear_venta', 'crear_compra'].includes(b.name) ? (r.resultado as { id?: number })?.id : undefined
          if (creada) emitir({ tipo: 'operacion', id: creada })
          resultados[i] = r.ok
            ? { type: 'tool_result', tool_use_id: b.id, content: JSON.stringify(r.resultado) }
            : { type: 'tool_result', tool_use_id: b.id, content: r.error, is_error: true }
        }
        const pregunta = llamadas.findIndex((b) => b.name === 'preguntar')
        const otras = llamadas.filter((_, i) => i !== pregunta)
        await Promise.all(otras.map((b) => (ES_ESCRITURA.has(b.name) ? null : correr(b, llamadas.indexOf(b)))))
        for (const b of otras) if (ES_ESCRITURA.has(b.name)) await correr(b, llamadas.indexOf(b))
        if (control.signal.aborted) return
        if (pregunta >= 0) {
          const b = llamadas[pregunta]
          const v = ESQUEMA_PREGUNTA.safeParse(b.input)
          if (v.success) {
            // Se corta acá: la respuesta del usuario llega en el próximo mensaje.
            emitir({ tipo: 'pregunta', pregunta: v.data.pregunta, opciones: v.data.opciones })
            this.esperando = { resultados: resultados.filter(Boolean), preguntaId: b.id }
            this.historial = mensajes
            emitir({ tipo: 'fin' })
            return
          }
          resultados[pregunta] = { type: 'tool_result', tool_use_id: b.id, content: 'Pregunta inválida: 2 a 5 opciones cortas.', is_error: true }
        }
        mensajes.push({ role: 'user', content: resultados })
      }
      this.historial = mensajes
      this.esperando = null
      emitir({ tipo: 'fin' })
    } catch (e) {
      if (control.signal.aborted) emitir({ tipo: 'error', mensaje: 'Frenado.' })
      else emitir({ tipo: 'error', mensaje: describirError(e) })
    } finally {
      this.control = null
    }
  }
}

function describirError(e: unknown): string {
  if (e instanceof Anthropic.AuthenticationError) return 'La clave de Claude no es válida. Revisala en Ajustes.'
  if (e instanceof Anthropic.PermissionDeniedError) return 'La clave de Claude no tiene permiso para usar este modelo.'
  if (e instanceof Anthropic.RateLimitError) return 'Se llegó al límite de uso de Claude por ahora. Probá en un rato.'
  if (e instanceof Anthropic.BadRequestError) return 'Claude rechazó el pedido: ' + e.message
  if (e instanceof Anthropic.APIConnectionError) return 'No hay conexión con Claude. Revisá internet.'
  if (e instanceof Anthropic.APIError) return `Error de Claude (${e.status}): ${e.message}`
  return e instanceof Error ? e.message : String(e)
}
