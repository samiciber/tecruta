import { before, after, test } from 'node:test'
import assert from 'node:assert/strict'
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

  // La clave no se puede cambiar: no existe endpoint de edición.
  assert.equal((await request('/api/admin/shipments/' + first.data.id, { method: 'PATCH', body: { code: '0000' } })).status, 404)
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
  } })
  assert.equal(created.status, 201)
  assert.equal(created.data.document, '45678912')
  assert.equal(created.data.name, 'Juan Cliente QA')
  assert.equal((await request('/api/pos/customers', { method: 'POST', body: { document: '45678912', name: 'Duplicado QA' } })).status, 409)

  const found = await request('/api/pos/customers/lookup?document=45678912')
  assert.equal(found.status, 200)
  assert.equal(found.data.found, true)
  assert.equal(found.data.customer.id, created.data.id)
  const missing = await request('/api/pos/customers/lookup?document=00000000')
  assert.equal(missing.status, 200)
  assert.equal(missing.data.found, false)

  const shipment = await request('/api/admin/shipments', { method: 'POST', body: {
    companyId: company.data.id,
    customerId: created.data.id,
    isProvince: true,
    destination: 'La Libertad / Trujillo / Trujillo',
    department: 'La Libertad', province: 'Trujillo', district: 'Trujillo',
  } })
  assert.equal(shipment.status, 201)
  assert.match(shipment.data.code, /^\d{4}$/)
  assert.equal(shipment.data.customerId, created.data.id)
  assert.equal(shipment.data.recipientName, 'Juan Cliente QA')
  assert.equal(shipment.data.recipientDocument, '45678912')
  assert.equal(shipment.data.recipientPhone, '955444333')
  assert.equal(shipment.data.recipientAddress, 'Calle Cliente 789')
  assert.equal(shipment.data.recipientEmail, 'juan@example.test')

  assert.equal((await request('/api/admin/shipments', { method: 'POST', body: {
    companyId: company.data.id, customerId: 'no-existe', destination: 'Lima / Lima / Miraflores',
  } })).status, 400)
  assert.equal((await request('/api/admin/shipments', { method: 'POST', body: {
    companyId: company.data.id, destination: 'Lima / Lima / Miraflores',
  } })).status, 400)
})
