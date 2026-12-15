// Real free cash flow and profit by business line, on a cash basis: each
// invoice counts in the month of `paidDate`. Pure: amounts are bigint
// millionths of MXN, like `cierre.ts`.
import type { Receipt } from './api.ts'
import { paidDate, rate, saleBase, toMXN } from './cierre.ts'
import type { Entry } from './model.ts'
import { isCancelled, isForeign, lineaLabel, units } from './model.ts'

export type Flujo = {
  cobrado: bigint
  proveedores: bigint
  extranjeros: bigint
  sat: bigint
  libre: bigint
  // Invoices paid in the period left out because they have no exchange rate.
  excluded: number
}

export type Linea = {
  linea: string
  ingresos: bigint
  gastos: bigint
  utilidad: bigint
}

// A SAT payment is money out only when the bank date and folio are recorded.
export const satPagado = (r: Receipt): boolean =>
  r.paid && !!r.paidOn && !!r.folio

// Flow of the months `from`..`to` (YYYY-MM, inclusive). Sales, domestic
// purchases and foreign expenses use `total` (with VAT): it is the money that
// moved. Credit notes subtract. Every paid acuse counts, complementary ones
// included, in the month of its bank payment.
function flujoEntre(
  rows: Entry[],
  receipts: Receipt[],
  from: string,
  to: string,
): Flujo {
  const f: Flujo = {
    cobrado: 0n,
    proveedores: 0n,
    extranjeros: 0n,
    sat: 0n,
    libre: 0n,
    excluded: 0,
  }
  for (const e of rows) {
    if (isCancelled(e)) continue
    const month = paidDate(e).date?.slice(0, 7)
    if (!month || month < from || month > to) continue
    const r = rate(e)
    if (r === null) {
      f.excluded++
      continue
    }
    const sign = e.details.cfdiType === 'E' ? -1n : 1n
    const amount = sign * toMXN(e.details.total || '0', r)
    if (e.direction === 'venta') f.cobrado += amount
    else if (isForeign(e)) f.extranjeros += amount
    else f.proveedores += amount
  }
  for (const r of receipts) {
    if (!satPagado(r)) continue
    const month = r.paidOn.slice(0, 7)
    if (month < from || month > to) continue
    f.sat += units(r.amount || '0')
  }
  f.libre = f.cobrado - f.proveedores - f.extranjeros - f.sat
  return f
}

export function flujoLibre(
  rows: Entry[],
  receipts: Receipt[],
  month: string,
): Flujo {
  return flujoEntre(rows, receipts, month, month)
}

// From January of `month`'s year through `month`.
export function flujoAcumulado(
  rows: Entry[],
  receipts: Receipt[],
  month: string,
): Flujo {
  return flujoEntre(rows, receipts, month.slice(0, 4) + '-01', month)
}

export function flujoSerie(
  rows: Entry[],
  receipts: Receipt[],
  months: string[],
): { month: string; libre: bigint }[] {
  return months.map((month) => ({
    month,
    libre: flujoLibre(rows, receipts, month).libre,
  }))
}

// Profit of each business line in `month`, without VAT: sales and domestic
// purchases use `saleBase` (credit notes subtract), foreign expenses their
// total in MXN. Invoices without an exchange rate count in `excluded`; those
// with taxes still pending in `pending`; neither adds. The SAT payment is not
// split among lines. A line deleted from Configuración is grouped by the text
// stored in the invoice. Sorted by profit (highest first), then by name.
export function porLinea(
  rows: Entry[],
  month: string,
): { lineas: Linea[]; excluded: number; pending: number } {
  const byLinea = new Map<string, Linea>()
  let excluded = 0
  let pending = 0
  for (const e of rows) {
    if (isCancelled(e)) continue
    if (paidDate(e).date?.slice(0, 7) !== month) continue
    const r = rate(e)
    if (r === null) {
      excluded++
      continue
    }
    const amount = isForeign(e)
      ? (e.details.cfdiType === 'E' ? -1n : 1n) *
        toMXN(e.details.total || '0', r)
      : saleBase(e)
    if (amount === null) {
      pending++
      continue
    }
    const name = lineaLabel(e)
    let l = byLinea.get(name)
    if (!l) {
      l = { linea: name, ingresos: 0n, gastos: 0n, utilidad: 0n }
      byLinea.set(name, l)
    }
    if (e.direction === 'venta') l.ingresos += amount
    else l.gastos += amount
    l.utilidad = l.ingresos - l.gastos
  }
  const lineas = [...byLinea.values()].sort((a, b) =>
    a.utilidad === b.utilidad
      ? a.linea.localeCompare(b.linea, 'es')
      : a.utilidad > b.utilidad
        ? -1
        : 1,
  )
  return { lineas, excluded, pending }
}

// The history loaded for the flow, with `month`'s invoices taken from the
// ledger instead, so an edit or a deletion there shows right away.
export function conLibro(rows: Entry[], month: string, libro: Entry[]): Entry[] {
  return [...rows.filter((e) => e.issued.slice(0, 7) !== month), ...libro]
}

// For display only: millionths rounded to the cent, halves away from zero
// (amounts converted with an exchange rate carry more decimals).
export function aCentavos(v: bigint): bigint {
  const abs = v < 0n ? -v : v
  const cents = ((abs + 5000n) / 10000n) * 10000n
  return v < 0n ? -cents : cents
}

// The chip of the month: "Sin movimientos" when nothing was collected nor
// paid (to suppliers, abroad or to the SAT) and no invoice was left out for
// lacking an exchange rate; otherwise by the sign in cents.
export function flujoTono(f: Flujo): 'positivo' | 'negativo' | 'sin' {
  if (
    f.cobrado === 0n &&
    f.proveedores === 0n &&
    f.extranjeros === 0n &&
    f.sat === 0n &&
    f.excluded === 0
  )
    return 'sin'
  return aCentavos(f.libre) < 0n ? 'negativo' : 'positivo'
}
