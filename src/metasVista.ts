// Lo que la vista «Metas», su diálogo y la tarjeta de Inicio calculan sin
// tocar Appwrite: el formulario como datos de la meta (y al revés), el campo
// de cada error de `metaError`, los grupos, el filtro, la lista tras guardar y
// los textos cortos. Puro y probado (`tests/metas-vista.test.mjs`).
import type { Cuenta } from './finanzas.ts'
import { mesMenos } from './inicio.ts'
import { numeroMedida, type Ambito, type DatosMeta, type Meta, type Registro, type TipoMeta } from './metas.ts'
import { fasePeriodo, grupoMeta, GRUPOS, type Avance, type Grupo } from './metasAvance.ts'
import { money, monthLabel, units } from './model.ts'
import { enMexico, normalizarMonto } from './movimientos.ts'

export type Filtro = 'todas' | Ambito
export type Cuando = 'este-mes' | 'mes' | 'este-ano' | 'ano' | 'algun-dia'

// El formulario del diálogo, todo como texto (lo que se teclea).
export type FormMeta = {
  tipo: TipoMeta
  nombre: string
  ambito: Ambito
  cuando: Cuando
  // 'AAAA-MM' con «Otro mes» y 'AAAA' con «Otro año».
  mes: string
  ano: string
  // Compra: precio; ganancia: objetivo.
  monto: string
  medida: 'flujoLibre' | 'cobrado'
  apartadoId: string
  vecesModo: 'una' | 'varias'
  veces: string
  hechas: string
  inicial: string
  objetivo: string
  unidad: string
  nota: string
  enlace: string
  // Solo si la meta ya estaba lograda (se corrige aquí; «Deshacer» la regresa).
  logradoFecha: string
  logradoMonto: string
}

export const TIPOS_META: { tipo: TipoMeta; nombre: string }[] = [
  { tipo: 'compra', nombre: 'Compra' },
  { tipo: 'ganancia', nombre: 'Ganancia' },
  { tipo: 'habito', nombre: 'Hábito' },
  { tipo: 'medida', nombre: 'Llegar a un número' },
]
export const TITULOS: Record<Grupo, string> = {
  'este-mes': 'Este mes',
  'este-ano': 'Este año',
  'mas-adelante': 'Más adelante',
  'algun-dia': 'Algún día',
  'por-calcular': 'Por calcular',
  logradas: 'Logradas',
  pasadas: 'Pasadas',
}
export const AMBITOS_TEXTO: Record<Ambito, string> = { personal: 'Personal', negocio: 'Negocio' }

// «Hoy» en México (UTC−6 fija, como el resto de la app).
export const hoyEnMexico = (ahora: Date = new Date()): string =>
  enMexico(ahora.toISOString())?.fecha ?? ahora.toISOString().slice(0, 10)

export const numeroTexto = (v: number) => v.toLocaleString('es-MX', { maximumFractionDigits: 2 })

// `ambito`: el de la columna (o pestaña) desde la que se agrega.
export function formularioVacio(hoy: string, ambito: Ambito = 'personal'): FormMeta {
  const mes = hoy.slice(0, 7)
  return {
    tipo: 'compra',
    nombre: '',
    ambito,
    cuando: 'este-mes',
    mes: mesMenos(mes, -1),
    ano: String(+hoy.slice(0, 4) + 1),
    monto: '',
    medida: 'flujoLibre',
    apartadoId: '',
    vecesModo: 'una',
    veces: '',
    hechas: '',
    inicial: '',
    objetivo: '',
    unidad: '',
    nota: '',
    enlace: '',
    logradoFecha: '',
    logradoMonto: '',
  }
}

// El formulario de una meta guardada (para editarla).
export function formularioDeMeta(m: Meta, hoy: string): FormMeta {
  const f = formularioVacio(hoy)
  const p = m.para
  const cuando: Cuando = !p
    ? 'algun-dia'
    : p === hoy.slice(0, 7)
      ? 'este-mes'
      : p === hoy.slice(0, 4)
        ? 'este-ano'
        : p.length === 7
          ? 'mes'
          : 'ano'
  return {
    ...f,
    tipo: m.tipo,
    nombre: m.nombre,
    ambito: m.ambito,
    cuando,
    mes: p && p.length === 7 ? p : f.mes,
    ano: p && p.length === 4 ? p : f.ano,
    monto: m.monto ?? '',
    medida: m.medida === 'cobrado' ? 'cobrado' : 'flujoLibre',
    apartadoId: m.apartadoId ?? '',
    vecesModo: m.veces === undefined ? 'una' : 'varias',
    veces: m.veces === undefined ? '' : String(m.veces),
    hechas: m.hechas === undefined ? '' : String(m.hechas),
    inicial: m.inicial === undefined ? '' : String(m.inicial),
    objetivo: m.objetivo === undefined ? '' : String(m.objetivo),
    unidad: m.unidad ?? '',
    nota: m.nota ?? '',
    enlace: m.enlace ?? '',
    logradoFecha: m.logrado?.fecha ?? '',
    logradoMonto: m.logrado?.monto ?? '',
  }
}

// Un número tecleado: '' = sin dato; «3,5» y «1,000.25» también valen. Lo que
// no es número queda NaN y `metaError` lo rechaza.
function numero(s: string): number | undefined {
  const t = s.trim().replace(/\s/g, '')
  if (!t) return undefined
  return Number(/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(t) ? t.replace(/,/g, '') : t.replace(',', '.'))
}

// El valor de «Anotar medida», leído como «Partes de» del diálogo; null si no
// es un número de medida válido (de 0 a 1,000,000, con hasta 2 decimales).
export function valorDeMedida(texto: string): number | null {
  const v = numero(texto)
  return v !== undefined && numeroMedida(v) ? v : null
}

// Los datos de la meta que pide el formulario. Al editar, `previa` es la meta
// tal como está guardada ahora (la que relee `editarMeta`) y `original`, el
// formulario como se abrió: lo que el dueño no tocó (las veces hechas, lo
// logrado) se toma de lo guardado, para no borrar un +1 hecho en otro lugar
// mientras el diálogo estaba abierto. Los registros de una medida siempre
// vienen de lo guardado. Nunca deja claves en undefined.
export function datosDeFormulario(f: FormMeta, hoy: string, previa?: Meta, original?: FormMeta): DatosMeta {
  const d: DatosMeta = {
    nombre: f.nombre.trim(),
    tipo: f.tipo,
    ambito: f.tipo === 'ganancia' ? 'negocio' : f.ambito,
  }
  const para =
    f.cuando === 'este-mes'
      ? hoy.slice(0, 7)
      : f.cuando === 'este-ano'
        ? hoy.slice(0, 4)
        : f.cuando === 'mes'
          ? f.mes.trim()
          : f.cuando === 'ano'
            ? f.ano.trim()
            : undefined
  if (para !== undefined) d.para = para
  const monto = f.monto.trim()
  const mismaPrevia = previa && previa.tipo === f.tipo ? previa : undefined
  const sinTocar = (...campos: (keyof FormMeta)[]) => !!original && campos.every((c) => f[c] === original[c])
  const logrado = (conMonto: boolean) => {
    if (!mismaPrevia?.logrado) return
    if (sinTocar('logradoFecha', 'logradoMonto')) {
      d.logrado = mismaPrevia.logrado
      return
    }
    const l: { fecha: string; monto?: string } = { fecha: f.logradoFecha.trim() }
    if (conMonto && f.logradoMonto.trim()) l.monto = normalizarMonto(f.logradoMonto)
    d.logrado = l
  }
  if (f.tipo === 'compra') {
    if (monto) d.monto = normalizarMonto(monto)
    if (f.apartadoId) d.apartadoId = f.apartadoId
    logrado(true)
  } else if (f.tipo === 'ganancia') {
    if (monto) d.monto = normalizarMonto(monto)
    if (f.medida === 'cobrado') d.medida = 'cobrado'
  } else if (f.tipo === 'habito') {
    if (f.vecesModo === 'varias') {
      d.veces = numero(f.veces) ?? NaN
      const hechas = sinTocar('hechas') ? mismaPrevia?.hechas : numero(f.hechas)
      if (hechas !== undefined) d.hechas = hechas
    } else logrado(false)
  } else {
    const inicial = numero(f.inicial)
    const objetivo = numero(f.objetivo)
    if (inicial !== undefined) d.inicial = inicial
    if (objetivo !== undefined) d.objetivo = objetivo
    if (f.unidad.trim()) d.unidad = f.unidad.trim()
    if (mismaPrevia?.registros) d.registros = mismaPrevia.registros
  }
  if (f.nota.trim()) d.nota = f.nota.trim()
  if (f.enlace.trim()) d.enlace = f.enlace.trim()
  return d
}

export type CampoMeta = keyof FormMeta | 'para'

// El campo del formulario junto al que va un mensaje de `metaError`; null si
// es de la meta entera (el máximo de 200) o de otra cosa (la red).
export function campoDelError(msg: string): CampoMeta | null {
  const reglas: [RegExp, CampoMeta][] = [
    [/^Escribe el nombre|^El nombre|^Ya tienes la meta/, 'nombre'],
    [/^Elige el tipo/, 'tipo'],
    [/personal o del negocio|siempre es del negocio/, 'ambito'],
    [/^El periodo|necesita el mes o el año/, 'para'],
    [/^La nota/, 'nota'],
    [/^El enlace/, 'enlace'],
    [/^El monto|^Escribe cuánto/, 'monto'],
    [/tarjeta\.$|^Ese apartado/, 'apartadoId'],
    [/^La fecha en que lo lograste/, 'logradoFecha'],
    [/^Lo que costó/, 'logradoMonto'],
    [/^La ganancia se mide/, 'medida'],
    [/^Las veces hechas/, 'hechas'],
    [/^Las veces/, 'veces'],
    [/^Escribe de dónde|^Los números de una medida/, 'inicial'],
    [/^Escribe a dónde|^El objetivo/, 'objetivo'],
    [/unidad/, 'unidad'],
  ]
  return reglas.find(([r]) => r.test(msg))?.[1] ?? null
}

const porCreacion = (a: Meta, b: Meta) =>
  a.creada !== b.creada ? (a.creada < b.creada ? -1 : 1) : a.id < b.id ? -1 : a.id > b.id ? 1 : 0

// La lista con `m` como quedó guardada (la reemplaza o la agrega), en orden de
// creación como `listMetas`.
export function conMeta(metas: Meta[], m: Meta): Meta[] {
  const i = metas.findIndex((x) => x.id === m.id)
  if (i >= 0) return metas.map((x, k) => (k === i ? m : x))
  return [...metas, m].sort(porCreacion)
}
export const sinMeta = (metas: Meta[], id: string): Meta[] => metas.filter((m) => m.id !== id)

export const filtrar = (metas: Meta[], filtro: Filtro): Meta[] =>
  filtro === 'todas' ? metas : metas.filter((m) => m.ambito === filtro)

export type ItemMeta = { meta: Meta; avance: Avance }
// Los grupos de la vista en su orden, sin los vacíos.
export function gruposDeMetas(
  metas: Meta[],
  avance: (m: Meta) => Avance,
  hoy: string,
): { grupo: Grupo; titulo: string; items: ItemMeta[] }[] {
  const por = new Map<Grupo, ItemMeta[]>()
  for (const meta of metas) {
    const a = avance(meta)
    const g = grupoMeta(meta, a, hoy)
    por.set(g, [...(por.get(g) ?? []), { meta, avance: a }])
  }
  return GRUPOS.filter((g) => por.has(g)).map((g) => ({ grupo: g, titulo: TITULOS[g], items: por.get(g)! }))
}

// La tarjeta de Inicio: hasta 3 metas del mes en curso (el grupo «Este mes»).
// `mantener`: las que el dueño palomeó ahí mismo; siguen en su lugar (con la
// casilla marcada, para poder desmarcarla) aunque ya estén en «Logradas».
export function metasDeInicio(
  metas: Meta[],
  avance: (m: Meta) => Avance,
  hoy: string,
  mantener: ReadonlySet<string> = new Set(),
): { items: ItemMeta[]; total: number } {
  const mes = hoy.slice(0, 7)
  const delMes: ItemMeta[] = []
  for (const meta of metas) {
    const a = avance(meta)
    if (grupoMeta(meta, a, hoy) === 'este-mes' || (mantener.has(meta.id) && meta.para === mes)) delMes.push({ meta, avance: a })
  }
  return { items: delMes.slice(0, 3), total: delMes.length }
}

// ---------------------------------------------------------------- columnas

export const cuentaPorAmbito = (metas: Meta[]): Record<Ambito, number> => ({
  personal: metas.filter((m) => m.ambito === 'personal').length,
  negocio: metas.filter((m) => m.ambito === 'negocio').length,
})
// La columna que se ve primero en celular: Personal, salvo que solo haya del negocio.
export function ambitoInicial(metas: Meta[]): Ambito {
  const n = cuentaPorAmbito(metas)
  return n.personal === 0 && n.negocio > 0 ? 'negocio' : 'personal'
}
export const sinMetasTexto = (a: Ambito): string => (a === 'personal' ? 'Sin metas personales.' : 'Sin metas de negocio.')

// Si el ámbito tiene compras con precio sin lograr de este año (y de este mes):
// sin ellas, su encabezado dice «Sin compras con precio para <año>.».
export function comprasConPrecio(metas: Meta[], ambito: Ambito, hoy: string): { ano: boolean; mes: boolean } {
  const ano = hoy.slice(0, 4)
  const compras = metas.filter((m) => m.ambito === ambito && m.tipo === 'compra' && !m.logrado && !!m.monto && m.para?.slice(0, 4) === ano)
  return { ano: compras.length > 0, mes: compras.some((m) => m.para === hoy.slice(0, 7)) }
}

// ---------------------------------------------------------------- tarjeta

// La casilla «ya lo compré / ya lo logré»: solo lo que el dueño marca a mano
// (compras y hábitos de una vez). Lo demás se calcula.
export const llevaCasilla = (m: Meta): boolean => m.tipo === 'compra' || (m.tipo === 'habito' && m.veces === undefined)
export const etiquetaCasilla = (m: Meta): string => (m.tipo === 'compra' ? 'Ya lo compré: ' : 'Ya lo logré: ') + m.nombre
// El nombre tachado: solo con la casilla marcada.
export const tachada = (m: Meta): boolean => llevaCasilla(m) && !!m.logrado
// La palomita fija (sin casilla) de una meta calculada que se cumplió.
export const palomitaFija = (m: Meta, a: Avance): boolean => !llevaCasilla(m) && a.estado === 'cumplida'

// El texto de avance que muestra la tarjeta (el de `chipDeAvance`); null si no
// agrega nada: una compra sin avance solo repetiría su precio y un hábito de
// una vez sin lograr diría «Pendiente», que ya dice la casilla vacía.
export function textoDeAvance(m: Meta, texto: string): string | null {
  if (m.tipo === 'compra' && /^Precio(: \S+ MXN| por definir)$/.test(texto)) return null
  if (m.tipo === 'habito' && m.veces === undefined) {
    if (texto === 'Pendiente') return null
    if (texto.endsWith(' · Pendiente')) return texto.slice(0, -' · Pendiente'.length)
  }
  return texto
}

// Si el avance de `m` sale de las facturas (una ganancia ya empezada) o de los
// avisos (una compra no lograda con un apartado que existe).
export function dependeDeDatos(m: Meta, cuentas: Cuenta[], hoy: string): boolean {
  if (m.tipo === 'ganancia') return !!m.para && fasePeriodo(m.para, hoy) !== 'futuro'
  if (m.tipo !== 'compra' || m.logrado || !m.apartadoId) return false
  const c = cuentas.find((x) => x.id === m.apartadoId)
  return !!c && c.tipo !== 'tarjeta'
}
// Qué hay que cargar para estas metas: las facturas y acuses (`useFlujo`) o
// los avisos (`useMovimientosRango`, para `estimados`). Nada si no hace falta.
export function necesitaDatos(metas: Meta[], cuentas: Cuenta[], hoy: string): { flujo: boolean; avisos: boolean } {
  const dep = metas.filter((m) => dependeDeDatos(m, cuentas, hoy))
  return { flujo: dep.some((m) => m.tipo === 'ganancia'), avisos: dep.some((m) => m.tipo === 'compra') }
}

export function etiquetaPara(para?: string): string {
  if (!para) return 'Algún día'
  return para.length === 4 ? 'En ' + para : monthLabel(para)
}

// El monto u objetivo de la meta, en corto.
export function describirMeta(m: Meta): string {
  if (m.tipo === 'compra') return m.monto ? money(units(m.monto), 'MXN') : 'Precio por definir'
  if (m.tipo === 'ganancia')
    return `Objetivo ${m.monto ? money(units(m.monto), 'MXN') : '—'} · ${m.medida === 'cobrado' ? 'lo cobrado' : 'flujo libre'}`
  if (m.tipo === 'habito') return m.veces === undefined ? 'Una vez' : m.veces === 1 ? '1 vez' : `${m.veces} veces`
  if (m.inicial === undefined || m.objetivo === undefined) return m.unidad ?? ''
  return `De ${numeroTexto(m.inicial)} a ${numeroTexto(m.objetivo)} ${m.unidad ?? ''}`.trim()
}

export type Tono = 'brand' | 'good' | 'warn' | 'plain'
// El chip del estado (con texto, nunca solo color) y el texto del avance sin
// repetir lo que ya dice el chip. «en curso» solo en ganancias, hábitos y
// medidas: una compra con apartado ya lleva el chip de su saldo.
export function chipDeAvance(m: Meta, a: Avance): { chip: { texto: string; tono: Tono } | null; texto: string } {
  const sin = (prefijo: string) => (a.texto.startsWith(prefijo) ? a.texto.slice(prefijo.length) : a.texto)
  if (a.estado === 'en-curso' && m.para && m.tipo !== 'compra') return { chip: { texto: 'en curso', tono: 'brand' }, texto: a.texto }
  if (a.estado === 'cumplida') return { chip: { texto: 'Cumplida', tono: 'good' }, texto: sin('Cumplida · ') }
  if (a.estado === 'logrado') return { chip: { texto: 'Lograda', tono: 'good' }, texto: a.texto }
  if (a.estado === 'aun-no') return { chip: { texto: 'Aún no empieza', tono: 'plain' }, texto: sin('Aún no empieza · ') }
  if (a.estado === 'no-cumplida')
    return a.texto.startsWith('Venció')
      ? { chip: { texto: 'Vencida', tono: 'warn' }, texto: a.texto }
      : { chip: { texto: 'No se cumplió', tono: 'warn' }, texto: sin('No se cumplió · ') }
  return { chip: null, texto: a.texto }
}

// Los últimos `n` registros de una medida, del más reciente al más viejo; el
// mismo día, el último agregado primero (el que cuenta como actual).
export function ultimosRegistros(m: Meta, n = 5): Registro[] {
  return (m.registros ?? [])
    .map((r, i) => ({ r, i }))
    .sort((a, b) => b.r.fecha.localeCompare(a.r.fecha) || b.i - a.i)
    .slice(0, n)
    .map(({ r }) => r)
}

export type EstadoCarga = 'cargando' | 'listo' | 'error'
// El estado de lo que cargan las metas (`nec`: facturas y avisos que hacen
// falta) y el de los totales por ámbito, que solo usan los saldos de los
// apartados: esperan solo a los avisos y solo fallan con ellos.
export function estadosDeCarga(
  nec: { flujo: boolean; avisos: boolean },
  flujo: EstadoCarga,
  avisos: EstadoCarga,
): { estado: EstadoCarga; totales: EstadoCarga } {
  const fuentes = [...(nec.flujo ? [flujo] : []), ...(nec.avisos ? [avisos] : [])]
  const estado = fuentes.includes('error') ? 'error' : fuentes.includes('cargando') ? 'cargando' : 'listo'
  return { estado, totales: nec.avisos ? avisos : 'listo' }
}
