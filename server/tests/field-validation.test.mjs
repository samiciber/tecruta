import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  isValidPersonName,
  isValidPhone,
  sanitizePersonName,
  sanitizePhoneDigits,
  sanitizePhoneInput,
} from '../../src/utils/fieldValidation.js'
import { createOrderSchema, registerSchema, updateProfileSchema } from '../src/lib/schemas.js'
import { customerCreateSchema } from '../src/lib/posSchemas.js'

test('nombres de persona: solo letras, espacios, apóstrofes, puntos y guiones', () => {
  assert.equal(sanitizePersonName('Juan 123 Pérez'), 'Juan Pérez')
  assert.equal(sanitizePersonName('María José'), 'María José')
  assert.equal(sanitizePersonName("O'Connor"), "O'Connor")
  assert.equal(sanitizePersonName('Pérez-López'), 'Pérez-López')
  assert.equal(sanitizePersonName('J. Pérez'), 'J. Pérez')
  assert.equal(sanitizePersonName('Ana@#$%'), 'Ana')
  assert.equal(isValidPersonName('María José'), true)
  assert.equal(isValidPersonName("O'Connor"), true)
  assert.equal(isValidPersonName('Pérez-López'), true)
  assert.equal(isValidPersonName('Juan123'), false)
  assert.equal(isValidPersonName('12345678'), false)
  assert.equal(isValidPersonName(''), false)
  assert.equal(isValidPersonName('', { required: false }), true)
})

test('celular: 9 dígitos o +51 seguido de 9 dígitos', () => {
  assert.equal(isValidPhone('999888777'), true)
  assert.equal(isValidPhone('+51999888777'), true)
  assert.equal(isValidPhone('+51 999 888 777'), true)
  assert.equal(isValidPhone('51999888777'), true)
  assert.equal(isValidPhone('999 888 777'), true)
  assert.equal(isValidPhone('12345678'), false)
  assert.equal(isValidPhone('9998887771'), false)
  assert.equal(isValidPhone('+1 999 888 777'), false)
  assert.equal(isValidPhone('999+888777'), false)
  assert.equal(isValidPhone('abcdefghi'), false)
  assert.equal(isValidPhone(''), false)
  assert.equal(isValidPhone('', { required: false }), true)
})

test('saneamiento de celular mantiene el formato permitido', () => {
  assert.equal(sanitizePhoneInput('999-888-777'), '999888777')
  assert.equal(sanitizePhoneInput('999888777123'), '999888777')
  assert.equal(sanitizePhoneInput('+51 999 888 777'), '+51999888777')
  assert.equal(sanitizePhoneInput('+51 999 888 777 000'), '+51999888777')
  assert.equal(sanitizePhoneInput('51 999 888 777'), '51999888777')
  assert.equal(sanitizePhoneDigits('+51 999 888 777'), '51999888777')
  assert.equal(sanitizePhoneDigits('999888777123'), '999888777')
})

test('los esquemas del servidor aplican las mismas reglas de nombre y celular', () => {
  assert.equal(registerSchema.safeParse({ email: 'qa@example.test', password: '12345678', nombre: 'Juan 1', apellido: 'Pérez' }).success, false)
  assert.equal(registerSchema.safeParse({ email: 'qa@example.test', password: '12345678', nombre: 'Juan', apellido: 'Pérez' }).success, true)
  assert.equal(updateProfileSchema.safeParse({ nombre: 'Juan 2' }).success, false)
  assert.equal(updateProfileSchema.safeParse({ apellido: 'Pérez-López' }).success, true)

  const order = {
    customer: { nombre: 'QA', apellido: 'Web', correo: 'qa@example.test', celular: '12345678' },
    delivery: { tipoEntrega: 'recojo', departamento: 'Lima', provincia: 'Lima', distrito: 'Lima' },
    items: [{ productId: 'p', quantity: 1 }],
  }
  assert.equal(createOrderSchema.safeParse(order).success, false)
  order.customer.celular = '+51999888777'
  assert.equal(createOrderSchema.safeParse(order).success, true)
  order.delivery.personaNombre = 'Ana 2'
  assert.equal(createOrderSchema.safeParse(order).success, false)
  order.delivery.personaNombre = 'Ana'
  order.delivery.personaCelular = '999888777'
  assert.equal(createOrderSchema.safeParse(order).success, true)

  assert.equal(customerCreateSchema.safeParse({ document: '45678912', name: 'Cliente 2' }).success, false)
  assert.equal(customerCreateSchema.safeParse({ document: '45678912', name: 'Cliente Dos', phone: '+51999888777' }).success, true)
  assert.equal(customerCreateSchema.safeParse({ document: '45678912', name: 'Cliente Dos', department: 'Lima', province: 'Lima', district: 'Miraflores' }).success, true)
  assert.equal(customerCreateSchema.safeParse({ document: '20123456789', name: 'Empresa 2026 S.A.C.' }).success, true)
  assert.equal(customerCreateSchema.safeParse({ document: '45678912', name: 'Cliente Dos', phone: '123' }).success, false)
})
