// Los préstamos del dueño (`listPrestamos`) y su guardado. Los guardados van
// uno tras otro (una sola cola de módulo, compartida por todas las vistas que
// usen el hook) y la lista toma lo que devuelve `api.ts`: lo guardado.
import { useEffect, useRef, useState } from 'react'
import { borrarPrestamo, crearPrestamo, editarPrestamo, leerPrestamo, listPrestamos, sessionMissing } from './api'
import { message } from './model'
import type { DatosPrestamo, Prestamo } from './prestamos'
import { PrestamoBorrado, conPrestamo, sinPrestamo } from './prestamosGuardado'

export type GuardadoPrestamo =
  | { tipo: 'crear'; id: string; datos: DatosPrestamo }
  // `cambio` se aplica al préstamo como está guardado ahora (`editarPrestamo`).
  | { tipo: 'editar'; id: string; cambio: (p: Prestamo) => Prestamo }
  | { tipo: 'borrar'; id: string }
  // Solo lee lo guardado ahora (en la cola, tras lo pendiente), sin escribir.
  | { tipo: 'leer'; id: string }

// Una sola cola para todo guardado de préstamos: dos casillas marcadas seguidas
// (o en dos lugares) van una tras otra, y cada una relee la fila.
let cola: Promise<unknown> = Promise.resolve()
function enCola<T>(f: () => Promise<T>): Promise<T> {
  const r = cola.then(f, f)
  cola = r.catch(() => undefined)
  return r
}

type Carga = { estado: 'cargando' | 'listo' | 'error'; prestamos: Prestamo[]; error: string }

export function usePrestamos(): {
  estado: 'cargando' | 'listo' | 'error'
  prestamos: Prestamo[]
  error: string
  recargar(): void
  guardar(g: GuardadoPrestamo): Promise<Prestamo | null>
} {
  const [intento, setIntento] = useState(0)
  const [carga, setCarga] = useState<Carga>({ estado: 'cargando', prestamos: [], error: '' })
  const montado = useRef(true)
  useEffect(() => {
    montado.current = true
    return () => {
      montado.current = false
    }
  }, [])
  useEffect(() => {
    let activo = true
    // Al recargar, lo que ya se ve se queda hasta que llega lo nuevo.
    setCarga((c) => (c.estado === 'listo' ? c : { estado: 'cargando', prestamos: [], error: '' }))
    listPrestamos()
      .then((prestamos) => {
        if (activo) setCarga({ estado: 'listo', prestamos, error: '' })
      })
      .catch((e) => {
        // Sin sesión el libro cierra la sesión; aquí no hay nada que mostrar.
        if (activo && !sessionMissing(e)) setCarga({ estado: 'error', prestamos: [], error: message(e) })
      })
    return () => {
      activo = false
    }
  }, [intento])
  async function guardar(g: GuardadoPrestamo): Promise<Prestamo | null> {
    try {
      const r = await enCola(async () => {
        if (g.tipo === 'crear') return crearPrestamo(g.id, g.datos)
        if (g.tipo === 'editar') return editarPrestamo(g.id, g.cambio)
        if (g.tipo === 'leer') return leerPrestamo(g.id)
        await borrarPrestamo(g.id)
        return null
      })
      if (montado.current)
        setCarga((c) => ({ ...c, prestamos: r ? conPrestamo(c.prestamos, r) : sinPrestamo(c.prestamos, g.id) }))
      return r
    } catch (e) {
      // Otra sesión lo borró: deja de verse aquí también.
      if (e instanceof PrestamoBorrado && montado.current)
        setCarga((c) => ({ ...c, prestamos: sinPrestamo(c.prestamos, g.id) }))
      throw e
    }
  }
  return {
    estado: carga.estado,
    prestamos: carga.prestamos,
    error: carga.error,
    recargar: () => setIntento((n) => n + 1),
    guardar,
  }
}
