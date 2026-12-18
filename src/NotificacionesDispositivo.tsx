import { useEffect, useState } from 'react'
import { Bell, BellOff } from 'lucide-react'
import { leerClavePush, loadSuscripciones, savePush, sessionMissing } from './api'
import { fullDate } from './inicio'
import { message } from './model'
import {
  claveAplicacion,
  conSuscripcion,
  estadoPush,
  mensajeEstado,
  nombreDispositivo,
  sinSuscripciones,
  type Suscripcion,
} from './push'

// iPhone only has PushManager once miconta is on the home screen.
const soporte =
  typeof window !== 'undefined' &&
  'serviceWorker' in navigator &&
  'PushManager' in window &&
  'Notification' in window

async function suscripcionLocal(): Promise<PushSubscription | null> {
  const registro = await navigator.serviceWorker.getRegistration()
  return registro ? registro.pushManager.getSubscription() : null
}

// Turns the pending-cajita notifications on or off for this browser. The
// public key is read only when «Activar» is pressed, never on render.
export function NotificacionesDispositivo() {
  const [local, setLocal] = useState<PushSubscription | null>(null),
    [guardadas, setGuardadas] = useState<Suscripcion[]>([]),
    [permiso, setPermiso] = useState<NotificationPermission | 'n/a'>(soporte ? Notification.permission : 'n/a'),
    [cargado, setCargado] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  useEffect(() => {
    let active = true
    Promise.all([soporte ? suscripcionLocal() : null, loadSuscripciones()])
      .then(([s, l]) => {
        if (!active) return
        setLocal(s)
        setGuardadas(l)
        setCargado(true)
      })
      // Without a session the app goes back to the login screen on its own.
      .catch((e) => {
        if (active && !sessionMissing(e)) setError(message(e))
      })
    return () => {
      active = false
    }
  }, [])
  const estado = estadoPush({ soporte, permiso, endpointLocal: local?.endpoint ?? null, guardadas })

  async function activar() {
    setBusy(true)
    setError('')
    try {
      const respuesta = await Notification.requestPermission()
      setPermiso(respuesta)
      // «denied» already shows its reason as the state.
      if (respuesta === 'default') throw new Error('No se activaron: no diste permiso para las notificaciones.')
      if (respuesta !== 'granted') return
      const clave = await leerClavePush()
      let applicationServerKey: Uint8Array<ArrayBuffer>
      try {
        applicationServerKey = claveAplicacion(clave)
      } catch {
        throw new Error('La llave de las notificaciones del servidor no es válida.')
      }
      if (!(await navigator.serviceWorker.getRegistration()))
        throw new Error('No encontré el service worker de miconta. Recarga la página y vuelve a intentar.')
      const registro = await navigator.serviceWorker.ready
      let s: PushSubscription
      try {
        s = await registro.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey })
      } catch {
        throw new Error(
          'El navegador no pudo activar las notificaciones. Si ya estaban activadas con otra llave, pulsa «Desactivar» y vuelve a intentar.',
        )
      }
      const keys = s.toJSON().keys
      if (!keys?.p256dh || !keys.auth) throw new Error('El navegador no entregó las llaves de la suscripción.')
      setLocal(s)
      setGuardadas(
        await savePush((l) =>
          conSuscripcion(l, {
            endpoint: s.endpoint,
            keys: { p256dh: keys.p256dh, auth: keys.auth },
            creada: new Date().toISOString(),
            nombre: nombreDispositivo(navigator.userAgent),
          }),
        ),
      )
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(false)
    }
  }

  async function desactivar() {
    if (!local) return
    setBusy(true)
    setError('')
    try {
      setGuardadas(await savePush((l) => sinSuscripciones(l, [local.endpoint])))
      await local.unsubscribe()
      setLocal(null)
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="panel">
      <h2>Notificaciones en este dispositivo</h2>
      <p className="help">
        Te avisa cuando metes o sacas dinero de una cajita de Nu, para que registres cuánto. La
        notificación no muestra montos. En iPhone, primero agrega miconta a la pantalla de inicio.
      </p>
      {cargado ? (
        <p role="status">{mensajeEstado(estado)}</p>
      ) : (
        !error && <p className="hint">Revisando este dispositivo…</p>
      )}
      {soporte && (
        <div className="platform-actions">
          <button className="primary" disabled={busy || !cargado || estado === 'activas'} onClick={activar}>
            <Bell size={15} />
            Activar
          </button>
          <button className="secondary" disabled={busy || !local} onClick={desactivar}>
            <BellOff size={15} />
            Desactivar
          </button>
        </div>
      )}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {guardadas.length > 0 && (
        <>
          <h3>Dispositivos con notificaciones</h3>
          <ul className="hint">
            {guardadas.map((s) => (
              <li key={s.endpoint}>
                {s.nombre}
                {s.endpoint === local?.endpoint ? ' (este)' : ''}: desde el {fullDate(s.creada.slice(0, 10))}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  )
}
