// Enlace profundo de la notificación de cajita: `/?pendiente=<id>`.
// Se lee después del inicio de sesión, así que sobrevive al login; el nombre
// no choca con `userId`/`secret` (recuperar la contraseña).

const ID = /^[A-Za-z0-9_-]{1,36}$/

// El id del pendiente, o null si falta o no tiene la forma de un id de fila.
export function leerPendiente(search: string): string | null {
  const id = new URLSearchParams(search).get('pendiente')
  return id !== null && ID.test(id) ? id : null
}

// La búsqueda sin `pendiente`: '' o '?…' con los demás parámetros.
export function sinPendiente(search: string): string {
  const p = new URLSearchParams(search)
  p.delete('pendiente')
  const resto = p.toString()
  return resto ? '?' + resto : ''
}

// Si el aviso sigue pendiente se enfoca su formulario; si ya se contestó, se
// eliminó o nunca fue pendiente, ya está registrado.
export function destinoPendiente(
  id: string,
  pendientes: { id: string }[],
): 'enfocar' | 'registrado' {
  return pendientes.some((p) => p.id === id) ? 'enfocar' : 'registrado'
}
