// Tarjetas de crédito: periodo de corte, fecha límite y lo que se estima pagar
// con los gastos de los avisos. Puro y probado; fechas AAAA-MM-DD, montos en
// millonésimas `bigint`.
// `avisoDespuesDelSaldo` es una declaración de función: el ciclo de imports con
// finanzas.ts (que usa `bancoDe`) no la deja sin inicializar.
import { avisoDespuesDelSaldo, type Cuenta, type Msi, type PagoCapturado } from './finanzas.ts'
import { units } from './model.ts'
import {
  bancoConComprasTarjeta,
  bancoConPagosTarjeta,
  bancoDe as bancoDeAviso,
  normalizarTexto,
  type Banco,
  type Movimiento,
} from './movimientos.ts'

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
// anterior y se paga el primer día `limite` estrictamente posterior al corte:
// el del mismo mes si cae después del corte (corte 13, límite 28: el 28 de ese
// mes); si no, el del mes siguiente (corte 13, límite 4). Con el recorte de fin
// de mes, un límite que cae en el día del corte o antes también pasa al mes
// siguiente (corte 28 de febrero, límite 30: 30 de marzo).
function periodoQueTermina(t: Cuenta, hasta: string): Periodo {
  const { corte, limite } = datosCorte(t)
  const { y, m } = parte(hasta)
  const ant = mesMas(y, m, -1)
  const sig = mesMas(y, m, 1)
  const mismoMes = diaDelMes(y, m, limite)
  return {
    desde: sumaDias(diaDelMes(ant.y, ant.m, corte), 1),
    hasta,
    fechaLimite: mismoMes > hasta ? mismoMes : diaDelMes(sig.y, sig.m, limite),
  }
}

// El día de corte que cierra el periodo que contiene `fecha`: el corte de su
// mes, o el del mes siguiente si ya pasó (el día del corte es del periodo que
// cierra).
export function corteQueContiene(corte: number, fecha: string): string {
  const { y, m } = parte(fecha)
  const este = diaDelMes(y, m, corte)
  if (este >= fecha) return este
  const sig = mesMas(y, m, 1)
  return diaDelMes(sig.y, sig.m, corte)
}

// Las mensualidades de una compra a meses, desde `primerMes`. Con intereses
// (`m.intereses`), todas valen la mensualidad del banco. Sin intereses, la
// mensualidad del banco (`m.mensualidad`) o, sin ella, el total entre los
// meses redondeado a centavos hacia abajo; la última se lleva el residuo.
export function mensualidades(m: Msi): { mes: string; monto: bigint }[] {
  const total = units(m.monto)
  const cada = m.mensualidad !== undefined ? units(m.mensualidad) : (total / BigInt(m.meses) / 10_000n) * 10_000n
  const y = +m.primerMes.slice(0, 4)
  const mes = +m.primerMes.slice(5, 7)
  return Array.from({ length: m.meses }, (_, k) => {
    const { y: yk, m: mk } = mesMas(y, mes, k)
    return {
      mes: `${yk}-${pad(mk)}`,
      monto: k === m.meses - 1 && !m.intereses ? total - cada * BigInt(m.meses - 1) : cada,
    }
  })
}

// Lo que cuesta una compra a meses: `total`, lo que se paga en mensualidades
// (con intereses, mensualidad × meses; sin intereses, el precio), e
// `intereses` = total − precio (0 sin intereses). Millonésimas `bigint`.
export function costoMsi(m: Msi): { total: bigint; intereses: bigint } {
  const precio = units(m.monto)
  if (!m.intereses || m.mensualidad === undefined) return { total: precio, intereses: 0n }
  const total = units(m.mensualidad) * BigInt(m.meses)
  return { total, intereses: total - precio }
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
// del último cerrado y retrocede mientras el anterior siga a tiempo (la fecha
// límite cae a más tardar en el corte siguiente: con límite = corte, el día del
// corte vence el estado anterior); si ni el cerrado está a tiempo, es el que
// sigue abierto. Con `primerCorte`, un periodo que termina antes del primer
// corte no existe: se paga el del primer corte.
export function periodoPorPagar(t: Cuenta, hoy: string): Periodo {
  const p = periodoPorPagarSinPrimerCorte(t, hoy)
  const primero = fechaPrimerCorte(t)
  return primero !== null && p.hasta < primero ? periodoQueTermina(t, primero) : p
}

function periodoPorPagarSinPrimerCorte(t: Cuenta, hoy: string): Periodo {
  const { corte } = datosCorte(t)
  let actual = periodoTarjeta(t, hoy)
  if (actual.fechaLimite < hoy) {
    const { y, m } = parte(actual.hasta)
    const sig = mesMas(y, m, 1)
    return periodoQueTermina(t, diaDelMes(sig.y, sig.m, corte))
  }
  for (;;) {
    const { y, m } = parte(actual.hasta)
    const ant = mesMas(y, m, -1)
    const previo = periodoQueTermina(t, diaDelMes(ant.y, ant.m, corte))
    if (previo.fechaLimite < hoy) return actual
    actual = previo
  }
}

// Los días de corte de `t` entre `desde` y `hasta` (inclusive), en orden: el
// `hasta` de cada periodo de `periodoQueTermina` (día de corte ajustado a fin
// de mes en meses cortos) y, con `primerCorte`, ninguno antes del primer corte.
// Necesita día de corte y día límite, como los periodos.
export function cortesEntre(t: Cuenta, desde: string, hasta: string): string[] {
  const { corte } = datosCorte(t)
  const primero = fechaPrimerCorte(t)
  const out: string[] = []
  let { y, m } = parte(desde)
  for (;;) {
    const fin = diaDelMes(y, m, corte)
    if (fin > hasta) return out
    if (fin >= desde && (primero === null || fin >= primero)) out.push(fin)
    ;({ y, m } = mesMas(y, m, 1))
  }
}

// La fecha límite del periodo que corta el día `fin` (un día de `cortesEntre`).
export const limiteDelCorte = (t: Cuenta, fin: string): string => periodoQueTermina(t, fin).fechaLimite

// Las fechas límite de todos los periodos de `t` que caen entre `desde` y
// `hasta` (inclusive), en orden; para las marcas del calendario. Misma regla
// que `periodoTarjeta` (`periodoQueTermina`) sobre los cortes de `cortesEntre`
// (sin los anteriores a `primerCorte`). Un periodo se paga a más tardar el mes
// siguiente a su corte: basta empezar con los cortes de dos meses antes de
// `desde`.
export function fechasLimiteEntre(t: Cuenta, desde: string, hasta: string): string[] {
  const { y, m } = mesMas(parte(desde).y, parte(desde).m, -2)
  return cortesEntre(t, fechaDe(y, m, 1), hasta)
    .map((fin) => periodoQueTermina(t, fin).fechaLimite)
    .filter((f) => f >= desde && f <= hasta)
}

// La fecha del primer corte de una tarjeta nueva: su día de corte en el mes
// `primerCorte` (sin día de corte, el último del mes). null sin primer corte.
export function fechaPrimerCorte(t: Cuenta): string | null {
  if (t.primerCorte === undefined) return null
  return diaDelMes(+t.primerCorte.slice(0, 4), +t.primerCorte.slice(5, 7), t.corte ?? 31)
}

const MESES_CORTOS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']

// Para la lista de Finanzas: « · primer corte ene 2027» mientras el primer
// corte no haya pasado (su fecha ≥ hoy); '' después o sin primer corte.
export function notaPrimerCorte(t: Cuenta, hoy: string): string {
  const fecha = fechaPrimerCorte(t)
  if (fecha === null || fecha < hoy) return ''
  return ' · primer corte ' + MESES_CORTOS[+fecha.slice(5, 7) - 1] + ' ' + fecha.slice(0, 4)
}

// Bancos que miconta reconoce para pintar cuentas, tarjetas y avisos: la
// insignia (texto corto, siempre visible: nunca solo color), el nombre completo
// y, si tiene lector de avisos, su `Banco` de movimientos. El color de cada
// clave vive en style.css (`[data-banco='…']`).
export type ClaveBanco =
  | 'nu'
  | 'bbva'
  | 'mp'
  | 'banamex'
  | 'santander'
  | 'banorte'
  | 'hsbc'
  | 'azteca'
  | 'bienestar'
  | 'spin'
  | 'hey'
  | 'stori'
  | 'klar'
  | 'didi'
  | 'inbursa'
  | 'scotiabank'
export const BANCOS: Record<ClaveBanco, { insignia: string; nombre: string; aviso?: Banco }> = {
  nu: { insignia: 'Nu', nombre: 'Nu', aviso: 'Nu' },
  bbva: { insignia: 'BBVA', nombre: 'BBVA', aviso: 'BBVA' },
  mp: { insignia: 'MP', nombre: 'Mercado Pago', aviso: 'Mercado Pago' },
  banamex: { insignia: 'Banamex', nombre: 'Banamex', aviso: 'Banamex' },
  santander: { insignia: 'Santander', nombre: 'Santander' },
  banorte: { insignia: 'Banorte', nombre: 'Banorte' },
  hsbc: { insignia: 'HSBC', nombre: 'HSBC' },
  azteca: { insignia: 'Azteca', nombre: 'Banco Azteca' },
  bienestar: { insignia: 'Bienestar', nombre: 'Banco del Bienestar' },
  spin: { insignia: 'Spin', nombre: 'Spin by OXXO' },
  hey: { insignia: 'Hey', nombre: 'Hey Banco' },
  stori: { insignia: 'Stori', nombre: 'Stori' },
  klar: { insignia: 'Klar', nombre: 'Klar' },
  didi: { insignia: 'DiDi', nombre: 'DiDi' },
  inbursa: { insignia: 'Inbursa', nombre: 'Inbursa' },
  scotiabank: { insignia: 'Scotia', nombre: 'Scotiabank' },
}

// La clave del banco según una institución tecleada, sin importar mayúsculas,
// acentos ni signos ('Nu México', 'Nubank', 'BBVA Bancomer', 'MercadoPago',
// 'Citi Banamex', 'Spin by OXXO'); null si no se reconoce. Los nombres cortos
// se comparan como palabra completa ('Hey Banco' sí, 'Heyday' no), las siglas
// con puntos se juntan ('B.B.V.A.', 'M.P.') y se aceptan la insignia «MP» y los
// nombres escritos juntos ('HeyBanco', 'BancoAzteca', 'BancoDelBienestar').
// Con dos bancos en el texto gana el primero de esta lista.
export function bancoDe(institucion: string): ClaveBanco | null {
  const i = ` ${normalizarTexto(institucion).replace(/[^a-z0-9]+/g, ' ')} `.replace(/(?<= [a-z]) (?=[a-z] )/g, '')
  const junto = i.replace(/ /g, '')
  const palabra = (...ps: string[]) => ps.some((p) => i.includes(` ${p} `))
  if (palabra('nu') || junto.includes('nubank')) return 'nu'
  if (junto.includes('bbva') || palabra('bancomer')) return 'bbva'
  if (junto.includes('mercadopago') || palabra('mp')) return 'mp'
  if (junto.includes('banamex') || palabra('banco nacional de mexico')) return 'banamex'
  if (junto.includes('santander')) return 'santander'
  if (junto.includes('banorte')) return 'banorte'
  if (junto.includes('hsbc')) return 'hsbc'
  if (palabra('azteca') || junto.includes('bancoazteca')) return 'azteca'
  if (palabra('bienestar') || junto.includes('bancodelbienestar')) return 'bienestar'
  if (palabra('spin') || junto.includes('spinbyoxxo')) return 'spin'
  if (palabra('hey') || junto.includes('heybanco')) return 'hey'
  if (palabra('stori')) return 'stori'
  if (palabra('klar')) return 'klar'
  if (palabra('didi')) return 'didi'
  if (junto.includes('inbursa')) return 'inbursa'
  if (junto.includes('scotiabank') || palabra('scotia')) return 'scotiabank'
  return null
}

// Banco de la tarjeta según su institución (`bancoDe`), solo si tiene lector
// de avisos: 'Nu', 'BBVA', 'Mercado Pago' o 'Banamex'.
export function bancoTarjeta(t: Cuenta): Banco | null {
  const clave = bancoDe(t.institucion)
  return (clave && BANCOS[clave].aviso) ?? null
}

// Paquetes de las apps de los bancos (Android) que mandan avisos.
const PAQUETES_BANCO: Record<string, ClaveBanco> = {
  'com.nu.production': 'nu',
  'mx.nu.production': 'nu',
  'com.mercadopago.wallet': 'mp',
  'com.bbva.bbvacontigo': 'bbva',
  'com.bancomer.mbanking': 'bbva',
  'com.citibanamex.banamexmobile': 'banamex',
}

// La clave del banco de un aviso por su `fuente`: el paquete de la app o el
// correo del banco (como `bancoDe` de movimientos); null si no se reconoce.
export function bancoDeFuente(fuente: string): ClaveBanco | null {
  const paquete = PAQUETES_BANCO[fuente.trim().toLowerCase()]
  if (paquete) return paquete
  const banco = bancoDeAviso(fuente)
  return (Object.keys(BANCOS) as ClaveBanco[]).find((k) => BANCOS[k].aviso === banco) ?? null
}

// True si el movimiento es de la tarjeta `t`. Un gasto anotado a mano trae
// `cuentaId`: es de su tarjeta y de ninguna otra, aunque el banco no tenga
// lector (`bancoTarjeta` null). Sin `cuentaId` (avisos del banco): mismo banco y
// misma terminación; sin terminación en el aviso, solo si `t` es la única
// tarjeta de su banco (`unicaDelBanco`). No revisa tipo ni medio: eso lo decide
// quien la llama. Es la única regla: la usan `aPagarEstimado`, `deudaTarjeta`,
// `avisosParaMsi` y (por `aPagarEstimado`) `msiSinLigar`.
export function esDeLaTarjeta(m: Movimiento, t: Cuenta, unicaDelBanco: boolean): boolean {
  // Una compra con tarjeta de débito (BBVA «Compra con TDD …») sale de la
  // cuenta: nunca es de una tarjeta de crédito, traiga o no terminación.
  if (m.debito) return false
  if (m.cuentaId) return m.cuentaId === t.id
  const banco = bancoTarjeta(t)
  if (banco === null || m.banco !== banco) return false
  return m.terminacion ? m.terminacion === t.terminacion : unicaDelBanco
}

// Suma las compras con tarjeta (`medio` 'tarjeta') del periodo por pagar que son
// de esta tarjeta (`esDeLaTarjeta`): mismo banco y misma terminación, o la
// tarjeta elegida en un gasto anotado a mano. Una compra sin terminación
// solo cuenta si la tarjeta es la única de su banco. Transferencias y pagos
// desde la cuenta, traspasos, impuestos y por revisar no cuentan. Las compras a
// meses (`t.msi`) no cuentan completas: su aviso ligado se excluye y se suma la
// mensualidad que cae en el corte del periodo (`meses`). Excepción: una compra
// a meses sin aviso ligado de este periodo cuyo aviso sí llegó (un gasto sumado
// de esta tarjeta con monto a ±1%, uno por compra) ya está sumada completa: su
// mensualidad no se suma y sale en `sinLigar` para pedir que se ligue. Sin ese
// aviso (el banco no avisa de compras con tarjeta, o no llegó) la mensualidad
// sí se suma. Luego resta los pagos resueltos a esta tarjeta (`pagosDeTarjeta`
// sobre `cuentas`) que la tarjeta recibió después del corte y hasta hoy: un
// pago visto de los dos lados se resta una vez. Sin `cuentas`, los pagos se
// resuelven como si `t` fuera la única cuenta registrada. Nunca queda debajo
// de 0.
//
// Con lo anotado para el corte del periodo (`t.pagosCapturados`, `capturado`):
// - Anotado después del corte: es el pago del estado de cuenta, que ya incluye
//   avisos y mensualidades; queda lo anotado − los pagos (`meses` 0, sin
//   `sinLigar`). `sinAviso` es lo anotado − lo que daría el cálculo con avisos
//   y mensualidades, si es > 0 y hubo algún aviso de esta tarjeta en el periodo.
// - Anotado en o antes del corte: es "lo que llevas"; se suman solo los avisos
//   posteriores a la captura (`avisoDespuesDelSaldo`, por instante si se anotó
//   con hora), las mensualidades y se restan los pagos. `sinAviso` es null.
//
// Con `periodoDado` calcula ese periodo en lugar del por pagar en `hoy` (para
// un periodo ya vencido, `pagoVencido`); los pagos se restan igual, después de
// su corte y hasta `hoy`.
//
// `manuales`: cuántos de los gastos sumados (`avisos`) son anotados a mano. Lo
// anotado para el corte manda sobre ellos igual que sobre los avisos.
export function aPagarEstimado(
  t: Cuenta,
  movs: Movimiento[],
  hoy: string,
  unicaDelBanco: boolean,
  cuentas: Cuenta[] = [t],
  periodoDado?: Periodo,
): {
  monto: bigint
  periodo: Periodo
  avisos: number
  pagado: bigint
  meses: bigint
  sinLigar: Msi[]
  capturado: PagoCapturado | null
  sinAviso: bigint | null
  manuales: number
} {
  const periodo = periodoDado ?? periodoPorPagar(t, hoy)
  const msi = t.msi ?? []
  const ligados = new Set(msi.flatMap((c) => (c.movimientoId ? [c.movimientoId] : [])))
  const mesCorte = periodo.hasta.slice(0, 7)
  const capturado = t.pagosCapturados?.find((p) => p.corte === mesCorte) ?? null
  const despuesDelCorte = capturado !== null && capturado.fecha > periodo.hasta
  // Lo anotado antes del corte, como un saldo: solo cuentan los avisos posteriores.
  const llevas =
    capturado && !despuesDelCorte
      ? { mes: capturado.fecha.slice(0, 7), fecha: capturado.fecha, monto: capturado.monto, capturado: capturado.capturado }
      : null
  // Los gastos de esta tarjeta en el periodo, sumados completos.
  const delPeriodo: { id: string; monto: bigint; fecha: string; instante?: number; manual?: true }[] = []
  for (const m of movs) {
    if (m.monto === null || m.tipo !== 'gasto' || m.medio !== 'tarjeta') continue
    if (m.fecha < periodo.desde || m.fecha > periodo.hasta) continue
    if (!esDeLaTarjeta(m, t, unicaDelBanco) || ligados.has(m.id)) continue
    delPeriodo.push({ id: m.id, monto: m.monto, fecha: m.fecha, instante: m.instante, ...(m.manual ? { manual: true as const } : {}) })
  }
  let pagado = 0n
  for (const p of pagosDeTarjeta(movs, cuentas).values()) {
    if (p.tarjeta?.id !== t.id || p.fechaTarjeta <= periodo.hasta || p.fechaTarjeta > hoy) continue
    pagado += p.monto
  }
  // Avisos sumados + mensualidades del corte, con la excepción de las MSI sin
  // ligar cuyo aviso está entre los sumados.
  const conAvisos = (sumados: typeof delPeriodo) => {
    let meses = 0n
    const sinLigar: Msi[] = []
    const usados = new Set<string>()
    for (const c of msi) {
      if (!c.movimientoId && c.fecha >= periodo.desde && c.fecha <= periodo.hasta) {
        const total = units(c.monto)
        const aviso = sumados.find((a) => {
          const dif = a.monto > total ? a.monto - total : total - a.monto
          return !usados.has(a.id) && dif * 100n <= total
        })
        if (aviso) {
          usados.add(aviso.id)
          sinLigar.push(c)
          continue
        }
      }
      for (const k of mensualidades(c)) if (k.mes === mesCorte) meses += k.monto
    }
    const compras = sumados.reduce((s, a) => s + a.monto, 0n)
    return { compras, meses, sinLigar, avisos: sumados.length, manuales: sumados.filter((a) => a.manual).length }
  }
  const sinNegativo = (v: bigint) => (v > 0n ? v : 0n)
  if (capturado && despuesDelCorte) {
    const anotado = units(capturado.monto)
    const todo = conAvisos(delPeriodo)
    const resto = anotado - todo.compras - todo.meses
    return {
      monto: sinNegativo(anotado - pagado),
      periodo,
      avisos: 0,
      pagado,
      meses: 0n,
      sinLigar: [],
      capturado,
      sinAviso: todo.avisos > 0 && resto > 0n ? resto : null,
      manuales: 0,
    }
  }
  const sumados = llevas ? delPeriodo.filter((a) => avisoDespuesDelSaldo(a, llevas)) : delPeriodo
  const { compras, meses, sinLigar, avisos, manuales } = conAvisos(sumados)
  const inicio = capturado ? units(capturado.monto) : 0n
  return {
    monto: sinNegativo(inicio + compras + meses - pagado),
    periodo,
    avisos,
    pagado,
    meses,
    sinLigar,
    capturado,
    sinAviso: null,
    manuales,
  }
}

// Un pago a una tarjeta de crédito, visto del lado de la cuenta (cargo a la
// cuenta, `medio` 'cuenta'), del lado de la tarjeta («Recibimos tu pago»,
// `medio` 'tarjeta') o de los dos. `cuenta`/`tarjeta` son null si no se pueden
// deducir. `fecha` es la del lado cuenta (cuando salió el dinero) y
// `fechaTarjeta` la del lado tarjeta (cuando la tarjeta lo recibió); con un
// solo lado, las dos son la de ese aviso. `ladoCuenta`/`ladoTarjeta` son los
// avisos de cada lado.
export type PagoTarjeta = {
  cuenta: Cuenta | null
  tarjeta: Cuenta | null
  monto: bigint
  fecha: string
  fechaTarjeta: string
  ladoCuenta: Movimiento | null
  ladoTarjeta: Movimiento | null
}

const diasEntre = (a: string, b: string) => Math.abs(utc(a) - utc(b)) / MS_DIA

// La tarjeta de un aviso de pago: la única de su banco o, si hay varias, la
// que coincide en terminación (en un cargo a la cuenta, la terminación es la
// de la cuenta, así que solo ayuda si coincide). null si no hay una sola.
function tarjetaDelPago(m: Movimiento, cuentas: Cuenta[]): Cuenta | null {
  let tarjetas = cuentas.filter((c) => c.tipo === 'tarjeta' && bancoTarjeta(c) === m.banco)
  if (tarjetas.length > 1) tarjetas = m.terminacion ? tarjetas.filter((t) => t.terminacion === m.terminacion) : []
  return tarjetas.length === 1 ? tarjetas[0] : null
}

// La única cuenta (`tipo` 'cuenta', no apartados) de un banco; null si no hay
// exactamente una. La usan los pagos a tarjeta y el saldo estimado
// (`estimados`) para los avisos de la cuenta.
export function cuentaDelBanco(banco: Banco, cuentas: Cuenta[]): Cuenta | null {
  const propias = cuentas.filter((c) => c.tipo === 'cuenta' && bancoTarjeta(c) === banco)
  return propias.length === 1 ? propias[0] : null
}

// Un aviso que `pagosDeTarjeta` toma como pago a tarjeta: traspaso de `clase`
// 'pagoTarjeta' con monto que no se emparejó como transferencia entre cuentas
// propias ni se ligó a un préstamo (un cargo a la cuenta BBVA puede ser lo que
// se prestó). `estimados` lo salta en los avisos de la cuenta para no restarlo
// dos veces.
export const esPagoDeTarjeta = (m: Movimiento): boolean =>
  m.tipo === 'traspaso' && m.clase === 'pagoTarjeta' && m.monto !== null && m.origen !== 'pareja' && !m.prestamo

// Todos los pagos a tarjeta de `movs`, uno por pago real, con la clave del
// aviso que lo representa (el del lado cuenta si lo hay). Solo traspasos de
// `clase` 'pagoTarjeta' con monto; una corrección que los saca de traspaso los
// deja fuera, y un cargo emparejado como transferencia entre cuentas propias
// (`origen` 'pareja', `emparejarTraspasos`) no es pago de tarjeta.
// - Pareja: un aviso del lado cuenta y uno del lado tarjeta, mismo monto, a ≤ 2
//   días, de cualquier banco, son un solo pago: la cuenta del lado cuenta y la
//   tarjeta del lado tarjeta. Cada aviso se usa una vez; gana el más cercano y,
//   en empate, el de menor id (el del lado cuenta, luego el del lado tarjeta).
// - Solo lado cuenta: la única cuenta de su banco y su tarjeta (`tarjetaDelPago`).
// - Solo lado tarjeta: su tarjeta y la única cuenta del mismo banco.
export function pagosDeTarjeta(movs: Movimiento[], cuentas: Cuenta[]): Map<string, PagoTarjeta> {
  const pagos = movs.filter(esPagoDeTarjeta)
  const ladoCuenta = pagos.filter((m) => m.medio === 'cuenta')
  const ladoTarjeta = pagos.filter((m) => m.medio === 'tarjeta')
  const parejas: { d: number; c: Movimiento; t: Movimiento }[] = []
  for (const c of ladoCuenta)
    for (const t of ladoTarjeta) {
      const d = diasEntre(c.fecha, t.fecha)
      if (c.monto === t.monto && d <= 2) parejas.push({ d, c, t })
    }
  const porId = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
  parejas.sort((a, b) => a.d - b.d || porId(a.c.id, b.c.id) || porId(a.t.id, b.t.id))
  const conPareja = new Map<string, Movimiento>()
  const usados = new Set<string>()
  for (const { c, t } of parejas) {
    if (conPareja.has(c.id) || usados.has(t.id)) continue
    conPareja.set(c.id, t)
    usados.add(t.id)
  }
  const out = new Map<string, PagoTarjeta>()
  for (const m of pagos) {
    const monto = m.monto as bigint
    if (m.medio === 'cuenta') {
      const t = conPareja.get(m.id)
      out.set(m.id, {
        cuenta: cuentaDelBanco(m.banco, cuentas),
        tarjeta: tarjetaDelPago(t ?? m, cuentas),
        monto,
        fecha: m.fecha,
        fechaTarjeta: t?.fecha ?? m.fecha,
        ladoCuenta: m,
        ladoTarjeta: t ?? null,
      })
    } else if (m.medio === 'tarjeta' && !usados.has(m.id)) {
      out.set(m.id, {
        cuenta: cuentaDelBanco(m.banco, cuentas),
        tarjeta: tarjetaDelPago(m, cuentas),
        monto,
        fecha: m.fecha,
        fechaTarjeta: m.fecha,
        ladoCuenta: null,
        ladoTarjeta: m,
      })
    }
  }
  return out
}

// La ayuda del diálogo «Anotar lo de mi próximo pago»: hasta el día del corte
// se anota lo que lleva el periodo; después, el pago del estado de cuenta.
export function ayudaAnotarPago(periodo: Periodo, hoy: string): string {
  return hoy <= periodo.hasta
    ? 'Anota lo que llevas gastado en este periodo según tu banco. Las compras que lleguen con aviso después de hoy se suman.'
    : 'Anota el «pago para no generar intereses» de tu estado de cuenta. Ya incluye tus mensualidades a meses.'
}

// El próximo pago de cada tarjeta con corte y límite, por fecha límite.
// `estado` es 'capturado' solo si el monto es exactamente lo anotado del estado
// de cuenta (anotado después del corte y sin pagos que restar); si no,
// 'estimado'. `capturado` y `sinAviso` vienen de `aPagarEstimado`. `sinDatos`:
// el banco no avisa de compras con tarjeta (o miconta no lo lee) y no hay nada
// anotado para el corte del periodo; su monto 0 no quiere decir «ya pagado» ni
// «sin compras», sino que falta anotarlo. Con gastos anotados a mano en el
// periodo, o una mensualidad de una compra a meses en su corte, ya no es
// `sinDatos` sino `soloManual`: el monto es solo lo anotado a mano y puede
// faltar algo (estado 'estimado').
export function proximosPagos(
  cuentas: Cuenta[],
  movs: Movimiento[],
  hoy: string,
): {
  tarjeta: Cuenta
  monto: bigint
  fechaCorte: string
  fechaLimite: string
  dias: number
  avisos: number
  estado: 'capturado' | 'estimado'
  capturado: PagoCapturado | null
  sinAviso: bigint | null
  sinDatos: boolean
  soloManual: boolean
}[] {
  const tarjetas = conCorte(cuentas)
  return tarjetas
    .map((tarjeta) => pagoDeTarjeta(tarjeta, tarjetas, cuentas, movs, hoy, hoy))
    .sort((a, b) => a.fechaLimite.localeCompare(b.fechaLimite))
}

type PagoProximo = ReturnType<typeof proximosPagos>[number]

const conCorte = (cuentas: Cuenta[]) =>
  cuentas.filter((c) => c.tipo === 'tarjeta' && c.corte !== undefined && c.limite !== undefined)

// El pago del periodo por pagar en `desde` (en `proximosPagos`, hoy), o del
// periodo `periodoDado`, con `dias` contados desde `hoy`.
function pagoDeTarjeta(
  tarjeta: Cuenta,
  tarjetas: Cuenta[],
  cuentas: Cuenta[],
  movs: Movimiento[],
  desde: string,
  hoy: string,
  periodoDado?: Periodo,
): PagoProximo {
  const banco = bancoTarjeta(tarjeta)
  const unica = banco !== null && tarjetas.filter((o) => bancoTarjeta(o) === banco).length === 1
  const { monto, periodo, avisos, pagado, capturado, sinAviso, manuales, meses } = aPagarEstimado(
    tarjeta,
    movs,
    desde,
    unica,
    cuentas,
    periodoDado,
  )
  const exacto = capturado !== null && capturado.fecha > periodo.hasta && pagado === 0n
  // Sin lector de compras con tarjeta, solo lo anotado (para el corte o a mano) da monto.
  // Una mensualidad del corte también es algo anotado a mano (una compra a
  // meses, ligada o no a un gasto: el gasto ligado ya no suma completo).
  const sinLector = banco === null || !bancoConComprasTarjeta(banco)
  const anotado = manuales > 0 || meses > 0n
  return {
    tarjeta,
    monto,
    avisos,
    estado: exacto ? 'capturado' : 'estimado',
    capturado,
    sinAviso,
    sinDatos: capturado === null && sinLector && !anotado,
    soloManual: capturado === null && sinLector && anotado,
    fechaCorte: periodo.hasta,
    fechaLimite: periodo.fechaLimite,
    dias: Math.round((utc(periodo.fechaLimite) - utc(hoy)) / MS_DIA),
  }
}

// El periodo de `t` que vence justo antes del periodo por pagar en `hoy`
// (`periodoPorPagar` ya lo dejó atrás porque su fecha límite pasó), si aún no
// se paga: lo que `aPagarEstimado` da para ese periodo, restando los pagos que
// la tarjeta recibió después de su corte y hasta hoy, es > 0. `dias` < 0. Solo
// para tarjetas cuyo banco avisa de sus pagos (`bancoConPagosTarjeta`): sin
// ese aviso, cada tarjeta pagada a tiempo saldría vencida. null si no hay
// periodo anterior (antes del primer corte), si quedó en 0 (pago visto) o si
// no hay datos para estimarlo (`sinDatos`). Si el aviso de un pago no llega,
// sigue vencido hasta que pase la fecha límite siguiente.
export function pagoVencido(t: Cuenta, cuentas: Cuenta[], movs: Movimiento[], hoy: string): PagoProximo | null {
  const banco = bancoTarjeta(t)
  if (banco === null || !bancoConPagosTarjeta(banco)) return null
  const { corte } = datosCorte(t)
  const { y, m } = parte(periodoPorPagar(t, hoy).hasta)
  const ant = mesMas(y, m, -1)
  const hasta = diaDelMes(ant.y, ant.m, corte)
  const primero = fechaPrimerCorte(t)
  if (primero !== null && hasta < primero) return null
  const periodo = periodoQueTermina(t, hasta)
  if (periodo.fechaLimite >= hoy) return null
  const p = pagoDeTarjeta(t, conCorte(cuentas), cuentas, movs, hoy, hoy, periodo)
  return p.monto > 0n && !p.sinDatos ? p : null
}

// Los pagos de `proximosPagos` con cada tarjeta vencida sin pagar en lugar de
// su pago siguiente (`pagoVencido`), por fecha límite. Para las filas de cada
// tarjeta y «Por pagar en <mes>»; `proximosPagos` (sobres, servidor) no cambia.
export function pagosAlDia(pagos: PagoProximo[], cuentas: Cuenta[], movs: Movimiento[], hoy: string): PagoProximo[] {
  return pagos
    .map((p) => pagoVencido(p.tarjeta, cuentas, movs, hoy) ?? p)
    .sort((a, b) => a.fechaLimite.localeCompare(b.fechaLimite))
}

// Para «Por pagar en <mes>»: primero `pagosAlDia` (una tarjeta vencida sin
// pagar sigue en su mes, con `dias` < 0). Después, `proximosPagos` se queda en
// el periodo ya pagado (o sin compras), con 0, hasta que pasa su fecha límite;
// así el pago siguiente de esa tarjeta, que puede vencer en el mismo mes que
// los demás, no contaría. Cada pago en 0 se cambia por el del periodo
// siguiente de esa tarjeta: el que `aPagarEstimado` da el día después de la
// fecha límite, con `dias` desde hoy. Sus pagos (después de su corte, aún por
// venir) son 0 y su estado, estimado. Un pago `sinDatos` no está en 0 por
// pagado: se queda. Los pagos con monto quedan igual. No cambia
// `proximosPagos`, que los sobres y el servidor siguen usando.
export function pagosParaElMes(pagos: PagoProximo[], cuentas: Cuenta[], movs: Movimiento[], hoy: string): PagoProximo[] {
  const tarjetas = conCorte(cuentas)
  return pagosAlDia(pagos, cuentas, movs, hoy)
    .map((p) => {
      const t = p.monto === 0n && !p.sinDatos ? tarjetas.find((c) => c.id === p.tarjeta.id) : undefined
      return t ? pagoDeTarjeta(t, tarjetas, cuentas, movs, sumaDias(p.fechaLimite, 1), hoy) : p
    })
    .sort((a, b) => a.fechaLimite.localeCompare(b.fechaLimite))
}

// Lo que se paga de tarjetas en el mes más próximo con pagos, por el mes de su
// CORTE (el dueño paga en el mes del corte aunque la fecha límite caiga el mes
// siguiente; un pago vencido de `pagosParaElMes` cae en el mes de su corte, que
// es el más temprano). Cuentan los pagos con monto > 0 (uno ya hecho
// da 0) y los `sinDatos`, que van en su mes sin sumar nada y lo dejan
// `incompleto` (sin monto: falta anotarlo). Uno sin avisos cargados (monto
// null, ver `pagosVisibles`) no cuenta. `aproximado`: algún pago con monto del
// mes no es capturado. `proximosPagos` da solo el siguiente pago de cada
// tarjeta, así que `despues` no es el total de otro mes: se muestra por
// tarjeta. null si no queda ningún pago > 0 ni sin datos. `soloManual`: algún
// pago del mes es solo lo anotado a mano (banco sin lector de compras); su
// monto sí suma, pero puede faltar algo. No cambia `incompleto`.
export function porPagarPorMes<
  P extends {
    monto: bigint | null
    fechaCorte: string
    fechaLimite: string
    dias: number
    estado: 'capturado' | 'estimado'
    sinDatos?: boolean
    soloManual?: boolean
  },
>(
  pagos: P[],
  _hoy: string,
): {
  mes: string
  total: bigint
  aproximado: boolean
  vencido: boolean
  incompleto: boolean
  soloManual: boolean
  pagos: P[]
  despues: P[]
} | null {
  const cuentan = pagos
    .filter((p) => p.monto !== null && (p.sinDatos || p.monto > 0n))
    .sort((a, b) => a.fechaCorte.localeCompare(b.fechaCorte) || a.fechaLimite.localeCompare(b.fechaLimite))
  if (cuentan.length === 0) return null
  const mes = cuentan[0].fechaCorte.slice(0, 7)
  const delMes = cuentan.filter((p) => p.fechaCorte.slice(0, 7) === mes)
  const conMonto = delMes.filter((p) => !p.sinDatos)
  return {
    mes,
    total: conMonto.reduce((s, p) => s + (p.monto ?? 0n), 0n),
    aproximado: conMonto.some((p) => p.estado !== 'capturado'),
    vencido: delMes.some((p) => p.dias < 0),
    incompleto: delMes.some((p) => p.sinDatos === true),
    soloManual: delMes.some((p) => p.soloManual === true),
    pagos: delMes,
    despues: cuentan.filter((p) => p.fechaCorte.slice(0, 7) > mes),
  }
}

// La ayuda de la tarjeta "Tarjetas": agregar una si no hay ninguna, o
// completar el día de corte y de pago de las que no lo tienen (sin ellos no
// hay estimado). null si todas están completas.
export function ayudaTarjetas(cuentas: Cuenta[]): string | null {
  const tarjetas = cuentas.filter((c) => c.tipo === 'tarjeta')
  if (tarjetas.length === 0)
    return 'Agrega tu tarjeta de crédito con su día de corte y de pago para estimar cuánto pagar.'
  const incompletas = tarjetas.filter((c) => c.corte === undefined || c.limite === undefined).map((c) => c.nombre)
  if (incompletas.length === 0) return null
  const nombres =
    incompletas.length === 1 ? incompletas[0] : incompletas.slice(0, -1).join(', ') + ' y ' + incompletas[incompletas.length - 1]
  return 'Completa el día de corte y de pago de ' + nombres + ' para estimar cuánto pagar.'
}

// De qué cuenta de Finanzas salió (o a cuál llegó) un movimiento, para
// mostrarlo en la lista. La compra con tarjeta busca una tarjeta del mismo
// banco con la misma terminación (sin terminación en el aviso, la única tarjeta
// de ese banco); una transferencia o un pago desde la cuenta busca la única
// cuenta de ese banco. Sin coincidencia segura dice solo «Tarjeta» o «Cuenta»;
// sin `medio` (por revisar, ignorado) no dice nada. Con `pagos`
// (`pagosDeTarjeta`), un pago de tarjeta con cuenta y tarjeta resueltas dice
// «cuenta → tarjeta» en cualquiera de sus dos avisos. Un gasto anotado a mano
// dice el nombre de la cuenta elegida, o «Cuenta borrada».
export function cuentaDelMovimiento(m: Movimiento, cuentas: Cuenta[], pagos?: Map<string, PagoTarjeta>): string {
  if (m.cuentaId) return cuentas.find((c) => c.id === m.cuentaId)?.nombre ?? 'Cuenta borrada'
  if (!m.medio) return ''
  if (pagos && m.clase === 'pagoTarjeta') {
    const p = pagos.get(m.id) ?? [...pagos.values()].find((x) => x.ladoTarjeta?.id === m.id)
    if (p?.cuenta && p.tarjeta) return `${p.cuenta.nombre} → ${p.tarjeta.nombre}`
  }
  // Una compra con tarjeta de débito se nombra por la cuenta del banco.
  const tipo = m.medio === 'tarjeta' && !m.debito ? 'tarjeta' : 'cuenta'
  const delBanco = cuentas.filter((c) => c.tipo === tipo && bancoTarjeta(c) === m.banco)
  if (tipo === 'tarjeta') {
    const t = m.terminacion
      ? delBanco.filter((c) => c.terminacion === m.terminacion)
      : delBanco
    if (t.length === 1) return t[0].nombre
    return m.terminacion ? `Tarjeta ${m.terminacion}` : 'Tarjeta'
  }
  if (delBanco.length === 1) return delBanco[0].nombre
  return m.terminacion ? `Cuenta ${m.terminacion}` : 'Cuenta'
}
