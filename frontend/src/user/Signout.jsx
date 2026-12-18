import { useState, useEffect } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import api from '../api'
import { useAuth } from '../context/AuthContext'

export const Signout = ({ className = '' }) => {
  const { logout, setUser } = useAuth()
  const navigate = useNavigate()
  const [showConfirm, setShowConfirm] = useState(false)
  const [signingOut, setSigningOut] = useState(false)

  useEffect(() => {
    if (!showConfirm) return
    const onKeyDown = (e) => {
      if (e.key === 'Escape' && !signingOut) setShowConfirm(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [showConfirm, signingOut])

  const handleOpenConfirm = (e) => {
    e.preventDefault()
    e.stopPropagation()
    setShowConfirm(true)
  }

  const handleConfirmSignout = async (e) => {
    e?.stopPropagation()
    setSigningOut(true)
    try {
      if (typeof logout === 'function') {
        await logout()
      } else {
        await api.post('/auth/logout').catch(() => {})
        localStorage.clear()
        setUser?.(null)
      }
    } finally {
      setSigningOut(false)
      setShowConfirm(false)
      navigate('/login', { replace: true })
    }
  }

  return (
    <>
      <button
        type="button"
        onMouseDown={(e) => e.stopPropagation()}
        onClick={handleOpenConfirm}
        className={className}
      >
        Sign out
      </button>

      {showConfirm &&
        createPortal(
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs px-4"
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation()
              if (!signingOut) setShowConfirm(false)
            }}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="signout-modal-title"
              className="theme-card theme-text border theme-border w-full max-w-sm rounded-xl p-6 shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <h2 id="signout-modal-title" className="text-lg font-bold">
                Sign out?
              </h2>
              <p className="mt-2 text-sm theme-muted">
                Are you sure you want to sign out of your account?
              </p>

              <div className="mt-6 flex justify-end gap-3">
                <button
                  type="button"
                  disabled={signingOut}
                  onClick={() => setShowConfirm(false)}
                  className="theme-text theme-hover rounded-lg border theme-border px-4 py-2 text-sm font-medium disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={signingOut}
                  onClick={handleConfirmSignout}
                  className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                >
                  {signingOut ? 'Signing out...' : 'Sign out'}
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  )
}