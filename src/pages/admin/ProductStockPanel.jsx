import React, { useCallback, useContext, useEffect, useState } from 'react'
import { ArrowDownCircle, ArrowUpCircle, History, RefreshCw } from 'lucide-react'
import { api } from '../../services/api.js'
import { ToastContext } from '../../components/ui/ToastProvider.jsx'
import { Field } from '../../components/admin/adminUi.jsx'

const TYPES = {
  IN: [
    ['PURCHASE', 'Compra'],
    ['CUSTOMER_RETURN', 'Devolución de cliente'],
    ['POSITIVE_ADJUSTMENT', 'Ajuste positivo'],
  ],
  OUT: [
    ['LOSS', 'Pérdida'],
    ['DAMAGE', 'Daño'],
    ['SUPPLIER_RETURN', 'Devolución a proveedor'],
    ['NEGATIVE_ADJUSTMENT', 'Ajuste negativo'],
  ],
}

export const MOVEMENT_TYPE_LABEL = Object.fromEntries([
  ...TYPES.IN,
  ...TYPES.OUT,
  ['INITIAL_BALANCE', 'Saldo inicial'],
  ['WEB_ORDER', 'Pedido web'],
  ['WEB_CANCELLATION', 'Cancelación web'],
  ['POS_SALE', 'Venta presencial'],
  ['POS_RETURN', 'Devolución POS'],
  ['REVERSAL', 'Reversión'],
])

export function stockStatus(stock) {
  if (stock <= 0) return { label: 'Sin stock', cls: 'bg-signal-red/15 text-signal-red' }
  if (stock <= 5) return { label: 'Stock bajo', cls: 'bg-signal-amber/15 text-signal-amber' }
  return { label: 'Disponible', cls: 'bg-signal-green/15 text-signal-green' }
}

const formatLima = (value) => new Date(value).toLocaleString('es-PE', {
  timeZone: 'America/Lima',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
})

export default function ProductStockPanel({ product, token, onChanged }) {
  const toast = useContext(ToastContext)
  const [movements, setMovements] = useState([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [busy, setBusy] = useState(false)
  const [form, setForm] = useState({ direction: 'IN', type: 'PURCHASE', quantity: '1', reason: '', reference: '' })
  const status = stockStatus(product.stock)

  const loadMovements = useCallback(async () => {
    setLoading(true)
    setLoadError('')
    try {
      const result = await api.inventory.listMovements({ productId: product.id, page: 1, pageSize: 6 }, token)
      setMovements(Array.isArray(result) ? result : result.rows || [])
    } catch (error) {
      setLoadError(error.message)
    } finally {
      setLoading(false)
    }
  }, [product.id, token])

  useEffect(() => {
    void loadMovements()
  }, [loadMovements])

  const setDirection = (direction) => {
    setForm((current) => ({ ...current, direction, type: TYPES[direction][0][0] }))
  }

  const submit = async (event) => {
    event.preventDefault()
    const quantity = Number(form.quantity)
    if (!Number.isInteger(quantity) || quantity < 1) {
      toast?.showToast('Ingresa una cantidad entera mayor a 0.', 'error')
      return
    }
    if (!form.reason.trim()) {
      toast?.showToast('Escribe el motivo del movimiento.', 'error')
      return
    }
    const action = form.direction === 'IN' ? 'entrada' : 'salida'
    if (!window.confirm(`¿Registrar ${action} de ${quantity} unidad(es) de ${product.name}? El stock y el historial se actualizarán inmediatamente.`)) return
    setBusy(true)
    try {
      const draft = await api.inventory.createMovement({
        requestId: crypto.randomUUID(),
        productId: product.id,
        type: form.type,
        quantity,
        reason: form.reason.trim(),
        reference: form.reference.trim() || null,
      }, token)
      await api.inventory.confirmMovement(draft.id, token)
      setForm((current) => ({ ...current, quantity: '1', reason: '', reference: '' }))
      toast?.showToast('Movimiento confirmado. El stock y el historial quedaron actualizados.', 'success')
      await loadMovements()
      await onChanged?.()
    } catch (error) {
      toast?.showToast(error.message, 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section aria-label={`Stock e historial de ${product.name}`} className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="workspace-eyebrow">Stock e historial</p>
          <h3 className="font-display text-lg font-bold text-ink dark:text-paper">{product.name}</h3>
          <p className="mt-1 text-xs text-ink-soft dark:text-paper/60">
            SKU {product.sku || '—'} · los movimientos actualizan el stock real y quedan auditados.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${status.cls}`}>{status.label}</span>
          <strong className="font-mono text-2xl text-ink dark:text-paper">{product.stock} u.</strong>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
        <form onSubmit={submit} className="rounded-xl2 border border-paper-line p-4 dark:border-night-line">
          <div className="mb-3 flex items-center gap-2">
            <History className="h-4 w-4 text-route" aria-hidden="true" />
            <h4 className="font-semibold text-ink dark:text-paper">Movimiento rápido</h4>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Operación">
              <select className="input-tr h-9 py-0" value={form.direction} onChange={(event) => setDirection(event.target.value)} disabled={busy}>
                <option value="IN">Entrada</option>
                <option value="OUT">Salida</option>
              </select>
            </Field>
            <Field label="Tipo">
              <select className="input-tr h-9 py-0" value={form.type} onChange={(event) => setForm((current) => ({ ...current, type: event.target.value }))} disabled={busy}>
                {TYPES[form.direction].map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </Field>
            <Field label="Cantidad">
              <input type="number" min="1" step="1" className="input-tr h-9 py-0" value={form.quantity} onChange={(event) => setForm((current) => ({ ...current, quantity: event.target.value }))} disabled={busy} />
            </Field>
            <Field label="Referencia (opcional)">
              <input className="input-tr h-9 py-0" maxLength={120} value={form.reference} onChange={(event) => setForm((current) => ({ ...current, reference: event.target.value }))} placeholder="Factura, guía, nota…" disabled={busy} />
            </Field>
            <Field label="Motivo" className="sm:col-span-2">
              <input required className="input-tr h-9 py-0" maxLength={240} value={form.reason} onChange={(event) => setForm((current) => ({ ...current, reason: event.target.value }))} placeholder="Motivo del movimiento" disabled={busy} />
            </Field>
          </div>
          <button type="submit" className="btn-primary mt-4 inline-flex items-center gap-2" disabled={busy || !form.reason.trim()}>
            {form.direction === 'IN' ? <ArrowUpCircle size={16} /> : <ArrowDownCircle size={16} />}
            {busy ? 'Registrando…' : form.direction === 'IN' ? 'Registrar entrada' : 'Registrar salida'}
          </button>
        </form>

        <div className="rounded-xl2 border border-paper-line p-4 dark:border-night-line">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h4 className="font-semibold text-ink dark:text-paper">Últimos movimientos</h4>
            <button type="button" onClick={() => loadMovements().catch(() => {})} disabled={loading} className="text-xs font-semibold text-route underline">
              <RefreshCw size={13} className="mr-1 inline" />Actualizar
            </button>
          </div>
          {loading ? <p role="status" className="text-sm text-ink-soft dark:text-paper/60">Cargando movimientos…</p> : loadError ? (
            <p role="alert" className="text-sm text-signal-red">{loadError} <button type="button" onClick={() => loadMovements().catch(() => {})} className="underline">Reintentar</button></p>
          ) : movements.length === 0 ? (
            <p className="text-sm text-ink-soft dark:text-paper/60">Sin movimientos registrados todavía.</p>
          ) : (
            <ul className="divide-y divide-paper-line dark:divide-night-line">
              {movements.map((movement) => (
                <li key={movement.id} className="flex items-start justify-between gap-3 py-2 text-sm">
                  <div className="min-w-0">
                    <p className="font-medium text-ink dark:text-paper">
                      {MOVEMENT_TYPE_LABEL[movement.type] || movement.type}
                      {movement.reference ? <span className="font-normal text-ink-soft dark:text-paper/60"> · {movement.reference}</span> : null}
                    </p>
                    <p className="truncate text-xs text-ink-soft dark:text-paper/60">{movement.reason}</p>
                    <p className="text-[11px] text-ink-soft/70 dark:text-paper/40">
                      {formatLima(movement.occurredAt)} · {movement.createdBy ? `${movement.createdBy.nombre} ${movement.createdBy.apellido}` : 'Sistema'}
                    </p>
                  </div>
                  <span className={`shrink-0 font-mono text-sm font-bold ${movement.direction === 'IN' ? 'text-signal-green' : 'text-signal-red'}`}>
                    {movement.direction === 'IN' ? '+' : '−'}{movement.quantity}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  )
}
