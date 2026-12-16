// Loads the month's phone notices and acuses and turns them into movements
// with the saved rules. `recargar` reloads after a correction.
import { useEffect, useMemo, useState } from 'react'
import { listMovimientos, listReceipts, sessionMissing, type Receipt } from './api'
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
  const key = month + '|' + attempt
  const [load, setLoad] = useState<Load>(() => loading(key))
  useEffect(() => {
    let active = true
    setLoad(loading(key))
    Promise.all([listMovimientos(month), listReceipts(month)])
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
  }, [month, key])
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
