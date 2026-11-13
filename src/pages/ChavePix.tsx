import { useEffect, useState } from 'react'
import { AlertTriangle, Check, Copy, KeyRound, QrCode, RefreshCw, ShieldCheck } from 'lucide-react'
import pb from '@/lib/pocketbase/client'
import { useAuth } from '@/lib/auth'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { PageTitle, Pill } from '@/components/ui-kit'
import { getErrorMessage } from '@/lib/pocketbase/errors'

type Pix = {
  configurada: boolean
  chave: string
  tipo: string
  titular: string
  favorecido: string
  banco: string
  desconto_pix_pct: number
  vale_no_app: boolean
  vale_no_whatsapp: boolean
  vale_na_loja: boolean
  atualizado_em: string
  atualizado_por: string
  observacao: string
  pode_editar: boolean
}

const TIPOS: Record<string, string> = {
  aleatoria: 'Aleatória (a mais segura)',
  email: 'E-mail',
  telefone: 'Telefone',
  cpf: 'CPF',
  cnpj: 'CNPJ',
  outro: 'Outro',
}

function fmt(iso: string) {
  if (!iso) return ''
  try {
    return new Date(iso).toLocaleString('pt-BR')
  } catch {
    return iso
  }
}

export default function ChavePix() {
  const { isAdmin } = useAuth()
  const [dados, setDados] = useState<Pix | null>(null)
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState('')
  const [msg, setMsg] = useState('')
  const [aviso, setAviso] = useState('')
  const [copiado, setCopiado] = useState('')
  const [salvando, setSalvando] = useState(false)

  const [chave, setChave] = useState('')
  const [titular, setTitular] = useState('')
  const [favorecido, setFavorecido] = useState('')
  const [banco, setBanco] = useState('')
  const [desconto, setDesconto] = useState('5')
  const [noApp, setNoApp] = useState(true)
  const [noWhats, setNoWhats] = useState(true)
  const [naLoja, setNaLoja] = useState(false)
  const [obs, setObs] = useState('')

  async function carregar() {
    setCarregando(true)
    setErro('')
    try {
      const r = (await pb.send('/backend/v1/pix/chave', { method: 'GET' })) as Pix
      setDados(r)
      setChave(r.chave || '')
      setTitular(r.titular || '')
      setFavorecido(r.favorecido || '')
      setBanco(r.banco || '')
      setDesconto(String(r.desconto_pix_pct ?? 5))
      setNoApp(!!r.vale_no_app)
      setNoWhats(!!r.vale_no_whatsapp)
      setNaLoja(!!r.vale_na_loja)
      setObs(r.observacao || '')
    } catch (e) {
      setErro(getErrorMessage(e))
    } finally {
      setCarregando(false)
    }
  }

  useEffect(() => {
    carregar()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function salvar() {
    setSalvando(true)
    setErro('')
    setMsg('')
    setAviso('')
    try {
      const r = await pb.send('/backend/v1/pix/chave', {
        method: 'POST',
        body: {
          chave: chave.trim(),
          titular,
          favorecido,
          banco,
          desconto_pix_pct: Number(desconto),
          vale_no_app: noApp,
          vale_no_whatsapp: noWhats,
          vale_na_loja: naLoja,
          observacao: obs,
        },
      })
      setMsg('Chave salva. Agora é a oficial do atendimento.')
      if (r?.aviso) setAviso(String(r.aviso))
      await carregar()
    } catch (e) {
      setErro(getErrorMessage(e))
    } finally {
      setSalvando(false)
    }
  }

  function copiar(texto: string, tag: string) {
    navigator.clipboard?.writeText(texto)
    setCopiado(tag)
    setTimeout(() => setCopiado(''), 1800)
  }

  const textoAtendimento = dados?.chave
    ? `Para pagar no Pix:\nChave: ${dados.chave}\nFavorecido: ${dados.favorecido || dados.titular || 'AllPremmy'}\n\nDepois me manda o comprovante que eu já separo seu pedido.`
    : ''

  return (
    <div className="max-w-3xl space-y-5">
      <PageTitle
        title="Chave Pix"
        subtitle="A chave oficial da loja, num lugar só — o atendimento consulta aqui em vez de lembrar"
        action={{ label: 'Atualizar', onClick: carregar }}
      />

      {carregando ? <p className="text-sm text-muted-foreground">Carregando…</p> : null}

      {/* -------- chave atual -------- */}
      <div className="rounded-xl border bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <KeyRound className="h-5 w-5 text-emerald-600" />
            <h2 className="font-semibold">Chave oficial</h2>
          </div>
          <div className="flex items-center gap-2">
            {dados?.tipo ? (
              <Pill
                label={TIPOS[dados.tipo] || dados.tipo}
                className="bg-slate-100 text-slate-600"
              />
            ) : null}
            <Pill
              label={dados?.configurada ? 'Configurada' : 'Não configurada'}
              className={
                dados?.configurada
                  ? 'bg-emerald-100 text-emerald-700'
                  : 'bg-amber-100 text-amber-800'
              }
            />
          </div>
        </div>

        {dados?.configurada ? (
          <>
            <div className="mt-4 flex items-center gap-2 rounded-lg bg-slate-50 p-3">
              <code className="min-w-0 flex-1 break-all text-sm font-medium">{dados.chave}</code>
              <Button variant="outline" size="sm" onClick={() => copiar(dados.chave, 'chave')}>
                {copiado === 'chave' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
              </Button>
            </div>

            <div className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
              {dados.favorecido || dados.titular ? (
                <p>
                  <span className="text-muted-foreground">Favorecido: </span>
                  <strong>{dados.favorecido || dados.titular}</strong>
                </p>
              ) : null}
              {dados.banco ? (
                <p>
                  <span className="text-muted-foreground">Banco: </span>
                  {dados.banco}
                </p>
              ) : null}
              <p>
                <span className="text-muted-foreground">Desconto no Pix: </span>
                <strong>{dados.desconto_pix_pct}%</strong>
              </p>
              <p className="text-xs text-muted-foreground">
                Vale em: {dados.vale_no_app ? 'app' : ''}
                {dados.vale_no_whatsapp ? (dados.vale_no_app ? ' · WhatsApp' : 'WhatsApp') : ''}
                {dados.vale_na_loja ? ' · loja' : ''}
              </p>
            </div>

            {dados.atualizado_em ? (
              <p className="mt-2 text-xs text-muted-foreground">
                Alterada em {fmt(dados.atualizado_em)}
                {dados.atualizado_por ? ` por ${dados.atualizado_por}` : ''}
              </p>
            ) : null}

            {dados.tipo === 'email' ? (
              <p className="mt-3 flex items-start gap-2 rounded bg-amber-50 px-3 py-2 text-xs text-amber-800">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                Chave de e-mail é a mais exposta: qualquer pessoa que já recebeu um e-mail seu tem o
                endereço. Se você criou uma chave aleatória, use ela no lugar desta.
              </p>
            ) : null}

            {/* texto pronto para o atendimento */}
            <div className="mt-4 rounded-lg bg-slate-50 p-3">
              <p className="text-xs font-medium text-slate-600">
                Texto pronto para mandar ao cliente
              </p>
              <pre className="mt-1 whitespace-pre-wrap text-xs text-slate-700">
                {textoAtendimento}
              </pre>
              <Button
                variant="outline"
                size="sm"
                className="mt-2"
                onClick={() => copiar(textoAtendimento, 'msg')}
              >
                {copiado === 'msg' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                Copiar texto
              </Button>
            </div>
          </>
        ) : (
          <p className="mt-3 text-sm text-muted-foreground">
            Nenhuma chave cadastrada ainda. Preencha abaixo.
          </p>
        )}
      </div>

      {/* -------- edição -------- */}
      {isAdmin ? (
        <div className="rounded-xl border bg-white p-5">
          <h2 className="font-semibold">Cadastrar ou trocar</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Use a <strong>chave aleatória</strong> se você criou uma — ela não revela telefone, CPF
            nem e-mail e não aparece em vazamento.
          </p>

          <div className="mt-4 space-y-3">
            <div>
              <label className="text-sm font-medium">Chave Pix</label>
              <Input
                value={chave}
                onChange={(e) => setChave(e.target.value)}
                placeholder="Cole a chave aleatória ou o e-mail"
                className="mt-1 font-mono text-sm"
                autoComplete="off"
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="text-sm font-medium">Favorecido (nome no banco)</label>
                <Input
                  value={favorecido}
                  onChange={(e) => setFavorecido(e.target.value)}
                  placeholder="Ex.: ALLPREMMY COMERCIO VAREJISTA"
                  className="mt-1"
                />
              </div>
              <div>
                <label className="text-sm font-medium">Banco</label>
                <Input
                  value={banco}
                  onChange={(e) => setBanco(e.target.value)}
                  placeholder="Ex.: Mercado Pago, Nubank"
                  className="mt-1"
                />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="text-sm font-medium">Titular da conta</label>
                <Input
                  value={titular}
                  onChange={(e) => setTitular(e.target.value)}
                  placeholder="Empresa ou pessoa"
                  className="mt-1"
                />
              </div>
              <div>
                <label className="text-sm font-medium">Desconto no Pix (%)</label>
                <Input
                  type="number"
                  value={desconto}
                  onChange={(e) => setDesconto(e.target.value)}
                  className="mt-1"
                />
                <p className="mt-1 text-xs text-muted-foreground">
                  Teto seguro: 8,7%. Acima disso você recebe menos que no parcelado.
                </p>
              </div>
            </div>

            <div className="space-y-2">
              <p className="text-sm font-medium">Onde o desconto vale</p>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={noApp}
                  onChange={(e) => setNoApp(e.target.checked)}
                  className="h-4 w-4"
                />
                No app
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={noWhats}
                  onChange={(e) => setNoWhats(e.target.checked)}
                  className="h-4 w-4"
                />
                No WhatsApp
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={naLoja}
                  onChange={(e) => setNaLoja(e.target.checked)}
                  className="h-4 w-4"
                />
                Na loja física
              </label>
            </div>

            <div>
              <label className="text-sm font-medium">Observação (opcional)</label>
              <Input
                value={obs}
                onChange={(e) => setObs(e.target.value)}
                placeholder="Ex.: chave aleatória principal, e-mail mantido como reserva"
                className="mt-1"
              />
            </div>

            <Button onClick={salvar} disabled={salvando || chave.trim().length < 5}>
              {salvando ? (
                <RefreshCw className="h-4 w-4 animate-spin" />
              ) : (
                <QrCode className="h-4 w-4" />
              )}
              {salvando ? 'Salvando…' : 'Salvar chave'}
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
      ) : null}

      <div className="rounded-xl border bg-white p-5 text-xs text-muted-foreground">
        <p className="mb-2 flex items-center gap-2 font-medium text-slate-700">
          <ShieldCheck className="h-4 w-4" />
          Regras que valem sempre
        </p>
        <ul className="list-disc space-y-1 pl-4">
          <li>Nunca peça Pix sem valor definido: cliente que paga valor errado trava o pedido.</li>
          <li>Mande sempre com o nome do favorecido — o cliente confere antes de pagar.</li>
          <li>Comprovante em print não é prova. A verdade é o extrato.</li>
          <li>Chave diferente desta deve ser tratada como suspeita e confirmada com o dono.</li>
        </ul>
      </div>
    </div>
  )
}
