import { NavLink, Outlet, useNavigate } from 'react-router-dom'
import { useState } from 'react'
import {
  BarChart3,
  Building2,
  CheckSquare,
  CalendarCheck,
  Megaphone,
  Star as StarIcon,
  Ticket,
  Instagram,
  Columns3,
  LogOut,
  Menu,
  MessageCircle,
  Plug,
  CreditCard as CreditoIcon,
  Database as DbIcon,
  QrCode,
  Package,
  Receipt,
  RotateCcw,
  ShieldCheck,
  Store,
  Target,
  TrendingUp,
  Trophy,
  Truck,
  Undo2,
  Upload,
  Users,
  Wallet2,
  X,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAuth } from '@/lib/auth'
import { Button } from '@/components/ui/button'

type NavItem = { to: string; label: string; icon: typeof BarChart3; adminOnly?: boolean }

const NAV: NavItem[] = [
  { to: '/meu-painel', label: 'Meu painel', icon: Trophy },
  { to: '/', label: 'Painel', icon: BarChart3 },
  { to: '/relatorios', label: 'Resultados', icon: TrendingUp },
  { to: '/funil', label: 'Funil', icon: Columns3 },
  { to: '/agenda', label: 'Agenda do dia', icon: CalendarCheck },
  { to: '/meta-cliente', label: 'Meta: cliente em toda venda', icon: Target, adminOnly: true },
  { to: '/campanhas', label: 'Campanhas', icon: Megaphone, adminOnly: true },
  { to: '/cupons', label: 'Cupons', icon: Ticket, adminOnly: true },
  { to: '/conversas-instagram', label: 'Instagram', icon: Instagram, adminOnly: true },
  { to: '/tarefas', label: 'Tarefas', icon: CheckSquare },
  { to: '/conversas', label: 'Conversas', icon: MessageCircle },
  { to: '/base-clientes', label: 'Base de clientes', icon: Users, adminOnly: true },
  { to: '/contatos', label: 'Contatos', icon: Users },
  { to: '/contatos/importar', label: 'Importar contatos', icon: Upload },
  { to: '/pedidos', label: 'Pedidos', icon: Receipt },
  { to: '/frete', label: 'Frete e envio', icon: Truck, adminOnly: true },
  { to: '/financeiro/recebiveis', label: 'Recebíveis', icon: Wallet2 },
  { to: '/financeiro/configuracoes', label: 'Financeiro', icon: Building2, adminOnly: true },
  { to: '/pos-venda', label: 'Trocas', icon: RotateCcw },
  { to: '/nps', label: 'NPS e satisfação', icon: StarIcon, adminOnly: true },
  { to: '/recuperacao', label: 'Recuperação', icon: Undo2 },
  { to: '/catalogo', label: 'Catálogo', icon: Package },
  { to: '/publicar-app', label: 'Publicar no app', icon: Upload, adminOnly: true },
  { to: '/metas', label: 'Metas', icon: Target },
  { to: '/revendedores', label: 'Revendedores', icon: Store, adminOnly: true },
  { to: '/integracoes', label: 'Integrações', icon: Plug, adminOnly: true },
  // `adminOnly` por SEGURANÇA: estas duas telas guardam credencial de dinheiro
  // (token do Mercado Pago e chave Pix). Vendedor não precisa e não deve ver.
  { to: '/pagamentos', label: 'Pagamentos', icon: CreditoIcon, adminOnly: true },
  { to: '/chave-pix', label: 'Chave Pix', icon: QrCode, adminOnly: true },
  { to: '/financeiro/tiny', label: 'Resumo Tiny', icon: DbIcon, adminOnly: true },
  { to: '/financeiro/contas', label: 'Contas do Tiny', icon: Wallet2, adminOnly: true },
  { to: '/equipe', label: 'Equipe', icon: ShieldCheck, adminOnly: true },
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
  const { user, isAdmin, signOut } = useAuth()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)

  const items = NAV.filter((i) => !i.adminOnly || isAdmin)

  const links = (
    <nav className="flex flex-col gap-1 px-3">
      {items.map((item) => (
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
          <NavLink
            to="/minha-conta"
            onClick={() => setOpen(false)}
            className="mb-2 block rounded-lg px-2 py-2 text-xs text-slate-500 hover:bg-slate-100"
          >
            <p className="font-medium text-slate-700">{user?.name || 'Equipe'}</p>
            <p className="truncate">{user?.email}</p>
            <p className="mt-1 inline-block rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-slate-600">
              {isAdmin ? 'Administrador' : 'Vendedor'}
            </p>
            <p className="mt-1 text-[11px] text-slate-400">Trocar senha →</p>
          </NavLink>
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
          <div className="absolute inset-y-0 left-0 w-64 overflow-y-auto bg-white shadow-xl">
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
