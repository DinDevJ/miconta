// Web Push: subscriptions stored in `prefs.push.suscripciones` and the content
// of the notification for a pending Nu cajita notice. Pure: no browser or Node
// imports, shared by the app and by server/push.ts.

export type Suscripcion = {
  endpoint: string
  keys: { p256dh: string; auth: string }
  // Full ISO 8601 date.
  creada: string
  // Up to 60 characters.
  nombre: string
}

export type ContenidoPush = { titulo: string; cuerpo: string; url: string; etiqueta: string }

// One day, in seconds.
export const PUSH_TTL = 86400

const MAX_SUSCRIPCIONES = 5
const OTRO = 'Otro dispositivo'

const texto = (v: unknown): v is string => typeof v === 'string' && v.length > 0
const instante = (creada: string) => Date.parse(creada)

function leerSuscripcion(v: unknown): Suscripcion | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null
  const o = v as Record<string, unknown>
  const keys = o.keys && typeof o.keys === 'object' ? (o.keys as Record<string, unknown>) : {}
  if (typeof o.endpoint !== 'string' || !o.endpoint.startsWith('https://')) return null
  if (!texto(keys.p256dh) || !texto(keys.auth)) return null
  // A date without time ("2026-12-01") is not the full ISO this field stores.
  if (typeof o.creada !== 'string' || !/^\d{4}-\d{2}-\d{2}T/.test(o.creada) || Number.isNaN(instante(o.creada))) return null
  const nombre = typeof o.nombre === 'string' ? o.nombre.trim().slice(0, 60).trim() : ''
  return { endpoint: o.endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth }, creada: o.creada, nombre: nombre || OTRO }
}

// Keeps at most 5, dropping the oldest `creada`; the order is kept.
function recortar(lista: Suscripcion[]): Suscripcion[] {
  if (lista.length <= MAX_SUSCRIPCIONES) return lista
  const fuera = new Set(
    [...lista].sort((a, b) => instante(a.creada) - instante(b.creada)).slice(0, lista.length - MAX_SUSCRIPCIONES),
  )
  return lista.filter((s) => !fuera.has(s))
}

// Tolerant: drops anything malformed, never throws. One per endpoint (the
// newest `creada` wins) and at most 5.
export function readSuscripciones(v: unknown): Suscripcion[] {
  if (!Array.isArray(v)) return []
  const lista: Suscripcion[] = []
  for (const item of v) {
    const s = leerSuscripcion(item)
    if (!s) continue
    const i = lista.findIndex((x) => x.endpoint === s.endpoint)
    if (i < 0) lista.push(s)
    else if (instante(s.creada) >= instante(lista[i].creada)) lista[i] = s
  }
  return recortar(lista)
}

// Replaces the subscription with the same endpoint or adds it.
export function conSuscripcion(lista: Suscripcion[], s: Suscripcion): Suscripcion[] {
  const i = lista.findIndex((x) => x.endpoint === s.endpoint)
  const nueva = i < 0 ? [...lista, s] : lista.map((x, j) => (j === i ? s : x))
  return recortar(nueva)
}

export function sinSuscripciones(lista: Suscripcion[], endpoints: string[]): Suscripcion[] {
  const fuera = new Set(endpoints)
  return lista.filter((s) => !fuera.has(s.endpoint))
}

// Prefs are replaced whole: apply the change to what is stored, keeping every
// other key of prefs and of prefs.push (like prefsConFinanzas).
export function prefsConPush(
  prefs: unknown,
  cambio: (l: Suscripcion[]) => Suscripcion[],
): Record<string, unknown> {
  const stored = prefs && typeof prefs === 'object' ? (prefs as Record<string, unknown>) : {}
  const push = stored.push && typeof stored.push === 'object' && !Array.isArray(stored.push)
    ? (stored.push as Record<string, unknown>)
    : {}
  return { ...stored, push: { ...push, suscripciones: cambio(readSuscripciones(push.suscripciones)) } }
}

// iPhone and iPad go before Mac (their user agent says "like Mac OS X") and
// Android before Linux.
const SISTEMAS: [RegExp, string][] = [
  [/Android/, 'Android'],
  [/iPhone/, 'iPhone'],
  [/iPad/, 'iPad'],
  [/Windows/, 'Windows'],
  [/Macintosh|Mac OS X/, 'Mac'],
  [/Linux|X11/, 'Linux'],
]

// Samsung Internet, Edge and Opera also say "Chrome"; every browser on iOS
// and Chrome also say "Safari".
const NAVEGADORES: [RegExp, string | null][] = [
  [/SamsungBrowser\//, 'Samsung Internet'],
  [/Edg(A|iOS)?\//, 'Edge'],
  [/OPR\/|Opera/, null],
  [/Firefox\/|FxiOS\//, 'Firefox'],
  [/Chrome\/|CriOS\//, 'Chrome'],
  [/Safari\//, 'Safari'],
]

export function nombreDispositivo(userAgent: string): string {
  const sistema = SISTEMAS.find(([re]) => re.test(userAgent))?.[1] ?? OTRO
  const navegador = NAVEGADORES.find(([re]) => re.test(userAgent))?.[1]
  return navegador ? `${sistema} · ${navegador}` : sistema
}

// No amounts or personal data: the notification only says there is something
// to register. The tag lets Android merge duplicates of the same notice.
export function contenidoPush(id: string): ContenidoPush {
  return {
    titulo: 'Movimiento en una cajita de Nu',
    cuerpo: '¿Cuánto y en cuál? Toca para registrarlo.',
    url: `/?pendiente=${id}`,
    etiqueta: `cajita-${id}`,
  }
}

// The public VAPID key (base64url) as `pushManager.subscribe` wants it.
export function claveAplicacion(base64url: string): Uint8Array<ArrayBuffer> {
  const base64 = base64url.replace(/=+$/, '').replace(/-/g, '+').replace(/_/g, '/')
  const binario = atob(base64 + '='.repeat((4 - (base64.length % 4)) % 4))
  const bytes = new Uint8Array(binario.length)
  for (let i = 0; i < binario.length; i++) bytes[i] = binario.charCodeAt(i)
  return bytes
}

export type EstadoPush = 'sinSoporte' | 'bloqueadas' | 'activas' | 'inactivas'

// "Activas" only when this browser's endpoint is in the stored list: a 410 or
// another session may have removed it while the browser is still subscribed.
export function estadoPush(e: {
  soporte: boolean
  permiso: NotificationPermission | 'n/a'
  endpointLocal: string | null
  guardadas: Suscripcion[]
}): EstadoPush {
  if (!e.soporte) return 'sinSoporte'
  if (e.permiso === 'denied') return 'bloqueadas'
  const local = e.endpointLocal
  return local && e.guardadas.some((s) => s.endpoint === local) ? 'activas' : 'inactivas'
}

const MENSAJES: Record<EstadoPush, string> = {
  sinSoporte: 'Este navegador no puede recibir notificaciones.',
  bloqueadas:
    'Bloqueaste las notificaciones de miconta en este navegador. Permítelas en los permisos del sitio y vuelve a intentar.',
  activas: 'Activadas en este dispositivo.',
  inactivas: 'Desactivadas en este dispositivo.',
}

export function mensajeEstado(e: EstadoPush): string {
  return MENSAJES[e]
}
