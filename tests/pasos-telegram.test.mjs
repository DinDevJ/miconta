import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { PASOS_TELEGRAM, GUIA_PUESTA_EN_MARCHA, partesPaso } from '../src/pasosTelegram.ts'

const raiz = new URL('..', import.meta.url)
const leer = (ruta) => readFileSync(new URL(ruta, raiz), 'utf8')

test('los pasos de Telegram cubren BotFather, chat id, variables en Vercel y setWebhook con secret_token', () => {
  const todo = PASOS_TELEGRAM.join('\n')
  for (const t of ['@BotFather', '/newbot', 'getUpdates', 'chat.id', 'Vercel', 'setWebhook', 'secret_token', 'https://miconta.danaus.dev/api/consejero/telegram'])
    assert.ok(todo.includes(t), `falta «${t}»`)
  // El chat id se obtiene antes de registrar el webhook (con webhook, getUpdates no responde).
  const i = (t) => PASOS_TELEGRAM.findIndex((p) => p.includes(t))
  assert.ok(i('getUpdates') < i('setWebhook'))
  assert.ok(i('@BotFather') < i('getUpdates'))
})

test('los pasos nombran exactamente las variables TELEGRAM_* que lee la función y que trae la guía', () => {
  const funcion = leer('api-src/consejero/telegram.ts')
  const deFuncion = new Set(funcion.match(/'TELEGRAM_[A-Z_]+'/g).map((s) => s.slice(1, -1)))
  const dePasos = new Set(PASOS_TELEGRAM.join(' ').match(/TELEGRAM_[A-Z_]+/g))
  assert.deepEqual([...dePasos].sort(), [...deFuncion].sort())
  const guia = leer(GUIA_PUESTA_EN_MARCHA)
  for (const v of dePasos) assert.ok(guia.includes(v), `la guía no menciona ${v}`)
})

test('partesPaso separa el código marcado con acentos graves', () => {
  assert.deepEqual(partesPaso('Abre `x` y `y`.'), [
    { codigo: false, texto: 'Abre ' },
    { codigo: true, texto: 'x' },
    { codigo: false, texto: ' y ' },
    { codigo: true, texto: 'y' },
    { codigo: false, texto: '.' },
  ])
})
