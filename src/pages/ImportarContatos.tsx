import { useMemo, useRef, useState } from 'react'
import { FileSpreadsheet, Upload, UserPlus } from 'lucide-react'
import pb from '@/lib/pocketbase/client'
import { useList } from '@/lib/useList'
import type { Contact } from '@/lib/crm'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Empty, Field, PageTitle, Pill, Row } from '@/components/ui-kit'
import { getErrorMessage } from '@/lib/pocketbase/errors'

type Parsed = { name: string; phone: string; labels?: string; city?: string; notes?: string }

const HEADER_HINTS = {
  name: ['nome', 'name', 'contato', 'cliente', 'display', 'first', 'primeiro'],
  phone: ['telefone', 'phone', 'celular', 'whatsapp', 'numero', 'número', 'mobile', 'msisdn'],
  labels: ['etiqueta', 'label', 'tag', 'grupo'],
  city: ['cidade', 'city', 'localidade'],
}

function splitLine(line: string): string[] {
  // aceita CSV com ; ou , e respeita aspas
  const out: string[] = []
  let cur = ''
  let quoted = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (ch === '"') {
      if (quoted && line[i + 1] === '"') {
        cur += '"'
        i++
      } else quoted = !quoted
    } else if (!quoted && (ch === ';' || ch === ',' || ch === '\t')) {
      out.push(cur.trim())
      cur = ''
    } else cur += ch
  }
  out.push(cur.trim())
  return out
}

function normalize(text: string): Parsed[] {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
  if (!lines.length) return []

  let map: { name: number; phone: number; labels: number; city: number } | null = null
  const first = splitLine(lines[0]).map((c) => c.toLowerCase())
  const findCol = (hints: string[]) => first.findIndex((c) => hints.some((h) => c.includes(h)))

  const headerName = findCol(HEADER_HINTS.name)
  const headerPhone = findCol(HEADER_HINTS.phone)
  if (headerPhone >= 0) {
    map = {
      name: headerName,
      phone: headerPhone,
      labels: findCol(HEADER_HINTS.labels),
      city: findCol(HEADER_HINTS.city),
    }
  }

  const rows = map ? lines.slice(1) : lines
  const out: Parsed[] = []
  for (const line of rows) {
    const cells = splitLine(line)
    let name = ''
    let phone = ''
    let labels = ''
    let city = ''
    if (map) {
      name = map.name >= 0 ? cells[map.name] || '' : ''
      phone = cells[map.phone] || ''
      labels = map.labels >= 0 ? cells[map.labels] || '' : ''
      city = map.city >= 0 ? cells[map.city] || '' : ''
    } else {
      // sem cabeçalho: procura o primeiro campo que parece telefone
      const phoneIdx = cells.findIndex((c) => c.replace(/\D/g, '').length >= 10)
      if (phoneIdx >= 0) {
        phone = cells[phoneIdx]
        name = cells
          .filter((_, i) => i !== phoneIdx)
          .join(' ')
          .trim()
      } else {
        name = cells.join(' ').trim()
      }
    }
    // linhas estilo WhatsApp exportado: "+55 11 90000-0000: Nome" ou "Nome: +55..."
    if (!phone && name.indexOf(':') > 0) {
      const [a, b] = name.split(':')
      if (a.replace(/\D/g, '').length >= 10) {
        phone = a
        name = b.trim()
      } else if (b.replace(/\D/g, '').length >= 10) {
        phone = b
        name = a.trim()
      }
    }
    if (!name && !phone) continue
    out.push({
      name: name.replace(/\s+/g, ' ').slice(0, 120),
      phone,
      labels: labels || undefined,
      city: city || undefined,
    })
  }
  return out
}

export default function ImportarContatos() {
  const { reload } = useList<Contact>('contacts', { skip: true })
  const [raw, setRaw] = useState('')
  const [rows, setRows] = useState<Parsed[]>([])
  const [importing, setImporting] = useState(false)
  const [result, setResult] = useState<string>('')
  const [error, setError] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)

  const preview = useMemo(() => rows.slice(0, 8), [rows])

  function parse(next: string) {
    setRaw(next)
    setResult('')
    setError('')
    setRows(normalize(next))
  }

  async function onFile(file: File) {
    const text = await file.text()
    parse(text)
  }

  async function runImport() {
    if (!rows.length) return
    setImporting(true)
    setError('')
    setResult('')
    let created = 0
    let updated = 0
    let skipped = 0
    const invalid: string[] = []
    try {
      for (let i = 0; i < rows.length; i += 500) {
        const chunk = rows.slice(i, i + 500)
        const res = await pb.send('/backend/v1/contacts/import', {
          method: 'POST',
          body: { rows: chunk },
        })
        created += res.created || 0
        updated += res.updated || 0
        skipped += res.skipped || 0
        if (res.invalid) invalid.push(...res.invalid)
      }
      setResult(
        `${created} novos · ${updated} completados · ${skipped} já estavam iguais${
          invalid.length ? ` · ${invalid.length} ignorado(s)` : ''
        }`,
      )
      await reload()
      setRows([])
      setRaw('')
      if (fileRef.current) fileRef.current.value = ''
    } catch (e) {
      setError(getErrorMessage(e))
    } finally {
      setImporting(false)
    }
  }

  return (
    <div className="space-y-5">
      <PageTitle
        title="Importar contatos"
        subtitle="Cole a lista do WhatsApp ou envie a planilha — telefones duplicados não são criados de novo"
      />

      <div className="rounded-xl border bg-white p-5">
        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileRef}
            type="file"
            accept=".csv,.txt,.tsv"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) onFile(f)
            }}
          />
          <Button variant="outline" size="sm" onClick={() => fileRef.current?.click()}>
            <FileSpreadsheet className="h-4 w-4" /> Enviar planilha (CSV)
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              parse(
                'exemplo:\nNome;Telefone;Etiqueta\nJoão Silva;+55 11 91234-5678;cliente loja\nMaria Souza;(11) 98888-7777;atacado',
              )
            }
          >
            Ver modelo
          </Button>
          {rows.length ? (
            <Button size="sm" onClick={runImport} disabled={importing} className="ml-auto">
              <Upload className="h-4 w-4" />
              {importing ? 'Importando…' : `Importar ${rows.length} contatos`}
            </Button>
          ) : null}
        </div>

        <div className="mt-4 grid gap-4">
          <Field
            label="Ou cole a lista aqui"
            hint="Aceita uma linha por contato (Nome;Telefone) e também o formato exportado do WhatsApp (+55 11 90000-0000: Nome)."
          >
            <textarea
              value={raw}
              onChange={(e) => parse(e.target.value)}
              rows={8}
              placeholder={'João Silva;+55 11 91234-5678\nMaria Souza;+55 11 98888-7777'}
              className="w-full rounded-md border border-input bg-background px-3 py-2 font-mono text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
          </Field>
        </div>

        {error ? <p className="mt-2 text-sm text-rose-600">{error}</p> : null}
        {result ? (
          <p className="mt-2 rounded bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{result}</p>
        ) : null}
      </div>

      {rows.length ? (
        <div className="overflow-hidden rounded-xl border bg-white">
          <div className="flex items-center justify-between border-b px-4 py-3">
            <h2 className="text-sm font-semibold">Prévia ({rows.length})</h2>
            <span className="text-xs text-muted-foreground">mostrando os 8 primeiros</span>
          </div>
          {preview.map((r, i) => (
            <Row key={i}>
              <UserPlus className="h-4 w-4 text-slate-400" />
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{r.name || 'Sem nome'}</p>
                <p className="text-xs text-muted-foreground">
                  {r.phone || 'sem telefone válido'}
                  {r.city ? ` · ${r.city}` : ''}
                </p>
              </div>
              {r.labels ? <Pill label={r.labels} className="bg-slate-100 text-slate-600" /> : null}
            </Row>
          ))}
        </div>
      ) : (
        <Empty>
          Nada para importar ainda. No WhatsApp, abra Contatos → Exportar (ou copie a lista) e cole
          acima; a planilha em CSV também funciona.
        </Empty>
      )}
    </div>
  )
}
