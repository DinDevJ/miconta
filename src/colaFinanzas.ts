// La única cola de guardados de Finanzas (`prefs.finanzas`) para toda la
// página (ver `crearColaCompartida`): Finanzas se conecta al montarse y se
// desconecta al desmontarse; App conecta su vista como base, así que Inicio
// (o Movimientos) puede guardar una compra a meses aunque Finanzas no esté
// montada, sin pisar un reordenamiento en curso y con App al día.
import { loadSettings, saveFinanzas } from './api'
import { crearColaCompartida } from './colaCambios'
import type { Finanzas } from './finanzas'
import type { Settings } from './settings'

export const colaFinanzas = crearColaCompartida<Settings>()

// Aplica `cambio` a lo guardado (`saveFinanzas`), detrás de los guardados en
// curso; lo guardado se pinta en la vista conectada (Finanzas o App). Con
// `soloSiCambia`, no escribe si el cambio no cambia nada.
export const guardarFinanzas = (
  cambio: (f: Finanzas) => Finanzas,
  opciones?: { soloSiCambia?: boolean },
): Promise<Settings> => colaFinanzas.cola.encolar(() => saveFinanzas(cambio, opciones))

// Vuelve a leer las preferencias por la misma cola (tras `CuentaBorrada`).
export const recargarFinanzas = (): Promise<Settings> => colaFinanzas.cola.encolar(loadSettings)
