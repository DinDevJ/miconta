import { Component, type ReactNode } from 'react'
import { Logo } from './Logo'

// Keep one malformed invoice from blanking the whole app.
export class ErrorBoundary extends Component<
  { children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    if (!this.state.failed) return this.props.children
    return (
      <main className="loading">
        <Logo size={44} />
        <section className="card error-card">
          <p role="alert">
            Ocurrió un error al mostrar esta pantalla. Tus datos siguen
            guardados.
          </p>
          <button className="secondary" onClick={() => location.reload()}>
            Volver a cargar
          </button>
        </section>
      </main>
    )
  }
}
