import { Router } from 'express'
import { randomInt } from 'node:crypto'
import { z } from 'zod'
import { prisma } from '../lib/prisma.js'
import { createAuthMiddleware, requireRole } from '../middleware/auth.js'
import { asyncHandler } from '../middleware/errorHandler.js'
import { validate } from '../middleware/validate.js'
import { httpError } from '../lib/prismaErrors.js'

const RETENTION_MS = 60 * 60 * 1000
const COMPANY_NAME_MAX = 80

const companySchema = z.object({
  name: z.string().trim().min(1, 'Ingresa el nombre de la empresa.').max(COMPANY_NAME_MAX, 'El nombre de la empresa es demasiado largo.'),
}).strict()

const shipmentSchema = z.object({
  companyId: z.string().trim().min(1, 'Selecciona una empresa de cargo.').max(64),
  recipientName: z.string().trim().min(1, 'Ingresa el nombre de quien recibe.').max(120, 'El nombre es demasiado largo.'),
  destination: z.string().trim().min(1, 'Ingresa el destino.').max(180, 'El destino es demasiado largo.'),
  agencyAddress: z.string().trim().max(240, 'La dirección de la agencia es demasiado larga.').optional().nullable()
    .transform((value) => value || null),
}).strict()

const cutoff = (now) => new Date(now.getTime() - RETENTION_MS)

function serializeCompany(company) {
  return { id: company.id, name: company.name, createdAt: company.createdAt }
}

function serializeShipment(shipment) {
  return {
    id: shipment.id,
    companyId: shipment.companyId,
    companyName: shipment.companyName,
    recipientName: shipment.recipientName,
    destination: shipment.destination,
    agencyAddress: shipment.agencyAddress,
    code: shipment.code,
    status: shipment.status,
    createdAt: shipment.createdAt,
    deliveredAt: shipment.deliveredAt,
    deleteAt: shipment.status === 'DELIVERED' && shipment.deliveredAt
      ? new Date(new Date(shipment.deliveredAt).getTime() + RETENTION_MS).toISOString()
      : null,
  }
}

async function cleanupExpired(db, now) {
  await db.shipment.deleteMany({
    where: {
      status: 'DELIVERED',
      OR: [
        { deliveredAt: { lte: cutoff(now) } },
        { deliveredAt: null, createdAt: { lte: cutoff(now) } },
      ],
    },
  })
}

// Limpieza invocable desde el proceso del servidor para que los entregados
// desaparezcan aunque nadie tenga el panel abierto.
export async function cleanupExpiredShipments({ db = prisma, now = new Date() } = {}) {
  await cleanupExpired(db, now)
}

export function createShipmentRouters({ db = prisma, now = () => new Date(), randomCode = () => randomInt(0, 10000) } = {}) {
  const { requireAuth } = createAuthMiddleware({ db })
  const shipments = Router()
  const companies = Router()
  for (const router of [shipments, companies]) {
    router.use(requireAuth, requireRole('ADMIN'))
    router.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); next() })
  }

  async function createUniqueCode(tx) {
    for (let attempt = 0; attempt < 80; attempt += 1) {
      const value = randomCode()
      if (!Number.isInteger(value) || value < 0 || value > 9999) continue
      const code = String(value).padStart(4, '0')
      const taken = await tx.shipment.findUnique({ where: { code }, select: { id: true } })
      if (!taken) return code
    }
    throw httpError(503, 'No hay claves de 4 dígitos disponibles. Marca entregados los envíos antiguos o espera a que se liberen.')
  }

  // ---- Empresas de cargo ----

  companies.get('/', asyncHandler(async (_req, res) => {
    const rows = await db.courierCompany.findMany({ orderBy: { name: 'asc' } })
    res.json(rows.map(serializeCompany))
  }))

  companies.post('/', validate(companySchema), asyncHandler(async (req, res) => {
    const name = req.body.name
    const created = await db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`tecruta:courier-company:${name.toLowerCase()}`}, 0))`
      const existing = await tx.courierCompany.findFirst({ where: { name: { equals: name, mode: 'insensitive' } } })
      if (existing) throw httpError(409, 'Ya existe una empresa de cargo con ese nombre.')
      try {
        return await tx.courierCompany.create({ data: { name } })
      } catch (error) {
        if (error?.code === 'P2002') throw httpError(409, 'Ya existe una empresa de cargo con ese nombre.')
        throw error
      }
    })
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
    await cleanupExpired(db, current)
    const [pending, delivered] = await Promise.all([
      db.shipment.findMany({ where: { status: 'PENDING' }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] }),
      db.shipment.findMany({ where: { status: 'DELIVERED' }, orderBy: [{ deliveredAt: 'desc' }, { id: 'desc' }] }),
    ])
    res.json({
      pending: pending.map(serializeShipment),
      delivered: delivered.map(serializeShipment),
      retentionMinutes: RETENTION_MS / 60000,
    })
  }))

  shipments.post('/', validate(shipmentSchema), asyncHandler(async (req, res) => {
    const current = now()
    const created = await db.$transaction(async (tx) => {
      // Serializa la generación de claves para que dos envíos simultáneos no
      // reciban el mismo código de 4 dígitos.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('tecruta:shipment-code', 0))`
      await cleanupExpired(tx, current)
      const company = await tx.courierCompany.findUnique({ where: { id: req.body.companyId } })
      if (!company) throw httpError(400, 'La empresa de cargo seleccionada ya no existe.')
      const code = await createUniqueCode(tx)
      try {
        return await tx.shipment.create({
          data: {
            companyId: company.id,
            companyName: company.name,
            recipientName: req.body.recipientName,
            destination: req.body.destination,
            agencyAddress: req.body.agencyAddress,
            code,
            createdById: req.user.id,
          },
        })
      } catch (error) {
        if (error?.code === 'P2002') throw httpError(409, 'La clave generada coincidió con otro envío. Inténtalo nuevamente.')
        throw error
      }
    })
    res.status(201).json(serializeShipment(created))
  }))

  shipments.post('/:id/deliver', asyncHandler(async (req, res) => {
    const current = now()
    const updated = await db.$transaction(async (tx) => {
      await cleanupExpired(tx, current)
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
