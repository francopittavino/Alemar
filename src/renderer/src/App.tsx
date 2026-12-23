import { useEffect, useState } from 'react'
import { Asistente } from './Asistente'
import { Productos } from './Productos'
import logo from './assets/logo-alemar.png'

const SECCIONES = [
  ['inicio', 'Inicio'],
  ['vender', 'Vender'],
  ['presupuestos', 'Presupuestos'],
  ['ventas', 'Ventas'],
  ['facturacion', 'Facturación ARCA'],
  ['productos', 'Productos y stock'],
  ['compras', 'Compras'],
  ['clientes', 'Clientes'],
  ['proveedores', 'Proveedores'],
  ['caja', 'Caja'],
  ['informes', 'Informes'],
  ['ajustes', 'Ajustes']
] as const

type Seccion = (typeof SECCIONES)[number][0]
type Info = Awaited<ReturnType<Window['api']['info']>>

export function App(): React.JSX.Element {
  const [seccion, setSeccion] = useState<Seccion>('inicio')
  const [info, setInfo] = useState<Info | null>(null)
  const [asistente, setAsistente] = useState(true)

  useEffect(() => {
    window.api.info().then(setInfo)
  }, [])

  const titulo = SECCIONES.find(([k]) => k === seccion)![1]

  return (
    <div className={asistente ? 'app con-asistente' : 'app'}>
      <nav className="lateral" aria-label="Secciones">
        <img src={logo} alt="Alemar Accesorios" />
        {SECCIONES.map(([k, t]) => (
          <button key={k} aria-current={k === seccion ? 'page' : undefined} onClick={() => setSeccion(k)}>
            {t}
          </button>
        ))}
        <button className="abrir-asistente" aria-pressed={asistente} onClick={() => setAsistente((a) => !a)}>
          ✦ Asistente
        </button>
        <div className="pie">{info ? `v${info.version} · ${info.productos} productos` : 'Cargando…'}</div>
      </nav>
      <main>
        {seccion === 'inicio' ? (
          <Inicio irA={setSeccion} />
        ) : seccion === 'productos' ? (
          <Productos />
        ) : (
          <>
            <div className="arriba">
              <h1>{titulo}</h1>
            </div>
            <div className="vacio">Esta sección todavía no está hecha.</div>
          </>
        )}
      </main>
      {asistente && <Asistente onCerrar={() => setAsistente(false)} />}
    </div>
  )
}

function Inicio({ irA }: { irA: (s: Seccion) => void }): React.JSX.Element {
  return (
    <>
      <div className="arriba">
        <h1>Inicio</h1>
        <button className="btn" onClick={() => irA('presupuestos')}>
          Nuevo presupuesto
        </button>
        <button className="btn principal" onClick={() => irA('vender')}>
          Nueva venta
        </button>
      </div>
      <div className="indicadores">
        <div>
          <small>Vendido este mes</small>
          <b>$0</b>
          <small>0 ventas · hoy $0</small>
        </div>
        <div>
          <small>Te deben</small>
          <b>$0</b>
          <small>0 clientes</small>
        </div>
        <div>
          <small>Debés a proveedores</small>
          <b>$0</b>
        </div>
        <div>
          <small>En efectivo</small>
          <b>$0</b>
        </div>
      </div>
      <div className="dos">
        <section>
          <h2>Para pedir al proveedor</h2>
          <div className="vacio">Nada pendiente. Acá aparece lo que vendés sin stock y lo que baja del mínimo.</div>
        </section>
        <section>
          <h2>Presupuestos abiertos</h2>
          <div className="vacio">No hay presupuestos esperando respuesta.</div>
        </section>
      </div>
    </>
  )
}
