// Deuda de tarjetas y compras a meses (MSI), sin o con intereses. Puro y
// probado; fechas AAAA-MM-DD, meses AAAA-MM, montos en millonésimas `bigint`.
//
// La deuda capturada de una tarjeta manda. Ya incluye lo que falta de sus
// compras a meses sin intereses: "Debo" nunca suma las MSI, solo las informa
// (`aMeses`). De las compras con intereses no se sabe si el banco mete los
// intereses futuros en su saldo: se informan aparte (`conIntereses`) y nunca se
// suman a la deuda.
import { avisoDespuesDelSaldo, fechaBase, normalizarMonto, saldoError, ultimoSaldo, type Cuenta, type Finanzas, type Msi } from './finanzas.ts'
import { units } from './model.ts'
import { readDate } from './settings.ts'
import { bancoConComprasTarjeta, type Movimiento } from './movimientos.ts'
import { estimados, sinAjustesAnteriores } from './rendimiento.ts'
import { aPagarEstimado, bancoTarjeta, corteQueContiene, costoMsi, esDeLaTarjeta, mensualidades, pagosDeTarjeta, periodoTarjeta } from './tarjetas.ts'

// `mensualidades` y `costoMsi` viven en tarjetas.ts (la usa `aPagarEstimado`)
// para no crear un ciclo de imports entre los dos módulos.
export { costoMsi, mensualidades }

// Cómo va una compra a meses al `ultimoCorte` (AAAA-MM): facturadas son las
// mensualidades de un corte ≤ ese mes; por facturar (lo que falta en
// mensualidades), la suma de las demás. `interesesPorPagar` es ~cuánto de eso
// son intereses, con reparto lineal (intereses × restantes / meses, hacia
// abajo): es aproximado y la UI lo marca con «~». 0 sin intereses.
export function estadoMsi(
  m: Msi,
  ultimoCorte: string,
): {
  mensualidad: bigint
  facturadas: number
  restantes: number
  porFacturar: bigint
  interesesPorPagar: bigint
  termina: string
} {
  const lista = mensualidades(m)
  const pendientes = lista.filter((k) => k.mes > ultimoCorte)
  return {
    mensualidad: lista[0].monto,
    facturadas: lista.length - pendientes.length,
    restantes: pendientes.length,
    porFacturar: pendientes.reduce((s, k) => s + k.monto, 0n),
    interesesPorPagar: (costoMsi(m).intereses * BigInt(pendientes.length)) / BigInt(m.meses),
    termina: lista[lista.length - 1].mes,
  }
}

// El primer mes que propone el formulario: el del corte que cierra el periodo
// de la compra. Sin día de corte, el mes de la compra.
export function primerMesPropuesto(t: Cuenta, fecha: string): string {
  return (t.corte === undefined ? fecha : corteQueContiene(t.corte, fecha)).slice(0, 7)
}

export type DeudaTarjeta = {
  tarjeta: Cuenta
  monto: bigint | null
  estado: 'capturado' | 'estimado' | 'desactualizado' | 'sinCaptura'
  // Lo que falta por facturar de las compras SIN intereses: está dentro de la deuda.
  aMeses: bigint
  // Las compras CON intereses, aparte (no entran en «de eso»): lo que falta en
  // mensualidades y ~cuánto de eso son intereses.
  conIntereses: { faltan: bigint; intereses: bigint }
  sinAvisos: boolean
  // La captura es anterior a los avisos cargados (`sinAjustesAnteriores`).
  sinAjustesAnteriores: boolean
  // Se sumó alguna compra de Nu sin terminación: el aviso no dice si fue con
  // débito o crédito (sin confirmar con avisos reales), así que la deuda puede
  // salir de más hasta la siguiente captura.
  posibleDebito: boolean
  // Compras a meses del periodo por pagar sin ligar cuyo aviso sí llegó.
  sinLigar: Msi[]
  // Gastos anotados a mano de esta tarjeta sumados a la deuda.
  manuales: number
}

// El último corte cerrado de la tarjeta (AAAA-MM); sin corte o límite, el mes de hoy.
export function ultimoCorte(t: Cuenta, hoy: string): string {
  return t.corte !== undefined && t.limite !== undefined ? periodoTarjeta(t, hoy).hasta.slice(0, 7) : hoy.slice(0, 7)
}

// Lo que falta por facturar de las compras a meses de la tarjeta, al último
// corte cerrado: sin intereses (`aMeses`, dentro de la deuda capturada) y con
// intereses (`conIntereses`, aparte).
function porFacturar(t: Cuenta, hoy: string): Pick<DeudaTarjeta, 'aMeses' | 'conIntereses'> {
  const corte = ultimoCorte(t, hoy)
  let aMeses = 0n
  const conIntereses = { faltan: 0n, intereses: 0n }
  for (const m of t.msi ?? []) {
    const e = estadoMsi(m, corte)
    if (!m.intereses) aMeses += e.porFacturar
    else {
      conIntereses.faltan += e.porFacturar
      conIntereses.intereses += e.interesesPorPagar
    }
  }
  return { aMeses, conIntereses }
}

// Deuda estimada hoy: la última deuda capturada + las compras con tarjeta de
// esta tarjeta (mismo criterio que `aPagarEstimado`) − los pagos resueltos a
// esta tarjeta (`pagosDeTarjeta`, en la fecha en que la tarjeta los recibió),
// tengan o no cuenta de origen; solo los avisos posteriores al saldo
// (`avisoDespuesDelSaldo`) y hasta hoy; mínimo 0. Un pago visto del lado de la
// tarjeta ("Recibimos tu pago") que no se puede ligar a una sola tarjeta (varias
// tarjetas del banco y el aviso sin terminación) no se resta: deja
// desactualizada cada tarjeta de ese banco. Si su banco no tiene lector de compras con
// tarjeta (`sinAvisos`), queda lo capturado más los gastos anotados a mano de
// esta tarjeta posteriores al saldo y hasta hoy ('estimado' si hubo alguno).
// Un gasto anotado a mano se atribuye por su `cuentaId` (`esDeLaTarjeta`) y
// nunca deja `posibleDebito`. Con `avisosDesde` (AAAA-MM, primer mes de
// avisos cargados), una captura anterior a ellos es al menos "estimado":
// "estimado sin ajustes anteriores".
export function deudaTarjeta(
  t: Cuenta,
  cuentas: Cuenta[],
  movs: Movimiento[],
  hoy: string,
  avisosDesde?: string,
): DeudaTarjeta {
  const banco = bancoTarjeta(t)
  const sinAvisos = banco === null || !bancoConComprasTarjeta(banco)
  const { aMeses, conIntereses } = porFacturar(t, hoy)
  const sinLigar = msiSinLigar(t, cuentas, movs, hoy)
  const fijo = { tarjeta: t, aMeses, conIntereses, sinAvisos, sinLigar, sinAjustesAnteriores: false, posibleDebito: false, manuales: 0 }
  const s = ultimoSaldo(t, hoy.slice(0, 7))
  if (!s) return { ...fijo, monto: null, estado: 'sinCaptura' }
  let monto = units(s.monto)
  const unica = banco !== null && cuentas.filter((c) => c.tipo === 'tarjeta' && bancoTarjeta(c) === banco).length === 1
  // Las compras con tarjeta de esta tarjeta posteriores al saldo y hasta hoy.
  const compras = movs.filter(
    (m): m is Movimiento & { monto: bigint } =>
      m.tipo === 'gasto' &&
      m.medio === 'tarjeta' &&
      m.monto !== null &&
      m.fecha <= hoy &&
      avisoDespuesDelSaldo(m, s) &&
      esDeLaTarjeta(m, t, unica),
  )
  if (sinAvisos) {
    // Sin lector de compras: solo lo anotado a mano (de un aviso no se sabe nada).
    const manuales = compras.filter((m) => m.manual)
    for (const m of manuales) monto += m.monto
    return { ...fijo, monto, estado: manuales.length > 0 ? 'estimado' : 'capturado', manuales: manuales.length }
  }

  const base = fechaBase(s)
  const anteriores = sinAjustesAnteriores(base, avisosDesde)
  let aplicados = 0
  let manuales = 0
  let desactualizado = false
  let posibleDebito = false
  for (const m of compras) {
    monto += m.monto
    aplicados++
    if (m.manual) manuales++
    else if (banco === 'Nu' && !m.terminacion) posibleDebito = true
  }
  for (const p of pagosDeTarjeta(movs, cuentas).values()) {
    // Cuando la tarjeta lo recibió: el aviso del lado tarjeta, o el del lado
    // cuenta si solo llegó ese (`fechaTarjeta` es la de ese mismo aviso).
    const recibido = { fecha: p.fechaTarjeta, instante: (p.ladoTarjeta ?? p.ladoCuenta)?.instante }
    if (!avisoDespuesDelSaldo(recibido, s) || p.fechaTarjeta > hoy) continue
    if (p.tarjeta?.id === t.id) {
      monto -= p.monto
      aplicados++
    } else if (p.tarjeta === null && p.ladoTarjeta?.banco === banco && !p.ladoTarjeta.terminacion) {
      // Sin terminación y con varias tarjetas del banco: pudo ser esta. (Con
      // terminación, `pagosDeTarjeta` ya la habría ligado si fuera la suya.)
      desactualizado = true
    }
  }
  return {
    tarjeta: t,
    monto: monto > 0n ? monto : 0n,
    estado: desactualizado ? 'desactualizado' : aplicados > 0 || anteriores ? 'estimado' : 'capturado',
    aMeses,
    conIntereses,
    sinAvisos,
    sinAjustesAnteriores: anteriores,
    posibleDebito,
    sinLigar,
    manuales,
  }
}

// El encabezado de Finanzas: Debo (deudas capturadas o estimadas; las tarjetas
// sin captura quedan fuera y se cuentan), Tengo (saldo estimado de cuentas y
// apartados, o el capturado) y Neto = Tengo − Debo. `incompleto` si algún
// saldo quedó en 0 o desactualizado; `generan30d`, lo que rinden en 30 días;
// `sinAjustesAnteriores`, cuántos saldos son anteriores a los avisos cargados
// desde `avisosDesde` (AAAA-MM).
export function encabezado(
  f: Finanzas,
  movs: Movimiento[],
  hoy: string,
  avisosDesde?: string,
): {
  debo: bigint
  tengo: bigint
  neto: bigint
  tarjetas: DeudaTarjeta[]
  sinCaptura: number
  incompleto: boolean
  generan30d: bigint
  sinAjustesAnteriores: number
} {
  const tarjetas = f.cuentas
    .filter((c) => c.tipo === 'tarjeta')
    .map((t) => deudaTarjeta(t, f.cuentas, movs, hoy, avisosDesde))
  const debo = tarjetas.reduce((s, d) => s + (d.monto ?? 0n), 0n)
  const est = estimados(f, movs, hoy, avisosDesde)
  const mes = hoy.slice(0, 7)
  let tengo = 0n
  let incompleto = false
  let generan30d = 0n
  for (const c of f.cuentas) {
    if (c.tipo === 'tarjeta') continue
    const e = est.get(c.id)
    if (e) {
      tengo += e.monto
      generan30d += e.rendimiento30d
      if (e.enCero || e.estado === 'desactualizado') incompleto = true
      continue
    }
    const s = ultimoSaldo(c, mes)
    if (s) tengo += units(s.monto)
  }
  return {
    debo,
    tengo,
    neto: tengo - debo,
    tarjetas,
    sinCaptura: tarjetas.filter((d) => d.estado === 'sinCaptura').length,
    incompleto,
    generan30d,
    sinAjustesAnteriores:
      tarjetas.filter((d) => d.sinAjustesAnteriores).length +
      [...est.values()].filter((e) => e.sinAjustesAnteriores).length,
  }
}

const dias = (a: string, b: string) => Math.abs(Date.parse(a + 'T12:00:00Z') - Date.parse(b + 'T12:00:00Z')) / 86_400_000

// Los avisos que pueden ser la compra a meses de `fecha` y `monto` (tecleados
// en el formulario): gastos con tarjeta de esta tarjeta (`esDeLaTarjeta`: mismo
// banco y terminación, sin terminación solo si es la única tarjeta del banco, o
// un gasto anotado a mano con esta tarjeta), a ±3 días de la fecha y con monto
// a ±1%. `ligados` son los avisos de otras compras a meses.
export function avisosParaMsi(
  t: Cuenta,
  cuentas: Cuenta[],
  movs: Movimiento[],
  fecha: string,
  monto: string,
  ligados: ReadonlySet<string>,
): Movimiento[] {
  const banco = bancoTarjeta(t)
  if (!readDate(fecha) || saldoError(normalizarMonto(monto)) !== null) return []
  const total = units(normalizarMonto(monto))
  if (total <= 0n) return []
  const unica = banco !== null && cuentas.filter((c) => c.tipo === 'tarjeta' && bancoTarjeta(c) === banco).length === 1
  return movs.filter((m) => {
    if (m.tipo !== 'gasto' || m.medio !== 'tarjeta' || m.monto === null) return false
    if (ligados.has(m.id) || dias(m.fecha, fecha) > 3) return false
    if (!esDeLaTarjeta(m, t, unica)) return false
    const dif = m.monto > total ? m.monto - total : total - m.monto
    return dif * 100n <= total
  })
}

// Las compras a meses sin aviso ligado del periodo por pagar de la tarjeta cuyo
// aviso sí llegó y ya se cuenta completo en "Pagar ~$X" (`aPagarEstimado`): hay
// algo que ligar. Sin corte y límite no hay periodo. La tarjeta es "única" de
// su banco con el criterio de `proximosPagos` (tarjetas con corte y límite).
export function msiSinLigar(t: Cuenta, cuentas: Cuenta[], movs: Movimiento[], hoy: string): Msi[] {
  if (t.corte === undefined || t.limite === undefined) return []
  const banco = bancoTarjeta(t)
  const unica =
    banco !== null &&
    cuentas.filter(
      (c) => c.tipo === 'tarjeta' && c.corte !== undefined && c.limite !== undefined && bancoTarjeta(c) === banco,
    ).length === 1
  return aPagarEstimado(t, movs, hoy, unica, cuentas).sinLigar
}
