import type { ReactNode } from 'react'
import {
  CalendarRange,
  CircleDollarSign,
  House,
  LayoutGrid,
  LogOut,
  ReceiptText,
  Settings as SettingsIcon,
  ShoppingBag,
  UsersRound,
  type LucideIcon,
} from 'lucide-react'
import { Logo } from './Logo'

export const views = [
  { name: 'Inicio', icon: House },
  { name: 'Libro mensual', icon: LayoutGrid },
  { name: 'Libro anual', icon: CalendarRange },
  { name: 'Ventas', icon: ReceiptText },
  { name: 'Compras', icon: ShoppingBag },
  { name: 'Por cobrar', icon: CircleDollarSign },
] as const
export type View = (typeof views)[number]['name']

// Views that list invoices of the month and show the segmented selector.
export const listViews: View[] = ['Libro mensual', 'Ventas', 'Compras', 'Por cobrar']
const segments: { label: string; view: View }[] = [
  { label: 'Todas', view: 'Libro mensual' },
  { label: 'Ventas', view: 'Ventas' },
  { label: 'Compras', view: 'Compras' },
  { label: 'Por cobrar', view: 'Por cobrar' },
]

export function Brand() {
  return (
    <div className="brand">
      <Logo size={32} />
      miconta
    </div>
  )
}

export function initials(name: string) {
  const words = name
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter(Boolean)
  return (
    words
      .slice(0, 2)
      .map((w) => w[0])
      .join('')
      .toLocaleUpperCase('es') || '?'
  )
}

type NavProps = {
  view: View
  // Another panel (settings or users) covers the views.
  panel: 'ajustes' | 'usuarios' | null
  admin: boolean
  email: string
  name: string
  selectView: (v: View) => void
  openSettings: () => void
  openUsers: () => void
  logout: () => void
}

export function Sidebar(p: NavProps) {
  const current = (v: View) => (!p.panel && p.view === v ? 'page' : undefined)
  return (
    <nav className="side" aria-label="Secciones">
      <Brand />
      <div className="side-items">
        {views.map(({ name, icon: Icon }) => (
          <button
            key={name}
            className="nav"
            aria-current={current(name)}
            onClick={() => p.selectView(name)}
          >
            <Icon size={18} />
            {name}
          </button>
        ))}
        {p.admin && (
          <button
            className="nav"
            aria-label="Administrar usuarios"
            aria-current={p.panel === 'usuarios' ? 'page' : undefined}
            onClick={p.openUsers}
          >
            <UsersRound size={18} />
            Usuarios
          </button>
        )}
      </div>
      <div className="side-foot">
        <button
          className="nav"
          aria-current={p.panel === 'ajustes' ? 'page' : undefined}
          onClick={p.openSettings}
        >
          <SettingsIcon size={18} />
          Configuración
        </button>
        <div className="account">
          <span className="avatar">
            {(p.name || p.email).slice(0, 1).toUpperCase()}
          </span>
          <div>
            <b>{p.name || 'Mi cuenta'}</b>
            <small>{p.email}</small>
          </div>
          <button
            className="icon"
            aria-label="Cerrar sesión"
            title="Cerrar sesión"
            onClick={p.logout}
          >
            <LogOut size={17} />
          </button>
        </div>
      </div>
    </nav>
  )
}

export function TabBar(p: NavProps) {
  const items: { label: string; icon: LucideIcon; view?: View }[] = [
    { label: 'Inicio', icon: House, view: 'Inicio' },
    { label: 'Mensual', icon: LayoutGrid, view: 'Libro mensual' },
    { label: 'Anual', icon: CalendarRange, view: 'Libro anual' },
    { label: 'Cobros', icon: CircleDollarSign, view: 'Por cobrar' },
    { label: 'Ajustes', icon: SettingsIcon },
  ]
  return (
    <nav className="tabbar" aria-label="Secciones">
      {items.map(({ label, icon: Icon, view }) => {
        const active = view
          ? !p.panel && p.view === view
          : p.panel === 'ajustes' || p.panel === 'usuarios'
        return (
          <button
            key={label}
            aria-current={active ? 'page' : undefined}
            onClick={() => (view ? p.selectView(view) : p.openSettings())}
          >
            <Icon size={20} />
            {label}
          </button>
        )
      })}
    </nav>
  )
}

export function Segmented({
  view,
  select,
}: {
  view: View
  select: (v: View) => void
}) {
  return (
    <div className="seg" role="group" aria-label="Filtrar facturas">
      {segments.map(({ label, view: v }) => (
        <button
          key={label}
          aria-pressed={view === v}
          onClick={() => select(v)}
        >
          {label}
        </button>
      ))}
    </div>
  )
}

export function TopBar({
  title,
  children,
}: {
  title?: string
  children?: ReactNode
}) {
  return (
    <header className="top">
      {title ? <h1>{title}</h1> : null}
      <div className="top-grow" />
      {children}
    </header>
  )
}

// Cuenta en Ajustes: en celular no hay barra lateral con estas acciones.
export function CuentaCard({
  email,
  admin,
  openUsers,
  logout,
}: {
  email: string
  admin: boolean
  openUsers: () => void
  logout: () => void
}) {
  return (
    <section className="panel account-section">
      <h2>Cuenta</h2>
      <p className="hint">{email}</p>
      <div className="actions-row">
        {admin && (
          <button className="secondary" onClick={openUsers}>
            Usuarios
          </button>
        )}
        <button className="secondary" onClick={logout}>
          Cerrar sesión
        </button>
      </div>
    </section>
  )
}
