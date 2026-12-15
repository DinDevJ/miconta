import { useState } from 'react'
import { Monitor, Moon, Sun } from 'lucide-react'
import { readTema, temaAttr, TEMA_KEY, type TemaPref } from './theme'

function leer(): TemaPref {
  try {
    return readTema(localStorage.getItem(TEMA_KEY))
  } catch {
    return 'sistema'
  }
}

// Color de la barra del navegador: fijo con tema explícito, por sistema si no.
function colorBarra(pref: TemaPref) {
  const fijo = pref === 'claro' ? '#f4f5f9' : pref === 'oscuro' ? '#0b0e17' : null
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => {
    const media = m.getAttribute('media') ?? ''
    m.setAttribute(
      'content',
      fijo ?? (media.includes('dark') ? '#0b0e17' : '#f4f5f9'),
    )
  })
}

function aplicar(pref: TemaPref) {
  const attr = temaAttr(pref)
  if (attr) document.documentElement.setAttribute('data-theme', attr)
  else document.documentElement.removeAttribute('data-theme')
  colorBarra(pref)
  try {
    localStorage.setItem(TEMA_KEY, pref)
  } catch {
    /* sin almacenamiento: el cambio solo dura esta sesión */
  }
}

const opciones: { pref: TemaPref; nombre: string; icon: typeof Sun }[] = [
  { pref: 'sistema', nombre: 'Sistema', icon: Monitor },
  { pref: 'claro', nombre: 'Claro', icon: Sun },
  { pref: 'oscuro', nombre: 'Oscuro', icon: Moon },
]

function useTema() {
  const [pref, setPref] = useState<TemaPref>(leer)
  return [
    pref,
    (next: TemaPref) => {
      aplicar(next)
      setPref(next)
    },
  ] as const
}

export function TemaToggle() {
  const [pref, set] = useTema()
  const actual = opciones.findIndex((o) => o.pref === pref)
  const { nombre, icon: Icon } = opciones[actual]
  return (
    <button
      type="button"
      className="icon tema-toggle"
      aria-label={`Tema: ${nombre}`}
      title={`Tema: ${nombre}`}
      onClick={() => set(opciones[(actual + 1) % opciones.length].pref)}
    >
      <Icon size={18} />
    </button>
  )
}

export function TemaSelector() {
  const [pref, set] = useTema()
  return (
    <fieldset className="tema-selector">
      <legend>Tema</legend>
      {opciones.map(({ pref: p, nombre, icon: Icon }) => (
        <label key={p}>
          <input
            type="radio"
            name="tema"
            checked={pref === p}
            onChange={() => set(p)}
          />
          <Icon size={16} />
          {nombre}
        </label>
      ))}
    </fieldset>
  )
}
