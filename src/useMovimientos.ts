// Loads the month's phone notices and acuses and turns them into movements
// with the saved rules. `recargar` reloads after a correction: figures already
// loaded for the month stay on screen until the new ones arrive (no flash of
// "Cargando…" that would move the page); after an error it shows the loading
// state again.
import { useEffect, useMemo, useState } from 'react'
import { listMovimientosRango, listReceiptsSince, sessionMissing, type Receipt } from './api'
import { message } from './model'
import { mesMenos } from './inicio'
import { movimientosDe, type Aviso, type Movimiento } from './movimientos'
import type { Settings } from './settings'

type Load = {
  key: string
  state: 'cargando' | 'listo' | 'error'
  error: string
  avisos: Aviso[]
  acuses: Receipt[]
}

const loading = (key: string): Load => ({ key, state: 'cargando', error: '', avisos: [], acuses: [] })

export function useMovimientos(month: string, settings: Settings) {
  // `Query.between` incluye ambos extremos: un mes es el rango de ese mes.
  return useMovimientosRango(month, month, settings)
}

// Los movimientos de `month` y los dos meses anteriores juntos: el periodo de
// corte de una tarjeta puede empezar hasta dos meses antes.
export function useMovimientosRecientes(month: string, settings: Settings) {
  const a = useMovimientos(month, settings)
  const b = useMovimientos(mesMenos(month, 1), settings)
  const c = useMovimientos(mesMenos(month, 2), settings)
  const movimientos = useMemo(
    () => [...a.movimientos, ...b.movimientos, ...c.movimientos],
    [a.movimientos, b.movimientos, c.movimientos],
  )
  const todos = [a, b, c]
  const state = todos.some((x) => x.state === 'error')
    ? 'error'
    : todos.some((x) => x.state === 'cargando')
      ? 'cargando'
      : 'listo'
  return {
    state: state as 'cargando' | 'listo' | 'error',
    error: todos.find((x) => x.error)?.error ?? '',
    movimientos,
    recargar: () => todos.forEach((x) => x.recargar()),
  }
}

// Como `useMovimientos`, pero para un rango de meses: `movimientosDe` corre una
// sola vez sobre todos los avisos y con todos los acuses hasta `hasta`.
// `activo` false no carga nada (las metas sin apartados): queda 'listo' y vacío.
export function useMovimientosRango(desde: string, hasta: string, settings: Settings, activo = true) {
  const [attempt, setAttempt] = useState(0)
  const key = desde + '|' + hasta + (activo ? '' : '|inactivo')
  const [load, setLoad] = useState<Load>(() => loading(key))
  useEffect(() => {
    if (!activo) {
      setLoad({ ...loading(key), state: 'listo' })
      return
    }
    let active = true
    setLoad((previa) => (previa.key === key && previa.state === 'listo' ? previa : loading(key)))
    Promise.all([listMovimientosRango(desde, hasta), listReceiptsSince('0000-01', hasta)])
      .then(([avisos, acuses]) => {
        if (active) setLoad({ key, state: 'listo', error: '', avisos, acuses })
      })
      .catch((e) => {
        if (active && !sessionMissing(e))
          setLoad({ ...loading(key), state: 'error', error: message(e) })
      })
    return () => {
      active = false
    }
  }, [desde, hasta, key, attempt, activo])
  const current = load.key === key ? load : loading(key)
  // Las reglas se comparan por valor (son pocas, máx. 200): cada guardado de
  // las preferencias (p. ej. reordenar cuentas) crea un arreglo nuevo con las
  // mismas reglas y no debe rehacer `movimientosDe`.
  const reglasKey = JSON.stringify(settings.reglas)
  const reglas = useMemo(() => settings.reglas, [reglasKey])
  const movimientos = useMemo(
    () => movimientosDe(current.avisos, reglas, current.acuses),
    [current.avisos, current.acuses, reglas],
  )
  return {
    state: current.state,
    error: current.error,
    avisos: current.avisos,
    movimientos,
    recargar: () => setAttempt((n) => n + 1),
  }
}
