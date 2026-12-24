// API de metas para Muse (`/api/v1/metas`, función de Vercel): listar, crear
// sin duplicar, editar y borrar, con el mismo token de Muse que las facturas.
// Puro e inyectable (`tests/metas-api.test.mjs`): las filas las lee y escribe
// `api-src/v1/metas.ts` como el dueño (JWT). Nunca escribe prefs y no registra
// secretos ni el contenido de las metas: solo el método y el estado.
import { createHash } from 'node:crypto'
import type { Cuenta } from '../src/finanzas.ts'
import {
  conRegistro,
  duplicada,
  fechaValida,
  metaError,
  numeroMedida,
  paraValido,
  payloadMeta,
  readMeta,
  resolverApartado,
  sumarVeces,
  type DatosMeta,
  type Meta,
} from '../src/metas.ts'
import { SIN_TABLA_METAS, errorAlEditar } from '../src/metasGuardado.ts'
import { normalizarMonto } from '../src/movimientos.ts'
import { readSettings } from '../src/settings.ts'
import { secretoIgual } from './telegram.ts'

export type DepsMetas = {
  userId: string
  // Hoy en México (AAAA-MM-DD): fecha de un registro o un logro sin fecha.
  hoy: string
  leerPrefs(): Promise<Record<string, unknown>>
  listar(): Promise<Meta[]>
  crear(m: Meta): Promise<Meta>
  // La meta tal como está guardada; null si no existe o no es del dueño.
  leer(id: string): Promise<Meta | null>
  escribir(m: Meta): Promise<Meta>
  // false si no existe o no es del dueño.
  borrar(id: string): Promise<boolean>
  nuevoId(): string
  // Instante ISO UTC para `creada`.
  ahora(): string
}

export const MAX_CUERPO = 32 * 1024
export const PERMITIDOS = 'GET, POST, PATCH, DELETE'

const json = (cuerpo: unknown, status: number, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(cuerpo), { status, headers: { 'Content-Type': 'application/json', ...headers } })

const noAutorizado = () => json({ error: 'Token inválido.' }, 401, { 'WWW-Authenticate': 'Bearer' })
const invalido = (error: string) => json({ error }, 422)
const noEncontrada = () => json({ status: 'not_found' }, 404)

// Secreto de `Authorization: Bearer mc_<userId>_<secreto>` o, sin Bearer, de
// `X-Api-Key` (como la función Go), solo si el token es del usuario
// configurado. Se compara el prefijo completo porque el id de Appwrite puede
// llevar guiones bajos.
function secretoDe(req: Request, userId: string): string | null {
  const auth = (req.headers.get('authorization') ?? '').trim()
  const token = /^bearer /i.test(auth) ? auth.slice(7).trim() : (req.headers.get('x-api-key') ?? '').trim()
  const prefijo = `mc_${userId}_`
  return token.startsWith(prefijo) && token.length > prefijo.length ? token.slice(prefijo.length) : null
}

// Los campos que se pueden mandar, en el orden en que se listan en los errores.
const CAMPOS = [
  'nombre',
  'tipo',
  'ambito',
  'para',
  'monto',
  'medida',
  'apartado',
  'apartadoId',
  'nota',
  'enlace',
  'logrado',
  'veces',
  'hechas',
  'inicial',
  'objetivo',
  'unidad',
  'registros',
] as const
// Los pone el servidor: se ignoran si llegan.
const SOLO_LECTURA = ['id', 'creada', 'origen']
// Solo en PATCH.
const ACCIONES = ['sumar', 'registro']

type Cuerpo = Record<string, unknown>
type Resultado<T> = { ok: T } | { error: string }

// Un número de medida o de veces: número, o texto con la cifra («78.5»).
const numero = (v: unknown): unknown =>
  typeof v === 'string' && /^\s*\d+(\.\d+)?\s*$/.test(v) ? Number(v) : v

// Un monto: número, o texto que pasa por `normalizarMonto` («$15,000.00»).
const monto = (v: unknown): unknown =>
  typeof v === 'number' && Number.isFinite(v) ? String(v) : typeof v === 'string' ? normalizarMonto(v.trim()) : v

const texto = (v: unknown): unknown => (typeof v === 'string' ? v.trim() : v)

// `para` como se guarda: «2027» o «2027-05»; vacío o null es «algún día».
const periodo = (v: unknown): unknown => (typeof v === 'number' ? String(v) : texto(v))

const LOGRADO_ERROR = 'logrado debe ser {"fecha":"AAAA-MM-DD","monto":"…"} o null.'

// Aplica los campos de `cuerpo` sobre `base` (la meta guardada en PATCH, o
// vacía en POST). Un campo con null, o un texto vacío, se quita. El apartado por
// nombre se resuelve contra las cuentas de Finanzas que no son tarjeta.
function conCampos(base: Partial<Meta>, cuerpo: Cuerpo, cuentas: Cuenta[], hoy: string, acciones: boolean): Resultado<Partial<Meta>> {
  const m: Record<string, unknown> = { ...base }
  for (const k of Object.keys(cuerpo)) {
    if ((CAMPOS as readonly string[]).includes(k) || SOLO_LECTURA.includes(k)) continue
    if (acciones && ACCIONES.includes(k)) continue
    return { error: `No conozco el campo «${k}». Los campos son: ${CAMPOS.join(', ')}${acciones ? ', sumar, registro' : ''}.` }
  }
  if ('apartado' in cuerpo && 'apartadoId' in cuerpo) return { error: 'Manda apartado o apartadoId, no los dos.' }
  for (const k of CAMPOS) {
    if (!(k in cuerpo)) continue
    const v = cuerpo[k]
    const campo = k === 'apartado' ? 'apartadoId' : k
    if (v === null || v === '') {
      delete m[campo]
      continue
    }
    switch (k) {
      case 'nombre':
      case 'unidad':
      case 'enlace':
      case 'apartadoId':
        m[k] = texto(v)
        break
      case 'para':
        m.para = periodo(v)
        break
      case 'monto':
        m.monto = monto(v)
        break
      case 'veces':
      case 'hechas':
      case 'inicial':
      case 'objetivo':
        m[k] = numero(v)
        break
      case 'registros':
        m.registros = Array.isArray(v)
          ? v.map((r) => (r && typeof r === 'object' ? { fecha: (r as Cuerpo).fecha, valor: numero((r as Cuerpo).valor) } : r))
          : v
        break
      case 'apartado': {
        // Como cualquier campo de otro tipo: no se guarda, así que tampoco se
        // resuelve (un nombre desconocido no es error fuera de una compra).
        if (m.tipo !== 'compra') break
        if (typeof v !== 'string') return { error: 'El apartado es el nombre de una cuenta o un apartado de Finanzas.' }
        const r = resolverApartado(v, cuentas)
        if ('error' in r) return r
        m.apartadoId = r.id
        break
      }
      case 'logrado': {
        if (v === true) {
          m.logrado = { fecha: hoy }
          break
        }
        if (typeof v !== 'object' || Array.isArray(v)) return { error: LOGRADO_ERROR }
        const l = v as Cuerpo
        const logrado: Record<string, unknown> = { fecha: l.fecha === undefined || l.fecha === '' ? hoy : l.fecha }
        if (l.monto !== undefined && l.monto !== null && l.monto !== '') logrado.monto = monto(l.monto)
        m.logrado = logrado
        break
      }
      default:
        m[k] = v
    }
  }
  return { ok: m as Partial<Meta> }
}

// Lo que no se puede anotar a mano en este tipo de meta.
function logradoError(m: Partial<Meta>): string | null {
  if (m.logrado === undefined) return null
  if (m.tipo === 'ganancia') return 'Una meta de ganancia no se marca como lograda: su estado se calcula con tu flujo.'
  if (m.tipo === 'habito' && m.veces !== undefined)
    return 'Un hábito con veces no se marca como logrado: su estado se calcula con las veces hechas.'
  if (m.tipo === 'medida') return 'Una medida no se marca como lograda: se calcula al anotar una medida que llega al objetivo.'
  return null
}

// La meta tal como queda guardada (las claves de su tipo, sin vacías).
function guardable(m: Meta): Meta {
  return readMeta({ $id: m.id, payload: payloadMeta(m), creada: m.creada }) ?? m
}

// El cuerpo JSON de un POST o PATCH, con sus límites.
async function cuerpoDe(req: Request): Promise<Cuerpo | Response> {
  const tipo = (req.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase()
  if (tipo !== 'application/json') return json({ error: 'Manda el cuerpo como JSON (Content-Type: application/json).' }, 415)
  const largo = Number(req.headers.get('content-length') ?? '0')
  if (largo > MAX_CUERPO) return json({ error: 'El cuerpo puede tener hasta 32 KB.' }, 413)
  const bytes = new Uint8Array(await req.arrayBuffer())
  if (bytes.byteLength > MAX_CUERPO) return json({ error: 'El cuerpo puede tener hasta 32 KB.' }, 413)
  let v: unknown
  try {
    v = JSON.parse(new TextDecoder().decode(bytes))
  } catch {
    return json({ error: 'El cuerpo no es JSON válido.' }, 400)
  }
  if (!v || typeof v !== 'object' || Array.isArray(v)) return json({ error: 'Manda la meta como un objeto JSON.' }, 400)
  return v as Cuerpo
}

// `?id=` de PATCH y DELETE; un id con otro formato no puede existir.
const ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,35}$/
function idDe(req: Request): Resultado<string> | 'no-existe' {
  const id = new URL(req.url).searchParams.get('id')?.trim() ?? ''
  if (!id) return { error: 'Falta ?id= con el id de la meta.' }
  return ID.test(id) ? { ok: id } : 'no-existe'
}

async function crear(cuerpo: Cuerpo, cuentas: Cuenta[], deps: DepsMetas): Promise<Response> {
  for (const k of ACCIONES)
    if (k in cuerpo) return invalido(`«${k}» solo va en PATCH, sobre una meta guardada.`)
  const otras = await deps.listar()
  // Un reintento (o la misma meta con otras mayúsculas o acentos) es «exists»,
  // aunque traiga otros datos o su apartado ya no exista.
  const nombre = texto(cuerpo.nombre)
  const para = periodo(cuerpo.para)
  if (typeof nombre === 'string' && nombre && (para === undefined || para === null || para === '' || paraValido(para))) {
    const dup = duplicada({ nombre, para: para || undefined } as Pick<DatosMeta, 'nombre' | 'para'>, otras)
    if (dup) return json({ status: 'exists', meta: dup }, 200)
  }
  const r = conCampos({}, cuerpo, cuentas, deps.hoy, false)
  if ('error' in r) return invalido(r.error)
  const d = r.ok
  if (d.tipo === 'ganancia' && d.ambito === undefined) d.ambito = 'negocio'
  const error = logradoError(d) ?? metaError(d as DatosMeta, otras, cuentas)
  if (error) return invalido(error)
  const m = guardable({ ...(d as DatosMeta), id: deps.nuevoId(), creada: deps.ahora(), origen: 'muse' })
  return json({ status: 'created', meta: await deps.crear(m) }, 201)
}

async function editar(id: string, cuerpo: Cuerpo, cuentas: Cuenta[], deps: DepsMetas): Promise<Response> {
  const otras = await deps.listar()
  // Lo guardado se lee al final, lo más cerca posible de la escritura: un +1
  // de Muse se suma sobre lo que el navegador acaba de guardar.
  const previa = await deps.leer(id)
  if (!previa) return noEncontrada()
  if ('tipo' in cuerpo && cuerpo.tipo !== previa.tipo)
    return invalido('No se puede cambiar el tipo de una meta; bórrala y crea otra.')
  const r = conCampos(previa, cuerpo, cuentas, deps.hoy, true)
  if ('error' in r) return invalido(r.error)
  let m = { ...r.ok, id, creada: previa.creada, origen: previa.origen } as Meta
  if (m.origen === undefined) delete m.origen
  if ('logrado' in cuerpo) {
    const error = logradoError(m)
    if (error) return invalido(error)
  }
  if ('sumar' in cuerpo) {
    if (cuerpo.sumar !== 1 && cuerpo.sumar !== -1) return invalido('sumar debe ser 1 o -1.')
    if (m.tipo !== 'habito' || m.veces === undefined) return invalido('Solo un hábito con veces se puede sumar.')
    if (typeof m.veces !== 'number' || (m.hechas !== undefined && typeof m.hechas !== 'number'))
      return invalido('Las veces deben ser un número entero de 1 a 1000.')
    m = sumarVeces(m, cuerpo.sumar)
  }
  if ('registro' in cuerpo) {
    if (m.tipo !== 'medida') return invalido('Solo una medida lleva registros.')
    const reg = cuerpo.registro
    if (!reg || typeof reg !== 'object' || Array.isArray(reg))
      return invalido('registro debe ser {"fecha":"AAAA-MM-DD","valor":78.5}; la fecha es opcional.')
    const fecha = (reg as Cuerpo).fecha ?? deps.hoy
    const valor = numero((reg as Cuerpo).valor)
    if (!fechaValida(fecha)) return invalido('La fecha de cada medida debe ser AAAA-MM-DD.')
    if (!numeroMedida(valor)) return invalido('Los números de una medida van de 0 a 1,000,000, con hasta 2 decimales.')
    m = conRegistro(m, { fecha, valor })
  }
  const error = errorAlEditar(m, previa, otras, cuentas)
  if (error) return invalido(error)
  m = guardable(m)
  const guardada = payloadMeta(m) === payloadMeta(previa) ? previa : await deps.escribir(m)
  return json({ status: 'updated', meta: guardada }, 200)
}

async function borrar(id: string, deps: DepsMetas): Promise<Response> {
  return (await deps.borrar(id)) ? json({ status: 'deleted' }, 200) : noEncontrada()
}

async function atender(req: Request, cuentas: Cuenta[], deps: DepsMetas): Promise<Response> {
  const metodo = req.method.toUpperCase()
  if (metodo === 'GET') return json({ metas: await deps.listar() }, 200)
  if (metodo === 'POST' || metodo === 'PATCH') {
    const c = await cuerpoDe(req)
    if (c instanceof Response) return c
    if (metodo === 'POST') return crear(c, cuentas, deps)
    const id = idDe(req)
    if (id === 'no-existe') return noEncontrada()
    if ('error' in id) return json({ error: id.error }, 400)
    return editar(id.ok, c, cuentas, deps)
  }
  if (metodo === 'DELETE') {
    const id = idDe(req)
    if (id === 'no-existe') return noEncontrada()
    if ('error' in id) return json({ error: id.error }, 400)
    // Sin la tabla, leer la fila da 404 como si no existiera: listar primero
    // da el 500 «Falta crear la tabla…», como en GET, POST y PATCH.
    await deps.listar()
    return borrar(id.ok, deps)
  }
  return json({ error: 'Método no permitido; usa GET, POST, PATCH o DELETE.' }, 405, { Allow: PERMITIDOS })
}

export async function manejarMetas(req: Request, deps: DepsMetas): Promise<Response> {
  const metodo = req.method.toUpperCase()
  const registrar = (status: number) => console.error(`Metas: ${metodo} ${status}`)
  // Autenticación antes de leer cualquier meta: solo el prefijo y el hash.
  const secreto = secretoDe(req, deps.userId)
  if (secreto === null) return noAutorizado()
  let cuentas: Cuenta[]
  let guardado: string | undefined
  try {
    const settings = readSettings(await deps.leerPrefs())
    guardado = settings.apiToken?.hash
    cuentas = settings.finanzas.cuentas
  } catch {
    registrar(502)
    return json({ error: 'No se pudo verificar el token.' }, 502)
  }
  const hash = createHash('sha256').update(secreto).digest('hex')
  if (!guardado || !secretoIgual(hash, guardado)) return noAutorizado()
  try {
    return await atender(req, cuentas, deps)
  } catch (err) {
    if (err instanceof Error && err.message === SIN_TABLA_METAS) {
      registrar(500)
      return json({ error: SIN_TABLA_METAS }, 500)
    }
    registrar(502)
    return json({ error: 'No pude leer o guardar tus metas en miconta; intenta de nuevo.' }, 502)
  }
}
