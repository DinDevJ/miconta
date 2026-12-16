// RESICO annual book: the 12 months of a year and the annual ISR estimate
// (art. 113-F LISR). Amounts are bigint millionths.
import type { Entry } from './model.ts'
import { isCancelled, isForeign, units } from './model.ts'
import {
  declaredPayment,
  isrClose,
  latestByMonth,
  paidDate,
  resicoLimit,
  roundPesos,
  saleBase,
} from './cierre.ts'

export type MonthStatus =
  | 'Antes del alta'
  | 'Pendiente'
  | 'Presentada sin pago'
  | 'Pagada'

// A legal person's RFC has 12 characters; an individual's, 13 (including the
// generic XAXX010101000 and XEXX010101000).
export function personKind(rfc: string): 'PF' | 'PM' {
  return rfc.trim().length === 12 ? 'PM' : 'PF'
}

// Whole-pesos text of the RESICO cap for the year, e.g. "$5,000,000".
export function limiteTexto(year: number): string {
  return '$' + (resicoLimit(year) / 1_000_000n).toLocaleString('en-US')
}

// Annual RESICO rate (millionths: 1% = 10000n) applied to the whole year's
// income, not by brackets.
export function annualRate(base: bigint, year: number): { rate: bigint; overLimit: boolean } {
  const tiers: [bigint, bigint][] = [
    [300_000_000000n, 10000n],
    [600_000_000000n, 11000n],
    [1_000_000_000000n, 15000n],
    [2_500_000_000000n, 20000n],
    [resicoLimit(year), 25000n],
  ]
  for (const [limit, rate] of tiers) if (base <= limit) return { rate, overLimit: false }
  return { rate: 25000n, overLimit: true }
}

// The annual balance as the user captures it: in whole pesos, so less than
// half a peso is no balance at all.
export function balanceKind(balance: bigint): 'a cargo' | 'a favor' | 'sin saldo' {
  const rounded = roundPesos(balance)
  return rounded === 0n ? 'sin saldo' : rounded > 0n ? 'a cargo' : 'a favor'
}

export type AnnualReceipt = {
  month: string
  vat: string
  favor: string
  isr: string
  amount: string
  paid: boolean
  paidOn: string
  folio: string
}

export type AnnualMonth = {
  month: string
  status: MonthStatus
  incomePF: bigint
  incomePM: bigint
  income: bigint
  isrDeclared: bigint | null
  isrPaid: bigint
  withheld: bigint
  vatDeclared: bigint | null
  vatFavor: bigint | null
  provisional: boolean
  purchases: bigint
  manyReceipts: boolean
  missing: number
}

function status(month: string, alta: string, receipt: AnnualReceipt | undefined): MonthStatus {
  if (alta && month < alta.slice(0, 7)) return 'Antes del alta'
  if (!receipt) return 'Pendiente'
  if (!receipt.paid || !receipt.paidOn || !receipt.folio) return 'Presentada sin pago'
  return 'Pagada'
}

// `carry` holds the computed VAT and "saldo a favor" (from `carryChain`) for
// months without a receipt; those values are provisional.
export function annualMonths(
  entries: Entry[],
  receiptsNewestFirst: AnnualReceipt[],
  year: string,
  alta: string,
  carry: Map<string, { vat: bigint; favor: bigint }>,
): AnnualMonth[] {
  const latest = latestByMonth(receiptsNewestFirst)
  const counts = new Map<string, number>()
  for (const r of receiptsNewestFirst) counts.set(r.month, (counts.get(r.month) ?? 0) + 1)
  const months: AnnualMonth[] = []
  for (let i = 1; i <= 12; i++) {
    const month = `${year}-${String(i).padStart(2, '0')}`
    const close = isrClose(entries, month)
    let incomePF = 0n
    let incomePM = 0n
    let purchases = 0n
    for (const e of entries) {
      if (isCancelled(e) || isForeign(e) || paidDate(e).date?.slice(0, 7) !== month)
        continue
      const base = saleBase(e)
      if (base === null) continue
      if (e.direction === 'compra') purchases += base
      else if (personKind(e.details.receiver.rfc) === 'PM') incomePM += base
      else incomePF += base
    }
    const receipt = latest.get(month)
    const state = status(month, alta, receipt)
    const declared = receipt ? declaredPayment(receipt) : null
    const computed = carry.get(month)
    months.push({
      month,
      status: state,
      incomePF,
      incomePM,
      income: close.base,
      isrDeclared: declared?.isr ?? null,
      isrPaid: state === 'Pagada' ? (declared?.isr ?? 0n) : 0n,
      withheld: close.withheld,
      vatDeclared: declared ? declared.vat : (computed?.vat ?? null),
      vatFavor: receipt
        ? receipt.favor
          ? units(receipt.favor)
          : null
        : (computed?.favor ?? null),
      provisional: !receipt,
      purchases,
      manyReceipts: (counts.get(month) ?? 0) > 1,
      missing: close.missingRate.length + close.missingTaxes.length,
    })
  }
  return months
}

export type AnnualSummary = {
  income: bigint
  rate: bigint
  overLimit: boolean
  caused: bigint
  withheld: bigint
  paid: bigint
  balance: bigint
  // The "Total" row: months since the RESICO registration only. Its
  // `vatFavor` is the last month's; its `status` is a placeholder. Its "ISR
  // pagado" is `isrPaid` (paid months only), never `isrDeclared`.
  totals: AnnualMonth
  pending: string[]
  preAltaIncome: boolean
}

const addNullable = (a: bigint | null, b: bigint | null) =>
  a === null ? b : b === null ? a : a + b

// `today` is YYYY-MM (a full date is cut to its month). `pending` lists the
// concluded months since the registration that still lack a paid receipt.
// `totals.status` is a placeholder: the Total row has no status of its own.
export function annualSummary(months: AnnualMonth[], today: string): AnnualSummary {
  const current = today.slice(0, 7)
  const totals: AnnualMonth = {
    month: 'Total',
    status: 'Pagada',
    incomePF: 0n,
    incomePM: 0n,
    income: 0n,
    isrDeclared: null,
    isrPaid: 0n,
    withheld: 0n,
    vatDeclared: null,
    vatFavor: null,
    provisional: false,
    purchases: 0n,
    manyReceipts: false,
    missing: 0,
  }
  const pending: string[] = []
  let preAltaIncome = false
  for (const m of months) {
    if (m.status === 'Antes del alta') {
      if (m.income !== 0n || m.incomePF !== 0n || m.incomePM !== 0n) preAltaIncome = true
      continue
    }
    totals.incomePF += m.incomePF
    totals.incomePM += m.incomePM
    totals.income += m.income
    totals.isrDeclared = addNullable(totals.isrDeclared, m.isrDeclared)
    totals.isrPaid += m.isrPaid
    totals.withheld += m.withheld
    totals.vatDeclared = addNullable(totals.vatDeclared, m.vatDeclared)
    // A carried balance: the Total shows the last month's, not a sum.
    if (m.vatFavor !== null) totals.vatFavor = m.vatFavor
    totals.provisional ||= m.provisional
    totals.purchases += m.purchases
    totals.manyReceipts ||= m.manyReceipts
    totals.missing += m.missing
    if (m.status !== 'Pagada' && m.month < current) pending.push(m.month)
  }
  const { rate, overLimit } = annualRate(totals.income, Number((months[0]?.month ?? current).slice(0, 4)))
  const caused = roundPesos((totals.income * rate) / 1_000_000n)
  return {
    income: totals.income,
    rate,
    overLimit,
    caused,
    withheld: totals.withheld,
    paid: totals.isrPaid,
    balance: caused - roundPesos(totals.withheld) - totals.isrPaid,
    totals,
    pending,
    preAltaIncome,
  }
}
