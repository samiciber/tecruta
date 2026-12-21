import { before, after, test } from 'node:test'
import assert from 'node:assert/strict'
import { createInventoryRuntime } from './helpers/inventory-runtime.mjs'

let rt, base
const api = async (path, { user = rt.admin, method = 'GET', body } = {}) => {
  const res = await fetch(base + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(user ? { Authorization: 'Bearer ' + rt.auth(user) } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  return { status: res.status, data: await res.json().catch(() => null) }
}

before(async () => {
  rt = await createInventoryRuntime()
  base = await rt.start()
}, { timeout: 180000 })
after(async () => { if (rt) await rt.close() })

test('código de barras opcional en productos: alta, edición, búsqueda y escaneo', async () => {
  const category = await rt.db.category.findUnique({ where: { slug: 'qa-inventory' } })
  const baseProduct = { name: 'Producto con código QA', category: category.slug, price: 15, stock: 0 }
  const created = await api('/api/admin/products', { method: 'POST', body: { ...baseProduct, barcode: ' 0012345678901 ' } })
  assert.equal(created.status, 201)
  assert.equal(created.data.barcode, '0012345678901')
  assert.deepEqual(created.data.barcodes, ['0012345678901'])

  const list = await api('/api/products')
  const row = list.data.find((product) => product.id === created.data.id)
  assert.equal(row.barcode, '0012345678901')
  assert.deepEqual(row.barcodes, ['0012345678901'])

  const lookup = await api('/api/admin/inventory/lookup?code=0012345678901', { user: rt.cashier })
  assert.equal(lookup.status, 200)
  assert.equal(lookup.data.id, created.data.id)

  const noCode = await api('/api/admin/products', { method: 'POST', body: { ...baseProduct, name: 'Producto sin código QA' } })
  assert.equal(noCode.status, 201)
  assert.equal(noCode.data.barcode, null)
  assert.deepEqual(noCode.data.barcodes, [])

  const duplicate = await api('/api/admin/products', { method: 'POST', body: { ...baseProduct, name: 'Duplicado QA', barcode: '0012345678901' } })
  assert.equal(duplicate.status, 409)

  const changed = await api('/api/admin/products/' + created.data.id, { method: 'PATCH', body: { barcode: '7501234567890' } })
  assert.equal(changed.status, 200)
  assert.equal(changed.data.barcode, '7501234567890')
  assert.equal((await api('/api/admin/inventory/lookup?code=0012345678901', { user: rt.cashier })).status, 404)
  assert.equal((await api('/api/admin/inventory/lookup?code=7501234567890', { user: rt.cashier })).data.id, created.data.id)

  const cleared = await api('/api/admin/products/' + created.data.id, { method: 'PATCH', body: { barcode: null } })
  assert.equal(cleared.status, 200)
  assert.equal(cleared.data.barcode, null)
  assert.deepEqual(cleared.data.barcodes, [])

  const withSku = await api('/api/admin/products', { method: 'POST', body: { ...baseProduct, name: 'Con SKU QA', sku: 'SKU-QA-BARCODE-1' } })
  assert.equal(withSku.status, 201)
  const conflict = await api('/api/admin/products', { method: 'POST', body: { ...baseProduct, name: 'Conflicto SKU QA', barcode: 'sku-qa-barcode-1' } })
  assert.equal(conflict.status, 409)
})
