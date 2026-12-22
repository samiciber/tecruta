import { z } from 'zod'

const COMPANY_NAME_MAX = 80

export const companySchema = z.object({
  name: z.string().trim().min(1, 'Ingresa el nombre de la empresa.').max(COMPANY_NAME_MAX, 'El nombre de la empresa es demasiado largo.'),
}).strict()

export const shipmentSchema = z.object({
  customerId: z.string().trim().max(60, 'El cliente es demasiado largo.').optional().nullable().transform((value) => value || null),
  companyId: z.string().trim().min(1, 'Selecciona una empresa de cargo.').max(64),
  recipientName: z.string().trim().max(120, 'El nombre es demasiado largo.').optional().nullable().transform((value) => value || null),
  recipientDocument: z.string().trim().max(40, 'El documento es demasiado largo.').optional().nullable().transform((value) => value || null),
  recipientPhone: z.string().trim().max(40, 'El teléfono es demasiado largo.').optional().nullable().transform((value) => value || null),
  recipientEmail: z.string().trim().max(120, 'El correo es demasiado largo.').optional().nullable().transform((value) => value || null),
  recipientAddress: z.string().trim().max(240, 'La dirección es demasiado larga.').optional().nullable().transform((value) => value || null),
  isProvince: z.boolean().optional().nullable(),
  destination: z.string().trim().min(1, 'Ingresa el destino.').max(180, 'El destino es demasiado largo.'),
  department: z.string().trim().max(120, 'El departamento es demasiado largo.').optional().nullable().transform((value) => value || null),
  province: z.string().trim().max(120, 'La provincia es demasiado larga.').optional().nullable().transform((value) => value || null),
  district: z.string().trim().max(120, 'El distrito es demasiado largo.').optional().nullable().transform((value) => value || null),
  agencyAddress: z.string().trim().max(240, 'La dirección de la agencia es demasiado larga.').optional().nullable()
    .transform((value) => value || null),
}).strict()

const optionalNullableText = (max, message) => z.union([z.string().trim().max(max, message), z.null()])
  .optional()
  .transform((value) => (value === undefined ? undefined : (value || null)))

export const shipmentUpdateSchema = z.object({
  companyId: z.string().trim().min(1, 'Selecciona una empresa de cargo.').max(64).optional(),
  recipientName: z.string().trim().min(1, 'Ingresa el nombre de quien recibe.').max(120, 'El nombre es demasiado largo.').optional(),
  recipientDocument: optionalNullableText(40, 'El documento es demasiado largo.'),
  recipientPhone: optionalNullableText(40, 'El teléfono es demasiado largo.'),
  recipientEmail: optionalNullableText(120, 'El correo es demasiado largo.'),
  recipientAddress: optionalNullableText(240, 'La dirección es demasiado larga.'),
  isProvince: z.boolean().optional().nullable(),
  destination: z.string().trim().min(1, 'Ingresa el destino.').max(180, 'El destino es demasiado largo.').optional(),
  department: optionalNullableText(120, 'El departamento es demasiado largo.'),
  province: optionalNullableText(120, 'La provincia es demasiado larga.'),
  district: optionalNullableText(120, 'El distrito es demasiado largo.'),
  agencyAddress: optionalNullableText(240, 'La dirección de la agencia es demasiado larga.'),
}).strict()
