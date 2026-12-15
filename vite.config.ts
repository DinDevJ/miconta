import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

// Con VITE_DEMO=1 el SDK `appwrite` se reemplaza por un backend falso en
// memoria (src/demo/appwrite.ts) con datos ficticios. Sin la variable, la
// compilación es la de producción y no incluye nada de src/demo.
export default defineConfig(({ mode }) => {
  const demo = loadEnv(mode, '.', 'VITE_').VITE_DEMO === '1'
  return {
    plugins: [react()],
    resolve: demo
      ? {
          alias: {
            appwrite: decodeURIComponent(
              new URL('./src/demo/appwrite.ts', import.meta.url).pathname,
            ),
          },
        }
      : {},
  }
})
