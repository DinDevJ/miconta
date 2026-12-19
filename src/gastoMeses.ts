// «¿A meses?» en «Agregar gasto» y en el detalle de un gasto con tarjeta: la
// compra a meses (`Msi`) que se crea junto con el gasto, YA LIGADA a él
// (`movimientoId` = id del gasto). Puro y probado; la escritura vive en
// `GastoDialog.tsx` (fila de Appwrite → prefs por `guardarFinanzas`).
//
// Una compra a meses se busca y se guarda por su `movimientoId` (upsert): una
// ya ligada a ese gasto se actualiza (en su lugar, o se mueve si el gasto
// cambió de tarjeta), nunca se agrega otra. Reintentar es seguro.
import { CuentaBorrada, MAX_MESES, MENSUALIDAD_OBLIGATORIA, conMsi, msiError, normalizarMonto, saldoError, sinMsi, type Cuenta, type Finanzas, type Msi } from './finanzas.ts'
import { primerMesPropuesto } from './deuda.ts'
import { message, money, monthLabel, units } from './model.ts'
import { aCentavos } from './flujo.ts'
import type { Movimiento } from './movimientos.ts'
import { bancoTarjeta, costoMsi, esDeLaTarjeta, mensualidades } from './tarjetas.ts'

export type TipoMeses = 'contado' | 'sin' | 'con'

// Lo que se elige en el formulario. `meses`: uno de `MESES_COMUNES` (texto),
// 'otro' (entonces cuenta `otro`) o '' (sin elegir).
export type PlanMeses = { tipo: TipoMeses; meses: string; otro: string; mensualidad: string }

export const MESES_COMUNES = [3, 6, 9, 12, 18, 24] as const

export const DE_CONTADO: PlanMeses = { tipo: 'contado', meses: '', otro: '', mensualidad: '' }

// Lo que se guarda del gasto en su compra a meses.
export type GastoParaMeses = { monto: string; comercio: string; fecha: string }

// El número de meses elegido; null si falta o no es un entero de 2 a 60.
export function mesesDelPlan(p: PlanMeses): number | null {
  const texto = p.meses === 'otro' ? p.otro.trim() : p.meses
  if (!/^\d{1,2}$/.test(texto)) return null
  const n = Number(texto)
  return n >= 2 && n <= MAX_MESES ? n : null
}

// La compra a meses (sin id ni `movimientoId`) del gasto `g` con el plan `p`
// en la tarjeta `t`: concepto = comercio, monto = el del gasto, primer mes =
// el corte que cierra el periodo de la compra (`primerMesPropuesto`), salvo
// `primerMes` dado (el que ya tenía la compra guardada). null de contado o
// sin meses válidos.
export function compraDelGasto(
  p: PlanMeses,
  g: GastoParaMeses,
  t: Cuenta,
  primerMes?: string,
): Omit<Msi, 'id' | 'movimientoId'> | null {
  const meses = mesesDelPlan(p)
  if (p.tipo === 'contado' || meses === null) return null
  const mensualidad = normalizarMonto(p.mensualidad)
  return {
    concepto: g.comercio.trim().slice(0, 60).trim(),
    monto: normalizarMonto(g.monto),
    meses,
    fecha: g.fecha,
    primerMes: primerMes ?? primerMesPropuesto(t, g.fecha),
    ...(mensualidad ? { mensualidad } : {}),
    ...(p.tipo === 'con' ? { intereses: true as const } : {}),
  }
}

// Null si el plan sirve (o es de contado); si no, el motivo. Se revisa después
// de los datos del gasto (`gastoManualError`), que dan concepto, monto y fecha.
export function planError(p: PlanMeses, g: GastoParaMeses, t: Cuenta): string | null {
  if (p.tipo === 'contado') return null
  if (mesesDelPlan(p) === null)
    return p.meses === 'otro' ? 'Los meses deben ser de 2 a 60.' : 'Elige a cuántos meses.'
  if (p.tipo === 'con' && !normalizarMonto(p.mensualidad)) return MENSUALIDAD_OBLIGATORIA
  const compra = compraDelGasto(p, g, t)
  return compra ? msiError(compra) : null
}

// «$1,234.50» (todo es MXN; sin repetir «MXN» en cada cifra de una línea).
const mxn = (v: bigint) => money(aCentavos(v), 'MXN').replace(/ MXN$/, '')

// La compra mínima para validar y calcular el plan `p` con el monto `monto`
// (ya normalizado) y `meses` válidos.
const compraDePrueba = (p: PlanMeses, monto: string, meses: number): Omit<Msi, 'id'> => {
  const mensualidad = normalizarMonto(p.mensualidad)
  return {
    concepto: 'x',
    monto,
    meses,
    fecha: '2000-01-01',
    primerMes: '2000-01',
    ...(mensualidad ? { mensualidad } : {}),
    ...(p.tipo === 'con' ? { intereses: true as const } : {}),
  }
}

// El resumen en vivo: «N mensualidades de $X · total $T · intereses $I» (con
// intereses) o «N mensualidades de ~$X» (sin intereses: la última puede
// variar unos centavos). null si aún no hay con qué calcular o si el plan no
// sirve (`msiError`: p. ej. una mensualidad del banco que no cuadra).
export function resumenPlan(p: PlanMeses, montoTexto: string): string | null {
  const meses = mesesDelPlan(p)
  const monto = normalizarMonto(montoTexto)
  if (p.tipo === 'contado' || meses === null || saldoError(monto) !== null || units(monto) <= 0n) return null
  const compra = compraDePrueba(p, monto, meses)
  if (msiError(compra) !== null) return null
  const m = { ...compra, id: '' }
  if (p.tipo === 'con') {
    const c = costoMsi(m)
    return `${meses} mensualidades de ${mxn(units(compra.mensualidad ?? '0'))} · total ${mxn(c.total)} · intereses ${mxn(c.intereses)}`
  }
  const cada = compra.mensualidad ? units(compra.mensualidad) : mensualidades(m)[0].monto
  return `${meses} mensualidades de ~${mxn(cada)}`
}

// El texto en vivo bajo los campos de meses: el resumen (`resumenPlan`) o, si
// aún no se puede, lo que de verdad falta (sin pedir lo que ya está escrito):
// los meses, el monto, la mensualidad con intereses o el motivo por el que
// el plan no sirve (`msiError`). '' de contado.
export function textoEnVivo(p: PlanMeses, montoTexto: string): string {
  if (p.tipo === 'contado') return ''
  const resumen = resumenPlan(p, montoTexto)
  if (resumen) return resumen
  const meses = mesesDelPlan(p)
  if (meses === null)
    return p.meses === 'otro' && p.otro.trim() ? 'Los meses deben ser de 2 a 60.' : 'Elige a cuántos meses para ver las mensualidades.'
  const monto = normalizarMonto(montoTexto)
  if (saldoError(monto) !== null || units(monto) <= 0n) return 'Anota el monto para ver las mensualidades.'
  if (p.tipo === 'con' && !normalizarMonto(p.mensualidad)) return 'Anota la mensualidad para ver el total y los intereses.'
  return msiError(compraDePrueba(p, monto, meses)) ?? ''
}

// En qué corte cae la primera mensualidad (se cambia después en «Compras a meses»).
export function textoPrimerCorte(t: Cuenta, fecha: string, primerMes?: string): string {
  const mes = primerMes ?? primerMesPropuesto(t, fecha)
  return t.corte === undefined
    ? `La primera mensualidad cae en ${monthLabel(mes)}; puedes cambiarlo en «Compras a meses».`
    : `La primera mensualidad cae en el corte de ${monthLabel(mes)}; puedes cambiarlo en «Compras a meses».`
}

// El plan de una compra guardada (para precargar el formulario).
export function planDeMsi(m: Msi): PlanMeses {
  const comun = (MESES_COMUNES as readonly number[]).includes(m.meses)
  return {
    tipo: m.intereses ? 'con' : 'sin',
    meses: comun ? String(m.meses) : 'otro',
    otro: comun ? '' : String(m.meses),
    mensualidad: m.mensualidad ?? '',
  }
}

// La compra a meses ligada a `movimientoId`, en cualquier tarjeta; null si no hay.
export function msiDelMovimiento(cuentas: Cuenta[], movimientoId: string): { tarjeta: Cuenta; msi: Msi } | null {
  for (const t of cuentas) {
    if (t.tipo !== 'tarjeta') continue
    const msi = t.msi?.find((m) => m.movimientoId === movimientoId)
    if (msi) return { tarjeta: t, msi }
  }
  return null
}

// «A meses: 12 × $1,000.00 (con intereses)»; con «~» si las mensualidades no
// son todas iguales (sin intereses, la última se ajusta al precio).
export function textoAMeses(m: Msi): string {
  const ks = mensualidades(m)
  const cada = ks[0].monto
  const aprox = ks.some((k) => k.monto !== cada) ? '~' : ''
  return `A meses: ${m.meses} × ${aprox}${mxn(cada)} (${m.intereses ? 'con' : 'sin'} intereses)`
}

// La compra a meses del gasto `movimientoId`: con `destino`, la crea o la
// actualiza (upsert por `movimientoId`) en `destino.tarjetaId`; con null, la
// quita. Se aplica a lo guardado (`saveFinanzas`), así que un reintento no
// duplica: la compra ligada a ese gasto se reemplaza, en su lugar si sigue en
// la misma tarjeta, y se mueve si el gasto cambió de tarjeta (conserva su id).
// Cualquier otra compra ligada al mismo gasto se quita. El primer mes se
// conserva si la tarjeta es la misma y la fecha nueva cae en el mismo corte
// que la guardada; si no, se recalcula. `idNuevo` es el id si no había una.
// Lanza `CuentaBorrada` si la tarjeta ya no existe, o el error del formulario.
export function conMsiDeGasto(
  f: Finanzas,
  movimientoId: string,
  destino: { tarjetaId: string; plan: PlanMeses; gasto: GastoParaMeses } | null,
  idNuevo: string,
): Finanzas {
  const ligadas = f.cuentas.flatMap((t) =>
    t.tipo === 'tarjeta' ? (t.msi ?? []).filter((m) => m.movimientoId === movimientoId).map((msi) => ({ t, msi })) : [],
  )
  if (!destino) return ligadas.reduce((g, l) => sinMsi(g, l.t.id, l.msi.id), f)
  const t = f.cuentas.find((c) => c.id === destino.tarjetaId)
  if (!t) throw new CuentaBorrada()
  if (t.tipo !== 'tarjeta') throw new Error('Las compras a meses son solo de tarjetas.')
  const previa = ligadas.find((l) => l.t.id === t.id) ?? ligadas[0]
  const mismoCorte =
    previa !== undefined &&
    previa.t.id === t.id &&
    primerMesPropuesto(t, previa.msi.fecha) === primerMesPropuesto(t, destino.gasto.fecha)
  const compra = compraDelGasto(destino.plan, destino.gasto, t, mismoCorte ? previa.msi.primerMes : undefined)
  if (!compra) throw new Error(planError(destino.plan, destino.gasto, t) ?? 'Elige a cuántos meses.')
  const id = previa?.msi.id ?? idNuevo
  // Las demás ligadas (y la previa si cambió de tarjeta) se quitan primero.
  const sinOtras = ligadas
    .filter((l) => !(l.t.id === t.id && l.msi.id === id))
    .reduce((g, l) => sinMsi(g, l.t.id, l.msi.id), f)
  return conMsi(sinOtras, t.id, id, { ...compra, movimientoId })
}

// Lo que dice el diálogo cuando la fila del gasto se guardó y la compra a meses
// no. Con la tarjeta borrada en otra sesión no hay reintento posible: se dice
// cómo seguir.
export const errorCompraMeses = (err: unknown): string =>
  'El gasto se guardó, pero no pude guardar la compra a meses: ' +
  (err instanceof CuentaBorrada
    ? 'la tarjeta se borró en otra sesión. Para ponerlo a meses, ábrelo y elige otra tarjeta.'
    : message(err))

// Lo mismo al eliminar el gasto.
export const errorBorrarMeses = (err: unknown): string =>
  'El gasto se eliminó, pero no pude borrar su compra a meses: ' + message(err)

// Las tarjetas que pueden ser la del gasto con tarjeta `m` para «Fue a
// meses»: la de su `cuentaId` (anotado a mano) o las que `esDeLaTarjeta`
// acepta (aviso del banco: mismo banco y terminación; sin terminación, solo si
// es la única tarjeta de su banco). El que llama decide: una sola → esa;
// varias o ninguna → que el dueño elija.
export function tarjetasDelGasto(cuentas: Cuenta[], m: Movimiento): Cuenta[] {
  const tarjetas = cuentas.filter((c) => c.tipo === 'tarjeta')
  return tarjetas.filter((t) => {
    const banco = bancoTarjeta(t)
    const unica = banco !== null && tarjetas.filter((o) => bancoTarjeta(o) === banco).length === 1
    return esDeLaTarjeta(m, t, unica)
  })
}

// Si el gasto `m` puede ser una compra a meses: un gasto con tarjeta con
// monto, y no de débito (BBVA «Compra con TDD» sale de la cuenta).
export const puedeSerAMeses = (m: Movimiento): boolean =>
  m.tipo === 'gasto' && m.medio === 'tarjeta' && m.monto !== null && !m.debito
