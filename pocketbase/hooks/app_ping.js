// GET /backend/v1/app/ping — sonda de saúde da API do app.
routerAdd('GET', '/backend/v1/app/ping', (e) => {
  return e.json(200, { ok: true, at: new DateTime().string() })
})
