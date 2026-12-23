// Clientes y proveedores: lista con saldo, ficha, cuenta corriente, cobros/pagos y ajustes.
import { useCallback, useEffect, useState } from 'react'
import type { Cuentas as C, MedioPago } from '../../preload'
import { Aviso, fecha, mensajeError, Modal, numeroDe, pesos } from './comun'

type Lado = C.Lado
const hoy = (): string => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

const TXT = {
  cliente: {
    titulo: 'Clientes',
    nuevo: 'Nuevo cliente',
    buscar: 'Buscar por nombre, teléfono, documento, localidad o vehículo…',
    debe: 'Te debe',
    favor: 'A favor',
    mov: 'Registrar cobro',
    movTitulo: 'Cobro',
    vacio: 'Todavía no hay clientes. Se cargan acá, al vender o desde el asistente.'
  },
  proveedor: {
    titulo: 'Proveedores',
    nuevo: 'Nuevo proveedor',
    buscar: 'Buscar por nombre, CUIT o teléfono…',
    debe: 'Le debés',
    favor: 'A tu favor',
    mov: 'Registrar pago',
    movTitulo: 'Pago',
    vacio: 'Todavía no hay proveedores. Se cargan acá o al registrar una compra.'
  }
} as const

export function SaldoEtiqueta({ saldo, lado }: { saldo: number; lado: Lado }): React.JSX.Element {
  if (Math.abs(saldo) < 0.5) return <span className="estado pagada">Al día</span>
  return saldo > 0 ? (
    <span className="estado debe">
      {TXT[lado].debe} {pesos(saldo)}
    </span>
  ) : (
    <span className="estado abierto">
      {TXT[lado].favor} {pesos(-saldo)}
    </span>
  )
}

export function Cuentas({ lado, onAbrirOperacion }: { lado: Lado; onAbrirOperacion: (id: number) => void }): React.JSX.Element {
  const t = TXT[lado]
  const [f, setF] = useState<C.FiltroCuentas>({ texto: '', conSaldo: false, bajas: false })
  const [filas, setFilas] = useState<(C.ClienteListado | C.ProveedorListado)[] | null>(null)
  const [abierto, setAbierto] = useState<number | null>(null)
  const [editando, setEditando] = useState<number | 'nuevo' | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)

  const cargar = useCallback(async () => {
    setFilas(lado === 'cliente' ? await window.api.clientes.listar(f) : await window.api.proveedores.listar(f))
  }, [f, lado])
  useEffect(() => {
    const h = setTimeout(cargar, 150)
    return () => clearTimeout(h)
  }, [cargar])

  const total = filas?.reduce((s, x) => s + (x.saldo > 0 ? x.saldo : 0), 0) ?? 0
  const conDeuda = filas?.filter((x) => x.saldo > 0.5).length ?? 0

  return (
    <>
      <div className="arriba">
        <h1>{t.titulo}</h1>
        <button className="btn principal" onClick={() => setEditando('nuevo')}>
          {t.nuevo}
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
      <div className="filtros">
        <input type="search" placeholder={t.buscar} aria-label={`Buscar ${t.titulo.toLowerCase()}`} value={f.texto} onChange={(e) => setF({ ...f, texto: e.target.value })} />
        <label className="check">
          <input type="checkbox" checked={!!f.conSaldo} onChange={(e) => setF({ ...f, conSaldo: e.target.checked })} /> Solo con saldo
        </label>
        <label className="check">
          <input type="checkbox" checked={!!f.bajas} onChange={(e) => setF({ ...f, bajas: e.target.checked })} /> Dados de baja
        </label>
      </div>

      {filas == null ? (
        <div className="vacio">Cargando…</div>
      ) : filas.length === 0 ? (
        <div className="vacio">{f.texto || f.conSaldo || f.bajas ? 'No hay resultados con esos filtros.' : t.vacio}</div>
      ) : (
        <>
          <p className="m">
            {filas.length} {filas.length === 1 ? lado : t.titulo.toLowerCase()}
            {conDeuda > 0 && ` · ${lado === 'cliente' ? 'te deben' : 'les debés'} ${pesos(total)} entre ${conDeuda}`}
          </p>
          <table className="tabla">
            <thead>
              {lado === 'cliente' ? (
                <tr>
                  <th>Cliente</th>
                  <th>Vehículos</th>
                  <th>Localidad</th>
                  <th>Última compra</th>
                  <th className="num">Saldo</th>
                </tr>
              ) : (
                <tr>
                  <th>Proveedor</th>
                  <th>Teléfono</th>
                  <th className="num">Productos</th>
                  <th>Última compra</th>
                  <th className="num">Saldo</th>
                </tr>
              )}
            </thead>
            <tbody>
              {filas.map((x) => (
                <tr key={x.id} className="clic" onClick={() => setAbierto(x.id)}>
                  <td>
                    <button className="enlace" onClick={() => setAbierto(x.id)}>
                      {x.nombre}
                    </button>
                    <div className="m">
                      {lado === 'cliente'
                        ? [(x as C.ClienteListado).documento, (x as C.ClienteListado).telefono].filter(Boolean).join(' · ')
                        : [(x as C.ProveedorListado).fantasia, (x as C.ProveedorListado).cuit].filter(Boolean).join(' · ')}
                    </div>
                  </td>
                  {lado === 'cliente' ? (
                    <>
                      <td>{(x as C.ClienteListado).vehiculos ?? '—'}</td>
                      <td>{(x as C.ClienteListado).localidad ?? '—'}</td>
                    </>
                  ) : (
                    <>
                      <td>{(x as C.ProveedorListado).telefono ?? '—'}</td>
                      <td className="num">{(x as C.ProveedorListado).productos || '—'}</td>
                    </>
                  )}
                  <td>{x.ultima ? fecha(x.ultima) : '—'}</td>
                  <td className="num">
                    <SaldoEtiqueta saldo={x.saldo} lado={lado} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}

      {abierto != null && (
        <CuentaCorriente
          lado={lado}
          id={abierto}
          onCerrar={() => {
            setAbierto(null)
            cargar()
          }}
          onEditar={() => setEditando(abierto)}
          onAbrirOperacion={onAbrirOperacion}
        />
      )}
      {editando != null &&
        (lado === 'cliente' ? (
          <FichaCliente
            id={editando === 'nuevo' ? null : editando}
            onCerrar={(msg, id) => {
              setEditando(null)
              if (msg) setAviso(msg)
              if (id && editando === 'nuevo') setAbierto(id)
              cargar()
            }}
          />
        ) : (
          <FichaProveedor
            id={editando === 'nuevo' ? null : editando}
            onCerrar={(msg, id) => {
              setEditando(null)
              if (msg) setAviso(msg)
              if (id && editando === 'nuevo') setAbierto(id)
              cargar()
            }}
          />
        ))}
    </>
  )
}

// ---------- Cuenta corriente ----------

function CuentaCorriente({
  lado,
  id,
  onCerrar,
  onEditar,
  onAbrirOperacion
}: {
  lado: Lado
  id: number
  onCerrar: () => void
  onEditar: () => void
  onAbrirOperacion: (id: number) => void
}): React.JSX.Element {
  const t = TXT[lado]
  const [cc, setCc] = useState<Awaited<ReturnType<Window['api']['cuentas']['corriente']>> | null>(null)
  const [accion, setAccion] = useState<'mov' | 'ajuste' | null>(null)
  const [aviso, setAviso] = useState<{ tipo: 'ok' | 'error'; texto: string } | null>(null)
  const [activo, setActivo] = useState(true)

  const cargar = useCallback(async () => {
    setCc(await window.api.cuentas.corriente(lado, id))
    const d = lado === 'cliente' ? await window.api.clientes.obtener(id) : await window.api.proveedores.obtener(id)
    setActivo(d.activo)
  }, [lado, id])
  useEffect(() => {
    cargar()
  }, [cargar])

  const baja = async (): Promise<void> => {
    try {
      await (lado === 'cliente' ? window.api.clientes.baja(id, activo) : window.api.proveedores.baja(id, activo))
      setAviso({ tipo: 'ok', texto: activo ? 'Dado de baja.' : 'Dado de alta de nuevo.' })
      cargar()
    } catch (e) {
      setAviso({ tipo: 'error', texto: mensajeError(e) })
    }
  }

  return (
    <Modal titulo={cc?.nombre ?? '…'} onCerrar={onCerrar} ancho={960}>
      {!cc ? (
        'Cargando…'
      ) : (
        <>
          <div className="cc-cab">
            <div>
              <small>{Math.abs(cc.saldo) < 0.5 ? 'Saldo' : cc.saldo > 0 ? t.debe : t.favor}</small>
              <b className={cc.saldo > 0.5 ? 'mal' : undefined}>{pesos(Math.abs(cc.saldo))}</b>
              {cc.telefono && <span className="m">Tel. {cc.telefono}</span>}
              {!activo && <span className="estado anulada">Dado de baja</span>}
            </div>
            <div className="acciones-detalle">
              <button className="btn principal" onClick={() => setAccion('mov')}>
                {t.mov}
              </button>
              <button className="btn" onClick={() => setAccion('ajuste')}>
                Ajuste / nota de crédito
              </button>
              <button
                className="btn"
                onClick={async () => {
                  await window.api.cuentas.whatsapp(lado, id)
                  setAviso({ tipo: 'ok', texto: 'Resumen copiado: pegalo en WhatsApp.' })
                }}
              >
                Copiar resumen para WhatsApp
              </button>
              <button className="btn" onClick={onEditar}>
                Editar datos
              </button>
              <button className="btn" onClick={baja}>
                {activo ? 'Dar de baja' : 'Dar de alta'}
              </button>
            </div>
          </div>
          {aviso && <Aviso tipo={aviso.tipo}>{aviso.texto}</Aviso>}
          {cc.movimientos.length === 0 ? (
            <div className="vacio">Sin movimientos todavía.</div>
          ) : (
            <table className="tabla compacta">
              <thead>
                <tr>
                  <th>Fecha</th>
                  <th>Movimiento</th>
                  <th>Detalle</th>
                  <th className="num">{lado === 'cliente' ? 'Compró' : 'Compraste'}</th>
                  <th className="num">Pagó</th>
                  <th className="num">Saldo</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {[...cc.movimientos].reverse().map((m, i) => (
                  <tr key={m.id ?? 'ini' + i} className={m.anulada ? 'anulada' : undefined}>
                    <td>{m.fecha ? fecha(m.fecha) : '—'}</td>
                    <td>
                      {(m.tipo === 'Venta' || m.tipo === 'Compra') && m.id ? (
                        <button className="enlace" onClick={() => onAbrirOperacion(m.id!)}>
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
                    <td className="detalle-mov">{m.detalle}</td>
                    <td className="num">{m.cargo ? pesos(m.cargo) : ''}</td>
                    <td className="num">{m.pago ? pesos(m.pago) : ''}</td>
                    <td className="num">{m.anulada ? '' : pesos(m.saldo)}</td>
                    <td>
                      {m.id && ['Cobro', 'Pago', 'Ajuste'].includes(m.tipo) && (
                        <AnularBoton
                          anulada={m.anulada}
                          onConfirmar={async () => {
                            await window.api.caja.anular(m.id!, !m.anulada)
                            cargar()
                          }}
                        />
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {accion === 'mov' && (
            <RegistrarMovimiento
              lado={lado}
              id={id}
              saldo={cc.saldo}
              onCerrar={(msg) => {
                setAccion(null)
                if (msg) setAviso({ tipo: 'ok', texto: msg })
                cargar()
              }}
            />
          )}
          {accion === 'ajuste' && (
            <RegistrarAjuste
              lado={lado}
              id={id}
              onCerrar={(msg) => {
                setAccion(null)
                if (msg) setAviso({ tipo: 'ok', texto: msg })
                cargar()
              }}
            />
          )}
        </>
      )}
    </Modal>
  )
}

/** Anular con doble clic: el primero pide confirmar. */
export function AnularBoton({ anulada, onConfirmar }: { anulada: boolean; onConfirmar: () => Promise<void> }): React.JSX.Element {
  const [seguro, setSeguro] = useState(false)
  useEffect(() => {
    if (!seguro) return
    const h = setTimeout(() => setSeguro(false), 4000)
    return () => clearTimeout(h)
  }, [seguro])
  return (
    <button
      className={seguro ? 'btn chico peligro' : 'btn chico'}
      onClick={async (e) => {
        e.stopPropagation()
        if (anulada || seguro) {
          setSeguro(false)
          await onConfirmar()
        } else setSeguro(true)
      }}
    >
      {anulada ? 'Recuperar' : seguro ? '¿Anular? Tocá de nuevo' : 'Anular'}
    </button>
  )
}

function RegistrarMovimiento({ lado, id, saldo, onCerrar }: { lado: Lado; id: number; saldo: number; onCerrar: (msg?: string) => void }): React.JSX.Element {
  const [medios, setMedios] = useState<MedioPago[]>([])
  const [f, setF] = useState(hoy())
  const [pagos, setPagos] = useState<{ medio_id: number; texto: string }[]>([])
  const [nota, setNota] = useState('')
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    window.api.ops.medios().then((m) => {
      setMedios(m)
      setPagos([{ medio_id: m[0]?.id ?? 0, texto: saldo > 0 ? String(Math.round(saldo)) : '' }])
    })
  }, [saldo])
  const total = pagos.reduce((s, p) => s + (numeroDe(p.texto) ?? 0), 0)
  const neto =
    lado === 'cliente'
      ? pagos.reduce((s, p) => s + (numeroDe(p.texto) ?? 0) / (1 + (medios.find((m) => m.id === p.medio_id)?.recargo ?? 0) / 100), 0)
      : total
  const guardar = async (): Promise<void> => {
    try {
      const r = await window.api.cuentas.movimiento({ lado, id, fecha: f, nota: nota || null, pagos: pagos.map((p) => ({ medio_id: p.medio_id, importe: numeroDe(p.texto) ?? 0 })) })
      onCerrar(`${TXT[lado].movTitulo} N° ${r.numero} registrado.`)
    } catch (e) {
      setError(mensajeError(e))
    }
  }
  return (
    <Modal
      titulo={TXT[lado].mov}
      onCerrar={() => onCerrar()}
      ancho={560}
      pie={
        <>
          {error && <span className="mal">{error}</span>}
          <button className="btn" onClick={() => onCerrar()}>
            Cancelar
          </button>
          <button className="btn principal" onClick={guardar} disabled={!(total > 0)}>
            Guardar
          </button>
        </>
      }
    >
      <p className="m">
        Saldo actual: <b>{pesos(saldo)}</b>
      </p>
      <div className="formulario">
        <label>
          Fecha
          <input type="date" value={f} onChange={(e) => setF(e.target.value)} />
        </label>
      </div>
      {pagos.map((p, i) => (
        <div className="en-linea" key={i}>
          <select aria-label="Medio de pago" value={p.medio_id} onChange={(e) => setPagos(pagos.map((x, k) => (k === i ? { ...x, medio_id: Number(e.target.value) } : x)))}>
            {medios.map((m) => (
              <option key={m.id} value={m.id}>
                {m.nombre}
              </option>
            ))}
          </select>
          <input
            inputMode="decimal"
            aria-label="Importe"
            placeholder="Importe"
            value={p.texto}
            autoFocus={i === 0}
            onChange={(e) => setPagos(pagos.map((x, k) => (k === i ? { ...x, texto: e.target.value } : x)))}
          />
          {pagos.length > 1 && (
            <button className="btn chico" aria-label="Quitar" onClick={() => setPagos(pagos.filter((_, k) => k !== i))}>
              ✕
            </button>
          )}
        </div>
      ))}
      <button className="enlace" onClick={() => setPagos([...pagos, { medio_id: medios[0]?.id ?? 0, texto: '' }])}>
        + Otro medio
      </button>
      <div className="formulario" style={{ marginTop: 12 }}>
        <label className="ancho">
          Nota
          <input value={nota} onChange={(e) => setNota(e.target.value)} placeholder="Opcional" />
        </label>
      </div>
      <p className="m">
        {lado === 'cliente' && Math.abs(neto - total) > 0.5 && <>Te quedan {pesos(neto)} después de la comisión. </>}
        Saldo después: <b>{pesos(saldo - total)}</b>
      </p>
    </Modal>
  )
}

function RegistrarAjuste({ lado, id, onCerrar }: { lado: Lado; id: number; onCerrar: (msg?: string) => void }): React.JSX.Element {
  const [f, setF] = useState(hoy())
  const [sentido, setSentido] = useState<'baja' | 'sube'>('baja')
  const [importe, setImporte] = useState('')
  const [nota, setNota] = useState('')
  const [error, setError] = useState<string | null>(null)
  const guardar = async (): Promise<void> => {
    try {
      const n = numeroDe(importe) ?? 0
      await window.api.cuentas.ajuste({ lado, id, fecha: f, importe: sentido === 'baja' ? -n : n, nota })
      onCerrar('Ajuste registrado.')
    } catch (e) {
      setError(mensajeError(e))
    }
  }
  const quien = lado === 'cliente' ? 'lo que te debe' : 'lo que le debés'
  return (
    <Modal
      titulo="Ajuste / nota de crédito"
      onCerrar={() => onCerrar()}
      ancho={560}
      pie={
        <>
          {error && <span className="mal">{error}</span>}
          <button className="btn" onClick={() => onCerrar()}>
            Cancelar
          </button>
          <button className="btn principal" onClick={guardar}>
            Guardar
          </button>
        </>
      }
    >
      <p className="m">Corrige la cuenta sin mover plata ni stock (descuento posterior, devolución, error de carga).</p>
      <div className="formulario">
        <label>
          Fecha
          <input type="date" value={f} onChange={(e) => setF(e.target.value)} />
        </label>
        <label>
          Qué hace
          <select value={sentido} onChange={(e) => setSentido(e.target.value as 'baja' | 'sube')}>
            <option value="baja">Baja {quien}</option>
            <option value="sube">Sube {quien}</option>
          </select>
        </label>
        <label>
          Importe
          <input inputMode="decimal" value={importe} onChange={(e) => setImporte(e.target.value)} autoFocus />
        </label>
        <label className="ancho">
          Motivo
          <input value={nota} onChange={(e) => setNota(e.target.value)} placeholder="Ej: devolvió el acople" />
        </label>
      </div>
    </Modal>
  )
}

// ---------- Fichas ----------

const CLIENTE_VACIO: C.DatosCliente = {
  nombre: '',
  tipo_doc: 'DNI',
  documento: null,
  condicion_iva: 'CF',
  domicilio: null,
  localidad: null,
  telefono: null,
  email: null,
  nota: null,
  saldo_inicial: 0,
  saldo_inicial_fecha: null,
  activo: true,
  vehiculos: []
}

function FichaCliente({ id, onCerrar }: { id: number | null; onCerrar: (msg?: string, id?: number) => void }): React.JSX.Element {
  const [d, setD] = useState<C.DatosCliente | null>(id ? null : CLIENTE_VACIO)
  const [saldoTxt, setSaldoTxt] = useState('')
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    if (id)
      window.api.clientes.obtener(id).then((c) => {
        setD(c)
        setSaldoTxt(c.saldo_inicial ? String(c.saldo_inicial) : '')
      })
  }, [id])
  if (!d) return <Modal titulo="Cliente" onCerrar={() => onCerrar()}>Cargando…</Modal>
  const s = (k: keyof C.DatosCliente) => ({
    value: (d[k] as string | null) ?? '',
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setD({ ...d, [k]: e.target.value })
  })
  const veh = (i: number, k: keyof C.Vehiculo, v: string): void => setD({ ...d, vehiculos: d.vehiculos.map((x, j) => (j === i ? { ...x, [k]: v } : x)) })
  const guardar = async (): Promise<void> => {
    try {
      const nuevo = await window.api.clientes.guardar({ ...d, saldo_inicial: numeroDe(saldoTxt) ?? 0 })
      onCerrar(id ? 'Cliente guardado.' : 'Cliente creado.', nuevo)
    } catch (e) {
      setError(mensajeError(e))
    }
  }
  return (
    <Modal
      titulo={id ? 'Editar cliente' : 'Nuevo cliente'}
      onCerrar={() => onCerrar()}
      pie={
        <>
          {error && <span className="mal">{error}</span>}
          <button className="btn" onClick={() => onCerrar()}>
            Cancelar
          </button>
          <button className="btn principal" onClick={guardar}>
            Guardar
          </button>
        </>
      }
    >
      <div className="formulario">
        <label className="ancho">
          Nombre o razón social
          <input {...s('nombre')} autoFocus />
        </label>
        <label>
          Teléfono / WhatsApp
          <input {...s('telefono')} />
        </label>
        <label>
          Condición frente al IVA
          <select {...s('condicion_iva')}>
            <option value="CF">Consumidor final</option>
            <option value="MT">Monotributista</option>
            <option value="RI">Responsable inscripto</option>
            <option value="EX">Exento</option>
          </select>
        </label>
        <label>
          Tipo de documento
          <select {...s('tipo_doc')}>
            <option value="DNI">DNI</option>
            <option value="CUIT">CUIT</option>
            <option value="CUIL">CUIL</option>
          </select>
        </label>
        <label>
          Número
          <input {...s('documento')} inputMode="numeric" />
        </label>
        <label>
          Domicilio
          <input {...s('domicilio')} />
        </label>
        <label>
          Localidad
          <input {...s('localidad')} />
        </label>
        <label>
          Email
          <input {...s('email')} type="email" />
        </label>
        <label className="ancho">
          Nota
          <input {...s('nota')} />
        </label>
      </div>
      <p className="m">Para factura A hace falta CUIT y responsable inscripto. Al consumidor final alcanza con el nombre.</p>

      <h3>Vehículos</h3>
      {d.vehiculos.map((v, i) => (
        <div className="en-linea vehiculo" key={v.id ?? 'n' + i}>
          <input aria-label="Modelo" placeholder="Modelo, ej: Toyota Hilux D/C" value={v.modelo} onChange={(e) => veh(i, 'modelo', e.target.value)} />
          <input aria-label="Año" placeholder="Año" value={v.anio ?? ''} onChange={(e) => veh(i, 'anio', e.target.value)} />
          <input aria-label="Patente" placeholder="Patente" value={v.patente ?? ''} onChange={(e) => veh(i, 'patente', e.target.value)} />
          <input aria-label="Color" placeholder="Color" value={v.color ?? ''} onChange={(e) => veh(i, 'color', e.target.value)} />
          <button className="btn chico" aria-label="Quitar vehículo" onClick={() => setD({ ...d, vehiculos: d.vehiculos.filter((_, j) => j !== i) })}>
            ✕
          </button>
        </div>
      ))}
      <button className="enlace" onClick={() => setD({ ...d, vehiculos: [...d.vehiculos, { modelo: '', anio: null, patente: null, color: null, nota: null }] })}>
        + Agregar vehículo
      </button>

      <h3>Saldo inicial</h3>
      <div className="formulario">
        <label>
          Lo que debía al empezar
          <input inputMode="decimal" value={saldoTxt} onChange={(e) => setSaldoTxt(e.target.value)} placeholder="0 (negativo si tenía a favor)" />
        </label>
        <label>
          Al día
          <input type="date" value={d.saldo_inicial_fecha ?? ''} onChange={(e) => setD({ ...d, saldo_inicial_fecha: e.target.value || null })} />
        </label>
      </div>
    </Modal>
  )
}

const PROVEEDOR_VACIO: C.DatosProveedor = {
  nombre: '',
  fantasia: null,
  cuit: null,
  domicilio: null,
  localidad: null,
  telefono: null,
  nota: null,
  saldo_inicial: 0,
  saldo_inicial_fecha: null,
  bonificacion: 0,
  lista_con_iva: false,
  activo: true
}

function FichaProveedor({ id, onCerrar }: { id: number | null; onCerrar: (msg?: string, id?: number) => void }): React.JSX.Element {
  const [d, setD] = useState<C.DatosProveedor | null>(id ? null : PROVEEDOR_VACIO)
  const [saldoTxt, setSaldoTxt] = useState('')
  const [bonTxt, setBonTxt] = useState('')
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    if (id)
      window.api.proveedores.obtener(id).then((p) => {
        setD(p)
        setSaldoTxt(p.saldo_inicial ? String(p.saldo_inicial) : '')
        setBonTxt(p.bonificacion ? String(p.bonificacion) : '')
      })
  }, [id])
  if (!d) return <Modal titulo="Proveedor" onCerrar={() => onCerrar()}>Cargando…</Modal>
  const s = (k: keyof C.DatosProveedor) => ({
    value: (d[k] as string | null) ?? '',
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => setD({ ...d, [k]: e.target.value })
  })
  const guardar = async (): Promise<void> => {
    try {
      const nuevo = await window.api.proveedores.guardar({ ...d, saldo_inicial: numeroDe(saldoTxt) ?? 0, bonificacion: numeroDe(bonTxt) ?? 0 })
      onCerrar(id ? 'Proveedor guardado.' : 'Proveedor creado.', nuevo)
    } catch (e) {
      setError(mensajeError(e))
    }
  }
  return (
    <Modal
      titulo={id ? 'Editar proveedor' : 'Nuevo proveedor'}
      onCerrar={() => onCerrar()}
      pie={
        <>
          {error && <span className="mal">{error}</span>}
          <button className="btn" onClick={() => onCerrar()}>
            Cancelar
          </button>
          <button className="btn principal" onClick={guardar}>
            Guardar
          </button>
        </>
      }
    >
      <div className="formulario">
        <label className="ancho">
          Razón social
          <input {...s('nombre')} autoFocus />
        </label>
        <label>
          Nombre de fantasía
          <input {...s('fantasia')} />
        </label>
        <label>
          CUIT
          <input {...s('cuit')} inputMode="numeric" />
        </label>
        <label>
          Teléfono
          <input {...s('telefono')} />
        </label>
        <label>
          Domicilio
          <input {...s('domicilio')} />
        </label>
        <label>
          Localidad
          <input {...s('localidad')} />
        </label>
        <label className="ancho">
          Nota
          <input {...s('nota')} />
        </label>
      </div>
      <h3>Su lista de precios</h3>
      <div className="formulario">
        <label>
          Bonificación que te hace (%)
          <input inputMode="decimal" value={bonTxt} onChange={(e) => setBonTxt(e.target.value)} placeholder="0" />
        </label>
        <label className="check">
          <input type="checkbox" checked={d.lista_con_iva} onChange={(e) => setD({ ...d, lista_con_iva: e.target.checked })} /> Sus precios traen IVA
        </label>
      </div>
      <h3>Saldo inicial</h3>
      <div className="formulario">
        <label>
          Lo que le debías al empezar
          <input inputMode="decimal" value={saldoTxt} onChange={(e) => setSaldoTxt(e.target.value)} placeholder="0 (negativo si tenías a favor)" />
        </label>
        <label>
          Al día
          <input type="date" value={d.saldo_inicial_fecha ?? ''} onChange={(e) => setD({ ...d, saldo_inicial_fecha: e.target.value || null })} />
        </label>
      </div>
    </Modal>
  )
}
