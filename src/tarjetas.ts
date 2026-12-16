// Tarjetas de crédito: periodo de corte, fecha límite y lo que se estima pagar
// con los gastos de los avisos. Puro y probado; fechas AAAA-MM-DD, montos en
// millonésimas `bigint`.
import type { Cuenta } from './finanzas.ts'
import { normalizarTexto, type Banco, type Movimiento } from './movimientos.ts'

export type Periodo = { desde: string; hasta: string; fechaLimite: string }

const MS_DIA = 86_400_000
const pad = (n: number) => String(n).padStart(2, '0')
const fechaDe = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`
const diasDelMes = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate()
const parte = (f: string) => ({ y: +f.slice(0, 4), m: +f.slice(5, 7), d: +f.slice(8, 10) })
const utc = (f: string) => Date.UTC(+f.slice(0, 4), +f.slice(5, 7) - 1, +f.slice(8, 10))

function sumaDias(f: string, n: number): string {
  return new Date(utc(f) + n * MS_DIA).toISOString().slice(0, 10)
}

// Mes anterior (n = -1) o siguiente (n = 1) a y-m.
function mesMas(y: number, m: number, n: number): { y: number; m: number } {
  const i = y * 12 + (m - 1) + n
  return { y: Math.floor(i / 12), m: (i % 12) + 1 }
}

// El día `dia` del mes y-m; un 31 en febrero cae en el último día del mes.
const diaDelMes = (y: number, m: number, dia: number) => fechaDe(y, m, Math.min(dia, diasDelMes(y, m)))

function datosCorte(t: Cuenta): { corte: number; limite: number } {
  if (t.corte === undefined || t.limite === undefined)
    throw new Error('La tarjeta necesita día de corte y día límite de pago.')
  return { corte: t.corte, limite: t.limite }
}

// Periodo que termina en el corte `hasta`: empieza el día siguiente al corte
// anterior y se paga el día `limite` del mes siguiente al del corte.
function periodoQueTermina(t: Cuenta, hasta: string): Periodo {
  const { corte, limite } = datosCorte(t)
  const { y, m } = parte(hasta)
  const ant = mesMas(y, m, -1)
  const sig = mesMas(y, m, 1)
  return {
    desde: sumaDias(diaDelMes(ant.y, ant.m, corte), 1),
    hasta,
    fechaLimite: diaDelMes(sig.y, sig.m, limite),
  }
}

// Último periodo cerrado: termina en el corte más reciente ≤ hoy (si hoy es
// el día de corte, ese periodo ya está cerrado).
export function periodoTarjeta(t: Cuenta, hoy: string): Periodo {
  const { corte } = datosCorte(t)
  const { y, m } = parte(hoy)
  let hasta = diaDelMes(y, m, corte)
  if (hasta > hoy) {
    const ant = mesMas(y, m, -1)
    hasta = diaDelMes(ant.y, ant.m, corte)
  }
  return periodoQueTermina(t, hasta)
}

// El periodo por pagar: el más antiguo cuya fecha límite aún no pasa. Parte
// del último cerrado y retrocede mientras el anterior siga a tiempo (con
// límite > corte puede haber un estado de cuenta más viejo sin pagar); si ni el
// cerrado está a tiempo, es el que sigue abierto.
function periodoPorPagar(t: Cuenta, hoy: string): Periodo {
  let actual = periodoTarjeta(t, hoy)
  if (actual.fechaLimite < hoy) {
    const { corte } = datosCorte(t)
    const { y, m } = parte(actual.hasta)
    const sig = mesMas(y, m, 1)
    return periodoQueTermina(t, diaDelMes(sig.y, sig.m, corte))
  }
  for (;;) {
    const { y, m } = parte(actual.hasta)
    const ant = mesMas(y, m, -1)
    const previo = periodoQueTermina(t, diaDelMes(ant.y, ant.m, datosCorte(t).corte))
    if (previo.fechaLimite < hoy) return actual
    actual = previo
  }
}

// Banco de la tarjeta según su institución, sin importar mayúsculas ni acentos.
export function bancoTarjeta(t: Cuenta): Banco | null {
  const i = ` ${normalizarTexto(t.institucion).replace(/[^a-z0-9]+/g, ' ')} `
  if (i.includes(' nu ')) return 'Nu'
  if (i.includes(' bbva ')) return 'BBVA'
  if (i.includes(' mercado pago ') || i.includes(' mercadopago ')) return 'Mercado Pago'
  if (i.includes(' banamex ') || i.includes(' citibanamex ')) return 'Banamex'
  return null
}

// Suma los gastos del periodo por pagar que son de esta tarjeta: mismo banco y
// misma terminación. Un aviso sin terminación solo cuenta si la tarjeta es la
// única de su banco. Traspasos, impuestos y por revisar no cuentan.
export function aPagarEstimado(
  t: Cuenta,
  movs: Movimiento[],
  hoy: string,
  unicaDelBanco: boolean,
): { monto: bigint; periodo: Periodo; avisos: number } {
  const periodo = periodoPorPagar(t, hoy)
  const banco = bancoTarjeta(t)
  let monto = 0n
  let avisos = 0
  for (const m of movs) {
    if (m.tipo !== 'gasto' || m.monto === null || banco === null || m.banco !== banco) continue
    if (m.fecha < periodo.desde || m.fecha > periodo.hasta) continue
    if (m.terminacion ? m.terminacion !== t.terminacion : !unicaDelBanco) continue
    monto += m.monto
    avisos++
  }
  return { monto, periodo, avisos }
}

export function proximosPagos(
  cuentas: Cuenta[],
  movs: Movimiento[],
  hoy: string,
): { tarjeta: Cuenta; monto: bigint; fechaLimite: string; dias: number; avisos: number }[] {
  const tarjetas = cuentas.filter((c) => c.tipo === 'tarjeta' && c.corte !== undefined && c.limite !== undefined)
  return tarjetas
    .map((tarjeta) => {
      const banco = bancoTarjeta(tarjeta)
      const unica = banco !== null && tarjetas.filter((o) => bancoTarjeta(o) === banco).length === 1
      const { monto, periodo, avisos } = aPagarEstimado(tarjeta, movs, hoy, unica)
      return {
        tarjeta,
        monto,
        avisos,
        fechaLimite: periodo.fechaLimite,
        dias: Math.round((utc(periodo.fechaLimite) - utc(hoy)) / MS_DIA),
      }
    })
    .sort((a, b) => a.fechaLimite.localeCompare(b.fechaLimite))
}
