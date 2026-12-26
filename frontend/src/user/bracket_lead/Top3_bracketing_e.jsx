import React, { useEffect, useMemo, useState } from 'react'
import { RotateCcw } from 'lucide-react'
import api from '../../api'

const API_PATH = '/top3'
const MAX_SCORE = 11

const CARD_WIDTH = 215
const ROUND_GAP = 56
const ROW_HEIGHT = 126
const HEADER = 34
const LINE_COLOR = '#1ba3c6'
const COLUMN = CARD_WIDTH + ROUND_GAP

export function getFormatSummary(teamsCount) {
  return `${teamsCount} teams play a connected Round 1 bracket first. Winners advance in the Winners bracket; losers drop into the Losers bracket (double elimination).`
}

export function getGroupLabel(index) {
  return `Seed ${index + 1}`
}

const teamKey = (t) => (t ? t.pairId ?? t.id : null)
const sameId = (a, b) => a != null && b != null && String(a) === String(b)
const pairLabel = (t) => `${t.player1} & ${t.player2}`

const cleanScore = (value) => {
  const digits = value.replace(/\D/g, '').replace(/^0+(?=\d)/, '')
  if (digits === '') return ''
  return Number(digits) > MAX_SCORE ? String(MAX_SCORE) : digits
}

const getWinner = (match) => {
  if (!match || match.kind === 'wait') return match?.team1 ?? null
  if (!match.team1 || !match.team2) return null
  if (match.score1 === '' || match.score2 === '') return null
  const s1 = Number(match.score1)
  const s2 = Number(match.score2)
  if (s1 === s2) return null
  return s1 > s2 ? match.team1 : match.team2
}

const getLoser = (match) => {
  if (!match || match.kind === 'wait') return null
  const w = getWinner(match)
  if (!w) return null
  return sameId(teamKey(w), teamKey(match.team1)) ? match.team2 : match.team1
}

const scoreBoxStyle = {
  width: 50,
  height: 24,
  borderRadius: 4,
  background: '#f1c84b',
  textAlign: 'center',
  fontSize: 13,
  fontWeight: 600,
  color: '#333',
  border: 'none',
  outline: 'none',
}

/**
 * Builds a connected single-elim tree from a list of Round 1 items.
 * When a round has an odd number of items, the last one becomes a
 * dashed "WAITING FOR NEXT ROUND" card (same as the 10-team screenshot).
 */
function buildTree(idPrefix, startMatchNum, initialTeams = [], existingFeeds = null) {
  const rounds = []
  let nextNum = startMatchNum

  // Round 0
  const round0 = []
  if (existingFeeds && existingFeeds.length > 0) {
    for (let i = 0; i < existingFeeds.length; i += 2) {
      const f1 = existingFeeds[i]
      const f2 = existingFeeds[i + 1]
      if (f2) {
        round0.push({
          id: `${idPrefix}-r0-m${round0.length}`,
          kind: 'match',
          title: `Match ${nextNum}`,
          matchNumber: nextNum++,
          feeds: [f1, f2],
          team1: null,
          team2: null,
          score1: '',
          score2: '',
          winner: null,
        })
      } else {
        round0.push({
          id: `${idPrefix}-r0-w${round0.length}`,
          kind: 'wait',
          title: 'WAITING FOR NEXT ROUND',
          feeds: [f1],
          team1: null,
          team2: null,
          score1: '',
          score2: '',
          winner: null,
        })
      }
    }
  } else {
    for (let i = 0; i < initialTeams.length; i += 2) {
      const t1 = initialTeams[i] ?? null
      const t2 = initialTeams[i + 1] ?? null
      if (t2) {
        round0.push({
          id: `${idPrefix}-r0-m${round0.length}`,
          kind: 'match',
          title: `Match ${nextNum}`,
          matchNumber: nextNum++,
          feeds: [],
          team1: t1,
          team2: t2,
          score1: '',
          score2: '',
          winner: null,
        })
      } else {
        round0.push({
          id: `${idPrefix}-r0-w${round0.length}`,
          kind: 'wait',
          title: 'WAITING FOR NEXT ROUND',
          feeds: [],
          team1: t1,
          team2: null,
          score1: '',
          score2: '',
          winner: t1,
        })
      }
    }
  }

  rounds.push(round0)

  // Later rounds until 1 match remains
  while (rounds[rounds.length - 1].length > 1) {
    const prevIdx = rounds.length - 1
    const prev = rounds[prevIdx]
    const nextRound = []

    for (let i = 0; i < prev.length; i += 2) {
      if (i + 1 < prev.length) {
        nextRound.push({
          id: `${idPrefix}-r${prevIdx + 1}-m${nextRound.length}`,
          kind: 'match',
          title: `Match ${nextNum}`,
          matchNumber: nextNum++,
          feeds: [
            { r: prevIdx, m: i },
            { r: prevIdx, m: i + 1 },
          ],
          team1: null,
          team2: null,
          score1: '',
          score2: '',
          winner: null,
        })
      } else {
        nextRound.push({
          id: `${idPrefix}-r${prevIdx + 1}-w${nextRound.length}`,
          kind: 'wait',
          title: 'WAITING FOR NEXT ROUND',
          feeds: [{ r: prevIdx, m: i }],
          team1: null,
          team2: null,
          score1: '',
          score2: '',
          winner: null,
        })
      }
    }
    rounds.push(nextRound)
  }

  return { rounds, nextMatchNum: nextNum }
}

function getRoundLabels(totalRounds, prefix = '') {
  return Array.from({ length: totalRounds }, (_, i) =>
    prefix ? `${prefix} Round ${i + 1}` : `Round ${i + 1}`
  )
}

function propagateTree(rounds, readExternal = null) {
  for (let r = 0; r < rounds.length; r++) {
    for (let m = 0; m < rounds[r].length; m++) {
      const item = rounds[r][m]
      if (r === 0 && readExternal && item.feeds.length) {
        const t1 = readExternal(item.feeds[0])
        const t2 = item.feeds[1] ? readExternal(item.feeds[1]) : null
        if (item.kind === 'wait') {
          item.team1 = t1
          item.winner = t1
        } else {
          const changed =
            !sameId(teamKey(item.team1), teamKey(t1)) ||
            !sameId(teamKey(item.team2), teamKey(t2))
          if (changed) {
            item.score1 = ''
            item.score2 = ''
          }
          item.team1 = t1
          item.team2 = t2
          item.winner = getWinner(item)
        }
        continue
      }

      if (r > 0 && item.feeds.length) {
        const t1 = rounds[item.feeds[0].r][item.feeds[0].m].winner
        const t2 = item.feeds[1]
          ? rounds[item.feeds[1].r][item.feeds[1].m].winner
          : null

        if (item.kind === 'wait') {
          item.team1 = t1
          item.winner = t1
        } else {
          const changed =
            !sameId(teamKey(item.team1), teamKey(t1)) ||
            !sameId(teamKey(item.team2), teamKey(t2))
          if (changed) {
            item.score1 = ''
            item.score2 = ''
          }
          item.team1 = t1
          item.team2 = t2
          item.winner = getWinner(item)
        }
        continue
      }

      item.winner = getWinner(item)
    }
  }
}

function createDoubleElimState(teams = []) {
  // 1. Opening Round (same layout as the 10-team Pikol League tree)
  const openingTree = buildTree('open', 1, teams)
  const openR0 = openingTree.rounds[0]
  const winnerFeeds = openR0.map((_, idx) => ({ idx, role: 'winner' }))
  const loserFeeds = openR0
    .filter((m) => m.kind === 'match')
    .map((_, idx) => ({ idx, role: 'loser' }))

  // 2. Winners bracket (auto-fed by Round 1 winners)
  const winnersBuilt = buildTree('win', openingTree.nextMatchNum, [], winnerFeeds)

  // 3. Losers bracket (auto-fed by Round 1 losers)
  const losersBuilt = buildTree('lose', winnersBuilt.nextMatchNum, [], loserFeeds)

  const gfNum = losersBuilt.nextMatchNum

  return {
    opening: openingTree.rounds,
    winners: winnersBuilt.rounds,
    losers: losersBuilt.rounds,
    grandFinal: {
      id: 'gf',
      kind: 'match',
      title: 'Grand Final',
      matchNumber: gfNum,
      feeds: [],
      team1: null,
      team2: null,
      score1: '',
      score2: '',
      winner: null,
    },
    resetMatch: {
      id: 'gfReset',
      kind: 'match',
      title: 'Reset Match',
      matchNumber: gfNum + 1,
      feeds: [],
      team1: null,
      team2: null,
      score1: '',
      score2: '',
      winner: null,
    },
  }
}

function resolveDoubleElim(raw) {
  const next = structuredClone(raw)

  // Resolve Opening Round 1 (and its own internal tree if you score further)
  propagateTree(next.opening)

  const readOpening = (f) => {
    const src = next.opening[0][f.idx]
    return f.role === 'winner' ? getWinner(src) : getLoser(src)
  }

  // Resolve Winners Bracket & Losers Bracket
  propagateTree(next.winners, readOpening)
  propagateTree(next.losers, readOpening)

  const wbChamp = next.winners[next.winners.length - 1][0]?.winner ?? null
  const lbChamp = next.losers[next.losers.length - 1][0]?.winner ?? null

  const gfChanged =
    !sameId(teamKey(next.grandFinal.team1), teamKey(wbChamp)) ||
    !sameId(teamKey(next.grandFinal.team2), teamKey(lbChamp))
  if (gfChanged) {
    next.grandFinal.score1 = ''
    next.grandFinal.score2 = ''
  }
  next.grandFinal.team1 = wbChamp
  next.grandFinal.team2 = lbChamp
  next.grandFinal.winner = getWinner(next.grandFinal)

  const gfWinner = next.grandFinal.winner
  const resetNeeded = Boolean(
    gfWinner && lbChamp && sameId(teamKey(gfWinner), teamKey(lbChamp))
  )

  if (resetNeeded) {
    const rChanged =
      !sameId(teamKey(next.resetMatch.team1), teamKey(wbChamp)) ||
      !sameId(teamKey(next.resetMatch.team2), teamKey(lbChamp))
    if (rChanged) {
      next.resetMatch.score1 = ''
      next.resetMatch.score2 = ''
    }
    next.resetMatch.team1 = wbChamp
    next.resetMatch.team2 = lbChamp
  } else {
    next.resetMatch.team1 = null
    next.resetMatch.team2 = null
    next.resetMatch.score1 = ''
    next.resetMatch.score2 = ''
  }
  next.resetMatch.winner = getWinner(next.resetMatch)

  let champion = null
  let second = null
  if (resetNeeded && next.resetMatch.winner) {
    champion = next.resetMatch.winner
    second = getLoser(next.resetMatch)
  } else if (gfWinner && !resetNeeded) {
    champion = gfWinner
    second = getLoser(next.grandFinal)
  }

  const losersFinal = next.losers[next.losers.length - 1][0]
  const third = losersFinal ? getLoser(losersFinal) : null

  return { state: next, standings: { champion, second, third, resetNeeded } }
}

function applySavedResults(baseState, results = []) {
  let current = structuredClone(baseState)
  for (let pass = 0; pass < 8; pass++) {
    const resolved = resolveDoubleElim(current).state
    const flat = [
      ...resolved.opening.flat(),
      ...resolved.winners.flat(),
      ...resolved.losers.flat(),
      resolved.grandFinal,
      resolved.resetMatch,
    ]
    for (const m of flat) {
      if (m.kind === 'wait') continue
      const row = results.find((r) => Number(r.matchNumber) === Number(m.matchNumber))
      if (!row || !m.team1 || !m.team2) continue
      const k1 = teamKey(m.team1)
      const k2 = teamKey(m.team2)
      const forward = sameId(row.pair1Id, k1) && sameId(row.pair2Id, k2)
      const swapped = sameId(row.pair1Id, k2) && sameId(row.pair2Id, k1)
      if (!forward && !swapped) continue
      m.score1 = String(forward ? row.score1 : row.score2)
      m.score2 = String(forward ? row.score2 : row.score1)
    }
    current = resolved
  }
  return current
}

function MatchCard({ match, disabled = false, onScore }) {
  const canScore = Boolean(match.team1 && match.team2 && !disabled)
  return (
    <div
      className="rounded-md bg-white px-3 py-2.5 text-center shadow-sm"
      style={{ width: CARD_WIDTH, opacity: disabled ? 0.55 : 1 }}
    >
      <div className="my-1 flex items-center justify-center gap-1.5">
        <input
          type="text"
          inputMode="numeric"
          maxLength={2}
          disabled={!canScore}
          value={match.score1}
          placeholder="-"
          onChange={(e) => onScore('score1', cleanScore(e.target.value))}
          style={scoreBoxStyle}
        />
        <span className="text-xs text-gray-500">:</span>
        <input
          type="text"
          inputMode="numeric"
          maxLength={2}
          disabled={!canScore}
          value={match.score2}
          placeholder="-"
          onChange={(e) => onScore('score2', cleanScore(e.target.value))}
          style={scoreBoxStyle}
        />
      </div>
      <div className="mt-1 flex flex-wrap items-center justify-center gap-1 text-[13px]">
        <span className={match.team1 ? 'font-semibold text-gray-900' : 'text-gray-400'}>
          {match.team1 ? pairLabel(match.team1) : 'TBD'}
        </span>
        <span className="text-[11px] text-gray-400">vs</span>
        <span className={match.team2 ? 'font-semibold text-gray-900' : 'text-gray-400'}>
          {match.team2 ? pairLabel(match.team2) : 'TBD'}
        </span>
      </div>
    </div>
  )
}

function WaitCard({ item }) {
  return (
    <div
      className="rounded-md border border-dashed border-gray-400 bg-[#fafafa] px-2.5 py-2.5 text-center"
      style={{ width: CARD_WIDTH }}
    >
      <p className="text-[10px] font-semibold uppercase tracking-wide text-gray-500">
        WAITING FOR NEXT ROUND
      </p>
      <p className="mt-1 text-[13px] font-semibold text-gray-900">
        {item.team1 ? pairLabel(item.team1) : 'TBD'}
      </p>
    </div>
  )
}

function ConnectedTree({ title, labels, rounds, sectionKey, onScore }) {
  if (!rounds.length) return null
  const width = rounds.length * COLUMN - ROUND_GAP
  const maxItems = Math.max(...rounds.map((r) => r.length))
  const height = HEADER + maxItems * ROW_HEIGHT

  const centers = []
  for (let r = 0; r < rounds.length; r++) {
    const round = rounds[r]
    if (r === 0) {
      centers.push(round.map((_, m) => HEADER + (m + 0.5) * ROW_HEIGHT))
    } else {
      centers.push(
        round.map((item, m) => {
          const feederYs = item.feeds
            .map((f) => centers[f.r]?.[f.m])
            .filter((y) => typeof y === 'number')
          if (feederYs.length) {
            return feederYs.reduce((a, b) => a + b, 0) / feederYs.length
          }
          return HEADER + ((m + 0.5) * (maxItems * ROW_HEIGHT)) / round.length
        })
      )
    }
  }

  return (
    <div className="space-y-2">
      <h3 className="text-sm font-bold text-gray-950">{title}</h3>
      <div className="overflow-x-auto pb-2">
        <div className="relative" style={{ width, height }}>
          {labels.map((label, r) => (
            <div
              key={label}
              className="absolute text-center text-xs font-semibold text-gray-900"
              style={{ left: r * COLUMN, top: 0, width: CARD_WIDTH }}
            >
              {label}
            </div>
          ))}

          <svg width={width} height={height} className="pointer-events-none absolute inset-0">
            {rounds.map((round, r) =>
              r === 0
                ? null
                : round.map((item, m) =>
                    item.feeds.map((f, k) => {
                      const x1 = f.r * COLUMN + CARD_WIDTH
                      const y1 = centers[f.r]?.[f.m]
                      const x2 = r * COLUMN
                      const y2 = centers[r]?.[m]
                      if (typeof y1 !== 'number' || typeof y2 !== 'number') return null
                      const midX = x2 - ROUND_GAP / 2
                      return (
                        <path
                          key={`${item.id}-${k}`}
                          d={`M ${x1} ${y1} H ${midX} V ${y2} H ${x2}`}
                          fill="none"
                          stroke={LINE_COLOR}
                          strokeWidth="2"
                          strokeLinejoin="round"
                        />
                      )
                    })
                  )
            )}
          </svg>

          {rounds.map((round, r) =>
            round.map((item, m) => (
              <div
                key={item.id}
                className="absolute"
                style={{ left: r * COLUMN, top: centers[r][m], transform: 'translateY(-50%)' }}
              >
                {item.kind === 'wait' ? (
                  <WaitCard item={item} />
                ) : (
                  <MatchCard match={item} onScore={(k, v) => onScore(sectionKey, r, m, k, v)} />
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  )
}

function PlaceCard({ label, team, featured = false }) {
  return (
    <div className={`w-full text-center space-y-1 ${featured ? 'p-3 sm:p-5' : 'p-2 sm:p-4'}`}>
      <p className={`font-medium text-yellow-800 ${featured ? 'text-sm' : 'text-xs'}`}>{label}</p>
      <p
        className={`break-words font-bold capitalize text-black ${
          featured ? 'text-base sm:text-xl' : 'text-sm sm:text-base'
        }`}
      >
        {team ? pairLabel(team) : ''}
      </p>
      <p
        className={`mt-1 break-words ${
          featured ? 'text-xs sm:text-sm' : 'text-sm sm:text-base'
        } ${team ? 'text-gray-900' : 'text-gray-400'}`}
      >
        {team ? team.name : 'TBD'}
      </p>
    </div>
  )
}

function ChampionBanner({ champion, second, third }) {
  return (
    <div className="mx-auto w-full rounded-xl border border-yellow-300 bg-yellow-50 p-4 sm:p-6">
      <div className="flex items-end justify-center gap-2 sm:gap-4">
        <div className="flex min-w-0 flex-1 flex-col items-center">
          <PlaceCard label="" team={second} />
          <div className="flex h-24 w-full max-w-[200px] flex-col items-center justify-center rounded-t-lg border-2 border-gray-400 bg-gradient-to-b from-gray-200 to-gray-400 shadow-lg">
            <span className="text-3xl font-black text-gray-700">2</span>
            <span className="text-xs font-bold text-gray-700">SECOND</span>
          </div>
        </div>
        <div className="flex min-w-0 flex-1 flex-col items-center">
          <PlaceCard featured label="" team={champion} />
          <div className="flex h-36 w-full max-w-[200px] flex-col items-center justify-center rounded-t-lg border-2 border-yellow-500 bg-gradient-to-b from-yellow-300 to-yellow-500 shadow-xl">
            <span className="text-5xl font-black text-yellow-900">1</span>
            <span className="text-sm font-black text-yellow-900">CHAMPION</span>
          </div>
        </div>
        <div className="flex min-w-0 flex-1 flex-col items-center">
          <PlaceCard label="" team={third} />
          <div className="flex h-16 w-full max-w-[200px] flex-col items-center justify-center rounded-t-lg border-2 border-orange-500 bg-gradient-to-b from-orange-300 to-orange-500 shadow-lg">
            <span className="text-2xl font-black text-orange-900">3</span>
            <span className="text-xs font-bold text-orange-900">THIRD</span>
          </div>
        </div>
      </div>
    </div>
  )
}

export function Top3_View({
  tournamentId,
  tournamentName,
  teams = [],
  savedKnockout = [],
  onReset,
}) {
  const [rawState, setRawState] = useState(() =>
    applySavedResults(createDoubleElimState(teams), savedKnockout)
  )
  const [saveError, setSaveError] = useState('')

  useEffect(() => {
    setRawState(applySavedResults(createDoubleElimState(teams), savedKnockout))
  }, [tournamentId, teams, savedKnockout])

  const { state, standings } = useMemo(() => resolveDoubleElim(rawState), [rawState])

  const handleScore = async (section, r, m, key, value) => {
    setSaveError('')
    const next = structuredClone(rawState)
    const match =
      section === 'opening'
        ? next.opening[r][m]
        : section === 'winners'
          ? next.winners[r][m]
          : section === 'losers'
            ? next.losers[r][m]
            : section === 'gf'
              ? next.grandFinal
              : next.resetMatch

    if (!match || match.kind === 'wait') return
    match[key] = value
    const after = resolveDoubleElim(next)
    setRawState(after.state)

    const updated =
      section === 'opening'
        ? after.state.opening[r][m]
        : section === 'winners'
          ? after.state.winners[r][m]
          : section === 'losers'
            ? after.state.losers[r][m]
            : section === 'gf'
              ? after.state.grandFinal
              : after.state.resetMatch

    const validSave =
      updated.team1 &&
      updated.team2 &&
      updated.score1 !== '' &&
      updated.score2 !== '' &&
      Number(updated.score1) !== Number(updated.score2) &&
      (section !== 'reset' || after.standings.resetNeeded)

    if (!validSave || !tournamentId) return

    try {
      await api.post(`${API_PATH}/${tournamentId}/results`, {
        round: r + 1,
        matchNumber: updated.matchNumber,
        pair1Id: teamKey(updated.team1),
        pair2Id: teamKey(updated.team2),
        score1: Number(updated.score1),
        score2: Number(updated.score2),
      })
    } catch {
      setSaveError('Could not save the score.')
    }
  }

  const handleReset = async () => {
    setSaveError('')
    setRawState(createDoubleElimState(teams))
    if (tournamentId) {
      await api.delete(`${API_PATH}/${tournamentId}/results`).catch(() => {})
    }
    onReset?.()
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold">{tournamentName || 'Top 3 Bracketing'}</h2>
          <p className="text-xs text-gray-500">
            {teams.length} teams · Connected Double Elimination
          </p>
        </div>
        <button
          type="button"
          onClick={handleReset}
          className="inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-sm font-medium"
        >
          <RotateCcw className="h-4 w-4" />
          Reset tournament
        </button>
      </div>

      {saveError && (
        <div className="rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-700">
          {saveError}
        </div>
      )}

      <div
        className="space-y-8 rounded-xl p-5"
        style={{ background: '#68c88a', border: `2px solid ${LINE_COLOR}` }}
      >
        <ConnectedTree
          title="Initial Bracket"
          sectionKey="opening"
          labels={getRoundLabels(state.opening.length)}
          rounds={state.opening}
          onScore={handleScore}
        />

        <ConnectedTree
          title="Upper Bracket"
          sectionKey="winners"
          labels={getRoundLabels(state.winners.length, 'Winners')}
          rounds={state.winners}
          onScore={handleScore}
        />

        <ConnectedTree
          title="Loser Bracket"
          sectionKey="losers"
          labels={getRoundLabels(state.losers.length, 'Losers')}
          rounds={state.losers}
          onScore={handleScore}
        />

        <div className="flex flex-wrap items-start gap-6 pt-2">
          <MatchCard match={state.grandFinal} onScore={(k, v) => handleScore('gf', 0, 0, k, v)} />
          <MatchCard
            match={state.resetMatch}
            disabled={!standings.resetNeeded}
            onScore={(k, v) => handleScore('reset', 0, 0, k, v)}
          />
        </div>
      </div>

      <ChampionBanner
        champion={standings.champion}
        second={standings.second}
        third={standings.third}
      />
    </div>
  )
}