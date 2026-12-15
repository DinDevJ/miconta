import { lazy, Suspense } from 'react'
import {
  Activity,
  ChartNoAxesColumn,
  CircleDollarSign,
  Layers,
} from 'lucide-react'
import { isCancelled, isForeign, money, monthLabel, type Entry } from './model'
import { paidDate } from './cierre'
import { comprobantes } from './extranjero'
import { aCentavos, conLibro, porLinea } from './flujo'
import { leftOutNote, pesos } from './inicio'
import { useFlujo } from './useFlujo'

const Actividad = lazy(() =>
  import('./Graficas').then((m) => ({ default: m.Actividad })),
)
const Cobros = lazy(() =>
  import('./Graficas').then((m) => ({ default: m.Cobros })),
)
const Lineas = lazy(() =>
  import('./Graficas').then((m) => ({ default: m.Lineas })),
)

export function Analytics({ rows, month }: { rows: Entry[]; month: string }) {
  const [year, m] = month.split('-').map(Number)
  const days = Array.from(
    { length: new Date(year, m, 0).getDate() },
    (_, i) => ({ day: i + 1, compras: 0, ventas: 0 }),
  )
  const platforms = new Map<string, number>()
  let paid = 0,
    open = 0
  for (const e of rows) {
    // A foreign expense is not an invoice: out of activity, platforms and collections.
    if (isForeign(e)) continue
    const index = Number(e.issued.slice(8, 10)) - 1
    if (days[index]) days[index][e.direction === 'venta' ? 'ventas' : 'compras']++
    platforms.set(
      e.details.platform,
      (platforms.get(e.details.platform) ?? 0) + 1,
    )
    if (
      e.direction === 'venta' &&
      e.details.cfdiType !== 'E' &&
      !isCancelled(e)
    ) {
      if (paidDate(e).date === null) open++
      else paid++
    }
  }
  const ranked = [...platforms].sort(
    (a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'es'),
  )
  return (
    <div className="charts">
      <section className="panel activity">
        <div className="chart-head">
          <h2>
            <Activity />
            Actividad del mes
          </h2>
        </div>
        <Suspense fallback={<div className="g-skel" style={{ height: 230 }} />}>
          <Actividad days={days} />
        </Suspense>
        <div className="chart-foot">
          <span>Facturas por día de emisión</span>
          <a href="#registro">
            Ver facturas ({comprobantes(rows)}) <span aria-hidden="true">→</span>
          </a>
        </div>
      </section>
      <section className="panel collection">
        <div className="chart-head">
          <h2>
            <CircleDollarSign />
            Estado de cobros
          </h2>
        </div>
        <Suspense fallback={<div className="g-skel" style={{ height: 190 }} />}>
          <Cobros paid={paid} open={open} />
        </Suspense>
      </section>
      <section className="panel channels">
        <div className="chart-head">
          <h2>
            <ChartNoAxesColumn />
            Facturas por plataforma
          </h2>
        </div>
        {ranked.length ? (
          <ul>
            {ranked.map(([name, n]) => (
              <li key={name}>
                <div>
                  <span>{name}</span>
                  <b>{n}</b>
                </div>
                <div className="bar-track">
                  <i style={{ width: (n * 100) / ranked[0][1] + '%' }} />
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="quiet">Sin plataformas registradas este mes.</p>
        )}
      </section>
    </div>
  )
}

// Table cells: the subtitle already says "en MXN", and the suffix in each
// cell cut the Utilidad column on a phone.
const cifra = (v: bigint) => money(aCentavos(v), 'MXN').replace(/ MXN$/, '')

// Profit of each business line in the month, without VAT and on a cash
// basis. `lineas` is null while Configuración is still loading.
export function PorLinea({
  rows,
  month,
  reload,
  lineas,
  openSettings,
}: {
  rows: Entry[]
  month: string
  reload: number
  lineas: string[] | null
  openSettings: () => void
}) {
  const flujo = useFlujo(month, reload)
  const all = flujo.state === 'listo' ? conLibro(flujo.rows, month, rows) : null
  const result = all && porLinea(all, month)
  const unused =
    !!all && lineas?.length === 0 && !all.some((e) => e.details.linea)
  return (
    <section className="panel lineas-card" aria-labelledby="lineas-titulo">
      <div className="chart-head">
        <h2 id="lineas-titulo">
          <Layers />
          Por línea de negocio
        </h2>
      </div>
      <p className="hint">
        {monthLabel(month)} · cobrado y pagado en el mes, sin IVA, en MXN
      </p>
      {flujo.state === 'error' ? (
        <div className="g-error">
          <p role="alert">{flujo.error}</p>
          <button className="secondary" onClick={flujo.retry}>
            Reintentar
          </button>
        </div>
      ) : !result ? (
        <div className="g-skel" role="status" aria-label="Calculando líneas de negocio" />
      ) : unused ? (
        <div className="lineas-vacio">
          <p className="quiet">
            Aún no tienes líneas de negocio. Agrégalas en Configuración para ver
            cuánto deja cada proyecto o área.
          </p>
          <button className="secondary" onClick={openSettings}>
            Ir a Configuración
          </button>
        </div>
      ) : (
        <>
          {result.lineas.length ? (
            <div className="lineas-body">
              <div className="table-wrap">
                <table className="lineas-table">
                  <thead>
                    <tr>
                      <th scope="col">Línea</th>
                      <th scope="col">Ingresos</th>
                      <th scope="col">Gastos</th>
                      <th scope="col">Utilidad</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.lineas.map((l) => (
                      <tr key={l.linea}>
                        <th scope="row">{l.linea}</th>
                        <td className="num">{cifra(l.ingresos)}</td>
                        <td className="num">{cifra(l.gastos)}</td>
                        <td className="num">
                          <b>{cifra(l.utilidad)}</b>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Suspense fallback={<div className="g-skel" />}>
                <Lineas
                  data={result.lineas.map((l) => ({
                    linea: l.linea,
                    ingresos: pesos(l.ingresos),
                    gastos: pesos(l.gastos),
                  }))}
                />
              </Suspense>
            </div>
          ) : (
            <p className="quiet">Sin cobros ni pagos este mes.</p>
          )}
          {[
            ...leftOutNote(result.excluded, result.pending),
            'El pago al SAT no se reparte entre líneas.',
          ].map((n) => (
            <p className="hint g-note" key={n}>
              {n}
            </p>
          ))}
        </>
      )}
    </section>
  )
}
