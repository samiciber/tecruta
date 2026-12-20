// Enlaces editables desde el panel: rutas internas ("/catalogo") o URLs
// HTTP(S). Rechaza URLs protocolo-relativas ("//host"), barras invertidas,
// espacios, caracteres de control y credenciales embebidas.
export const CONTENT_URL_ERROR = 'Usa una ruta interna o URL HTTP(S) válida, sin espacios, barras invertidas ni credenciales.'

export function isSafeContentUrl(value) {
  if (typeof value !== 'string' || /[\s\\\u0000-\u001f\x7f]/.test(value) || value.startsWith('//')) return false
  if (value.startsWith('/')) return true
  try {
    const url = new URL(value)
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password
  } catch {
    return false
  }
}

export function isExternalContentUrl(value) {
  return /^https?:\/\//i.test(value || '')
}
