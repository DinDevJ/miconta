import type { ClaveBanco } from './tarjetas.ts'

// Los bancos con logotipo real en public/bancos (fuentes y licencias en
// InsigniaBanco.tsx). Los demás conservan su insignia de texto.
export const LOGOS_BANCO: Partial<Record<ClaveBanco, string>> = {
  nu: '/bancos/nu.svg',
  bbva: '/bancos/bbva.svg',
  mp: '/bancos/mercadopago.svg',
  bienestar: '/bancos/bienestar.png',
}

export const logoBanco = (banco: ClaveBanco | null): string | null => (banco && LOGOS_BANCO[banco]) ?? null
