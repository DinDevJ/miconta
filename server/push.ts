// Web Push para un aviso de cajita de Nu que queda pendiente. Lee la fila como
// el dueño, la clasifica igual que la app (movimientos.ts + pendientesCajita) y
// manda la notificación sin montos a cada suscripción guardada en prefs. Una
// suscripción caducada (404/410) se borra; otro error solo se registra.
import { contenidoPush, prefsConPush, PUSH_TTL, readSuscripciones, sinSuscripciones, type Suscripcion } from '../src/push.ts'
import { movimientosDe } from '../src/movimientos.ts'
import { pendientesCajita } from '../src/cajitas.ts'
import { readSettings } from '../src/settings.ts'
import { guardarPrefs, leerFilaAviso, leerPrefs, type EntornoAppwrite, type FetchImpl } from './appwrite.ts'
import { mensajeSeguro } from './telegram.ts'

export type EnviarPush = (s: Suscripcion, cuerpo: string, opciones: { TTL: number; urgency: 'high' }) => Promise<unknown>

export type ResultadoPush = {
  enviados: number
  borradas: number
  motivo?: 'no existe' | 'no es pendiente' | 'sin suscripciones'
}

const caducada = (e: unknown): boolean => {
  const status = e && typeof e === 'object' ? (e as { statusCode?: unknown }).statusCode : undefined
  return status === 404 || status === 410
}

export async function avisarPendiente(
  id: string,
  deps: { env: EntornoAppwrite; enviar: EnviarPush; hoy: string; fetchImpl?: FetchImpl; registrar?: (m: string) => void },
): Promise<ResultadoPush> {
  const { env, enviar, hoy, fetchImpl = fetch, registrar } = deps
  const aviso = await leerFilaAviso(env, id, fetchImpl)
  if (!aviso) return { enviados: 0, borradas: 0, motivo: 'no existe' }

  const prefs = await leerPrefs(env, fetchImpl)
  const settings = readSettings(prefs)
  const movs = movimientosDe([aviso], settings.reglas, [])
  const pendientes = pendientesCajita(movs, settings.finanzas, hoy).filter((m) => m.id === id)
  if (pendientes.length !== 1) return { enviados: 0, borradas: 0, motivo: 'no es pendiente' }

  const push = prefs.push && typeof prefs.push === 'object' ? (prefs.push as { suscripciones?: unknown }) : {}
  const suscripciones = readSuscripciones(push.suscripciones)
  if (suscripciones.length === 0) return { enviados: 0, borradas: 0, motivo: 'sin suscripciones' }

  const cuerpo = JSON.stringify(contenidoPush(id))
  const resultados = await Promise.allSettled(
    suscripciones.map((s) => enviar(s, cuerpo, { TTL: PUSH_TTL, urgency: 'high' })),
  )
  const caducados: string[] = []
  let enviados = 0
  resultados.forEach((r, i) => {
    if (r.status === 'fulfilled') enviados++
    else if (caducada(r.reason)) caducados.push(suscripciones[i].endpoint)
    else registrar?.(mensajeSeguro(r.reason))
  })
  if (caducados.length > 0)
    await guardarPrefs(env, (p) => prefsConPush(p, (l) => sinSuscripciones(l, caducados)), fetchImpl)
  return { enviados, borradas: caducados.length }
}
