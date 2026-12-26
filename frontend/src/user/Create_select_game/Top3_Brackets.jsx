import React, { useState } from 'react'
import { ArrowLeft } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import api from '../../api'
import { getFormatSummary, getGroupLabel } from '../bracket_lead/Top3_bracketing_e'

const LIST_ROUTE = '/dashboard/top3dashb'
const API_PATH = '/top3'
const TEAM_COUNT_OPTIONS = [6]
const DEFAULT_TEAM_COUNT = 6

function createEmptyTeam(id) {
  return { id, name: `Team ${id}`, player1: '', player2: '' }
}

function trimTeam(team) {
  return {
    ...team,
    name: team.name.trim(),
    player1: team.player1.trim(),
    player2: team.player2.trim(),
  }
}

function validateTournament(name, teams) {
  if (!name) return 'Please enter a tournament name.'
  if (teams.length !== DEFAULT_TEAM_COUNT) return 'Double elimination requires 6 teams.'
  if (teams.some((t) => !t.name || !t.player1 || !t.player2)) {
    return 'Please complete all 6 teams and their players.'
  }
  const names = teams.map((t) => t.name.toLowerCase())
  if (new Set(names).size !== names.length) return 'Each team name must be unique.'
  const players = teams.flatMap((t) => [t.player1.toLowerCase(), t.player2.toLowerCase()])
  if (new Set(players).size !== players.length) return 'Each player must belong to only one team.'
  return ''
}

export const Top3_Brackets = () => {
  const navigate = useNavigate()
  const [teamCount] = useState(DEFAULT_TEAM_COUNT)
  const [teams, setTeams] = useState(() =>
    Array.from({ length: DEFAULT_TEAM_COUNT }, (_, i) => createEmptyTeam(i + 1))
  )
  const [tournamentName, setTournamentName] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const updateTeam = (id, field, value) => {
    setTeams((prev) => prev.map((t) => (t.id === id ? { ...t, [field]: value } : t)))
  }

  const generateBracket = async (e) => {
    e.preventDefault()
    if (saving) return

    const cleanTeams = teams.map(trimTeam)
    const name = tournamentName.trim()
    const problem = validateTournament(name, cleanTeams)
    if (problem) return setError(problem)

    setSaving(true)
    try {
      const { data } = await api.post(API_PATH, {
        name,
        format: 'double_elimination',
        teams: cleanTeams,
      })

      navigate(LIST_ROUTE, {
        state: { tournamentId: data.tournamentId ?? data.id },
      })
    } catch (err) {
      setError(err.response?.data?.message || 'Could not save the tournament.')
      setSaving(false)
    }
  }

  return (
    <div className="flex w-full flex-col gap-8">
      <header className="flex items-center justify-between">
        <button
          type="button"
          className="rounded-md p-2 opacity-60 transition hover:opacity-100"
          onClick={() => navigate(-1)}
          aria-label="Go back"
        >
          <ArrowLeft />
        </button>
        <h1 className="text-lg font-bold">Top 3 Brackets</h1>
        <div className="w-10" />
      </header>

      <form
        onSubmit={generateBracket}
        className="theme-card theme-text rounded-xl border theme-border shadow-sm"
      >
        <div className="border-b theme-border p-5">
          <h2 className="text-lg font-bold">Double Elimination (6 Teams)</h2>
          <p className="text-sm theme-muted">{getFormatSummary(teamCount)}</p>
        </div>

        <div className="space-y-4 p-5">
          <div>
            <label className="mb-1 block text-sm font-medium">Tournament name</label>
            <input
              value={tournamentName}
              onChange={(e) => setTournamentName(e.target.value)}
              placeholder="e.g. Doubles Championship"
              className="theme-input w-full rounded-lg p-3"
              disabled={saving}
            />
          </div>

          <div className="flex gap-2">
            {TEAM_COUNT_OPTIONS.map((count) => (
              <span
                key={count}
                className="theme-accent rounded-lg border border-transparent px-4 py-2 text-sm font-semibold"
              >
                {count} teams
              </span>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {teams.map((team, index) => (
              <div key={team.id} className="space-y-3 rounded-lg border theme-border p-3">
                <label className="block text-sm font-bold">
                  Team {index + 1}
                  <span className="ml-2 text-xs font-normal theme-muted">
                    {getGroupLabel(index)}
                  </span>
                </label>
                {/* <input
                  value={team.name}
                  disabled={saving}
                  onChange={(e) => updateTeam(team.id, 'name', e.target.value)}
                  placeholder="Team name"
                  className="theme-input w-full rounded-md p-2 text-sm"
                /> */}
                <input
                  value={team.player1}
                  disabled={saving}
                  onChange={(e) => updateTeam(team.id, 'player1', e.target.value)}
                  placeholder="Player 1"
                  className="theme-input w-full rounded-md p-2 text-sm"
                />
                <input
                  value={team.player2}
                  disabled={saving}
                  onChange={(e) => updateTeam(team.id, 'player2', e.target.value)}
                  placeholder="Player 2"
                  className="theme-input w-full rounded-md p-2 text-sm"
                />
              </div>
            ))}
          </div>

          {error && (
            <p role="alert" className="text-sm text-red-500">
              {error}
            </p>
          )}
        </div>

        <div className="flex justify-end gap-3 border-t theme-border p-5">
          <button
            type="button"
            onClick={() => navigate(LIST_ROUTE)}
            disabled={saving}
            className="theme-text theme-hover rounded-lg border theme-border px-5 py-2 disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="theme-accent rounded-lg border border-transparent px-5 py-2 font-semibold disabled:opacity-50"
          >
            {saving ? 'Generating...' : 'Generate bracket'}
          </button>
        </div>
      </form>
    </div>
  )
}