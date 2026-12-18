import { useEffect, useRef, useState, type FormEvent } from 'react'
import { PiggyBank } from 'lucide-react'
import { corregirMovimiento, responderCajita } from './api'
import { normalizarMonto, type Cuenta } from './finanzas'
import { fechaLarga } from './inicio'
import { message } from './model'
import { montoCajitaError, type Aviso, type Movimiento } from './movimientos'

// Un aviso de cajita de Nu trae el monto vacío: el dueño lo contesta aquí.
function Pendiente({
  m,
  aviso,
  cajitas,
  ultimaCajita,
  destacado,
  cambio,
}: {
  m: Movimiento
  aviso: Aviso
  cajitas: Cuenta[]
  ultimaCajita?: string
  destacado: boolean
  cambio: () => void
}) {
  const [monto, setMonto] = useState(''),
    [cuentaId, setCuentaId] = useState(
      cajitas.some((c) => c.id === ultimaCajita) ? ultimaCajita! : (cajitas[0]?.id ?? ''),
    ),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  // El que abrió la notificación: se centra y el cursor queda en Monto.
  const campo = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (!destacado) return
    campo.current?.focus()
    campo.current?.scrollIntoView({ block: 'center' })
  }, [destacado])
  async function hacer(accion: () => Promise<unknown>) {
    setBusy(true)
    setError('')
    try {
      await accion()
      cambio()
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(false)
    }
  }
  function guardar(e: FormEvent) {
    e.preventDefault()
    const normal = normalizarMonto(monto)
    const problema = montoCajitaError(normal)
    if (problema) return setError(problema)
    if (!cuentaId) return setError('Elige la cajita.')
    void hacer(() => responderCajita(aviso, { monto: normal, cuentaId }))
  }
  return (
    <li className={destacado ? 'pend-destacado' : undefined}>
      <form onSubmit={guardar}>
        <fieldset disabled={busy} className="fin-form pend-caja">
          {destacado && <span className="chip brand">Este es el que tocaste</span>}
          <b>
            {m.direccion === 'salida' ? 'Sacaste dinero de' : 'Agregaste dinero a'} una cajita de Nu ·{' '}
            {fechaLarga(m.fecha)}
          </b>
          <div className="two">
            <label>
              Monto
              <input
                id={'pend-' + m.id}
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
                {cajitas.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nombre}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
          <div className="actions">
            <button
              type="button"
              className="secondary"
              onClick={() => void hacer(() => responderCajita(aviso, { enSaldo: true }))}
            >
              Ya está en mi saldo
            </button>
            <button
              type="button"
              className="secondary"
              onClick={() => void hacer(() => corregirMovimiento(aviso, { tipo: 'ignorado' }))}
            >
              No era de mis cajitas
            </button>
            <button className="primary">Guardar</button>
          </div>
        </fieldset>
      </form>
    </li>
  )
}

export function PendientesCajita({
  pendientes,
  avisos,
  cajitas,
  ultimaCajita,
  enfocar,
  cambio,
}: {
  pendientes: Movimiento[]
  avisos: Aviso[]
  cajitas: Cuenta[]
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
            ultimaCajita={ultimaCajita}
            destacado={enfocar === m.id}
            cambio={cambio}
          />
        ))}
      </ul>
    </section>
  )
}
