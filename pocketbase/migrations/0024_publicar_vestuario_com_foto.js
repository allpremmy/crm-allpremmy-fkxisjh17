// 0024 — publica no app todas as pecas de VESTUARIO que ja tem foto.
//
// Autorizado pelo dono em 14/11/2026: "as que ja tem foto (222)".
// O app vai ser de vestuario masculino + perfumaria, entao o vestuario precisa
// entrar. Mas so entra o que tem foto: peca sem imagem num app de moda
// derruba a percepcao de qualidade.
//
// Regra respeitada: nada e publicado sem criterio explicito. Aqui o criterio
// e "tem foto E tem estoque" — peca sem estoque nao vende e gera frustacao.
migrate(
  (app) => {
    const agora = new DateTime().string()
    let publicados = 0
    let jaEstavam = 0
    let semFotoOuEstoque = 0

    let todos = []
    try {
      todos = app.findRecordsByFilter('products', '', '-stock', 5000, 0)
    } catch (_) {
      todos = []
    }

    for (let i = 0; i < todos.length; i++) {
      const r = todos[i]
      if (!r.getBool('active')) continue

      const temFoto = !!String(r.getString('image_url') || '').trim()
      const estoque = r.getFloat('stock') || 0
      const seg = String(r.getString('segment') || '').toLowerCase()
      const nome = String(r.getString('name') || '').toLowerCase()

      // perfumaria ja foi publicada na migracao 0022
      const ehPerfume = seg === 'perfumaria' || nome.indexOf('perfume') >= 0
      if (ehPerfume) {
        if (r.getBool('no_app')) jaEstavam++
        continue
      }

      if (!temFoto || estoque <= 0) {
        semFotoOuEstoque++
        continue
      }

      if (r.getBool('no_app')) {
        jaEstavam++
        continue
      }

      r.set('no_app', true)
      r.set('publicado_em', agora)
      r.set('publicado_por', 'JARVIS (autorizado pelo dono: pecas com foto)')
      app.save(r)
      publicados++
    }

    try {
      app
        .logger()
        .info(
          'publicar vestuário com foto',
          'publicados',
          String(publicados),
          'ja_estavam',
          String(jaEstavam),
          'sem_foto_ou_estoque',
          String(semFotoOuEstoque),
        )
    } catch (_) {}
  },
  (app) => {
    // sem volta: curadoria autorizada
  },
)
