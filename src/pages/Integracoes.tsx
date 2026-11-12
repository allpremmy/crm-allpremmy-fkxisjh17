import { useEffect, useState } from 'react'
import { Check, Copy, DownloadCloud, Link2, MessageCircle, Plug, RefreshCw, X } from 'lucide-react'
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
    hasWebhookSecret: boolean
    webhookUrl: string
    verifyToken: string
    contacts: number
    inboundMessages: number
  }
  tiny: {
    ready: boolean
    mode: string
    connected: boolean
    expiresAt: string
    hasClientId: boolean
    hasClientSecret: boolean
    canConnectV3: boolean
    hasV2Token: boolean
    lastSync: string
    syncedProducts: number
    lastError: string
    callbackUrl: string
  }
}

function Done({ ok }: { ok: boolean }) {
  return ok ? (
    <Check className="h-4 w-4 shrink-0 text-emerald-600" />
  ) : (
    <X className="h-4 w-4 shrink-0 text-slate-300" />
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
      const via = res.mode ? ` via API ${res.mode}` : ''
      setMsg(
        `${res.message || `Tiny${via}: ${res.created} peças novas, ${res.updated} atualizadas`}${
          res.errors?.length ? ` · ${res.errors.length} aviso(s)` : ''
        }`,
      )
      await load()
    } catch (e) {
      setError(getErrorMessage(e))
    } finally {
      setSyncing(false)
    }
  }

  async function connectTiny() {
    setError('')
    setMsg('')
    try {
      const r = await pb.send('/backend/v1/tiny/connect-url', { method: 'GET' })
      if (r?.url) window.open(r.url, '_blank', 'noopener')
      else setError(r?.error || 'Não foi possível gerar o link do Tiny.')
    } catch (e) {
      setError(getErrorMessage(e))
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
          Cliente escreveu → contato e oportunidade entram no CRM na hora, e a conversa aparece na
          tela Conversas.
        </p>

        <div className="mt-4 space-y-2 text-sm">
          <div className="flex items-center gap-2">
            <Done ok={!!wa?.hasToken} /> Token de acesso (WHATSAPP_TOKEN)
          </div>
          <div className="flex items-center gap-2">
            <Done ok={!!wa?.hasPhoneNumberId} /> ID do número (WHATSAPP_PHONE_NUMBER_ID)
          </div>
          <div className="flex items-center gap-2">
            <Done ok={!!wa?.hasVerifyToken} /> Chave de verificação (WHATSAPP_VERIFY_TOKEN)
          </div>
          <div className="flex items-center gap-2">
            <Done ok={!!wa?.hasWebhookSecret} /> Proteção do webhook (anti-spam)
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
              Assine o campo <code className="rounded bg-white px-1">messages</code>.
            </p>
          </div>
        ) : null}

        {wa?.verifyToken ? (
          <div className="mt-2 rounded-lg bg-slate-50 p-3">
            <p className="text-xs font-medium text-slate-600">Verify token (cole na Meta)</p>
            <div className="mt-1 flex items-center gap-2">
              <code className="min-w-0 flex-1 truncate text-xs">{wa.verifyToken}</code>
              <Button
                variant="outline"
                size="sm"
                onClick={() => copy(wa.verifyToken, 'verify')}
                className="shrink-0"
              >
                {copied === 'verify' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
              </Button>
            </div>
          </div>
        ) : null}

        {wa?.ready ? (
          <p className="mt-3 text-xs text-muted-foreground">
            {wa.contacts} contatos chegaram pelo WhatsApp · {wa.inboundMessages} mensagens recebidas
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
          <div className="flex items-center gap-2">
            {tiny?.mode ? (
              <Pill label={`API ${tiny.mode}`} className="bg-slate-100 text-slate-600" />
            ) : null}
            <Pill
              label={tiny?.ready ? 'Ligado' : 'Não conectado'}
              className={
                tiny?.ready ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-800'
              }
            />
          </div>
        </div>

        <p className="mt-2 text-sm text-muted-foreground">
          Traz peças, preço, custo, saldo e disponível. A API v3 usa autorização OAuth (renova
          sozinha); a v2 usa token fixo.
        </p>

        <div className="mt-4 space-y-2 text-sm">
          <div className="flex items-center gap-2">
            <Done ok={!!tiny?.hasClientId} /> Client ID (TINY_CLIENT_ID) — API v3
          </div>
          <div className="flex items-center gap-2">
            <Done ok={!!tiny?.hasClientSecret} /> Client Secret (TINY_CLIENT_SECRET) — API v3
          </div>
          <div className="flex items-center gap-2">
            <Done ok={!!tiny?.connected} /> Autorizado no Tiny
          </div>
          <div className="flex items-center gap-2">
            <Done ok={!!tiny?.hasV2Token} /> Token da API v2 (alternativa)
          </div>
        </div>

        {tiny?.expiresAt ? (
          <p className="mt-3 text-xs text-muted-foreground">
            Autorização válida até {fmtDate(tiny.expiresAt)} (renova sozinha na sincronização).
          </p>
        ) : null}

        {tiny?.lastError ? (
          <p className="mt-3 rounded bg-rose-50 px-3 py-2 text-xs text-rose-700">
            {tiny.lastError}
          </p>
        ) : null}

        <div className="mt-4 flex flex-wrap items-center gap-2">
          {tiny?.canConnectV3 ? (
            <Button variant="outline" onClick={connectTiny}>
              <Link2 className="h-4 w-4" />
              {tiny.connected ? 'Reconectar Tiny' : 'Conectar Tiny'}
            </Button>
          ) : null}
          <Button onClick={syncTiny} disabled={syncing || !tiny?.ready || !isAdmin}>
            {syncing ? (
              <RefreshCw className="h-4 w-4 animate-spin" />
            ) : (
              <DownloadCloud className="h-4 w-4" />
            )}
            {syncing ? 'Sincronizando…' : 'Sincronizar agora'}
          </Button>
        </div>

        {tiny?.lastSync ? (
          <p className="mt-3 text-xs text-muted-foreground">
            Última sincronização: {fmtDate(tiny.lastSync)} · {tiny.syncedProducts} peças vinculadas
          </p>
        ) : (
          <p className="mt-3 text-xs text-muted-foreground">Nunca sincronizado</p>
        )}

        {tiny?.callbackUrl ? (
          <div className="mt-4 rounded-lg bg-slate-50 p-3">
            <p className="text-xs font-medium text-slate-600">
              URL de retorno (cole no aplicativo do Tiny)
            </p>
            <div className="mt-1 flex items-center gap-2">
              <code className="min-w-0 flex-1 truncate text-xs">{tiny.callbackUrl}</code>
              <Button
                variant="outline"
                size="sm"
                onClick={() => copy(tiny.callbackUrl, 'cb')}
                className="shrink-0"
              >
                {copied === 'cb' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
              </Button>
            </div>
          </div>
        ) : null}

        {msg ? <p className="mt-3 text-sm text-emerald-700">{msg}</p> : null}
        {error ? <p className="mt-3 text-sm text-rose-600">{error}</p> : null}
      </div>

      <div className="rounded-xl border bg-white p-5 text-xs text-muted-foreground">
        <p className="mb-2 flex items-center gap-1 font-medium text-slate-700">
          <Plug className="h-4 w-4" /> Como ligar cada uma
        </p>
        <p className="mt-2 font-medium text-slate-600">WhatsApp</p>
        <ol className="mt-1 list-decimal space-y-1 pl-4">
          <li>
            Meta for Developers → seu app → WhatsApp → API Setup: copie o{' '}
            <strong>token permanente</strong> (System User, sem expiração) e o{' '}
            <strong>Phone number ID</strong>.
          </li>
          <li>Configuration → Webhook: cole a URL acima e o verify token; assine "messages".</li>
          <li>Me mande os valores: eu salvo os segredos e a integração passa a valer.</li>
        </ol>
        <p className="mt-3 font-medium text-slate-600">Tiny (API v3 — recomendado)</p>
        <ol className="mt-1 list-decimal space-y-1 pl-4">
          <li>
            Tiny → Aplicativos (API v3): crie o aplicativo, copie <strong>Client ID</strong> e{' '}
            <strong>Client Secret</strong> e cadastre a URL de retorno acima.
          </li>
          <li>Me mande as duas chaves: eu salvo e o botão "Conectar Tiny" aparece.</li>
          <li>Você clica em "Conectar Tiny", autoriza, e depois sincronizo o catálogo.</li>
        </ol>
        <p className="mt-3 font-medium text-slate-600">Tiny (API v2 — se a sua conta for antiga)</p>
        <ol className="mt-1 list-decimal space-y-1 pl-4">
          <li>Tiny → Extensões → API: gere o token e me envie.</li>
        </ol>
      </div>
    </div>
  )
}
