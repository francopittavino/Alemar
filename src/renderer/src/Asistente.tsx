import { useEffect, useRef, useState } from 'react'
import type { PedidoConfirmacion } from '../../preload'

type Linea =
  | { tipo: 'usuario'; texto: string }
  | { tipo: 'claude'; texto: string }
  | { tipo: 'paso'; texto: string; estado: 'inicio' | 'ok' | 'error' | 'cancelado' }
  | { tipo: 'error'; texto: string }

const EJEMPLOS = [
  'Presupuesto de tapa rígida para una Hilux 2020, para Juan Pérez',
  '¿Qué tapas tenemos para Amarok y cuánto salen en 6 cuotas?',
  '¿Cuánto vendimos este mes?'
]

export function Asistente({ onCerrar }: { onCerrar: () => void }): React.JSX.Element {
  const [lineas, setLineas] = useState<Linea[]>([])
  const [texto, setTexto] = useState('')
  const [trabajando, setTrabajando] = useState(false)
  const [confirmacion, setConfirmacion] = useState<PedidoConfirmacion | null>(null)
  const [hayClave, setHayClave] = useState<boolean | null>(null)
  const [clave, setClave] = useState('')
  const [cambiandoClave, setCambiandoClave] = useState(false)
  const fondo = useRef<HTMLDivElement>(null)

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
        return ls
      })
    })
    const off2 = window.api.asistente.alConfirmar(setConfirmacion)
    return () => {
      off1()
      off2()
    }
  }, [])

  useEffect(() => {
    fondo.current?.scrollIntoView({ block: 'end' })
  }, [lineas, confirmacion])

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
      setConfirmacion(null)
    }
  }

  async function responder(ok: boolean): Promise<void> {
    if (!confirmacion) return
    await window.api.asistente.responder(confirmacion.id, ok)
    setConfirmacion(null)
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
        <div className="conversacion" role="log" aria-live="polite">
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
            l.tipo === 'paso' ? (
              <div key={i} className={`paso ${l.estado}`}>
                {l.estado === 'inicio' ? '…' : l.estado === 'ok' ? '✓' : l.estado === 'cancelado' ? '–' : '✕'} {l.texto}
              </div>
            ) : (
              <div key={i} className={`burbuja ${l.tipo}`}>
                {l.texto}
              </div>
            )
          )}
          {confirmacion && (
            <div className="confirmar">
              <b>{confirmacion.titulo}</b>
              <ul>
                {confirmacion.detalle.map((d, i) => (
                  <li key={i}>{d}</li>
                ))}
              </ul>
              <div className="acciones">
                <button className="btn principal" onClick={() => responder(true)} autoFocus>
                  Confirmar
                </button>
                <button className="btn" onClick={() => responder(false)}>
                  Cancelar
                </button>
              </div>
            </div>
          )}
          {trabajando && !confirmacion && <div className="paso inicio">Pensando…</div>}
          <div ref={fondo} />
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
