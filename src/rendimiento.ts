// Saldo estimado de cuentas y apartados: el último saldo capturado más el
// rendimiento diario y los movimientos posteriores a su fecha base (cajitas de
// Nu contestadas y pagos a tarjeta con cuenta de origen resuelta,
// `pagosDeTarjeta`). Puro y probado; fechas
// AAAA-MM-DD, montos en millonésimas `bigint`. Es un estimado: usa la tasa
// actual para todo el tramo.
import { pendientesCajita } from './cajitas.ts'
import {
  avisoDespuesDelSaldo,
  esCajitaNu,
  fechaBase,
  madreDe,
  ultimoSaldo,
  type Cuenta,
  type Finanzas,
} from './finanzas.ts'
import { units } from './model.ts'
import type { Movimiento } from './movimientos.ts'
import { pagosDeTarjeta } from './tarjetas.ts'

export type EstadoSaldo = 'capturado' | 'estimado' | 'desactualizado'
export type Estimado = {
  monto: bigint
  base: string
  estado: EstadoSaldo
  rendimientoMes: bigint
  rendimiento30d: bigint
  enCero: boolean
  // La base es anterior a los avisos cargados: pudo haber movimientos que no
  // se ven. Se muestra como "estimado sin ajustes anteriores".
  sinAjustesAnteriores: boolean
}

const MS_DIA = 86_400_000
const utc = (f: string) => Date.UTC(+f.slice(0, 4), +f.slice(5, 7) - 1, +f.slice(8, 10))
const dias = (desde: string, hasta: string) => Math.max(0, Math.round((utc(hasta) - utc(desde)) / MS_DIA))

// AAAA-MM-DD del día anterior.
export const diaAnterior = (dia: string) => new Date(utc(dia) - MS_DIA).toISOString().slice(0, 10)

// Capitalización diaria de una tasa anual `r` (%) durante `dias` días.
export function factor(r: number, dias: number): number {
  return (1 + r / 36500) ** dias
}

// `monto` × factor, en millonésimas (el factor se redondea a 9 decimales).
const conFactor = (monto: bigint, f: number) => (monto * BigInt(Math.round(f * 1e9))) / 1_000_000_000n

// El saldo tras `n` días al `r`% anual. Sin `tope`, capitalización diaria de
// todo el saldo. Con `tope` (millonésimas), solo el tope rinde: mientras el
// saldo está debajo se capitaliza completo hasta el día en que lo alcanza; de
// ahí en adelante gana cada día lo mismo, lo que rinde el tope en un día. Es
// la única fórmula del paso de N días: la usan el saldo estimado, lo del mes
// y lo de los próximos 30 días.
function capitaliza(monto: bigint, r: number, n: number, tope?: bigint): bigint {
  if (n <= 0) return monto
  if (tope === undefined) return conFactor(monto, factor(r, n))
  let dia = 0
  // Debajo del tope: compuesto, contando los días hasta alcanzarlo.
  if (monto < tope) {
    while (dia < n && conFactor(monto, factor(r, dia + 1)) < tope) dia++
    if (dia === n) return conFactor(monto, factor(r, n))
    dia++
    monto = conFactor(monto, factor(r, dia))
  }
  const diario = conFactor(tope, factor(r, 1)) - tope
  return monto + BigInt(n - dia) * diario
}

// `instante`: el del aviso (ms epoch), para compararlo con la hora de captura.
type Evento = { fecha: string; instante?: number; delta: bigint }

// `avisosDesde` (AAAA-MM) es el primer mes de avisos cargados. Si la base es
// anterior al último día del mes previo, pudo haber avisos posteriores a ella
// que no se cargaron. Sin `avisosDesde`, se supone que están todos.
export function sinAjustesAnteriores(base: string, avisosDesde?: string): boolean {
  return avisosDesde !== undefined && dias(base, avisosDesde + '-01') > 1
}

// Una entrada por cuenta o apartado con saldo capturado hasta el mes de `hoy`
// (las tarjetas no). Solo cuentan los movimientos posteriores al saldo de cada
// cuenta (`avisoDespuesDelSaldo`: por instante si el saldo guarda su hora de
// captura, si no por fecha estrictamente posterior a la base) y hasta `hoy`. Un saldo que al cierre de
// un día quedaría debajo de 0 se deja en 0 y pasa a "desactualizado". Con `avisosDesde`, una
// base anterior a los avisos cargados es al menos "estimado" (ver
// `sinAjustesAnteriores`).
export function estimados(
  f: Finanzas,
  movs: Movimiento[],
  hoy: string,
  avisosDesde?: string,
): Map<string, Estimado> {
  const mes = hoy.slice(0, 7)
  const inicioMes = `${mes}-01`
  const eventos = new Map<string, Evento[]>()
  const agrega = (c: Cuenta | null | undefined, aviso: Movimiento | null, fecha: string, delta: bigint) => {
    if (!c) return
    const lista = eventos.get(c.id) ?? []
    lista.push({ fecha, instante: aviso?.instante, delta })
    eventos.set(c.id, lista)
  }
  for (const m of movs) {
    if (m.monto === null || m.fecha > hoy) continue
    if (m.clase === 'cajita' && m.tipo === 'cajita' && m.cajita) {
      const cajita = f.cuentas.find((c) => c.id === m.cajita && c.tipo === 'apartado')
      if (!cajita) continue
      const signo = m.direccion === 'salida' ? -1n : 1n
      agrega(cajita, m, m.fecha, signo * m.monto)
      agrega(madreDe(cajita, f.cuentas), m, m.fecha, -signo * m.monto)
    }
  }
  // A propósito, ningún gasto (`tipo` 'gasto') mueve el saldo estimado: ni los
  // de los avisos del banco ni los anotados a mano con una cuenta de débito
  // (así no hay asimetría entre unos y otros). Un gasto anotado a mano con una
  // tarjeta sí cuenta, pero en su deuda (`deudaTarjeta`), no aquí.
  // Cada pago a tarjeta resta una vez de la cuenta que pagó, en la fecha en que
  // salió el dinero (la del lado cuenta, o la del aviso de la tarjeta si solo
  // llegó ese). Sin cuenta deducible no toca ninguna.
  for (const p of pagosDeTarjeta(movs, f.cuentas).values())
    if (p.cuenta && p.fecha <= hoy) agrega(p.cuenta, p.ladoCuenta ?? p.ladoTarjeta, p.fecha, -p.monto)

  // Las cajitas de Nu y sus madres, para los pendientes sin contestar.
  const pendientes = pendientesCajita(movs, f, hoy)
  const deNu = new Set<string>()
  for (const c of f.cuentas) {
    if (!esCajitaNu(c, f.cuentas)) continue
    deNu.add(c.id)
    const madre = madreDe(c, f.cuentas)
    if (madre) deNu.add(madre.id)
  }

  const out = new Map<string, Estimado>()
  for (const c of f.cuentas) {
    if (c.tipo === 'tarjeta') continue
    const s = ultimoSaldo(c, mes)
    if (!s) continue
    const base = fechaBase(s)
    const r = c.rendimiento
    const tope = c.tope === undefined ? undefined : units(c.tope)
    let monto = units(s.monto)
    let rendimientoMes = 0n
    let interes = false
    let ajustes = false
    let enCero = false
    // Capitaliza de `desde` a `hasta`; lo generado desde el inicio del mes de
    // hoy cuenta en `rendimientoMes`.
    const crece = (desde: string, hasta: string) => {
      if (r === undefined || dias(desde, hasta) === 0) return
      interes = true
      if (desde < inicioMes && inicioMes < hasta) {
        monto = capitaliza(monto, r, dias(desde, inicioMes), tope)
        desde = inicioMes
      }
      const antes = monto
      monto = capitaliza(monto, r, dias(desde, hasta), tope)
      if (desde >= inicioMes) rendimientoMes += monto - antes
    }
    let cursor = base
    // El orden dentro de un día no siempre se conoce. Se aplica el neto de
    // cada día y el piso en 0 se revisa una vez por día. Un aviso del mismo
    // día de la base, posterior a la hora de captura, entra ese mismo día.
    const porDia = new Map<string, bigint>()
    for (const e of eventos.get(c.id) ?? []) {
      if (!avisoDespuesDelSaldo(e, s)) continue
      const dia = e.fecha < base ? base : e.fecha
      porDia.set(dia, (porDia.get(dia) ?? 0n) + e.delta)
    }
    for (const [fecha, delta] of [...porDia].sort((a, b) => a[0].localeCompare(b[0]))) {
      crece(cursor, fecha)
      cursor = fecha
      monto += delta
      ajustes = true
      if (monto < 0n) {
        monto = 0n
        enCero = true
      }
    }
    crece(cursor, hoy)
    const pendiente = deNu.has(c.id) && pendientes.some((m) => avisoDespuesDelSaldo(m, s))
    const anteriores = sinAjustesAnteriores(base, avisosDesde)
    out.set(c.id, {
      monto,
      base,
      estado: enCero || pendiente ? 'desactualizado' : interes || ajustes || anteriores ? 'estimado' : 'capturado',
      rendimientoMes,
      rendimiento30d: r === undefined ? 0n : capitaliza(monto, r, 30, tope) - monto,
      enCero,
      sinAjustesAnteriores: anteriores,
    })
  }
  return out
}

export type RendimientoDelDia = { total: bigint; cuentas: { id: string; nombre: string; monto: bigint }[] }

// Menos de un centavo no se cuenta.
const CENTAVO = 10_000n

// Lo que generaron en `dia` las cuentas y apartados con rendimiento. Es un
// estimado con el % que capturó el dueño. Solo cuentan los saldos de un mes
// hasta el de `dia` y con fecha base hasta `dia`. La base es el saldo estimado
// al cierre del día anterior (`estimados`: avisos posteriores al saldo, piso
// en $0), o el saldo mismo si su base es `dia`. Respeta el tope, como el
// estimado. De mayor a menor; sin las de menos de un centavo.
export function rendimientoDelDia(f: Finanzas, movs: Movimiento[], dia: string): RendimientoDelDia {
  const mes = dia.slice(0, 7)
  const hasta: Finanzas = {
    ...f,
    cuentas: f.cuentas.map((c) => ({ ...c, saldos: c.saldos.filter((s) => s.mes <= mes && fechaBase(s) <= dia) })),
  }
  const alCierre = estimados(hasta, movs, diaAnterior(dia))
  const cuentas: RendimientoDelDia['cuentas'] = []
  for (const c of hasta.cuentas) {
    const r = c.rendimiento
    if (c.tipo === 'tarjeta' || r === undefined || !(r > 0)) continue
    const s = ultimoSaldo(c, mes)
    if (!s) continue
    const base = fechaBase(s) === dia ? units(s.monto) : alCierre.get(c.id)?.monto
    if (base === undefined) continue
    const monto = capitaliza(base, r, 1, c.tope === undefined ? undefined : units(c.tope)) - base
    if (monto >= CENTAVO) cuentas.push({ id: c.id, nombre: c.nombre, monto })
  }
  cuentas.sort((a, b) => (a.monto === b.monto ? 0 : a.monto > b.monto ? -1 : 1))
  return { total: cuentas.reduce((t, c) => t + c.monto, 0n), cuentas }
}
