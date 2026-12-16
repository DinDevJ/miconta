export type Direction = 'compra' | 'venta'
export type Payment = 'abierta' | 'cobrada' | 'na'
export type Party = { name: string; rfc: string }
export type Line = { description: string; code: string; quantity: string }
export type Fiscal = {
  vat?: string
  vatWithheld?: string
  isr?: string
  uuid: string
  issued: string
  total: string
  currency: string
  // 'P' (complemento de pago) is read from the XML but never stored as a row.
  cfdiType: 'I' | 'E' | 'P'
  issuer: Party
  receiver: Party
  lines: Line[]
  paymentMethod?: 'PUE' | 'PPD' | ''
  exchangeRate?: string
  // CFDI "FormaPago" key, e.g. "01" (efectivo).
  formaPago?: string
  // Only on 'P': each payment date with the invoices it pays (UUIDs in
  // uppercase); `partial` documents are not marked as paid.
  payments?: { date: string; docs: { uuid: string; partial: boolean }[] }[]
}
export type Attachment = { id: string; name: string; type: 'XML' | 'PDF' }
export type Details = Fiscal & {
  platform: string
  category: string
  general: boolean
  attachments: Attachment[]
  fuente?: { origen: string; gmailMessageId: string; recibido: string }
  paidOn?: string
  noAcreditable?: boolean
  // A cancelled invoice is kept but left out of every calculation.
  cancelada?: { fecha: string }
  // A purchase paid abroad without a Mexican CFDI: real money spent, but out
  // of every tax figure. Set only when captured; never toggled afterwards.
  extranjero?: true
  // Business line (from the list in Configuración); empty means "Sin línea".
  linea?: string
}
export type Entry = {
  id: string
  issued: string
  direction: Direction
  payment: Payment
  details: Details
}
export const isCancelled = (e: Entry) => !!e.details.cancelada
// Foreign expenses are skipped by every tax calculation, like cancelled rows.
export const isForeign = (e: Entry) =>
  e.direction === 'compra' && e.details.extranjero === true
export const lineaLabel = (e: Entry) => e.details.linea || 'Sin línea'
// "Documento" in the detail. A foreign expense is not a CFDI, so it is never
// called "Factura" nor shown with a CFDI payment method (its PUE is internal).
export const documentLabel = (e: Entry) =>
  isForeign(e)
    ? 'Gasto del extranjero'
    : e.details.cfdiType === 'E'
      ? 'Nota de crédito'
      : e.details.cfdiType === 'P'
        ? 'Complemento de pago'
        : 'Factura'
export const paymentMethodLabel = (e: Entry) =>
  isForeign(e)
    ? ''
    : e.details.paymentMethod === 'PUE'
      ? 'PUE · Pago en una sola exhibición'
      : e.details.paymentMethod === 'PPD'
        ? 'PPD · Pago en parcialidades o diferido'
        : ''
// The invoice's own XML; a payment complement attached later
// (`complemento-<uuid8>.xml`) is never read as the invoice.
export const invoiceXml = (attachments: Attachment[]) =>
  attachments.find((f) => f.type === 'XML' && !f.name.startsWith('complemento-'))
// `formaPago` to store from a CFDI reading: only a 2-digit SAT key.
export const formaPagoOf = (f: { formaPago?: unknown }): { formaPago?: string } =>
  typeof f.formaPago === 'string' && /^\d{2}$/.test(f.formaPago)
    ? { formaPago: f.formaPago }
    : {}
export const categories = ['Producto', 'Servicio', 'Producto y servicio']
export function today() {
  const d = new Date()
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0'),
  ].join('-')
}
export function freshFiscal(): Fiscal {
  return {
    uuid: '',
    issued: today(),
    total: '',
    currency: 'MXN',
    cfdiType: 'I',
    issuer: { name: '', rfc: '' },
    receiver: { name: '', rfc: '' },
    lines: [],
  }
}
export const monthLabel = (m: string) =>
  new Intl.DateTimeFormat('es-MX', { month: 'long', year: 'numeric' }).format(
    new Date(m + '-15T12:00:00'),
  )
export const dateLabel = (d: string) =>
  new Intl.DateTimeFormat('es-MX', { day: 'numeric', month: 'short' }).format(
    new Date(d + 'T12:00:00'),
  )
export function partyName(e: Entry) {
  if (e.direction === 'venta' && e.details.general) return 'Público en general'
  const party = e.direction === 'venta' ? e.details.receiver : e.details.issuer
  return party.name || party.rfc
}
// Keep CFDI amounts as decimal strings and sum millionths exactly.
export function units(amount: string) {
  const [whole, fraction = ''] = amount.split('.')
  return BigInt(whole) * 1000000n + BigInt(fraction.padEnd(6, '0'))
}
export function money(value: bigint, currency: string) {
  const abs = value < 0n ? -value : value
  const fraction = String(abs % 1000000n)
    .padStart(6, '0')
    .replace(/0+$/, '')
    .padEnd(2, '0')
  return (
    (value < 0n ? '−' : '') +
    '$' +
    (abs / 1000000n).toLocaleString('es-MX') +
    '.' +
    fraction +
    ' ' +
    currency
  )
}
function currencyTotals(rows: Entry[], counts: (e: Entry) => boolean) {
  const amounts = new Map<string, bigint>()
  for (const row of rows) {
    if (!counts(row)) continue
    const { currency, total, cfdiType } = row.details
    amounts.set(
      currency,
      (amounts.get(currency) ?? 0n) +
        units(total) * (cfdiType === 'E' ? -1n : 1n),
    )
  }
  return [...amounts]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([code, value]) => money(value, code))
}
// Purchase/sales totals per currency; foreign expenses are not invoices.
export const totals = (rows: Entry[]) =>
  currencyTotals(rows, (e) => !isCancelled(e) && !isForeign(e))
// What was spent abroad, per currency (never part of the tax base).
export const foreignTotals = (rows: Entry[]) =>
  currencyTotals(rows, (e) => !isCancelled(e) && isForeign(e))
export function message(error: unknown) {
  const e = error as { type?: string; message?: string; code?: number }
  const errors: Record<string, string> = {
    user_invalid_credentials: 'El correo o la contraseña son incorrectos.',
    user_already_exists: 'Ya existe una cuenta con ese correo.',
    password_personal_data:
      'Elige una contraseña que no incluya tu nombre o correo.',
    user_password_mismatch: 'Revisa la contraseña que ingresaste.',
    general_rate_limit_exceeded:
      'Se alcanzó el límite de intentos. Espera un momento y vuelve a probar.',
  }
  return (
    errors[e?.type ?? ''] || e?.message || 'No se pudo completar la operación.'
  )
}

export const taxAmount = /^\d{1,18}(\.\d{1,6})?$/
// A rate is a positive amount; 0 would erase the invoice from the close.
export const exchangeRateValid = (rate: string) =>
  taxAmount.test(rate) && /[1-9]/.test(rate)
// An empty amount is pending; "0" means the invoice has no such tax.
// A foreign expense has no CFDI: its taxes are never pending.
export const missingTaxes = (e: Entry) =>
  !isForeign(e) &&
  (!e.details.vat || !e.details.vatWithheld || !e.details.isr)
type TaxSums = {
  salesVAT: bigint
  purchaseVAT: bigint
  salesVATWithheld: bigint
  purchaseVATWithheld: bigint
  salesISR: bigint
  purchaseISR: bigint
  count: number
  missingVAT: number
  missingISR: number
}
// VAT withheld by customers reduces the seller's balance. VAT the user
// withheld from suppliers must be paid to the SAT, so it adds to the balance.
export const netVAT = (t: TaxSums) =>
  t.salesVAT - t.salesVATWithheld - t.purchaseVAT + t.purchaseVATWithheld
export function monthlyTaxes(rows: Entry[]) {
  const byCurrency = new Map<string, TaxSums>()
  for (const row of rows) {
    if (isCancelled(row) || isForeign(row)) continue
    const { details: d, direction } = row
    const sum = byCurrency.get(d.currency) ?? {
      salesVAT: 0n,
      purchaseVAT: 0n,
      salesVATWithheld: 0n,
      purchaseVATWithheld: 0n,
      salesISR: 0n,
      purchaseISR: 0n,
      count: 0,
      missingVAT: 0,
      missingISR: 0,
    }
    sum.count++
    const sign = d.cfdiType === 'E' ? -1n : 1n
    const sale = direction === 'venta'
    if (d.vat && d.vatWithheld) {
      sum[sale ? 'salesVAT' : 'purchaseVAT'] += sign * units(d.vat)
      sum[sale ? 'salesVATWithheld' : 'purchaseVATWithheld'] +=
        sign * units(d.vatWithheld)
    } else sum.missingVAT++
    if (d.isr) sum[sale ? 'salesISR' : 'purchaseISR'] += sign * units(d.isr)
    else sum.missingISR++
    byCurrency.set(d.currency, sum)
  }
  return [...byCurrency].sort(([a], [b]) => a.localeCompare(b))
}

// A purchase invoice (type I, never a credit note) paid in cash ("01") for more than $2,000 MXN may be neither
// deductible nor creditable. Only a warning; without a rate, no warning.
const CASH_LIMIT = 2000n * 1000000n * 1000000n
export function cashWarning(e: Entry): boolean {
  const d = e.details
  if (
    e.direction !== 'compra' ||
    d.cfdiType !== 'I' ||
    d.formaPago !== '01' ||
    isCancelled(e) ||
    isForeign(e)
  )
    return false
  const r =
    d.currency === 'MXN'
      ? 1000000n
      : d.exchangeRate && exchangeRateValid(d.exchangeRate)
        ? units(d.exchangeRate)
        : null
  if (r === null || !taxAmount.test(d.total)) return false
  return units(d.total) * r > CASH_LIMIT
}

// Rows are written by the client, so never trust their amounts when rendering.
export function cleanDetails(d: Details): Details {
  const valid = (v?: string) => (v && taxAmount.test(v) ? v : undefined)
  const isDate = (v: unknown): v is string =>
    typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)
  const method = d.paymentMethod
  const paidOn = d.paidOn
  const cancelada: unknown = d.cancelada
  const fecha =
    cancelada && typeof cancelada === 'object'
      ? (cancelada as { fecha?: unknown }).fecha
      : undefined
  const {
    paymentMethod,
    exchangeRate,
    paidOn: _paidOn,
    noAcreditable,
    cancelada: _cancelada,
    formaPago,
    linea,
    ...rest
  } = d
  void paymentMethod, void exchangeRate, void _paidOn, void noAcreditable
  void _cancelada
  return {
    ...rest,
    ...(method === '' || method === 'PUE' || method === 'PPD'
      ? { paymentMethod: method }
      : {}),
    ...(valid(d.exchangeRate) ? { exchangeRate: d.exchangeRate } : {}),
    ...(isDate(paidOn) ? { paidOn } : {}),
    ...(d.noAcreditable === true ? { noAcreditable: true } : {}),
    ...(isDate(fecha) ? { cancelada: { fecha } } : {}),
    ...formaPagoOf({ formaPago }),
    ...(typeof linea === 'string' && linea.trim() ? { linea: linea.trim() } : {}),
    total: valid(d.total) ?? '0',
    vat: valid(d.vat),
    vatWithheld: valid(d.vatWithheld),
    isr: valid(d.isr),
    lines: Array.isArray(d.lines) ? d.lines : [],
    attachments: Array.isArray(d.attachments) ? d.attachments : [],
  }
}
