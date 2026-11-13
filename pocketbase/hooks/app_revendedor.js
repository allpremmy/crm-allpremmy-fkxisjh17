// POST /backend/v1/app/revendedor — admin aprova (ou revoga) o tier de revenda.
// Só admin/CEO grava tier: o usuário nunca consegue se promover sozinho.
// body: { user_id, aprovar (bool) }
routerAdd(
  'POST',
  '/backend/v1/app/revendedor',
  (e) => {
    if (!e.auth) throw new ForbiddenError('Faça login.')
    if (e.auth.getString('role') !== 'admin') {
      throw new ForbiddenError('Somente admin ou CEO aprova revendedor.')
    }
    const body = e.requestInfo().body || {}
    const userId = String(body.user_id || '')
    const aprovar = body.aprovar !== false
    if (!userId) throw new BadRequestError('Informe o user_id.')

    let u = null
    try {
      u = $app.findRecordById('users', userId)
    } catch (err) {
      throw new NotFoundError('Usuário não encontrado.')
    }
    u.set('tier', aprovar ? 'revendedor' : 'varejo')
    u.set('tier_approved', aprovar)
    u.set('tier_approved_at', aprovar ? new DateTime().string() : '')
    $app.save(u)

    return e.json(200, {
      user_id: u.id,
      email: u.getString('email'),
      tier: u.getString('tier'),
      tier_approved: u.getBool('tier_approved'),
    })
  },
  $apis.requireAuth(),
)
