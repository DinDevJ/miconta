import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { ChevronRight, CircleCheck, ExternalLink, Pencil, Plus, Target } from 'lucide-react'
import { CHIP_ESTADO } from './DeboCard'
import { fechaValida, conRegistro, sumarVeces, type Ambito, type Meta } from './metas'
import { fasePeriodo, puedeSumar, totalesPorAmbito, type Avance, type CtxAvance } from './metasAvance'
import { MetaDialog } from './MetaDialog'
import {
  ambitoInicial,
  AMBITOS_TEXTO,
  chipDeAvance,
  comprasConPrecio,
  cuentaPorAmbito,
  describirMeta,
  etiquetaCasilla,
  etiquetaPara,
  filtrar,
  gruposDeMetas,
  hoyEnMexico,
  llevaCasilla,
  metasDeInicio,
  numeroTexto,
  palomitaFija,
  sinMetasTexto,
  tachada,
  textoDeAvance,
  ultimosRegistros,
  valorDeMedida,
} from './metasVista'
import { dateLabel, message, money, monthLabel } from './model'
import type { Settings } from './settings'
import { useAvanceMetas, useMetas, type Guardado } from './useMetas'

const mxn = (v: bigint) => money(v, 'MXN')
// Las columnas, siempre en este orden: Personal a la izquierda, Negocio a la derecha.
const AMBITOS: Ambito[] = ['personal', 'negocio']

// «Anotar medida»: un registro con la fecha de hoy en México (editable).
function AnotarMedida({
  meta,
  hoy,
  guardar,
  cerrar,
}: {
  meta: Meta
  hoy: string
  guardar: (g: Guardado) => Promise<Meta | null>
  cerrar: () => void
}) {
  const [fecha, setFecha] = useState(hoy),
    [valor, setValor] = useState(''),
    [busy, setBusy] = useState(false),
    // El campo del error (para aria-invalid y el foco); null si es de la red.
    [error, setError] = useState<{ texto: string; campo: 'valor' | 'fecha' | null } | null>(null)
  const valorRef = useRef<HTMLInputElement>(null),
    fechaRef = useRef<HTMLInputElement>(null)
  const errorId = 'meta-medida-error-' + meta.id
  function fallo(texto: string, campo: 'valor' | 'fecha') {
    setError({ texto, campo })
    ;(campo === 'valor' ? valorRef : fechaRef).current?.focus()
  }
  async function enviar(e: FormEvent) {
    e.preventDefault()
    const v = valorDeMedida(valor)
    if (v === null) return fallo('Escribe un número de 0 a 1,000,000, con hasta 2 decimales.', 'valor')
    if (!fechaValida(fecha) || fecha > hoy) return fallo('Elige una fecha de hoy o de antes.', 'fecha')
    setBusy(true)
    setError(null)
    try {
      await guardar({ tipo: 'editar', id: meta.id, cambio: (m) => conRegistro(m, { fecha, valor: v }) })
      cerrar()
    } catch (err) {
      setBusy(false)
      setError({ texto: message(err), campo: null })
    }
  }
  const delCampo = (campo: 'valor' | 'fecha') =>
    error?.campo === campo ? { 'aria-invalid': true, 'aria-describedby': errorId } : {}
  return (
    <form className="meta-medida" onSubmit={enviar} noValidate>
      <fieldset disabled={busy} className="meta-medida-campos">
        <label>
          Medida ({meta.unidad})
          <input
            ref={valorRef}
            autoFocus
            inputMode="decimal"
            autoComplete="off"
            value={valor}
            onChange={(e) => setValor(e.target.value)}
            {...delCampo('valor')}
          />
        </label>
        <label>
          Fecha
          <input ref={fechaRef} type="date" max={hoy} value={fecha} onChange={(e) => setFecha(e.target.value)} {...delCampo('fecha')} />
        </label>
        <button type="submit" className="primary">
          Guardar medida
        </button>
        <button type="button" className="secondary" onClick={cerrar}>
          Cancelar
        </button>
      </fieldset>
      {error && (
        <p id={errorId} role="alert" className="error">
          {error.texto}
        </p>
      )}
    </form>
  )
}

// A qué tarjeta (y a qué control) regresar el foco del teclado: la vista lo
// guarda porque la casilla, una medida que llega al objetivo o guardar en el
// diálogo mueven la tarjeta a otro grupo y React la monta de nuevo. `donde`:
// la casilla, la primera acción o el lápiz (si no está, el siguiente que haya).
export type DondeFoco = 'casilla' | 'accion' | 'lapiz'
export type FocoMetas = { id: string | null; donde: DondeFoco; pedir(id: string, donde?: DondeFoco): void; listo(): void }

export function useFocoMetas(): FocoMetas {
  const [pedido, setPedido] = useState<{ id: string; donde: DondeFoco } | null>(null)
  return useMemo(
    () => ({
      id: pedido?.id ?? null,
      donde: pedido?.donde ?? 'accion',
      pedir: (id, donde = 'accion') => setPedido({ id, donde }),
      listo: () => setPedido(null),
    }),
    [pedido],
  )
}

const SELECTOR: Record<DondeFoco, string> = {
  casilla: '.meta-casilla input:not(:disabled)',
  accion: '.meta-acciones button:not(:disabled)',
  lapiz: '.meta-lapiz',
}

// Una meta como tarjeta: casilla (compras y hábitos de una vez) o palomita
// fija (lo calculado que se cumplió), nombre y lápiz arriba; debajo el monto,
// los chips con texto, la barra con su porcentaje, el avance, la nota, el
// enlace y sus acciones. `compacta` (Inicio) lleva el chip de ámbito (ahí no
// hay columnas) y, de las acciones, solo el +1 de un hábito con veces.
export function TarjetaMeta({
  meta: m,
  avance: a,
  hoy,
  guardar,
  editar,
  compacta = false,
  foco,
  trasCasilla,
}: {
  meta: Meta
  avance: Avance
  hoy: string
  guardar: (g: Guardado) => Promise<Meta | null>
  editar: (m: Meta) => void
  compacta?: boolean
  foco?: FocoMetas
  trasCasilla?: (m: Meta, marcada: boolean) => void
}) {
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(0),
    [anotando, setAnotando] = useState(false),
    // Lo que se ve en la casilla mientras se guarda (null: lo guardado).
    [marcando, setMarcando] = useState<boolean | null>(null)
  const tarjeta = useRef<HTMLLIElement>(null)
  const { chip, texto } = chipDeAvance(m, a)
  const conFoco = foco?.id === m.id
  useEffect(() => {
    if (!conFoco || anotando || !foco) return
    const orden: DondeFoco[] = [foco.donde, 'casilla', 'accion', 'lapiz']
    for (const d of orden) {
      const el = tarjeta.current?.querySelector<HTMLElement>(SELECTOR[d])
      if (el) {
        el.focus()
        break
      }
    }
    foco.listo()
  }, [conFoco, anotando, foco])
  async function hacer(g: Guardado) {
    setError('')
    setBusy((n) => n + 1)
    try {
      await guardar(g)
    } catch (err) {
      setError(message(err))
    } finally {
      setBusy((n) => n - 1)
    }
  }
  const sumar = (n: 1 | -1) => hacer({ tipo: 'editar', id: m.id, cambio: (x) => sumarVeces(x, n) })
  // Marcar = «Ya lo compré / Ya lo logré» (hoy en México, sin monto; el monto
  // se anota editando). Desmarcar = «Deshacer». Si falla, vuelve como estaba.
  async function casilla(marcar: boolean) {
    setError('')
    setMarcando(marcar)
    setBusy((n) => n + 1)
    try {
      await guardar({
        tipo: 'editar',
        id: m.id,
        cambio: (x) => {
          if (marcar) return { ...x, logrado: { fecha: hoy } }
          const resto = { ...x }
          delete resto.logrado
          return resto
        },
      })
      trasCasilla?.(m, marcar)
    } catch (err) {
      setError(message(err))
    } finally {
      // Deshabilitada pierde el foco; regresa a ella (en su grupo nuevo, si se movió).
      foco?.pedir(m.id, 'casilla')
      setMarcando(null)
      setBusy((n) => n - 1)
    }
  }
  const sumable = puedeSumar(m, hoy)
  const conCasilla = llevaCasilla(m)
  const anotable = m.tipo === 'medida' && !compacta && (!m.para || fasePeriodo(m.para, hoy) !== 'terminado') && a.estado !== 'cumplida'
  const historial = m.tipo === 'medida' && !compacta ? ultimosRegistros(m) : []
  const avanceTexto = textoDeAvance(m, texto)
  const hecha = a.estado === 'logrado' || a.estado === 'cumplida'
  const hayAcciones = sumable || anotable
  const casillaId = 'meta-casilla-' + m.id + (compacta ? '-inicio' : '')
  return (
    <li ref={tarjeta} className={'meta-tarjeta' + (hecha ? ' hecha' : '')} aria-busy={busy > 0 || undefined}>
      <div className="meta-cabeza">
        <span className="meta-marca">
          {conCasilla ? (
            <label className="meta-casilla" htmlFor={casillaId}>
              <input
                id={casillaId}
                type="checkbox"
                checked={marcando ?? !!m.logrado}
                disabled={busy > 0}
                onChange={(e) => void casilla(e.target.checked)}
              />
              <span className="region-vacia">{etiquetaCasilla(m)}</span>
            </label>
          ) : palomitaFija(m, a) ? (
            <CircleCheck className="meta-palomita" size={24} aria-hidden="true" />
          ) : null}
        </span>
        <b className={'meta-nombre' + (tachada(m) ? ' tachada' : '')}>{m.nombre}</b>
        <button type="button" className="icon meta-lapiz" aria-label={`Editar «${m.nombre}»`} title="Editar" onClick={() => editar(m)}>
          <Pencil size={18} aria-hidden="true" />
        </button>
      </div>
      <div className="meta-cuerpo">
        <p className="meta-sub">
          <span className="num">{describirMeta(m)}</span> · {etiquetaPara(m.para)}
        </p>
        {(compacta || chip || a.chip) && (
          <div className="meta-chips">
            {compacta && <span className={'chip ' + (m.ambito === 'negocio' ? 'brand' : 'plain')}>{AMBITOS_TEXTO[m.ambito]}</span>}
            {chip && <span className={'chip ' + chip.tono}>{chip.texto}</span>}
            {a.chip && <span className={'chip ' + CHIP_ESTADO[a.chip]}>{a.chip}</span>}
          </div>
        )}
        {a.porcentaje !== null && (
          <div className="meta-barra">
            <progress max={100} value={a.porcentaje} aria-label={`Avance de ${m.nombre}: ${a.porcentaje}%`} />
            <span className="num" aria-hidden="true">
              {a.porcentaje}%
            </span>
          </div>
        )}
        {avanceTexto && <p className="meta-avance num">{avanceTexto}</p>}
        {a.aviso && <small className="hint">{a.aviso}</small>}
        {!compacta && m.nota && <p className="meta-nota">{m.nota}</p>}
        {!compacta && m.enlace && (
          <a className="meta-enlace" href={m.enlace} rel="noopener noreferrer" target="_blank">
            Ver enlace <ExternalLink size={13} aria-hidden="true" />
            <span className="region-vacia"> (se abre en otra pestaña)</span>
          </a>
        )}
        {historial.length > 0 && (
          <details className="meta-historial">
            <summary>Historial de medidas</summary>
            <ul>
              {historial.map((r, i) => (
                <li key={r.fecha + '|' + i}>
                  {dateLabel(r.fecha)} · <span className="num">{numeroTexto(r.valor)} {m.unidad}</span>
                </li>
              ))}
            </ul>
          </details>
        )}
        {anotando ? (
          <AnotarMedida
            meta={m}
            hoy={hoy}
            guardar={guardar}
            cerrar={() => {
              setAnotando(false)
              foco?.pedir(m.id, 'accion')
            }}
          />
        ) : (
          hayAcciones && (
            <div className="meta-acciones">
              {sumable && !compacta && (
                <button
                  className="secondary meta-veces"
                  aria-label={`Quitar una vez a ${m.nombre}`}
                  disabled={(m.hechas ?? 0) <= 0}
                  onClick={() => void sumar(-1)}
                >
                  −1
                </button>
              )}
              {sumable && (
                <button className="secondary meta-veces" aria-label={`Sumar una vez a ${m.nombre}`} onClick={() => void sumar(1)}>
                  +1
                </button>
              )}
              {anotable && (
                <button className="secondary" onClick={() => setAnotando(true)}>
                  Anotar medida
                </button>
              )}
            </div>
          )
        )}
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
      </div>
    </li>
  )
}

// Lo que falta para las compras con precio del ámbito (este mes y este año),
// en el encabezado de su columna.
function TotalesAmbito({
  ambito,
  metas,
  ctx,
  estado,
}: {
  ambito: Ambito
  metas: Meta[]
  ctx: CtxAvance
  estado: 'cargando' | 'listo' | 'error'
}) {
  const t = totalesPorAmbito(metas, ctx)[ambito]
  const mes = ctx.hoy.slice(0, 7)
  const ano = ctx.hoy.slice(0, 4)
  const hay = comprasConPrecio(metas, ambito, ctx.hoy)
  if (!hay.ano) return <p className="quiet metas-total">Sin compras con precio para {ano}.</p>
  if (estado === 'cargando')
    return (
      <p className="quiet metas-total" role="status">
        Calculando…
      </p>
    )
  if (estado === 'error') return <p className="quiet metas-total">Sin cifra: no pude leer los saldos de tus apartados.</p>
  return (
    <dl className="metas-total metas-total-dl">
      {hay.mes && (
        <>
          <dt>Compras de {monthLabel(mes).split(' de ')[0]}</dt>
          <dd className="num">
            Te faltan <span className="metas-cifra">{mxn(t.mes)}</span>
            {t.estimadoMes && <span className={'chip ' + CHIP_ESTADO.estimado}>estimado</span>}
          </dd>
        </>
      )}
      <dt>Compras de {ano}</dt>
      <dd className="num">
        Te faltan <span className="metas-cifra">{mxn(t.ano)}</span>
        {t.estimadoAno && <span className={'chip ' + CHIP_ESTADO.estimado}>estimado</span>}
      </dd>
    </dl>
  )
}

// Una columna (Personal o Negocio): encabezado con su número de metas y sus
// totales, y los grupos (h3) con sus tarjetas. En celular se ve una a la vez
// (`oculta` la esconde solo bajo 900 px; en escritorio se ven las dos).
function ColumnaMetas({
  ambito,
  metas,
  todas,
  avance,
  ctx,
  estadoTotales,
  hoy,
  guardar,
  foco,
  editar,
  agregar,
  oculta,
}: {
  ambito: Ambito
  metas: Meta[]
  todas: Meta[]
  avance: (m: Meta) => Avance
  ctx: CtxAvance
  estadoTotales: 'cargando' | 'listo' | 'error'
  hoy: string
  guardar: (g: Guardado) => Promise<Meta | null>
  foco: FocoMetas
  editar: (m: Meta) => void
  agregar: (a: Ambito) => void
  oculta: boolean
}) {
  const grupos = gruposDeMetas(metas, avance, hoy)
  const id = 'metas-col-' + ambito
  return (
    <section className={'metas-columna' + (oculta ? ' oculta-movil' : '')} data-ambito={ambito} aria-labelledby={id}>
      <div className="card metas-columna-cabeza">
        <h2 id={id}>
          {AMBITOS_TEXTO[ambito]} <span className="chip plain">{metas.length}</span>
        </h2>
        <TotalesAmbito ambito={ambito} metas={todas} ctx={ctx} estado={estadoTotales} />
      </div>
      {!metas.length ? (
        <div className="metas-columna-vacia">
          <p className="quiet">{sinMetasTexto(ambito)}</p>
          <button className="secondary" onClick={() => agregar(ambito)}>
            <Plus size={16} aria-hidden="true" /> Agregar meta
          </button>
        </div>
      ) : (
        grupos.map((g) => (
          <div key={g.grupo} className="metas-grupo">
            <h3 id={`${id}-${g.grupo}`}>
              {g.titulo} <span className="metas-grupo-n">({g.items.length})</span>
            </h3>
            <ul className="metas-lista" aria-labelledby={`${id}-${g.grupo}`}>
              {g.items.map(({ meta, avance: a }) => (
                <TarjetaMeta key={meta.id} meta={meta} avance={a} hoy={hoy} guardar={guardar} foco={foco} editar={editar} />
              ))}
            </ul>
          </div>
        ))
      )}
    </section>
  )
}

const enCelular = () => typeof window !== 'undefined' && window.matchMedia('(max-width: 899px)').matches

export function Metas({ settings }: { settings: Settings }) {
  const [hoy] = useState(() => hoyEnMexico())
  const { estado, metas, error, recargar, guardar } = useMetas()
  const av = useAvanceMetas(metas, settings, hoy)
  // La columna visible en celular: se elige al cargar (`ambitoInicial`) y luego el dueño.
  const [elegida, setElegida] = useState<Ambito | null>(null)
  const visible: Ambito = elegida ?? ambitoInicial(metas)
  // null: cerrado; un ámbito: agregar con él; una meta: editarla.
  const [dialogo, setDialogo] = useState<Meta | Ambito | null>(null)
  const [aviso, setAviso] = useState('')
  const foco = useFocoMetas()
  const agregarRef = useRef<HTMLButtonElement>(null)
  // Al cerrar «Agregar meta», el foco vuelve al botón que lo abrió.
  const abridor = useRef<HTMLElement | null>(null)
  const n = cuentaPorAmbito(metas)
  const abrir = (d: Meta | Ambito) => {
    setAviso('')
    abridor.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    setDialogo(d)
  }
  const cerrar = (borrada = false) => {
    const d = dialogo
    setDialogo(null)
    if (d && typeof d === 'object' && !borrada) foco.pedir(d.id, 'lapiz')
    else {
      const el = abridor.current?.isConnected ? abridor.current : agregarRef.current
      requestAnimationFrame(() => el?.focus())
    }
  }
  return (
    <div className="metas">
      <div className="page-title fin-title">
        <h1>Metas</h1>
        <div className="fin-title-acciones">
          <button ref={agregarRef} className="primary" disabled={estado !== 'listo'} onClick={() => abrir(enCelular() ? visible : 'personal')}>
            <Plus size={16} aria-hidden="true" /> Agregar meta
          </button>
        </div>
      </div>
      <p className="hint fin-ayuda">
        Lo que quieres lograr este mes, este año o algún día. Una compra avanza con el saldo del apartado donde ahorras y
        una ganancia con tu flujo libre (lo que entra menos lo que sale; no es la utilidad fiscal).
      </p>
      {aviso && (
        <p role="status" className="notice">
          {aviso}
        </p>
      )}
      {estado === 'cargando' ? (
        <p className="quiet" role="status">
          Cargando metas…
        </p>
      ) : estado === 'error' ? (
        <div className="g-error">
          <p role="alert">{error}</p>
          <button className="secondary" onClick={recargar}>
            Reintentar
          </button>
        </div>
      ) : (
        <>
          {av.estado === 'error' && (
            <div className="g-error">
              <p role="alert">No pude calcular el avance de algunas metas: {av.error}</p>
              <button className="secondary" onClick={av.reintentar}>
                Reintentar
              </button>
            </div>
          )}
          {!metas.length ? (
            <section className="card metas-vacio">
              <Target size={22} aria-hidden="true" />
              <p>Aún no tienes metas. Anota una compra que planeas, cuánto quieres ganar, un hábito o un número al que quieres llegar.</p>
              <button className="primary" onClick={() => abrir('personal')}>
                <Plus size={16} aria-hidden="true" /> Agrega tu primera meta
              </button>
            </section>
          ) : (
            <>
              <div className="seg metas-selector" role="group" aria-label="Ver metas">
                {AMBITOS.map((amb) => (
                  <button key={amb} aria-pressed={visible === amb} onClick={() => setElegida(amb)}>
                    {AMBITOS_TEXTO[amb]} <span className="num">{n[amb]}</span>
                  </button>
                ))}
              </div>
              <div className="metas-columnas">
                {AMBITOS.map((amb) => (
                  <ColumnaMetas
                    key={amb}
                    ambito={amb}
                    metas={filtrar(metas, amb)}
                    todas={metas}
                    avance={av.avance}
                    ctx={av.ctx}
                    estadoTotales={av.estadoTotales}
                    hoy={hoy}
                    guardar={guardar}
                    foco={foco}
                    editar={abrir}
                    agregar={abrir}
                    oculta={visible !== amb}
                  />
                ))}
              </div>
            </>
          )}
        </>
      )}
      {dialogo && (
        <MetaDialog
          meta={typeof dialogo === 'object' ? dialogo : undefined}
          ambito={typeof dialogo === 'object' ? undefined : dialogo}
          metas={metas}
          cuentas={settings.finanzas.cuentas}
          hoy={hoy}
          guardar={guardar}
          close={() => cerrar()}
          listo={(m) => {
            setAviso(m ? (typeof dialogo === 'object' ? `Guardé «${m.nombre}».` : `Agregaste la meta «${m.nombre}».`) : 'Eliminé la meta.')
            // Una meta nueva o editada que quedó en la otra columna: en celular
            // se pasa a esa (si no, la tarjeta y el foco se irían a la oculta).
            if (m) setElegida(m.ambito)
            if (m) {
              setDialogo(null)
              foco.pedir(m.id, 'lapiz')
            } else cerrar(true)
          }}
        />
      )}
    </div>
  )
}

// Inicio: «Tus metas de <mes>», hasta 3 metas del mes en curso con la misma
// tarjeta (casilla, lápiz y el +1 de un hábito con veces, con su chip de
// ámbito porque aquí no hay columnas) y «Ver todas». Una meta palomeada o
// editada aquí (aunque el diálogo la marque lograda) se queda en su lugar hasta
// salir de Inicio, para poder desmarcarla. Si el foco iba a una tarjeta que ya
// no sale (eliminada, de otro mes o más allá de las 3), va a «Ver todas». Sin metas
// guardadas, «Agrega tu primera meta» abre el diálogo aquí mismo. Solo carga
// facturas o avisos si alguna meta del mes los usa.
export function MetasInicio({ settings, verTodas }: { settings: Settings; verTodas: () => void }) {
  const [hoy] = useState(() => hoyEnMexico())
  const mes = hoy.slice(0, 7)
  const { estado, metas, error, recargar, guardar } = useMetas()
  const delMes = useMemo(() => metas.filter((m) => m.para === mes), [metas, mes])
  const av = useAvanceMetas(delMes, settings, hoy, metas)
  // null: cerrado; 'nueva': agregar; una meta: editarla.
  const [dialogo, setDialogo] = useState<Meta | 'nueva' | null>(null)
  const [aviso, setAviso] = useState('')
  const [mantener, setMantener] = useState<ReadonlySet<string>>(() => new Set())
  const foco = useFocoMetas()
  const abridor = useRef<HTMLElement | null>(null)
  const verTodasRef = useRef<HTMLButtonElement>(null)
  const { items, total } = metasDeInicio(delMes, av.avance, hoy, mantener)
  const pendiente = foco.id
  const listada = !!pendiente && items.some((i) => i.meta.id === pendiente)
  useEffect(() => {
    if (!pendiente || listada || dialogo) return
    verTodasRef.current?.focus()
    foco.listo()
  }, [pendiente, listada, dialogo, foco])
  const nombreMes = monthLabel(mes).split(' de ')[0]
  const abrir = (d: Meta | 'nueva') => {
    setAviso('')
    abridor.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    setDialogo(d)
  }
  const cerrar = (id?: string) => {
    setDialogo(null)
    if (id) foco.pedir(id, 'lapiz')
    else {
      const el = abridor.current
      requestAnimationFrame(() => (el?.isConnected ? el : verTodasRef.current)?.focus())
    }
  }
  return (
    <>
      <section className="card metas-inicio" aria-labelledby="inicio-metas">
        <div className="recent-head">
          <h2 id="inicio-metas">
            <Target size={18} aria-hidden="true" />
            Tus metas de {nombreMes}
          </h2>
          <button ref={verTodasRef} className="text-btn" onClick={verTodas}>
            Ver todas
            <ChevronRight size={14} aria-hidden="true" />
          </button>
        </div>
        {aviso && (
          <p role="status" className="notice">
            {aviso}
          </p>
        )}
        {estado === 'cargando' ? (
          <p className="quiet" role="status">
            Cargando metas…
          </p>
        ) : estado === 'error' ? (
          <div className="g-error">
            <p role="alert">{error}</p>
            <button className="secondary" onClick={recargar}>
              Reintentar
            </button>
          </div>
        ) : !metas.length ? (
          <div className="metas-vacio">
            <p className="quiet">Anota una compra que planeas, cuánto quieres ganar, un hábito o un número al que quieres llegar.</p>
            <button className="primary" onClick={() => abrir('nueva')}>
              <Plus size={16} aria-hidden="true" /> Agrega tu primera meta
            </button>
          </div>
        ) : !items.length ? (
          <p className="quiet">No tienes metas pendientes para {nombreMes}.</p>
        ) : (
          <>
            <ul className="metas-lista metas-lista-inicio">
              {items.map(({ meta, avance }) => (
                <TarjetaMeta
                  key={meta.id}
                  meta={meta}
                  avance={avance}
                  hoy={hoy}
                  guardar={guardar}
                  compacta
                  foco={foco}
                  editar={abrir}
                  trasCasilla={(m, marcada) => {
                    if (marcada) setMantener((s) => new Set(s).add(m.id))
                  }}
                />
              ))}
            </ul>
            {total > items.length && (
              <p className="hint">
                Y {total - items.length} más en {nombreMes}.
              </p>
            )}
          </>
        )}
      </section>
      {/* Fuera de la tarjeta: su título no toma el tamaño de los de Inicio. */}
      {dialogo && (
        <MetaDialog
          meta={dialogo === 'nueva' ? undefined : dialogo}
          metas={metas}
          cuentas={settings.finanzas.cuentas}
          hoy={hoy}
          guardar={guardar}
          close={() => cerrar(dialogo === 'nueva' ? undefined : dialogo.id)}
          listo={(m) => {
            if (!m) setAviso('Eliminé la meta.')
            else if (dialogo === 'nueva')
              // Una meta de otro periodo no sale en la tarjeta: se dice dónde está.
              setAviso(`Agregaste la meta «${m.nombre}».` + (m.para === mes ? '' : ' La ves en «Ver todas».'))
            else setAviso(`Guardé «${m.nombre}».` + (m.para === mes ? '' : ' Ya no es de este mes: la ves en «Ver todas».'))
            // Editada y aún del mes: se queda en la lista aunque ya esté lograda.
            if (m && m.para === mes && dialogo !== 'nueva') setMantener((s) => new Set(s).add(m.id))
            cerrar(m && m.para === mes ? m.id : undefined)
          }}
        />
      )}
    </>
  )
}
