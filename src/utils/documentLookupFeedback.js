const registryFor = (document) => {
  const isRuc = /^\d{11}$/.test(String(document || '').trim())
  return isRuc ? { name: 'SUNAT', document: 'RUC' } : { name: 'RENIEC', document: 'DNI' }
}

export function documentConsultLabel(document) {
  const value = String(document || '').trim()
  if (/^\d{11}$/.test(value)) return 'Consultar SUNAT'
  if (/^\d{8}$/.test(value)) return 'Consultar RENIEC'
  return 'Consultar SUNAT/RENIEC'
}

export function externalLookupSuccessMessage(document, source) {
  const registry = registryFor(document)
  const provider = source === 'decolecta' ? 'Decolecta' : 'API gratis'
  return `Datos encontrados en ${registry.name} (${provider}). Revisa y completa para guardar el cliente.`
}

export function externalLookupFailureMessage(document, lookup) {
  const registry = registryFor(document)
  if (!lookup) return `No se encontró un cliente con ese ${registry.document}.`
  if (lookup.configured === false) {
    return `La consulta automática a ${registry.name} no está configurada en el servidor (faltan las variables de API en Render). Puedes agregar el cliente manualmente.`
  }
  const attempts = Array.isArray(lookup.attempts) ? lookup.attempts : []
  const free = attempts.find((attempt) => attempt.source === 'free')
  const decolecta = attempts.find((attempt) => attempt.source === 'decolecta')
  if (decolecta?.outcome === 'unauthorized') {
    return 'Decolecta rechazó el token configurado (DECOLECTA_API_TOKEN). Revisa la variable en Render o agrega el cliente manualmente.'
  }
  if (free?.outcome === 'unauthorized' && !decolecta) {
    return 'La API gratis rechazó el token configurado (FREE_DOCUMENT_API_TOKEN). Revisa la variable en Render o agrega el cliente manualmente.'
  }
  if (free?.outcome === 'quota' || decolecta?.outcome === 'quota') {
    return 'Se agotó el cupo de consultas de la API. Puedes agregar el cliente manualmente o intentar más tarde.'
  }
  if (attempts.some((attempt) => ['unavailable', 'error'].includes(attempt.outcome))) {
    return `No se pudo conectar con la API de ${registry.name}. Puedes agregar el cliente manualmente o intentar nuevamente.`
  }
  return `No se encontró el documento en ${registry.name}. Puedes agregar el cliente manualmente.`
}
