// Deslizar a la izquierda una fila de Movimientos (solo avisos ignorados, solo
// con el dedo) para mostrar «Eliminar». Lógica pura y probada; la vista
// (`Movimientos.tsx`) solo mueve la fila con la variable CSS `--desliz`.
import type { TipoMov } from './movimientos.ts'

// Desplazamiento a la izquierda (px) desde el que la fila queda abierta.
export const UMBRAL_ABRIR = 72
// Ancho del botón «Eliminar» detrás de la fila (px); igual que en style.css.
export const ANCHO_BORRAR = 88
// Lo que hay que moverse antes de decidir si el gesto es horizontal o scroll.
const DECIDIR = 10

// Solo el dedo (o un puntero grueso que no sea mouse) desliza la fila.
export function esTactil(pointerType: string, grueso: boolean): boolean {
  return pointerType === 'touch' || (grueso && pointerType !== 'mouse')
}

// Solo los avisos ignorados se pueden borrar deslizando.
export function sePuedeDeslizar(m: { tipo: TipoMov }): boolean {
  return m.tipo === 'ignorado'
}

// null mientras el dedo no se ha movido ~10 px; luego, el eje con más
// desplazamiento. En empate es 'vertical': el scroll nunca se pierde.
export function decidirGesto(dx: number, dy: number): 'horizontal' | 'vertical' | null {
  if (Math.abs(dx) < DECIDIR && Math.abs(dy) < DECIDIR) return null
  return Math.abs(dx) > Math.abs(dy) ? 'horizontal' : 'vertical'
}

// Dónde va la fila (px, ≤ 0) con el dedo movido `dx` desde donde empezó.
export function posicion(dx: number, abierta: boolean): number {
  const p = (abierta ? -ANCHO_BORRAR : 0) + dx
  return Math.min(0, Math.max(-ANCHO_BORRAR, p))
}

// Al soltar: una fila cerrada se abre si se deslizó al menos `UMBRAL_ABRIR` a
// la izquierda; una abierta se cierra si se deslizó a la derecha.
export function abiertaAlSoltar(dx: number, abierta: boolean): boolean {
  return abierta ? dx <= 0 : dx <= -UMBRAL_ABRIR
}
