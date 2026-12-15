// Recharts charts, loaded with React.lazy so recharts stays in its own chunk.
// Colors come from the tokens: ventas --s1, compras --s2, third series --s3.
import type { ReactNode } from 'react'
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'

const pesos = new Intl.NumberFormat('es-MX', {
  style: 'currency',
  currency: 'MXN',
})
const count = new Intl.NumberFormat('es-MX')
const shortMonth = new Intl.DateTimeFormat('es-MX', { month: 'short' })
const longMonth = new Intl.DateTimeFormat('es-MX', {
  month: 'long',
  year: 'numeric',
})
const monthDate = (m: string) => new Date(m + '-15T12:00:00')
const axisPesos = (v: number) =>
  Math.abs(v) >= 1000 ? '$' + count.format(v / 1000) + ' k' : '$' + count.format(v)

const axis = {
  stroke: 'var(--line)',
  tick: { fill: 'var(--ink-2)', fontSize: 12 },
  tickLine: false,
} as const

type TipRow = { name: string; value: string; color: string }
function Tip({ title, rows }: { title: ReactNode; rows: TipRow[] }) {
  return (
    <div className="g-tip">
      <b>{title}</b>
      {rows.map((r) => (
        <span key={r.name}>
          <i style={{ background: r.color }} />
          {r.name} {r.value}
        </span>
      ))}
    </div>
  )
}

export function Leyenda({ items }: { items: { name: string; color: string }[] }) {
  return (
    <div className="g-legend">
      {items.map((i) => (
        <span key={i.name}>
          <i style={{ background: i.color }} />
          {i.name}
        </span>
      ))}
    </div>
  )
}

type Mes = { month: string; ventas: number; compras: number }

export function VentasCompras({ data }: { data: Mes[] }) {
  return (
    <div className="g-plot">
      <Leyenda
        items={[
          { name: 'Ventas', color: 'var(--s1)' },
          { name: 'Compras', color: 'var(--s2)' },
        ]}
      />
      <ResponsiveContainer width="100%" height={240}>
        <BarChart data={data} margin={{ top: 8, right: 4, bottom: 0, left: 0 }} barGap={2}>
          <CartesianGrid vertical={false} stroke="var(--line)" />
          <XAxis
            dataKey="month"
            {...axis}
            tickFormatter={(m: string) => shortMonth.format(monthDate(m))}
          />
          <YAxis {...axis} axisLine={false} width={56} tickFormatter={axisPesos} />
          <Tooltip
            cursor={{ fill: 'var(--surface-2)' }}
            content={({ active, payload }) => {
              const d = payload?.[0]?.payload as Mes | undefined
              if (!active || !d) return null
              return (
                <Tip
                  title={longMonth.format(monthDate(d.month))}
                  rows={[
                    { name: 'Ventas', value: pesos.format(d.ventas), color: 'var(--s1)' },
                    { name: 'Compras', value: pesos.format(d.compras), color: 'var(--s2)' },
                  ]}
                />
              )
            }}
          />
          <Bar dataKey="ventas" name="Ventas" fill="var(--s1)" radius={[4, 4, 0, 0]} maxBarSize={22} />
          <Bar dataKey="compras" name="Compras" fill="var(--s2)" radius={[4, 4, 0, 0]} maxBarSize={22} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}

type Plataforma = { name: string; amount: number; share: number }
const platformColors = ['var(--s1)', 'var(--s2)', 'var(--s3)', 'var(--ink-2)']
const percent = (share: number) => Math.round(share * 100) + '%'

// Top three platforms with their own color; the rest together as "Otras".
function grouped(data: Plataforma[]): Plataforma[] {
  if (data.length <= 4) return data
  const rest = data.slice(3)
  return [
    ...data.slice(0, 3),
    {
      name: 'Otras',
      amount: rest.reduce((a, p) => a + p.amount, 0),
      share: rest.reduce((a, p) => a + p.share, 0),
    },
  ]
}

export function Plataformas({ data }: { data: Plataforma[] }) {
  const shown = grouped(data)
  const row = Object.fromEntries(shown.map((p, i) => ['p' + i, p.amount]))
  return (
    <div className="g-platforms">
      <ResponsiveContainer width="100%" height={14}>
        <BarChart
          data={[row]}
          layout="vertical"
          margin={{ top: 0, right: 0, bottom: 0, left: 0 }}
          barCategoryGap={0}
        >
          <XAxis type="number" hide domain={[0, 'dataMax']} />
          <YAxis type="category" hide />
          <Tooltip
            cursor={false}
            allowEscapeViewBox={{ x: false, y: true }}
            content={({ active }) =>
              active ? (
                <Tip
                  title="Ventas por plataforma"
                  rows={shown.map((p, i) => ({
                    name: p.name,
                    value: percent(p.share) + ' · ' + pesos.format(p.amount),
                    color: platformColors[i],
                  }))}
                />
              ) : null
            }
          />
          {shown.map((p, i) => (
            <Bar
              key={p.name}
              dataKey={'p' + i}
              name={p.name}
              stackId="v"
              fill={platformColors[i]}
              stroke="var(--surface)"
              strokeWidth={2}
            />
          ))}
        </BarChart>
      </ResponsiveContainer>
      <ul className="g-rows">
        {shown.map((p, i) => (
          <li key={p.name}>
            <i style={{ background: platformColors[i] }} />
            <span>{p.name}</span>
            <span className="num">
              {percent(p.share)} · {pesos.format(p.amount)}
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}

type Dia = { day: number; ventas: number; compras: number }

// Invoices per issue day (for the month's analytics).
export function Actividad({ days }: { days: Dia[] }) {
  return (
    <div className="g-plot">
      <Leyenda
        items={[
          { name: 'Ventas', color: 'var(--s1)' },
          { name: 'Compras', color: 'var(--s2)' },
        ]}
      />
      <ResponsiveContainer width="100%" height={180}>
        <AreaChart data={days} margin={{ top: 8, right: 4, bottom: 0, left: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--line)" />
          <XAxis dataKey="day" {...axis} interval="preserveStartEnd" />
          <YAxis {...axis} axisLine={false} width={32} allowDecimals={false} />
          <Tooltip
            cursor={{ stroke: 'var(--line)' }}
            content={({ active, payload }) => {
              const d = payload?.[0]?.payload as Dia | undefined
              if (!active || !d) return null
              return (
                <Tip
                  title={'Día ' + d.day}
                  rows={[
                    { name: 'Ventas', value: count.format(d.ventas), color: 'var(--s1)' },
                    { name: 'Compras', value: count.format(d.compras), color: 'var(--s2)' },
                  ]}
                />
              )
            }}
          />
          <Area
            type="monotone"
            dataKey="ventas"
            name="Ventas"
            stroke="var(--s1)"
            fill="var(--s1)"
            fillOpacity={0.15}
            strokeWidth={2}
          />
          <Area
            type="monotone"
            dataKey="compras"
            name="Compras"
            stroke="var(--s2)"
            fill="var(--s2)"
            fillOpacity={0.1}
            strokeWidth={2}
            strokeDasharray="4 4"
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  )
}

// Sales collected vs. still open (count of invoices).
export function Cobros({ paid, open }: { paid: number; open: number }) {
  const total = paid + open
  const data = [
    { name: 'Cobradas', value: paid, color: 'var(--s1)' },
    { name: 'Por cobrar', value: open, color: 'var(--s3)' },
  ]
  return (
    <div className="g-cobros">
      <ResponsiveContainer width="100%" height={140}>
        <PieChart>
          <Pie
            data={total ? data : [{ name: 'Sin ventas', value: 1, color: 'var(--surface-2)' }]}
            dataKey="value"
            nameKey="name"
            innerRadius={42}
            outerRadius={62}
            stroke="var(--surface)"
            strokeWidth={2}
            isAnimationActive={false}
          >
            {(total ? data : [{ color: 'var(--surface-2)' }]).map((d, i) => (
              <Cell key={i} fill={d.color} />
            ))}
          </Pie>
          {total > 0 && (
            <Tooltip
              content={({ active, payload }) => {
                const d = payload?.[0]?.payload as (typeof data)[number] | undefined
                if (!active || !d) return null
                return (
                  <Tip
                    title={d.name}
                    rows={[
                      {
                        name: 'Facturas',
                        value: count.format(d.value) + ' de ' + count.format(total),
                        color: d.color,
                      },
                    ]}
                  />
                )
              }}
            />
          )}
        </PieChart>
      </ResponsiveContainer>
      <Leyenda
        items={data.map((d) => ({ name: d.name + ' ' + count.format(d.value), color: d.color }))}
      />
    </div>
  )
}
