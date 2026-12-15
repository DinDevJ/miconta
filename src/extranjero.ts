// A foreign expense (servers, domains, APIs charged from abroad) has no
// Mexican CFDI: it is stored as a purchase marked `extranjero`, with no taxes
// and not creditable, so every tax calculation skips it (`isForeign`).
import type { Details, Entry } from './model.ts'
import { exchangeRateValid, foreignTotals, isForeign, taxAmount } from './model.ts'
import { readDate } from './settings.ts'

export type ForeignInput = {
  proveedor: string
  concepto: string
  fecha: string
  total: string
  currency: string
  exchangeRate?: string
  platform: string
  category: string
  linea?: string
}

// Null when the capture can be saved; otherwise the reason, in Spanish.
export function foreignError(input: ForeignInput): string | null {
  const proveedor = input.proveedor.trim()
  if (!proveedor || proveedor.length > 120)
    return 'Escribe el nombre del proveedor (hasta 120 caracteres).'
  if (!input.concepto.trim()) return 'Escribe qué te cobraron.'
  if (!readDate(input.fecha)) return 'Revisa la fecha del cobro.'
  if (!taxAmount.test(input.total) || !/[1-9]/.test(input.total))
    return 'El total debe ser un número mayor que 0 con hasta 6 decimales.'
  if (!/^[A-Z]{3}$/.test(input.currency))
    return 'La moneda debe ser un código de 3 letras, como MXN o USD.'
  if (input.currency !== 'MXN' && !exchangeRateValid(input.exchangeRate ?? ''))
    return 'Escribe el tipo de cambio que te aplicó tu banco.'
  return null
}

// The stored row: paid on the charge date, PUE, no taxes, not creditable.
export function foreignDetails(input: ForeignInput): Details {
  const linea = input.linea?.trim()
  return {
    uuid: '',
    issued: input.fecha,
    total: input.total,
    currency: input.currency,
    cfdiType: 'I',
    issuer: { name: input.proveedor.trim(), rfc: '' },
    receiver: { name: '', rfc: '' },
    lines: [{ description: input.concepto.trim(), code: '', quantity: '1' }],
    paymentMethod: 'PUE',
    vat: '0',
    vatWithheld: '0',
    isr: '0',
    platform: input.platform,
    category: input.category,
    general: false,
    attachments: [],
    noAcreditable: true,
    extranjero: true,
    paidOn: input.fecha,
    ...(input.currency !== 'MXN' && input.exchangeRate
      ? { exchangeRate: input.exchangeRate }
      : {}),
    ...(linea ? { linea } : {}),
  }
}

// The line under the Compras total; null when the month has none.
export function foreignNote(rows: Entry[]): string | null {
  const amounts = foreignTotals(rows)
  return amounts.length
    ? 'Gastos del extranjero: ' + amounts.join(', ') + ' (fuera de impuestos)'
    : null
}

// "N comprobantes" in the Compras/Ventas cards and "Ver facturas (N)": a
// foreign expense is not a Mexican invoice, so it is not counted.
export const comprobantes = (rows: Entry[]): number =>
  rows.filter((e) => !isForeign(e)).length

// Suggested platform and classification when a purchase is marked as foreign:
// "Otra" (else the last purchase platform) and the service classification if
// it exists (else the first one).
export function foreignDefaults(
  platforms: string[],
  categories: readonly string[],
): { platform: string; category: string } {
  return {
    platform: platforms.includes('Otra') ? 'Otra' : (platforms[platforms.length - 1] ?? ''),
    category: categories.includes('Servicio') ? 'Servicio' : (categories[0] ?? ''),
  }
}
