import { useEffect, useMemo, useState } from 'react'
import type { Catalogos, ListaAbierta, OpcionesImportacion, Plan } from '../../preload'
import { Aviso, mensajeError, Modal, numeroDe, pesos, porcentaje } from './comun'

type Campo = keyof OpcionesImportacion['mapeo']

const CAMPOS: [Campo, string, string][] = [
  ['codigo', 'Código', 'Con esto se encuentra cada producto. Obligatorio.'],
  ['nombre', 'Descripción', ''],
  ['costo', 'Costo / precio del proveedor', 'Lo que te cobra el proveedor. Abajo indicás si trae IVA y tu bonificación.'],
  ['contado', 'Precio contado (final)', 'Tu precio de venta con IVA, si la lista lo trae.'],
  ['lista', 'Precio de lista (cuotas)', 'Si no hay contado, se saca de este.'],
  ['categoria', 'Categoría', ''],
  ['marca', 'Marca', ''],
  ['stock', 'Stock', 'Solo para productos nuevos.']
]

type Vista = 'cambian' | 'todos' | 'omitidos'

export function ImportarLista({ catalogos, onCerrar }: { catalogos: Catalogos; onCerrar: (msg?: string) => void }): React.JSX.Element {
  const [lista, setLista] = useState<ListaAbierta | null>(null)
  const [pegado, setPegado] = useState('')
  const [hoja, setHoja] = useState(0)
  const [op, setOp] = useState<OpcionesImportacion | null>(null)
  const [bonif, setBonif] = useState('0')
  const [plan, setPlan] = useState<Plan | null>(null)
  const [desmarcadas, setDesmarcadas] = useState<Set<number>>(new Set())
  const [vista, setVista] = useState<Vista>('cambian')
  const [error, setError] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const [proveedores, setProveedores] = useState(catalogos.proveedores)
  const [nuevoProv, setNuevoProv] = useState<string | null>(null)

  const abrir = async (l: ListaAbierta | null): Promise<void> => {
    if (!l) return
    setLista(l)
    setHoja(0)
    const sinProductos = catalogos.categorias.every((c) => c.productos === 0)
    setOp({
      mapeo: l.tablas[0].mapeo,
      crearNuevos: sinProductos,
      actualizarDatos: false,
      proveedorId: null,
      bonificacion: 0,
      costoConIva: false,
      precioFijo: 'escalar',
      categoria: l.tablas[0].mapeo.categoria == null ? l.categoriaSugerida : null,
      marca: null
    })
  }

  const elegirArchivo = async (): Promise<void> => {
    setError(null)
    setOcupado(true)
    try {
      await abrir(await window.api.listas.abrir())
    } catch (e) {
      setError(mensajeError(e))
    } finally {
      setOcupado(false)
    }
  }

  // Recalcular la vista previa cuando cambia algo (con una pequeña espera mientras se escribe).
  useEffect(() => {
    if (!lista || !op) return
    let vigente = true
    const t = setTimeout(() => {
      window.api.listas
        .plan(lista.id, hoja, op)
        .then((p) => vigente && (setPlan(p), setError(null)))
        .catch((e) => vigente && setError(mensajeError(e)))
    }, 200)
    return () => {
      vigente = false
      clearTimeout(t)
    }
  }, [lista, hoja, op])

  useEffect(() => () => void (lista && window.api.listas.cerrar(lista.id)), [lista])

  const tabla = lista?.tablas[hoja]
  const filasVisibles = useMemo(() => {
    if (!plan) return []
    if (vista === 'cambian') return plan.filas.filter((f) => f.accion === 'crear' || f.accion === 'actualizar')
    if (vista === 'omitidos') return plan.filas.filter((f) => f.accion === 'omitir')
    return plan.filas
  }, [plan, vista])
  const aAplicar = plan ? plan.filas.filter((f) => (f.accion === 'crear' || f.accion === 'actualizar') && !desmarcadas.has(f.fila)) : []

  const cambiarProveedor = (valor: string): void => {
    if (!op) return
    if (valor === 'nuevo') return setNuevoProv('')
    const p = proveedores.find((x) => x.id === Number(valor))
    // Cada proveedor recuerda su bonificación y si su lista trae IVA.
    if (p) setBonif(String(p.bonificacion).replace('.', ','))
    setOp({ ...op, proveedorId: p?.id ?? null, bonificacion: p?.bonificacion ?? op.bonificacion, costoConIva: p ? p.lista_con_iva : op.costoConIva })
  }

  const crearProveedor = async (): Promise<void> => {
    if (!op || !nuevoProv?.trim()) return
    try {
      const id = await window.api.productos.crearProveedor(nuevoProv)
      setProveedores((await window.api.productos.catalogos()).proveedores)
      setOp({ ...op, proveedorId: id })
      setNuevoProv(null)
    } catch (e) {
      setError(mensajeError(e))
    }
  }

  const aplicar = async (): Promise<void> => {
    if (!lista || !op || !plan) return
    setOcupado(true)
    try {
      const elegidas = aAplicar.map((f) => f.fila)
      const r = await window.api.listas.aplicar(lista.id, hoja, op, elegidas)
      onCerrar(
        `Lista aplicada: ${r.actualizados} producto${r.actualizados === 1 ? '' : 's'} actualizado${r.actualizados === 1 ? '' : 's'}` +
          (r.creados ? ` y ${r.creados} nuevo${r.creados === 1 ? '' : 's'}.` : '.')
      )
    } catch (e) {
      setError(mensajeError(e))
      setOcupado(false)
    }
  }

  // ---------- Paso 1: elegir el archivo ----------
  if (!lista || !op || !tabla) {
    return (
      <Modal titulo="Actualizar con lista de precios" onCerrar={() => onCerrar()} ancho={640}>
        <p>
          Elegí la lista que te mandó el proveedor, o tu propio catálogo. Sirve <b>Excel</b>, <b>CSV</b> o <b>PDF</b> con una fila por
          producto (código, descripción y precio). Antes de cambiar nada vas a ver qué sube, qué baja y qué no se encontró.
        </p>
        <button className="btn principal" onClick={elegirArchivo} disabled={ocupado}>
          {ocupado ? 'Leyendo el archivo…' : 'Elegir archivo…'}
        </button>
        <h3>O pegá filas copiadas de Excel</h3>
        <textarea
          className="pegar"
          rows={6}
          aria-label="Filas copiadas de Excel"
          placeholder={'Código\tDescripción\tPrecio\nDBN109\tDefensa baja negra Hilux\t262654,67'}
          value={pegado}
          onChange={(e) => setPegado(e.target.value)}
        />
        <div>
          <button
            className="btn"
            disabled={!pegado.trim() || ocupado}
            onClick={async () => {
              try {
                await abrir(await window.api.listas.pegar(pegado))
              } catch (e) {
                setError(mensajeError(e))
              }
            }}
          >
            Usar lo pegado
          </button>
        </div>
        {error && <Aviso tipo="error">{error}</Aviso>}
      </Modal>
    )
  }

  // ---------- Paso 2: columnas, opciones y vista previa ----------
  const mapeo = op.mapeo
  const setMapeo = (campo: Campo, valor: string): void => {
    const m = { ...mapeo }
    if (valor === '') delete m[campo]
    else {
      for (const k of Object.keys(m) as Campo[]) if (m[k] === Number(valor)) delete m[k]
      m[campo] = Number(valor)
    }
    setOp({ ...op, mapeo: m })
  }

  return (
    <Modal
      titulo={`Lista: ${lista.archivo}`}
      onCerrar={() => onCerrar()}
      ancho="min(1240px, 97vw)"
      pie={
        <>
          {error && <span className="mal">{error}</span>}
          <span className="m">
            {plan ? `${aAplicar.length} cambio${aAplicar.length === 1 ? '' : 's'} para aplicar` : 'Calculando…'}
          </span>
          <button className="btn" onClick={() => onCerrar()}>
            Cancelar
          </button>
          <button className="btn principal" disabled={!aAplicar.length || ocupado || mapeo.codigo == null} onClick={aplicar}>
            {ocupado ? 'Aplicando…' : `Aplicar ${aAplicar.length} cambio${aAplicar.length === 1 ? '' : 's'}`}
          </button>
        </>
      }
    >
      <div className="importar">
        <section>
          {lista.tablas.length > 1 && (
            <label>
              Hoja
              <select
                value={hoja}
                onChange={(e) => {
                  const h = Number(e.target.value)
                  setHoja(h)
                  setOp({ ...op, mapeo: lista.tablas[h].mapeo })
                }}
              >
                {lista.tablas.map((t, i) => (
                  <option key={i} value={i}>
                    {t.nombre} ({t.total} filas)
                  </option>
                ))}
              </select>
            </label>
          )}
          <h3>¿Qué es cada columna?</h3>
          {CAMPOS.map(([campo, titulo, ayuda]) => (
            <label key={campo} title={ayuda}>
              {titulo}
              <select value={mapeo[campo] ?? ''} onChange={(e) => setMapeo(campo, e.target.value)}>
                <option value="">— no está —</option>
                {tabla.columnas.map((c, i) => (
                  <option key={i} value={i}>
                    {c} {tabla.muestra[0]?.[i] != null ? `(ej: ${String(tabla.muestra[0][i]).slice(0, 24)})` : ''}
                  </option>
                ))}
              </select>
            </label>
          ))}

          <h3>Proveedor y costos</h3>
          <label>
            Proveedor
            <select value={nuevoProv != null ? 'nuevo' : (op.proveedorId ?? '')} onChange={(e) => cambiarProveedor(e.target.value)}>
              <option value="">— ninguno —</option>
              {proveedores.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.nombre}
                </option>
              ))}
              <option value="nuevo">+ Nuevo proveedor…</option>
            </select>
          </label>
          {nuevoProv != null && (
            <div className="en-linea">
              <input aria-label="Nombre del proveedor nuevo" autoFocus value={nuevoProv} onChange={(e) => setNuevoProv(e.target.value)} />
              <button className="btn chico" onClick={crearProveedor}>
                Crear
              </button>
            </div>
          )}
          {mapeo.costo != null && (
            <>
              <label>
                Tu bonificación sobre la lista (%)
                <input
                  inputMode="decimal"
                  value={bonif}
                  onChange={(e) => {
                    setBonif(e.target.value)
                    setOp({ ...op, bonificacion: numeroDe(e.target.value) ?? 0 })
                  }}
                />
              </label>
              <label className="check">
                <input type="checkbox" checked={op.costoConIva} onChange={(e) => setOp({ ...op, costoConIva: e.target.checked })} /> Los precios de la lista
                incluyen IVA
              </label>
              <fieldset>
                <legend>Productos con precio fijo, si cambia el costo</legend>
                <label className="check">
                  <input type="radio" name="fijo" checked={op.precioFijo === 'escalar'} onChange={() => setOp({ ...op, precioFijo: 'escalar' })} /> Subir el
                  precio en la misma proporción
                </label>
                <label className="check">
                  <input type="radio" name="fijo" checked={op.precioFijo === 'mantener'} onChange={() => setOp({ ...op, precioFijo: 'mantener' })} /> Dejar el
                  precio como está
                </label>
              </fieldset>
            </>
          )}

          <h3>Productos</h3>
          <label className="check">
            <input type="checkbox" checked={op.crearNuevos} onChange={(e) => setOp({ ...op, crearNuevos: e.target.checked })} /> Crear los que no tengo
          </label>
          {op.crearNuevos && (
            <label>
              Categoría para los nuevos sin categoría
              <input
                list="cats"
                value={op.categoria ?? ''}
                placeholder={lista.categoriaSugerida}
                onChange={(e) => setOp({ ...op, categoria: e.target.value || null })}
              />
              <datalist id="cats">
                <option value={lista.categoriaSugerida} />
                {catalogos.categorias.map((c) => (
                  <option key={c.id} value={c.nombre} />
                ))}
              </datalist>
            </label>
          )}
          <label className="check">
            <input type="checkbox" checked={op.actualizarDatos} onChange={(e) => setOp({ ...op, actualizarDatos: e.target.checked })} /> Cambiar también nombre,
            categoría y marca de los que ya tengo
          </label>
        </section>

        <section>
          {plan && (
            <div className="resumen">
              <span>
                <b>{plan.resumen.actualizar}</b> cambian
              </span>
              {plan.resumen.crear > 0 && (
                <span>
                  <b>{plan.resumen.crear}</b> nuevos
                </span>
              )}
              <span>
                <b className="mal">{plan.resumen.suben}</b> suben · <b className="bien">{plan.resumen.bajan}</b> bajan
              </span>
              <span>
                <b>{plan.resumen.igual}</b> sin cambios
              </span>
              <span>
                <b>{plan.resumen.omitir}</b> no se usan
              </span>
            </div>
          )}
          {plan && plan.resumen.bajoCosto > 0 && (
            <Aviso tipo="error">
              {plan.resumen.bajoCosto} producto{plan.resumen.bajoCosto === 1 ? ' quedaría' : 's quedarían'} con el precio contado por debajo del costo con IVA.
              ¿Falta poner la bonificación del proveedor o marcar que la lista trae IVA?
            </Aviso>
          )}
          <div className="pestanias" role="tablist">
            {(
              [
                ['cambian', 'Cambian'],
                ['todos', 'Todas las filas'],
                ['omitidos', 'No se usan']
              ] as [Vista, string][]
            ).map(([k, t]) => (
              <button key={k} role="tab" aria-selected={vista === k} onClick={() => setVista(k)}>
                {t}
              </button>
            ))}
          </div>
          <div className="previa">
            <table className="tabla compacta">
              <thead>
                <tr>
                  <th aria-label="Aplicar" />
                  <th>Código</th>
                  <th>Producto</th>
                  <th className="num">Costo s/IVA</th>
                  <th className="num">Contado</th>
                  <th className="num">Variación</th>
                </tr>
              </thead>
              <tbody>
                {filasVisibles.slice(0, 500).map((f) => {
                  const aplicable = f.accion === 'crear' || f.accion === 'actualizar'
                  return (
                    <tr key={f.fila} className={f.accion === 'omitir' ? 'apagada' : ''}>
                      <td>
                        {aplicable && (
                          <input
                            type="checkbox"
                            aria-label={`Aplicar ${f.codigo}`}
                            checked={!desmarcadas.has(f.fila)}
                            onChange={(e) => {
                              const s = new Set(desmarcadas)
                              if (e.target.checked) s.delete(f.fila)
                              else s.add(f.fila)
                              setDesmarcadas(s)
                            }}
                          />
                        )}
                      </td>
                      <td>{f.codigo ?? '—'}</td>
                      <td>
                        {f.nombre || <span className="m">(sin descripción)</span>}
                        {f.accion === 'crear' && <span className="etiqueta">nuevo</span>}
                        {f.bajoCosto && <span className="etiqueta mal">bajo costo</span>}
                        {f.motivo && <div className="m">{f.motivo}</div>}
                        {f.datos.length > 0 && <div className="m">{f.datos.join(' · ')}</div>}
                      </td>
                      <td className="num">{dif(f.costo, true)}</td>
                      <td className="num">{dif(f.contado)}</td>
                      <td className={`num ${(f.variacion ?? 0) > 0 ? 'mal' : (f.variacion ?? 0) < 0 ? 'bien' : ''}`}>{f.variacion ? porcentaje(f.variacion) : ''}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
            {filasVisibles.length > 500 && <p className="m">Se muestran las primeras 500 de {filasVisibles.length} filas.</p>}
            {plan && filasVisibles.length === 0 && <div className="vacio">Nada para mostrar acá.</div>}
          </div>
        </section>
      </div>
    </Modal>
  )
}

function dif([a, b]: [number | null, number | null], decimales = false): React.ReactNode {
  if (a === b || (a != null && b != null && Math.abs(a - b) < 0.005)) return pesos(b, decimales)
  if (a == null) return <b>{pesos(b, decimales)}</b>
  return (
    <>
      <s className="m">{pesos(a, decimales)}</s> <b>{pesos(b, decimales)}</b>
    </>
  )
}
