// Cliente REST mínimo de Appwrite para las funciones de Vercel del consejero.
// Solo usa `fetch`; nada del navegador ni del SDK. La llave de servidor solo
// toca las preferencias y crea un JWT del dueño: las filas se leen con ese JWT,
// como el dueño, para que la seguridad por fila deje fuera las de otros usuarios.
import type { Receipt } from '../src/api.ts'
import { readSettings } from '../src/settings.ts'
import { cleanDetails, type Entry } from '../src/model.ts'
import { avisoDeFila, filaDelDueno, type Aviso } from '../src/movimientos.ts'
import type { Datos } from './panorama.ts'

export type EntornoAppwrite = {
  endpoint: string
  project: string
  key: string
  userId: string
}
export type FetchImpl = typeof fetch

const PAGINA = 100
const BASE_DATOS = 'miconta'

const DURACION_JWT = 900 // segundos; basta para una invocación

const headers = (env: EntornoAppwrite, json = false): Record<string, string> => ({
  'X-Appwrite-Project': env.project,
  'X-Appwrite-Key': env.key,
  ...(json ? { 'Content-Type': 'application/json' } : {}),
})

// Sin llave: con el JWT Appwrite aplica la seguridad por fila del dueño.
const headersJwt = (env: EntornoAppwrite, jwt: string): Record<string, string> => ({
  'X-Appwrite-Project': env.project,
  'X-Appwrite-JWT': jwt,
})

// Mismas consultas que serializa el SDK de `appwrite`.
const consulta = (method: string, attribute?: string, values?: unknown[]) =>
  JSON.stringify({ method, ...(attribute ? { attribute } : {}), ...(values ? { values } : {}) })

async function leerJson(res: Response, recurso: string): Promise<unknown> {
  if (!res.ok) throw new Error(`No se pudo leer ${recurso} de Appwrite (HTTP ${res.status}).`)
  try {
    return await res.json()
  } catch {
    throw new Error(`Appwrite devolvió una respuesta ilegible al leer ${recurso}.`)
  }
}

type Fila = { $id: string; [columna: string]: any } // eslint-disable-line @typescript-eslint/no-explicit-any

// JWT de corta duración del dueño (POST /users/{id}/jwts, scope users.write).
export async function crearJwt(env: EntornoAppwrite, fetchImpl: FetchImpl = fetch): Promise<string> {
  const res = await fetchImpl(`${env.endpoint}/users/${env.userId}/jwts`, {
    method: 'POST',
    headers: headers(env, true),
    body: JSON.stringify({ duration: DURACION_JWT }),
  })
  const cuerpo = (await leerJson(res, 'el acceso del usuario')) as { jwt?: unknown } | null
  if (!cuerpo || typeof cuerpo.jwt !== 'string' || !cuerpo.jwt)
    throw new Error('Appwrite no devolvió el acceso del usuario.')
  return cuerpo.jwt
}

// Todas las filas de la tabla que cumplen `filtros`, con cursor como el cliente
// web, leídas como el dueño (JWT).
async function filas(
  env: EntornoAppwrite,
  jwt: string,
  tabla: string,
  filtros: string[],
  orden: string,
  fetchImpl: FetchImpl,
): Promise<Fila[]> {
  const todas: Fila[] = []
  let cursor = ''
  for (;;) {
    const queries = [...filtros, orden, consulta('limit', undefined, [PAGINA])]
    if (cursor) queries.push(consulta('cursorAfter', undefined, [cursor]))
    const params = new URLSearchParams()
    for (const q of queries) params.append('queries[]', q)
    params.set('total', 'false')
    const url = `${env.endpoint}/tablesdb/${BASE_DATOS}/tables/${tabla}/rows?${params}`
    const res = await fetchImpl(url, { headers: headersJwt(env, jwt) })
    const cuerpo = (await leerJson(res, `la tabla ${tabla}`)) as { rows?: Fila[] }
    const rows = Array.isArray(cuerpo.rows) ? cuerpo.rows : []
    todas.push(...rows)
    if (rows.length < PAGINA) return todas
    cursor = rows[rows.length - 1].$id
  }
}

const entrada = (row: Fila): Entry => ({
  id: row.$id,
  issued: row.issued,
  direction: row.direction,
  payment: row.payment,
  details: cleanDetails(JSON.parse(row.payload)),
})

const acuse = (row: Fila): Receipt => ({
  id: row.$id,
  fileId: row.fileId,
  filename: row.filename,
  month: row.month,
  amount: row.amount,
  vat: row.vat || '',
  favor: row.favor || '',
  isr: row.isr || '',
  paid: row.paid === true,
  captureLine: row.captureLine || '',
  dueDate: row.dueDate || '',
  paidOn: row.paidOn || '',
  folio: row.folio || '',
})

// Un aviso de `movimientos` leído como el dueño (JWT): null si no existe, no es
// suyo (404, o legible pero sin su permiso de borrar: `filaDelDueno`, porque con
// `create("users")` otro usuario podría crear una fila con `read("any")`) o su
// payload está dañado; otro error lanza.
export async function leerFilaAviso(
  env: EntornoAppwrite,
  id: string,
  fetchImpl: FetchImpl = fetch,
): Promise<Aviso | null> {
  const jwt = await crearJwt(env, fetchImpl)
  const url = `${env.endpoint}/tablesdb/${BASE_DATOS}/tables/movimientos/rows/${encodeURIComponent(id)}`
  const res = await fetchImpl(url, { headers: headersJwt(env, jwt) })
  if (res.status === 404) return null
  const row = await leerJson(res, 'el aviso')
  if (!row || typeof row !== 'object' || typeof (row as Fila).$id !== 'string') return null
  if (!filaDelDueno(row as Fila, env.userId)) return null
  return avisoDeFila(row as Fila)
}

export async function leerPrefs(
  env: EntornoAppwrite,
  fetchImpl: FetchImpl = fetch,
): Promise<Record<string, unknown>> {
  const res = await fetchImpl(`${env.endpoint}/users/${env.userId}/prefs`, { headers: headers(env) })
  const prefs = await leerJson(res, 'las preferencias del usuario')
  return prefs && typeof prefs === 'object' && !Array.isArray(prefs) ? (prefs as Record<string, unknown>) : {}
}

// Lo que necesita el panorama: preferencias, TODAS las facturas y acuses (el
// pago al SAT y el flujo dependen de meses anteriores y de anticipos
// posteriores) y los avisos de los meses `desde`..`hasta` (AAAA-MM), que quedan
// en `ventana`. Solo las filas que el dueño puede leer; de los avisos, además,
// solo los suyos (`filaDelDueno`, ver `avisosConJwt`). Una fila de factura
// dañada rompe la carga; un aviso dañado se descarta.
export async function cargarDatos(
  env: EntornoAppwrite,
  desde: string,
  hasta: string,
  hoy: string,
  fetchImpl: FetchImpl = fetch,
): Promise<Datos> {
  const [prefs, jwt] = await Promise.all([leerPrefs(env, fetchImpl), crearJwt(env, fetchImpl)])
  const [facturas, acuses, avisos] = await Promise.all([
    filas(env, jwt, 'facturas', [consulta('between', 'month', ['0000-01', '9999-12'])], consulta('orderAsc', '$id'), fetchImpl),
    filas(env, jwt, 'acuses', [consulta('between', 'month', ['0000-01', '9999-12'])], consulta('orderDesc', '$createdAt'), fetchImpl),
    avisosConJwt(env, jwt, desde, hasta, fetchImpl),
  ])
  return {
    settings: readSettings(prefs),
    facturas: facturas.map(entrada),
    acuses: acuses.map(acuse),
    avisos,
    ventana: { desde, hasta },
    hoy,
  }
}

async function avisosConJwt(
  env: EntornoAppwrite,
  jwt: string,
  desde: string,
  hasta: string,
  fetchImpl: FetchImpl,
): Promise<Aviso[]> {
  const rows = await filas(env, jwt, 'movimientos', [consulta('between', 'month', [desde, hasta])], consulta('orderAsc', '$id'), fetchImpl)
  // Solo las filas del dueño (`filaDelDueno`): con `create("users")` otro
  // usuario podría crear una fila con `read("any")` que el JWT también lee.
  return rows
    .filter((r) => filaDelDueno(r, env.userId))
    .map(avisoDeFila)
    .filter((a): a is Aviso => a !== null)
}

// Solo los avisos de los meses `desde`..`hasta` (AAAA-MM), leídos como el
// dueño; un aviso dañado se descarta.
export async function leerAvisos(
  env: EntornoAppwrite,
  desde: string,
  hasta: string,
  fetchImpl: FetchImpl = fetch,
): Promise<Aviso[]> {
  return avisosConJwt(env, await crearJwt(env, fetchImpl), desde, hasta, fetchImpl)
}

// Lee las preferencias de ahora, aplica `cambio` y manda el objeto completo
// (Appwrite reemplaza `prefs` entero, así que nada se pierde).
export async function guardarPrefs(
  env: EntornoAppwrite,
  cambio: (p: Record<string, unknown>) => Record<string, unknown>,
  fetchImpl: FetchImpl = fetch,
): Promise<void> {
  const actuales = await leerPrefs(env, fetchImpl)
  const res = await fetchImpl(`${env.endpoint}/users/${env.userId}/prefs`, {
    method: 'PATCH',
    headers: headers(env, true),
    body: JSON.stringify({ prefs: cambio(actuales) }),
  })
  if (!res.ok) throw new Error(`No se pudieron guardar las preferencias del usuario en Appwrite (HTTP ${res.status}).`)
}
