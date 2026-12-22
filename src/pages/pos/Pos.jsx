import React, { useCallback, useEffect, useRef, useState } from 'react'
import { Link, Navigate, NavLink, useLocation, useNavigate } from 'react-router-dom'
import { BarChart3, Barcode, Camera, CheckCircle2, Copy, CreditCard, Download, FlaskConical, Package, Plus, Printer, RefreshCw, Search, ShoppingBag, Trash2, Truck } from 'lucide-react'
import { useAuth } from '../../hooks/useAuth.js'
import { api } from '../../services/api.js'
import { documentConsultLabel, externalLookupFailureMessage, externalLookupSuccessMessage } from '../../utils/documentLookupFeedback.js'
import { cents, amount, returnCents } from '../../utils/posMoney.js'
import { printPosTicket, methodLabel } from './posTicket.js'
import SessionUnavailable from '../../components/auth/SessionUnavailable.jsx'
import WorkspaceShell from '../../components/admin/WorkspaceShell.jsx'
import './pos.css'
import WebOrdersQueue from './WebOrdersQueue.jsx'
import CameraScanner from './CameraScanner.jsx'
import UbigeoSelector from '../../components/checkout/UbigeoSelector.jsx'
import { clearAttempt, clearDraft, draftExpired, readAttempt, readDraft, saveAttempt, saveDraft, withOperationLock } from '../../utils/posRecovery.js'
import { useWorkspacePreference, useWorkspaceScroll } from '../../hooks/useWorkspaceMemory.js'
import { STORE_ORIGIN } from '../../app/urls.js'
import { storeConfig } from '../../config/storeConfig.js'

const safe = value => { try { return cents(String(value || '0')) } catch { return 0n } }
const sol = value => `S/ ${Number(value || 0).toFixed(2)}`
const date = value => value ? new Date(value).toLocaleString('es-PE', { timeZone: 'America/Lima' }) : '—'
const statusLabel = { PENDING: 'Pago pendiente', CONFIRMED: 'Confirmada', CANCELLED: 'Pendiente cancelada', RETURNED: 'Devuelta', VOIDED: 'Anulada' }
const reportLabels = { id: 'Referencia', saleId: 'Venta', userId: 'Responsable', orderId: 'Pedido web', fecha: 'Fecha (Lima)', status: 'Estado', customer: 'Cliente', subtotal: 'Subtotal', discount: 'Descuento', total: 'Total', refunded: 'Devuelto', net: 'Neto', approvedById: 'Aprobó descuento', historicalCost: 'Costo histórico', profit: 'Utilidad', method: 'Método', amount: 'Importe', received: 'Recibido', change: 'Vuelto', reference: 'Referencia de pago', productId: 'Producto', sku: 'SKU', name: 'Nombre', quantity: 'Unidades', returned: 'Devueltas', gross: 'Venta neta de descuento', reason: 'Motivo', kind: 'Operación', stock: 'Stock', envioAgencia: 'Envío agencia', departamento: 'Departamento', provincia: 'Provincia', distrito: 'Distrito', descuentaStock: 'Descuenta stock', paraProvincia: 'Para provincia', dni: 'DNI / Documento', telefono: 'Teléfono', direccion: 'Dirección', correo: 'Correo' }
const reportFileNames = { sales: 'ventas', payments: 'pagos', products: 'productos', refunds: 'devoluciones', 'low-stock': 'stock-bajo' }
const monetaryColumns = new Set(['subtotal', 'discount', 'total', 'refunded', 'net', 'amount', 'received', 'change', 'gross'])
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
const monthRange = () => { const to = today(); return { from: `${to.slice(0, 8)}01`, to } }
const previousMonthRange = () => {
  const [year, month] = today().split('-').map(Number)
  const previousYear = month === 1 ? year - 1 : year
  const previousMonth = month === 1 ? 12 : month - 1
  const pad = value => String(value).padStart(2, '0')
  const lastDay = new Date(Date.UTC(previousYear, previousMonth, 0)).getUTCDate()
  return { from: `${previousYear}-${pad(previousMonth)}-01`, to: `${previousYear}-${pad(previousMonth)}-${pad(lastDay)}` }
}
const validSalesRange = value => Boolean(value && /^\d{4}-\d{2}-\d{2}$/.test(value.from) && /^\d{4}-\d{2}-\d{2}$/.test(value.to))
const newPayment = (method = 'cashOnDelivery') => ({ method, amount: '', received: '', reference: '', verified: false })
function Panel({ title, children, subtitle, className = '', id }) {
  return <section id={id} className={`pos-panel ${className}`}><div className="mb-4"><h2 className="text-lg font-bold">{title}</h2>{subtitle && <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{subtitle}</p>}</div>{children}</section>
}
function PaymentEditor({ rows, setRows, config, total }) {
  const update = (index, field, value) => setRows(current => current.map((row, i) => i === index ? { ...row, [field]: value, ...(field !== 'verified' ? { verified: false } : {}) } : row))
  return <div className="space-y-3">
    {rows.map((row, index) => <div key={index} className="rounded-xl border border-slate-200 p-3 dark:border-slate-700">
      <div className="mb-2 flex gap-2"><select aria-label={`Método ${index + 1}`} value={row.method} onChange={e => update(index, 'method', e.target.value)} className="pos-input flex-1">{config.methods.map(method => <option key={method.key} value={method.key}>{methodLabel[method.key] || method.label}</option>)}</select><button type="button" aria-label={`Retirar pago ${index + 1}`} onClick={() => setRows(current => current.filter((_, i) => i !== index))} className="pos-icon"><Trash2 size={16} /></button></div>
      <div className="grid grid-cols-2 gap-2"><label className="pos-label">Importe asignado<input aria-label={`Importe pago ${index + 1}`} inputMode="decimal" value={row.amount} onChange={e => update(index, 'amount', e.target.value)} className="pos-input" placeholder="0.00" /></label>
        {row.method === 'cashOnDelivery' ? <label className="pos-label">Efectivo recibido<input aria-label="Efectivo recibido" inputMode="decimal" value={row.received} onChange={e => update(index, 'received', e.target.value)} className="pos-input" placeholder={row.amount || '0.00'} /></label>
          : <label className="pos-label">Referencia verificada<input aria-label={`Referencia pago ${index + 1}`} value={row.reference} onChange={e => update(index, 'reference', e.target.value)} className="pos-input" placeholder="N.º de operación" maxLength={120} /></label>}
      </div>
      <button type="button" onClick={() => { const others = rows.reduce((sum, item, i) => i === index ? sum : sum + safe(item.amount), 0n); const remaining = amount(total > others ? total - others : 0n); setRows(current => current.map((item, i) => i === index ? { ...item, amount: remaining, ...(item.method === 'cashOnDelivery' ? { received: remaining } : {}), verified: false } : item)) }} className="mt-2 text-xs font-semibold text-blue-600 dark:text-blue-400">Completar saldo restante</button>
      {row.method === 'cashOnDelivery' && <div className="mt-3 flex flex-wrap gap-2" aria-label={`Atajos de efectivo ${index + 1}`}><button type="button" className="pos-primary text-xs" title="Completa el importe y el efectivo recibido con el total exacto" onClick={() => { const others = rows.reduce((sum, item, i) => i === index ? sum : sum + safe(item.amount), 0n); const remaining = amount(total > others ? total - others : 0n); setRows(current => current.map((item, i) => i === index ? { ...item, amount: remaining, received: remaining, verified: false } : item)) }}>Importe exacto</button>{['20','50','100','200'].map(value => <button key={value} type="button" className="pos-secondary text-xs" aria-label={`Recibido S/ ${value} pago ${index + 1}`} onClick={() => update(index, 'received', value + '.00')}>S/ {value}</button>)}</div>}
      <label className="mt-3 flex items-start gap-2 text-xs"><input type="checkbox" checked={row.verified} onChange={e => update(index, 'verified', e.target.checked)} className="mt-0.5" />{row.method === 'cashOnDelivery' ? 'Conté y recibí este efectivo.' : 'Verifiqué el abono en la cuenta o aplicación del negocio.'}</label>
      {row.method === 'cashOnDelivery' && <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">Vuelto: {sol(amount(safe(row.received || row.amount) > safe(row.amount) ? safe(row.received || row.amount) - safe(row.amount) : 0n))}</p>}
    </div>)}
    <button type="button" disabled={!config.allowMixed && rows.length > 0 || rows.length >= config.methods.length} className="pos-secondary w-full" onClick={() => { const next = config.methods.find(method => !rows.some(row => row.method === method.key)); if (next) setRows(current => [...current, newPayment(next.key)]) }}><Plus size={16} /> Añadir método de pago</button>
    <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">Una captura de pantalla no verifica el dinero. Confirma cada abono directamente antes de cobrar.</p>
  </div>
}

export default function Pos() {
  const auth = useAuth()
  if (auth.authError) return <SessionUnavailable onRetry={auth.retrySession} />
  if (auth.authLoading) return <p className="p-10">Comprobando sesión…</p>
  if (!auth.user) return <Navigate to="/iniciar-sesion" replace />
  if (!['ADMIN', 'CASHIER'].includes(auth.user.role)) return <Navigate to="/inventario" replace />
  return <PosWorkspace key={auth.user.id} user={auth.user} token={auth.token} />
}
function PosWorkspace({ user, token }) {
  const isAdmin = user.role === 'ADMIN'
  const navigate = useNavigate(), location = useLocation()
  const rawSection = location.pathname.split('/')[2] || 'venta'
  const section = rawSection === 'caja' ? 'venta' : rawSection
  const scanner = useRef(null), searchRef = useRef(null), scanQueue = useRef(Promise.resolve()), busyRef = useRef(false)
  const autoLoadedOrder = useRef('')
  const [config, setConfig] = useState({ methods: [], allowMixed: true })
  const [company, setCompany] = useState({
    name: storeConfig.name,
    tradeName: storeConfig.name,
    website: STORE_ORIGIN,
    whatsapp: storeConfig.whatsapp.number,
    email: storeConfig.social?.email || '',
  })
  const [testMode, setTestMode] = useState(false)
  const [cameraOpen, setCameraOpen] = useState(false)
  const [operators, setOperators] = useState([])
  const [sales, setSales] = useState([])
  const [companies, setCompanies] = useState([])
  const [shipping, setShipping] = useState({ enabled: false, isProvince: true, companyId: '', department: '', province: '', district: '', agencyAddress: '' })
  const [cart, setCart] = useState([]), [query, setQuery] = useState(''), [found, setFound] = useState([]), [code, setCode] = useState('')
  const [payments, setPayments] = useState([newPayment()])
  const [customer, setCustomer] = useState({ id: '', document: '', name: '', phone: '', address: '', email: '' }), [discount, setDiscount] = useState('0.00'), [discountReason, setDiscountReason] = useState('')
  const [customerLookup, setCustomerLookup] = useState({ status: 'idle', message: '' })
  const [customerCreating, setCustomerCreating] = useState(false)
  const [savingCustomer, setSavingCustomer] = useState(false)
  const [skipStock, setSkipStock] = useState(false)
  const [webId, setWebId] = useState(() => new URLSearchParams(location.search).get('order') || ''), [webOrder, setWebOrder] = useState(null), [pendingSale, setPendingSale] = useState(null)
  const [lastSale, setLastSale] = useState(null), [selectedSale, setSelectedSale] = useState(null)
  const [message, setMessage] = useState(null), [busy, setBusy] = useState(false), [connected, setConnected] = useState(navigator.onLine)
  const [scanning, setScanning] = useState(0)
  const [loadingWeb, setLoadingWeb] = useState(false)
  const loadingWebRef = useRef(false)
  const [lastIdentified, setLastIdentified] = useState(null)
  const [customerOpen, setCustomerOpen] = useState(Boolean(new URLSearchParams(location.search).get('order')))
  const [initialRecovery] = useState(() => { try { return { attempt: readAttempt(user.id), draft: readDraft(user.id) } } catch { return { error: 'No se pudo leer la recuperación local. Revisa el historial y contacta al administrador antes de realizar otro cobro.' } } })
  const [attempt, setAttempt] = useState(initialRecovery.attempt || null)
  const [recoverable, setRecoverable] = useState(initialRecovery.draft || null)
  const [recoveryProblem, setRecoveryProblem] = useState(initialRecovery.error || '')
  const [recovering, setRecovering] = useState(false), [reviewRecovery, setReviewRecovery] = useState(false)
  const draftId = useRef(initialRecovery.draft?.id || crypto.randomUUID())
  const [refund, setRefund] = useState({ kind: 'RETURN', method: 'cashOnDelivery', reason: '', reference: '', verified: false, lines: {} })
  const [filters, setFilters] = useWorkspacePreference('pos-report-filters', { type: 'sales', from: today(), to: today(), userId: '', method: '', productId: '' }, value => value && ['sales', 'payments', 'products', 'refunds', 'low-stock'].includes(value.type) && typeof value.from === 'string' && typeof value.to === 'string')
  const [report, setReport] = useState(null), [fiscal, setFiscal] = useState(null)
  const [salesQuery, setSalesQuery] = useWorkspacePreference('pos-sales-search', '')
  const [salesStatus, setSalesStatus] = useWorkspacePreference('pos-sales-status', '')
  const [salesRange, setSalesRange] = useWorkspacePreference('pos-sales-report-range', monthRange(), validSalesRange)
  const [salesReport, setSalesReport] = useState(null), [loadingSalesReport, setLoadingSalesReport] = useState(false)
  const salesReportRequest = useRef(0), selectedSaleRef = useRef(null)
  const normalizedSalesQuery = salesQuery.trim().toLocaleLowerCase('es-PE')
  const matchesSalesQuery = (id, customer, orderId) => [id, customer, orderId].join(' ').toLocaleLowerCase('es-PE').includes(normalizedSalesQuery)
  const visibleReportSales = (salesReport?.rows || []).filter(row => (!salesStatus || row.status === salesStatus) && matchesSalesQuery(row.id, row.customer, row.orderId))
  const pendingSales = sales.filter(sale => sale.status === 'PENDING' && (!salesStatus || salesStatus === 'PENDING') && matchesSalesQuery(sale.id, sale.customerName, sale.orderId))
  useEffect(() => { selectedSaleRef.current = selectedSale }, [selectedSale])
  useEffect(() => {
    const selected = new URLSearchParams(location.search).get('venta')
    if (!selected) return
    const found = sales.find(row => row.id === selected)
    if (found) { selectedSaleRef.current = found; setSelectedSale(found); return }
    if (selectedSaleRef.current?.id === selected) return
    let active = true
    api.pos.sale(selected, token)
      .then(sale => { if (active) { selectedSaleRef.current = sale; setSelectedSale(sale) } })
      .catch(() => { if (active) setSelectedSale(null) })
    return () => { active = false }
  }, [location.search, sales, token])
  const frozen = busy || Boolean(attempt) || loadingWeb || recovering || Boolean(recoverable) || Boolean(recoveryProblem)
  const customerDocumentIsRuc = /^\d{11}$/.test(customer.document.trim())
  const consultLabel = documentConsultLabel(customer.document)
  const shippingReady = !shipping.enabled || Boolean(customer.id && shipping.companyId && shipping.department && shipping.province && shipping.district)
  const subtotal = cart.reduce((sum, line) => sum + safe(line.price) * BigInt(Number.isInteger(line.quantity) ? line.quantity : 0), 0n)
  const total = pendingSale ? safe(pendingSale.total) : webOrder ? safe(webOrder.total) : subtotal >= safe(discount) ? subtotal - safe(discount) : 0n
  const paid = payments.reduce((sum, row) => sum + safe(row.amount), 0n)
  const ready = connected && (cart.length > 0 || webOrder) && shippingReady && paid === total && payments.length > 0 && payments.every(row => row.verified) && !frozen && !scanning && !reviewRecovery
  const pendingAmount = total - paid
  const saleHint = testMode
    ? (ready ? 'Modo prueba listo: se generará un comprobante de prueba.' : 'Modo prueba: completa productos, pago y verificación.')
    : !connected ? 'Sin conexión: los cobros están bloqueados.'
    : !(pendingSale || webOrder || cart.length) ? 'Agrega un producto para empezar.'
    : shipping.enabled && !customer.id ? 'Busca o agrega un cliente por DNI para el envío.'
    : shipping.enabled && !shippingReady ? 'Completa empresa, departamento, provincia y distrito del envío.'
    : !payments.length ? 'Agrega un método de pago.'
    : pendingAmount > 0n ? `Falta asignar ${sol(amount(pendingAmount))} al pago.`
    : pendingAmount < 0n ? `El pago excede el total en ${sol(amount(-pendingAmount))}.`
    : !payments.every(row => row.verified) ? 'Marca la verificación de cada pago para continuar.'
    : scanning > 0 ? 'Espera a que termine la búsqueda del producto.'
    : frozen ? 'Resuelve el aviso pendiente antes de cobrar.'
    : skipStock ? 'Todo listo: la venta se guardará sin descontar stock.'
    : 'Todo listo para confirmar la venta.'
  let expectedRefund = 0n
  if (selectedSale) for (const line of selectedSale.items) {
    const quantity = Number(refund.lines[line.id]?.quantity || 0), returned = line.returns.reduce((sum, row) => sum + row.quantity, 0)
    if (Number.isSafeInteger(quantity) && quantity >= 0 && quantity + returned <= line.quantity) expectedRefund += returnCents(line.lineTotal, line.quantity, returned, quantity)
  }
  const notify = (text, kind = 'info') => setMessage({ text, kind })
  useEffect(() => { setMessage(null) }, [section])
  useEffect(() => { if (rawSection === 'caja') navigate('/pos', { replace: true }) }, [rawSection, navigate])
  useEffect(() => {
    if (section === 'venta') return
    setCameraOpen(false)
    if (testMode) { reset(); setTestMode(false) }
  }, [section, testMode])
  useEffect(() => {
    if (section !== 'venta' || pendingSale || webOrder) return
    if (window.matchMedia('(min-width: 1024px)').matches) window.requestAnimationFrame(() => scanner.current?.focus())
  }, [section, pendingSale, webOrder])
  const refresh = useCallback(async () => {
    const [nextConfig, nextSales, nextFiscal, nextOperators, nextCompanies] = await Promise.all([api.pos.config(token), api.pos.sales(token), api.pos.fiscal(token), api.inventory.listOperators(token), api.pos.courierCompanies(token).catch(() => [])])
    setConfig(nextConfig); setSales(nextSales); setFiscal(nextFiscal)
    setOperators(nextOperators)
    setCompanies(nextCompanies)
  }, [token])
  useEffect(() => { refresh().catch(error => notify(error.message, 'error')) }, [refresh])
  const fetchSalesReport = useCallback(async () => {
    if (!validSalesRange(salesRange)) return
    const requestId = ++salesReportRequest.current
    setLoadingSalesReport(true)
    try {
      const data = await api.pos.reports({ type: 'sales', from: salesRange.from, to: salesRange.to }, token)
      if (requestId === salesReportRequest.current) setSalesReport(data)
    } catch (error) {
      if (requestId === salesReportRequest.current) {
        setSalesReport(null)
        setMessage({ text: error.message, kind: 'error' })
      }
    } finally {
      if (requestId === salesReportRequest.current) setLoadingSalesReport(false)
    }
  }, [salesRange.from, salesRange.to, token])
  useEffect(() => {
    if (section !== 'ventas') return
    if (!validSalesRange(salesRange)) { setSalesReport(null); return }
    void fetchSalesReport()
  }, [section, salesRange.from, salesRange.to, sales, fetchSalesReport])
  useEffect(() => {
    if (!shipping.enabled || shipping.companyId || !companies.length) return
    setShipping(current => ({ ...current, companyId: companies[0].id }))
  }, [companies, shipping.enabled, shipping.companyId])
  useEffect(() => {
    let active = true
    Promise.all([api.getFooter(), api.getSiteSettings()])
      .then(([footer, settings]) => {
        if (!active) return
        const business = settings?.storeBusiness || {}
        setCompany({
          name: business.legalName || footer?.brand || storeConfig.name,
          tradeName: footer?.brand || storeConfig.name,
          legalName: business.legalName || '',
          ruc: business.ruc || '',
          address: business.address || '',
          website: STORE_ORIGIN,
          whatsapp: footer?.whatsapp || storeConfig.whatsapp.number,
          email: footer?.email || storeConfig.social?.email || '',
        })
      })
      .catch(() => { /* El comprobante conserva los datos locales de respaldo. */ })
    return () => { active = false }
  }, [])
  useWorkspaceScroll(sales.length > 0)
  useEffect(() => {
    const requested = new URLSearchParams(location.search).get('tipo')
    if (['sales','payments','products','refunds','low-stock'].includes(requested)) setFilters(current => ({ ...current, type: requested }))
  }, [location.search, setFilters])
  useEffect(() => {
    if (testMode) { try { clearDraft(user.id, draftId.current) } catch { /* Modo prueba sin borrador real. */ } return }
    if (recoverable || recoveryProblem || attempt || recovering) return
    if (!cart.length && !webOrder && !pendingSale) { try { clearDraft(user.id, draftId.current) } catch { /* Do not remove another tab's draft. */ } return }
    try { saveDraft({ version: 1, id: draftId.current, userId: user.id, updatedAt: Date.now(), kind: pendingSale ? 'pending' : webOrder ? 'web' : 'cart', referenceId: pendingSale?.id || webOrder?.id || null, items: webOrder || pendingSale ? [] : cart.map(line => ({ sku: line.sku, quantity: line.quantity })), discount, discountReason }) }
    catch (error) { setRecoveryProblem(error.message || 'No se pudo guardar el carrito en este navegador. No inicies un cobro hasta recuperar el almacenamiento.'); }
  }, [cart, webOrder, pendingSale, discount, discountReason, user.id, recoverable, attempt, recovering, recoveryProblem, testMode])
  useEffect(() => {
    const sync = event => { if (event.key !== `tecruta:pos-attempt:${user.id}`) return; try { setAttempt(readAttempt(user.id)) } catch { setRecoveryProblem('Otra pestaña tiene un registro de cobro que no se pudo leer. Revisa el historial antes de continuar.') } }
    window.addEventListener('storage', sync); return () => window.removeEventListener('storage', sync)
  }, [user.id])
  useEffect(() => { const listener = () => setConnected(navigator.onLine); window.addEventListener('online', listener); window.addEventListener('offline', listener); return () => { window.removeEventListener('online', listener); window.removeEventListener('offline', listener) } }, [])
  useEffect(() => {
    if (query.trim().length < 2) { setFound([]); return }
    let active = true; const controller = new AbortController()
    const timer = setTimeout(() => api.pos.search(query.trim(), token, { signal: controller.signal }).then(rows => { if (active) setFound(rows) }).catch(error => { if (active && error.name !== 'AbortError') notify(error.message, 'error') }), 300)
    return () => { active = false; clearTimeout(timer); controller.abort() }
  }, [query, token])
  const addProduct = (product, fromSearch = false) => {
    if (webOrder || pendingSale) return notify('Este registro conserva sus líneas originales. Inicia una venta nueva para cambiar productos.', 'error')
    setLastIdentified(product)
    setCart(current => {
      const line = current.find(row => row.id === product.id)
      if (!skipStock && (line?.quantity ?? 0) >= product.stock) { notify('No hay más unidades disponibles.', 'error'); return current }
      return line ? current.map(row => row.id === product.id ? { ...row, quantity: row.quantity + 1, stock: product.stock, price: String(product.price) } : row) : [...current, { ...product, price: String(product.price), quantity: 1 }]
    })
    // Limpia la búsqueda al elegir un producto para poder buscar el siguiente.
    setQuery('')
    setFound([])
    window.requestAnimationFrame(() => (fromSearch ? searchRef.current : scanner.current)?.focus())
  }
  const lookupCode = rawCode => {
    const scanned = String(rawCode || '').trim()
    if (!scanned || frozen) return
    setScanning(count => count + 1)
    scanQueue.current = scanQueue.current.then(async () => {
      try { const product = await api.inventory.lookup(scanned, token); addProduct(product) }
      catch (error) { notify(error.message, 'error') }
      finally { setScanning(count => count - 1) }
    })
  }
  const scan = () => {
    if (!code.trim() || frozen) return
    const scanned = code.trim(); setCode(''); lookupCode(scanned)
  }
  const reset = () => {
    try { clearDraft(user.id, draftId.current) } catch { setRecoveryProblem('No se pudo limpiar el carrito local. Revisa su recuperación antes de iniciar otra venta.') }
    draftId.current = crypto.randomUUID(); setRecoverable(null); setReviewRecovery(false)
    setCart([]); setLastIdentified(null); setCustomerOpen(false); setWebId(''); setWebOrder(null); setPendingSale(null); setDiscount('0.00'); setDiscountReason(''); setCustomer({ id: '', document: '', name: '', phone: '', address: '', email: '' }); setCustomerLookup({ status: 'idle', message: '' }); setCustomerCreating(false); setPayments([newPayment(config.methods.some(method => method.key === 'cashOnDelivery') ? 'cashOnDelivery' : config.methods[0]?.key)]); setLastSale(null)
    setSkipStock(false)
    setShipping(current => ({ enabled: false, isProvince: true, companyId: current.companyId, department: '', province: '', district: '', agencyAddress: '' }))
  }
  const toggleShipping = enabled => setShipping(current => ({
    ...current,
    enabled,
    companyId: current.companyId || companies[0]?.id || '',
  }))
  const changeCustomerDocument = value => {
    setCustomer({ id: '', document: value, name: '', phone: '', address: '', email: '' })
    setCustomerLookup({ status: 'idle', message: '' })
    setCustomerCreating(false)
  }
  const lookupCustomerByDocument = async ({ consultExternal = false } = {}) => {
    const document = customer.document.trim()
    const wasCreating = customerCreating
    if (!document) return notify('Ingresa el DNI o documento del cliente.', 'info')
    setCustomerLookup({ status: 'searching', message: '' })
    try {
      const result = await api.pos.lookupCustomer(document, token, { external: consultExternal })
      const found = result.customer
      if (result.found && found && found.id) {
        setCustomer({ id: found.id, document: found.document, name: found.name, phone: found.phone || '', address: found.address || '', email: found.email || '' })
        setCustomerLookup({ status: 'found', message: 'Cliente encontrado en la base de datos.', configured: true })
        setCustomerCreating(false)
      } else if (consultExternal && result.found && found) {
        setCustomer({ id: '', document: found.document || document.toUpperCase(), name: found.name || '', phone: '', address: found.address || '', email: '' })
        setCustomerLookup({ status: 'provider', message: externalLookupSuccessMessage(found.document || document, result.source), configured: true })
        setCustomerCreating(true)
      } else {
        if (wasCreating) setCustomer(current => ({ ...current, id: '', document: current.document.trim() ? current.document.toUpperCase() : document.toUpperCase() }))
        else setCustomer({ id: '', document: document.toUpperCase(), name: '', phone: '', address: '', email: '' })
        if (!consultExternal) {
          setCustomerLookup({ status: 'local-missing', message: 'No está registrado en tu base. Puedes agregarlo como nuevo cliente.' })
          setCustomerCreating(false)
        } else {
          setCustomerLookup({ status: 'missing', message: externalLookupFailureMessage(document, result.lookup), configured: result.lookup?.configured })
          setCustomerCreating(wasCreating)
        }
      }
    } catch (error) {
      setCustomerLookup({ status: 'idle', message: '' })
      notify(error.message, 'error')
    }
  }
  const startNewCustomer = () => {
    setCustomerCreating(true)
    setCustomerLookup({ status: 'new', message: 'Completa los datos manualmente o pulsa Consultar para traerlos de RENIEC/SUNAT.' })
  }
  const cancelNewCustomer = () => {
    setCustomerCreating(false)
    setCustomer(current => ({ id: '', document: current.document, name: '', phone: '', address: '', email: '' }))
    setCustomerLookup({ status: 'idle', message: '' })
  }
  const saveNewCustomer = async () => {
    if (!customer.document.trim()) return notify('Ingresa el DNI o documento del cliente.', 'error')
    if (!customer.name.trim()) return notify(customerDocumentIsRuc ? 'Ingresa la razón social del cliente.' : 'Ingresa el nombre del cliente.', 'error')
    setSavingCustomer(true)
    try {
      const created = await api.pos.createCustomer({
        document: customer.document.trim(),
        name: customer.name.trim(),
        phone: customer.phone.trim() || null,
        address: customer.address.trim() || null,
        email: customer.email.trim() || null,
      }, token)
      setCustomer({ id: created.id, document: created.document, name: created.name, phone: created.phone || '', address: created.address || '', email: created.email || '' })
      setCustomerLookup({ status: 'found', message: 'Cliente registrado en la base de datos.' })
      setCustomerCreating(false)
      notify('Cliente registrado.', 'success')
    } catch (error) {
      if (error.status === 409) {
        await lookupCustomerByDocument()
      } else {
        notify(error.message, 'error')
      }
    } finally {
      setSavingCustomer(false)
    }
  }
  const confirmDiscardDraft = (keepPendingId = null, keepWebId = null) => {
    if (pendingSale?.id === keepPendingId) return true
    if (keepWebId && webOrder?.id === keepWebId) return true
    if (!cart.length && !webOrder && !pendingSale) return true
    return window.confirm('Tienes una venta en curso. ¿Descartarla y continuar?')
  }
  const toggleTestMode = () => {
    if (testMode) {
      reset()
      setTestMode(false)
      notify('Modo prueba desactivado. No se modificaron datos.', 'info')
      return
    }
    if ((cart.length || webOrder || pendingSale) && !window.confirm('Activar modo prueba descartará la venta actual sin guardarla. ¿Continuar?')) return
    reset()
    setTestMode(true)
  }
  const recoverCart = async () => {
    if (!recoverable || attempt || recovering || !connected) return
    setRecovering(true)
    try {
      if (draftExpired(recoverable)) throw new Error('Este carrito tiene más de siete días. Descártalo y prepara una venta con datos actuales.')
      if (recoverable.kind === 'cart') {
        const products = await Promise.all(recoverable.items.map(line => api.inventory.lookup(line.sku, token)))
        setCart(products.map((product, index) => ({ ...product, price: String(product.price), quantity: recoverable.items[index].quantity })))
        setDiscount(isAdmin ? amount(safe(recoverable.discount)) : '0.00'); setDiscountReason(isAdmin ? String(recoverable.discountReason || '').slice(0,240) : '')
      } else if (recoverable.kind === 'web') {
        const order = await api.pos.webOrder(recoverable.referenceId, token)
        if (order.posSale || !['PENDING','CONFIRMED'].includes(order.status)) throw new Error('El pedido ya tiene un cobro o cambió de estado. Revísalo en el historial antes de continuar.')
        setWebOrder(order); setWebId(order.id)
      } else {
        const sale = await api.pos.sale(recoverable.referenceId, token)
        if (sale.status !== 'PENDING') throw new Error('La venta guardada ya no está pendiente. Revisa el historial; no vuelvas a cobrarla.')
        setPendingSale(sale); setCart(sale.items.map(line => ({ id: line.productId, name: line.name, sku: line.sku, price: String(line.unitPrice), quantity: line.quantity, stock: null })))
        setSkipStock(sale.deductStock === false)
        setCustomer(sale.customer
          ? { id: sale.customer.id, document: sale.customer.document, name: sale.customer.name, phone: sale.customer.phone || '', address: sale.customer.address || '', email: sale.customer.email || '' }
          : { id: '', document: sale.customerDocument || '', name: sale.customerName || '', phone: '', address: '', email: '' })
        setCustomerLookup(sale.customer ? { status: 'found', message: 'Cliente encontrado en la base de datos.' } : { status: 'idle', message: '' })
      }
      draftId.current = recoverable.id; setRecoverable(null); setPayments([newPayment(config.methods.some(method => method.key === 'cashOnDelivery') ? 'cashOnDelivery' : config.methods[0]?.key)]); setReviewRecovery(true)
      notify('Carrito recuperado con datos consultados al servidor. Revisa precios y existencias; vuelve a introducir y verificar los pagos.'); navigate('/pos')
    } catch (error) { notify(error.message, 'error') } finally { setRecovering(false) }
  }
  const run = async (path, body, recovery = false) => {
    if (busyRef.current || recoveryProblem || (attempt && !recovery) || (recoverable && !recovery) || recovering) return
    busyRef.current = true; setBusy(true)
    try {
      await withOperationLock(user.id, async () => {
        const existing = readAttempt(user.id)
        if (existing && (!recovery || existing.body.requestId !== body.requestId || existing.path !== path)) { setAttempt(existing); return notify('Hay una operación pendiente. Recupera ese mismo intento antes de continuar.', 'error') }
        if (recovery && !existing) return notify('Otra pestaña ya resolvió el intento. Consulta el historial antes de cobrar de nuevo.', 'error')
        const operation = { path, body, userId: user.id }
        saveAttempt(operation); setAttempt(operation)
        try {
          const result = await api.pos.execute(path, body, token)
          clearAttempt(user.id, body.requestId); setAttempt(null)
          if (result.items && result.payments) {
            // Sólo una creación/confirmación de venta limpia el borrador actual.
            // Cancelar un pendiente o registrar una devolución no debe borrar
            // una venta que el cajero esté armando en paralelo.
            const clearsDraft = path === '/sales' || /^\/sales\/[^/]+\/confirm$/.test(path)
            if (clearsDraft) { reset(); setLastSale(result) }
            setSelectedSale(result)
          }
          notify(result.status === 'PENDING' ? 'Venta pendiente guardada. No se cobró ni se reservó stock.' : 'Operación registrada correctamente.', 'success')
          try { await refresh() } catch { notify('La operación quedó registrada, pero no se pudo actualizar el panel. Conserva su referencia y consulta el historial.', 'error') }
          return result
        } catch (error) {
          if (error.status && error.status < 500 && ![408,425,429].includes(error.status)) { clearAttempt(user.id, body.requestId); setAttempt(null) }
          notify(error.status ? error.message : 'No se pudo conocer el resultado. Recupera el mismo intento antes de iniciar otro cobro.', 'error')
        }
      })
    } catch (error) { notify(error.message || 'No se pudo asegurar la recuperación local; no se envió otro cobro.', 'error'); try { setAttempt(readAttempt(user.id)) } catch { setRecoveryProblem('No se pudo leer la operación local. Consulta el historial y contacta al administrador.') } }
    finally { busyRef.current = false; setBusy(false) }
  }
  const simulateTestSale = plan => {
    const lines = webOrder
      ? webOrder.items.map(line => ({ name: line.name, sku: line.sku, quantity: Number(line.quantity), unitPrice: Number(line.unitPrice), lineTotal: Number(line.unitPrice) * Number(line.quantity) }))
      : cart.map(line => ({ name: line.name, sku: line.sku, quantity: Number(line.quantity), unitPrice: Number(line.price), lineTotal: Number(line.price) * Number(line.quantity) }))
    const salePayments = plan.map(row => {
      const amountValue = Number(row.amount || 0)
      const received = row.method === 'cashOnDelivery' ? Number(row.received || amountValue) : amountValue
      return {
        method: row.method,
        amount: amountValue,
        received,
        change: row.method === 'cashOnDelivery' ? Math.max(0, received - amountValue) : 0,
        reference: row.reference || '',
      }
    })
    const testSale = {
      id: `PRUEBA-${Date.now().toString(36).toUpperCase()}`,
      status: 'CONFIRMED',
      test: true,
      confirmedAt: new Date().toISOString(),
      user: { nombre: user.nombre, apellido: user.apellido },
      customerName: customer.name || pendingSale?.customerName || null,
      customerDocument: customer.document || pendingSale?.customerDocument || null,
      orderId: webOrder?.id || pendingSale?.orderId || null,
      items: lines,
      subtotal: pendingSale ? Number(pendingSale.subtotal) : webOrder ? Number(webOrder.total) : Number(amount(subtotal)),
      discount: pendingSale ? Number(pendingSale.discount || 0) : webOrder ? 0 : Number(amount(safe(discount))),
      total: Number(amount(total)),
      payments: salePayments,
      refunds: [],
    }
    reset()
    setLastSale(testSale)
    setSelectedSale(null)
    notify('Venta de prueba simulada. No se descontó stock ni se guardó la venta.', 'success')
  }
  const sell = mode => {
    if (frozen || reviewRecovery || scanning) return
    if (mode === 'PENDING' && shipping.enabled) return notify('El envío por agencia se genera al confirmar el cobro. Desactívalo para guardar un pendiente.', 'info')
    const plan = (mode === 'PENDING' ? payments.filter(row => safe(row.amount) > 0n) : payments).map(row => ({ ...row, amount: row.amount || '0', received: row.method === 'cashOnDelivery' ? row.received || row.amount || '0' : row.amount || '0' }))
    if (mode === 'CONFIRM' && !window.confirm(testMode
      ? `Simular cobro de prueba por ${sol(amount(total))}. No se descontará stock ni se guardará la venta. ¿Continuar?`
      : `Confirmar cobro de ${sol(amount(total))}. Verifica efectivo y abonos reales antes de continuar.`)) return
    if (testMode) {
      if (mode !== 'CONFIRM') return notify('En modo prueba no se guardan pagos pendientes.', 'info')
      return simulateTestSale(plan)
    }
    const shipmentPayload = shipping.enabled ? {
      customerId: customer.id || null,
      isProvince: shipping.isProvince,
      companyId: shipping.companyId,
      recipientName: customer.name.trim(),
      recipientDocument: customer.document.trim() || null,
      recipientPhone: customer.phone.trim() || null,
      recipientAddress: customer.address.trim() || null,
      recipientEmail: customer.email.trim() || null,
      destination: [shipping.department, shipping.province, shipping.district].filter(Boolean).join(' / '),
      department: shipping.department || null,
      province: shipping.province || null,
      district: shipping.district || null,
      agencyAddress: shipping.agencyAddress.trim() || null,
    } : undefined
    if (pendingSale) return run(`/sales/${pendingSale.id}/confirm`, { requestId: crypto.randomUUID(), payments: plan, shipment: shipmentPayload })
    return run('/sales', { requestId: draftId.current, mode, deductStock: !skipStock, ...(webOrder ? { orderId: webOrder.id, items: [], discount: '0.00' } : { items: cart.map(line => ({ productId: line.id, quantity: line.quantity, expectedPrice: line.price })), discount, discountReason: discountReason || undefined }), customerId: customer.id || null, customerName: customer.name || null, customerDocument: customer.document || null, payments: plan, shipment: shipmentPayload })
  }
  const openPending = sale => {
    if (frozen) return
    if (!confirmDiscardDraft(sale.id)) return
    reset(); setCustomerOpen(true); setPendingSale(sale); setCart(sale.items.map(line => ({ id: line.productId, name: line.name, sku: line.sku, price: String(line.unitPrice), quantity: line.quantity, stock: null })))
    setPayments(sale.payments.map(payment => ({ ...newPayment(payment.method), amount: String(payment.amount), received: String(payment.received), reference: payment.reference || '' })))
    const pendingCustomer = sale.customer
    setCustomer(pendingCustomer
      ? { id: pendingCustomer.id, document: pendingCustomer.document, name: pendingCustomer.name, phone: pendingCustomer.phone || '', address: pendingCustomer.address || '', email: pendingCustomer.email || '' }
      : { id: '', document: sale.customerDocument || '', name: sale.customerName || '', phone: '', address: '', email: '' })
    setCustomerLookup(pendingCustomer ? { status: 'found', message: 'Cliente encontrado en la base de datos.' } : { status: 'idle', message: '' })
    setCustomerCreating(false)
    setSkipStock(sale.deductStock === false); navigate('/pos')
  }
  const ticket = sale => { try { printPosTicket(sale, company) } catch (error) { notify(error.message, 'error') } }
  const copyShippingCode = async code => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(code)
        notify(`Código de envío ${code} copiado.`, 'success')
        return
      }
    } catch { /* Se muestra el código para copiarlo manualmente. */ }
    notify(`Código de envío: ${code}`, 'info')
  }
  const loadWeb = async (selectedId = webId) => {
    if (frozen || loadingWebRef.current) return
    loadingWebRef.current = true; setLoadingWeb(true)
    try {
      const id = (typeof selectedId === 'string' ? selectedId : webId).trim()
      const order = await api.pos.webOrder(id, token)
      if (order.posSale) { const sale = await api.pos.sale(order.posSale.id, token); if (sale.status === 'PENDING') openPending(sale); else { setSelectedSale(sale); navigate('/pos/ventas') }; return }
      if (!['PENDING', 'CONFIRMED'].includes(order.status)) return notify('Este pedido ya no está pendiente de pago.', 'error')
      if (!confirmDiscardDraft(null, order.id)) return
      reset(); navigate('/pos', { replace: true }); setWebId(order.id); setCustomerOpen(true); setWebOrder(order); setCustomer({ id: '', document: '', name: `${order.customerNombre} ${order.customerApellido}`, phone: '', address: '', email: '' }); setCustomerLookup({ status: 'idle', message: '' }); setPayments([{ ...newPayment(config.methods[0]?.key), amount: String(order.total) }])
    } catch (error) { notify(error.message, 'error') }
    finally { loadingWebRef.current = false; setLoadingWeb(false) }
  }
  useEffect(() => {
    const orderId = new URLSearchParams(location.search).get('order') || ''
    if (!orderId) { autoLoadedOrder.current = ''; return }
    if (webId !== orderId) setWebId(orderId)
    if (!config.methods.length || frozen || autoLoadedOrder.current === orderId) return
    autoLoadedOrder.current = orderId
    void loadWeb(orderId)
  }, [location.search, config.methods.length, frozen, token])
  const submitRefund = () => {
    if (!selectedSale) return notify('Selecciona una venta para registrar el reembolso.', 'error')
    const items = selectedSale.items.flatMap(line => {
      const choice = refund.lines[line.id]
      return choice && Number(choice.quantity) > 0 ? [{ saleItemId: line.id, quantity: Number(choice.quantity), restock: choice.restock !== false }] : []
    })
    if (!items.length || !refund.reason.trim() || !refund.verified) return notify('Selecciona unidades, motivo y confirma el reembolso realizado.', 'error')
    if (!window.confirm('Registrar devolución y reembolso. El stock vendible se actualizará una sola vez.')) return
    run(`/sales/${selectedSale.id}/refunds`, { requestId: crypto.randomUUID(), kind: refund.kind, method: refund.method, reference: refund.reference || null, reason: refund.reason, verified: true, expectedAmount: amount(expectedRefund), items })
  }
  const showReport = async () => { try { setReport(await api.pos.reports(filters, token)) } catch (error) { notify(error.message, 'error') } }
  const exportReport = async () => { try { const blob = await api.pos.export(filters, token); const href = URL.createObjectURL(blob), link = document.createElement('a'); link.href = href; link.download = `tecruta-${reportFileNames[filters.type] || filters.type}.csv`; link.click(); setTimeout(() => URL.revokeObjectURL(href), 1000) } catch (error) { notify(error.message, 'error') } }
  const exportExcelReport = async () => { try { const blob = await api.pos.exportExcel(filters, token); const href = URL.createObjectURL(blob), link = document.createElement('a'); link.href = href; link.download = `tecruta-${reportFileNames[filters.type] || filters.type}-${today()}.xlsx`; link.click(); setTimeout(() => URL.revokeObjectURL(href), 1000) } catch (error) { notify(error.message, 'error') } }
  const openSale = async id => {
    try {
      const sale = sales.find(row => row.id === id) || await api.pos.sale(id, token)
      selectedSaleRef.current = sale
      setSelectedSale(sale)
      navigate('/pos/ventas?venta=' + encodeURIComponent(id), { replace: true })
      setRefund({ kind: 'RETURN', method: config.methods[0]?.key || 'cashOnDelivery', reason: '', reference: '', verified: false, lines: {} })
    } catch (error) { notify(error.message, 'error') }
  }
  const exportSalesRange = async kind => {
    if (!validSalesRange(salesRange)) return notify('Selecciona un rango de fechas válido.', 'info')
    try {
      const query = { type: 'sales', from: salesRange.from, to: salesRange.to }
      const blob = kind === 'xlsx' ? await api.pos.exportExcel(query, token) : await api.pos.export(query, token)
      const href = URL.createObjectURL(blob), link = document.createElement('a')
      link.href = href
      link.download = `tecruta-ventas-${salesRange.from}_${salesRange.to}.${kind}`
      link.click()
      setTimeout(() => URL.revokeObjectURL(href), 1000)
    } catch (error) { notify(error.message, 'error') }
  }
  const leave = () => true // Draft/attempt recovery is durable and scoped to this account.
  return <WorkspaceShell beforeLeave={leave}><div className="pos-app">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <nav aria-label="Punto de venta" className="flex flex-wrap gap-2">{[['/pos', ShoppingBag, 'Venta actual'], ['/pos/ventas', CreditCard, 'Ventas y devoluciones'], ['/pos/reportes', BarChart3, 'Reportes']].map(([to, Icon, label])=><NavLink key={to} to={to} end className={({isActive})=>`pos-secondary ${isActive ? 'border-blue-500 text-blue-700 dark:text-blue-300' : ''}`}><Icon size={16} aria-hidden="true" />{label}</NavLink>)}</nav>
        {isAdmin && section === 'venta' && <button type="button" onClick={toggleTestMode} aria-pressed={testMode} className={`pos-secondary inline-flex items-center gap-2 ${testMode ? 'border-amber-500 bg-amber-50 text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100' : ''}`}><FlaskConical size={16} aria-hidden="true" />{testMode ? 'Salir de prueba' : 'Modo prueba'}</button>}
      </div>
      <main id="contenido-panel" className="min-w-0 space-y-4">
        {testMode && <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100"><div><strong>Modo prueba activo.</strong> Puedes escanear, cobrar y generar un comprobante de prueba. No se descuenta stock ni se guarda la venta.</div><button type="button" className="font-semibold underline" onClick={toggleTestMode}>Salir de prueba</button></div>}
        {recoveryProblem && <div role="alert" className="rounded-xl border border-red-300 p-4 text-sm text-red-700 dark:text-red-300">{recoveryProblem} <Link className="font-bold underline" to="/pos/ventas">Ver historial de ventas</Link></div>}
        {recoverable && !attempt && <div role="status" className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-blue-300 bg-blue-50 p-4 text-sm text-blue-950 dark:border-blue-800 dark:bg-blue-950 dark:text-blue-100"><div><strong>Hay un carrito guardado de esta cuenta.</strong><p>Guardado {date(recoverable.updatedAt)}. No reserva stock ni confirma pagos.</p></div><div className="flex flex-wrap gap-2"><button className="pos-primary" disabled={recovering || !connected || draftExpired(recoverable)} onClick={recoverCart}>{recovering ? 'Consultando productos…' : 'Recuperar carrito'}</button><button className="pos-secondary" disabled={recovering} onClick={() => { if (window.confirm('Descartar solo el carrito local sin confirmar. No se borrará ninguna venta ni pedido. ¿Continuar?')) reset() }}>Descartar carrito guardado</button></div></div>}
        {message && <div role="status" className={`flex items-start justify-between gap-3 rounded-xl border p-4 text-sm ${message.kind === 'error' ? 'border-red-300 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200' : 'border-blue-200 bg-blue-50 text-blue-900 dark:border-blue-900 dark:bg-blue-950 dark:text-blue-200'}`}>{message.text}<button aria-label="Cerrar aviso" onClick={() => setMessage(null)}>×</button></div>}
        {!connected && <div role="alert" className="rounded-xl bg-amber-100 p-4 text-sm text-amber-900">Sin conexión. Los cobros están bloqueados hasta verificar precios, stock y pagos con el servidor.</div>}
        {attempt && <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950"><div><strong>Hay una operación por recuperar.</strong><p>No repitas el cobro con una clave nueva. Este intento conserva su identificador al recargar.</p></div><button disabled={busy || !connected} className="pos-primary" onClick={() => run(attempt.path, attempt.body, true)}>Recuperar mismo intento</button></div>}
        {section === 'venta' && <>
          {cart.length > 0 && !attempt && !recoverable && <p className="text-xs text-slate-500 dark:text-slate-400">Carrito guardado automáticamente para esta cuenta en este navegador. Los pagos deben verificarse al recuperar.</p>}
          {reviewRecovery && <label className="flex items-start gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950"><input type="checkbox" className="mt-1" onChange={e => { if (e.target.checked) setReviewRecovery(false) }} />Revisé los precios y existencias recuperados.</label>}
          <div className="flex items-end justify-between gap-3"><div><p className="pos-eyebrow">PUNTO DE VENTA</p><h1 className="text-2xl font-bold">{pendingSale ? 'Cobrar venta pendiente' : webOrder ? 'Cobrar pedido web' : 'Nueva venta'}</h1></div><button disabled={frozen} onClick={() => { if ((cart.length || webOrder || pendingSale) && !window.confirm('Descartar la venta sin guardar e iniciar una nueva?')) return; reset(); scanner.current?.focus() }} className="pos-secondary"><Plus size={16} /> Nueva venta</button></div>
          {lastSale && (
            <Panel title={lastSale.test ? 'Venta de prueba (no guardada)' : statusLabel[lastSale.status]} subtitle={lastSale.test ? `Simulación ${lastSale.id}` : `Registro ${lastSale.id}`}>
              <div className="flex flex-wrap items-center gap-3">
                <span className="text-2xl font-bold">{sol(lastSale.total)}</span>
                {lastSale.confirmedAt
                  ? <button className="pos-primary" onClick={() => ticket(lastSale)}><Printer size={16} /> {lastSale.test ? 'Imprimir comprobante de prueba' : 'Imprimir ticket interno'}</button>
                  : <button className="pos-primary" onClick={() => openPending(lastSale)}>Abrir para cobrar</button>}
                <Link to="/pos/ventas" className="pos-secondary">Ver historial</Link>
              </div>
              {lastSale.deductStock === false && (
                <p className="mt-3 text-xs font-semibold text-amber-700 dark:text-amber-300">Venta registrada sin descontar stock.</p>
              )}
              {lastSale.shipment?.code && (
                <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed border-emerald-300 bg-emerald-50 p-4 text-emerald-950 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-100">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold uppercase tracking-wide">Envío por agencia · {lastSale.shipment.companyName}</p>
                    <p className="my-2 font-mono text-3xl font-bold tracking-[0.3em] text-ink dark:text-paper">{lastSale.shipment.code}</p>
                    <p className="text-xs opacity-80">Para: {lastSale.shipment.recipientName} · {lastSale.shipment.destination}</p>
                    <p className="mt-1 text-[11px] opacity-70">El envío también quedó registrado en Envíos por agencia.</p>
                  </div>
                  <button type="button" className="pos-secondary inline-flex items-center gap-2" onClick={() => copyShippingCode(lastSale.shipment.code)}>
                    <Copy size={15} /> Copiar código
                  </button>
                </div>
              )}
            </Panel>
          )}

          <fieldset disabled={frozen} className="grid min-w-0 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_350px]">
            <div className="min-w-0 space-y-5">
              <Panel title="Productos" subtitle="Escanea para agregar. Repite el código para sumar una unidad.">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><span className="text-xs text-slate-500 dark:text-slate-400">{lastIdentified ? 'Último producto identificado: ' + lastIdentified.name : 'Listo para identificar productos'}</span><button type="button" className="text-sm font-semibold text-blue-600 dark:text-blue-300" disabled={Boolean(webOrder || pendingSale)} onClick={()=>scanner.current?.focus()}>Volver al lector</button></div>
                <form onSubmit={e => { e.preventDefault(); scan() }} className="mb-3 flex gap-2"><div className="relative min-w-0 flex-1"><Barcode size={21} className="absolute left-3 top-3 text-blue-600" /><input ref={scanner} aria-label="Escanear código" className="pos-input pl-11 font-mono" value={code} onChange={e => setCode(e.target.value)} autoComplete="off" autoCapitalize="off" placeholder="SKU o código de barras + Enter" disabled={Boolean(webOrder || pendingSale)} /></div><button type="submit" className="pos-primary" disabled={Boolean(webOrder || pendingSale)}>Agregar</button></form>
                <div className="relative"><Search size={17} className="absolute left-3 top-3 text-slate-400" /><input ref={searchRef} aria-label="Buscar productos" className="pos-input pl-10" placeholder="Buscar nombre, SKU o código (mín. 2 caracteres)" value={query} onChange={e => setQuery(e.target.value)} disabled={Boolean(webOrder || pendingSale)} /></div>
                {found.length > 0 && !webOrder && !pendingSale && <div className="mt-2 max-h-48 overflow-auto rounded-lg border border-slate-200 dark:border-slate-700">{found.map(product => <button key={product.id} type="button" onClick={() => addProduct(product, true)} className="flex w-full items-center justify-between gap-2 border-b border-slate-100 p-3 text-left text-sm last:border-0 hover:bg-blue-50 dark:border-slate-800 dark:hover:bg-slate-800"><span><strong>{product.name}</strong><small className="block text-slate-500">{product.sku} · stock {product.stock}</small></span><span className="whitespace-nowrap font-semibold">{sol(product.price)}</span></button>)}</div>}
                <div className="mb-1 mt-3 flex flex-wrap items-center gap-2">
                  <button type="button" className="pos-secondary inline-flex items-center gap-2" disabled={Boolean(webOrder || pendingSale) || frozen} onClick={() => setCameraOpen(true)}>
                    <Camera size={16} aria-hidden="true" /> Escanear con cámara
                  </button>
                  <span className="text-xs text-slate-500 dark:text-slate-400">Usa la cámara del celular para leer el código de barras.</span>
                </div>
                <div className="mt-5 overflow-x-auto"><table className="pos-table"><thead><tr><th>Producto</th><th>Precio</th><th>Cantidad</th><th>Importe</th><th /></tr></thead><tbody>{(webOrder ? webOrder.items.map(line => ({ ...line, id: line.productId, price: String(line.unitPrice), stock: null })) : cart).map(line => <tr key={line.id} className={lastIdentified?.id === line.id ? 'bg-blue-50 dark:bg-blue-950/40' : ''}><td><strong>{line.name}</strong><small className="block font-mono text-xs text-slate-500 dark:text-slate-400">{line.sku}</small><small className="text-slate-500 dark:text-slate-400">{line.stock === null ? (webOrder || pendingSale?.orderId ? 'Reservado en pedido web' : 'Se revalidará al cobrar') : skipStock ? `Stock actual ${line.stock} · no se descontará` : `${line.stock} disponibles`}</small></td><td>{sol(line.price)}</td><td><input aria-label={`Cantidad ${line.name}`} type="number" min={1} max={1000000} className="pos-input w-20" disabled={Boolean(webOrder || pendingSale)} value={line.quantity} onChange={e => setCart(current => current.map(row => row.id === line.id ? { ...row, quantity: Math.max(1, Math.min(1000000, Number(e.target.value) || 1)) } : row))} /></td><td className="font-semibold">{sol(amount(safe(line.price) * BigInt(line.quantity)))}</td><td><button type="button" aria-label={`Retirar ${line.name}`} disabled={Boolean(webOrder || pendingSale)} className="pos-icon text-red-500" onClick={() => setCart(current => current.filter(row => row.id !== line.id))}><Trash2 size={16} /></button></td></tr>)}</tbody></table>{!cart.length && !webOrder && <div className="flex flex-col items-center gap-2 py-12 text-center text-slate-400"><Package size={38} strokeWidth={1.2} /><p className="font-semibold">Tu venta empieza con un producto</p><p className="text-xs">Usa el lector o la búsqueda manual.</p></div>}</div>
                {!!cart.length && !pendingSale && !webOrder && <button type="button" className="pos-secondary mt-3" onClick={async () => { try { const fresh = await Promise.all(cart.map(line => api.inventory.lookup(line.sku, token))); setCart(current => current.map(line => { const product = fresh.find(row => row.id === line.id); return { ...line, price: String(product.price), stock: product.stock } })); notify('Precios y existencias actualizados. Revisa el total y los pagos.') } catch (error) { notify(error.message, 'error') } }}><RefreshCw size={14} /> Actualizar precios y stock</button>}
              </Panel>
              <details id="pos-cliente" className="pos-panel" open={customerOpen} onToggle={e=>setCustomerOpen(e.currentTarget.open)}>
                <summary className="cursor-pointer font-semibold">Cliente o pedido por referencia</summary>
                <p className="my-3 text-sm text-slate-500 dark:text-slate-400">Escribe el DNI o RUC y pulsa Agregar. Si ya existe en tu base, se cargan sus datos; si no, podrás agregarlo y consultar RENIEC/SUNAT.</p>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="flex flex-wrap items-end gap-2 sm:col-span-2">
                    <label className="pos-label min-w-[200px] flex-1">DNI / Documento
                      <input
                        aria-label="DNI del cliente"
                        className="pos-input font-mono"
                        value={customer.document}
                        maxLength={40}
                        disabled={Boolean(webOrder || pendingSale) || Boolean(customer.id)}
                        onChange={e => changeCustomerDocument(e.target.value)}
                        onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); void lookupCustomerByDocument() } }}
                        placeholder="DNI o documento"
                        autoComplete="off"
                      />
                    </label>
                    <button type="button" className="pos-secondary" onClick={() => void lookupCustomerByDocument()} disabled={Boolean(webOrder || pendingSale) || Boolean(customer.id) || customerCreating || !customer.document.trim() || customerLookup.status === 'searching'}>
                      {customerLookup.status === 'searching' ? 'Buscando…' : 'Agregar cliente'}
                    </button>
                    {customer.id && (
                      <button type="button" className="pos-secondary" onClick={() => { setCustomer({ id: '', document: '', name: '', phone: '', address: '', email: '' }); setCustomerLookup({ status: 'idle', message: '' }); setCustomerCreating(false) }}>Buscar otro</button>
                    )}
                  </div>
                  {customerLookup.status === 'found' && customer.id && (
                    <div className="rounded-xl border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-950 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-100 sm:col-span-2">
                      <p className="font-semibold">Cliente registrado: {customer.name}</p>
                      <p className="mt-1 text-xs">{customerDocumentIsRuc ? 'RUC' : 'DNI'} {customer.document}{customer.phone ? ` · Tel. ${customer.phone}` : ''}{customer.email ? ` · ${customer.email}` : ''}</p>
                      {customer.address && <p className="mt-1 text-xs">{customer.address}</p>}
                    </div>
                  )}
                  {['missing', 'local-missing'].includes(customerLookup.status) && !customerCreating && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100 sm:col-span-2">
                      <span>{customerLookup.message || 'No se encontró un cliente con ese DNI.'}</span>
                      <button type="button" className="pos-primary text-xs" onClick={() => startNewCustomer()}>Agregar nuevo cliente</button>
                    </div>
                  )}
                  {customerCreating && (
                    <>
                      {customerLookup.message && (
                        <div className={`rounded-xl border p-3 text-xs sm:col-span-2 ${customerLookup.status === 'missing' ? 'border-amber-300 bg-amber-50 text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100' : 'border-sky-300 bg-sky-50 text-sky-950 dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-100'}`}>
                          {customerLookup.message}
                        </div>
                      )}
                      <label className="pos-label">{customerDocumentIsRuc ? 'Razón social' : 'Nombre del cliente'}
                        <input aria-label={customerDocumentIsRuc ? 'Razón social del cliente' : 'Nombre del cliente'} className="pos-input" value={customer.name} maxLength={120} onChange={e => setCustomer(current => ({ ...current, name: e.target.value }))} placeholder={customerDocumentIsRuc ? 'Razón social' : 'Nombre y apellido'} />
                      </label>
                      <label className="pos-label">Teléfono
                        <input aria-label="Teléfono del cliente" className="pos-input" value={customer.phone} maxLength={40} onChange={e => setCustomer(current => ({ ...current, phone: e.target.value }))} placeholder="Teléfono" />
                      </label>
                      <label className="pos-label sm:col-span-2">Dirección
                        <input aria-label="Dirección del cliente" className="pos-input" value={customer.address} maxLength={240} onChange={e => setCustomer(current => ({ ...current, address: e.target.value }))} placeholder="Dirección" />
                      </label>
                      <label className="pos-label sm:col-span-2">Correo (opcional)
                        <input aria-label="Correo del cliente" type="email" className="pos-input" value={customer.email} maxLength={120} onChange={e => setCustomer(current => ({ ...current, email: e.target.value }))} placeholder="correo@ejemplo.com" />
                      </label>
                      <div className="flex flex-wrap gap-2 sm:col-span-2">
                        {customerLookup.status !== 'provider' && (
                          <button type="button" className="pos-secondary" onClick={() => void lookupCustomerByDocument({ consultExternal: true })} disabled={customerLookup.status === 'searching' || !customer.document.trim()}>
                            {customerLookup.status === 'searching' ? 'Consultando…' : consultLabel}
                          </button>
                        )}
                        <button type="button" className="pos-primary" onClick={() => void saveNewCustomer()} disabled={savingCustomer}>{savingCustomer ? 'Guardando…' : 'Guardar cliente'}</button>
                        <button type="button" className="pos-secondary" onClick={() => cancelNewCustomer()}>Cancelar</button>
                      </div>
                    </>
                  )}
                  {!customer.id && !customerCreating && customerLookup.status === 'idle' && (
                    <label className="pos-label sm:col-span-2">Nombre (opcional)
                      <input className="pos-input" value={customer.name} maxLength={120} disabled={Boolean(webOrder || pendingSale)} onChange={e => setCustomer(current => ({ ...current, name: e.target.value }))} placeholder="Consumidor final" />
                    </label>
                  )}
                </div>
                <div className="mt-4 flex flex-wrap gap-2">
                  <input aria-label="ID de pedido web" className="pos-input min-w-0 flex-1" value={webId} onChange={e => setWebId(e.target.value)} placeholder="ID de pedido web existente" />
                  <button type="button" onClick={loadWeb} disabled={!webId.trim()} className="pos-secondary">Cargar pedido</button>
                </div>
                {webOrder && <p className="mt-2 text-xs text-blue-600 dark:text-blue-400">Pedido {webOrder.id}: stock ya reservado. Este cobro no vuelve a descontarlo.</p>}
              </details>
              <section className="pos-panel">
                <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold">
                  <input type="checkbox" checked={shipping.enabled} disabled={testMode} onChange={e => toggleShipping(e.target.checked)} className="h-4 w-4" />
                  <Truck size={16} aria-hidden="true" /> Envío agencia
                </label>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Genera una clave de 4 dígitos al confirmar la venta. Los datos de quien recibe se toman del cliente registrado; solo indica empresa, departamento, provincia y distrito.</p>
                {testMode && <p className="mt-2 text-xs text-amber-700 dark:text-amber-300">No disponible en modo prueba.</p>}
                {shipping.enabled && (
                  <div className="mt-4 grid gap-3 sm:grid-cols-2">
                    <label className="pos-label">Empresa de cargo
                      <select aria-label="Empresa de cargo" className="pos-input" value={shipping.companyId} onChange={e => setShipping(current => ({ ...current, companyId: e.target.value }))}>
                        {!companies.length && <option value="">Sin empresas guardadas</option>}
                        {companies.map(company => <option key={company.id} value={company.id}>{company.name}</option>)}
                      </select>
                    </label>
                    <div className="sm:col-span-2">
                      <p className="pos-label">Destinatario (cliente registrado)</p>
                      {customer.id ? (
                        <div className="rounded-xl border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-950 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-100">
                          <p className="font-semibold">{customer.name}</p>
                          <p className="mt-1 text-xs">DNI {customer.document}{customer.phone ? ` · Tel. ${customer.phone}` : ''}{customer.email ? ` · ${customer.email}` : ''}</p>
                          {customer.address && <p className="mt-1 text-xs">{customer.address}</p>}
                        </div>
                      ) : (
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100">
                          <span>Busca o agrega el cliente por DNI arriba, en «Cliente o pedido por referencia», para completar el envío.</span>
                          <button type="button" className="pos-secondary text-xs" onClick={() => { setCustomerOpen(true); document.getElementById('pos-cliente')?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }}>Elegir cliente</button>
                        </div>
                      )}
                    </div>
                    <label className="flex items-center gap-2 text-sm sm:col-span-2">
                      <input type="checkbox" checked={shipping.isProvince} onChange={e => setShipping(current => ({ ...current, isProvince: e.target.checked }))} className="h-4 w-4" />
                      Envío a provincia
                    </label>
                    <div className="sm:col-span-2">
                      <UbigeoSelector
                        value={{ departamento: shipping.department, provincia: shipping.province, distrito: shipping.district }}
                        onChange={(ubigeo) => setShipping(current => ({ ...current, department: ubigeo.departamento, province: ubigeo.provincia, district: ubigeo.distrito }))}
                      />
                    </div>
                    <label className="pos-label sm:col-span-2">Agencia o dirección de recojo (opcional)
                      <input aria-label="Dirección de agencia del envío" className="pos-input" maxLength={240} value={shipping.agencyAddress} onChange={e => setShipping(current => ({ ...current, agencyAddress: e.target.value }))} placeholder="Opcional" />
                    </label>
                    {!companies.length && <p className="text-xs text-amber-700 dark:text-amber-300 sm:col-span-2">No hay empresas de cargo guardadas. Agrégalas en Envíos por agencia.</p>}
                  </div>
                )}
              </section>
            </div>
            <Panel id="pos-checkout" title="Cobro" subtitle={pendingSale ? `Pendiente ${pendingSale.id}` : 'Revisión y confirmación de pagos'} className="pos-checkout h-fit">
              <div className="mb-4 space-y-2 border-b border-slate-200 pb-4 dark:border-slate-700"><p className="flex justify-between text-sm text-slate-500 dark:text-slate-400"><span>Subtotal</span><span>{sol(pendingSale?.subtotal || webOrder?.total || amount(subtotal))}</span></p>{isAdmin && !webOrder && !pendingSale && <details className="workspace-disclosure"><summary>Descuento autorizado{safe(discount) > 0n ? ` · ${sol(discount)}` : " (opcional)"}</summary><div className="grid grid-cols-2 gap-2"><label className="pos-label">Descuento S/<input aria-label="Descuento autorizado" className="pos-input" value={discount} onChange={e => setDiscount(e.target.value)} inputMode="decimal" /></label><label className="pos-label">Motivo del descuento<input className="pos-input" value={discountReason} onChange={e => setDiscountReason(e.target.value)} maxLength={240} /></label></div></details>}<p className="flex items-center justify-between pt-2"><span className="font-semibold">Total a cobrar</span><strong data-testid="pos-total" className="text-3xl tracking-tight">{sol(amount(total))}</strong></p></div>
              {!testMode && !webOrder && !pendingSale?.orderId && (
                <label className={`mb-4 flex items-start gap-2 rounded-xl border p-3 text-sm ${skipStock ? 'border-amber-300 bg-amber-50 text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100' : 'border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-300'}`}>
                  <input type="checkbox" checked={skipStock} disabled={Boolean(pendingSale)} onChange={e => setSkipStock(e.target.checked)} className="mt-1 h-4 w-4" />
                  <span><strong className="block">Venta sin descontar stock</strong><small className="block text-xs opacity-80">Guarda la venta y aparece en reportes, pero no modifica las existencias.</small></span>
                </label>
              )}
              <div className="pos-payment-scroll"><PaymentEditor rows={payments} setRows={setPayments} config={config} total={total} />
              <p className="my-4 flex justify-between border-t border-slate-200 pt-3 text-sm dark:border-slate-700"><span>Asignado a pagos</span><strong>{sol(amount(paid))}</strong></p>
              </div><div className="pos-checkout-actions"><button type="button" onClick={() => sell('CONFIRM')} disabled={!ready} className="pos-primary w-full py-3.5"><CheckCircle2 size={18} /> Confirmar venta y cobro</button>
              <p role="status" className={`mt-2 text-center text-xs font-medium ${ready ? 'text-emerald-700 dark:text-emerald-300' : 'text-slate-500 dark:text-slate-400'}`}>{saleHint}</p>
              {!pendingSale && !testMode && <button type="button" disabled={!connected || frozen || scanning > 0 || (!cart.length && !webOrder) || shipping.enabled} title={shipping.enabled ? 'El envío por agencia se genera al confirmar el cobro' : undefined} onClick={() => sell('PENDING')} className="pos-secondary mt-2 w-full">Guardar pago pendiente</button>}
              <p className="mt-3 text-center text-[11px] leading-5 text-slate-400">{testMode ? 'Modo prueba: no se descuenta stock ni se guarda la venta.' : 'Comprobante interno · sin emisión fiscal SUNAT.'}<br />{skipStock ? 'La venta se registrará sin descontar stock.' : 'El servidor verifica precios y stock al confirmar.'}</p>
              </div>
            </Panel>
          </fieldset>
        </>}
        {section === 'pedidos' && <><div><p className="pos-eyebrow">Atención de pedidos</p><h1 className="text-2xl font-bold">Pedidos web por cobrar</h1><p className="mt-2 text-sm text-slate-500 dark:text-slate-400">Elige el pedido y verifica el pago antes de confirmar el cobro.</p></div><WebOrdersQueue token={token} disabled={frozen} onSelect={id=>{if(cart.length && !window.confirm('Cargar este pedido reemplazará la venta sin guardar. ¿Continuar?'))return;setWebId(id);loadWeb(id)}} /></>}
        {section === 'ventas' && <>
          <div><p className="pos-eyebrow">TRAZABILIDAD Y REPORTES</p><h1 className="text-2xl font-bold">Ventas y devoluciones</h1></div>
          <Panel title="Ventas del periodo" subtitle={`America/Lima · Del ${salesRange.from} al ${salesRange.to}. Totales de ventas confirmadas y devoluciones; los pendientes no suman.`}>
            <div className="flex flex-wrap items-end gap-3">
              <label className="pos-label">Desde<input aria-label="Ventas desde" type="date" className="pos-input" value={salesRange.from} onChange={e => setSalesRange(current => ({ ...current, from: e.target.value }))} /></label>
              <label className="pos-label">Hasta<input aria-label="Ventas hasta" type="date" className="pos-input" value={salesRange.to} onChange={e => setSalesRange(current => ({ ...current, to: e.target.value }))} /></label>
              <label className="pos-label">Mes<input aria-label="Mes de ventas" type="month" className="pos-input" value={salesRange.from.slice(0, 7)} onChange={e => { const month = e.target.value; if (!month) return; const [year, monthNumber] = month.split('-').map(Number); const lastDay = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate(); const pad = value => String(value).padStart(2, '0'); setSalesRange({ from: `${month}-01`, to: `${month}-${pad(lastDay)}` }) }} /></label>
              <div className="flex flex-wrap gap-2">
                <button type="button" className="pos-secondary text-xs" onClick={() => setSalesRange({ from: today(), to: today() })}>Hoy</button>
                <button type="button" className="pos-secondary text-xs" onClick={() => setSalesRange(monthRange())}>Este mes</button>
                <button type="button" className="pos-secondary text-xs" onClick={() => setSalesRange(previousMonthRange())}>Mes anterior</button>
                <button type="button" className="pos-secondary text-xs" onClick={() => setSalesRange({ from: '2000-01-01', to: today() })}>Todo</button>
              </div>
              <button type="button" className="pos-primary" onClick={() => void fetchSalesReport()} disabled={loadingSalesReport}>{loadingSalesReport ? 'Consultando…' : 'Consultar ventas'}</button>
            </div>
            <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-700"><small className="block text-xs text-slate-500 dark:text-slate-400">Ventas del periodo</small><strong className="mt-1 block text-2xl">{salesReport ? salesReport.rows.length : '—'}</strong></div>
              <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-700"><small className="block text-xs text-slate-500 dark:text-slate-400">Total vendido</small><strong className="mt-1 block text-2xl">{salesReport ? sol(salesReport.totals?.total || '0.00') : '—'}</strong></div>
              <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-700"><small className="block text-xs text-slate-500 dark:text-slate-400">Devoluciones</small><strong className="mt-1 block text-2xl">{salesReport ? sol(salesReport.totals?.refunded || '0.00') : '—'}</strong></div>
              <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-700"><small className="block text-xs text-slate-500 dark:text-slate-400">Neto</small><strong className="mt-1 block text-2xl">{salesReport ? sol(salesReport.totals?.net || '0.00') : '—'}</strong></div>
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              <button type="button" className="pos-secondary" onClick={() => void exportSalesRange('xlsx')}><Download size={15} /> Exportar Excel</button>
              <button type="button" className="pos-secondary" onClick={() => void exportSalesRange('csv')}><Download size={15} /> Exportar CSV</button>
            </div>
            <div className="mt-4 flex flex-wrap gap-3">
              <label className="pos-label flex-1">Buscar en ventas<input type="search" className="pos-input" value={salesQuery} onChange={e => setSalesQuery(e.target.value)} placeholder="Referencia, cliente o pedido" /></label>
              <label className="pos-label">Estado de venta<select className="pos-input" value={salesStatus} onChange={e => setSalesStatus(e.target.value)}><option value="">Todos</option>{['PENDING','CONFIRMED','CANCELLED','RETURNED','VOIDED'].map(status => <option key={status} value={status}>{statusLabel[status]}</option>)}</select></label>
            </div>
            <div className="mt-4 overflow-x-auto">
              <table className="pos-table">
                <thead><tr><th>Fecha / venta</th><th>Cliente / origen</th><th>Estado</th><th>Total</th><th>Devuelto</th><th>Neto</th><th>Envío agencia</th><th /></tr></thead>
                <tbody>
                  {visibleReportSales.map(row => <tr key={row.id}>
                    <td>{row.fecha}<small className="block font-mono text-[10px] text-slate-400">{row.id}</small></td>
                    <td>{row.customer || 'Consumidor final'}<small className="block text-slate-400">{row.orderId ? `Pedido web ${row.orderId}` : 'Venta presencial'}</small></td>
                    <td><span className="rounded-full bg-slate-100 px-2 py-1 text-xs font-semibold dark:bg-slate-800">{statusLabel[row.status] || row.status}</span></td>
                    <td className="font-semibold">{sol(row.total)}</td>
                    <td>{sol(row.refunded)}</td>
                    <td className="font-semibold">{sol(row.net)}</td>
                    <td>{row.envioAgencia || '—'}</td>
                    <td><button type="button" className="pos-secondary" onClick={() => void openSale(row.id)}>Ver venta</button></td>
                  </tr>)}
                </tbody>
              </table>
              {!visibleReportSales.length && <p className="p-4 text-sm text-slate-500 dark:text-slate-400">{loadingSalesReport ? 'Consultando ventas…' : 'Sin ventas confirmadas para el periodo y filtros seleccionados.'}</p>}
            </div>
          </Panel>
          {pendingSales.length > 0 && <Panel title="Pagos pendientes" subtitle="Ventas guardadas sin cobrar; no descuentan stock ni suman al total vendido."><div className="overflow-x-auto"><table className="pos-table"><thead><tr><th>Fecha / venta</th><th>Cliente / origen</th><th>Estado</th><th>Total</th><th /></tr></thead><tbody>{pendingSales.map(sale => <tr key={sale.id}><td>{date(sale.createdAt)}<small className="block font-mono text-[10px] text-slate-400">{sale.id}</small></td><td>{sale.customerName || 'Consumidor final'}<small className="block text-slate-400">{sale.orderId ? `Pedido web ${sale.orderId}` : 'Venta presencial'}</small></td><td><span className="rounded-full bg-slate-100 px-2 py-1 text-xs font-semibold dark:bg-slate-800">{statusLabel[sale.status]}</span></td><td className="font-semibold">{sol(sale.total)}</td><td><button type="button" className="pos-secondary" onClick={() => void openSale(sale.id)}>Ver venta</button></td></tr>)}</tbody></table></div></Panel>}
          {selectedSale && <Panel title={`Venta ${selectedSale.id}`} subtitle={`${statusLabel[selectedSale.status]} · ${selectedSale.user.nombre} ${selectedSale.user.apellido}`}><div className="mb-4 flex flex-wrap gap-2">{selectedSale.confirmedAt && <button className="pos-primary" onClick={() => ticket(selectedSale)}><Printer size={16} /> Imprimir ticket interno</button>}{selectedSale.status === 'PENDING' && <><button disabled={frozen} className="pos-primary" onClick={() => openPending(selectedSale)}>Cobrar pendiente</button><button disabled={frozen} className="pos-secondary" onClick={() => { const reason = window.prompt('Motivo de cancelación del pendiente'); if (reason?.trim()) run(`/sales/${selectedSale.id}/cancel`, { requestId: crypto.randomUUID(), reason }) }}>Cancelar pendiente</button></>}</div>
            <p className="mb-3 text-sm">{selectedSale.cancellationReason && <span className="mb-2 block">Motivo de cancelación: {selectedSale.cancellationReason}</span>}Total {sol(selectedSale.total)} · Descuento {sol(selectedSale.discount)}{selectedSale.approvedBy && ` · Aprobó ${selectedSale.approvedBy.nombre}`}</p>
            {selectedSale.payments.map(payment => <p key={payment.id} className="text-sm text-slate-500 dark:text-slate-400">{methodLabel[payment.method]} · {sol(payment.amount)} · {payment.status === 'CONFIRMED' ? 'Pago confirmado' : 'Plan pendiente'} · Vuelto {sol(payment.change)}{payment.reference && ` · Ref. ${payment.reference}`}</p>)}
            {isAdmin && selectedSale.status === 'CONFIRMED' && <fieldset disabled={frozen} className="mt-6 space-y-4 border-t border-slate-200 pt-5 dark:border-slate-700"><h3 className="font-bold">Devolución o anulación</h3><p className="text-xl font-bold" data-testid="refund-amount">Reembolso a realizar: {sol(amount(expectedRefund))}</p><div className="overflow-x-auto"><table className="pos-table"><thead><tr><th>Producto</th><th>Vendidas / devueltas</th><th>Devolver</th><th>Vendible</th></tr></thead><tbody>{selectedSale.items.map(line => { const returned = line.returns.reduce((sum, item) => sum + item.quantity, 0); const choice = refund.lines[line.id] || { quantity: 0, restock: true }; return <tr key={line.id}><td>{line.name}</td><td>{line.quantity} / {returned}</td><td><input aria-label={`Devolver ${line.name}`} type="number" min={0} max={line.quantity - returned} className="pos-input w-20" value={choice.quantity} onChange={e => setRefund(current => ({ ...current, lines: { ...current.lines, [line.id]: { ...choice, quantity: e.target.value } } }))} /></td><td><label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={choice.restock} onChange={e => setRefund(current => ({ ...current, lines: { ...current.lines, [line.id]: { ...choice, restock: e.target.checked } } }))} />Vuelve a stock</label></td></tr> })}</tbody></table></div><p className="text-xs text-slate-500 dark:text-slate-400">Si está dañado, desmarca “Vuelve a stock”. Se conserva la entrada y la salida por daño sin aumentar stock vendible. El servidor calcula el reembolso con el descuento original.</p><div className="grid gap-3 sm:grid-cols-2"><label className="pos-label">Operación<select aria-label="Operación de devolución" className="pos-input" value={refund.kind} onChange={e => setRefund(current => ({ ...current, kind: e.target.value }))}><option value="RETURN">Devolución parcial o total</option><option value="VOID">Anulación: todas las unidades restantes</option></select></label><label className="pos-label">Método de reembolso<select aria-label="Método de reembolso" className="pos-input" value={refund.method} onChange={e => setRefund(current => ({ ...current, method: e.target.value }))}>{config.methods.map(method => <option key={method.key} value={method.key}>{methodLabel[method.key]}</option>)}</select></label><label className="pos-label">Motivo<input aria-label="Motivo de devolución" className="pos-input" value={refund.reason} maxLength={240} onChange={e => setRefund(current => ({ ...current, reason: e.target.value }))} /></label><label className="pos-label">Referencia del reembolso<input className="pos-input" value={refund.reference} maxLength={120} onChange={e => setRefund(current => ({ ...current, reference: e.target.value }))} /></label></div><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={refund.verified} onChange={e => setRefund(current => ({ ...current, verified: e.target.checked }))} />Realicé y verifiqué el reembolso por el método seleccionado.</label><button className="pos-primary" onClick={submitRefund} disabled={!refund.verified}>Registrar devolución y reembolso</button></fieldset>}
            {selectedSale.refunds.map(row => <div key={row.id} className="mt-3 rounded-xl bg-slate-100 p-3 text-sm dark:bg-slate-800"><strong>{row.kind === 'VOID' ? 'Anulación' : 'Devolución'} · {sol(row.amount)} · {methodLabel[row.method]}</strong><p>{row.reason}</p><small>{date(row.createdAt)} · {row.userId} · {row.id}</small></div>)}
          </Panel>}
        </>}
        {section === 'reportes' && <>
          <div><p className="pos-eyebrow">CONTROL Y CONCILIACIÓN</p><h1 className="text-2xl font-bold">Reportes del negocio</h1></div>
          <Panel title="Filtros" subtitle="America/Lima. Los importes son registros del negocio, no confirmación automática del banco."><div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3"><label className="pos-label">Reporte<select aria-label="Reporte" className="pos-input" value={filters.type} onChange={e => setFilters(current => ({ ...current, type: e.target.value }))}>{[['sales','Ventas'],['payments','Pagos por método'],['products','Ventas por producto'],['refunds','Devoluciones'],['low-stock','Stock bajo']].map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label><label className="pos-label">Desde<input className="pos-input" type="date" value={filters.from} onChange={e => setFilters(current => ({ ...current, from: e.target.value }))} /></label><label className="pos-label">Hasta<input className="pos-input" type="date" value={filters.to} onChange={e => setFilters(current => ({ ...current, to: e.target.value }))} /></label><label className="pos-label">Método<select className="pos-input" value={filters.method} onChange={e => setFilters(current => ({ ...current, method: e.target.value }))}><option value="">Todos</option>{Object.entries(methodLabel).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>{isAdmin && <label className="pos-label">Usuario<select aria-label="Usuario del reporte" className="pos-input" value={filters.userId} onChange={e => setFilters(current => ({ ...current, userId: e.target.value }))}><option value="">Todos los usuarios</option>{operators.map(operator => <option key={operator.id} value={operator.id}>{operator.nombre} {operator.apellido}</option>)}</select></label>}<label className="pos-label">Buscar producto<input aria-label="Buscar producto del reporte" className="pos-input" value={query} onChange={e => { setQuery(e.target.value); setFilters(current => ({ ...current, productId: '' })) }} placeholder="Nombre o SKU (mín. 2 letras)" /></label><label className="pos-label">Producto<select aria-label="Producto del reporte" className="pos-input" value={filters.productId} onChange={e => setFilters(current => ({ ...current, productId: e.target.value }))}><option value="">Todos los productos</option>{found.map(product => <option key={product.id} value={product.id}>{product.name} ({product.sku})</option>)}</select></label></div><div className="mt-4 flex flex-wrap gap-2"><button className="pos-primary" onClick={showReport}>Consultar reporte</button><button className="pos-secondary" onClick={exportExcelReport}>Exportar Excel</button><button className="pos-secondary" onClick={exportReport}>Exportar CSV</button><button className="pos-secondary" onClick={() => refresh().catch(error => notify(error.message, 'error'))}><RefreshCw size={15} /> Actualizar</button></div></Panel>
          {report && <Panel title="Resultados" subtitle={`${report.rows.length} registros · ${report.timeZone}`}><p className="mb-3 text-sm text-slate-500 dark:text-slate-400">{report.costs}</p>{report.totals.net && <p className="mb-4 font-semibold">Ventas: {sol(report.totals.total)} · Devoluciones: {sol(report.totals.refunded)} · Neto: {sol(report.totals.net)}</p>}<div className="max-h-[520px] overflow-auto"><table className="pos-table"><thead><tr>{Object.keys(report.rows[0] || { resultado: '' }).map(key => <th key={key}>{reportLabels[key] || key}</th>)}</tr></thead><tbody>{report.rows.map((row, index) => <tr key={index}>{Object.entries(row).map(([key, value]) => <td key={key}>{value === null ? 'No disponible' : key === 'method' ? methodLabel[value] || value : key === 'status' ? statusLabel[value] || value : key === 'userId' || key === 'approvedById' ? operators.find(operator => operator.id === value)?.nombre || value : monetaryColumns.has(key) ? sol(value) : String(value)}</td>)}</tr>)}</tbody></table>{!report.rows.length && <p className="p-4 text-sm text-slate-500">Sin registros para este periodo.</p>}</div></Panel>}
          <Panel title="Comprobantes electrónicos" subtitle="El ticket interno no es boleta ni factura electrónica SUNAT."><p className="mb-3 text-sm">Estado: <strong>{fiscal?.enabled ? 'Adaptador configurado' : 'Sin proveedor configurado'}</strong>. No se envían ni aceptan documentos fiscales desde esta entrega.</p><ul className="list-disc space-y-1 pl-5 text-sm text-slate-500 dark:text-slate-400">{fiscal?.missing?.map(item => <li key={item}>{item}</li>)}</ul>{isAdmin && <label className="mt-5 flex items-center gap-2 text-sm"><input type="checkbox" checked={config.allowMixed} onChange={e => api.pos.setConfig({ allowMixed: e.target.checked }, token).then(() => refresh()).catch(error => notify(error.message, 'error'))} />Permitir pagos combinados (métodos activos en Admin → Métodos de pago).</label>}</Panel>
        </>}
      </main>
      {section === 'venta' && (cart.length > 0 || webOrder) && <div className="pos-mobile-checkout"><span><small>Total a cobrar</small><strong>{sol(amount(total))}</strong></span><a href="#pos-checkout" className="pos-primary">Ir al cobro</a></div>}
      <CameraScanner open={cameraOpen} onClose={() => setCameraOpen(false)} onDetected={(value) => { setCameraOpen(false); lookupCode(value) }} />
  </div></WorkspaceShell>
}
