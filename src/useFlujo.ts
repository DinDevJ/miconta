// Loads what the free cash flow needs: every invoice issued up to `month`
// (one issued earlier can be paid in it) and every acuse up to `month`, not
// only the latest of each month (complementary ones were money out too).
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

export function useFlujo(
  month: string,
  reload: number,
): {
  state: 'cargando' | 'listo' | 'error'
  error: string
  retry: () => void
  rows: Entry[]
  receipts: Receipt[]
} {
  const [attempt, setAttempt] = useState(0)
  const key = month + '|' + reload + '|' + attempt
  const [load, setLoad] = useState<Load>(() => loading(key))
  useEffect(() => {
    let active = true
    setLoad(loading(key))
    Promise.all([listSince('0000-01', month), listReceiptsSince('0000-01', month)])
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
