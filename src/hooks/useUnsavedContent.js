import { useEffect, useRef } from 'react'

// Varias pantallas pueden tener a la vez una fila y un formulario abierto, o
// varios formularios de tiendas. Un único listener global evita varios
// diálogos de confirmación por el mismo clic.
const dirtyForms = new Set()
let installed = false

function beforeUnload(event) {
  event.preventDefault()
  event.returnValue = ''
}

function clickGuard(event) {
  if (!dirtyForms.size) return
  const anchor = event.target.closest?.('a[href]')
  if (!anchor || anchor.target === '_blank' || anchor.hasAttribute('download')) return
  const url = new URL(anchor.href, location.href)
  if (url.pathname === location.pathname && url.search === location.search) return
  if (!window.confirm('Hay cambios sin guardar. ¿Salir y descartarlos?')) {
    event.preventDefault()
    event.stopPropagation()
  }
}

function install() {
  if (installed || typeof window === 'undefined') return
  installed = true
  window.addEventListener('beforeunload', beforeUnload)
  document.addEventListener('click', clickGuard, true)
}

function uninstall() {
  if (!installed || typeof window === 'undefined') return
  installed = false
  window.removeEventListener('beforeunload', beforeUnload)
  document.removeEventListener('click', clickGuard, true)
}

export function useUnsavedContent(dirty) {
  const token = useRef(null)
  if (!token.current) token.current = Symbol('unsaved-content')

  useEffect(() => {
    if (dirty) dirtyForms.add(token.current)
    else dirtyForms.delete(token.current)
    if (dirtyForms.size) install()
    else uninstall()
    return () => {
      dirtyForms.delete(token.current)
      if (!dirtyForms.size) uninstall()
    }
  }, [dirty])
}

export default useUnsavedContent
