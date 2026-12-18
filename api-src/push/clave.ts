import { faltante } from '../../server/telegram.ts'

const VARIABLES = ['VAPID_PUBLIC_KEY']

// La llave pública VAPID para `pushManager.subscribe`. Es pública: sin auth.
export async function GET(): Promise<Response> {
  const falta = faltante(process.env, VARIABLES)
  const [cuerpo, status] = falta
    ? [{ error: `Falta configurar ${falta}.` }, 500]
    : [{ clave: process.env.VAPID_PUBLIC_KEY }, 200]
  return new Response(JSON.stringify(cuerpo), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  })
}
