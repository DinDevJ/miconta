// Lectura de avisos bancarios (notificaciones del celular y correos) como
// movimientos. Puro y probado: sin I/O. Montos en millonésimas `bigint`.
import type { Receipt } from './api.ts'
import { units } from './model.ts'

export type Banco = 'Nu' | 'BBVA' | 'Mercado Pago' | 'Banamex' | 'Correo' | 'Otro'
// `cajita` solo lo produce el lector de avisos de cajita de Nu: nunca es
// gasto, ingreso, traspaso, impuestos ni "por revisar", y no se elige en
// reglas ni en correcciones (`TIPOS_ELEGIBLES`).
export type TipoMov = 'gasto' | 'ingreso' | 'traspaso' | 'impuestos' | 'ignorado' | 'revisar' | 'cajita'

export const CATEGORIAS = [
  'Comida',
  'Súper',
  'Transporte',
  'Suscripciones',
  'Compras en línea',
  'Servicios',
  'Salud',
  'Negocio',
  'Entretenimiento',
  'Efectivo',
  'Otros',
] as const

// Los tipos que el dueño puede elegir en reglas y correcciones (sin `cajita`).
export const TIPOS_ELEGIBLES: TipoMov[] = ['gasto', 'ingreso', 'traspaso', 'impuestos', 'ignorado', 'revisar']

export type Correccion = { tipo?: TipoMov; categoria?: string; nota?: string }
export type Regla = { texto: string; tipo?: TipoMov; categoria?: string }
// Lo que el dueño contestó a un aviso de cajita: cuánto y a qué cajita, o que
// ya estaba en su saldo capturado. Se guarda en la misma fila del aviso.
export type RespuestaCajita = { monto: string; cuentaId: string } | { enSaldo: true }
// Marca de un aviso ligado a un préstamo (`payload.prestamo`): la transferencia
// con la que salió el dinero (`entrega`) o un pago recibido (`pago`). La
// escribe `marcarAvisoPrestamo` (api.ts).
export type MarcaPrestamo = { prestamoId: string; persona: string; tipo: 'entrega' | 'pago' }
// La marca de préstamo de un payload, o null si falta o está dañada (entonces
// el aviso se lee como si no estuviera ligado). La persona se recorta a 80.
export function marcaPrestamoValida(v: unknown): MarcaPrestamo | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null
  const o = v as Record<string, unknown>
  if (typeof o.prestamoId !== 'string' || !o.prestamoId.trim()) return null
  if (typeof o.persona !== 'string' || !o.persona.trim()) return null
  if (o.tipo !== 'entrega' && o.tipo !== 'pago') return null
  return { prestamoId: o.prestamoId, persona: o.persona.trim().slice(0, 80), tipo: o.tipo }
}
// Un gasto anotado a mano («Agregar gasto»): una fila de `movimientos` creada
// desde el navegador con `fuente: 'manual'`. `monto` normalizado (> 0, hasta 2
// decimales); `banco` y `medio` salen de la cuenta elegida al guardar;
// `capturado` es el instante (ISO) en que se anotó. Solo se usa como
// `recibido` si la fecha del gasto es la de la captura en México (ver
// `filaGastoManual`), para no adelantar una compra de otro día.
export type GastoManual = {
  monto: string
  comercio: string
  categoria: string
  cuentaId: string
  banco: string
  medio: Medio
  nota?: string
  capturado: string
}
export const FUENTE_MANUAL = 'manual'
export type Aviso = {
  id: string
  month: string
  fecha: string
  fuente: string
  estado: 'nuevo' | 'revisado'
  payload: {
    eventId: string
    tipoMensaje: string
    recibido: string
    fuente: string
    fuenteNombre?: string
    titulo?: string
    texto: string
    correccion?: Correccion
    cajita?: RespuestaCajita
    manual?: GastoManual
    prestamo?: MarcaPrestamo
  }
}
// Tolerant parse of a stored payload: null when it is empty, corrupt or not an
// object, so one bad row cannot break a whole month. `texto` is always a string
// ('' when missing, as in a notice whose content Android hid) and a `titulo`
// that is not a string becomes ''.
export function leerPayload(raw: unknown): Aviso['payload'] | null {
  if (typeof raw !== 'string') return null
  let v: unknown
  try {
    v = JSON.parse(raw)
  } catch {
    return null
  }
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null
  const p = v as Record<string, unknown>
  const out = { ...p, texto: typeof p.texto === 'string' ? p.texto : '' } as Aviso['payload']
  if ('titulo' in p && typeof p.titulo !== 'string') out.titulo = ''
  return out
}
// Una fila de la tabla `movimientos` como aviso; null si su payload está dañado.
export function avisoDeFila(row: { $id: string; [columna: string]: any }): Aviso | null {
  const payload = leerPayload(row.payload)
  if (!payload) return null
  return {
    id: row.$id,
    month: row.month,
    fecha: row.fecha,
    fuente: row.fuente,
    estado: row.estado === 'revisado' ? 'revisado' : 'nuevo',
    payload,
  }
}
// Por dónde pasó el dinero según el lector: compra con tarjeta o movimiento de
// la cuenta. `clase` distingue, dentro de eso, lo que puede ser traspaso entre
// cuentas propias ('transferencia'), un pago desde la cuenta a un tercero
// ('pago') y el pago de una tarjeta de crédito ('pagoTarjeta').
export type Medio = 'tarjeta' | 'cuenta'
export type Clase = 'compra' | 'transferencia' | 'pago' | 'pagoTarjeta' | 'cajita'
export type Movimiento = {
  id: string
  fecha: string
  banco: Banco
  tipo: TipoMov
  monto: bigint | null
  comercio: string
  terminacion: string
  categoria: string
  origen: 'lector' | 'regla' | 'correccion' | 'pareja'
  texto: string
  nota: string
  medio?: Medio
  clase?: Clase
  // Solo en avisos de cajita: entrada = dinero que entra a la cajita;
  // `cajita` = id de la cuenta contestada; `enSaldo` = "ya está en mi saldo".
  direccion?: 'entrada' | 'salida'
  cajita?: string
  enSaldo?: true
  // Cuándo llegó el aviso (`payload.recibido`, el `occurred_at` de Message487):
  // `instante` en ms epoch y `hora` HH:MM en México (UTC−6 fija, como la
  // `fecha`). Ausentes si falta o no se puede leer.
  instante?: number
  hora?: string
  // Solo en gastos anotados a mano: la cuenta o tarjeta elegida. Con ella el
  // gasto se atribuye por id exacto (`esDeLaTarjeta`), no por banco.
  manual?: true
  cuentaId?: string
  // Del lector: compra con tarjeta de débito (no puede ser a meses).
  debito?: true
  // Solo del lector, para lo que mueve dinero de una cuenta de banco: 'entra'
  // (depósito) o 'sale' (envío, pago desde la cuenta, cargo a la cuenta o compra
  // con débito). Nunca en compras con tarjeta de crédito, avisos del lado de la
  // tarjeta, cajitas ni gastos anotados a mano. Las reglas, correcciones y
  // `emparejarTraspasos` cambian `tipo` pero no `sentido`: con él `estimados`
  // mueve el saldo de la cuenta aunque el aviso ya sea traspaso o impuestos.
  sentido?: 'entra' | 'sale'
  // Solo en avisos ligados a un préstamo (`payload.prestamo`): la persona. El
  // aviso es traspaso: ni gasto, ni ingreso, ni pago de tarjeta, ni sobres.
  prestamo?: string
}

// Una fila de gasto anotado a mano (por su fuente o por `payload.manual`).
export function esManual(a: Aviso): boolean {
  return a.fuente === FUENTE_MANUAL || a.payload.manual !== undefined
}

// True si la fila es del dueño: su `$permissions` incluye
// `delete("user:<userId>")`, como las que crean la función Go y el navegador
// (`ownerPermissions`). Con `create("users")`, otro usuario del proyecto podría
// crear una fila legible por todos (`read("any")`); así no entra en sus listas.
export function filaDelDueno(row: { $id?: string; $permissions?: unknown }, userId: string): boolean {
  return !!userId && Array.isArray(row.$permissions) && row.$permissions.includes(`delete("user:${userId}")`)
}

const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/i
const MEXICO = -6 * 3_600_000

// Un `recibido` ISO 8601 (con zona) como instante, y su fecha y hora en
// México (UTC−6 fija, igual que la función Go que pone la `fecha`). null si no
// se puede leer.
export function enMexico(recibido: unknown): { instante: number; fecha: string; hora: string } | null {
  if (typeof recibido !== 'string' || !ISO.test(recibido.trim())) return null
  const instante = Date.parse(recibido.trim())
  if (!Number.isFinite(instante)) return null
  const local = new Date(instante + MEXICO).toISOString()
  return { instante, fecha: local.slice(0, 10), hora: local.slice(11, 16) }
}

// Orden de la lista: día descendente; dentro del día, el más reciente primero
// (sin instante, al final de su día); luego id descendente. Lo usan
// `movimientosDe` y `listMovimientos` (api.ts) para no duplicarlo.
export function compararMovimientos(
  a: { fecha: string; id: string; instante?: number },
  b: { fecha: string; id: string; instante?: number },
): number {
  if (a.fecha !== b.fecha) return a.fecha < b.fecha ? 1 : -1
  const ia = a.instante
  const ib = b.instante
  if (ia !== ib) {
    if (ia === undefined) return 1
    if (ib === undefined) return -1
    return ib - ia
  }
  return a.id < b.id ? 1 : a.id > b.id ? -1 : 0
}

// Un aviso de cajita ya contestado (con monto o "ya está en mi saldo").
export function cajitaRespondida(m: Movimiento): boolean {
  return m.monto !== null || m.enSaldo === true
}

// ---------------------------------------------------------------- texto

export function normalizarTexto(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

// ---------------------------------------------------------------- bancos

const PAQUETES: Record<string, Banco> = {
  'com.nu.production': 'Nu',
  'com.bancomer.mbanking': 'BBVA',
  'com.mercadopago.wallet': 'Mercado Pago',
  'com.citibanamex.banamexmobile': 'Banamex',
}
const DOMINIOS: [string, Banco][] = [
  ['nu.com.mx', 'Nu'],
  ['bbva.mx', 'BBVA'],
  ['mercadopago.com', 'Mercado Pago'],
]

export function bancoDe(fuente: string): Banco {
  const f = fuente.trim().toLowerCase()
  if (PAQUETES[f]) return PAQUETES[f]
  if (f.includes('@')) {
    const dominio = f.slice(f.lastIndexOf('@') + 1).replace(/[^a-z0-9.-]/g, '')
    for (const [d, banco] of DOMINIOS) {
      if (dominio === d || dominio.endsWith('.' + d)) return banco
    }
    return 'Correo'
  }
  return 'Otro'
}

// ---------------------------------------------------------------- montos

// Primer `$` con dígitos. Si el formato es ambiguo (miles con espacios,
// coma decimal, más de dos decimales) devuelve null en lugar de adivinar.
const MONTO = /\$\s?(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?/
const TOKEN_MONTO = /\$\s*\d/

export function leerMonto(texto: string): bigint | null {
  const m = MONTO.exec(texto)
  if (!m) return null
  const resto = texto.slice(m.index + m[0].length)
  // Coma o punto con más dígitos, o grupo de 3 dígitos tras un espacio
  // ("$ 1 234,56"): ambiguo. Una hora o fecha después del monto no lo es.
  if (/^([,.]?\d|\s\d{3}(?!\d))/.test(resto)) return null
  return units(m[1].replace(/,/g, '') + (m[2] ? '.' + m[2] : ''))
}

// ---------------------------------------------------------------- lectores

type Lector = {
  banco: Banco
  texto: RegExp
  tipo: TipoMov
  medio: Medio
  clase: Clase
  // Compra con tarjeta de débito (BBVA «Compra con TDD»): sale de la cuenta,
  // nunca es compra a meses.
  debito?: true
  // Grupos con nombre: `c` comercio, `t` terminación.
}

const LECTORES: Lector[] = [
  // Nu
  {
    banco: 'Nu',
    texto:
      /^Compraste en (?<c>.+?)(?: con tu tarjeta(?: con terminaci[oó]n (?<t>\d{3,4}))?)? por \$/i,
    tipo: 'gasto',
    medio: 'tarjeta',
    clase: 'compra',
  },
  { banco: 'Nu', texto: /^Recibiste \$.* en tu Cuenta Nu/i, tipo: 'ingreso', medio: 'cuenta', clase: 'transferencia' },
  { banco: 'Nu', texto: /^Enviaste \$\s?[\d,.]+ a (?<c>.+?)\.?$/i, tipo: 'gasto', medio: 'cuenta', clase: 'transferencia' },
  // La tarjeta Nu recibió un pago.
  { banco: 'Nu', texto: /^Recibimos tu pago por \$/i, tipo: 'traspaso', medio: 'tarjeta', clase: 'pagoTarjeta' },
  { banco: 'Nu', texto: /^El pago de \$\s?[\d,.]+ a (?<c>.+?) fue exitoso/i, tipo: 'gasto', medio: 'cuenta', clase: 'pago' },
  // BBVA
  { banco: 'BBVA', texto: /^COMPRA TDC EN (?<c>.+?) \$/i, tipo: 'gasto', medio: 'tarjeta', clase: 'compra' },
  { banco: 'BBVA', texto: /^Compra con TDD (?<t>\d{4}) en (?<c>.+?) \$/i, tipo: 'gasto', medio: 'tarjeta', clase: 'compra', debito: true },
  { banco: 'BBVA', texto: /abono a tu cuenta \*?(?<t>\d{4}) de \$/i, tipo: 'ingreso', medio: 'cuenta', clase: 'transferencia' },
  // En BBVA el dueño solo tiene la tarjeta: lo que deposita en la cuenta sale
  // para pagarla (traspaso) o para el SAT (lo marca el acuse). Un traspaso a
  // otro banco se empareja con su ingreso.
  { banco: 'BBVA', texto: /cargo a tu cuenta \*?(?<t>\d{4}) de \$/i, tipo: 'traspaso', medio: 'cuenta', clase: 'pagoTarjeta' },
  // Mercado Pago: sin confirmar con avisos reales
  { banco: 'Mercado Pago', texto: /^Recibiste \$/i, tipo: 'ingreso', medio: 'cuenta', clase: 'transferencia' }, // sin confirmar con avisos reales
  { banco: 'Mercado Pago', texto: /^Te enviaron \$/i, tipo: 'ingreso', medio: 'cuenta', clase: 'transferencia' }, // sin confirmar con avisos reales
  { banco: 'Mercado Pago', texto: /^Pagaste \$\s?[\d,.]+ a (?<c>.+?)\.?$/i, tipo: 'gasto', medio: 'cuenta', clase: 'pago' }, // sin confirmar con avisos reales
]

// True si algún lector de ese banco reconoce compras con tarjeta.
export function bancoConComprasTarjeta(b: Banco): boolean {
  return LECTORES.some((l) => l.banco === b && l.medio === 'tarjeta' && l.clase === 'compra')
}

// True si algún lector de ese banco reconoce compras con tarjeta de débito
// (BBVA «Compra con TDD»). Sin él, las compras con débito no bajan el saldo
// estimado de la cuenta (ver `notaDebito`).
export function bancoConComprasDebito(b: Banco): boolean {
  return LECTORES.some((l) => l.banco === b && l.debito === true)
}

// True si algún lector de ese banco reconoce pagos a su tarjeta de crédito (del
// lado tarjeta, como «Recibimos tu pago» de Nu, o del lado cuenta, como el cargo
// a la cuenta BBVA). Sin él, miconta no puede saber si una tarjeta se pagó.
export function bancoConPagosTarjeta(b: Banco): boolean {
  return LECTORES.some((l) => l.banco === b && l.clase === 'pagoTarjeta')
}

// Avisos de cajita de Nu, sobre el título normalizado. Traen el monto vacío:
// lo contesta el dueño y se guarda en `payload.cajita`.
const CAJITA = /^(agregaste|retiraste) dinero (a|de) tu cajita/
const MONTO_CAJITA = /^\d{1,15}(\.\d{1,2})?$/

// A balance as typed from the bank app: "$1,000.50", " 1000 " or "1 000"
// become "1000.50" / "1000". Commas are removed only when they separate
// thousands ("1,5" stays as is and fails `saldoError`). Vive aquí para que
// `gastoManualError` la use sin un ciclo de imports; finanzas.ts la reexporta.
export function normalizarMonto(texto: string): string {
  const s = texto.replace(/[\s$]/g, '')
  return /^\d{1,3}(,\d{3})+(\.\d*)?$/.test(s) ? s.replace(/,/g, '') : s
}

const FECHA = /^(\d{4})-(\d{2})-(\d{2})$/
const fechaValida = (f: string) => {
  const m = FECHA.exec(f)
  if (!m) return false
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]))
  return d.toISOString().slice(0, 10) === f
}
export const MAX_COMERCIO = 60
export const MAX_NOTA = 200

// Null si lo tecleado en «Agregar gasto» sirve; si no, el motivo. El monto se
// normaliza (`normalizarMonto`) y sigue la regla de `montoCajitaError`; `hoy`
// es la fecha de hoy en México.
export function gastoManualError(d: {
  monto: string
  comercio: string
  cuentaId: string
  fecha: string
  hoy: string
  nota?: string
}): string | null {
  const monto = montoCajitaError(normalizarMonto(d.monto))
  if (monto) return monto
  const comercio = d.comercio.trim().length
  if (comercio < 1 || comercio > MAX_COMERCIO) return 'Escribe dónde compraste.'
  if (!d.cuentaId) return 'Elige con qué pagaste.'
  if (!fechaValida(d.fecha)) return 'La fecha no es válida.'
  if (d.fecha > d.hoy) return 'La fecha no puede ser futura.'
  if (d.nota !== undefined && d.nota.trim().length > MAX_NOTA) return 'La nota puede tener hasta 200 caracteres.'
  return null
}

// Null si el monto (ya normalizado) sirve para contestar un aviso de cajita;
// si no, el motivo. Un monto de 0 no es una respuesta.
export function montoCajitaError(monto: string): string | null {
  return MONTO_CAJITA.test(monto) && units(monto) > 0n
    ? null
    : 'El monto debe ser mayor que 0, sin signo y con hasta 2 decimales, como 1,000.50.'
}

function respuestaCajita(r: unknown): Pick<Movimiento, 'monto' | 'cajita' | 'enSaldo'> {
  if (!r || typeof r !== 'object') return { monto: null }
  const o = r as Record<string, unknown>
  if (typeof o.monto === 'string' && montoCajitaError(o.monto) === null && typeof o.cuentaId === 'string' && o.cuentaId) {
    return { monto: units(o.monto), cajita: o.cuentaId }
  }
  if (o.enSaldo === true) return { monto: null, enSaldo: true }
  return { monto: null }
}

// Cuando Android oculta el contenido de la notificación.
const OCULTO = /contenido sensible|contenido oculto|contenido de la notificaci[oó]n/i

// Publicidad del banco con una cifra ("Gana $400 por compartir"): sobre el
// título y el texto normalizados. Nunca tapa un aviso que un lector reconoce en
// el cuerpo. Uno reconocido solo en el título se ignora si la publicidad está en
// el título y queda por revisar si está solo en el cuerpo (ver `leerAviso`).
const PUBLICIDAD =
  /\b(gana|ganas|invita|invitas|invitar|promo|promocion|descuento|descuentos|cashback|oferta|ofertas|participa|sorteo|regalo|premio|cupon|aprovecha|obten|referido|referidos|meses sin intereses)\b/

const CLAVES: [RegExp, string][] = [
  [/\b(uber eats|didi food|rappi)\b/, 'Comida'],
  [/\b(oxxo|walmart|soriana|chedraui)\b/, 'Súper'],
  [/\b(uber|didi)\b/, 'Transporte'],
  [/\b(netflix|spotify|apple|google)\b/, 'Suscripciones'],
  [/\b(mercado libre|mercadolibre|amazon|aliexpress)\b/, 'Compras en línea'],
  [/\b(cfe|telmex|totalplay)\b/, 'Servicios'],
]
const EFECTIVO = /retiro (en|de) (cajero|efectivo)/

// La categoría sugerida por el comercio (y, para el efectivo, por el texto).
export function categoriaDe(comercio: string, texto = ''): string {
  const c = normalizarTexto(comercio)
  for (const [re, cat] of CLAVES) if (re.test(c)) return cat
  if (EFECTIVO.test(normalizarTexto(texto))) return 'Efectivo'
  return 'Otros'
}

function limpiar(s: string | undefined): string {
  return (s ?? '').trim().replace(/\.+$/, '').trim()
}

const BANCOS_MOV: readonly string[] = ['Nu', 'BBVA', 'Mercado Pago', 'Banamex', 'Correo', 'Otro']
const textoNoVacio = (v: unknown): v is string => typeof v === 'string' && v.trim() !== ''

// El gasto de `payload.manual`, o null si está dañado.
function leerManual(v: unknown): Pick<
  Movimiento,
  'monto' | 'comercio' | 'categoria' | 'banco' | 'medio' | 'nota' | 'cuentaId'
> | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null
  const o = v as Record<string, unknown>
  if (typeof o.monto !== 'string' || montoCajitaError(o.monto) !== null) return null
  if (!textoNoVacio(o.comercio) || !textoNoVacio(o.cuentaId)) return null
  if (o.medio !== 'tarjeta' && o.medio !== 'cuenta') return null
  if (o.categoria !== undefined && typeof o.categoria !== 'string') return null
  return {
    monto: units(o.monto),
    comercio: o.comercio.trim(),
    categoria: typeof o.categoria === 'string' ? o.categoria : '',
    banco: typeof o.banco === 'string' && BANCOS_MOV.includes(o.banco) ? (o.banco as Banco) : 'Otro',
    medio: o.medio,
    nota: typeof o.nota === 'string' ? o.nota : '',
    cuentaId: o.cuentaId,
  }
}

export function leerAviso(a: Aviso): Movimiento {
  const titulo = typeof a.payload.titulo === 'string' ? a.payload.titulo : ''
  const texto = typeof a.payload.texto === 'string' ? a.payload.texto : ''
  const banco = bancoDe(a.fuente)
  const base: Movimiento = {
    id: a.id,
    fecha: a.fecha,
    banco,
    tipo: 'ignorado',
    monto: null,
    comercio: '',
    terminacion: '',
    categoria: '',
    origen: 'lector',
    texto: titulo && titulo !== texto ? `${titulo} — ${texto}` : texto,
    nota: '',
  }
  const cuando = enMexico(a.payload.recibido)
  if (cuando) {
    base.instante = cuando.instante
    base.hora = cuando.hora
  }
  // Gasto anotado a mano: lo dice su payload, no un lector. Siempre una compra
  // (nunca traspaso ni impuestos, ver `emparejarTraspasos`). Dañado: por revisar.
  if (esManual(a)) {
    const g = leerManual(a.payload.manual)
    if (!g) return { ...base, tipo: 'revisar', monto: null, manual: true }
    return { ...base, ...g, tipo: 'gasto', clase: 'compra', terminacion: '', texto: '', manual: true }
  }
  // Antes de los retornos de cuerpo vacío/oculto y sin `$`: solo hace falta el título.
  const cajita = banco === 'Nu' ? CAJITA.exec(normalizarTexto(titulo)) : null
  if (cajita) {
    return {
      ...base,
      tipo: 'cajita',
      clase: 'cajita',
      direccion: cajita[1] === 'agregaste' ? 'entrada' : 'salida',
      ...respuestaCajita(a.payload.cajita),
    }
  }
  const conocido = banco !== 'Otro' && banco !== 'Correo'
  const cuerpo = texto.trim()
  if (conocido && (cuerpo === '' || OCULTO.test(cuerpo))) return { ...base, tipo: 'revisar' }

  const fuenteMonto = TOKEN_MONTO.test(cuerpo) ? cuerpo : titulo
  const hayMonto = TOKEN_MONTO.test(fuenteMonto)
  if (!hayMonto) return base
  const monto = leerMonto(fuenteMonto)

  // Primero todos los lectores contra el cuerpo, como siempre.
  const enCuerpo = leerCon(cuerpo, monto, base)
  if (enCuerpo) return enCuerpo
  const publicidad = PUBLICIDAD.test(normalizarTexto(`${titulo} ${cuerpo}`))
  // Solo si ninguno lo reconoce, contra el título: Nu manda "Recibimos tu pago
  // por $X" en el título y un agradecimiento en el cuerpo. El monto sale del
  // título (el lector coincidió ahí; el cuerpo puede traer otra cifra, como el
  // saldo nuevo). Publicidad en el título ("Recibiste $200 de regalo"): sigue
  // ignorada. Publicidad solo en el cuerpo: por revisar, con el monto y el
  // `sentido` del título (si el dueño lo corrige, mueve el saldo de la cuenta).
  const enTitulo = leerCon(titulo.trim(), leerMonto(titulo), base)
  if (enTitulo) {
    if (PUBLICIDAD.test(normalizarTexto(titulo))) return base
    if (publicidad)
      return { ...base, tipo: 'revisar', monto: enTitulo.monto, ...(enTitulo.sentido ? { sentido: enTitulo.sentido } : {}) }
    return enTitulo
  }
  if (publicidad) return base
  return { ...base, tipo: 'revisar', monto }
}

// Si el lector mueve dinero de la cuenta: un movimiento de la cuenta que
// ingresa entra; uno que es gasto o traspaso (el cargo a la cuenta BBVA) sale;
// una compra con débito sale. Las demás compras con tarjeta y los avisos del
// lado de la tarjeta («Recibimos tu pago») no tocan la cuenta.
function sentidoDe(l: Lector): Movimiento['sentido'] {
  if (l.medio === 'cuenta') {
    if (l.tipo === 'ingreso') return 'entra'
    if (l.tipo === 'gasto' || l.tipo === 'traspaso') return 'sale'
    return undefined
  }
  return l.debito ? 'sale' : undefined
}

// El primer lector del banco que reconoce `fuente`, con `monto` (null si es
// ambiguo: entonces por revisar). Null si ninguno la reconoce.
function leerCon(fuente: string, monto: bigint | null, base: Movimiento): Movimiento | null {
  if (!fuente) return null
  for (const l of LECTORES) {
    if (l.banco !== base.banco) continue
    const m = l.texto.exec(fuente)
    if (!m) continue
    const comercio = limpiar(m.groups?.c)
    const terminacion = m.groups?.t ?? ''
    const sentido = sentidoDe(l)
    const lectura = {
      ...base,
      comercio,
      terminacion,
      medio: l.medio,
      clase: l.clase,
      ...(l.debito ? { debito: true as const } : {}),
      ...(sentido ? { sentido } : {}),
    }
    if (monto === null) return { ...lectura, tipo: 'revisar' }
    return {
      ...lectura,
      tipo: l.tipo,
      monto,
      categoria: l.tipo === 'gasto' ? categoriaDe(comercio, fuente) : '',
    }
  }
  return null
}

// ---------------------------------------------------------------- reglas

export function aplicar(m: Movimiento, a: Aviso, reglas: Regla[]): Movimiento {
  // Un gasto anotado a mano no pasa por reglas ni correcciones: se edita
  // reescribiendo `payload.manual`.
  if (m.manual) return { ...m }
  // Solo el lector produce `cajita`: sin reglas, y de la corrección solo
  // cuentan "ignorado" (no era de mis cajitas) y la nota.
  if (m.clase === 'cajita') {
    const c = a.payload.correccion
    if (!c) return { ...m }
    const r = { ...m, nota: c.nota ?? m.nota }
    return c.tipo === 'ignorado' ? { ...r, tipo: 'ignorado', origen: 'correccion' } : r
  }
  // Ligado a un préstamo: traspaso sin categoría, gane a reglas y correcciones
  // (de la corrección solo cuenta la nota). `origen` 'correccion' lo deja fuera
  // de `emparejarTraspasos`; conserva el `sentido` del lector.
  const marca = marcaPrestamoValida(a.payload.prestamo)
  if (marca) {
    return {
      ...m,
      tipo: 'traspaso',
      categoria: '',
      origen: 'correccion',
      prestamo: marca.persona,
      nota: a.payload.correccion?.nota ?? m.nota,
    }
  }
  let r: Movimiento = { ...m }
  const t = normalizarTexto(`${a.payload.titulo ?? ''} ${a.payload.texto ?? ''}`)
  for (const x of reglas) {
    const clave = normalizarTexto(x.texto)
    if (clave && t.includes(clave)) {
      r = { ...r, tipo: x.tipo ?? r.tipo, categoria: x.categoria ?? r.categoria, origen: 'regla' }
      break
    }
  }
  const c = a.payload.correccion
  if (!c) return r
  r.nota = c.nota ?? r.nota
  // Una categoría vacía corregida ("Sin categoría") también cuenta. Un tipo no
  // elegible (como `cajita`) se ignora: solo el lector lo produce.
  const tipo = c.tipo && TIPOS_ELEGIBLES.includes(c.tipo) ? c.tipo : undefined
  if (tipo || c.categoria !== undefined) {
    r = { ...r, tipo: tipo ?? r.tipo, categoria: c.categoria ?? r.categoria, origen: 'correccion' }
  }
  return r
}

// Lo que guarda el diálogo de un movimiento: solo lo que el usuario cambió (o
// ya había corregido), para que un campo sin tocar siga a las reglas. Elegir
// "Sin categoría" guarda `categoria: ''`, que `aplicar` respeta.
export function correccionDe(
  m: Movimiento,
  previa: Correccion | undefined,
  v: { tipo: TipoMov; categoria: string; nota: string },
): Correccion {
  const nota = v.nota.trim()
  return {
    ...(v.tipo !== m.tipo || previa?.tipo ? { tipo: v.tipo } : {}),
    ...(v.categoria !== m.categoria || previa?.categoria !== undefined ? { categoria: v.categoria } : {}),
    ...(nota ? { nota } : {}),
  }
}

// Lo que guarda «Guardar nota» en un aviso ligado a un préstamo: solo cambia
// la nota. El tipo y la categoría corregidos antes se conservan tal cual (el
// detalle los ve como traspaso por la marca), para que al desligarlo el aviso
// vuelva a ser lo que el dueño había corregido.
export function correccionSoloNota(previa: Correccion | undefined, nota: string): Correccion {
  const n = nota.trim()
  return {
    ...(previa?.tipo ? { tipo: previa.tipo } : {}),
    ...(previa?.categoria !== undefined ? { categoria: previa.categoria } : {}),
    ...(n ? { nota: n } : {}),
  }
}

export function reglaError(r: Regla): string | null {
  const n = r.texto.trim().length
  if (n < 2 || n > 80) return 'El texto de la regla debe tener entre 2 y 80 caracteres.'
  if (r.categoria !== undefined && !(CATEGORIAS as readonly string[]).includes(r.categoria)) {
    return 'Elige una categoría de la lista.'
  }
  if (r.tipo !== undefined && !TIPOS_ELEGIBLES.includes(r.tipo)) return 'Elige un tipo válido.'
  return null
}

export function readReglas(v: unknown): Regla[] {
  if (!Array.isArray(v)) return []
  const out: Regla[] = []
  for (const x of v) {
    if (out.length >= 200) break
    if (!x || typeof x !== 'object') continue
    const o = x as Record<string, unknown>
    if (typeof o.texto !== 'string') continue
    const regla: Regla = { texto: o.texto.trim() }
    if (typeof o.tipo === 'string' && TIPOS_ELEGIBLES.includes(o.tipo as TipoMov)) regla.tipo = o.tipo as TipoMov
    if (typeof o.categoria === 'string') regla.categoria = o.categoria
    // Una regla que solo cambiaba el tipo a uno no elegible (como `cajita`) ya no hace nada.
    if (o.tipo !== undefined && regla.tipo === undefined && regla.categoria === undefined) continue
    if (reglaError(regla)) continue
    out.push(regla)
  }
  return out
}

// ---------------------------------------------------------------- traspasos

function dias(a: string, b: string): number {
  const t = (s: string) => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10))
  return Math.abs(t(a) - t(b)) / 86_400_000
}

// Lo que sale de la cuenta y puede ir a otra cuenta propia: una transferencia
// enviada o el cargo con que se paga una tarjeta. Nunca una compra con tarjeta
// ni un pago de servicio.
const salidaDeCuenta = (m: Movimiento) =>
  m.medio === 'cuenta' &&
  ((m.clase === 'transferencia' && m.tipo === 'gasto') ||
    (m.clase === 'pagoTarjeta' && m.tipo === 'traspaso'))
const entradaACuenta = (m: Movimiento) =>
  m.medio === 'cuenta' && m.clase === 'transferencia' && m.tipo === 'ingreso'

// Primero se emparejan los traspasos (un egreso y un ingreso de cuenta, mismo
// monto, bancos distintos, ≤ 2 días); con lo que queda, cada acuse pagado marca
// a lo más un egreso del mismo monto a ≤ 3 días como `impuestos`, de
// preferencia un cargo a la cuenta. Nada de lo corregido por el dueño cambia.
export function emparejarTraspasos(movs: Movimiento[], acuses: Receipt[]): Movimiento[] {
  const out = movs.map((m) => ({ ...m }))
  // Un gasto anotado a mano nunca se vuelve traspaso ni impuestos.
  const libre = (m: Movimiento) => !m.manual && m.origen !== 'correccion' && m.monto !== null

  const usados = new Set<string>()
  for (const g of out) {
    if (!libre(g) || !salidaDeCuenta(g)) continue
    let mejor: Movimiento | null = null
    let distancia = 3
    for (const i of out) {
      if (!libre(i) || !entradaACuenta(i) || usados.has(i.id)) continue
      if (i.monto !== g.monto || i.banco === g.banco) continue
      const d = dias(i.fecha, g.fecha)
      if (d <= 2 && d < distancia) {
        mejor = i
        distancia = d
      }
    }
    if (!mejor) continue
    usados.add(mejor.id)
    // Un traspaso no es gasto: sin categoría, para que nunca se vea como tal.
    g.tipo = mejor.tipo = 'traspaso'
    g.categoria = mejor.categoria = ''
    g.origen = mejor.origen = 'pareja'
  }

  const pagos = acuses
    .filter((r) => /^\d+(\.\d+)?$/.test(r.amount) && /^\d{4}-\d{2}-\d{2}/.test(r.paidOn))
    .map((r) => ({ monto: units(r.amount), fecha: r.paidOn.slice(0, 10) }))
  const egreso = (m: Movimiento) =>
    libre(m) &&
    m.origen !== 'pareja' &&
    (m.tipo === 'gasto' || (m.tipo === 'traspaso' && m.clase === 'pagoTarjeta' && m.medio === 'cuenta'))
  const marcados = new Set<string>()
  for (const p of pagos) {
    let mejor: Movimiento | null = null
    let rango = Infinity
    for (const m of out) {
      if (!egreso(m) || marcados.has(m.id) || m.monto !== p.monto) continue
      const d = dias(p.fecha, m.fecha)
      if (d > 3) continue
      // El cargo a la cuenta gana a una compra; luego, el más cercano.
      const r = (m.medio === 'cuenta' ? 0 : 10) + d
      if (r < rango) {
        mejor = m
        rango = r
      }
    }
    if (!mejor) continue
    marcados.add(mejor.id)
    mejor.tipo = 'impuestos'
    mejor.categoria = ''
  }
  return out
}

export function movimientosDe(avisos: Aviso[], reglas: Regla[], acuses: Receipt[]): Movimiento[] {
  const movs = avisos.map((a) => aplicar(leerAviso(a), a, reglas))
  return emparejarTraspasos(movs, acuses).sort(compararMovimientos)
}

// ---------------------------------------------------------------- resumen

export function resumenMovimientos(movs: Movimiento[], mes: string) {
  let ingresos = 0n
  let gastos = 0n
  let revisar = 0
  let ignorados = 0
  const cats = new Map<string, bigint>()
  const bancos = new Map<Banco, { banco: Banco; gastos: bigint; ingresos: bigint }>()
  for (const m of movs) {
    if (m.fecha.slice(0, 7) !== mes) continue
    if (m.tipo === 'revisar') revisar++
    else if (m.tipo === 'ignorado') ignorados++
    else if ((m.tipo === 'gasto' || m.tipo === 'ingreso') && m.monto !== null) {
      const b = bancos.get(m.banco) ?? { banco: m.banco, gastos: 0n, ingresos: 0n }
      if (m.tipo === 'ingreso') {
        ingresos += m.monto
        b.ingresos += m.monto
      } else {
        gastos += m.monto
        b.gastos += m.monto
        const cat = m.categoria || 'Otros'
        cats.set(cat, (cats.get(cat) ?? 0n) + m.monto)
      }
      bancos.set(m.banco, b)
    }
  }
  const desc = (a: bigint, b: bigint) => (a < b ? 1 : a > b ? -1 : 0)
  return {
    ingresos,
    gastos,
    porCategoria: [...cats]
      .map(([categoria, monto]) => ({ categoria, monto }))
      .sort((a, b) => desc(a.monto, b.monto)),
    porBanco: [...bancos.values()].sort((a, b) => desc(a.gastos, b.gastos)),
    revisar,
    ignorados,
  }
}

// Lo anotado a mano no es un aviso del banco: no cuenta (si contara, taparía
// la alerta de que el celular dejó de mandar avisos).
export function ultimoAvisoPorBanco(avisos: Aviso[]): Map<Banco, string> {
  const out = new Map<Banco, string>()
  for (const a of avisos) {
    if (esManual(a)) continue
    const b = bancoDe(a.fuente)
    const previo = out.get(b)
    if (!previo || a.fecha > previo) out.set(b, a.fecha)
  }
  return out
}

// "Último aviso de Nu: 15 de diciembre de 2026", una línea por banco, con la
// fecha en el formato de `fecha` (fullDate en la pantalla).
export function lineasUltimoAviso(avisos: Aviso[], fecha: (d: string) => string): string[] {
  return [...ultimoAvisoPorBanco(avisos)].map(([banco, f]) => `Último aviso de ${banco}: ${fecha(f)}`)
}

// ---------------------------------------------------------------- pantalla

// Las reglas viven en `prefs.movimientos.reglas`. El cambio se aplica a lo
// guardado ahora (no a la copia en memoria) y el resto de las llaves se queda.
export function prefsConReglas(
  prefs: unknown,
  cambio: (r: Regla[]) => Regla[],
): Record<string, unknown> {
  const guardado = prefs && typeof prefs === 'object' ? (prefs as Record<string, unknown>) : {}
  const mov =
    guardado.movimientos && typeof guardado.movimientos === 'object'
      ? (guardado.movimientos as Record<string, unknown>)
      : {}
  return { ...guardado, movimientos: { ...mov, reglas: cambio(readReglas(mov.reglas)) } }
}

export type FiltroMov = 'todos' | 'revisar' | 'gastos' | 'ingresos' | 'traspasos'

const TIPO_FILTRO: Record<Exclude<FiltroMov, 'todos'>, TipoMov> = {
  revisar: 'revisar',
  gastos: 'gasto',
  ingresos: 'ingreso',
  traspasos: 'traspaso',
}

export function filtrarMovimientos<T extends { tipo: TipoMov }>(movs: T[], filtro: FiltroMov): T[] {
  return filtro === 'todos' ? movs : movs.filter((m) => m.tipo === TIPO_FILTRO[filtro])
}
