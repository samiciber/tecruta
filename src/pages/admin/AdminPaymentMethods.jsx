import React, { useContext, useEffect, useState } from 'react'
import { api } from '../../services/api.js'
import { useAuth } from '../../hooks/useAuth.js'
import { ToastContext } from '../../components/ui/ToastProvider.jsx'
import { SectionHeader } from '../../components/admin/adminUi.jsx'
import { isValidPersonName, isValidPhone, PERSON_NAME_ERROR, PERSON_NAME_HELP, PHONE_ERROR, PHONE_HELP, sanitizePersonName, sanitizePhoneInput } from '../../utils/fieldValidation.js'

const isPhoneKey = (key) => /phone|telefono|celular|whatsapp/i.test(key)
const isPersonNameKey = (key) => /holder|titular/i.test(key)

function PaymentMethodCard({ method, token, onSaved }) {
  const toast = useContext(ToastContext)
  const [label, setLabel] = useState(method.label)
  const [active, setActive] = useState(method.active)
  // Solo se editan los campos de texto/número del config (ej: phoneNumber,
  // holderName, bankName, accountNumber, cci) — cualquier otro campo (como
  // arreglos) se conserva tal cual al guardar.
  const editableKeys = Object.entries(method.config).filter(([, v]) => typeof v === 'string' || typeof v === 'number')
  const [fields, setFields] = useState(Object.fromEntries(editableKeys))
  const [saving, setSaving] = useState(false)

  const dirty =
    label !== method.label ||
    active !== method.active ||
    editableKeys.some(([key]) => String(fields[key] ?? '') !== String(method.config[key] ?? ''))

  const handleSave = async () => {
    for (const [key, value] of Object.entries(fields)) {
      const text = String(value ?? '').trim()
      if (!text) continue
      if (isPhoneKey(key) && !isValidPhone(text)) {
        toast?.showToast(PHONE_ERROR, 'error')
        return
      }
      if (isPersonNameKey(key) && !isValidPersonName(text)) {
        toast?.showToast(PERSON_NAME_ERROR, 'error')
        return
      }
    }
    setSaving(true)
    try {
      const updated = await api.admin.updatePaymentMethod(
        method.key,
        { label, active, config: { ...method.config, ...fields } },
        token,
      )
      onSaved(updated)
      toast?.showToast(`"${updated.label}" actualizado.`, 'success')
    } catch (err) {
      toast?.showToast(err.message, 'error')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="rounded-xl2 border border-paper-line p-4 dark:border-night-line">
      <div className="mb-3 flex items-center justify-between gap-3">
        <input value={label} onChange={(e) => setLabel(e.target.value)} className="input-tr max-w-[200px] font-semibold" />
        <label className="flex shrink-0 items-center gap-2 text-sm text-ink-soft dark:text-paper/60">
          <input
            type="checkbox"
            checked={active}
            onChange={(e) => setActive(e.target.checked)}
            className="h-4 w-4 rounded border-paper-line text-route dark:border-night-line"
          />
          Activo
        </label>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {editableKeys.map(([key]) => (
          <label key={key} className="flex flex-col gap-1 text-xs">
            <span className="text-ink-soft dark:text-paper/50">{key}</span>
            <input
              value={fields[key] ?? ''}
              title={isPhoneKey(key) ? PHONE_HELP : isPersonNameKey(key) ? PERSON_NAME_HELP : undefined}
              inputMode={isPhoneKey(key) ? 'tel' : undefined}
              onChange={(e) => setFields((f) => ({ ...f, [key]: isPhoneKey(key) ? sanitizePhoneInput(e.target.value) : isPersonNameKey(key) ? sanitizePersonName(e.target.value) : e.target.value }))}
              className="input-tr h-9 py-0 text-sm"
            />
          </label>
        ))}
      </div>

      <button type="button" onClick={handleSave} disabled={!dirty || saving} className="btn-secondary mt-3">
        {saving ? 'Guardando…' : 'Guardar cambios'}
      </button>
    </div>
  )
}

export default function AdminPaymentMethods() {
  const { token } = useAuth()
  const toast = useContext(ToastContext)
  const [methods, setMethods] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  const [posConfig, setPosConfig] = useState(null)
  const [savingMixed, setSavingMixed] = useState(false)

  useEffect(() => {
    setLoading(true)
    setError('')
    Promise.all([api.admin.getPaymentMethods(token), api.pos.config(token)])
      .then(([nextMethods, nextConfig]) => { setMethods(nextMethods); setPosConfig(nextConfig) })
      .catch((err) => { setError(err.message); toast?.showToast(err.message, 'error') })
      .finally(() => setLoading(false))
  }, [token, retry])

  const handleSaved = (updated) => {
    setMethods((list) => list.map((m) => (m.key === updated.key ? updated : m)))
  }

  const toggleMixed = async (checked) => {
    setSavingMixed(true)
    try {
      const updated = await api.pos.setConfig({ allowMixed: checked }, token)
      setPosConfig(updated)
      toast?.showToast(checked ? 'Pagos combinados activados.' : 'Pagos combinados desactivados.', 'success')
    } catch (err) {
      toast?.showToast(err.message, 'error')
    } finally {
      setSavingMixed(false)
    }
  }

  if (loading) return <p className="text-sm text-ink-soft dark:text-paper/60">Cargando métodos de pago…</p>

  return (
    <div className="space-y-4">
      <SectionHeader
        id="payments-title"
        title="Métodos de pago"
        description="Activa o edita los datos de pago que usan la tienda y el POS. Configura aquí si se permiten pagos combinados."
      />
      {error && <p role="alert" className="text-sm text-signal-red">{error} <button type="button" onClick={() => setRetry(value => value + 1)} className="underline">Reintentar</button></p>}
      <div className="card-surface p-4">
        <label className="flex items-start gap-3 text-sm text-ink dark:text-paper">
          <input
            type="checkbox"
            aria-label="Permitir pagos combinados en el POS"
            checked={Boolean(posConfig?.allowMixed)}
            disabled={!posConfig || savingMixed}
            onChange={(event) => void toggleMixed(event.target.checked)}
            className="mt-1 h-4 w-4"
          />
          <span>
            <strong className="block">Permitir pagos combinados en el POS</strong>
            <small className="block text-xs text-ink-soft dark:text-paper/60">Permite dividir una venta entre efectivo, Yape, Plin o transferencia. Si está desactivado, cada venta se cobra con un solo método.</small>
          </span>
        </label>
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
      {methods.map((method) => (
        <PaymentMethodCard key={method.key} method={method} token={token} onSaved={handleSaved} />
      ))}
      </div>
    </div>
  )
}
