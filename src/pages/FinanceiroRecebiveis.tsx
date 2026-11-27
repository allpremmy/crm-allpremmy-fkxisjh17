import { useEffect, useMemo, useState } from 'react'
import { AlertTriangle, Download, RefreshCw, Wallet2, Ban } from 'lucide-react'
import pb from '@/lib/pocketbase/client'
import { useAuth } from '@/lib/auth'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { PageTitle, Field, NativeSelect, Pill, Empty, KpiCard } from '@/components/ui-kit'
import { getErrorMessage } from '@/lib/pocketbase/errors'
import { brl, fmtDate } from '@/lib/crm'
import {
  gerarParcelas,
  statusDerivado,
  diasAtraso,
  vigenteNaData,
  type FormaPagamento,
} from '@/lib/financeiro'

const STATUS = [
  { value: 'previsto', label: 'Previsto' },
  { value: 'recebido', label: 'Recebido' },
  { value: 'parcial', label: 'Parcial' },
  { value: 'atrasado', label: 'Atrasado' },
  { value: 'cancelado', label: 'Cancelado' },
]

const chip = (s: string) =>
  ({
    previsto: 'bg-slate-100 text-slate-700',
    recebido: 'bg-emerald-100 text-emerald-700',
    parcial: 'bg-amber-100 text-amber-800',
    atrasado: 'bg-rose-100 text-rose-700',
    cancelado: 'bg-slate-100 text-slate-500',
  })[s] || 'bg-slate-100 text-slate-700'

const hojeIso = () => new Date().toISOString().slice(0, 10)

export default function Recebiveis() {
  const { isAdmin, user } = useAuth()
  const [itens, setItens] = useState<any[]>([])
  const [contas, setContas] = useState<any[]>([])
  const [pendentes, setPendentes] = useState<any[]>([])
  const [carregando, setCarregando] = useState(true)
  const [msg, setMsg] = useState('')
  const [erro, setErro] = useState('')

  // filtros
  const [fStatus, setFStatus] = useState('')
  const [fSegmento, setFSegmento] = useState('')
  const [fDe, setFDe] = useState('')
  const [fAte, setFAte] = useState('')
  const [fCliente, setFCliente] = useState('')

  // baixa
  const [baixa, setBaixa] = useState<any | null>(null)
  const [bData, setBData] = useState(hojeIso())
  const [bValor, setBValor] = useState('')
  const [bConta, setBConta] = useState('')
  const [salvando, setSalvando] = useState(false)

  // gerar
  const [gerando, setGerando] = useState<string | null>(null)

  const hoje = hojeIso()

  async function carregar() {
    setCarregando(true)
    setErro('')
    try {
      const recs = await pb.collection('receivables').getFullList({ sort: 'vencimento' })
      setItens(recs)
    } catch (e) {
      setErro(getErrorMessage(e))
    }
    try {
      setContas(await pb.collection('cash_accounts').getFullList({ sort: 'nome' }))
    } catch (e) {
      setErro(getErrorMessage(e))
    }
    try {
      // pedidos que ainda não geraram recebível
      const orders = await pb.collection('orders').getFullList({ sort: '-placed_at' })
      const pagos = orders.filter((o: any) => (o.status_financeiro || 'pendente') === 'pendente')
      setPendentes(pagos)
    } catch (e) {
      setErro(getErrorMessage(e))
    }
    setCarregando(false)
  }

  useEffect(() => {
    carregar()
  }, [])

  const visiveis = useMemo(() => {
    return itens
      .map((r) => ({
        ...r,
        status_real:
          r.status === 'recebido' || r.status === 'cancelado' || r.status === 'parcial'
            ? r.status
            : statusDerivado(r.status, r.vencimento, hoje),
        atraso: diasAtraso(r.vencimento, hoje),
      }))
      .filter((r) => {
        if (fStatus && r.status_real !== fStatus) return false
        if (fSegmento && r.segmento !== fSegmento) return false
        if (fDe && r.vencimento < fDe) return false
        if (fAte && r.vencimento > fAte) return false
        if (
          fCliente &&
          !String(r.cliente_nome || '')
            .toLowerCase()
            .includes(fCliente.toLowerCase())
        )
          return false
        return true
      })
      .sort((a, b) => {
        // previsto/atrasado primeiro, depois por vencimento
        const peso = (s: string) => (s === 'atrasado' ? 0 : s === 'previsto' ? 1 : 2)
        const d = peso(a.status_real) - peso(b.status_real)
        if (d !== 0) return d
        return a.vencimento < b.vencimento ? -1 : 1
      })
  }, [itens, fStatus, fSegmento, fDe, fAte, fCliente, hoje])

  const totais = useMemo(() => {
    let aVencer = 0
    let vencido = 0
    let recebido = 0
    for (const r of visiveis) {
      if (r.status_real === 'cancelado') continue
      if (r.status_real === 'recebido' || r.status_real === 'parcial')
        recebido += Number(r.valor_recebido || 0)
      else if (r.status_real === 'atrasado') vencido += Number(r.valor || 0)
      else aVencer += Number(r.valor || 0)
    }
    return { aVencer, vencido, recebido }
  }, [visiveis])

  // ---------- GERAR RECEBÍVEIS ----------
  async function gerarDoPedido(order: any) {
    setErro('')
    setMsg('')
    setGerando(order.id)
    try {
      const formas = (await pb.collection('payment_methods').getFullList()) as any[]
      const dataPedido = (order.placed_at || order.created || hoje).slice(0, 10)
      const formaId = order.forma_pagamento_id
      const forma = formas.find((f) => f.id === formaId) || null
      const vigente = forma && vigenteNaData(forma as FormaPagamento, dataPedido) ? forma : null

      if (!forma) {
        throw new Error(
          'O pedido não tem forma de pagamento. Edite o pedido, escolha a forma e tente de novo.',
        )
      }
      if (!vigente) {
        throw new Error(
          `A forma "${forma.nome}" não está vigente em ${dataPedido}. Cadastre uma vigência para essa data.`,
        )
      }

      const res = gerarParcelas(
        {
          id: order.id,
          code: order.code,
          valor_total: Number(order.total || 0) - Number(order.discount || 0),
          data: dataPedido,
          parcelas: Number(order.parcelas || 1),
          segmento: order.segmento || 'outro',
          cliente_nome: '',
        },
        vigente as FormaPagamento,
      )
      if (!res.ok) {
        const erro: string = (res as { erro: string }).erro
        throw new Error(erro)
      }

      // nome do cliente (desnormalizado, para a lista não quebrar)
      let clienteNome = ''
      try {
        if (order.contact) {
          const c: any = await pb.collection('contacts').getOne(order.contact)
          clienteNome = c.name || ''
        }
      } catch (e) {
        // contato apagado: o título continua válido, só sem nome bonito
        setErro(getErrorMessage(e))
      }
      if (!clienteNome) clienteNome = 'Cliente'

      for (const p of res.parcelas) {
        await pb.collection('receivables').create({
          order_id: order.id,
          contact_id: order.contact || null,
          cliente_nome: clienteNome,
          segmento: order.segmento || 'outro',
          parcela: p.parcela,
          total_parcelas: p.total_parcelas,
          valor: p.valor,
          taxa_valor: p.taxa_valor,
          vencimento: p.vencimento,
          status: 'previsto',
          origem: 'pedido',
        })
      }
      await pb.collection('orders').update(order.id, {
        valor_taxa: res.valor_taxa,
        status_financeiro: 'gerado',
        cmv_total: null,
      })
      setMsg(
        `${res.parcelas.length} parcela(s) gerada(s) para ${order.code || 'o pedido'}.` +
          (res.avisos.length ? ' ' + res.avisos.join(' ') : ''),
      )
      await carregar()
    } catch (e: any) {
      setErro(e?.message || getErrorMessage(e))
    } finally {
      setGerando(null)
    }
  }

  // ---------- BAIXAR ----------
  function abrirBaixa(r: any) {
    setBaixa(r)
    setBData(hojeIso())
    setBValor(String(r.valor ?? ''))
    setBConta(contas[0]?.id || '')
    setErro('')
  }

  async function confirmarBaixa() {
    if (!baixa) return
    setErro('')
    if (!bConta) return setErro('Escolha a conta em que o dinheiro entrou.')
    const valor = Number(bValor)
    if (!(valor > 0)) return setErro('Informe o valor recebido.')
    if (valor > Number(baixa.valor) + 0.01)
      return setErro('O valor recebido não pode ser maior que o título.')

    setSalvando(true)
    try {
      const parcial = valor < Number(baixa.valor) - 0.005
      await pb.collection('receivables').update(baixa.id, {
        status: parcial ? 'parcial' : 'recebido',
        data_recebimento: bData,
        valor_recebido: valor,
        conta_id: bConta,
        baixa_por: user?.email || user?.name || 'sistema',
        baixa_em: new Date().toISOString(),
      })
      // caixa entra líquido de taxa
      const liquido = Math.round((valor - Number(baixa.taxa_valor || 0)) * 100) / 100
      if (liquido > 0) {
        await pb.collection('cash_movements').create({
          conta_id: bConta,
          data: bData,
          tipo: 'entrada',
          valor: liquido,
          origem: 'receivable',
          origem_id: baixa.id,
          conciliado: false,
          observacao:
            `Baixa do título ${baixa.cliente_nome} parcela ${baixa.parcela}/${baixa.total_parcelas}` +
            (Number(baixa.taxa_valor || 0) > 0 ? ` (taxa ${baixa.taxa_valor} descontada)` : ''),
        })
      }
      setMsg(
        `Título baixado. Entrou no caixa R$ ${liquido.toFixed(2).replace('.', ',')}` +
          (Number(baixa.taxa_valor || 0) > 0
            ? ` (título ${brl(baixa.valor)} menos taxa ${brl(baixa.taxa_valor)}).`
            : '.'),
      )
      setBaixa(null)
      await carregar()
    } catch (e) {
      setErro(getErrorMessage(e))
    } finally {
      setSalvando(false)
    }
  }

  // ---------- CANCELAR ----------
  async function cancelarTitulo(r: any) {
    const just = window.prompt(
      `Cancelar o título de ${r.cliente_nome} (parcela ${r.parcela}/${r.total_parcelas})?\n\nMotivo (obrigatório):`,
    )
    if (!just || !just.trim()) return
    try {
      await pb.collection('receivables').update(r.id, {
        status: 'cancelado',
        justificativa: just.trim(),
      })
      setMsg('Título cancelado com justificativa registrada.')
      await carregar()
    } catch (e) {
      setErro(getErrorMessage(e))
    }
  }

  return (
    <div className="space-y-5">
      <PageTitle
        title="Recebíveis"
        subtitle="Cada parcela que a loja tem a receber. Vencido é derivado do vencimento, nunca digitado."
        action={{ label: 'Atualizar', onClick: carregar }}
      />

      {msg ? (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800">
          {msg}
        </div>
      ) : null}
      {erro ? (
        <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-800">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span className="whitespace-pre-line">{erro}</span>
        </div>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-3">
        <KpiCard label="A vencer" value={brl(totais.aVencer)} hint="previsto no filtro" />
        <KpiCard
          label="Vencido"
          value={brl(totais.vencido)}
          hint="passou do vencimento"
          tone="warn"
        />
        <KpiCard
          label="Recebido"
          value={brl(totais.recebido)}
          hint="baixado no filtro"
          tone="good"
        />
      </div>

      {/* pedidos sem recebível */}
      {pendentes.length > 0 ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-4">
          <div className="mb-2 flex items-center gap-2">
            <RefreshCw className="h-4 w-4 text-amber-700" />
            <p className="text-sm font-medium text-amber-900">
              {pendentes.length} pedido(s) sem recebível gerado
            </p>
          </div>
          <p className="mb-3 text-xs text-amber-800">
            Sem gerar, a venda aparece na DRE sem contrapartida no caixa. A geração exige forma de
            pagamento vigente e taxa cadastrada para o número de parcelas.
          </p>
          <div className="space-y-2">
            {pendentes.slice(0, 6).map((o: any) => (
              <div
                key={o.id}
                className="flex flex-wrap items-center gap-2 rounded-lg bg-white px-3 py-2"
              >
                <span className="text-sm font-medium">{o.code || o.id.slice(-6)}</span>
                <span className="text-xs text-slate-500">
                  {brl(Number(o.total || 0) - Number(o.discount || 0))} ·{' '}
                  {o.placed_at ? fmtDate(o.placed_at) : 'sem data'}
                </span>
                <Button
                  size="sm"
                  className="ml-auto"
                  disabled={gerando === o.id || !isAdmin}
                  onClick={() => gerarDoPedido(o)}
                >
                  {gerando === o.id ? 'Gerando…' : 'Gerar recebíveis'}
                </Button>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {/* filtros */}
      <div className="grid gap-3 rounded-xl border bg-white p-4 sm:grid-cols-2 lg:grid-cols-5">
        <Field label="Status">
          <NativeSelect
            value={fStatus}
            onChange={setFStatus}
            options={STATUS}
            placeholder="Todos"
          />
        </Field>
        <Field label="Segmento">
          <NativeSelect
            value={fSegmento}
            onChange={setFSegmento}
            options={[
              { value: 'varejo', label: 'Varejo' },
              { value: 'atacado', label: 'Atacado' },
              { value: 'outro', label: 'Outro' },
            ]}
            placeholder="Todos"
          />
        </Field>
        <Field label="Vence de">
          <Input type="date" value={fDe} onChange={(e) => setFDe(e.target.value)} />
        </Field>
        <Field label="Vence até">
          <Input type="date" value={fAte} onChange={(e) => setFAte(e.target.value)} />
        </Field>
        <Field label="Cliente">
          <Input
            value={fCliente}
            onChange={(e) => setFCliente(e.target.value)}
            placeholder="Nome"
          />
        </Field>
      </div>

      <div className="overflow-hidden rounded-xl border bg-white">
        {carregando ? (
          <p className="p-6 text-sm text-muted-foreground">Carregando…</p>
        ) : visiveis.length === 0 ? (
          <div className="p-4">
            <Empty>
              Nenhum recebível{' '}
              {itens.length ? 'com esses filtros' : 'ainda. Gere a partir de um pedido.'}
            </Empty>
          </div>
        ) : (
          visiveis.map((r) => (
            <div
              key={r.id}
              className="flex flex-wrap items-center gap-3 border-b px-4 py-3 text-sm last:border-0"
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{r.cliente_nome}</span>
                  <Pill label={r.status_real} className={chip(r.status_real)} />
                  <span className="text-xs text-slate-500">
                    {r.parcela}/{r.total_parcelas} · {r.segmento}
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-slate-500">
                  vence {fmtDate(r.vencimento)}
                  {r.status_real === 'atrasado' ? ` · ${r.atraso} dia(s) de atraso` : ''}
                  {Number(r.taxa_valor || 0) > 0 ? ` · taxa ${brl(r.taxa_valor)}` : ''}
                </p>
              </div>
              <div className="text-right">
                <p className="font-semibold">{brl(r.valor)}</p>
                {r.valor_recebido != null ? (
                  <p className="text-xs text-emerald-700">recebido {brl(r.valor_recebido)}</p>
                ) : null}
              </div>
              {isAdmin &&
              (r.status_real === 'previsto' ||
                r.status_real === 'atrasado' ||
                r.status_real === 'parcial') ? (
                <Button variant="outline" size="sm" onClick={() => abrirBaixa(r)}>
                  <Wallet2 className="h-3.5 w-3.5" /> Baixar
                </Button>
              ) : null}
              {isAdmin && r.status_real === 'previsto' ? (
                <Button variant="ghost" size="sm" onClick={() => cancelarTitulo(r)}>
                  <Ban className="h-3.5 w-3.5" /> Cancelar
                </Button>
              ) : null}
            </div>
          ))
        )}
      </div>

      <p className="text-xs text-muted-foreground">
        O valor do título nunca é editado: correção passa por devolução ou ajuste com justificativa.
        Recebido não pode ser cancelado — gera crédito ao cliente.
      </p>

      {/* diálogo de baixa */}
      <Dialog open={!!baixa} onOpenChange={(v) => !v && setBaixa(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Baixar título</DialogTitle>
          </DialogHeader>
          {baixa ? (
            <div className="space-y-4">
              <div className="rounded-lg bg-slate-50 p-3 text-sm">
                <p className="font-medium">{baixa.cliente_nome}</p>
                <p className="text-xs text-slate-500">
                  parcela {baixa.parcela}/{baixa.total_parcelas} · vence {fmtDate(baixa.vencimento)}
                </p>
                <p className="mt-1">
                  Título: <strong>{brl(baixa.valor)}</strong>
                  {Number(baixa.taxa_valor || 0) > 0 ? (
                    <span className="text-xs text-slate-500"> · taxa {brl(baixa.taxa_valor)}</span>
                  ) : null}
                </p>
              </div>
              <Field label="Data do recebimento">
                <Input type="date" value={bData} onChange={(e) => setBData(e.target.value)} />
              </Field>
              <Field
                label="Valor recebido (R$)"
                hint="Menor que o título vira baixa parcial. O valor do título não muda."
              >
                <Input
                  type="number"
                  step="0.01"
                  value={bValor}
                  onChange={(e) => setBValor(e.target.value)}
                />
              </Field>
              <Field
                label="Conta onde o dinheiro entrou"
                hint="Se a lista estiver vazia, cadastre em Configurações."
              >
                <NativeSelect
                  value={bConta}
                  onChange={setBConta}
                  options={contas.map((c: any) => ({ value: c.id, label: c.nome }))}
                  placeholder="Selecione a conta"
                />
              </Field>
              <p className="text-xs text-muted-foreground">
                Entra no caixa o valor recebido menos a taxa
                {Number(baixa.taxa_valor || 0) > 0 ? ` (${brl(baixa.taxa_valor)})` : ''}. A taxa não
                é registrada como recebível negativo.
              </p>
              <div className="flex justify-end gap-2">
                <Button variant="outline" onClick={() => setBaixa(null)}>
                  Cancelar
                </Button>
                <Button onClick={confirmarBaixa} disabled={salvando}>
                  <Download className="h-4 w-4" />
                  {salvando ? 'Baixando…' : 'Confirmar baixa'}
                </Button>
              </div>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  )
}
