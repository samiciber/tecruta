const PERSON_NAME_PATTERN = /^[\p{L}\s'.-]+$/u
const LETTER_PATTERN = /\p{L}/u

export const PERSON_NAME_HELP = 'Solo letras, espacios, apóstrofes o guiones.'
export const PERSON_NAME_ERROR = 'El nombre solo puede contener letras, espacios, apóstrofes o guiones.'
export const PHONE_HELP = 'Celular de 9 dígitos o +51 seguido de 9 dígitos (ej. 999888777 o +51 999888777).'
export const PHONE_ERROR = 'Ingresa un celular válido: 9 dígitos o +51 seguido de 9 dígitos.'

export function sanitizePersonName(value) {
  return String(value ?? '').replace(/[^\p{L}\s'.-]/gu, '').replace(/\s{2,}/g, ' ')
}

export function isValidPersonName(value, { required = true } = {}) {
  const text = String(value ?? '').trim()
  if (!text) return !required
  return text.length <= 120 && PERSON_NAME_PATTERN.test(text) && LETTER_PATTERN.test(text)
}

export function sanitizePhoneInput(value) {
  const raw = String(value ?? '').trimStart()
  const hasPlus = raw.startsWith('+')
  const digits = raw.replace(/\D/g, '')
  if (hasPlus) return `+${digits.slice(0, 11)}`
  return digits.startsWith('51') ? digits.slice(0, 11) : digits.slice(0, 9)
}

export function sanitizePhoneDigits(value) {
  const digits = String(value ?? '').replace(/\D/g, '')
  return digits.startsWith('51') ? digits.slice(0, 11) : digits.slice(0, 9)
}

export function isValidPhone(value, { required = true } = {}) {
  const text = String(value ?? '').trim()
  if (!text) return !required
  if (!/^[+\d\s().-]+$/.test(text)) return false
  if (text.includes('+') && !text.startsWith('+')) return false
  const digits = text.replace(/\D/g, '')
  if (text.startsWith('+')) return digits.length === 11 && digits.startsWith('51')
  return digits.length === 9 || (digits.length === 11 && digits.startsWith('51'))
}
