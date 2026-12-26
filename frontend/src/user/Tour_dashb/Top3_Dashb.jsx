import React, { useEffect, useState } from 'react'
import { Plus, ArrowLeft, MoreHorizontal } from 'lucide-react'
import { useNavigate, useLocation } from 'react-router-dom'
import api from '../../api'
import { Top3_View } from '../bracket_lead/Top3_bracketing_e'

const API_PATH = '/top3'
const LIST_ROUTE = '/dashboard/top3dashb'
const NEW_ROUTE = '/dashboard/top3'

export const Top3_Dashb = () => {
  const [tournaments, setTournaments] = useState([])
  const [openError, setOpenError] = useState('')
  const [menuId, setMenuId] = useState(null)
  const [confirmId, setConfirmId] = useState(null)
  const [renamingId, setRenamingId] = useState(null)
  const [renameValue, setRenameValue] = useState('')
  const [fresh, setFresh] = useState(null)

  const navigate = useNavigate()
  const location = useLocation()
  const openId = location.state?.tournamentId ?? location.state?.id ?? null

  const fetchTournaments = async () => {
    try {
      const res = await api.get(API_PATH)
      setTournaments(res.data || [])
    } catch (err) {
      console.error('Get top3 tournaments error:', err)
    }
  }

  useEffect(() => {
    fetchTournaments()
  }, [])

  useEffect(() => {
    const close = () => setMenuId(null)
    window.addEventListener('click', close)
    return () => window.removeEventListener('click', close)
  }, [])

  useEffect(() => {
    if (!openId) {
      setFresh(null)
      return
    }
    let cancelled = false
    setFresh(null)
    setOpenError('')
    api
      .get(`${API_PATH}/${openId}`)
      .then((res) => {
        if (!cancelled) setFresh(res.data)
      })
      .catch(() => {
        if (!cancelled) setOpenError('Could not open tournament.')
      })
    return () => {
      cancelled = true
    }
  }, [openId, location.key])

  const openTournament = (id) => {
    setOpenError('')
    navigate(LIST_ROUTE, { state: { tournamentId: id } })
  }

  const deleteTournament = async (id, e) => {
    e.stopPropagation()
    try {
      await api.delete(`${API_PATH}/${id}`)
      setTournaments((prev) => prev.filter((t) => t.id !== id))
      if (String(openId) === String(id)) {
        navigate(LIST_ROUTE, { replace: true, state: null })
      }
    } catch (err) {
      console.error('Delete tournament error:', err)
    }
    setConfirmId(null)
    setMenuId(null)
  }

  const renameTournament = async (id, e) => {
    e.preventDefault()
    if (!renameValue.trim()) return
    try {
      await api.put(`${API_PATH}/${id}`, { name: renameValue.trim() })
      setTournaments((prev) =>
        prev.map((t) => (t.id === id ? { ...t, name: renameValue.trim() } : t))
      )
    } catch (err) {
      console.error('Rename tournament error:', err)
    }
    setRenamingId(null)
    setRenameValue('')
  }

  const isLoaded = !!fresh && String(fresh.id) === String(openId)

  return (
    <div className="flex w-full flex-col gap-6">
      <header className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <button
            type="button"
            className="rounded-md p-2 opacity-60 transition hover:opacity-100"
            onClick={() => navigate(-1)}
            aria-label="Go back"
          >
            <ArrowLeft />
          </button>
          <h1 className="text-xl font-bold">Double Elimination</h1>
        </div>
        <button
          type="button"
          onClick={() => navigate(NEW_ROUTE)}
          className="theme-accent flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold"
        >
          <Plus size={16} /> New Tournament
        </button>
      </header>

      {openError && (
        <p role="alert" className="text-sm text-red-500">
          {openError}
        </p>
      )}

      {openId ? (
        isLoaded ? (
          <Top3_View
            key={`${fresh.id}-${location.key}`}
            tournamentId={fresh.id}
            tournamentName={fresh.name}
            teams={fresh.teams || []}
            savedKnockout={fresh.matches || fresh.results || []}
            onReset={() => navigate(LIST_ROUTE, { replace: true, state: null })}
          />
        ) : openError ? (
          <button
            type="button"
            onClick={() => navigate(LIST_ROUTE, { replace: true, state: null })}
            className="w-fit rounded-lg border theme-border theme-hover px-4 py-2 text-sm"
          >
            Back to Tournaments
          </button>
        ) : (
          <p className="theme-muted py-10 text-center text-sm">Loading tournament...</p>
        )
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {tournaments.map((t) => {
            const count = t.teams?.length ?? t.teamCount ?? null
            return (
              <div
                key={t.id}
                onClick={() => openTournament(t.id)}
                className="theme-card theme-hover relative flex cursor-pointer flex-col justify-between rounded-xl border theme-border p-5 shadow-sm"
              >
                <div>
                  <div className="flex items-start justify-between">
                    <h3 className="truncate pr-6 text-base font-bold capitalize">{t.name}</h3>
                    <div className="relative" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        className="rounded-md p-1.5 theme-hover"
                        onClick={() => setMenuId(menuId === t.id ? null : t.id)}
                        aria-label="Options"
                      >
                        <MoreHorizontal size={16} />
                      </button>
                      {menuId === t.id && (
                        <div className="theme-card absolute right-0 top-8 z-10 flex w-36 flex-col rounded-lg border py-1 shadow-lg theme-border">
                          <button
                            type="button"
                            onClick={() => {
                              setRenamingId(t.id)
                              setRenameValue(t.name)
                              setMenuId(null)
                            }}
                            className="w-full border-b px-4 py-2 text-left text-xs theme-hover theme-border"
                          >
                            Rename
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setConfirmId(t.id)
                              setMenuId(null)
                            }}
                            className="w-full px-4 py-2 text-left text-xs text-red-500 theme-hover"
                          >
                            Delete
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                  {count !== null && (
                    <p className="mt-1 text-xs theme-muted">
                      {count} {count === 1 ? 'team' : 'teams'} · Double elimination
                    </p>
                  )}
                </div>

                {renamingId === t.id ? (
                  <form
                    onSubmit={(e) => renameTournament(t.id, e)}
                    className="mt-4"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <input
                      value={renameValue}
                      onChange={(e) => setRenameValue(e.target.value)}
                      className="theme-input mb-2 w-full rounded-md p-1.5 text-xs"
                      autoFocus
                    />
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setRenamingId(null)}
                        className="rounded border px-2 py-1 text-xs theme-border"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        className="theme-accent rounded px-2 py-1 text-xs font-semibold"
                      >
                        Save
                      </button>
                    </div>
                  </form>
                ) : confirmId === t.id ? (
                  <div className="mt-4 flex flex-col gap-2" onClick={(e) => e.stopPropagation()}>
                    <p className="text-xs font-medium text-red-500">Delete this tournament?</p>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={(e) => deleteTournament(t.id, e)}
                        className="rounded bg-red-500 px-3 py-1 text-xs font-semibold text-white"
                      >
                        Yes
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmId(null)}
                        className="rounded border px-3 py-1 text-xs theme-border"
                      >
                        No
                      </button>
                    </div>
                  </div>
                ) : null}
              </div>
            )
          })}
          {tournaments.length === 0 && (
            <p className="theme-muted col-span-full py-10 text-center text-sm">
              No tournaments found. Create one to get started!
            </p>
          )}
        </div>
      )}
    </div>
  )
}