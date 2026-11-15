/* Main App Component - Handles routing (using react-router-dom), query client and other providers - use this file to add all routes */
import type { ReactNode } from 'react'
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom'
import { Toaster } from '@/components/ui/toaster'
import { Toaster as Sonner } from '@/components/ui/sonner'
import { TooltipProvider } from '@/components/ui/tooltip'
import Index from './pages/Index'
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
import FinanceiroConfig from './pages/FinanceiroConfig'
import FinanceiroRecebiveis from './pages/FinanceiroRecebiveis'
import BaseClientes from './pages/BaseClientes'
import FreteConfig from './pages/FreteConfig'
import FreteTabela from './pages/FreteTabela'
import { AuthProvider, useAuth } from './lib/auth'

// ONLY IMPORT AND RENDER WORKING PAGES, NEVER ADD PLACEHOLDER COMPONENTS OR PAGES IN THIS FILE
// AVOID REMOVING ANY CONTEXT PROVIDERS FROM THIS FILE (e.g. TooltipProvider, Toaster, Sonner)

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
            <Route path="/" element={<Index />} />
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
            <Route path="/pagamentos" element={<Pagamentos />} />
            <Route path="/chave-pix" element={<ChavePix />} />
            <Route path="/financeiro/tiny" element={<FinanceiroTiny />} />
            <Route path="/financeiro/contas" element={<ContasTiny />} />
            <Route path="/publicar-app" element={<AppPublicacao />} />
            <Route path="/agenda" element={<AgendaVendedor />} />
            <Route path="/meu-painel" element={<MeuPainel />} />
            <Route path="/campanhas" element={<Campanhas />} />
            <Route path="/nps" element={<PosVendaNps />} />
            <Route path="/meta-cliente" element={<MetaCliente />} />
            <Route path="/cupons" element={<Cupons />} />
            <Route path="/minha-conta" element={<MinhaConta />} />
          </Route>
          <Route path="*" element={<NotFound />} />
        </Routes>
      </AuthProvider>
    </TooltipProvider>
  </BrowserRouter>
)

export default App
