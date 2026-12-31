import {
  lazy,
  memo,
  Suspense,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react'
import {
  CreditCard,
  Landmark,
  Pencil,
  PiggyBank,
  Plus,
  RefreshCw,
  Trash2,
  TrendingUp,
  Wallet,
} from 'lucide-react'
import { BotonAgregarGasto, useAgregarGasto } from './AgregarGasto'
import { loadSettings, saveFinanzas } from './api'
import { refreshCierre } from './Cierre'
import { colaFinanzas } from './colaFinanzas'
import { CHIP_ESTADO, cuandoPagar, DeboCard, fechaPago, SIN_AJUSTES, SIN_MONTO, SOLO_MANUAL } from './DeboCard'
import { PendientesCajita } from './PendientesCajita'
import { PrestamosCard } from './Prestamos'
import { estadoPrestamo } from './prestamos'
import { usePrestamos } from './usePrestamos'
import { cajitasNu, enSuTope, pendientesCajita } from './cajitas'
import { encabezado } from './deuda'
import { destinoPendiente } from './enlace'
import {
  agrupar,
  alcance,
  bancoDeCuenta,
  conCuenta,
  conReparto,
  conSaldos,
  CuentaBorrada,
  cuentaError,
  desdePrimerSaldo,
  editarCuenta,
  evolucion,
  netoVsMesPasado,
  normalizarMonto,
  normalizarRendimiento,
  pierdeHistorial,
  repartoError,
  resumen,
  saldoCuentaError,
  sinCuenta,
  textoNetoVsMesPasado,
  topeCuentaError,
  avisoBorrar,
  ultimoSaldo,
  type Cuenta,
  type DatosCuenta,
  type Finanzas as Datos,
  type Reparto,
} from './finanzas'
import { aCentavos } from './flujo'
import { CalendarioGastos } from './Calendario'
import { calendario, mesInicialAvisos, periodosSinPago, type Calendario } from './calendario'
import { fullDate, lastMonths, mesMenos, pesos } from './inicio'
import { Modal } from './ImportDialog'
import { InsigniaBanco } from './InsigniaBanco'
import { MapaCuentas } from './MapaCuentas'
import { moverCuenta, type Destino } from './mapa'
import { MsiDialog } from './MsiDialog'
import { PagoDialog } from './PagoDialog'
import { Movimientos } from './Movimientos'
import { resumenMovimientos } from './movimientos'
import { notaExcluidas, vasParaArriba } from './tendencia'
import { useFlujo } from './useFlujo'
import { message, money, monthLabel, today, units } from './model'
import { estimados, notaDebito, type Estimado } from './rendimiento'
import { comparacionMotivo, esProvisional, moneyOr } from './saldo'
import type { Settings } from './settings'
import { cargaSobres, chipVencimiento, mensajeAvisos, pagosVisibles, sobresDelMes } from './sobres'
import { ayudaTarjetas, bancoDe, notaPrimerCorte, pagosAlDia, pagosParaElMes, proximosPagos } from './tarjetas'
import { useMovimientosRango } from './useMovimientos'
import { useProximoPago } from './useProximoPago'

const Evolucion = lazy(() =>
  import('./Graficas').then((m) => ({ default: m.Evolucion })),
)

const FlujoTendencia = lazy(() =>
  import('./Graficas').then((m) => ({ default: m.FlujoTendencia })),
)

const GastosCategoria = lazy(() =>
  import('./Graficas').then((m) => ({ default: m.GastosCategoria })),
)

// Los saldos estimados traen millonésimas: se muestran al centavo.
const mxn = (v: bigint) => money(aCentavos(v), 'MXN')
const monthName = (m: string) => monthLabel(m).split(' de ')[0]
const cuentas = (n: number) => n + ' ' + (n === 1 ? 'cuenta' : 'cuentas')

// Set aside for taxes against the next SAT payment, the same amount Inicio
// shows. No comparison while that amount is unknown or already paid. The
// amount is the captured one; `desactualizado` when its pocket's estimate is.
function ImpuestosCard({
  settings,
  impuestos,
  desactualizado,
}: {
  settings: Settings
  impuestos: bigint
  desactualizado: boolean
}) {
  const { month, state, summary, ongoing, reason } = useProximoPago(settings)
  const marcadas = settings.finanzas.cuentas.some((c) => c.impuestos)
  const motivo = comparacionMotivo(summary, settings.regimen === '626', reason)
  // Without an account marked for taxes there is nothing to compare: only
  // the help to mark one.
  const comparacion =
    motivo || summary.paid || !marcadas ? null : alcance(impuestos, summary.total)
  return (
    <section className="card fin-card" aria-labelledby="fin-impuestos">
      <h2 id="fin-impuestos">
        <Landmark size={18} />
        Apartado para impuestos
      </h2>
      <div className="fin-amount num">{mxn(impuestos)}</div>
      {desactualizado && <span className="chip warn">desactualizado</span>}
      <p className="fin-line">
        Próximo pago al SAT · {monthName(month)}:{' '}
        <b className="num">{motivo ? '—' : moneyOr(summary.total, '—')}</b>
      </p>
      {motivo ? (
        <p className="hint" role={state === 'error' ? 'alert' : undefined}>
          {motivo}
        </p>
      ) : (
        <div className="fin-chips">
          {summary.paid ? (
            <span className="chip good">Pagado el {fullDate(summary.paidOn)}</span>
          ) : (
            comparacion && (
              <span className={'chip ' + (comparacion.tono === 'bien' ? 'good' : 'bad')}>
                {comparacion.texto}
              </span>
            )
          )}
          {esProvisional(summary, ongoing) && (
            <span className="chip plain">provisional</span>
          )}
        </div>
      )}
      {state === 'error' && (
        <button className="secondary" onClick={refreshCierre}>
          Reintentar
        </button>
      )}
      {!marcadas && (
        <p className="hint">
          Marca como «Apartado para impuestos» la cuenta o el apartado donde
          guardas para el SAT.
        </p>
      )}
    </section>
  )
}

type Cambio = (f: Datos) => Datos

const nueva = (): DatosCuenta => ({ nombre: '', institucion: '', tipo: 'cuenta' })

function CuentaDialog({
  finanzas,
  cuenta,
  store,
  close,
  borrada,
}: {
  finanzas: Datos
  cuenta: Cuenta | null
  store: (cambio: Cambio) => Promise<void>
  close: () => void
  // Another session deleted the account being edited.
  borrada: (aviso: string) => Promise<void>
}) {
  const [datos, setDatos] = useState<DatosCuenta>(() =>
    cuenta
      ? {
          nombre: cuenta.nombre,
          institucion: cuenta.institucion,
          tipo: cuenta.tipo,
          madre: cuenta.madre,
          impuestos: cuenta.impuestos,
          terminacion: cuenta.terminacion,
          corte: cuenta.corte,
          limite: cuenta.limite,
          primerCorte: cuenta.primerCorte,
          operacion: cuenta.operacion,
          rendimiento: cuenta.rendimiento,
          tope: cuenta.tope,
        }
      : nueva(),
  )
  // Lo tecleado en "Rendimiento anual (%)"; se valida al guardar.
  const [tasa, setTasa] = useState(cuenta?.rendimiento === undefined ? '' : String(cuenta.rendimiento))
  // Lo tecleado en "Tope de rendimiento"; se valida al guardar.
  const [tope, setTope] = useState(cuenta?.tope ?? '')
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  const madres = finanzas.cuentas.filter((c) => c.tipo === 'cuenta' && c.id !== cuenta?.id)
  const change = (patch: Partial<DatosCuenta>) => {
    setDatos((d) => ({ ...d, ...patch }))
    setError('')
  }
  async function submit(e: FormEvent) {
    e.preventDefault()
    const r = datos.tipo === 'tarjeta' ? null : normalizarRendimiento(tasa)
    // NaN no es un rendimiento válido: `cuentaError` da el mensaje del campo.
    const topeTecleado = datos.tipo === 'tarjeta' ? '' : normalizarMonto(tope)
    const final: DatosCuenta = {
      ...datos,
      rendimiento: r === null ? undefined : r === 'invalido' ? NaN : r,
      tope: topeTecleado || undefined,
    }
    if (r === 'invalido') {
      const otras = finanzas.cuentas.filter((c) => c.id !== cuenta?.id)
      return setError(cuentaError(final, otras, cuenta?.nombre) ?? '')
    }
    const topeError = topeCuentaError(datos.nombre.trim() || 'esta cuenta', topeTecleado)
    if (topeError) return setError(topeError)
    // Al cambiar hacia o desde tarjeta se borran sus saldos, compras a meses y pagos anotados.
    const confirmar =
      cuenta?.tipo === 'tarjeta'
        ? 'Se borrarán los saldos, compras a meses y pagos anotados de esta tarjeta. ¿Continuar?'
        : 'Se borrarán los saldos de esta cuenta. ¿Continuar?'
    if (cuenta && pierdeHistorial(cuenta, final.tipo) && !window.confirm(confirmar)) return
    setBusy(true)
    setError('')
    try {
      // Validated against the stored data: errors come from these functions.
      const id = cuenta?.id ?? crypto.randomUUID()
      await store((f) => (cuenta ? editarCuenta(f, id, final) : conCuenta(f, id, final)))
      close()
    } catch (err) {
      if (err instanceof CuentaBorrada) return void (await borrada(err.message))
      setError(message(err))
      setBusy(false)
    }
  }
  return (
    <Modal title={cuenta ? 'Editar cuenta' : 'Agregar cuenta'} close={close} locked={busy}>
      <form onSubmit={submit}>
        <fieldset disabled={busy} className="fin-form">
          <label>
            Nombre
            <input
              maxLength={60}
              placeholder="Nu, BBVA nómina…"
              value={datos.nombre}
              onChange={(e) => change({ nombre: e.target.value })}
            />
          </label>
          <label>
            Institución (opcional)
            <input
              maxLength={60}
              value={datos.institucion}
              onChange={(e) => change({ institucion: e.target.value })}
            />
          </label>
          <div className="two">
            <label>
              Tipo
              <select
                value={datos.tipo}
                onChange={(e) => {
                  const tipo = e.target.value as DatosCuenta['tipo']
                  const tarjeta = tipo === 'tarjeta'
                  change({
                    tipo,
                    madre: tipo === 'apartado' ? datos.madre : undefined,
                    terminacion: tarjeta ? datos.terminacion : undefined,
                    corte: tarjeta ? datos.corte : undefined,
                    limite: tarjeta ? datos.limite : undefined,
                    primerCorte: tarjeta ? datos.primerCorte : undefined,
                    impuestos: tarjeta ? undefined : datos.impuestos,
                    operacion: tarjeta ? undefined : datos.operacion,
                  })
                }}
              >
                <option value="cuenta">Cuenta</option>
                <option value="apartado">Apartado o cajita</option>
                <option value="tarjeta">Tarjeta de crédito</option>
              </select>
            </label>
            {datos.tipo === 'apartado' && (
              <label>
                Cuenta madre (opcional)
                <select
                  value={datos.madre ?? ''}
                  onChange={(e) => change({ madre: e.target.value || undefined })}
                >
                  <option value="">Ninguna</option>
                  {madres.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.nombre}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
          {datos.tipo === 'tarjeta' && (
            <div className="fin-tarjeta">
              <label>
                Terminación
                <input
                  inputMode="numeric"
                  maxLength={4}
                  placeholder="1234"
                  value={datos.terminacion ?? ''}
                  onChange={(e) => change({ terminacion: e.target.value || undefined })}
                />
              </label>
              <label>
                Día de corte
                <input
                  type="number"
                  min={1}
                  max={31}
                  value={datos.corte ?? ''}
                  onChange={(e) => change({ corte: e.target.value ? Number(e.target.value) : undefined })}
                />
              </label>
              <label>
                Día límite de pago
                <input
                  type="number"
                  min={1}
                  max={31}
                  value={datos.limite ?? ''}
                  onChange={(e) => change({ limite: e.target.value ? Number(e.target.value) : undefined })}
                />
              </label>
              <small className="help">
                El día límite es el primero después del corte: el mismo mes si es
                mayor que el día de corte; si no, el mes siguiente. Con la terminación
                se reconocen los avisos de esta tarjeta.
              </small>
              <label className="fin-primer-corte">
                Primer corte (solo si la tarjeta es nueva)
                <input
                  type="month"
                  placeholder="AAAA-MM"
                  value={datos.primerCorte ?? ''}
                  aria-describedby="fin-primer-corte-ayuda"
                  onChange={(e) => change({ primerCorte: e.target.value || undefined })}
                />
              </label>
              <small id="fin-primer-corte-ayuda" className="help fin-primer-corte">
                El mes de su primer estado de cuenta. Antes de ese corte, miconta no te
                pide pagar.
              </small>
            </div>
          )}
          {datos.tipo !== 'tarjeta' && (
            <>
              <div className="two">
                <label>
                  Rendimiento anual (%)
                  <input
                    inputMode="decimal"
                    maxLength={8}
                    placeholder="13.5"
                    value={tasa}
                    onChange={(e) => {
                      setTasa(e.target.value)
                      setError('')
                    }}
                  />
                  <small className="help">Opcional. La tasa que te da tu banco; vacío si no rinde.</small>
                </label>
                <label>
                  Tope de rendimiento (opcional)
                  <input
                    inputMode="decimal"
                    maxLength={24}
                    placeholder="25,000.00"
                    value={tope}
                    onChange={(e) => {
                      setTope(e.target.value)
                      setError('')
                    }}
                  />
                  <small className="help">Solo esta cantidad genera rendimiento; lo que pase del tope no rinde.</small>
                </label>
              </div>
              <label className="check fin-check">
                <input
                  type="checkbox"
                  checked={!!datos.impuestos}
                  onChange={(e) => change({ impuestos: e.target.checked || undefined })}
                />
                <span>
                  Apartado para impuestos
                  <small className="help">
                    Lo que tienes aquí se compara con tu próximo pago al SAT.
                  </small>
                </span>
              </label>
              <label className="check fin-check">
                <input
                  type="checkbox"
                  checked={!!datos.operacion}
                  onChange={(e) => change({ operacion: e.target.checked || undefined })}
                />
                <span>
                  Es mi cuenta de operación
                  <small className="help">
                    La cuenta donde cae el dinero del negocio; con ella se calcula tu liquidez.
                  </small>
                </span>
              </label>
            </>
          )}
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
          <div className="actions">
            <button type="button" className="secondary" onClick={close}>
              Cancelar
            </button>
            <button className="primary">{cuenta ? 'Guardar cambios' : 'Agregar cuenta'}</button>
          </div>
        </fieldset>
      </form>
    </Modal>
  )
}

const APARTE =
  'Escribe el saldo disponible, sin contar tus cajitas o apartados; esos van aparte.'
const DEUDA =
  'Lo que debes en total en esta tarjeta, incluyendo lo que falta de tus compras a meses.'

function SaldosDialog({
  finanzas,
  store,
  close,
}: {
  finanzas: Datos
  store: (cambio: Cambio) => Promise<void>
  close: () => void
}) {
  const hoy = today()
  const [mes, setMes] = useState(hoy.slice(0, 7)),
    [montos, setMontos] = useState<Record<string, string>>({}),
    [errores, setErrores] = useState<Record<string, string>>({}),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  // El saldo de una tarjeta es su deuda: van en su propio grupo.
  const tarjetas = finanzas.cuentas.filter((c) => c.tipo === 'tarjeta')
  const grupos = agrupar(finanzas.cuentas.filter((c) => c.tipo !== 'tarjeta'))
  const campoId = (c: Cuenta) => 'saldo-' + c.id
  async function submit(e: FormEvent) {
    e.preventDefault()
    // Each wrong amount is shown under its own field, naming the account,
    // and the first one gets the focus.
    const malos: Record<string, string> = {}
    for (const c of finanzas.cuentas) {
      const problema = saldoCuentaError(c.nombre, montos[c.id] ?? '')
      if (problema) malos[c.id] = problema
    }
    setErrores(malos)
    const primera = finanzas.cuentas.find((c) => malos[c.id])
    if (primera) {
      const input = document.getElementById(campoId(primera))
      input?.focus()
      input?.scrollIntoView({ block: 'center' })
      return
    }
    setBusy(true)
    setError('')
    try {
      await store((f) => conSaldos(f, mes, hoy, montos, hoy, new Date().toISOString()))
      close()
    } catch (err) {
      setError(message(err))
      setBusy(false)
    }
  }
  const campo = (c: Cuenta, ayuda: string | null) => {
    const ultimo = ultimoSaldo(c, mes)
    const banco = bancoDeCuenta(c, finanzas.cuentas)
    return (
      <label key={c.id}>
        <span className="banco-linea">
          <InsigniaBanco banco={banco} />
          <span>
            {c.nombre}
            {!banco && c.institucion && <small className="fin-inst"> · {c.institucion}</small>}
          </span>
        </span>
        <input
          id={campoId(c)}
          inputMode="decimal"
          maxLength={24}
          placeholder={ultimo ? ultimo.monto : '0.00'}
          value={montos[c.id] ?? ''}
          aria-invalid={errores[c.id] ? true : undefined}
          aria-describedby={errores[c.id] ? campoId(c) + '-error' : undefined}
          onChange={(e) => {
            setMontos((m) => ({ ...m, [c.id]: e.target.value }))
            setErrores(({ [c.id]: _, ...resto }) => resto)
            setError('')
          }}
        />
        {errores[c.id] && (
          <small className="error field-error" id={campoId(c) + '-error'}>
            {errores[c.id]}
          </small>
        )}
        {ayuda && <small className="help">{ayuda}</small>}
        <small className="help">
          {ultimo
            ? 'Último: ' + mxn(units(ultimo.monto)) + ' de ' + monthLabel(ultimo.mes)
            : 'Sin saldo todavía'}
        </small>
      </label>
    )
  }
  return (
    <Modal title="Actualizar saldos" close={close} locked={busy}>
      <form onSubmit={submit}>
        <fieldset disabled={busy} className="fin-form">
          <p className="hint">
            Escribe el saldo que ves en la app de tu banco. Deja vacío lo que no
            cambió. Se guarda un saldo por cuenta por mes.
          </p>
          <label>
            Mes del saldo
            <input
              type="month"
              max={hoy.slice(0, 7)}
              value={mes}
              onChange={(e) => {
                setMes(e.target.value)
                setError('')
              }}
            />
          </label>
          {grupos.map(({ cuenta, apartados }) => (
            <div className="fin-grupo" key={cuenta.id}>
              {campo(cuenta, apartados.length > 0 ? APARTE : null)}
              {apartados.map((a) => campo(a, null))}
            </div>
          ))}
          {tarjetas.length > 0 && (
            <div className="fin-grupo" role="group" aria-labelledby="saldos-tarjetas">
              <h3 id="saldos-tarjetas" className="fin-grupo-titulo">
                Tarjetas de crédito
              </h3>
              {tarjetas.map((t) => campo(t, DEUDA))}
            </div>
          )}
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
          <div className="actions">
            <button type="button" className="secondary" onClick={close}>
              Cancelar
            </button>
            <button className="primary">Guardar saldos</button>
          </div>
        </fieldset>
      </form>
    </Modal>
  )
}

type Pago = Omit<ReturnType<typeof proximosPagos>[number], 'monto' | 'avisos'> & {
  monto: bigint | null
  avisos: number | null
}

const diaMes = (f: string) =>
  new Date(f + 'T12:00:00Z').toLocaleDateString('es-MX', {
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  })
const avisosTexto = (n: number) => (n === 1 ? '1 aviso' : n + ' avisos')

// One line per card: what to pay (an estimate from the phone notices, or what
// the owner wrote down from the bank) and when. Shared by Finanzas and Inicio.
// Pass the cards through `pagosVisibles`: without loaded notices (monto null)
// only the due date is shown. With `anotar`, each card offers «Anotar lo de mi
// próximo pago».
export function TarjetasLista({ pagos, anotar }: { pagos: Pago[]; anotar?: (tarjetaId: string) => void }) {
  return (
    <ul className="tarjetas">
      {pagos.map((p) => {
        const chip = chipVencimiento(p.dias)
        return (
          <li key={p.tarjeta.id}>
            <div>
              <span className="banco-linea">
                <InsigniaBanco banco={bancoDe(p.tarjeta.institucion)} />
                <b>
                  {p.tarjeta.nombre}
                  {p.tarjeta.terminacion && <small> ·· {p.tarjeta.terminacion}</small>}
                </b>
              </span>
              {p.monto === null || p.sinDatos ? (
                <>
                  <span className="fin-line">{fechaPago(p)}</span>
                  {p.monto !== null && <small className="help">{SIN_MONTO}</small>}
                </>
              ) : p.capturado ? (
                <>
                  <span className="fin-line pago-monto">
                    <span>
                      Pagar{' '}
                      <b className="num">
                        {p.estado === 'capturado' ? '' : '~'}
                        {mxn(p.monto)}
                      </b>{' '}
                      {cuandoPagar(p)}
                    </span>
                    <span className={'chip ' + CHIP_ESTADO[p.estado]}>{p.estado}</span>
                  </span>
                  {p.estado === 'estimado' && (
                    <small className="help">Partiendo de lo que anotaste el {diaMes(p.capturado.fecha)}.</small>
                  )}
                </>
              ) : p.soloManual ? (
                <>
                  <span className="fin-line pago-monto">
                    <span>
                      Pagar <b className="num">~{mxn(p.monto)}</b> {cuandoPagar(p)}
                    </span>
                    <span className={'chip ' + CHIP_ESTADO.estimado}>estimado</span>
                  </span>
                  <small className="help">{SOLO_MANUAL}</small>
                </>
              ) : (
                <>
                  <span className="fin-line">
                    Pagar <b className="num">~{mxn(p.monto)}</b> {cuandoPagar(p)}
                  </span>
                  <small className="help">Estimado según {avisosTexto(p.avisos ?? 0)}</small>
                </>
              )}
              {p.monto !== null && p.dias < 0 && (
                <small className="help">Si ya la pagaste, no me llegó el aviso del pago.</small>
              )}
              {p.monto !== null && p.sinAviso !== null && (
                <small className="help">
                  De este pago, ~{mxn(p.sinAviso)} no corresponde a compras con aviso ni a compras a meses
                  registradas: pueden ser mensualidades sin registrar o compras sin aviso.
                </small>
              )}
              {anotar && (
                <button
                  className="secondary tarjeta-anotar"
                  aria-label={'Anotar lo de mi próximo pago de ' + p.tarjeta.nombre}
                  onClick={() => anotar(p.tarjeta.id)}
                >
                  Anotar lo de mi próximo pago
                </button>
              )}
            </div>
            {chip && <span className={'chip ' + (p.dias < 0 ? 'bad' : 'warn')}>{chip}</span>}
          </li>
        )
      })}
    </ul>
  )
}

function TarjetasCard({
  pagos,
  ayuda,
  state,
  error,
  recargar,
  anotar,
}: {
  pagos: ReturnType<typeof proximosPagos>
  ayuda: string | null
  state: 'cargando' | 'listo' | 'error'
  error: string
  recargar: () => void
  anotar: (tarjetaId: string) => void
}) {
  const estado = mensajeAvisos(state, error)
  return (
    <section className="card fin-card fin-wide" aria-labelledby="fin-tarjetas">
      <h2 id="fin-tarjetas">
        <CreditCard size={18} />
        Tarjetas
      </h2>
      {pagos.length > 0 && <TarjetasLista pagos={pagosVisibles(pagos, state)} anotar={anotar} />}
      {ayuda && <p className="hint">{ayuda}</p>}
      {pagos.length > 0 && state === 'cargando' && (
        <p className="hint" role="status">
          {estado}
        </p>
      )}
      {pagos.length > 0 && state === 'error' && (
        <p className="error" role="alert">
          {estado}{' '}
          <button className="secondary" onClick={recargar}>
            Reintentar
          </button>
        </p>
      )}
    </section>
  )
}

function RepartoDialog({
  finanzas,
  store,
  close,
}: {
  finanzas: Datos
  store: (cambio: Cambio) => Promise<void>
  close: () => void
}) {
  const destinos = finanzas.cuentas.filter((c) => c.tipo !== 'tarjeta')
  const [textos, setTextos] = useState<Record<string, string>>(() =>
    Object.fromEntries((finanzas.reparto ?? []).map((r) => [r.cuentaId, String(r.porcentaje)])),
  )
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  const reparto: Reparto = destinos
    .filter((c) => (textos[c.id] ?? '').trim() !== '')
    .map((c) => ({ cuentaId: c.id, porcentaje: Number(textos[c.id]) }))
  const suma = reparto.reduce((n, r) => n + (Number.isFinite(r.porcentaje) ? r.porcentaje : 0), 0)
  async function guardar(e: FormEvent) {
    e.preventDefault()
    const problema = repartoError(reparto, finanzas.cuentas)
    if (problema) return setError(problema)
    setBusy(true)
    setError('')
    try {
      await store((f) => conReparto(f, reparto))
      close()
    } catch (err) {
      setError(message(err))
      setBusy(false)
    }
  }
  async function quitar() {
    setBusy(true)
    setError('')
    try {
      await store((f) => conReparto(f, null))
      close()
    } catch (err) {
      setError(message(err))
      setBusy(false)
    }
  }
  return (
    <Modal title="Reparto de tus ingresos" close={close} locked={busy}>
      <form onSubmit={guardar}>
        <fieldset disabled={busy} className="fin-form">
          <p className="hint">
            Del dinero que entra cada mes, después de impuestos, ¿qué porcentaje
            va a cada cuenta o apartado? Deja vacío lo que no recibe nada. Debe
            sumar 100.
          </p>
          {destinos.map((c) => (
            <label key={c.id}>
              <span>
                {c.nombre}
                {c.institucion && <small className="fin-inst"> · {c.institucion}</small>}
              </span>
              <input
                type="number"
                min={0}
                max={100}
                step={1}
                inputMode="numeric"
                placeholder="0"
                value={textos[c.id] ?? ''}
                onChange={(e) => {
                  setTextos((t) => ({ ...t, [c.id]: e.target.value }))
                  setError('')
                }}
              />
            </label>
          ))}
          <p className="fin-line" aria-live="polite">
            Suma: <b className="num">{suma} %</b>
          </p>
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
          <div className="actions">
            {finanzas.reparto && (
              <button type="button" className="secondary" onClick={() => void quitar()}>
                Quitar reparto
              </button>
            )}
            <button type="button" className="secondary" onClick={close}>
              Cancelar
            </button>
            <button className="primary">Guardar reparto</button>
          </div>
        </fieldset>
      </form>
    </Modal>
  )
}

// `mensaje` comes from `cargaSobres`: it names which load failed and why.
function EstadoAvisos({ state, mensaje }: { state: 'cargando' | 'error'; mensaje: string }) {
  return state === 'cargando' ? (
    <p className="quiet" role="status">
      {mensaje}
    </p>
  ) : (
    <p className="error" role="alert">
      {mensaje}
    </p>
  )
}

function SobresCard({
  sobres,
  mes,
  configurar,
  carga,
}: {
  sobres: ReturnType<typeof sobresDelMes>
  mes: string
  configurar: () => void
  carga: ReturnType<typeof cargaSobres>
}) {
  const { state } = carga
  const liq = state === 'listo' ? sobres.liquidez : null
  if (state !== 'listo')
    return (
      <section className="card fin-card fin-wide" aria-labelledby="fin-sobres">
        <h2 id="fin-sobres">
          <PiggyBank size={18} />
          Sobres · {monthName(mes)}
        </h2>
        <EstadoAvisos state={state} mensaje={carga.mensaje} />
      </section>
    )
  return (
    <section className="card fin-card fin-wide" aria-labelledby="fin-sobres">
      <h2 id="fin-sobres">
        <PiggyBank size={18} />
        Sobres · {monthName(mes)}
      </h2>
      <dl className="sobres-resumen">
        <div>
          <dt>Entró</dt>
          <dd className="num">{mxn(sobres.ingresos)}</dd>
        </div>
        <div>
          <dt>Impuestos</dt>
          <dd className="num">
            {sobres.impuestosSinCalcular ? 'Impuestos sin calcular' : mxn(sobres.impuestos)}
          </dd>
        </div>
        <div>
          <dt>A repartir</dt>
          <dd className="num">{mxn(sobres.aRepartir)}</dd>
        </div>
      </dl>
      {sobres.sinRegla ? (
        <button className="secondary" onClick={configurar}>
          Configura tu reparto
        </button>
      ) : (
        <>
          <ul className="sobres-cuentas">
            {sobres.porCuenta.map((p) => (
              <li key={p.cuentaId}>
                <span>{p.nombre}</span>
                <span>
                  Debió ir <b className="num">{mxn(p.debioIr)}</b>
                </span>
              </li>
            ))}
            <li>
              <span>Sin identificar</span>
              <span>
                Traspasos del mes <b className="num">{mxn(sobres.sinIdentificar)}</b>
              </span>
            </li>
          </ul>
          <button className="secondary" onClick={configurar}>
            Editar reparto
          </button>
        </>
      )}
      {liq ? (
        <p className="fin-line">
          Liquidez:{' '}
          <span className={'chip ' + (liq.tono === 'Falta dinero' ? 'bad' : liq.tono === 'Sobra dinero' ? 'good' : 'plain')}>
            {liq.tono}
          </span>{' '}
          <b className="num">{mxn(liq.monto)}</b>
          <small className="help">
            {' '}
            Lo asignado a tu cuenta de operación ({mxn(liq.asignado)}) menos ~{mxn(sobres.gastosTarjeta)} de
            tarjetas, estimado según {avisosTexto(sobres.avisosTarjeta)}.
          </small>
        </p>
      ) : (
        <p className="hint">{sobres.liquidezAyuda}</p>
      )}
    </section>
  )
}

function GastosCard({
  data,
  mes,
  carga,
}: {
  data: { categoria: string; monto: number }[]
  mes: string
  carga: ReturnType<typeof cargaSobres>
}) {
  const { state } = carga
  return (
    <section className="card fin-wide" aria-labelledby="fin-categorias">
      <h2 id="fin-categorias">Gastos por categoría</h2>
      <p className="sub">{monthLabel(mes)} · de los avisos del celular</p>
      {state !== 'listo' ? (
        <EstadoAvisos state={state} mensaje={carga.mensaje} />
      ) : data.length ? (
        <Suspense fallback={<div className="g-skel tall" />}>
          <GastosCategoria data={data} />
        </Suspense>
      ) : (
        <p className="quiet">Sin gastos en los avisos de este mes.</p>
      )}
    </section>
  )
}

// El calendario tipo GitHub con los avisos ya cargados; mientras cargan o si
// fallan, el mismo aviso que «Gastos por categoría».
function CalendarioCard({
  cal,
  cuentas,
  carga,
}: {
  cal: Calendario
  cuentas: Cuenta[]
  carga: ReturnType<typeof cargaSobres>
}) {
  const { state } = carga
  return (
    <section className="card fin-wide" aria-labelledby="fin-calendario">
      <h2 id="fin-calendario">Tus gastos por día</h2>
      <p className="sub">Un año de gastos de los avisos del celular, los pagos que vienen y los cortes de tus tarjetas</p>
      {state !== 'listo' ? (
        <EstadoAvisos state={state} mensaje={carga.mensaje} />
      ) : (
        <CalendarioGastos cal={cal} cuentas={cuentas} />
      )}
    </section>
  )
}

// «¿Vas para arriba?»: el flujo libre del negocio de los últimos 12 meses con
// su tendencia. Usa las filas de `useFlujo` directamente, sin `conLibro`:
// Finanzas no tiene las filas del libro.
// `memo`: su único dato es `mes`; reordenar cuentas no la vuelve a calcular.
const VasParaArribaCard = memo(function VasParaArribaCard({ mes }: { mes: string }) {
  const flujo = useFlujo(mes, 0)
  const listoFlujo = flujo.state === 'listo'
  const v = useMemo(
    () => (listoFlujo ? vasParaArriba(flujo.rows, flujo.receipts, mes) : null),
    [listoFlujo, flujo.rows, flujo.receipts, mes],
  )
  const datos = useMemo(
    () =>
      v?.puntos.map((p) => ({
        mes: p.mes,
        libre: pesos(p.libre),
        enCurso: p.enCurso,
        tendencia: p.tendencia === null ? null : pesos(p.tendencia),
      })) ?? [],
    [v],
  )
  const nota = v ? notaExcluidas(v.excluded) : null
  return (
    <section className="card fin-wide" aria-labelledby="fin-tendencia">
      <h2 id="fin-tendencia">
        <TrendingUp size={18} />
        ¿Vas para arriba?
      </h2>
      <p className="sub">Flujo libre de tu negocio por mes: cobrado − proveedores − extranjero − SAT, con IVA</p>
      {flujo.state === 'error' ? (
        <div className="g-error">
          <p role="alert">{flujo.error}</p>
          <button className="secondary" onClick={flujo.retry}>
            Reintentar
          </button>
        </div>
      ) : !v ? (
        <div className="g-skel tall" role="status" aria-label="Calculando flujo libre" />
      ) : v.puntos.length === 0 ? (
        <p className="quiet">Sin cobros ni pagos de facturas en los últimos 12 meses.</p>
      ) : (
        <>
          {v.frase ? (
            <p className="tendencia-frase">{v.frase}</p>
          ) : (
            <p className="quiet">Con 3 meses cerrados verás hacia dónde va tu flujo libre.</p>
          )}
          <Suspense fallback={<div className="g-skel tall" />}>
            <FlujoTendencia data={datos} />
          </Suspense>
          <p className="hint">La tendencia solo usa meses cerrados; el mes en curso no entra.</p>
          {nota && <p className="hint">{nota}</p>}
        </>
      )}
    </section>
  )
})


export function Finanzas({
  settings,
  saved,
  enfocar,
  enfocado,
}: {
  settings: Settings
  saved: (s: Settings) => void
  // El pendiente de cajita que pidió la notificación (`?pendiente=`); al
  // atenderlo se avisa con `enfocado`, una sola vez.
  enfocar?: string
  enfocado?: () => void
}) {
  const finanzas = settings.finanzas
  const mes = today().slice(0, 7)
  const [editing, setEditing] = useState<Cuenta | 'nueva' | null>(null),
    [saldos, setSaldos] = useState(false),
    [repartiendo, setRepartiendo] = useState(false),
    [msiDe, setMsiDe] = useState<string | null>(null),
    [pagoDe, setPagoDe] = useState<string | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    // El error de un reordenamiento sale junto al mapa de cuentas, donde el
    // dueño ve la tarjeta regresar a su lugar (en celular, el de arriba no se ve).
    [errorOrden, setErrorOrden] = useState('')
  // Si el aviso quedó fuera de la pantalla (una tarjeta abajo en el mapa), se
  // desplaza lo justo para verlo.
  const alertaOrden = useRef<HTMLParagraphElement>(null)
  useEffect(() => {
    if (errorOrden) alertaOrden.current?.scrollIntoView({ block: 'nearest' })
  }, [errorOrden])
  // Los cambios se guardan en cola, uno tras otro (`colaCambios.ts`): al
  // reordenar, la cuenta se mueve en pantalla al instante y el guardado va
  // detrás. `vista` es lo que se ve ahora, por si un clic llega antes de que
  // React vuelva a pintar. La cola es una sola para todas las instancias
  // (`colaFinanzas`, compartida con App e Inicio): si el dueño sale y vuelve
  // con guardados en curso, los nuevos esperan a los viejos y sus resultados
  // se pintan aquí. Al desmontarse se desconecta y lo que vuelva llega a App.
  const vista = useRef(settings)
  const guardarVista = useRef(saved)
  useLayoutEffect(() => {
    vista.current = settings
    guardarVista.current = saved
  }, [settings, saved])
  useLayoutEffect(
    () =>
      colaFinanzas.conectar({
        leer: () => vista.current,
        mostrar: (s) => {
          vista.current = s
          guardarVista.current(s)
        },
      }),
    [],
  )
  const cola = colaFinanzas.cola
  const hoy = today()
  // Los cálculos se memorizan por sus entradas: abrir un diálogo o mostrar un
  // error no los repite. Reordenar sí cambia `finanzas` y los repite (unos ms).
  const r = useMemo(() => resumen(finanzas, mes), [finanzas, mes])
  // Una sola fuente de avisos (13 meses, o 14 si la primera semana del
  // calendario empieza un mes antes) para tarjetas, sobres, gastos, calendario,
  // deuda y saldos estimados: el emparejamiento es el mismo en todas partes.
  // Un saldo anterior a `desde` queda "estimado sin ajustes anteriores".
  const desde = [mesMenos(mes, 12), mesInicialAvisos(hoy)].sort()[0]
  const mov = useMovimientosRango(desde, mes, settings)
  // Contestar un pendiente de cajita o anotar un gasto cambia los avisos que la
  // lista Movimientos de abajo carga por su cuenta: esta señal la hace recargar.
  const [contestadas, setContestadas] = useState(0)
  // «Agregar gasto» del título: recarga los avisos de arriba y la lista de abajo.
  const agregar = useAgregarGasto(finanzas.cuentas, () => {
    mov.recargar()
    setContestadas((n) => n + 1)
  })
  // Los préstamos que hizo el dueño («Te deben»): su sección, la línea aparte
  // en `DeboCard` (nunca en Tengo ni en Neto) y sus pagos en el calendario.
  const prest = usePrestamos()
  const teDeben = useMemo(
    () => prest.prestamos.reduce((s, p) => s + estadoPrestamo(p, hoy).teDeben, 0n),
    [prest.prestamos, hoy],
  )
  const listo = mov.state === 'listo'
  const movs = mov.movimientos
  const enc = useMemo(() => encabezado(finanzas, movs, hoy, desde), [finanzas, movs, hoy, desde])
  const est = useMemo(() => estimados(finanzas, movs, hoy, desde), [finanzas, movs, hoy, desde])
  // Las cuentas cuyo saldo estimado ya alcanzó su tope de rendimiento.
  const enTope = useMemo(() => enSuTope(finanzas.cuentas, est), [finanzas.cuentas, est])
  // Los avisos de cajita sin contestar, y la última cajita que el dueño usó.
  const pendientes = useMemo(
    () => (listo ? pendientesCajita(movs, finanzas, hoy) : []),
    [listo, movs, finanzas, hoy],
  )
  const ultimaCajita = useMemo(
    () =>
      movs
        .filter((m) => m.clase === 'cajita' && m.cajita)
        .sort((a, b) => (a.fecha < b.fecha ? 1 : a.fecha > b.fecha ? -1 : 0))[0]?.cajita,
    [movs],
  )
  // El enlace se atiende cuando los avisos ya cargaron: se enfoca el
  // formulario del pendiente o se avisa que ya está registrado.
  const [destacado, setDestacado] = useState<string | null>(null),
    [registrado, setRegistrado] = useState(false)
  const conAviso = pendientes.filter((m) => mov.avisos.some((a) => a.id === m.id))
  useEffect(() => {
    if (!listo || !enfocar) return
    if (destinoPendiente(enfocar, conAviso) === 'enfocar') {
      setDestacado(enfocar)
      setRegistrado(false)
    } else {
      setDestacado(null)
      setRegistrado(true)
    }
    enfocado?.()
    // Solo cuando llega el enlace o terminan de cargar los avisos.
  }, [listo, enfocar])
  const msiTarjeta = finanzas.cuentas.find((c) => c.id === msiDe && c.tipo === 'tarjeta') ?? null
  const pagoTarjeta =
    finanzas.cuentas.find(
      (c) => c.id === pagoDe && c.tipo === 'tarjeta' && c.corte !== undefined && c.limite !== undefined,
    ) ?? null
  const deudas = useMemo(() => new Map(enc.tarjetas.map((d) => [d.tarjeta.id, d])), [enc])
  const impuestosDesactualizado =
    listo && finanzas.cuentas.some((c) => c.impuestos && est.get(c.id)?.estado === 'desactualizado')
  const pago = useProximoPago(settings)
  const impuestos = pago.summary.total
  const sobres = useMemo(
    () =>
      sobresDelMes({
        cuentas: finanzas.cuentas,
        reparto: finanzas.reparto,
        movs,
        mes,
        hoy,
        impuestos,
      }),
    [finanzas.cuentas, finanzas.reparto, movs, mes, hoy, impuestos],
  )
  // Las filas de cada tarjeta y «Por pagar en <mes>»: una tarjeta vencida sin
  // pagar sigue con su pago vencido (`pagosAlDia`).
  const tarjetasAlDia = useMemo(
    () => pagosAlDia(sobres.tarjetas, finanzas.cuentas, movs, hoy),
    [sobres.tarjetas, finanzas.cuentas, movs, hoy],
  )
  const porPagar = useMemo(
    () => pagosParaElMes(tarjetasAlDia, finanzas.cuentas, movs, hoy),
    [tarjetasAlDia, finanzas.cuentas, movs, hoy],
  )
  const cargaDeSobres = cargaSobres(mov, pago)
  const cargaDeGastos = cargaSobres(mov, { state: 'listo', error: '' })
  const gastos = useMemo(
    () =>
      resumenMovimientos(movs, mes).porCategoria.map((c) => ({
        categoria: c.categoria,
        monto: pesos(c.monto),
      })),
    [movs, mes],
  )
  const serie = useMemo(
    () =>
      evolucion(finanzas, desdePrimerSaldo(finanzas, lastMonths(mes, 12))).map((s) => ({
        mes: s.mes,
        total: pesos(s.total),
      })),
    [finanzas, mes],
  )
  // Las marcas del SAT esperan a que se sepa si su acuse ya está pagado. Un
  // periodo de tarjeta ya pagado o sin compras (monto 0, el mismo criterio que
  // «Por pagar en <mes>») no se marca.
  const fechaAlta = settings.fechaAlta
  const { state: pagoState, month: pagoMes, receipt: pagoAcuse, reason: pagoMotivo } = pago
  const cal = useMemo(
    () =>
      calendario({
        hoy,
        movs,
        cargadoDesde: desde + '-01',
        cuentas: finanzas.cuentas,
        sinPago: periodosSinPago(sobres.tarjetas),
        prestamos: prest.prestamos,
        sat:
          pagoState === 'listo'
            ? {
                month: pagoMes,
                receipt: pagoAcuse,
                fechaAlta,
                total: impuestos,
                motivo: pagoMotivo,
              }
            : null,
      }),
    [hoy, movs, desde, finanzas.cuentas, sobres.tarjetas, prest.prestamos, pagoState, pagoMes, pagoAcuse, fechaAlta, impuestos, pagoMotivo],
  )
  // Each change is applied to the finanzas stored now (see `saveFinanzas`),
  // after the ones already in the queue; the queue shows what was saved.
  async function store(cambio: Cambio) {
    await cola.encolar(() => saveFinanzas(cambio))
  }
  // The account was deleted in another session: close the form, reload the
  // list and say so.
  async function borrada(aviso: string) {
    setEditing(null)
    setError('')
    try {
      await cola.encolar(loadSettings)
      setError(aviso)
    } catch (e) {
      setError('Esta cuenta se borró en otra sesión. No pude actualizar la lista: ' + message(e))
    }
  }
  async function borradaMsi(aviso: string) {
    setMsiDe(null)
    await borrada(aviso)
  }
  async function borradaPago(aviso: string) {
    setPagoDe(null)
    await borrada(aviso)
  }
  // Reordena dentro del grupo: la cuenta se mueve en pantalla al instante y el
  // guardado (sobre lo guardado, en cola) va detrás, sin `busy`: se puede
  // seguir moviendo mientras guarda. Si la cuenta se borró en otra sesión,
  // recarga y avisa como al editar; si el guardado falla, la cuenta vuelve a
  // su lugar, se avisa y se recarga lo guardado.
  async function mover(c: Cuenta, destino: Destino) {
    const paso: Cambio = (f) => moverCuenta(f, c.id, destino)
    setErrorOrden('')
    try {
      // Si en pantalla no cambia nada, no hay nada que guardar.
      const f = vista.current.finanzas
      if (paso(f) === f) return
    } catch {
      // La cuenta ya no está en pantalla: el guardado lo dirá.
    }
    try {
      await cola.encolar(
        () => saveFinanzas(paso),
        (s) => ({ ...s, finanzas: paso(s.finanzas) }),
      )
    } catch (e) {
      if (e instanceof CuentaBorrada) {
        try {
          await cola.encolar(loadSettings)
          setErrorOrden(e.message)
        } catch (e2) {
          setErrorOrden('Esta cuenta se borró en otra sesión. No pude actualizar la lista: ' + message(e2))
        }
      } else {
        setErrorOrden('No pude guardar el nuevo orden; la cuenta volvió a su lugar. ' + message(e))
        await cola.encolar(loadSettings).catch(() => undefined)
      }
    }
  }
  // La fecha de pago de cada tarjeta solo depende de su corte y su límite.
  const pagos = useMemo(
    () => new Map(proximosPagos(finanzas.cuentas, [], hoy).map((p) => [p.tarjeta.id, p])),
    [finanzas.cuentas, hoy],
  )
  async function borrar(c: Cuenta, apartados: number) {
    if (
      !window.confirm(avisoBorrar(finanzas, c, apartados))
    )
      return
    setBusy(true)
    setError('')
    try {
      await store((f) => sinCuenta(f, c.id))
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(false)
    }
  }
  // Cuentas y apartados muestran su saldo estimado (o el capturado) con chip;
  // las tarjetas, su deuda. Mientras cargan los avisos, solo lo capturado.
  const saldoFila = (c: Cuenta) => {
    const ultimo = ultimoSaldo(c, mes)
    if (!listo) return <b className="num">{ultimo ? mxn(units(ultimo.monto)) : '—'}</b>
    const calculado: { monto: bigint | null; estado: Estimado['estado'] | 'sinCaptura' } | undefined =
      c.tipo === 'tarjeta' ? deudas.get(c.id) : est.get(c.id)
    if (!calculado || calculado.monto === null || calculado.estado === 'sinCaptura')
      return <b className="num">—</b>
    return (
      <>
        <b className="num">{mxn(calculado.monto)}</b>
        <span className={'chip ' + CHIP_ESTADO[calculado.estado]}>{calculado.estado}</span>
      </>
    )
  }
  const fila = (c: Cuenta, apartados: number, orden?: ReactNode) => {
    const ultimo = ultimoSaldo(c, mes)
    const e = listo ? est.get(c.id) : undefined
    const pago = pagos.get(c.id)
    const aMeses = listo ? deudas.get(c.id)?.aMeses : undefined
    const conIntereses = listo ? deudas.get(c.id)?.conIntereses : undefined
    const banco = bancoDeCuenta(c, finanzas.cuentas)
    return (
      <div className="fin-row">
        <div className="fin-name">
          <span className="banco-linea">
            <InsigniaBanco banco={banco} />
            <b>{c.nombre}</b>
          </span>
          <small>
            {!banco && c.institucion && c.institucion + ' · '}
            {c.tipo === 'tarjeta'
              ? 'Corte día ' + (c.corte ?? '—') + ' · pago día ' + (c.limite ?? '—') + notaPrimerCorte(c, hoy)
              : ultimo
                ? monthLabel(ultimo.mes) + ', capturado el ' + fullDate(ultimo.fecha)
                : 'Sin saldo todavía'}
          </small>
          {c.rendimiento !== undefined && (
            <small className="fin-rendimiento">
              {c.rendimiento}% anual
              {c.tope !== undefined && ' hasta ' + mxn(units(c.tope))}
              {e && e.rendimientoMes > 0n && ' · +' + mxn(e.rendimientoMes) + ' este mes'}
              {listo && enTope.has(c.id) && <span className="chip plain">En su tope</span>}
            </small>
          )}
          {pago && <small>Pagar antes del {diaMes(pago.fechaLimite)}</small>}
          {c.tipo === 'tarjeta' && !!c.msi?.length && (
            <small>
              {c.msi.length === 1 ? '1 compra a meses' : c.msi.length + ' compras a meses'}
              {aMeses !== undefined && aMeses > 0n && ' · ' + mxn(aMeses) + ' por facturar'}
              {conIntereses !== undefined &&
                conIntereses.faltan > 0n &&
                ' · faltan ' + mxn(conIntereses.faltan) + ' con intereses (~' + mxn(conIntereses.intereses) + ' de intereses)'}
            </small>
          )}
          {e?.enCero && <small className="fin-aviso">Actualiza el saldo de {c.nombre}</small>}
          {e && e.estado !== 'capturado' && notaDebito(c) && (
            <small className="fin-nota-debito">{notaDebito(c)}</small>
          )}
          {listo && (c.tipo === 'tarjeta' ? deudas.get(c.id) : e)?.sinAjustesAnteriores && (
            <small>{SIN_AJUSTES}</small>
          )}
          {(c.tipo !== 'cuenta' || c.impuestos || c.operacion) && (
            <span className="fin-chips">
              {c.tipo === 'apartado' && <span className="chip brand">Apartado</span>}
              {c.tipo === 'tarjeta' && <span className="chip brand">Tarjeta</span>}
              {c.impuestos && <span className="chip good">Para impuestos</span>}
              {c.operacion && <span className="chip good">De operación</span>}
            </span>
          )}
        </div>
        <div className="fin-saldo">{saldoFila(c)}</div>
        <div className="fin-actions">
          {orden}
          <button
            className="icon"
            aria-label={'Editar ' + c.nombre}
            title="Editar"
            disabled={busy}
            onClick={() => setEditing(c)}
          >
            <Pencil size={16} />
          </button>
          <button
            className="icon"
            aria-label={'Borrar ' + c.nombre}
            title="Borrar"
            disabled={busy}
            onClick={() => void borrar(c, apartados)}
          >
            <Trash2 size={16} />
          </button>
        </div>
      </div>
    )
  }
  return (
    <div className="finanzas">
      <div className="page-title fin-title">
        <h1>Finanzas</h1>
        {finanzas.cuentas.length > 0 && (
          <div className="fin-title-acciones">
            {/* La acción de todos los días va primero. */}
            {agregar.puede && <BotonAgregarGasto abrir={agregar.abrir} />}
            <button className="secondary" disabled={busy} onClick={() => setSaldos(true)}>
              <RefreshCw size={16} />
              Actualizar saldos
            </button>
          </div>
        )}
      </div>
      <p className="hint fin-ayuda">
        Escribe el saldo que ves en la app de tu banco. miconta no se conecta a
        tus bancos ni te pide tus claves. Solo pesos mexicanos por ahora.
      </p>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {registrado && (
        <p role="status" className="notice">
          Ese movimiento ya está registrado.
        </p>
      )}
      {agregar.aviso && (
        <p role="status" className="notice">
          {agregar.aviso.texto}
        </p>
      )}
      {finanzas.cuentas.length === 0 ? (
        <section className="card empty">
          <span className="empty-icon">
            <Wallet size={30} />
          </span>
          <h3>Agrega tu primera cuenta</h3>
          <p>
            Tus cuentas de banco y tus apartados o cajitas, con el saldo que
            ves en cada una.
          </p>
          <button className="primary" onClick={() => setEditing('nueva')}>
            <Plus size={16} />
            Agregar cuenta
          </button>
        </section>
      ) : (
        <div className="fin-grid">
          <PendientesCajita
            pendientes={pendientes}
            avisos={mov.avisos}
            cajitas={cajitasNu(finanzas)}
            enTope={enTope}
            ultimaCajita={ultimaCajita}
            enfocar={destacado ?? undefined}
            cambio={() => {
              mov.recargar()
              setContestadas((n) => n + 1)
            }}
          />
          <section className="card fin-card" aria-labelledby="fin-total">
            <h2 id="fin-total">
              <Wallet size={18} />
              Total
            </h2>
            <div className="fin-amount num">{mxn(r.total)}</div>
            <p className="fin-line">{monthLabel(mes)}</p>
            {r.sinSaldo > 0 && (
              <p className="hint">{cuentas(r.sinSaldo)} sin saldo todavía</p>
            )}
          </section>
          <section className="card fin-card" aria-labelledby="fin-apartados">
            <h2 id="fin-apartados">
              <PiggyBank size={18} />
              En apartados
            </h2>
            <div className="fin-amount num">{mxn(r.apartados)}</div>
            <p className="fin-line">Cajitas y apartados, ya incluidos en el total</p>
          </section>
          <ImpuestosCard settings={settings} impuestos={r.impuestos} desactualizado={impuestosDesactualizado} />
          <DeboCard
            datos={enc}
            pagos={tarjetasAlDia}
            porPagar={porPagar}
            carga={{ state: mov.state, error: mov.error }}
            abrirMsi={setMsiDe}
            vsMesPasado={textoNetoVsMesPasado(netoVsMesPasado(finanzas, mes))}
            teDeben={teDeben}
          />
          <PrestamosCard
            prestamos={prest.prestamos}
            estado={prest.estado}
            error={prest.error}
            cuentas={finanzas.cuentas}
            guardar={prest.guardar}
            hoy={hoy}
            recargar={prest.recargar}
            avisosCambiaron={() => {
              mov.recargar()
              setContestadas((n) => n + 1)
            }}
          />
          <CalendarioCard cal={cal} cuentas={finanzas.cuentas} carga={cargaDeGastos} />
          <TarjetasCard
            pagos={tarjetasAlDia}
            ayuda={ayudaTarjetas(finanzas.cuentas)}
            state={mov.state}
            error={mov.error}
            recargar={mov.recargar}
            anotar={setPagoDe}
          />
          <SobresCard
            sobres={sobres}
            mes={mes}
            configurar={() => setRepartiendo(true)}
            carga={cargaDeSobres}
          />
          <GastosCard data={gastos} mes={mes} carga={cargaDeGastos} />
          <VasParaArribaCard mes={mes} />
          <section className="card fin-wide" aria-labelledby="fin-evolucion">
            <h2 id="fin-evolucion">Evolución del total</h2>
            <p className="sub">Hasta 12 meses; en un mes sin saldo se usa el último de cada cuenta</p>
            {serie.length ? (
              <Suspense fallback={<div className="g-skel tall" />}>
                <Evolucion data={serie} />
              </Suspense>
            ) : (
              <p className="quiet">Aún no hay saldos. Usa «Actualizar saldos».</p>
            )}
          </section>
          <section className="card fin-wide" aria-labelledby="fin-cuentas">
            <div className="fin-head">
              <h2 id="fin-cuentas">Cuentas</h2>
              <button className="secondary" disabled={busy} onClick={() => setEditing('nueva')}>
                <Plus size={16} />
                Agregar cuenta
              </button>
            </div>
            {errorOrden && (
              <p role="alert" className="error" ref={alertaOrden}>
                {errorOrden}
              </p>
            )}
            <MapaCuentas finanzas={finanzas} busy={busy} tarjeta={fila} mover={mover} />
          </section>
        </div>
      )}
      {/* A correction also reloads the notices behind Debo, saldos, Sobres, Tarjetas and Gastos.
          Un cambio en la lista (otro gasto, una corrección, un borrado) deja
          viejo el «Gasto anotado» del título: se quita. */}
      <Movimientos
        settings={settings}
        saved={saved}
        cambio={() => {
          mov.recargar()
          agregar.limpiarAviso()
        }}
        cuentas={finanzas.cuentas}
        enTope={enTope}
        recarga={contestadas}
        prestamos={prest.estado === 'listo' ? prest.prestamos : []}
        guardarPrestamo={prest.guardar}
      />
      {editing && (
        <CuentaDialog
          finanzas={finanzas}
          cuenta={editing === 'nueva' ? null : editing}
          store={store}
          close={() => setEditing(null)}
          borrada={borrada}
        />
      )}
      {msiTarjeta && (
        <MsiDialog
          tarjeta={msiTarjeta}
          finanzas={finanzas}
          movimientos={mov.movimientos}
          store={store}
          close={() => setMsiDe(null)}
          borrada={borradaMsi}
        />
      )}
      {pagoTarjeta && (
        <PagoDialog tarjeta={pagoTarjeta} store={store} close={() => setPagoDe(null)} borrada={borradaPago} />
      )}
      {repartiendo && (
        <RepartoDialog finanzas={finanzas} store={store} close={() => setRepartiendo(false)} />
      )}
      {saldos && (
        <SaldosDialog finanzas={finanzas} store={store} close={() => setSaldos(false)} />
      )}
      {agregar.dialogo}
    </div>
  )
}
