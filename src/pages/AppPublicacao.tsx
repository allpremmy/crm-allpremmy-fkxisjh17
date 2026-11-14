import { useEffect, useMemo, useState } from 'react'
import { CheckCircle2, Eye, EyeOff, Package, RefreshCw, Search, Upload } from 'lucide-react'
import pb from '@/lib/pocketbase/client'
import { useAuth } from '@/lib/auth'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { PageTitle, Pill } from '@/components/ui-kit'
import { getErrorMessage } from '@/lib/pocketbase/errors'

type Item = {
  id: string
  name: string
  sku: string
  category: string
  stock: number
  price: number
  image_url: string | null
}

type Publicados = {
  resumo: {
    total: number
    perfumaria: number
    vestuario: number
    com_foto: number
    com_estoque: number
  }
  itens: Item[]
}

type NaoPublicados = {
  total: number
  por_categoria: Record<string, number>
  itens: Item[]
}

const CATS: Record<string, string> = {
  camiseta: 'Camisetas',
  camisa: 'Camisas',
  bermuda: 'Bermudas',
  calca: 'Calças',
  jaqueta: 'Jaquetas',
  terno: 'Ternos',
  acessorio: 'Acessórios',
  perfume: 'Perfumes',
  outro: 'Outros',
}

function brl(v: number) {
  return (v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
}

export default function AppPublicacao() {
  const { isAdmin } = useAuth()
  const [pub, setPub] = useState<Publicados | null>(null)
  const [nao, setNao] = useState<NaoPublicados | null>(null)
  const [carregando, setCarregando] = useState(true)
  const [ocupado, setOcupado] = useState(false)
  const [erro, setErro] = useState('')
  const [msg, setMsg] = useState('')
  const [busca, setBusca] = useState('')
  const [catFiltro, setCatFiltro] = useState('')
  const [soComEstoque, setSoComEstoque] = useState(true)
  const [sel, setSel] = useState<Record<string, boolean>>({})

  async function carregar() {
    setCarregando(true)
    setErro('')
    try {
      const [a, b] = await Promise.all([
        pb.send('/backend/v1/app/publicados', { method: 'GET' }) as Promise<Publicados>,
        pb.send(
          `/backend/v1/app/nao-publicados?${soComEstoque ? 'com_estoque=1&' : ''}${
            catFiltro ? `categoria=${catFiltro}` : ''
          }`,
          { method: 'GET' },
        ) as Promise<NaoPublicados>,
      ])
      setPub(a)
      setNao(b)
    } catch (e) {
      setErro(getErrorMessage(e))
    } finally {
      setCarregando(false)
    }
  }

  useEffect(() => {
    if (isAdmin) carregar()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAdmin, catFiltro, soComEstoque])

  const itens = nao?.itens || []
  const visiveis = useMemo(() => {
    const q = busca.trim().toLowerCase()
    if (!q) return itens
    return itens.filter(
      (i) => (i.name || '').toLowerCase().includes(q) || (i.sku || '').includes(q),
    )
  }, [itens, busca])

  const marcados = Object.keys(sel).filter((k) => sel[k])

  async function publicar(ids: string[]) {
    if (!ids.length) return
    setOcupado(true)
    setErro('')
    setMsg('')
    try {
      const r = await pb.send('/backend/v1/app/publicar', { method: 'POST', body: { ids } })
      setMsg(`${r.publicados} produto(s) publicado(s) no app.`)
      setSel({})
      await carregar()
    } catch (e) {
      setErro(getErrorMessage(e))
    } finally {
      setOcupado(false)
    }
  }

  async function despublicar(ids: string[]) {
    if (!ids.length) return
    setOcupado(true)
    setErro('')
    setMsg('')
    try {
      const r = await pb.send('/backend/v1/app/despublicar', { method: 'POST', body: { ids } })
      setMsg(`${r.despublicados} produto(s) retirado(s) do app.`)
      await carregar()
    } catch (e) {
      setErro(getErrorMessage(e))
    } finally {
      setOcupado(false)
    }
  }

  async function publicarCategoria(categoria: string) {
    setOcupado(true)
    setErro('')
    setMsg('')
    try {
      const r = await pb.send('/backend/v1/app/publicar-por-filtro', {
        method: 'POST',
        body: { categoria, com_estoque: soComEstoque },
      })
      setMsg(`${r.afetados} produto(s) da categoria publicados.`)
      await carregar()
    } catch (e) {
      setErro(getErrorMessage(e))
    } finally {
      setOcupado(false)
    }
  }

  if (!isAdmin) {
    return (
      <div className="max-w-3xl">
        <div className="rounded-xl border bg-white p-5 text-sm text-muted-foreground">
          Apenas administradores publicam produtos no app.
        </div>
      </div>
    )
  }

  return (
    <div className="max-w-5xl space-y-5">
      <PageTitle
        title="Publicar no app"
        subtitle="Nada entra no app sem autorização — o catálogo do Tiny fica no CRM"
        action={{ label: 'Atualizar', onClick: carregar }}
      />

      {carregando ? <p className="text-sm text-muted-foreground">Carregando…</p> : null}
      {erro ? (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
          {erro}
        </div>
      ) : null}
      {msg ? (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">
          <CheckCircle2 className="mr-1 inline h-4 w-4" />
          {msg}
        </div>
      ) : null}

      {/* ---------- publicado ---------- */}
      <div className="rounded-xl border bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Eye className="h-5 w-5 text-emerald-600" />
            <h2 className="font-semibold">No app agora</h2>
          </div>
          <Pill
            label={`${pub?.resumo.total || 0} produtos`}
            className="bg-emerald-100 text-emerald-700"
          />
        </div>
        <div className="mt-3 grid gap-3 text-sm sm:grid-cols-4">
          <div>
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Perfumaria</p>
            <p className="text-lg font-semibold">{pub?.resumo.perfumaria || 0}</p>
          </div>
          <div>
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Vestuário</p>
            <p className="text-lg font-semibold">{pub?.resumo.vestuario || 0}</p>
          </div>
          <div>
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Com foto</p>
            <p className="text-lg font-semibold">{pub?.resumo.com_foto || 0}</p>
          </div>
          <div>
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Com estoque</p>
            <p className="text-lg font-semibold">{pub?.resumo.com_estoque || 0}</p>
          </div>
        </div>
        {pub?.itens?.length ? (
          <details className="mt-3">
            <summary className="cursor-pointer text-xs text-muted-foreground">
              Ver os primeiros publicados
            </summary>
            <ul className="mt-2 max-h-56 space-y-1 overflow-y-auto text-xs">
              {pub.itens.map((i) => (
                <li key={i.id} className="flex justify-between gap-2 border-b py-1 last:border-0">
                  <span className="truncate">{i.name}</span>
                  <span className="shrink-0 text-muted-foreground">
                    {i.stock > 0 ? `${i.stock} un` : 'sem estoque'} · {brl(i.price)}
                  </span>
                </li>
              ))}
            </ul>
          </details>
        ) : null}
      </div>

      {/* ---------- fora do app ---------- */}
      <div className="rounded-xl border bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <EyeOff className="h-5 w-5 text-slate-400" />
            <h2 className="font-semibold">Fora do app</h2>
          </div>
          <Pill label={`${nao?.total || 0} disponíveis`} className="bg-slate-100 text-slate-600" />
        </div>
        <p className="mt-1 text-sm text-muted-foreground">
          Estes existem no CRM mas <strong>não aparecem para o cliente</strong>. Selecione e
          publique quando quiser.
        </p>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2 top-2.5 h-4 w-4 text-slate-400" />
            <Input
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              placeholder="Buscar por nome ou SKU"
              className="w-56 pl-8"
            />
          </div>
          <select
            value={catFiltro}
            onChange={(e) => setCatFiltro(e.target.value)}
            className="rounded-md border bg-white px-3 py-2 text-sm"
          >
            <option value="">Todas as categorias</option>
            {Object.keys(nao?.por_categoria || {}).map((c) => (
              <option key={c} value={c}>
                {CATS[c] || c} ({nao?.por_categoria[c]})
              </option>
            ))}
          </select>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={soComEstoque}
              onChange={(e) => setSoComEstoque(e.target.checked)}
              className="h-4 w-4"
            />
            Só com estoque
          </label>
          {catFiltro ? (
            <Button
              variant="outline"
              size="sm"
              onClick={() => publicarCategoria(catFiltro)}
              disabled={ocupado}
            >
              <Upload className="h-4 w-4" />
              Publicar toda a categoria
            </Button>
          ) : null}
          {marcados.length ? (
            <Button size="sm" onClick={() => publicar(marcados)} disabled={ocupado}>
              <Upload className="h-4 w-4" />
              Publicar {marcados.length} selecionado(s)
            </Button>
          ) : null}
        </div>

        <div className="mt-3 max-h-96 overflow-y-auto rounded border">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-slate-50 text-left text-xs uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="w-8 px-2 py-2"></th>
                <th className="px-2 py-2">Produto</th>
                <th className="px-2 py-2">Categoria</th>
                <th className="px-2 py-2 text-right">Estoque</th>
                <th className="px-2 py-2 text-right">Preço</th>
                <th className="px-2 py-2">Foto</th>
              </tr>
            </thead>
            <tbody>
              {visiveis.map((i) => (
                <tr key={i.id} className="border-t">
                  <td className="px-2 py-1.5">
                    <input
                      type="checkbox"
                      checked={!!sel[i.id]}
                      onChange={(e) => setSel((s) => ({ ...s, [i.id]: e.target.checked }))}
                      className="h-4 w-4"
                    />
                  </td>
                  <td className="max-w-[280px] truncate px-2 py-1.5">{i.name}</td>
                  <td className="px-2 py-1.5 text-slate-600">{CATS[i.category] || i.category}</td>
                  <td className="px-2 py-1.5 text-right">
                    {i.stock > 0 ? i.stock : <span className="text-rose-500">0</span>}
                  </td>
                  <td className="px-2 py-1.5 text-right">{brl(i.price)}</td>
                  <td className="px-2 py-1.5">
                    {i.image_url ? (
                      <span className="text-emerald-600">✓</span>
                    ) : (
                      <span className="text-slate-300">—</span>
                    )}
                  </td>
                </tr>
              ))}
              {!visiveis.length ? (
                <tr>
                  <td colSpan={6} className="px-2 py-8 text-center text-muted-foreground">
                    Nenhum produto com esse filtro.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
        {nao && nao.total > visiveis.length ? (
          <p className="mt-2 text-xs text-muted-foreground">
            Mostrando {visiveis.length} de {nao.total}. Use a busca ou o filtro de categoria para
            refinar.
          </p>
        ) : null}
      </div>

      {/* ---------- como o Tiny entra ---------- */}
      <div className="rounded-xl border bg-white p-5 text-xs text-muted-foreground">
        <p className="mb-2 flex items-center gap-2 font-medium text-slate-700">
          <Package className="h-4 w-4" />
          Como funciona a entrada do Tiny
        </p>
        <ul className="list-disc space-y-1 pl-4">
          <li>
            O sync do Tiny traz <strong>todos</strong> os produtos para o CRM — eles ficam em
            Catálogo, não no app.
          </li>
          <li>
            Produto novo chega <strong>fora do app</strong>. Ele só aparece para o cliente quando
            você publicar aqui.
          </li>
          <li>Nada é escrito no Tiny: publicar mexe apenas na vitrine do app.</li>
          <li>Cada publicação registra quem publicou e quando.</li>
        </ul>
      </div>

      {ocupado ? <RefreshCw className="hidden animate-spin" /> : null}
    </div>
  )
}
