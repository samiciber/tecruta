import React, { useContext, useEffect, useId, useRef, useState } from 'react'
import { Plus, Pencil, X, Upload, Loader2, Package, Hash, Image as ImageIcon, FileText, Tag, List, Box, Check } from 'lucide-react'
import { ToastContext } from '../../components/ui/ToastProvider.jsx'
import { useAuth } from '../../hooks/useAuth.js'
import { api } from '../../services/api.js'
import { useUnsavedContent } from '../../hooks/useUnsavedContent.js'
import { formatCurrency } from '../../utils/formatCurrency.js'

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024 // 5MB — de sobra para una foto de producto
const MAX_MODEL_BYTES = 15 * 1024 * 1024 // 15MB — techo duro; lo ideal es 2-3MB comprimido

function FormField({ label, required = false, help, className = '', children }) {
  return (
    <label className={`flex min-w-0 flex-col gap-1.5 text-sm ${className}`}>
      <span className="text-xs font-semibold text-ink-soft dark:text-paper/70">
        {label}
        {required && <span className="text-signal-red"> *</span>}
      </span>
      {children}
      {help && <span className="text-[11px] font-normal leading-4 text-ink-soft dark:text-paper/50">{help}</span>}
    </label>
  )
}

function FormSectionHeading({ icon: Icon, title, description, required = false }) {
  return (
    <div className="mb-3 flex items-start gap-2.5">
      <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${required ? 'bg-route text-white' : 'bg-route-soft text-route dark:bg-route-softDark dark:text-blue-200'}`}>
        <Icon className="h-4 w-4" aria-hidden="true" />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="font-display text-base font-bold text-ink dark:text-paper">{title}</h3>
          <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${required ? 'bg-route/10 text-route dark:bg-route-softDark dark:text-blue-200' : 'bg-slate-100 text-ink-soft dark:bg-night dark:text-paper/60'}`}>
            {required ? 'Necesario' : 'Opcional'}
          </span>
        </div>
        {description && <p className="mt-1 text-xs leading-5 text-ink-soft dark:text-paper/60">{description}</p>}
      </div>
    </div>
  )
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result)
    reader.onerror = () => reject(new Error('No se pudo leer el archivo.'))
    reader.readAsDataURL(file)
  })
}

const emptyValues = {
  name: '',
  category: '',
  sku: '',
  barcode: '',
  brand: '',
  price: '',
  cost: '',
  compareAtPrice: '',
  stock: '0',
  stockReason: '',
  featured: false,
  bestSeller: false,
  image: '',
  images: [''],
  shortDescription: '',
  description: '',
  tags: [],
  // "Modelo" y "Código" ya vienen agregados por defecto porque son campos
  // importantes que casi siempre se usan (ver products.js) — solo hay que
  // escribir el valor, o borrar la fila si no aplica.
  specifications: [
    { label: 'Modelo', value: '' },
    { label: 'Código', value: '' },
  ],
  // --- 3D (opcional) ---
  enable3D: false,
  model3DUrl: '',
  model3DPoster: '',
  hotspots: [],
}

// Convierte un producto tal como lo devuelve la API (GET /api/products) en
// los valores iniciales que este formulario necesita, para reutilizarlo
// también al editar un producto existente.
export function productToFormValues(product) {
  return {
    name: product.name || '',
    category: product.category || '',
    sku: product.sku || '',
    barcode: product.barcode || '',
    brand: product.brand || '',
    price: product.price != null ? String(product.price) : '',
    cost: product.cost != null ? String(product.cost) : '',
    compareAtPrice: product.compareAtPrice != null ? String(product.compareAtPrice) : '',
    stock: product.stock != null ? String(product.stock) : '0',
    stockReason: '',
    featured: Boolean(product.featured),
    bestSeller: Boolean(product.bestSeller),
    image: product.image || '',
    images: product.images && product.images.length > 0 ? product.images : [''],
    shortDescription: product.shortDescription || '',
    description: product.description || '',
    tags: product.tags || [],
    specifications:
      product.specifications && product.specifications.length > 0
        ? product.specifications.map((s) => ({ label: s.label || '', value: s.value || '' }))
        : [
            { label: 'Modelo', value: '' },
            { label: 'Código', value: '' },
          ],
    enable3D: Boolean(product.enable3D),
    model3DUrl: product.model3DUrl || '',
    model3DPoster: product.model3DPoster || '',
    hotspots: Array.isArray(product.hotspots) ? product.hotspots : [],
  }
}

export default function ProductForm({ categories, brands = [], initialValues, submitting, onSubmit, onCancel, submitLabel = 'Crear producto' }) {
  const toast = useContext(ToastContext)
  const { token } = useAuth()
  const brandListId = useId()
  const isCreate = !initialValues
  const [form, setForm] = useState(() => initialValues ?? { ...emptyValues, category: categories[0]?.slug || '' })
  const [tagInput, setTagInput] = useState('')
  const initialSnapshot = initialValues ? JSON.stringify(initialValues) : ''
  const initialSnapshotRef = useRef(initialSnapshot)
  useEffect(() => {
    if (initialSnapshot === initialSnapshotRef.current) return
    initialSnapshotRef.current = initialSnapshot
    if (initialValues) setForm(initialValues)
  }, [initialSnapshot, initialValues])
  const baseline = initialValues ?? { ...emptyValues, category: categories[0]?.slug || '' }
  useUnsavedContent(JSON.stringify(form) !== JSON.stringify(baseline))
  // null cuando no hay ninguna subida en curso; si no, el identificador de
  // la fila que se está subiendo ('main' para la imagen principal, o el
  // índice del array `images`).
  const [uploadingKey, setUploadingKey] = useState(null)
  const [show3D, setShow3D] = useState(Boolean(initialValues?.enable3D))

  const set = (field) => (e) => setForm((f) => ({ ...f, [field]: e.target.value }))
  const setChecked = (field) => (e) => setForm((f) => ({ ...f, [field]: e.target.checked }))
  const categoryName = categories.find((category) => category.slug === form.category)?.name || form.category || 'Sin categoría'
  const salePrice = form.price === '' ? NaN : Number(form.price)
  const purchaseCost = form.cost === '' ? null : Number(form.cost)
  const unitProfit =
    Number.isFinite(salePrice) && salePrice >= 0 && purchaseCost !== null && Number.isFinite(purchaseCost) && purchaseCost >= 0
      ? salePrice - purchaseCost
      : null
  const stockChanged = Boolean(initialValues) && Number(form.stock) !== Number(initialValues.stock)
  const stockReasonRequired = isCreate ? Number(form.stock) > 0 : stockChanged

  // Imágenes
  const setImageAt = (i, value) => setForm((f) => ({ ...f, images: f.images.map((img, idx) => (idx === i ? value : img)) }))
  const addImage = () => setForm((f) => ({ ...f, images: [...f.images, ''] }))
  const removeImage = (i) => setForm((f) => ({ ...f, images: f.images.filter((_, idx) => idx !== i) }))

  // Sube el archivo elegido a Cloudinary (vía el backend) y coloca la URL
  // resultante en el campo correspondiente — la imagen principal si
  // `key === 'main'`, o la fila `images[key]` si es un número.
  async function handleFileUpload(key, file) {
    if (!file) return
    if (!['image/jpeg', 'image/png', 'image/gif', 'image/webp'].includes(file.type)) {
      toast?.showToast('Solo se aceptan imágenes JPEG, PNG, GIF o WebP.', 'error')
      return
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      toast?.showToast('La imagen pesa demasiado (máximo 5MB).', 'error')
      return
    }

    setUploadingKey(key)
    try {
      const dataUrl = await readFileAsDataUrl(file)
      const { url } = await api.admin.uploadImage(dataUrl, token)
      if (key === 'main') {
        setForm((f) => ({ ...f, image: url }))
      } else {
        setImageAt(key, url)
      }
      toast?.showToast('Imagen subida', 'success')
    } catch (err) {
      toast?.showToast(`No se pudo subir la imagen: ${err.message}`, 'error')
    } finally {
      setUploadingKey(null)
    }
  }

  // Igual que handleFileUpload, pero para el modelo 3D — se sube como
  // "raw" en el backend (no es una imagen). Valida extensión y peso
  // antes de intentar subirlo.
  async function handleModelUpload(file) {
    if (!file) return
    const ext = file.name.toLowerCase().split('.').pop()
    if (!['glb', 'gltf'].includes(ext)) {
      toast?.showToast('El modelo debe ser un archivo .glb o .gltf.', 'error')
      return
    }
    if (file.size > MAX_MODEL_BYTES) {
      toast?.showToast('El modelo pesa demasiado (máximo 15MB — lo ideal es comprimirlo a 2-3MB).', 'error')
      return
    }

    setUploadingKey('model3d')
    try {
      const dataUrl = await readFileAsDataUrl(file)
      const { url } = await api.admin.uploadModel(dataUrl, file.name, token)
      setForm((f) => ({ ...f, model3DUrl: url }))
      toast?.showToast('Modelo 3D subido', 'success')
    } catch (err) {
      toast?.showToast(`No se pudo subir el modelo: ${err.message}`, 'error')
    } finally {
      setUploadingKey(null)
    }
  }

  // Tags
  const addTag = () => {
    const value = tagInput.trim()
    if (!value || form.tags.includes(value)) {
      setTagInput('')
      return
    }
    setForm((f) => ({ ...f, tags: [...f.tags, value] }))
    setTagInput('')
  }
  const removeTag = (tag) => setForm((f) => ({ ...f, tags: f.tags.filter((t) => t !== tag) }))
  const handleTagKeyDown = (e) => {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault()
      addTag()
    }
  }

  // Especificaciones ({ label, value })
  const setSpecAt = (i, field, value) =>
    setForm((f) => ({ ...f, specifications: f.specifications.map((s, idx) => (idx === i ? { ...s, [field]: value } : s)) }))
  const addSpec = (label = '') => setForm((f) => ({ ...f, specifications: [...f.specifications, { label, value: '' }] }))
  const removeSpec = (i) => setForm((f) => ({ ...f, specifications: f.specifications.filter((_, idx) => idx !== i) }))

  // Hotspots 3D (Fase H) — solo tienen efecto si enable3D está activo y
  // hay un model3DUrl válido; se guardan igual aunque el 3D esté
  // apagado, por si se reactiva después.
  const setHotspotAt = (i, field, value) =>
    setForm((f) => ({ ...f, hotspots: f.hotspots.map((h, idx) => (idx === i ? { ...h, [field]: value } : h)) }))
  const addHotspot = () =>
    setForm((f) => ({
      ...f,
      hotspots: [...f.hotspots, { id: `hs-${Date.now()}`, x: '0', y: '0', z: '0', title: '', description: '' }],
    }))
  const removeHotspot = (i) => setForm((f) => ({ ...f, hotspots: f.hotspots.filter((_, idx) => idx !== i) }))

  const handleSubmit = (e) => {
    e.preventDefault()

    if (!form.name.trim() || !form.category || form.price === '' || form.cost === '') {
      toast?.showToast('Completa nombre, categoría, precio de venta y costo de compra.', 'error')
      return
    }
    if (!form.sku.trim()) {
      toast?.showToast('Ingresa el SKU del producto.', 'error')
      return
    }
    const selectedBrand = brands.find((brand) => brand.name.trim().toLocaleLowerCase() === form.brand.trim().toLocaleLowerCase())
    if (!selectedBrand) {
      toast?.showToast('Escribe y selecciona una marca existente de la lista.', 'error')
      return
    }
    if (!form.shortDescription.trim() || !form.description.trim()) {
      toast?.showToast('Completa la descripción corta y la descripción completa.', 'error')
      return
    }
    const tags = [...new Set([...form.tags, tagInput.trim()].map((tag) => tag.trim()).filter(Boolean))]
    if (!tags.length) {
      toast?.showToast('Agrega al menos una etiqueta.', 'error')
      return
    }
    if (form.stock === '' || !Number.isInteger(Number(form.stock)) || Number(form.stock) < 0) {
      toast?.showToast('Ingresa un stock válido: un número entero igual o mayor que cero.', 'error')
      return
    }
    if (stockReasonRequired && !form.stockReason.trim()) {
      toast?.showToast('Indica el motivo del cambio de stock.', 'error')
      return
    }
    if (!Number.isFinite(Number(form.price)) || Number(form.price) < 0) {
      toast?.showToast('Ingresa un precio de venta válido (0 o mayor).', 'error')
      return
    }
    if (!Number.isFinite(Number(form.cost)) || Number(form.cost) < 0) {
      toast?.showToast('Ingresa un costo de compra válido (0 o mayor).', 'error')
      return
    }
    if (form.compareAtPrice !== '' && (!Number.isFinite(Number(form.compareAtPrice)) || Number(form.compareAtPrice) < 0)) {
      toast?.showToast('Ingresa un precio anterior válido (0 o mayor).', 'error')
      return
    }

    const images = form.images.map((url) => url.trim()).filter(Boolean)
    const enteredSpecifications = form.specifications
      .map((s) => ({ label: s.label.trim(), value: s.value.trim() }))
      .filter((s) => s.label || s.value)
    if (enteredSpecifications.some((specification) => !specification.label || !specification.value)) {
      toast?.showToast('Completa la etiqueta y el valor de cada especificación que agregaste.', 'error')
      return
    }
    if (enteredSpecifications.length < 2) {
      toast?.showToast('Completa al menos dos especificaciones con etiqueta y valor.', 'error')
      return
    }
    const specifications = enteredSpecifications
    const hotspots = form.hotspots
      .filter((h) => h.title.trim())
      .map((h) => ({
        id: h.id,
        x: Number(h.x) || 0,
        y: Number(h.y) || 0,
        z: Number(h.z) || 0,
        title: h.title.trim(),
        description: h.description.trim(),
      }))

    onSubmit({
      name: form.name.trim(),
      category: form.category,
      sku: form.sku.trim(),
      barcode: form.barcode.trim() || null,
      brand: selectedBrand.name,
      price: Number(form.price),
      cost: Number(form.cost),
      compareAtPrice: form.compareAtPrice === '' ? null : Number(form.compareAtPrice),
      ...(!initialValues ? { stock: Number(form.stock) }
        : Number(form.stock) !== Number(initialValues.stock) ? { stock: Number(form.stock), expectedStock: Number(initialValues.stock) } : {}),
      stockReason: form.stockReason.trim() || null,
      featured: form.featured,
      bestSeller: form.bestSeller,
      image: form.image.trim() || images[0] || '',
      images,
      shortDescription: form.shortDescription.trim(),
      description: form.description.trim(),
      tags,
      specifications,
      enable3D: form.enable3D,
      model3DUrl: form.model3DUrl.trim() || null,
      model3DPoster: form.model3DPoster.trim() || null,
      hotspots: hotspots.length ? hotspots : null,
    })
  }

  return (
    <form
      onSubmit={handleSubmit}
      className={`product-editor-form flex w-full flex-col gap-3 rounded-2xl border bg-white p-3 shadow-card dark:bg-night-surface dark:shadow-card-dark sm:p-4 ${
        isCreate
          ? 'border-route/50 dark:border-route/60'
          : 'border-paper-line dark:border-night-line'
      }`}
    >
      <div
        className="relative flex flex-wrap items-center justify-between gap-3 overflow-hidden rounded-xl2 border border-route/25 bg-gradient-to-r from-route-soft/70 via-white to-white p-3 dark:from-route-softDark/50 dark:via-night dark:to-night sm:p-4"
      >
        <span aria-hidden="true" className="absolute inset-y-0 left-0 w-1.5 bg-route" />
        <div className="flex min-w-0 items-center gap-3 pl-2">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-route text-white shadow-sm">
            {isCreate ? <Plus className="h-5 w-5" aria-hidden="true" /> : <Pencil className="h-4 w-4" aria-hidden="true" />}
          </span>
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-route dark:text-blue-200">
              {isCreate ? 'Catálogo · alta de producto' : 'Catálogo · edición de producto'}
            </p>
            <h2 className="mt-0.5 font-display text-lg font-bold text-ink dark:text-paper">
              {isCreate ? 'Nuevo producto' : 'Editar producto'}
            </h2>
            <p className="mt-1 text-xs text-ink-soft dark:text-paper/60">
              Los campos con <span className="font-semibold text-signal-red">*</span> son necesarios. Puedes completar los detalles opcionales después.
            </p>
          </div>
        </div>
        <span className="rounded-full border border-route/20 bg-white/80 px-3 py-1 text-xs font-semibold text-route dark:bg-night-surface/80 dark:text-blue-200">
          {isCreate ? 'Nuevo' : 'Editando'}
        </span>
      </div>

      {/* Datos principales */}
      <section id="product-main" className="rounded-xl2 border border-route/30 bg-gradient-to-br from-route-soft/40 via-white to-white p-3 shadow-sm dark:from-route-softDark/30 dark:via-night-surface dark:to-night-surface sm:p-4">
        <FormSectionHeading icon={Package} title="Datos principales" description="Completa los campos marcados con *. La ganancia se calcula sola." required />
        <div className="grid grid-cols-1 gap-3 md:grid-cols-[minmax(0,2fr)_minmax(18rem,1fr)]">
          <FormField label="Nombre del producto" required>
            <input className="input-tr" placeholder="Ej: Cable USB-C 240W" value={form.name} onChange={set('name')} maxLength={200} autoFocus={isCreate} />
          </FormField>
          <FormField label="Categoría" required>
            <select className="input-tr" value={form.category} onChange={set('category')} required>
              {!categories.length && <option value="">Sin categorías</option>}
              {form.category && !categories.some((category) => category.slug === form.category) && (
                <option value={form.category}>{categoryName}</option>
              )}
              {categories.map((c) => (
                <option key={c.slug} value={c.slug}>{c.name}</option>
              ))}
            </select>
          </FormField>
        </div>
        <div className="mt-3 flex flex-wrap items-start gap-x-3 gap-y-3">
          <div className="grid w-full max-w-[24rem] grid-cols-[minmax(0,1fr)_5.5rem] gap-2">
            <FormField label="Precio de venta (S/)" required help="Precio que verá el cliente en la tienda y en Vender.">
              <input type="number" min="0" step="0.01" inputMode="decimal" className="input-tr" placeholder="0.00" value={form.price} onChange={set('price')} required />
            </FormField>
            <div className="flex min-w-0 flex-col gap-1.5">
              <span className="text-xs font-semibold text-ink-soft dark:text-paper/70">
                {unitProfit !== null && unitProfit < 0 ? 'Pérdida' : 'Ganancia'}
              </span>
              <output
                className={`flex min-h-[42px] min-w-0 items-center rounded-lg border px-2.5 py-1.5 ${
                  unitProfit === null
                    ? 'border-paper-line bg-paper text-ink-soft dark:border-night-line dark:bg-night dark:text-paper/50'
                    : unitProfit >= 0
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-950 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-100'
                      : 'border-red-200 bg-red-50 text-red-950 dark:border-red-900 dark:bg-red-950/40 dark:text-red-100'
                }`}
                aria-label={unitProfit === null ? 'Ganancia por unidad pendiente' : `${unitProfit >= 0 ? 'Ganancia' : 'Pérdida'} por unidad: ${formatCurrency(unitProfit)}`}
              >
                <span className="truncate text-sm font-bold leading-5">{unitProfit === null ? '—' : formatCurrency(unitProfit)}</span>
              </output>
            </div>
          </div>
          <FormField label="Costo de compra (S/)" required help="Obligatorio. Se usa para calcular la ganancia." className="w-full sm:w-48">
            <input type="number" min="0" step="0.01" inputMode="decimal" className="input-tr" placeholder="0.00" value={form.cost} onChange={set('cost')} required />
          </FormField>
          <FormField label="Antes de (S/)" help="Opcional. Precio tachado si está en oferta." className="w-full sm:w-40">
            <input type="number" min="0" step="0.01" inputMode="decimal" className="input-tr" placeholder="0.00" value={form.compareAtPrice} onChange={set('compareAtPrice')} />
          </FormField>
          <FormField label={isCreate ? 'Stock inicial' : 'Existencias'} required help={isCreate ? 'Cantidad disponible al crear el producto.' : 'Cambia el stock solo si necesitas corregirlo.'} className="w-full sm:w-32">
            <input type="number" min="0" step="1" inputMode="numeric" className="input-tr" placeholder="0" value={form.stock} onChange={set('stock')} required />
          </FormField>
          <FormField label="Motivo si cambia el stock" required={stockReasonRequired} className="w-full sm:w-72" help={isCreate ? 'Obligatorio si el stock inicial es mayor que cero.' : 'Obligatorio si cambias las existencias.'}>
            <input className="input-tr" placeholder="Ej: Compra de mercadería, corrección de conteo…" value={form.stockReason} onChange={set('stockReason')} maxLength={240} required={stockReasonRequired} />
          </FormField>
          <div className="flex flex-wrap gap-2 pt-0 sm:pt-5">
            <label className={`flex cursor-pointer items-start gap-2 rounded-xl border p-2 text-sm ${form.featured ? 'border-route bg-route-soft/60 dark:bg-route-softDark/40' : 'border-paper-line dark:border-night-line'}`}>
              <input type="checkbox" checked={form.featured} onChange={setChecked('featured')} className="mt-0.5 h-4 w-4 rounded border-paper-line text-route dark:border-night-line" />
              <span><strong className="block text-ink dark:text-paper">Destacado</strong><small className="block text-xs text-ink-soft dark:text-paper/60">Aparece en la sección de destacados.</small></span>
            </label>
            <label className={`flex cursor-pointer items-start gap-2 rounded-xl border p-2 text-sm ${form.bestSeller ? 'border-route bg-route-soft/60 dark:bg-route-softDark/40' : 'border-paper-line dark:border-night-line'}`}>
              <input type="checkbox" checked={form.bestSeller} onChange={setChecked('bestSeller')} className="mt-0.5 h-4 w-4 rounded border-paper-line text-route dark:border-night-line" />
              <span><strong className="block text-ink dark:text-paper">Best seller</strong><small className="block text-xs text-ink-soft dark:text-paper/60">Se muestra como más vendido.</small></span>
            </label>
          </div>
        </div>
      </section>

      {/* Códigos e identificación */}
      <section id="product-identification" className="rounded-xl2 border border-paper-line bg-paper/70 p-3 dark:border-night-line dark:bg-night/35 sm:p-4">
        <FormSectionHeading icon={Hash} title="Códigos e identificación" description="SKU y marca son obligatorios. El código de barras es opcional." required />
        <div className="flex flex-wrap items-start gap-x-4 gap-y-3">
          <FormField label="SKU interno" required help="Código único obligatorio para identificar el producto." className="w-full sm:w-56">
            <input className="input-tr font-mono" placeholder="Ej: TR-0001" value={form.sku} onChange={set('sku')} maxLength={40} required />
          </FormField>
          <FormField label="Código de barras" help="Se usa para escanear en Vender. Se conserva con ceros iniciales." className="w-full sm:w-80">
            <input className="input-tr font-mono" placeholder="Ej: 7501234567890" value={form.barcode} onChange={set('barcode')} maxLength={128} autoComplete="off" />
          </FormField>
          <FormField label="Marca" required help="Escribe para buscar y selecciona una marca existente." className="w-full sm:w-64">
            <input list={brandListId} className="input-tr" placeholder="Buscar marca…" value={form.brand} onChange={set('brand')} autoComplete="off" required />
            <datalist id={brandListId}>
              {brands.map((brand) => <option key={brand.id} value={brand.name} />)}
            </datalist>
          </FormField>
        </div>
      </section>

      {/* Imágenes */}
      <section id="product-images" className="rounded-xl2 border border-paper-line bg-paper/70 p-3 dark:border-night-line dark:bg-night/35 sm:p-4">
        <FormSectionHeading icon={ImageIcon} title="Imágenes" description="La principal aparece en el catálogo; las adicionales forman la galería." />
        <p className="mb-1 text-xs font-semibold text-ink-soft dark:text-paper/70">Imagen principal (opcional)</p>
        <div className="mb-3 flex items-center gap-2">
          <input
            className="input-tr flex-1"
            placeholder="URL de la imagen principal o sube un archivo"
            value={form.image}
            onChange={set('image')}
            aria-label="Imagen principal"
          />
          <label
            className={`flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border border-paper-line px-3 text-xs font-medium text-ink-soft transition-colors hover:border-ink/30 hover:text-ink dark:border-night-line dark:text-paper/60 dark:hover:border-paper/30 dark:hover:text-paper ${
              uploadingKey === 'main' ? 'pointer-events-none opacity-60' : ''
            }`}
          >
            {uploadingKey === 'main' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
            Subir
            <input
              type="file"
              accept="image/jpeg,image/png,image/gif,image/webp"
              className="hidden"
              onChange={(e) => handleFileUpload('main', e.target.files?.[0])}
            />
          </label>
        </div>
        <p className="mb-1 text-xs font-semibold text-ink-soft dark:text-paper/70">Galería adicional</p>
        <div className="flex flex-col gap-2">
          {form.images.map((url, i) => (
            <div key={i} className="flex items-center gap-2">
              {url && (
                <img
                  src={url}
                  alt=""
                  className="h-9 w-9 shrink-0 rounded object-cover"
                  onError={(e) => {
                    e.currentTarget.style.visibility = 'hidden'
                  }}
                />
              )}
              <input
                className="input-tr flex-1"
                placeholder={`URL de la imagen ${i + 1}`}
                value={url}
                onChange={(e) => setImageAt(i, e.target.value)}
                aria-label={`URL de imagen ${i + 1}`}
              />
              <label
                className={`flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border border-paper-line px-3 text-xs font-medium text-ink-soft transition-colors hover:border-ink/30 hover:text-ink dark:border-night-line dark:text-paper/60 dark:hover:border-paper/30 dark:hover:text-paper ${
                  uploadingKey === i ? 'pointer-events-none opacity-60' : ''
                }`}
              >
                {uploadingKey === i ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
                <input type="file" accept="image/jpeg,image/png,image/gif,image/webp" className="hidden" onChange={(e) => handleFileUpload(i, e.target.files?.[0])} />
              </label>
              <button
                type="button"
                onClick={() => removeImage(i)}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-signal-red hover:bg-signal-red/10"
                aria-label="Quitar imagen"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          ))}
        </div>
        <button type="button" onClick={addImage} className="btn-secondary mt-2 inline-flex items-center gap-1.5">
          <Plus className="h-3.5 w-3.5" /> Agregar imagen a la galería
        </button>
      </section>

      {/* Descripciones */}
      <section id="product-description" className="rounded-xl2 border border-paper-line bg-paper/70 p-3 dark:border-night-line dark:bg-night/35 sm:p-4">
        <FormSectionHeading icon={FileText} title="Descripción" description="Completa la descripción corta y la descripción completa." required />
        <div className="grid gap-3">
          <FormField label="Descripción corta" required help="Se muestra en tarjetas y resultados de búsqueda." className="max-w-xl">
            <input
              className="input-tr"
              placeholder="Resumen breve del producto"
              value={form.shortDescription}
              onChange={set('shortDescription')}
              required
            />
          </FormField>
          <FormField label="Descripción completa" required help="Puedes usar líneas con • para viñetas.">
            <textarea
              className="input-tr min-h-[110px] resize-y py-2 text-sm leading-relaxed"
              placeholder="Detalla características, medidas, materiales…"
              value={form.description}
              onChange={set('description')}
              required
            />
          </FormField>
        </div>
      </section>

      {/* Tags */}
      <section id="product-tags" className="rounded-xl2 border border-paper-line bg-paper/70 p-3 dark:border-night-line dark:bg-night/35 sm:p-4">
        <FormSectionHeading icon={Tag} title="Etiquetas" description="Agrega al menos una para que el producto aparezca en las búsquedas." required />
        {form.tags.length > 0 && (
          <div className="mb-2 flex flex-wrap gap-1.5">
            {form.tags.map((tag) => (
              <span
                key={tag}
                className="flex items-center gap-1 rounded-full bg-route-soft px-2.5 py-1 text-xs font-medium text-route dark:bg-route-softDark"
              >
                {tag}
                <button type="button" onClick={() => removeTag(tag)} aria-label={`Quitar ${tag}`}>
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
          </div>
        )}
        <div className="flex max-w-xl gap-2">
          <input
            className="input-tr flex-1"
            placeholder="Escribe una etiqueta y presiona Enter"
            value={tagInput}
            onChange={(e) => setTagInput(e.target.value)}
            onKeyDown={handleTagKeyDown}
            aria-label="Nueva etiqueta"
          />
          <button type="button" onClick={addTag} className="btn-secondary shrink-0">
            Agregar
          </button>
        </div>
      </section>

      {/* Especificaciones */}
      <section id="product-specifications" className="rounded-xl2 border border-paper-line bg-paper/70 p-3 dark:border-night-line dark:bg-night/35 sm:p-4">
        <FormSectionHeading icon={List} title="Especificaciones" description="Completa al menos dos pares de etiqueta y valor." required />
        <div className="flex flex-col gap-2">
          {form.specifications.map((spec, i) => (
            <div key={i} className="flex items-center gap-2">
              <input
                className="input-tr w-40 shrink-0"
                placeholder="Etiqueta * (ej: Modelo)"
                value={spec.label}
                onChange={(e) => setSpecAt(i, 'label', e.target.value)}
              />
              <input
                className="input-tr flex-1"
                placeholder="Valor *"
                value={spec.value}
                onChange={(e) => setSpecAt(i, 'value', e.target.value)}
              />
              <button
                type="button"
                onClick={() => removeSpec(i)}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-signal-red hover:bg-signal-red/10"
                aria-label="Quitar especificación"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          ))}
        </div>
        <div className="mt-2 flex flex-wrap gap-2">
          <button type="button" onClick={() => addSpec()} className="btn-secondary inline-flex items-center gap-1.5">
            <Plus className="h-3.5 w-3.5" /> Agregar especificación
          </button>
          <button type="button" onClick={() => addSpec('Modelo')} className="btn-secondary">
            + Modelo
          </button>
          <button type="button" onClick={() => addSpec('Código')} className="btn-secondary">
            + Código
          </button>
        </div>
      </section>

      <details id="product-3d" className="rounded-xl2 border border-paper-line bg-paper/70 p-3 dark:border-night-line dark:bg-night/35 sm:p-4" open={show3D} onToggle={(e) => setShow3D(e.currentTarget.open)}>
        <summary className="flex cursor-pointer list-none items-center gap-3 font-display text-base font-bold text-ink marker:hidden dark:text-paper">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-route-soft text-route dark:bg-route-softDark dark:text-blue-200"><Box className="h-4 w-4" aria-hidden="true" /></span>
          <span className="flex-1">Visor 3D</span>
          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-ink-soft dark:bg-night dark:text-paper/60">Opcional</span>
        </summary>
        <p className="mt-3 text-xs leading-5 text-ink-soft dark:text-paper/60">Actívalo si quieres mostrar un modelo .glb/.gltf. Si está apagado, la ficha usa la galería de imágenes normal.</p>
        <div className="mt-3 flex flex-col gap-3">
        <label className="flex items-center gap-2 self-start text-sm text-ink dark:text-paper">
          <input
            type="checkbox"
            checked={form.enable3D}
            onChange={setChecked('enable3D')}
            className="h-4 w-4 rounded text-route focus:ring-route"
          />
          Activar visor 3D
        </label>

        {form.enable3D && (
          <div className="flex flex-col gap-3">
            <label className="flex flex-col gap-1 text-sm">
              <span className="text-ink-soft dark:text-paper/60">URL del modelo (.glb o .gltf)</span>
              <div className="flex items-center gap-2">
                <input className="input-tr flex-1" value={form.model3DUrl} onChange={set('model3DUrl')} placeholder="https://.../producto.glb" />
                <label
                  className={`flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border border-paper-line px-3 text-xs font-medium text-ink-soft transition-colors hover:border-ink/30 hover:text-ink dark:border-night-line dark:text-paper/60 dark:hover:border-paper/30 dark:hover:text-paper ${
                    uploadingKey === 'model3d' ? 'pointer-events-none opacity-60' : ''
                  }`}
                >
                  {uploadingKey === 'model3d' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
                  Subir
                  <input
                    type="file"
                    accept=".glb,.gltf"
                    className="hidden"
                    onChange={(e) => handleModelUpload(e.target.files?.[0])}
                  />
                </label>
              </div>
              <span className="text-xs text-ink-soft/70 dark:text-paper/40">Máximo 15MB — lo ideal es 2-3MB comprimido.</span>
            </label>
            <label className="flex flex-col gap-1 text-sm">
              <span className="text-ink-soft dark:text-paper/60">Imagen de respaldo (poster)</span>
              <input
                className="input-tr"
                value={form.model3DPoster}
                onChange={set('model3DPoster')}
                placeholder="Se muestra mientras carga el 3D, o si el dispositivo no lo soporta"
              />
            </label>

            <div>
              <p className="mb-2 text-xs font-medium text-ink-soft dark:text-paper/60">Hotspots (opcional)</p>
              <div className="flex flex-col gap-2">
                {form.hotspots.map((h, i) => (
                  <div key={h.id || i} className="grid grid-cols-1 gap-2 rounded-lg border border-paper-line/70 p-3 dark:border-night-line/70 sm:grid-cols-[repeat(3,4.5rem)_1fr_auto]">
                    <input className="input-tr" type="number" step="0.1" placeholder="x" value={h.x} onChange={(e) => setHotspotAt(i, 'x', e.target.value)} />
                    <input className="input-tr" type="number" step="0.1" placeholder="y" value={h.y} onChange={(e) => setHotspotAt(i, 'y', e.target.value)} />
                    <input className="input-tr" type="number" step="0.1" placeholder="z" value={h.z} onChange={(e) => setHotspotAt(i, 'z', e.target.value)} />
                    <input
                      className="input-tr"
                      placeholder="Título (ej: Puerto USB-C)"
                      value={h.title}
                      onChange={(e) => setHotspotAt(i, 'title', e.target.value)}
                    />
                    <button
                      type="button"
                      onClick={() => removeHotspot(i)}
                      className="flex h-9 w-9 items-center justify-center rounded-lg text-signal-red hover:bg-signal-red/10"
                      aria-label="Quitar hotspot"
                    >
                      <X className="h-4 w-4" />
                    </button>
                    <textarea
                      className="input-tr sm:col-span-5"
                      rows={2}
                      placeholder="Descripción"
                      value={h.description}
                      onChange={(e) => setHotspotAt(i, 'description', e.target.value)}
                    />
                  </div>
                ))}
              </div>
              <button type="button" onClick={addHotspot} className="btn-secondary mt-2 inline-flex items-center gap-1.5">
                <Plus className="h-3.5 w-3.5" /> Agregar hotspot
              </button>
            </div>
          </div>
        )}
        </div>
      </details>

      <div className="sticky bottom-0 z-20 -mx-3 -mb-3 mt-0 flex flex-col gap-3 rounded-b-2xl border-t border-paper-line bg-white/95 px-3 py-3 backdrop-blur sm:-mx-4 sm:-mb-4 sm:px-4 sm:flex-row sm:items-center sm:justify-between dark:border-night-line dark:bg-night-surface/95">
        <p className="text-xs text-ink-soft dark:text-paper/60"><span className="font-semibold text-signal-red">*</span> Campos necesarios</p>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center">
          <button type="button" onClick={onCancel} disabled={submitting || uploadingKey !== null} className="btn-secondary min-h-10 justify-center disabled:opacity-50">
            Cancelar
          </button>
          <button type="submit" disabled={submitting || uploadingKey !== null} className="btn-primary inline-flex min-h-10 min-w-40 items-center justify-center gap-2 disabled:cursor-wait disabled:opacity-60">
            {submitting ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Check className="h-4 w-4" aria-hidden="true" />}
            {submitting ? 'Guardando…' : submitLabel}
          </button>
        </div>
      </div>
    </form>
  )
}

