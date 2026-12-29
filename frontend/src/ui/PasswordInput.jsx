import React, { useState } from 'react'
import { Eye, EyeOff } from 'lucide-react'
import { t } from '../i18n'

export default function PasswordInput(props) {
  const [visible, setVisible] = useState(false)
  const Icon = visible ? EyeOff : Eye
  const label = visible ? t('Hide password') : t('Show password')
  return <span className="password-field">
    <input {...props} type={visible ? 'text' : 'password'}/>
    <button type="button" title={label} aria-label={label} aria-controls={props.id}
      onMouseDown={event => event.preventDefault()} onClick={() => setVisible(value => !value)}>
      <Icon size={18} aria-hidden/>
    </button>
  </span>
}
