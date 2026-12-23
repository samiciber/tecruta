import { before, after, test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { createInventoryRuntime } from './helpers/inventory-runtime.mjs'

let rt, base
const shop = 'http://127.0.0.1:5173'
const local = 'http://127.0.0.1:5180'
process.env.CORS_ORIGINS = `${shop},${local}`
process.env.STORE_ORIGIN = shop
process.env.PANEL_ORIGIN = local

async function request(path, { user = rt.admin, method = 'GET', body } = {}) {
  const response = await fetch(base + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(user ? { Authorization: 'Bearer ' + rt.auth(user) } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  return { status: response.status, data: await response.json().catch(() => null) }
}

before(async () => {
  rt = await createInventoryRuntime()
  base = await rt.start()
})
after(async () => { await rt?.close() })

test('envíos por agencia: empresas, destino único, dirección opcional, clave inmutable y limpieza a los 60 minutos', async () => {
  assert.equal((await request('/api/admin/shipments', { user: null })).status, 401)
  assert.equal((await request('/api/admin/shipments', { user: rt.cashier })).status, 403)
  assert.equal((await request('/api/admin/courier-companies', { user: rt.cashier })).status, 403)

  const company = await request('/api/admin/courier-companies', { method: 'POST', body: { name: 'Shalom' } })
  assert.equal(company.status, 201)
  assert.equal(company.data.name, 'Shalom')
  assert.equal((await request('/api/admin/courier-companies', { method: 'POST', body: { name: ' shalom ' } })).status, 409)
  const companies = await request('/api/admin/courier-companies')
  assert.equal(companies.status, 200)
  assert.ok(companies.data.some((row) => row.id === company.data.id))

  const payload = {
    companyId: company.data.id,
    recipientName: '  María López  ',
    recipientDocument: '  12345678  ',
    recipientPhone: '  999999999  ',
    recipientAddress: '  Av. Cliente 123  ',
    recipientEmail: '  maria@example.test  ',
    isProvince: true,
    destination: '  AREQUIPA / AREQUIPA / ALTO SELVA ALEGRE — AV AUGUSTO SALAZAR BONDY  ',
    agencyAddress: '  AV. AUGUSTO SALAZAR BONDY MZ J LT 4  ',
  }
  const first = await request('/api/admin/shipments', { method: 'POST', body: payload })
  assert.equal(first.status, 201)
  assert.match(first.data.code, /^\d{4}$/)
  assert.equal(first.data.recipientName, 'María López')
  assert.equal(first.data.companyName, 'Shalom')
  assert.equal(first.data.recipientDocument, '12345678')
  assert.equal(first.data.recipientPhone, '999999999')
  assert.equal(first.data.recipientAddress, 'Av. Cliente 123')
  assert.equal(first.data.recipientEmail, 'maria@example.test')
  assert.equal(first.data.isProvince, true)
  assert.equal(first.data.destination, 'AREQUIPA / AREQUIPA / ALTO SELVA ALEGRE — AV AUGUSTO SALAZAR BONDY')
  assert.equal(first.data.agencyAddress, 'AV. AUGUSTO SALAZAR BONDY MZ J LT 4')
  assert.equal(first.data.status, 'PENDING')
  assert.equal(first.data.deleteAt, null)

  const second = await request('/api/admin/shipments', {
    method: 'POST',
    body: { ...payload, recipientName: 'Otro Destinatario', agencyAddress: '   ' },
  })
  assert.equal(second.status, 201)
  assert.notEqual(second.data.code, first.data.code)
  assert.equal(second.data.agencyAddress, null)
  assert.equal((await request('/api/admin/shipments', { method: 'POST', body: { ...payload, companyId: 'no-existe' } })).status, 400)
  assert.equal((await request('/api/admin/shipments', { method: 'POST', body: { ...payload, recipientName: '' } })).status, 400)
  assert.equal((await request('/api/admin/shipments', { method: 'POST', body: { ...payload, destination: '' } })).status, 400)

  // El envío pendiente se puede editar; la clave de 4 dígitos permanece inmutable.
  assert.equal((await request('/api/admin/shipments/' + first.data.id, { method: 'PATCH', user: rt.cashier, body: { destination: 'X' } })).status, 403)
  assert.equal((await request('/api/admin/shipments/' + first.data.id, { method: 'PATCH', body: { code: '0000' } })).status, 400)
  assert.equal((await request('/api/admin/shipments/' + first.data.id, { method: 'PATCH', body: { companyId: 'no-existe' } })).status, 400)
  assert.equal((await request('/api/admin/shipments/' + first.data.id, { method: 'PATCH', body: { recipientName: '' } })).status, 400)
  const edited = await request('/api/admin/shipments/' + first.data.id, { method: 'PATCH', body: {
    recipientName: 'María López Actualizada',
    recipientDocument: '87654321',
    recipientPhone: '988888888',
    recipientAddress: 'Av. Nueva 456',
    recipientEmail: 'nueva@example.test',
    isProvince: false,
    destination: 'LIMA / LIMA / MIRAFLORES',
    department: 'Lima', province: 'Lima', district: 'Miraflores',
    agencyAddress: 'Agencia Miraflores',
  } })
  assert.equal(edited.status, 200)
  assert.equal(edited.data.code, first.data.code)
  assert.equal(edited.data.companyId, company.data.id)
  assert.equal(edited.data.companyName, 'Shalom')
  assert.equal(edited.data.recipientName, 'María López Actualizada')
  assert.equal(edited.data.recipientDocument, '87654321')
  assert.equal(edited.data.recipientPhone, '988888888')
  assert.equal(edited.data.recipientAddress, 'Av. Nueva 456')
  assert.equal(edited.data.recipientEmail, 'nueva@example.test')
  assert.equal(edited.data.isProvince, false)
  assert.equal(edited.data.destination, 'LIMA / LIMA / MIRAFLORES')
  assert.equal(edited.data.department, 'Lima')
  assert.equal(edited.data.province, 'Lima')
  assert.equal(edited.data.district, 'Miraflores')
  assert.equal(edited.data.agencyAddress, 'Agencia Miraflores')
  const stored = await rt.db.shipment.findUnique({ where: { id: first.data.id } })
  assert.equal(stored.recipientName, 'María López Actualizada')
  assert.equal(stored.province, 'Lima')
  assert.equal(stored.code, first.data.code)
  assert.equal((await request('/api/admin/shipments/no-existe', { method: 'PATCH', body: { destination: 'X' } })).status, 404)
  const list = await request('/api/admin/shipments')
  assert.equal(list.status, 200)
  assert.equal(list.data.retentionMinutes, 60)
  assert.equal(list.data.pending.find((row) => row.id === first.data.id).code, first.data.code)

  const delivered = await request('/api/admin/shipments/' + first.data.id + '/deliver', { method: 'POST' })
  assert.equal(delivered.status, 200)
  assert.equal(delivered.data.status, 'DELIVERED')
  assert.ok(delivered.data.deliveredAt)
  assert.ok(delivered.data.deleteAt)
  const repeated = await request('/api/admin/shipments/' + first.data.id + '/deliver', { method: 'POST' })
  assert.equal(repeated.status, 200)
  assert.equal(repeated.data.deliveredAt, delivered.data.deliveredAt)
  assert.equal((await request('/api/admin/shipments/' + first.data.id, { method: 'PATCH', body: { destination: 'No permitido' } })).status, 409)

  await rt.db.shipment.update({ where: { id: first.data.id }, data: { deliveredAt: new Date(Date.now() - 61 * 60 * 1000) } })
  const afterExpiry = await request('/api/admin/shipments')
  assert.equal(afterExpiry.status, 200)
  assert.equal(afterExpiry.data.delivered.some((row) => row.id === first.data.id), false)
  assert.equal(afterExpiry.data.pending.some((row) => row.id === second.data.id), true)
  assert.equal(await rt.db.shipment.findUnique({ where: { id: first.data.id } }), null)

  assert.equal((await request('/api/admin/courier-companies/' + company.data.id, { method: 'DELETE' })).status, 204)
  const remaining = await request('/api/admin/shipments')
  assert.equal(remaining.data.pending.find((row) => row.id === second.data.id).companyName, 'Shalom')
})

test('envío por agencia jala los datos del cliente registrado por DNI', async () => {
  const company = await request('/api/admin/courier-companies', { method: 'POST', body: { name: 'Olva QA' } })
  assert.equal(company.status, 201)

  const created = await request('/api/pos/customers', { method: 'POST', body: {
    document: ' 45678912 ', name: ' Juan Cliente QA ', phone: ' 955444333 ',
    address: ' Calle Cliente 789 ', email: ' juan@example.test ',
    department: ' La Libertad ', province: ' Trujillo ', district: ' Trujillo ',
  } })
  assert.equal(created.status, 201)
  assert.equal(created.data.document, '45678912')
  assert.equal(created.data.name, 'Juan Cliente QA')
  assert.equal(created.data.department, 'La Libertad')
  assert.equal(created.data.province, 'Trujillo')
  assert.equal(created.data.district, 'Trujillo')
  assert.equal((await request('/api/pos/customers', { method: 'POST', body: { document: '45678912', name: 'Duplicado QA' } })).status, 409)

  const found = await request('/api/pos/customers/lookup?document=45678912')
  assert.equal(found.status, 200)
  assert.equal(found.data.found, true)
  assert.equal(found.data.customer.id, created.data.id)
  const missing = await request('/api/pos/customers/lookup?document=00000000')
  assert.equal(missing.status, 200)
  assert.equal(missing.data.found, false)
  assert.equal(missing.data.saved, false)

  const shipment = await request('/api/admin/shipments', { method: 'POST', body: {
    companyId: company.data.id,
    customerId: created.data.id,
    isProvince: true,
    destination: 'La Libertad / Trujillo / Trujillo',
  } })
  assert.equal(shipment.status, 201)
  assert.match(shipment.data.code, /^\d{4}$/)
  assert.equal(shipment.data.customerId, created.data.id)
  assert.equal(shipment.data.recipientName, 'Juan Cliente QA')
  assert.equal(shipment.data.recipientDocument, '45678912')
  assert.equal(shipment.data.recipientPhone, '955444333')
  assert.equal(shipment.data.recipientAddress, 'Calle Cliente 789')
  assert.equal(shipment.data.recipientEmail, 'juan@example.test')
  assert.equal(shipment.data.department, 'La Libertad')
  assert.equal(shipment.data.province, 'Trujillo')
  assert.equal(shipment.data.district, 'Trujillo')

  assert.equal((await request('/api/admin/shipments', { method: 'POST', body: {
    companyId: company.data.id, customerId: 'no-existe', destination: 'Lima / Lima / Miraflores',
  } })).status, 400)
  assert.equal((await request('/api/admin/shipments', { method: 'POST', body: {
    companyId: company.data.id, destination: 'Lima / Lima / Miraflores',
  } })).status, 400)
})

test('búsqueda de cliente por documento: base local, API gratis y respaldo Decolecta', async () => {
  const providerCalls = []
  const provider = createServer((req, res) => {
    providerCalls.push(req.url)
    res.setHeader('Content-Type', 'application/json')
    if (req.method === 'POST' && (req.url === '/dni' || req.url === '/ruc')) {
      let raw = ''
      req.on('data', (chunk) => { raw += chunk })
      req.on('end', () => {
        if (!String(req.headers['content-type'] || '').includes('application/x-www-form-urlencoded')) {
          res.statusCode = 400
          return res.end(JSON.stringify({ success: false, code: 'invalid_input', message: 'Formato inválido' }))
        }
        if (raw.includes('70001111')) return res.end(JSON.stringify({ success: true, data: { nombre_completo: 'CLIENTE GRATIS QA' } }))
        if (raw.includes('20123456789')) return res.end(JSON.stringify({ success: true, data: { nombre_o_razon_social: 'EMPRESA GRATIS QA', direccion: 'AV. PRUEBA 123', departamento: 'LIMA' } }))
        res.statusCode = 404
        res.end(JSON.stringify({ success: false, code: 'document_not_found' }))
      })
      return
    }
    if (req.url.startsWith('/v1/reniec/dni') && req.url.includes('70002222')) {
      return res.end(JSON.stringify({ full_name: 'CLIENTE DECOLECTA QA', document_number: '70002222' }))
    }
    res.statusCode = 404
    res.end(JSON.stringify({ message: 'not found' }))
  })
  await new Promise((resolve) => provider.listen(0, '127.0.0.1', resolve))
  const providerUrl = 'http://127.0.0.1:' + provider.address().port
  const envKeys = ['FREE_DOCUMENT_API_PROVIDER', 'FREE_DOCUMENT_API_URL', 'FREE_DOCUMENT_API_TOKEN', 'DECOLECTA_BASE_URL', 'DECOLECTA_API_TOKEN']
  const previous = Object.fromEntries(envKeys.map((key) => [key, process.env[key]]))
  const { clearDocumentLookupCache } = await rt.load('server/src/lib/documentLookup.js')
  process.env.FREE_DOCUMENT_API_PROVIDER = 'apiperu'
  process.env.FREE_DOCUMENT_API_URL = providerUrl
  process.env.FREE_DOCUMENT_API_TOKEN = 'free-qa-token'
  process.env.DECOLECTA_BASE_URL = providerUrl
  process.env.DECOLECTA_API_TOKEN = 'deco-qa-token'
  try {
    clearDocumentLookupCache()
    const local = await request('/api/pos/customers', { method: 'POST', body: { document: '70111222', name: 'Cliente Local QA' } })
    assert.equal(local.status, 201)
    const saved = await request('/api/pos/customers/lookup?document=70111222')
    assert.equal(saved.status, 200)
    assert.equal(saved.data.found, true)
    assert.equal(saved.data.saved, true)
    assert.equal(saved.data.source, 'database')
    assert.equal(saved.data.customer.id, local.data.id)
    assert.equal(providerCalls.length, 0)

    const localOnly = await request('/api/pos/customers/lookup?document=70001111&external=0')
    assert.equal(localOnly.status, 200)
    assert.equal(localOnly.data.found, false)
    assert.equal(localOnly.data.saved, false)
    assert.equal(localOnly.data.source, null)
    assert.equal(localOnly.data.customer, null)
    assert.equal(localOnly.data.lookup.localOnly, true)
    assert.equal(providerCalls.length, 0)

    const free = await request('/api/pos/customers/lookup?document=70001111')
    assert.equal(free.status, 200)
    assert.equal(free.data.found, true)
    assert.equal(free.data.saved, false)
    assert.equal(free.data.source, 'free')
    assert.equal(free.data.customer.id, null)
    assert.equal(free.data.customer.name, 'CLIENTE GRATIS QA')
    assert.equal(free.data.lookup.configured, true)
    assert.deepEqual(free.data.lookup.attempts, [{ source: 'free', provider: 'apiperu', outcome: 'found' }])

    const decolecta = await request('/api/pos/customers/lookup?document=70002222')
    assert.equal(decolecta.status, 200)
    assert.equal(decolecta.data.found, true)
    assert.equal(decolecta.data.saved, false)
    assert.equal(decolecta.data.source, 'decolecta')
    assert.equal(decolecta.data.customer.id, null)
    assert.equal(decolecta.data.customer.name, 'CLIENTE DECOLECTA QA')

    const ruc = await request('/api/pos/customers/lookup?document=20123456789')
    assert.equal(ruc.data.found, true)
    assert.equal(ruc.data.source, 'free')
    assert.equal(ruc.data.customer.name, 'EMPRESA GRATIS QA')
    assert.equal(ruc.data.customer.address, 'AV. PRUEBA 123, LIMA')
    assert.equal(ruc.data.documentKind, 'RUC')

    const none = await request('/api/pos/customers/lookup?document=70003333')
    assert.equal(none.status, 200)
    assert.equal(none.data.found, false)
    assert.equal(none.data.saved, false)
    assert.equal(none.data.source, null)
    assert.equal(none.data.customer, null)
    assert.equal(none.data.lookup.configured, true)
    assert.deepEqual(none.data.lookup.attempts, [
      { source: 'free', provider: 'apiperu', outcome: 'not_found' },
      { source: 'decolecta', provider: 'decolecta', outcome: 'not_found' },
    ])

    for (const key of envKeys) delete process.env[key]
    clearDocumentLookupCache()
    const unconfigured = await request('/api/pos/customers/lookup?document=70004444')
    assert.equal(unconfigured.status, 200)
    assert.equal(unconfigured.data.found, false)
    assert.equal(unconfigured.data.lookup.configured, false)
    assert.deepEqual(unconfigured.data.lookup.attempts, [])
  } finally {
    clearDocumentLookupCache()
    await new Promise((resolve) => provider.close(resolve))
    for (const key of envKeys) {
      if (previous[key] === undefined) delete process.env[key]
      else process.env[key] = previous[key]
    }
  }
})
