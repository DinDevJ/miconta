import { useEffect, useId, useState, type FormEvent, type ReactNode } from 'react'
import { nuevoIdMeta } from './api'
import type { Cuenta } from './finanzas'
import { Modal } from './ImportDialog'
import { MAX_ENLACE, MAX_NOMBRE, MAX_NOTA_META, MAX_UNIDAD, metaError, type Ambito, type Meta } from './metas'
import { errorAlEditar } from './metasGuardado'
import {
  campoDelError,
  datosDeFormulario,
  formularioDeMeta,
  formularioVacio,
  TIPOS_META,
  type CampoMeta,
  type FormMeta,
} from './metasVista'
import { message, monthLabel } from './model'
import type { Guardado } from './useMetas'

// «Agregar meta» / «Editar meta». El id de una meta nueva se pide UNA vez al
// abrir y se reutiliza en cada reintento (un doble clic o una respuesta
// perdida no crean dos filas). Antes de guardar se valida con `metaError`
// contra las metas que ya se ven; `api.ts` vuelve a validar contra lo
// guardado. Cada error va junto a su campo y el foco va a él. Al editar, el
// cambio se aplica a lo guardado ahora: lo que no se tocó (las veces hechas)
// no pisa un +1 hecho en otro lugar. `listo` recibe la meta guardada (null si
// se eliminó).
export function MetaDialog({
  meta,
  ambito,
  metas,
  cuentas,
  hoy,
  guardar,
  close,
  listo,
}: {
  meta?: Meta
  // Al agregar: el ámbito ya elegido (el de la columna o la pestaña).
  ambito?: Ambito
  metas: Meta[]
  cuentas: Cuenta[]
  hoy: string
  guardar: (g: Guardado) => Promise<Meta | null>
  close: () => void
  listo: (m: Meta | null) => void
}) {
  const [id] = useState(() => meta?.id ?? nuevoIdMeta())
  const [original] = useState<FormMeta>(() => (meta ? formularioDeMeta(meta, hoy) : formularioVacio(hoy, ambito)))
  const [f, setF] = useState<FormMeta>(original)
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [campo, setCampo] = useState<CampoMeta | null>(null),
    // Sube en cada error para volver a enfocar el campo aunque sea el mismo.
    [intento, setIntento] = useState(0)
  const base = useId()
  const idDe = (c: CampoMeta) => `${base}-${c}`
  useEffect(() => {
    if (campo) document.getElementById(idDe(campo))?.focus()
  }, [campo, intento])

  const cambiar = (p: Partial<FormMeta>) => {
    setF((x) => ({ ...x, ...p }))
    setError('')
    setCampo(null)
  }
  const fallo = (msg: string) => {
    setError(msg)
    setCampo(campoDelError(msg))
    setIntento((n) => n + 1)
  }
  async function correr(g: Guardado) {
    setBusy(true)
    setError('')
    setCampo(null)
    try {
      const r = await guardar(g)
      listo(r)
    } catch (e) {
      setBusy(false)
      fallo(message(e))
    }
  }
  function enviar(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    const d = datosDeFormulario(f, hoy, meta, meta ? original : undefined)
    // Al editar, un duplicado que ya estaba guardado no impide guardar (`errorAlEditar`).
    const invalido = meta ? errorAlEditar({ ...d, id, creada: meta.creada }, meta, metas, cuentas) : metaError(d, metas, cuentas, id)
    if (invalido) return fallo(invalido)
    void correr(
      meta
        ? {
            tipo: 'editar',
            id,
            cambio: (guardada) => ({ ...datosDeFormulario(f, hoy, guardada, original), id, creada: guardada.creada }),
          }
        : { tipo: 'crear', id, datos: d },
    )
  }
  function eliminar() {
    if (!meta || !confirm(`¿Eliminar la meta «${meta.nombre}»? No se puede deshacer.`)) return
    void correr({ tipo: 'borrar', id })
  }

  const elegibles = cuentas.filter((c) => c.tipo !== 'tarjeta')
  const apartadoBorrado = f.apartadoId !== '' && !elegibles.some((c) => c.id === f.apartadoId)
  const madre = (c: Cuenta) => (c.madre ? cuentas.find((x) => x.id === c.madre)?.nombre : undefined)
  const general = error && !campo ? error : ''
  // Las props de un campo: su id, y si es el del error, aria-invalid y la descripción.
  const props = (c: CampoMeta) => ({
    id: idDe(c),
    'aria-invalid': campo === c ? true : undefined,
    'aria-describedby': campo === c ? idDe(c) + '-error' : undefined,
  })
  const errorDe = (c: CampoMeta): ReactNode =>
    campo === c ? (
      <small id={idDe(c) + '-error'} className="error field-error">
        {error}
      </small>
    ) : null
  const lograda = !!meta?.logrado && (f.tipo === 'compra' || (f.tipo === 'habito' && f.vecesModo === 'una'))

  return (
    <Modal title={meta ? 'Editar meta' : 'Agregar meta'} close={close} locked={busy}>
      <form onSubmit={enviar} noValidate>
        <fieldset disabled={busy} className="fin-form meta-form">
          <label>
            Tipo
            <select {...props('tipo')} value={f.tipo} disabled={!!meta} onChange={(e) => cambiar({ tipo: e.target.value as FormMeta['tipo'] })}>
              {TIPOS_META.map((t) => (
                <option key={t.tipo} value={t.tipo}>
                  {t.nombre}
                </option>
              ))}
            </select>
            {meta && <small className="help">El tipo no cambia; si te equivocaste, elimina la meta y agrégala de nuevo.</small>}
            {errorDe('tipo')}
          </label>
          <label>
            Nombre
            <input
              {...props('nombre')}
              maxLength={MAX_NOMBRE}
              autoComplete="off"
              placeholder={f.tipo === 'medida' ? 'Bajar de peso' : f.tipo === 'habito' ? 'Hacer ejercicio' : f.tipo === 'ganancia' ? 'Ganar en el mes' : 'Computadora nueva'}
              value={f.nombre}
              onChange={(e) => cambiar({ nombre: e.target.value })}
            />
            {errorDe('nombre')}
          </label>
          {/* En celular va en una columna: «Este mes (diciembre de 2026)» no cabe en media. */}
          <div className="two meta-cuando">
            <label>
              Es
              <select
                {...props('ambito')}
                value={f.tipo === 'ganancia' ? 'negocio' : f.ambito}
                disabled={f.tipo === 'ganancia'}
                onChange={(e) => cambiar({ ambito: e.target.value as FormMeta['ambito'] })}
              >
                <option value="personal">Personal</option>
                <option value="negocio">Del negocio</option>
              </select>
              {f.tipo === 'ganancia' && <small className="help">Una ganancia siempre es del negocio.</small>}
              {errorDe('ambito')}
            </label>
            <label>
              ¿Para cuándo?
              <select
                {...props(f.cuando === 'mes' || f.cuando === 'ano' ? 'cuando' : 'para')}
                value={f.cuando}
                onChange={(e) => cambiar({ cuando: e.target.value as FormMeta['cuando'] })}
              >
                <option value="este-mes">Este mes ({monthLabel(hoy.slice(0, 7))})</option>
                <option value="mes">Otro mes</option>
                <option value="este-ano">Este año ({hoy.slice(0, 4)})</option>
                <option value="ano">Otro año</option>
                <option value="algun-dia">Algún día</option>
              </select>
              {f.cuando !== 'mes' && f.cuando !== 'ano' && errorDe('para')}
            </label>
          </div>
          {f.cuando === 'mes' && (
            <label>
              Mes
              <input {...props('para')} type="month" value={f.mes} onChange={(e) => cambiar({ mes: e.target.value })} />
              {errorDe('para')}
            </label>
          )}
          {f.cuando === 'ano' && (
            <label>
              Año
              <input
                {...props('para')}
                inputMode="numeric"
                maxLength={4}
                placeholder={String(+hoy.slice(0, 4) + 1)}
                value={f.ano}
                onChange={(e) => cambiar({ ano: e.target.value })}
              />
              {errorDe('para')}
            </label>
          )}

          {f.tipo === 'compra' && (
            <>
              <label>
                Precio (MXN, opcional)
                <input
                  {...props('monto')}
                  inputMode="decimal"
                  autoComplete="off"
                  placeholder="15,000.00"
                  value={f.monto}
                  onChange={(e) => cambiar({ monto: e.target.value })}
                />
                <small className="help">Si aún no lo sabes, déjalo vacío: queda «precio por definir».</small>
                {errorDe('monto')}
              </label>
              <label>
                Ahorras en (opcional)
                <select {...props('apartadoId')} value={f.apartadoId} onChange={(e) => cambiar({ apartadoId: e.target.value })}>
                  <option value="">Sin apartado</option>
                  {apartadoBorrado && (
                    <option value={f.apartadoId} disabled>
                      Apartado borrado
                    </option>
                  )}
                  {elegibles.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.nombre}
                      {madre(c) ? ` (${madre(c)})` : ''}
                    </option>
                  ))}
                </select>
                <small className="help">El avance es el saldo de esa cuenta o apartado de Finanzas.</small>
                {errorDe('apartadoId')}
              </label>
            </>
          )}
          {f.tipo === 'ganancia' && (
            <div className="two">
              <label>
                Quieres ganar (MXN)
                <input
                  {...props('monto')}
                  inputMode="decimal"
                  autoComplete="off"
                  placeholder="20,000.00"
                  value={f.monto}
                  onChange={(e) => cambiar({ monto: e.target.value })}
                />
                {errorDe('monto')}
              </label>
              <label>
                Se mide con
                <select {...props('medida')} value={f.medida} onChange={(e) => cambiar({ medida: e.target.value as FormMeta['medida'] })}>
                  <option value="flujoLibre">Flujo libre</option>
                  <option value="cobrado">Lo cobrado</option>
                </select>
                <small className="help">Es el flujo de miconta (lo que entra y sale), no la utilidad fiscal.</small>
                {errorDe('medida')}
              </label>
            </div>
          )}
          {f.tipo === 'habito' && (
            <div className="two">
              <label>
                ¿Cuántas veces?
                <select
                  {...props('vecesModo')}
                  value={f.vecesModo}
                  onChange={(e) => cambiar({ vecesModo: e.target.value as FormMeta['vecesModo'] })}
                >
                  <option value="una">Una vez</option>
                  <option value="varias">Varias veces en el periodo</option>
                </select>
              </label>
              {f.vecesModo === 'varias' && (
                <label>
                  Veces
                  <input
                    {...props('veces')}
                    inputMode="numeric"
                    autoComplete="off"
                    placeholder="12"
                    value={f.veces}
                    onChange={(e) => cambiar({ veces: e.target.value })}
                  />
                  {errorDe('veces')}
                </label>
              )}
            </div>
          )}
          {f.tipo === 'habito' && f.vecesModo === 'varias' && meta && (
            <label>
              Llevas
              <input {...props('hechas')} inputMode="numeric" autoComplete="off" value={f.hechas} onChange={(e) => cambiar({ hechas: e.target.value })} />
              <small className="help">Corrígelo solo si hace falta; +1 y −1 lo cambian desde la lista.</small>
              {errorDe('hechas')}
            </label>
          )}
          {f.tipo === 'medida' && (
            <>
              <div className="two">
                <label>
                  Partes de
                  <input
                    {...props('inicial')}
                    inputMode="decimal"
                    autoComplete="off"
                    placeholder="3"
                    value={f.inicial}
                    onChange={(e) => cambiar({ inicial: e.target.value })}
                  />
                  {errorDe('inicial')}
                </label>
                <label>
                  Quieres llegar a
                  <input
                    {...props('objetivo')}
                    inputMode="decimal"
                    autoComplete="off"
                    placeholder="5"
                    value={f.objetivo}
                    onChange={(e) => cambiar({ objetivo: e.target.value })}
                  />
                  {errorDe('objetivo')}
                </label>
              </div>
              <label>
                Unidad
                <input
                  {...props('unidad')}
                  maxLength={MAX_UNIDAD}
                  autoComplete="off"
                  placeholder="kg, km, min"
                  value={f.unidad}
                  onChange={(e) => cambiar({ unidad: e.target.value })}
                />
                {errorDe('unidad')}
              </label>
            </>
          )}
          {lograda && (
            <div className={f.tipo === 'compra' ? 'two' : undefined}>
              <label>
                {f.tipo === 'compra' ? 'Lo compraste el' : 'Lo lograste el'}
                <input
                  {...props('logradoFecha')}
                  type="date"
                  max={hoy}
                  value={f.logradoFecha}
                  onChange={(e) => cambiar({ logradoFecha: e.target.value })}
                />
                {errorDe('logradoFecha')}
              </label>
              {f.tipo === 'compra' && (
                <label>
                  Costó (opcional)
                  <input
                    {...props('logradoMonto')}
                    inputMode="decimal"
                    autoComplete="off"
                    value={f.logradoMonto}
                    onChange={(e) => cambiar({ logradoMonto: e.target.value })}
                  />
                  {errorDe('logradoMonto')}
                </label>
              )}
            </div>
          )}
          <label>
            Nota (opcional)
            <textarea {...props('nota')} rows={2} maxLength={MAX_NOTA_META} value={f.nota} onChange={(e) => cambiar({ nota: e.target.value })} />
            {errorDe('nota')}
          </label>
          <label>
            Enlace (opcional)
            <input
              {...props('enlace')}
              inputMode="url"
              autoComplete="off"
              maxLength={MAX_ENLACE}
              placeholder="https://"
              value={f.enlace}
              onChange={(e) => cambiar({ enlace: e.target.value })}
            />
            {errorDe('enlace')}
          </label>
          {general && (
            <p role="alert" className="error field-error">
              {general}
            </p>
          )}
          {/* El error de un campo también se anuncia (va junto al campo). */}
          <p role="alert" className="region-vacia">
            {error && campo ? error : ''}
          </p>
          <div className="actions">
            {meta && (
              <button type="button" className="secondary danger" onClick={eliminar}>
                Eliminar meta
              </button>
            )}
            <button type="button" className="secondary" onClick={close}>
              Cancelar
            </button>
            <button type="submit" className="primary">
              Guardar
            </button>
          </div>
        </fieldset>
      </form>
    </Modal>
  )
}
