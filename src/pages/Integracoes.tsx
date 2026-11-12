import { useEffect, useState } from 'react'
import { Check, Copy, DownloadCloud, MessageCircle, RefreshCw, X } from 'lucide-react'
import pb from '@/lib/pocketbase/client'
import { useAuth } from '@/lib/auth'
import { Button } from '@/components/ui/button'
import { PageTitle, Pill } from '@/components/ui-kit'
import { getErrorMessage } from '@/lib/pocketbase/errors'
import { fmtDate } from '@/lib/crm'

type Status = {
  whatsapp: {
    ready: boolean
    hasToken: boolean
    hasPhoneNumberId: boolean
    hasVerifyToken: boolean
    webhookUrl: string
    contacts: number
    inboundMessages: number
  }
  tiny: {
    ready: boolean
    hasToken: boolean
    lastSync: string
    syncedProducts: number
  }
}

function Dot({ ok }: { ok: boolean }) {
  return ok ? (
    <Check className="h-4 w-4 text-emerald-600" />
  ) : (
    <X className="h-4 w-4 text-slate-300" />
  )
}

export default function Integracoes() {
  const { isAdmin } = useAuth()
  const [status, setStatus] = useState<Status | null>(null)
  const [loading, setLoading] = useState(true)
  const [syncing, setSyncing] = useState(false)
  const [msg, setMsg] = useState('')
  const [error, setError] = useState('')
  const [copied, setCopied] = useState('')

  async function load() {
    setLoading(true)
    try {
      const r = await pb.send('/backend/v1/integracoes/status', { method: 'GET' })
      setStatus(r as Status)
    } catch (e) {
      setError(getErrorMessage(e))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
  }, [])

  async function syncTiny() {
    setSyncing(true)
    setMsg('')
    setError('')
    try {
      const res = await pb.send('/backend/v1/tiny/sync', { method: 'POST', body: { days: 365 } })
      setMsg(
        `Tiny: ${res.created} peças novas, ${res.updated} atualizadas${res.errors?.length ? ` · ${res.errors.length} aviso(s)` : ''}`,
      )
      await load()
    } catch (e) {
      setError(getErrorMessage(e))
    } finally {
      setSyncing(false)
    }
  }

  function copy(text: string, key: string) {
    navigator.clipboard?.writeText(text)
    setCopied(key)
    setTimeout(() => setCopied(''), 1800)
  }

  const wa = status?.whatsapp
  const tiny = status?.tiny

  return (
    <div className="max-w-3xl space-y-5">
      <PageTitle
        title="Integrações"
        subtitle="WhatsApp e Tiny (ERP) — o que está ligado e o que falta"
        action={{ label: 'Atualizar', onClick: load }}
      />

      {loading ? <p className="text-sm text-muted-foreground">Carregando…</p> : null}

      {/* ---------- WhatsApp ---------- */}
      <div className="rounded-xl border bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <MessageCircle className="h-5 w-5 text-emerald-600" />
            <h2 className="font-semibold">WhatsApp (Cloud API)</h2>
          </div>
          <Pill
            label={wa?.ready ? 'Ligado' : 'Falta configurar'}
            className={
              wa?.ready ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-800'
            }
          />
        </div>

        <p className="mt-2 text-sm text-muted-foreground">
          Quando um cliente manda mensagem, o contato e a oportunidade entram no CRM na hora e a
          conversa aparece na tela Conversas.
        </p>

        <div className="mt-4 space-y-2 text-sm">
          <div className="flex items-center gap-2">
            <Dot ok={!!wa?.hasToken} /> Token de acesso (WHATSAPP_TOKEN)
          </div>
          <div className="flex items-center gap-2">
            <Dot ok={!!wa?.hasPhoneNumberId} /> ID do número (WHATSAPP_PHONE_NUMBER_ID)
          </div>
          <div className="flex items-center gap-2">
            <Dot ok={!!wa?.hasVerifyToken} /> Chave de verificação (WHATSAPP_VERIFY_TOKEN)
          </div>
        </div>

        {wa?.webhookUrl ? (
          <div className="mt-4 rounded-lg bg-slate-50 p-3">
            <p className="text-xs font-medium text-slate-600">URL do webhook (cole na Meta)</p>
            <div className="mt-1 flex items-center gap-2">
              <code className="min-w-0 flex-1 truncate text-xs">{wa.webhookUrl}</code>
              <Button
                variant="outline"
                size="sm"
                onClick={() => copy(wa.webhookUrl, 'hook')}
                className="shrink-0"
              >
                {copied === 'hook' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
              </Button>
            </div>
            <p className="mt-2 text-xs text-muted-foreground">
              Assine o campo <code className="rounded bg-white px-1">messages</code>. O mesmo texto
              de WHATSAPP_VERIFY_TOKEN vai no campo “Verify token”.
            </p>
          </div>
        ) : null}

        {wa?.ready ? (
          <p className="mt-3 text-xs text-muted-foreground">
            {wa.contacts} contatos já chegaram pelo WhatsApp · {wa.inboundMessages} mensagens
            recebidas
          </p>
        ) : null}
      </div>

      {/* ---------- Tiny ---------- */}
      <div className="rounded-xl border bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <DownloadCloud className="h-5 w-5 text-sky-600" />
            <h2 className="font-semibold">Tiny (ERP) — catálogo</h2>
          </div>
          <Pill
            label={tiny?.ready ? 'Ligado' : 'Falta o token'}
            className={
              tiny?.ready ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-800'
            }
          />
        </div>

        <p className="mt-2 text-sm text-muted-foreground">
          Sincroniza peças, preço, custo, saldo de estoque e tamanho. O que muda no Tiny vem para o
          catálogo do CRM.
        </p>

        <div className="mt-4 space-y-2 text-sm">
          <div className="flex items-center gap-2">
            <Dot ok={!!tiny?.hasToken} /> Token da API do Tiny (TINY_API_TOKEN)
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <Button onClick={syncTiny} disabled={syncing || !tiny?.ready || !isAdmin}>
            {syncing ? (
              <RefreshCw className="h-4 w-4 animate-spin" />
            ) : (
              <DownloadCloud className="h-4 w-4" />
            )}
            {syncing ? 'Sincronizando…' : 'Sincronizar agora'}
          </Button>
          {tiny?.lastSync ? (
            <span className="text-xs text-muted-foreground">
              Última sincronização: {fmtDate(tiny.lastSync)} · {tiny.syncedProducts} peças
              vinculadas
            </span>
          ) : (
            <span className="text-xs text-muted-foreground">Nunca sincronizado</span>
          )}
        </div>

        {msg ? <p className="mt-3 text-sm text-emerald-700">{msg}</p> : null}
        {error ? <p className="mt-3 text-sm text-rose-600">{error}</p> : null}
      </div>

      <div className="rounded-xl border bg-white p-5 text-xs text-muted-foreground">
        <p className="mb-2 font-medium text-slate-700">Como ligar cada uma</p>
        <p className="mt-2 font-medium text-slate-600">WhatsApp</p>
        <ol className="mt-1 list-decimal space-y-1 pl-4">
          <li>
            Meta for Developers → seu app → WhatsApp → API Setup. Copie o{' '}
            <strong>token permanente</strong> e o <strong>Phone number ID</strong>.
          </li>
          <li>
            Em Configuration → Webhook, cole a URL acima e o verify token; assine{' '}
            <code className="rounded bg-slate-100 px-1">messages</code>.
          </li>
          <li>Salve os três segredos no Skip (eu faço assim que você me enviar).</li>
        </ol>
        <p className="mt-3 font-medium text-slate-600">Tiny</p>
        <ol className="mt-1 list-decimal space-y-1 pl-4">
          <li>
            Tiny → Extensões → API (ou Aplicativos API v3) e gere o token com permissão de leitura
            de produtos e estoque.
          </li>
          <li>Me envie o token: eu salvo como TINY_API_TOKEN e sincronizo o catálogo.</li>
        </ol>
      </div>
    </div>
  )
}
