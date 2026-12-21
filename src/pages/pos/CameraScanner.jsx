import React, { useEffect, useRef, useState } from 'react'
import { Camera, X } from 'lucide-react'

export default function CameraScanner({ open, onClose, onDetected }) {
  const videoRef = useRef(null)
  const controlsRef = useRef(null)
  const detectedRef = useRef(false)
  const onDetectedRef = useRef(onDetected)
  const onCloseRef = useRef(onClose)
  const [error, setError] = useState('')
  const [starting, setStarting] = useState(false)
  onDetectedRef.current = onDetected
  onCloseRef.current = onClose

  useEffect(() => {
    if (!open) return undefined
    let cancelled = false
    detectedRef.current = false
    setError('')
    setStarting(true)
    if (!navigator.mediaDevices?.getUserMedia) {
      setError('La cámara requiere HTTPS y un navegador compatible. Usa el lector o escribe el código.')
      setStarting(false)
      return undefined
    }
    ;(async () => {
      try {
        const { BrowserMultiFormatReader } = await import('@zxing/browser')
        if (cancelled || !videoRef.current) return
        const reader = new BrowserMultiFormatReader()
        const controls = await reader.decodeFromConstraints(
          { audio: false, video: { facingMode: { ideal: 'environment' } } },
          videoRef.current,
          (result) => {
            if (!result || detectedRef.current) return
            detectedRef.current = true
            const text = result.getText()
            controlsRef.current?.stop()
            controlsRef.current = null
            onDetectedRef.current?.(text)
            onCloseRef.current?.()
          },
        )
        if (cancelled) {
          controls.stop()
          return
        }
        controlsRef.current = controls
      } catch (err) {
        if (cancelled) return
        const name = err?.name || ''
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          setError('Permiso de cámara denegado. Habilita la cámara en el navegador y vuelve a intentar.')
        } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
          setError('No se encontró una cámara disponible en este dispositivo.')
        } else {
          setError('No se pudo iniciar la cámara. Verifica que esté disponible y vuelve a intentar.')
        }
      } finally {
        if (!cancelled) setStarting(false)
      }
    })()
    return () => {
      cancelled = true
      controlsRef.current?.stop()
      controlsRef.current = null
    }
  }, [open])

  if (!open) return null
  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/75 p-4" role="dialog" aria-modal="true" aria-label="Escanear código con cámara">
      <div className="w-full max-w-md rounded-2xl bg-white p-4 text-slate-900 shadow-2xl dark:bg-slate-900 dark:text-slate-100">
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className="flex items-center gap-2 text-lg font-bold"><Camera size={20} /> Escanear con cámara</h2>
          <button type="button" onClick={onClose} aria-label="Cerrar escáner de cámara" className="pos-icon"><X size={18} /></button>
        </div>
        <video ref={videoRef} muted playsInline autoPlay className="aspect-square w-full rounded-xl bg-black object-cover" />
        {error ? (
          <p role="alert" className="mt-3 rounded-xl border border-red-300 bg-red-50 p-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200">{error}</p>
        ) : (
          <p className="mt-3 text-center text-sm text-slate-500 dark:text-slate-400">
            {starting ? 'Abriendo cámara…' : 'Apunta la cámara al código de barras del producto.'}
          </p>
        )}
        <button type="button" onClick={onClose} className="pos-secondary mt-4 w-full">Cerrar</button>
      </div>
    </div>
  )
}
