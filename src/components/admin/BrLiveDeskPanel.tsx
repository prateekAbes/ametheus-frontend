import { Fragment, useEffect, useMemo, useState } from 'react'
import {
  applyBrRoundBulkAction,
  updateBrLiveDeskScores,
  updateFormatRound,
  type EngineFormatConfig,
  type EngineRound,
  type RoundStandingEntry,
} from '../../services/tournamentEngine'
import { PostMatchRatingAwardPanel, type RatingCandidatePlayer } from './PostMatchRatingAwardPanel'

interface BrLiveDeskPanelProps {
  tournamentId: string
  isSolo: boolean
  formatConfig: EngineFormatConfig
  round: EngineRound
  standings: RoundStandingEntry[]
  actionBusy: boolean
  onBusyChange: (busy: boolean) => void
  onStandingsChange: (nextStandings: RoundStandingEntry[]) => void
  onReload: () => Promise<void>
  onMessage: (msg: { kind: 'ok' | 'err'; text: string }) => void
}

type StatusFilter = 'all' | 'alive' | 'eliminated'

export function BrLiveDeskPanel({
  tournamentId,
  isSolo,
  formatConfig,
  round,
  standings,
  actionBusy,
  onBusyChange,
  onStandingsChange,
  onReload,
  onMessage,
}: BrLiveDeskPanelProps) {
  const roundId = round.round_id || round.id
  const ppk = Number(formatConfig?.points_per_kill ?? 1)
  const ppz = Number(formatConfig?.points_per_zone ?? 0)
  const customRules = useMemo(
    () =>
      Array.isArray(formatConfig?.custom_scoring_rules)
        ? formatConfig.custom_scoring_rules.filter((r) => r && r.id && r.label)
        : [],
    [formatConfig],
  )
  const pointsTable = formatConfig?.points_table || formatConfig?.placement_points_table || {}

  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [searchQuery, setSearchQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')
  const [lockRowOrder, setLockRowOrder] = useState(true)
  const [lockedOrderKeys, setLockedOrderKeys] = useState<string[]>([])
  const [expandedKeys, setExpandedKeys] = useState<string[]>([])
  const [customBonusInput, setCustomBonusInput] = useState<string>('2')

  // Capture/sync stationary row ordering when round changes or new rows appear
  useEffect(() => {
    const incomingKeys = standings.map((r) => r.participant_key)
    setLockedOrderKeys((prev) => {
      if (prev.length === 0) return incomingKeys
      const kept = prev.filter((k) => incomingKeys.includes(k))
      const added = incomingKeys.filter((k) => !prev.includes(k))
      return [...kept, ...added]
    })
    setSelectedKeys((prev) => prev.filter((k) => incomingKeys.includes(k)))
  }, [roundId, standings])

  // Reset locked order strictly when switching rounds
  useEffect(() => {
    setLockedOrderKeys(standings.map((r) => r.participant_key))
    setSelectedKeys([])
    setExpandedKeys([])
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roundId])

  const orderedRows = useMemo(() => {
    if (!lockRowOrder || lockedOrderKeys.length === 0) {
      return [...standings].sort((a, b) => (a.rank || 999) - (b.rank || 999))
    }
    const map = new Map(standings.map((r) => [r.participant_key, r]))
    const result: RoundStandingEntry[] = []
    for (const k of lockedOrderKeys) {
      const item = map.get(k)
      if (item) result.push(item)
    }
    for (const r of standings) {
      if (!lockedOrderKeys.includes(r.participant_key)) {
        result.push(r)
      }
    }
    return result
  }, [standings, lockRowOrder, lockedOrderKeys])

  const aliveCount = useMemo(
    () => standings.filter((r) => r.is_alive !== false && !r.is_eliminated).length,
    [standings],
  )
  const elimCount = standings.length - aliveCount

  const visibleRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return orderedRows.filter((row) => {
      const alive = row.is_alive !== false && !row.is_eliminated
      if (statusFilter === 'alive' && !alive) return false
      if (statusFilter === 'eliminated' && alive) return false
      if (!q) return true
      const teamMatch = (row.team_name || '').toLowerCase().includes(q)
      const userMatch = (row.username || '').toLowerCase().includes(q)
      const rosterMatch = (row.roster_members || []).some(
        (m) =>
          m.username.toLowerCase().includes(q) ||
          m.display_name.toLowerCase().includes(q),
      )
      return teamMatch || userMatch || rosterMatch
    })
  }, [orderedRows, statusFilter, searchQuery])

  const detectedTopFragger = useMemo(() => {
    if (round.top_fragger && round.top_fragger.user_id) return round.top_fragger
    let best: { user_id: string; username: string; display_name: string; team_name: string; kills: number } | null = null
    for (const row of standings) {
      for (const m of row.roster_members || []) {
        const k = Number(m.kills || 0)
        if (k > 0 && (!best || k > best.kills)) {
          best = {
            user_id: m.user_id,
            username: m.username,
            display_name: m.display_name,
            team_name: row.team_name,
            kills: k,
          }
        }
      }
    }
    return best
  }, [round.top_fragger, standings])

  const ratingCandidates: RatingCandidatePlayer[] = useMemo(() => {
    const winnerRows = standings.filter((r) => r.placement === 1 || r.rank === 1)
    const winnerKeys = new Set(winnerRows.map((w) => w.participant_key))
    const seenIds = new Set<string>()
    const list: RatingCandidatePlayer[] = []

    for (const row of standings) {
      const members =
        row.roster_members && row.roster_members.length > 0
          ? row.roster_members
          : [
              {
                user_id: row.user_id,
                username: row.username || row.team_name,
                display_name: row.team_name || row.username,
                kills: row.kills || 0,
              },
            ]
      for (const m of members) {
        if (!m.user_id || seenIds.has(m.user_id)) continue
        seenIds.add(m.user_id)
        list.push({
          player_id: m.user_id,
          username: m.username,
          display_name: m.display_name || m.username,
          team_name: row.team_name,
          participant_key: row.participant_key,
          is_winner: winnerKeys.has(row.participant_key),
          is_top_fragger: detectedTopFragger?.user_id === m.user_id,
          kills: Number(m.kills || 0),
        })
      }
    }
    return list
  }, [standings, detectedTopFragger])

  const toggleSelect = (pKey: string) => {
    setSelectedKeys((prev) =>
      prev.includes(pKey) ? prev.filter((k) => k !== pKey) : [...prev, pKey],
    )
  }

  const toggleExpand = (pKey: string) => {
    setExpandedKeys((prev) =>
      prev.includes(pKey) ? prev.filter((k) => k !== pKey) : [...prev, pKey],
    )
  }

  const handleSortByPoints = () => {
    const sorted = [...standings].sort((a, b) => {
      if ((b.total_points || 0) !== (a.total_points || 0)) {
        return (b.total_points || 0) - (a.total_points || 0)
      }
      return (b.kills || 0) - (a.kills || 0)
    })
    setLockedOrderKeys(sorted.map((r) => r.participant_key))
  }

  const runBulkAction = async (
    payload: {
      action:
        | 'increment_zone'
        | 'increment_kill'
        | 'increment_custom_rule'
        | 'add_bonus'
        | 'set_eliminated'
        | 'set_alive'
        | 'set_placement'
        | 'player_kill'
      participant_keys?: string[]
      delta?: number
      player_user_id?: string
      placement?: number | null
      rule_id?: string
    },
    successLabel: string,
  ) => {
    onBusyChange(true)
    try {
      const updated = await applyBrRoundBulkAction(tournamentId, roundId, payload)
      if (Array.isArray(updated?.standings)) {
        onStandingsChange(updated.standings)
      }
      onMessage({ kind: 'ok', text: successLabel })
      await onReload()
    } catch (err: any) {
      onMessage({ kind: 'err', text: err?.message || 'Action failed' })
    } finally {
      onBusyChange(false)
    }
  }

  const handleSaveAndBroadcast = async () => {
    onBusyChange(true)
    try {
      await updateBrLiveDeskScores(
        tournamentId,
        roundId,
        standings.map((row) => ({
          participant_key: row.participant_key,
          kills: Number(row.kills || 0),
          zones_survived: Number(row.zones_survived || 0),
          custom_counts: row.custom_counts || {},
          custom_points: Number(row.custom_points || 0),
          bonus_points: Number(row.bonus_points || 0),
          placement: row.placement ?? null,
          is_alive: row.is_alive !== false && !row.is_eliminated,
          placement_points: Number(row.placement_points || 0),
          total_points: Number(row.total_points || 0),
          qualified: Boolean(row.qualified),
          roster_members: row.roster_members || [],
          auto_compute_total: row.auto_compute_total !== false,
        })),
      )
      onMessage({
        kind: 'ok',
        text: `Saved & broadcasted "${round.name}" standings via /api/v1/ws/ticker.`,
      })
      await onReload()
    } catch (err: any) {
      onMessage({ kind: 'err', text: err?.message || 'Failed to save round standings' })
    } finally {
      onBusyChange(false)
    }
  }

  const handleRoundStatusQuickChange = async (nextStatus: string) => {
    onBusyChange(true)
    try {
      await updateFormatRound(tournamentId, roundId, { status: nextStatus })
      onMessage({ kind: 'ok', text: `Round "${round.name}" status set to ${nextStatus}.` })
      await onReload()
    } catch (err: any) {
      onMessage({ kind: 'err', text: err?.message || 'Failed to update round status' })
    } finally {
      onBusyChange(false)
    }
  }

  const totalSlots = Math.max(standings.length, 1)

  return (
    <div className="space-y-4 font-mono text-xs">
      {/* Scoring Rules Summary & Round Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 border border-white/10 bg-void/60 px-4 py-3">
        <div className="flex flex-wrap items-center gap-4 text-[11px]">
          <span>
            <span className="text-dim uppercase">Scoring Rules:</span>{' '}
            <strong className="text-cyan">+{ppk}/Kill</strong> ·{' '}
            <strong className="text-ok">+{ppz}/Zone</strong> ·{' '}
            <strong className="text-ink">
              #1 = {Number(pointsTable['1'] ?? 10)} pts
            </strong>
            {customRules.map((rule) => (
              <span key={rule.id} className="ml-2 text-cyan">
                · +{rule.points} {rule.label}
              </span>
            ))}
          </span>
          {detectedTopFragger && (
            <span>
              <span className="text-dim uppercase">Top Fragger:</span>{' '}
              <strong className="text-warn">
                {detectedTopFragger.display_name} ({detectedTopFragger.kills} Kills)
              </strong>
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[10px] uppercase text-dim">Round Status:</span>
          <select
            disabled={actionBusy}
            value={round.status || 'Scheduled'}
            onChange={(e) => handleRoundStatusQuickChange(e.target.value)}
            className="border border-white/15 bg-surface px-2.5 py-1.5 text-ink outline-none"
          >
            <option value="Scheduled">Scheduled</option>
            <option value="Live">Live</option>
            <option value="Completed">Completed</option>
          </select>
          <button
            type="button"
            disabled={actionBusy || standings.length === 0}
            onClick={handleSaveAndBroadcast}
            className="border border-cyan bg-cyan px-3.5 py-1.5 font-bold uppercase text-void hover:brightness-110 cursor-pointer disabled:opacity-50"
          >
            Save &amp; Broadcast Round
          </button>
        </div>
      </div>

      {/* Filter, Selection & Stationary Order Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 border border-white/10 bg-surface/40 p-3">
        <div className="flex flex-wrap items-center gap-2">
          <input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter team or player..."
            className="border border-white/15 bg-void px-3 py-1.5 text-ink outline-none focus:border-cyan w-52"
          />
          <div className="flex border border-white/10 bg-void">
            {(
              [
                ['all', `All (${standings.length})`],
                ['alive', `Alive (${aliveCount})`],
                ['eliminated', `Eliminated (${elimCount})`],
              ] as Array<[StatusFilter, string]>
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => setStatusFilter(k)}
                className={`px-2.5 py-1.5 uppercase text-[11px] cursor-pointer ${
                  statusFilter === k
                    ? 'bg-cyan/15 text-cyan font-bold'
                    : 'text-dim hover:text-ink'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSelectedKeys(standings.map((r) => r.participant_key))}
            className="border border-white/15 px-2.5 py-1 uppercase text-[11px] text-ink hover:border-cyan cursor-pointer"
          >
            Select All ({standings.length})
          </button>
          <button
            type="button"
            onClick={() =>
              setSelectedKeys(
                standings
                  .filter((r) => r.is_alive !== false && !r.is_eliminated)
                  .map((r) => r.participant_key),
              )
            }
            className="border border-ok/40 px-2.5 py-1 uppercase text-[11px] text-ok hover:bg-ok/10 cursor-pointer"
          >
            Select Alive Only ({aliveCount})
          </button>
          <button
            type="button"
            onClick={() => setSelectedKeys([])}
            className="border border-white/10 px-2.5 py-1 uppercase text-[11px] text-dim hover:text-ink cursor-pointer"
          >
            Clear Selection
          </button>

          <span className="text-white/15">|</span>

          <label className="flex items-center gap-1.5 text-[11px] text-ink cursor-pointer select-none">
            <input
              type="checkbox"
              checked={lockRowOrder}
              onChange={(e) => setLockRowOrder(e.target.checked)}
              className="accent-cyan cursor-pointer"
            />
            Lock Row Order
          </label>
          <button
            type="button"
            onClick={handleSortByPoints}
            className="border border-cyan/50 px-2.5 py-1 uppercase text-[11px] text-cyan hover:bg-cyan/10 cursor-pointer"
          >
            Sort by Points
          </button>
        </div>
      </div>

      {/* Sticky Bulk Action Toolbar (Visible when >= 1 selected) */}
      {selectedKeys.length >= 1 && (
        <div className="sticky top-2 z-20 flex flex-wrap items-center justify-between gap-3 border border-cyan bg-graphite/95 px-4 py-3 shadow-lg backdrop-blur">
          <div className="flex items-center gap-2">
            <span className="font-bold text-cyan uppercase">
              {selectedKeys.length} Selected
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={actionBusy}
              onClick={() =>
                runBulkAction(
                  { action: 'increment_zone', participant_keys: selectedKeys, delta: 1 },
                  `Added +1 Zone Survived (+${ppz} pts) to ${selectedKeys.length} team(s).`,
                )
              }
              className="border border-ok bg-ok/15 px-3 py-1.5 font-bold uppercase text-ok hover:bg-ok/25 cursor-pointer disabled:opacity-50"
            >
              +1 Zone Survived (+{ppz} pts)
            </button>

            <button
              type="button"
              disabled={actionBusy}
              onClick={() =>
                runBulkAction(
                  { action: 'increment_kill', participant_keys: selectedKeys, delta: 1 },
                  `Added +1 Kill (+${ppk} pts) to ${selectedKeys.length} team(s).`,
                )
              }
              className="border border-cyan bg-cyan/15 px-3 py-1.5 font-bold uppercase text-cyan hover:bg-cyan/25 cursor-pointer disabled:opacity-50"
            >
              +1 Kill (+{ppk} pts)
            </button>

            {customRules.map((rule) => (
              <button
                key={rule.id}
                type="button"
                disabled={actionBusy}
                onClick={() =>
                  runBulkAction(
                    { action: 'increment_custom_rule', rule_id: rule.id, participant_keys: selectedKeys, delta: 1 },
                    `Applied +1 "${rule.label}" (+${rule.points} pts) to ${selectedKeys.length} team(s).`,
                  )
                }
                className="border border-cyan/50 bg-void px-2.5 py-1.5 font-bold uppercase text-ink hover:border-cyan hover:text-cyan cursor-pointer disabled:opacity-50"
              >
                +1 {rule.label} (+{rule.points}p)
              </button>
            ))}

            <div className="flex items-center gap-1 border-l border-white/15 pl-2">
              <span className="text-[10px] uppercase text-dim mr-1">Custom Adj:</span>
              <input
                type="number"
                step="0.5"
                value={customBonusInput}
                onChange={(e) => setCustomBonusInput(e.target.value)}
                className="w-16 border border-white/15 bg-void px-2 py-1 text-ink outline-none"
              />
              <button
                type="button"
                disabled={actionBusy}
                onClick={() => {
                  const val = Number(customBonusInput)
                  if (!Number.isFinite(val) || val === 0) return
                  runBulkAction(
                    { action: 'add_bonus', participant_keys: selectedKeys, delta: val },
                    `Applied ${val > 0 ? `+${val}` : val} adjustment to ${selectedKeys.length} team(s).`,
                  )
                }}
                className="border border-white/25 px-2.5 py-1 uppercase text-[10px] text-ink hover:border-cyan cursor-pointer disabled:opacity-50"
              >
                Apply Adj
              </button>
            </div>

            <div className="flex items-center gap-1 border-l border-white/15 pl-2">
              <button
                type="button"
                disabled={actionBusy}
                onClick={() =>
                  runBulkAction(
                    { action: 'set_eliminated', participant_keys: selectedKeys },
                    `Marked ${selectedKeys.length} team(s) Eliminated with auto-placement.`,
                  )
                }
                className="border border-live/60 bg-live/15 px-2.5 py-1.5 font-bold uppercase text-live hover:bg-live/25 cursor-pointer disabled:opacity-50"
              >
                Mark Eliminated
              </button>
              <button
                type="button"
                disabled={actionBusy}
                onClick={() =>
                  runBulkAction(
                    { action: 'set_alive', participant_keys: selectedKeys },
                    `Marked ${selectedKeys.length} team(s) Alive.`,
                  )
                }
                className="border border-white/20 px-2.5 py-1.5 uppercase text-dim hover:text-ink cursor-pointer disabled:opacity-50"
              >
                Mark Alive
              </button>
            </div>
          </div>
        </div>
      )}

      {/* High-Density Compact Score Table */}
      <div className="overflow-x-auto border border-white/10 bg-void">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-white/10 bg-surface/60 text-dim text-[10px] uppercase">
              <th className="p-2 w-8 text-center">Sel</th>
              <th className="p-2">Pos</th>
              <th className="p-2">{isSolo ? 'Player' : 'Team / Squad'}</th>
              <th className="p-2">State</th>
              <th className="p-2">Place</th>
              <th className="p-2">Kills</th>
              <th className="p-2">Zones</th>
              {customRules.length > 0 && <th className="p-2">Custom Rules</th>}
              <th className="p-2">Bonus</th>
              <th className="p-2 text-right">Total Pts</th>
              <th className="p-2 text-center">Qual</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/5">
            {visibleRows.length === 0 ? (
              <tr>
                <td colSpan={customRules.length > 0 ? 11 : 10} className="p-8 text-center text-dim">
                  No teams/players match this filter in {round.name}.
                </td>
              </tr>
            ) : (
              visibleRows.map((row) => {
                const isSelected = selectedKeys.includes(row.participant_key)
                const isExpanded = expandedKeys.includes(row.participant_key)
                const isAlive = row.is_alive !== false && !row.is_eliminated
                const members = row.roster_members || []
                return (
                  <Fragment key={row.participant_key}>
                    <tr
                      className={`transition-colors ${
                        isSelected
                          ? 'bg-cyan/10'
                          : !isAlive
                          ? 'bg-white/[0.01] opacity-80'
                          : 'hover:bg-white/[0.03]'
                      }`}
                    >
                      <td className="p-2 text-center">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleSelect(row.participant_key)}
                          className="accent-cyan cursor-pointer"
                        />
                      </td>
                      <td className="p-2 font-bold text-cyan">#{row.rank}</td>
                      <td className="p-2">
                        <button
                          type="button"
                          onClick={() => toggleExpand(row.participant_key)}
                          className="text-left group cursor-pointer"
                        >
                          <span className="font-bold text-ink group-hover:text-cyan">
                            {row.team_name}
                          </span>
                          {!isSolo && members.length > 0 && (
                            <span className="ml-1.5 text-[10px] text-dim">
                              ({members.length} players {isExpanded ? '▴' : '▾'})
                            </span>
                          )}
                          {isSolo && row.username && row.username !== row.team_name && (
                            <span className="ml-1.5 text-[10px] text-dim">
                              ({row.username})
                            </span>
                          )}
                        </button>
                      </td>
                      <td className="p-2">
                        <button
                          type="button"
                          disabled={actionBusy}
                          onClick={() =>
                            runBulkAction(
                              {
                                action: isAlive ? 'set_eliminated' : 'set_alive',
                                participant_keys: [row.participant_key],
                              },
                              isAlive
                                ? `${row.team_name} marked Eliminated (auto-placement applied).`
                                : `${row.team_name} restored to Alive.`,
                            )
                          }
                          className={`uppercase text-[11px] font-bold cursor-pointer ${
                            isAlive ? 'text-ok hover:underline' : 'text-live hover:underline'
                          }`}
                        >
                          {isAlive ? '● Alive' : '✕ Eliminated'}
                        </button>
                      </td>
                      <td className="p-2">
                        <select
                          disabled={actionBusy}
                          value={row.placement ?? ''}
                          onChange={(e) => {
                            const raw = e.target.value
                            runBulkAction(
                              {
                                action: 'set_placement',
                                participant_keys: [row.participant_key],
                                placement: raw ? parseInt(raw, 10) : null,
                              },
                              `${row.team_name} placement updated to ${raw ? `#${raw}` : 'Unassigned'}.`,
                            )
                          }}
                          className="border border-white/15 bg-surface px-1.5 py-1 text-ink outline-none"
                        >
                          <option value="">—</option>
                          {Array.from({ length: totalSlots }, (_, idx) => idx + 1).map((pos) => (
                            <option key={pos} value={pos}>
                              #{pos} ({Number(pointsTable[String(pos)] ?? 0)}p)
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="p-2">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            disabled={actionBusy || Number(row.kills || 0) <= 0}
                            onClick={() =>
                              runBulkAction(
                                {
                                  action: 'increment_kill',
                                  participant_keys: [row.participant_key],
                                  delta: -1,
                                },
                                `${row.team_name} kills -1.`,
                              )
                            }
                            className="border border-white/15 px-1.5 py-0.5 text-dim hover:text-ink cursor-pointer disabled:opacity-30"
                          >
                            -1
                          </button>
                          <span className="w-7 text-center font-bold text-ink">{row.kills}</span>
                          <button
                            type="button"
                            disabled={actionBusy}
                            onClick={() =>
                              runBulkAction(
                                {
                                  action: 'increment_kill',
                                  participant_keys: [row.participant_key],
                                  delta: 1,
                                },
                                `${row.team_name} kills +1.`,
                              )
                            }
                            className="border border-cyan/50 bg-cyan/10 px-1.5 py-0.5 font-bold text-cyan hover:bg-cyan/20 cursor-pointer disabled:opacity-40"
                          >
                            +1
                          </button>
                        </div>
                      </td>
                      <td className="p-2">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            disabled={actionBusy || Number(row.zones_survived || 0) <= 0}
                            onClick={() =>
                              runBulkAction(
                                {
                                  action: 'increment_zone',
                                  participant_keys: [row.participant_key],
                                  delta: -1,
                                },
                                `${row.team_name} zones -1.`,
                              )
                            }
                            className="border border-white/15 px-1.5 py-0.5 text-dim hover:text-ink cursor-pointer disabled:opacity-30"
                          >
                            -1
                          </button>
                          <span className="w-6 text-center font-bold text-ink">
                            {row.zones_survived ?? 0}
                          </span>
                          <button
                            type="button"
                            disabled={actionBusy}
                            onClick={() =>
                              runBulkAction(
                                {
                                  action: 'increment_zone',
                                  participant_keys: [row.participant_key],
                                  delta: 1,
                                },
                                `${row.team_name} zones +1 (+${ppz} pts).`,
                              )
                            }
                            className="border border-ok/50 bg-ok/10 px-1.5 py-0.5 font-bold text-ok hover:bg-ok/20 cursor-pointer disabled:opacity-40"
                          >
                            +1
                          </button>
                        </div>
                      </td>
                      {customRules.length > 0 && (
                        <td className="p-2">
                          <div className="flex flex-wrap items-center gap-1">
                            {customRules.map((rule) => {
                              const cnt = Number(row.custom_counts?.[rule.id] ?? 0)
                              return (
                                <span key={rule.id} className="inline-flex items-center gap-1 border border-white/10 bg-surface px-1.5 py-0.5 text-[10px]">
                                  <span className="text-dim truncate max-w-[72px]" title={rule.label}>
                                    {rule.label}:
                                  </span>
                                  <strong className="text-cyan">{cnt}</strong>
                                  <button
                                    type="button"
                                    disabled={actionBusy || cnt <= 0}
                                    onClick={() =>
                                      runBulkAction(
                                        {
                                          action: 'increment_custom_rule',
                                          rule_id: rule.id,
                                          participant_keys: [row.participant_key],
                                          delta: -1,
                                        },
                                        `${row.team_name} ${rule.label} -1.`,
                                      )
                                    }
                                    className="text-dim hover:text-ink cursor-pointer disabled:opacity-30 px-0.5"
                                  >
                                    -
                                  </button>
                                  <button
                                    type="button"
                                    disabled={actionBusy}
                                    onClick={() =>
                                      runBulkAction(
                                        {
                                          action: 'increment_custom_rule',
                                          rule_id: rule.id,
                                          participant_keys: [row.participant_key],
                                          delta: 1,
                                        },
                                        `${row.team_name} +1 ${rule.label} (+${rule.points} pts).`,
                                      )
                                    }
                                    className="text-cyan hover:underline font-bold cursor-pointer disabled:opacity-40 px-0.5"
                                  >
                                    +1
                                  </button>
                                </span>
                              )
                            })}
                          </div>
                        </td>
                      )}
                      <td className="p-2 font-bold text-ink">
                        {(row.bonus_points ?? 0) > 0
                          ? `+${row.bonus_points}`
                          : row.bonus_points ?? 0}
                      </td>
                      <td className="p-2 text-right font-display text-base font-black text-ok">
                        {row.total_points}
                      </td>
                      <td className="p-2 text-center">
                        <input
                          type="checkbox"
                          checked={Boolean(row.qualified)}
                          onChange={(e) =>
                            onStandingsChange(
                              standings.map((s) =>
                                s.participant_key === row.participant_key
                                  ? { ...s, qualified: e.target.checked }
                                  : s,
                              ),
                            )
                          }
                          className="accent-ok cursor-pointer"
                        />
                      </td>
                    </tr>

                    {/* Expandable Squad Roster Player Kill Roll-Up */}
                    {isExpanded && (
                      <tr className="bg-surface/30">
                        <td colSpan={customRules.length > 0 ? 11 : 10} className="px-6 py-3">
                          <div className="space-y-2">
                            <div className="flex items-center justify-between text-[10px] uppercase text-dim">
                              <span>
                                Squad Player Kills Breakdown — {row.team_name} (Player kills roll up into team Total Kills)
                              </span>
                              <span>Team Placement Pts: {row.placement_points} · Zone Pts: {row.zone_points ?? 0}</span>
                            </div>
                            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                              {members.map((m) => {
                                const isFragger = detectedTopFragger?.user_id === m.user_id
                                return (
                                  <div
                                    key={m.user_id}
                                    className="flex items-center justify-between gap-2 border border-white/10 bg-void px-3 py-2"
                                  >
                                    <div className="min-w-0">
                                      <div className="text-ink font-bold truncate">
                                        {m.display_name || m.username}
                                      </div>
                                      <div className="text-[10px] text-dim truncate">
                                        @{m.username}
                                        {isFragger && (
                                          <span className="ml-1.5 text-warn font-bold">
                                            Most Kills
                                          </span>
                                        )}
                                      </div>
                                    </div>
                                    <div className="flex items-center gap-1 shrink-0">
                                      <button
                                        type="button"
                                        disabled={actionBusy || Number(m.kills || 0) <= 0}
                                        onClick={() =>
                                          runBulkAction(
                                            {
                                              action: 'player_kill',
                                              participant_keys: [row.participant_key],
                                              player_user_id: m.user_id,
                                              delta: -1,
                                            },
                                            `${m.display_name || m.username} kills -1.`,
                                          )
                                        }
                                        className="border border-white/15 px-1.5 py-0.5 text-dim hover:text-ink cursor-pointer disabled:opacity-30"
                                      >
                                        -1
                                      </button>
                                      <span className="w-5 text-center font-bold text-ink">
                                        {m.kills ?? 0}
                                      </span>
                                      <button
                                        type="button"
                                        disabled={actionBusy}
                                        onClick={() =>
                                          runBulkAction(
                                            {
                                              action: 'player_kill',
                                              participant_keys: [row.participant_key],
                                              player_user_id: m.user_id,
                                              delta: 1,
                                            },
                                            `${m.display_name || m.username} +1 Kill rolled into ${row.team_name}.`,
                                          )
                                        }
                                        className="border border-cyan/50 bg-cyan/10 px-1.5 py-0.5 font-bold text-cyan hover:bg-cyan/20 cursor-pointer disabled:opacity-40"
                                      >
                                        +1
                                      </button>
                                    </div>
                                  </div>
                                )
                              })}
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                )
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Post-Match Website Leaderboard Rating Assignment Panel */}
      <PostMatchRatingAwardPanel
        tournamentId={tournamentId}
        format="battle_royale"
        formatConfig={formatConfig}
        roundId={roundId}
        contextLabel={round.name}
        isCompleted={(round.status || '').toLowerCase() === 'completed'}
        candidates={ratingCandidates}
        onAwardSuccess={(text) => {
          onMessage({ kind: 'ok', text })
          onReload()
        }}
        onAwardError={(text) => onMessage({ kind: 'err', text })}
      />
    </div>
  )
}
