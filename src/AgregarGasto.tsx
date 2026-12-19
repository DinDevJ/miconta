import { useRef, useState } from 'react'
import { Plus } from 'lucide-react'
import type { Cuenta } from './finanzas'
import { GastoDialog } from './GastoDialog'
import { puedeAnotarGastos, textoGastosAnotados } from './gastoManual'
import type { Aviso } from './movimientos'

// El aviso «Gasto anotado …» y el mes del último gasto (Movimientos lo
// muestra solo en ese mes).
export type AvisoGasto = { mes: string; texto: string }

// «Agregar gasto» para Inicio, Finanzas y Movimientos: abre el mismo
// `GastoDialog` y, al cerrarlo con al menos un gasto guardado (con «Guardar» o
// con «Guardar y anotar otro»), llama a `trasAnotar` con todos, en orden, para
// que la página recargue lo que deriva de los avisos, y deja el aviso
// «Gasto anotado …» en `aviso`. Cerrar sin guardar nada no recarga.
export function useAgregarGasto(cuentas: Cuenta[], trasAnotar: (anotados: Aviso[]) => void) {
  const [abierto, setAbierto] = useState(false),
    [aviso, setAviso] = useState<AvisoGasto | null>(null)
  // Los guardados con el diálogo abierto (un ref: el cierre no espera un render).
  const anotados = useRef<Aviso[]>([])
  const terminar = (ultimo?: Aviso) => {
    const todos = ultimo ? [...anotados.current, ultimo] : anotados.current
    anotados.current = []
    setAbierto(false)
    if (!todos.length) return
    const texto = textoGastosAnotados(todos)
    setAviso(texto ? { mes: todos[todos.length - 1].fecha.slice(0, 7), texto } : null)
    trasAnotar(todos)
  }
  return {
    puede: puedeAnotarGastos(cuentas),
    abrir: () => {
      anotados.current = []
      setAviso(null)
      setAbierto(true)
    },
    aviso,
    limpiarAviso: () => setAviso(null),
    dialogo: abierto ? (
      <GastoDialog
        cuentas={cuentas}
        close={() => terminar()}
        guardado={(a) => terminar(a ?? undefined)}
        anotado={(a) => anotados.current.push(a)}
      />
    ) : null,
  }
}

// El botón «Agregar gasto» (Inicio y el título de Finanzas lo llevan como
// `primary`; Movimientos, como `secondary`).
export function BotonAgregarGasto({
  abrir,
  clase = 'primary',
  disabled,
}: {
  abrir: () => void
  clase?: 'primary' | 'secondary'
  disabled?: boolean
}) {
  return (
    <button className={clase} disabled={disabled} onClick={abrir}>
      <Plus size={16} aria-hidden="true" /> Agregar gasto
    </button>
  )
}
