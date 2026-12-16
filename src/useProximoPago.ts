// The next SAT payment as shown by Inicio's payment card and by Finanzas:
// the `pagoDelMes` summary (via `useCierre`) for `dueMonth(today)` and why it is missing.
import { useCierre } from './Cierre'
import { antesDeAlta, daysLeft, defaultDue, dueMonth, pagoMotivo } from './inicio'
import { today } from './model'
import type { Settings } from './settings'

export function useProximoPago(settings: Settings) {
  const hoy = today()
  const month = dueMonth(hoy)
  const { state, error, receipts, summary } = useCierre(month, settings)
  const receipt = receipts.get(month)
  return {
    month,
    state,
    error,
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
