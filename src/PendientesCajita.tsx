import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { PiggyBank } from 'lucide-react'
import { corregirMovimiento, responderCajita } from './api'
import { cajitaYaIncluida, montoEditable, opcionesCajita, registroCajita } from './cajitas'
import { normalizarMonto, type Cuenta } from './finanzas'
import { fechaLarga } from './inicio'
import { message, today } from './model'
import { montoCajitaError, type Aviso, type Movimiento } from './movimientos'

// Un aviso de cajita de Nu trae el monto vacío: el dueño lo contesta (o corrige
// lo ya contestado) aquí. Lo usan la tarjeta Pendientes de Finanzas y el
// detalle del aviso en Movimientos. Guardar de nuevo reemplaza la respuesta.
const SIN_TOPE = new Set<string>()

export function RespuestaCajita({
  m,
  aviso,
  cajitas,
  enTope = SIN_TOPE,
  ultimaCajita,
  cambio,
  encabezado,
  guardarTexto = 'Guardar',
  nota = '',
  ocupado,
  bloqueado = false,
  destacado = false,
  campoId,
}: {
  m: Movimiento
  aviso: Aviso
  cajitas: Cuenta[]
  // Las cajitas que ya están en su tope (`enSuTope`): no reciben una entrada.
  enTope?: Set<string>
  ultimaCajita?: string
  cambio: () => void
  encabezado: ReactNode
  guardarTexto?: string
  // La nota escrita en el detalle: «No era de mis cajitas» la conserva.
  nota?: string
  ocupado?: (busy: boolean) => void
  // Otro formulario del mismo diálogo está guardando.
  bloqueado?: boolean
  // El pendiente que abrió la notificación: el cursor queda en Monto.
  destacado?: boolean
  campoId?: string
}) {
  const { opciones, inicial, ayuda, sinCajita } = opcionesCajita(m, cajitas, enTope, ultimaCajita)
  const [monto, setMonto] = useState(m.monto === null ? '' : montoEditable(m.monto)),
    [cuentaId, setCuentaId] = useState(inicial),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  const campo = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (!destacado) return
    campo.current?.focus()
    campo.current?.scrollIntoView({ block: 'center' })
  }, [destacado])
  async function hacer(accion: () => Promise<unknown>) {
    setBusy(true)
    ocupado?.(true)
    setError('')
    try {
      await accion()
      cambio()
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(false)
      ocupado?.(false)
    }
  }
  function guardar(e: FormEvent) {
    e.preventDefault()
    const normal = normalizarMonto(monto)
    const problema = montoCajitaError(normal)
    if (problema) return setError(problema)
    if (!cuentaId || opciones.find((o) => o.id === cuentaId)?.deshabilitada !== false)
      return setError('Elige la cajita.')
    void hacer(() => responderCajita(aviso, { monto: normal, cuentaId }))
  }
  const ignorar = nota.trim() ? { tipo: 'ignorado' as const, nota: nota.trim() } : { tipo: 'ignorado' as const }
  const avisoError = error && (
    <p role="alert" className="error">
      {error}
    </p>
  )
  const noEra = (
    <button
      type="button"
      className="secondary"
      onClick={() => void hacer(() => corregirMovimiento(aviso, ignorar))}
    >
      No era de mis cajitas
    </button>
  )
  // Sin cajitas registradas no se puede anotar el monto, pero el aviso se sigue
  // pudiendo ignorar (o eliminar desde el detalle).
  if (cajitas.length === 0)
    return (
      <fieldset disabled={busy || bloqueado} className="fin-form pend-caja">
        {encabezado}
        <p className="hint">Registra tus cajitas de Nu en Finanzas para poder anotar el monto.</p>
        {avisoError}
        <div className="actions">{noEra}</div>
      </fieldset>
    )
  const elegida = cajitas.find((c) => c.id === cuentaId)
  const registro = registroCajita(m, cajitas)
  return (
    <form onSubmit={guardar}>
      <fieldset disabled={busy || bloqueado} className="fin-form pend-caja">
        {encabezado}
        {registro && <p className="hint">{registro}</p>}
        <div className="two">
          <label>
            Monto
            <input
              id={campoId}
              ref={campo}
              inputMode="decimal"
              placeholder="1,000.50"
              value={monto}
              onChange={(e) => setMonto(e.target.value)}
            />
          </label>
          <label>
            Cajita
            <select value={cuentaId} onChange={(e) => setCuentaId(e.target.value)}>
              {sinCajita && <option value="">Ninguna disponible</option>}
              {opciones.map((o) => (
                <option key={o.id} value={o.id} disabled={o.deshabilitada}>
                  {o.texto}
                </option>
              ))}
            </select>
          </label>
        </div>
        {ayuda && <p className="hint">{ayuda}</p>}
        {elegida && cajitaYaIncluida(m, elegida, today()) && (
          <p className="hint">
            Este movimiento es de antes de tu último saldo capturado de {elegida.nombre} (o del
            mismo día), así que tu saldo ya lo incluye: el monto queda solo como registro.
          </p>
        )}
        {avisoError}
        <div className="actions">
          <button
            type="button"
            className="secondary"
            onClick={() => void hacer(() => responderCajita(aviso, { enSaldo: true }))}
          >
            Ya está en mi saldo
          </button>
          {noEra}
          <button className="primary" disabled={sinCajita}>
            {guardarTexto}
          </button>
        </div>
      </fieldset>
    </form>
  )
}

function Pendiente({
  m,
  aviso,
  cajitas,
  enTope,
  ultimaCajita,
  destacado,
  cambio,
}: {
  m: Movimiento
  aviso: Aviso
  cajitas: Cuenta[]
  enTope: Set<string>
  ultimaCajita?: string
  destacado: boolean
  cambio: () => void
}) {
  return (
    <li className={destacado ? 'pend-destacado' : undefined}>
      <RespuestaCajita
        m={m}
        aviso={aviso}
        cajitas={cajitas}
        enTope={enTope}
        ultimaCajita={ultimaCajita}
        cambio={cambio}
        destacado={destacado}
        campoId={'pend-' + m.id}
        encabezado={
          <>
            {destacado && <span className="chip brand">Este es el que tocaste</span>}
            <b>
            {m.direccion === 'salida' ? 'Sacaste dinero de' : 'Agregaste dinero a'} una cajita de Nu ·{' '}
              {fechaLarga(m.fecha)}
            </b>
          </>
        }
      />
    </li>
  )
}

export function PendientesCajita({
  pendientes,
  avisos,
  cajitas,
  enTope,
  ultimaCajita,
  enfocar,
  cambio,
}: {
  pendientes: Movimiento[]
  avisos: Aviso[]
  cajitas: Cuenta[]
  enTope: Set<string>
  ultimaCajita?: string
  // Id del pendiente que pidió la notificación.
  enfocar?: string
  cambio: () => void
}) {
  const filas = pendientes.flatMap((m) => {
    const aviso = avisos.find((a) => a.id === m.id)
    return aviso ? [{ m, aviso }] : []
  })
  if (filas.length === 0) return null
  return (
    <section className="card fin-card fin-wide" aria-labelledby="fin-pendientes">
      <h2 id="fin-pendientes">
        <PiggyBank size={18} />
        Pendientes
      </h2>
      <p className="hint">
        Nu avisó de estos movimientos de cajita sin decir cuánto. Escribe el monto para
        que tu saldo estimado los cuente.
      </p>
      <ul className="fin-list">
        {filas.map(({ m, aviso }) => (
          <Pendiente
            key={m.id}
            m={m}
            aviso={aviso}
            cajitas={cajitas}
            enTope={enTope}
            ultimaCajita={ultimaCajita}
            destacado={enfocar === m.id}
            cambio={cambio}
          />
        ))}
      </ul>
    </section>
  )
}
