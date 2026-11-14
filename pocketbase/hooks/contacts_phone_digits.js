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
//
// ATENÇÃO: a lógica fica DENTRO de cada callback. O JSVM do PocketBase executa
// cada callback em uma VM separada e uma função declarada no topo do arquivo
// não existe em tempo de execução (o QA reprova com "hook scoping error").
onRecordCreate((e) => {
  try {
    let d = String(e.record.getString('phone') || '').replace(/\D/g, '')
    if (d) {
      if (d.indexOf('55') !== 0 || d.length < 12) {
        if (d.length === 10) {
          const p = d.charAt(2)
          d =
            '55' +
            (p === '6' || p === '7' || p === '8' || p === '9'
              ? d.slice(0, 2) + '9' + d.slice(2)
              : d)
        } else if (d.length === 11) {
          d = '55' + d
        }
      }
      e.record.set('phone_digits', d)
    }
  } catch (_) {}
  e.next()
}, 'contacts')

onRecordUpdate((e) => {
  try {
    let d = String(e.record.getString('phone') || '').replace(/\D/g, '')
    if (d) {
      if (d.indexOf('55') !== 0 || d.length < 12) {
        if (d.length === 10) {
          const p = d.charAt(2)
          d =
            '55' +
            (p === '6' || p === '7' || p === '8' || p === '9'
              ? d.slice(0, 2) + '9' + d.slice(2)
              : d)
        } else if (d.length === 11) {
          d = '55' + d
        }
      }
      e.record.set('phone_digits', d)
    }
  } catch (_) {}
  e.next()
}, 'contacts')
