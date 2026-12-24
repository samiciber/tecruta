import React, { useContext, useEffect, useMemo, useRef, useState } from 'react'
import { Trash2, Save, Pencil, ChevronDown, ChevronUp, Eye } from 'lucide-react'
import { useWorkspacePreference, useWorkspaceScroll } from '../../hooks/useWorkspaceMemory.js'
import { api } from '../../services/api.js'
import { useAuth } from '../../hooks/useAuth.js'
import { ToastContext } from '../../components/ui/ToastProvider.jsx'
import { STORE_ORIGIN } from '../../app/urls.js'
import { formatCurrency } from '../../utils/formatCurrency.js'
import ProductForm, { productToFormValues } from './ProductForm.jsx'
import ProductStockPanel, { MOVEMENT_TYPE_LABEL, stockStatus } from './ProductStockPanel.jsx'

const PRODUCTS_PER_PAGE = 25
const movementTime = value => value ? new Date(value).toLocaleString('es-PE', {
  timeZone: 'America/Lima', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit',
}) : ''
const activityTime = product => {
  const time = Date.parse(product.updatedAt || product.createdAt || '')
  return Number.isFinite(time) ? time : 0
}

function ProductPagination({ page, pages, total, onChange, position }) {
  if (total <= PRODUCTS_PER_PAGE) return null
  return <nav aria-label={`Páginas de productos (${position})`} className="flex flex-wrap items-center justify-between gap-3">
    <p className="text-sm text-ink-soft dark:text-paper/70">25 productos por página</p>
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" className="btn-secondary disabled:opacity-40" disabled={page <= 1} onClick={() => onChange(page - 1)}>Anterior</button>
      <label className="flex items-center gap-2 text-sm" htmlFor={`products-page-${position}`}>Página
        <select id={`products-page-${position}`} className="input-tr w-20" value={page} onChange={event => onChange(Number(event.target.value))}>
          {Array.from({ length: pages }, (_, index) => <option key={index + 1} value={index + 1}>{index + 1}</option>)}
        </select>
        <span>de {pages}</span>
      </label>
      <button type="button" className="btn-secondary disabled:opacity-40" disabled={page >= pages} onClick={() => onChange(page + 1)}>Siguiente</button>
    </div>
  </nav>
}

function ProductRow({ product, categories, token, onSaved, onDeleted, lastMovement, recentOut }) {
  const toast = useContext(ToastContext)
  // Compatibilidad con una API aún sin /api/admin/products/:id: si falla,
  // se usa el detalle público (sin costo) para no romper la recarga.
  const refreshProduct = async () => {
    try {
      return await api.admin.getProduct(product.id, token)
    } catch {
      return api.getProductBySlug(product.slug)
    }
  }
  const [draft, setDraft] = useState({
    price: product.price,
    cost: product.cost ?? '',
    compareAtPrice: product.compareAtPrice ?? '',
    featured: product.featured,
    bestSeller: product.bestSeller,
    category: product.category,
  })
  const [saving, setSaving] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [stockOpen, setStockOpen] = useState(false)
  const [savingFull, setSavingFull] = useState(false)

  // Sincroniza los campos cuando el producto cambia (guardado rápido,
  // recarga tras un 409 o actualización desde otra pestaña).
  useEffect(() => {
    setDraft({
      price: product.price,
      cost: product.cost ?? '',
      compareAtPrice: product.compareAtPrice ?? '',
      featured: product.featured,
      bestSeller: product.bestSeller,
      category: product.category,
    })
  }, [product])

  const dirty =
    Number(draft.price) !== product.price ||
    (draft.cost === '' ? null : Number(draft.cost)) !== (product.cost ?? null) ||
    (draft.compareAtPrice === '' ? null : Number(draft.compareAtPrice)) !== product.compareAtPrice ||
    draft.featured !== product.featured ||
    draft.bestSeller !== product.bestSeller ||
    draft.category !== product.category

  const set = (field) => (e) => {
    const value = e.target.type === 'checkbox' ? e.target.checked : e.target.value
    setDraft((d) => ({ ...d, [field]: value }))
  }

  const handleSave = async () => {
    setSaving(true)
    try {
      const updated = await api.admin.updateProduct(
        product.id,
        {
          price: Number(draft.price),
          cost: draft.cost === '' ? null : Number(draft.cost),
          compareAtPrice: draft.compareAtPrice === '' ? null : Number(draft.compareAtPrice),
          featured: draft.featured,
          bestSeller: draft.bestSeller,
          category: draft.category,
        },
        token,
      )
      onSaved(updated)
      toast?.showToast(`"${product.name}" actualizado.`, 'success')
    } catch (err) {
      // Stock obsoleto: otro usuario (POS, inventario) cambió el saldo
      // después de cargar la lista. Recarga los valores actuales para que
      // la fila no quede mostrando números viejos.
      if (err.status === 409 && err.message.includes('stock cambió')) {
        try {
          const fresh = await refreshProduct()
          onSaved(fresh)
          toast?.showToast('El stock cambió en otro lugar. Se recargaron los valores actuales: revisa y vuelve a guardar.', 'error')
        } catch {
          toast?.showToast(err.message, 'error')
        }
      } else {
        toast?.showToast(err.message, 'error')
      }
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async () => {
    if (!window.confirm(`¿Eliminar "${product.name}"? Esta acción no se puede deshacer.`)) return
    try {
      await api.admin.deleteProduct(product.id, token)
      onDeleted(product.id)
      toast?.showToast(`"${product.name}" eliminado.`, 'success')
    } catch (err) {
      toast?.showToast(err.message, 'error')
    }
  }

  const handleFullSave = async (payload) => {
    setSavingFull(true)
    try {
      const updated = await api.admin.updateProduct(product.id, payload, token)
      onSaved(updated)
      setExpanded(false)
      toast?.showToast(`"${updated.name}" actualizado.`, 'success')
    } catch (err) {
      if (err.status === 409 && err.message.includes('stock cambió')) {
        try {
          const fresh = await refreshProduct()
          onSaved(fresh)
          toast?.showToast('El stock cambió en otro lugar. Se recargaron los valores actuales: revisa y vuelve a guardar.', 'error')
        } catch {
          toast?.showToast(err.message, 'error')
        }
      } else {
        toast?.showToast(err.message, 'error')
      }
    } finally {
      setSavingFull(false)
    }
  }

  const handleStockChanged = async () => {
    try {
      const fresh = await refreshProduct()
      onSaved(fresh)
    } catch (err) {
      toast?.showToast(err.message, 'error')
    }
  }
  const productStatus = stockStatus(product.stock)
  const salePrice = draft.price === '' ? NaN : Number(draft.price)
  const costValue = draft.cost === '' ? null : Number(draft.cost)
  const profitInfo = Number.isFinite(salePrice) && salePrice >= 0 && costValue !== null && Number.isFinite(costValue) && costValue >= 0
    ? { profit: salePrice - costValue, margin: salePrice > 0 ? ((salePrice - costValue) / salePrice) * 100 : null }
    : null

  return (
    <>
      <tr data-unsaved={dirty || expanded || stockOpen ? 'true' : undefined} className="border-b border-paper-line last:border-0 dark:border-night-line">
        <td className="py-2.5 pr-3">
          <div className="flex items-center gap-2.5">
            <img src={product.image} alt="" className="h-10 w-10 shrink-0 rounded-lg object-cover" />
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-ink dark:text-paper">{product.name}</p>
              <p className="truncate font-mono text-xs text-ink-soft dark:text-paper/50">{product.slug}{product.sku ? ` · ${product.sku}` : ''}</p>
              {(product.barcode || product.barcodes?.length > 0) && (
                <p className="truncate font-mono text-[11px] text-ink-soft/90 dark:text-paper/45">
                  Código: {product.barcode || product.barcodes[0]}{product.barcodes?.length > 1 ? ` · +${product.barcodes.length - 1}` : ''}
                </p>
              )}
            </div>
          </div>
        </td>
        <td className="py-2.5 pr-3">
          <select value={draft.category} onChange={set('category')} className="input-tr h-9 py-0 text-xs">
            {categories.map((c) => (
              <option key={c.slug} value={c.slug}>
                {c.name}
              </option>
            ))}
          </select>
        </td>
        <td className="py-2.5 pr-3">
          <input type="number" step="0.01" value={draft.price} onChange={set('price')} className="input-tr h-9 w-24 py-0 text-xs" />
        </td>
        <td className="py-2.5 pr-3">
          <input
            type="number"
            min="0"
            step="0.01"
            value={draft.cost}
            onChange={set('cost')}
            placeholder="—"
            aria-label={`Costo de compra de ${product.name}`}
            className="input-tr h-9 w-24 py-0 text-xs"
          />
          {profitInfo ? (
            <p className={`mt-1 text-[11px] font-semibold ${profitInfo.profit >= 0 ? 'text-signal-green' : 'text-signal-red'}`}>
              {profitInfo.profit >= 0 ? 'Ganancia' : 'Pérdida'} {formatCurrency(profitInfo.profit)}
              {profitInfo.margin != null ? ` · ${profitInfo.margin.toFixed(1)}%` : ''}
            </p>
          ) : (
            <p className="mt-1 text-[10px] text-ink-soft/60 dark:text-paper/40">Sin costo</p>
          )}
        </td>
        <td className="py-2.5 pr-3">
          <input
            type="number"
            step="0.01"
            value={draft.compareAtPrice}
            onChange={set('compareAtPrice')}
            placeholder="—"
            className="input-tr h-9 w-24 py-0 text-xs"
          />
        </td>
        <td className="py-2.5 pr-3">
          <div className="flex items-center gap-2">
            <span className="font-mono text-sm font-bold text-ink dark:text-paper">{product.stock}</span>
            <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${productStatus.cls}`}>{productStatus.label}</span>
          </div>
          <button
            type="button"
            onClick={() => { setStockOpen((value) => !value); setExpanded(false) }}
            aria-expanded={stockOpen}
            aria-label={`Stock e historial de ${product.name}`}
            className="mt-1 text-xs font-semibold text-route underline decoration-dotted underline-offset-2 hover:decoration-solid"
          >
            {stockOpen ? 'Ocultar stock' : 'Stock / movimiento'}
          </button>
          {lastMovement ? (
            <p
              className={`mt-1 text-[11px] font-semibold ${lastMovement.direction === 'IN' ? 'text-signal-green' : 'text-signal-red'}`}
              title={`${MOVEMENT_TYPE_LABEL[lastMovement.type] || lastMovement.type}: ${lastMovement.reason} · ${movementTime(lastMovement.occurredAt || lastMovement.createdAt)}`}
            >
              Último: {lastMovement.direction === 'IN' ? '+' : '−'}{lastMovement.quantity} · {MOVEMENT_TYPE_LABEL[lastMovement.type] || lastMovement.type}
            </p>
          ) : (
            <p className="mt-1 text-[11px] text-ink-soft/60 dark:text-paper/40">Sin movimientos</p>
          )}
          {recentOut && lastMovement?.direction !== 'OUT' && (
            <p className="mt-0.5 text-[10px] text-ink-soft/70 dark:text-paper/45">
              Vendido/descontado: {movementTime(recentOut.lastOutAt)}
            </p>
          )}
        </td>
        <td className="py-2.5 pr-3 text-center">
          <input type="checkbox" checked={draft.featured} onChange={set('featured')} className="h-4 w-4 rounded border-paper-line text-route dark:border-night-line" />
        </td>
        <td className="py-2.5 pr-3 text-center">
          <input type="checkbox" checked={draft.bestSeller} onChange={set('bestSeller')} className="h-4 w-4 rounded border-paper-line text-route dark:border-night-line" />
        </td>
        <td className="py-2.5">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleSave}
              disabled={!dirty || saving}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-route transition-colors hover:bg-route-soft disabled:opacity-30 dark:hover:bg-route-softDark"
              aria-label="Guardar cambios rápidos"
              title="Guardar cambios rápidos"
            >
              <Save className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setExpanded((value) => { const next = !value; if (next) setStockOpen(false); return next })}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-ink-soft transition-colors hover:bg-ink/5 dark:text-paper/60 dark:hover:bg-paper/10"
              aria-label={expanded ? 'Ocultar edición completa' : 'Editar todo (imágenes, descripción, tags, specs)'}
              title="Editar todo (imágenes, descripción, tags, specs)"
            >
              {expanded ? <ChevronUp className="h-4 w-4" /> : <Pencil className="h-4 w-4" />}
            </button>
            <a
              href={`${STORE_ORIGIN}/producto/${product.slug}`}
              target="_blank"
              rel="noopener noreferrer"
              className="flex h-8 w-8 items-center justify-center rounded-lg text-ink-soft transition-colors hover:bg-ink/5 dark:text-paper/60 dark:hover:bg-paper/10"
              aria-label={`Ver ${product.name} en la tienda`}
              title="Ver en la tienda"
            >
              <Eye className="h-4 w-4" />
            </a>
            <button
              type="button"
              onClick={handleDelete}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-signal-red transition-colors hover:bg-signal-red/10"
              aria-label="Eliminar producto"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        </td>
      </tr>
      {expanded && (
        <tr className="border-b border-paper-line last:border-0 dark:border-night-line">
          <td colSpan={9} className="bg-paper px-3 py-4 dark:bg-night">
            <ProductForm
              categories={categories}
              initialValues={productToFormValues(product)}
              submitting={savingFull}
              submitLabel="Guardar cambios"
              onCancel={() => setExpanded(false)}
              onSubmit={handleFullSave}
            />
          </td>
        </tr>
      )}
      {stockOpen && (
        <tr className="border-b border-paper-line last:border-0 dark:border-night-line">
          <td colSpan={9} className="bg-paper px-3 py-4 dark:bg-night">
            <ProductStockPanel product={product} token={token} onChanged={handleStockChanged} />
          </td>
        </tr>
      )}
    </>
  )
}

export default function AdminProducts() {
  const { token } = useAuth()
  const toast = useContext(ToastContext)
  const [products, setProducts] = useState([])
  const [categories, setCategories] = useState([])
  const [lastMovements, setLastMovements] = useState({})
  const [recentOut, setRecentOut] = useState({})
  const [movementRefresh, setMovementRefresh] = useState(0)
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useWorkspacePreference('products-search', new URLSearchParams(location.search).get('buscar') || '')
  useEffect(() => { const requested = new URLSearchParams(window.location.search).get('buscar'); if (requested !== null) setSearch(requested) }, [])
  const [stockFilter, setStockFilter] = useWorkspacePreference('products-stock-filter', 'all', (value) => ['all', 'out', 'negative', 'critical', 'recent-out'].includes(value))
  const [showCreate, setShowCreate] = useState(false)
  const [creating, setCreating] = useState(false)
  const [page, setPage] = useState(1)
  const listRef = useRef(null)
  const summaryRef = useRef(null)
  useWorkspaceScroll(!loading)

  useEffect(() => {
    // Categorías: TODO el árbol (nuevas + heredadas) con la ruta completa en la
    // etiqueta, para poder reasignar sin perder la categoría actual.
    const withPaths = (rows) => {
      const byId = new Map(rows.map((r) => [r.id, r]))
      const label = (r) => (r.parentId && byId.get(r.parentId) ? `${label(byId.get(r.parentId))} › ${r.name}` : r.name)
      return rows.map((r) => ({ slug: r.slug, name: r.legacy ? `${r.name} (heredada)` : label(r) })).sort((a, b) => a.name.localeCompare(b.name))
    }
    // El endpoint admin trae el costo de compra. Si la API aún no lo tiene
    // (despliegue pendiente), se usa el catálogo público para no bloquear
    // la pantalla.
    const loadProducts = async () => {
      try {
        return await api.admin.getProducts(token)
      } catch {
        return api.getProducts()
      }
    }
    Promise.all([loadProducts(), api.admin.getCategoryTree(token).then(withPaths)])
      .then(([p, c]) => {
        setProducts(p)
        setCategories(c)
      })
      .catch((err) => toast?.showToast(err.message, 'error'))
      .finally(() => setLoading(false))
  }, [token])

  const sortedProducts = useMemo(() => [...products].sort((a, b) => activityTime(b) - activityTime(a)), [products])
  const productIdsKey = useMemo(() => products.map((product) => product.id).join(','), [products])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    const matchesStock = (p) =>
      stockFilter === 'all' ||
      (stockFilter === 'out' && p.stock === 0) ||
      (stockFilter === 'negative' && p.stock < 0) ||
      (stockFilter === 'critical' && p.stock <= 0) ||
      (stockFilter === 'recent-out' && Boolean(recentOut[p.id]))
    return sortedProducts.filter((p) => matchesStock(p) && (
      !q || p.name.toLowerCase().includes(q) || p.slug.toLowerCase().includes(q) || (p.sku || '').toLowerCase().includes(q)
      || (p.barcode || '').toLowerCase().includes(q) || (p.barcodes || []).some((code) => String(code).toLowerCase().includes(q))
    ))
  }, [sortedProducts, search, stockFilter, recentOut])

  const pages = Math.max(1, Math.ceil(filtered.length / PRODUCTS_PER_PAGE))
  const currentPage = Math.min(page, pages)
  const start = (currentPage - 1) * PRODUCTS_PER_PAGE
  const visibleProducts = filtered.slice(start, start + PRODUCTS_PER_PAGE)
  const visibleIdsKey = visibleProducts.map((product) => product.id).join(',')
  useEffect(() => { setPage(1) }, [search, stockFilter])
  useEffect(() => { if (page > pages) setPage(pages) }, [page, pages])
  useEffect(() => {
    if (!visibleIdsKey) {
      setLastMovements({})
      return undefined
    }
    let active = true
    api.inventory
      .lastMovements(visibleIdsKey.split(','), token)
      .then((rows) => {
        if (active) setLastMovements(Object.fromEntries(rows.map((row) => [row.productId, row])))
      })
      .catch(async () => {
        try {
          const ids = visibleIdsKey.split(',')
          const rows = await Promise.all(ids.map(async (productId) => {
            const result = await api.inventory.listMovements({ productId, page: 1, pageSize: 1 }, token)
            const row = Array.isArray(result) ? result[0] : result.rows?.[0]
            return row ? [productId, row] : null
          }))
          if (active) setLastMovements(Object.fromEntries(rows.filter(Boolean)))
        } catch {
          if (active) setLastMovements({})
        }
      })
    return () => { active = false }
  }, [visibleIdsKey, token, movementRefresh])
  useEffect(() => {
    let active = true
    const load = async () => {
      let rows
      try {
        rows = await api.inventory.recentOut(7, token)
      } catch {
        // Compatibilidad con una API anterior: usa el último movimiento de cada producto.
        const ids = productIdsKey ? productIdsKey.split(',') : []
        const chunks = []
        for (let index = 0; index < ids.length; index += 50) chunks.push(ids.slice(index, index + 50))
        const movements = chunks.length ? (await Promise.all(chunks.map((chunk) => api.inventory.lastMovements(chunk, token)))).flat() : []
        const cutoff = Date.now() - 7 * 24 * 60 * 60 * 1000
        rows = movements
          .filter((row) => row.direction === 'OUT' && new Date(row.occurredAt || row.createdAt).getTime() >= cutoff)
          .map((row) => ({ productId: row.productId, lastOutAt: row.occurredAt || row.createdAt, count: 1 }))
      }
      if (active) setRecentOut(Object.fromEntries(rows.map((row) => [row.productId, row])))
    }
    load().catch(() => { if (active) setRecentOut({}) })
    return () => { active = false }
  }, [token, movementRefresh, productIdsKey])
  const changePage = next => {
    if (next === currentPage) return
    if (listRef.current?.querySelector('[data-unsaved="true"]') && !window.confirm('Hay cambios sin guardar o un editor abierto. Al cambiar de página se descartarán sus cambios pendientes. ¿Continuar?')) return
    setPage(next)
    window.requestAnimationFrame(() => {
      summaryRef.current?.scrollIntoView({ block: 'center' })
      summaryRef.current?.focus({ preventScroll: true })
    })
  }

  const handleSaved = (updated) => {
    const stamped = { ...updated, updatedAt: updated.updatedAt || new Date().toISOString() }
    setProducts((list) => list.map((p) => (p.id === stamped.id ? stamped : p)))
    setPage(1)
    setMovementRefresh((value) => value + 1)
  }
  const handleDeleted = (id) => {
    setProducts((list) => list.filter((p) => p.id !== id))
  }

  const handleCreate = async (payload) => {
    setCreating(true)
    try {
      const created = await api.admin.createProduct(payload, token)
      setProducts((list) => [{ ...created, updatedAt: created.updatedAt || new Date().toISOString() }, ...list])
      setPage(1)
      setShowCreate(false)
      toast?.showToast('Producto creado.', 'success')
    } catch (err) {
      toast?.showToast(err.message, 'error')
    } finally {
      setCreating(false)
    }
  }

  if (loading) return <p className="text-sm text-ink-soft dark:text-paper/60">Cargando productos…</p>

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="search"
            aria-label="Buscar productos por nombre, slug o SKU en todo el catálogo"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por nombre, slug o SKU…"
            className="input-tr w-full max-w-xs"
          />
          <select
            aria-label="Filtrar productos por stock"
            value={stockFilter}
            onChange={(event) => setStockFilter(event.target.value)}
            className="input-tr w-auto"
          >
            <option value="all">Todos los stocks</option>
            <option value="out">Sin stock (0)</option>
            <option value="negative">Stock negativo (&lt; 0)</option>
            <option value="critical">Sin stock o negativo (≤ 0)</option>
            <option value="recent-out">Vendidos o descontados (7 días)</option>
          </select>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-sm text-ink-soft dark:text-paper/60">{filtered.length} productos</span>
          <button type="button" onClick={() => setShowCreate((v) => !v)} className="btn-secondary">
            {showCreate ? 'Cancelar' : '+ Nuevo producto'}
          </button>
        </div>
      </div>

      {showCreate && (
        <ProductForm
          categories={categories}
          submitting={creating}
          submitLabel="Crear producto"
          onCancel={() => setShowCreate(false)}
          onSubmit={handleCreate}
        />
      )}

      <p ref={summaryRef} tabIndex={-1} role="status" className="rounded text-sm text-ink-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-route dark:text-paper/70">
        {filtered.length ? `Mostrando ${start + 1}–${Math.min(start + PRODUCTS_PER_PAGE, filtered.length)} de ${filtered.length} productos · ordenados por actividad reciente` : '0 productos'}
      </p>
      <ProductPagination page={currentPage} pages={pages} total={filtered.length} onChange={changePage} position="superior" />
      <div ref={listRef} className="overflow-x-auto rounded-xl2 border border-paper-line dark:border-night-line">
        <table className="w-full min-w-[1040px] text-left">
          <thead>
            <tr className="border-b border-paper-line bg-paper text-xs uppercase tracking-wide text-ink-soft dark:border-night-line dark:bg-night dark:text-paper/50">
              <th className="px-3 py-2.5 font-medium">Producto</th>
              <th className="px-3 py-2.5 font-medium">Categoría</th>
              <th className="px-3 py-2.5 font-medium">Precio</th>
              <th className="px-3 py-2.5 font-medium">Costo / Ganancia</th>
              <th className="px-3 py-2.5 font-medium">Antes de</th>
              <th className="px-3 py-2.5 font-medium">Stock</th>
              <th className="px-3 py-2.5 font-medium">Destacado</th>
              <th className="px-3 py-2.5 font-medium">Best seller</th>
              <th className="px-3 py-2.5 font-medium"></th>
            </tr>
          </thead>
          <tbody className="px-3">
            {visibleProducts.map((product) => (
              <ProductRow
                key={product.id}
                product={product}
                categories={categories}
                token={token}
                onSaved={handleSaved}
                onDeleted={handleDeleted}
                lastMovement={lastMovements[product.id]}
                recentOut={recentOut[product.id]}
              />
            ))}
          </tbody>
        </table>
      </div>
      <ProductPagination page={currentPage} pages={pages} total={filtered.length} onChange={changePage} position="inferior" />
      {filtered.length === 0 && <p className="text-sm text-ink-soft dark:text-paper/60">No hay productos que coincidan con la búsqueda o filtro de stock.</p>}
      <p className="text-xs text-ink-soft/70 dark:text-paper/40">
        Precio, costo, "antes de", categoría, destacado y best seller: cambia el valor y presiona <Save className="inline h-3 w-3" /> para
        guardar solo esa fila. Usa <strong>Stock / movimiento</strong> para ver el stock real, registrar entradas o salidas y consultar
        sus últimos movimientos. Usa <Pencil className="inline h-3 w-3" /> para editar imágenes, descripción, tags y
        especificaciones completas.
      </p>
    </div>
  )
}
