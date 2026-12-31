import { useEffect, useRef, useState, type FormEvent, type PointerEvent, type ReactNode } from 'react'
import { ChevronLeft, ChevronRight, HandCoins, PenLine, Smartphone, Trash2 } from 'lucide-react'
import { borrarMovimiento, corregirMovimiento, marcarAvisoPrestamo, saveReglas } from './api'
import { fullDate } from './inicio'
import { Modal } from './ImportDialog'
import { message, money, monthLabel, today, units } from './model'
import {
  CATEGORIAS,
  correccionDe,
  correccionSoloNota,
  enMexico,
  esManual,
  filtrarMovimientos,
  marcaPrestamoValida,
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
import { bancoDeCuenta, CuentaBorrada, type Cuenta } from './finanzas'
import { guardarFinanzas, recargarFinanzas } from './colaFinanzas'
import { msiDelMovimiento, puedeSerAMeses, tarjetasDelGasto, textoAMeses } from './gastoMeses'
import { FormularioMsi } from './MsiDialog'
import { BotonAgregarGasto, useAgregarGasto } from './AgregarGasto'
import { GastoDialog } from './GastoDialog'
import { cajitasNu } from './cajitas'
import { RespuestaCajita } from './PendientesCajita'
import { bancoDeFuente, cuentaDelMovimiento, pagosDeTarjeta } from './tarjetas'
import { InsigniaBanco } from './InsigniaBanco'
import { abiertaAlSoltar, clicTrasDeslizar, decidirGesto, esTactil, posicion, sePuedeDeslizar } from './deslizar'
import { useMovimientos } from './useMovimientos'
import {
  desligarAviso,
  direccionAviso,
  ligarEntrega,
  ligarPago,
  prestamoDelAviso,
  primerPagoSinMarcar,
  tablaPagos,
  type Prestamo,
} from './prestamos'
import { PrestamoBorrado } from './prestamosGuardado'
import { quitarMarcaAviso } from './Prestamos'
import type { GuardadoPrestamo } from './usePrestamos'

type GuardarPrestamo = (g: GuardadoPrestamo) => Promise<Prestamo | null>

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

// «Fue a meses» en el detalle de un gasto con tarjeta: abre el formulario de
// compra a meses precargado con el gasto y ligado a él, en la tarjeta que le
// corresponde (`tarjetasDelGasto`; si hay varias posibles o ninguna, el dueño
// la elige). Ya ligado: «A meses: N × $X (…)» y «Editar compra a meses». El
// formulario reemplaza al detalle mientras está abierto y se guarda por la
// cola compartida de Finanzas.
function ResumenAMeses({ m, cuentas, abrir, ocupado }: { m: Movimiento; cuentas: Cuenta[]; abrir: () => void; ocupado: boolean }) {
  const ligada = msiDelMovimiento(cuentas, m.id)
  const hayTarjetas = cuentas.some((c) => c.tipo === 'tarjeta')
  return (
    <div className="mov-meses">
      {ligada && <p className="fin-line">{textoAMeses(ligada.msi)}</p>}
      <button type="button" className="secondary" disabled={ocupado || !hayTarjetas} onClick={abrir}>
        {ligada ? 'Editar compra a meses' : 'Fue a meses'}
      </button>
      {!hayTarjetas && <small className="help">Agrega tu tarjeta en Finanzas para anotarla a meses.</small>}
    </div>
  )
}

function FormularioAMeses({ m, cuentas, volver }: { m: Movimiento; cuentas: Cuenta[]; volver: () => void }) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  const ligada = msiDelMovimiento(cuentas, m.id)
  const posibles = tarjetasDelGasto(cuentas, m)
  const tarjeta = ligada?.tarjeta ?? (posibles.length === 1 ? posibles[0] : null)
  async function guardar(cambio: Parameters<typeof guardarFinanzas>[0]): Promise<boolean> {
    setBusy(true)
    setError('')
    try {
      await guardarFinanzas(cambio)
      return true
    } catch (err) {
      // La tarjeta se borró en otra sesión: se recarga la lista y se dice.
      if (err instanceof CuentaBorrada) await recargarFinanzas().catch(() => undefined)
      setError(message(err))
      return false
    } finally {
      setBusy(false)
    }
  }
  return (
    <FormularioMsi
      tarjeta={tarjeta}
      tarjetas={posibles.length === 1 ? undefined : cuentas.filter((c) => c.tipo === 'tarjeta')}
      finanzas={{ cuentas }}
      movimientos={[m]}
      msi={ligada?.msi ?? null}
      movimiento={m}
      guardar={guardar}
      volver={volver}
      busy={busy}
      error={error}
      setError={setError}
      close={volver}
    />
  )
}

// «¿Es de un préstamo?» en el detalle de un aviso: una salida se liga como la
// entrega del préstamo y una entrada como uno de sus pagos (por defecto el
// primero sin marcar, con la fecha y el monto del aviso). Primero se guarda el
// préstamo y luego la marca del aviso (`payload.prestamo`), que lo vuelve
// traspaso; si la marca falla, el préstamo ya lo tiene y aquí se reintenta.
// Desligar quita las dos marcas; si el préstamo ya no existe, solo la del aviso.
function PrestamoDelAviso({
  m,
  aviso,
  prestamos,
  guardar,
  cambio,
  ocupado,
  bloqueado,
}: {
  m: Movimiento
  aviso: Aviso
  prestamos: Prestamo[]
  guardar: GuardarPrestamo
  cambio: () => void
  ocupado: (v: boolean) => void
  bloqueado: boolean
}) {
  const marca = marcaPrestamoValida(aviso.payload.prestamo)
  const enPrestamo = prestamoDelAviso(prestamos, aviso.id)
  const direccion = direccionAviso(m)
  const [elegido, setElegido] = useState(prestamos[0]?.id ?? ''),
    [pago, setPago] = useState<number | null>(null),
    [error, setError] = useState(''),
    // El préstamo ya lo tiene, pero no se pudo marcar el aviso.
    [faltaMarca, setFaltaMarca] = useState(''),
    // Este aviso reemplazó la entrega, pero el aviso anterior sigue marcado.
    [faltaQuitar, setFaltaQuitar] = useState<{ avisoId: string; error: string } | null>(null)
  const prestamo = prestamos.find((p) => p.id === elegido) ?? prestamos[0]
  const filas = prestamo ? tablaPagos(prestamo) : []
  const sinMarcar = prestamo ? filas.filter((f) => !prestamo.pagos.some((x) => x.no === f.no)) : []
  const no = pago !== null && sinMarcar.some((f) => f.no === pago) ? pago : prestamo ? primerPagoSinMarcar(prestamo) : null

  async function correr(f: () => Promise<void>) {
    ocupado(true)
    setError('')
    try {
      await f()
    } catch (err) {
      setError(message(err))
    } finally {
      ocupado(false)
    }
  }
  // Después de guardar el préstamo: la marca de este aviso y, si reemplazó la
  // entrega, quitar la del aviso anterior (`anterior`). Solo con las dos se
  // cierra el detalle; si una falla, se dice cuál y se puede reintentar.
  async function terminar(p: Prestamo, tipo: 'entrega' | 'pago', anterior?: string) {
    let marcado = true
    try {
      await marcarAvisoPrestamo(aviso.id, { prestamoId: p.id, persona: p.persona, tipo })
      setFaltaMarca('')
    } catch (err) {
      marcado = false
      setFaltaMarca(`Se marcó en el préstamo, pero no pude marcar el aviso: ${message(err)}`)
    }
    if (anterior) {
      try {
        await quitarMarcaAviso(anterior)
        setFaltaQuitar(null)
      } catch (err) {
        setFaltaQuitar({ avisoId: anterior, error: message(err) })
        return
      }
    }
    if (marcado) cambio()
  }
  const ligar = () =>
    correr(async () => {
      if (!prestamo || !direccion) return
      const entrega = direccion === 'sale'
      if (!entrega && no === null) return
      // La entrega ligada antes a otro aviso, como está guardada: ese aviso
      // deja de ser del préstamo y se le quita la marca después de guardar.
      let anterior: string | undefined
      const r = await guardar({
        tipo: 'editar',
        id: prestamo.id,
        cambio: (p) => {
          if (entrega) {
            anterior = p.salidaId && p.salidaId !== aviso.id ? p.salidaId : undefined
            return ligarEntrega(p, aviso.id)
          }
          // Otra sesión marcó ese pago mientras tanto: no se pisa.
          if (p.pagos.some((x) => x.no === no && x.movimientoId !== aviso.id))
            throw new Error(`El pago ${no} ya está marcado; elige otro.`)
          const q = ligarPago(p, no!, m, aviso.id)
          // Otra sesión acortó el plazo: el pago ya no existe y no se marca nada.
          if (!q.pagos.some((x) => x.no === no && x.movimientoId === aviso.id))
            throw new Error(`El préstamo cambió en otra sesión y ya no tiene el pago ${no}; elige otro.`)
          return q
        },
      })
      // Lo guardado manda: si no quedó con este aviso (p. ej. el pago quedó fuera
      // del plazo), el aviso no se marca ni se toca la entrega anterior.
      const ligado = r ? prestamoDelAviso([r], aviso.id) : null
      if (!r || !ligado)
        throw new Error(
          entrega
            ? 'El préstamo no quedó con este aviso como la entrega (quizá cambió en otra sesión); no marqué el aviso.'
            : `El préstamo no quedó con este aviso en el pago ${no} (quizá ese pago ya no está en el plazo); no marqué el aviso.`,
        )
      // La entrega anterior (leída de lo guardado dentro del cambio) se desmarca
      // después de guardar el préstamo y de marcar este aviso.
      await terminar(r, ligado.tipo, ligado.tipo === 'entrega' ? anterior : undefined)
    })
  const reintentar = (p: Prestamo, tipo: 'entrega' | 'pago') => correr(() => terminar(p, tipo, faltaQuitar?.avisoId))
  const desligar = (prestamoId: string | null) =>
    correr(async () => {
      if (prestamoId) {
        try {
          await guardar({ tipo: 'editar', id: prestamoId, cambio: (p) => desligarAviso(p, aviso.id) })
        } catch (err) {
          // Borrado en otra sesión: solo queda quitar la marca del aviso.
          if (!(err instanceof PrestamoBorrado)) throw err
        }
      }
      if (marca) await marcarAvisoPrestamo(aviso.id, null)
      cambio()
    })

  const errorTexto = error && (
    <p role="alert" className="error">
      {error}
    </p>
  )
  if (marca) {
    const delPago = enPrestamo?.tipo === 'pago' ? ` · Pago ${enPrestamo.no}` : ''
    return (
      <section className="mov-prestamo" aria-labelledby="mov-prestamo-titulo">
        <h3 id="mov-prestamo-titulo">
          Préstamo · {marca.persona}
          {marca.tipo === 'entrega' ? ' · Entrega' : delPago}
        </h3>
        <p className="help">No cuenta como gasto ni como ingreso.</p>
        {errorTexto}
        <div className="actions">
          <button type="button" className="secondary" disabled={bloqueado} onClick={() => void desligar(marca.prestamoId)}>
            Desligar
          </button>
        </div>
      </section>
    )
  }
  if (enPrestamo) {
    const p = enPrestamo.prestamo
    const que = enPrestamo.tipo === 'entrega' ? 'como la entrega' : `en el pago ${enPrestamo.no}`
    const problema = faltaMarca || faltaQuitar
    return (
      <section className="mov-prestamo" aria-labelledby="mov-prestamo-titulo">
        <h3 id="mov-prestamo-titulo">Préstamo · {p.persona}</h3>
        {!problema && <p className="help">{`Este aviso está ${que} del préstamo, pero falta marcarlo.`}</p>}
        {faltaMarca && (
          <p role="alert" className="error">
            {faltaMarca}
          </p>
        )}
        {faltaQuitar && (
          <p role="alert" className="error">
            {`Ligué este aviso como la entrega, pero no pude quitar la marca del aviso anterior: ${faltaQuitar.error}`}
          </p>
        )}
        {errorTexto}
        <div className="actions">
          <button type="button" className="secondary" disabled={bloqueado} onClick={() => void desligar(p.id)}>
            Desligar
          </button>
          <button type="button" className="primary" disabled={bloqueado} onClick={() => void reintentar(p, enPrestamo.tipo)}>
            {problema ? 'Reintentar' : 'Marcar el aviso'}
          </button>
        </div>
      </section>
    )
  }
  if (!direccion || prestamos.length === 0 || !prestamo) return null
  const entrega = direccion === 'sale'
  const otraEntrega = entrega && !!prestamo.salidaId && prestamo.salidaId !== aviso.id
  return (
    <section className="mov-prestamo" aria-labelledby="mov-prestamo-titulo">
      <h3 id="mov-prestamo-titulo">¿Es de un préstamo?</h3>
      <p className="help">
        {entrega
          ? 'Si con este dinero prestaste, lígalo como la entrega: deja de contar como gasto.'
          : 'Si es un pago de un préstamo, lígalo: se marca pagado y deja de contar como ingreso.'}
      </p>
      <div className="two">
        <label>
          Préstamo
          <select
            value={prestamo.id}
            disabled={bloqueado}
            onChange={(e) => {
              setElegido(e.target.value)
              setPago(null)
            }}
          >
            {prestamos.map((p) => (
              <option key={p.id} value={p.id}>
                {p.persona} · {money(units(p.monto), 'MXN')}
              </option>
            ))}
          </select>
        </label>
        {!entrega && sinMarcar.length > 0 && (
          <label>
            Pago
            <select value={no ?? ''} disabled={bloqueado} onChange={(e) => setPago(Number(e.target.value))}>
              {sinMarcar.map((f) => (
                <option key={f.no} value={f.no}>
                  Pago {f.no} · {fullDate(f.fecha)} · {money(f.pago, 'MXN')}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      {!entrega && sinMarcar.length === 0 && <p className="help">Ya están marcados todos los pagos de este préstamo.</p>}
      {otraEntrega && <p className="help">Este préstamo ya tiene ligada su entrega; este aviso la reemplaza.</p>}
      {errorTexto}
      <div className="actions">
        <button
          type="button"
          className="primary"
          disabled={bloqueado || (!entrega && no === null)}
          onClick={() => void ligar()}
        >
          Es de este préstamo
        </button>
      </div>
    </section>
  )
}

function MovimientoDialog({
  m,
  aviso,
  cajitas,
  cuentas,
  enTope,
  close,
  guardado,
  reglaGuardada,
  prestamos,
  guardarPrestamo,
}: {
  m: Movimiento
  aviso: Aviso
  cajitas: Cuenta[]
  cuentas: Cuenta[]
  enTope?: Set<string>
  close: () => void
  guardado: () => void
  reglaGuardada: (s: Settings) => void
  prestamos: Prestamo[]
  guardarPrestamo?: GuardarPrestamo
}) {
  const previa = aviso.payload.correccion
  const esCajita = m.clase === 'cajita'
  // Ligado a un préstamo: siempre traspaso; de la corrección solo cuenta la nota.
  const soloNota = esCajita || !!m.prestamo
  // Un aviso de cajita sin ignorar: aquí se contesta o corrige su monto.
  const pideMonto = esCajita && m.tipo === 'cajita'
  const [tipo, setTipo] = useState<TipoMov>(m.tipo),
    [categoria, setCategoria] = useState(m.categoria),
    [nota, setNota] = useState(m.nota),
    [regla, setRegla] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  // «Fue a meses» abierto: el formulario reemplaza al detalle.
  const [aMeses, setAMeses] = useState(false)
  const comercio = m.comercio.trim()
  const clave = normalizarTexto(comercio)

  async function guardar(e: FormEvent) {
    e.preventDefault()
    // Un aviso de cajita solo guarda la nota (ignorarlo es «No era de mis
    // cajitas»): sin tipo, categoría ni regla.
    const nuevaRegla: Regla | null = regla && !soloNota
      ? { texto: clave, tipo, ...(categoria ? { categoria } : {}) }
      : null
    const problema = nuevaRegla ? reglaError(nuevaRegla) : null
    if (problema) return setError(problema)
    // Only what the user changed (or had already corrected) is saved, so an
    // untouched field keeps following the rules; "Sin categoría" is saved too.
    // Ligado a un préstamo, solo la nota: lo corregido antes queda igual.
    const c: Correccion = m.prestamo
      ? correccionSoloNota(previa, nota)
      : correccionDe(m, previa, { tipo, categoria, nota })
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
  if (aMeses) return <FormularioAMeses m={m} cuentas={cuentas} volver={() => setAMeses(false)} />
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
      {/* Solo un gasto con tarjeta puede ser a meses (uno de débito, no). */}
      {puedeSerAMeses(m) && (
        <ResumenAMeses m={m} cuentas={cuentas} abrir={() => setAMeses(true)} ocupado={busy} />
      )}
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
      {guardarPrestamo && (
        <PrestamoDelAviso
          m={m}
          aviso={aviso}
          prestamos={prestamos}
          guardar={guardarPrestamo}
          cambio={guardado}
          ocupado={setBusy}
          bloqueado={busy}
        />
      )}
      <form onSubmit={guardar}>
        <fieldset disabled={busy} className={'fin-form' + (pideMonto ? ' mov-nota' : '')}>
          {!soloNota && (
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
          {!soloNota && (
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
            <button className="primary">{soloNota ? 'Guardar nota' : 'Guardar'}</button>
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
  prestamos = [],
  guardarPrestamo,
}: {
  settings: Settings
  saved: (s: Settings) => void
  cambio?: () => void
  cuentas?: Cuenta[]
  // Las cajitas en su tope de rendimiento (`enSuTope`), para contestar una entrada.
  enTope?: Set<string>
  // Sube cuando un aviso cambió fuera de esta lista (Pendientes de cajita): se recarga.
  recarga?: number
  // Los préstamos («Te deben») y su guardado, para ligar un aviso a uno.
  prestamos?: Prestamo[]
  guardarPrestamo?: GuardarPrestamo
}) {
  const [mes, setMes] = useState(today().slice(0, 7)),
    [filtro, setFiltro] = useState<FiltroMov>('todos'),
    [abierto, setAbierto] = useState<string | null>(null),
    // La fila deslizada (solo una a la vez) y el aviso que se está eliminando.
    [deslizada, setDeslizada] = useState<string | null>(null),
    [borrando, setBorrando] = useState<string | null>(null),
    [errorBorrar, setErrorBorrar] = useState('')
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
  // Tras anotar uno o varios gastos a mano: el mes del último queda a la vista.
  // El aviso «Gasto anotado» sale de lo guardado, no del formulario, y se ve
  // solo en el mes de ese gasto.
  const agregar = useAgregarGasto(cuentas, (anotados) => {
    setAbierto(null)
    setMes(anotados[anotados.length - 1].fecha.slice(0, 7))
    trasCambio()
  })
  // Un cambio de fuera (el «Agregar gasto» del título de Finanzas, un
  // pendiente de cajita) deja viejo el aviso de aquí: un solo «Gasto anotado» a la vez.
  useEffect(() => {
    if (recarga > 0) agregar.limpiarAviso()
    // Solo al cambiar la señal: `agregar` es un objeto nuevo en cada render.
  }, [recarga])
  // Tras corregir o eliminar un gasto a mano: su mes queda a la vista.
  const trasGasto = (a: Aviso | null) => {
    setAbierto(null)
    if (a) setMes(a.fecha.slice(0, 7))
    trasCambio()
    agregar.limpiarAviso()
  }
  return (
    <section className="card fin-wide" aria-labelledby="fin-movimientos">
      <div className="fin-head">
        <h2 id="fin-movimientos">
          <Smartphone size={18} /> Movimientos
        </h2>
        <div className="mov-head-acciones">
          <BotonAgregarGasto clase="secondary" disabled={!agregar.puede} abrir={agregar.abrir} />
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
      {!agregar.puede && <p className="hint">Agrega una cuenta o tarjeta para anotar gastos.</p>}
      {agregar.aviso?.mes === mes && (
        <p role="status" className="notice">
          {agregar.aviso.texto}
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
                    {m.prestamo && (
                      <span className="chip plain">
                        <HandCoins size={12} aria-hidden="true" />
                        Préstamo · {m.prestamo}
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
      {agregar.dialogo}
      {actual && aviso && esManual(aviso) && (
        <GastoDialog
          cuentas={cuentas}
          gasto={aviso}
          close={() => setAbierto(null)}
          guardado={trasGasto}
        />
      )}
      {actual && aviso && !esManual(aviso) && (
        <MovimientoDialog
          m={actual}
          aviso={aviso}
          cajitas={cajitasNu({ cuentas })}
          cuentas={cuentas}
          enTope={enTope}
          close={() => setAbierto(null)}
          guardado={() => {
            setAbierto(null)
            trasCambio()
          }}
          reglaGuardada={saved}
          prestamos={prestamos}
          guardarPrestamo={guardarPrestamo}
        />
      )}
    </section>
  )
}
