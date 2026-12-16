import { money, units } from './model.ts'
import { readDate } from './settings.ts'

// Accounts and savings pockets ("apartados") with balances typed by hand from
// the bank app, stored in prefs.finanzas. Pesos only; one balance per month.
export type Saldo = { mes: string; fecha: string; monto: string }
export type TipoCuenta = 'cuenta' | 'apartado' | 'tarjeta'
export type Cuenta = {
  id: string
  nombre: string
  institucion: string
  tipo: TipoCuenta
  madre?: string
  impuestos?: true
  // Solo tipo 'tarjeta': últimos 4 dígitos, día de corte y día límite de pago.
  terminacion?: string
  corte?: number
  limite?: number
  // La cuenta donde cae el dinero del negocio; solo una en todo Finanzas.
  operacion?: true
  saldos: Saldo[]
}
export type Reparto = { cuentaId: string; porcentaje: number }[]
export type Finanzas = { cuentas: Cuenta[]; reparto?: Reparto }

const tipos: readonly string[] = ['cuenta', 'apartado', 'tarjeta']
const terminacionValida = /^\d{4}$/
const diaValido = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= 31
const mesValido = /^\d{4}-(0[1-9]|1[0-2])$/
const saldoMonto = /^\d{1,15}(\.\d{1,2})?$/

export function saldoError(monto: string): string | null {
  return saldoMonto.test(monto) ? null : 'El saldo debe ser un número sin signo con hasta 2 decimales.'
}

// A balance as typed from the bank app: "$1,000.50", " 1000 " or "1 000"
// become "1000.50" / "1000". Commas are removed only when they separate
// thousands ("1,5" stays as is and fails `saldoError`).
export function normalizarMonto(texto: string): string {
  const s = texto.replace(/[\s$]/g, '')
  return /^\d{1,3}(,\d{3})+(\.\d*)?$/.test(s) ? s.replace(/,/g, '') : s
}

// The error of one typed balance, naming its account; null when it is blank
// (unchanged) or valid.
export function saldoCuentaError(nombre: string, texto: string): string | null {
  const monto = normalizarMonto(texto)
  if (!monto || saldoError(monto) === null) return null
  return `El saldo de ${nombre} debe ser un número sin signo con hasta 2 decimales, como 1,000.50.`
}

// Null when valid; otherwise the reason, in Spanish, for the form. `otras` are
// the other accounts (without the one being edited); `nombreActual` is the
// stored name of the one being edited, which may keep it even if a duplicate
// was saved before.
export function cuentaError(
  c: Omit<Cuenta, 'id' | 'saldos'>,
  otras: Cuenta[],
  nombreActual?: string,
): string | null {
  const nombre = c.nombre.trim()
  if (nombre.length < 1 || nombre.length > 60) return 'El nombre debe tener de 1 a 60 caracteres.'
  if (c.institucion.trim().length > 60) return 'La institución debe tener hasta 60 caracteres.'
  if (!tipos.includes(c.tipo)) return 'Elige si es cuenta, apartado o tarjeta.'
  const mismo = nombreActual !== undefined && nombreActual.trim().toLowerCase() === nombre.toLowerCase()
  if (!mismo && otras.some((o) => o.nombre.trim().toLowerCase() === nombre.toLowerCase()))
    return 'Ya tienes una cuenta con ese nombre.'
  if (c.madre) {
    if (c.tipo !== 'apartado') return 'Solo un apartado puede tener cuenta madre.'
    if (!otras.some((o) => o.id === c.madre && o.tipo === 'cuenta'))
      return 'La cuenta madre debe ser una cuenta, no un apartado.'
  }
  if (c.tipo !== 'tarjeta' && (c.terminacion !== undefined || c.corte !== undefined || c.limite !== undefined))
    return 'La terminación, el corte y el límite son solo de tarjetas.'
  if (c.terminacion !== undefined && !terminacionValida.test(c.terminacion))
    return 'La terminación debe tener 4 dígitos.'
  if (c.corte !== undefined && !diaValido(c.corte)) return 'El día de corte debe ser de 1 a 31.'
  if (c.limite !== undefined && !diaValido(c.limite)) return 'El día límite de pago debe ser de 1 a 31.'
  if (c.operacion && otras.some((o) => o.operacion)) return 'Solo una cuenta puede ser la de operación.'
  return null
}

// Null when valid; otherwise the reason, in Spanish. Whole percentages from 0
// to 100 that add up to 100, over existing accounts, each at most once.
export function repartoError(r: Reparto, cuentas: Cuenta[]): string | null {
  const vistas = new Set<string>()
  let suma = 0
  for (const x of r) {
    if (!cuentas.some((c) => c.id === x.cuentaId)) return 'El reparto usa una cuenta que no existe.'
    if (vistas.has(x.cuentaId)) return 'Una cuenta aparece más de una vez en el reparto.'
    vistas.add(x.cuentaId)
    if (!Number.isInteger(x.porcentaje) || x.porcentaje < 0 || x.porcentaje > 100)
      return 'Cada porcentaje debe ser un entero de 0 a 100.'
    suma += x.porcentaje
  }
  return suma === 100 ? null : 'Los porcentajes deben sumar 100.'
}

function readReparto(value: unknown, cuentas: Cuenta[]): Reparto | undefined {
  if (!Array.isArray(value)) return undefined
  const r: Reparto = []
  for (const x of value) {
    if (!x || typeof x !== 'object') return undefined
    const o = x as Record<string, unknown>
    if (typeof o.cuentaId !== 'string' || typeof o.porcentaje !== 'number') return undefined
    r.push({ cuentaId: o.cuentaId, porcentaje: o.porcentaje })
  }
  return repartoError(r, cuentas) === null ? r : undefined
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
    // Too-long texts are cut to 60 characters instead of losing the account
    // and its balances.
    const corto = (t: string) => t.trim().slice(0, 60).trim()
    const c: Cuenta = {
      id: r.id,
      nombre: corto(r.nombre),
      institucion: typeof r.institucion === 'string' ? corto(r.institucion) : '',
      tipo: r.tipo as TipoCuenta,
      saldos: readSaldos(r.saldos),
    }
    if (c.nombre.length < 1) continue
    if (r.impuestos === true) c.impuestos = true
    if (c.tipo === 'tarjeta') {
      // Invalid card fields are dropped; the account stays.
      if (typeof r.terminacion === 'string' && terminacionValida.test(r.terminacion)) c.terminacion = r.terminacion
      if (diaValido(r.corte)) c.corte = r.corte
      if (diaValido(r.limite)) c.limite = r.limite
    }
    if (r.operacion === true && !cuentas.some((o) => o.operacion)) c.operacion = true
    madres.set(c.id, r.madre)
    cuentas.push(c)
  }
  // A parent must exist and be a 'cuenta'; only an 'apartado' has a parent.
  for (const c of cuentas) {
    const madre = madres.get(c.id)
    if (c.tipo === 'apartado' && cuentas.some((o) => o.id === madre && o.tipo === 'cuenta'))
      c.madre = madre as string
  }
  const reparto = readReparto(v.reparto, cuentas)
  return reparto ? { cuentas, reparto } : { cuentas }
}

// Replaces the balance of `mes` for each account with a typed amount
// (normalized with `normalizarMonto`); blank amounts leave the account
// unchanged. Future months are rejected.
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
    ...f,
    cuentas: f.cuentas.map((c) => {
      const monto = normalizarMonto(montos[c.id] ?? '')
      if (!monto) return c
      const error = saldoCuentaError(c.nombre, monto)
      if (error) throw new Error(error)
      const saldos = [...c.saldos.filter((s) => s.mes !== mes), { mes, fecha, monto }]
      return { ...c, saldos: saldos.sort((a, b) => a.mes.localeCompare(b.mes)) }
    }),
  }
}

// Deletes an account and its history; its pockets stay, without a parent.
export function sinCuenta(f: Finanzas, id: string): Finanzas {
  // Un reparto que usaba la cuenta borrada ya no suma 100: se descarta.
  const { reparto } = f
  return {
    ...(reparto && !reparto.some((x) => x.cuentaId === id) ? { reparto } : {}),
    cuentas: f.cuentas
      .filter((c) => c.id !== id)
      .map((c) => {
        if (c.madre !== id) return c
        const { madre: _, ...sinMadre } = c
        return sinMadre
      }),
  }
}

// El texto para confirmar el borrado: avisa si se quedan apartados sin cuenta
// madre y si el reparto usa la cuenta (sinCuenta lo quita: ya no sumaría 100).
export function avisoBorrar(f: Finanzas, c: Cuenta, apartados: number): string {
  return (
    `¿Borrar ${c.nombre}? También se borra su historial de saldos.` +
    (apartados ? ' Sus apartados se quedan, sin cuenta madre.' : '') +
    (f.reparto?.some((r) => r.cuentaId === c.id)
      ? ' Tu reparto de ingresos usa esta cuenta: se quitará y tendrás que configurarlo de nuevo.'
      : '')
  )
}

// The latest balance up to `mes` (carried forward); null before the first one.
// Balances of later months (a future month saved by another device's clock)
// are kept when reading but never shown before their month.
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
  if (datos.tipo === 'tarjeta') {
    if (datos.terminacion !== undefined) limpia.terminacion = datos.terminacion
    if (datos.corte !== undefined) limpia.corte = datos.corte
    if (datos.limite !== undefined) limpia.limite = datos.limite
  }
  if (datos.operacion === true) limpia.operacion = true
  const otras = f.cuentas.filter((c) => c.id !== id)
  const previa = f.cuentas.find((c) => c.id === id)
  const error = cuentaError(limpia, otras, previa?.nombre)
  if (error) throw new Error(error)
  // Una tarjeta no recibe parte del reparto (ni aparece en su formulario).
  if (limpia.tipo === 'tarjeta' && f.reparto?.some((r) => r.cuentaId === id))
    throw new Error(
      'Esta cuenta está en tu reparto de ingresos: quítala del reparto antes de convertirla en tarjeta.',
    )
  if (limpia.tipo === 'apartado' && otras.some((c) => c.madre === id))
    throw new Error('Esta cuenta tiene apartados: cámbialos de cuenta madre antes de convertirla en apartado.')
  const cuenta: Cuenta = { id, ...limpia, saldos: previa ? previa.saldos : [] }
  return { ...f, cuentas: previa ? f.cuentas.map((c) => (c.id === id ? cuenta : c)) : [...f.cuentas, cuenta] }
}

// Guarda el reparto por apartado; `null` lo quita. Lanza el error del
// formulario en español si no es válido.
export function conReparto(f: Finanzas, r: Reparto | null): Finanzas {
  const { reparto: _, ...resto } = f
  if (r === null) return resto
  const error = repartoError(r, f.cuentas)
  if (error) throw new Error(error)
  return { ...resto, reparto: r }
}

// Thrown by `editarCuenta` when another session deleted the account: the view
// reloads the preferences and then shows this message.
export class CuentaBorrada extends Error {
  constructor() {
    super('Esta cuenta se borró en otra sesión; ya actualicé la lista.')
    this.name = 'CuentaBorrada'
  }
}

// Edits an existing account; throws `CuentaBorrada` if another session
// already deleted it (so an edit never brings it back without its history).
export function editarCuenta(f: Finanzas, id: string, datos: DatosCuenta): Finanzas {
  if (!f.cuentas.some((c) => c.id === id)) throw new CuentaBorrada()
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
    // Una tarjeta es deuda por pagar (ver `proximosPagos`), no dinero en cuenta.
    if (c.tipo === 'tarjeta') continue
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
