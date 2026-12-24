// Loads what the free cash flow needs: every invoice, whatever its issue
// month (one issued earlier can be paid in `month`, and an advance can be
// issued after it was paid), and every acuse up to `month`, not only the
// latest of each month (complementary ones were money out too). The fiscal
// loader of the VAT close (Cierre.tsx) is not this one and is unchanged.
import { useEffect, useState } from 'react'
import { listReceiptsSince, listSince, sessionMissing, type Receipt } from './api'
import { message, type Entry } from './model'

type Load = {
  key: string
  state: 'cargando' | 'listo' | 'error'
  error: string
  rows: Entry[]
  receipts: Receipt[]
}

const loading = (key: string): Load => ({
  key,
  state: 'cargando',
  error: '',
  rows: [],
  receipts: [],
})

// `activo` false no carga nada (las metas sin ganancias): queda 'listo' y vacío.
export function useFlujo(
  month: string,
  reload: number,
  activo = true,
): {
  state: 'cargando' | 'listo' | 'error'
  error: string
  retry: () => void
  rows: Entry[]
  receipts: Receipt[]
} {
  const [attempt, setAttempt] = useState(0)
  const key = month + '|' + reload + '|' + attempt + '|' + activo
  const [load, setLoad] = useState<Load>(() => loading(key))
  useEffect(() => {
    if (!activo) {
      setLoad({ ...loading(key), state: 'listo' })
      return
    }
    let active = true
    setLoad(loading(key))
    Promise.all([listSince('0000-01', '9999-12'), listReceiptsSince('0000-01', month)])
      .then(([rows, receipts]) => {
        if (active) setLoad({ key, state: 'listo', error: '', rows, receipts })
      })
      .catch((e) => {
        // Without a session the ledger signs out; nothing to show here.
        if (active && !sessionMissing(e))
          setLoad({ ...loading(key), state: 'error', error: message(e) })
      })
    return () => {
      active = false
    }
  }, [key])
  const current = load.key === key ? load : loading(key)
  return {
    state: current.state,
    error: current.error,
    retry: () => setAttempt((n) => n + 1),
    rows: current.rows,
    receipts: current.receipts,
  }
}
