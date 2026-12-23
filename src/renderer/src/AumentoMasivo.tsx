import { useEffect, useState } from 'react'
import type { Catalogos, OpcionesAumento, Plan } from '../../preload'
import { Aviso, mensajeError, Modal, numeroDe, pesos, porcentaje } from './comun'

export function AumentoMasivo({ catalogos, onCerrar }: { catalogos: Catalogos; onCerrar: (msg?: string) => void }): React.JSX.Element {
  const [pct, setPct] = useState('')
  const [op, setOp] = useState<OpcionesAumento>({ porcentaje: 0, categoriaId: null, marca: null, proveedorId: null, aplicarA: 'ambos' })
  const [plan, setPlan] = useState<Plan | null>(null)
  const [desmarcados, setDesmarcados] = useState<Set<number>>(new Set())
  const [error, setError] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)

  useEffect(() => {
    const t = setTimeout(() => {
      window.api.listas.planAumento(op).then(setPlan).catch((e) => setError(mensajeError(e)))
    }, 200)
    return () => clearTimeout(t)
  }, [op])

  const cambian = plan?.filas.filter((f) => f.accion === 'actualizar' && !desmarcados.has(f.fila)) ?? []
  const listo = op.porcentaje !== 0 && cambian.length > 0

  const aplicar = async (): Promise<void> => {
    setOcupado(true)
    try {
      const r = await window.api.listas.aplicarAumento(op, cambian.map((f) => f.fila))
      onCerrar(`Precios actualizados en ${r.actualizados} producto${r.actualizados === 1 ? '' : 's'} (${porcentaje(op.porcentaje)}).`)
    } catch (e) {
      setError(mensajeError(e))
      setOcupado(false)
    }
  }

  return (
    <Modal
      titulo="Aumento en masa"
      onCerrar={() => onCerrar()}
      ancho={980}
      pie={
        <>
          {error && <span className="mal">{error}</span>}
          <button className="btn" onClick={() => onCerrar()}>
            Cancelar
          </button>
          <button className="btn principal" disabled={!listo || ocupado} onClick={aplicar}>
            {op.porcentaje === 0 ? 'Poné un porcentaje' : `Aplicar ${porcentaje(op.porcentaje)} a ${cambian.length} producto${cambian.length === 1 ? '' : 's'}`}
          </button>
        </>
      }
    >
      <div className="formulario">
        <label>
          Porcentaje (negativo para bajar)
          <input
            inputMode="decimal"
            autoFocus
            placeholder="Ej: 8 o -5"
            value={pct}
            onChange={(e) => {
              setPct(e.target.value)
              setOp({ ...op, porcentaje: numeroDe(e.target.value.replace('%', '')) ?? 0 })
            }}
          />
        </label>
        <label>
          Categoría
          <select value={op.categoriaId ?? ''} onChange={(e) => setOp({ ...op, categoriaId: Number(e.target.value) || null })}>
            <option value="">Todas</option>
            {catalogos.categorias.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nombre}
              </option>
            ))}
          </select>
        </label>
        <label>
          Marca
          <select value={op.marca ?? ''} onChange={(e) => setOp({ ...op, marca: e.target.value || null })}>
            <option value="">Todas</option>
            {catalogos.marcas.map((m) => (
              <option key={m}>{m}</option>
            ))}
          </select>
        </label>
        <label>
          Proveedor
          <select value={op.proveedorId ?? ''} onChange={(e) => setOp({ ...op, proveedorId: Number(e.target.value) || null })}>
            <option value="">Todos</option>
            {catalogos.proveedores.map((p) => (
              <option key={p.id} value={p.id}>
                {p.nombre}
              </option>
            ))}
          </select>
        </label>
        <fieldset className="ancho">
          <legend>Qué se aumenta</legend>
          {(
            [
              ['ambos', 'El costo y el precio fijo (lo habitual)'],
              ['costo', 'Solo el costo (los de precio fijo no cambian de precio)'],
              ['precio', 'Solo el precio fijo']
            ] as [OpcionesAumento['aplicarA'], string][]
          ).map(([k, t]) => (
            <label className="check" key={k}>
              <input type="radio" name="aplicarA" checked={op.aplicarA === k} onChange={() => setOp({ ...op, aplicarA: k })} /> {t}
            </label>
          ))}
        </fieldset>
      </div>
      {plan && plan.resumen.bajoCosto > 0 && op.porcentaje !== 0 && (
        <Aviso tipo="error">
          {plan.resumen.bajoCosto} producto{plan.resumen.bajoCosto === 1 ? '' : 's'} quedarían con el contado por debajo del costo con IVA.
        </Aviso>
      )}
      <div className="previa">
        <table className="tabla compacta">
          <thead>
            <tr>
              <th aria-label="Aplicar" />
              <th>Producto</th>
              <th className="num">Costo s/IVA</th>
              <th className="num">Contado</th>
            </tr>
          </thead>
          <tbody>
            {plan?.filas.map((f) => (
              <tr key={f.fila} className={f.accion !== 'actualizar' ? 'apagada' : ''}>
                <td>
                  {f.accion === 'actualizar' && (
                    <input
                      type="checkbox"
                      aria-label={`Aplicar a ${f.nombre}`}
                      checked={!desmarcados.has(f.fila)}
                      onChange={(e) => {
                        const s = new Set(desmarcados)
                        if (e.target.checked) s.delete(f.fila)
                        else s.add(f.fila)
                        setDesmarcados(s)
                      }}
                    />
                  )}
                </td>
                <td>
                  {f.nombre}
                  <div className="m">{[f.codigo, f.motivo].filter(Boolean).join(' · ')}</div>
                </td>
                <td className="num">{op.porcentaje && f.costo[0] !== f.costo[1] ? `${pesos(f.costo[0], true)} → ${pesos(f.costo[1], true)}` : pesos(f.costo[0], true)}</td>
                <td className="num">
                  {op.porcentaje && f.contado[0] !== f.contado[1] ? (
                    <>
                      <s className="m">{pesos(f.contado[0])}</s> <b>{pesos(f.contado[1])}</b>
                    </>
                  ) : (
                    pesos(f.contado[0])
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Modal>
  )
}
