import { useEffect, useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  CreditCard,
  Eye,
  EyeOff,
  KeyRound,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from 'lucide-react'
import pb from '@/lib/pocketbase/client'
import { useAuth } from '@/lib/auth'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { PageTitle, Pill } from '@/components/ui-kit'
import { getErrorMessage } from '@/lib/pocketbase/errors'

type Status = {
  mercadopago: {
    configurado: boolean
    origem: string
    mascarado: string
    ambiente: string
    pode_editar: boolean
    atualizado_em: string
    atualizado_por: string
    pix_ativo: boolean
    cartao_ativo: boolean
    parcelas_max: number
  }
  app_pode_cobrar: boolean
}

type Teste = { ok: boolean; mensagem?: string; erro?: string; conta?: any }

function fmt(iso: string) {
  if (!iso) return ''
  try {
    return new Date(iso).toLocaleString('pt-BR')
  } catch {
    return iso
  }
}

export default function Pagamentos() {
  const { isAdmin } = useAuth()
  const [status, setStatus] = useState<Status | null>(null)
  const [carregando, setCarregando] = useState(true)
  const [token, setToken] = useState('')
  const [mostrar, setMostrar] = useState(false)
  const [salvando, setSalvando] = useState(false)
  const [testando, setTestando] = useState(false)
  const [msg, setMsg] = useState('')
  const [erro, setErro] = useState('')
  const [aviso, setAviso] = useState('')
  const [teste, setTeste] = useState<Teste | null>(null)
  const [pixAtivo, setPixAtivo] = useState(true)
  const [cartaoAtivo, setCartaoAtivo] = useState(true)
  const [parcelas, setParcelas] = useState('3')

  async function carregar() {
    setCarregando(true)
    setErro('')
    try {
      const r = (await pb.send('/backend/v1/pagamentos/status', { method: 'GET' })) as Status
      setStatus(r)
      if (r?.mercadopago) {
        setPixAtivo(!!r.mercadopago.pix_ativo)
        setCartaoAtivo(!!r.mercadopago.cartao_ativo)
        setParcelas(String(r.mercadopago.parcelas_max || 3))
      }
    } catch (e) {
      setErro(getErrorMessage(e))
    } finally {
      setCarregando(false)
    }
  }

  useEffect(() => {
    carregar()
  }, [])

  async function salvar() {
    setSalvando(true)
    setMsg('')
    setErro('')
    setAviso('')
    setTeste(null)
    try {
      const r = await pb.send('/backend/v1/pagamentos/mercadopago', {
        method: 'POST',
        body: {
          access_token: token.trim(),
          pix_ativo: pixAtivo,
          cartao_ativo: cartaoAtivo,
          parcelas_max: Number(parcelas),
        },
      })
      setMsg('Token salvo com segurança.')
      if (r?.aviso) setAviso(String(r.aviso))
      setToken('')
      await carregar()
    } catch (e) {
      setErro(getErrorMessage(e))
    } finally {
      setSalvando(false)
    }
  }

  async function testar() {
    setTestando(true)
    setMsg('')
    setErro('')
    setTeste(null)
    try {
      const r = (await pb.send('/backend/v1/pagamentos/testar', { method: 'POST' })) as Teste
      setTeste(r)
    } catch (e) {
      setErro(getErrorMessage(e))
    } finally {
      setTestando(false)
    }
  }

  const mp = status?.mercadopago
  const podeCobrar = !!status?.app_pode_cobrar

  return (
    <div className="max-w-3xl space-y-5">
      <PageTitle
        title="Pagamentos"
        subtitle="Mercado Pago — o app cobra no Pix e no cartão até 3x usando esta configuração"
        action={{ label: 'Atualizar', onClick: carregar }}
      />

      {carregando ? <p className="text-sm text-muted-foreground">Carregando…</p> : null}

      {/* ---------- estado ---------- */}
      <div className="rounded-xl border bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CreditCard className="h-5 w-5 text-sky-600" />
            <h2 className="font-semibold">Mercado Pago</h2>
          </div>
          <div className="flex items-center gap-2">
            {mp?.ambiente ? (
              <Pill
                label={
                  mp.ambiente === 'producao'
                    ? 'Produção'
                    : mp.ambiente === 'teste'
                      ? 'TESTE'
                      : 'Indefinido'
                }
                className={
                  mp.ambiente === 'producao'
                    ? 'bg-emerald-100 text-emerald-700'
                    : 'bg-amber-100 text-amber-800'
                }
              />
            ) : null}
            <Pill
              label={mp?.configurado ? 'Configurado' : 'Não configurado'}
              className={
                mp?.configurado ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-800'
              }
            />
          </div>
        </div>

        <p className="mt-2 text-sm text-muted-foreground">
          Sem o token, o pedido do app é gravado mas a cobrança não acontece — e o cliente só
          consegue concluir pelo WhatsApp. Com o token, o Pix confirma sozinho.
        </p>

        {mp?.configurado ? (
          <div className="mt-4 space-y-2 text-sm">
            <div className="flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-slate-400" />
              <span className="text-muted-foreground">Token:</span>
              <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs">{mp.mascarado}</code>
            </div>
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <ShieldCheck className="h-4 w-4" />
              Origem: {mp.origem === 'crm' ? 'salvo por esta tela' : 'segredo do sistema'}
              {mp.atualizado_em ? ` · alterado em ${fmt(mp.atualizado_em)}` : ''}
              {mp.atualizado_por ? ` por ${mp.atualizado_por}` : ''}
            </div>
            <div className="flex items-center gap-2 text-xs">
              {podeCobrar ? (
                <>
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                  <span className="text-emerald-700">O app já consegue cobrar.</span>
                </>
              ) : (
                <>
                  <XCircle className="h-4 w-4 text-rose-500" />
                  <span className="text-rose-600">O app ainda não consegue cobrar.</span>
                </>
              )}
            </div>
          </div>
        ) : null}

        <div className="mt-4 flex flex-wrap gap-2">
          <Button variant="outline" onClick={testar} disabled={testando || !mp?.configurado}>
            {testando ? (
              <RefreshCw className="h-4 w-4 animate-spin" />
            ) : (
              <ShieldCheck className="h-4 w-4" />
            )}
            {testando ? 'Testando…' : 'Testar conexão'}
          </Button>
        </div>

        {teste ? (
          <div
            className={`mt-3 rounded-lg px-3 py-2 text-sm ${
              teste.ok ? 'bg-emerald-50 text-emerald-800' : 'bg-rose-50 text-rose-700'
            }`}
          >
            {teste.ok ? (
              <div className="space-y-1">
                <p className="flex items-center gap-2 font-medium">
                  <CheckCircle2 className="h-4 w-4" />
                  {teste.mensagem}
                </p>
                {teste.conta ? (
                  <p className="text-xs">
                    Conta: {teste.conta.apelido || teste.conta.id}
                    {teste.conta.email ? ` · ${teste.conta.email}` : ''}
                  </p>
                ) : null}
              </div>
            ) : (
              <p className="flex items-center gap-2">
                <XCircle className="h-4 w-4" />
                {teste.erro}
              </p>
            )}
          </div>
        ) : null}
      </div>

      {/* ---------- formulário ---------- */}
      {isAdmin ? (
        <div className="rounded-xl border bg-white p-5">
          <h2 className="font-semibold">Colar ou trocar o Access Token</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            O valor é guardado cifrado e <strong>nunca é mostrado de volta</strong> — depois de
            salvar, você só vê os 4 primeiros e os 4 últimos caracteres, para conferir que colou
            certo.
          </p>

          <div className="mt-4 space-y-3">
            <div>
              <label className="text-sm font-medium">Access Token de produção</label>
              <div className="mt-1 flex gap-2">
                <Input
                  type={mostrar ? 'text' : 'password'}
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  placeholder="APP_USR-..."
                  autoComplete="off"
                  spellCheck={false}
                  className="font-mono text-xs"
                />
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setMostrar((v) => !v)}
                  className="shrink-0"
                >
                  {mostrar ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </Button>
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                Onde encontrar: mercadopago.com.br → Suas integrações → sua aplicação → Credenciais
                de produção. Começa com <code>APP_USR-</code>.
              </p>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={pixAtivo}
                  onChange={(e) => setPixAtivo(e.target.checked)}
                  className="h-4 w-4"
                />
                Aceitar Pix no app
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={cartaoAtivo}
                  onChange={(e) => setCartaoAtivo(e.target.checked)}
                  className="h-4 w-4"
                />
                Aceitar cartão no app
              </label>
            </div>

            <div>
              <label className="text-sm font-medium">Parcelas sem juros</label>
              <select
                value={parcelas}
                onChange={(e) => setParcelas(e.target.value)}
                className="mt-1 w-full rounded-md border bg-white px-3 py-2 text-sm"
              >
                <option value="1">1x (à vista)</option>
                <option value="2">até 2x</option>
                <option value="3">até 3x</option>
              </select>
              <p className="mt-1 text-xs text-muted-foreground">
                A política da loja é 3x sem juros. Cada parcela a mais soma cerca de 2% de taxa no
                Mercado Pago.
              </p>
            </div>

            <Button onClick={salvar} disabled={salvando || token.trim().length < 20}>
              {salvando ? (
                <RefreshCw className="h-4 w-4 animate-spin" />
              ) : (
                <KeyRound className="h-4 w-4" />
              )}
              {salvando ? 'Salvando…' : 'Salvar token'}
            </Button>
          </div>

          {msg ? <p className="mt-3 text-sm text-emerald-700">{msg}</p> : null}
          {aviso ? (
            <p className="mt-2 flex items-start gap-2 rounded bg-amber-50 px-3 py-2 text-xs text-amber-800">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              {aviso}
            </p>
          ) : null}
          {erro ? <p className="mt-3 text-sm text-rose-600">{erro}</p> : null}
        </div>
      ) : (
        <div className="rounded-xl border bg-white p-5 text-sm text-muted-foreground">
          Apenas administradores podem alterar a configuração de pagamentos.
        </div>
      )}

      <div className="rounded-xl border bg-white p-5 text-xs text-muted-foreground">
        <p className="mb-2 font-medium text-slate-700">Como funciona por dentro</p>
        <ul className="list-disc space-y-1 pl-4">
          <li>O token fica salvo no seu banco, com acesso restrito a administradores.</li>
          <li>
            Ele nunca é devolvido pela tela: o sistema mostra só as pontas, para você conferir sem
            expor.
          </li>
          <li>
            O app nunca calcula preço nem fala com o Mercado Pago direto — quem cobra é o servidor.
          </li>
          <li>Cada troca fica registrada com data e com quem alterou.</li>
        </ul>
      </div>
    </div>
  )
}
