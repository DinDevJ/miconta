import { money, units } from './model.ts'
import { enMexico, normalizarMonto } from './movimientos.ts'
import { readDate } from './settings.ts'
import { bancoDe, bancoTarjeta, type ClaveBanco } from './tarjetas.ts'

// Accounts and savings pockets ("apartados") with balances typed by hand from
// the bank app, stored in prefs.finanzas. Pesos only; one balance per month.
// `capturado`: el instante (ISO UTC) en que se capturó, solo si se capturó el
// mismo día de su `fecha` en México (ver `avisoDespuesDelSaldo`).
export type Saldo = { mes: string; fecha: string; monto: string; capturado?: string }
export type TipoCuenta = 'cuenta' | 'apartado' | 'tarjeta'
// Una compra a meses de una tarjeta: `monto` es el precio de la compra;
// `primerMes` es el mes del corte que cobra la primera mensualidad;
// `movimientoId`, el aviso (o el gasto anotado a mano) de esa compra si está
// ligado; `mensualidad`, el «pago requerido» mensual que dice el banco.
// Sin intereses (sin `intereses`): la mensualidad es opcional; con ella las
// primeras `meses − 1` la cobran y la última se lleva el resto; sin ella se
// divide el monto entre los meses. Con intereses (`intereses: true`, compra
// financiada): la mensualidad es obligatoria, ya trae los intereses y TODAS las
// `meses` mensualidades la cobran; total = mensualidad × meses e intereses =
// total − monto (`costoMsi` en tarjetas.ts).
export type Msi = {
  id: string
  concepto: string
  monto: string
  meses: number
  fecha: string
  primerMes: string
  movimientoId?: string
  mensualidad?: string
  intereses?: true
}
// Lo que el banco dice que se paga en un periodo de una tarjeta, anotado por el
// dueño: `corte` (AAAA-MM) es el mes del corte que cierra ese periodo; `fecha`
// (AAAA-MM-DD, México), el día en que se anotó, y `capturado`, el instante
// (ISO UTC) si se anotó ese mismo día (como `Saldo.capturado`). Anotado en o
// antes del corte es "lo que llevas"; después, el pago del estado de cuenta
// (ver `aPagarEstimado`).
export type PagoCapturado = { corte: string; fecha: string; monto: string; capturado?: string }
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
  // Solo tipo 'tarjeta' nueva: mes (AAAA-MM) de su primer corte. Antes de ese
  // corte no hay estado de cuenta anterior que pagar.
  primerCorte?: string
  // La cuenta donde cae el dinero del negocio; solo una en todo Finanzas.
  operacion?: true
  // Solo 'cuenta' y 'apartado': % anual, mayor que 0 y hasta 100, 2 decimales.
  rendimiento?: number
  // Solo con `rendimiento`: hasta cuánto rinde (MXN normalizado, > 0); lo que
  // pase del tope no genera nada (la Cajita Turbo de Nu rinde hasta $25,000).
  tope?: string
  // Solo 'tarjeta': sus compras a meses (máximo 60). Los `saldos` de una
  // tarjeta son su deuda, que ya incluye lo que falta de estas compras.
  msi?: Msi[]
  // Solo 'tarjeta': lo anotado de su próximo pago, uno por corte (máximo 24).
  pagosCapturados?: PagoCapturado[]
  saldos: Saldo[]
}
export type Reparto = { cuentaId: string; porcentaje: number }[]
export type Finanzas = { cuentas: Cuenta[]; reparto?: Reparto }

const tipos: readonly string[] = ['cuenta', 'apartado', 'tarjeta']
const terminacionValida = /^\d{4}$/
const diaValido = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= 31
const mesValido = /^\d{4}-(0[1-9]|1[0-2])$/
const saldoMonto = /^\d{1,15}(\.\d{1,2})?$/
// Hasta 2 decimales con tolerancia: en coma flotante 1.1 * 100 no es 110 exacto.
const rendimientoValido = (r: unknown): r is number =>
  typeof r === 'number' && r > 0 && r <= 100 && Math.abs(Math.round(r * 100) - r * 100) < 1e-6
const MAX_MSI = 60
// Meses de una compra a meses: de 2 a 60 («Otro» en el formulario).
export const MAX_MESES = 60
export const MENSUALIDAD_OBLIGATORIA = 'Con intereses, anota la mensualidad que te da el banco.'
const MAX_PAGOS_CAPTURADOS = 24

export function saldoError(monto: string): string | null {
  return saldoMonto.test(monto) ? null : 'El saldo debe ser un número sin signo con hasta 2 decimales.'
}

// `normalizarMonto` vive en movimientos.ts (la usa `gastoManualError`).
export { normalizarMonto }

// The error of one typed balance, naming its account; null when it is blank
// (unchanged) or valid.
export function saldoCuentaError(nombre: string, texto: string): string | null {
  const monto = normalizarMonto(texto)
  if (!monto || saldoError(monto) === null) return null
  return `El saldo de ${nombre} debe ser un número sin signo con hasta 2 decimales, como 1,000.50.`
}

// Un tope de rendimiento guardado: monto normalizado mayor que 0.
const topeValido = (t: unknown): t is string => typeof t === 'string' && saldoError(t) === null && units(t) > 0n

// El error del tope de rendimiento tecleado, nombrando la cuenta; null si está
// vacío (sin tope) o es válido.
export function topeCuentaError(nombre: string, texto: string): string | null {
  const monto = normalizarMonto(texto)
  return !monto || topeValido(monto) ? null : topeMalo(nombre)
}
const topeMalo = (nombre: string) =>
  `El tope de rendimiento de ${nombre} debe ser un número mayor que 0 con hasta 2 decimales, como 25,000.00.`

// El rendimiento tecleado: "13%", " 13.5 " → número; vacío → null (no rinde);
// "13,5" o fuera de rango → 'invalido'.
export function normalizarRendimiento(texto: string): number | null | 'invalido' {
  const s = texto.replace(/\s/g, '').replace(/%$/, '')
  if (!s) return null
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(s)) return 'invalido'
  const r = Number(s)
  return rendimientoValido(r) ? r : 'invalido'
}

// Null cuando la compra a meses es válida; si no, el motivo para el formulario.
export function msiError(m: Omit<Msi, 'id'>): string | null {
  const concepto = m.concepto.trim()
  if (concepto.length < 1 || concepto.length > 60) return 'El concepto debe tener de 1 a 60 caracteres.'
  if (saldoError(m.monto) !== null) return 'El monto debe ser un número sin signo con hasta 2 decimales.'
  if (!Number.isInteger(m.meses) || m.meses < 2 || m.meses > MAX_MESES) return 'Los meses deben ser de 2 a 60.'
  if (!readDate(m.fecha)) return 'La fecha de compra no es válida.'
  if (!mesValido.test(m.primerMes)) return 'El primer mes no es válido.'
  if (m.intereses === true) {
    // Con intereses todas las mensualidades valen lo mismo: deben sumar al
    // menos el precio (el resto son los intereses).
    if (m.mensualidad === undefined) return MENSUALIDAD_OBLIGATORIA
    if (saldoError(m.mensualidad) !== null) return 'La mensualidad debe ser un número sin signo con hasta 2 decimales.'
    if (units(m.mensualidad) * BigInt(m.meses) < units(m.monto) || units(m.mensualidad) <= 0n)
      return 'Con intereses, las mensualidades deben sumar al menos el precio.'
  } else if (m.mensualidad !== undefined) {
    if (saldoError(m.mensualidad) !== null) return 'La mensualidad debe ser un número sin signo con hasta 2 decimales.'
    const cada = units(m.mensualidad)
    if (cada <= 0n || cada * BigInt(m.meses - 1) >= units(m.monto)) return 'La mensualidad no cuadra con el monto y los meses.'
  }
  return null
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
  if (
    c.tipo !== 'tarjeta' &&
    (c.terminacion !== undefined || c.corte !== undefined || c.limite !== undefined || c.primerCorte !== undefined)
  )
    return 'La terminación, el corte, el límite y el primer corte son solo de tarjetas.'
  if (c.terminacion !== undefined && !terminacionValida.test(c.terminacion))
    return 'La terminación debe tener 4 dígitos.'
  if (c.corte !== undefined && !diaValido(c.corte)) return 'El día de corte debe ser de 1 a 31.'
  if (c.limite !== undefined && !diaValido(c.limite)) return 'El día límite de pago debe ser de 1 a 31.'
  if (c.primerCorte !== undefined && !mesValido.test(c.primerCorte))
    return 'El primer corte debe ser un mes válido (AAAA-MM).'
  if (c.operacion && otras.some((o) => o.operacion)) return 'Solo una cuenta puede ser la de operación.'
  if (c.rendimiento !== undefined) {
    if (c.tipo === 'tarjeta') return 'El rendimiento es solo de cuentas y apartados.'
    if (!rendimientoValido(c.rendimiento))
      return 'El rendimiento debe ser mayor que 0 y hasta 100, con punto decimal y hasta 2 decimales, como 13.5.'
  }
  if (c.tope !== undefined) {
    if (c.tipo === 'tarjeta') return 'El tope de rendimiento es solo de cuentas y apartados.'
    if (c.rendimiento === undefined) return 'El tope de rendimiento necesita un rendimiento anual.'
    if (!topeValido(normalizarMonto(c.tope))) return topeMalo(nombre)
  }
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
    const s: Saldo = { mes: r.mes, fecha, monto: r.monto }
    // La hora de captura solo si es un instante ISO con zona del mismo día (en
    // México) que `fecha`, como la pone `conSaldos`; si no, se descarta.
    if (typeof r.capturado === 'string' && enMexico(r.capturado)?.fecha === fecha) s.capturado = r.capturado
    // One balance per month: the latest capture date wins (ties keep the first).
    const previo = porMes.get(r.mes)
    if (!previo || fecha > previo.fecha) porMes.set(r.mes, s)
  }
  return [...porMes.values()].sort((a, b) => a.mes.localeCompare(b.mes))
}

function readMsi(value: unknown): Msi[] {
  if (!Array.isArray(value)) return []
  const msi: Msi[] = []
  for (const raw of value) {
    if (msi.length >= MAX_MSI) break
    if (!raw || typeof raw !== 'object') continue
    const r = raw as Record<string, unknown>
    if (typeof r.id !== 'string' || !r.id || msi.some((m) => m.id === r.id)) continue
    if (typeof r.concepto !== 'string' || typeof r.monto !== 'string' || typeof r.meses !== 'number') continue
    if (typeof r.fecha !== 'string' || typeof r.primerMes !== 'string') continue
    const m: Msi = {
      id: r.id,
      concepto: r.concepto,
      monto: r.monto,
      meses: r.meses,
      fecha: r.fecha,
      primerMes: r.primerMes,
    }
    if (msiError(m) !== null) continue
    if (typeof r.movimientoId === 'string' && r.movimientoId) m.movimientoId = r.movimientoId
    // Con intereses (solo `true`) y una mensualidad que cuadra, se queda así.
    // Una compra con intereses sin mensualidad válida se queda SIN intereses
    // y sin mensualidad (precio entre meses): nunca se pierde la compra ni su
    // monto, y ninguna mensualidad sale en 0 o negativa. Sin intereses, una
    // mensualidad mala se descarta; la compra se queda.
    const mensualidad = typeof r.mensualidad === 'string' ? r.mensualidad : undefined
    if (r.intereses === true && msiError({ ...m, intereses: true, mensualidad }) === null) {
      m.mensualidad = mensualidad
      m.intereses = true
    } else if (r.intereses !== true && mensualidad !== undefined && msiError({ ...m, mensualidad }) === null)
      m.mensualidad = mensualidad
    msi.push(m)
  }
  return msi
}

// Ordena por corte y deja los 24 más recientes.
const recortarPagos = (pagos: PagoCapturado[]): PagoCapturado[] =>
  [...pagos].sort((a, b) => a.corte.localeCompare(b.corte)).slice(-MAX_PAGOS_CAPTURADOS)

function readPagosCapturados(value: unknown): PagoCapturado[] {
  if (!Array.isArray(value)) return []
  const porCorte = new Map<string, PagoCapturado>()
  for (const raw of value) {
    if (!raw || typeof raw !== 'object') continue
    const r = raw as Record<string, unknown>
    if (typeof r.corte !== 'string' || !mesValido.test(r.corte)) continue
    if (typeof r.monto !== 'string' || saldoError(r.monto) !== null) continue
    const fecha = readDate(r.fecha)
    if (!fecha) continue
    const p: PagoCapturado = { corte: r.corte, fecha, monto: r.monto }
    if (typeof r.capturado === 'string' && enMexico(r.capturado)?.fecha === fecha) p.capturado = r.capturado
    // Uno por corte: el último anotado gana.
    porCorte.set(r.corte, p)
  }
  return recortarPagos([...porCorte.values()])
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
      if (typeof r.primerCorte === 'string' && mesValido.test(r.primerCorte)) c.primerCorte = r.primerCorte
      const msi = readMsi(r.msi)
      if (msi.length) c.msi = msi
      const pagos = readPagosCapturados(r.pagosCapturados)
      if (pagos.length) c.pagosCapturados = pagos
    } else if (rendimientoValido(r.rendimiento)) {
      c.rendimiento = r.rendimiento
      // El tope solo tiene sentido con rendimiento; uno inválido se descarta.
      if (topeValido(r.tope)) c.tope = r.tope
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
// unchanged. Future months are rejected. Con `ahora` (ISO) y `fecha` igual a
// la fecha de `ahora` en México, el saldo guarda `capturado: ahora`.
export function conSaldos(
  f: Finanzas,
  mes: string,
  fecha: string,
  montos: Record<string, string>,
  hoy: string,
  ahora?: string,
): Finanzas {
  if (!mesValido.test(mes) || !readDate(fecha)) throw new Error('La fecha del saldo no es válida.')
  if (mes > hoy.slice(0, 7)) throw new Error('No puedes capturar saldos de meses futuros.')
  const conHora = ahora !== undefined && enMexico(ahora)?.fecha === fecha
  return {
    ...f,
    cuentas: f.cuentas.map((c) => {
      const monto = normalizarMonto(montos[c.id] ?? '')
      if (!monto) return c
      const error = saldoCuentaError(c.nombre, monto)
      if (error) throw new Error(error)
      const nuevo: Saldo = conHora ? { mes, fecha, monto, capturado: ahora } : { mes, fecha, monto }
      const saldos = [...c.saldos.filter((s) => s.mes !== mes), nuevo]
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

const mesAnterior = (mes: string) => {
  const i = Number(mes.slice(0, 4)) * 12 + Number(mes.slice(5, 7)) - 2
  return Math.floor(i / 12) + '-' + String((i % 12) + 1).padStart(2, '0')
}

// «+$X vs el mes pasado»: el Neto capturado de `mes` menos el del mes
// anterior, solo con saldos capturados (sin estimados) arrastrados como
// `saldoEn`, y solo con las cuentas y tarjetas que tienen valor en los dos
// meses: empezar a capturar una deuda no fabrica una caída y pagar una tarjeta
// no fabrica una ganancia. `nuevas`: las que solo tienen valor este mes. null
// si no hay ninguna comparable; `sinCapturas` si ninguna comparable tiene un
// saldo capturado en `mes` (el cambio saldría en 0 solo por el arrastre).
export function netoVsMesPasado(
  f: Finanzas,
  mes: string,
): { estado: 'cambio'; cambio: bigint; nuevas: number } | { estado: 'sinCapturas'; nuevas: number } | null {
  const antes = mesAnterior(mes)
  let cambio = 0n
  let comparables = 0
  let capturadas = 0
  let nuevas = 0
  for (const c of f.cuentas) {
    const ahora = saldoEn(c, mes)
    if (ahora === null) continue
    const previo = saldoEn(c, antes)
    if (previo === null) {
      nuevas++
      continue
    }
    comparables++
    if (c.saldos.some((s) => s.mes === mes)) capturadas++
    // Una tarjeta es deuda: resta del Neto.
    cambio += c.tipo === 'tarjeta' ? previo - ahora : ahora - previo
  }
  if (!comparables) return null
  if (!capturadas) return { estado: 'sinCapturas', nuevas }
  return { estado: 'cambio', cambio, nuevas }
}

// Lo que dice la línea junto a Neto; null si se oculta. El signo va en el
// texto, no solo en el color.
export function textoNetoVsMesPasado(
  r: ReturnType<typeof netoVsMesPasado>,
): { cambio: string; nota: string | null } | null {
  if (!r) return null
  const nota =
    r.nuevas === 0
      ? null
      : r.nuevas === 1
        ? '1 cuenta nueva no entra en la comparación'
        : r.nuevas + ' cuentas nuevas no entran en la comparación'
  if (r.estado === 'sinCapturas') return { cambio: 'Actualiza tus saldos para comparar', nota }
  if (r.cambio === 0n) return { cambio: 'Igual que el mes pasado', nota }
  return { cambio: (r.cambio > 0n ? '+' : '') + money(r.cambio, 'MXN') + ' vs el mes pasado', nota }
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
    if (datos.primerCorte !== undefined) limpia.primerCorte = datos.primerCorte
  }
  if (datos.operacion === true) limpia.operacion = true
  if (datos.tipo !== 'tarjeta' && datos.rendimiento !== undefined) limpia.rendimiento = datos.rendimiento
  if (datos.tipo !== 'tarjeta' && datos.tope !== undefined) limpia.tope = normalizarMonto(datos.tope)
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
  // Un saldo nunca se vuelve deuda ni al revés: al cambiar hacia o desde
  // tarjeta se borran los saldos y las compras a meses (la vista lo confirma).
  const pierde = pierdeHistorial(previa, limpia.tipo)
  const cuenta: Cuenta = { id, ...limpia, saldos: previa && !pierde ? previa.saldos : [] }
  if (previa?.tipo === 'tarjeta' && previa.msi && limpia.tipo === 'tarjeta') cuenta.msi = previa.msi
  if (previa?.tipo === 'tarjeta' && previa.pagosCapturados && limpia.tipo === 'tarjeta')
    cuenta.pagosCapturados = previa.pagosCapturados
  return { ...f, cuentas: previa ? f.cuentas.map((c) => (c.id === id ? cuenta : c)) : [...f.cuentas, cuenta] }
}

// True si pasar `previa` al tipo `tipo` cruza la frontera de las tarjetas
// (hacia o desde 'tarjeta') y tiene saldos, compras a meses o pagos anotados
// que se borrarían.
export function pierdeHistorial(previa: Cuenta | undefined, tipo: TipoCuenta): boolean {
  if (!previa || (previa.tipo === 'tarjeta') === (tipo === 'tarjeta')) return false
  return previa.saldos.length > 0 || !!previa.msi?.length || !!previa.pagosCapturados?.length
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

// La tarjeta `tarjetaId` para cambiar sus compras a meses (o lo anotado de su
// próximo pago); lanza `CuentaBorrada` si otra sesión ya la borró.
function tarjetaPara(f: Finanzas, tarjetaId: string, soloTarjetas = 'Las compras a meses son solo de tarjetas.'): Cuenta {
  const t = f.cuentas.find((c) => c.id === tarjetaId)
  if (!t) throw new CuentaBorrada()
  if (t.tipo !== 'tarjeta') throw new Error(soloTarjetas)
  return t
}

const conMsiDe = (f: Finanzas, tarjetaId: string, msi: Msi[]): Finanzas => ({
  ...f,
  cuentas: f.cuentas.map((c) => {
    if (c.id !== tarjetaId) return c
    const { msi: _, ...resto } = c
    return msi.length ? { ...resto, msi } : resto
  }),
})

// Agrega la compra a meses `id` de la tarjeta, o la edita conservando su lugar.
// El monto y la mensualidad se normalizan como un saldo; un dato inválido lanza
// el error del formulario.
export function conMsi(f: Finanzas, tarjetaId: string, id: string, datos: Omit<Msi, 'id'>): Finanzas {
  const t = tarjetaPara(f, tarjetaId)
  const m: Msi = {
    id,
    concepto: datos.concepto.trim(),
    monto: normalizarMonto(datos.monto),
    meses: datos.meses,
    fecha: datos.fecha,
    primerMes: datos.primerMes,
  }
  // Vacía o en blanco: sin mensualidad del banco (con intereses es un error).
  const mensualidad = normalizarMonto(datos.mensualidad ?? '')
  if (mensualidad) m.mensualidad = mensualidad
  if (datos.intereses === true) m.intereses = true
  const error = msiError(m)
  if (error) throw new Error(error)
  if (datos.movimientoId) m.movimientoId = datos.movimientoId
  const previas = t.msi ?? []
  if (previas.some((x) => x.id === id)) return conMsiDe(f, tarjetaId, previas.map((x) => (x.id === id ? m : x)))
  if (previas.length >= MAX_MSI) throw new Error('Una tarjeta puede tener hasta 60 compras a meses.')
  return conMsiDe(f, tarjetaId, [...previas, m])
}

// Guarda la compra a meses del formulario («Compras a meses» o «Fue a meses»)
// sobre lo guardado (`saveFinanzas`), sin duplicar: con `datos.movimientoId`,
// una compra ya ligada a ese aviso en cualquier tarjeta se actualiza (conserva
// su id si `id` es null, es decir, compra nueva en una pestaña vieja o un
// reintento) y cualquier otra ligada al mismo aviso se quita. La compra `id`
// guardada en otra tarjeta se mueve a `tarjetaId`. `idNuevo` es el id si no
// había ninguna. Lanza `CuentaBorrada` si la tarjeta ya no existe.
export function guardarMsi(
  f: Finanzas,
  tarjetaId: string,
  id: string | null,
  datos: Omit<Msi, 'id'>,
  idNuevo: string,
): Finanzas {
  tarjetaPara(f, tarjetaId)
  const ligadas = datos.movimientoId
    ? f.cuentas.flatMap((t) =>
        t.tipo === 'tarjeta' ? (t.msi ?? []).filter((m) => m.movimientoId === datos.movimientoId).map((m) => ({ t, m })) : [],
      )
    : []
  const final = id ?? (ligadas.find((l) => l.t.id === tarjetaId) ?? ligadas[0])?.m.id ?? idNuevo
  // Fuera: la misma compra en otra tarjeta (se mueve) y las demás ligadas al aviso.
  const fuera = f.cuentas.flatMap((t) =>
    t.tipo === 'tarjeta'
      ? (t.msi ?? [])
          .filter((m) => (m.id === final && t.id !== tarjetaId) || (m.id !== final && ligadas.some((l) => l.m === m)))
          .map((m) => ({ t: t.id, id: m.id }))
      : [],
  )
  return conMsi(fuera.reduce((g, x) => sinMsi(g, x.t, x.id), f), tarjetaId, final, datos)
}

export function sinMsi(f: Finanzas, tarjetaId: string, id: string): Finanzas {
  const t = tarjetaPara(f, tarjetaId)
  return conMsiDe(f, tarjetaId, (t.msi ?? []).filter((m) => m.id !== id))
}

const SOLO_TARJETAS_PAGO = 'Lo de tu próximo pago es solo de tarjetas.'

const conPagosDe = (f: Finanzas, tarjetaId: string, pagos: PagoCapturado[]): Finanzas => ({
  ...f,
  cuentas: f.cuentas.map((c) => {
    if (c.id !== tarjetaId) return c
    const { pagosCapturados: _, ...resto } = c
    return pagos.length ? { ...resto, pagosCapturados: pagos } : resto
  }),
})

// Anota lo que el banco dice del pago del periodo que cierra en el mes `corte`
// (reemplaza lo anotado para ese corte; se quedan los 24 cortes más recientes).
// El monto se normaliza como un saldo; uno inválido lanza un error que nombra
// la tarjeta. Con `ahora` (ISO) y `fecha` igual a la fecha de `ahora` en México,
// guarda `capturado: ahora` (misma regla que `conSaldos`).
export function conPagoCapturado(
  f: Finanzas,
  tarjetaId: string,
  pago: Omit<PagoCapturado, 'capturado'>,
  ahora?: string,
): Finanzas {
  const t = tarjetaPara(f, tarjetaId, SOLO_TARJETAS_PAGO)
  if (!mesValido.test(pago.corte)) throw new Error('El corte del pago no es válido.')
  if (!readDate(pago.fecha)) throw new Error('La fecha del pago no es válida.')
  const monto = normalizarMonto(pago.monto)
  if (saldoError(monto) !== null)
    throw new Error(
      `El próximo pago de ${t.nombre} debe ser un número sin signo con hasta 2 decimales, como 1,000.50.`,
    )
  const nuevo: PagoCapturado = { corte: pago.corte, fecha: pago.fecha, monto }
  if (ahora !== undefined && enMexico(ahora)?.fecha === pago.fecha) nuevo.capturado = ahora
  const otros = (t.pagosCapturados ?? []).filter((p) => p.corte !== pago.corte)
  return conPagosDe(f, tarjetaId, recortarPagos([...otros, nuevo]))
}

// Quita lo anotado para el corte `corte` de la tarjeta.
export function sinPagoCapturado(f: Finanzas, tarjetaId: string, corte: string): Finanzas {
  const t = tarjetaPara(f, tarjetaId, SOLO_TARJETAS_PAGO)
  return conPagosDe(f, tarjetaId, (t.pagosCapturados ?? []).filter((p) => p.corte !== corte))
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
  // La deuda de una tarjeta no es dinero: no adelanta el inicio de la gráfica.
  const primeros = f.cuentas.flatMap((c) => (c.tipo !== 'tarjeta' && c.saldos.length ? [c.saldos[0].mes] : []))
  if (!primeros.length) return []
  const primero = primeros.reduce((a, b) => (b < a ? b : a))
  return meses.filter((m) => m >= primero)
}

export function evolucion(f: Finanzas, meses: string[]): { mes: string; total: bigint }[] {
  return meses.map((mes) => ({ mes, total: resumen(f, mes).total }))
}

// La fecha desde la que cuentan los avisos para un saldo: la de captura, salvo
// que se capture después de su mes (entonces, el último día de ese mes).
export function fechaBase(s: Saldo): string {
  const y = +s.mes.slice(0, 4)
  const m = +s.mes.slice(5, 7)
  const ultimo = `${s.mes}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`
  return s.fecha < ultimo ? s.fecha : ultimo
}

// True si un aviso es posterior a un saldo capturado, o sea que el saldo aún
// no lo refleja. Si el saldo guarda la hora de captura, el aviso trae su
// instante y la base no se recortó al fin de su mes, se comparan instantes;
// si no, la fecha del aviso debe ser estrictamente posterior a la fecha base
// (un aviso del mismo día ya está en el saldo). Es la única regla: la usan
// cajitas, rendimiento y deuda.
export function avisoDespuesDelSaldo(aviso: { fecha: string; instante?: number | null }, s: Saldo): boolean {
  const base = fechaBase(s)
  if (s.capturado && typeof aviso.instante === 'number' && base === s.fecha) {
    const capturado = Date.parse(s.capturado)
    if (Number.isFinite(capturado)) return aviso.instante > capturado
  }
  return aviso.fecha > base
}

// Cajita de Nu: un apartado de Nu, por su institución o por su cuenta madre.
export function esCajitaNu(c: Cuenta, cuentas: Cuenta[]): boolean {
  if (c.tipo !== 'apartado') return false
  if (bancoTarjeta(c) === 'Nu') return true
  const madre = cuentas.find((o) => o.id === c.madre && o.tipo === 'cuenta')
  return !!madre && bancoTarjeta(madre) === 'Nu'
}

// El banco de una cuenta para pintarla (`bancoDe`): su institución o, si no
// se reconoce, la de su cuenta madre.
export function bancoDeCuenta(c: Cuenta, cuentas: Cuenta[]): ClaveBanco | null {
  const propio = bancoDe(c.institucion)
  if (propio || !c.madre) return propio
  const madre = cuentas.find((o) => o.id === c.madre && o.tipo === 'cuenta')
  return madre ? bancoDe(madre.institucion) : null
}

// La cuenta madre de un apartado; a una cajita de Nu sin madre le toca la única
// cuenta de Nu (con dos o ninguna, no se adivina).
export function madreDe(c: Cuenta, cuentas: Cuenta[]): Cuenta | null {
  const madre = c.madre ? cuentas.find((o) => o.id === c.madre && o.tipo === 'cuenta') : undefined
  if (madre) return madre
  if (!esCajitaNu(c, cuentas)) return null
  const nu = cuentas.filter((o) => o.tipo === 'cuenta' && bancoTarjeta(o) === 'Nu')
  return nu.length === 1 ? nu[0] : null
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
