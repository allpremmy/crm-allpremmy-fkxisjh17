/* Main App Component - Handles routing (using react-router-dom), query client and other providers - use this file to add all routes */
import { useEffect, type ReactNode } from 'react'
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom'
import { Toaster } from '@/components/ui/toaster'
import { Toaster as Sonner } from '@/components/ui/sonner'
import { TooltipProvider } from '@/components/ui/tooltip'
import NotFound from './pages/NotFound'
import Layout from './components/Layout'
import Login from './pages/Login'
import Funil from './pages/Funil'
import Tarefas from './pages/Tarefas'
import Contatos from './pages/Contatos'
import ImportarContatos from './pages/ImportarContatos'
import Pedidos from './pages/Pedidos'
import PosVenda from './pages/PosVenda'
import Catalogo from './pages/Catalogo'
import Metas from './pages/Metas'
import Recuperacao from './pages/Recuperacao'
import Relatorios from './pages/Relatorios'
import Revendedores from './pages/Revendedores'
import Equipe from './pages/Equipe'
import ResetPassword from './pages/ResetPassword'
import VerifyEmail from './pages/VerifyEmail'
import ConfirmEmailChange from './pages/ConfirmEmailChange'
import MinhaConta from './pages/MinhaConta'
import Conversas from './pages/Conversas'
import Integracoes from './pages/Integracoes'
import Pagamentos from './pages/Pagamentos'
import ChavePix from './pages/ChavePix'
import FinanceiroTiny from './pages/FinanceiroTiny'
import ContasTiny from './pages/ContasTiny'
import AppPublicacao from './pages/AppPublicacao'
import AgendaVendedor from './pages/AgendaVendedor'
import MeuPainel from './pages/MeuPainel'
import Campanhas from './pages/Campanhas'
import PosVendaNps from './pages/PosVendaNps'
import MetaCliente from './pages/MetaCliente'
import Cupons from './pages/Cupons'
import ConversasInstagram from './pages/ConversasInstagram'
import FinanceiroConfig from './pages/FinanceiroConfig'
import FinanceiroRecebiveis from './pages/FinanceiroRecebiveis'
import BaseClientes from './pages/BaseClientes'
import FreteConfig from './pages/FreteConfig'
import FreteTabela from './pages/FreteTabela'
import { AuthProvider, useAuth } from './lib/auth'

// ONLY IMPORT AND RENDER WORKING PAGES, NEVER ADD PLACEHOLDER COMPONENTS OR PAGES IN THIS FILE
// AVOID REMOVING ANY CONTEXT PROVIDERS FROM THIS FILE (e.g. TooltipProvider, Toaster, Sonner)

// A raiz abre direto no CRM AllPremmy (arquivo único e autossuficiente em public/crm.html).
// replace() troca a URL sem deixar a raiz no histórico.
function CrmRedirect() {
  useEffect(() => {
    window.location.replace('/crm.html')
  }, [])
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-2 bg-slate-50 p-6 text-center">
      <p className="text-lg font-semibold">Abrindo o CRM AllPremmy…</p>
      <a href="/crm.html" className="text-sm font-medium text-slate-900 underline">
        Se não abrir automaticamente, clique aqui
      </a>
    </div>
  )
}

function Guard({ children }: { children: ReactNode }) {
  const { user, ready } = useAuth()
  const location = useLocation()
  if (!ready) {
    return (
      <div className="flex min-h-screen items-center justify-center text-sm text-muted-foreground">
        Carregando…
      </div>
    )
  }
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />
  // CLIENTE não entra no CRM (decisão do dono, 15/11): o app é para comprar, o
  // CRM é para trabalhar. Sem esta barreira, quem se cadastrou no app podia
  // abrir o CRM digitando a URL.
  if (user.role === 'cliente') return <ClienteNaoEntra />
  return <>{children}</>
}

function ClienteNaoEntra() {
  const { signOut } = useAuth()
  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
      <div className="max-w-md rounded-xl border bg-white p-6 text-center">
        <p className="text-lg font-semibold">Esta área é da equipe</p>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">
          Sua conta é de cliente, e o CRM é usado pela equipe AllPremmy. Para comprar, use o app
          AllPremmy.
        </p>
        <button
          onClick={signOut}
          className="mt-4 rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white"
        >
          Sair
        </button>
      </div>
    </div>
  )
}

// Rota só de administrador: esconder do menu não basta, a URL continua acessível.
function AdminOnly({ children }: { children: ReactNode }) {
  const { isAdmin, ready } = useAuth()
  if (!ready) return null
  if (!isAdmin) {
    return (
      <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
        Esta tela é restrita ao administrador.
      </div>
    )
  }
  return <>{children}</>
}

function PublicOnly({ children }: { children: ReactNode }) {
  const { user, ready } = useAuth()
  if (!ready) return null
  if (user) return <Navigate to="/" replace />
  return <>{children}</>
}

const App = () => (
  <BrowserRouter>
    <TooltipProvider>
      <Toaster />
      <Sonner />
      <AuthProvider>
        <Routes>
          <Route
            path="/login"
            element={
              <PublicOnly>
                <Login />
              </PublicOnly>
            }
          />
          <Route path="/reset-password" element={<ResetPassword />} />
          <Route path="/verify-email" element={<VerifyEmail />} />
          <Route path="/confirm-email-change" element={<ConfirmEmailChange />} />
          <Route
            element={
              <Guard>
                <Layout />
              </Guard>
            }
          >
            <Route path="/" element={<CrmRedirect />} />
            <Route path="/relatorios" element={<Relatorios />} />
            <Route path="/funil" element={<Funil />} />
            <Route path="/tarefas" element={<Tarefas />} />
            <Route path="/conversas" element={<Conversas />} />
            <Route path="/contatos" element={<Contatos />} />
            <Route path="/contatos/importar" element={<ImportarContatos />} />
            <Route path="/base-clientes" element={<BaseClientes />} />
            <Route path="/frete" element={<FreteConfig />} />
            <Route path="/frete/tabela" element={<FreteTabela />} />
            <Route path="/pedidos" element={<Pedidos />} />
            <Route path="/financeiro/configuracoes" element={<FinanceiroConfig />} />
            <Route path="/financeiro/recebiveis" element={<FinanceiroRecebiveis />} />
            <Route path="/pos-venda" element={<PosVenda />} />
            <Route path="/recuperacao" element={<Recuperacao />} />
            <Route path="/catalogo" element={<Catalogo />} />
            <Route path="/metas" element={<Metas />} />
            <Route path="/revendedores" element={<Revendedores />} />
            <Route path="/equipe" element={<Equipe />} />
            <Route path="/integracoes" element={<Integracoes />} />
            <Route
              path="/pagamentos"
              element={
                <AdminOnly>
                  <Pagamentos />
                </AdminOnly>
              }
            />
            <Route
              path="/chave-pix"
              element={
                <AdminOnly>
                  <ChavePix />
                </AdminOnly>
              }
            />
            <Route path="/financeiro/tiny" element={<FinanceiroTiny />} />
            <Route path="/financeiro/contas" element={<ContasTiny />} />
            <Route path="/publicar-app" element={<AppPublicacao />} />
            <Route path="/agenda" element={<AgendaVendedor />} />
            <Route path="/meu-painel" element={<MeuPainel />} />
            <Route path="/campanhas" element={<Campanhas />} />
            <Route path="/nps" element={<PosVendaNps />} />
            <Route path="/meta-cliente" element={<MetaCliente />} />
            <Route path="/cupons" element={<Cupons />} />
            <Route path="/conversas-instagram" element={<ConversasInstagram />} />
            <Route path="/minha-conta" element={<MinhaConta />} />
          </Route>
          <Route path="*" element={<NotFound />} />
        </Routes>
      </AuthProvider>
    </TooltipProvider>
  </BrowserRouter>
)

export default App
