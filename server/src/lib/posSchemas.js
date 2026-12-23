import { z } from 'zod'
import { shipmentSchema } from './shipmentValidation.js'
import { isValidPersonName, isValidPhone, PERSON_NAME_ERROR, PHONE_ERROR } from '../../../src/utils/fieldValidation.js'
const id = z.string().trim().min(1).max(60)
const money = z.string().regex(/^(0|[1-9]\d{0,9})(\.\d{1,2})?$/)
const text = z.string().trim().min(1).max(240)
const optionalText = z.string().trim().max(120).nullable().optional()
const key = { requestId: z.uuid().transform(value => value.toLowerCase()) }
export const paymentSchema = z.strictObject({
  method: z.enum(['cashOnDelivery', 'yape', 'plin', 'bankTransfer']), amount: money,
  received: money.optional(), reference: optionalText, verified: z.boolean().default(false),
})
export const saleSchema = z.strictObject({
  ...key, sessionId: id.optional(), orderId: id.optional(), mode: z.enum(['PENDING', 'CONFIRM']),
  deductStock: z.boolean().default(true),
  customerId: id.optional().nullable(), customerName: optionalText, customerDocument: optionalText,
  discount: money.default('0.00'), discountReason: text.optional(),
  items: z.array(z.strictObject({ productId: id, quantity: z.number().int().min(1).max(1000000), expectedPrice: money })).max(100).default([]),
  payments: z.array(paymentSchema).max(4).default([]),
  shipment: shipmentSchema.optional(),
})
export const confirmSaleSchema = z.strictObject({ ...key, sessionId: id.optional(), payments: z.array(paymentSchema).max(4), shipment: shipmentSchema.optional() })
export const openCashSchema = z.strictObject({ ...key, openingAmount: money })
export const cashEntrySchema = z.strictObject({ ...key, direction: z.enum(['IN', 'OUT']), amount: money, reason: text })
export const closeCashSchema = z.strictObject({ ...key, countedAmount: money, reason: text })
export const cancelSaleSchema = z.strictObject({ ...key, reason: text })
const customerDocument = z.string({ error: 'El DNI o documento debe ser texto.' }).trim()
  .min(1, 'Ingresa el DNI o documento.').max(40, 'El documento es demasiado largo.').transform(value => value.toUpperCase())
const customerName = z.string({ error: 'El nombre debe ser texto.' }).trim()
  .min(1, 'Ingresa el nombre del cliente.').max(120, 'El nombre es demasiado largo.')
const customerPhone = z.string({ error: 'El teléfono debe ser texto.' }).trim().max(40, 'El teléfono es demasiado largo.')
  .refine((value) => !value || isValidPhone(value), PHONE_ERROR)
  .transform(value => value || null).nullable().optional()
const customerEmail = z.string({ error: 'El correo debe ser texto.' }).trim().max(120, 'El correo es demasiado largo.')
  .transform(value => value || null).nullable().optional()
const customerAddress = z.string({ error: 'La dirección debe ser texto.' }).trim().max(240, 'La dirección es demasiado larga.')
  .transform(value => value || null).nullable().optional()
const customerLocation = z.string({ error: 'La ubicación debe ser texto.' }).trim().max(120, 'La ubicación es demasiado larga.')
  .transform(value => value || null).nullable().optional()
export const customerLookupSchema = z.strictObject({ document: customerDocument, external: z.enum(['0', '1']).optional() })
export const customerCreateSchema = z.strictObject({ document: customerDocument, name: customerName, phone: customerPhone, email: customerEmail, address: customerAddress, department: customerLocation, province: customerLocation, district: customerLocation })
  .superRefine((value, ctx) => {
    if (/^\d{8}$/.test(value.document) && !isValidPersonName(value.name)) {
      ctx.addIssue({ code: 'custom', path: ['name'], message: PERSON_NAME_ERROR })
    }
  })
export const refundSchema = z.strictObject({
  ...key, sessionId: id.optional(), kind: z.enum(['RETURN', 'VOID']), reason: text,
  expectedAmount: money,
  method: z.enum(['cashOnDelivery', 'yape', 'plin', 'bankTransfer']), reference: optionalText,
  verified: z.literal(true),
  items: z.array(z.strictObject({ saleItemId: id, quantity: z.number().int().min(1).max(1000000), restock: z.boolean() })).min(1).max(100),
})
export const posSearchSchema = z.strictObject({ q: z.string().trim().min(2).max(128) })
export const reportSchema = z.strictObject({
  type: z.enum(['sales', 'payments', 'products', 'refunds', 'cash', 'low-stock']).default('sales'),
  from: z.iso.date().optional(), to: z.iso.date().optional(), userId: id.optional(), productId: id.optional(),
  method: z.enum(['cashOnDelivery', 'yape', 'plin', 'bankTransfer']).optional(),
})
