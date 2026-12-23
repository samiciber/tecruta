import React, { useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { Copy, KeyRound, PackagePlus, Pencil, RefreshCw, Search, Trash2, Truck } from 'lucide-react'
import { api } from '../../services/api.js'
import { useAuth } from '../../hooks/useAuth.js'
import { ToastContext } from '../../components/ui/ToastProvider.jsx'
import { EmptyRow, Field, SectionHeader } from '../../components/admin/adminUi.jsx'
import { SHALOM_AGENCIES } from '../../data/shalomAgencies.js'
import UbigeoSelector from '../../components/checkout/UbigeoSelector.jsx'
import { documentConsultLabel, externalLookupFailureMessage, externalLookupSuccessMessage } from '../../utils/documentLookupFeedback.js'
import { isValidPersonName, isValidPhone, PERSON_NAME_ERROR, PERSON_NAME_HELP, PHONE_ERROR, PHONE_HELP, sanitizePersonName, sanitizePhoneInput } from '../../utils/fieldValidation.js'

const isShalomCompany = (name) => /shalom/i.test(name || '')
const emptyCustomer = { id: '', document: '', name: '', phone: '', address: '', email: '', department: '', province: '', district: '' }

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

function ShipmentRow({ shipment, deliveredRow = false, revealed, onReveal, onCopy, onDeliver, onEdit = () => {}, deliveringId }) {
  return (
    <tr className="border-b border-paper-line last:border-0 dark:border-night-line">
      <td className="px-4 py-3 text-sm font-medium text-ink dark:text-paper">{shipment.companyName}</td>
      <td className="px-4 py-3 text-sm text-ink dark:text-paper">{shipment.recipientName}</td>
      <td className="max-w-[280px] break-words px-4 py-3 text-sm text-ink dark:text-paper">{shipment.destination}</td>
      <td className="max-w-[280px] break-words px-4 py-3 text-sm text-ink-soft dark:text-paper/70">{shipment.agencyAddress || '—'}</td>
      <td className="px-4 py-3">
        <ShipmentCode shipment={shipment} revealed={revealed} onReveal={onReveal} onCopy={onCopy} />
      </td>
      <td className="whitespace-nowrap px-4 py-3 text-xs text-ink-soft dark:text-paper/60">{formatLima(shipment.createdAt)}</td>
      {deliveredRow ? (
        <>
          <td className="whitespace-nowrap px-4 py-3 text-xs text-ink-soft dark:text-paper/60">{formatLima(shipment.deliveredAt)}</td>
          <td className="whitespace-nowrap px-4 py-3 text-xs font-medium text-signal-amber">Se elimina en {minutesLeft(shipment.deleteAt)} min</td>
        </>
      ) : (
        <td className="px-4 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={deliveringId === shipment.id}
              onClick={() => onEdit(shipment)}
              aria-label={`Editar envío de ${shipment.recipientName}`}
              className="btn-secondary inline-flex items-center gap-1 px-3 py-1.5 text-xs"
            >
              <Pencil size={13} /> Editar
            </button>
            <button
              type="button"
              disabled={deliveringId === shipment.id}
              onClick={() => onDeliver(shipment)}
              aria-label={`Marcar entregado el envío de ${shipment.recipientName}`}
              className="btn-primary px-3 py-1.5 text-xs"
            >
              {deliveringId === shipment.id ? 'Guardando…' : 'Marcar entregado'}
            </button>
          </div>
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
  const [form, setForm] = useState({ companyId: '', isProvince: true, destination: '', agencyAddress: '' })
  const [customer, setCustomer] = useState(emptyCustomer)
  const [customerLookup, setCustomerLookup] = useState({ status: 'idle', message: '' })
  const [customerCreating, setCustomerCreating] = useState(false)
  const [savingCustomer, setSavingCustomer] = useState(false)
  const [companyName, setCompanyName] = useState('')
  const [agencyQuery, setAgencyQuery] = useState('')
  const [selectedAgencyId, setSelectedAgencyId] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [companyBusy, setCompanyBusy] = useState(false)
  const [companiesOpen, setCompaniesOpen] = useState(false)
  const [deliveringId, setDeliveringId] = useState(null)
  const [revealed, setRevealed] = useState(() => new Set())
  const [editing, setEditing] = useState(null)
  const [editForm, setEditForm] = useState(null)
  const [editBusy, setEditBusy] = useState(false)
  const [editError, setEditError] = useState('')

  const selectedCompany = companies.find((company) => company.id === form.companyId)
  const isShalom = isShalomCompany(selectedCompany?.name)
  const customerDocumentIsRuc = /^\d{11}$/.test(customer.document.trim())
  const consultLabel = documentConsultLabel(customer.document)
  const filteredAgencies = useMemo(() => {
    const query = agencyQuery.trim().toLowerCase()
    if (!query) return SHALOM_AGENCIES
    const filtered = SHALOM_AGENCIES.filter((agency) =>
      `${agency.department} ${agency.province} ${agency.district} ${agency.name} ${agency.address}`.toLowerCase().includes(query),
    )
    const selected = SHALOM_AGENCIES.find((agency) => String(agency.id) === String(selectedAgencyId))
    return selected && !filtered.some((agency) => agency.id === selected.id) ? [selected, ...filtered] : filtered
  }, [agencyQuery, selectedAgencyId])
  const latestKey = useMemo(() => {
    const rows = [...pending, ...delivered]
    return rows.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))[0] || null
  }, [pending, delivered])

  const load = useCallback(async ({ silent = false } = {}) => {
    try {
      const [shipments, nextCompanies] = await Promise.all([
        api.admin.getShipments(token),
        api.admin.getCourierCompanies(token),
      ])
      setPending(shipments.pending || [])
      setDelivered(shipments.delivered || [])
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
  useEffect(() => {
    if (!loading && companies.length === 0) setCompaniesOpen(true)
  }, [loading, companies.length])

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

  const changeCustomerDocument = (value) => {
    setCustomer({ ...emptyCustomer, document: value })
    setCustomerLookup({ status: 'idle', message: '' })
    setCustomerCreating(false)
  }

  const lookupCustomerByDocument = async ({ consultExternal = false } = {}) => {
    const document = customer.document.trim()
    const wasCreating = customerCreating
    if (!document) {
      toast?.showToast('Ingresa el DNI o documento del cliente.', 'info')
      return
    }
    setCustomerLookup({ status: 'searching', message: '' })
    try {
      const result = await api.pos.lookupCustomer(document, token, { external: consultExternal })
      const found = result.customer
      if (result.found && found && found.id) {
        setCustomer({ id: found.id, document: found.document, name: found.name, phone: found.phone || '', address: found.address || '', email: found.email || '', department: found.department || '', province: found.province || '', district: found.district || '' })
        const location = [found.department, found.province, found.district].filter(Boolean).join(' / ')
        if (location) setForm((current) => (current.destination?.trim() ? current : { ...current, destination: location }))
        setCustomerLookup({ status: 'found', message: 'Cliente encontrado en la base de datos.', configured: true })
        setCustomerCreating(false)
      } else if (consultExternal && result.found && found) {
        setCustomer({ id: '', document: found.document || document.toUpperCase(), name: found.name || '', phone: '', address: found.address || '', email: '', department: '', province: '', district: '' })
        setCustomerLookup({ status: 'provider', message: externalLookupSuccessMessage(found.document || document, result.source), configured: true })
        setCustomerCreating(true)
      } else {
        if (wasCreating) setCustomer((current) => ({ ...current, id: '', document: current.document.trim() ? current.document.toUpperCase() : document.toUpperCase() }))
        else setCustomer({ ...emptyCustomer, document: document.toUpperCase() })
        if (!consultExternal) {
          setCustomerLookup({ status: 'local-missing', message: 'No está registrado en tu base. Puedes agregarlo como nuevo cliente.' })
          setCustomerCreating(false)
        } else {
          setCustomerLookup({ status: 'missing', message: externalLookupFailureMessage(document, result.lookup), configured: result.lookup?.configured })
          setCustomerCreating(wasCreating)
        }
      }
    } catch (err) {
      setCustomerLookup({ status: 'idle', message: '' })
      toast?.showToast(err.message, 'error')
    }
  }

  const startNewCustomer = () => {
    setCustomerCreating(true)
    setCustomerLookup({ status: 'new', message: 'Completa los datos manualmente o pulsa Consultar para traerlos de RENIEC/SUNAT.' })
  }

  const cancelNewCustomer = () => {
    setCustomerCreating(false)
    setCustomer((current) => ({ ...emptyCustomer, document: current.document }))
    setCustomerLookup({ status: 'idle', message: '' })
  }

  const saveNewCustomer = async () => {
    if (!customer.document.trim()) {
      toast?.showToast('Ingresa el DNI o documento del cliente.', 'error')
      return
    }
    if (!customer.name.trim()) {
      toast?.showToast(customerDocumentIsRuc ? 'Ingresa la razón social del cliente.' : 'Ingresa el nombre del cliente.', 'error')
      return
    }
    if (!customerDocumentIsRuc && !isValidPersonName(customer.name)) {
      toast?.showToast(PERSON_NAME_ERROR, 'error')
      return
    }
    if (customer.phone.trim() && !isValidPhone(customer.phone)) {
      toast?.showToast(PHONE_ERROR, 'error')
      return
    }
    setSavingCustomer(true)
    try {
      const created = await api.pos.createCustomer({
        document: customer.document.trim(),
        name: customer.name.trim(),
        phone: customer.phone.trim() || null,
        address: customer.address.trim() || null,
        department: customer.department?.trim() || null,
        province: customer.province?.trim() || null,
        district: customer.district?.trim() || null,
        email: customer.email.trim() || null,
      }, token)
      setCustomer({ id: created.id, document: created.document, name: created.name, phone: created.phone || '', address: created.address || '', email: created.email || '', department: created.department || '', province: created.province || '', district: created.district || '' })
      const location = [created.department, created.province, created.district].filter(Boolean).join(' / ')
      if (location) setForm((current) => (current.destination?.trim() ? current : { ...current, destination: location }))
      setCustomerLookup({ status: 'found', message: 'Cliente registrado en la base de datos.' })
      setCustomerCreating(false)
      toast?.showToast('Cliente registrado.', 'success')
    } catch (err) {
      if (err.status === 409) {
        await lookupCustomerByDocument()
      } else {
        toast?.showToast(err.message, 'error')
      }
    } finally {
      setSavingCustomer(false)
    }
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
      setCompaniesOpen(false)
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
    if (!customer.id) {
      toast?.showToast('Busca o agrega el cliente por DNI para registrar el envío.', 'error')
      return
    }
    setBusy(true)
    try {
      const selectedAgency = SHALOM_AGENCIES.find((agency) => String(agency.id) === String(selectedAgencyId))
      const basePayload = {
        companyId: form.companyId,
        recipientName: customer.name.trim(),
        destination: form.destination,
        agencyAddress: form.agencyAddress || null,
      }
      const payload = {
        ...basePayload,
        customerId: customer.id,
        isProvince: form.isProvince,
        recipientDocument: customer.document.trim() || null,
        recipientPhone: customer.phone.trim() || null,
        recipientAddress: customer.address.trim() || null,
        recipientEmail: customer.email.trim() || null,
        ...(selectedAgency ? { department: selectedAgency.department, province: selectedAgency.province, district: selectedAgency.district } : {}),
      }
      let created
      try {
        created = await api.admin.createShipment(payload, token)
      } catch (error) {
        // Compatibilidad temporal con una API anterior que aún no conoce cliente ni ubigeo.
        if (!/customerId|department|province|district|isProvince|recipientDocument|recipientPhone|recipientAddress|recipientEmail|Llaves desconocidas/i.test(error.message || '')) throw error
        created = await api.admin.createShipment(basePayload, token)
      }
      setPending((current) => [created, ...current])
      setRevealed((current) => new Set(current).add(created.id))
      setForm((current) => ({ ...current, isProvince: true, destination: '', agencyAddress: '' }))
      setCustomer(emptyCustomer)
      setCustomerLookup({ status: 'idle', message: '' })
      setCustomerCreating(false)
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
      if (editing?.id === shipment.id) {
        setEditing(null)
        setEditForm(null)
        setEditError('')
      }
      toast?.showToast('Envío marcado como entregado. Se eliminará en 60 minutos.', 'success')
    } catch (err) {
      toast?.showToast(err.message, 'error')
    } finally {
      setDeliveringId(null)
    }
  }

  const startEdit = (shipment) => {
    setEditing(shipment)
    setEditError('')
    setEditForm({
      companyId: companies.some((company) => company.id === shipment.companyId) ? shipment.companyId : '',
      recipientName: shipment.recipientName || '',
      recipientDocument: shipment.recipientDocument || '',
      recipientPhone: shipment.recipientPhone || '',
      recipientAddress: shipment.recipientAddress || '',
      recipientEmail: shipment.recipientEmail || '',
      isProvince: shipment.isProvince !== false,
      department: shipment.department || '',
      province: shipment.province || '',
      district: shipment.district || '',
      destination: shipment.destination || '',
      agencyAddress: shipment.agencyAddress || '',
    })
    window.setTimeout(() => document.getElementById('editar-envio')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50)
  }

  const patchEdit = (field, value) => setEditForm((current) => ({ ...current, [field]: value }))

  const changeEditUbigeo = (ubigeo) => {
    setEditForm((current) => {
      const previousAuto = [current.department, current.province, current.district].filter(Boolean).join(' / ')
      const nextAuto = [ubigeo.departamento, ubigeo.provincia, ubigeo.distrito].filter(Boolean).join(' / ')
      const hasCustomDestination = current.destination.trim() && current.destination.trim() !== previousAuto
      return {
        ...current,
        department: ubigeo.departamento || '',
        province: ubigeo.provincia || '',
        district: ubigeo.distrito || '',
        destination: hasCustomDestination ? current.destination : nextAuto,
      }
    })
  }

  const cancelEdit = () => {
    setEditing(null)
    setEditForm(null)
    setEditError('')
  }

  const saveEdit = async (event) => {
    event.preventDefault()
    if (!editing || !editForm || editBusy) return
    if (!editForm.recipientName.trim()) {
      toast?.showToast('Ingresa el nombre de quien recibe.', 'error')
      return
    }
    const editRecipientIsRuc = /^\d{11}$/.test((editForm.recipientDocument || '').trim())
    if (!editRecipientIsRuc && !isValidPersonName(editForm.recipientName)) {
      toast?.showToast(PERSON_NAME_ERROR, 'error')
      return
    }
    if (editForm.recipientPhone.trim() && !isValidPhone(editForm.recipientPhone)) {
      toast?.showToast(PHONE_ERROR, 'error')
      return
    }
    if (!editForm.destination.trim()) {
      toast?.showToast('Ingresa el destino.', 'error')
      return
    }
    setEditBusy(true)
    setEditError('')
    try {
      const payload = {
        recipientName: editForm.recipientName.trim(),
        recipientDocument: editForm.recipientDocument.trim() || null,
        recipientPhone: editForm.recipientPhone.trim() || null,
        recipientAddress: editForm.recipientAddress.trim() || null,
        recipientEmail: editForm.recipientEmail.trim() || null,
        isProvince: editForm.isProvince,
        department: editForm.department || null,
        province: editForm.province || null,
        district: editForm.district || null,
        destination: editForm.destination.trim(),
        agencyAddress: editForm.agencyAddress.trim() || null,
      }
      if (editForm.companyId) payload.companyId = editForm.companyId
      const updated = await api.admin.updateShipment(editing.id, payload, token)
      setPending((current) => current.map((row) => (row.id === updated.id ? updated : row)))
      setEditing(null)
      setEditForm(null)
      toast?.showToast('Envío actualizado y guardado en la base de datos.', 'success')
    } catch (err) {
      setEditError(err.message)
      toast?.showToast(err.message, 'error')
    } finally {
      setEditBusy(false)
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
        description="Registra el envío con empresa de cargo, cliente por DNI, un solo destino y dirección de agencia opcional. Si el DNI ya está registrado se cargan sus datos; si no, puedes agregarlo como nuevo cliente. Para Shalom puedes elegir la agencia desde su directorio referencial. Cada envío recibe una clave aleatoria de 4 dígitos que no se puede editar; los entregados se eliminan automáticamente 60 minutos después."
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

      <details
        open={companiesOpen}
        onToggle={(event) => setCompaniesOpen(event.currentTarget.open)}
        className="card-surface p-4"
      >
        <summary className="flex cursor-pointer items-center gap-2 text-sm font-semibold text-ink dark:text-paper">
          <Truck size={16} className="text-route" /> Empresas de cargo
          <span className="font-normal text-ink-soft dark:text-paper/60">(agregar o quitar)</span>
        </summary>
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          <form onSubmit={addCompany} className="flex flex-wrap gap-2">
            <input
              aria-label="Nueva empresa de cargo"
              className="input-tr min-w-0 flex-1"
              value={companyName}
              onChange={(event) => setCompanyName(event.target.value)}
              placeholder="Ej. Olva Courier"
              maxLength={80}
              autoComplete="off"
            />
            <button type="submit" className="btn-secondary" disabled={companyBusy || !companyName.trim()}>
              {companyBusy ? 'Guardando…' : 'Guardar'}
            </button>
          </form>
          {companies.length === 0 ? (
            <p className="text-sm text-ink-soft dark:text-paper/60">Aún no hay empresas guardadas. Agrega una para poder registrar envíos.</p>
          ) : (
            <ul className="divide-y divide-paper-line rounded-xl2 border border-paper-line dark:divide-night-line dark:border-night-line">
              {companies.map((company) => (
                <li key={company.id} className="flex items-center justify-between gap-2 px-3 py-2 text-sm text-ink dark:text-paper">
                  <span className="truncate">{company.name}</span>
                  <button
                    type="button"
                    onClick={() => removeCompany(company)}
                    aria-label={`Quitar ${company.name}`}
                    className="rounded p-1.5 text-signal-red hover:bg-signal-red/10"
                  >
                    <Trash2 size={15} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </details>

      <section className="card-surface p-5">
        <div className="mb-4 flex items-center gap-2">
          <PackagePlus className="h-5 w-5 text-route" />
          <h2 className="font-display text-lg font-bold text-ink dark:text-paper">Registrar envío</h2>
        </div>
        <form onSubmit={submitShipment} className="space-y-5">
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

          <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(280px,0.55fr)] lg:items-start">
            <div className="space-y-4">
              <section className="rounded-xl2 border border-paper-line p-4 dark:border-night-line">
                <h3 className="text-sm font-semibold text-ink dark:text-paper">Cliente (quien recibe)</h3>
                <p className="mt-1 text-xs text-ink-soft dark:text-paper/60">
                  Escribe el DNI o RUC y pulsa Agregar. Si ya existe en tu base, se cargan sus datos; si no, podrás agregarlo y consultar RENIEC/SUNAT.
                </p>
                <div className="mt-3 flex flex-wrap items-end gap-2">
                  <label className="flex min-w-[180px] flex-1 flex-col gap-1 text-xs">
                    <span className="font-medium text-ink-soft dark:text-paper/60">DNI / Documento</span>
                    <input
                      aria-label="DNI del cliente"
                      className="input-tr font-mono"
                      value={customer.document}
                      maxLength={40}
                      disabled={busy || Boolean(customer.id)}
                      onChange={(event) => changeCustomerDocument(event.target.value)}
                      onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); void lookupCustomerByDocument() } }}
                      placeholder="DNI o documento"
                      autoComplete="off"
                    />
                  </label>
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => void lookupCustomerByDocument()}
                    disabled={busy || Boolean(customer.id) || customerCreating || !customer.document.trim() || customerLookup.status === 'searching'}
                  >
                    {customerLookup.status === 'searching' ? 'Buscando…' : 'Agregar cliente'}
                  </button>
                  {customer.id && (
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={() => { setCustomer(emptyCustomer); setCustomerLookup({ status: 'idle', message: '' }); setCustomerCreating(false) }}
                    >
                      Buscar otro
                    </button>
                  )}
                </div>
                {customerLookup.status === 'found' && customer.id && (
                  <div className="mt-3 rounded-xl border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-950 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-100">
                    <p className="font-semibold">Cliente registrado: {customer.name}</p>
                    <p className="mt-1 text-xs">{customerDocumentIsRuc ? 'RUC' : 'DNI'} {customer.document}{customer.phone ? ` · Tel. ${customer.phone}` : ''}{customer.email ? ` · ${customer.email}` : ''}</p>
                    {(customer.department || customer.province || customer.district) && <p className="mt-1 text-xs">{[customer.department, customer.province, customer.district].filter(Boolean).join(' / ')}</p>}
                    {customer.address && <p className="mt-1 text-xs">Dirección: {customer.address}</p>}
                  </div>
                )}
                {['missing', 'local-missing'].includes(customerLookup.status) && !customerCreating && (
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100">
                    <span>{customerLookup.message || 'No se encontró un cliente con ese DNI.'}</span>
                    <button type="button" className="btn-primary px-3 py-1.5 text-xs" onClick={() => startNewCustomer()}>
                      Agregar nuevo cliente
                    </button>
                  </div>
                )}
                {customerCreating && (
                  <div className="mt-3 grid gap-3 sm:grid-cols-2">
                    {customerLookup.message && (
                      <div className={`rounded-xl border p-3 text-xs sm:col-span-2 ${customerLookup.status === 'missing' ? 'border-amber-300 bg-amber-50 text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100' : 'border-sky-300 bg-sky-50 text-sky-950 dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-100'}`}>
                        {customerLookup.message}
                      </div>
                    )}
                    <Field label={customerDocumentIsRuc ? 'Razón social' : 'Nombre del cliente'}>
                      <input
                        aria-label={customerDocumentIsRuc ? 'Razón social del cliente' : 'Nombre del cliente'}
                        className="input-tr"
                        value={customer.name}
                        maxLength={120}
                        title={customerDocumentIsRuc ? undefined : PERSON_NAME_HELP}
                        onChange={(event) => setCustomer((current) => ({ ...current, name: customerDocumentIsRuc ? event.target.value : sanitizePersonName(event.target.value) }))}
                        placeholder={customerDocumentIsRuc ? 'Razón social' : 'Nombre y apellido'}
                      />
                      {!customerDocumentIsRuc && <small className="text-[11px] font-normal text-ink-soft dark:text-paper/60">{PERSON_NAME_HELP}</small>}
                    </Field>
                    <Field label="Teléfono (celular)">
                      <input
                        aria-label="Teléfono del cliente"
                        className="input-tr"
                        inputMode="tel"
                        value={customer.phone}
                        maxLength={20}
                        title={PHONE_HELP}
                        onChange={(event) => setCustomer((current) => ({ ...current, phone: sanitizePhoneInput(event.target.value) }))}
                        placeholder="999888777 o +51 999888777"
                      />
                      <small className="text-[11px] font-normal text-ink-soft dark:text-paper/60">{PHONE_HELP}</small>
                    </Field>
                    <Field label="Dirección exacta (opcional)" className="sm:col-span-2">
                      <input
                        aria-label="Dirección del cliente"
                        className="input-tr"
                        value={customer.address}
                        maxLength={240}
                        onChange={(event) => setCustomer((current) => ({ ...current, address: event.target.value }))}
                        placeholder="Calle, número, referencia"
                      />
                    </Field>
                    <div className="sm:col-span-2">
                      <p className="mb-1 text-xs font-medium text-ink-soft dark:text-paper/60">Departamento, provincia y distrito (opcional)</p>
                      <UbigeoSelector
                        value={{ departamento: customer.department || '', provincia: customer.province || '', distrito: customer.district || '' }}
                        onChange={(ubigeo) => setCustomer((current) => ({ ...current, department: ubigeo.departamento || '', province: ubigeo.provincia || '', district: ubigeo.distrito || '' }))}
                        required={false}
                      />
                    </div>
                    <Field label="Correo (opcional)" className="sm:col-span-2">
                      <input
                        aria-label="Correo del cliente"
                        type="email"
                        className="input-tr"
                        value={customer.email}
                        maxLength={120}
                        onChange={(event) => setCustomer((current) => ({ ...current, email: event.target.value }))}
                        placeholder="correo@ejemplo.com"
                      />
                    </Field>
                    <div className="flex flex-wrap gap-2 sm:col-span-2">
                      {customerLookup.status !== 'provider' && (
                        <button type="button" className="btn-secondary" onClick={() => void lookupCustomerByDocument({ consultExternal: true })} disabled={customerLookup.status === 'searching' || !customer.document.trim()}>
                          {customerLookup.status === 'searching' ? 'Consultando…' : consultLabel}
                        </button>
                      )}
                      <button type="button" className="btn-primary" onClick={() => void saveNewCustomer()} disabled={savingCustomer}>
                        {savingCustomer ? 'Guardando…' : 'Guardar cliente'}
                      </button>
                      <button type="button" className="btn-secondary" onClick={() => cancelNewCustomer()}>
                        Cancelar
                      </button>
                    </div>
                  </div>
                )}
              </section>
              <label className="flex items-center gap-2 text-sm text-ink dark:text-paper">
                <input type="checkbox" checked={form.isProvince} onChange={(event) => patchForm('isProvince', event.target.checked)} className="h-4 w-4" />
                Envío a provincia
              </label>
              <Field label="Destino">
                <input
                  required
                  maxLength={180}
                  className="input-tr"
                  value={form.destination}
                  onChange={(event) => patchForm('destination', event.target.value)}
                  placeholder="Departamento, provincia, distrito o agencia de destino"
                />
              </Field>
              <Field label="Dirección de la agencia (opcional)">
                <input
                  maxLength={240}
                  className="input-tr"
                  value={form.agencyAddress}
                  onChange={(event) => patchForm('agencyAddress', event.target.value)}
                  placeholder="Opcional: se completa al elegir una agencia Shalom"
                />
              </Field>
              <div className="flex flex-wrap items-center gap-3">
                <button type="submit" className="btn-primary" disabled={busy || !companies.length || !form.companyId || !customer.id}>
                  {busy ? 'Registrando…' : 'Registrar envío'}
                </button>
                <p className="text-xs text-ink-soft dark:text-paper/50">La clave de 4 dígitos se genera automáticamente y no se puede cambiar.</p>
              </div>
            </div>

            <section role="status" aria-live="polite" className="rounded-xl2 border border-dashed border-emerald-300 bg-emerald-50 p-5 text-emerald-950 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-100">
              <p className="text-sm font-semibold text-emerald-900/70 dark:text-emerald-200/70">Última clave</p>
              {latestKey ? (
                <>
                  <p className="my-3 font-mono text-4xl font-bold tracking-[0.3em] text-ink dark:text-paper">{latestKey.code}</p>
                  <button type="button" onClick={() => copyCode(latestKey)} className="btn-secondary inline-flex items-center gap-2">
                    <Copy size={15} /> Copiar al portapapeles
                  </button>
                </>
              ) : (
                <p className="mt-3 text-sm text-emerald-900/70 dark:text-emerald-200/70">Registra un envío para mostrar aquí su clave de 4 dígitos.</p>
              )}
            </section>
          </div>
        </form>
      </section>

      {editing && editForm && (
        <section id="editar-envio" className="card-surface p-5">
          <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Pencil className="h-5 w-5 text-route" />
              <h2 className="font-display text-lg font-bold text-ink dark:text-paper">Editar envío</h2>
            </div>
            <span className="rounded-lg bg-slate-900 px-3 py-1.5 font-mono text-sm font-bold tracking-[0.3em] text-white dark:bg-slate-100 dark:text-slate-900">
              {editing.code}
            </span>
          </div>
          <p className="mb-4 text-xs text-ink-soft dark:text-paper/60">
            Cambia empresa, destinatario, provincia, distrito, destino o dirección de agencia. La clave de 4 dígitos no se puede cambiar. Los cambios se guardan en este envío.
          </p>
          <form onSubmit={saveEdit} className="space-y-4">
            <div className="grid gap-4 md:grid-cols-2">
              <Field label="Empresa de cargo">
                <select aria-label="Empresa de cargo" className="input-tr" value={editForm.companyId} onChange={(event) => patchEdit('companyId', event.target.value)} disabled={editBusy}>
                  {!editForm.companyId && <option value="">Mantener {editing.companyName}</option>}
                  {companies.map((company) => <option key={company.id} value={company.id}>{company.name}</option>)}
                </select>
              </Field>
              <Field label="Nombre de quien recibe">
                <input aria-label="Nombre de quien recibe el envío" className="input-tr" maxLength={120} title={PERSON_NAME_HELP} value={editForm.recipientName} onChange={(event) => patchEdit('recipientName', /^\d{11}$/.test((editForm.recipientDocument || '').trim()) ? event.target.value : sanitizePersonName(event.target.value))} disabled={editBusy} placeholder="Nombre y apellido" />
              </Field>
              <Field label="DNI / Documento">
                <input aria-label="DNI o documento del envío" className="input-tr" maxLength={40} value={editForm.recipientDocument} onChange={(event) => patchEdit('recipientDocument', event.target.value)} disabled={editBusy} placeholder="DNI o documento" />
              </Field>
              <Field label="Teléfono">
                <input aria-label="Teléfono del envío" className="input-tr" inputMode="tel" maxLength={20} title={PHONE_HELP} value={editForm.recipientPhone} onChange={(event) => patchEdit('recipientPhone', sanitizePhoneInput(event.target.value))} disabled={editBusy} placeholder="999888777 o +51 999888777" />
              </Field>
              <Field label="Dirección del cliente (opcional)" className="md:col-span-2">
                <input aria-label="Dirección del envío" className="input-tr" maxLength={240} value={editForm.recipientAddress} onChange={(event) => patchEdit('recipientAddress', event.target.value)} disabled={editBusy} placeholder="Dirección de entrega o referencia" />
              </Field>
              <Field label="Correo (opcional)" className="md:col-span-2">
                <input aria-label="Correo del envío" type="email" className="input-tr" maxLength={120} value={editForm.recipientEmail} onChange={(event) => patchEdit('recipientEmail', event.target.value)} disabled={editBusy} placeholder="correo@ejemplo.com" />
              </Field>
            </div>
            <label className="flex items-center gap-2 text-sm text-ink dark:text-paper">
              <input type="checkbox" checked={editForm.isProvince} onChange={(event) => patchEdit('isProvince', event.target.checked)} className="h-4 w-4" disabled={editBusy} />
              Envío a provincia
            </label>
            <div>
              <p className="mb-2 text-xs font-medium text-ink-soft dark:text-paper/60">Departamento, provincia y distrito (opcional)</p>
              <UbigeoSelector
                value={{ departamento: editForm.department, provincia: editForm.province, distrito: editForm.district }}
                onChange={changeEditUbigeo}
                required={false}
              />
            </div>
            <div className="grid gap-4 md:grid-cols-2">
              <Field label="Destino">
                <input aria-label="Destino del envío" className="input-tr" maxLength={180} value={editForm.destination} onChange={(event) => patchEdit('destination', event.target.value)} disabled={editBusy} placeholder="Departamento, provincia, distrito o agencia de destino" />
              </Field>
              <Field label="Dirección de la agencia (opcional)">
                <input aria-label="Dirección de agencia del envío" className="input-tr" maxLength={240} value={editForm.agencyAddress} onChange={(event) => patchEdit('agencyAddress', event.target.value)} disabled={editBusy} placeholder="Opcional" />
              </Field>
            </div>
            {editError && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800 dark:bg-red-950 dark:text-red-200">{editError}</p>}
            <div className="flex flex-wrap items-center gap-2">
              <button type="submit" className="btn-primary" disabled={editBusy}>{editBusy ? 'Guardando…' : 'Guardar cambios'}</button>
              <button type="button" className="btn-secondary" onClick={cancelEdit} disabled={editBusy}>Cancelar</button>
              <p className="text-xs text-ink-soft dark:text-paper/50">La clave {editing.code} no se puede cambiar.</p>
            </div>
          </form>
        </section>
      )}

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
            <table className="w-full min-w-[980px] text-left">
              <thead>
                <tr className="border-b border-paper-line bg-paper text-xs uppercase tracking-wide text-ink-soft dark:border-night-line dark:bg-night dark:text-paper/50">
                  {['Empresa', 'Destinatario', 'Destino', 'Dirección de agencia', 'Clave', 'Registrado', 'Acción'].map((label) => (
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
                    onEdit={startEdit}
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
            <table className="w-full min-w-[1100px] text-left">
              <thead>
                <tr className="border-b border-paper-line bg-paper text-xs uppercase tracking-wide text-ink-soft dark:border-night-line dark:bg-night dark:text-paper/50">
                  {['Empresa', 'Destinatario', 'Destino', 'Dirección de agencia', 'Clave', 'Registrado', 'Entregado', 'Eliminación'].map((label) => (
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
