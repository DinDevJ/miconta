import { useState } from 'react'
import { ArrowDown, ArrowUp, Copy, KeyRound, Plus, X } from 'lucide-react'
import { saveSettings } from './api'
import {
  message,
  taxAmount,
  today,
  type Direction,
  type Entry,
} from './model'
import {
  createToken,
  defaultPlatforms,
  normalizeRFC,
  platformError,
  rfcError,
  type Regimen,
  type Settings,
} from './settings'

const API_URL = 'https://miconta.danaus.dev/api/v1/facturas'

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
  const [list, setList] = useState<string[]>(settings.plataformas[direction]),
    [draft, setDraft] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState('')
  function edit(next: string[]) {
    setList(next)
    setNotice('')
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
    const clean = list.map((p) => p.trim())
    const problem = platformError(clean)
    if (problem) return setError(problem)
    setBusy(true)
    setError('')
    try {
      const next = await saveSettings({
        plataformas: { ...settings.plataformas, [direction]: clean },
      })
      setList(next.plataformas[direction])
      saved(next)
      setNotice('Plataformas guardadas.')
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="platform-list">
      <h3>{title}</h3>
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
          placeholder="Nueva plataforma"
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
        <button
          className="secondary"
          disabled={busy}
          onClick={() => edit([...defaultPlatforms[direction]])}
        >
          Restablecer
        </button>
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

export function SettingsPanel({
  userId,
  settings,
  rows,
  saved,
  close,
}: {
  userId: string
  settings: Settings
  rows: Entry[]
  saved: (s: Settings) => void
  close: () => void
}) {
  const [rfc, setRfc] = useState(settings.rfc),
    [regimen, setRegimen] = useState<Regimen>(settings.regimen),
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
    setFiscalBusy(true)
    setFiscalError('')
    setFiscalNotice('')
    try {
      const next = await saveSettings({ rfc: clean, regimen })
      setRfc(next.rfc)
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

      <section className="panel">
        <h2>Plataformas de venta y de compra</h2>
        <p className="hint">
          Aparecen como opciones al importar o editar una factura.
        </p>
        <div className="platform-grid">
          <PlatformList title="Ventas" direction="venta" settings={settings} saved={saved} />
          <PlatformList title="Compras" direction="compra" settings={settings} saved={saved} />
        </div>
      </section>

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
        <h2>Token para Muse</h2>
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
    </div>
  )
}

export default SettingsPanel
