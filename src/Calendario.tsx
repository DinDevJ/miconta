// «Tus gastos por día»: rejilla tipo GitHub hecha con una tabla y clases CSS
// (Recharts no tiene calendario). Tooltip al pasar el cursor o al enfocar;
// clic, toque o Enter fija el día y muestra sus gastos. Flechas para moverse.
import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { etiquetaDia, lineasDia, notaAvisos, type Calendario, type Dia } from './calendario'
import { bancoDeCuenta, type Cuenta } from './finanzas'
import { InsigniaBanco } from './InsigniaBanco'
import { money } from './model'
import { cuentaDelMovimiento } from './tarjetas'

const DIAS = [
  ['lunes', 'Lun'],
  ['martes', ''],
  ['miércoles', 'Mié'],
  ['jueves', ''],
  ['viernes', 'Vie'],
  ['sábado', ''],
  ['domingo', ''],
] as const
const NIVELES = ['Sin gasto', 'Gasto bajo', 'Gasto medio', 'Gasto alto', 'Gasto muy alto']

// La fecha (con «(hoy)») y, en un día con gasto, su nivel como texto.
const titulo = (d: Dia) => etiquetaDia(d.fecha) + (d.hoy ? ' (hoy)' : '')
const nivelTexto = (d: Dia) => (d.estado === 'pasado' && d.monto > 0n ? [NIVELES[d.nivel]] : [])
const etiquetaCompleta = (d: Dia) => [titulo(d), ...lineasDia(d), ...nivelTexto(d)].join('. ')

function clases(d: Dia, fijado: boolean): string {
  return [
    'cal-cel',
    d.estado === 'pasado' ? 'heat-' + d.nivel : d.estado === 'futuro' ? 'cal-futuro' : 'cal-sin-datos',
    d.pagos.length || d.prestamos.length || d.sat ? 'cal-pago' : '',
    d.cortes.length ? 'cal-corte' : '',
    d.hoy ? 'cal-hoy' : '',
    fijado ? 'cal-fijado' : '',
  ]
    .filter(Boolean)
    .join(' ')
}

export function CalendarioGastos({ cal, cuentas }: { cal: Calendario; cuentas: Cuenta[] }) {
  const columnas = cal.semanas.length
  const inicial = (() => {
    const s = cal.semanas.findIndex((sem) => sem.some((d) => d.hoy))
    return s < 0 ? { s: columnas - 1, d: 0 } : { s, d: cal.semanas[s].findIndex((d) => d.hoy) }
  })()
  const [activo, setActivo] = useState(inicial)
  const [fijado, setFijado] = useState<string | null>(null)
  const [tip, setTip] = useState<{ dia: Dia; x: number; y: number } | null>(null)
  const scroll = useRef<HTMLDivElement>(null)
  const celdas = useRef(new Map<string, HTMLTableCellElement>())
  const mover = useRef(false)
  // Un toque enfoca la celda: sin esto el tooltip se quedaría encima de la
  // rejilla (no hay mouseleave), repitiendo el detalle fijo.
  const toque = useRef(false)
  // En pantallas angostas la rejilla empieza en las semanas más recientes.
  useEffect(() => {
    const el = scroll.current
    if (el) el.scrollLeft = el.scrollWidth
  }, [])
  // Con las flechas el foco sigue a la celda activa.
  useEffect(() => {
    if (!mover.current) return
    mover.current = false
    celdas.current.get(cal.semanas[activo.s][activo.d].fecha)?.focus()
  }, [activo, cal.semanas])
  // El tooltip va fijo en la ventana: al desplazar se esconde.
  useEffect(() => {
    if (!tip) return
    const quitar = () => setTip(null)
    window.addEventListener('scroll', quitar, true)
    window.addEventListener('resize', quitar)
    return () => {
      window.removeEventListener('scroll', quitar, true)
      window.removeEventListener('resize', quitar)
    }
  }, [tip])
  const mostrar = (dia: Dia, el: HTMLElement) => {
    const r = el.getBoundingClientRect()
    const margen = 130
    const x = Math.min(Math.max(r.left + r.width / 2, margen), window.innerWidth - margen)
    setTip({ dia, x, y: r.top })
  }
  const teclas = (e: KeyboardEvent<HTMLTableElement>) => {
    const pasos: Record<string, [number, number]> = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    }
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      const f = cal.semanas[activo.s][activo.d].fecha
      setFijado((x) => (x === f ? null : f))
      return
    }
    if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault()
      mover.current = true
      setActivo((a) => ({ s: e.key === 'Home' ? 0 : columnas - 1, d: a.d }))
      return
    }
    const paso = pasos[e.key]
    if (!paso) return
    e.preventDefault()
    mover.current = true
    setActivo((a) => ({
      s: Math.min(Math.max(a.s + paso[0], 0), columnas - 1),
      d: Math.min(Math.max(a.d + paso[1], 0), 6),
    }))
  }
  const dia = fijado ? cal.semanas.flat().find((d) => d.fecha === fijado) : undefined
  return (
    <>
      <div className="cal-scroll" ref={scroll}>
        <table
          className="cal"
          role="grid"
          aria-label={'Gastos por día, del ' + etiquetaDia(cal.desde) + ' al ' + etiquetaDia(cal.hasta)}
          onKeyDown={teclas}
        >
          <thead aria-hidden="true">
            <tr>
              <td />
              {cal.meses.map((m) => (
                <th key={m.mes} colSpan={m.semanas} className="cal-mes">
                  {m.semanas >= 2 ? m.etiqueta : ''}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {DIAS.map(([nombre, corto], d) => (
              <tr key={nombre}>
                <th scope="row" className="cal-dia" aria-label={nombre}>
                  <span aria-hidden="true">{corto}</span>
                </th>
                {cal.semanas.map((semana, s) => {
                  const x = semana[d]
                  return (
                    <td
                      key={x.fecha}
                      ref={(el) => {
                        if (el) celdas.current.set(x.fecha, el)
                        else celdas.current.delete(x.fecha)
                      }}
                      role="gridcell"
                      className={clases(x, fijado === x.fecha)}
                      tabIndex={activo.s === s && activo.d === d ? 0 : -1}
                      aria-label={etiquetaCompleta(x)}
                      aria-selected={fijado === x.fecha}
                      onPointerEnter={(e) => {
                        if (e.pointerType === 'mouse') mostrar(x, e.currentTarget)
                      }}
                      onPointerLeave={() => setTip(null)}
                      onPointerDown={(e) => {
                        toque.current = e.pointerType !== 'mouse'
                        if (toque.current) setTip(null)
                      }}
                      onFocus={(e) => {
                        setActivo({ s, d })
                        if (!toque.current) mostrar(x, e.currentTarget)
                      }}
                      onBlur={() => setTip(null)}
                      onClick={() => {
                        if (toque.current) setTip(null)
                        toque.current = false
                        setActivo({ s, d })
                        setFijado((f) => (f === x.fecha ? null : x.fecha))
                      }}
                    />
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="cal-leyenda">
        <span className="cal-escala">
          Menos
          {NIVELES.map((t, i) => (
            <i key={t} className={'cal-cel heat-' + i} title={t} aria-label={t} role="img" />
          ))}
          Más
        </span>
        <span>
          <i className="cal-cel cal-pago heat-0" aria-hidden="true" />
          Toca pagar
        </span>
        <span>
          <i className="cal-cel cal-corte heat-0" aria-hidden="true" />
          Corte
        </span>
        <span>
          <i className="cal-cel cal-hoy heat-0" aria-hidden="true" />
          Hoy
        </span>
      </div>
      {tip && (
        <div className="g-tip cal-tip" role="tooltip" style={{ left: tip.x, top: tip.y }}>
          <b>{titulo(tip.dia)}</b>
          {[...lineasDia(tip.dia), ...nivelTexto(tip.dia)].map((l) => (
            <span key={l}>{l}</span>
          ))}
        </div>
      )}
      <div className="cal-detalle" aria-live="polite">
        {dia ? (
          <>
            <h3>{titulo(dia)}</h3>
            {lineasDia(dia).map((l) => (
              <p key={l} className="fin-line">
                {l}
              </p>
            ))}
            {dia.gastos.length > 0 && (
              <ul className="fin-list cal-gastos">
                {dia.gastos.map((m) => {
                  const cuenta = cuentaDelMovimiento(m, cuentas)
                  // Un gasto anotado a mano: la insignia y el nombre de la cuenta elegida.
                  const elegida = m.manual ? cuentas.find((c) => c.id === m.cuentaId) : undefined
                  const banco = elegida ? bancoDeCuenta(elegida, cuentas) : null
                  return (
                    <li key={m.id}>
                      <span>
                        <b>{m.comercio || m.categoria || 'Gasto'}</b>
                        {m.manual ? (
                          <small className="banco-linea">
                            <InsigniaBanco banco={banco} />
                            <span>
                              {cuenta} (a mano)
                            </span>
                          </small>
                        ) : (
                          <small>
                            {m.banco}
                            {(cuenta || m.terminacion) && ' · ' + (cuenta || m.terminacion)}
                          </small>
                        )}
                      </span>
                      <b className="num">{m.monto === null ? '—' : money(m.monto, 'MXN')}</b>
                    </li>
                  )
                })}
              </ul>
            )}
          </>
        ) : (
          <p className="hint">Toca un día para ver sus gastos.</p>
        )}
      </div>
      {cal.sinDiaDePago > 0 && (
        <p className="hint">
          {cal.sinDiaDePago === 1 ? '1 tarjeta sin día de pago' : cal.sinDiaDePago + ' tarjetas sin día de pago'}
        </p>
      )}
      <p className="hint">{notaAvisos(cal.primerAviso)}</p>
    </>
  )
}
