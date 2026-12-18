import type { ClaveBanco } from './tarjetas.ts'

// Los bancos con logotipo real en public/bancos (fuentes y licencias en
// InsigniaBanco.tsx). Los demás conservan su insignia de texto. El de Banco del
// Bienestar (ancho, con letras) no se leía a 16 px y volvió a su insignia de texto.
export const LOGOS_BANCO: Partial<Record<ClaveBanco, string>> = {
  nu: '/bancos/nu.svg',
  bbva: '/bancos/bbva.svg',
  mp: '/bancos/mercadopago.svg',
}

// Logotipos que son solo un ícono, sin el nombre escrito (el de Mercado Pago):
// a 16 px no se reconocen, así que la insignia pone además su texto corto visible.
export const LOGOS_SIN_NOMBRE: ReadonlySet<ClaveBanco> = new Set<ClaveBanco>(['mp'])

export const logoBanco = (banco: ClaveBanco | null): string | null => (banco && LOGOS_BANCO[banco]) ?? null

export const logoSinNombre = (banco: ClaveBanco | null): boolean => !!banco && !!LOGOS_BANCO[banco] && LOGOS_SIN_NOMBRE.has(banco)
