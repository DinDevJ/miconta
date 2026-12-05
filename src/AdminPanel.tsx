import { useEffect, useState, type FormEvent } from 'react'
import { UserPlus, Mail, ChevronDown } from 'lucide-react'
import { manageUsers, sendAccessLink, type Member } from './api'
import { message } from './model'

export default function AdminPanel({ close }: { close: () => void }) {
  const [users, setUsers] = useState<Member[]>([]),
    [more, setMore] = useState(false)
  const [busy, setBusy] = useState(false),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(''),
    [notice, setNotice] = useState('')
  const [refresh, setRefresh] = useState(0),
    [retryEmail, setRetryEmail] = useState('')
  useEffect(() => {
    let active = true
    setLoading(true)
    manageUsers({ action: 'list' })
      .then((page) => {
        if (active) {
          setUsers(page.users)
          setMore(page.users.length < page.total)
        }
      })
      .catch((e) => {
        if (active) setError(message(e))
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [refresh])
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget
    const data = new FormData(form)
    setError('')
    setNotice('')
    setBusy(true)
    setRetryEmail('')
    try {
      const member = await manageUsers({
        action: 'create',
        name: String(data.get('name')).trim(),
        email: String(data.get('email')).trim(),
      })
      form.reset()
      setRefresh((n) => n + 1)
      try {
        await sendAccessLink(member.email)
        setNotice(
          'Cuenta creada. Enlace de activación solicitado para ' +
            member.email +
            '.',
        )
      } catch {
        setRetryEmail(member.email)
        setError(
          'La cuenta ya está creada. Falta enviar el enlace para elegir contraseña.',
        )
      }
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(false)
    }
  }
  async function retry() {
    setBusy(true)
    setError('')
    try {
      await sendAccessLink(retryEmail)
      setNotice('Enlace de activación solicitado.')
      setRetryEmail('')
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(false)
    }
  }
  async function next() {
    setBusy(true)
    setError('')
    try {
      const page = await manageUsers({
        action: 'list',
        cursor: users.at(-1)?.$id,
      })
      const combined = [...users, ...page.users]
      setUsers(combined)
      setMore(page.users.length > 0 && combined.length < page.total)
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="body admin-page">
      <div className="page-title">
        <h1>Administrar usuarios</h1>
        <button className="secondary" onClick={close}>
          Volver al libro
        </button>
      </div>
      <section className="panel">
        <h2>Nueva cuenta</h2>
        <form onSubmit={submit} className="account-form">
          <p className="hint">
            La persona recibirá un enlace para elegir su contraseña.
          </p>
          <label>
            Nombre
            <input name="name" autoComplete="off" required maxLength={128} />
          </label>
          <label>
            Correo de la nueva cuenta
            <input
              name="email"
              type="email"
              autoComplete="off"
              required
              maxLength={254}
            />
          </label>
          <button className="primary" disabled={busy}>
            <UserPlus size={17} />
            Crear cuenta y enviar enlace
          </button>
        </form>
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        {retryEmail && (
          <button className="secondary" disabled={busy} onClick={retry}>
            <Mail size={15} />
            Reintentar envío
          </button>
        )}
        {notice && (
          <p className="notice" role="status">
            {notice}
          </p>
        )}
      </section>
      <section className="panel">
        <h2>Usuarios de la plataforma</h2>
        {loading ? (
          <p className="hint">Cargando usuarios…</p>
        ) : (
          <ul className="member-list">
            {users.map((u) => (
              <li key={u.$id}>
                <b>{u.name || 'Sin nombre'}</b>
                <span>{u.email}</span>
              </li>
            ))}
          </ul>
        )}
        {more && (
          <button
            className="secondary"
            disabled={busy || loading}
            onClick={next}
          >
            Ver más <ChevronDown size={15} />
          </button>
        )}
      </section>
    </div>
  )
}
