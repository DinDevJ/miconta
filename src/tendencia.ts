// «¿Vas para arriba?»: el flujo libre de caja de los últimos 12 meses con una
// línea de tendencia por mínimos cuadrados. Puro: montos en millonésimas
// `bigint`, como `flujo.ts`.
import type { Receipt } from './api.ts'
import type { Entry } from './model.ts'
import { flujoLibre, flujoTono } from './flujo.ts'
import { lastMonths } from './inicio.ts'

export type PuntoFlujo = { mes: string; libre: bigint }
// La recta y = intercepto + pendiente · x, con x = meses desde el primer punto
// cerrado; los dos en millonésimas (la pendiente, por mes).
export type Tendencia = { pendiente: bigint; intercepto: bigint }

const ordinal = (mes: string) => Number(mes.slice(0, 4)) * 12 + Number(mes.slice(5, 7)) - 1

// num / den redondeado al entero, mitades lejos de cero.
function dividir(num: bigint, den: bigint): bigint {
  if (den < 0n) {
    num = -num
    den = -den
  }
  const abs = num < 0n ? -num : num
  const q = (2n * abs + den) / (2n * den)
  return num < 0n ? -q : q
}

// Solo los meses cerrados (anteriores a `mesActual`): el mes en curso todavía
// no termina. Sin al menos 3 meses cerrados no hay tendencia.
export function tendencia(puntos: PuntoFlujo[], mesActual: string): Tendencia | null {
  const cerrados = puntos.filter((p) => p.mes < mesActual).sort((a, b) => (a.mes < b.mes ? -1 : 1))
  if (cerrados.length < 3) return null
  const base = ordinal(cerrados[0].mes)
  const n = BigInt(cerrados.length)
  let sx = 0n
  let sy = 0n
  let sxy = 0n
  let sxx = 0n
  for (const p of cerrados) {
    const x = BigInt(ordinal(p.mes) - base)
    sx += x
    sy += p.libre
    sxy += x * p.libre
    sxx += x * x
  }
  const num = n * sxy - sx * sy
  const den = n * sxx - sx * sx
  return {
    pendiente: dividir(num, den),
    intercepto: dividir(sy * den - num * sx, n * den),
  }
}

const pesosEnteros = new Intl.NumberFormat('es-MX', {
  style: 'currency',
  currency: 'MXN',
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
})

// Menos de $100 al mes, para arriba o para abajo, es estable.
const UMBRAL = 100_000_000n

export function fraseTendencia(t: Tendencia): string {
  const abs = t.pendiente < 0n ? -t.pendiente : t.pendiente
  if (abs < UMBRAL) return 'Tu flujo libre va estable'
  const x = pesosEnteros.format(Number(dividir(abs, 1_000_000n)))
  return 'Tu flujo libre va ' + (t.pendiente > 0n ? 'subiendo' : 'bajando') + ' ~' + x + ' al mes'
}

export type PuntoGrafica = PuntoFlujo & {
  enCurso: boolean
  // El valor de la línea en ese mes; null en el mes en curso o sin tendencia.
  tendencia: bigint | null
}

// Los 12 meses que terminan en `mesActual`, desde el primero con actividad
// (cobros, pagos, extranjeros, SAT o una factura sin tipo de cambio). `rows`
// son todas las facturas de `useFlujo`, sin `conLibro`. `excluded`: facturas
// sin tipo de cambio de los meses de la serie.
export function vasParaArriba(
  rows: Entry[],
  receipts: Receipt[],
  mesActual: string,
): { puntos: PuntoGrafica[]; tendencia: Tendencia | null; frase: string | null; excluded: number } {
  const flujos = lastMonths(mesActual, 12).map((mes) => ({ mes, f: flujoLibre(rows, receipts, mes) }))
  const primero = flujos.findIndex((x) => flujoTono(x.f) !== 'sin')
  const serie = primero < 0 ? [] : flujos.slice(primero)
  const t = tendencia(
    serie.map((x) => ({ mes: x.mes, libre: x.f.libre })),
    mesActual,
  )
  const base = serie.length ? ordinal(serie[0].mes) : 0
  return {
    puntos: serie.map(({ mes, f }) => {
      const enCurso = mes >= mesActual
      return {
        mes,
        libre: f.libre,
        enCurso,
        tendencia: t && !enCurso ? t.intercepto + t.pendiente * BigInt(ordinal(mes) - base) : null,
      }
    }),
    tendencia: t,
    frase: t ? fraseTendencia(t) : null,
    excluded: serie.reduce((n, x) => n + x.f.excluded, 0),
  }
}

// `fuera`: de qué quedan fuera (la gráfica de «¿Vas para arriba?» o, en
// Metas, que no tiene gráfica, el cálculo).
export function notaExcluidas(n: number, fuera = 'fuera de la gráfica'): string | null {
  if (n <= 0) return null
  return (n === 1 ? '1 factura' : n + ' facturas') + ' sin tipo de cambio ' + fuera
}
