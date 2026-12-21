import React, { useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { Copy, KeyRound, PackagePlus, RefreshCw, Search, Trash2 } from 'lucide-react'
import { api } from '../../services/api.js'
import { useAuth } from '../../hooks/useAuth.js'
import { ToastContext } from '../../components/ui/ToastProvider.jsx'
import { EmptyRow, Field, SectionHeader } from '../../components/admin/adminUi.jsx'
import { SHALOM_AGENCIES } from '../../data/shalomAgencies.js'

const isShalomCompany = (name) => /shalom/i.test(name || '')

const formatLima = (value) => {
  if (!value) return '—'
  return new Date(value).toLocaleString('es-PE', {
    timeZone: 'America/Lima',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

const minutesLeft = (deleteAt) => {
  if (!deleteAt) return 0
  return Math.max(0, Math.ceil((new Date(deleteAt).getTime() - Date.now()) / 60000))
}

async function copyText(text) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    // Continúa con el respaldo para navegadores sin permiso de portapapeles.
  }
  try {
    const area = document.createElement('textarea')
    area.value = text
    area.setAttribute('readonly', '')
    area.style.position = 'fixed'
    area.style.opacity = '0'
    document.body.appendChild(area)
    area.select()
    const ok = document.execCommand('copy')
    area.remove()
    return ok
  } catch {
    return false
  }
}

function ShipmentCode({ shipment, revealed, onReveal = () => {}, onCopy }) {
  if (!revealed) {
    return (
      <button
        type="button"
        onClick={onReveal}
        aria-label={`Ver y copiar clave de ${shipment.recipientName}`}
        className="btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs"
      >
        <KeyRound size={14} /> Ver y copiar
      </button>
    )
  }
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <code className="rounded-lg bg-slate-900 px-3 py-1.5 font-mono text-sm font-bold tracking-[0.35em] text-white dark:bg-slate-100 dark:text-slate-900">
        {shipment.code}
      </code>
      <button
        type="button"
        onClick={onCopy}
        aria-label={`Copiar clave de ${shipment.recipientName}`}
        className="btn-secondary inline-flex items-center gap-1 px-2.5 py-1 text-xs"
      >
        <Copy size={13} /> Copiar
      </button>
    </span>
  )
}

function ShipmentRow({ shipment, deliveredRow = false, revealed, onReveal, onCopy, onDeliver, deliveringId }) {
  return (
    <tr className="border-b border-paper-line last:border-0 dark:border-night-line">
      <td className="px-4 py-3 text-sm font-medium text-ink dark:text-paper">
        <span className="block">{shipment.companyName}</span>
        <span className="mt-2 block">
          <ShipmentCode shipment={shipment} revealed={revealed} onReveal={onReveal} onCopy={onCopy} />
        </span>
      </td>
      <td className="px-4 py-3 text-sm text-ink dark:text-paper">{shipment.recipientName}</td>
      <td className="max-w-[280px] break-words px-4 py-3 text-sm text-ink dark:text-paper">{shipment.destination}</td>
      <td className="max-w-[280px] break-words px-4 py-3 text-sm text-ink-soft dark:text-paper/70">{shipment.agencyAddress || '—'}</td>
      <td className="whitespace-nowrap px-4 py-3 text-xs text-ink-soft dark:text-paper/60">{formatLima(shipment.createdAt)}</td>
      {deliveredRow ? (
        <>
          <td className="whitespace-nowrap px-4 py-3 text-xs text-ink-soft dark:text-paper/60">{formatLima(shipment.deliveredAt)}</td>
          <td className="whitespace-nowrap px-4 py-3 text-xs font-medium text-signal-amber">Se elimina en {minutesLeft(shipment.deleteAt)} min</td>
        </>
      ) : (
        <td className="px-4 py-3">
          <button
            type="button"
            disabled={deliveringId === shipment.id}
            onClick={() => onDeliver(shipment)}
            aria-label={`Marcar entregado el envío de ${shipment.recipientName}`}
            className="btn-primary px-3 py-1.5 text-xs"
          >
            {deliveringId === shipment.id ? 'Guardando…' : 'Marcar entregado'}
          </button>
        </td>
      )}
    </tr>
  )
}

export default function AdminShipments() {
  const { token } = useAuth()
  const toast = useContext(ToastContext)
  const [pending, setPending] = useState([])
  const [delivered, setDelivered] = useState([])
  const [companies, setCompanies] = useState([])
  const [form, setForm] = useState({ companyId: '', recipientName: '', destination: '', agencyAddress: '' })
  const [companyName, setCompanyName] = useState('')
  const [agencyQuery, setAgencyQuery] = useState('')
  const [selectedAgencyId, setSelectedAgencyId] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [companyBusy, setCompanyBusy] = useState(false)
  const [deliveringId, setDeliveringId] = useState(null)
  const [revealed, setRevealed] = useState(() => new Set())
  const [lastCreated, setLastCreated] = useState(null)

  const selectedCompany = companies.find((company) => company.id === form.companyId)
  const isShalom = isShalomCompany(selectedCompany?.name)
  const filteredAgencies = useMemo(() => {
    const query = agencyQuery.trim().toLowerCase()
    if (!query) return SHALOM_AGENCIES
    const filtered = SHALOM_AGENCIES.filter((agency) =>
      `${agency.department} ${agency.province} ${agency.district} ${agency.name} ${agency.address}`.toLowerCase().includes(query),
    )
    const selected = SHALOM_AGENCIES.find((agency) => String(agency.id) === String(selectedAgencyId))
    return selected && !filtered.some((agency) => agency.id === selected.id) ? [selected, ...filtered] : filtered
  }, [agencyQuery, selectedAgencyId])

  const load = useCallback(async ({ silent = false } = {}) => {
    try {
      const [shipments, nextCompanies] = await Promise.all([
        api.admin.getShipments(token),
        api.admin.getCourierCompanies(token),
      ])
      setPending(shipments.pending || [])
      setDelivered(shipments.delivered || [])
      const currentShipments = [...(shipments.pending || []), ...(shipments.delivered || [])]
      setLastCreated((current) => current && !currentShipments.some((row) => row.id === current.id) ? null : current)
      setCompanies(nextCompanies)
      setForm((current) => {
        const stillExists = nextCompanies.some((company) => company.id === current.companyId)
        if (stillExists) return current
        return { ...current, companyId: nextCompanies[0]?.id || '' }
      })
      setError('')
    } catch (err) {
      if (!silent) setError(err.message)
    } finally {
      if (!silent) setLoading(false)
    }
  }, [token])

  useEffect(() => {
    void load()
    const timer = window.setInterval(() => { void load({ silent: true }) }, 30000)
    return () => window.clearInterval(timer)
  }, [load])

  const patchForm = (field, value) => setForm((current) => ({ ...current, [field]: value }))
  const changeCompany = (companyId) => {
    setForm((current) => ({ ...current, companyId }))
    setSelectedAgencyId('')
    setAgencyQuery('')
  }
  const pickAgency = (agencyId) => {
    setSelectedAgencyId(agencyId)
    const agency = SHALOM_AGENCIES.find((row) => String(row.id) === String(agencyId))
    if (!agency) return
    setForm((current) => ({
      ...current,
      destination: `${agency.department} / ${agency.province} / ${agency.district} — ${agency.name}`,
      agencyAddress: agency.address,
    }))
  }

  const addCompany = async (event) => {
    event?.preventDefault()
    const name = companyName.trim()
    if (!name || companyBusy) return
    setCompanyBusy(true)
    try {
      const created = await api.admin.createCourierCompany(name, token)
      setCompanies((current) => [...current, created].sort((a, b) => a.name.localeCompare(b.name)))
      setForm((current) => ({ ...current, companyId: created.id }))
      setSelectedAgencyId('')
      setAgencyQuery('')
      setCompanyName('')
      toast?.showToast(`Empresa «${created.name}» agregada y seleccionada.`, 'success')
    } catch (err) {
      toast?.showToast(err.message, 'error')
    } finally {
      setCompanyBusy(false)
    }
  }

  const removeCompany = async (company) => {
    if (!window.confirm(`¿Quitar «${company.name}» de la lista? Los envíos ya registrados conservan el nombre.`)) return
    try {
      await api.admin.deleteCourierCompany(company.id, token)
      const remaining = companies.filter((row) => row.id !== company.id)
      setCompanies(remaining)
      setForm((current) => current.companyId === company.id ? { ...current, companyId: remaining[0]?.id || '' } : current)
      if (form.companyId === company.id) {
        setSelectedAgencyId('')
        setAgencyQuery('')
      }
      toast?.showToast('Empresa eliminada de la lista.', 'success')
    } catch (err) {
      toast?.showToast(err.message, 'error')
    }
  }

  const submitShipment = async (event) => {
    event.preventDefault()
    if (!form.companyId) {
      toast?.showToast('Guarda o selecciona primero una empresa de cargo.', 'error')
      return
    }
    setBusy(true)
    try {
      const created = await api.admin.createShipment(form, token)
      setPending((current) => [created, ...current])
      setLastCreated(created)
      setRevealed((current) => new Set(current).add(created.id))
      setForm((current) => ({ ...current, recipientName: '', destination: '', agencyAddress: '' }))
      setSelectedAgencyId('')
      setAgencyQuery('')
      toast?.showToast(`Envío registrado. Clave ${created.code} generada.`, 'success')
    } catch (err) {
      toast?.showToast(err.message, 'error')
    } finally {
      setBusy(false)
    }
  }

  const markDelivered = async (shipment) => {
    if (!window.confirm(`¿Marcar como entregado el envío de ${shipment.recipientName}? Se conservará 60 minutos y luego se eliminará.`)) return
    setDeliveringId(shipment.id)
    try {
      const updated = await api.admin.deliverShipment(shipment.id, token)
      setPending((current) => current.filter((row) => row.id !== shipment.id))
      setDelivered((current) => [updated, ...current].sort((a, b) => new Date(b.deliveredAt) - new Date(a.deliveredAt)))
      toast?.showToast('Envío marcado como entregado. Se eliminará en 60 minutos.', 'success')
    } catch (err) {
      toast?.showToast(err.message, 'error')
    } finally {
      setDeliveringId(null)
    }
  }

  const revealAndCopy = async (shipment) => {
    setRevealed((current) => new Set(current).add(shipment.id))
    const copied = await copyText(shipment.code)
    toast?.showToast(copied ? `Clave ${shipment.code} copiada.` : `Clave: ${shipment.code}. No se pudo copiar automáticamente.`, copied ? 'success' : 'error')
  }

  const copyCode = async (shipment) => {
    const copied = await copyText(shipment.code)
    toast?.showToast(copied ? `Clave ${shipment.code} copiada.` : `No se pudo copiar la clave ${shipment.code}.`, copied ? 'success' : 'error')
  }

  return (
    <section aria-labelledby="shipments-title" className="space-y-5">
      <SectionHeader
        id="shipments-title"
        title="Envíos por agencia"
        description="Registra el envío con empresa de cargo, un solo destino, persona que recibe y dirección de agencia opcional. Para Shalom puedes elegir la agencia desde su directorio referencial. Cada envío recibe una clave aleatoria de 4 dígitos que no se puede editar; los entregados se eliminan automáticamente 60 minutos después."
      >
        <button type="button" onClick={() => load()} disabled={loading} className="btn-secondary inline-flex items-center gap-2">
          <RefreshCw size={14} /> Actualizar
        </button>
      </SectionHeader>

      {error && (
        <p role="alert" className="rounded-lg bg-red-50 p-4 text-sm text-red-800 dark:bg-red-950 dark:text-red-200">
          {error} <button type="button" onClick={() => load()} className="font-semibold underline">Reintentar</button>
        </p>
      )}

      <section className="card-surface p-5">
          <div className="mb-4 flex items-center gap-2">
            <PackagePlus className="h-5 w-5 text-route" />
            <h2 className="font-display text-lg font-bold text-ink dark:text-paper">Registrar envío</h2>
          </div>
          <form onSubmit={submitShipment} className="space-y-4">
            <Field label="Empresa de cargo">
              <select
                aria-label="Empresa de cargo"
                className="input-tr"
                value={form.companyId}
                onChange={(event) => changeCompany(event.target.value)}
                disabled={busy || !companies.length}
              >
                {!companies.length && <option value="">Sin empresas guardadas</option>}
                {companies.map((company) => <option key={company.id} value={company.id}>{company.name}</option>)}
              </select>
            </Field>

            {lastCreated && (
              <div role="status" aria-live="polite" className="rounded-xl2 border border-emerald-300 bg-emerald-50 p-3 text-emerald-950 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-100">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold uppercase tracking-wide">Envío registrado · {lastCreated.companyName}</p>
                    <p className="truncate text-sm font-medium">{lastCreated.recipientName}</p>
                  </div>
                  <ShipmentCode shipment={lastCreated} revealed onCopy={() => copyCode(lastCreated)} />
                </div>
                <p className="mt-2 text-xs opacity-80">Clave de 4 dígitos generada automáticamente. No se puede cambiar.</p>
              </div>
            )}

            <div className="rounded-xl2 border border-paper-line bg-paper p-3 dark:border-night-line dark:bg-night">
              <p className="mb-2 text-xs font-semibold text-ink-soft dark:text-paper/60">Agregar empresa de cargo</p>
              <div className="flex flex-wrap gap-2">
                <input
                  aria-label="Nueva empresa de cargo"
                  className="input-tr min-w-0 flex-1"
                  value={companyName}
                  onChange={(event) => setCompanyName(event.target.value)}
                  onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); void addCompany() } }}
                  placeholder="Ej. Olva Courier"
                  maxLength={80}
                  autoComplete="off"
                />
                <button type="button" className="btn-secondary" onClick={() => void addCompany()} disabled={companyBusy || !companyName.trim()}>
                  {companyBusy ? 'Guardando…' : 'Agregar empresa'}
                </button>
              </div>
              {companies.length === 0 ? (
                <p className="mt-2 text-xs text-ink-soft dark:text-paper/60">Aún no hay empresas guardadas. Agrega una para poder registrar envíos.</p>
              ) : (
                <div className="mt-2 flex flex-wrap gap-2" aria-label="Empresas de cargo guardadas">
                  {companies.map((company) => (
                    <span key={company.id} className="inline-flex items-center gap-1 rounded-full border border-paper-line bg-white px-2.5 py-1 text-xs text-ink dark:border-night-line dark:bg-night-surface dark:text-paper">
                      {company.name}
                      <button type="button" onClick={() => removeCompany(company)} aria-label={`Quitar ${company.name}`} className="rounded p-0.5 text-signal-red hover:bg-signal-red/10">
                        <Trash2 size={12} />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>

            {isShalom && (
              <div className="rounded-xl2 border border-paper-line bg-paper p-3 dark:border-night-line dark:bg-night">
                <div className="mb-3 flex items-start gap-2 text-xs text-ink-soft dark:text-paper/60">
                  <Search className="mt-0.5 h-4 w-4 shrink-0 text-route" />
                  <p>
                    Directorio referencial de agencias Shalom en todo el Perú (portal oficial). Elige una para completar el destino y la dirección; verifica la dirección antes de despachar.
                  </p>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Buscar agencia Shalom">
                    <input
                      className="input-tr"
                      value={agencyQuery}
                      onChange={(event) => setAgencyQuery(event.target.value)}
                      placeholder="Departamento, provincia, distrito o agencia"
                    />
                  </Field>
                  <Field label="Agencia Shalom de destino (opcional)">
                    <select
                      aria-label="Agencia Shalom de destino (opcional)"
                      className="input-tr"
                      value={selectedAgencyId}
                      onChange={(event) => pickAgency(event.target.value)}
                    >
                      <option value="">— Elegir agencia ({filteredAgencies.length}) —</option>
                      {filteredAgencies.map((agency) => (
                        <option key={agency.id} value={agency.id}>
                          {agency.department} · {agency.province} · {agency.district} — {agency.name}
                        </option>
                      ))}
                    </select>
                  </Field>
                </div>
                {agencyQuery.trim() && filteredAgencies.length === 0 && (
                  <p className="mt-2 text-xs text-signal-red">No hay agencias que coincidan con esa búsqueda.</p>
                )}
              </div>
            )}

            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Nombre de quien recibe" className="sm:col-span-2">
                <input
                  required
                  maxLength={120}
                  className="input-tr"
                  value={form.recipientName}
                  onChange={(event) => patchForm('recipientName', event.target.value)}
                  placeholder="Nombre y apellido de quien recibe"
                />
              </Field>
              <Field label="Destino" className="sm:col-span-2">
                <input
                  required
                  maxLength={180}
                  className="input-tr"
                  value={form.destination}
                  onChange={(event) => patchForm('destination', event.target.value)}
                  placeholder="Departamento, provincia, distrito o agencia de destino"
                />
              </Field>
              <Field label="Dirección de la agencia (opcional)" className="sm:col-span-2">
                <input
                  maxLength={240}
                  className="input-tr"
                  value={form.agencyAddress}
                  onChange={(event) => patchForm('agencyAddress', event.target.value)}
                  placeholder="Opcional: se completa al elegir una agencia Shalom"
                />
              </Field>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <button type="submit" className="btn-primary" disabled={busy || !companies.length || !form.companyId}>
                {busy ? 'Registrando…' : 'Registrar envío'}
              </button>
              <p className="text-xs text-ink-soft dark:text-paper/50">La clave de 4 dígitos se genera automáticamente y no se puede cambiar.</p>
            </div>
          </form>
        </section>

      <section className="card-surface overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 p-5 pb-3">
          <h2 className="font-display text-lg font-bold text-ink dark:text-paper">
            Pendientes <span className="ml-1 rounded-full bg-route-soft px-2 py-0.5 text-xs text-route dark:bg-route-softDark">{pending.length}</span>
          </h2>
          <p className="text-xs text-ink-soft dark:text-paper/50">Historial de envíos aún no entregados.</p>
        </div>
        {loading ? (
          <p role="status" className="px-5 pb-5 text-sm text-ink-soft dark:text-paper/60">Cargando envíos…</p>
        ) : error && pending.length === 0 ? (
          <p className="px-5 pb-5 text-sm text-ink-soft dark:text-paper/60">No se pudo cargar el historial de pendientes.</p>
        ) : pending.length === 0 ? (
          <div className="px-5 pb-5"><EmptyRow>No hay envíos pendientes.</EmptyRow></div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[880px] text-left">
              <thead>
                <tr className="border-b border-paper-line bg-paper text-xs uppercase tracking-wide text-ink-soft dark:border-night-line dark:bg-night dark:text-paper/50">
                  {['Empresa y clave', 'Destinatario', 'Destino', 'Dirección de agencia', 'Registrado', 'Acción'].map((label) => (
                    <th key={label} className="px-4 py-2.5 font-medium">{label}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {pending.map((shipment) => (
                  <ShipmentRow
                    key={shipment.id}
                    shipment={shipment}
                    revealed={revealed.has(shipment.id)}
                    onReveal={() => revealAndCopy(shipment)}
                    onCopy={() => copyCode(shipment)}
                    onDeliver={markDelivered}
                    deliveringId={deliveringId}
                  />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {delivered.length > 0 && (
        <section className="card-surface overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 p-5 pb-3">
            <h2 className="font-display text-lg font-bold text-ink dark:text-paper">
              Entregados recientes <span className="ml-1 rounded-full bg-route-soft px-2 py-0.5 text-xs text-route dark:bg-route-softDark">{delivered.length}</span>
            </h2>
            <p className="text-xs text-ink-soft dark:text-paper/50">Se eliminan automáticamente 60 minutos después de marcarlos como entregados.</p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[980px] text-left">
              <thead>
                <tr className="border-b border-paper-line bg-paper text-xs uppercase tracking-wide text-ink-soft dark:border-night-line dark:bg-night dark:text-paper/50">
                  {['Empresa y clave', 'Destinatario', 'Destino', 'Dirección de agencia', 'Registrado', 'Entregado', 'Eliminación'].map((label) => (
                    <th key={label} className="px-4 py-2.5 font-medium">{label}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {delivered.map((shipment) => (
                  <ShipmentRow
                    key={shipment.id}
                    shipment={shipment}
                    deliveredRow
                    revealed={revealed.has(shipment.id)}
                    onReveal={() => revealAndCopy(shipment)}
                    onCopy={() => copyCode(shipment)}
                  />
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </section>
  )
}
