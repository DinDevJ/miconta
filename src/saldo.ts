// What to pay the SAT for a month, as shown by SaldoCard (Libro mensual) and
// the payment card of Inicio. Pure: amounts are bigint millionths.
import type { Receipt } from './api.ts'
import type { CarryStep, DeclaredPayment, IsrClose } from './cierre.ts'
import {
  carryChain,
  declaredCarry,
  declaredPayment,
  isrClose,
  latestByMonth,
  nextMonth,
  roundPesos,
} from './cierre.ts'
import type { Entry } from './model.ts'
import { money, monthLabel } from './model.ts'
import type { Settings } from './settings.ts'

export function previousMonth(month: string) {
  const year = Number(month.slice(0, 4))
  const m = Number(month.slice(5, 7))
  return m === 1
    ? String(year - 1).padStart(4, '0') + '-12'
    : month.slice(0, 5) + String(m - 1).padStart(2, '0')
}

// What to type in the SAT for the month: the receipt's declared values when
// the month has one (frozen), otherwise the computed amounts in whole pesos.
// `vat` is null when the receipt's VAT is pending (empty); `isr` when it is
// unknown (régimen other than 626, or not declared); `total` when the
// receipt has no amount.
export type SatPayment = {
  vat: bigint | null
  isr: bigint | null
  total: bigint | null
  declared: DeclaredPayment | null
}

export function satPayment(
  step: CarryStep | null,
  isr: IsrClose | null,
  receipt: Receipt | undefined,
  resico: boolean,
): SatPayment | null {
  if (receipt) {
    const declared = declaredPayment(receipt)
    return {
      vat: declared.vat,
      isr: declared.isr,
      total: declared.total,
      declared,
    }
  }
  if (!step) return null
  const vat = roundPesos(step.payable)
  const isrPayable = resico && isr ? roundPesos(isr.payable) : null
  return { vat, isr: isrPayable, total: vat + (isrPayable ?? 0n), declared: null }
}

// Ask for the opening "saldo a favor" only while the carried saldo depends on
// it: no step yet, a provisional saldo, or no receipt for the previous month.
export function asksOpening(
  noOpening: boolean,
  step: CarryStep | null,
  receipts: Map<string, Receipt>,
  month: string,
) {
  return (
    noOpening &&
    (!step || step.provisional || !receipts.has(previousMonth(month)))
  )
}

// Invoices left out of the computed totals for lack of a rate or of taxes,
// from the VAT close and, with RESICO, from the ISR close (once each).
export function blockingLists(
  step: CarryStep | null,
  isr: IsrClose | null,
  resico: boolean,
) {
  const merge = (a: Entry[], b: Entry[]) => {
    const out = [...a]
    for (const e of b) if (!out.some((m) => m.id === e.id)) out.push(e)
    return out
  }
  const isrLists = resico && isr ? isr : { missingRate: [], missingTaxes: [] }
  return {
    missingRate: merge(step?.close.missingRate ?? [], isrLists.missingRate),
    missingTaxes: merge(step?.close.missingTaxes ?? [], isrLists.missingTaxes),
  }
}

export const RESICO_MISSING =
  'Configura tu régimen RESICO (626) para calcular el ISR'

// Why Finanzas cannot compare the money set aside for taxes with the next SAT
// payment (null: it can). `reason` is Inicio's (before alta, loading, error);
// without an acuse the total only includes ISR with RESICO (626), so another
// régimen, or an ISR not computed yet, gives no comparison.
export function comparacionMotivo(
  summary: SaldoSummary,
  resico: boolean,
  reason: string | null,
): string | null {
  if (reason) return reason
  if (summary.total === null)
    return summary.parts.join(' · ') || 'No hay datos para este mes.'
  if (!summary.declared && (!resico || summary.isr === null))
    return RESICO_MISSING
  return null
}

// The "provisional" tag: the month is still running or its saldo a favor is
// provisional (same criteria as Inicio's payment card).
export const esProvisional = (summary: SaldoSummary, ongoing: boolean) =>
  ongoing || summary.parts.includes('provisional')

export const moneyOr = (v: bigint | null, empty: string) =>
  v === null ? empty : money(v, 'MXN')

export type SaldoSummary = {
  total: bigint | null
  vat: bigint | null
  isr: bigint | null
  declared: boolean
  paid: boolean
  paidOn: string
  /** Acuse marcado como pagado pero sin fecha o folio del pago. */
  paidIncomplete: boolean
  parts: string[]
  // The text shown when there is neither a close nor a receipt.
  empty: string | null
}

export function saldoSummary(input: {
  month: string
  step: CarryStep | null
  isr: IsrClose | null
  receipt: Receipt | undefined
  resico: boolean
  noOpening: boolean
  receipts: Map<string, Receipt>
}): SaldoSummary {
  const { month, step, isr, receipt, resico, noOpening, receipts } = input
  const name = (m: string) => monthLabel(m).split(' de ')[0]
  const pay = satPayment(step, isr, receipt, resico)
  // In a declared month only the receipt's "saldo a favor" is shown, never
  // the computed one.
  const declaredFavor = receipt ? declaredCarry(receipt) : null
  const favor = pay?.declared
    ? declaredFavor !== null && !(pay.vat !== null && pay.vat > 0n)
      ? declaredFavor
      : 0n
    : step && step.payable === 0n
      ? step.computedFavorOut
      : 0n
  const parts: string[] = []
  if (pay) {
    parts.push(
      favor > 0n
        ? 'IVA a favor para ' + name(nextMonth(month)) + ' ' + money(favor, 'MXN')
        : pay.vat === null
          ? 'IVA pendiente'
          : 'IVA ' + money(pay.vat, 'MXN'),
    )
    if (pay.declared)
      parts.push(
        'ISR ' +
          moneyOr(pay.isr, '—') +
          (pay.declared.isrDerived ? ' (derivado del total)' : ''),
      )
    else if (resico) parts.push('ISR ' + money(pay.isr ?? 0n, 'MXN'))
    else parts.push('ISR sin calcular')
    if (pay.declared) parts.push('declarado')
    if (pay.declared && pay.vat === 0n && declaredFavor === null)
      parts.push('completa el saldo a favor del acuse')
  }
  if (step && step.carriedIn > 0n)
    parts.push(
      'saldo a favor de ' +
        name(previousMonth(month)) +
        ' ' +
        money(step.carriedIn, 'MXN'),
    )
  if (step?.provisional && !pay?.declared) parts.push('provisional')
  if (pay && !pay.declared) {
    const blocking = blockingLists(step, isr, resico)
    if (blocking.missingRate.length > 0 || blocking.missingTaxes.length > 0)
      parts.push('faltan datos')
  }
  if (step && asksOpening(noOpening, step, receipts, month))
    parts.push('Captura tu saldo a favor inicial')
  // Regla del proyecto: pagada solo con paid + paidOn + folio.
  const paid =
    receipt?.paid === true && !!receipt.paidOn && !!receipt.folio
  const paidIncomplete = receipt?.paid === true && !paid
  return {
    total: pay ? pay.total : null,
    vat: pay ? pay.vat : null,
    isr: pay ? pay.isr : null,
    declared: !!pay?.declared,
    paid,
    paidOn: paid ? receipt.paidOn : '',
    paidIncomplete,
    parts,
    empty:
      !step && !pay
        ? noOpening
          ? 'Captura tu saldo a favor inicial'
          : 'No hay datos para este mes.'
        : null,
  }
}

// Lo que se paga al SAT por `month`, sin pantalla: la misma cuenta que hacen
// `useCierre` y `useProximoPago` (facturas hasta el mes, acuses desde el mes
// del saldo inicial y solo el último de cada mes).
export function pagoDelMes(
  entries: Entry[],
  receipts: Receipt[],
  settings: Settings,
  month: string,
): SaldoSummary {
  const opening = settings.saldoInicial
  const desde = opening?.mes ?? '0000-01'
  const rows = entries.filter((e) => e.issued.slice(0, 7) <= month)
  const latest = latestByMonth(
    receipts.filter((r) => r.month >= desde && r.month <= month),
  )
  const chain = carryChain(rows, latest, opening, month)
  return saldoSummary({
    month,
    step: chain.steps.find((s) => s.month === month) ?? null,
    isr: isrClose(rows, month),
    receipt: latest.get(month),
    resico: settings.regimen === '626',
    noOpening: !opening,
    receipts: latest,
  })
}
