// Límites compartidos por el panel y el backend (validateUpload).
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024
export const RASTER_IMAGE_TYPES = Object.freeze(['image/jpeg', 'image/png', 'image/gif', 'image/webp'])
export const RASTER_IMAGE_ACCEPT = RASTER_IMAGE_TYPES.join(',')

export function imageFileError(file) {
  if (!file) return null
  if (!RASTER_IMAGE_TYPES.includes(file.type)) return 'Solo se aceptan imágenes JPEG, PNG, GIF o WebP.'
  if (file.size > MAX_IMAGE_BYTES) return `La imagen pesa ${(file.size / 1048576).toFixed(1)} MB; el máximo es 5 MB.`
  return null
}
