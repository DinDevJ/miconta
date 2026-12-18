import { useEffect, useRef, useState, type DragEvent, type ReactNode } from 'react'
import { ArrowDown, ArrowUp } from 'lucide-react'
import { bancoDeCuenta, type Cuenta, type Finanzas } from './finanzas'
import { columnasMapa, type Destino } from './mapa'

// El grupo dentro del cual se arrastra una cuenta (el mismo de `moverCuenta`).
const grupoDe = (c: Cuenta, madre: Cuenta | null) =>
  c.tipo === 'apartado' ? 'apartado:' + (madre?.id ?? '') : c.tipo

// Arrastrar solo con puntero fino (mouse o trackpad); en el celular, flechas.
const punteroFino = () => typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: fine)').matches

// Mapa de cuentas: Débito, Apartados (a la altura de su cuenta madre) y
// Tarjetas; en el celular, una columna. `tarjeta` dibuja cada cuenta (la misma
// fila de siempre) con los botones de orden que recibe.
export function MapaCuentas({
  finanzas,
  busy,
  tarjeta,
  mover,
}: {
  finanzas: Finanzas
  busy: boolean
  tarjeta: (c: Cuenta, apartados: number, orden: ReactNode) => ReactNode
  mover: (c: Cuenta, destino: Destino) => Promise<void>
}) {
  const { debito, grupos, tarjetas } = columnasMapa(finanzas)
  const raiz = useRef<HTMLDivElement>(null)
  // El botón que se pulsó: el foco vuelve a él (o a su par si quedó en un extremo).
  const foco = useRef<{ id: string; dir: 'arriba' | 'abajo' } | null>(null)
  const [arrastre, setArrastre] = useState<{ id: string; grupo: string } | null>(null)
  const [destino, setDestino] = useState<string | null>(null)
  const arrastrable = punteroFino()

  useEffect(() => {
    if (busy || !foco.current || !raiz.current) return
    const { id, dir } = foco.current
    foco.current = null
    const boton = (d: string) =>
      raiz.current?.querySelector<HTMLButtonElement>(`button[data-mover="${CSS.escape(id)}"][data-dir="${d}"]`)
    const mismo = boton(dir)
    const otro = boton(dir === 'arriba' ? 'abajo' : 'arriba')
    ;(mismo && !mismo.disabled ? mismo : otro && !otro.disabled ? otro : mismo)?.focus()
  }, [busy, finanzas])

  function pulsar(c: Cuenta, dir: 'arriba' | 'abajo') {
    foco.current = { id: c.id, dir }
    void mover(c, dir)
  }

  const orden = (c: Cuenta, i: number, n: number) => (
    <>
      <button
        className="icon"
        aria-label={'Subir ' + c.nombre}
        title="Subir"
        data-mover={c.id}
        data-dir="arriba"
        disabled={busy || i === 0}
        onClick={() => pulsar(c, 'arriba')}
      >
        <ArrowUp size={16} />
      </button>
      <button
        className="icon"
        aria-label={'Bajar ' + c.nombre}
        title="Bajar"
        data-mover={c.id}
        data-dir="abajo"
        disabled={busy || i === n - 1}
        onClick={() => pulsar(c, 'abajo')}
      >
        <ArrowDown size={16} />
      </button>
    </>
  )

  // Las propiedades de arrastre de un elemento de la lista `grupo`.
  const arrastrar = (c: Cuenta, grupo: string) =>
    arrastrable && !busy
      ? {
          draggable: true,
          onDragStart: (e: DragEvent) => {
            e.dataTransfer.effectAllowed = 'move'
            e.dataTransfer.setData('text/plain', c.nombre)
            setArrastre({ id: c.id, grupo })
          },
          onDragEnd: () => {
            setArrastre(null)
            setDestino(null)
          },
          onDragOver: (e: DragEvent) => {
            if (!arrastre || arrastre.grupo !== grupo || arrastre.id === c.id) return
            e.preventDefault()
            e.stopPropagation()
            e.dataTransfer.dropEffect = 'move'
            if (destino !== c.id) setDestino(c.id)
          },
          onDragLeave: () => {
            if (destino === c.id) setDestino(null)
          },
          onDrop: (e: DragEvent) => {
            if (!arrastre || arrastre.grupo !== grupo || arrastre.id === c.id) return
            e.preventDefault()
            e.stopPropagation()
            const movida = finanzas.cuentas.find((o) => o.id === arrastre.id)
            setArrastre(null)
            setDestino(null)
            if (movida) void mover(movida, { antesDe: c.id })
          },
        }
      : {}

  // La franja del banco de cada cuenta (sin banco reconocido, neutra).
  const banco = (c: Cuenta) => bancoDeCuenta(c, finanzas.cuentas) ?? undefined

  const clase = (c: Cuenta, extra = '') =>
    'mapa-nodo' +
    extra +
    (arrastre?.id === c.id ? ' mapa-arrastrando' : '') +
    (destino === c.id ? ' mapa-destino' : '')

  const hijos = (madre: Cuenta | null, apartados: Cuenta[], etiqueta: { label?: string; labelledBy?: string }) => (
    <ul
      className={'mapa-hijos' + (madre ? '' : ' sueltos')}
      aria-label={etiqueta.label}
      aria-labelledby={etiqueta.labelledBy}
    >
      {apartados.map((a, i) => (
        <li key={a.id} className={clase(a)} data-banco={banco(a)} {...arrastrar(a, grupoDe(a, madre))}>
          {tarjeta(a, 0, orden(a, i, apartados.length))}
        </li>
      ))}
    </ul>
  )

  const sueltos = grupos.find((g) => g.madre === null)
  return (
    <div className="mapa" ref={raiz}>
      <div className="mapa-izq">
        <div className="mapa-cabeza">
          <h3 id="mapa-debito">Débito</h3>
          <p className="mapa-titulo" aria-hidden="true">
            Apartados
          </p>
        </div>
        {debito.length ? (
          <ul className="mapa-lista" aria-labelledby="mapa-debito">
            {debito.map((c, i) => {
              const apartados = grupos.find((g) => g.madre?.id === c.id)?.apartados ?? []
              return (
                <li key={c.id} className="mapa-fila">
                  <div
                    className={clase(c, ' mapa-madre' + (apartados.length ? ' con-hijos' : ''))}
                    data-banco={banco(c)}
                    {...arrastrar(c, 'cuenta')}
                  >
                    {tarjeta(c, apartados.length, orden(c, i, debito.length))}
                  </div>
                  {apartados.length > 0 && hijos(c, apartados, { label: 'Apartados de ' + c.nombre })}
                </li>
              )
            })}
          </ul>
        ) : (
          <p className="quiet mapa-vacio">Sin cuentas de débito.</p>
        )}
        {sueltos && (
          <div className="mapa-fila mapa-sin-madre">
            <h4 id="mapa-sueltos">Sin cuenta madre</h4>
            {hijos(null, sueltos.apartados, { labelledBy: 'mapa-sueltos' })}
          </div>
        )}
      </div>
      <div className="mapa-der">
        <h3 id="mapa-tarjetas">Tarjetas</h3>
        {tarjetas.length ? (
          <ul className="mapa-lista" aria-labelledby="mapa-tarjetas">
            {tarjetas.map((c, i) => (
              <li key={c.id} className={clase(c)} data-banco={banco(c)} {...arrastrar(c, 'tarjeta')}>
                {tarjeta(c, 0, orden(c, i, tarjetas.length))}
              </li>
            ))}
          </ul>
        ) : (
          <p className="quiet mapa-vacio">Sin tarjetas.</p>
        )}
      </div>
    </div>
  )
}
