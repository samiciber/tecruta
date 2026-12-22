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
  const result = await requestJson(fetchImpl, endpoint, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(kind === 'DNI' ? { dni: document } : { ruc: document }),
  }, timeoutMs)
  if (!result.ok || !result.data || result.data.success === false) return null
  const info = result.data.data || {}
  if (kind === 'DNI') {
    const name = clean(info.nombre_completo) || joinName(info.apellido_paterno, info.apellido_materno, info.nombres)
    if (!name) return null
    return { document, name, address: null }
  }
  const name = clean(info.nombre_o_razon_social) || clean(info.razon_social)
  if (!name) return null
  return { document, name, address: buildRucAddress(info) }
}

async function queryApisNet(document, kind, { fetchImpl, baseUrl, token, timeoutMs }) {
  const path = kind === 'DNI' ? '/v2/reniec/dni' : '/v2/sunat/ruc'
  const result = await requestJson(fetchImpl, `${baseUrl}${path}?numero=${encodeURIComponent(document)}`, {
    headers: { Accept: 'application/json', Authorization: `Bearer ${token}` },
  }, timeoutMs)
  if (!result.ok || !result.data) return null
  const info = result.data.data || result.data
  if (kind === 'DNI') {
    const name = clean(info.nombre) || joinName(info.apellidoPaterno, info.apellidoMaterno, info.nombres)
    if (!name) return null
    return { document, name, address: null }
  }
  const name = clean(info.razonSocial) || clean(info.nombre_o_razon_social) || clean(info.razon_social)
  if (!name) return null
  return { document, name, address: buildRucAddress(info) }
}

async function queryDecolecta(document, kind, { fetchImpl, baseUrl, token, timeoutMs }) {
  const path = kind === 'DNI' ? '/v1/reniec/dni' : '/v1/sunat/ruc'
  const result = await requestJson(fetchImpl, `${baseUrl}${path}?numero=${encodeURIComponent(document)}`, {
    headers: { Accept: 'application/json', Authorization: `Bearer ${token}` },
  }, timeoutMs)
  if (!result.ok || !result.data) return null
  if (kind === 'DNI') {
    const name = clean(result.data.full_name) || joinName(result.data.first_last_name, result.data.second_last_name, result.data.first_name)
    if (!name) return null
    return { document, name, address: null }
  }
  const name = clean(result.data.razon_social)
  if (!name) return null
  return { document, name, address: buildRucAddress(result.data) }
}

const FREE_PROVIDERS = {
  apiperu: { baseUrl: 'https://api.apiperu.dev', query: queryApiPeru },
  apisnet: { baseUrl: 'https://api.apis.net.pe', query: queryApisNet },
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
      token: clean(env.FREE_DOCUMENT_API_TOKEN),
    },
    decolecta: {
      baseUrl: (clean(env.DECOLECTA_BASE_URL) || 'https://api.decolecta.com').replace(/\/+$/, ''),
      token: clean(env.DECOLECTA_API_TOKEN),
    },
  }
}

const cache = new Map()

export function clearDocumentLookupCache() {
  cache.clear()
}

export async function lookupDocument(value, options = {}) {
  const {
    env = process.env,
    fetchImpl = globalThis.fetch,
    useCache = true,
    now = () => Date.now(),
  } = options
  const document = upper(value)
  const kind = documentKind(document)
  if (!kind || typeof fetchImpl !== 'function') return null

  if (useCache) {
    const cached = cache.get(document)
    if (cached && cached.expiresAt > now()) return cached.result ? { ...cached.result } : null
    if (cached) cache.delete(document)
  }

  const config = lookupConfig(env)
  let result = null

  if (config.free.token && config.free.supported && config.free.baseUrl) {
    const free = await FREE_PROVIDERS[config.free.provider].query(document, kind, {
      fetchImpl,
      baseUrl: config.free.baseUrl,
      token: config.free.token,
      timeoutMs: config.timeoutMs,
    })
    if (free) result = { ...free, kind, source: 'free', provider: config.free.provider }
  }

  if (!result && config.decolecta.token) {
    const decolecta = await queryDecolecta(document, kind, {
      fetchImpl,
      baseUrl: config.decolecta.baseUrl,
      token: config.decolecta.token,
      timeoutMs: config.timeoutMs,
    })
    if (decolecta) result = { ...decolecta, kind, source: 'decolecta', provider: 'decolecta' }
  }

  if (useCache) {
    if (cache.size >= CACHE_MAX_ENTRIES) {
      const oldestKey = cache.keys().next().value
      if (oldestKey !== undefined) cache.delete(oldestKey)
    }
    cache.set(document, { expiresAt: now() + (result ? HIT_TTL_MS : MISS_TTL_MS), result })
  }

  return result
}
