// The next SAT payment as shown by Inicio's payment card and by Finanzas:
// the amount of `saldoSummary` for `dueMonth(today)` and why it is missing.
import { useCierre } from './Cierre'
import { antesDeAlta, daysLeft, defaultDue, dueMonth, pagoMotivo } from './inicio'
import { today } from './model'
import { saldoSummary } from './saldo'
import type { Settings } from './settings'

export function useProximoPago(settings: Settings) {
  const hoy = today()
  const month = dueMonth(hoy)
  const { state, step, noOpening, receipts, isr } = useCierre(month, settings)
  const receipt = receipts.get(month)
  const summary = saldoSummary({
    month,
    step,
    isr,
    receipt,
    resico: settings.regimen === '626',
    noOpening,
    receipts,
  })
  return {
    month,
    state,
    receipt,
    summary,
    beforeAlta: antesDeAlta(month, settings.fechaAlta),
    // The current month's figures can still change.
    ongoing: month === hoy.slice(0, 7),
    left: daysLeft(hoy, receipt?.dueDate || defaultDue(month)),
    reason: pagoMotivo({
      month,
      fechaAlta: settings.fechaAlta,
      state,
      empty: summary.empty,
    }),
  }
}
