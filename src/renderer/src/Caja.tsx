// Caja: saldo por cuenta, movimientos, gastos, ingresos, pases y arqueo.
import { useCallback, useEffect, useState } from 'react'
import type { Cuentas as C } from '../../preload'
import { Aviso, fecha, mensajeError, Modal, numeroDe, pesos } from './comun'
import { AnularBoton } from './Cuentas'

const hoy = (): string => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
const MANUALES = ['gasto', 'ingreso', 'pase', 'ajuste_caja']

type Accion = { tipo: 'gasto' | 'ingreso' } | { tipo: 'pase' } | { tipo: 'arqueo'; cuenta: string }

export function Caja({ onAbrirOperacion }: { onAbrirOperacion: (id: number) => void }): React.JSX.Element {
  const [cuentas, setCuentas] = useState<{ cuenta: string; saldo: number }[]>([])
  const [f, setF] = useState({ desde: hoy().slice(0, 8) + '01', hasta: hoy(), cuenta: '' })
  const [mov, setMov] = useState<ReturnType<typeof C.movimientosCaja> | null>(null)
  const [accion, setAccion] = useState<Accion | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)

  const cargar = useCallback(async () => {
    setCuentas(await window.api.caja.cuentas())
    setMov(await window.api.caja.movimientos({ desde: f.desde, hasta: f.hasta, cuenta: f.cuenta || null }))
  }, [f])
  useEffect(() => {
    cargar()
  }, [cargar])

  const total = cuentas.reduce((s, c) => s + c.saldo, 0)
  return (
    <>
      <div className="arriba">
        <h1>Caja</h1>
        <button className="btn" onClick={() => setAccion({ tipo: 'pase' })}>
          Pasar entre cuentas
        </button>
        <button className="btn" onClick={() => setAccion({ tipo: 'ingreso' })}>
          Ingreso
        </button>
        <button className="btn principal" onClick={() => setAccion({ tipo: 'gasto' })}>
          Cargar gasto
        </button>
      </div>
      {aviso && (
        <Aviso tipo="ok">
          {aviso}{' '}
          <button className="enlace" onClick={() => setAviso(null)}>
            Cerrar
          </button>
        </Aviso>
      )}
      <div className="cuentas-caja">
        {cuentas.map((c) => (
          <div key={c.cuenta} className={f.cuenta === c.cuenta ? 'elegida' : undefined}>
            <button className="enlace" onClick={() => setF({ ...f, cuenta: f.cuenta === c.cuenta ? '' : c.cuenta })} aria-pressed={f.cuenta === c.cuenta}>
              {c.cuenta}
            </button>
            <b className={c.saldo < -0.5 ? 'mal' : undefined}>{pesos(c.saldo)}</b>
            <button className="btn chico" onClick={() => setAccion({ tipo: 'arqueo', cuenta: c.cuenta })}>
              Contar y ajustar
            </button>
          </div>
        ))}
        <div className="total">
          <span>Total</span>
          <b>{pesos(total)}</b>
        </div>
      </div>

      <div className="filtros">
        <label className="en-linea">
          Desde <input type="date" value={f.desde} onChange={(e) => setF({ ...f, desde: e.target.value })} />
        </label>
        <label className="en-linea">
          Hasta <input type="date" value={f.hasta} onChange={(e) => setF({ ...f, hasta: e.target.value })} />
        </label>
        <select aria-label="Cuenta" value={f.cuenta} onChange={(e) => setF({ ...f, cuenta: e.target.value })}>
          <option value="">Todas las cuentas</option>
          {cuentas.map((c) => (
            <option key={c.cuenta}>{c.cuenta}</option>
          ))}
        </select>
      </div>

      {!mov ? (
        <div className="vacio">Cargando…</div>
      ) : mov.movimientos.length === 0 ? (
        <div className="vacio">No hay movimientos en esas fechas.</div>
      ) : (
        <>
          <p className="m">
            Entró <b className="bien">{pesos(mov.entradas)}</b> · salió <b className="mal">{pesos(mov.salidas)}</b> · diferencia <b>{pesos(mov.entradas - mov.salidas)}</b>
          </p>
          <table className="tabla compacta">
            <thead>
              <tr>
                <th>Fecha</th>
                <th>Movimiento</th>
                <th>Detalle</th>
                <th>Cuenta</th>
                <th className="num">Entra</th>
                <th className="num">Sale</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {mov.movimientos.map((m, i) => (
                <tr key={i} className={m.anulada ? 'anulada' : undefined}>
                  <td>{fecha(m.fecha)}</td>
                  <td>
                    {['venta', 'compra'].includes(m.tipo_codigo) ? (
                      <button className="enlace" onClick={() => onAbrirOperacion(m.operacion_id)}>
                        {m.tipo} N° {m.numero}
                      </button>
                    ) : (
                      <>
                        {m.tipo}
                        {m.numero ? ` N° ${m.numero}` : ''}
                      </>
                    )}
                    {m.anulada && <span className="estado anulada">Anulado</span>}
                  </td>
                  <td className="detalle-mov">
                    {m.detalle}
                    {m.medio && <span className="m"> · {m.medio}</span>}
                    {m.comision > 0 && <span className="m"> · comisión {pesos(m.comision)}</span>}
                  </td>
                  <td>{m.cuenta}</td>
                  <td className="num bien">{m.entrada ? pesos(m.entrada) : ''}</td>
                  <td className="num mal">{m.salida ? pesos(m.salida) : ''}</td>
                  <td>
                    {MANUALES.includes(m.tipo_codigo) && (
                      <AnularBoton
                        anulada={m.anulada}
                        onConfirmar={async () => {
                          await window.api.caja.anular(m.operacion_id, !m.anulada)
                          cargar()
                        }}
                      />
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}

      {accion && (
        <AccionCaja
          accion={accion}
          cuentas={cuentas}
          onCerrar={(msg) => {
            setAccion(null)
            if (msg) setAviso(msg)
            cargar()
          }}
        />
      )}
    </>
  )
}

function AccionCaja({ accion, cuentas, onCerrar }: { accion: Accion; cuentas: { cuenta: string; saldo: number }[]; onCerrar: (msg?: string) => void }): React.JSX.Element {
  const nombres = cuentas.map((c) => c.cuenta)
  const [f, setF] = useState(hoy())
  const [importe, setImporte] = useState('')
  const [rubro, setRubro] = useState('')
  const [rubros, setRubros] = useState<string[]>([])
  const [cuenta, setCuenta] = useState(accion.tipo === 'arqueo' ? accion.cuenta : (nombres[0] ?? 'Caja'))
  const [hacia, setHacia] = useState(nombres[1] ?? '')
  const [nota, setNota] = useState('')
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    if (accion.tipo === 'gasto' || accion.tipo === 'ingreso') window.api.caja.rubros(accion.tipo).then(setRubros)
  }, [accion.tipo])

  const saldo = cuentas.find((c) => c.cuenta === cuenta)?.saldo ?? 0
  const n = numeroDe(importe)
  const titulo = { gasto: 'Cargar gasto', ingreso: 'Ingreso de plata', pase: 'Pasar entre cuentas', arqueo: `Contar ${cuenta}` }[accion.tipo]

  const guardar = async (): Promise<void> => {
    try {
      if (accion.tipo === 'gasto' || accion.tipo === 'ingreso') {
        const r = await window.api.caja.gastoIngreso({ tipo: accion.tipo, fecha: f, rubro, cuenta, importe: n ?? 0, nota: nota || null })
        onCerrar(`${accion.tipo === 'gasto' ? 'Gasto' : 'Ingreso'} N° ${r.numero} cargado.`)
      } else if (accion.tipo === 'pase') {
        await window.api.caja.pase({ fecha: f, desde: cuenta, hacia, importe: n ?? 0, nota: nota || null })
        onCerrar(`Pasaste ${pesos(n)} de ${cuenta} a ${hacia}.`)
      } else {
        const r = await window.api.caja.arqueo({ fecha: f, cuenta, contado: n ?? -1, nota: nota || null })
        onCerrar(r.diferencia === 0 ? `${cuenta}: está justo.` : `${cuenta}: ${r.diferencia > 0 ? 'sobraban' : 'faltaban'} ${pesos(Math.abs(r.diferencia))}. Quedó ajustado.`)
      }
    } catch (e) {
      setError(mensajeError(e))
    }
  }

  return (
    <Modal
      titulo={titulo}
      onCerrar={() => onCerrar()}
      ancho={560}
      pie={
        <>
          {error && <span className="mal">{error}</span>}
          <button className="btn" onClick={() => onCerrar()}>
            Cancelar
          </button>
          <button className="btn principal" onClick={guardar} disabled={n == null}>
            Guardar
          </button>
        </>
      }
    >
      <div className="formulario">
        <label>
          Fecha
          <input type="date" value={f} onChange={(e) => setF(e.target.value)} />
        </label>
        {(accion.tipo === 'gasto' || accion.tipo === 'ingreso') && (
          <label>
            Rubro
            <input list="rubros" value={rubro} onChange={(e) => setRubro(e.target.value)} placeholder="Elegí o escribí" />
            <datalist id="rubros">
              {rubros.map((r) => (
                <option key={r} value={r} />
              ))}
            </datalist>
          </label>
        )}
        {accion.tipo !== 'arqueo' && (
          <label>
            {accion.tipo === 'ingreso' ? 'Entra en' : accion.tipo === 'pase' ? 'Sale de' : 'Sale de'}
            <select value={cuenta} onChange={(e) => setCuenta(e.target.value)}>
              {nombres.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
        )}
        {accion.tipo === 'pase' && (
          <label>
            Entra en
            <select value={hacia} onChange={(e) => setHacia(e.target.value)}>
              {nombres
                .filter((c) => c !== cuenta)
                .map((c) => (
                  <option key={c}>{c}</option>
                ))}
            </select>
          </label>
        )}
        <label>
          {accion.tipo === 'arqueo' ? 'Lo que contaste' : 'Importe'}
          <input inputMode="decimal" value={importe} onChange={(e) => setImporte(e.target.value)} autoFocus />
        </label>
        <label className="ancho">
          Nota
          <input value={nota} onChange={(e) => setNota(e.target.value)} placeholder="Opcional" />
        </label>
      </div>
      {accion.tipo === 'arqueo' ? (
        <p className="m">
          Según el sistema hay <b>{pesos(saldo)}</b>.
          {n != null && Math.abs(n - saldo) > 0.005 && (
            <>
              {' '}
              {n > saldo ? 'Sobran' : 'Faltan'} <b>{pesos(Math.abs(n - saldo))}</b>: queda registrado como ajuste.
            </>
          )}
        </p>
      ) : (
        accion.tipo !== 'ingreso' && (
          <p className="m">
            En {cuenta} hay {pesos(saldo)}.
          </p>
        )
      )}
      {accion.tipo === 'gasto' && <p className="m">«Retiro de socios» no se cuenta como gasto en el resultado del mes.</p>}
    </Modal>
  )
}
