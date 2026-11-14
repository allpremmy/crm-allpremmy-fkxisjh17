import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { CheckCircle2, Info, Truck } from 'lucide-react'
import pb from '@/lib/pocketbase/client'
import { useAuth } from '@/lib/auth'
import { brl } from '@/lib/crm'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Empty, Field, PageTitle, Pill } from '@/components/ui-kit'
import { getErrorMessage } from '@/lib/pocketbase/errors'

type Cfg = {
  id: string
  provedor: 'tabela' | 'melhor_envio' | 'superfrete'
  ativo: boolean
  token: string
  cep_origem: string
  user_agent: string
  sandbox: boolean
  peso_padrao: number
  altura_padrao: number
  largura_padrao: number
  comprimento_padrao: number
  frete_gratis_acima: number
  margem_pct: number
  somar_margem: boolean
  ultimo_erro: string
  ultimo_teste: string
}

const PROVEDORES = [
  {
    id: 'tabela',
    nome: 'Tabela própria por CEP',
    resumo: 'Valores fixos por faixa de CEP. Funciona sempre, sem cadastro.',
    bom: 'Não depende de terceiros',
    ruim: 'Não é o preço real da transportadora',
  },
  {
    id: 'melhor_envio',
    nome: 'Melhor Envio',
    resumo:
      'API gratuita. Agrega Correios, Jadlog, Loggi, Azul Cargo, LATAM Cargo, J&T e Buslog. Exige autorização OAuth na conta.',
    bom: 'Mais transportadoras e +80 integrações',
    ruim: 'Precisa conectar a conta e gerar o token',
  },
  {
    id: 'superfrete',
    nome: 'SuperFrete',
    resumo: 'API gratuita. Correios, Jadlog, Loggi e J&T. Token simples, sem OAuth.',
    bom: 'Configura em 2 minutos, aceita CPF',
    ruim: 'Menos transportadoras que o Melhor Envio',
  },
]

export default function FreteConfig() {
  const { isAdmin } = useAuth()
  const [cfg, setCfg] = useState<Cfg | null>(null)
  const [carregando, setCarregando] = useState(true)
  const [salvando, setSalvando] = useState(false)
  const [msg, setMsg] = useState('')
  const [erro, setErro] = useState('')
  const [teste, setTeste] = useState<{ cep: string; total: number }>({
    cep: '61600000',
    total: 199.9,
  })
  const [resultado, setResultado] = useState<any>(null)
  const [testando, setTestando] = useState(false)

  async function carregar() {
    setCarregando(true)
    try {
      const r = await pb.collection('shipping_settings').getList(1, 1)
      setCfg((r.items[0] as unknown as Cfg) || null)
    } catch (e) {
      setErro(getErrorMessage(e))
    } finally {
      setCarregando(false)
    }
  }

  useEffect(() => {
    if (isAdmin) void carregar()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAdmin])

  async function salvar() {
    if (!cfg) return
    setSalvando(true)
    setMsg('')
    setErro('')
    try {
      await pb.collection('shipping_settings').update(cfg.id, {
        provedor: cfg.provedor,
        ativo: !!cfg.ativo,
        token: cfg.token || '',
        cep_origem: (cfg.cep_origem || '').replace(/\D/g, ''),
        user_agent: cfg.user_agent,
        sandbox: !!cfg.sandbox,
        peso_padrao: Number(cfg.peso_padrao) || 0.3,
        altura_padrao: Number(cfg.altura_padrao) || 6,
        largura_padrao: Number(cfg.largura_padrao) || 24,
        comprimento_padrao: Number(cfg.comprimento_padrao) || 30,
        frete_gratis_acima: Number(cfg.frete_gratis_acima) || 0,
        margem_pct: Number(cfg.margem_pct) || 0,
        somar_margem: !!cfg.somar_margem,
      })
      setMsg('Configuração salva.')
      await carregar()
    } catch (e) {
      setErro(getErrorMessage(e))
    } finally {
      setSalvando(false)
    }
  }

  async function testar() {
    setTestando(true)
    setResultado(null)
    try {
      const r = await pb.send(
        `/backend/v1/app/frete?cep=${teste.cep.replace(/\D/g, '')}&total=${teste.total}`,
        { method: 'GET' },
      )
      setResultado(r)
    } catch (e) {
      setErro(getErrorMessage(e))
    } finally {
      setTestando(false)
    }
  }

  if (!isAdmin) {
    return (
      <div className="space-y-5">
        <PageTitle title="Frete" subtitle="Acesso restrito ao administrador" />
        <Empty>Somente um administrador configura o frete.</Empty>
      </div>
    )
  }

  return (
    <div className="space-y-5">
      <PageTitle
        title="Frete e envio"
        subtitle="Quem calcula o frete do app: tabela própria, Melhor Envio ou SuperFrete"
      />

      {carregando ? <p className="text-sm text-muted-foreground">Carregando…</p> : null}
      {!cfg && !carregando ? <Empty>Configuração de frete não encontrada.</Empty> : null}

      {cfg ? (
        <>
          {msg ? (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
              <CheckCircle2 className="mr-1 inline h-4 w-4" /> {msg}
            </div>
          ) : null}
          {erro ? (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
              {erro}
            </div>
          ) : null}

          <div className="rounded-xl border bg-white p-5">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
              Quem calcula o frete
            </h2>
            <div className="mt-3 space-y-2">
              {PROVEDORES.map((p) => {
                const on = cfg.provedor === p.id
                return (
                  <button
                    key={p.id}
                    onClick={() => setCfg({ ...cfg, provedor: p.id as Cfg['provedor'] })}
                    className={
                      'w-full rounded-lg border p-3 text-left transition-colors ' +
                      (on ? 'border-slate-900 bg-slate-50' : 'hover:bg-slate-50')
                    }
                  >
                    <div className="flex items-center gap-2">
                      <div
                        className={
                          'h-3 w-3 rounded-full border-2 ' +
                          (on ? 'border-slate-900 bg-slate-900' : 'border-slate-300')
                        }
                      />
                      <span className="font-medium">{p.nome}</span>
                      {on ? (
                        <Pill label="Em uso" className="bg-emerald-100 text-emerald-700" />
                      ) : null}
                    </div>
                    <p className="ml-5 mt-1 text-xs text-muted-foreground">{p.resumo}</p>
                    <p className="ml-5 mt-1 text-[11px] text-slate-500">
                      ✅ {p.bom} · ⚠️ {p.ruim}
                    </p>
                  </button>
                )
              })}
            </div>
          </div>

          {cfg.provedor !== 'tabela' ? (
            <div className="rounded-xl border bg-white p-5 space-y-3">
              <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
                Credencial e origem
              </h2>
              <Field
                label="Token de acesso"
                hint={
                  cfg.provedor === 'melhor_envio'
                    ? 'Melhor Envio → Área Dev → seu aplicativo → copie o token gerado.'
                    : 'SuperFrete → developers.superfrete.com → Gerar token.'
                }
              >
                <Input
                  value={cfg.token || ''}
                  onChange={(e) => setCfg({ ...cfg, token: e.target.value })}
                  placeholder="Cole o token aqui"
                  type="password"
                />
              </Field>
              <Field
                label="CEP de origem (de onde sai o envio)"
                hint="CEP da sua loja. Sem ele a cotação não funciona."
              >
                <Input
                  value={cfg.cep_origem || ''}
                  onChange={(e) => setCfg({ ...cfg, cep_origem: e.target.value })}
                  placeholder="61600000"
                  maxLength={9}
                />
              </Field>
              <Field label="Identificação (User-Agent) exigida pela API">
                <Input
                  value={cfg.user_agent || ''}
                  onChange={(e) => setCfg({ ...cfg, user_agent: e.target.value })}
                  placeholder="AllPremmy CRM (contato@allpremmy.com.br)"
                />
              </Field>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={!!cfg.sandbox}
                  onChange={(e) => setCfg({ ...cfg, sandbox: e.target.checked })}
                  className="h-4 w-4"
                />
                Usar ambiente de teste (sandbox)
              </label>
            </div>
          ) : null}

          <div className="rounded-xl border bg-white p-5 space-y-3">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
              Pacote padrão
            </h2>
            <p className="text-xs text-muted-foreground">
              Usado quando a peça não tem peso e medidas cadastradas. Vale a pena preencher depois
              no Catálogo, porque peso errado gera frete errado.
            </p>
            <div className="grid gap-3 sm:grid-cols-4">
              <Field label="Peso (kg)">
                <Input
                  value={String(cfg.peso_padrao ?? 0.3)}
                  onChange={(e) => setCfg({ ...cfg, peso_padrao: Number(e.target.value) as any })}
                />
              </Field>
              <Field label="Altura (cm)">
                <Input
                  value={String(cfg.altura_padrao ?? 6)}
                  onChange={(e) => setCfg({ ...cfg, altura_padrao: Number(e.target.value) as any })}
                />
              </Field>
              <Field label="Largura (cm)">
                <Input
                  value={String(cfg.largura_padrao ?? 24)}
                  onChange={(e) =>
                    setCfg({ ...cfg, largura_padrao: Number(e.target.value) as any })
                  }
                />
              </Field>
              <Field label="Comprimento (cm)">
                <Input
                  value={String(cfg.comprimento_padrao ?? 30)}
                  onChange={(e) =>
                    setCfg({ ...cfg, comprimento_padrao: Number(e.target.value) as any })
                  }
                />
              </Field>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field
                label="Frete grátis acima de (R$)"
                hint="0 = nunca. O valor entra automático na sacola."
              >
                <Input
                  value={String(cfg.frete_gratis_acima ?? 0)}
                  onChange={(e) =>
                    setCfg({ ...cfg, frete_gratis_acima: Number(e.target.value) as any })
                  }
                />
              </Field>
              <Field label="Margem sobre o frete (%)" hint="Para cobrir embalagem e imprevisto.">
                <Input
                  value={String(cfg.margem_pct ?? 0)}
                  onChange={(e) => setCfg({ ...cfg, margem_pct: Number(e.target.value) as any })}
                />
              </Field>
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={!!cfg.somar_margem}
                onChange={(e) => setCfg({ ...cfg, somar_margem: e.target.checked })}
                className="h-4 w-4"
              />
              Aplicar a margem no frete do cliente
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button onClick={() => void salvar()} disabled={salvando}>
              {salvando ? 'Salvando…' : 'Salvar configuração'}
            </Button>
            <Pill
              label={cfg.ativo ? 'Frete ativo' : 'Frete desativado'}
              className={
                cfg.ativo ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-600'
              }
            />
            {cfg.ultimo_erro ? (
              <span className="text-xs text-rose-600">Último erro: {cfg.ultimo_erro}</span>
            ) : null}
          </div>

          {/* teste de cotação */}
          <div className="rounded-xl border bg-white p-5 space-y-3">
            <h2 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
              <Truck className="h-4 w-4" /> Testar cotação
            </h2>
            <div className="flex flex-wrap items-end gap-2">
              <Field label="CEP destino">
                <Input
                  value={teste.cep}
                  onChange={(e) => setTeste({ ...teste, cep: e.target.value })}
                  className="w-36"
                  maxLength={9}
                />
              </Field>
              <Field label="Valor da compra">
                <Input
                  value={String(teste.total)}
                  onChange={(e) => setTeste({ ...teste, total: Number(e.target.value) || 0 })}
                  className="w-32"
                />
              </Field>
              <Button variant="outline" onClick={() => void testar()} disabled={testando}>
                {testando ? 'Cotando…' : 'Cotar agora'}
              </Button>
            </div>
            {resultado ? (
              <div className="space-y-2">
                <p className="text-xs text-muted-foreground">
                  Provedor usado: <strong>{resultado.provedor_usado}</strong> · peso{' '}
                  {resultado.peso} kg · caixa {resultado.medidas?.altura}×
                  {resultado.medidas?.largura}×{resultado.medidas?.comprimento} cm
                </p>
                {(resultado.opcoes || []).map((o: any, i: number) => (
                  <div
                    key={i}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-sm"
                  >
                    <div>
                      <p className="font-medium">
                        {o.transportadora ? o.transportadora + ' · ' : ''}
                        {o.servico}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {o.tipo === 'retirada' ? 'Retirada na loja' : `${o.prazo_dias} dias úteis`}
                        {o.observacao ? ` · ${o.observacao}` : ''}
                      </p>
                    </div>
                    <span className="font-semibold">{o.valor === 0 ? 'Grátis' : brl(o.valor)}</span>
                  </div>
                ))}
                {(resultado.opcoes || []).length === 0 ? (
                  <p className="text-sm text-rose-600">Nenhuma opção de frete retornou.</p>
                ) : null}
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">
                Cote com um CEP real para ver o que o cliente vai ver.
              </p>
            )}
          </div>

          <div className="rounded-xl border bg-white p-4 text-xs text-muted-foreground">
            <p className="flex items-center gap-2 font-medium text-slate-700">
              <Info className="h-4 w-4" /> Como funciona
            </p>
            <ul className="mt-2 list-disc space-y-1 pl-4">
              <li>O cliente vê a cotação na ficha da peça e na sacola, antes de fechar.</li>
              <li>
                Se o provedor falhar ou estiver sem token, o sistema cai na{' '}
                <Link to="/frete/tabela" className="underline">
                  tabela própria
                </Link>{' '}
                — o cliente nunca fica sem frete.
              </li>
              <li>Retirada na loja é sempre gratuita e aparece primeiro.</li>
              <li>O valor do frete entra no total do pedido e fica congelado no pedido.</li>
            </ul>
          </div>
        </>
      ) : null}
    </div>
  )
}
