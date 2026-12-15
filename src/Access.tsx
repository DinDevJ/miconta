import { useState, type FormEvent } from 'react'
import { account, sendAccessLink } from './api'
import { message } from './model'

export type Recovery = { userId: string; secret: string }
export function readRecovery(): Recovery | null {
  const params = new URLSearchParams(location.search)
  const userId = params.get('userId'),
    secret = params.get('secret')
  if (!userId || !secret) return null
  return { userId, secret }
}
export function Access({
  token,
  back,
}: {
  token: Recovery | null
  back: () => void
}) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [done, setDone] = useState(false)
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    setError('')
    setBusy(true)
    try {
      if (token)
        await account.updateRecovery({
          ...token,
          password: String(f.get('password')),
        })
      else await sendAccessLink(String(f.get('email')).trim())
      setDone(true)
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div>
      <h2>{token ? 'Elige tu contraseña' : 'Activa o recupera tu acceso'}</h2>
      {done ? (
        <p role="status">
          {token
            ? 'Contraseña guardada. Ya puedes iniciar sesión.'
            : 'Si la cuenta existe, recibirás un enlace en tu correo.'}
        </p>
      ) : (
        <form onSubmit={submit} className="account-form">
          <p>
            {token
              ? 'Usa al menos 8 caracteres.'
              : 'Escribe el correo que registró el administrador.'}
          </p>
          {token ? (
            <label>
              Nueva contraseña
              <input
                type="password"
                autoComplete="new-password"
                name="password"
                minLength={8}
                maxLength={256}
                required
              />
              <small className="help">
                Mínimo 8 caracteres. Guárdala en un lugar seguro.
              </small>
            </label>
          ) : (
            <label>
              Correo electrónico
              <input name="email" autoComplete="email" type="email" required />
              <small className="help">
                Te enviaremos ahí un enlace para entrar.
              </small>
            </label>
          )}
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
          <button className="primary" disabled={busy}>
            {token ? 'Guardar contraseña' : 'Enviar enlace'}
          </button>
        </form>
      )}
      <button className="text-btn back-login" onClick={back} disabled={busy}>
        Volver al inicio de sesión
      </button>
    </div>
  )
}
