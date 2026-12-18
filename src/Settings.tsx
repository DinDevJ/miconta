import { useEffect, useState, type ReactNode } from 'react'
import { ArrowDown, ArrowUp, Copy, Info, KeyRound, Pencil, Plus, Trash2, X } from 'lucide-react'
import { listMovimientos, saveSettings, sessionMissing } from './api'
import { fullDate } from './inicio'
import { lineasUltimoAviso, type Aviso } from './movimientos'
import { GUIA_PUESTA_EN_MARCHA, PASOS_TELEGRAM, partesPaso } from './pasosTelegram'
import { NotificacionesDispositivo } from './NotificacionesDispositivo'
import { TemaSelector } from './Tema'
import {
  message,
  money,
  units,
  taxAmount,
  today,
  type Direction,
  type Entry,
} from './model'
import {
  createToken,
  defaultPlatforms,
  ingresoError,
  lineasError,
  normalizeRFC,
  platformError,
  readDate,
  rfcError,
  tiposIngreso,
  type IngresoAdicional,
  type Regimen,
  type Settings,
} from './settings'

const API_URL = 'https://miconta.danaus.dev/api/v1/facturas'
const AVISOS_URL = 'https://miconta.danaus.dev/api/v1/movimientos'
const MCP_URL = 'https://miconta.danaus.dev/api/mcp'

const previousMonth = (m: string) => {
  const d = new Date(m + '-15T12:00:00')
  d.setMonth(d.getMonth() - 1)
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0')
}

// The latest notice per bank in the current and the previous month.
function UltimosAvisos() {
  const [lineas, setLineas] = useState<string[] | null>(null),
    [error, setError] = useState('')
  useEffect(() => {
    let active = true
    const mes = today().slice(0, 7)
    Promise.all([listMovimientos(mes), listMovimientos(previousMonth(mes))])
      .then(([a, b]) => {
        const todos: Aviso[] = [...a, ...b]
        if (active) setLineas(lineasUltimoAviso(todos, fullDate))
      })
      // Without a session the app goes back to the login screen on its own.
      .catch((e) => {
        if (active && !sessionMissing(e)) setError(message(e))
      })
    return () => {
      active = false
    }
  }, [])
  if (error)
    return (
      <p className="error" role="alert">
        No pude leer los avisos recibidos. {error}
      </p>
    )
  if (!lineas) return <p className="hint">Buscando avisos…</p>
  if (lineas.length === 0) return <p className="hint">Aún no llegan avisos del celular.</p>
  return (
    <ul className="hint mov-ultimos">
      {lineas.map((l) => (
        <li key={l}>{l}</li>
      ))}
    </ul>
  )
}

// A token that is shown once and then only as "active since": the same
// pattern as the Muse token, for the phone notices and the Claude connector.
function TokenSection({
  title,
  help,
  field,
  userId,
  settings,
  saved,
  url,
  revokeText,
  children,
}: {
  title: string
  help: string
  field: 'notifToken' | 'mcpToken'
  userId: string
  settings: Settings
  saved: (s: Settings) => void
  url: string
  revokeText: string
  children: ReactNode
}) {
  const [shown, setShown] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [copied, setCopied] = useState('')
  const current = settings[field]
  async function generate() {
    if (current && !confirm('Al generar uno nuevo, el token anterior dejará de funcionar. ¿Continuar?'))
      return
    setBusy(true)
    setError('')
    setCopied('')
    try {
      const { token, hash } = await createToken(userId)
      saved(await saveSettings({ [field]: { hash, creado: today() } }))
      setShown(token)
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(false)
    }
  }
  async function revoke() {
    if (!confirm(revokeText)) return
    setBusy(true)
    setError('')
    try {
      saved(await saveSettings({ [field]: null }))
      setShown('')
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(false)
    }
  }
  async function copy(key: string, text: string) {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(key)
    } catch {
      setError('No se pudo copiar; selecciónalo y cópialo a mano.')
    }
  }
  return (
    <section className="panel">
      <h2>{title}</h2>
      <p className="help">{help}</p>
      {current ? (
        <>
          <p>Token activo desde {current.creado}</p>
          <div className="platform-actions">
            <button className="secondary" disabled={busy} onClick={revoke}>
              Revocar
            </button>
            <button className="secondary" disabled={busy} onClick={generate}>
              <KeyRound size={15} />
              Generar uno nuevo
            </button>
          </div>
        </>
      ) : (
        <button className="primary" disabled={busy} onClick={generate}>
          <KeyRound size={15} />
          Generar token
        </button>
      )}
      {shown && (
        <div className="token-box">
          <p className="notice" role="status">
            Guárdalo ahora; no se volverá a mostrar
          </p>
          <code>{shown}</code>
          <button className="secondary" onClick={() => copy('token', shown)}>
            <Copy size={15} />
            {copied === 'token' ? 'Copiado' : 'Copiar'}
          </button>
        </div>
      )}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      <div className="token-box">
        <h3>Datos de conexión</h3>
        <code>{url}</code>
        <button className="secondary" onClick={() => copy('url', url)}>
          <Copy size={15} />
          {copied === 'url' ? 'Copiado' : 'Copiar URL'}
        </button>
      </div>
      {children}
    </section>
  )
}

// An ordered list of names edited in place and saved as a whole (platforms,
// business lines).
function NameList({
  title,
  heading = true,
  placeholder,
  initial,
  check,
  store,
  done,
  defaults,
}: {
  title: string
  // Platforms show their column title; a list alone under its section does not.
  heading?: boolean
  placeholder: string
  initial: string[]
  check: (list: string[]) => string | null
  store: (list: string[]) => Promise<string[]>
  done: string
  defaults?: string[]
}) {
  const [list, setList] = useState<string[]>(initial),
    [draft, setDraft] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState('')
  function edit(next: string[]) {
    setList(next)
    setNotice('')
    setError('')
  }
  function move(i: number, d: number) {
    const next = [...list]
    ;[next[i], next[i + d]] = [next[i + d], next[i]]
    edit(next)
  }
  function add() {
    const name = draft.trim()
    if (!name) return
    edit([...list, name])
    setDraft('')
  }
  async function save() {
    // Text typed in the add box but not added yet is added now, so Guardar
    // never silently drops it.
    const pending = draft.trim()
    const next = pending ? [...list, pending] : list
    if (pending) {
      setList(next)
      setDraft('')
    }
    const clean = next.map((p) => p.trim())
    const problem = check(clean)
    if (problem) return setError(problem)
    setBusy(true)
    setError('')
    try {
      setList(await store(clean))
      setNotice(done)
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="platform-list">
      {heading && <h3>{title}</h3>}
      <ul>
        {list.map((p, i) => (
          <li key={i}>
            <input
              aria-label={`${title} ${i + 1}`}
              value={p}
              maxLength={60}
              onChange={(e) => edit(list.map((v, j) => (j === i ? e.target.value : v)))}
            />
            <button
              className="icon"
              aria-label="Subir"
              title="Subir"
              disabled={i === 0}
              onClick={() => move(i, -1)}
            >
              <ArrowUp size={15} />
            </button>
            <button
              className="icon"
              aria-label="Bajar"
              title="Bajar"
              disabled={i === list.length - 1}
              onClick={() => move(i, 1)}
            >
              <ArrowDown size={15} />
            </button>
            <button
              className="icon"
              aria-label="Quitar"
              title="Quitar"
              onClick={() => edit(list.filter((_, j) => j !== i))}
            >
              <X size={15} />
            </button>
          </li>
        ))}
      </ul>
      <div className="platform-add">
        <input
          aria-label={`Agregar a ${title}`}
          placeholder={placeholder}
          value={draft}
          maxLength={60}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              add()
            }
          }}
        />
        <button className="secondary" onClick={add}>
          <Plus size={15} />
          Agregar
        </button>
      </div>
      <div className="platform-actions">
        <button className="primary" disabled={busy} onClick={save}>
          Guardar
        </button>
        {defaults && (
          <button
            className="secondary"
            disabled={busy}
            onClick={() => edit([...defaults])}
          >
            Restablecer
          </button>
        )}
      </div>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {notice && (
        <p className="notice" role="status">
          {notice}
        </p>
      )}
    </div>
  )
}

function PlatformList({
  title,
  direction,
  settings,
  saved,
}: {
  title: string
  direction: Direction
  settings: Settings
  saved: (s: Settings) => void
}) {
  return (
    <NameList
      title={title}
      placeholder="Nueva plataforma"
      initial={settings.plataformas[direction]}
      check={platformError}
      store={async (clean) => {
        const next = await saveSettings({
          plataformas: { ...settings.plataformas, [direction]: clean },
        })
        saved(next)
        return next.plataformas[direction]
      }}
      done="Plataformas guardadas."
      defaults={defaultPlatforms[direction]}
    />
  )
}

type IngresoDraft = Omit<IngresoAdicional, 'id'>
const emptyIngreso = (): IngresoDraft => ({
  anio: today().slice(0, 4),
  tipo: 'Intereses',
  emisor: '',
  rfc: '',
  monto: '',
  isrRetenido: '',
})

// Interest and salary certificates for the annual return. They are kept in
// the account preferences and saved as a whole list.
function IngresosAdicionales({
  settings,
  saved,
}: {
  settings: Settings
  saved: (s: Settings) => void
}) {
  const [draft, setDraft] = useState<IngresoDraft>(emptyIngreso),
    [editing, setEditing] = useState<string | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState('')
  const list = [...settings.ingresosAdicionales].sort(
    (a, b) => b.anio.localeCompare(a.anio) || a.emisor.localeCompare(b.emisor),
  )
  function change(key: keyof IngresoDraft, value: string) {
    setDraft((old) => ({ ...old, [key]: value }))
    setNotice('')
  }
  function reset() {
    setDraft(emptyIngreso())
    setEditing(null)
  }
  async function store(next: IngresoAdicional[], done: string) {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      saved(await saveSettings({ ingresosAdicionales: next }))
      reset()
      setNotice(done)
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(false)
    }
  }
  function submit() {
    const clean = {
      ...draft,
      emisor: draft.emisor.trim(),
      rfc: normalizeRFC(draft.rfc),
      monto: draft.monto.trim(),
      isrRetenido: draft.isrRetenido.trim(),
    }
    const problem = ingresoError(clean)
    if (problem) return setError(problem)
    const current = settings.ingresosAdicionales
    void (editing
      ? store(
          current.map((i) => (i.id === editing ? { ...clean, id: editing } : i)),
          'Ingreso actualizado.',
        )
      : store([...current, { ...clean, id: crypto.randomUUID() }], 'Ingreso agregado.'))
  }
  function remove(i: IngresoAdicional) {
    if (!confirm(`¿Borrar el ingreso de ${i.emisor} (${i.anio})?`)) return
    void store(
      settings.ingresosAdicionales.filter((x) => x.id !== i.id),
      'Ingreso borrado.',
    )
  }
  return (
    <section className="panel">
      <h2>Ingresos adicionales del año</h2>
      <p className="hint">
        Constancias de intereses (bancos, Nu, CETES) o de sueldos y salarios.
        Copia los datos de la constancia que te da el banco o el patrón. Se
        muestran en la anual como información aparte; no entran en la base de
        RESICO.
      </p>
      {list.length > 0 && (
        <ul className="member-list">
          {list.map((i) => (
            <li key={i.id}>
              <b>
                {i.anio} · {i.tipo} · {i.emisor}
              </b>
              <span>
                {i.rfc && `${i.rfc} · `}Monto {money(units(i.monto), 'MXN')} · ISR
                retenido{' '}
                {i.isrRetenido ? money(units(i.isrRetenido), 'MXN') : 'sin capturar'}
              </span>
              <div className="platform-actions">
                <button
                  className="secondary"
                  disabled={busy}
                  onClick={() => {
                    setEditing(i.id)
                    setDraft({
                      anio: i.anio,
                      tipo: i.tipo,
                      emisor: i.emisor,
                      rfc: i.rfc,
                      monto: i.monto,
                      isrRetenido: i.isrRetenido,
                    })
                    setError('')
                    setNotice('')
                  }}
                >
                  <Pencil size={15} />
                  Editar
                </button>
                <button className="secondary" disabled={busy} onClick={() => remove(i)}>
                  <Trash2 size={15} />
                  Borrar
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <div className="account-form">
        <h3>{editing ? 'Editar ingreso' : 'Agregar ingreso'}</h3>
        <div className="two">
          <label>
            Año
            <input
              inputMode="numeric"
              maxLength={4}
              value={draft.anio}
              onChange={(e) => change('anio', e.target.value)}
            />
          </label>
          <label>
            Tipo
            <select
              value={draft.tipo}
              onChange={(e) => change('tipo', e.target.value)}
            >
              {tiposIngreso.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="two">
          <label>
            Quién la emite
            <input
              maxLength={120}
              value={draft.emisor}
              onChange={(e) => change('emisor', e.target.value)}
            />
          </label>
          <label>
            RFC de quien la emite (opcional)
            <input
              maxLength={13}
              autoComplete="off"
              value={draft.rfc}
              onChange={(e) => change('rfc', e.target.value)}
            />
          </label>
        </div>
        <div className="two">
          <label>
            Monto bruto (MXN)
            <input
              inputMode="decimal"
              maxLength={25}
              placeholder="0.00"
              value={draft.monto}
              onChange={(e) => change('monto', e.target.value)}
            />
          </label>
          <label>
            ISR retenido (MXN, opcional)
            <input
              inputMode="decimal"
              maxLength={25}
              placeholder="Opcional"
              value={draft.isrRetenido}
              onChange={(e) => change('isrRetenido', e.target.value)}
            />
          </label>
        </div>
        <div className="platform-actions">
          <button className="primary" disabled={busy} onClick={submit}>
            {editing ? 'Guardar cambios' : 'Agregar ingreso'}
          </button>
          {editing && (
            <button className="secondary" disabled={busy} onClick={reset}>
              Cancelar
            </button>
          )}
        </div>
      </div>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {notice && (
        <p className="notice" role="status">
          {notice}
        </p>
      )}
    </section>
  )
}

export function SettingsPanel({
  userId,
  settings,
  rows,
  saved,
  close,
  cuenta,
}: {
  userId: string
  settings: Settings
  rows: Entry[]
  saved: (s: Settings) => void
  close: () => void
  cuenta?: ReactNode
}) {
  const [rfc, setRfc] = useState(settings.rfc),
    [regimen, setRegimen] = useState<Regimen>(settings.regimen),
    [fechaAlta, setFechaAlta] = useState(settings.fechaAlta),
    [fiscalBusy, setFiscalBusy] = useState(false),
    [fiscalError, setFiscalError] = useState(''),
    [fiscalNotice, setFiscalNotice] = useState('')
  const [saldoMes, setSaldoMes] = useState(settings.saldoInicial?.mes ?? ''),
    [saldoMonto, setSaldoMonto] = useState(settings.saldoInicial?.monto ?? ''),
    [saldoBusy, setSaldoBusy] = useState(false),
    [saldoError, setSaldoError] = useState(''),
    [saldoNotice, setSaldoNotice] = useState('')
  const [shown, setShown] = useState(''),
    [tokenBusy, setTokenBusy] = useState(false),
    [tokenError, setTokenError] = useState(''),
    [copied, setCopied] = useState('')

  async function saveFiscal() {
    const clean = normalizeRFC(rfc)
    const problem = rfcError(clean)
    if (problem) return setFiscalError(problem)
    if (fechaAlta && !readDate(fechaAlta))
      return setFiscalError('Revisa la fecha de inicio de actividades.')
    setFiscalBusy(true)
    setFiscalError('')
    setFiscalNotice('')
    try {
      const next = await saveSettings({ rfc: clean, regimen, fechaAlta })
      setRfc(next.rfc)
      setFechaAlta(next.fechaAlta)
      saved(next)
      setFiscalNotice('Datos fiscales guardados.')
    } catch (e) {
      setFiscalError(message(e))
    } finally {
      setFiscalBusy(false)
    }
  }

  async function saveSaldo(remove: boolean) {
    if (!remove) {
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(saldoMes))
        return setSaldoError('Elige el mes del saldo a favor.')
      if (!taxAmount.test(saldoMonto))
        return setSaldoError('Revisa el monto del saldo a favor.')
    }
    setSaldoBusy(true)
    setSaldoError('')
    setSaldoNotice('')
    try {
      const next = await saveSettings({
        saldoInicial: remove ? null : { mes: saldoMes, monto: saldoMonto },
      })
      setSaldoMes(next.saldoInicial?.mes ?? '')
      setSaldoMonto(next.saldoInicial?.monto ?? '')
      saved(next)
      setSaldoNotice(
        remove ? 'Saldo a favor inicial quitado.' : 'Saldo a favor inicial guardado.',
      )
    } catch (e) {
      setSaldoError(message(e))
    } finally {
      setSaldoBusy(false)
    }
  }

  async function generate() {
    if (
      settings.apiToken &&
      !confirm('Al generar uno nuevo, el token anterior dejará de funcionar. ¿Continuar?')
    )
      return
    setTokenBusy(true)
    setTokenError('')
    setCopied('')
    try {
      const { token, hash } = await createToken(userId)
      const next = await saveSettings({ apiToken: { hash, creado: today() } })
      saved(next)
      setShown(token)
    } catch (e) {
      setTokenError(message(e))
    } finally {
      setTokenBusy(false)
    }
  }

  async function revoke() {
    if (!confirm('¿Revocar el token? Muse dejará de poder enviar facturas.')) return
    setTokenBusy(true)
    setTokenError('')
    try {
      const next = await saveSettings({ apiToken: null })
      saved(next)
      setShown('')
    } catch (e) {
      setTokenError(message(e))
    } finally {
      setTokenBusy(false)
    }
  }

  async function copy(key: string, text: string) {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(key)
    } catch {
      setTokenError('No se pudo copiar; selecciónalo y cópialo a mano.')
    }
  }

  const lastUse = rows
    .map((r) => r.details.fuente?.recibido)
    .filter((v): v is string => !!v)
    .sort()
    .at(-1)
  const header = `Authorization: Bearer ${shown || '<token>'}`

  return (
    <div className="body admin-page settings-page">
      <div className="page-title">
        <h1>Configuración</h1>
        <button className="secondary" onClick={close}>
          Volver al libro
        </button>
      </div>

      {cuenta}

      <section className="panel">
        <h2>Datos fiscales</h2>
        <div className="account-form">
          <label>
            RFC
            <input
              value={rfc}
              maxLength={13}
              autoComplete="off"
              onChange={(e) => {
                setRfc(e.target.value)
                setFiscalNotice('')
              }}
            />
            <small className="help">
              Tus 13 caracteres (12 si es persona moral). Aparece en tu
              Constancia de Situación Fiscal.
            </small>
          </label>
          <label>
            Régimen
            <select
              value={regimen}
              onChange={(e) => {
                setRegimen(e.target.value as Regimen)
                setFiscalNotice('')
              }}
            >
              <option value="">Sin especificar</option>
              <option value="626">RESICO persona física (626)</option>
            </select>
            <small className="help">
              RESICO es el régimen 626. Si no estás en RESICO, el ISR no se
              calcula.
            </small>
          </label>
          <label>
            Fecha de inicio de actividades
            <input
              type="date"
              value={fechaAlta}
              onChange={(e) => {
                setFechaAlta(e.target.value)
                setFiscalNotice('')
              }}
            />
            <small className="help">
              Es la fecha en que te diste de alta en RESICO. En tu Constancia de
              Situación Fiscal está en la tabla «Regímenes», columna «Fecha
              Inicio» del régimen 626.
            </small>
            <span className="tipbox">
              <Info size={16} aria-hidden="true" />
              <span>
                Los meses antes de esta fecha se muestran en el libro anual,
                pero no cuentan para tus impuestos.
              </span>
            </span>
          </label>
          <button className="primary" disabled={fiscalBusy} onClick={saveFiscal}>
            Guardar datos fiscales
          </button>
        </div>
        {fiscalError && (
          <p role="alert" className="error">
            {fiscalError}
          </p>
        )}
        {fiscalNotice && (
          <p className="notice" role="status">
            {fiscalNotice}
          </p>
        )}
      </section>

      <section className="panel">
        <h2>Saldo a favor inicial</h2>
        <p className="hint">
          Tu saldo de IVA a favor al cierre de ese mes, según tu último acuse
          anterior al uso de miconta. Los meses anteriores se ignoran.
        </p>
        <div className="account-form">
          <label>
            Mes
            <input
              type="month"
              value={saldoMes}
              onChange={(e) => {
                setSaldoMes(e.target.value)
                setSaldoNotice('')
              }}
            />
          </label>
          <label>
            Monto (MXN)
            <input
              inputMode="decimal"
              maxLength={25}
              placeholder="0.00"
              value={saldoMonto}
              onChange={(e) => {
                setSaldoMonto(e.target.value)
                setSaldoNotice('')
              }}
            />
            <small className="help">
              El saldo a favor de IVA con el que empiezas a usar miconta, tal
              como aparece en tu última declaración. Si no tienes, escribe 0.
            </small>
          </label>
          <div className="platform-actions">
            <button
              className="primary"
              disabled={saldoBusy}
              onClick={() => void saveSaldo(false)}
            >
              Guardar saldo inicial
            </button>
            {settings.saldoInicial && (
              <button
                className="secondary"
                disabled={saldoBusy}
                onClick={() => void saveSaldo(true)}
              >
                Quitar
              </button>
            )}
          </div>
        </div>
        {saldoError && (
          <p role="alert" className="error">
            {saldoError}
          </p>
        )}
        {saldoNotice && (
          <p className="notice" role="status">
            {saldoNotice}
          </p>
        )}
      </section>

      <section className="panel">
        <h2>Plataformas de venta y de compra</h2>
        <p className="hint">
          Los nombres con los que agrupas tus ventas y compras (por ejemplo,
          Mercado Libre). Aparecen como opciones al importar o editar una
          factura.
        </p>
        <div className="platform-grid">
          <PlatformList title="Ventas" direction="venta" settings={settings} saved={saved} />
          <PlatformList title="Compras" direction="compra" settings={settings} saved={saved} />
        </div>
      </section>

      <section className="panel">
        <h2>Líneas de negocio</h2>
        <p className="hint">
          Los proyectos o áreas de tu negocio, por ejemplo TornoFit SaaS o
          Infraestructura Cloud. Te sirven para ver cuánto deja cada uno.
        </p>
        <NameList
          title="Líneas"
          heading={false}
          placeholder="Nueva línea"
          initial={settings.lineas}
          check={lineasError}
          store={async (clean) => {
            const next = await saveSettings({ lineas: clean })
            saved(next)
            return next.lineas
          }}
          done="Líneas guardadas."
        />
      </section>

      <IngresosAdicionales settings={settings} saved={saved} />

      <section className="panel">
        <h2>Token para Muse</h2>
        <p className="help">
          Sirve para que tu asistente Muse suba facturas por ti. Solo se
          muestra una vez: guárdalo en Muse en cuanto lo generes.
        </p>
        {!settings.rfc && <p className="hint">Captura tu RFC para generar el token</p>}
        {settings.apiToken ? (
          <>
            <p>Creado el {settings.apiToken.creado}</p>
            <div className="platform-actions">
              <button className="secondary" disabled={tokenBusy} onClick={revoke}>
                Revocar
              </button>
              <button className="secondary" disabled={tokenBusy || !settings.rfc} onClick={generate}>
                <KeyRound size={15} />
                Generar uno nuevo
              </button>
            </div>
          </>
        ) : (
          <button className="primary" disabled={tokenBusy || !settings.rfc} onClick={generate}>
            <KeyRound size={15} />
            Generar token
          </button>
        )}
        {shown && (
          <div className="token-box">
            <p className="notice" role="status">
              Guárdalo ahora; no se volverá a mostrar
            </p>
            <code>{shown}</code>
            <button className="secondary" onClick={() => copy('token', shown)}>
              <Copy size={15} />
              {copied === 'token' ? 'Copiado' : 'Copiar'}
            </button>
          </div>
        )}
        {tokenError && (
          <p role="alert" className="error">
            {tokenError}
          </p>
        )}
        <p className="hint">
          Último uso: {lastUse ? lastUse : 'Sin envíos este mes'}
        </p>
        <div className="token-box">
          <h3>Datos de conexión</h3>
          <code>{API_URL}</code>
          <button className="secondary" onClick={() => copy('url', API_URL)}>
            <Copy size={15} />
            {copied === 'url' ? 'Copiado' : 'Copiar URL'}
          </button>
          <code>{header}</code>
          <button className="secondary" onClick={() => copy('header', header)}>
            <Copy size={15} />
            {copied === 'header' ? 'Copiado' : 'Copiar encabezado'}
          </button>
        </div>
      </section>
      <TokenSection
        title="Avisos del celular"
        help="Sirve para que la app Message487 de tu Android envíe a miconta los avisos de tus bancos. Solo se muestra una vez: pégalo en Message487 en cuanto lo generes."
        field="notifToken"
        userId={userId}
        settings={settings}
        saved={saved}
        url={AVISOS_URL}
        revokeText="¿Revocar el token? El celular dejará de poder enviar avisos."
      >
        <ol className="steps-list">
          <li>Instala Message487 en el celular por ADB.</li>
          <li>
            Elige las apps de tus bancos: Nu (com.nu.production), BBVA México
            (com.bancomer.mbanking) y Mercado Pago (com.mercadopago.wallet).
          </li>
          <li>Pega la URL y el token de arriba.</li>
          <li>Pon en 0 la ventana de duplicados.</li>
        </ol>
        <UltimosAvisos />
      </TokenSection>

      <TokenSection
        title="Consejero (Claude)"
        help="Sirve para que Claude consulte tus finanzas y te aconseje. Solo se muestra una vez: pégalo en Claude en cuanto lo generes."
        field="mcpToken"
        userId={userId}
        settings={settings}
        saved={saved}
        url={MCP_URL}
        revokeText="¿Revocar el token? Claude dejará de poder consultar tus finanzas."
      >
        <p className="hint">
          En Claude: Configuración › Conectores › Agregar conector personalizado,
          autenticación «Authorization: Bearer».
        </p>
        <h3 id="pasos-telegram">Telegram</h3>
        <p className="hint">
          Para preguntarle al consejero desde Telegram y recibir sus avisos diarios:
        </p>
        <ol className="steps-list" aria-labelledby="pasos-telegram">
          {PASOS_TELEGRAM.map((paso) => (
            <li key={paso}>
              {partesPaso(paso).map((p, i) => (p.codigo ? <code key={i}>{p.texto}</code> : p.texto))}
            </li>
          ))}
        </ol>
        <p className="hint">
          El resto de las variables (Anthropic y Appwrite) y los detalles están en{' '}
          <code>{GUIA_PUESTA_EN_MARCHA}</code>.
        </p>
      </TokenSection>

      <NotificacionesDispositivo />

      <section className="panel">
        <h2>Apariencia</h2>
        <p className="hint">
          Se guarda solo en este dispositivo. «Sistema» sigue el modo claro u oscuro del equipo.
        </p>
        <TemaSelector />
      </section>

    </div>
  )
}

export default SettingsPanel
