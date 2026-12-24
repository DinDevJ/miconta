import { randomBytes } from 'node:crypto'
import { filasMetas, leerPrefs, type EntornoAppwrite } from '../../server/appwrite.ts'
import { manejarMetas } from '../../server/metas.ts'
import { faltante, hoyMexico } from '../../server/telegram.ts'

const VARIABLES = ['APPWRITE_ENDPOINT', 'APPWRITE_PROJECT_ID', 'APPWRITE_API_KEY', 'MICONTA_USER_ID']

// API de metas para Muse. No se reenvía a Appwrite (vercel.json solo reenvía
// facturas y movimientos): la llave lee las prefs (el hash del token y las
// cuentas) y crea el JWT; las filas de `metas` van solo con ese JWT.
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
  // El JWT se pide al usar la primera fila, después de autenticar.
  const filas = filasMetas(env)
  return manejarMetas(req, {
    userId: env.userId,
    hoy: hoyMexico(),
    leerPrefs: () => leerPrefs(env),
    ...filas,
    // Mismo formato que acepta Appwrite como id de fila (≤ 36, sin símbolos al inicio).
    nuevoId: () => randomBytes(10).toString('hex'),
    ahora: () => new Date().toISOString(),
  })
}

export { manejar as GET, manejar as POST, manejar as PATCH, manejar as DELETE, manejar as PUT }
