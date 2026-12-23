import { randomInt } from 'node:crypto'
import { prisma } from './prisma.js'
import { httpError } from './prismaErrors.js'

export const SHIPMENT_RETENTION_MS = 60 * 60 * 1000

const cutoff = (now) => new Date(now.getTime() - SHIPMENT_RETENTION_MS)

export function serializeCompany(company) {
  return { id: company.id, name: company.name, createdAt: company.createdAt }
}

export function serializeShipment(shipment) {
  return {
    id: shipment.id,
    saleId: shipment.saleId,
    customerId: shipment.customerId,
    companyId: shipment.companyId,
    companyName: shipment.companyName,
    recipientName: shipment.recipientName,
    recipientDocument: shipment.recipientDocument,
    recipientPhone: shipment.recipientPhone,
    recipientEmail: shipment.recipientEmail,
    recipientAddress: shipment.recipientAddress,
    isProvince: shipment.isProvince,
    destination: shipment.destination,
    department: shipment.department,
    province: shipment.province,
    district: shipment.district,
    agencyAddress: shipment.agencyAddress,
    code: shipment.code,
    status: shipment.status,
    createdAt: shipment.createdAt,
    deliveredAt: shipment.deliveredAt,
    deleteAt: shipment.status === 'DELIVERED' && shipment.deliveredAt
      ? new Date(new Date(shipment.deliveredAt).getTime() + SHIPMENT_RETENTION_MS).toISOString()
      : null,
  }
}

export async function cleanupExpiredShipments({ db = prisma, now = new Date() } = {}) {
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

async function createUniqueCode(tx, randomCode) {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    const value = randomCode()
    if (!Number.isInteger(value) || value < 0 || value > 9999) continue
    const code = String(value).padStart(4, '0')
    const taken = await tx.shipment.findUnique({ where: { code }, select: { id: true } })
    if (!taken) return code
  }
  throw httpError(503, 'No hay claves de 4 dígitos disponibles. Marca entregados los envíos antiguos o espera a que se liberen.')
}

export async function createShipmentInTransaction(tx, user, input, { now = new Date(), randomCode = () => randomInt(0, 10000) } = {}) {
  // Serializa la generación de claves para que dos envíos simultáneos no
  // reciban el mismo código de 4 dígitos.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('tecruta:shipment-code', 0))`
  await cleanupExpiredShipments({ db: tx, now })
  const company = await tx.courierCompany.findUnique({ where: { id: input.companyId } })
  if (!company) throw httpError(400, 'La empresa de cargo seleccionada ya no existe.')
  const customer = input.customerId ? await tx.customer.findUnique({ where: { id: input.customerId } }) : null
  if (input.customerId && !customer) throw httpError(400, 'El cliente seleccionado ya no existe.')
  if (!customer && !input.recipientName) throw httpError(400, 'Ingresa el nombre de quien recibe.')
  const recipient = customer ? {
    recipientName: customer.name,
    recipientDocument: customer.document,
    recipientPhone: customer.phone,
    recipientEmail: customer.email,
    recipientAddress: customer.address,
  } : {
    recipientName: input.recipientName,
    recipientDocument: input.recipientDocument ?? null,
    recipientPhone: input.recipientPhone ?? null,
    recipientEmail: input.recipientEmail ?? null,
    recipientAddress: input.recipientAddress ?? null,
  }
  const code = await createUniqueCode(tx, randomCode)
  try {
    return await tx.shipment.create({
      data: {
        saleId: input.saleId ?? null,
        customerId: customer?.id ?? null,
        companyId: company.id,
        companyName: company.name,
        ...recipient,
        isProvince: input.isProvince ?? null,
        destination: input.destination,
        department: input.department ?? customer?.department ?? null,
        province: input.province ?? customer?.province ?? null,
        district: input.district ?? customer?.district ?? null,
        agencyAddress: input.agencyAddress,
        code,
        createdById: user.id,
      },
    })
  } catch (error) {
    if (error?.code === 'P2002') throw httpError(409, 'La clave generada coincidió con otro envío. Inténtalo nuevamente.')
    throw error
  }
}

export async function createShipmentRecord(db, user, input, options = {}) {
  return db.$transaction((tx) => createShipmentInTransaction(tx, user, input, options))
}

const EDITABLE_SHIPMENT_FIELDS = [
  'recipientName', 'recipientDocument', 'recipientPhone', 'recipientEmail', 'recipientAddress',
  'isProvince', 'destination', 'department', 'province', 'district', 'agencyAddress',
]

export async function updateShipmentInTransaction(tx, shipmentId, input, { now = new Date() } = {}) {
  await cleanupExpiredShipments({ db: tx, now })
  await tx.$queryRaw`SELECT id FROM shipments WHERE id = ${shipmentId} FOR UPDATE`
  const shipment = await tx.shipment.findUnique({ where: { id: shipmentId } })
  if (!shipment) throw httpError(404, 'Envío no encontrado o ya pasó su tiempo de retención.')
  if (shipment.status !== 'PENDING') throw httpError(409, 'El envío ya fue marcado como entregado y no se puede editar.')
  const data = {}
  if (input.companyId !== undefined) {
    const company = await tx.courierCompany.findUnique({ where: { id: input.companyId } })
    if (!company) throw httpError(400, 'La empresa de cargo seleccionada ya no existe.')
    data.companyId = company.id
    data.companyName = company.name
  }
  for (const field of EDITABLE_SHIPMENT_FIELDS) {
    if (input[field] !== undefined) data[field] = input[field]
  }
  if (!Object.keys(data).length) return shipment
  return tx.shipment.update({ where: { id: shipment.id }, data })
}

export async function updateShipmentRecord(db, shipmentId, input, options = {}) {
  return db.$transaction((tx) => updateShipmentInTransaction(tx, shipmentId, input, options))
}

export async function createCourierCompanyRecord(db, name) {
  return db.$transaction(async (tx) => {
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
}
