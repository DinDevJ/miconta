import { lazy, Suspense } from 'react'
import {
  Activity,
  ChartNoAxesColumn,
  CircleDollarSign,
} from 'lucide-react'
import { isCancelled, isForeign, type Entry } from './model'
import { paidDate } from './cierre'

const Actividad = lazy(() =>
  import('./Graficas').then((m) => ({ default: m.Actividad })),
)
const Cobros = lazy(() =>
  import('./Graficas').then((m) => ({ default: m.Cobros })),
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
            Ver facturas ({rows.length}) <span aria-hidden="true">→</span>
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
