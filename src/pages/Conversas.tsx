import { useEffect, useMemo, useRef, useState } from 'react'
import { CheckCheck, MessageCircle, RefreshCw, Send } from 'lucide-react'
import pb from '@/lib/pocketbase/client'
import { useList } from '@/lib/useList'
import { useAuth } from '@/lib/auth'
import { STAGES, digits, fmtDate, labelOf, type Contact, type Deal } from '@/lib/crm'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Empty, PageTitle, Pill } from '@/components/ui-kit'
import { getErrorMessage } from '@/lib/pocketbase/errors'
import { cn } from '@/lib/utils'

type WaMessage = {
  id: string
  contact: string
  deal?: string
  phone?: string
  direction: 'recebida' | 'enviada'
  body?: string
  kind?: string
  status?: string
  error?: string
  created: string
}

type Status = {
  ready: boolean
  hasToken: boolean
  hasPhoneId: boolean
  hasVerify: boolean
  webhookUrl: string
}

function clock(value: string) {
  const d = new Date(value.replace(' ', 'T'))
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
}

export default function Conversas() {
  const { user } = useAuth()
  const { items: contacts, reload: reloadContacts } = useList<Contact>('contacts', {
    sort: '-wa_last_in_at',
  })
  const { items: deals } = useList<Deal>('deals', { sort: '-created' })
  const { items: messages, reload: reloadMessages } = useList<WaMessage>('wa_messages', {
    sort: 'created',
  })
  const [selected, setSelected] = useState('')
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const [status, setStatus] = useState<Status | null>(null)
  const endRef = useRef<HTMLDivElement>(null)

  // só quem já conversou ou tem telefone aparece na lista
  const withPhone = useMemo(
    () =>
      contacts
        .filter((c) => digits(c.phone).length >= 10)
        .sort((a, b) => {
          const at = a.wa_last_in_at || ''
          const bt = b.wa_last_in_at || ''
          return bt.localeCompare(at)
        }),
    [contacts],
  )

  useEffect(() => {
    if (!selected && withPhone.length) setSelected(withPhone[0].id)
  }, [withPhone, selected])

  useEffect(() => {
    pb.send('/backend/v1/whatsapp/status', { method: 'GET' })
      .then((r) => setStatus(r as Status))
      .catch(() => setStatus(null))
  }, [])

  const thread = useMemo(() => messages.filter((m) => m.contact === selected), [messages, selected])

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' })
  }, [thread.length, selected])

  const contact = withPhone.find((c) => c.id === selected)
  const deal = deals.find(
    (d) => d.contact === selected && d.stage !== 'ganho' && d.stage !== 'perdido',
  )

  async function send() {
    const body = text.trim()
    if (!body || !selected) return
    setSending(true)
    setError('')
    try {
      await pb.send('/backend/v1/whatsapp/send', {
        method: 'POST',
        body: { contact: selected, body },
      })
      setText('')
      await reloadMessages()
      await reloadContacts()
    } catch (e) {
      setError(getErrorMessage(e))
    } finally {
      setSending(false)
    }
  }

  return (
    <div className="space-y-4">
      <PageTitle
        title="Conversas"
        subtitle={`${withPhone.length} contatos no WhatsApp · mensagem recebida entra aqui e no funil`}
        action={{
          label: 'Atualizar',
          onClick: () => {
            reloadMessages()
            reloadContacts()
          },
        }}
      />

      {status && !status.ready ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <p className="font-medium">WhatsApp ainda não está ligado</p>
          <p className="mt-1 text-amber-800">
            Falta configurar{' '}
            {[
              !status.hasToken ? 'WHATSAPP_TOKEN' : null,
              !status.hasPhoneId ? 'WHATSAPP_PHONE_NUMBER_ID' : null,
              !status.hasVerify ? 'WHATSAPP_VERIFY_TOKEN' : null,
            ]
              .filter(Boolean)
              .join(', ')}
            . As mensagens recebidas já são registradas assim que o webhook for validado.
          </p>
        </div>
      ) : null}

      {withPhone.length === 0 ? (
        <Empty>
          Nenhuma conversa ainda. Quando um cliente escrever no WhatsApp, o contato e a oportunidade
          aparecem aqui automaticamente.
        </Empty>
      ) : (
        <div className="grid gap-3 lg:grid-cols-[300px_1fr]">
          <div className="max-h-[70vh] overflow-y-auto rounded-xl border bg-white">
            {withPhone.map((c) => {
              const last = messages.filter((m) => m.contact === c.id).slice(-1)[0]
              return (
                <button
                  key={c.id}
                  onClick={() => setSelected(c.id)}
                  className={cn(
                    'flex w-full items-start gap-2 border-b px-3 py-3 text-left last:border-0 hover:bg-slate-50',
                    selected === c.id ? 'bg-slate-100' : '',
                  )}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1">
                      <p className="truncate text-sm font-medium">{c.name}</p>
                      {c.wa_unread ? (
                        <span className="rounded-full bg-emerald-600 px-1.5 text-[10px] font-semibold text-white">
                          {c.wa_unread}
                        </span>
                      ) : null}
                    </div>
                    <p className="truncate text-xs text-muted-foreground">
                      {last
                        ? `${last.direction === 'enviada' ? 'Você: ' : ''}${last.body}`
                        : c.phone}
                    </p>
                  </div>
                  <span className="shrink-0 text-[10px] text-slate-400">
                    {last ? clock(last.created) : ''}
                  </span>
                </button>
              )
            })}
          </div>

          <div className="flex min-h-[60vh] flex-col rounded-xl border bg-white">
            <div className="flex items-center justify-between gap-2 border-b px-4 py-3">
              <div className="min-w-0">
                <p className="truncate font-medium">{contact?.name || 'Conversa'}</p>
                <p className="text-xs text-muted-foreground">
                  {contact?.phone}
                  {contact?.source ? ` · via ${contact.source}` : ''}
                </p>
              </div>
              {deal ? (
                <Pill label={labelOf(STAGES, deal.stage)} className="bg-slate-900 text-white" />
              ) : (
                <Pill label="Sem oportunidade" className="bg-slate-100 text-slate-600" />
              )}
            </div>

            <div className="flex-1 space-y-2 overflow-y-auto bg-slate-50 px-4 py-4">
              {thread.length === 0 ? (
                <p className="text-center text-sm text-muted-foreground">
                  Sem mensagens registradas com este contato.
                </p>
              ) : (
                thread.map((m) => (
                  <div
                    key={m.id}
                    className={cn(
                      'max-w-[80%] rounded-lg px-3 py-2 text-sm',
                      m.direction === 'enviada'
                        ? 'ml-auto bg-emerald-600 text-white'
                        : 'bg-white shadow-sm',
                    )}
                  >
                    <p className="whitespace-pre-wrap break-words">{m.body}</p>
                    <div
                      className={cn(
                        'mt-1 flex items-center gap-1 text-[10px]',
                        m.direction === 'enviada' ? 'text-emerald-100' : 'text-slate-400',
                      )}
                    >
                      {clock(m.created)}
                      {m.direction === 'enviada' ? (
                        <CheckCheck
                          className={cn(
                            'h-3 w-3',
                            m.status === 'lida' ? 'text-white' : 'opacity-70',
                          )}
                        />
                      ) : null}
                      {m.status === 'erro' ? <span>· erro</span> : null}
                    </div>
                    {m.error ? <p className="mt-1 text-[10px] text-rose-200">{m.error}</p> : null}
                  </div>
                ))
              )}
              <div ref={endRef} />
            </div>

            {error ? (
              <p className="border-t bg-rose-50 px-4 py-2 text-xs text-rose-700">{error}</p>
            ) : null}

            <div className="flex items-end gap-2 border-t p-3">
              <Input
                value={text}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault()
                    send()
                  }
                }}
                placeholder="Escreva a resposta…"
                disabled={!contact}
              />
              <Button onClick={send} disabled={sending || !text.trim() || !contact}>
                {sending ? (
                  <RefreshCw className="h-4 w-4 animate-spin" />
                ) : (
                  <Send className="h-4 w-4" />
                )}
              </Button>
            </div>
            {status && status.ready ? (
              <p className="border-t px-4 py-2 text-[10px] text-slate-400">
                Enviando por {contact?.phone} · janela de 24 h da Meta: fora dela use um template.
              </p>
            ) : null}
          </div>
        </div>
      )}

      {status && !status.ready ? (
        <div className="rounded-xl border bg-white p-4 text-xs text-muted-foreground">
          <p className="mb-2 flex items-center gap-1 font-medium text-slate-700">
            <MessageCircle className="h-4 w-4" /> Como ligar (painel da Meta → WhatsApp → API)
          </p>
          <ol className="list-decimal space-y-1 pl-4">
            <li>
              Webhook: <code className="rounded bg-slate-100 px-1">{status.webhookUrl}</code> —
              assine o campo <code className="rounded bg-slate-100 px-1">messages</code>.
            </li>
            <li>Verify token: o mesmo texto salvo em WHATSAPP_VERIFY_TOKEN.</li>
            <li>Copie o token permanente e o Phone number ID para os segredos no Skip.</li>
          </ol>
        </div>
      ) : null}
    </div>
  )
}
