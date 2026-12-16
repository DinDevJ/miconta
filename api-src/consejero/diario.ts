import Anthropic from '@anthropic-ai/sdk'
import { waitUntil } from '@vercel/functions'
import { cargarDatos, type EntornoAppwrite } from '../../server/appwrite.ts'
import { correrDiario, ventanaAvisos } from '../../server/alertas.ts'
import { informeMensual } from '../../server/consejero.ts'
import { enviarTelegram, faltante, hoyMexico, mensajeSeguro, secretoIgual } from '../../server/telegram.ts'

const VARIABLES = [
  'CRON_SECRET',
  'TELEGRAM_BOT_TOKEN',
  'TELEGRAM_CHAT_ID',
  'ANTHROPIC_API_KEY',
  'APPWRITE_ENDPOINT',
  'APPWRITE_PROJECT_ID',
  'APPWRITE_API_KEY',
  'MICONTA_USER_ID',
]

const json = (cuerpo: unknown, status: number) =>
  new Response(JSON.stringify(cuerpo), { status, headers: { 'Content-Type': 'application/json' } })

export async function GET(req: Request): Promise<Response> {
  const falta = faltante(process.env, VARIABLES)
  if (falta) return json({ error: `Falta configurar ${falta}.` }, 500)
  const e = process.env as Record<string, string>
  const auth = req.headers.get('authorization') ?? ''
  if (!secretoIgual(auth, `Bearer ${e.CRON_SECRET}`)) return json({ error: 'No autorizado.' }, 401)
  const env: EntornoAppwrite = {
    endpoint: e.APPWRITE_ENDPOINT,
    project: e.APPWRITE_PROJECT_ID,
    key: e.APPWRITE_API_KEY,
    userId: e.MICONTA_USER_ID,
  }
  const cliente = new Anthropic({ apiKey: e.ANTHROPIC_API_KEY })
  const secretos = VARIABLES.map((v) => e[v])
  const registrar = (err: unknown) => console.error('Diario:', mensajeSeguro(err, secretos))
  waitUntil(
    correrDiario(hoyMexico(), {
      cargarDatos: (hoy) => {
        const { desde, hasta } = ventanaAvisos(hoy)
        return cargarDatos(env, desde, hasta, hoy)
      },
      informe: (datos, mes) => informeMensual(datos, mes, cliente),
      enviar: (texto) => enviarTelegram(e.TELEGRAM_BOT_TOKEN, e.TELEGRAM_CHAT_ID, texto),
      registrarError: registrar,
    }).catch(registrar),
  )
  return json({ ok: true }, 200)
}
