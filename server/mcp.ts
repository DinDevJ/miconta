// Conector MCP de solo lectura para claude.ai (o cualquier cliente MCP): las
// herramientas del consejero más `metas` y `prestamos`, servidas por Streamable HTTP sin
// estado y con respuestas JSON.
// Cada petición crea su propio servidor y transporte (nada se comparte).
import { createHash } from 'node:crypto'
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js'
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  type CallToolResult,
  type Tool,
} from '@modelcontextprotocol/sdk/types.js'
import { SIN_TABLA_METAS } from '../src/metasGuardado.ts'
import { readSettings } from '../src/settings.ts'
import { ventanaAvisos } from './alertas.ts'
import { HERRAMIENTAS, ejecutarHerramienta } from './consejero.ts'
import type { Meta } from '../src/metas.ts'
import { consultarMetas, HERRAMIENTA_METAS, ventanaMetas } from './metasConsulta.ts'
import type { Datos } from './panorama.ts'
import type { Prestamo } from '../src/prestamos.ts'
import { SIN_TABLA_PRESTAMOS } from '../src/prestamosGuardado.ts'
import { consultarPrestamos, HERRAMIENTA_PRESTAMOS } from './prestamosConsulta.ts'
import { secretoIgual } from './telegram.ts'

export type DepsMcp = {
  userId: string
  hoy: string
  leerPrefs: () => Promise<unknown>
  cargarDatos: (desde: string, hasta: string, hoy: string) => Promise<Datos>
  // Todas las metas del dueño (solo lectura).
  leerMetas: () => Promise<Meta[]>
  // Todos los préstamos del dueño (solo lectura).
  leerPrestamos: () => Promise<Prestamo[]>
}

const json = (cuerpo: unknown, status: number, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(cuerpo), { status, headers: { 'Content-Type': 'application/json', ...headers } })

const noAutorizado = () => json({ error: 'Token inválido o revocado.' }, 401, { 'WWW-Authenticate': 'Bearer' })

// Secreto de `Authorization: Bearer mc_<userId>_<secreto>`, solo si el token es
// del usuario configurado. Se compara el prefijo completo porque el id de
// Appwrite puede llevar guiones bajos.
function secretoDe(req: Request, userId: string): string | null {
  const auth = (req.headers.get('authorization') ?? '').trim()
  if (!/^bearer /i.test(auth)) return null
  const token = auth.slice(7).trim()
  const prefijo = `mc_${userId}_`
  return token.startsWith(prefijo) && token.length > prefijo.length ? token.slice(prefijo.length) : null
}

const HERRAMIENTAS_MCP: Tool[] = [...HERRAMIENTAS, HERRAMIENTA_METAS, HERRAMIENTA_PRESTAMOS].map((h) => ({
  name: h.name,
  description: h.description,
  inputSchema: h.input_schema as Tool['inputSchema'],
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
}))

const mesValido = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(v)

// Avisos de la ventana del consejero, ampliada hasta los meses que se piden.
function ventana(args: Record<string, unknown>, hoy: string): { desde: string; hasta: string } {
  const meses = [args.mes, args.mesA, args.mesB].filter(mesValido)
  const v = ventanaAvisos(hoy)
  return {
    desde: [v.desde, ...meses].sort()[0],
    hasta: [v.hasta, ...meses].sort().at(-1)!,
  }
}

const texto = (valor: unknown, isError = false): CallToolResult => ({
  content: [{ type: 'text', text: JSON.stringify(valor) }],
  ...(isError ? { isError: true } : {}),
})

// Las metas con su avance: los mismos avisos que Finanzas (para el saldo de
// los apartados) y todas las facturas (para las ganancias). Sin la tabla
// `metas` se dice qué falta; cualquier otro error, sin detalles.
async function herramientaMetas(args: Record<string, unknown>, deps: DepsMcp): Promise<CallToolResult> {
  let metas: Meta[]
  let datos: Datos
  try {
    const { desde, hasta } = ventanaMetas(deps.hoy)
    ;[metas, datos] = await Promise.all([deps.leerMetas(), deps.cargarDatos(desde, hasta, deps.hoy)])
  } catch (err) {
    const msg = err instanceof Error ? err.message : ''
    if (msg === SIN_TABLA_METAS) return texto({ error: SIN_TABLA_METAS }, true)
    console.error('MCP:', msg || 'error desconocido')
    return texto({ error: 'No se pudieron leer tus metas de miconta; intenta de nuevo.' }, true)
  }
  const salida = consultarMetas(metas, datos, args)
  return texto(salida, 'error' in salida)
}

// Los préstamos con su tabla y estado; no necesitan avisos ni facturas. Sin la
// tabla `prestamos` se dice qué falta; cualquier otro error, sin detalles.
async function herramientaPrestamos(deps: DepsMcp): Promise<CallToolResult> {
  let prestamos: Prestamo[]
  try {
    prestamos = await deps.leerPrestamos()
  } catch (err) {
    const msg = err instanceof Error ? err.message : ''
    if (msg === SIN_TABLA_PRESTAMOS) return texto({ error: SIN_TABLA_PRESTAMOS }, true)
    console.error('MCP:', msg || 'error desconocido')
    return texto({ error: 'No se pudieron leer tus préstamos de miconta; intenta de nuevo.' }, true)
  }
  return texto(consultarPrestamos(prestamos, deps.hoy))
}

function servidor(deps: DepsMcp): Server {
  const s = new Server({ name: 'miconta', version: '1.0.0' }, { capabilities: { tools: {} } })
  s.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: HERRAMIENTAS_MCP }))
  s.setRequestHandler(CallToolRequestSchema, async ({ params }): Promise<CallToolResult> => {
    if (!HERRAMIENTAS_MCP.some((h) => h.name === params.name)) return texto({ error: 'Herramienta desconocida' }, true)
    const args = params.arguments ?? {}
    if (params.name === HERRAMIENTA_METAS.name) return herramientaMetas(args, deps)
    if (params.name === HERRAMIENTA_PRESTAMOS.name) return herramientaPrestamos(deps)
    let datos: Datos
    try {
      const { desde, hasta } = ventana(args, deps.hoy)
      datos = await deps.cargarDatos(desde, hasta, deps.hoy)
    } catch (err) {
      console.error('MCP:', err instanceof Error ? err.message : 'error desconocido')
      return texto({ error: 'No se pudieron leer tus datos de miconta; intenta de nuevo.' }, true)
    }
    const salida = ejecutarHerramienta(params.name, args, datos)
    return texto(salida, !!salida && typeof salida === 'object' && 'error' in salida)
  })
  return s
}

export async function manejarMcp(req: Request, deps: DepsMcp): Promise<Response> {
  // Autenticación antes de leer cualquier dato.
  const secreto = secretoDe(req, deps.userId)
  if (secreto === null) return noAutorizado()
  let guardado: string | undefined
  try {
    guardado = readSettings(await deps.leerPrefs()).mcpToken?.hash
  } catch (err) {
    console.error('MCP:', err instanceof Error ? err.message : 'error desconocido')
    return json({ error: 'No se pudo verificar el token.' }, 502)
  }
  const hash = createHash('sha256').update(secreto).digest('hex')
  if (!guardado || !secretoIgual(hash, guardado)) return noAutorizado()

  // Sin estado no hay flujo SSE por GET ni sesión que cerrar con DELETE.
  if (req.method !== 'POST')
    return json({ error: 'Método no permitido; usa POST.' }, 405, { Allow: 'POST' })
  const transporte = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  })
  const s = servidor(deps)
  await s.connect(transporte)
  try {
    return await transporte.handleRequest(req)
  } finally {
    await s.close()
  }
}
