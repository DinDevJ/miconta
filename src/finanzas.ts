import { money, units } from './model.ts'
import { readDate } from './settings.ts'

// Accounts and savings pockets ("apartados") with balances typed by hand from
// the bank app, stored in prefs.finanzas. Pesos only; one balance per month.
export type Saldo = { mes: string; fecha: string; monto: string }
export type TipoCuenta = 'cuenta' | 'apartado'
export type Cuenta = {
  id: string
  nombre: string
  institucion: string
  tipo: TipoCuenta
  madre?: string
  impuestos?: true
  saldos: Saldo[]
}
export type Finanzas = { cuentas: Cuenta[] }

const tipos: readonly string[] = ['cuenta', 'apartado']
const mesValido = /^\d{4}-(0[1-9]|1[0-2])$/
const saldoMonto = /^\d{1,15}(\.\d{1,2})?$/

export function saldoError(monto: string): string | null {
  return saldoMonto.test(monto) ? null : 'El saldo debe ser un número sin signo con hasta 2 decimales.'
}

// Null when valid; otherwise the reason, in Spanish, for the form. `otras` are
// the other accounts (without the one being edited).
export function cuentaError(c: Omit<Cuenta, 'id' | 'saldos'>, otras: Cuenta[]): string | null {
  const nombre = c.nombre.trim()
  if (nombre.length < 1 || nombre.length > 60) return 'El nombre debe tener de 1 a 60 caracteres.'
  if (c.institucion.trim().length > 60) return 'La institución debe tener hasta 60 caracteres.'
  if (!tipos.includes(c.tipo)) return 'Elige si es cuenta o apartado.'
  if (otras.some((o) => o.nombre.trim().toLowerCase() === nombre.toLowerCase()))
    return 'Ya tienes una cuenta con ese nombre.'
  if (c.madre) {
    if (c.tipo !== 'apartado') return 'Solo un apartado puede tener cuenta madre.'
    if (!otras.some((o) => o.id === c.madre && o.tipo === 'cuenta'))
      return 'La cuenta madre debe ser una cuenta, no un apartado.'
  }
  return null
}

function readSaldos(value: unknown): Saldo[] {
  if (!Array.isArray(value)) return []
  const porMes = new Map<string, Saldo>()
  for (const raw of value) {
    if (!raw || typeof raw !== 'object') continue
    const r = raw as Record<string, unknown>
    if (typeof r.mes !== 'string' || !mesValido.test(r.mes)) continue
    if (typeof r.monto !== 'string' || saldoError(r.monto) !== null) continue
    const fecha = readDate(r.fecha)
    if (!fecha) continue
    // One balance per month: the latest capture date wins (ties keep the first).
    const previo = porMes.get(r.mes)
    if (!previo || fecha > previo.fecha) porMes.set(r.mes, { mes: r.mes, fecha, monto: r.monto })
  }
  return [...porMes.values()].sort((a, b) => a.mes.localeCompare(b.mes))
}

// Tolerant reader for prefs.finanzas: garbage is dropped, it never throws.
export function readFinanzas(value: unknown): Finanzas {
  const v = value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
  if (!Array.isArray(v.cuentas)) return { cuentas: [] }
  const cuentas: Cuenta[] = []
  const madres = new Map<string, unknown>()
  for (const raw of v.cuentas) {
    if (!raw || typeof raw !== 'object') continue
    const r = raw as Record<string, unknown>
    if (typeof r.id !== 'string' || !r.id || cuentas.some((c) => c.id === r.id)) continue
    if (typeof r.nombre !== 'string' || typeof r.tipo !== 'string' || !tipos.includes(r.tipo)) continue
    const c: Cuenta = {
      id: r.id,
      nombre: r.nombre.trim(),
      institucion: typeof r.institucion === 'string' ? r.institucion.trim() : '',
      tipo: r.tipo as TipoCuenta,
      saldos: readSaldos(r.saldos),
    }
    if (c.nombre.length < 1 || c.nombre.length > 60 || c.institucion.length > 60) continue
    if (r.impuestos === true) c.impuestos = true
    madres.set(c.id, r.madre)
    cuentas.push(c)
  }
  // A parent must exist and be a 'cuenta'; only an 'apartado' has a parent.
  for (const c of cuentas) {
    const madre = madres.get(c.id)
    if (c.tipo === 'apartado' && cuentas.some((o) => o.id === madre && o.tipo === 'cuenta'))
      c.madre = madre as string
  }
  return { cuentas }
}

// Replaces the balance of `mes` for each account with a typed amount; blank
// amounts leave the account unchanged. Future months are rejected.
export function conSaldos(
  f: Finanzas,
  mes: string,
  fecha: string,
  montos: Record<string, string>,
  hoy: string,
): Finanzas {
  if (!mesValido.test(mes) || !readDate(fecha)) throw new Error('La fecha del saldo no es válida.')
  if (mes > hoy.slice(0, 7)) throw new Error('No puedes capturar saldos de meses futuros.')
  return {
    cuentas: f.cuentas.map((c) => {
      const monto = (montos[c.id] ?? '').trim()
      if (!monto) return c
      const error = saldoError(monto)
      if (error) throw new Error(error)
      const saldos = [...c.saldos.filter((s) => s.mes !== mes), { mes, fecha, monto }]
      return { ...c, saldos: saldos.sort((a, b) => a.mes.localeCompare(b.mes)) }
    }),
  }
}

// Deletes an account and its history; its pockets stay, without a parent.
export function sinCuenta(f: Finanzas, id: string): Finanzas {
  return {
    cuentas: f.cuentas
      .filter((c) => c.id !== id)
      .map((c) => {
        if (c.madre !== id) return c
        const { madre: _, ...resto } = c
        return resto
      }),
  }
}

// The latest balance up to `mes` (carried forward); null before the first one.
export function ultimoSaldo(c: Cuenta, mes: string): Saldo | null {
  let ultimo: Saldo | null = null
  for (const s of c.saldos) if (s.mes <= mes && (!ultimo || s.mes > ultimo.mes)) ultimo = s
  return ultimo
}

// Balance in millionths as of `mes`; null before the first one.
export function saldoEn(c: Cuenta, mes: string): bigint | null {
  const ultimo = ultimoSaldo(c, mes)
  return ultimo ? units(ultimo.monto) : null
}

// For the list: each pocket under its parent account (display only); pockets
// without an existing parent stand alone. Keeps the stored order.
export function agrupar(cuentas: Cuenta[]): { cuenta: Cuenta; apartados: Cuenta[] }[] {
  const esMadre = (id?: string) => !!id && cuentas.some((c) => c.id === id && c.tipo === 'cuenta')
  return cuentas
    .filter((c) => !esMadre(c.madre))
    .map((cuenta) => ({ cuenta, apartados: cuentas.filter((a) => a.madre === cuenta.id && esMadre(a.madre)) }))
}

export type DatosCuenta = Omit<Cuenta, 'id' | 'saldos'>

// Adds the account `id` or edits it keeping its balances. Throws the form's
// error in Spanish.
export function conCuenta(f: Finanzas, id: string, datos: DatosCuenta): Finanzas {
  const limpia: DatosCuenta = {
    nombre: datos.nombre.trim(),
    institucion: datos.institucion.trim(),
    tipo: datos.tipo,
  }
  if (datos.tipo === 'apartado' && datos.madre) limpia.madre = datos.madre
  if (datos.impuestos === true) limpia.impuestos = true
  const otras = f.cuentas.filter((c) => c.id !== id)
  const error = cuentaError(limpia, otras)
  if (error) throw new Error(error)
  if (limpia.tipo === 'apartado' && otras.some((c) => c.madre === id))
    throw new Error('Esta cuenta tiene apartados: cámbialos de cuenta madre antes de convertirla en apartado.')
  const previa = f.cuentas.find((c) => c.id === id)
  const cuenta: Cuenta = { id, ...limpia, saldos: previa ? previa.saldos : [] }
  return { cuentas: previa ? f.cuentas.map((c) => (c.id === id ? cuenta : c)) : [...f.cuentas, cuenta] }
}

// Edits an existing account; throws if another session already deleted it
// (so an edit never brings it back without its history).
export function editarCuenta(f: Finanzas, id: string, datos: DatosCuenta): Finanzas {
  if (!f.cuentas.some((c) => c.id === id))
    throw new Error('Esta cuenta ya no existe: se borró en otra sesión. Cierra y vuelve a abrir Finanzas.')
  return conCuenta(f, id, datos)
}

// The preferences to save after applying `cambio` to the stored finanzas (not
// to a copy in memory), so a stale tab never erases what another session saved.
// Other keys are kept untouched.
export function prefsConFinanzas(
  prefs: unknown,
  cambio: (f: Finanzas) => Finanzas,
): Record<string, unknown> {
  const stored = prefs && typeof prefs === 'object' ? (prefs as Record<string, unknown>) : {}
  return { ...stored, finanzas: cambio(readFinanzas(stored.finanzas)) }
}

// Each account and pocket adds up separately (the parent holds its available
// balance without its pockets).
export function resumen(
  f: Finanzas,
  mes: string,
): { total: bigint; apartados: bigint; impuestos: bigint; sinSaldo: number } {
  let total = 0n
  let apartados = 0n
  let impuestos = 0n
  let sinSaldo = 0
  for (const c of f.cuentas) {
    const s = saldoEn(c, mes)
    if (s === null) {
      sinSaldo++
      continue
    }
    total += s
    if (c.tipo === 'apartado') apartados += s
    if (c.impuestos) impuestos += s
  }
  return { total, apartados, impuestos, sinSaldo }
}

// The chart starts at the first month any account has a balance: before it
// there is no data, not zero money.
export function desdePrimerSaldo(f: Finanzas, meses: string[]): string[] {
  const primeros = f.cuentas.flatMap((c) => (c.saldos.length ? [c.saldos[0].mes] : []))
  if (!primeros.length) return []
  const primero = primeros.reduce((a, b) => (b < a ? b : a))
  return meses.filter((m) => m >= primero)
}

export function evolucion(f: Finanzas, meses: string[]): { mes: string; total: bigint }[] {
  return meses.map((mes) => ({ mes, total: resumen(f, mes).total }))
}

// Money set aside for taxes against the next SAT payment (null: unknown).
export function alcance(
  impuestos: bigint,
  proximo: bigint | null,
): { tono: 'bien' | 'falta' | null; texto: string } {
  if (proximo === null) return { tono: null, texto: '' }
  if (impuestos >= proximo) return { tono: 'bien', texto: 'Te alcanza' }
  return { tono: 'falta', texto: `Te faltan ${money(proximo - impuestos, 'MXN')}` }
}
