// Pasos para conectar el bot de Telegram del consejero (Configuración ›
// Consejero). Lo marcado con acentos graves se muestra como código. El detalle
// está en la guía de puesta en marcha.
export const GUIA_PUESTA_EN_MARCHA = 'docs/paso5-puesta-en-marcha.md'

export const PASOS_TELEGRAM = [
  'En Telegram, escribe a `@BotFather`, manda `/newbot` y guarda el token del bot.',
  'Escríbele cualquier mensaje a tu bot y abre `https://api.telegram.org/bot<TOKEN>/getUpdates`: el número en `message.chat.id` es tu chat id. Hazlo antes del webhook.',
  'En Vercel › Settings › Environment Variables agrega `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` y `TELEGRAM_WEBHOOK_SECRET` (una cadena aleatoria), y vuelve a desplegar.',
  'Registra el webhook con `setWebhook`: `url` = `https://miconta.danaus.dev/api/consejero/telegram` y `secret_token` = el valor de `TELEGRAM_WEBHOOK_SECRET`.',
]

// Separa un paso en texto y código.
export function partesPaso(paso: string): { codigo: boolean; texto: string }[] {
  return paso
    .split('`')
    .map((texto, i) => ({ codigo: i % 2 === 1, texto }))
    .filter((p) => p.texto !== '')
}
