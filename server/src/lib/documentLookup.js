// Consulta referencial de DNI (RENIEC) y RUC (SUNAT).
// Primero usa la API gratuita configurada y, si no encuentra o falla, Decolecta.
// Las credenciales se leen solo en el servidor desde variables de entorno.

const DEFAULT_TIMEOUT_MS = 5000
const HIT_TTL_MS = 5 * 60 * 1000
const MISS_TTL_MS = 60 * 1000
const CACHE_MAX_ENTRIES = 500

const clean = (value) => String(value ?? '').trim()
const upper = (value) => clean(value).toUpperCase()
const joinName = (...parts) => parts.map(clean).filter(Boolean).join(' ').replace(/\s+/g, ' ').trim()
const formattedName = (value) => clean(value).replace(/\s*,\s*/g, ' ').replace(/\s+/g, ' ').trim()

function truncate(value, max) {
  const text = clean(value)
  return text ? text.slice(0, max) : null
}

function buildRucAddress(info) {
  const parts = []
  for (const raw of [info.direccion, info.distrito, info.provincia, info.departamento]) {
    const part = clean(raw)
    if (!part) continue
    if (parts.some((existing) => existing.toUpperCase().includes(part.toUpperCase()))) continue
    parts.push(part)
  }
  return truncate(parts.join(', '), 240)
}

export function documentKind(value) {
  const document = clean(value)
  if (/^\d{8}$/.test(document)) return 'DNI'
  if (/^\d{11}$/.test(document)) return 'RUC'
  return null
}

async function requestJson(fetchImpl, url, init, timeoutMs) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await fetchImpl(url, { ...init, signal: controller.signal })
    const data = await response.json().catch(() => null)
    return { ok: response.ok, status: response.status, data }
  } catch {
    return { ok: false, status: 0, data: null }
  } finally {
    clearTimeout(timer)
  }
}

async function queryApiPeru(document, kind, { fetchImpl, baseUrl, token, timeoutMs }) {
  const endpoint = `${baseUrl}/${kind === 'DNI' ? 'dni' : 'ruc'}`
  // La API de ApiPeruDev valida correctamente el documento cuando se envía
  // como formulario (application/x-www-form-urlencoded), aunque su ejemplo
  // de documentación muestre JSON.
  const form = new URLSearchParams({ [kind === 'DNI' ? 'dni' : 'ruc']: document })
  const response = await requestJson(fetchImpl, endpoint, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/x-www-form-urlencoded',
      Authorization: `Bearer ${token}`,
    },
    body: form.toString(),
  }, timeoutMs)
  if (!response.ok || !response.data || response.data.success === false) {
    return { result: null, outcome: outcomeFor(response) }
  }
  const info = response.data.data || {}
  if (kind === 'DNI') {
    const name = formattedName(info.nombre_completo) || joinName(info.apellido_paterno, info.apellido_materno, info.nombres)
    if (!name) return { result: null, outcome: 'error' }
    return { result: { document, name, address: null }, outcome: 'found' }
  }
  const name = clean(info.nombre_o_razon_social) || clean(info.razon_social)
  if (!name) return { result: null, outcome: 'error' }
  return { result: { document, name, address: buildRucAddress(info) }, outcome: 'found' }
}

async function queryApisNet(document, kind, { fetchImpl, baseUrl, token, timeoutMs }) {
  const path = kind === 'DNI' ? '/v2/reniec/dni' : '/v2/sunat/ruc'
  const response = await requestJson(fetchImpl, `${baseUrl}${path}?numero=${encodeURIComponent(document)}`, {
    headers: { Accept: 'application/json', Authorization: `Bearer ${token}` },
  }, timeoutMs)
  if (!response.ok || !response.data) return { result: null, outcome: outcomeFor(response) }
  const info = response.data.data || response.data
  if (kind === 'DNI') {
    const name = formattedName(info.nombre) || joinName(info.apellidoPaterno, info.apellidoMaterno, info.nombres)
    if (!name) return { result: null, outcome: 'error' }
    return { result: { document, name, address: null }, outcome: 'found' }
  }
  const name = clean(info.razonSocial) || clean(info.nombre_o_razon_social) || clean(info.razon_social)
  if (!name) return { result: null, outcome: 'error' }
  return { result: { document, name, address: buildRucAddress(info) }, outcome: 'found' }
}

async function queryDecolecta(document, kind, { fetchImpl, baseUrl, token, timeoutMs }) {
  const path = kind === 'DNI' ? '/v1/reniec/dni' : '/v1/sunat/ruc'
  const response = await requestJson(fetchImpl, `${baseUrl}${path}?numero=${encodeURIComponent(document)}`, {
    headers: { Accept: 'application/json', Authorization: `Bearer ${token}` },
  }, timeoutMs)
  if (!response.ok || !response.data) return { result: null, outcome: outcomeFor(response) }
  if (kind === 'DNI') {
    const name = formattedName(response.data.full_name) || joinName(response.data.first_last_name, response.data.second_last_name, response.data.first_name)
    if (!name) return { result: null, outcome: 'error' }
    return { result: { document, name, address: null }, outcome: 'found' }
  }
  const name = clean(response.data.razon_social)
  if (!name) return { result: null, outcome: 'error' }
  return { result: { document, name, address: buildRucAddress(response.data) }, outcome: 'found' }
}

const FREE_PROVIDERS = {
  apiperu: { baseUrl: 'https://api.apiperu.dev', query: queryApiPeru },
  apisnet: { baseUrl: 'https://api.apis.net.pe', query: queryApisNet },
}

function outcomeFor(response) {
  if (!response || response.status === 0) return 'unavailable'
  if (response.status === 404) return 'not_found'
  if (response.status === 401 || response.status === 403) return 'unauthorized'
  if (response.status === 402 || response.status === 429) return 'quota'
  if (response.status >= 500) return 'unavailable'
  return 'error'
}

function firstValue(...values) {
  return values.map(clean).find(Boolean) || ''
}

function lookupConfig(env) {
  const timeoutSetting = Number(env.DOCUMENT_LOOKUP_TIMEOUT_MS)
  const timeoutMs = Number.isFinite(timeoutSetting) && timeoutSetting >= 1000
    ? Math.min(timeoutSetting, 15000)
    : DEFAULT_TIMEOUT_MS
  const provider = clean(env.FREE_DOCUMENT_API_PROVIDER || 'apiperu').toLowerCase()
  const providerDefaults = FREE_PROVIDERS[provider]
  return {
    timeoutMs,
    free: {
      provider,
      supported: Boolean(providerDefaults),
      baseUrl: (clean(env.FREE_DOCUMENT_API_URL) || providerDefaults?.baseUrl || '').replace(/\/+$/, ''),
      token: firstValue(env.FREE_DOCUMENT_API_TOKEN, env.APIPERU_TOKEN, env.APIPERU_API_TOKEN, env.APISNET_TOKEN),
    },
    decolecta: {
      baseUrl: (clean(env.DECOLECTA_BASE_URL) || 'https://api.decolecta.com').replace(/\/+$/, ''),
      token: firstValue(env.DECOLECTA_API_TOKEN, env.DECOLECTA_TOKEN, env.DECOLECTA_API_KEY),
    },
  }
}

const cache = new Map()

export function clearDocumentLookupCache() {
  cache.clear()
}

export async function lookupDocumentDetailed(value, options = {}) {
  const {
    env = process.env,
    fetchImpl = globalThis.fetch,
    useCache = true,
    now = () => Date.now(),
  } = options
  const document = upper(value)
  const kind = documentKind(document)
  const config = lookupConfig(env)
  const freeConfigured = Boolean(config.free.token && config.free.supported && config.free.baseUrl)
  const decolectaConfigured = Boolean(config.decolecta.token && config.decolecta.baseUrl)
  const baseReport = {
    result: null,
    kind,
    document,
    configured: { free: freeConfigured, decolecta: decolectaConfigured },
    attempts: [],
  }
  if (!kind || typeof fetchImpl !== 'function') return baseReport

  if (useCache) {
    const cached = cache.get(document)
    if (cached && cached.expiresAt > now()) {
      return {
        ...cached.report,
        result: cached.report.result ? { ...cached.report.result } : null,
        configured: { ...cached.report.configured },
        attempts: cached.report.attempts.map((attempt) => ({ ...attempt })),
      }
    }
    if (cached) cache.delete(document)
  }

  let result = null
  const attempts = []

  if (freeConfigured) {
    const free = await FREE_PROVIDERS[config.free.provider].query(document, kind, {
      fetchImpl,
      baseUrl: config.free.baseUrl,
      token: config.free.token,
      timeoutMs: config.timeoutMs,
    })
    attempts.push({ source: 'free', provider: config.free.provider, outcome: free.outcome })
    if (free.result) result = { ...free.result, kind, source: 'free', provider: config.free.provider }
  }

  if (!result && decolectaConfigured) {
    const decolecta = await queryDecolecta(document, kind, {
      fetchImpl,
      baseUrl: config.decolecta.baseUrl,
      token: config.decolecta.token,
      timeoutMs: config.timeoutMs,
    })
    attempts.push({ source: 'decolecta', provider: 'decolecta', outcome: decolecta.outcome })
    if (decolecta.result) result = { ...decolecta.result, kind, source: 'decolecta', provider: 'decolecta' }
  }

  const report = {
    result,
    kind,
    document,
    configured: { free: freeConfigured, decolecta: decolectaConfigured },
    attempts,
  }

  if (useCache) {
    if (cache.size >= CACHE_MAX_ENTRIES) {
      const oldestKey = cache.keys().next().value
      if (oldestKey !== undefined) cache.delete(oldestKey)
    }
    cache.set(document, { expiresAt: now() + (result ? HIT_TTL_MS : MISS_TTL_MS), report })
  }

  return report
}

export async function lookupDocument(value, options = {}) {
  const report = await lookupDocumentDetailed(value, options)
  return report.result
}
