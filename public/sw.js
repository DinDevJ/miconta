// Service worker de miconta: solo notificaciones push.
// No intercepta peticiones ni guarda nada en caché, para que el dueño nunca se
// quede con una versión vieja de la app ni con respuestas de Appwrite guardadas.
self.addEventListener('install', () => {
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim())
})

const RESPALDO = { titulo: 'miconta', cuerpo: 'Tienes un aviso nuevo.', url: '/', etiqueta: undefined }
const texto = (v) => typeof v === 'string' && v.length > 0
// Solo rutas de este mismo origen ("/..."), nunca otro sitio. Se compara el
// origen ya resuelto: el navegador lee "//otro-sitio" y "/\otro-sitio" como otro sitio.
function rutaPropia(u) {
  if (!texto(u) || !u.startsWith('/')) return false
  try {
    return new URL(u, self.location.origin).origin === self.location.origin
  } catch {
    return false
  }
}

// El contenido es un ContenidoPush (src/push.ts): { titulo, cuerpo, url, etiqueta }.
function contenido(data) {
  if (!data) return RESPALDO
  try {
    const c = data.json()
    if (c && texto(c.titulo) && texto(c.cuerpo) && rutaPropia(c.url))
      return { titulo: c.titulo, cuerpo: c.cuerpo, url: c.url, etiqueta: texto(c.etiqueta) ? c.etiqueta : undefined }
  } catch {
    // Datos que no son JSON: se muestra el aviso genérico.
  }
  return RESPALDO
}

// userVisibleOnly obliga a mostrar una notificación por cada push.
self.addEventListener('push', (event) => {
  const c = contenido(event.data)
  event.waitUntil(
    self.registration.showNotification(c.titulo, {
      body: c.cuerpo,
      icon: '/icons/icon-192.png',
      tag: c.etiqueta,
      data: { url: c.url },
    }),
  )
})

async function abrir(url) {
  const ventanas = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
  const propia = ventanas.find((v) => new URL(v.url).origin === self.location.origin)
  if (propia) {
    try {
      // Se enfoca primero: el permiso para enfocar dura poco tras el toque.
      await propia.focus()
      await propia.navigate(url)
      return
    } catch {
      // navigate falla si este service worker no controla la ventana: se abre otra.
    }
  }
  await self.clients.openWindow(url)
}

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = event.notification.data?.url
  event.waitUntil(abrir(rutaPropia(url) ? url : '/'))
})
