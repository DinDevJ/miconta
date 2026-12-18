import { useEffect, useState, type FormEvent } from 'react'
import { ChevronLeft, ChevronRight, Smartphone } from 'lucide-react'
import { borrarMovimiento, corregirMovimiento, saveReglas } from './api'
import { fullDate } from './inicio'
import { Modal } from './ImportDialog'
import { message, money, monthLabel, today } from './model'
import {
  CATEGORIAS,
  correccionDe,
  enMexico,
  filtrarMovimientos,
  normalizarTexto,
  reglaError,
  TIPOS_ELEGIBLES,
  type Aviso,
  type Correccion,
  type FiltroMov,
  type Movimiento,
  type Regla,
  type TipoMov,
} from './movimientos'
import type { Settings } from './settings'
import type { Cuenta } from './finanzas'
import { cajitasNu } from './cajitas'
import { RespuestaCajita } from './PendientesCajita'
import { cuentaDelMovimiento, pagosDeTarjeta } from './tarjetas'
import { useMovimientos } from './useMovimientos'

const FILTROS: [FiltroMov, string][] = [
  ['todos', 'Todos'],
  ['revisar', 'Por revisar'],
  ['gastos', 'Gastos'],
  ['ingresos', 'Ingresos'],
  ['traspasos', 'Traspasos'],
]

const TIPOS: [TipoMov, string, string][] = [
  ['gasto', 'Gasto', 'plain'],
  ['ingreso', 'Ingreso', 'good'],
  ['traspaso', 'Traspaso', 'brand'],
  ['impuestos', 'Impuestos', 'brand'],
  ['ignorado', 'Ignorado', 'plain'],
  ['revisar', 'Por revisar', 'warn'],
  ['cajita', 'Cajita', 'brand'],
]
const tipoInfo = (t: TipoMov) => TIPOS.find((x) => x[0] === t)!

const shiftMonth = (month: string, delta: number) => {
  const d = new Date(month + '-15T12:00:00')
  d.setMonth(d.getMonth() + delta)
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0')
}

// «17 de diciembre de 2026, 20:41» en hora de México; si `recibido` no se
// puede leer, el texto tal cual; sin él, solo la fecha del aviso.
const horaLegible = (a: Aviso) => {
  const r = a.payload.recibido
  const c = enMexico(r)
  if (c) return `${fullDate(c.fecha)}, ${c.hora}`
  return r || fullDate(a.fecha)
}

const resumenTexto = (m: Movimiento) => {
  const t = m.texto.trim()
  return t.length > 90 ? t.slice(0, 89) + '…' : t
}

function MovimientoDialog({
  m,
  aviso,
  cajitas,
  close,
  guardado,
  reglaGuardada,
}: {
  m: Movimiento
  aviso: Aviso
  cajitas: Cuenta[]
  close: () => void
  guardado: () => void
  reglaGuardada: (s: Settings) => void
}) {
  const previa = aviso.payload.correccion
  const esCajita = m.clase === 'cajita'
  // Un aviso de cajita sin ignorar: aquí se contesta o corrige su monto.
  const pideMonto = esCajita && m.tipo === 'cajita'
  const [tipo, setTipo] = useState<TipoMov>(m.tipo),
    [categoria, setCategoria] = useState(m.categoria),
    [nota, setNota] = useState(m.nota),
    [regla, setRegla] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  const comercio = m.comercio.trim()
  const clave = normalizarTexto(comercio)

  async function guardar(e: FormEvent) {
    e.preventDefault()
    // Un aviso de cajita solo guarda la nota (ignorarlo es «No era de mis
    // cajitas»): sin tipo, categoría ni regla.
    const nuevaRegla: Regla | null = regla && !esCajita
      ? { texto: clave, tipo, ...(categoria ? { categoria } : {}) }
      : null
    const problema = nuevaRegla ? reglaError(nuevaRegla) : null
    if (problema) return setError(problema)
    // Only what the user changed (or had already corrected) is saved, so an
    // untouched field keeps following the rules; "Sin categoría" is saved too.
    const c: Correccion = correccionDe(m, previa, { tipo, categoria, nota })
    setBusy(true)
    setError('')
    try {
      await corregirMovimiento(aviso, c)
      if (nuevaRegla) {
        const s = await saveReglas((r) => [
          ...r.filter((x) => normalizarTexto(x.texto) !== nuevaRegla.texto),
          nuevaRegla,
        ])
        reglaGuardada(s)
      }
      guardado()
    } catch (err) {
      setError(message(err))
      setBusy(false)
    }
  }
  async function borrar() {
    if (!confirm('¿Eliminar este aviso? Desaparece de miconta y no se puede deshacer.')) return
    setBusy(true)
    setError('')
    try {
      await borrarMovimiento(aviso.id)
      guardado()
    } catch (err) {
      setError(message(err))
      setBusy(false)
    }
  }
  async function quitar() {
    setBusy(true)
    setError('')
    try {
      await corregirMovimiento(aviso, null)
      guardado()
    } catch (err) {
      setError(message(err))
      setBusy(false)
    }
  }
  return (
    <Modal title="Movimiento" close={close} locked={busy}>
      <dl className="mov-datos">
        <dt>Texto del aviso</dt>
        <dd>{aviso.payload.texto || '—'}</dd>
        {aviso.payload.titulo && (
          <>
            <dt>Título</dt>
            <dd>{aviso.payload.titulo}</dd>
          </>
        )}
        <dt>App</dt>
        <dd>{aviso.payload.fuenteNombre || aviso.fuente}</dd>
        <dt>Hora</dt>
        <dd>{horaLegible(aviso)}</dd>
      </dl>
      {/* Dos formularios hermanos: el monto de la cajita y, abajo, la nota. */}
      {pideMonto && (
        <section className="mov-caja" aria-labelledby="mov-caja-titulo">
          <RespuestaCajita
            m={m}
            aviso={aviso}
            cajitas={cajitas}
            cambio={guardado}
            nota={nota}
            ocupado={setBusy}
            bloqueado={busy}
            guardarTexto="Guardar monto"
            encabezado={<h3 id="mov-caja-titulo">¿Cuánto y en cuál cajita?</h3>}
          />
        </section>
      )}
      <form onSubmit={guardar}>
        <fieldset disabled={busy} className={'fin-form' + (pideMonto ? ' mov-nota' : '')}>
          {!esCajita && (
            <div className="two">
              <label>
                Tipo
                <select value={tipo} onChange={(e) => setTipo(e.target.value as TipoMov)}>
                  {TIPOS.filter(([v]) => TIPOS_ELEGIBLES.includes(v)).map(([v, texto]) => (
                    <option key={v} value={v}>
                      {texto}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Categoría
                <select value={categoria} onChange={(e) => setCategoria(e.target.value)}>
                  <option value="">Sin categoría</option>
                  {CATEGORIAS.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}
          <label>
            Nota (opcional)
            <input maxLength={200} value={nota} onChange={(e) => setNota(e.target.value)} />
          </label>
          {!esCajita && (
            <label className="check fin-check">
              <input
                type="checkbox"
                checked={regla}
                disabled={!comercio}
                onChange={(e) => setRegla(e.target.checked)}
              />
              <span>
                {comercio
                  ? `Aplicar a todos los que digan «${comercio}»`
                  : 'Aplicar a todos los que digan «comercio»'}
                <small className="help">
                  {comercio
                    ? 'Crea una regla con este tipo y esta categoría para los avisos futuros.'
                    : 'Este aviso no trae comercio, así que no se puede crear una regla.'}
                </small>
              </span>
            </label>
          )}
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
          <div className="actions">
            <button type="button" className="secondary danger" onClick={() => void borrar()}>
              Eliminar aviso
            </button>
            {previa && (
              <button type="button" className="secondary" onClick={() => void quitar()}>
                Quitar corrección
              </button>
            )}
            <button type="button" className="secondary" onClick={close}>
              Cancelar
            </button>
            <button className="primary">{esCajita ? 'Guardar nota' : 'Guardar'}</button>
          </div>
        </fieldset>
      </form>
    </Modal>
  )
}

// The month's bank notices from the phone, read as movements. `cambio` runs
// after a correction so the page can reload what it derives from them.
export function Movimientos({
  settings,
  saved,
  cambio,
  cuentas = [],
  recarga = 0,
}: {
  settings: Settings
  saved: (s: Settings) => void
  cambio?: () => void
  cuentas?: Cuenta[]
  // Sube cuando un aviso cambió fuera de esta lista (Pendientes de cajita): se recarga.
  recarga?: number
}) {
  const [mes, setMes] = useState(today().slice(0, 7)),
    [filtro, setFiltro] = useState<FiltroMov>('todos'),
    [abierto, setAbierto] = useState<string | null>(null)
  const { state, error, avisos, movimientos, recargar } = useMovimientos(mes, settings)
  useEffect(() => {
    if (recarga > 0) recargar()
    // Solo al cambiar la señal: `recargar` es una función nueva en cada render.
  }, [recarga])
  const lista = filtrarMovimientos(movimientos, filtro)
  // Los pagos de tarjeta del mes, para decir de qué cuenta a qué tarjeta.
  const pagos = pagosDeTarjeta(movimientos, cuentas)
  const actual = movimientos.find((m) => m.id === abierto)
  const aviso = avisos.find((a) => a.id === abierto)
  return (
    <section className="card fin-wide" aria-labelledby="fin-movimientos">
      <div className="fin-head">
        <h2 id="fin-movimientos">
          <Smartphone size={18} /> Movimientos
        </h2>
        <div className="mov-mes">
          <button
            className="icon"
            aria-label="Mes anterior"
            onClick={() => setMes(shiftMonth(mes, -1))}
          >
            <ChevronLeft size={16} />
          </button>
          <b>{monthLabel(mes)}</b>
          <button
            className="icon"
            aria-label="Mes siguiente"
            onClick={() => setMes(shiftMonth(mes, 1))}
          >
            <ChevronRight size={16} />
          </button>
        </div>
      </div>
      <div className="mov-filtros" role="group" aria-label="Filtrar movimientos">
        {FILTROS.map(([v, texto]) => (
          <button
            key={v}
            className={'secondary' + (filtro === v ? ' on' : '')}
            aria-pressed={filtro === v}
            onClick={() => setFiltro(v)}
          >
            {texto}
          </button>
        ))}
      </div>
      {state === 'cargando' ? (
        <p className="quiet">Cargando movimientos…</p>
      ) : state === 'error' ? (
        <p role="alert" className="error">
          {error}{' '}
          <button className="secondary" onClick={recargar}>
            Reintentar
          </button>
        </p>
      ) : movimientos.length === 0 ? (
        <p className="quiet">
          Aún no llegan avisos del celular. Configúralos en Configuración › Avisos del celular.
        </p>
      ) : lista.length === 0 ? (
        <p className="quiet">No hay movimientos con este filtro.</p>
      ) : (
        <ul className="fin-list mov-list">
          {lista.map((m) => {
            const [, etiqueta, tono] = tipoInfo(m.tipo)
            const cuenta = cuentaDelMovimiento(m, cuentas, pagos)
            return (
              <li key={m.id}>
                <button className="mov-row" onClick={() => setAbierto(m.id)}>
                  <span className="mov-fecha">
                    {fullDate(m.fecha)}
                    {m.hora && <span className="mov-hora num">{m.hora}</span>}
                  </span>
                  <span className="mov-que">
                    <b>{m.comercio || resumenTexto(m)}</b>
                    <small>
                      {m.banco}
                      {cuenta ? ' · ' + cuenta : m.terminacion && ' · ' + m.terminacion}
                    </small>
                    <span className="fin-chips">
                      <span className={'chip ' + tono}>
                        {etiqueta}
                        {m.tipo === 'cajita' && m.monto === null && !m.enSaldo && ' · falta monto'}
                      </span>
                      {m.categoria && <span className="chip plain">{m.categoria}</span>}
                    </span>
                  </span>
                  <b className="num mov-monto">
                    {m.monto === null ? '—' : money(m.monto, 'MXN')}
                  </b>
                </button>
              </li>
            )
          })}
        </ul>
      )}
      {actual && aviso && (
        <MovimientoDialog
          m={actual}
          aviso={aviso}
          cajitas={cajitasNu({ cuentas })}
          close={() => setAbierto(null)}
          guardado={() => {
            setAbierto(null)
            recargar()
            cambio?.()
          }}
          reglaGuardada={saved}
        />
      )}
    </section>
  )
}
