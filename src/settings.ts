import { taxAmount } from './model.ts'
import { readFinanzas, type Finanzas } from './finanzas.ts'
import { readReglas, type Regla } from './movimientos.ts'

export type Regimen = '626' | ''
export type Platforms = { venta: string[]; compra: string[] }
export type Settings = {
  rfc: string
  regimen: Regimen
  plataformas: Platforms
  apiToken: { hash: string; creado: string } | null
  saldoInicial: { mes: string; monto: string } | null
  fechaAlta: string
  ingresosAdicionales: IngresoAdicional[]
  lineas: string[]
  finanzas: Finanzas
  notifToken: { hash: string; creado: string } | null
  mcpToken: { hash: string; creado: string } | null
  reglas: Regla[]
}

export const tiposIngreso = ['Intereses', 'Sueldos y salarios'] as const
export type IngresoAdicional = {
  id: string
  anio: string
  tipo: (typeof tiposIngreso)[number]
  emisor: string
  rfc: string
  monto: string
  isrRetenido: string
}

export const REVIEW = 'Por revisar'

export const defaultPlatforms: Platforms = {
  venta: ['Janua', 'Tornofit', 'Instalación general', 'Desarrollo de software'],
  compra: ['Mercado Libre', 'Amazon', 'Syscom', 'Otra'],
}

export function normalizeRFC(rfc: string): string {
  return rfc.trim().toUpperCase()
}

export function rfcError(rfc: string): string | null {
  return /^[A-ZÑ&]{3,4}\d{6}[A-Z0-9]{3}$/.test(normalizeRFC(rfc))
    ? null
    : 'El RFC debe tener 12 o 13 caracteres con el formato del SAT.'
}

// Shared naming rule for platforms and business lines: each trimmed name has
// 1 to 60 characters and no two repeat, ignoring case.
function namesError(list: string[], messages: { length: string; repeated: string }): string | null {
  const seen = new Set<string>()
  for (const raw of list) {
    const name = raw.trim()
    if (name.length < 1 || name.length > 60) return messages.length
    const key = name.toLowerCase()
    if (seen.has(key)) return messages.repeated
    seen.add(key)
  }
  return null
}

export function platformError(list: string[]): string | null {
  if (list.length === 0) return 'Debe haber al menos una plataforma.'
  return namesError(list, { length: 'Cada plataforma debe tener de 1 a 60 caracteres.', repeated: 'Hay plataformas repetidas.' })
}

// "Sin línea" is what invoices without a line show (`lineaLabel`), so no line
// may be called that, ignoring case, spaces and accents.
export const esSinLinea = (name: string): boolean =>
  name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, '').toLowerCase() === 'sinlinea'

// Business lines may be an empty list; same rules as platforms otherwise.
export function lineasError(list: string[]): string | null {
  if (list.some(esSinLinea))
    return '«Sin línea» es el nombre de las facturas sin línea; elige otro nombre.'
  return namesError(list, { length: 'Cada línea debe tener de 1 a 60 caracteres.', repeated: 'Hay líneas repetidas.' })
}

// A reserved name saved before the rule existed is dropped, not the whole list.
function readLineas(value: unknown): string[] {
  if (!Array.isArray(value) || !value.every((v) => typeof v === 'string')) return []
  const list = (value as string[]).filter((v) => !esSinLinea(v))
  return lineasError(list) === null ? list.map((v) => v.trim()) : []
}

// A real calendar date as YYYY-MM-DD, or ''.
export function readDate(value: unknown): string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return ''
  const d = new Date(value + 'T00:00:00Z')
  return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value ? value : ''
}

// Null when valid; otherwise the reason, in Spanish, for the form.
export function ingresoError(i: Omit<IngresoAdicional, 'id'>): string | null {
  if (!/^\d{4}$/.test(i.anio)) return 'El año debe tener 4 dígitos.'
  if (!tiposIngreso.includes(i.tipo)) return 'Elige el tipo de ingreso.'
  if (!i.emisor.trim() || i.emisor.trim().length > 120)
    return 'Escribe quién emite la constancia (hasta 120 caracteres).'
  if (i.rfc && rfcError(i.rfc)) return rfcError(i.rfc)
  if (!taxAmount.test(i.monto)) return 'El monto debe ser un número positivo con hasta 6 decimales.'
  if (i.isrRetenido && !taxAmount.test(i.isrRetenido))
    return 'El ISR retenido debe ser un número positivo con hasta 6 decimales, o quedar vacío.'
  return null
}

function readIngresos(value: unknown): IngresoAdicional[] {
  if (!Array.isArray(value)) return []
  const list: IngresoAdicional[] = []
  for (const raw of value) {
    if (!raw || typeof raw !== 'object') continue
    const r = raw as Record<string, unknown>
    const keys = ['id', 'anio', 'tipo', 'emisor', 'rfc', 'monto', 'isrRetenido'] as const
    if (!keys.every((k) => typeof r[k] === 'string') || !r.id) continue
    const i = {
      id: r.id as string,
      anio: r.anio as string,
      tipo: r.tipo as IngresoAdicional['tipo'],
      emisor: (r.emisor as string).trim(),
      rfc: normalizeRFC(r.rfc as string),
      monto: r.monto as string,
      isrRetenido: r.isrRetenido as string,
    }
    if (ingresoError(i) === null) list.push(i)
  }
  return list
}

function readList(value: unknown, fallback: string[]): string[] {
  if (!Array.isArray(value) || !value.every((v) => typeof v === 'string')) return [...fallback]
  const list = value as string[]
  return platformError(list) === null ? list.map((v) => v.trim()) : [...fallback]
}

function readToken(value: unknown): { hash: string; creado: string } | null {
  const t = value && typeof value === 'object' ? (value as Record<string, unknown>) : null
  return t && typeof t.hash === 'string' && typeof t.creado === 'string' ? { hash: t.hash, creado: t.creado } : null
}

export function readSettings(prefs: unknown): Settings {
  const p = prefs && typeof prefs === 'object' ? (prefs as Record<string, unknown>) : {}
  const pl = p.plataformas && typeof p.plataformas === 'object' ? (p.plataformas as Record<string, unknown>) : {}
  const tok = p.apiToken && typeof p.apiToken === 'object' ? (p.apiToken as Record<string, unknown>) : null
  const saldo = p.saldoInicial && typeof p.saldoInicial === 'object' ? (p.saldoInicial as Record<string, unknown>) : null
  return {
    rfc: typeof p.rfc === 'string' ? normalizeRFC(p.rfc) : '',
    regimen: p.regimen === '626' ? '626' : '',
    plataformas: {
      venta: readList(pl.venta, defaultPlatforms.venta),
      compra: readList(pl.compra, defaultPlatforms.compra),
    },
    apiToken:
      tok && typeof tok.hash === 'string' && typeof tok.creado === 'string'
        ? { hash: tok.hash, creado: tok.creado }
        : null,
    saldoInicial:
      saldo &&
      typeof saldo.mes === 'string' &&
      /^\d{4}-(0[1-9]|1[0-2])$/.test(saldo.mes) &&
      typeof saldo.monto === 'string' &&
      taxAmount.test(saldo.monto)
        ? { mes: saldo.mes, monto: saldo.monto }
        : null,
    fechaAlta: readDate(p.fechaAlta),
    ingresosAdicionales: readIngresos(p.ingresosAdicionales),
    lineas: readLineas(p.lineas),
    finanzas: readFinanzas(p.finanzas),
    notifToken: readToken(p.notifToken),
    mcpToken: readToken(p.mcpToken),
    reglas: readReglas(p.movimientos && typeof p.movimientos === 'object' ? (p.movimientos as Record<string, unknown>).reglas : undefined),
  }
}

export function platformOptions(list: string[], current: string): string[] {
  return current && !list.includes(current) ? [...list, current] : [...list]
}

export async function sha256Hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('')
}

export async function createToken(userId: string): Promise<{ token: string; hash: string }> {
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  let bin = ''
  for (const b of bytes) bin += String.fromCharCode(b)
  const secret = btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  return { token: `mc_${userId}_${secret}`, hash: await sha256Hex(secret) }
}
