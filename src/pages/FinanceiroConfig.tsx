import { useEffect, useState } from 'react'
import { Save, AlertTriangle, Building2, CreditCard, Wallet, Lock } from 'lucide-react'
import pb from '@/lib/pocketbase/client'
import { useAuth } from '@/lib/auth'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { PageTitle, Field, NativeSelect, Pill, Empty } from '@/components/ui-kit'
import { getErrorMessage } from '@/lib/pocketbase/errors'

const REGIMES = [
  { value: 'simples_nacional', label: 'Simples Nacional' },
  { value: 'mei', label: 'MEI' },
  { value: 'lucro_presumido', label: 'Lucro Presumido' },
  { value: 'lucro_real', label: 'Lucro Real' },
]
const BASES = [
  { value: 'receita_bruta', label: 'Receita bruta' },
  { value: 'receita_liquida_vendas', label: 'Receita líquida de vendas' },
]
const METODOS = [
  { value: 'ultimo_custo', label: 'Último custo' },
  { value: 'custo_medio', label: 'Custo médio' },
]
const TIPOS_PAG = [
  { value: 'dinheiro', label: 'Dinheiro' },
  { value: 'pix', label: 'Pix' },
  { value: 'debito', label: 'Débito' },
  { value: 'credito', label: 'Crédito' },
  { value: 'boleto', label: 'Boleto' },
  { value: 'crediario', label: 'Crediário' },
]
const TIPOS_CAIXA = [
  { value: 'caixa_loja', label: 'Caixa da loja' },
  { value: 'banco', label: 'Banco' },
  { value: 'adquirente', label: 'Adquirente' },
  { value: 'cofre', label: 'Cofre' },
]

type Aba = 'parametros' | 'formas' | 'caixas'

const vazio = {
  regime_tributario: '',
  imposto_pct: '',
  imposto_dia_vencimento: '',
  comissao_pct: '',
  comissao_base: 'receita_bruta',
  caixa_minimo: '',
  dia_fechamento: '',
  metodo_custo: 'ultimo_custo',
}

const formaVazia = {
  nome: '',
  tipo: '',
  adquirente: '',
  taxa_pct: '',
  prazo_dias: '',
  prazo_tipo: 'dias_corridos',
  intervalo_dias: '30',
  liquidacao: 'unica',
  parcelas_max: '1',
  antecipa_recebivel: false,
  taxa_antecipacao_pct: '',
  vigencia_inicio: new Date().toISOString().slice(0, 10),
  ativo: true,
  grade: [] as { parcelas: string; taxa_pct: string }[],
}

const caixaVazia = {
  nome: '',
  tipo: '',
  saldo_inicial: '',
  data_saldo_inicial: new Date().toISOString().slice(0, 10),
  ativo: true,
}

export default function FinanceiroConfig() {
  const { isAdmin, user } = useAuth()
  const [aba, setAba] = useState<Aba>('parametros')
  const [msg, setMsg] = useState('')
  const [erro, setErro] = useState('')
  const [salvando, setSalvando] = useState(false)

  // ---- parâmetros ----
  const [form, setForm] = useState({ ...vazio })
  const [meta, setMeta] = useState<{
    versao: number
    vigente_desde: string
    atualizado_por: string
    atualizado_em: string
  } | null>(null)
  const [existeConfig, setExisteConfig] = useState(false)

  // ---- formas de pagamento ----
  const [formas, setFormas] = useState<any[]>([])
  const [forma, setForma] = useState({ ...formaVazia })
  const [editandoForma, setEditandoForma] = useState<string | null>(null)

  // ---- contas de caixa ----
  const [caixas, setCaixas] = useState<any[]>([])
  const [caixa, setCaixa] = useState({ ...caixaVazia })
  const [editandoCaixa, setEditandoCaixa] = useState<string | null>(null)

  async function carregar() {
    try {
      const list = await pb.collection('fin_settings').getFullList({ perPage: 1 })
      if (list.length) {
        const r: any = list[0]
        setExisteConfig(true)
        setForm({
          regime_tributario: r.regime_tributario || '',
          imposto_pct: r.imposto_pct != null ? String(r.imposto_pct) : '',
          imposto_dia_vencimento:
            r.imposto_dia_vencimento != null ? String(r.imposto_dia_vencimento) : '',
          comissao_pct: r.comissao_pct != null ? String(r.comissao_pct) : '',
          comissao_base: r.comissao_base || 'receita_bruta',
          caixa_minimo: r.caixa_minimo != null ? String(r.caixa_minimo) : '',
          dia_fechamento: r.dia_fechamento != null ? String(r.dia_fechamento) : '',
          metodo_custo: r.metodo_custo || 'ultimo_custo',
        })
        setMeta({
          versao: r.versao || 1,
          vigente_desde: r.vigente_desde || '',
          atualizado_por: r.atualizado_por || '',
          atualizado_em: r.atualizado_em || '',
        })
      }
    } catch (e) {
      setErro(getErrorMessage(e))
    }
    try {
      setFormas(await pb.collection('payment_methods').getFullList({ sort: '-vigencia_inicio' }))
    } catch (e) {
      // coleção vazia não é erro fatal: a tela abre e o usuário cadastra a primeira
      setErro(getErrorMessage(e))
    }
    try {
      setCaixas(await pb.collection('cash_accounts').getFullList({ sort: 'nome' }))
    } catch (e) {
      setErro(getErrorMessage(e))
    }
  }

  useEffect(() => {
    carregar()
  }, [])

  // ---------- salvar parâmetros ----------
  async function salvarParametros() {
    setErro('')
    setMsg('')
    // vazio nunca vira zero
    const faltando: string[] = []
    if (!form.regime_tributario) faltando.push('Regime tributário')
    if (form.imposto_pct === '') faltando.push('Alíquota efetiva')
    if (form.imposto_dia_vencimento === '') faltando.push('Dia de vencimento do imposto')
    if (form.caixa_minimo === '') faltando.push('Caixa mínimo')
    if (form.dia_fechamento === '') faltando.push('Dia de fechamento')
    if (!form.metodo_custo) faltando.push('Método de custo')
    if (faltando.length) {
      setErro(
        'Preencha antes de salvar: ' + faltando.join(', ') + '. O sistema não assume valor zero.',
      )
      return
    }
    const nImp = Number(form.imposto_pct)
    if (nImp < 0 || nImp > 100) return setErro('A alíquota deve ficar entre 0 e 100.')
    const diaV = Number(form.imposto_dia_vencimento)
    if (diaV < 1 || diaV > 28) return setErro('O dia de vencimento deve ficar entre 1 e 28.')
    const diaF = Number(form.dia_fechamento)
    if (diaF < 1 || diaF > 28) return setErro('O dia de fechamento deve ficar entre 1 e 28.')

    setSalvando(true)
    try {
      const payload: any = {
        regime_tributario: form.regime_tributario,
        imposto_pct: nImp,
        imposto_dia_vencimento: diaV,
        comissao_pct: form.comissao_pct === '' ? null : Number(form.comissao_pct),
        comissao_base: form.comissao_pct === '' ? null : form.comissao_base,
        caixa_minimo: Number(form.caixa_minimo),
        dia_fechamento: diaF,
        metodo_custo: form.metodo_custo,
        versao: (meta?.versao || 0) + 1,
        vigente_desde: new Date().toISOString().slice(0, 10),
        atualizado_por: user?.email || user?.name || 'sistema',
        atualizado_em: new Date().toISOString(),
      }
      if (existeConfig && meta) {
        const list = await pb.collection('fin_settings').getFullList({ perPage: 1 })
        await pb.collection('fin_settings').update((list[0] as any).id, payload)
      } else {
        await pb.collection('fin_settings').create(payload)
      }
      setMsg('Parâmetros salvos. Alterar alíquota não recalcula nada já gravado.')
      await carregar()
    } catch (e) {
      setErro(getErrorMessage(e))
    } finally {
      setSalvando(false)
    }
  }

  // ---------- formas de pagamento ----------
  async function salvarForma() {
    setErro('')
    setMsg('')
    const faltando: string[] = []
    if (!forma.nome.trim()) faltando.push('Nome')
    if (!forma.tipo) faltando.push('Tipo')
    if (forma.taxa_pct === '') faltando.push('Taxa à vista')
    if (forma.prazo_dias === '') faltando.push('Prazo de recebimento')
    if (forma.intervalo_dias === '') faltando.push('Dias entre parcelas')
    if (forma.parcelas_max === '') faltando.push('Máximo de parcelas')
    if (!forma.vigencia_inicio) faltando.push('Vigente a partir de')
    if (faltando.length) return setErro('Preencha: ' + faltando.join(', ') + '.')

    const pMax = Number(forma.parcelas_max)
    const grade = forma.grade
      .filter((g) => g.parcelas !== '' && g.taxa_pct !== '')
      .map((g) => ({ parcelas: Number(g.parcelas), taxa_pct: Number(g.taxa_pct) }))
    const foraDaFaixa = grade.find((g) => g.parcelas > pMax)
    if (foraDaFaixa) {
      return setErro(
        `A grade tem ${foraDaFaixa.parcelas}x, acima do máximo de ${pMax}x. Ajuste um dos dois.`,
      )
    }

    setSalvando(true)
    try {
      const payload: any = {
        nome: forma.nome.trim(),
        tipo: forma.tipo,
        adquirente: ['debito', 'credito'].includes(forma.tipo) ? forma.adquirente || null : null,
        taxa_pct: Number(forma.taxa_pct),
        taxa_por_parcelas: grade.length ? grade : null,
        prazo_dias: Number(forma.prazo_dias),
        prazo_tipo: forma.prazo_tipo,
        intervalo_dias: Number(forma.intervalo_dias),
        liquidacao: forma.liquidacao,
        parcelas_max: pMax,
        antecipa_recebivel: !!forma.antecipa_recebivel,
        taxa_antecipacao_pct:
          forma.antecipa_recebivel && forma.taxa_antecipacao_pct !== ''
            ? Number(forma.taxa_antecipacao_pct)
            : null,
        vigencia_inicio: forma.vigencia_inicio,
        ativo: !!forma.ativo,
      }
      if (editandoForma) {
        await pb.collection('payment_methods').update(editandoForma, payload)
        setMsg('Forma atualizada.')
      } else {
        await pb.collection('payment_methods').create(payload)
        setMsg('Forma cadastrada.')
      }
      setForma({ ...formaVazia })
      setEditandoForma(null)
      await carregar()
    } catch (e) {
      setErro(getErrorMessage(e))
    } finally {
      setSalvando(false)
    }
  }

  // editar taxa de forma já usada: fecha a vigência ontem e cria outra hoje
  async function duplicarComNovaTaxa(f: any) {
    const hoje = new Date().toISOString().slice(0, 10)
    setForma({
      nome: f.nome || '',
      tipo: f.tipo || '',
      adquirente: f.adquirente || '',
      taxa_pct: String(f.taxa_pct ?? ''),
      prazo_dias: String(f.prazo_dias ?? ''),
      prazo_tipo: f.prazo_tipo || 'dias_corridos',
      intervalo_dias: String(f.intervalo_dias ?? 30),
      liquidacao: f.liquidacao || 'unica',
      parcelas_max: String(f.parcelas_max ?? 1),
      antecipa_recebivel: !!f.antecipa_recebivel,
      taxa_antecipacao_pct: f.taxa_antecipacao_pct != null ? String(f.taxa_antecipacao_pct) : '',
      vigencia_inicio: hoje,
      ativo: true,
      grade: Array.isArray(f.taxa_por_parcelas)
        ? f.taxa_por_parcelas.map((g: any) => ({
            parcelas: String(g.parcelas),
            taxa_pct: String(g.taxa_pct),
          }))
        : [],
    })
    setEditandoForma(null)
    setMsg(
      'Nova vigência a partir de hoje. Ao salvar, a anterior fecha ontem e esta entra valendo.',
    )
  }

  async function encerrarVigencia(f: any) {
    if (
      !window.confirm(
        `Encerrar a vigência de "${f.nome}"? Ela para de valer para pedidos novos e continua no histórico.`,
      )
    )
      return
    try {
      const ontem = new Date(Date.now() - 86400000).toISOString().slice(0, 10)
      await pb.collection('payment_methods').update(f.id, { vigencia_fim: ontem, ativo: false })
      setMsg('Vigência encerrada em ' + ontem + '.')
      await carregar()
    } catch (e) {
      setErro(getErrorMessage(e))
    }
  }

  // ---------- contas de caixa ----------
  async function salvarCaixa() {
    setErro('')
    setMsg('')
    const faltando: string[] = []
    if (!caixa.nome.trim()) faltando.push('Nome')
    if (!caixa.tipo) faltando.push('Tipo')
    if (caixa.saldo_inicial === '') faltando.push('Saldo inicial')
    if (!caixa.data_saldo_inicial) faltando.push('Data do saldo inicial')
    if (faltando.length) return setErro('Preencha: ' + faltando.join(', ') + '.')

    setSalvando(true)
    try {
      const payload: any = {
        nome: caixa.nome.trim(),
        tipo: caixa.tipo,
        saldo_inicial: Number(caixa.saldo_inicial),
        data_saldo_inicial: caixa.data_saldo_inicial,
        ativo: !!caixa.ativo,
      }
      if (editandoCaixa) await pb.collection('cash_accounts').update(editandoCaixa, payload)
      else await pb.collection('cash_accounts').create(payload)
      setMsg(editandoCaixa ? 'Conta atualizada.' : 'Conta criada.')
      setCaixa({ ...caixaVazia })
      setEditandoCaixa(null)
      await carregar()
    } catch (e) {
      setErro(getErrorMessage(e))
    } finally {
      setSalvando(false)
    }
  }

  const saldoDe = (c: any) => Number(c.saldo_inicial || 0)

  return (
    <div className="max-w-4xl space-y-5">
      <PageTitle
        title="Financeiro — configurações"
        subtitle="O que o sistema precisa saber para calcular taxa, imposto, caixa e DRE"
      />

      {!isAdmin ? (
        <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          <Lock className="h-4 w-4 shrink-0" />
          Só o administrador altera as configurações financeiras. Você pode consultar.
        </div>
      ) : null}

      <div className="flex gap-1 rounded-lg bg-slate-100 p-1">
        {(
          [
            ['parametros', 'Parâmetros', Building2],
            ['formas', 'Formas de pagamento', CreditCard],
            ['caixas', 'Contas de caixa', Wallet],
          ] as const
        ).map(([id, label, Icon]) => (
          <button
            key={id}
            onClick={() => {
              setAba(id as Aba)
              setErro('')
              setMsg('')
            }}
            className={`flex flex-1 items-center justify-center gap-2 rounded-md px-3 py-2 text-sm font-medium transition-colors ${
              aba === id
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Icon className="h-4 w-4" />
            <span className="hidden sm:inline">{label}</span>
          </button>
        ))}
      </div>

      {msg ? (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800">
          {msg}
        </div>
      ) : null}
      {erro ? (
        <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-800">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{erro}</span>
        </div>
      ) : null}

      {/* ---------------- PARÂMETROS ---------------- */}
      {aba === 'parametros' ? (
        <div className="space-y-5 rounded-xl border bg-white p-5">
          <div>
            <h3 className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-500">
              Tributação
            </h3>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Regime tributário" hint="Sem valor pré-selecionado — escolha o seu.">
                <NativeSelect
                  value={form.regime_tributario}
                  onChange={(v) => setForm({ ...form, regime_tributario: v })}
                  options={REGIMES}
                  placeholder="Selecione"
                />
              </Field>
              <Field
                label="Alíquota efetiva sobre faturamento (%)"
                hint="MEI grava 0. Vazio bloqueia o salvar."
              >
                <Input
                  type="number"
                  step="0.01"
                  value={form.imposto_pct}
                  onChange={(e) => setForm({ ...form, imposto_pct: e.target.value })}
                  placeholder="Ex.: 6"
                />
              </Field>
              <Field
                label="Dia de vencimento do imposto"
                hint="1 a 28, para nunca cair em fevereiro."
              >
                <Input
                  type="number"
                  min={1}
                  max={28}
                  value={form.imposto_dia_vencimento}
                  onChange={(e) => setForm({ ...form, imposto_dia_vencimento: e.target.value })}
                />
              </Field>
            </div>
          </div>

          <div className="border-t pt-4">
            <h3 className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-500">
              Comissão
            </h3>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field
                label="Comissão de vendedor (%)"
                hint="Vazio significa sem comissão — não vira 0."
              >
                <Input
                  type="number"
                  step="0.01"
                  value={form.comissao_pct}
                  onChange={(e) => setForm({ ...form, comissao_pct: e.target.value })}
                />
              </Field>
              <Field label="Base da comissão" hint="Só vale quando a comissão está preenchida.">
                <NativeSelect
                  value={form.comissao_base}
                  onChange={(v) => setForm({ ...form, comissao_base: v })}
                  options={BASES}
                  placeholder="Receita bruta"
                />
              </Field>
            </div>
          </div>

          <div className="border-t pt-4">
            <h3 className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-500">
              Caixa e fechamento
            </h3>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field
                label="Caixa mínimo de segurança (R$)"
                hint="Alerta em toda semana que fechar abaixo disto."
              >
                <Input
                  type="number"
                  step="0.01"
                  value={form.caixa_minimo}
                  onChange={(e) => setForm({ ...form, caixa_minimo: e.target.value })}
                />
              </Field>
              <Field label="Dia de fechamento do mês" hint="1 a 28.">
                <Input
                  type="number"
                  min={1}
                  max={28}
                  value={form.dia_fechamento}
                  onChange={(e) => setForm({ ...form, dia_fechamento: e.target.value })}
                />
              </Field>
              <Field label="Método de custo">
                <NativeSelect
                  value={form.metodo_custo}
                  onChange={(v) => setForm({ ...form, metodo_custo: v })}
                  options={METODOS}
                  placeholder="Selecione"
                />
              </Field>
            </div>
          </div>

          {meta ? (
            <div className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
              <p className="mb-1 font-medium uppercase tracking-wide">Auditoria</p>
              <p>
                Versão {meta.versao} · vigente desde {meta.vigente_desde || '—'}
              </p>
              <p>
                Atualizado por {meta.atualizado_por || '—'} em{' '}
                {meta.atualizado_em ? new Date(meta.atualizado_em).toLocaleString('pt-BR') : '—'}
              </p>
            </div>
          ) : null}

          <div className="flex justify-end">
            <Button onClick={salvarParametros} disabled={!isAdmin || salvando}>
              <Save className="h-4 w-4" />
              {salvando ? 'Salvando…' : 'Salvar parâmetros'}
            </Button>
          </div>
        </div>
      ) : null}

      {/* ---------------- FORMAS DE PAGAMENTO ---------------- */}
      {aba === 'formas' ? (
        <div className="space-y-5">
          <div className="space-y-4 rounded-xl border bg-white p-5">
            <h3 className="text-sm font-semibold uppercase tracking-wide text-slate-500">
              {editandoForma ? 'Editar forma' : 'Nova forma de pagamento'}
            </h3>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Nome" hint="Ex.: Crédito parcelado — Stone">
                <Input
                  value={forma.nome}
                  onChange={(e) => setForma({ ...forma, nome: e.target.value })}
                />
              </Field>
              <Field label="Tipo">
                <NativeSelect
                  value={forma.tipo}
                  onChange={(v) => setForma({ ...forma, tipo: v })}
                  options={TIPOS_PAG}
                  placeholder="Selecione"
                />
              </Field>
              <Field label="Adquirente" hint="Só para débito e crédito.">
                <Input
                  value={forma.adquirente}
                  onChange={(e) => setForma({ ...forma, adquirente: e.target.value })}
                  disabled={!['debito', 'credito'].includes(forma.tipo)}
                  placeholder="Stone, Cielo, Mercado Pago…"
                />
              </Field>
              <Field
                label="Taxa à vista (%)"
                hint="Zero é válido em dinheiro/PIX, mas tem de ser digitado."
              >
                <Input
                  type="number"
                  step="0.01"
                  value={forma.taxa_pct}
                  onChange={(e) => setForma({ ...forma, taxa_pct: e.target.value })}
                />
              </Field>
              <Field
                label="Prazo de recebimento (dias)"
                hint="Somado à data do pedido para a 1ª parcela."
              >
                <Input
                  type="number"
                  value={forma.prazo_dias}
                  onChange={(e) => setForma({ ...forma, prazo_dias: e.target.value })}
                />
              </Field>
              <Field label="Regra do prazo">
                <NativeSelect
                  value={forma.prazo_tipo}
                  onChange={(v) => setForma({ ...forma, prazo_tipo: v })}
                  options={[
                    { value: 'dias_corridos', label: 'Dias corridos (D+N)' },
                    { value: 'mesmo_dia_mes', label: 'Mesmo dia do mês seguinte' },
                  ]}
                  placeholder="Selecione"
                />
              </Field>
              <Field
                label="Dias entre parcelas"
                hint="30 para cartão, 0 quando a liquidação é única."
              >
                <Input
                  type="number"
                  value={forma.intervalo_dias}
                  onChange={(e) => setForma({ ...forma, intervalo_dias: e.target.value })}
                />
              </Field>
              <Field label="Liquidação">
                <NativeSelect
                  value={forma.liquidacao}
                  onChange={(v) => setForma({ ...forma, liquidacao: v })}
                  options={[
                    { value: 'unica', label: 'Única (1 título)' },
                    { value: 'parcela_a_parcela', label: 'Parcela a parcela' },
                  ]}
                  placeholder="Selecione"
                />
              </Field>
              <Field label="Máximo de parcelas">
                <Input
                  type="number"
                  min={1}
                  value={forma.parcelas_max}
                  onChange={(e) => setForma({ ...forma, parcelas_max: e.target.value })}
                />
              </Field>
              <Field
                label="Vigente a partir de"
                hint="O motor busca a forma vigente na data do pedido."
              >
                <Input
                  type="date"
                  value={forma.vigencia_inicio}
                  onChange={(e) => setForma({ ...forma, vigencia_inicio: e.target.value })}
                />
              </Field>
            </div>

            {/* grade parcelas x taxa */}
            <div className="rounded-lg bg-slate-50 p-3">
              <p className="mb-1 text-xs font-medium uppercase tracking-wide text-slate-600">
                Taxa por número de parcelas
              </p>
              <p className="mb-2 text-xs text-slate-500">
                A taxa é o total da venda naquele número de parcelas — não é taxa por parcela.
                Parcelamento acima de 1x sem linha aqui bloqueia a venda.
              </p>
              {forma.grade.map((g, i) => (
                <div key={i} className="mb-2 flex items-center gap-2">
                  <Input
                    type="number"
                    className="w-24"
                    placeholder="Parcelas"
                    value={g.parcelas}
                    onChange={(e) => {
                      const grade = forma.grade.slice()
                      grade[i] = { ...grade[i], parcelas: e.target.value }
                      setForma({ ...forma, grade })
                    }}
                  />
                  <span className="text-sm text-slate-500">x →</span>
                  <Input
                    type="number"
                    step="0.01"
                    className="w-28"
                    placeholder="Taxa %"
                    value={g.taxa_pct}
                    onChange={(e) => {
                      const grade = forma.grade.slice()
                      grade[i] = { ...grade[i], taxa_pct: e.target.value }
                      setForma({ ...forma, grade })
                    }}
                  />
                  <span className="text-sm text-slate-500">%</span>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() =>
                      setForma({ ...forma, grade: forma.grade.filter((_, k) => k !== i) })
                    }
                  >
                    Remover
                  </Button>
                </div>
              ))}
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  setForma({ ...forma, grade: [...forma.grade, { parcelas: '', taxa_pct: '' }] })
                }
              >
                + Linha na grade
              </Button>
            </div>

            <div className="flex flex-wrap items-center gap-4">
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={forma.antecipa_recebivel}
                  onChange={(e) => setForma({ ...forma, antecipa_recebivel: e.target.checked })}
                />
                Antecipa recebível
              </label>
              {forma.antecipa_recebivel ? (
                <div className="flex items-center gap-2">
                  <span className="text-sm text-slate-500">Taxa de antecipação</span>
                  <Input
                    type="number"
                    step="0.01"
                    className="w-24"
                    value={forma.taxa_antecipacao_pct}
                    onChange={(e) => setForma({ ...forma, taxa_antecipacao_pct: e.target.value })}
                  />
                  <span className="text-sm text-slate-500">%</span>
                </div>
              ) : null}
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={forma.ativo}
                  onChange={(e) => setForma({ ...forma, ativo: e.target.checked })}
                />
                Ativa
              </label>
            </div>

            <div className="flex justify-end gap-2">
              {editandoForma ? (
                <Button
                  variant="outline"
                  onClick={() => {
                    setForma({ ...formaVazia })
                    setEditandoForma(null)
                  }}
                >
                  Cancelar
                </Button>
              ) : null}
              <Button onClick={salvarForma} disabled={!isAdmin || salvando}>
                <Save className="h-4 w-4" />
                {salvando ? 'Salvando…' : 'Salvar forma'}
              </Button>
            </div>
          </div>

          <div className="rounded-xl border bg-white">
            <div className="border-b px-4 py-3">
              <p className="text-sm font-medium">{formas.length} forma(s) cadastrada(s)</p>
            </div>
            {formas.length === 0 ? (
              <div className="p-4">
                <Empty>
                  Nenhuma forma cadastrada. Sem forma vigente e taxa, o pedido não gera recebível.
                </Empty>
              </div>
            ) : (
              formas.map((f: any) => {
                const ativa =
                  f.ativo !== false &&
                  (!f.vigencia_fim || f.vigencia_fim >= new Date().toISOString().slice(0, 10))
                return (
                  <div
                    key={f.id}
                    className="flex flex-wrap items-center gap-3 border-b px-4 py-3 text-sm last:border-0"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium">{f.nome}</span>
                        <Pill
                          label={ativa ? 'Vigente' : 'Encerrada'}
                          className={
                            ativa
                              ? 'bg-emerald-100 text-emerald-700'
                              : 'bg-slate-100 text-slate-600'
                          }
                        />
                        <span className="text-xs text-slate-500">
                          {TIPOS_PAG.find((t) => t.value === f.tipo)?.label || f.tipo}
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs text-slate-500">
                        à vista {f.taxa_pct}% · prazo {f.prazo_dias}d ·{' '}
                        {f.liquidacao === 'unica' ? '1 título' : `até ${f.parcelas_max}x`} · desde{' '}
                        {f.vigencia_inicio}
                        {f.vigencia_fim ? ` até ${f.vigencia_fim}` : ''}
                      </p>
                    </div>
                    {isAdmin && ativa ? (
                      <div className="flex gap-1">
                        <Button variant="outline" size="sm" onClick={() => duplicarComNovaTaxa(f)}>
                          Duplicar
                        </Button>
                        <Button variant="ghost" size="sm" onClick={() => encerrarVigencia(f)}>
                          Encerrar
                        </Button>
                      </div>
                    ) : null}
                  </div>
                )
              })
            )}
          </div>
        </div>
      ) : null}

      {/* ---------------- CONTAS DE CAIXA ---------------- */}
      {aba === 'caixas' ? (
        <div className="space-y-5">
          <div className="space-y-4 rounded-xl border bg-white p-5">
            <h3 className="text-sm font-semibold uppercase tracking-wide text-slate-500">
              {editandoCaixa ? 'Editar conta' : 'Nova conta de caixa'}
            </h3>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Nome" hint="Só o rótulo. Nunca agência, conta, PIX ou cartão.">
                <Input
                  value={caixa.nome}
                  onChange={(e) => setCaixa({ ...caixa, nome: e.target.value })}
                  placeholder="Ex.: Caixa loja"
                />
              </Field>
              <Field label="Tipo">
                <NativeSelect
                  value={caixa.tipo}
                  onChange={(v) => setCaixa({ ...caixa, tipo: v })}
                  options={TIPOS_CAIXA}
                  placeholder="Selecione"
                />
              </Field>
              <Field label="Saldo inicial (R$)">
                <Input
                  type="number"
                  step="0.01"
                  value={caixa.saldo_inicial}
                  onChange={(e) => setCaixa({ ...caixa, saldo_inicial: e.target.value })}
                />
              </Field>
              <Field
                label="Data do saldo inicial"
                hint="Sem data o saldo não concilia — o salvar bloqueia."
              >
                <Input
                  type="date"
                  value={caixa.data_saldo_inicial}
                  onChange={(e) => setCaixa({ ...caixa, data_saldo_inicial: e.target.value })}
                />
              </Field>
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={caixa.ativo}
                onChange={(e) => setCaixa({ ...caixa, ativo: e.target.checked })}
              />
              Ativa
            </label>
            <div className="flex justify-end gap-2">
              {editandoCaixa ? (
                <Button
                  variant="outline"
                  onClick={() => {
                    setCaixa({ ...caixaVazia })
                    setEditandoCaixa(null)
                  }}
                >
                  Cancelar
                </Button>
              ) : null}
              <Button onClick={salvarCaixa} disabled={!isAdmin || salvando}>
                <Save className="h-4 w-4" />
                {salvando ? 'Salvando…' : 'Salvar conta'}
              </Button>
            </div>
          </div>

          <div className="rounded-xl border bg-white">
            <div className="border-b px-4 py-3">
              <p className="text-sm font-medium">{caixas.length} conta(s)</p>
            </div>
            {caixas.length === 0 ? (
              <div className="p-4">
                <Empty>
                  Nenhuma conta. Sem conta, a baixa de recebível não sabe para onde o dinheiro foi.
                </Empty>
              </div>
            ) : (
              caixas.map((c: any) => (
                <div
                  key={c.id}
                  className="flex flex-wrap items-center gap-3 border-b px-4 py-3 text-sm last:border-0"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{c.nome}</span>
                      <Pill
                        label={TIPOS_CAIXA.find((t) => t.value === c.tipo)?.label || c.tipo}
                        className="bg-slate-100 text-slate-700"
                      />
                      {c.ativo === false ? (
                        <Pill label="Inativa" className="bg-slate-100 text-slate-500" />
                      ) : null}
                    </div>
                    <p className="mt-0.5 text-xs text-slate-500">
                      saldo inicial R$ {saldoDe(c).toFixed(2).replace('.', ',')} em{' '}
                      {c.data_saldo_inicial}
                    </p>
                  </div>
                  {isAdmin ? (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setCaixa({
                          nome: c.nome || '',
                          tipo: c.tipo || '',
                          saldo_inicial: String(c.saldo_inicial ?? ''),
                          data_saldo_inicial: c.data_saldo_inicial || '',
                          ativo: c.ativo !== false,
                        })
                        setEditandoCaixa(c.id)
                      }}
                    >
                      Editar
                    </Button>
                  ) : null}
                </div>
              ))
            )}
          </div>
        </div>
      ) : null}
    </div>
  )
}
