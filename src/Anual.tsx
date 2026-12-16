import { useEffect, useMemo, useState } from 'react'
import {
  ChevronLeft,
  ChevronRight,
  Download,
  FileArchive,
  Landmark,
} from 'lucide-react'
import { listReceiptsSince, listSince, type Receipt } from './api'
import {
  annualMonths,
  annualSummary,
  balanceKind,
  type AnnualMonth,
  type AnnualSummary,
} from './anual'
import { carryChain, latestByMonth, resicoLimit, roundPesos } from './cierre'
import { descargarExcel, descargarZip } from './descargas'
import { percent } from './Cierre'
import { message, money, monthLabel, today, units, type Entry } from './model'
import type { Settings } from './settings'

const LOW_LIMIT = 300_000_000000n

const pesos = (v: bigint) => money(roundPesos(v), 'MXN')
const monthName = (m: string) => monthLabel(m).split(' de ')[0]
const share = (v: bigint, limit: bigint) =>
  v <= 0n ? 0 : v >= limit ? 100 : Number((v * 1000n) / limit) / 10

type Load = {
  key: string
  state: 'cargando' | 'listo' | 'error'
  entries: Entry[]
  receipts: Receipt[]
  error: string
}

// Entries load from the start (an invoice issued before the year can be paid
// in it, and the VAT carry chain needs the earlier months); receipts too.
function useYear(year: string, attempt: number): Load {
  const key = year + '|' + attempt
  const [load, setLoad] = useState<Load>({
    key,
    state: 'cargando',
    entries: [],
    receipts: [],
    error: '',
  })
  useEffect(() => {
    let active = true
    setLoad({ key, state: 'cargando', entries: [], receipts: [], error: '' })
    Promise.all([
      listSince('0000-01', `${year}-12`),
      listReceiptsSince('0000-01', `${year}-12`),
    ])
      .then(([entries, receipts]) => {
        if (active)
          setLoad({ key, state: 'listo', entries, receipts, error: '' })
      })
      .catch((e) => {
        if (active)
          setLoad({ key, state: 'error', entries: [], receipts: [], error: message(e) })
      })
    return () => {
      active = false
    }
  }, [key])
  return load.key === key
    ? load
    : { key, state: 'cargando', entries: [], receipts: [], error: '' }
}

function Simulator({ summary, year }: { summary: AnnualSummary; year: number }) {
  const limit = resicoLimit(year)
  const kind = balanceKind(summary.balance)
  const cards: [string, string][] = [
    ['Ingresos del año', pesos(summary.income)],
    ['Tasa', percent(summary.rate)],
    ['ISR anual causado', pesos(summary.caused)],
    ['ISR retenido', pesos(summary.withheld)],
    ['ISR pagado en banco', pesos(summary.paid)],
    [
      'Saldo estimado',
      kind === 'sin saldo'
        ? 'Sin saldo ' + pesos(0n)
        : kind +
          ' ' +
          pesos(summary.balance < 0n ? -summary.balance : summary.balance),
    ],
  ]
  const low = share(summary.income, LOW_LIMIT)
  return (
    <>
      <div className="summary annual-sim">
        {cards.map(([label, value]) => (
          <div key={label} className="summary-card gradient-card neutral">
            <div>
              <b>{label}</b>
            </div>
            <strong>
              <span className="metric-amount">{value}</span>
            </strong>
          </div>
        ))}
      </div>
      <section className="panel annual-bars">
        <div>
          <small>
            Hacia $300,000 · {low.toFixed(1)} %
          </small>
          <div className="bar-track" aria-hidden="true">
            <i style={{ width: low + '%' }} />
          </div>
          {summary.income * 10n >= LOW_LIMIT * 9n &&
            summary.income <= LOW_LIMIT && (
              <p className="error">
                Al pasar $300,000 la tasa de todo el año sube a 1.10 %
              </p>
            )}
        </div>
        <div>
          <small>
            Límite de RESICO {money(limit, 'MXN').replace(/\.00$/, '')} ·{' '}
            {share(summary.income, limit).toFixed(1)} %
          </small>
          <div className="bar-track" aria-hidden="true">
            <i style={{ width: share(summary.income, limit) + '%' }} />
          </div>
          {summary.overLimit && (
            <p className="error">Superas el límite de RESICO</p>
          )}
        </div>
      </section>
    </>
  )
}

function Provisional({ value, provisional }: { value: bigint | null; provisional: boolean }) {
  if (value === null) return <>—</>
  return provisional ? (
    <span className="provisional">
      {money(value, 'MXN')}
      <small>(provisional)</small>
    </span>
  ) : (
    <>{money(value, 'MXN')}</>
  )
}

const statusTone: Record<AnnualMonth['status'], string> = {
  Pagada: 'good',
  'Presentada sin pago': 'warn',
  Pendiente: 'warn',
  'Antes del alta': 'plain',
}

function Row({
  m,
  total,
  openMonth,
}: {
  m: AnnualMonth
  total?: boolean
  openMonth: (month: string) => void
}) {
  const before = m.status === 'Antes del alta'
  const name = total ? 'Total' : monthName(m.month)
  return (
    <tr className={total ? 'total-row' : before ? 'pre-alta' : undefined}>
      <td>
        <b>{name}</b>
        {m.manyReceipts && !total && (
          <small className="review-badge">Más de un acuse: revisa</small>
        )}
      </td>
      <td>
        {total ? null : (
          <span className={'chip ' + statusTone[m.status]}>{m.status}</span>
        )}
      </td>
      <td className="amount">{money(m.incomePF, 'MXN')}</td>
      <td className="amount">{money(m.incomePM, 'MXN')}</td>
      <td className="amount">{money(m.income, 'MXN')}</td>
      <td className="amount">
        {total ? (
          <>
            {money(m.isrPaid, 'MXN')} <small>pagado</small>
          </>
        ) : m.isrDeclared === null
            ? '—'
            : money(m.isrDeclared, 'MXN')}
      </td>
      <td className="amount">{money(m.withheld, 'MXN')}</td>
      <td className="amount">
        <Provisional value={m.vatDeclared} provisional={m.provisional} />
      </td>
      <td className="amount">
        <Provisional value={m.vatFavor} provisional={m.provisional} />
      </td>
      <td className="amount">{money(m.purchases, 'MXN')}</td>
      <td>
        {!total && (
          <button
            className="icon"
            aria-label={'Ver pago mensual al SAT de ' + monthLabel(m.month)}
            title="Pago mensual al SAT"
            onClick={() => openMonth(m.month)}
          >
            <Landmark size={16} />
          </button>
        )}
      </td>
    </tr>
  )
}

function Table({
  months,
  summary,
  openMonth,
}: {
  months: AnnualMonth[]
  summary: AnnualSummary
  openMonth: (month: string) => void
}) {
  return (
    <section className="register annual-register">
      <div className="table-wrap">
        <table className="annual-table">
          <thead>
            <tr>
              <th>Mes</th>
              <th>Estatus</th>
              <th>Ingresos PF sin IVA</th>
              <th>Ingresos PM sin IVA</th>
              <th>Total ingresos</th>
              <th>ISR del acuse</th>
              <th>ISR retenido</th>
              <th>IVA declarado</th>
              <th>Saldo a favor IVA</th>
              <th>Compras del mes</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {months.map((m) => (
              <Row key={m.month} m={m} openMonth={openMonth} />
            ))}
            <Row m={summary.totals} total openMonth={openMonth} />
          </tbody>
        </table>
      </div>
    </section>
  )
}

export function Anual({
  settings,
  initialYear,
  openMonth,
  openSettings,
}: {
  settings: Settings
  initialYear: string
  openMonth: (month: string) => void
  openSettings: () => void
}) {
  const [year, setYear] = useState(initialYear),
    [attempt, setAttempt] = useState(0)
  const load = useYear(year, attempt)
  const opening = settings.saldoInicial
  const data = useMemo(() => {
    if (load.state !== 'listo') return null
    const chain = carryChain(
      load.entries,
      latestByMonth(load.receipts),
      opening,
      `${year}-12`,
    )
    const carry = new Map<string, { vat: bigint; favor: bigint }>()
    for (const s of chain.steps)
      carry.set(s.month, { vat: s.payable, favor: s.favorOut })
    const months = annualMonths(
      load.entries,
      load.receipts,
      year,
      settings.fechaAlta,
      carry,
    )
    return { months, summary: annualSummary(months, today().slice(0, 7)) }
  }, [load, opening?.mes, opening?.monto, year, settings.fechaAlta])
  const extra = settings.ingresosAdicionales.filter((i) => i.anio === year)
  const extraSum = (key: 'monto' | 'isrRetenido') =>
    extra.reduce((sum, i) => sum + (i[key] ? units(i[key]) : 0n), 0n)
  // Downloads: one at a time; `notice` is the progress or the final message.
  const [busy, setBusy] = useState(false),
    [notice, setNotice] = useState({ text: '', error: false })
  const run = async (work: () => Promise<string>) => {
    setBusy(true)
    setNotice({ text: 'Generando…', error: false })
    try {
      setNotice({ text: await work(), error: false })
    } catch (e) {
      setNotice({ text: message(e), error: true })
    } finally {
      setBusy(false)
    }
  }
  const excel = () =>
    data &&
    run(async () => {
      await descargarExcel(year, data.months, data.summary, load.entries)
      return 'Excel listo'
    })
  const zip = () =>
    run(async () => {
      const { errores } = await descargarZip(year, load.entries, load.receipts, (n, total) =>
        setNotice({ text: `Descargando ${n} de ${total}`, error: false }),
      )
      return errores
        ? `Respaldo listo (${errores} archivos no se pudieron descargar: ver errores.txt)`
        : 'Respaldo listo'
    })
  const shift = (delta: number) =>
    setYear(String(Number(year) + delta).padStart(4, '0'))
  const configLink = (
    <button className="text-btn" onClick={openSettings}>
      Configuración
    </button>
  )
  return (
    <>
      <div className="page-title annual-title">
        <h1>Libro anual</h1>
        <div className="period">
          <button
            className="icon"
            aria-label="Año anterior"
            onClick={() => shift(-1)}
          >
            <ChevronLeft size={15} />
          </button>
          <b className="month">{year}</b>
          <button
            className="icon"
            aria-label="Año siguiente"
            onClick={() => shift(1)}
          >
            <ChevronRight size={15} />
          </button>
        </div>
      </div>
      {!settings.fechaAlta && (
        <p className="error">
          Captura tu fecha de alta en {configLink}
        </p>
      )}
      {load.state === 'error' ? (
        <>
          <p role="alert" className="error">
            {load.error}
          </p>
          <button onClick={() => setAttempt((n) => n + 1)}>Reintentar</button>
        </>
      ) : !data ? (
        <p role="status">Calculando el libro anual…</p>
      ) : (
        <>
          <h2 className="anual-sim">Simulador del ISR anual (art. 113-F)</h2>
          <Simulator summary={data.summary} year={Number(year)} />
          <Table
            months={data.months}
            summary={data.summary}
            openMonth={openMonth}
          />
          {data.summary.pending.length > 0 && (
            <p className="error">
              Meses por declarar o pagar:{' '}
              {data.summary.pending.map(monthName).join(', ')}
            </p>
          )}
          {data.summary.preAltaIncome && (
            <p className="error">
              Hay ingresos antes de tu alta en RESICO: revísalos con tu
              contador
            </p>
          )}
          {data.summary.totals.missing > 0 && (
            <p className="error">
              Hay ventas con datos pendientes que no entran en la base
            </p>
          )}
        </>
      )}
      <section className="panel annual-extra">
        <h2>Ingresos adicionales del año</h2>
        <p className="hint">
          Información aparte: no entran en la base de RESICO. Edítalos en{' '}
          {configLink}.
        </p>
        {extra.length === 0 ? (
          <p className="hint">Sin ingresos adicionales en {year}.</p>
        ) : (
          <ul className="member-list">
            {extra.map((i) => (
              <li key={i.id}>
                <b>
                  {i.tipo} · {i.emisor}
                </b>
                <span>
                  Monto {money(units(i.monto), 'MXN')} · ISR retenido{' '}
                  {i.isrRetenido
                    ? money(units(i.isrRetenido), 'MXN')
                    : 'sin capturar'}
                </span>
              </li>
            ))}
            <li>
              <b>Suma</b>
              <span>
                Monto {money(extraSum('monto'), 'MXN')} · ISR retenido{' '}
                {money(extraSum('isrRetenido'), 'MXN')}
              </span>
            </li>
          </ul>
        )}
      </section>
      <section className="panel annual-downloads">
        <h2>Descargas</h2>
        <div className="sat-tools">
          <button className="secondary" disabled={!data || busy} onClick={excel}>
            <Download size={16} />
            Descargar Excel
          </button>
          <button className="secondary" disabled={!data || busy} onClick={zip}>
            <FileArchive size={16} />
            Descargar respaldo ZIP
          </button>
        </div>
        {notice.text && (
          <p role="status" className={notice.error ? 'error' : 'hint'}>
            {notice.text}
          </p>
        )}
      </section>
    </>
  )
}
