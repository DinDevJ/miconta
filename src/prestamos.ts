// Préstamos que hace el dueño («Te deben»): la tabla de pagos con pago fijo
// (amortización con interés anual sobre saldo), el estado según los pagos
// marcados y la lectura tolerante de la fila. Cada préstamo es una fila de la
// tabla `prestamos` con el JSON en `payload` (sin `id` ni `creada`, que son el
// `$id` y la columna `creada`). La tabla de pagos no se guarda: se calcula
// siempre de los datos del préstamo. Puro y probado (`tests/prestamos.test.mjs`).
// Nada de esto entra en Tengo, Neto, «Por cobrar» ni en cifras fiscales.
import type { Cuenta } from './finanzas.ts'
import { money, units } from './model.ts'
import { normalizarMonto, type Movimiento } from './movimientos.ts'

export type PagoMarcado = { no: number; fecha: string; monto: string; movimientoId?: string }
export type Prestamo = {
  id: string
  // A quién le prestó (máx. 80).
  persona: string
  // MXN normalizado > 0, hasta 2 decimales.
  monto: string
  // Fecha en que salió el dinero (AAAA-MM-DD).
  entregado: string
  // % anual, de 0 a 100 con hasta 2 decimales, como texto.
  tasa: string
  meses: number
  dia: 'ultimo' | number
  // Mes del primer pago (AAAA-MM).
  primerPago: string
  // Cuenta de Finanzas de la que salió (nunca una tarjeta); se conserva aunque se borre.
  cuentaId?: string
  nota?: string
  // Aviso del banco de la transferencia con la que salió el dinero.
  salidaId?: string
  // Un registro por pago marcado, ordenados por `no` (1..meses).
  pagos: PagoMarcado[]
  creada: string
}
export type DatosPrestamo = Omit<Prestamo, 'id' | 'creada' | 'pagos'> & { pagos?: PagoMarcado[] }
// Montos en millonésimas (`units`), siempre en centavos exactos.
export type FilaTabla = { no: number; fecha: string; pago: bigint; interes: bigint; saldo: bigint }
export type EstadoPrestamo = {
  total: bigint
  intereses: bigint
  pagado: bigint
  teDeben: bigint
  porcentaje: number
  liquidado: boolean
  atrasados: FilaTabla[]
  proximo: FilaTabla | null
  interesesPorAno: { ano: string; monto: bigint }[]
}

export const MAX_PRESTAMOS = 100
export const MAX_PERSONA = 80
export const MAX_NOTA_PRESTAMO = 500
export const MAX_MESES_PRESTAMO = 120

const MONTO = /^\d{1,15}(\.\d{1,2})?$/
const TASA = /^\d{1,3}(\.\d{1,2})?$/
const MES = /^(\d{4})-(0[1-9]|1[0-2])$/
const FECHA = /^(\d{4})-(\d{2})-(\d{2})$/

const montoValido = (m: unknown): m is string => typeof m === 'string' && MONTO.test(m) && /[1-9]/.test(m)
const tasaValida = (t: unknown): t is string => typeof t === 'string' && TASA.test(t) && units(t) <= units('100')
const mesValido = (m: unknown): m is string => typeof m === 'string' && MES.test(m)
const entero = (v: unknown, min: number, max: number): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max
const diaValido = (d: unknown): d is 'ultimo' | number => d === 'ultimo' || entero(d, 1, 28)
function fechaValida(f: unknown): f is string {
  if (typeof f !== 'string') return false
  const m = FECHA.exec(f)
  if (!m) return false
  return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).toISOString().slice(0, 10) === f
}
const pagoValido = (p: unknown, meses: number): p is PagoMarcado =>
  !!p &&
  typeof p === 'object' &&
  entero((p as PagoMarcado).no, 1, meses) &&
  fechaValida((p as PagoMarcado).fecha) &&
  montoValido((p as PagoMarcado).monto)

// Fecha (AAAA-MM-DD) del pago número `no`: el mes `primerPago` + (no − 1),
// el último día de ese mes o el día fijo (que nunca pasa del 28).
export function fechaDelPago(primerPago: string, dia: 'ultimo' | number, no: number): string {
  const [a, m] = primerPago.split('-').map(Number)
  const indice = a * 12 + (m - 1) + (no - 1)
  const ano = Math.floor(indice / 12)
  const mes = (indice % 12) + 1
  const ultimo = new Date(Date.UTC(ano, mes, 0)).getUTCDate()
  const d = dia === 'ultimo' ? ultimo : Math.min(dia, ultimo)
  return `${String(ano).padStart(4, '0')}-${String(mes).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}

// num/den a la mitad hacia arriba (num, den ≥ 0).
const redondeo = (num: bigint, den: bigint) => (2n * num + den) / (2n * den)
// Millonésimas a centavos y de regreso (los montos guardados tienen ≤ 2 decimales).
const aCentavos = (v: bigint) => v / 10_000n
const deCentavos = (c: bigint) => c * 10_000n

// La tabla del papel: pago fijo redondeado a centavos (la mitad hacia arriba),
// interés de cada mes = saldo · tasa / 12 redondeado igual, y el último pago es
// el saldo más su interés (absorbe el redondeo). Con tasa 0, el monto entre los
// meses hacia abajo y el último se lleva el resto. Con t = tasa en centésimas
// de punto y B = 120000 (12 meses · 100 % · 100), r = t / B y
// pago = P · t · A^n / (B · (A^n − B^n)) con A = B + t, exacto en enteros.
// Con datos inválidos (monto sin normalizar como «$10,000», tasa con más de 2
// decimales, plazo, día o mes fuera de rango) da [] en vez de tronar: la vista
// previa en vivo puede llamarla con lo que se va tecleando.
export function tablaPagos(p: Pick<Prestamo, 'monto' | 'tasa' | 'meses' | 'dia' | 'primerPago'>): FilaTabla[] {
  const n = p.meses
  if (!entero(n, 1, MAX_MESES_PRESTAMO)) return []
  if (!montoValido(p.monto) || !tasaValida(p.tasa) || !diaValido(p.dia) || !mesValido(p.primerPago)) return []
  const capital = aCentavos(units(p.monto))
  const t = units(p.tasa) / 10_000n
  const B = 120_000n
  const A = B + t
  const nB = BigInt(n)
  const fijo = t === 0n ? capital / nB : redondeo(capital * t * A ** nB, B * (A ** nB - B ** nB))
  const filas: FilaTabla[] = []
  let saldo = capital
  for (let no = 1; no <= n; no++) {
    const interes = redondeo(saldo * t, B)
    // Nunca más que lo que se debe: el saldo no baja de 0.
    const pago = no === n ? saldo + interes : fijo < saldo + interes ? fijo : saldo + interes
    saldo = saldo + interes - pago
    filas.push({
      no,
      fecha: fechaDelPago(p.primerPago, p.dia, no),
      pago: deCentavos(pago),
      interes: deCentavos(interes),
      saldo: deCentavos(saldo),
    })
  }
  return filas
}

// Te deben = total programado − lo marcado (nunca < 0); liquidado cuando lo
// marcado cubre el total. Atrasado: un pago sin marcar cuya fecha ya pasó (el
// del día de hoy todavía no). El próximo es el primero sin marcar. Los
// intereses cobrados son el interés de la fila de cada pago marcado, por el año
// de la fecha en que se marcó (para el contador); la tabla no se recalcula.
export function estadoPrestamo(p: Prestamo, hoy: string): EstadoPrestamo {
  const tabla = tablaPagos(p)
  const total = tabla.reduce((s, f) => s + f.pago, 0n)
  const intereses = tabla.reduce((s, f) => s + f.interes, 0n)
  const pagado = p.pagos.reduce((s, x) => s + units(x.monto), 0n)
  const teDeben = total > pagado ? total - pagado : 0n
  const liquidado = pagado >= total
  const porcentaje = total > 0n ? Math.min(100, Number((pagado * 100n) / total)) : 100
  const marcados = new Set(p.pagos.map((x) => x.no))
  const sinMarcar = liquidado ? [] : tabla.filter((f) => !marcados.has(f.no))
  const porAno = new Map<string, bigint>()
  for (const x of p.pagos) {
    const fila = tabla[x.no - 1]
    if (!fila || fila.interes === 0n) continue
    const ano = x.fecha.slice(0, 4)
    porAno.set(ano, (porAno.get(ano) ?? 0n) + fila.interes)
  }
  return {
    total,
    intereses,
    pagado,
    teDeben,
    porcentaje,
    liquidado,
    atrasados: sinMarcar.filter((f) => f.fecha < hoy),
    proximo: sinMarcar[0] ?? null,
    interesesPorAno: [...porAno].sort(([a], [b]) => (a < b ? -1 : 1)).map(([ano, monto]) => ({ ano, monto })),
  }
}

// Null si lo marcado es el pago del mes; si no, cuánto falta o sobra.
export function diferenciaPago(fila: FilaTabla, marcado: PagoMarcado): string | null {
  const llego = units(marcado.monto)
  const dif = llego - fila.pago
  if (dif === 0n) return null
  const pagaron = `Pagaron ${money(llego, 'MXN')}`
  return dif < 0n ? `${pagaron}; faltan ${money(-dif, 'MXN')}` : `${pagaron}; ${money(dif, 'MXN')} de más`
}

// Marca (o corrige) el pago `pago.no`; los pagos quedan ordenados por `no`.
export function conPagoMarcado(p: Prestamo, pago: PagoMarcado): Prestamo {
  const pagos = [...p.pagos.filter((x) => x.no !== pago.no), pago].sort((a, b) => a.no - b.no)
  return { ...p, pagos }
}
export function sinPagoMarcado(p: Prestamo, no: number): Prestamo {
  return { ...p, pagos: p.pagos.filter((x) => x.no !== no) }
}

const TASA_ERROR = 'La tasa debe ser de 0% a 100%, con hasta 2 decimales.'

// Null si el préstamo sirve; si no, el motivo en español. El monto se
// normaliza con `normalizarMonto` (`payloadPrestamo` guarda el normalizado).
// `cuentas` son las de Finanzas: el dinero sale de una cuenta o un apartado,
// nunca de una tarjeta. El plazo no puede quedar por debajo de un pago ya
// marcado, para no perderlo al editar.
export function prestamoError(d: DatosPrestamo, cuentas: Cuenta[]): string | null {
  const persona = typeof d.persona === 'string' ? d.persona.trim() : ''
  if (!persona) return 'Escribe a quién le prestaste.'
  if (persona.length > MAX_PERSONA) return 'El nombre puede tener hasta 80 caracteres.'
  const monto = typeof d.monto === 'string' ? normalizarMonto(d.monto) : ''
  if (!MONTO.test(monto)) return 'Escribe el monto con números, con hasta 2 decimales.'
  if (!/[1-9]/.test(monto)) return 'El monto debe ser mayor que $0.'
  if (!fechaValida(d.entregado)) return 'La fecha en que prestaste debe ser AAAA-MM-DD.'
  if (!tasaValida(d.tasa)) return TASA_ERROR
  if (!entero(d.meses, 1, MAX_MESES_PRESTAMO)) return 'El plazo debe ser de 1 a 120 meses.'
  if (!diaValido(d.dia)) return 'El día de pago debe ser del 1 al 28 o el último del mes.'
  if (!mesValido(d.primerPago)) return 'El primer pago debe ser un mes AAAA-MM.'
  if (d.primerPago < d.entregado.slice(0, 7)) return 'El primer pago no puede ser antes del mes en que prestaste.'
  // '' (un select en «ninguna») es lo mismo que sin cuenta, como en payloadPrestamo.
  if (d.cuentaId !== undefined && d.cuentaId !== '') {
    const c = cuentas.find((x) => x.id === d.cuentaId)
    if (!c) return 'Esa cuenta ya no existe; elige otra.'
    if (c.tipo === 'tarjeta') return 'El dinero sale de una cuenta, no de una tarjeta.'
  }
  if (d.nota !== undefined) {
    if (typeof d.nota !== 'string') return 'La nota debe ser texto.'
    if (d.nota.length > MAX_NOTA_PRESTAMO) return 'La nota puede tener hasta 500 caracteres.'
  }
  const vistos = new Set<number>()
  for (const x of d.pagos ?? []) {
    if (!entero(x?.no, 1, Number.MAX_SAFE_INTEGER)) return 'Hay un pago marcado sin número.'
    if (x.no > d.meses) return `Ya marcaste el pago ${x.no}; el plazo no puede ser menor.`
    if (vistos.has(x.no)) return `El pago ${x.no} está marcado dos veces.`
    vistos.add(x.no)
    if (!fechaValida(x.fecha)) return `La fecha del pago ${x.no} debe ser AAAA-MM-DD.`
    if (!montoValido(x.monto)) return `El monto del pago ${x.no} debe ser mayor que $0, con hasta 2 decimales.`
  }
  return null
}

// Una fila de `prestamos` como préstamo. Tolerante, como `readMeta`: un payload
// ilegible o sin algún campo obligatorio válido da null (la fila se omite); los
// opcionales inválidos se ignoran; la persona se recorta a 80 y la nota a 500;
// los pagos inválidos o fuera de 1..meses se descartan y un `no` repetido
// conserva el último. Una `cuentaId` borrada se conserva.
export function readPrestamo(row: { $id: string; creada?: unknown; payload?: unknown }): Prestamo | null {
  let raw: unknown = row.payload
  if (typeof raw === 'string') {
    try {
      raw = JSON.parse(raw)
    } catch {
      return null
    }
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const p = raw as Record<string, unknown>
  const persona = typeof p.persona === 'string' ? p.persona.trim().slice(0, MAX_PERSONA).trim() : ''
  if (!persona || !montoValido(p.monto) || !fechaValida(p.entregado) || !tasaValida(p.tasa)) return null
  if (!entero(p.meses, 1, MAX_MESES_PRESTAMO) || !diaValido(p.dia) || !mesValido(p.primerPago)) return null
  const meses = p.meses
  const porNo = new Map<number, PagoMarcado>()
  for (const x of Array.isArray(p.pagos) ? p.pagos : []) {
    if (!pagoValido(x, meses)) continue
    const pago: PagoMarcado = { no: x.no, fecha: x.fecha, monto: x.monto }
    if (typeof x.movimientoId === 'string' && x.movimientoId) pago.movimientoId = x.movimientoId
    porNo.set(x.no, pago)
  }
  const out: Prestamo = {
    id: row.$id,
    persona,
    monto: p.monto,
    entregado: p.entregado,
    tasa: p.tasa,
    meses,
    dia: p.dia,
    primerPago: p.primerPago,
    pagos: [...porNo.values()].sort((a, b) => a.no - b.no),
    creada: typeof row.creada === 'string' ? row.creada : '',
  }
  if (typeof p.cuentaId === 'string' && p.cuentaId) out.cuentaId = p.cuentaId
  if (typeof p.nota === 'string' && p.nota.trim()) out.nota = p.nota.slice(0, MAX_NOTA_PRESTAMO)
  if (typeof p.salidaId === 'string' && p.salidaId) out.salidaId = p.salidaId
  return out
}

// El JSON del `payload` de la fila, sin `id` ni `creada` y sin los opcionales
// vacíos. El monto va normalizado (`normalizarMonto`), para que lo tecleado
// («$10,000») no dé una fila que `readPrestamo` descarte al leerla.
export function payloadPrestamo(p: Prestamo | DatosPrestamo): string {
  const out: Record<string, unknown> = {
    persona: p.persona,
    monto: normalizarMonto(p.monto),
    entregado: p.entregado,
    tasa: p.tasa,
    meses: p.meses,
    dia: p.dia,
    primerPago: p.primerPago,
  }
  if (p.cuentaId) out.cuentaId = p.cuentaId
  if (p.nota) out.nota = p.nota
  if (p.salidaId) out.salidaId = p.salidaId
  out.pagos = (p.pagos ?? []).map((x) =>
    x.movimientoId
      ? { no: x.no, fecha: x.fecha, monto: x.monto, movimientoId: x.movimientoId }
      : { no: x.no, fecha: x.fecha, monto: x.monto },
  )
  return JSON.stringify(out)
}

// ---------------------------------------------------------------- avisos del banco

// Hacia dónde movió el dinero un aviso, para ligarlo a un préstamo: una salida
// puede ser la entrega y una entrada, un pago. El `sentido` del lector manda; si
// no lo trae, un gasto sale y un ingreso entra. Sin monto, un gasto anotado a
// mano, un aviso de cajita o una compra con tarjeta de crédito no se ligan
// (null): el dinero del préstamo sale de una cuenta, nunca de una tarjeta.
export function direccionAviso(m: Movimiento): 'sale' | 'entra' | null {
  if (m.monto === null || m.monto <= 0n || m.manual || m.clase === 'cajita') return null
  if (m.medio === 'tarjeta' && !m.debito) return null
  if (m.sentido) return m.sentido
  if (m.tipo === 'gasto') return 'sale'
  if (m.tipo === 'ingreso') return 'entra'
  return null
}

// Millonésimas a texto decimal con 2 decimales (centavos a la mitad hacia
// arriba), el formato de `PagoMarcado.monto`.
function enCentavos(v: bigint): string {
  const c = (v + 5_000n) / 10_000n
  return `${c / 100n}.${String(c % 100n).padStart(2, '0')}`
}

// El aviso `avisoId` es la transferencia con la que salió el dinero.
export function ligarEntrega(p: Prestamo, avisoId: string): Prestamo {
  return { ...p, salidaId: avisoId }
}

// Marca el pago `no` con la fecha y el monto del aviso, ligado a él. Un aviso
// va en un solo pago: si ya estaba en otro, se quita de ahí. Sin monto o con
// un número fuera del plazo, el préstamo no cambia.
export function ligarPago(p: Prestamo, no: number, m: Movimiento, avisoId: string): Prestamo {
  if (m.monto === null || m.monto <= 0n || !entero(no, 1, p.meses)) return p
  const limpio = { ...p, pagos: p.pagos.filter((x) => x.movimientoId !== avisoId) }
  return conPagoMarcado(limpio, { no, fecha: m.fecha, monto: enCentavos(m.monto), movimientoId: avisoId })
}

// Quita el aviso del préstamo: si era la entrega, `salidaId`; si era un pago,
// ese pago deja de estar marcado. Lo demás no cambia.
export function desligarAviso(p: Prestamo, avisoId: string): Prestamo {
  const out: Prestamo = { ...p, pagos: p.pagos.filter((x) => x.movimientoId !== avisoId) }
  if (out.salidaId === avisoId) delete out.salidaId
  return out
}

// El número del primer pago sin marcar (el que se propone al ligar un aviso
// que entra); null si ya están todos.
export function primerPagoSinMarcar(p: Prestamo): number | null {
  const marcados = new Set(p.pagos.map((x) => x.no))
  for (let no = 1; no <= p.meses; no++) if (!marcados.has(no)) return no
  return null
}

// El préstamo que ya tiene el aviso (como entrega o en un pago), aunque al
// aviso le falte su marca (se guardó el préstamo, pero no el aviso).
export function prestamoDelAviso(
  prestamos: Prestamo[],
  avisoId: string,
): { prestamo: Prestamo; tipo: 'entrega' } | { prestamo: Prestamo; tipo: 'pago'; no: number } | null {
  for (const prestamo of prestamos) {
    if (prestamo.salidaId === avisoId) return { prestamo, tipo: 'entrega' }
    const pago = prestamo.pagos.find((x) => x.movimientoId === avisoId)
    if (pago) return { prestamo, tipo: 'pago', no: pago.no }
  }
  return null
}
