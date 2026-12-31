// Calendario de gastos tipo GitHub (Finanzas, «Tus gastos por día»): un año de
// días coloreados por lo gastado según los avisos del celular, más los
// próximos pagos de tarjetas, del SAT y de los préstamos que hizo el dueño, y
// los días de corte de las tarjetas. Puro y probado; fechas AAAA-MM-DD en
// UTC, montos en millonésimas `bigint`.
import type { Receipt } from './api.ts'
import type { Cuenta } from './finanzas.ts'
import { aCentavos, satPagado } from './flujo.ts'
import { antesDeAlta, defaultDue, fechaLarga, fullDate } from './inicio.ts'
import type { Movimiento } from './movimientos.ts'
import { estadoPrestamo, tablaPagos, type Prestamo } from './prestamos.ts'
import { cortesEntre, fechasLimiteEntre, limiteDelCorte } from './tarjetas.ts'

export const SEMANAS_PASADAS = 53
// Mínimo de semanas futuras; la rejilla se alarga hasta el fin del mes
// siguiente para que se vean todos los pagos del próximo mes.
export const SEMANAS_FUTURAS = 5

const MS_DIA = 86_400_000
const utc = (f: string) => Date.UTC(+f.slice(0, 4), +f.slice(5, 7) - 1, +f.slice(8, 10))
const sumaDias = (f: string, n: number) => new Date(utc(f) + n * MS_DIA).toISOString().slice(0, 10)
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']

// Las semanas después de la de `hoy`: al menos 5 y hasta cubrir el último día
// del mes siguiente.
export function semanasFuturas(hoy: string): number {
  const lunes = sumaDias(hoy, -((new Date(utc(hoy)).getUTCDay() + 6) % 7))
  const y = +hoy.slice(0, 4), m = +hoy.slice(5, 7)
  const finSiguiente = new Date(Date.UTC(y, m + 1, 0)).toISOString().slice(0, 10)
  const semanas = Math.floor((utc(finSiguiente) - utc(lunes)) / MS_DIA / 7)
  return Math.max(SEMANAS_FUTURAS, semanas)
}

// Columnas = semanas de lunes a domingo: 53 hasta la de `hoy` (incluida) y las
// de `semanasFuturas` después.
export function rejilla(hoy: string): string[][] {
  const lunes = sumaDias(hoy, -((new Date(utc(hoy)).getUTCDay() + 6) % 7))
  const inicio = sumaDias(lunes, -7 * (SEMANAS_PASADAS - 1))
  return Array.from({ length: SEMANAS_PASADAS + semanasFuturas(hoy) }, (_, s) =>
    Array.from({ length: 7 }, (_, d) => sumaDias(inicio, s * 7 + d)),
  )
}

// El mes (AAAA-MM) del primer día de la rejilla: desde ahí deben cargarse los
// avisos para que ningún día de la rejilla quede «Sin datos».
export const mesInicialAvisos = (hoy: string) => rejilla(hoy)[0][0].slice(0, 7)

// Lo gastado por día entre `desde` y `hasta` (inclusive): solo movimientos
// `gasto` con monto. Las facturas no entran (se contarían dos veces), ni
// traspasos, pagos de tarjeta, cajitas, impuestos, ignorados o por revisar.
export function gastosPorDia(
  movs: Movimiento[],
  desde: string,
  hasta: string,
): Map<string, { monto: bigint; gastos: Movimiento[] }> {
  const out = new Map<string, { monto: bigint; gastos: Movimiento[] }>()
  for (const m of movs) {
    if (m.tipo !== 'gasto' || m.monto === null) continue
    if (m.fecha < desde || m.fecha > hasta) continue
    const d = out.get(m.fecha) ?? { monto: 0n, gastos: [] }
    d.monto += m.monto
    d.gastos.push(m)
    out.set(m.fecha, d)
  }
  return out
}

export type Nivel = 0 | 1 | 2 | 3 | 4

// El nivel de cada monto según los cuartiles de los días con gasto (rango más
// cercano): 0 sin gasto; con menos de 4 días con gasto, todos son nivel 2.
export function nivelesPorCuartil(montos: bigint[]): (monto: bigint) => Nivel {
  const orden = montos.filter((m) => m > 0n).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
  const n = orden.length
  if (n < 4) return (m) => (m > 0n ? 2 : 0)
  const q = [1, 2, 3].map((k) => orden[Math.ceil((k * n) / 4) - 1])
  return (m) => (m <= 0n ? 0 : m <= q[0] ? 1 : m <= q[1] ? 2 : m <= q[2] ? 3 : 4)
}

// Las claves `id|fechaLimite` de los periodos sin nada que pagar: los de
// `proximosPagos` con monto 0 (ya pagados o sin compras). Su fecha límite no se
// marca, igual que «Por pagar en <mes>» pasa al pago siguiente de esa tarjeta.
// Un pago `sinDatos` (banco sin avisos de compras y nada anotado) no está
// pagado: su fecha sí se marca.
export const periodosSinPago = (
  pagos: { tarjeta: { id: string }; monto: bigint; fechaLimite: string; sinDatos?: boolean }[],
) => new Set(pagos.filter((p) => p.monto === 0n && !p.sinDatos).map((p) => p.tarjeta.id + '|' + p.fechaLimite))

// Las fechas límite (`marcas`) y los días de corte (`cortes`) de cada tarjeta
// con día de corte y de pago entre `desde` y `hasta` (fecha → nombres; cada
// corte lleva la fecha límite de su periodo, que puede caer fuera). Las
// fechas límite, menos las de `sinPago` (ver `periodosSinPago`); los cortes se
// marcan siempre (el periodo recibe compras hasta ese día), salvo los
// anteriores a `primerCorte`. Las demás tarjetas se cuentan en `sinDiaDePago`.
export function marcasTarjetas(
  cuentas: Cuenta[],
  desde: string,
  hasta: string,
  sinPago: Set<string> = new Set(),
): { marcas: Map<string, string[]>; cortes: Map<string, Corte[]>; sinDiaDePago: number } {
  const marcas = new Map<string, string[]>()
  const cortes = new Map<string, Corte[]>()
  let sinDiaDePago = 0
  for (const t of cuentas) {
    if (t.tipo !== 'tarjeta') continue
    if (t.corte === undefined || t.limite === undefined) {
      sinDiaDePago++
      continue
    }
    for (const f of fechasLimiteEntre(t, desde, hasta)) {
      if (sinPago.has(t.id + '|' + f)) continue
      marcas.set(f, [...(marcas.get(f) ?? []), t.nombre])
    }
    for (const f of cortesEntre(t, desde, hasta))
      cortes.set(f, [...(cortes.get(f) ?? []), { nombre: t.nombre, limite: limiteDelCorte(t, f) }])
  }
  return { marcas, cortes, sinDiaDePago }
}

export type Corte = { nombre: string; limite: string }

export type PagoSat = {
  // El mes por pagar de `useProximoPago` y su acuse, si hay.
  month: string
  receipt?: Receipt
  fechaAlta: string
  // Lo que da `useProximoPago` para ese mes: `summary.total` y `reason`. Sin
  // marca si hay motivo (sin datos del mes) o si el total es $0 en un mes que
  // ya terminó (saldo a favor o nada que pagar); en el mes en curso el total
  // aún puede subir, así que se marca.
  total?: bigint | null
  motivo?: string | null
}

// Los pagos al SAT entre `desde` y `hasta`: el del mes de `useProximoPago`
// (fecha del acuse o, sin ella, el 17 del mes siguiente, `aproximada`) y el del
// mes que sigue, que puede caer en la ventana (dos días 17). Ese otro mes aún
// no termina, así que no tiene acuse. Sin marca si el mes es anterior a la
// fecha de alta, si su acuse ya está pagado (`satPagado`) o, solo el de
// `useProximoPago`, si no hay nada que pagar (ver `PagoSat`). `hoy` dice si
// ese mes sigue en curso; si va en $0, la marca lleva `ceros` («Declaración
// al SAT (por ahora $0)», como Inicio dice «al corriente»).
export type MarcaSat = { fecha: string; aproximada: boolean; ceros: boolean }

export function marcasSat(
  sat: PagoSat,
  desde: string,
  hasta: string,
  hoy: string = desde,
): MarcaSat[] {
  const siguiente = defaultDue(sat.month).slice(0, 7)
  const out: MarcaSat[] = []
  const meses: [string, Receipt | undefined][] = [
    [sat.month, sat.receipt],
    [siguiente, undefined],
  ]
  const nadaQuePagar = !!sat.motivo || (sat.total === 0n && sat.month < hoy.slice(0, 7))
  for (const [month, receipt] of meses) {
    if (antesDeAlta(month, sat.fechaAlta)) continue
    if (month === sat.month && nadaQuePagar) continue
    if (receipt && satPagado(receipt)) continue
    const fecha = receipt?.dueDate || defaultDue(month)
    // El mes en curso en $0: se declara, pero por ahora no hay nada que pagar.
    const ceros = month === sat.month && sat.total === 0n && month === hoy.slice(0, 7)
    if (fecha >= desde && fecha <= hasta) out.push({ fecha, aproximada: !receipt?.dueDate, ceros })
  }
  return out
}

export type PagoPrestamo = { persona: string; monto: bigint }

// Los pagos sin marcar de cada préstamo no liquidado con fecha de hoy al
// último día de la rejilla (un pago atrasado no se marca: las marcas son de
// hoy en adelante, como las de las tarjetas), por fecha y en el orden de los
// préstamos. El monto es el de la fila de la tabla.
export function marcasPrestamos(prestamos: Prestamo[], hoy: string, hasta: string): Map<string, PagoPrestamo[]> {
  const out = new Map<string, PagoPrestamo[]>()
  for (const p of prestamos) {
    if (estadoPrestamo(p, hoy).liquidado) continue
    const marcados = new Set(p.pagos.map((x) => x.no))
    for (const f of tablaPagos(p)) {
      if (marcados.has(f.no) || f.fecha < hoy || f.fecha > hasta) continue
      out.set(f.fecha, [...(out.get(f.fecha) ?? []), { persona: p.persona, monto: f.pago }])
    }
  }
  return out
}

export type Dia = {
  fecha: string
  // `pasado` incluye hoy; `sinDatos`, un día antes de los avisos cargados o
  // del primer aviso.
  estado: 'pasado' | 'futuro' | 'sinDatos'
  hoy: boolean
  monto: bigint
  gastos: Movimiento[]
  nivel: Nivel
  // Tarjetas que toca pagar ese día y tarjetas que cortan ese día.
  pagos: string[]
  cortes: Corte[]
  // Pagos de préstamos que tocan ese día (sin marcar como pagados).
  prestamos: PagoPrestamo[]
  sat: null | { aproximada: boolean; ceros: boolean }
}

export type Calendario = {
  semanas: Dia[][]
  // Etiqueta de mes sobre la columna de la primera semana (por su lunes) de cada mes.
  meses: { mes: string; etiqueta: string; columna: number; semanas: number }[]
  desde: string
  hasta: string
  sinDiaDePago: number
  primerAviso: string | null
}

// Todo el calendario. `cargadoDesde` (AAAA-MM-DD) es el primer día de los
// avisos cargados; un día anterior a él o al primer aviso cargado es «Sin
// datos» (sin avisos, hoy es el primer día con datos). Las marcas de pago van
// de hoy al último día de la rejilla, igual que los cortes; `sinPago`, de
// `periodosSinPago`. Los pagos de préstamos, de `marcasPrestamos`.
export function calendario(o: {
  hoy: string
  movs: Movimiento[]
  cargadoDesde: string
  cuentas: Cuenta[]
  sat: PagoSat | null
  sinPago?: Set<string>
  prestamos?: Prestamo[]
}): Calendario {
  const fechas = rejilla(o.hoy)
  const desde = fechas[0][0]
  const hasta = fechas[fechas.length - 1][6]
  const gastos = gastosPorDia(o.movs, desde > o.cargadoDesde ? desde : o.cargadoDesde, o.hoy)
  const nivel = nivelesPorCuartil([...gastos.values()].map((g) => g.monto))
  const { marcas, cortes, sinDiaDePago } = marcasTarjetas(o.cuentas, o.hoy, hasta, o.sinPago)
  const prestamos = marcasPrestamos(o.prestamos ?? [], o.hoy, hasta)
  const sat = new Map((o.sat ? marcasSat(o.sat, o.hoy, hasta, o.hoy) : []).map((s) => [s.fecha, s]))
  // Lo anotado a mano no es un aviso: no adelanta el inicio de los datos.
  const primerAviso = o.movs.reduce<string | null>(
    (p, m) =>
      m.manual || m.fecha < o.cargadoDesde || m.fecha > o.hoy || (p !== null && p <= m.fecha) ? p : m.fecha,
    null,
  )
  const inicioDatos = primerAviso ?? o.hoy
  const semanas = fechas.map((semana) =>
    semana.map((fecha): Dia => {
      const g = gastos.get(fecha)
      const s = sat.get(fecha)
      return {
        fecha,
        // Un día antes de los avisos con un gasto (anotado a mano) sí tiene datos.
        estado: fecha > o.hoy ? 'futuro' : fecha < inicioDatos && !g ? 'sinDatos' : 'pasado',
        hoy: fecha === o.hoy,
        monto: g?.monto ?? 0n,
        gastos: g?.gastos ?? [],
        nivel: nivel(g?.monto ?? 0n),
        pagos: marcas.get(fecha) ?? [],
        cortes: cortes.get(fecha) ?? [],
        prestamos: prestamos.get(fecha) ?? [],
        sat: s ? { aproximada: s.aproximada, ceros: s.ceros } : null,
      }
    }),
  )
  const meses: Calendario['meses'] = []
  fechas.forEach((semana, columna) => {
    const mes = semana[0].slice(0, 7)
    const ultimo = meses[meses.length - 1]
    if (ultimo?.mes === mes) ultimo.semanas++
    else meses.push({ mes, etiqueta: MESES[+mes.slice(5, 7) - 1], columna, semanas: 1 })
  })
  return { semanas, meses, desde, hasta, sinDiaDePago, primerAviso }
}

// «jueves 17 de diciembre de 2026».
export const etiquetaDia = fechaLarga

// $1,240 o $1,240.50: al centavo, sin «.00» ni «MXN».
export function montoCorto(v: bigint): string {
  const c = aCentavos(v) / 10_000n
  const enteros = String(c / 100n).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  const centavos = c % 100n
  return '$' + enteros + (centavos === 0n ? '' : '.' + String(centavos).padStart(2, '0'))
}

// «4 feb».
const diaCorto = (f: string) => `${+f.slice(8, 10)} ${MESES[+f.slice(5, 7) - 1]}`

// «A», «A y B», «A, B y C».
const enLista = (xs: string[]) => (xs.length < 2 ? xs.join('') : xs.slice(0, -1).join(', ') + ' y ' + xs[xs.length - 1])

// Lo que se dice de un día debajo de su fecha: lo gastado (días pasados y
// hoy), «Sin gastos» o «Sin datos», los pagos que tocan (tarjetas, préstamos
// y SAT) y los cortes. Un día futuro sin pagos ni cortes no dice nada.
export function lineasDia(d: Dia): string[] {
  const out: string[] = []
  if (d.estado === 'sinDatos') out.push('Sin datos')
  else if (d.estado === 'pasado')
    out.push(
      d.gastos.length
        ? `Gastaste ${montoCorto(d.monto)} · ${d.gastos.length} ${d.gastos.length === 1 ? 'gasto' : 'gastos'}`
        : 'Sin gastos',
    )
  if (d.pagos.length) out.push('Toca pagar: ' + enLista(d.pagos))
  for (const p of d.prestamos) out.push(`Préstamo: ${p.persona} ${montoCorto(p.monto)}`)
  if (d.sat)
    out.push(
      (d.sat.ceros ? 'Declaración al SAT (por ahora $0)' : 'Pago al SAT') +
        (d.sat.aproximada ? ' (si es inhábil, el siguiente día hábil)' : ''),
    )
  if (d.cortes.length) {
    // Los que comparten fecha límite van juntos: «A y B (pago límite 3 feb)».
    const porLimite = new Map<string, string[]>()
    for (const c of d.cortes) porLimite.set(c.limite, [...(porLimite.get(c.limite) ?? []), c.nombre])
    const grupos = [...porLimite].map(([limite, nombres]) => `${enLista(nombres)} (pago límite ${diaCorto(limite)})`)
    out.push('Corte: ' + grupos.join('; '))
  }
  return out
}

// La nota fija bajo el calendario.
export function notaAvisos(primerAviso: string | null): string {
  return (
    'Cuenta los gastos que llegan por avisos del celular' +
    (primerAviso ? ' desde el ' + fullDate(primerAviso) : '') +
    '. Lo que no avisa tu banco no aparece, salvo lo que anotes con «Agregar gasto».'
  )
}
