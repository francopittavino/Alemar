import { useEffect, useRef, useState } from 'react'
import type { OperacionCompleta } from '../../preload'
import { mensajeError, pesos } from './comun'

type Linea =
  | { tipo: 'usuario'; texto: string }
  | { tipo: 'claude'; texto: string }
  | { tipo: 'paso'; texto: string; estado: 'inicio' | 'ok' | 'error' | 'cancelado' }
  | { tipo: 'error'; texto: string }
  | { tipo: 'operacion'; id: number }

const EJEMPLOS = [
  'Presupuesto de tapa rígida para una Hilux 2020, para Juan Pérez',
  '¿Qué tapas tenemos para Amarok y cuánto salen en 6 cuotas?',
  '¿Cuánto vendimos este mes?'
]

export function Asistente({ onCerrar, onAbrir }: { onCerrar: () => void; onAbrir: (id: number) => void }): React.JSX.Element {
  const [lineas, setLineas] = useState<Linea[]>([])
  const [texto, setTexto] = useState('')
  const [trabajando, setTrabajando] = useState(false)
  const [hayClave, setHayClave] = useState<boolean | null>(null)
  const [clave, setClave] = useState('')
  const [cambiandoClave, setCambiandoClave] = useState(false)
  const conversacion = useRef<HTMLDivElement>(null)

  useEffect(() => {
    window.api.asistente.hayClave().then(setHayClave)
    const off1 = window.api.asistente.alEvento((e) => {
      setLineas((ls) => {
        const ult = ls[ls.length - 1]
        if (e.tipo === 'texto') {
          if (ult?.tipo === 'claude') return [...ls.slice(0, -1), { ...ult, texto: ult.texto + e.delta }]
          return [...ls, { tipo: 'claude', texto: e.delta }]
        }
        if (e.tipo === 'herramienta') {
          const texto = e.detalle ? `${e.nombre}: ${e.detalle}` : e.nombre
          if (e.estado !== 'inicio') {
            const i = ls.findLastIndex((l) => l.tipo === 'paso' && l.texto === e.nombre && l.estado === 'inicio')
            if (i >= 0) return ls.map((l, k) => (k === i ? { tipo: 'paso', texto, estado: e.estado } : l))
          }
          return [...ls, { tipo: 'paso', texto, estado: e.estado }]
        }
        if (e.tipo === 'error') return [...ls, { tipo: 'error', texto: e.mensaje }]
        if (e.tipo === 'operacion') return [...ls, { tipo: 'operacion', id: e.id }]
        return ls
      })
    })
    return () => off1()
  }, [])

  // Baja solo dentro de la conversación (scrollIntoView movía la pantalla entera).
  useEffect(() => {
    const c = conversacion.current
    if (c) c.scrollTop = c.scrollHeight
  }, [lineas, trabajando])

  async function enviar(t = texto): Promise<void> {
    const q = t.trim()
    if (!q || trabajando) return
    setTexto('')
    setLineas((ls) => [...ls, { tipo: 'usuario', texto: q }])
    setTrabajando(true)
    try {
      await window.api.asistente.enviar(q)
    } catch (e) {
      setLineas((ls) => [...ls, { tipo: 'error', texto: String(e) }])
    } finally {
      setTrabajando(false)
      // Los pasos ya hechos no quedan en la charla: solo las respuestas (y los errores).
      setLineas((ls) => ls.filter((l) => l.tipo !== 'paso' || l.estado === 'error'))
    }
  }

  async function nueva(): Promise<void> {
    await window.api.asistente.reiniciar()
    setLineas([])
  }

  return (
    <aside className="asistente" aria-label="Asistente">
      <header>
        <span className="marca">Asistente</span>
        <button className="btn chico" onClick={nueva} disabled={trabajando}>
          Nueva charla
        </button>
        {hayClave && (
          <button className="btn chico" onClick={() => setCambiandoClave((c) => !c)} aria-pressed={cambiandoClave}>
            Clave
          </button>
        )}
        <button className="btn chico" onClick={onCerrar} aria-label="Cerrar asistente">
          ✕
        </button>
      </header>

      {hayClave === false || cambiandoClave ? (
        <div className="conversacion">
          <p>
            {cambiandoClave
              ? 'Pegá la clave nueva: reemplaza a la anterior en esta PC.'
              : 'Para usar el asistente hace falta una clave de la API de Claude.'}
          </p>
          <label>
            Clave
            <input type="password" value={clave} onChange={(e) => setClave(e.target.value)} placeholder="sk-ant-..." />
          </label>
          <button
            className="btn principal"
            disabled={!clave.trim()}
            onClick={async () => {
              await window.api.asistente.guardarClave(clave)
              setClave('')
              setHayClave(true)
              setCambiandoClave(false)
            }}
          >
            Guardar
          </button>
          {cambiandoClave && (
            <div className="en-linea">
              <button className="btn chico" onClick={() => setCambiandoClave(false)}>
                Cancelar
              </button>
              <button
                className="btn chico"
                onClick={async () => {
                  await window.api.asistente.guardarClave('')
                  setCambiandoClave(false)
                  setHayClave(await window.api.asistente.hayClave())
                }}
              >
                Quitar la clave de esta PC
              </button>
            </div>
          )}
          <p className="m">Se guarda cifrada en esta PC (con el usuario de Windows): no viaja en la base ni en las copias.</p>
        </div>
      ) : (
        <div className="conversacion" role="log" aria-live="polite" ref={conversacion}>
          {lineas.length === 0 && (
            <div className="ejemplos">
              <p className="m">Pedime lo que necesites. Por ejemplo:</p>
              {EJEMPLOS.map((e) => (
                <button key={e} onClick={() => enviar(e)}>
                  {e}
                </button>
              ))}
            </div>
          )}
          {lineas.map((l, i) =>
            l.tipo === 'operacion' ? (
              <TarjetaOperacion key={i} id={l.id} onAbrir={onAbrir} />
            ) : l.tipo === 'paso' ? (
              <div key={i} className={`paso ${l.estado}`}>
                {l.estado === 'inicio' ? '…' : l.estado === 'ok' ? '✓' : l.estado === 'cancelado' ? '–' : '✕'} {l.texto}
              </div>
            ) : (
              <div key={i} className={`burbuja ${l.tipo}`}>
                {l.texto}
              </div>
            )
          )}
          {trabajando && <div className="paso inicio">Pensando…</div>}
        </div>
      )}

      <form
        className="entrada"
        onSubmit={(e) => {
          e.preventDefault()
          enviar()
        }}
      >
        <textarea
          rows={2}
          value={texto}
          disabled={!hayClave}
          onChange={(e) => setTexto(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault()
              enviar()
            }
          }}
          placeholder="Escribí tu pedido…"
          aria-label="Pedido para el asistente"
        />
        {trabajando ? (
          <button type="button" className="btn" onClick={() => window.api.asistente.detener()}>
            Frenar
          </button>
        ) : (
          <button type="submit" className="btn principal" disabled={!texto.trim()}>
            Enviar
          </button>
        )}
      </form>
    </aside>
  )
}

/** Presupuesto (o venta) que armó el asistente, a la vista en la charla. */
function TarjetaOperacion({ id, onAbrir }: { id: number; onAbrir: (id: number) => void }): React.JSX.Element {
  const [o, setO] = useState<OperacionCompleta | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  useEffect(() => {
    window.api.ops.obtener(id).then(setO, (e) => setAviso(mensajeError(e)))
  }, [id])
  if (!o) return <div className="tarjeta-op">{aviso ?? 'Cargando…'}</div>
  const t = o.totales
  const hacer = async (fn: () => Promise<unknown>, ok: string): Promise<void> => {
    try {
      await fn()
      setAviso(ok)
    } catch (e) {
      setAviso(mensajeError(e))
    }
  }
  return (
    <div className="tarjeta-op">
      <div className="cab">
        <b>
          {o.tipo === 'presupuesto' ? 'Presupuesto' : 'Venta'} N° {o.numero}
        </b>
        <span className="m">{[o.nombre, o.vehiculo].filter(Boolean).join(' · ')}</span>
      </div>
      <ul>
        {t.items.map((i, k) => (
          <li key={k}>
            <span>
              {!t.sumar && <b>{k + 1}. </b>}
              {i.cantidad !== 1 ? `${i.cantidad} × ` : ''}
              {i.descripcion}
            </span>
            <span className="precios">
              <b>{pesos(i.contado_total)}</b>
              <small>
                lista {pesos(i.lista_total)} · {t.cuotas}×{pesos(i.cuota)}
              </small>
            </span>
          </li>
        ))}
      </ul>
      {t.sumar && t.items.length > 1 && (
        <div className="total">
          Total contado <b>{pesos(t.total_contado)}</b>
          <small>
            {' '}
            · lista {pesos(t.total_lista)} · {t.cuotas}×{pesos(t.cuota)}
          </small>
        </div>
      )}
      <div className="acciones">
        <button className="btn chico principal" onClick={() => onAbrir(o.id)}>
          Abrir
        </button>
        <button className="btn chico" onClick={() => hacer(() => window.api.ops.copiarWhatsapp(o.id), 'Texto copiado.')}>
          WhatsApp
        </button>
        <button className="btn chico" onClick={() => hacer(() => window.api.ops.copiarImagen(o.id), 'Imagen copiada: pegala con Ctrl+V.')}>
          Imagen
        </button>
      </div>
      {aviso && <div className="m">{aviso}</div>}
    </div>
  )
}
