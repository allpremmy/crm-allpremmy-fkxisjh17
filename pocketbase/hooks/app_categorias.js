// GET /backend/v1/app/categorias — categorias com produto ativo.
routerAdd('GET', '/backend/v1/app/categorias', (e) => {
  return e.json(200, { items: [{ id: 'probe', label: 'Probe', count: 1 }] })
})
