// Estos serializadores devuelven exactamente el mismo shape de objeto que
// hoy exportan src/data/products.js y src/data/categories.js en el
// frontend. Así, cuando en la Fase 1 el catálogo pase a consumir esta API
// en vez del array estático, los componentes (ProductCard, Catalog,
// ProductDetail, etc.) no necesitan cambios.

import { productFilterAttributes } from '../../../src/utils/catalogFilters.js'

export function serializeUser(user) {
  return {
    id: user.id,
    email: user.email,
    nombre: user.nombre,
    apellido: user.apellido,
    fechaNacimiento: user.fechaNacimiento,
    role: user.role,
    username: user.adminUsername || null,
    mustChangePassword: Boolean(user.mustChangePassword),
    ownerRecoveryEnabled: Boolean(user.ownerRecoveryEnabled),
    mfaEnabled: Boolean(user.mfaEnabled),
    verified: user.verified,
  }
}

export function serializeOrder(order) {
  return {
    id: order.id,
    status: order.status,
    createdAt: order.createdAt,
    customerNombre: order.customerNombre,
    customerApellido: order.customerApellido,
    customerCorreo: order.customerCorreo,
    customerCelular: order.customerCelular,
    deliveryType: order.deliveryType,
    departamento: order.departamento,
    provincia: order.provincia,
    distrito: order.distrito,
    direccion: order.direccion,
    numero: order.numero,
    interior: order.interior,
    referencia: order.referencia,
    quiereComprobante: order.quiereComprobante,
    documento: order.documento,
    otraPersona: order.otraPersona,
    personaNombre: order.personaNombre,
    personaCelular: order.personaCelular,
    subtotal: Number(order.subtotal),
    savings: Number(order.savings),
    total: Number(order.total),
    paymentMethodLabel: order.paymentMethod?.label ?? null,
    receiptUrl: order.receiptUrl ?? null,
    posSale: order.posSale ?? null,
    items: (order.items || []).map((it) => ({
      id: it.id,
      productId: it.productId,
      name: it.name,
      quantity: it.quantity,
      unitPrice: Number(it.unitPrice),
      image: it.product?.image ?? null,
      slug: it.product?.slug ?? null,
    })),
  }
}

export function serializeCategory(category) {
  return {
    slug: category.slug,
    name: category.name,
    description: category.description,
    icon: category.icon,
  }
}

export function serializeProduct(product) {
  const images = (product.images || [])
    .slice()
    .sort((a, b) => a.position - b.position)
    .map((img) => img.url)
  const barcodes = (product.barcodes || []).map((row) => row.code)
  const primaryBarcode = (product.barcodes || []).find((row) => row.kind === 'MANUFACTURER')?.code ?? null

  return {
    id: product.id,
    slug: product.slug,
    sku: product.sku ?? null,
    barcode: primaryBarcode,
    barcodes,
    name: product.name,
    searchText: product.searchText,
    brand: product.brand,
    category: product.category?.slug,
    brandSlug: product.brandRef?.slug ?? null,
    price: Number(product.price),
    compareAtPrice: product.compareAtPrice !== null && product.compareAtPrice !== undefined ? Number(product.compareAtPrice) : null,
    stock: product.stock,
    ratingCount: product.ratingCount ?? 0,
    ratingSum: product.ratingSum ?? 0,
    featured: product.featured,
    bestSeller: product.bestSeller,
    image: product.image || images[0] || null,
    images,
    shortDescription: product.shortDescription,
    description: product.description,
    tags: product.tags,
    specifications: product.specifications,
    filterAttributes: productFilterAttributes(product.specifications),
    // Campos 3D — undefined-safe: productos creados antes de esta
    // migración no los tendrán en la fila de la BD hasta que se
    // regenere el cliente de Prisma, así que se leen con `?? null` /
    // `?? false` para que nunca revienten el serializado.
    model3DUrl: product.model3DUrl ?? null,
    model3DPoster: product.model3DPoster ?? null,
    enable3D: product.enable3D ?? false,
    hotspots: product.hotspots ?? null,
    createdAt: product.createdAt ?? null,
    updatedAt: product.updatedAt ?? product.createdAt ?? null,
  }
}

// DTO exclusivo del panel: incluye el costo de compra, que nunca debe
// exponerse en las respuestas públicas de la tienda.
export function serializeAdminProduct(product) {
  return {
    ...serializeProduct(product),
    cost: product.cost !== null && product.cost !== undefined ? Number(product.cost) : null,
  }
}

// Explicit opt-in DTO: existing integrations retain the complete response.
export const productCardSelect = {
  id: true, slug: true, sku: true, name: true, brand: true, price: true,
  compareAtPrice: true, stock: true, ratingCount: true, ratingSum: true,
  featured: true, bestSeller: true, image: true, tags: true, searchText: true,
  category: { select: { slug: true } }, brandRef: { select: { slug: true } },
  images: { take: 1, orderBy: { position: 'asc' }, select: { url: true, position: true } },
}
export function serializeProductCard(product) {
  return {
    id: product.id, slug: product.slug, sku: product.sku, name: product.name,
    brand: product.brand, category: product.category?.slug, brandSlug: product.brandRef?.slug ?? null,
    price: Number(product.price), compareAtPrice: product.compareAtPrice == null ? null : Number(product.compareAtPrice),
    stock: product.stock, ratingCount: product.ratingCount, ratingSum: product.ratingSum,
    featured: product.featured, bestSeller: product.bestSeller, tags: product.tags, searchText: product.searchText,
    filterAttributes: productFilterAttributes(product.specifications),
    image: product.image || product.images[0]?.url || null,
    images: product.image ? [product.image] : product.images.map(row => row.url), summary: true,
  }
}

// ---------------------------------------------------------------------
// Navegación, marcas, tiendas (Bloque 1)
// ---------------------------------------------------------------------

export function serializeBrand(brand) {
  return {
    id: brand.id,
    slug: brand.slug,
    name: brand.name,
    logo: brand.logo ?? null,
    featured: brand.featured,
    featuredPosition: brand.featuredPosition,
    visible: brand.visible,
    productCount: brand._count?.products ?? undefined,
  }
}

export function serializeStore(store) {
  return {
    id: store.id,
    name: store.name,
    address1: store.address1,
    address2: store.address2 ?? null,
    city: store.city,
    postalCode: store.postalCode ?? null,
    opensAt: store.opensAt ?? null,
    active: store.active,
    isDefault: store.isDefault,
    position: store.position,
  }
}

export function serializeTile(tile) {
  return {
    id: tile.id,
    title: tile.title,
    image: tile.image ?? null,
    href: tile.href ?? null,
    position: tile.position,
    visible: tile.visible,
  }
}

// Fila plana de categoría (admin y público).
export function serializeCategoryNode(c) {
  return {
    id: c.id,
    slug: c.slug,
    name: c.name,
    description: c.description ?? null,
    icon: c.icon ?? null,
    image: c.image ?? null,
    parentId: c.parentId ?? null,
    position: c.position,
    visible: c.visible,
    legacy: c.legacy,
    productCount: c._count?.products ?? undefined,
  }
}

// Descarta filas cuyo ancestro no está en la lista (p. ej. porque está
// oculto), a cualquier profundidad. Evita ramas "huérfanas" en el árbol.
export function pruneUnreachable(rows) {
  const byParent = new Map()
  for (const r of rows) {
    const key = r.parentId ?? null
    if (!byParent.has(key)) byParent.set(key, [])
    byParent.get(key).push(r)
  }
  const out = []
  const walk = (parentId) => {
    for (const r of byParent.get(parentId) || []) {
      out.push(r)
      walk(r.id)
    }
  }
  walk(null)
  return out
}

// Convierte filas planas (con parentId) en un árbol ordenado por `position`.
export function buildTree(rows, parentKey = 'parentId') {
  const byId = new Map(rows.map((r) => [r.id, { ...r, children: [] }]))
  const roots = []
  for (const node of byId.values()) {
    const parent = node[parentKey] ? byId.get(node[parentKey]) : null
    if (parent) parent.children.push(node)
    else roots.push(node)
  }
  const sort = (list) => {
    list.sort((a, b) => a.position - b.position || String(a.label ?? a.name).localeCompare(String(b.label ?? b.name)))
    list.forEach((n) => sort(n.children))
  }
  sort(roots)
  return roots
}

// Ítem de menú. Si es PROMO, el texto/enlace vienen de SiteSetting
// "seasonalPromo" (se edita en un solo lugar); devuelve null si la promo
// está oculta, para que el frontend lo omita.
export function serializeNavItem(item, seasonalPromo) {
  let { label, href } = item
  if (item.type === 'PROMO') {
    if (!seasonalPromo || seasonalPromo.visible === false) return null
    label = seasonalPromo.label
    href = seasonalPromo.href
  }
  return {
    id: item.id,
    type: item.type,
    label: label ?? '',
    href: href ?? null,
    position: item.position,
    visible: item.visible,
    parentId: item.parentId ?? null,
    menuKey: item.menuKey,
    children: (item.children || []).map((c) => serializeNavItem(c, seasonalPromo)).filter(Boolean),
  }
}
