import { useCallback, useEffect, useState } from 'react'
import type { DatosOperacion, ResumenInicio } from '../../preload'
import { Asistente } from './Asistente'
import { Caja } from './Caja'
import { Cuentas } from './Cuentas'
import { Informes } from './Informes'
import { fecha, pesos } from './comun'
import { Editor } from './Editor'
import { DetalleOperacion, ListaOperaciones } from './Operaciones'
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
  // Editor abierto desde una lista (editar o pasar a venta) y detalle a mostrar.
  const [editando, setEditando] = useState<{ tipo: DatosOperacion['tipo']; datos: DatosOperacion | null; clave: number } | null>(null)
  const [abierta, setAbierta] = useState<number | null>(null)
  // Detalle abierto desde la tarjeta del asistente: se muestra sobre cualquier sección.
  const [desdeAsistente, setDesdeAsistente] = useState(false)

  useEffect(() => {
    window.api.info().then(setInfo)
  }, [])

  const ir = useCallback((s: Seccion) => {
    setSeccion(s)
    setEditando(null)
    setAbierta(null)
  }, [])

  const seccionDe = (tipo: DatosOperacion['tipo']): Seccion => ({ venta: 'vender', presupuesto: 'presupuestos', compra: 'compras' })[tipo] as Seccion
  const listaDe = (tipo: DatosOperacion['tipo']): Seccion => ({ venta: 'ventas', presupuesto: 'presupuestos', compra: 'compras' })[tipo] as Seccion
  const nuevo = (tipo: DatosOperacion['tipo']): void => {
    setSeccion(seccionDe(tipo))
    setAbierta(null)
    setEditando({ tipo, datos: null, clave: Date.now() })
  }
  const editar = async (id: number, tipo: DatosOperacion['tipo'], pasarAVenta = false): Promise<void> => {
    const datos = await window.api.ops.paraEditar(id, pasarAVenta)
    setSeccion(seccionDe(pasarAVenta ? 'venta' : tipo))
    setAbierta(null)
    setEditando({ tipo: pasarAVenta ? 'venta' : tipo, datos, clave: Date.now() })
  }
  // Al guardar se va a la lista y se abre el detalle (para mandarlo por WhatsApp o bajar el PDF).
  const listo = (id: number, tipo: DatosOperacion['tipo']): void => {
    setEditando(null)
    setSeccion(listaDe(tipo))
    setAbierta(id)
  }

  const titulo = SECCIONES.find(([k]) => k === seccion)![1]
  const listaProps = {
    abrir: abierta,
    onAbrir: setAbierta,
    onEditar: (id: number, t: DatosOperacion['tipo']) => editar(id, t),
    onPasarAVenta: (id: number) => editar(id, 'presupuesto', true)
  }

  let contenido: React.JSX.Element
  if (editando && (seccion === 'vender' || seccion === 'presupuestos' || seccion === 'compras'))
    contenido = <Editor key={editando.clave} tipo={editando.tipo} inicial={editando.datos} onListo={listo} onCancelar={() => ir(listaDe(editando.tipo))} />
  else if (seccion === 'vender') contenido = <Editor key="venta" tipo="venta" onListo={listo} />
  else if (seccion === 'presupuestos') contenido = <ListaOperaciones key="p" tipo="presupuesto" onNuevo={() => nuevo('presupuesto')} {...listaProps} />
  else if (seccion === 'compras') contenido = <ListaOperaciones key="c" tipo="compra" onNuevo={() => nuevo('compra')} {...listaProps} />
  else if (seccion === 'ventas') contenido = <ListaOperaciones key="v" tipo="venta" onNuevo={() => nuevo('venta')} {...listaProps} />
  else if (seccion === 'inicio') contenido = <Inicio irA={ir} nuevo={nuevo} abrir={setAbierta} />
  else if (seccion === 'productos') contenido = <Productos />
  else if (seccion === 'clientes') contenido = <Cuentas key="cl" lado="cliente" onAbrirOperacion={setAbierta} />
  else if (seccion === 'proveedores') contenido = <Cuentas key="pr" lado="proveedor" onAbrirOperacion={setAbierta} />
  else if (seccion === 'caja') contenido = <Caja onAbrirOperacion={setAbierta} />
  else if (seccion === 'informes') contenido = <Informes />
  else
    contenido = (
      <>
        <div className="arriba">
          <h1>{titulo}</h1>
        </div>
        <div className="vacio">Esta sección todavía no está hecha.</div>
      </>
    )

  return (
    <div className={asistente ? 'app con-asistente' : 'app'}>
      <nav className="lateral" aria-label="Secciones">
        <img src={logo} alt="Alemar Accesorios" />
        {SECCIONES.map(([k, t]) => (
          <button key={k} aria-current={k === seccion ? 'page' : undefined} onClick={() => ir(k)}>
            {t}
          </button>
        ))}
        <button className="abrir-asistente" aria-pressed={asistente} onClick={() => setAsistente((a) => !a)}>
          ✦ Asistente
        </button>
        <div className="pie">{info ? `v${info.version} · ${info.productos} productos` : 'Cargando…'}</div>
      </nav>
      <main>{contenido}</main>
      {(['inicio', 'clientes', 'proveedores', 'caja'].includes(seccion) || desdeAsistente) && abierta != null && (
        <DetalleOperacion
          id={abierta}
          onCerrar={() => {
            setAbierta(null)
            setDesdeAsistente(false)
          }}
          onCambio={() => undefined}
          onAbrir={setAbierta}
          onEditar={(id, t) => editar(id, t)}
          onPasarAVenta={(id) => editar(id, 'presupuesto', true)}
        />
      )}
      {asistente && (
        <Asistente
          onCerrar={() => setAsistente(false)}
          onAbrir={(id) => {
            setDesdeAsistente(true)
            setAbierta(id)
          }}
        />
      )}
    </div>
  )
}

function Inicio({
  irA,
  nuevo,
  abrir
}: {
  irA: (s: Seccion) => void
  nuevo: (t: DatosOperacion['tipo']) => void
  abrir: (id: number) => void
}): React.JSX.Element {
  const [r, setR] = useState<ResumenInicio | null>(null)
  useEffect(() => {
    window.api.ops.inicio().then(setR)
  }, [])
  return (
    <>
      <div className="arriba">
        <h1>Inicio</h1>
        <button className="btn" onClick={() => nuevo('presupuesto')}>
          Nuevo presupuesto
        </button>
        <button className="btn principal" onClick={() => irA('vender')}>
          Nueva venta
        </button>
      </div>
      <div className="indicadores">
        <div>
          <small>Vendido este mes</small>
          <b>{pesos(r?.mes.total ?? 0)}</b>
          <small>
            {r?.mes.ventas === 1 ? '1 venta' : `${r?.mes.ventas ?? 0} ventas`} · hoy {pesos(r?.hoy ?? 0)}
          </small>
        </div>
        <div>
          <small>Te deben</small>
          <b>{pesos(r?.teDeben.total ?? 0)}</b>
          <small>{r?.teDeben.clientes === 1 ? '1 cliente' : `${r?.teDeben.clientes ?? 0} clientes`}</small>
        </div>
        <div>
          <small>Debés a proveedores</small>
          <b>{pesos(r?.debes.total ?? 0)}</b>
          <small>{r?.debes.proveedores === 1 ? '1 proveedor' : `${r?.debes.proveedores ?? 0} proveedores`}</small>
        </div>
        <div>
          <small>En efectivo</small>
          <b>{pesos(r?.efectivo ?? 0)}</b>
          <small>Saldo de la cuenta Caja</small>
        </div>
      </div>
      <div className="dos">
        <section>
          <h2>Para pedir al proveedor</h2>
          {!r?.paraPedir.length ? (
            <div className="vacio">Nada pendiente. Acá aparece lo que vendés sin stock y lo que baja del mínimo.</div>
          ) : (
            <ul className="lista-simple">
              {r.paraPedir.map((p) => (
                <li key={p.id}>
                  <span>
                    {p.nombre}
                    {p.codigo && <span className="m"> · {p.codigo}</span>}
                  </span>
                  <span className={p.stock < 0 ? 'mal' : 'alerta'}>
                    stock {p.stock}
                    {p.minimo != null ? ` (mín. ${p.minimo})` : ''}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section>
          <h2>Presupuestos abiertos</h2>
          {!r?.abiertos.length ? (
            <div className="vacio">No hay presupuestos esperando respuesta.</div>
          ) : (
            <ul className="lista-simple">
              {r.abiertos.map((p) => (
                <li key={p.id}>
                  <button className="enlace" onClick={() => abrir(p.id)}>
                    N° {p.numero} · {p.nombre}
                    {p.vehiculo ? ` · ${p.vehiculo}` : ''}
                  </button>
                  <span className="m">
                    {fecha(p.fecha)} · {p.son_opciones ? 'opciones' : pesos(p.total)}
                  </span>
                </li>
              ))}
              <li>
                <button className="enlace" onClick={() => irA('presupuestos')}>
                  Ver todos →
                </button>
              </li>
            </ul>
          )}
        </section>
      </div>
    </>
  )
}
