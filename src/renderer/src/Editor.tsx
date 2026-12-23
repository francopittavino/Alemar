import { useEffect, useRef, useState } from 'react'
import type { ClienteBuscado, DatosOperacion, MedioPago, ProductoBuscado, Totales } from '../../preload'
import { Aviso, mensajeError, numeroDe, pesos } from './comun'

type Tipo = DatosOperacion['tipo']

const hoy = (): string => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

const vacia = (tipo: Tipo): DatosOperacion => ({
  tipo,
  fecha: hoy(),
  cliente_id: null,
  nombre: null,
  vehiculo: null,
  titulo: null,
  modo_precio: 'contado',
  descuento: 0,
  son_opciones: tipo === 'presupuesto',
  nota: null,
  items: [],
  pagos: []
})

const claveBorrador = (tipo: Tipo): string => `alemar:borrador:${tipo}`

/** Número para mostrar en un campo editable (sin separadores de miles, coma decimal). */
const aTexto = (n: number | null | undefined): string => (n == null ? '' : n.toLocaleString('es-AR', { maximumFractionDigits: 2 }))

export function Editor({
  tipo,
  inicial,
  onListo,
  onCancelar
}: {
  tipo: Tipo
  inicial?: DatosOperacion | null
  onListo: (id: number, tipo: Tipo) => void
  onCancelar?: () => void
}): React.JSX.Element {
  // Una operación nueva retoma el borrador que quedó sin guardar.
  const [d, setD] = useState<DatosOperacion>(() => {
    if (inicial) return inicial
    try {
      const b = localStorage.getItem(claveBorrador(tipo))
      if (b) return { ...vacia(tipo), ...JSON.parse(b), tipo }
    } catch {
      /* borrador roto: se empieza de cero */
    }
    return vacia(tipo)
  })
  const [totales, setTotales] = useState<Totales | null>(null)
  const [medios, setMedios] = useState<MedioPago[]>([])
  const [clienteSel, setClienteSel] = useState<ClienteBuscado | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [guardando, setGuardando] = useState(false)
  // Mientras el usuario no toque el importe, el pago único sigue al total.
  const [pagoAuto, setPagoAuto] = useState(!inicial?.id)
  const esNueva = !d.id

  useEffect(() => {
    window.api.ops.medios().then(setMedios)
  }, [])

  // Datos del cliente elegido (saldo y vehículos).
  useEffect(() => {
    if (!d.cliente_id) return setClienteSel(null)
    if (clienteSel?.id === d.cliente_id) return
    window.api.ops.buscarClientes('').then((cs) => setClienteSel(cs.find((c) => c.id === d.cliente_id) ?? null))
  }, [d.cliente_id, clienteSel?.id])

  // Totales en vivo (los calcula el sistema, con las mismas reglas que al guardar).
  useEffect(() => {
    let vigente = true
    window.api.ops
      .calcular(d)
      .then((t) => vigente && setTotales(t))
      .catch(() => undefined)
    return () => {
      vigente = false
    }
  }, [d])

  // Borrador automático de lo nuevo.
  useEffect(() => {
    if (!esNueva || d.presupuesto_id) return
    if (d.items.length || d.cliente_id || d.nombre || d.vehiculo || d.titulo || d.nota) localStorage.setItem(claveBorrador(tipo), JSON.stringify(d))
    else localStorage.removeItem(claveBorrador(tipo))
  }, [d, esNueva, tipo])

  // Venta: un pago en efectivo por el total, hasta que el usuario lo cambie.
  useEffect(() => {
    if (tipo !== 'venta' || !pagoAuto || !totales || !medios.length) return
    const medio = d.pagos[0]?.medio_id ?? medios[0].id
    if (d.pagos.length <= 1 && d.pagos[0]?.importe !== totales.total) setD((x) => ({ ...x, pagos: totales.total ? [{ medio_id: medio, importe: totales.total }] : [] }))
  }, [tipo, pagoAuto, totales, medios, d.pagos])

  const set = (cambio: Partial<DatosOperacion>): void => setD((x) => ({ ...x, ...cambio }))
  const setItem = (i: number, cambio: Partial<DatosOperacion['items'][number]>): void =>
    setD((x) => ({ ...x, items: x.items.map((it, k) => (k === i ? { ...it, ...cambio } : it)) }))

  const agregarProducto = (p: ProductoBuscado): void => {
    setD((x) => {
      const ya = x.items.findIndex((i) => i.producto_id === p.id)
      // En una venta, repetir el producto suma cantidad; en un presupuesto puede ser otra opción igual.
      if (ya >= 0 && x.tipo === 'venta') return { ...x, items: x.items.map((it, k) => (k === ya ? { ...it, cantidad: it.cantidad + 1 } : it)) }
      return { ...x, items: [...x.items, { producto_id: p.id, codigo: p.codigo, descripcion: p.nombre, cantidad: 1, precio_contado: p.contado ?? 0 }] }
    })
  }

  const guardar = async (): Promise<void> => {
    setError(null)
    setGuardando(true)
    try {
      const r = await window.api.ops.guardar(d)
      if (esNueva) localStorage.removeItem(claveBorrador(tipo))
      onListo(r.id, tipo)
    } catch (e) {
      setError(mensajeError(e))
      setGuardando(false)
    }
  }

  const descartar = (): void => {
    localStorage.removeItem(claveBorrador(tipo))
    setD(vacia(tipo))
    setPagoAuto(true)
    setError(null)
    onCancelar?.()
  }

  const pagado = d.pagos.reduce((s, p) => s + (p.importe || 0), 0)
  const neto = d.pagos.reduce((s, p) => s + (p.importe || 0) / (1 + (medios.find((m) => m.id === p.medio_id)?.recargo ?? 0) / 100), 0)
  const diferencia = totales ? Math.round((totales.total - pagado) * 100) / 100 : 0
  const titulo = d.id
    ? `${tipo === 'venta' ? 'Editar venta' : 'Editar presupuesto'}`
    : d.presupuesto_id
      ? 'Pasar presupuesto a venta'
      : tipo === 'venta'
        ? 'Nueva venta'
        : 'Nuevo presupuesto'
  const bajoCosto = totales?.items.some((i) => i.bajo_costo)

  return (
    <div className="editor">
      <div className="arriba">
        <h1>{titulo}</h1>
        {(d.items.length > 0 || !esNueva || onCancelar) && (
          <button className="btn" onClick={descartar}>
            {esNueva ? 'Descartar' : 'Cancelar'}
          </button>
        )}
        <button className="btn principal" onClick={guardar} disabled={guardando || !d.items.length}>
          {guardando ? 'Guardando…' : tipo === 'venta' ? 'Guardar venta' : 'Guardar presupuesto'}
        </button>
      </div>
      {error && <Aviso tipo="error">{error}</Aviso>}
      {d.presupuesto_id && d.items.length > 1 && (
        <Aviso>Si eran opciones, dejá solo lo que el cliente eligió (tocá ✕ en las demás). Los precios se actualizaron a los de hoy.</Aviso>
      )}

      <div className="editor-cuerpo">
        <section className="editor-items">
          <Buscador onElegir={agregarProducto} />
          {d.items.length === 0 ? (
            <div className="vacio">
              Buscá productos por nombre, código, marca o vehículo (por ejemplo “tapa hilux”) y tocá Enter para agregarlos.
            </div>
          ) : (
            <table className="tabla items">
              <thead>
                <tr>
                  <th>Producto</th>
                  <th className="num">Cant.</th>
                  <th className="num">Contado c/u</th>
                  {tipo === 'presupuesto' ? (
                    <>
                      <th className="num">Lista</th>
                      <th className="num">{totales?.cuotas ?? 6} cuotas de</th>
                    </>
                  ) : (
                    <th className="num">{d.modo_precio === 'lista' ? 'Lista c/u' : ''}</th>
                  )}
                  <th className="num">{tipo === 'presupuesto' ? 'Contado' : 'Importe'}</th>
                  <th aria-label="Quitar" />
                </tr>
              </thead>
              <tbody>
                {d.items.map((it, i) => {
                  const c = totales?.items[i]
                  return (
                    <tr key={i}>
                      <td>
                        <input
                          className="celda ancha"
                          aria-label={`Descripción del renglón ${i + 1}`}
                          value={it.descripcion}
                          placeholder="Descripción"
                          onChange={(e) => setItem(i, { descripcion: e.target.value })}
                        />
                        <div className="m">
                          {it.codigo ?? (it.producto_id ? '' : 'Escrito a mano')}
                          {c?.bajo_costo && <span className="etiqueta mal">bajo costo</span>}
                        </div>
                      </td>
                      <td className="num">
                        <CampoNumero
                          aria-label={`Cantidad del renglón ${i + 1}`}
                          className="celda chica"
                          valor={it.cantidad}
                          onCambio={(n) => setItem(i, { cantidad: n ?? 0 })}
                        />
                      </td>
                      <td className="num">
                        <CampoNumero
                          aria-label={`Precio contado del renglón ${i + 1}`}
                          className="celda media"
                          valor={it.precio_contado}
                          onCambio={(n) => setItem(i, { precio_contado: n ?? 0 })}
                        />
                      </td>
                      {tipo === 'presupuesto' ? (
                        <>
                          <td className="num">{pesos(c?.lista_total)}</td>
                          <td className="num">{pesos(c?.cuota)}</td>
                        </>
                      ) : (
                        <td className="num m">{d.modo_precio === 'lista' ? pesos(c?.unitario) : ''}</td>
                      )}
                      <td className="num fuerte">{pesos(tipo === 'presupuesto' ? c?.contado_total : c?.subtotal)}</td>
                      <td>
                        <button className="btn chico" aria-label={`Quitar ${it.descripcion}`} onClick={() => set({ items: d.items.filter((_, k) => k !== i) })}>
                          ✕
                        </button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          )}
          <div className="en-linea">
            <button className="btn chico" onClick={() => set({ items: [...d.items, { producto_id: null, descripcion: '', cantidad: 1, precio_contado: 0 }] })}>
              + Ítem escrito a mano
            </button>
          </div>
          {bajoCosto && <Aviso tipo="error">Hay productos con precio por debajo del costo con IVA.</Aviso>}

          {totales && d.items.length > 0 && (
            <div className="editor-totales">
              {tipo === 'presupuesto' ? (
                totales.sumar ? (
                  <>
                    <div>
                      <small>Total de lista</small>
                      <b>{pesos(totales.total_lista)}</b>
                      <small>
                        o {totales.cuotas} cuotas de {pesos(totales.cuota)}
                      </small>
                    </div>
                    <div className="destacado">
                      <small>Total contado</small>
                      <b>{pesos(totales.total_contado)}</b>
                    </div>
                  </>
                ) : (
                  <div>
                    <small>Son {d.items.length} opciones para elegir</small>
                    <b>No se suman</b>
                  </div>
                )
              ) : (
                <>
                  {d.descuento > 0 && (
                    <div>
                      <small>Subtotal · descuento {d.descuento}%</small>
                      <b>
                        {pesos(totales.bruto)} − {pesos(totales.descuento_importe)}
                      </b>
                    </div>
                  )}
                  <div className="destacado">
                    <small>Total {d.modo_precio === 'lista' ? '(precio de lista)' : 'contado'}</small>
                    <b>{pesos(totales.total)}</b>
                  </div>
                </>
              )}
            </div>
          )}
        </section>

        <aside className="editor-datos">
          <SelectorCliente
            clienteId={d.cliente_id}
            cliente={clienteSel}
            nombre={d.nombre}
            onCliente={(c) => {
              setClienteSel(c)
              set({ cliente_id: c?.id ?? null, nombre: null, vehiculo: d.vehiculo || (c?.vehiculos.length === 1 ? c.vehiculos[0] : d.vehiculo) })
            }}
            onNombre={(n) => set({ cliente_id: null, nombre: n })}
          />
          <label>
            Vehículo
            <input
              list="vehiculos-cliente"
              value={d.vehiculo ?? ''}
              placeholder="Ej: Toyota Hilux D/C 2020"
              onChange={(e) => set({ vehiculo: e.target.value })}
            />
            <datalist id="vehiculos-cliente">
              {clienteSel?.vehiculos.map((v) => (
                <option key={v} value={v} />
              ))}
            </datalist>
          </label>
          {tipo === 'presupuesto' && (
            <>
              <label>
                Título
                <input value={d.titulo ?? ''} placeholder="Ej: Tapas rígidas · Hilux" onChange={(e) => set({ titulo: e.target.value })} />
              </label>
              <label className="check">
                <input type="checkbox" checked={d.son_opciones} onChange={(e) => set({ son_opciones: e.target.checked })} /> Son opciones para elegir (no se suman)
              </label>
            </>
          )}
          {tipo === 'venta' && (
            <fieldset className="modo">
              <legend>Precio</legend>
              <label className="check">
                <input type="radio" name="modo" checked={d.modo_precio === 'contado'} onChange={() => set({ modo_precio: 'contado' })} /> Contado (efectivo o transferencia)
              </label>
              <label className="check">
                <input type="radio" name="modo" checked={d.modo_precio === 'lista'} onChange={() => set({ modo_precio: 'lista' })} /> Lista (tarjeta, hasta {totales?.cuotas ?? 6} cuotas)
              </label>
            </fieldset>
          )}
          <div className="dos-campos">
            <label>
              Fecha
              <input type="date" value={d.fecha} onChange={(e) => set({ fecha: e.target.value })} />
            </label>
            <label>
              Descuento %
              <CampoNumero valor={d.descuento || null} onCambio={(n) => set({ descuento: Math.min(100, Math.max(0, n ?? 0)) })} placeholder="0" />
            </label>
          </div>
          <label>
            Nota
            <textarea rows={2} value={d.nota ?? ''} onChange={(e) => set({ nota: e.target.value })} />
          </label>

          {tipo === 'venta' && (
            <div className="pagos">
              <h3>Pagos</h3>
              {d.pagos.map((p, i) => (
                <div key={i} className="pago">
                  <select
                    aria-label={`Medio del pago ${i + 1}`}
                    value={p.medio_id}
                    onChange={(e) => set({ pagos: d.pagos.map((x, k) => (k === i ? { ...x, medio_id: Number(e.target.value) } : x)) })}
                  >
                    {medios.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.nombre}
                      </option>
                    ))}
                  </select>
                  <CampoNumero
                    aria-label={`Importe del pago ${i + 1}`}
                    valor={p.importe}
                    onCambio={(n) => {
                      setPagoAuto(false)
                      set({ pagos: d.pagos.map((x, k) => (k === i ? { ...x, importe: n ?? 0 } : x)) })
                    }}
                  />
                  <button
                    className="btn chico"
                    aria-label="Quitar pago"
                    onClick={() => {
                      setPagoAuto(false)
                      set({ pagos: d.pagos.filter((_, k) => k !== i) })
                    }}
                  >
                    ✕
                  </button>
                </div>
              ))}
              <button
                className="btn chico"
                onClick={() => {
                  setPagoAuto(false)
                  set({ pagos: [...d.pagos, { medio_id: medios[0]?.id ?? 1, importe: Math.max(0, diferencia) }] })
                }}
              >
                + Otro medio de pago
              </button>
              {totales && d.items.length > 0 && (
                <div className="m saldo-pago">
                  {Math.abs(neto - pagado) > 1 && <div>Te quedan {pesos(neto)} después de las comisiones.</div>}
                  {diferencia > 0.5 && (
                    <div className={d.cliente_id ? 'alerta' : 'mal'}>
                      Falta cobrar {pesos(diferencia)}
                      {d.cliente_id ? ': queda en la cuenta del cliente.' : '. Para dejarlo en cuenta elegí un cliente cargado.'}
                    </div>
                  )}
                  {diferencia < -0.5 && <div className="alerta">Pagos de más: {pesos(-diferencia)}{d.cliente_id ? ' (quedan a favor del cliente)' : ''}.</div>}
                </div>
              )}
            </div>
          )}
        </aside>
      </div>
    </div>
  )
}

/** Campo numérico que acepta "1.494.000" o "12,5" y no pisa lo que el usuario escribe. */
function CampoNumero({
  valor,
  onCambio,
  ...resto
}: { valor: number | null; onCambio: (n: number | null) => void } & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'>): React.JSX.Element {
  const [txt, setTxt] = useState(aTexto(valor))
  const ult = useRef(valor)
  useEffect(() => {
    if (valor !== ult.current) {
      ult.current = valor
      setTxt(aTexto(valor))
    }
  }, [valor])
  return (
    <input
      inputMode="decimal"
      {...resto}
      value={txt}
      onChange={(e) => {
        setTxt(e.target.value)
        const n = numeroDe(e.target.value)
        ult.current = n
        onCambio(n)
      }}
      onFocus={(e) => e.target.select()}
      onBlur={() => setTxt(aTexto(ult.current))}
    />
  )
}

function Buscador({ onElegir }: { onElegir: (p: ProductoBuscado) => void }): React.JSX.Element {
  const [q, setQ] = useState('')
  const [res, setRes] = useState<ProductoBuscado[]>([])
  const [sel, setSel] = useState(0)
  const [abierto, setAbierto] = useState(false)
  const ref = useRef<HTMLInputElement>(null)

  useEffect(() => {
    let vigente = true
    const t = setTimeout(() => {
      window.api.ops.buscarProductos(q).then((r) => {
        if (!vigente) return
        setRes(r)
        setSel(0)
      })
    }, 120)
    return () => {
      vigente = false
      clearTimeout(t)
    }
  }, [q])

  const elegir = (p: ProductoBuscado | undefined): void => {
    if (!p) return
    onElegir(p)
    setQ('')
    setRes([])
    ref.current?.focus()
  }

  return (
    <div className="buscador" onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setAbierto(false)}>
      <input
        ref={ref}
        type="search"
        autoFocus
        role="combobox"
        aria-expanded={abierto && res.length > 0}
        aria-controls="resultados-productos"
        aria-activedescendant={res[sel] ? `prod-${res[sel].id}` : undefined}
        aria-label="Buscar producto para agregar"
        placeholder="Buscar producto: nombre, código, marca o vehículo…"
        value={q}
        onFocus={() => setAbierto(true)}
        onChange={(e) => {
          setQ(e.target.value)
          setAbierto(true)
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') (e.preventDefault(), setSel((s) => Math.min(s + 1, res.length - 1)))
          else if (e.key === 'ArrowUp') (e.preventDefault(), setSel((s) => Math.max(s - 1, 0)))
          else if (e.key === 'Enter') (e.preventDefault(), elegir(res[sel]))
          else if (e.key === 'Escape') setAbierto(false)
        }}
      />
      {abierto && res.length > 0 && (
        <ul id="resultados-productos" role="listbox" className="sugerencias">
          {res.map((p, i) => (
            <li
              key={p.id}
              id={`prod-${p.id}`}
              role="option"
              aria-selected={i === sel}
              onMouseEnter={() => setSel(i)}
              onMouseDown={(e) => (e.preventDefault(), elegir(p))}
            >
              <div>
                <b>{p.nombre}</b>
                <div className="m">{[p.codigo, p.marca, p.categoria].filter(Boolean).join(' · ')}</div>
              </div>
              <div className="num">
                <b>{pesos(p.contado)}</b>
                <div className={`m ${p.stock != null && p.stock <= 0 ? 'mal' : ''}`}>
                  {p.stock == null ? 'stock sin contar' : `stock ${p.stock}`}
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
      {abierto && q.trim() && res.length === 0 && <div className="sugerencias vacia m">No hay productos con “{q}”.</div>}
    </div>
  )
}

function SelectorCliente({
  clienteId,
  cliente,
  nombre,
  onCliente,
  onNombre
}: {
  clienteId: number | null
  cliente: ClienteBuscado | null
  nombre: string | null
  onCliente: (c: ClienteBuscado | null) => void
  onNombre: (n: string | null) => void
}): React.JSX.Element {
  const [q, setQ] = useState('')
  const [res, setRes] = useState<ClienteBuscado[]>([])
  const [nuevo, setNuevo] = useState<{ nombre: string; telefono: string; vehiculo: string } | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!q.trim()) return setRes([])
    let vigente = true
    const t = setTimeout(() => window.api.ops.buscarClientes(q).then((r) => vigente && setRes(r)), 120)
    return () => {
      vigente = false
      clearTimeout(t)
    }
  }, [q])

  const crear = async (): Promise<void> => {
    if (!nuevo) return
    try {
      const id = await window.api.ops.crearCliente(nuevo)
      const c = (await window.api.ops.buscarClientes(nuevo.nombre)).find((x) => x.id === id) ?? null
      onCliente(c)
      setNuevo(null)
      setQ('')
    } catch (e) {
      setError(mensajeError(e))
    }
  }

  if (clienteId && cliente) {
    return (
      <div className="cliente-elegido">
        <div>
          <small className="m">Cliente</small>
          <b>{cliente.nombre}</b>
          <div className="m">
            {[cliente.documento, cliente.telefono].filter(Boolean).join(' · ')}
            {Math.abs(cliente.saldo) > 0.5 && (
              <span className={cliente.saldo > 0 ? 'mal' : 'bien'}> · {cliente.saldo > 0 ? `debe ${pesos(cliente.saldo)}` : `a favor ${pesos(-cliente.saldo)}`}</span>
            )}
          </div>
        </div>
        <button className="btn chico" onClick={() => onCliente(null)}>
          Cambiar
        </button>
      </div>
    )
  }

  if (nuevo) {
    return (
      <fieldset>
        <legend>Cliente nuevo</legend>
        <label>
          Nombre
          <input autoFocus value={nuevo.nombre} onChange={(e) => setNuevo({ ...nuevo, nombre: e.target.value })} />
        </label>
        <label>
          Teléfono
          <input value={nuevo.telefono} onChange={(e) => setNuevo({ ...nuevo, telefono: e.target.value })} />
        </label>
        <label>
          Vehículo
          <input value={nuevo.vehiculo} onChange={(e) => setNuevo({ ...nuevo, vehiculo: e.target.value })} />
        </label>
        {error && <span className="mal">{error}</span>}
        <div className="en-linea">
          <button className="btn chico principal" onClick={crear}>
            Guardar cliente
          </button>
          <button className="btn chico" onClick={() => setNuevo(null)}>
            Cancelar
          </button>
        </div>
      </fieldset>
    )
  }

  return (
    <div className="selector-cliente">
      <label>
        Cliente
        <input
          type="search"
          value={q || nombre || ''}
          placeholder="Buscar cliente, o escribir un nombre…"
          onChange={(e) => {
            setQ(e.target.value)
            onNombre(e.target.value || null)
          }}
        />
      </label>
      {q.trim() && (
        <ul className="sugerencias quieta">
          {res.map((c) => (
            <li key={c.id}>
              <button
                className="enlace"
                onClick={() => {
                  onCliente(c)
                  setQ('')
                }}
              >
                {c.nombre}
              </button>
              <div className="m">{[c.documento, c.telefono, c.vehiculos.join(', ')].filter(Boolean).join(' · ')}</div>
            </li>
          ))}
          <li>
            <button className="enlace" onClick={() => setNuevo({ nombre: q, telefono: '', vehiculo: '' })}>
              + Cargar “{q}” como cliente nuevo
            </button>
          </li>
          <li>
            <button className="enlace" onClick={() => setQ('')}>
              Usar solo el nombre “{q}”, sin cargarlo
            </button>
          </li>
        </ul>
      )}
      {!q && !nombre && <div className="m">Vacío = consumidor final.</div>}
    </div>
  )
}

