// Mantém contacts.phone_digits sincronizado com o telefone digitado.
// É o que permite achar o mesmo cliente vindo do WhatsApp (wa_id só com dígitos).
//
// CORRIGIDO (14/11/2026): antes o hook copiava os dígitos crus do campo phone.
// Como a agenda do telefone grava "(85) 99255-2578" — sem o código do país —,
// o phone_digits ficava com 11 dígitos e NÃO casava com o WhatsApp nem com o
// app, que usam o número com 55. Pior: qualquer update reescrevia o campo e
// desfazia uma correção manual, porque o hook roda depois do save.
// Agora o hook sempre grava a forma canônica: 55 + DDD + número, com o nono
// dígito no celular.
onRecordCreate((e) => {
  try {
    e.record.set('phone_digits', canonico(e.record.getString('phone')))
  } catch (_) {}
  e.next()
}, 'contacts')

onRecordUpdate((e) => {
  try {
    e.record.set('phone_digits', canonico(e.record.getString('phone')))
  } catch (_) {}
  e.next()
}, 'contacts')

function canonico(v) {
  let d = String(v || '').replace(/\D/g, '')
  if (!d) return ''
  if (d.indexOf('55') === 0 && d.length >= 12) return d
  if (d.length === 10) {
    const p = d.charAt(2)
    // celular antigo (8 dígitos começando em 6-9) recebe o nono dígito
    if (p === '6' || p === '7' || p === '8' || p === '9')
      return '55' + d.slice(0, 2) + '9' + d.slice(2)
    return '55' + d
  }
  if (d.length === 11) return '55' + d
  return d
}
