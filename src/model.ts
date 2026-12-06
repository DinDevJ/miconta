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
  cfdiType: 'I' | 'E'
  issuer: Party
  receiver: Party
  lines: Line[]
  paymentMethod?: 'PUE' | 'PPD' | ''
  exchangeRate?: string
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
}
export type Entry = {
  id: string
  issued: string
  direction: Direction
  payment: Payment
  details: Details
}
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
export function totals(rows: Entry[]) {
  const amounts = new Map<string, bigint>()
  for (const row of rows) {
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
export const missingTaxes = (e: Entry) =>
  !e.details.vat || !e.details.vatWithheld || !e.details.isr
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
  for (const { details: d, direction } of rows) {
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
