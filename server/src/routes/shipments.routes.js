import { Router } from 'express'
import { randomInt } from 'node:crypto'
import { prisma } from '../lib/prisma.js'
import { createAuthMiddleware, requireRole } from '../middleware/auth.js'
import { asyncHandler } from '../middleware/errorHandler.js'
import { validate } from '../middleware/validate.js'
import { httpError } from '../lib/prismaErrors.js'
import { companySchema, shipmentSchema, shipmentUpdateSchema } from '../lib/shipmentValidation.js'
import {
  SHIPMENT_RETENTION_MS,
  cleanupExpiredShipments,
  createCourierCompanyRecord,
  createShipmentRecord,
  serializeCompany,
  serializeShipment,
  updateShipmentRecord,
} from '../lib/shipmentsService.js'

export { cleanupExpiredShipments } from '../lib/shipmentsService.js'

export function createShipmentRouters({ db = prisma, now = () => new Date(), randomCode = () => randomInt(0, 10000) } = {}) {
  const { requireAuth } = createAuthMiddleware({ db })
  const shipments = Router()
  const companies = Router()
  for (const router of [shipments, companies]) {
    router.use(requireAuth, requireRole('ADMIN'))
    router.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); next() })
  }

  // ---- Empresas de cargo ----

  companies.get('/', asyncHandler(async (_req, res) => {
    const rows = await db.courierCompany.findMany({ orderBy: { name: 'asc' } })
    res.json(rows.map(serializeCompany))
  }))

  companies.post('/', validate(companySchema), asyncHandler(async (req, res) => {
    const created = await createCourierCompanyRecord(db, req.body.name)
    res.status(201).json(serializeCompany(created))
  }))

  companies.delete('/:id', asyncHandler(async (req, res) => {
    const existing = await db.courierCompany.findUnique({ where: { id: req.params.id } })
    if (!existing) throw httpError(404, 'Empresa de cargo no encontrada.')
    await db.courierCompany.delete({ where: { id: existing.id } })
    res.status(204).end()
  }))

  // ---- Envíos ----

  shipments.get('/', asyncHandler(async (_req, res) => {
    const current = now()
    await cleanupExpiredShipments({ db, now: current })
    const [pending, delivered] = await Promise.all([
      db.shipment.findMany({ where: { status: 'PENDING' }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] }),
      db.shipment.findMany({ where: { status: 'DELIVERED' }, orderBy: [{ deliveredAt: 'desc' }, { id: 'desc' }] }),
    ])
    res.json({
      pending: pending.map(serializeShipment),
      delivered: delivered.map(serializeShipment),
      retentionMinutes: SHIPMENT_RETENTION_MS / 60000,
    })
  }))

  shipments.post('/', validate(shipmentSchema), asyncHandler(async (req, res) => {
    const created = await createShipmentRecord(db, req.user, req.body, { now: now(), randomCode })
    res.status(201).json(serializeShipment(created))
  }))

  shipments.patch('/:id', validate(shipmentUpdateSchema), asyncHandler(async (req, res) => {
    const updated = await updateShipmentRecord(db, req.params.id, req.body, { now: now() })
    res.json(serializeShipment(updated))
  }))

  shipments.post('/:id/deliver', asyncHandler(async (req, res) => {
    const current = now()
    const updated = await db.$transaction(async (tx) => {
      await cleanupExpiredShipments({ db: tx, now: current })
      const shipment = await tx.shipment.findUnique({ where: { id: req.params.id } })
      if (!shipment) throw httpError(404, 'Envío no encontrado o ya pasó su tiempo de retención.')
      // Idempotente: marcar dos veces no reinicia los 60 minutos.
      if (shipment.status === 'DELIVERED') return shipment
      return tx.shipment.update({
        where: { id: shipment.id },
        data: { status: 'DELIVERED', deliveredAt: current },
      })
    })
    res.json(serializeShipment(updated))
  }))

  return { shipments, companies }
}

const defaultRouters = createShipmentRouters()
export const shipmentsRouter = defaultRouters.shipments
export const courierCompaniesRouter = defaultRouters.companies
