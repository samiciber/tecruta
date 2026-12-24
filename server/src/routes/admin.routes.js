import { Router } from 'express'
import { rateLimit } from 'express-rate-limit'
import { prisma } from '../lib/prisma.js'
import { asyncHandler } from '../middleware/errorHandler.js'
import { requireAuth, requireRole } from '../middleware/auth.js'
import { serializeCategory, serializeOrder, serializeUser } from '../lib/serializers.js'
import { uploadImageToCloudinary, uploadModelToCloudinary, uploadVideoToCloudinary } from '../lib/cloudinary.js'
import { imageJson, modelJson, videoJson } from '../middleware/bodyLimits.js'
import { validateUpload, validateModel, validateVideo } from '../lib/uploadValidation.js'
import { orderInclude, changeOrderStatus } from '../lib/orderService.js'
import { ORDER_STATUSES } from '../lib/orderPolicy.js'
import { z } from 'zod'
import { validate } from '../middleware/validate.js'
import { productCreateSchema, productUpdateSchema, categoryCreateSchema, categoryUpdateSchema, paymentMethodUpdateSchema } from '../lib/adminSchemas.js'
import { createAdminProduct, getAdminProduct, listAdminProducts, updateAdminProduct } from '../lib/adminProducts.js'

export function createAdminRouter({ uploadImage = uploadImageToCloudinary, uploadModel = uploadModelToCloudinary, uploadVideo = uploadVideoToCloudinary } = {}) {
  const adminRouter = Router()

  // Todo lo de este archivo requiere sesión + rol ADMIN. No existe ningún
  // endpoint público que otorgue este rol — se asigna a mano con
  // `npm run make-admin -- correo@ejemplo.com` (ver prisma/make-admin.js).
  adminRouter.use(requireAuth, requireRole('ADMIN'))
  adminRouter.post('/uploads/video', rateLimit({ windowMs: 600000, limit: 10, standardHeaders: 'draft-8', legacyHeaders: false }), videoJson, asyncHandler(async (req, res) => {
    validateVideo(req.body?.video)
    const url = await uploadVideo(req.body.video)
    res.json({ url })
  }))

  const statusSchema = z.enum(ORDER_STATUSES)
  const statusBodySchema = z.object({ status: statusSchema, note: z.string().trim().max(1000).optional() })

  // -----------------------------------------------------------------------
  // Productos: crear, editar (precio, stock, destacado, etc.), eliminar.
  // -----------------------------------------------------------------------

  adminRouter.get(
    '/products',
    asyncHandler(async (_req, res) => {
      res.json(await listAdminProducts(prisma))
    }),
  )

  adminRouter.get(
    '/products/:id',
    asyncHandler(async (req, res) => {
      res.json(await getAdminProduct(prisma, req.params.id))
    }),
  )

  adminRouter.post(
    '/products',
    validate(productCreateSchema),
    asyncHandler(async (req, res) => {
      res.status(201).json(await createAdminProduct(prisma, req.body, req.user.id))
    }),
  )

  adminRouter.patch(
    '/products/:id',
    validate(productUpdateSchema),
    asyncHandler(async (req, res) => {
      res.json(await updateAdminProduct(prisma, req.params.id, req.body, req.user.id))
    }),
  )

  adminRouter.delete(
    '/products/:id',
    asyncHandler(async (req, res) => {
      const existing = await prisma.product.findUnique({ where: { id: req.params.id } })
      if (!existing) return res.status(404).json({ error: 'Producto no encontrado.' })

      try {
        await prisma.product.delete({ where: { id: existing.id } })
      } catch (error) {
        if (error.code !== 'P2003') throw error
        // Restricción de llave foránea: el producto ya aparece en algún
        // pedido y no se puede borrar sin perder ese historial.
        return res.status(409).json({
          error: 'No se puede eliminar: este producto tiene registros asociados (pedidos, carrito o guardados). Puedes ponerlo en stock 0 en su lugar.',
        })
      }

      res.status(204).end()
    }),
  )

  // POST /api/admin/uploads
  // Sube una imagen (data URL en base64) a Cloudinary y devuelve la URL
  // final. Lo usa ProductForm.jsx cuando el admin elige un archivo en vez
  // de pegar una URL a mano.
  adminRouter.post(
    '/uploads',
    imageJson,
    asyncHandler(async (req, res) => {
      const { image } = req.body || {}
      validateUpload(image)
      const url = await uploadImage(image)
      res.json({ url })
    }),
  )

  // POST /api/admin/uploads/model
  // Igual que /uploads pero para el modelo 3D del producto (.glb/.gltf).
  // Se sube como "raw" en Cloudinary (no es una imagen ni un video), a una
  // carpeta separada. `filename` se usa solo para validar la extensión —
  // el dato real viaja en `file` como data URL en base64.
  adminRouter.post(
    '/uploads/model',
    modelJson,
    asyncHandler(async (req, res) => {
      const { file, filename } = req.body || {}
      validateModel(file, filename)
      const url = await uploadModel(file)
      res.json({ url })
    }),
  )

  // -----------------------------------------------------------------------
  // Categorías
  // -----------------------------------------------------------------------

  adminRouter.post(
    '/categories',
    validate(categoryCreateSchema),
    asyncHandler(async (req, res) => {
      const { slug, name } = req.body || {}
      const category = await prisma.category.create({
        data: { slug, name, description: req.body.description ?? null, icon: req.body.icon ?? null },
      })
      res.status(201).json(serializeCategory(category))
    }),
  )

  adminRouter.patch(
    '/categories/:slug',
    validate(categoryUpdateSchema),
    asyncHandler(async (req, res) => {
      const existing = await prisma.category.findUnique({ where: { slug: req.params.slug } })
      if (!existing) return res.status(404).json({ error: 'Categoría no encontrada.' })

      const data = {}
      for (const field of ['name', 'description', 'icon']) {
        if (req.body?.[field] !== undefined) data[field] = req.body[field]
      }

      const category = await prisma.category.update({ where: { id: existing.id }, data })
      res.json(serializeCategory(category))
    }),
  )

  // -----------------------------------------------------------------------
  // Métodos de pago
  // -----------------------------------------------------------------------

  adminRouter.get(
    '/payment-methods',
    asyncHandler(async (req, res) => {
      const methods = await prisma.paymentMethod.findMany({ orderBy: { key: 'asc' } })
      res.json(methods.map((m) => ({ key: m.key, label: m.label, active: m.active, config: m.config })))
    }),
  )

  adminRouter.patch(
    '/payment-methods/:key',
    validate(paymentMethodUpdateSchema),
    asyncHandler(async (req, res) => {
      const existing = await prisma.paymentMethod.findUnique({ where: { key: req.params.key } })
      if (!existing) return res.status(404).json({ error: 'Método de pago no encontrado.' })

      const data = {}
      if (req.body?.label !== undefined) data.label = req.body.label
      if (req.body?.active !== undefined) data.active = req.body.active
      if (req.body?.config !== undefined) data.config = req.body.config

      const paymentMethod = await prisma.paymentMethod.update({ where: { id: existing.id }, data })
      res.json({ key: paymentMethod.key, label: paymentMethod.label, active: paymentMethod.active, config: paymentMethod.config })
    }),
  )

  // -----------------------------------------------------------------------
  // Pedidos: ver todos (no solo los propios) y cambiar de estado.
  // -----------------------------------------------------------------------

  adminRouter.get(
    '/orders',
    asyncHandler(async (req, res) => {
      const filter = req.query.status === undefined ? null : statusSchema.safeParse(req.query.status)
      if (filter && !filter.success) return res.status(400).json({ error: 'Filtro de estado inválido.' })
      const where = filter ? { status: filter.data } : {}
      const orders = await prisma.order.findMany({ where, include: orderInclude, orderBy: { createdAt: 'desc' } })
      res.json(orders.map(serializeOrder))
    }),
  )

  adminRouter.patch(
    '/orders/:id/status',
    asyncHandler(async (req, res) => {
      const parsed = statusBodySchema.safeParse(req.body)
      if (!parsed.success) return res.status(400).json({ error: 'Estado o nota inválidos.' })
      const { status, note } = parsed.data
      if (status === 'PAID') {
        const linked = await prisma.posSale.findUnique({ where: { orderId: req.params.id }, select: { confirmedAt: true } })
        if (!linked?.confirmedAt) return res.status(409).json({ error: 'Registra el cobro verificado desde Punto de venta para conciliar el pago. Una captura no confirma el dinero.' })
      }
      const order = await changeOrderStatus(prisma, req.params.id, status, note, req.user.id)

      res.json(serializeOrder(order))
    }),
  )

  // -----------------------------------------------------------------------
  // Clientes (solo lectura por ahora)
  // -----------------------------------------------------------------------

  adminRouter.get(
    '/users',
    asyncHandler(async (req, res) => {
      const users = await prisma.user.findMany({ where:{role:'CUSTOMER'}, orderBy: { createdAt: 'desc' } })
      res.json(users.map(serializeUser))
    }),
  )
  adminRouter.patch(
    '/users/:id/role',
    asyncHandler(async (req, res) => {
      res.status(410).json({error:'Gestiona cuentas de personal y permisos exclusivamente desde Usuarios y permisos. Las cuentas de clientes no se convierten en trabajadores.'})
    }),
  )
  return adminRouter
}
export const adminRouter = createAdminRouter()
