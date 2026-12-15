export type TemaPref = 'sistema' | 'claro' | 'oscuro'

export const TEMA_KEY = 'miconta-tema'

// Si cambia esta lógica, replicarla en public/tema.js (corre antes de React).
export function readTema(raw: string | null): TemaPref {
  return raw === 'claro' || raw === 'oscuro' ? raw : 'sistema'
}

export function temaAttr(pref: TemaPref): 'light' | 'dark' | null {
  return pref === 'claro' ? 'light' : pref === 'oscuro' ? 'dark' : null
}
