import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import pb from '@/lib/pocketbase/client'
import { useAuth } from '@/lib/auth'
import { brl } from '@/lib/crm'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { Empty, PageTitle, Pill } from '@/components/ui-kit'

type Zona = {
  id: string
  nome: string
  cep_prefixo: string
  valor: number
  prazo_dias: number
  frete_gratis_acima: number
  retirada_loja: boolean
  ativa: boolean
  ordem: number
}

export default function FreteTabela() {
  const { isAdmin } = useAuth()
  const [linhas, setLinhas] = useState<Zona[]>([])
  const [carregando, setCarregando] = useState(true)
  const [salvando, setSalvando] = useState('')

  async function carregar() {
    setCarregando(true)
    try {
      const r = await pb.collection('shipping_zones').getFullList({ sort: 'ordem' })
      setLinhas(r as unknown as Zona[])
    } finally {
      setCarregando(false)
    }
  }

  useEffect(() => {
    if (isAdmin) void carregar()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAdmin])

  async function salvar(z: Zona) {
    setSalvando(z.id)
    try {
      await pb.collection('shipping_zones').update(z.id, {
        valor: Number(z.valor) || 0,
        prazo_dias: Number(z.prazo_dias) || 0,
        frete_gratis_acima: Number(z.frete_gratis_acima) || 0,
        ativa: !!z.ativa,
      })
    } finally {
      setSalvando('')
    }
  }

  if (!isAdmin) {
    return (
      <div className="space-y-5">
        <PageTitle title="Tabela de frete" subtitle="Acesso restrito ao administrador" />
        <Empty>Somente um administrador edita a tabela.</Empty>
      </div>
    )
  }

  return (
    <div className="space-y-5">
      <PageTitle
        title="Tabela de frete por CEP"
        subtitle="O plano B: entra em ação quando o provedor de frete não responde"
      />

      <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
        <strong>Atenção:</strong> estes valores são provisórios até você confirmar o frete real
        (Correios, transportadora ou motoboy). Se ativar o Melhor Envio ou a SuperFrete, esta tabela
        só é usada quando o provedor falhar.
      </div>

      <div className="overflow-hidden rounded-xl border bg-white">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="px-3 py-2">Faixa</th>
              <th className="px-3 py-2">CEP inicia com</th>
              <th className="px-3 py-2 text-right">Valor</th>
              <th className="px-3 py-2 text-right">Prazo (dias)</th>
              <th className="px-3 py-2 text-right">Grátis acima</th>
              <th className="px-3 py-2">Ativa</th>
              <th className="px-3 py-2"></th>
            </tr>
          </thead>
          <tbody>
            {carregando ? (
              <tr>
                <td colSpan={7} className="px-3 py-6 text-center text-muted-foreground">
                  Carregando…
                </td>
              </tr>
            ) : (
              linhas.map((z, i) => (
                <tr key={z.id} className="border-t">
                  <td className="px-3 py-2">
                    <span className="font-medium">{z.nome}</span>
                    {z.retirada_loja ? (
                      <Pill label="Retirada" className="ml-2 bg-emerald-100 text-emerald-700" />
                    ) : null}
                  </td>
                  <td className="px-3 py-2 text-muted-foreground">{z.cep_prefixo || '—'}</td>
                  <td className="px-3 py-2 text-right">
                    <Input
                      value={String(z.valor ?? 0)}
                      onChange={(e) => {
                        const n = [...linhas]
                        n[i] = { ...z, valor: Number(e.target.value) as any }
                        setLinhas(n)
                      }}
                      className="h-8 w-24 text-right"
                    />
                  </td>
                  <td className="px-3 py-2 text-right">
                    <Input
                      value={String(z.prazo_dias ?? 0)}
                      onChange={(e) => {
                        const n = [...linhas]
                        n[i] = { ...z, prazo_dias: Number(e.target.value) as any }
                        setLinhas(n)
                      }}
                      className="h-8 w-20 text-right"
                    />
                  </td>
                  <td className="px-3 py-2 text-right">
                    <Input
                      value={String(z.frete_gratis_acima ?? 0)}
                      onChange={(e) => {
                        const n = [...linhas]
                        n[i] = { ...z, frete_gratis_acima: Number(e.target.value) as any }
                        setLinhas(n)
                      }}
                      className="h-8 w-24 text-right"
                    />
                  </td>
                  <td className="px-3 py-2">
                    <input
                      type="checkbox"
                      checked={!!z.ativa}
                      onChange={(e) => {
                        const n = [...linhas]
                        n[i] = { ...z, ativa: e.target.checked }
                        setLinhas(n)
                      }}
                      className="h-4 w-4"
                    />
                  </td>
                  <td className="px-3 py-2">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => void salvar(linhas[i])}
                      disabled={salvando === z.id}
                    >
                      {salvando === z.id ? '…' : 'Salvar'}
                    </Button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <div className="text-xs text-muted-foreground">
        Valor atual da faixa mais ampla: {brl(linhas.length ? linhas[linhas.length - 1].valor : 0)}{' '}
        ·{' '}
        <Link to="/frete" className="underline">
          voltar para a configuração do provedor
        </Link>
      </div>
    </div>
  )
}
