// Las metas del dueño (`listMetas`) y su guardado, y lo que hace falta para
// calcular su avance: las facturas del flujo (`useFlujo`) solo si hay una
// ganancia ya empezada, y los avisos para el saldo estimado de los apartados
// (`useMovimientosRango` + `estimados`, como Finanzas) solo si hay una compra
// ligada a uno. Los guardados van uno tras otro (una sola cola, compartida por
// Inicio y la vista) y la lista toma lo que devuelve `api.ts`: lo guardado.
import { useEffect, useMemo, useRef, useState } from 'react'
import { borrarMeta, crearMeta, editarMeta, listMetas, sessionMissing } from './api'
import { mesInicialAvisos } from './calendario'
import { mesMenos } from './inicio'
import type { DatosMeta, Meta } from './metas'
import { avanceMeta, type Avance, type CtxAvance } from './metasAvance'
import { MetaBorrada } from './metasGuardado'
import { conMeta, dependeDeDatos, estadosDeCarga, necesitaDatos, sinMeta, type EstadoCarga } from './metasVista'
import { message } from './model'
import { estimados, type Estimado } from './rendimiento'
import type { Settings } from './settings'
import { useFlujo } from './useFlujo'
import { useMovimientosRango } from './useMovimientos'

export type Guardado =
  | { tipo: 'crear'; id: string; datos: DatosMeta }
  // `cambio` se aplica a la meta como está guardada ahora (`editarMeta`).
  | { tipo: 'editar'; id: string; cambio: (m: Meta) => Meta }
  | { tipo: 'borrar'; id: string }

// Una sola cola para todo guardado de metas: un +1 en Inicio y otro en la
// vista (o dos clics seguidos) van uno tras otro, y cada uno relee la fila.
let cola: Promise<unknown> = Promise.resolve()
function enCola<T>(f: () => Promise<T>): Promise<T> {
  const r = cola.then(f, f)
  cola = r.catch(() => undefined)
  return r
}

type Carga = { estado: 'cargando' | 'listo' | 'error'; metas: Meta[]; error: string }

export function useMetas(): {
  estado: 'cargando' | 'listo' | 'error'
  metas: Meta[]
  error: string
  recargar(): void
  guardar(g: Guardado): Promise<Meta | null>
} {
  const [intento, setIntento] = useState(0)
  const [carga, setCarga] = useState<Carga>({ estado: 'cargando', metas: [], error: '' })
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
    setCarga((c) => (c.estado === 'listo' ? c : { estado: 'cargando', metas: [], error: '' }))
    listMetas()
      .then((metas) => {
        if (activo) setCarga({ estado: 'listo', metas, error: '' })
      })
      .catch((e) => {
        // Sin sesión el libro cierra la sesión; aquí no hay nada que mostrar.
        if (activo && !sessionMissing(e)) setCarga({ estado: 'error', metas: [], error: message(e) })
      })
    return () => {
      activo = false
    }
  }, [intento])
  async function guardar(g: Guardado): Promise<Meta | null> {
    try {
      const r = await enCola(async () => {
        if (g.tipo === 'crear') return crearMeta(g.id, g.datos)
        if (g.tipo === 'editar') return editarMeta(g.id, g.cambio)
        await borrarMeta(g.id)
        return null
      })
      if (montado.current) setCarga((c) => ({ ...c, metas: r ? conMeta(c.metas, r) : sinMeta(c.metas, g.id) }))
      return r
    } catch (e) {
      // Otra sesión (o Muse) la borró: deja de verse aquí también.
      if (e instanceof MetaBorrada && montado.current) setCarga((c) => ({ ...c, metas: sinMeta(c.metas, g.id) }))
      throw e
    }
  }
  return {
    estado: carga.estado,
    metas: carga.metas,
    error: carga.error,
    recargar: () => setIntento((n) => n + 1),
    guardar,
  }
}

const SIN_ESTIMADOS = new Map<string, Estimado>()

// Lo que necesita `avanceMeta` para estas metas. `avance(m)` da «Calculando…»
// (sin cifras) mientras carga lo que la meta usa, y un aviso si falló. Solo se
// carga lo que piden `metas` (Inicio pasa solo las del mes); `todas` son las
// guardadas, para avisar de un apartado que también es de otra meta.
export function useAvanceMetas(
  metas: Meta[],
  settings: Settings,
  hoy: string,
  todas: Meta[] = metas,
): {
  estado: EstadoCarga
  // El de los totales por ámbito: solo dependen de los avisos.
  estadoTotales: EstadoCarga
  error: string
  reintentar(): void
  ctx: CtxAvance
  avance(m: Meta): Avance
} {
  const mes = hoy.slice(0, 7)
  const finanzas = settings.finanzas
  const nec = useMemo(() => necesitaDatos(metas, finanzas.cuentas, hoy), [metas, finanzas.cuentas, hoy])
  const flujo = useFlujo(mes, 0, nec.flujo)
  // El mismo rango de avisos que Finanzas: el saldo estimado sale igual.
  const desde = [mesMenos(mes, 12), mesInicialAvisos(hoy)].sort()[0]
  const mov = useMovimientosRango(desde, mes, settings, nec.avisos)
  const avisosListos = nec.avisos && mov.state === 'listo'
  const est = useMemo(
    () => (avisosListos ? estimados(finanzas, mov.movimientos, hoy, desde) : SIN_ESTIMADOS),
    [avisosListos, finanzas, mov.movimientos, hoy, desde],
  )
  const ctx = useMemo<CtxAvance>(
    () => ({ hoy, finanzas, estimados: est, rows: flujo.rows, receipts: flujo.receipts, metas: todas }),
    [hoy, finanzas, est, flujo.rows, flujo.receipts, todas],
  )
  const { estado, totales: estadoTotales } = estadosDeCarga(nec, flujo.state, mov.state)
  const estadoDe = (m: Meta) => (m.tipo === 'ganancia' ? flujo.state : mov.state)
  return {
    estado,
    estadoTotales,
    error: (nec.flujo ? flujo.error : '') || (nec.avisos ? mov.error : ''),
    reintentar: () => {
      if (flujo.state === 'error') flujo.retry()
      if (mov.state === 'error') mov.recargar()
    },
    ctx,
    avance: (m) => {
      if (dependeDeDatos(m, finanzas.cuentas, hoy)) {
        const e = estadoDe(m)
        if (e === 'cargando') return { estado: 'sin-avance', texto: 'Calculando…', porcentaje: null }
        if (e === 'error') return { estado: 'sin-avance', texto: 'No pude calcular el avance.', porcentaje: null }
      }
      return avanceMeta(m, ctx)
    },
  }
}
