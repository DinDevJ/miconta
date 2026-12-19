import { MAX_MESES } from './finanzas'
import { MESES_COMUNES, textoEnVivo, type PlanMeses, type TipoMeses } from './gastoMeses'

const TIPOS: [TipoMeses, string][] = [
  ['contado', 'De contado'],
  ['sin', 'Sin intereses'],
  ['con', 'Con intereses'],
]

// Los campos de una compra a meses: sin o con intereses (y, en «Agregar
// gasto», de contado), a cuántos meses (3, 6, 9, 12, 18, 24 u «Otro» de 2 a
// 60) y la mensualidad (opcional sin intereses; obligatoria con intereses, ya
// con intereses). Debajo, el resumen en vivo con texto (`textoEnVivo`: el
// resumen o lo que de verdad falta). `id`
// distingue los nombres de los radios si hay dos formularios.
export function CamposMeses({
  id,
  plan,
  cambiar,
  monto,
  conContado,
  leyenda,
}: {
  id: string
  plan: PlanMeses
  cambiar: (p: Partial<PlanMeses>) => void
  monto: string
  conContado: boolean
  leyenda: string
}) {
  const enVivo = textoEnVivo(plan, monto)
  const tipos = conContado ? TIPOS : TIPOS.filter(([t]) => t !== 'contado')
  return (
    <>
      <fieldset className="opciones-meses">
        <legend>{leyenda}</legend>
        {tipos.map(([t, texto]) => (
          <label key={t}>
            <input type="radio" name={id + '-tipo'} checked={plan.tipo === t} onChange={() => cambiar({ tipo: t })} />
            {texto}
          </label>
        ))}
      </fieldset>
      {plan.tipo !== 'contado' && (
        <>
          <div className="two">
            <label>
              Meses
              <select value={plan.meses} onChange={(e) => cambiar({ meses: e.target.value })}>
                <option value="">Elige…</option>
                {MESES_COMUNES.map((n) => (
                  <option key={n} value={String(n)}>
                    {n} meses
                  </option>
                ))}
                <option value="otro">Otro</option>
              </select>
            </label>
            {plan.meses === 'otro' && (
              <label>
                Número de meses
                <input
                  type="number"
                  inputMode="numeric"
                  min={2}
                  max={MAX_MESES}
                  placeholder="36"
                  value={plan.otro}
                  onChange={(e) => cambiar({ otro: e.target.value })}
                />
                <small className="help">De 2 a 60.</small>
              </label>
            )}
          </div>
          <label>
            {plan.tipo === 'con' ? 'Mensualidad' : 'Mensualidad del banco (opcional)'}
            <input
              inputMode="decimal"
              placeholder="1,000.00"
              autoComplete="off"
              value={plan.mensualidad}
              onChange={(e) => cambiar({ mensualidad: e.target.value })}
            />
            <small className="help">
              {plan.tipo === 'con'
                ? 'La que te da el banco, ya con intereses.'
                : 'La que dice tu estado de cuenta en «Pago requerido». Si la dejas vacía, la app divide el monto entre los meses.'}
            </small>
          </label>
        </>
      )}
      {/* Siempre montado (vacío y oculto a la vista de contado), para que el
          lector de pantalla anuncie su primer texto y cada cambio. */}
      <p className={'hint resumen-meses' + (enVivo ? '' : ' region-vacia')} aria-live="polite">
        {enVivo}
      </p>
    </>
  )
}
