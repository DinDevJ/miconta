// Web Push del servidor: el aviso de una cajita de Nu que queda pendiente y el
// rendimiento estimado de ayer. Lee como el dueño, clasifica igual que la app
// (movimientos.ts, pendientesCajita, rendimientoDelDia) y manda la
// notificación a cada suscripción guardada en prefs. Una suscripción caducada
// (404/410) se borra; otro error solo se registra.
import {
  contenidoPush,
  contenidoRendimiento,
  leerPush,
  prefsConPush,
  PUSH_TTL,
  sinSuscripciones,
  TTL_RENDIMIENTO,
  type ContenidoPush,
  type Suscripcion,
} from '../src/push.ts'
import { movimientosDe } from '../src/movimientos.ts'
import { pendientesCajita } from '../src/cajitas.ts'
import { diaAnterior, rendimientoDelDia } from '../src/rendimiento.ts'
import { readSettings } from '../src/settings.ts'
import { guardarPrefs, leerAvisos, leerFilaAviso, leerPrefs, type EntornoAppwrite, type FetchImpl } from './appwrite.ts'
import { mensajeSeguro } from './telegram.ts'

export type OpcionesPush = { TTL: number; urgency: 'high' | 'normal' }
export type EnviarPush = (s: Suscripcion, cuerpo: string, opciones: OpcionesPush) => Promise<unknown>

export type ResultadoPush = {
  enviados: number
  borradas: number
  motivo?: 'no existe' | 'no es pendiente' | 'sin suscripciones' | 'desactivado' | 'sin rendimiento'
}

type Deps = { env: EntornoAppwrite; enviar: EnviarPush; hoy: string; fetchImpl?: FetchImpl; registrar?: (m: string) => void }

const caducada = (e: unknown): boolean => {
  const status = e && typeof e === 'object' ? (e as { statusCode?: unknown }).statusCode : undefined
  return status === 404 || status === 410
}

// Manda `contenido` a todas las suscripciones y borra de prefs las caducadas.
async function enviarATodas(
  suscripciones: Suscripcion[],
  contenido: ContenidoPush,
  opciones: OpcionesPush,
  deps: Deps,
): Promise<ResultadoPush> {
  const { env, enviar, fetchImpl = fetch, registrar } = deps
  const cuerpo = JSON.stringify(contenido)
  const resultados = await Promise.allSettled(suscripciones.map((s) => enviar(s, cuerpo, opciones)))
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

export async function avisarPendiente(id: string, deps: Deps): Promise<ResultadoPush> {
  const { env, hoy, fetchImpl = fetch } = deps
  const aviso = await leerFilaAviso(env, id, fetchImpl)
  if (!aviso) return { enviados: 0, borradas: 0, motivo: 'no existe' }

  const prefs = await leerPrefs(env, fetchImpl)
  const settings = readSettings(prefs)
  const movs = movimientosDe([aviso], settings.reglas, [])
  const pendientes = pendientesCajita(movs, settings.finanzas, hoy).filter((m) => m.id === id)
  if (pendientes.length !== 1) return { enviados: 0, borradas: 0, motivo: 'no es pendiente' }

  const { suscripciones } = leerPush(prefs)
  if (suscripciones.length === 0) return { enviados: 0, borradas: 0, motivo: 'sin suscripciones' }
  return enviarATodas(suscripciones, contenidoPush(id), { TTL: PUSH_TTL, urgency: 'high' }, deps)
}

// Lo que generaron ayer (el día anterior a `hoy`, en México) los apartados y
// cuentas con rendimiento. Es un estimado: Nu y Mercado Pago no avisan del
// rendimiento. Solo lee los avisos si está activado y hay a quién mandarlo.
export async function avisarRendimiento(deps: Deps): Promise<ResultadoPush> {
  const { env, hoy, fetchImpl = fetch } = deps
  const prefs = await leerPrefs(env, fetchImpl)
  const push = leerPush(prefs)
  if (!push.rendimiento) return { enviados: 0, borradas: 0, motivo: 'desactivado' }
  if (push.suscripciones.length === 0) return { enviados: 0, borradas: 0, motivo: 'sin suscripciones' }

  const ayer = diaAnterior(hoy)
  const settings = readSettings(prefs)
  const mes = ayer.slice(0, 7)
  // El mes de ayer y el anterior: el último día del mes previo da el mes previo.
  const avisos = await leerAvisos(env, diaAnterior(`${mes}-01`).slice(0, 7), mes, fetchImpl)
  const movs = movimientosDe(avisos, settings.reglas, [])
  const contenido = contenidoRendimiento(rendimientoDelDia(settings.finanzas, movs, ayer))
  if (!contenido) return { enviados: 0, borradas: 0, motivo: 'sin rendimiento' }
  return enviarATodas(push.suscripciones, contenido, { TTL: TTL_RENDIMIENTO, urgency: 'normal' }, deps)
}
