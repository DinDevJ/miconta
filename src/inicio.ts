// Pure helpers for the Inicio screen: the next SAT payment, the setup
// checklist and the chart data. Amounts for charts are MXN pesos (number).
import { paidDate, rate } from './cierre.ts'
import type { Entry } from './model.ts'
import { isCancelled, units } from './model.ts'
import type { Settings } from './settings.ts'
import { rfcError } from './settings.ts'

const ONE = 1000000n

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
const fullDate = (d: string) => longDate.format(new Date(d + 'T12:00:00Z'))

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

// Amount without VAT, total − vat + vatWithheld + isr, in MXN millionths;
// negative for credit notes; an empty (pending) tax counts as 0. Null
// without an exchange rate.
function baseMXN(e: Entry): bigint | null {
  const r = rate(e)
  if (r === null) return null
  const { total, vat, vatWithheld, isr, cfdiType } = e.details
  const amount =
    units(total || '0') -
    units(vat || '0') +
    units(vatWithheld || '0') +
    units(isr || '0')
  const product = amount * r
  const abs = product < 0n ? -product : product
  const rounded = (abs + ONE / 2n) / ONE
  return (cfdiType === 'E' ? -1n : 1n) * (product < 0n ? -rounded : rounded)
}

// Millionths to pesos with 2 decimals (half away from zero).
function pesos(v: bigint): number {
  const abs = v < 0n ? -v : v
  const cents = (abs + 5000n) / 10000n
  return (v < 0n ? -1 : 1) * (Number(cents) / 100)
}

// Sales and purchases by issue month, in MXN without VAT. Cancelled
// invoices are skipped; invoices without an exchange rate are counted in
// `excluded` and not added.
export function monthSeries(
  rows: Entry[],
  months: string[],
): { series: { month: string; ventas: number; compras: number }[]; excluded: number } {
  const sums = new Map(months.map((m) => [m, { venta: 0n, compra: 0n }]))
  let excluded = 0
  for (const e of rows) {
    if (isCancelled(e)) continue
    const sum = sums.get(e.issued.slice(0, 7))
    if (!sum) continue
    const amount = baseMXN(e)
    if (amount === null) {
      excluded++
      continue
    }
    sum[e.direction] += amount
  }
  return {
    series: months.map((month) => {
      const s = sums.get(month)!
      return { month, ventas: pesos(s.venta), compras: pesos(s.compra) }
    }),
    excluded,
  }
}

// Sales of the rows by platform, in MXN without VAT, largest first. Only
// platforms with a positive amount; `share` is the fraction of their sum.
export function platformSplit(
  rows: Entry[],
): { name: string; amount: number; share: number }[] {
  const sums = new Map<string, bigint>()
  for (const e of rows) {
    if (isCancelled(e) || e.direction !== 'venta') continue
    const amount = baseMXN(e)
    if (amount === null) continue
    const name = e.details.platform || 'Sin plataforma'
    sums.set(name, (sums.get(name) ?? 0n) + amount)
  }
  const positive = [...sums].filter(([, v]) => v > 0n)
  const total = positive.reduce((a, [, v]) => a + v, 0n)
  return positive
    .sort(([a, x], [b, y]) => (y > x ? 1 : y < x ? -1 : a.localeCompare(b, 'es')))
    .map(([name, v]) => ({
      name,
      amount: pesos(v),
      share: Number(v) / Number(total),
    }))
}

// The latest `n` invoices by issue date, then id.
export function recent(rows: Entry[], n: number): Entry[] {
  return [...rows]
    .sort((a, b) => b.issued.localeCompare(a.issued) || a.id.localeCompare(b.id))
    .slice(0, n)
}
