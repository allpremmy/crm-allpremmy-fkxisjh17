// GET /backend/v1/app/branding — devolve as URLs públicas da marca (logo, ícone).
// O app consulta uma vez e guarda; se ainda não houver arquivo, devolve vazio e
// o app cai no texto, sem quebrar.
routerAdd('GET', '/backend/v1/app/branding', (e) => {
  const base = 'https://' + (e.request.host || '') + '/api/files/site_assets/'

  const out = { logo: '', logo_branco: '', icon: '' }
  const nomes = { logo: 'logo', logo_branco: 'logo-branco', icon: 'icon' }

  for (const key in nomes) {
    try {
      const rec = $app.findFirstRecordByData('site_assets', 'name', nomes[key])
      const arq = rec.getString('file')
      if (arq) out[key] = base + rec.id + '/' + arq
    } catch (_) {
      // sem este arquivo: segue com vazio
    }
  }

  return e.json(200, out)
})
