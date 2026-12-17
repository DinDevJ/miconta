// Loads the month's phone notices and acuses and turns them into movements
// with the saved rules. `recargar` reloads after a correction: figures already
// loaded for the month stay on screen until the new ones arrive (no flash of
// "Cargando…" that would move the page); after an error it shows the loading
// state again.
import { useEffect, useMemo, useState } from 'react'
import { listMovimientos, listReceiptsSince, sessionMissing, type Receipt } from './api'
import { message } from './model'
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

export function useMovimientos(
  month: string,
  settings: Settings,
): {
  state: 'cargando' | 'listo' | 'error'
  error: string
  avisos: Aviso[]
  movimientos: Movimiento[]
  recargar: () => void
} {
  const [attempt, setAttempt] = useState(0)
  const key = month
  const [load, setLoad] = useState<Load>(() => loading(key))
  useEffect(() => {
    let active = true
    setLoad((previa) => (previa.key === key && previa.state === 'listo' ? previa : loading(key)))
    // El pago al SAT de un mes se hace en un mes posterior: se cargan todos los
    // acuses hasta este mes (uno por mes, son pocos), como el servidor.
    Promise.all([listMovimientos(month), listReceiptsSince('0000-01', month)])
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
  }, [month, key, attempt])
  const current = load.key === key ? load : loading(key)
  const movimientos = useMemo(
    () => movimientosDe(current.avisos, settings.reglas, current.acuses),
    [current.avisos, current.acuses, settings.reglas],
  )
  return {
    state: current.state,
    error: current.error,
    avisos: current.avisos,
    movimientos,
    recargar: () => setAttempt((n) => n + 1),
  }
}

const mesAnterior = (month: string, n: number) => {
  const i = +month.slice(0, 4) * 12 + (+month.slice(5, 7) - 1) - n
  return Math.floor(i / 12) + '-' + String((i % 12) + 1).padStart(2, '0')
}

// Los movimientos de `month` y los dos meses anteriores juntos: el periodo de
// corte de una tarjeta puede empezar hasta dos meses antes.
export function useMovimientosRecientes(month: string, settings: Settings) {
  const a = useMovimientos(month, settings)
  const b = useMovimientos(mesAnterior(month, 1), settings)
  const c = useMovimientos(mesAnterior(month, 2), settings)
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
