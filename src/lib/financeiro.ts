// Motor de recebiveis — 10 passos do contrato v1.1.1 do modulo financeiro.
// Decimal exato (centavos em inteiro) para nao repetir o erro de float que o
// proprio contrato corrigiu: 950,00 * 3,19% tem de dar 30,31, nao 30,30.
// Toda funcao aqui e pura: recebe dados, devolve dados. Nada de I/O.

export type FormaPagamento = {
  id: string
  nome: string
  tipo: string
  taxa_pct: number
  taxa_por_parcelas?: { parcelas: number; taxa_pct: number }[] | null
  prazo_dias: number
  prazo_tipo: 'dias_corridos' | 'mesmo_dia_mes'
  intervalo_dias: number
  liquidacao: 'unica' | 'parcela_a_parcela'
  parcelas_max: number
  vigencia_inicio: string
  vigencia_fim?: string | null
  ativo?: boolean
}

export type PedidoParaGerar = {
  id: string
  code?: string
  valor_total: number
  data: string // AAAA-MM-DD (placed_at)
  parcelas: number
  segmento: 'varejo' | 'atacado' | 'outro'
  cliente_nome: string
  contact_id?: string
}

export type ParcelaGerada = {
  parcela: number
  total_parcelas: number
  valor: number
  taxa_valor: number
  vencimento: string
}

export type ResultadoGeracao =
  | { ok: true; parcelas: ParcelaGerada[]; valor_taxa: number; avisos: string[] }
  | { ok: false; erro: string }

// centavos <-> reais, sempre por inteiro
const cent = (v: number) => Math.round(Number(v || 0) * 100)
const reais = (c: number) => Math.round(c) / 100

// arredonda meio para cima no centavo (ROUND_HALF_UP), como o contrato manda
function roundHalfUpDiv(centavos: number, divisor: number): number {
  if (divisor <= 0) return 0
  return Math.floor((centavos * 2 + divisor) / (divisor * 2))
}

export function diaValido(ano: number, mes: number, dia: number): number {
  // mes 1-12; devolve o dia ajustado ao ultimo dia do mes (31 em fev -> 28/29)
  const ultimo = new Date(ano, mes, 0).getDate()
  return Math.min(dia, ultimo)
}

function addDias(iso: string, dias: number): string {
  const [a, m, d] = iso.split('-').map(Number)
  const dt = new Date(a, m - 1, d)
  dt.setDate(dt.getDate() + dias)
  return toIso(dt)
}

function mesmoDiaMes(iso: string, meses: number): string {
  const [a, m, d] = iso.split('-').map(Number)
  const alvoMes = m - 1 + meses
  const ano = a + Math.floor(alvoMes / 12)
  const mes = (alvoMes % 12) + 1
  const dia = diaValido(ano, mes, d)
  return toIso(new Date(ano, mes - 1, dia))
}

function toIso(dt: Date): string {
  const y = dt.getFullYear()
  const m = String(dt.getMonth() + 1).padStart(2, '0')
  const d = String(dt.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

export function vigenteNaData(forma: FormaPagamento, data: string): boolean {
  if (forma.ativo === false) return false
  if (forma.vigencia_inicio && forma.vigencia_inicio > data) return false
  if (forma.vigencia_fim && forma.vigencia_fim < data) return false
  return true
}

/** Passo 3: taxa da grade para o numero de parcelas, senao taxa_pct se 1x. */
export function taxaParaParcelas(
  forma: FormaPagamento,
  parcelas: number,
): { ok: true; taxa_pct: number } | { ok: false; erro: string } {
  const grade = Array.isArray(forma.taxa_por_parcelas) ? forma.taxa_por_parcelas : []
  const linha = grade.find((g) => Number(g.parcelas) === Number(parcelas))
  if (linha) return { ok: true, taxa_pct: Number(linha.taxa_pct) }
  if (Number(parcelas) === 1) return { ok: true, taxa_pct: Number(forma.taxa_pct) }
  return {
    ok: false,
    erro: `Nao existe taxa cadastrada para ${parcelas}x nesta forma de pagamento. Cadastre a grade antes de vender parcelado.`,
  }
}

/** Executa os 10 passos. Devolve erro explicito em vez de gerar numero torto. */
export function gerarParcelas(
  pedido: PedidoParaGerar,
  forma: FormaPagamento | null,
): ResultadoGeracao {
  const avisos: string[] = []

  if (!forma) {
    return {
      ok: false,
      erro: 'Pedido sem forma de pagamento. Escolha a forma antes de gerar os recebiveis.',
    }
  }
  if (!vigenteNaData(forma, pedido.data)) {
    return {
      ok: false,
      erro: `A forma "${forma.nome}" nao esta vigente em ${pedido.data}. Cadastre uma vigencia para essa data.`,
    }
  }

  const parcelasPedido = Math.max(1, Number(pedido.parcelas) || 1)
  if (parcelasPedido > Number(forma.parcelas_max || 1)) {
    return {
      ok: false,
      erro: `Esta forma aceita no maximo ${forma.parcelas_max}x e o pedido esta em ${parcelasPedido}x.`,
    }
  }

  const t = taxaParaParcelas(forma, parcelasPedido)
  if (!t.ok) {
    const erro: string = (t as { erro: string }).erro
    return { ok: false, erro }
  }

  const totalC = cent(pedido.valor_total)
  if (totalC <= 0) return { ok: false, erro: 'O pedido nao tem valor para gerar recebiveis.' }

  // passo 4: valor da taxa, arredondado no centavo
  const taxaC = roundHalfUpDiv(totalC * Math.round(t.taxa_pct * 100), 10000)

  // passo 5: quantos titulos
  const n = forma.liquidacao === 'unica' ? 1 : parcelasPedido

  // passo 6: parcela base e resto na ultima
  const baseC = roundHalfUpDiv(totalC, n)

  // passo 8: taxa rateada
  const taxaBaseC = roundHalfUpDiv(taxaC, n)
  let somaTaxa = 0

  const parcelas: ParcelaGerada[] = []
  let somaValor = 0

  for (let i = 1; i <= n; i++) {
    const ultima = i === n
    const valorC = ultima ? totalC - somaValor : baseC
    somaValor += valorC

    const taxaParcelaC = ultima ? taxaC - somaTaxa : taxaBaseC
    somaTaxa += taxaParcelaC

    // passo 7: vencimento
    let venc: string
    if (forma.prazo_tipo === 'mesmo_dia_mes') {
      venc = mesmoDiaMes(pedido.data, i - 1)
      if (forma.prazo_dias && i === 1) venc = addDias(venc, Number(forma.prazo_dias))
    } else {
      venc = addDias(
        pedido.data,
        Number(forma.prazo_dias || 0) + (i - 1) * Number(forma.intervalo_dias || 0),
      )
    }

    parcelas.push({
      parcela: i,
      total_parcelas: n,
      valor: reais(valorC),
      taxa_valor: reais(taxaParcelaC),
      vencimento: venc,
    })
  }

  // passo 9: a soma tem de fechar exatamente com o pedido
  const somaFinal = parcelas.reduce((s, p) => s + cent(p.valor), 0)
  if (somaFinal !== totalC) {
    return {
      ok: false,
      erro: `Soma das parcelas (${reais(somaFinal)}) diferente do pedido (${reais(totalC)}). Nada foi gravado.`,
    }
  }

  // passo 10 e avisos de borda
  if (!pedido.segmento) avisos.push('Pedido sem segmento: o recebivel sera gravado como "outro".')
  if (n > 1 && t.taxa_pct === 0) {
    avisos.push('Taxa zero em parcelamento. Confira se e intencional.')
  }

  return { ok: true, parcelas, valor_taxa: reais(taxaC), avisos }
}

/** Status derivado: vencido e previsto vira atrasado. Nunca digitado. */
export function statusDerivado(status: string, vencimento: string, hoje: string): string {
  if (status === 'previsto' && vencimento < hoje) return 'atrasado'
  return status
}

export function diasAtraso(vencimento: string, hoje: string): number {
  if (vencimento >= hoje) return 0
  const [a1, m1, d1] = vencimento.split('-').map(Number)
  const [a2, m2, d2] = hoje.split('-').map(Number)
  const t1 = new Date(a1, m1 - 1, d1).getTime()
  const t2 = new Date(a2, m2 - 1, d2).getTime()
  return Math.round((t2 - t1) / 86400000)
}
