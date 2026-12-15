// Bandera del modo demo (VITE_DEMO=1) y credenciales de demostración. En la
// compilación de producción DEMO es `false` y Vite elimina lo que depende de él.
export const DEMO = import.meta.env.VITE_DEMO === '1'
export const DEMO_EMAIL = 'demo@miconta.mx'
export const DEMO_PASSWORD = 'demo1234'
