import { t } from '../i18n'
import React, { cloneElement, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { AlertTriangle } from 'lucide-react'

// Keep the dialog outside the trigger's layout, including nested activity sheets.
export default function ConfirmAction({ children, title, message, action, icon: Icon = AlertTriangle, bypass = false }) {
  const [open, setOpen] = useState(false)
  const ref = useRef(null)
  const id = useId()
  const { onClick, disabled } = children.props
  useLayoutEffect(() => {
    if (!open) return
    if (disabled || bypass) { setOpen(false); return }
    const dialog = ref.current
    dialog.showModal()
    return () => dialog.close()
  }, [open, disabled, bypass])
  if (bypass) return children
  return <>
    {cloneElement(children, { onClick: () => setOpen(true), 'aria-haspopup': 'dialog' })}
    {open && createPortal(
      <dialog className="paw-confirm" ref={ref} aria-labelledby={id} aria-describedby={id+'-description'}
        onCancel={e => { e.preventDefault(); setOpen(false) }}
        onClick={e => { if (e.target === ref.current) setOpen(false) }}>
        <div>
          <Icon size={26} aria-hidden />
          <h2 id={id}>{title}</h2>
          <p id={id+'-description'}>{message}</p>
          <div className="confirm-actions">
            <button type="button" onClick={() => setOpen(false)}>{t("Cancel")}</button>
            <button type="button" disabled={disabled} onClick={() => {
              if (!ref.current.open || disabled) return
              ref.current.close()
              setOpen(false)
              onClick()
            }}>{action}</button>
          </div>
        </div>
      </dialog>, document.body)}
  </>
}
