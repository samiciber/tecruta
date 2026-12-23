import React from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../../hooks/useAuth.js'
import { isValidPersonName, isValidPhone, PERSON_NAME_ERROR, PERSON_NAME_HELP, PHONE_ERROR, PHONE_HELP, sanitizePersonName, sanitizePhoneInput } from '../../utils/fieldValidation.js'

export default function CustomerForm({ data, onChange }) {
  const { isAuthenticated, user } = useAuth()
  const set = (field) => (e) => {
    const raw = e.target.value
    const value = field === 'nombre' || field === 'apellido' ? sanitizePersonName(raw) : field === 'celular' ? sanitizePhoneInput(raw) : raw
    onChange({ ...data, [field]: value })
  }
  const phoneInvalid = Boolean(data.celular && !isValidPhone(data.celular))
  const nameInvalid = Boolean(data.nombre && !isValidPersonName(data.nombre))
  const lastNameInvalid = Boolean(data.apellido && !isValidPersonName(data.apellido))

  return (
    <div className="flex flex-col gap-3">
      {isAuthenticated ? (
        <p className="text-xs text-ink-soft dark:text-paper/50">
          Usando los datos de tu cuenta (<span className="font-medium text-ink dark:text-paper">{user.email}</span>). Puedes editarlos
          solo para este pedido.
        </p>
      ) : (
        <p className="text-xs text-ink-soft dark:text-paper/50">
          ¿Ya tienes cuenta?{' '}
          <Link to="/iniciar-sesion" className="font-medium text-route hover:underline">
            Inicia sesión
          </Link>{' '}
          para completar tus datos automáticamente.
        </p>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-sm">
          <span className="text-ink-soft dark:text-paper/60">Nombre *</span>
          <input type="text" value={data.nombre} onChange={set('nombre')} placeholder="Tu nombre" title={PERSON_NAME_HELP} autoComplete="given-name" maxLength={120} aria-invalid={nameInvalid} className={`input-tr ${nameInvalid ? 'border-signal-red focus:border-signal-red' : ''}`} required />
          {nameInvalid && <span className="text-xs text-signal-red">{PERSON_NAME_ERROR}</span>}
        </label>
        <label className="flex flex-col gap-1 text-sm">
          <span className="text-ink-soft dark:text-paper/60">Apellido *</span>
          <input type="text" value={data.apellido} onChange={set('apellido')} placeholder="Tu apellido" title={PERSON_NAME_HELP} autoComplete="family-name" maxLength={120} aria-invalid={lastNameInvalid} className={`input-tr ${lastNameInvalid ? 'border-signal-red focus:border-signal-red' : ''}`} required />
          {lastNameInvalid && <span className="text-xs text-signal-red">{PERSON_NAME_ERROR}</span>}
        </label>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-sm">
          <span className="text-ink-soft dark:text-paper/60">Correo electrónico *</span>
          <input
            type="email"
            value={data.correo}
            onChange={set('correo')}
            placeholder="tucorreo@ejemplo.com"
            className="input-tr"
            required
          />
        </label>
        <div className="flex flex-col gap-1 text-sm">
          <label className="flex flex-col gap-1">
            <span className="text-ink-soft dark:text-paper/60">Celular *</span>
            <input type="tel" inputMode="tel" value={data.celular} onChange={set('celular')} placeholder="999888777 o +51 999888777" maxLength={20} aria-invalid={phoneInvalid} className={`input-tr ${phoneInvalid ? 'border-signal-red focus:border-signal-red' : ''}`} required />
          </label>
          {phoneInvalid ? <span className="text-xs text-signal-red">{PHONE_ERROR}</span> : <span className="text-xs text-ink-soft dark:text-paper/50">{PHONE_HELP}</span>}
        </div>
      </div>
    </div>
  )
}
