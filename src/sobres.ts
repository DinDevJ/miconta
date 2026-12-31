// Sobres: cómo se reparte lo que queda del mes entre cuentas y si alcanza para
// las tarjetas. Puro y probado; montos en millonésimas `bigint`.

import type { Cuenta, Reparto } from './finanzas.ts'
import type { Movimiento } from './movimientos.ts'
import { proximosPagos } from './tarjetas.ts'

const CENTAVO = 10_000n

// Reparte `base − impuestos` según los porcentajes. Cada parte se redondea
// hacia abajo al centavo y la última absorbe la diferencia, para que la suma
// sea exacta. Si los impuestos superan la base no hay nada que repartir.
export function reparto(
  base: bigint,
  impuestos: bigint,
  regla: { cuentaId: string; porcentaje: number }[],
): { aRepartir: bigint; porCuenta: { cuentaId: string; monto: bigint }[] } {
  const aRepartir = base > impuestos ? base - impuestos : 0n
  let repartido = 0n
  const porCuenta = regla.map((r, i) => {
    const ultima = i === regla.length - 1
    const monto = ultima
      ? aRepartir - repartido
      : ((aRepartir * BigInt(r.porcentaje)) / 100n / CENTAVO) * CENTAVO
    repartido += monto
    return { cuentaId: r.cuentaId, monto }
  })
  return { aRepartir, porCuenta }
}

export function liquidez(
  asignado: bigint,
  gastosTarjeta: bigint,
): { monto: bigint; tono: 'Falta dinero' | 'En ceros' | 'Sobra dinero' } {
  const monto = asignado - gastosTarjeta
  return { monto, tono: monto < 0n ? 'Falta dinero' : monto === 0n ? 'En ceros' : 'Sobra dinero' }
}

export type Tono = ReturnType<typeof liquidez>['tono']

// "Vence en N días" cuando faltan de 0 a 3 días, "Vencida" si ya pasó, nada si
// falta más.
export function chipVencimiento(dias: number): string | null {
  if (dias < 0) return 'Vencida'
  if (dias === 0) return 'Vence hoy'
  if (dias <= 3) return 'Vence en ' + dias + (dias === 1 ? ' día' : ' días')
  return null
}

// Todo lo que muestra la tarjeta "Sobres" de un mes (y el panorama):
// - base = ingresos del mes; impuestos = próximo pago al SAT (null = sin
//   calcular, cuenta como 0);
// - `debioIr` por cuenta según el reparto; no se sabe cuánto se movió de
//   verdad, así que los traspasos del mes van juntos como "sin identificar"
//   (un par emparejado cuenta una sola vez; los de un préstamo no van);
// - liquidez = lo asignado a la cuenta de operación menos lo que se estima
//   pagar de tarjetas.
export function sobresDelMes(a: {
  cuentas: Cuenta[]
  reparto?: Reparto
  movs: Movimiento[]
  mes: string
  hoy: string
  impuestos: bigint | null
}) {
  const ingresos = a.movs
    .filter((m) => m.fecha.slice(0, 7) === a.mes && m.tipo === 'ingreso' && m.monto !== null)
    .reduce((s, m) => s + (m.monto as bigint), 0n)
  const impuestos = a.impuestos ?? 0n
  const regla = a.reparto ?? []
  const { aRepartir, porCuenta } = reparto(ingresos, impuestos, regla)
  const nombre = (id: string) => a.cuentas.find((c) => c.id === id)?.nombre ?? 'Cuenta borrada'

  let pareja = 0n
  let sinIdentificar = 0n
  for (const m of a.movs) {
    if (m.fecha.slice(0, 7) !== a.mes || m.tipo !== 'traspaso' || m.monto === null) continue
    // Lo prestado y lo que regresa de un préstamo no es dinero entre sobres.
    if (m.prestamo) continue
    if (m.origen === 'pareja') pareja += m.monto
    else sinIdentificar += m.monto
  }
  sinIdentificar += pareja / 2n

  const tarjetas = proximosPagos(a.cuentas, a.movs, a.hoy)
  const gastosTarjeta = tarjetas.reduce((s, t) => s + t.monto, 0n)
  const avisosTarjeta = tarjetas.reduce((s, t) => s + t.avisos, 0)

  const operacion = a.cuentas.find((c) => c.operacion)
  let liq: (ReturnType<typeof liquidez> & { asignado: bigint }) | null = null
  let liquidezAyuda = ''
  if (!operacion) liquidezAyuda = 'Marca una cuenta como «de operación» para ver tu liquidez.'
  else if (regla.length === 0) liquidezAyuda = 'Configura tu reparto para ver tu liquidez.'
  else {
    const asignado = porCuenta.find((p) => p.cuentaId === operacion.id)?.monto ?? 0n
    liq = { asignado, ...liquidez(asignado, gastosTarjeta) }
  }

  return {
    ingresos,
    impuestos,
    impuestosSinCalcular: a.impuestos === null,
    aRepartir,
    sinRegla: regla.length === 0,
    porCuenta: porCuenta.map((p) => ({ cuentaId: p.cuentaId, nombre: nombre(p.cuentaId), debioIr: p.monto })),
    sinIdentificar,
    tarjetas,
    gastosTarjeta,
    avisosTarjeta,
    liquidez: liq,
    liquidezAyuda,
  }
}

// Estado combinado de las consultas que alimentan Sobres y Gastos (avisos de
// los tres meses y próximo pago): las cifras solo se muestran en 'listo'.
export function estadoAvisos(
  ...estados: ('cargando' | 'listo' | 'error')[]
): 'cargando' | 'listo' | 'error' {
  return estados.includes('error') ? 'error' : estados.includes('cargando') ? 'cargando' : 'listo'
}

type Carga = 'cargando' | 'listo' | 'error'

const conError = (prefijo: string, error: string) => (error ? prefijo + ' ' + error : prefijo)

// Lo que se muestra de cada tarjeta según la carga de avisos: el monto y el
// número de avisos solo con todo cargado. Mientras carga o si falló alguna
// consulta (una suma parcial sería engañosa) quedan en null: nunca "~$0.00".
export function pagosVisibles<P extends { monto: bigint; avisos: number }>(
  pagos: P[],
  state: Carga,
): (Omit<P, 'monto' | 'avisos'> & { monto: bigint | null; avisos: number | null })[] {
  return pagos.map((p) => (state === 'listo' ? p : { ...p, monto: null, avisos: null }))
}

// La línea de estado de las tarjetas: null cuando ya cargó.
export function mensajeAvisos(state: Carga, error: string): string | null {
  if (state === 'cargando') return 'Cargando avisos…'
  if (state === 'error') return conError('No pude cargar los avisos.', error)
  return null
}

// Estado y mensaje de Sobres, que depende de los avisos y del próximo pago al
// SAT: el mensaje dice cuál de las dos cargas falló, con su error.
export function cargaSobres(
  mov: { state: Carga; error: string },
  pago: { state: Carga; error: string },
): { state: Carga; mensaje: string } {
  const state = estadoAvisos(mov.state, pago.state)
  if (state === 'cargando') return { state, mensaje: 'Cargando…' }
  if (state === 'listo') return { state, mensaje: '' }
  return {
    state,
    mensaje:
      mov.state === 'error'
        ? conError('No pude cargar los avisos.', mov.error)
        : conError('No pude calcular el próximo pago al SAT.', pago.error),
  }
}
