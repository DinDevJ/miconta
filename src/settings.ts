import { taxAmount } from './model.ts'

export type Regimen = '626' | ''
export type Platforms = { venta: string[]; compra: string[] }
export type Settings = {
  rfc: string
  regimen: Regimen
  plataformas: Platforms
  apiToken: { hash: string; creado: string } | null
  saldoInicial: { mes: string; monto: string } | null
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

export function platformError(list: string[]): string | null {
  if (list.length === 0) return 'Debe haber al menos una plataforma.'
  const seen = new Set<string>()
  for (const raw of list) {
    const name = raw.trim()
    if (name.length < 1 || name.length > 60) return 'Cada plataforma debe tener de 1 a 60 caracteres.'
    const key = name.toLowerCase()
    if (seen.has(key)) return 'Hay plataformas repetidas.'
    seen.add(key)
  }
  return null
}

function readList(value: unknown, fallback: string[]): string[] {
  if (!Array.isArray(value) || !value.every((v) => typeof v === 'string')) return [...fallback]
  const list = value as string[]
  return platformError(list) === null ? list.map((v) => v.trim()) : [...fallback]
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
