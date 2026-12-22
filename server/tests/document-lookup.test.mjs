import { test } from 'node:test'
import assert from 'node:assert/strict'
import { clearDocumentLookupCache, documentKind, lookupDocument, lookupDocumentDetailed } from '../src/lib/documentLookup.js'

const response = (status, body) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => body,
})

const freeEnv = {
  FREE_DOCUMENT_API_PROVIDER: 'apiperu',
  FREE_DOCUMENT_API_TOKEN: 'free-token',
  DECOLECTA_API_TOKEN: 'deco-token',
}

test('documentKind reconoce DNI de 8 y RUC de 11 dígitos', () => {
  assert.equal(documentKind(' 44556677 '), 'DNI')
  assert.equal(documentKind('20123456789'), 'RUC')
  assert.equal(documentKind('123'), null)
  assert.equal(documentKind('DNI-123'), null)
})

test('consulta primero la API gratis y no llama a Decolecta si encuentra el DNI', async () => {
  clearDocumentLookupCache()
  const calls = []
  const fetchImpl = async (url, init) => {
    calls.push({ url, init })
    return response(200, { success: true, data: { nombre_completo: 'PEREZ GARCIA JUAN CARLOS' } })
  }
  const result = await lookupDocument('44556677', { env: freeEnv, fetchImpl, useCache: false })
  assert.equal(result.source, 'free')
  assert.equal(result.provider, 'apiperu')
  assert.equal(result.kind, 'DNI')
  assert.equal(result.name, 'PEREZ GARCIA JUAN CARLOS')
  assert.equal(result.address, null)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].url, 'https://api.apiperu.dev/dni')
  assert.equal(calls[0].init.method, 'POST')
  assert.equal(calls[0].init.headers.Authorization, 'Bearer free-token')
  assert.equal(calls[0].init.headers['Content-Type'], 'application/x-www-form-urlencoded')
  assert.equal(calls[0].init.body, 'dni=44556677')
})

test('la API gratis devuelve nombre y dirección para RUC', async () => {
  clearDocumentLookupCache()
  const fetchImpl = async () => response(200, {
    success: true,
    data: {
      nombre_o_razon_social: 'EMPRESA DE PRUEBA S.A.C.',
      direccion: 'AV. PRUEBA 123',
      departamento: 'LIMA',
    },
  })
  const result = await lookupDocument('20123456789', { env: freeEnv, fetchImpl, useCache: false })
  assert.equal(result.source, 'free')
  assert.equal(result.kind, 'RUC')
  assert.equal(result.name, 'EMPRESA DE PRUEBA S.A.C.')
  assert.equal(result.address, 'AV. PRUEBA 123, LIMA')
})

test('si la API gratis no encuentra el DNI, usa Decolecta como respaldo', async () => {
  clearDocumentLookupCache()
  const calls = []
  const fetchImpl = async (url, init) => {
    calls.push({ url, init })
    if (url.includes('/v1/reniec/dni')) {
      return response(200, {
        first_name: 'ROXANA KARINA',
        first_last_name: 'DELGADO',
        second_last_name: 'HUAMANI',
        full_name: 'DELGADO HUAMANI ROXANA KARINA',
        document_number: '44556677',
      })
    }
    return response(404, { success: false, code: 'document_not_found' })
  }
  const result = await lookupDocument('44556677', { env: freeEnv, fetchImpl, useCache: false })
  assert.equal(result.source, 'decolecta')
  assert.equal(result.name, 'DELGADO HUAMANI ROXANA KARINA')
  assert.equal(calls.length, 2)
  assert.equal(calls[0].url, 'https://api.apiperu.dev/dni')
  assert.equal(calls[1].url, 'https://api.decolecta.com/v1/reniec/dni?numero=44556677')
  assert.equal(calls[1].init.headers.Authorization, 'Bearer deco-token')
})

test('Decolecta devuelve RUC y dirección completa', async () => {
  clearDocumentLookupCache()
  const fetchImpl = async (url) => {
    if (url.startsWith('https://api.decolecta.com/v1/sunat/ruc')) {
      return response(200, {
        razon_social: 'REXTIE S.A.C.',
        numero_documento: '20601030013',
        direccion: 'AV. JOSE GALVEZ BARRENECHEA NRO 566',
        distrito: 'SAN ISIDRO',
        provincia: 'LIMA',
        departamento: 'LIMA',
      })
    }
    return response(404, { success: false })
  }
  const env = { DECOLECTA_API_TOKEN: 'deco-token' }
  const result = await lookupDocument('20601030013', { env, fetchImpl, useCache: false })
  assert.equal(result.source, 'decolecta')
  assert.equal(result.kind, 'RUC')
  assert.equal(result.name, 'REXTIE S.A.C.')
  assert.equal(result.address, 'AV. JOSE GALVEZ BARRENECHEA NRO 566, SAN ISIDRO, LIMA')
})

test('si la API gratis falla por red, continúa con Decolecta', async () => {
  clearDocumentLookupCache()
  let calls = 0
  const fetchImpl = async (url) => {
    calls += 1
    if (url.includes('/v1/reniec/dni')) {
      return response(200, { first_name: 'JUAN', first_last_name: 'PEREZ', second_last_name: 'GARCIA' })
    }
    throw new Error('network down')
  }
  const result = await lookupDocument('44556677', { env: freeEnv, fetchImpl, useCache: false })
  assert.equal(result.source, 'decolecta')
  assert.equal(result.name, 'PEREZ GARCIA JUAN')
  assert.equal(calls, 2)
})

test('sin respuestas de proveedores devuelve null y no lanza error', async () => {
  clearDocumentLookupCache()
  const fetchImpl = async () => response(404, { message: 'not found' })
  assert.equal(await lookupDocument('44556677', { env: freeEnv, fetchImpl, useCache: false }), null)
  assert.equal(await lookupDocument('44556677', { env: {}, fetchImpl, useCache: false }), null)
  assert.equal(await lookupDocument('abc', { env: freeEnv, fetchImpl, useCache: false }), null)
})

test('sin token gratis consulta Decolecta directamente y no llama API gratis', async () => {
  clearDocumentLookupCache()
  const urls = []
  const fetchImpl = async (url) => {
    urls.push(url)
    return response(200, { full_name: 'CLIENTE DECOLECTA' })
  }
  const result = await lookupDocument('44556677', {
    env: { DECOLECTA_API_TOKEN: 'deco-token' },
    fetchImpl,
    useCache: false,
  })
  assert.equal(result.source, 'decolecta')
  assert.equal(urls.length, 1)
  assert.ok(urls[0].startsWith('https://api.decolecta.com/v1/reniec/dni'))
})

test('caché evita repetir consultas externas por el mismo documento', async () => {
  clearDocumentLookupCache()
  let calls = 0
  const fetchImpl = async () => {
    calls += 1
    return response(200, { success: true, data: { nombre_completo: 'CLIENTE CACHE' } })
  }
  const first = await lookupDocument('44556677', { env: freeEnv, fetchImpl })
  const second = await lookupDocument('44556677', { env: freeEnv, fetchImpl })
  assert.equal(first.name, 'CLIENTE CACHE')
  assert.equal(second.name, 'CLIENTE CACHE')
  assert.equal(calls, 1)
  clearDocumentLookupCache()
})

test('proveedor apis.net.pe también es compatible', async () => {
  clearDocumentLookupCache()
  const fetchImpl = async (url) => {
    assert.equal(url, 'https://api.apis.net.pe/v2/reniec/dni?numero=44556677')
    return response(200, { nombre: 'HUAMANI MENDOZA ERACLEO JUAN', numeroDocumento: '44556677' })
  }
  const result = await lookupDocument('44556677', {
    env: { FREE_DOCUMENT_API_PROVIDER: 'apisnet', FREE_DOCUMENT_API_TOKEN: 'apisnet-token' },
    fetchImpl,
    useCache: false,
  })
  assert.equal(result.source, 'free')
  assert.equal(result.provider, 'apisnet')
  assert.equal(result.name, 'HUAMANI MENDOZA ERACLEO JUAN')
})

test('reporte detallado indica si hay proveedores configurados y qué respondió cada uno', async () => {
  clearDocumentLookupCache()
  const fetchImpl = async () => response(401, { message: 'token invalid' })
  const unconfigured = await lookupDocumentDetailed('44556677', { env: {}, fetchImpl, useCache: false })
  assert.equal(unconfigured.result, null)
  assert.deepEqual(unconfigured.configured, { free: false, decolecta: false })
  assert.deepEqual(unconfigured.attempts, [])

  const unauthorized = await lookupDocumentDetailed('44556677', { env: freeEnv, fetchImpl, useCache: false })
  assert.equal(unauthorized.result, null)
  assert.deepEqual(unauthorized.configured, { free: true, decolecta: true })
  assert.deepEqual(unauthorized.attempts, [
    { source: 'free', provider: 'apiperu', outcome: 'unauthorized' },
    { source: 'decolecta', provider: 'decolecta', outcome: 'unauthorized' },
  ])
})

test('acepta nombres alternativos de variables para los tokens', async () => {
  clearDocumentLookupCache()
  const fetchImpl = async (url, init) => {
    if (init.headers.Authorization === 'Bearer apiperu-alias') {
      return response(200, { success: true, data: { nombre_completo: 'CLIENTE ALIAS' } })
    }
    return response(404, {})
  }
  const result = await lookupDocument('44556677', {
    env: { APIPERU_TOKEN: 'apiperu-alias' },
    fetchImpl,
    useCache: false,
  })
  assert.equal(result.source, 'free')
  assert.equal(result.name, 'CLIENTE ALIAS')
})
