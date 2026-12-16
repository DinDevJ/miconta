// Monthly VAT close on a cash-flow basis (by payment date) and the chain of
// "saldo a favor" carried from month to month. Amounts are bigint millionths.
import type { Details, Entry, Fiscal, Payment } from './model.ts'
import { formaPagoOf, isCancelled, isForeign, units } from './model.ts'

const ONE = 1000000n

export function paymentDefaults(f: Fiscal): {
  payment: Payment
  paidOn?: string
} {
  if (f.paymentMethod === 'PPD') return { payment: 'abierta' }
  return { payment: 'cobrada', paidOn: f.issued }
}

// A foreign expense is always paid (`payment 'cobrada'`): it can never be
// reopened, or it would silently drop out of the cash flow. Its date may move.
export function paymentPatch(
  e: Entry,
  paidOn: string | null,
): { payment: Payment; details: Details } {
  if (paidOn === null && isForeign(e))
    throw new Error('Un gasto del extranjero siempre está pagado.')
  const { paidOn: _old, ...rest } = e.details
  return paidOn === null
    ? { payment: 'abierta', details: rest }
    : { payment: 'cobrada', details: { ...rest, paidOn } }
}

// Whether the invoice's XML must be read again: it has no payment method
// (saved before it was stored), or it is a purchase (type I) without
// `formaPago`, needed for the cash warning. A foreign expense has no XML.
export function rereadPayment(e: Entry): boolean {
  if (isForeign(e)) return false
  const d = e.details
  if (d.paymentMethod == null) return true
  return (
    e.direction === 'compra' &&
    d.cfdiType === 'I' &&
    d.formaPago == null &&
    !isCancelled(e)
  )
}

// The stored row once its XML is read again (`parsed`): `formaPago` is always
// copied; the payment method, the rate and the payment status only when the
// row had no method yet, so a known row is never changed.
export function recoveredPayment(
  e: Entry,
  parsed: Fiscal,
): { payment: Payment; details: Details } {
  const details: Details = { ...e.details, ...formaPagoOf(parsed) }
  if (details.paymentMethod != null) return { payment: e.payment, details }
  if (parsed.paymentMethod == null)
    throw new Error('El lector del CFDI no devolvió el método de pago.')
  details.paymentMethod = parsed.paymentMethod
  if (parsed.exchangeRate) details.exchangeRate = parsed.exchangeRate
  else delete details.exchangeRate
  if (e.payment === 'na') {
    const d = paymentDefaults({ ...details, issued: e.issued })
    if (d.paidOn && !details.paidOn) details.paidOn = d.paidOn
    return { payment: d.payment, details }
  }
  if (!details.paidOn && details.paymentMethod !== 'PPD' && e.payment !== 'abierta')
    details.paidOn = e.issued
  return { payment: e.payment, details }
}

export function paidDate(e: Entry): { date: string | null; assumed: boolean } {
  if (e.payment === 'abierta') return { date: null, assumed: false }
  if (e.details.paidOn) return { date: e.details.paidOn, assumed: false }
  const method = e.details.paymentMethod
  if (method === 'PPD') return { date: null, assumed: false }
  return { date: e.issued, assumed: !method }
}

export function rate(e: Entry): bigint | null {
  if (e.details.currency === 'MXN') return ONE
  return e.details.exchangeRate ? units(e.details.exchangeRate) : null
}

// Rounds to the nearest millionth, halves away from zero.
export function toMXN(amount: string, r: bigint): bigint {
  const product = units(amount) * r
  const abs = product < 0n ? -product : product
  const rounded = (abs + ONE / 2n) / ONE
  return product < 0n ? -rounded : rounded
}

export type MonthClose = {
  month: string
  salesVAT: bigint
  salesVATWithheld: bigint
  purchaseVAT: bigint
  purchaseVATWithheld: bigint
  result: bigint
  included: Entry[]
  pending: Entry[]
  missingRate: Entry[]
  missingTaxes: Entry[]
  noAcreditable: Entry[]
  assumed: Entry[]
  foreignPPD: Entry[]
}

// `included` holds every entry paid in `month`; the other lists flag the
// ones among them that did not add to the totals (or whose date is assumed,
// or whose rate is the CFDI's although it was paid later in another currency).
// `pending` holds entries issued by the end of `month` and not paid by then.
// Cancelled entries and foreign expenses are in no list.
export function monthClose(entries: Entry[], month: string): MonthClose {
  const close: MonthClose = {
    month,
    salesVAT: 0n,
    salesVATWithheld: 0n,
    purchaseVAT: 0n,
    purchaseVATWithheld: 0n,
    result: 0n,
    included: [],
    pending: [],
    missingRate: [],
    missingTaxes: [],
    noAcreditable: [],
    assumed: [],
    foreignPPD: [],
  }
  for (const e of entries) {
    if (isCancelled(e) || isForeign(e)) continue
    const paid = paidDate(e)
    const paidMonth = paid.date?.slice(0, 7)
    if (paidMonth !== month) {
      if (e.issued.slice(0, 7) <= month && (!paidMonth || paidMonth > month))
        close.pending.push(e)
      continue
    }
    close.included.push(e)
    if (paid.assumed) close.assumed.push(e)
    if (e.details.paymentMethod === 'PPD' && e.details.currency !== 'MXN')
      close.foreignPPD.push(e)
    const sale = e.direction === 'venta'
    if (!sale && e.details.noAcreditable) {
      close.noAcreditable.push(e)
      continue
    }
    const { vat, vatWithheld, cfdiType } = e.details
    const r = rate(e)
    if (!vat || !vatWithheld) close.missingTaxes.push(e)
    if (r === null) close.missingRate.push(e)
    if (!vat || !vatWithheld || r === null) continue
    const sign = cfdiType === 'E' ? -1n : 1n
    close[sale ? 'salesVAT' : 'purchaseVAT'] += sign * toMXN(vat, r)
    close[sale ? 'salesVATWithheld' : 'purchaseVATWithheld'] +=
      sign * toMXN(vatWithheld, r)
  }
  // Same formula as netVAT in model.ts.
  close.result =
    close.salesVAT -
    close.salesVATWithheld -
    close.purchaseVAT +
    close.purchaseVATWithheld
  return close
}

export type DeclaredReceipt = { month: string; vat: string; favor: string }

export function latestByMonth<T extends { month: string }>(
  receiptsNewestFirst: T[],
): Map<string, T> {
  const latest = new Map<string, T>()
  for (const r of receiptsNewestFirst)
    if (!latest.has(r.month)) latest.set(r.month, r)
  return latest
}

export function declaredCarry(r: DeclaredReceipt): bigint | null {
  if (r.favor) return units(r.favor)
  if (r.vat && units(r.vat) > 0n) return 0n
  return null
}

export type Opening = { mes: string; monto: string } | null

export type CarryStep = {
  month: string
  carriedIn: bigint
  provisional: boolean
  close: MonthClose
  payable: bigint
  favorOut: bigint
  computedFavorOut: bigint
  declared: bigint | null
  diff: boolean
}

export function nextMonth(month: string) {
  const year = Number(month.slice(0, 4))
  const m = Number(month.slice(5, 7))
  return m === 12
    ? `${String(year + 1).padStart(4, '0')}-01`
    : `${month.slice(0, 4)}-${String(m + 1).padStart(2, '0')}`
}

const max0 = (v: bigint) => (v > 0n ? v : 0n)
const abs = (v: bigint) => (v < 0n ? -v : v)

export function carryChain(
  entries: Entry[],
  receipts: Map<string, DeclaredReceipt>,
  opening: Opening,
  target: string,
): { steps: CarryStep[]; noOpening: boolean } {
  const valid = /^\d{4}-(0[1-9]|1[0-2])$/
  if (!valid.test(target) || (opening && !valid.test(opening.mes)))
    return { steps: [], noOpening: !opening }
  let month: string
  let carriedIn = 0n
  if (opening) {
    month = nextMonth(opening.mes)
    const receipt = receipts.get(opening.mes)
    carriedIn =
      (receipt ? declaredCarry(receipt) : null) ?? units(opening.monto)
  } else {
    month = target
    for (const e of entries) {
      if (isCancelled(e) || isForeign(e) || !/^\d{4}-\d{2}-\d{2}$/.test(e.issued))
        continue
      const issued = e.issued.slice(0, 7)
      if (valid.test(issued) && issued < month) month = issued
    }
  }
  let provisional = false
  const steps: CarryStep[] = []
  for (; month <= target && month.length === 7; month = nextMonth(month)) {
    const close = monthClose(entries, month)
    const payable = max0(close.result - carriedIn)
    const computedFavorOut = max0(carriedIn - close.result)
    const receipt = receipts.get(month)
    const declared = receipt ? declaredCarry(receipt) : null
    let diff = declared !== null && abs(declared - computedFavorOut) > ONE
    if (receipt?.vat && units(receipt.vat) > 0n)
      diff ||= abs(units(receipt.vat) - payable) > ONE
    const favorOut = declared ?? computedFavorOut
    steps.push({
      month,
      carriedIn,
      provisional,
      close,
      payable,
      favorOut,
      computedFavorOut,
      declared,
      diff,
    })
    carriedIn = favorOut
    provisional = declared === null
  }
  return { steps, noOpening: !opening }
}

// The amounts behind `step.diff`: the declared "saldo a favor" against the
// computed one or, failing that, the declared VAT against `payable`.
export function declaredDiff(
  step: CarryStep,
  receipt: DeclaredReceipt | undefined,
): { declared: bigint; computed: bigint } | null {
  if (!step.diff || !receipt) return null
  if (step.declared !== null && abs(step.declared - step.computedFavorOut) > ONE)
    return { declared: step.declared, computed: step.computedFavorOut }
  if (
    receipt.vat &&
    units(receipt.vat) > 0n &&
    abs(units(receipt.vat) - step.payable) > ONE
  )
    return { declared: units(receipt.vat), computed: step.payable }
  return null
}

// Undeclared months since the last declared one that make the "saldo a
// favor" carried into `month` provisional.
export function missingDeclarations(steps: CarryStep[], month: string): string[] {
  const index = steps.findIndex((s) => s.month === month)
  const missing: string[] = []
  for (let i = index - 1; i >= 0 && steps[i + 1].provisional; i--)
    missing.unshift(steps[i].month)
  return missing
}

// The months behind `missingDeclarations`, telling an absent receipt from one
// whose "saldo a favor" is still unknown (for example, VAT 0 and no favor).
// Months before `alta` (the RESICO registration date, YYYY-MM-DD) need no
// declaration and are left out.
export function declarationWarnings(
  steps: CarryStep[],
  receipts: Map<string, unknown>,
  month: string,
  alta = '',
): { month: string; receipt: boolean }[] {
  const from = alta.slice(0, 7)
  return missingDeclarations(steps, month)
    .filter((m) => m >= from)
    .map((m) => ({ month: m, receipt: receipts.has(m) }))
}

// Rounds to whole pesos for amounts to be typed in: up to .50 goes down,
// from .51 goes up. Symmetric for negatives.
export function roundPesos(v: bigint): bigint {
  const abs = v < 0n ? -v : v
  const rest = abs % ONE
  const pesos = abs - rest + (rest > ONE / 2n ? ONE : 0n)
  return v < 0n ? -pesos : pesos
}

// RESICO monthly ISR rate (millionths: 1% = 10000n) applied to the whole
// month's base, not by brackets.
// RESICO annual income cap: $3.5M until 2026, $5M from 2027 (DOF 13-11-2026).
export function resicoLimit(year: number): bigint {
  return year >= 2027 ? 5_000_000_000000n : 3_500_000_000000n
}

export function resicoRate(base: bigint, year: number): { rate: bigint; overLimit: boolean } {
  const tiers: [bigint, bigint][] = [
    [25_000_000000n, 10000n],
    [50_000_000000n, 11000n],
    [83_333_330000n, 15000n],
    [208_333_330000n, 20000n],
    [resicoLimit(year), 25000n],
  ]
  for (const [limit, rate] of tiers) if (base <= limit) return { rate, overLimit: false }
  return { rate: 25000n, overLimit: true }
}

export type IsrClose = {
  base: bigint
  rate: bigint
  overLimit: boolean
  computed: bigint
  withheld: bigint
  payable: bigint
  missingRate: Entry[]
  missingTaxes: Entry[]
}

const mxn = (v: bigint, r: bigint) => {
  const product = v * r
  const abs = product < 0n ? -product : product
  const rounded = (abs + ONE / 2n) / ONE
  return product < 0n ? -rounded : rounded
}

// An invoice's amount without VAT, total − VAT + VAT withheld + ISR withheld,
// in MXN; negative for credit notes. Null when a tax is still pending (empty)
// or the rate is missing. Applies to sales and purchases alike; callers skip
// cancelled invoices and foreign expenses.
export function saleBase(e: Entry): bigint | null {
  const { total, vat, vatWithheld, isr, cfdiType } = e.details
  const r = rate(e)
  if (!vat || !vatWithheld || !isr || r === null) return null
  const sign = cfdiType === 'E' ? -1n : 1n
  return sign * mxn(units(total || '0') - units(vat) + units(vatWithheld) + units(isr), r)
}

// Sales paid in `month`: base = `saleBase` of each. Credit notes subtract.
// Sales without a rate go to `missingRate`; sales with VAT, VAT withheld or
// ISR still pending (empty) go to `missingTaxes`. Neither adds to the base.
// Cancelled sales and foreign expenses are ignored.
export function isrClose(entries: Entry[], month: string): IsrClose {
  let base = 0n
  let withheld = 0n
  const missingRate: Entry[] = []
  const missingTaxes: Entry[] = []
  for (const e of entries) {
    if (e.direction !== 'venta' || isCancelled(e) || isForeign(e)) continue
    if (paidDate(e).date?.slice(0, 7) !== month) continue
    const { vat, vatWithheld, isr, cfdiType } = e.details
    const r = rate(e)
    if (!vat || !vatWithheld || !isr) missingTaxes.push(e)
    if (r === null) missingRate.push(e)
    const amount = saleBase(e)
    // `amount` is null exactly when a tax or the rate is missing; the extra
    // checks only narrow the types for the withheld ISR below.
    if (amount === null || r === null || !isr) continue
    base += amount
    withheld += (cfdiType === 'E' ? -1n : 1n) * mxn(units(isr), r)
  }
  const { rate: tasa, overLimit } = resicoRate(base, Number(month.slice(0, 4)))
  const product = base * tasa
  const abs = product < 0n ? -product : product
  const rounded = (abs + ONE / 2n) / ONE
  const computed = product < 0n ? -rounded : rounded
  const payable = computed - withheld
  return {
    base,
    rate: tasa,
    overLimit,
    computed,
    withheld,
    payable: payable > 0n ? payable : 0n,
    missingRate,
    missingTaxes,
  }
}

export type DeclaredPayment = {
  vat: bigint | null
  isr: bigint | null
  isrDerived: boolean
  total: bigint | null
}

// What the SAT receipt says was paid. An empty VAT is pending (null), not 0.
// A missing ISR is derived as amount − vat only when both are present and
// amount ≥ vat.
export function declaredPayment(r: {
  vat: string
  isr: string
  amount: string
}): DeclaredPayment {
  const vat = r.vat ? units(r.vat) : null
  const total = r.amount ? units(r.amount) : null
  if (r.isr) return { vat, isr: units(r.isr), isrDerived: false, total }
  if (vat !== null && total !== null && total >= vat)
    return { vat, isr: total - vat, isrDerived: true, total }
  return { vat, isr: null, isrDerived: false, total }
}
