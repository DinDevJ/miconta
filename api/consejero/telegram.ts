import Anthropic from '@anthropic-ai/sdk'
import { waitUntil } from '@vercel/functions'
import { cargarDatos, guardarPrefs, leerPrefs, type EntornoAppwrite } from '../../server/appwrite.ts'
import { ventanaAvisos } from '../../server/alertas.ts'
import { responder, type Turno } from '../../server/consejero.ts'
import { enviarTelegram, faltante, hoyMexico, manejarUpdate, recortarHistorial, secretoIgual, type Update } from '../../server/telegram.ts'

const VARIABLES = [
  'TELEGRAM_BOT_TOKEN',
  'TELEGRAM_CHAT_ID',
  'TELEGRAM_WEBHOOK_SECRET',
  'ANTHROPIC_API_KEY',
  'APPWRITE_ENDPOINT',
  'APPWRITE_PROJECT_ID',
  'APPWRITE_API_KEY',
  'MICONTA_USER_ID',
]

const json = (cuerpo: unknown, status: number) =>
  new Response(JSON.stringify(cuerpo), { status, headers: { 'Content-Type': 'application/json' } })

const historialDe = (prefs: Record<string, unknown>): Turno[] => {
  const c = prefs.consejero as { historial?: unknown } | undefined
  return Array.isArray(c?.historial)
    ? c.historial.filter(
        (t): t is Turno =>
          !!t && (t.rol === 'usuario' || t.rol === 'consejero') && typeof t.texto === 'string',
      )
    : []
}

export async function POST(req: Request): Promise<Response> {
  const falta = faltante(process.env, VARIABLES)
  if (falta) return json({ error: `Falta configurar ${falta}.` }, 500)
  const e = process.env as Record<string, string>
  if (!secretoIgual(req.headers.get('x-telegram-bot-api-secret-token'), e.TELEGRAM_WEBHOOK_SECRET))
    return json({ error: 'No autorizado.' }, 401)
  let update: Update
  try {
    update = (await req.json()) as Update
  } catch {
    return json({ error: 'Cuerpo inválido.' }, 400)
  }
  const env: EntornoAppwrite = {
    endpoint: e.APPWRITE_ENDPOINT,
    project: e.APPWRITE_PROJECT_ID,
    key: e.APPWRITE_API_KEY,
    userId: e.MICONTA_USER_ID,
  }
  const cliente = new Anthropic({ apiKey: e.ANTHROPIC_API_KEY })
  waitUntil(
    manejarUpdate(update, { chatId: e.TELEGRAM_CHAT_ID }, {
      hoy: hoyMexico(),
      cargarDatos: (hoy) => {
        const { desde, hasta } = ventanaAvisos(hoy)
        return cargarDatos(env, desde, hasta, hoy)
      },
      responder: (pregunta, historial, datos) => responder(pregunta, historial, datos, cliente),
      leerHistorial: async () => historialDe(await leerPrefs(env)),
      guardarHistorial: (h) =>
        guardarPrefs(env, (p) => ({
          ...p,
          consejero: { ...((p.consejero as object) ?? {}), historial: recortarHistorial(h) },
        })),
      enviar: (texto) => enviarTelegram(e.TELEGRAM_BOT_TOKEN, e.TELEGRAM_CHAT_ID, texto),
      registrarError: (err) => console.error('Telegram:', err instanceof Error ? err.message : 'error desconocido'),
    }).catch((err) => console.error('Telegram:', err instanceof Error ? err.message : 'error desconocido')),
  )
  return json({ ok: true }, 200)
}
