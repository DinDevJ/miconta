// Pure helpers for the Inicio screen: the next SAT payment, the setup
// checklist and the chart data. Amounts for charts are MXN pesos (number).
import { paidDate, rate, saleBase } from './cierre.ts'
import type { Entry } from './model.ts'
import { isCancelled, isForeign, monthLabel } from './model.ts'
import type { SaldoSummary } from './saldo.ts'
import type { Settings } from './settings.ts'
import { rfcError } from './settings.ts'

// Every row cancelled (or none) still shows a zero total.
export const orZero = (amounts: string[]) =>
  amounts.length ? amounts : ['$0.00 MXN']

// "N facturas … no se incluyen" for the chart notes.
export function leftOutNote(excluded: number, pending: number): string[] {
  const note = (n: number, why: string) =>
    n === 1
      ? '1 factura ' + why + ' no se incluye'
      : n + ' facturas ' + why + ' no se incluyen'
  return [
    ...(excluded > 0 ? [note(excluded, 'en otra moneda sin tipo de cambio')] : []),
    ...(pending > 0 ? [note(pending, 'con impuestos pendientes')] : []),
  ]
}

// El mes `n` meses antes de `mes` (YYYY-MM).
export function mesMenos(mes: string, n: number): string {
  const i = Number(mes.slice(0, 4)) * 12 + (Number(mes.slice(5, 7)) - 1) - n
  return Math.floor(i / 12) + '-' + String((i % 12) + 1).padStart(2, '0')
}

// The `n` months ending at `month`, oldest first.
export function lastMonths(month: string, n: number): string[] {
  const out = [month]
  let y = Number(month.slice(0, 4))
  let m = Number(month.slice(5, 7))
  while (out.length < n) {
    if (--m === 0) {
      m = 12
      y--
    }
    out.unshift(String(y).padStart(4, '0') + '-' + String(m).padStart(2, '0'))
  }
  return out
}

// Payment state of an invoice row; follows the VAT close: paidDate decides.
export function paymentLabel(e: Entry) {
  const paid = paidDate(e).date !== null
  if (e.direction === 'venta') return paid ? 'Cobrada' : 'Por cobrar'
  return paid ? 'Pagada' : 'Por pagar'
}
export function paymentTone(e: Entry) {
  if (isCancelled(e)) return 'bad'
  return paidDate(e).date !== null ? 'good' : 'warn'
}

// The month whose SAT deadline is still open: days 1–17 the previous month,
// from the 18th on the current one.
export function dueMonth(today: string): string {
  const year = Number(today.slice(0, 4))
  const m = Number(today.slice(5, 7))
  if (Number(today.slice(8, 10)) >= 18) return today.slice(0, 7)
  return m === 1
    ? String(year - 1).padStart(4, '0') + '-12'
    : today.slice(0, 5) + String(m - 1).padStart(2, '0')
}

const longDate = new Intl.DateTimeFormat('es-MX', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
})
export const fullDate = (d: string) => longDate.format(new Date(d + 'T12:00:00Z'))

const weekdayDate = new Intl.DateTimeFormat('es-MX', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
})
// 'jueves 17 de diciembre de 2026' (sin la coma que pone Intl tras el día).
export const fechaLarga = (d: string) =>
  weekdayDate.format(new Date(d + 'T12:00:00Z')).replace(',', '')

// The 17th of the month after `month` (YYYY-MM-DD).
export function defaultDue(month: string): string {
  const year = Number(month.slice(0, 4))
  const m = Number(month.slice(5, 7))
  return m === 12
    ? String(year + 1).padStart(4, '0') + '-01-17'
    : month.slice(0, 5) + String(m + 1).padStart(2, '0') + '-17'
}

// The receipt's due date when it has one; otherwise the 17th of the next
// month, which moves to the next business day when it is not one.
export function dueLabel(month: string, receipt?: { dueDate: string }): string {
  if (receipt?.dueDate) return fullDate(receipt.dueDate)
  return (
    fullDate(defaultDue(month)) + ' (si es inhábil, el siguiente día hábil)'
  )
}

// Whole days from `today` to `due` (negative once it has passed).
export function daysLeft(today: string, due: string): number {
  const day = (d: string) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10))
  return Math.round((day(due) - day(today)) / 86400000)
}

// The payment month is before the start of activities: there is nothing to pay.
export const antesDeAlta = (month: string, fechaAlta: string) =>
  !!fechaAlta && month < fechaAlta.slice(0, 7)

// Why the next SAT payment has no amount to show (null: it has one).
export function pagoMotivo(p: {
  month: string
  fechaAlta: string
  state: 'cargando' | 'listo' | 'error'
  empty: string | null
}): string | null {
  if (antesDeAlta(p.month, p.fechaAlta))
    return (
      'Tu fecha de inicio de actividades es el ' +
      fullDate(p.fechaAlta) +
      '; no hay pago de ' +
      monthLabel(p.month).split(' de ')[0] +
      '.'
    )
  if (p.state === 'cargando') return 'Calculando…'
  if (p.state === 'error') return 'No se pudo calcular'
  return p.empty
}

// La forma de la tarjeta del SAT en Inicio. «alCorriente» (compacta) cuando ya
// no hay nada que hacer: el mes está pagado (acuse con fecha y folio) o no
// hay nada que pagar ($0) con cifras completas y no ha vencido o ya se
// declaró. Cifras completas = el mismo criterio que `comparacionMotivo`
// (declarado, o RESICO con ISR calculado) y sin facturas fuera del cálculo
// («faltan datos», «IVA pendiente»). Cualquier otra cosa (monto por pagar,
// pendiente, cargando, error, sin régimen, antes del alta, pagado sin fecha
// o folio) sigue en la tarjeta grande.
export type FormaPagoSat = 'grande' | 'alCorriente'
export function formaPagoSat(p: {
  reason: string | null
  beforeAlta: boolean
  left: number
  resico: boolean
  summary: Pick<
    SaldoSummary,
    'total' | 'isr' | 'paid' | 'paidIncomplete' | 'declared' | 'parts'
  >
}): FormaPagoSat {
  const { summary } = p
  if (p.beforeAlta || p.reason || summary.paidIncomplete) return 'grande'
  if (summary.paid) return 'alCorriente'
  const completas =
    (summary.declared || (p.resico && summary.isr !== null)) &&
    !summary.parts.includes('faltan datos') &&
    !summary.parts.includes('IVA pendiente')
  if (summary.total === 0n && completas && (p.left >= 0 || summary.declared))
    return 'alCorriente'
  return 'grande'
}

// En la tarjeta compacta, un mes ya terminado en $0 sin acuse todavía se
// declara: «Presenta la declaración en ceros antes del …». null si ya está
// pagado o declarado, si es provisional (mes en curso) o si el total no es $0.
export function recordatorioCeros(
  month: string,
  receipt: { dueDate: string } | undefined,
  s: { paid: boolean; declared: boolean; provisional: boolean; total: bigint | null },
): string | null {
  if (s.paid || s.declared || s.provisional || s.total !== 0n) return null
  return 'Presenta la declaración en ceros antes del ' + dueLabel(month, receipt)
}

// El IVA a favor que pasa al mes siguiente, de las partes de `saldoSummary`.
export const favorSiguiente = (parts: string[]): string | null =>
  parts.find((t) => t.startsWith('IVA a favor para ')) ?? null

// Lo que la tarjeta compacta del SAT pide capturar (de `saldoSummary`).
const PENDIENTES_SAT = [
  'Captura tu saldo a favor inicial',
  'completa el saldo a favor del acuse',
]
export const pendientesSat = (parts: string[]): string[] =>
  parts.filter((t) => PENDIENTES_SAT.includes(t))

export type Paso = {
  id: 'rfc' | 'regimen' | 'alta' | 'saldo' | 'muse'
  label: string
  done: boolean
  optional: boolean
}

// Required: valid RFC, régimen 626, start date and an opening "saldo a
// favor" (any amount, 0 included). Muse is optional.
export function setupSteps(s: Settings): Paso[] {
  return [
    { id: 'rfc', label: 'RFC', done: !!s.rfc && rfcError(s.rfc) === null, optional: false },
    { id: 'regimen', label: 'Régimen RESICO (626)', done: s.regimen === '626', optional: false },
    { id: 'alta', label: 'Fecha de inicio de actividades', done: !!s.fechaAlta, optional: false },
    { id: 'saldo', label: 'Saldo a favor inicial', done: s.saldoInicial !== null, optional: false },
    { id: 'muse', label: 'Conectar a Muse', done: s.apiToken !== null, optional: true },
  ]
}

// Amount without VAT in MXN (`saleBase`, valid for purchases too), or why
// it cannot be added: no exchange rate, or a tax still pending (empty).
function chartBase(e: Entry): bigint | 'excluded' | 'pending' {
  if (rate(e) === null) return 'excluded'
  return saleBase(e) ?? 'pending'
}

// Millionths to pesos with 2 decimals (half away from zero).
export function pesos(v: bigint): number {
  const abs = v < 0n ? -v : v
  const cents = (abs + 5000n) / 10000n
  return (v < 0n ? -1 : 1) * (Number(cents) / 100)
}

// Sales and purchases by issue month, in MXN without VAT. Cancelled
// invoices and foreign expenses are skipped; invoices without an exchange
// rate are counted in `excluded` and those with a pending tax in `pending`;
// neither is added.
export function monthSeries(
  rows: Entry[],
  months: string[],
): {
  series: { month: string; ventas: number; compras: number }[]
  excluded: number
  pending: number
} {
  const sums = new Map(months.map((m) => [m, { venta: 0n, compra: 0n }]))
  let excluded = 0
  let pending = 0
  for (const e of rows) {
    if (isCancelled(e) || isForeign(e)) continue
    const sum = sums.get(e.issued.slice(0, 7))
    if (!sum) continue
    const amount = chartBase(e)
    if (amount === 'excluded') excluded++
    else if (amount === 'pending') pending++
    else sum[e.direction] += amount
  }
  return {
    series: months.map((month) => {
      const s = sums.get(month)!
      return { month, ventas: pesos(s.venta), compras: pesos(s.compra) }
    }),
    excluded,
    pending,
  }
}

// Sales of the rows by platform, in MXN without VAT, largest first. Only
// platforms with a positive amount; `share` is the fraction of their sum.
// Sales without a rate or with a pending tax are counted, not added.
export function platformSplit(rows: Entry[]): {
  platforms: { name: string; amount: number; share: number }[]
  excluded: number
  pending: number
} {
  const sums = new Map<string, bigint>()
  let excluded = 0
  let pending = 0
  for (const e of rows) {
    if (isCancelled(e) || isForeign(e) || e.direction !== 'venta') continue
    const amount = chartBase(e)
    if (amount === 'excluded') excluded++
    else if (amount === 'pending') pending++
    else {
      const name = e.details.platform || 'Sin plataforma'
      sums.set(name, (sums.get(name) ?? 0n) + amount)
    }
  }
  const positive = [...sums].filter(([, v]) => v > 0n)
  const total = positive.reduce((a, [, v]) => a + v, 0n)
  return {
    platforms: positive
      .sort(([a, x], [b, y]) => (y > x ? 1 : y < x ? -1 : a.localeCompare(b, 'es')))
      .map(([name, v]) => ({
        name,
        amount: pesos(v),
        share: Number(v) / Number(total),
      })),
    excluded,
    pending,
  }
}

// The latest `n` invoices by issue date, then id.
export function recent(rows: Entry[], n: number): Entry[] {
  return [...rows]
    .sort((a, b) => b.issued.localeCompare(a.issued) || a.id.localeCompare(b.id))
    .slice(0, n)
}
