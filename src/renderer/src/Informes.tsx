// Informes: resultado (ganancia) del mes, gastos, rankings y comparación con meses anteriores.
import { useEffect, useState } from 'react'
import type { Cuentas as C } from '../../preload'
import { Aviso, pesos } from './comun'

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
const nombreMes = (m: string): string => `${MESES[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`
const mesActual = (): string => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

export function Informes(): React.JSX.Element {
  const [mes, setMes] = useState(mesActual())
  const [r, setR] = useState<C.Informe | null>(null)
  useEffect(() => {
    setR(null)
    window.api.informes.mes(mes).then(setR)
  }, [mes])

  const fila = (texto: string, valor: number, signo: '' | '−' | '+' = '', clase?: string): React.JSX.Element => (
    <tr className={clase}>
      <td>{texto}</td>
      <td className="num">
        {signo && valor ? `${signo} ` : ''}
        {pesos(valor)}
      </td>
    </tr>
  )
  const maxMes = Math.max(1, ...(r?.meses.map((m) => m.vendido) ?? [1]))

  return (
    <>
      <div className="arriba">
        <h1>Informes</h1>
        <label className="en-linea">
          Mes <input type="month" value={mes} onChange={(e) => e.target.value && setMes(e.target.value)} />
        </label>
      </div>
      {!r ? (
        <div className="vacio">Calculando…</div>
      ) : (
        <>
          <div className="indicadores">
            <div>
              <small>Ganancia de {nombreMes(r.mes)}</small>
              <b>{pesos(r.ganancia)}</b>
              <small>{r.margen != null ? `${r.margen.toLocaleString('es-AR')} % de lo vendido sin IVA` : 'Sin ventas'}</small>
            </div>
            <div>
              <small>Vendido</small>
              <b>{pesos(r.vendido)}</b>
              <small>{r.ventas === 1 ? '1 venta' : `${r.ventas} ventas`} · con IVA</small>
            </div>
            <div>
              <small>Cobrado</small>
              <b>{pesos(r.cobrado)}</b>
              <small>Ventas y cobros, sin comisiones</small>
            </div>
            <div>
              <small>Compras</small>
              <b>{pesos(r.compras)}</b>
              <small>A proveedores</small>
            </div>
          </div>
          {r.sinCosto.cantidad > 0 && (
            <Aviso>
              Hay {r.sinCosto.cantidad} {r.sinCosto.cantidad === 1 ? 'renglón vendido' : 'renglones vendidos'} ({pesos(r.sinCosto.importe)}) sin costo cargado: la ganancia sale
              más alta de lo real. Cargá el costo en Productos: {r.sinCosto.productos.slice(0, 4).join(', ')}
              {r.sinCosto.productos.length > 4 ? '…' : '.'}
            </Aviso>
          )}
          <div className="dos">
            <section>
              <h2>Resultado</h2>
              <table className="tabla compacta resultado">
                <tbody>
                  {fila('Vendido con IVA', r.vendido)}
                  {fila('IVA', r.iva, '−')}
                  {fila('Ventas netas', r.neto, '', 'sub')}
                  {fila('Costo de lo vendido', r.costo, '−')}
                  {fila('Comisiones de tarjetas', r.comisiones, '−')}
                  {fila('Gastos', r.gastos, '−')}
                  {r.otrosIngresos > 0 && fila('Otros ingresos', r.otrosIngresos, '+')}
                  {fila('Ganancia', r.ganancia, '', 'total')}
                </tbody>
              </table>
              <h2>Gastos por rubro</h2>
              {r.gastosPorRubro.length === 0 ? (
                <div className="vacio">No hay gastos cargados este mes. Se cargan en Caja.</div>
              ) : (
                <table className="tabla compacta">
                  <tbody>
                    {r.gastosPorRubro.map((g) => (
                      <tr key={g.rubro}>
                        <td>
                          {g.rubro}
                          {g.rubro === 'Retiro de socios' && <span className="m"> (no resta)</span>}
                        </td>
                        <td className="num">{pesos(g.total)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              <h2>Cómo te pagaron</h2>
              {r.porMedio.length === 0 ? (
                <div className="vacio">Sin cobros este mes.</div>
              ) : (
                <table className="tabla compacta">
                  <tbody>
                    {r.porMedio.map((p) => (
                      <tr key={p.medio}>
                        <td>{p.medio}</td>
                        <td className="num">{pesos(p.importe)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
            <section>
              <h2>Últimos 6 meses</h2>
              <table className="tabla compacta">
                <thead>
                  <tr>
                    <th>Mes</th>
                    <th>Vendido</th>
                    <th className="num">Ganancia</th>
                  </tr>
                </thead>
                <tbody>
                  {r.meses.map((m) => (
                    <tr key={m.mes} className={m.mes === r.mes ? 'actual' : undefined}>
                      <td>{nombreMes(m.mes)}</td>
                      <td>
                        <div className="barra-celda">
                          <span style={{ width: `${(m.vendido / maxMes) * 100}%` }} />
                          {pesos(m.vendido)}
                        </div>
                      </td>
                      <td className={`num ${m.ganancia < 0 ? 'mal' : ''}`}>{pesos(m.ganancia)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <h2>Por categoría</h2>
              {r.porCategoria.length === 0 ? (
                <div className="vacio">Sin ventas este mes.</div>
              ) : (
                <table className="tabla compacta">
                  <thead>
                    <tr>
                      <th>Categoría</th>
                      <th className="num">Vendido</th>
                      <th className="num">Ganancia</th>
                    </tr>
                  </thead>
                  <tbody>
                    {r.porCategoria.map((c) => (
                      <tr key={c.categoria}>
                        <td>{c.categoria}</td>
                        <td className="num">{pesos(c.vendido)}</td>
                        <td className="num">{pesos(c.ganancia)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              <h2>Lo más vendido</h2>
              {r.ranking.length === 0 ? (
                <div className="vacio">Sin ventas este mes.</div>
              ) : (
                <table className="tabla compacta">
                  <thead>
                    <tr>
                      <th>Producto</th>
                      <th className="num">Cant.</th>
                      <th className="num">Vendido</th>
                      <th className="num">Ganancia</th>
                    </tr>
                  </thead>
                  <tbody>
                    {r.ranking.map((p) => (
                      <tr key={p.descripcion}>
                        <td>{p.descripcion}</td>
                        <td className="num">{p.cantidad.toLocaleString('es-AR')}</td>
                        <td className="num">{pesos(p.vendido)}</td>
                        <td className="num">{p.ganancia == null ? <span className="m">sin costo</span> : pesos(p.ganancia)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
          </div>
          <p className="m">
            Ganancia = ventas sin IVA − costo de lo vendido (sin IVA, el del momento de la venta) − comisiones de tarjetas − gastos. Los retiros de los socios no restan.
          </p>
        </>
      )}
    </>
  )
}
