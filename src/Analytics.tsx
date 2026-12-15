import { useId, useState } from 'react'
import {
  Activity,
  ArrowDownLeft,
  ArrowUpRight,
  ChartNoAxesColumn,
  CircleDollarSign,
} from 'lucide-react'
import { isCancelled, type Entry } from './model'
import { paidDate } from './cierre'

type Day = { compra: number; venta: number }
const dayFormatter = new Intl.NumberFormat('es-MX')
function pathFor(values: number[], top: number) {
  const point = (i: number) => [
    (i * 1000) / (values.length - 1),
    100 - (values[i] * 100) / top,
  ]
  let path = 'M' + point(0).join(' ')
  for (let i = 1; i < values.length; i++) {
    const [x0, y0] = point(i - 1)
    const [x1, y1] = point(i)
    const mid = (x0 + x1) / 2
    path += ` C ${mid} ${y0} ${mid} ${y1} ${x1} ${y1}`
  }
  return path
}
function ActivityPlot({
  days,
  interactive = true,
}: {
  days: Day[]
  interactive?: boolean
}) {
  const [active, setActive] = useState<number | null>(null)
  const id = useId().replace(/:/g, '')
  const max = Math.max(3, ...days.map((d) => Math.max(d.compra, d.venta)))
  const step = Math.ceil(max / 3)
  const top = step * 3
  const pos = (day: number) => ((day - 1) * 100) / (days.length - 1)
  const day = active === null ? null : Math.min(active, days.length)
  return (
    <div className="activity-plot">
      <div className="y-axis" aria-hidden="true">
        {[top, 2 * step, step, 0].map((n) => (
          <span key={n}>{dayFormatter.format(n)}</span>
        ))}
      </div>
      <div
        className="plot-field"
        onPointerLeave={() => setActive(null)}
        onPointerMove={
          interactive
            ? (e) => {
                const r = e.currentTarget.getBoundingClientRect()
                setActive(
                  1 +
                    Math.round(
                      Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) *
                        (days.length - 1),
                    ),
                )
              }
            : undefined
        }
      >
        <svg
          viewBox="0 0 1000 100"
          preserveAspectRatio="none"
          role="img"
          aria-label="Número de facturas de compra y venta por día de emisión"
        >
          <defs>
            {(['compra', 'venta'] as const).map((k) => (
              <linearGradient key={k} id={id + k} x1="0" y1="0" x2="0" y2="1">
                <stop
                  style={{ stopColor: k === 'venta' ? 'var(--s1)' : 'var(--s2)' }}
                  stopOpacity=".3"
                />
                <stop
                  offset="1"
                  style={{ stopColor: k === 'venta' ? 'var(--s1)' : 'var(--s2)' }}
                  stopOpacity=".015"
                />
              </linearGradient>
            ))}
          </defs>
          {(['compra', 'venta'] as const).map((k) => {
            const path = pathFor(
              days.map((d) => d[k]),
              top,
            )
            return (
              <g key={k}>
                <path
                  fill={`url(#${id + k})`}
                  d={path + ' L1000 100 L0 100 Z'}
                />
                <path
                  fill="none"
                  style={{ stroke: k === 'venta' ? 'var(--s1)' : 'var(--s2)' }}
                  strokeWidth="2"
                  strokeDasharray={k === 'compra' ? '3 4' : undefined}
                  strokeLinecap="round"
                  vectorEffect="non-scaling-stroke"
                  d={path}
                />
              </g>
            )
          })}
        </svg>
        {interactive && (
          <input
            className="plot-input"
            type="range"
            min="1"
            max={days.length}
            value={day ?? 1}
            aria-label="Explorar actividad por día"
            aria-valuetext={`Día ${day ?? 1}, ${days[(day ?? 1) - 1].compra} compras y ${days[(day ?? 1) - 1].venta} ventas`}
            onFocus={() => setActive((v) => v ?? 1)}
            onBlur={() => setActive(null)}
            onChange={(e) => setActive(+e.target.value)}
          />
        )}
        {day !== null && (
          <div
            className={'plot-tip ' + (day > days.length / 2 ? 'left' : '')}
            style={{ left: pos(day) + '%' }}
          >
            <span>
              Día {day}
              <br />
              {days[day - 1].compra} compras · {days[day - 1].venta} ventas
            </span>
          </div>
        )}
      </div>
      <div className="x-axis" aria-hidden="true">
        {[
          1,
          Math.round(days.length / 4),
          Math.round(days.length / 2),
          Math.round((days.length * 3) / 4),
          days.length,
        ].map((d) => (
          <span key={d}>{String(d).padStart(2, '0')}</span>
        ))}
      </div>
    </div>
  )
}
function Legend() {
  return (
    <div className="chart-legend">
      <span className="purchase-line">Compras</span>
      <span className="sale-line">Ventas</span>
    </div>
  )
}
function Ring({ paid, open }: { paid: number; open: number }) {
  const count = paid + open
  const percent = count ? (paid * 100) / count : 0
  return (
    <div className="ring-layout">
      <div
        className="ring"
        style={{
          background: count
            ? `conic-gradient(from -90deg, var(--cyan) 0 ${percent}%, var(--pink) ${percent}% 100%)`
            : undefined,
        }}
      >
        <div>
          <strong>{count ? Math.round(percent) + '%' : '—'}</strong>
          <small>Cobradas</small>
        </div>
      </div>
      <div className="ring-key">
        <span>
          <i className="dot cyan" />
          Cobradas <b>{paid}</b>
        </span>
        <span>
          <i className="dot pink" />
          Por cobrar <b>{open}</b>
        </span>
      </div>
    </div>
  )
}
export function Analytics({ rows, month }: { rows: Entry[]; month: string }) {
  const [year, m] = month.split('-').map(Number)
  const days: Day[] = Array.from(
    { length: new Date(year, m, 0).getDate() },
    () => ({ compra: 0, venta: 0 }),
  )
  const platforms = new Map<string, number>()
  let paid = 0,
    open = 0
  for (const e of rows) {
    const index = Number(e.issued.slice(8, 10)) - 1
    if (days[index]) days[index][e.direction]++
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
          <Legend />
        </div>
        <ActivityPlot days={days} interactive={rows.length > 0} />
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
        <Ring paid={paid} open={open} />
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

export function AuthPreview() {
  const sales = [1, 3, 2, 4, 5, 3, 4, 7, 6, 8, 6, 9]
  const purchases = [0, 2, 1, 3, 3, 2, 3, 5, 4, 5, 4, 6]
  return (
    <figure className="auth-preview">
      <figcaption>
        <span>
          <Activity size={15} /> Libro mensual
        </span>
        <small>Vista de ejemplo</small>
      </figcaption>
      <div className="preview-metrics">
        <div className="gradient-card purple">
          <small>
            <ArrowDownLeft size={16} />
            Compras
          </small>
          <b>
            {purchases.reduce((n, v) => n + v, 0)} <em>facturas</em>
          </b>
        </div>
        <div className="gradient-card blue">
          <small>
            <ArrowUpRight size={16} />
            Ventas
          </small>
          <b>
            {sales.reduce((n, v) => n + v, 0)} <em>facturas</em>
          </b>
        </div>
      </div>
      <div className="preview-chart">
        <div className="chart-head">
          <h2>Actividad del mes</h2>
          <Legend />
        </div>
        <ActivityPlot
          days={sales.map((venta, i) => ({ venta, compra: purchases[i] }))}
          interactive={false}
        />
      </div>
    </figure>
  )
}
