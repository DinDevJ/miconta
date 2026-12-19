import { useEffect, useRef, useState, type FormEvent, type PointerEvent, type ReactNode } from 'react'
import { ChevronLeft, ChevronRight, PenLine, Plus, Smartphone, Trash2 } from 'lucide-react'
import { borrarMovimiento, corregirMovimiento, saveReglas } from './api'
import { fullDate } from './inicio'
import { Modal } from './ImportDialog'
import { message, money, monthLabel, today, units } from './model'
import {
  CATEGORIAS,
  correccionDe,
  enMexico,
  esManual,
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
import { bancoDeCuenta, normalizarMonto, type Cuenta } from './finanzas'
import { GastoDialog } from './GastoDialog'
import type { DatosGasto } from './gastoManual'
import { cajitasNu } from './cajitas'
import { RespuestaCajita } from './PendientesCajita'
import { bancoDeFuente, cuentaDelMovimiento, pagosDeTarjeta } from './tarjetas'
import { InsigniaBanco } from './InsigniaBanco'
import { abiertaAlSoltar, clicTrasDeslizar, decidirGesto, esTactil, posicion, sePuedeDeslizar } from './deslizar'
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
  enTope,
  close,
  guardado,
  reglaGuardada,
}: {
  m: Movimiento
  aviso: Aviso
  cajitas: Cuenta[]
  enTope?: Set<string>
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
            enTope={enTope}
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

// Una fila de aviso ignorado: con el dedo se desliza a la izquierda y deja ver
// «Eliminar» detrás (`deslizar.ts`). La fila se mueve con la variable CSS
// `--desliz` por CSSOM (la CSP no permite el atributo `style`). Con mouse o
// teclado se porta como cualquier fila; el detalle sigue teniendo «Eliminar aviso».
function FilaDeslizable({
  titulo,
  abierta,
  borrando,
  abrir,
  cerrar,
  borrar,
  detalle,
  children,
}: {
  titulo: string
  abierta: boolean
  borrando: boolean
  abrir: () => void
  cerrar: () => void
  borrar: () => void
  detalle: () => void
  children: ReactNode
}) {
  const fila = useRef<HTMLButtonElement>(null)
  const gesto = useRef<{ id: number; x: number; y: number; eje: 'horizontal' | 'vertical' | null; dx: number } | null>(null)
  // Un deslizamiento no abre el detalle: se ignora el clic del puntero que lo
  // siga de inmediato (`clicTrasDeslizar`), nunca uno de teclado más tarde.
  const soltadoEn = useRef<number | null>(null)
  const [arrastrando, setArrastrando] = useState(false)
  const mover = (px: number | null) => {
    if (px === null) fila.current?.style.removeProperty('--desliz')
    else fila.current?.style.setProperty('--desliz', px + 'px')
  }
  const soltar = (e: PointerEvent<HTMLButtonElement>, cancelado: boolean) => {
    const g = gesto.current
    if (!g || g.id !== e.pointerId) return
    gesto.current = null
    if (g.eje !== 'horizontal') return
    soltadoEn.current = e.timeStamp
    setArrastrando(false)
    mover(null)
    if (!cancelado && abiertaAlSoltar(g.dx, abierta)) abrir()
    else if (!cancelado || !abierta) cerrar()
  }
  return (
    <li className={'mov-item deslizable' + (abierta ? ' abierta' : '') + (arrastrando ? ' arrastrando' : '')}>
      <button
        type="button"
        className="mov-borrar"
        aria-label={'Eliminar aviso ' + titulo}
        hidden={!abierta && !arrastrando}
        tabIndex={abierta ? 0 : -1}
        disabled={borrando}
        onClick={borrar}
      >
        <Trash2 size={18} aria-hidden="true" />
        Eliminar
      </button>
      <button
        ref={fila}
        type="button"
        className="mov-row"
        onPointerDown={(e) => {
          soltadoEn.current = null
          if (!esTactil(e.pointerType, matchMedia('(pointer: coarse)').matches)) return
          gesto.current = { id: e.pointerId, x: e.clientX, y: e.clientY, eje: null, dx: 0 }
        }}
        onPointerMove={(e) => {
          const g = gesto.current
          if (!g || g.id !== e.pointerId) return
          const dx = e.clientX - g.x
          if (g.eje === null) {
            g.eje = decidirGesto(dx, e.clientY - g.y)
            if (g.eje === null) return
            // Más vertical que horizontal: es scroll, la fila no se mueve.
            if (g.eje === 'vertical') {
              gesto.current = null
              return
            }
            setArrastrando(true)
            e.currentTarget.setPointerCapture?.(e.pointerId)
          }
          g.dx = dx
          mover(posicion(dx, abierta))
        }}
        onPointerUp={(e) => soltar(e, false)}
        onPointerCancel={(e) => soltar(e, true)}
        onClick={(e) => {
          const ignorar = clicTrasDeslizar(soltadoEn.current, e.timeStamp, e.detail)
          soltadoEn.current = null
          if (ignorar) return
          if (abierta) cerrar()
          else detalle()
        }}
      >
        {children}
      </button>
    </li>
  )
}

// The month's bank notices from the phone, read as movements. `cambio` runs
// after a correction so the page can reload what it derives from them.
export function Movimientos({
  settings,
  saved,
  cambio,
  cuentas = [],
  enTope,
  recarga = 0,
}: {
  settings: Settings
  saved: (s: Settings) => void
  cambio?: () => void
  cuentas?: Cuenta[]
  // Las cajitas en su tope de rendimiento (`enSuTope`), para contestar una entrada.
  enTope?: Set<string>
  // Sube cuando un aviso cambió fuera de esta lista (Pendientes de cajita): se recarga.
  recarga?: number
}) {
  const [mes, setMes] = useState(today().slice(0, 7)),
    [filtro, setFiltro] = useState<FiltroMov>('todos'),
    [abierto, setAbierto] = useState<string | null>(null),
    // La fila deslizada (solo una a la vez) y el aviso que se está eliminando.
    [deslizada, setDeslizada] = useState<string | null>(null),
    [borrando, setBorrando] = useState<string | null>(null),
    [errorBorrar, setErrorBorrar] = useState(''),
    // «Agregar gasto» abierto y el aviso de lo último que se anotó.
    [agregando, setAgregando] = useState(false),
    [anotado, setAnotado] = useState<{ mes: string; texto: string } | null>(null)
  const { state, error, avisos, movimientos, recargar } = useMovimientos(mes, settings)
  // Un error al eliminar deslizando es del mes que se veía.
  useEffect(() => setErrorBorrar(''), [mes])
  useEffect(() => {
    if (recarga > 0) recargar()
    // Solo al cambiar la señal: `recargar` es una función nueva en cada render.
  }, [recarga])
  // Con una fila abierta, un toque fuera de ella (o Escape) la cierra; un
  // toque en otra fila de la lista solo cierra, no abre su detalle.
  useEffect(() => {
    if (!deslizada) return
    const toque = (e: MouseEvent) => {
      const el = e.target instanceof Element ? e.target : null
      if (el?.closest('.mov-item.abierta')) return
      setDeslizada(null)
      if (el?.closest('.mov-list')) {
        e.preventDefault()
        e.stopPropagation()
      }
    }
    const tecla = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDeslizada(null)
    }
    document.addEventListener('click', toque, true)
    document.addEventListener('keydown', tecla)
    return () => {
      document.removeEventListener('click', toque, true)
      document.removeEventListener('keydown', tecla)
    }
  }, [deslizada])
  // Tras guardar, corregir o eliminar un aviso: se recarga la lista y lo que
  // la página deriva de ella.
  const trasCambio = () => {
    setErrorBorrar('')
    recargar()
    cambio?.()
  }
  // Deslizar y tocar «Eliminar» ya es la confirmación: sin `confirm()`.
  async function borrarDeslizada(id: string) {
    setBorrando(id)
    setErrorBorrar('')
    try {
      await borrarMovimiento(id)
      setDeslizada(null)
      trasCambio()
    } catch (err) {
      setDeslizada(null)
      setErrorBorrar(message(err))
    } finally {
      setBorrando(null)
    }
  }
  const lista = filtrarMovimientos(movimientos, filtro)
  // Los pagos de tarjeta del mes, para decir de qué cuenta a qué tarjeta.
  const pagos = pagosDeTarjeta(movimientos, cuentas)
  const actual = movimientos.find((m) => m.id === abierto)
  const aviso = avisos.find((a) => a.id === abierto)
  // El banco de cada aviso por la app (o el correo) que lo mandó.
  const bancos = new Map(avisos.map((a) => [a.id, bancoDeFuente(a.fuente)]))
  // «Pagaste con» ofrece tarjetas y cuentas (los apartados no).
  const puedeAnotar = cuentas.some((c) => c.tipo === 'tarjeta' || c.tipo === 'cuenta')
  // Tras anotar o corregir un gasto a mano: su mes queda a la vista.
  const trasGasto = (d: DatosGasto | null, nuevo: boolean) => {
    setAgregando(false)
    setAbierto(null)
    if (d) setMes(d.fecha.slice(0, 7))
    trasCambio()
    // El aviso «Gasto anotado» se ve solo en el mes del gasto.
    setAnotado(
      d && nuevo
        ? { mes: d.fecha.slice(0, 7), texto: `Gasto anotado: ${money(units(normalizarMonto(d.monto)), 'MXN')} en ${d.comercio.trim()}.` }
        : null,
    )
  }
  return (
    <section className="card fin-wide" aria-labelledby="fin-movimientos">
      <div className="fin-head">
        <h2 id="fin-movimientos">
          <Smartphone size={18} /> Movimientos
        </h2>
        <div className="mov-head-acciones">
          <button className="secondary" disabled={!puedeAnotar} onClick={() => setAgregando(true)}>
            <Plus size={16} aria-hidden="true" /> Agregar gasto
          </button>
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
      </div>
      {!puedeAnotar && <p className="hint">Agrega una cuenta o tarjeta para anotar gastos.</p>}
      {anotado?.mes === mes && (
        <p role="status" className="notice">
          {anotado.texto}
        </p>
      )}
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
      {errorBorrar && (
        <p role="alert" className="error">
          {errorBorrar}
        </p>
      )}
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
          Aún no llegan avisos del celular. Configúralos en Configuración › Avisos del celular, o anota un gasto con
          «Agregar gasto».
        </p>
      ) : lista.length === 0 ? (
        <p className="quiet">No hay movimientos con este filtro.</p>
      ) : (
        <ul className="fin-list mov-list">
          {lista.map((m) => {
            const [, etiqueta, tono] = tipoInfo(m.tipo)
            const cuenta = cuentaDelMovimiento(m, cuentas, pagos)
            const titulo = m.comercio || resumenTexto(m)
            // Un gasto anotado a mano lleva el banco de la cuenta elegida, nunca «Otro».
            const elegida = m.manual ? cuentas.find((c) => c.id === m.cuentaId) : undefined
            const banco = m.manual ? (elegida ? bancoDeCuenta(elegida, cuentas) : null) : (bancos.get(m.id) ?? null)
            const contenido = (
              <>
                <span className="mov-fecha">
                  {fullDate(m.fecha)}
                  {m.hora && <span className="mov-hora num">{m.hora}</span>}
                </span>
                <span className="mov-que">
                  <b>{titulo}</b>
                  <small className="banco-linea mov-banco">
                    {banco ? <InsigniaBanco banco={banco} /> : !m.manual && <span>{m.banco}</span>}
                    {(cuenta || m.terminacion) && (
                      <span>
                        {banco || !m.manual ? '· ' : ''}
                        {cuenta || m.terminacion}
                      </span>
                    )}
                  </small>
                  <span className="fin-chips">
                    <span className={'chip ' + tono}>
                      {etiqueta}
                      {m.tipo === 'cajita' && m.monto === null && !m.enSaldo && ' · falta monto'}
                    </span>
                    {m.manual && (
                      <span className="chip plain">
                        <PenLine size={12} aria-hidden="true" />
                        Anotado a mano
                      </span>
                    )}
                    {m.categoria && <span className="chip plain">{m.categoria}</span>}
                  </span>
                </span>
                <b className="num mov-monto">
                  {m.monto === null ? '—' : money(m.monto, 'MXN')}
                </b>
              </>
            )
            return sePuedeDeslizar(m) ? (
              <FilaDeslizable
                key={m.id}
                titulo={titulo}
                abierta={deslizada === m.id}
                borrando={borrando === m.id}
                abrir={() => setDeslizada(m.id)}
                cerrar={() => setDeslizada((d) => (d === m.id ? null : d))}
                borrar={() => void borrarDeslizada(m.id)}
                detalle={() => setAbierto(m.id)}
              >
                {contenido}
              </FilaDeslizable>
            ) : (
              <li key={m.id}>
                <button className="mov-row" onClick={() => setAbierto(m.id)}>
                  {contenido}
                </button>
              </li>
            )
          })}
        </ul>
      )}
      {agregando && (
        <GastoDialog cuentas={cuentas} close={() => setAgregando(false)} guardado={(d) => trasGasto(d, true)} />
      )}
      {actual && aviso && esManual(aviso) && (
        <GastoDialog
          cuentas={cuentas}
          gasto={aviso}
          close={() => setAbierto(null)}
          guardado={(d) => trasGasto(d, false)}
        />
      )}
      {actual && aviso && !esManual(aviso) && (
        <MovimientoDialog
          m={actual}
          aviso={aviso}
          cajitas={cajitasNu({ cuentas })}
          enTope={enTope}
          close={() => setAbierto(null)}
          guardado={() => {
            setAbierto(null)
            trasCambio()
          }}
          reglaGuardada={saved}
        />
      )}
    </section>
  )
}
