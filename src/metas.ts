// Metas del dueño: compras con precio, ganancias del mes o del año, hábitos y
// medidas (llegar a un número). Cada meta es una fila de la tabla `metas` con
// el JSON de la meta en `payload` (sin `id` ni `creada`, que son el `$id` y la
// columna `creada`). Puro y probado (`tests/metas.test.mjs`); lo usan el
// navegador (`api.ts`) y la API para Muse (`server/metas.ts`).
import type { Cuenta } from './finanzas.ts'
import { normalizarTexto } from './movimientos.ts'

export type TipoMeta = 'compra' | 'ganancia' | 'habito' | 'medida'
export type Ambito = 'personal' | 'negocio'
export type Registro = { fecha: string; valor: number }
export type Meta = {
  id: string
  nombre: string
  tipo: TipoMeta
  // Una ganancia siempre es del negocio.
  ambito: Ambito
  // 'AAAA-MM' (meta del mes) o 'AAAA' (meta del año); sin él, «algún día».
  para?: string
  // MXN normalizado > 0. Compra: precio (opcional); ganancia: objetivo.
  monto?: string
  // Solo ganancia; sin ella, 'flujoLibre'.
  medida?: 'flujoLibre' | 'cobrado'
  // Solo compra: una cuenta o un apartado de Finanzas (nunca una tarjeta).
  apartadoId?: string
  nota?: string
  enlace?: string
  // Compra o hábito «una vez»; `monto` solo en compra (lo que costó).
  logrado?: { fecha: string; monto?: string }
  // Hábito: veces en el periodo (sin ellas, «una vez») y las hechas.
  veces?: number
  hechas?: number
  // Medida: de dónde parte, a dónde llega, su unidad y lo anotado.
  inicial?: number
  objetivo?: number
  unidad?: string
  registros?: Registro[]
  creada: string
  origen?: 'muse'
}
export type DatosMeta = Omit<Meta, 'id' | 'creada' | 'origen'>

export const MAX_METAS = 200
export const MAX_NOMBRE = 80
export const MAX_NOTA_META = 500
export const MAX_ENLACE = 300
export const MAX_UNIDAD = 12
export const MAX_VECES = 1000
export const MAX_HECHAS = 10000
export const MAX_REGISTROS = 100
export const MAX_MEDIDA = 1_000_000

const TIPOS: readonly string[] = ['compra', 'ganancia', 'habito', 'medida']
const AMBITOS: readonly string[] = ['personal', 'negocio']
const PARA = /^\d{4}(-(0[1-9]|1[0-2]))?$/
const MONTO = /^\d{1,15}(\.\d{1,2})?$/
const FECHA = /^(\d{4})-(\d{2})-(\d{2})$/

export const paraValido = (p: unknown): p is string => typeof p === 'string' && PARA.test(p)
// Un monto ya normalizado (`normalizarMonto`) mayor que 0, con hasta 2 decimales.
export const montoValido = (m: unknown): m is string => typeof m === 'string' && MONTO.test(m) && /[1-9]/.test(m)
export function fechaValida(f: unknown): f is string {
  if (typeof f !== 'string') return false
  const m = FECHA.exec(f)
  if (!m) return false
  return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).toISOString().slice(0, 10) === f
}
// Hasta 2 decimales con tolerancia: en coma flotante 1.1 * 100 no es 110 exacto.
export const numeroMedida = (v: unknown): v is number =>
  typeof v === 'number' &&
  Number.isFinite(v) &&
  v >= 0 &&
  v <= MAX_MEDIDA &&
  Math.abs(Math.round(v * 100) - v * 100) < 1e-6
const entero = (v: unknown, min: number, max: number): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max
export function enlaceValido(e: unknown): e is string {
  if (typeof e !== 'string' || e.length > MAX_ENLACE) return false
  try {
    const u = new URL(e)
    return (u.protocol === 'http:' || u.protocol === 'https:') && /^https?:\/\//i.test(e)
  } catch {
    return false
  }
}
const registroValido = (r: unknown): r is Registro =>
  !!r && typeof r === 'object' && fechaValida((r as Registro).fecha) && numeroMedida((r as Registro).valor)

// Lo que cada tipo guarda, además de nombre, tipo, ámbito, para, nota, enlace
// y origen. Un hábito con `veces` no se palomea (su estado se calcula) y uno
// sin ellas no lleva `hechas`.
function propios(tipo: TipoMeta, conVeces: boolean): readonly (keyof Meta)[] {
  if (tipo === 'compra') return ['monto', 'apartadoId', 'logrado']
  if (tipo === 'ganancia') return ['monto', 'medida']
  if (tipo === 'habito') return conVeces ? ['veces', 'hechas'] : ['veces', 'logrado']
  return ['inicial', 'objetivo', 'unidad', 'registros']
}
const COMUNES: readonly (keyof Meta)[] = ['nombre', 'tipo', 'ambito', 'para', 'nota', 'enlace', 'origen']

// Solo las claves del tipo, sin las que valen undefined.
function delTipo<T extends Partial<Meta>>(m: T): Partial<Meta> {
  const claves = [...COMUNES, ...propios(m.tipo as TipoMeta, m.veces !== undefined)]
  const out: Record<string, unknown> = {}
  for (const k of claves) if (m[k] !== undefined) out[k] = m[k]
  if (m.tipo === 'habito' && out.logrado && typeof out.logrado === 'object')
    out.logrado = { fecha: (out.logrado as { fecha: string }).fecha }
  return out as Partial<Meta>
}

// Una fila de `metas` como meta. Tolerante, como `readFinanzas`: un payload
// ilegible, sin nombre, tipo o ámbito válido da null (la fila se omite); los
// campos de otro tipo o inválidos se ignoran; el nombre se recorta a 80 y la
// nota a 500; se conservan los 100 registros más recientes. Un `apartadoId`
// que ya no existe se conserva (la vista dice «Apartado borrado»).
export function readMeta(row: { $id: string; payload?: unknown; creada?: unknown }): Meta | null {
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
  const nombre = typeof p.nombre === 'string' ? p.nombre.trim().slice(0, MAX_NOMBRE).trim() : ''
  if (!nombre || typeof p.tipo !== 'string' || !TIPOS.includes(p.tipo)) return null
  if (typeof p.ambito !== 'string' || !AMBITOS.includes(p.ambito)) return null
  const tipo = p.tipo as TipoMeta
  const m: Partial<Meta> = {
    id: row.$id,
    nombre,
    tipo,
    ambito: tipo === 'ganancia' ? 'negocio' : (p.ambito as Ambito),
  }
  if (paraValido(p.para)) m.para = p.para
  if (typeof p.nota === 'string' && p.nota.trim()) m.nota = p.nota.slice(0, MAX_NOTA_META)
  if (enlaceValido(p.enlace)) m.enlace = p.enlace
  if (p.origen === 'muse') m.origen = 'muse'
  if ((tipo === 'compra' || tipo === 'ganancia') && montoValido(p.monto)) m.monto = p.monto
  if (tipo === 'ganancia' && (p.medida === 'cobrado' || p.medida === 'flujoLibre')) m.medida = p.medida
  if (tipo === 'compra' && typeof p.apartadoId === 'string' && p.apartadoId) m.apartadoId = p.apartadoId
  if (tipo === 'habito' && entero(p.veces, 1, MAX_VECES)) {
    m.veces = p.veces
    if (entero(p.hechas, 0, MAX_HECHAS)) m.hechas = p.hechas
  }
  const l = p.logrado as { fecha?: unknown; monto?: unknown } | undefined
  if ((tipo === 'compra' || (tipo === 'habito' && m.veces === undefined)) && l && fechaValida(l.fecha)) {
    m.logrado = { fecha: l.fecha }
    if (tipo === 'compra' && montoValido(l.monto)) m.logrado.monto = l.monto
  }
  if (tipo === 'medida') {
    if (numeroMedida(p.inicial)) m.inicial = p.inicial
    if (numeroMedida(p.objetivo)) m.objetivo = p.objetivo
    if (typeof p.unidad === 'string' && p.unidad.trim() && p.unidad.trim().length <= MAX_UNIDAD)
      m.unidad = p.unidad.trim()
    if (Array.isArray(p.registros)) {
      let rs = p.registros.filter(registroValido).map((r) => ({ fecha: r.fecha, valor: r.valor }))
      while (rs.length > MAX_REGISTROS) rs = sinElMasViejo(rs)
      if (rs.length) m.registros = rs
    }
  }
  m.creada = typeof row.creada === 'string' ? row.creada : ''
  const out = delTipo(m)
  return { id: m.id!, ...out, creada: m.creada } as Meta
}

// El JSON del `payload` de la fila: solo las claves del tipo, sin `id` ni
// `creada`.
export function payloadMeta(m: Meta): string {
  return JSON.stringify(delTipo(m))
}

// Clave de duplicados: el nombre sin mayúsculas, acentos ni espacios repetidos
// y el periodo (o «algún día»).
export function claveMeta(nombre: string, para?: string): string {
  return normalizarTexto(nombre) + '|' + (para ?? 'algun-dia')
}

// Otra meta (lograda o no) con la misma clave; `idPropio` es la que se edita.
export function duplicada(d: Pick<DatosMeta, 'nombre' | 'para'>, otras: Meta[], idPropio?: string): Meta | null {
  const clave = claveMeta(d.nombre, d.para)
  return otras.find((o) => o.id !== idPropio && claveMeta(o.nombre, o.para) === clave) ?? null
}

const MONTO_ERROR = 'El monto debe ser una cifra mayor que 0, con hasta 2 decimales.'
const MEDIDA_ERROR = 'Los números de una medida van de 0 a 1,000,000, con hasta 2 decimales.'
export const LIMITE_METAS = 'Ya tienes 200 metas; borra alguna antes de agregar otra.'

// Null si la meta sirve; si no, el motivo en español. La usan el diálogo y la
// API. Los montos llegan ya normalizados (`normalizarMonto`). `otras` son las
// metas guardadas (para duplicados y el máximo de 200); `idPropio`, la que se
// edita. Un apartado ligado que ya no existe solo falla si cambió: editar el
// nombre de una meta cuyo apartado se borró sigue permitido. Los campos de
// otro tipo no se validan: `payloadMeta` no los guarda.
export function metaError(d: DatosMeta, otras: Meta[], cuentas: Cuenta[], idPropio?: string): string | null {
  const nombre = typeof d.nombre === 'string' ? d.nombre.trim() : ''
  if (!nombre) return 'Escribe el nombre de la meta.'
  if (nombre.length > MAX_NOMBRE) return 'El nombre puede tener hasta 80 caracteres.'
  if (!TIPOS.includes(d.tipo)) return 'Elige el tipo de meta: compra, ganancia, hábito o medida.'
  if (!AMBITOS.includes(d.ambito)) return 'Elige si la meta es personal o del negocio.'
  if (d.para !== undefined && !paraValido(d.para)) return 'El periodo debe ser AAAA-MM (un mes) o AAAA (un año).'
  if (d.nota !== undefined) {
    if (typeof d.nota !== 'string') return 'La nota debe ser texto.'
    if (d.nota.length > MAX_NOTA_META) return 'La nota puede tener hasta 500 caracteres.'
  }
  if (d.enlace !== undefined) {
    if (typeof d.enlace === 'string' && d.enlace.length > MAX_ENLACE) return 'El enlace puede tener hasta 300 caracteres.'
    if (!enlaceValido(d.enlace)) return 'El enlace debe empezar con http:// o https://.'
  }
  if (d.tipo === 'compra') {
    if (d.monto !== undefined && !montoValido(d.monto)) return MONTO_ERROR
    if (d.apartadoId !== undefined) {
      const previa = idPropio === undefined ? undefined : otras.find((o) => o.id === idPropio)
      const cambio = previa?.apartadoId !== d.apartadoId
      const c = cuentas.find((x) => x.id === d.apartadoId)
      if (cambio && c?.tipo === 'tarjeta') return 'Liga la meta a una cuenta o un apartado, no a una tarjeta.'
      if (cambio && !c) return 'Ese apartado ya no existe en Finanzas.'
    }
    if (d.logrado !== undefined) {
      if (!fechaValida(d.logrado?.fecha)) return 'La fecha en que lo lograste debe ser AAAA-MM-DD.'
      if (d.logrado.monto !== undefined && !montoValido(d.logrado.monto))
        return 'Lo que costó debe ser una cifra mayor que 0, con hasta 2 decimales.'
    }
  }
  if (d.tipo === 'ganancia') {
    if (d.ambito !== 'negocio') return 'Una meta de ganancia siempre es del negocio.'
    if (d.para === undefined) return 'Una meta de ganancia necesita el mes o el año.'
    if (d.monto === undefined || d.monto === '') return 'Escribe cuánto quieres ganar.'
    if (!montoValido(d.monto)) return MONTO_ERROR
    if (d.medida !== undefined && d.medida !== 'flujoLibre' && d.medida !== 'cobrado')
      return 'La ganancia se mide con el flujo libre o con lo cobrado.'
  }
  if (d.tipo === 'habito') {
    if (d.veces !== undefined) {
      if (!entero(d.veces, 1, MAX_VECES)) return 'Las veces deben ser un número entero de 1 a 1000.'
      if (d.para === undefined) return 'Un hábito con veces necesita el mes o el año.'
      if (d.hechas !== undefined && !entero(d.hechas, 0, MAX_HECHAS))
        return 'Las veces hechas deben ser un número entero de 0 a 10000.'
    } else if (d.logrado !== undefined && !fechaValida(d.logrado?.fecha))
      return 'La fecha en que lo lograste debe ser AAAA-MM-DD.'
  }
  if (d.tipo === 'medida') {
    if (d.inicial === undefined) return 'Escribe de dónde partes.'
    if (d.objetivo === undefined) return 'Escribe a dónde quieres llegar.'
    if (!numeroMedida(d.inicial) || !numeroMedida(d.objetivo)) return MEDIDA_ERROR
    if (Math.round(d.inicial * 100) === Math.round(d.objetivo * 100)) return 'El objetivo debe ser distinto de donde partes.'
    const unidad = typeof d.unidad === 'string' ? d.unidad.trim() : ''
    if (!unidad) return 'Escribe la unidad (por ejemplo, kg o km).'
    if (unidad.length > MAX_UNIDAD) return 'La unidad puede tener hasta 12 caracteres.'
    if (d.registros !== undefined) {
      if (!Array.isArray(d.registros) || d.registros.length > MAX_REGISTROS) return 'Una medida guarda hasta 100 registros.'
      for (const r of d.registros) {
        if (!r || !fechaValida(r.fecha)) return 'La fecha de cada medida debe ser AAAA-MM-DD.'
        if (!numeroMedida(r.valor)) return MEDIDA_ERROR
      }
    }
  }
  const dup = duplicada({ nombre, para: d.para }, otras, idPropio)
  if (dup) return `Ya tienes la meta «${dup.nombre.trim()}» para el mismo periodo.`
  const guardadas = otras.filter((o) => o.id !== idPropio).length
  const esNueva = idPropio === undefined || !otras.some((o) => o.id === idPropio)
  if (esNueva && guardadas >= MAX_METAS) return LIMITE_METAS
  return null
}

// +1 o −1 a las veces hechas de un hábito con veces; nunca baja de 0 ni pasa
// de 10000. Cualquier otra meta es un error de quien llama.
export function sumarVeces(m: Meta, n: 1 | -1): Meta {
  if (m.tipo !== 'habito' || m.veces === undefined) throw new Error('Solo un hábito con veces se puede sumar.')
  const hechas = Math.min(MAX_HECHAS, Math.max(0, (m.hechas ?? 0) + n))
  return { ...m, hechas }
}

// Quita el registro de fecha más vieja (en empate, el primero agregado).
function sinElMasViejo(rs: Registro[]): Registro[] {
  let i = 0
  for (let j = 1; j < rs.length; j++) if (rs[j].fecha < rs[i].fecha) i = j
  return rs.filter((_, k) => k !== i)
}

// Agrega una medida al final (el orden de llegada desempata el mismo día);
// con más de 100 se van las de fecha más vieja.
export function conRegistro(m: Meta, r: Registro): Meta {
  if (m.tipo !== 'medida') throw new Error('Solo una medida lleva registros.')
  let registros = [...(m.registros ?? []), { fecha: r.fecha, valor: r.valor }]
  while (registros.length > MAX_REGISTROS) registros = sinElMasViejo(registros)
  return { ...m, registros }
}

// Un apartado (o cuenta, nunca tarjeta) por su nombre, sin distinguir
// mayúsculas, acentos ni espacios. Si no existe o hay varios, el error lista
// los disponibles.
export function resolverApartado(nombre: string, cuentas: Cuenta[]): { id: string } | { error: string } {
  const elegibles = cuentas.filter((c) => c.tipo !== 'tarjeta')
  if (!elegibles.length) return { error: 'No tienes cuentas ni apartados en Finanzas.' }
  const buscado = normalizarTexto(nombre)
  const iguales = elegibles.filter((c) => normalizarTexto(c.nombre) === buscado)
  if (iguales.length === 1) return { id: iguales[0].id }
  const lista = [...new Set(elegibles.map((c) => c.nombre))].join(', ')
  const visto = nombre.trim()
  if (iguales.length > 1)
    return {
      error: `Hay más de una cuenta llamada «${visto}». Cambia el nombre de una en Finanzas. Los disponibles: ${lista}.`,
    }
  return { error: `No encontré el apartado «${visto}». Los disponibles: ${lista}.` }
}
