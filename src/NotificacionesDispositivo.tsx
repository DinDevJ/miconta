import { useEffect, useState } from 'react'
import { Bell, BellOff } from 'lucide-react'
import { leerClavePush, loadPush, savePush, sessionMissing } from './api'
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

// Turns the notifications on or off for this browser. The public key is read
// only when «Activar» is pressed, never on render. The daily yield checkbox is
// saved for the whole account (`prefs.push.rendimiento`).
export function NotificacionesDispositivo() {
  const [local, setLocal] = useState<PushSubscription | null>(null),
    [guardadas, setGuardadas] = useState<Suscripcion[]>([]),
    [rendimiento, setRendimiento] = useState(true),
    [permiso, setPermiso] = useState<NotificationPermission | 'n/a'>(soporte ? Notification.permission : 'n/a'),
    [cargado, setCargado] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  useEffect(() => {
    let active = true
    Promise.all([soporte ? suscripcionLocal() : null, loadPush()])
      .then(([s, p]) => {
        if (!active) return
        setLocal(s)
        setGuardadas(p.suscripciones)
        setRendimiento(p.rendimiento)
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
      const guardado = await savePush((l) =>
        conSuscripcion(l, {
          endpoint: s.endpoint,
          keys: { p256dh: keys.p256dh, auth: keys.auth },
          creada: new Date().toISOString(),
          nombre: nombreDispositivo(navigator.userAgent),
        }),
      )
      setGuardadas(guardado.suscripciones)
      setRendimiento(guardado.rendimiento)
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
      const guardado = await savePush((l) => sinSuscripciones(l, [local.endpoint]))
      setGuardadas(guardado.suscripciones)
      setRendimiento(guardado.rendimiento)
      await local.unsubscribe()
      setLocal(null)
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(false)
    }
  }

  async function cambiarRendimiento(activo: boolean) {
    setBusy(true)
    setError('')
    try {
      const guardado = await savePush((l) => l, activo)
      setGuardadas(guardado.suscripciones)
      setRendimiento(guardado.rendimiento)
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
        Te avisa cuando metes o sacas dinero de una cajita de Nu, para que registres cuánto (ese
        aviso no muestra montos). En iPhone, primero agrega miconta a la pantalla de inicio.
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
      {soporte && (
        <label className="check push-check">
          <input
            type="checkbox"
            checked={rendimiento}
            disabled={busy || !cargado}
            onChange={(e) => cambiarRendimiento(e.target.checked)}
          />
          Avisarme cada mañana cuánto rindieron mis apartados (estimado)
        </label>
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
