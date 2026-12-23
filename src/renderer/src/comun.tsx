import { useEffect, useRef, type ReactNode } from 'react'

export const pesos = (n: number | null | undefined, decimales = false): string =>
  n == null
    ? '—'
    : '$ ' +
      n.toLocaleString('es-AR', { minimumFractionDigits: decimales ? 2 : 0, maximumFractionDigits: decimales ? 2 : 0 })

export const porcentaje = (n: number | null | undefined): string =>
  n == null ? '—' : `${n > 0 ? '+' : ''}${n.toLocaleString('es-AR', { maximumFractionDigits: 1 })} %`

export const fecha = (s: string | null | undefined): string => {
  if (!s) return '—'
  const [d] = s.split(' ')
  const [a, m, di] = d.split('-')
  return `${di}/${m}/${a.slice(2)}`
}

/** Número escrito por el usuario ("1.494.000", "12,5"); vacío = null. */
export const numeroDe = (s: string): number | null => {
  const t = s.trim().replace(/\$|\s/g, '')
  if (!t) return null
  const n = Number(t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : /^\d{1,3}(\.\d{3})+$/.test(t) ? t.replace(/\./g, '') : t)
  return Number.isFinite(n) ? n : null
}

export function Modal({
  titulo,
  onCerrar,
  children,
  pie,
  ancho = 720
}: {
  titulo: string
  onCerrar: () => void
  children: ReactNode
  pie?: ReactNode
  ancho?: number | string
}): React.JSX.Element {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current
    if (d && !d.open) d.showModal()
  }, [])
  return (
    <dialog
      ref={ref}
      className="modal"
      style={{ width: typeof ancho === 'number' ? `min(${ancho}px, 96vw)` : ancho }}
      onCancel={(e) => {
        e.preventDefault()
        onCerrar()
      }}
      aria-labelledby="modal-titulo"
    >
      <header>
        <h2 id="modal-titulo" className="marca">
          {titulo}
        </h2>
        <button className="btn chico" onClick={onCerrar} aria-label="Cerrar">
          ✕
        </button>
      </header>
      <div className="cuerpo">{children}</div>
      {pie && <footer>{pie}</footer>}
    </dialog>
  )
}

export function Aviso({ tipo = 'info', children }: { tipo?: 'info' | 'error' | 'ok'; children: ReactNode }): React.JSX.Element {
  return (
    <div className={`aviso ${tipo}`} role={tipo === 'error' ? 'alert' : 'status'}>
      {children}
    </div>
  )
}

/** Mensaje legible de un error que vino por IPC ("Error invoking remote method ...: Error: xxx"). */
export const mensajeError = (e: unknown): string => String((e as Error)?.message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
