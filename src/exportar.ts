// Rows for the annual Excel book and the plan of the annual ZIP backup. Pure:
// the downloads themselves (SheetJS, jszip, Appwrite) live in descargas.ts.
import type { Receipt } from './api'
import type { AnnualMonth, AnnualSummary } from './anual.ts'
import type { Entry } from './model.ts'
import { isCancelled, isForeign, partyName, units } from './model.ts'
import { paidDate, rate, roundPesos, toMXN } from './cierre.ts'
import { balanceKind, personKind } from './anual.ts'

type Cell = string | number
const ONE = 1000000n

const MESES = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
]

// Millionths to pesos with 2 decimals (cents rounded half away from zero).
function pesos(v: bigint): number {
  const abs = v < 0n ? -v : v
  const cents = (abs + 5000n) / 10000n
  return Number(v < 0n ? -cents : cents) / 100
}
const optional = (v: bigint | null): Cell => (v === null ? '' : pesos(v))

export const monthFolder = (month: string) => {
  const m = month.slice(5, 7)
  return `${m}_${MESES[Number(m) - 1]}`
}

export function resumenRows(
  months: AnnualMonth[],
  summary: AnnualSummary,
): Cell[][] {
  // A month shows the ISR declared in its receipt (its status says whether it
  // was paid); the Total only adds what was paid, like the simulator.
  const row = (
    m: AnnualMonth,
    name: string,
    status: string,
    isr: Cell = optional(m.isrDeclared),
  ): Cell[] => {
    const notes = [
      m.provisional && m.month !== 'Total' ? 'IVA provisional' : '',
      m.manyReceipts && m.month !== 'Total' ? 'Más de un acuse: revisa' : '',
      m.month === 'Total' ? 'ISR del acuse: solo meses pagados' : '',
    ].filter(Boolean)
    return [
      name,
      status,
      pesos(m.incomePF),
      pesos(m.incomePM),
      pesos(m.income),
      isr,
      pesos(m.withheld),
      optional(m.vatDeclared),
      optional(m.vatFavor),
      pesos(m.purchases),
      notes.join('; '),
    ]
  }
  const kind = balanceKind(summary.balance)
  const simulation: Cell[][] = [
    ['Simulación del ISR anual (art. 113-F)'],
    ['Ingresos', pesos(roundPesos(summary.income))],
    ['Tasa', (Number(summary.rate) / 10000).toFixed(2) + ' %'],
    ['ISR causado', pesos(summary.caused)],
    ['ISR retenido', pesos(roundPesos(summary.withheld))],
    ['ISR pagado', pesos(summary.paid)],
    [
      'Saldo',
      kind === 'sin saldo'
        ? 0
        : pesos(summary.balance < 0n ? -summary.balance : summary.balance),
      kind,
    ],
  ]
  if (summary.overLimit) simulation.push(['Superas el límite de RESICO'])
  return [
    [
      'Mes',
      'Estatus',
      'Ingresos PF sin IVA',
      'Ingresos PM sin IVA',
      'Total ingresos',
      'ISR del acuse',
      'ISR retenido',
      'IVA declarado',
      'Saldo a favor IVA',
      'Compras del mes',
      'Notas',
    ],
    ...months.map((m) => row(m, MESES[Number(m.month.slice(5, 7)) - 1], m.status)),
    row(summary.totals, 'Total', '', pesos(summary.totals.isrPaid)),
    [],
    ...simulation,
  ]
}

// Columns shared by both detail sheets: dates, currency, amounts. Credit
// notes are negative; a pending (empty) tax leaves its cell and the subtotal
// empty, and a missing exchange rate leaves the MXN total empty. A cancelled
// invoice or a foreign expense counts in no month and its amounts are 0.
function amounts(e: Entry) {
  const d = e.details
  const r = rate(e)
  const paid = paidDate(e).date
  if (isCancelled(e) || isForeign(e))
    return {
      paid: paid ?? '',
      counts: '',
      currency: d.currency,
      rate: d.currency === 'MXN' ? 1 : r === null ? '' : Number(r) / Number(ONE),
      subtotal: 0,
      vat: 0,
      isr: 0,
      total: 0,
      totalMXN: 0,
    }
  const sign = d.cfdiType === 'E' ? -1n : 1n
  const signed = (v: string | undefined): Cell =>
    v ? pesos(sign * units(v)) : ''
  return {
    paid: paid ?? '',
    counts: paid?.slice(0, 7) ?? '',
    currency: d.currency,
    rate: d.currency === 'MXN' ? 1 : r === null ? '' : Number(r) / Number(ONE),
    subtotal:
      d.vat && d.vatWithheld && d.isr
        ? pesos(
            sign *
              (units(d.total || '0') -
                units(d.vat) +
                units(d.vatWithheld) +
                units(d.isr)),
          )
        : '',
    vat: signed(d.vat),
    isr: signed(d.isr),
    total: signed(d.total || '0'),
    totalMXN: r === null ? '' : pesos(sign * toMXN(d.total || '0', r)),
  }
}

const issuedIn = (entries: Entry[], year: string, direction: Entry['direction']) =>
  entries
    .filter((e) => e.direction === direction && e.issued.slice(0, 4) === year)
    .sort((a, b) => a.issued.localeCompare(b.issued))

export function ingresosRows(entries: Entry[], year: string): Cell[][] {
  return [
    [
      'Fecha emisión',
      'Fecha cobro',
      'Mes que cuenta',
      'UUID',
      'RFC',
      'Cliente',
      'Tipo persona',
      'Moneda',
      'Tipo cambio',
      'Subtotal',
      'IVA',
      'ISR retenido',
      'Total',
      'Total MXN',
      'Estatus',
    ],
    ...issuedIn(entries, year, 'venta').map((e) => {
      const a = amounts(e)
      const rfc = e.details.receiver.rfc
      return [
        e.issued,
        a.paid,
        a.counts,
        e.details.uuid,
        rfc,
        partyName(e),
        personKind(rfc),
        a.currency,
        a.rate,
        a.subtotal,
        a.vat,
        a.isr,
        a.total,
        a.totalMXN,
        isCancelled(e) ? 'Cancelada' : a.paid ? 'Cobrada' : 'Por cobrar',
      ]
    }),
  ]
}

export function gastosRows(entries: Entry[], year: string): Cell[][] {
  return [
    [
      'Fecha emisión',
      'Fecha pago',
      'Mes que cuenta',
      'UUID',
      'RFC emisor',
      'Emisor',
      'Plataforma',
      'Categoría',
      'Forma de pago',
      'Moneda',
      'Tipo cambio',
      'Subtotal',
      'IVA',
      'IVA acreditable',
      'Total',
      'Total MXN',
      'Acreditable',
      'Estatus',
    ],
    ...issuedIn(entries, year, 'compra').map((e) => {
      const a = amounts(e)
      return [
        e.issued,
        a.paid,
        a.counts,
        e.details.uuid,
        e.details.issuer.rfc,
        e.details.issuer.name,
        e.details.platform,
        e.details.category,
        e.details.formaPago ?? '',
        a.currency,
        a.rate,
        a.subtotal,
        a.vat,
        e.details.noAcreditable ? 0 : a.vat,
        a.total,
        a.totalMXN,
        e.details.noAcreditable ? 'No' : 'Sí',
        isCancelled(e)
          ? 'Cancelada'
          : isForeign(e)
            ? 'Extranjero'
            : a.paid
              ? 'Pagada'
              : 'Por pagar',
      ]
    }),
  ]
}

export type ZipItem = { path: string; fileId?: string; text?: string }

// Characters that are not valid in file names on common systems.
const safe = (name: string) => name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim()

// Invoices issued in `year`, by issue month (foreign expenses in their own
// folder, apart from the received invoices); the year's receipts with a
// pagos.txt per month. A repeated path (case-insensitive) gets _2, _3… before
// its extension.
export function zipPlan(
  entries: Entry[],
  receipts: Receipt[],
  year: string,
): ZipItem[] {
  const items: ZipItem[] = []
  const used = new Set<string>()
  const add = (folder: string, name: string, item: Omit<ZipItem, 'path'>) => {
    const dot = name.lastIndexOf('.')
    const [stem, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, '']
    let path = `${folder}/${name}`
    for (let n = 2; used.has(path.toLowerCase()); n++)
      path = `${folder}/${stem}_${n}${ext}`
    used.add(path.toLowerCase())
    items.push({ path, ...item })
    return path.slice(folder.length + 1)
  }
  const sorted = [...entries]
    .filter((e) => e.issued.slice(0, 4) === year)
    .sort((a, b) => a.issued.localeCompare(b.issued))
  for (const e of sorted) {
    const sale = e.direction === 'venta'
    const folder =
      monthFolder(e.issued) +
      (sale
        ? '/01_Emitidas_XML_PDF'
        : isForeign(e)
          ? '/03_Gastos_extranjero'
          : '/02_Recibidas_XML_PDF')
    const rfc = (sale ? e.details.receiver : e.details.issuer).rfc || 'SIN_RFC'
    const id = (e.details.uuid || e.id).slice(0, 8)
    for (const f of e.details.attachments)
      add(folder, safe(`${e.issued}_${rfc}_${id}.${f.type.toLowerCase()}`), {
        fileId: f.id,
      })
  }
  const byMonth = new Map<string, Receipt[]>()
  for (const r of receipts) {
    if (r.month.slice(0, 4) !== year) continue
    byMonth.set(r.month, [...(byMonth.get(r.month) ?? []), r])
  }
  for (const month of [...byMonth.keys()].sort()) {
    const folder = monthFolder(month) + '/03_Acuses_y_Pagos_SAT'
    const lines: string[] = []
    for (const r of byMonth.get(month)!) {
      const name = r.fileId
        ? add(folder, safe(r.filename) || 'acuse.pdf', { fileId: r.fileId })
        : '(sin archivo)'
      lines.push(
        [
          `Archivo: ${name}`,
          `Pagado: ${r.paid ? 'Sí' : 'No'}`,
          `Fecha de pago: ${r.paidOn || 'sin capturar'}`,
          `Folio: ${r.folio || 'sin capturar'}`,
        ].join(' | '),
      )
    }
    add(folder, 'pagos.txt', { text: lines.join('\n') + '\n' })
  }
  // Group by month folder; within a month, keep the order above.
  return items
    .map((item, i) => ({ item, i }))
    .sort((a, b) => a.item.path.slice(0, 2).localeCompare(b.item.path.slice(0, 2)) || a.i - b.i)
    .map(({ item }) => item)
}
