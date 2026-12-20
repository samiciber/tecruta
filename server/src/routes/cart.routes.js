import { Router } from 'express'
import { prisma } from '../lib/prisma.js'
import { requireAuth } from '../middleware/auth.js'
import { asyncHandler } from '../middleware/errorHandler.js'
import { validate } from '../middleware/validate.js'
import { addCartItemSchema, setCartItemQuantitySchema, mergeCartSchema } from '../lib/schemas.js'

export const cartRouter = Router()

// Todo este router es solo para clientes con sesión iniciada. Los
// invitados siguen usando el carrito en localStorage (ver
// src/context/CartContext.jsx en el frontend) — no tiene sentido
// persistir en la BD un carrito que no está atado a ninguna cuenta.
cartRouter.use(requireAuth)

function productNotFound() {
  return Object.assign(new Error('Producto no encontrado.'), { status: 404 })
}

async function getOrCreateCart(tx, userId) {
  const existing = await tx.cart.findUnique({ where: { userId }, include: { items: true } })
  if (existing) return existing
  return tx.cart.create({ data: { userId }, include: { items: true } })
}

// Mismo shape que los "entries" que ya manejaba el carrito en
// localStorage: [{ productId, quantity }]. El precio, stock, nombre e
// imagen del producto se siguen resolviendo en el frontend contra el
// catálogo real (useProductIndex), nunca se cachean aquí.
function serializeCart(cart) {
  return { items: cart.items.map((it) => ({ productId: it.productId, quantity: it.quantity })) }
}

// Serializa todas las operaciones del carrito de un usuario. Sin este lock,
// dos POST /items concurrentes pueden leer la misma cantidad y perder una
// unidad, y dos primeras peticiones pueden chocar al crear el carrito (P2002).
async function withCartLock(userId, work) {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`cart:${userId}`}, 0))`
    const cart = await getOrCreateCart(tx, userId)
    await work(tx, cart)
    return serializeCart(await getOrCreateCart(tx, userId))
  }, { maxWait: 5000, timeout: 10000 })
}

// Suma `quantity` al item existente (o lo crea), respetando el stock
// disponible del producto. Devuelve la cantidad final (puede ser 0 si no
// hay stock). Debe llamarse dentro de withCartLock.
async function upsertCartItem(tx, cartId, productId, quantityToAdd) {
  const product = await tx.product.findUnique({ where: { id: productId } })
  if (!product) return { error: 'PRODUCT_NOT_FOUND' }

  const existing = await tx.cartItem.findUnique({ where: { cartId_productId: { cartId, productId } } })
  const nextQty = Math.min((existing?.quantity || 0) + Math.floor(quantityToAdd), Math.max(product.stock, 0))

  if (nextQty <= 0) {
    await tx.cartItem.deleteMany({ where: { cartId, productId } })
    return { quantity: 0 }
  }

  await tx.cartItem.upsert({
    where: { cartId_productId: { cartId, productId } },
    create: { cartId, productId, quantity: nextQty },
    update: { quantity: nextQty },
  })
  return { quantity: nextQty }
}

// GET /api/cart
cartRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const cart = await withCartLock(req.user.id, async () => {})
    res.json(cart)
  }),
)

// POST /api/cart/items  { productId, quantity }
// Suma `quantity` unidades del producto al carrito (o lo agrega si no
// estaba). Se usa cuando el cliente aprieta "Agregar al carrito".
cartRouter.post(
  '/items',
  validate(addCartItemSchema),
  asyncHandler(async (req, res) => {
    const { productId, quantity } = req.body || {}

    const cart = await withCartLock(req.user.id, async (tx, current) => {
      const result = await upsertCartItem(tx, current.id, productId, quantity)
      if (result.error === 'PRODUCT_NOT_FOUND') throw productNotFound()
    })
    res.json(cart)
  }),
)

// PATCH /api/cart/items/:productId  { quantity }
// Fija la cantidad exacta (no la suma). quantity <= 0 elimina el item.
// Se usa desde los controles +/- del carrito.
cartRouter.patch(
  '/items/:productId',
  validate(setCartItemQuantitySchema),
  asyncHandler(async (req, res) => {
    const { productId } = req.params
    const { quantity } = req.body || {}

    const cart = await withCartLock(req.user.id, async (tx, current) => {
      if (quantity <= 0) {
        await tx.cartItem.deleteMany({ where: { cartId: current.id, productId } })
        return
      }

      const product = await tx.product.findUnique({ where: { id: productId } })
      if (!product) throw productNotFound()
      const clamped = Math.min(Math.floor(quantity), Math.max(product.stock, 0))
      if (clamped <= 0) {
        await tx.cartItem.deleteMany({ where: { cartId: current.id, productId } })
      } else {
        await tx.cartItem.upsert({
          where: { cartId_productId: { cartId: current.id, productId } },
          create: { cartId: current.id, productId, quantity: clamped },
          update: { quantity: clamped },
        })
      }
    })
    res.json(cart)
  }),
)

// DELETE /api/cart/items/:productId
cartRouter.delete(
  '/items/:productId',
  asyncHandler(async (req, res) => {
    const cart = await withCartLock(req.user.id, async (tx, current) => {
      await tx.cartItem.deleteMany({ where: { cartId: current.id, productId: req.params.productId } })
    })
    res.json(cart)
  }),
)

// DELETE /api/cart — vaciar todo el carrito (se usa después de enviar el
// pedido por WhatsApp).
cartRouter.delete(
  '/',
  asyncHandler(async (req, res) => {
    const cart = await withCartLock(req.user.id, async (tx, current) => {
      await tx.cartItem.deleteMany({ where: { cartId: current.id } })
    })
    res.json(cart)
  }),
)

// POST /api/cart/merge  { items: [{ productId, quantity }] }
// Se llama UNA sola vez, justo después de iniciar sesión: fusiona lo que
// el cliente tenía guardado como invitado (localStorage) con lo que ya
// hubiera en su carrito de servidor, sumando cantidades y respetando el
// stock. El frontend limpia el localStorage después de llamar a esto.
cartRouter.post(
  '/merge',
  validate(mergeCartSchema),
  asyncHandler(async (req, res) => {
    const cart = await withCartLock(req.user.id, async (tx, current) => {
      for (const entry of req.body.items) {
        if (!entry?.productId || !Number.isFinite(entry.quantity) || entry.quantity <= 0) continue
        await upsertCartItem(tx, current.id, entry.productId, entry.quantity)
      }
    })
    res.json(cart)
  }),
)
