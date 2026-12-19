// Recharts charts, loaded with React.lazy so recharts stays in its own chunk.
// Colors come from the tokens: ventas --s1, compras --s2, third series --s3.
import { memo, useState, type ReactNode } from 'react'
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  LabelList,
  Line,
  Pie,
  PieChart,
  ReferenceArea,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'

// Las gráficas de Finanzas se vuelven a dibujar solo si sus datos cambian de
// valor: reordenar cuentas o abrir un diálogo crea arreglos nuevos con lo mismo.
const mismosDatos = <T,>(a: { data: T }, b: { data: T }) =>
  a.data === b.data || JSON.stringify(a.data) === JSON.stringify(b.data)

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
// Tooltip titles: "Noviembre de 2026", only the first letter in uppercase.
const mesLargo = (m: string) => {
  const t = longMonth.format(monthDate(m))
  return t.charAt(0).toLocaleUpperCase('es-MX') + t.slice(1)
}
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

// `linea`: la muestra es una raya punteada (una línea de tendencia), no un cuadro.
export function Leyenda({ items }: { items: { name: string; color: string; linea?: boolean }[] }) {
  return (
    <div className="g-legend">
      {items.map((i) => (
        <span key={i.name}>
          <i
            className={i.linea ? 'g-legend-linea' : undefined}
            style={i.linea ? { borderColor: i.color } : { background: i.color }}
          />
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
                  title={mesLargo(d.month)}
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
      <ResponsiveContainer width="100%" height={220}>
        <BarChart data={days} margin={{ top: 8, right: 4, bottom: 0, left: 0 }} barGap={1}>
          <CartesianGrid vertical={false} stroke="var(--line)" />
          <XAxis dataKey="day" {...axis} interval="preserveStartEnd" minTickGap={24} />
          <YAxis {...axis} axisLine={false} width={32} allowDecimals={false} />
          <Tooltip
            cursor={{ fill: 'var(--surface-2)' }}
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
          <Bar dataKey="ventas" name="Ventas" fill="var(--s1)" radius={[3, 3, 0, 0]} maxBarSize={10} />
          <Bar dataKey="compras" name="Compras" fill="var(--s2)" radius={[3, 3, 0, 0]} maxBarSize={10} />
        </BarChart>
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
      <div className="g-ring">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={total ? data : [{ name: 'Sin ventas', value: 1, color: 'var(--surface-2)' }]}
              dataKey="value"
              nameKey="name"
              innerRadius="62%"
              outerRadius="92%"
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
      </div>
      <Leyenda
        items={data.map((d) => ({ name: d.name + ' ' + count.format(d.value), color: d.color }))}
      />
    </div>
  )
}

type Libre = { mes: string; libre: number }
const signed = (v: number) => (v > 0 ? '+' : v < 0 ? '−' : '') + pesos.format(Math.abs(v))
const compact = new Intl.NumberFormat('es-MX', { maximumFractionDigits: 1 })
const compactInt = new Intl.NumberFormat('es-MX', { maximumFractionDigits: 0 })
// No spaces: Recharts would wrap the label to the bar's width. In a narrow
// chart, thousands without decimals (+$13k) so labels do not overlap.
const signedShort = (v: number, narrow = false) => {
  const abs = Math.abs(v)
  const f = narrow ? compactInt : compact
  return (
    (v > 0 ? '+' : v < 0 ? '−' : '') +
    '$' +
    (abs >= 1000 ? f.format(abs / 1000) + 'k' : f.format(abs))
  )
}
const libreColor = (v: number) =>
  v < 0 ? 'var(--bad)' : v > 0 ? 'var(--good)' : 'var(--ink-2)'
// Below this chart width the six labels need a smaller, shorter format.
const NARROW = 420

// Free cash flow per month: the sign is in the label too, not only the color.
// A month in zero shows a thin neutral bar labeled "$0".
export function FlujoMeses({ data }: { data: Libre[] }) {
  const [narrow, setNarrow] = useState(false)
  const zeros = data.some((d) => d.libre === 0)
  const allZero = data.every((d) => d.libre === 0)
  return (
    <div className="g-plot">
      <Leyenda
        items={[
          { name: 'Flujo libre positivo', color: 'var(--good)' },
          { name: 'Flujo libre negativo', color: 'var(--bad)' },
          ...(zeros ? [{ name: 'En cero', color: 'var(--ink-2)' }] : []),
        ]}
      />
      <ResponsiveContainer
        width="100%"
        height={200}
        onResize={(width) => setNarrow(width > 0 && width < NARROW)}
      >
        <BarChart
          data={data}
          margin={{ top: 22, right: 4, bottom: 18, left: 0 }}
          barCategoryGap={narrow ? '14%' : '10%'}
        >
          <CartesianGrid vertical={false} stroke="var(--line)" />
          <XAxis
            dataKey="mes"
            {...axis}
            tickFormatter={(m: string) => shortMonth.format(monthDate(m))}
          />
          <YAxis
            {...axis}
            axisLine={false}
            width={narrow ? 44 : 60}
            // All in zero: a sensible scale instead of $0–$4.
            domain={allZero ? [0, 1000] : undefined}
            tickFormatter={(v: number) =>
              narrow ? signedShort(v, true).replace(/^\+/, '') : (v < 0 ? '−' : '') + axisPesos(Math.abs(v))
            }
          />
          <Tooltip
            cursor={{ fill: 'var(--surface-2)' }}
            content={({ active, payload }) => {
              const d = payload?.[0]?.payload as Libre | undefined
              if (!active || !d) return null
              return (
                <Tip
                  title={mesLargo(d.mes)}
                  rows={[
                    { name: 'Flujo libre', value: signed(d.libre), color: libreColor(d.libre) },
                  ]}
                />
              )
            }}
          />
          <Bar
            dataKey="libre"
            name="Flujo libre"
            radius={[4, 4, 4, 4]}
            maxBarSize={28}
            minPointSize={(v) => (v === 0 ? 2 : 0)}
          >
            {data.map((d) => (
              <Cell key={d.mes} fill={libreColor(d.libre)} />
            ))}
            <LabelList
              dataKey="libre"
              position="top"
              formatter={(v: unknown) => signedShort(Number(v), narrow)}
              fill="var(--ink-2)"
              fontSize={narrow ? 10 : 12}
            />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}

type PuntoTendencia = { mes: string; libre: number; enCurso: boolean; tendencia: number | null }
const TENDENCIA = 'var(--ink)'

// «¿Vas para arriba?»: el flujo libre de hasta 12 meses con la línea de
// tendencia de los meses cerrados. El mes en curso va marcado (fondo, borde
// punteado y el texto «en curso») y fuera de la línea. Sin etiquetas en las
// barras: 12 no caben en 390 px; el tooltip da cada cifra.
export const FlujoTendencia = memo(function FlujoTendencia({ data }: { data: PuntoTendencia[] }) {
  const [narrow, setNarrow] = useState(false)
  const zeros = data.some((d) => d.libre === 0)
  const allZero = data.every((d) => d.libre === 0)
  const conLinea = data.some((d) => d.tendencia !== null)
  const enCurso = data.find((d) => d.enCurso)?.mes
  return (
    <div className="g-plot">
      <Leyenda
        items={[
          { name: 'Flujo libre positivo', color: 'var(--good)' },
          { name: 'Flujo libre negativo', color: 'var(--bad)' },
          ...(zeros ? [{ name: 'En cero', color: 'var(--ink-2)' }] : []),
          ...(conLinea ? [{ name: 'Tendencia', color: TENDENCIA, linea: true }] : []),
        ]}
      />
      <ResponsiveContainer
        width="100%"
        height={220}
        onResize={(width) => setNarrow(width > 0 && width < NARROW)}
      >
        <ComposedChart
          data={data}
          margin={{ top: 22, right: 8, bottom: 4, left: 0 }}
          barCategoryGap={narrow ? '18%' : '14%'}
        >
          <CartesianGrid vertical={false} stroke="var(--line)" />
          {enCurso && (
            <ReferenceArea
              x1={enCurso}
              x2={enCurso}
              fill="var(--surface-2)"
              fillOpacity={1}
              ifOverflow="extendDomain"
              label={{ value: 'en curso', position: 'insideTopRight', fill: 'var(--ink-2)', fontSize: 11, dy: -18 }}
            />
          )}
          <XAxis
            dataKey="mes"
            {...axis}
            interval={0}
            tick={{ ...axis.tick, fontSize: narrow ? 10 : 12 }}
            tickFormatter={(m: string) => shortMonth.format(monthDate(m)).replace('.', '')}
          />
          <YAxis
            {...axis}
            axisLine={false}
            width={narrow ? 44 : 60}
            domain={allZero ? [0, 1000] : undefined}
            tickFormatter={(v: number) =>
              narrow ? signedShort(v, true).replace(/^\+/, '') : (v < 0 ? '−' : '') + axisPesos(Math.abs(v))
            }
          />
          <Tooltip
            cursor={{ fill: 'var(--surface-2)' }}
            content={({ active, payload }) => {
              const d = payload?.[0]?.payload as PuntoTendencia | undefined
              if (!active || !d) return null
              return (
                <Tip
                  title={mesLargo(d.mes) + (d.enCurso ? ' · mes en curso' : '')}
                  rows={[
                    { name: 'Flujo libre', value: signed(d.libre), color: libreColor(d.libre) },
                    ...(d.tendencia !== null
                      ? [{ name: 'Tendencia', value: signed(d.tendencia), color: TENDENCIA }]
                      : []),
                  ]}
                />
              )
            }}
          />
          <Bar
            dataKey="libre"
            name="Flujo libre"
            radius={[4, 4, 4, 4]}
            maxBarSize={28}
            minPointSize={(v) => (v === 0 ? 2 : 0)}
            isAnimationActive={false}
          >
            {data.map((d) => (
              <Cell
                key={d.mes}
                fill={libreColor(d.libre)}
                fillOpacity={d.enCurso ? 0.45 : 1}
                stroke={d.enCurso ? libreColor(d.libre) : undefined}
                strokeDasharray={d.enCurso ? '3 2' : undefined}
                strokeWidth={d.enCurso ? 1.5 : 0}
              />
            ))}
          </Bar>
          {conLinea && (
            <Line
              dataKey="tendencia"
              name="Tendencia"
              type="linear"
              stroke={TENDENCIA}
              strokeWidth={2}
              strokeDasharray="6 4"
              dot={false}
              activeDot={false}
              connectNulls={false}
              isAnimationActive={false}
            />
          )}
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  )
}, mismosDatos)

type LineaData = { linea: string; ingresos: number; gastos: number }
const shortName = (s: string) => (s.length > 16 ? s.slice(0, 15) + '…' : s)

// Income and expenses per business line (horizontal: names can be long).
export function Lineas({ data }: { data: LineaData[] }) {
  return (
    <div className="g-plot">
      <Leyenda
        items={[
          { name: 'Ingresos', color: 'var(--s1)' },
          { name: 'Gastos', color: 'var(--s2)' },
        ]}
      />
      <ResponsiveContainer width="100%" height={40 + data.length * 52}>
        <BarChart
          data={data}
          layout="vertical"
          margin={{ top: 0, right: 8, bottom: 0, left: 0 }}
          barGap={2}
        >
          <CartesianGrid horizontal={false} stroke="var(--line)" />
          <XAxis type="number" {...axis} tickFormatter={axisPesos} />
          <YAxis
            type="category"
            dataKey="linea"
            {...axis}
            axisLine={false}
            width={112}
            tickFormatter={shortName}
          />
          <Tooltip
            cursor={{ fill: 'var(--surface-2)' }}
            content={({ active, payload }) => {
              const d = payload?.[0]?.payload as LineaData | undefined
              if (!active || !d) return null
              return (
                <Tip
                  title={d.linea}
                  rows={[
                    { name: 'Ingresos', value: pesos.format(d.ingresos), color: 'var(--s1)' },
                    { name: 'Gastos', value: pesos.format(d.gastos), color: 'var(--s2)' },
                  ]}
                />
              )
            }}
          />
          <Bar dataKey="ingresos" name="Ingresos" fill="var(--s1)" radius={[0, 4, 4, 0]} maxBarSize={16} />
          <Bar dataKey="gastos" name="Gastos" fill="var(--s2)" radius={[0, 4, 4, 0]} maxBarSize={16} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}

type Total = { mes: string; total: number }

// Total money in the accounts at the end of each month (Finanzas).
export const Evolucion = memo(function Evolucion({ data }: { data: Total[] }) {
  return (
    <div className="g-plot">
      <Leyenda items={[{ name: 'Total', color: 'var(--brand)' }]} />
      <ResponsiveContainer width="100%" height={220}>
        <AreaChart data={data} margin={{ top: 8, right: 4, bottom: 0, left: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--line)" />
          <XAxis
            dataKey="mes"
            {...axis}
            tickFormatter={(m: string) => shortMonth.format(monthDate(m))}
          />
          <YAxis {...axis} axisLine={false} width={60} tickFormatter={axisPesos} />
          <Tooltip
            cursor={{ stroke: 'var(--line)' }}
            content={({ active, payload }) => {
              const d = payload?.[0]?.payload as Total | undefined
              if (!active || !d) return null
              return (
                <Tip
                  title={mesLargo(d.mes)}
                  rows={[{ name: 'Total', value: pesos.format(d.total), color: 'var(--brand)' }]}
                />
              )
            }}
          />
          <Area
            type="monotone"
            dataKey="total"
            name="Total"
            stroke="var(--brand)"
            strokeWidth={2}
            fill="var(--brand)"
            fillOpacity={0.14}
            isAnimationActive={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  )
}, mismosDatos)

type Categoria = { categoria: string; monto: number }

// Gastos del mes por categoría, de los avisos del celular (horizontal: los
// nombres pueden ser largos).
export const GastosCategoria = memo(function GastosCategoria({ data }: { data: Categoria[] }) {
  return (
    <div className="g-plot">
      <Leyenda items={[{ name: 'Gastos', color: 'var(--s2)' }]} />
      <ResponsiveContainer width="100%" height={40 + data.length * 36}>
        <BarChart data={data} layout="vertical" margin={{ top: 0, right: 8, bottom: 0, left: 0 }}>
          <CartesianGrid horizontal={false} stroke="var(--line)" />
          <XAxis type="number" {...axis} tickFormatter={axisPesos} />
          <YAxis
            type="category"
            dataKey="categoria"
            {...axis}
            axisLine={false}
            width={112}
            tickFormatter={shortName}
          />
          <Tooltip
            cursor={{ fill: 'var(--surface-2)' }}
            content={({ active, payload }) => {
              const d = payload?.[0]?.payload as Categoria | undefined
              if (!active || !d) return null
              return (
                <Tip
                  title={d.categoria}
                  rows={[{ name: 'Gastos', value: pesos.format(d.monto), color: 'var(--s2)' }]}
                />
              )
            }}
          />
          <Bar
            dataKey="monto"
            name="Gastos"
            fill="var(--s2)"
            radius={[0, 4, 4, 0]}
            maxBarSize={18}
            isAnimationActive={false}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}, mismosDatos)
