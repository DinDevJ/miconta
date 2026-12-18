import { waitUntil } from '@vercel/functions'
import { sendNotification, setVapidDetails } from 'web-push'
import type { EntornoAppwrite } from '../../server/appwrite.ts'
import { avisarPendiente } from '../../server/push.ts'
import { faltante, hoyMexico, mensajeSeguro, secretoIgual } from '../../server/telegram.ts'

const VARIABLES = [
  'APPWRITE_ENDPOINT',
  'APPWRITE_PROJECT_ID',
  'APPWRITE_API_KEY',
  'MICONTA_USER_ID',
  'VAPID_PUBLIC_KEY',
  'VAPID_PRIVATE_KEY',
  'VAPID_SUBJECT',
  'PUSH_HOOK_SECRET',
]

// Mismo formato que los ids de fila de `movimientos` (y que lee la app).
const ID = /^[A-Za-z0-9_-]{1,36}$/

const json = (cuerpo: unknown, status: number) =>
  new Response(JSON.stringify(cuerpo), { status, headers: { 'Content-Type': 'application/json' } })

// La función Go avisa aquí cuando Appwrite crea una fila de `movimientos`.
// Responde 202 enseguida; leer la fila y mandar la push va en `waitUntil`.
export async function POST(req: Request): Promise<Response> {
  const falta = faltante(process.env, VARIABLES)
  if (falta) return json({ error: `Falta configurar ${falta}.` }, 500)
  const e = process.env as Record<string, string>
  const auth = req.headers.get('authorization') ?? ''
  if (!secretoIgual(auth, `Bearer ${e.PUSH_HOOK_SECRET}`)) return json({ error: 'No autorizado.' }, 401)
  let id: unknown
  try {
    id = ((await req.json()) as { id?: unknown } | null)?.id
  } catch {
    return json({ error: 'Cuerpo inválido.' }, 400)
  }
  if (typeof id !== 'string' || !ID.test(id)) return json({ error: 'Cuerpo inválido.' }, 400)
  const env: EntornoAppwrite = {
    endpoint: e.APPWRITE_ENDPOINT,
    project: e.APPWRITE_PROJECT_ID,
    key: e.APPWRITE_API_KEY,
    userId: e.MICONTA_USER_ID,
  }
  const secretos = VARIABLES.map((v) => e[v])
  const registrar = (err: unknown) => console.error('Push:', mensajeSeguro(err, secretos))
  // web-push lanza aquí mismo si una variable VAPID está mal escrita, y su
  // mensaje trae el valor: se registra sin secretos y se responde sin él.
  try {
    setVapidDetails(e.VAPID_SUBJECT, e.VAPID_PUBLIC_KEY, e.VAPID_PRIVATE_KEY)
  } catch (err) {
    registrar(err)
    return json({ error: 'Revisa VAPID_SUBJECT, VAPID_PUBLIC_KEY y VAPID_PRIVATE_KEY: alguna está mal escrita.' }, 500)
  }
  waitUntil(
    avisarPendiente(id, {
      env,
      enviar: (s, c, o) => sendNotification(s, c, o),
      hoy: hoyMexico(),
      registrar: (m) => registrar(new Error(m)),
    }).catch(registrar),
  )
  return json({ ok: true }, 202)
}
