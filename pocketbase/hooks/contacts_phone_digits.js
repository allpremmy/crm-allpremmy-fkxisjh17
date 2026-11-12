// Mantém contacts.phone_digits sincronizado com o telefone digitado.
// É o que permite achar o mesmo cliente vindo do WhatsApp (wa_id só com dígitos).
onRecordCreate((e) => {
  try {
    const digits = String(e.record.getString('phone') || '').replace(/\D/g, '')
    e.record.set('phone_digits', digits)
  } catch (_) {}
  e.next()
}, 'contacts')

onRecordUpdate((e) => {
  try {
    const digits = String(e.record.getString('phone') || '').replace(/\D/g, '')
    e.record.set('phone_digits', digits)
  } catch (_) {}
  e.next()
}, 'contacts')
