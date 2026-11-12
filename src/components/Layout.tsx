import { NavLink, Outlet, useNavigate } from 'react-router-dom'
import { useState } from 'react'
import {
  BarChart3,
  CheckSquare,
  Columns3,
  LogOut,
  Menu,
  Package,
  Receipt,
  RotateCcw,
  Target,
  Undo2,
  Users,
  X,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAuth } from '@/lib/auth'
import { Button } from '@/components/ui/button'

const NAV = [
  { to: '/', label: 'Painel', icon: BarChart3 },
  { to: '/funil', label: 'Funil', icon: Columns3 },
  { to: '/tarefas', label: 'Tarefas', icon: CheckSquare },
  { to: '/contatos', label: 'Contatos', icon: Users },
  { to: '/pedidos', label: 'Pedidos', icon: Receipt },
  { to: '/pos-venda', label: 'Pós-venda', icon: RotateCcw },
  { to: '/recuperacao', label: 'Recuperação', icon: Undo2 },
  { to: '/catalogo', label: 'Catálogo', icon: Package },
  { to: '/metas', label: 'Metas', icon: Target },
]

function Brand() {
  return (
    <div className="px-5 py-5">
      <p className="text-[10px] font-semibold uppercase tracking-[0.25em] text-slate-400">
        AllPremmy
      </p>
      <p className="text-lg font-semibold tracking-tight text-slate-900">CRM</p>
    </div>
  )
}

export default function Layout() {
  const { user, signOut } = useAuth()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)

  const links = (
    <nav className="flex flex-col gap-1 px-3">
      {NAV.map((item) => (
        <NavLink
          key={item.to}
          to={item.to}
          end={item.to === '/'}
          onClick={() => setOpen(false)}
          className={({ isActive }) =>
            cn(
              'flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors',
              isActive
                ? 'bg-slate-900 text-white'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900',
            )
          }
        >
          <item.icon className="h-4 w-4" />
          {item.label}
        </NavLink>
      ))}
    </nav>
  )

  return (
    <div className="flex min-h-screen bg-slate-50">
      <aside className="hidden w-60 shrink-0 border-r bg-white lg:flex lg:flex-col">
        <Brand />
        <div className="flex-1">{links}</div>
        <div className="border-t p-3">
          <div className="mb-2 px-2 text-xs text-slate-500">
            <p className="font-medium text-slate-700">{user?.name || 'Equipe'}</p>
            <p className="truncate">{user?.email}</p>
          </div>
          <Button
            variant="ghost"
            size="sm"
            className="w-full justify-start"
            onClick={() => {
              signOut()
              navigate('/login')
            }}
          >
            <LogOut className="h-4 w-4" /> Sair
          </Button>
        </div>
      </aside>

      {open ? (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-black/40" onClick={() => setOpen(false)} />
          <div className="absolute inset-y-0 left-0 w-64 bg-white shadow-xl">
            <div className="flex items-center justify-between">
              <Brand />
              <button className="mr-3 rounded p-2" onClick={() => setOpen(false)}>
                <X className="h-4 w-4" />
              </button>
            </div>
            {links}
          </div>
        </div>
      ) : null}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center gap-3 border-b bg-white px-4 py-3 lg:hidden">
          <button className="rounded p-2 hover:bg-slate-100" onClick={() => setOpen(true)}>
            <Menu className="h-5 w-5" />
          </button>
          <span className="font-semibold">CRM AllPremmy</span>
        </header>
        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 lg:px-8">
          <Outlet />
        </main>
      </div>
    </div>
  )
}
