import { cargarDatos, filasMetas, filasPrestamos, leerPrefs, type EntornoAppwrite } from '../server/appwrite.ts'
import { manejarMcp } from '../server/mcp.ts'
import { faltante, hoyMexico } from '../server/telegram.ts'

const VARIABLES = ['APPWRITE_ENDPOINT', 'APPWRITE_PROJECT_ID', 'APPWRITE_API_KEY', 'MICONTA_USER_ID']

async function manejar(req: Request): Promise<Response> {
  const falta = faltante(process.env, VARIABLES)
  if (falta)
    return new Response(JSON.stringify({ error: `Falta configurar ${falta}.` }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    })
  const e = process.env as Record<string, string>
  const env: EntornoAppwrite = {
    endpoint: e.APPWRITE_ENDPOINT,
    project: e.APPWRITE_PROJECT_ID,
    key: e.APPWRITE_API_KEY,
    userId: e.MICONTA_USER_ID,
  }
  return manejarMcp(req, {
    userId: env.userId,
    hoy: hoyMexico(),
    leerPrefs: () => leerPrefs(env),
    cargarDatos: (desde, hasta, hoy) => cargarDatos(env, desde, hasta, hoy),
    leerMetas: () => filasMetas(env).listar(),
    leerPrestamos: () => filasPrestamos(env).listar(),
  })
}

export { manejar as GET, manejar as POST, manejar as DELETE }
