import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  awardWebsiteRatings,
  fetchTournamentRatingAwards,
  type EngineFormatConfig,
  type RatingAwardRecord,
} from '../../services/tournamentEngine'

export interface RatingCandidatePlayer {
  player_id: string
  username: string
  display_name: string
  team_name: string
  participant_key: string
  is_winner?: boolean
  is_top_fragger?: boolean
  kills?: number
}

interface PostMatchRatingAwardPanelProps {
  tournamentId: string
  format: 'battle_royale' | 'elimination'
  formatConfig?: EngineFormatConfig
  roundId?: string
  matchId?: string
  contextLabel: string
  isCompleted: boolean
  candidates: RatingCandidatePlayer[]
  onAwardSuccess: (message: string) => void
  onAwardError: (message: string) => void
}

export function PostMatchRatingAwardPanel({
  tournamentId,
  format,
  formatConfig,
  roundId,
  matchId,
  contextLabel,
  isCompleted,
  candidates,
  onAwardSuccess,
  onAwardError,
}: PostMatchRatingAwardPanelProps) {
  const winnerPreset = Number(formatConfig?.winner_rating_delta ?? 10)
  const mvpPreset = Number(formatConfig?.mvp_rating_delta ?? 5)
  const mostKillsPreset = Number(formatConfig?.most_kills_rating_delta ?? 5)

  const [existingAwards, setExistingAwards] = useState<RatingAwardRecord[]>([])
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [customDelta, setCustomDelta] = useState<number>(winnerPreset)
  const [roleTag, setRoleTag] = useState<string>('Winner')
  const [reasonNote, setReasonNote] = useState<string>('')
  const [submitting, setSubmitting] = useState(false)

  const loadExisting = useCallback(async () => {
    if (!tournamentId || (!roundId && !matchId)) return
    try {
      const res = await fetchTournamentRatingAwards(tournamentId, {
        round_id: roundId,
        match_id: matchId,
      })
      setExistingAwards(res?.awards || [])
    } catch {
      // Non-fatal: table stays blank if unreachable
    }
  }, [tournamentId, roundId, matchId])

  useEffect(() => {
    loadExisting()
  }, [loadExisting])

  useEffect(() => {
    setCustomDelta(winnerPreset)
  }, [winnerPreset])

  const awardedMap = useMemo(() => {
    const map = new Map<string, RatingAwardRecord>()
    for (const a of existingAwards) {
      map.set(a.player_id, a)
    }
    return map
  }, [existingAwards])

  const winnerIds = useMemo(
    () =>
      candidates
        .filter((c) => c.is_winner && !awardedMap.has(c.player_id))
        .map((c) => c.player_id),
    [candidates, awardedMap],
  )

  const topFraggerIds = useMemo(
    () =>
      candidates
        .filter((c) => c.is_top_fragger && !awardedMap.has(c.player_id))
        .map((c) => c.player_id),
    [candidates, awardedMap],
  )

  const selectableIds = useMemo(
    () => candidates.filter((c) => !awardedMap.has(c.player_id)).map((c) => c.player_id),
    [candidates, awardedMap],
  )

  const togglePlayer = (pid: string) => {
    if (awardedMap.has(pid)) return
    setSelectedIds((prev) =>
      prev.includes(pid) ? prev.filter((id) => id !== pid) : [...prev, pid],
    )
  }

  const applyPreset = (tag: 'Winner' | 'MVP' | 'Most Kills', delta: number) => {
    setRoleTag(tag)
    setCustomDelta(delta)
    if (tag === 'Winner' && winnerIds.length > 0) {
      setSelectedIds(winnerIds)
    } else if (tag === 'Most Kills' && topFraggerIds.length > 0) {
      setSelectedIds(topFraggerIds)
    }
  }

  const handleAssignRatings = async () => {
    if (!isCompleted) return
    const validDelta = Math.trunc(Number(customDelta))
    if (!Number.isFinite(validDelta) || validDelta <= 0) {
      onAwardError('Enter a positive integer rating delta (e.g. +10).')
      return
    }
    const cleanIds = selectedIds.filter((id) => !awardedMap.has(id))
    if (cleanIds.length === 0) {
      onAwardError('Select at least one non-awarded player to assign leaderboard ratings.')
      return
    }
    setSubmitting(true)
    try {
      const res = await awardWebsiteRatings(tournamentId, {
        round_id: roundId,
        match_id: matchId,
        awards: cleanIds.map((pid) => ({
          player_id: pid,
          delta: validDelta,
          role_tag: roleTag.trim() || 'Award',
          reason:
            reasonNote.trim() ||
            `${contextLabel} — ${roleTag.trim() || 'Award'} (+${validDelta} Rating)`,
        })),
      })
      setSelectedIds([])
      setReasonNote('')
      await loadExisting()
      onAwardSuccess(
        `Assigned +${validDelta} Website Leaderboard Rating (${roleTag}) to ${res.awards.length} player(s).`,
      )
    } catch (err: any) {
      onAwardError(err?.message || 'Failed to assign Website Leaderboard rating.')
    } finally {
      setSubmitting(false)
    }
  }

  if (!isCompleted) {
    return (
      <div className="border border-dashed border-white/10 bg-void/50 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-dim">
        <span>
          Website Leaderboard Rating Awards unlock once <strong className="text-ink">{contextLabel}</strong> status is set to <span className="text-ok">Completed</span>.
        </span>
      </div>
    )
  }

  return (
    <div className="border border-ok/30 bg-surface/35 p-4 space-y-4 font-mono text-xs">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-2.5">
        <div>
          <span className="text-[10px] uppercase tracking-widest text-ok font-bold block">
            WEBSITE LEADERBOARD RATING ASSIGNMENT
          </span>
          <h4 className="font-display text-base font-black uppercase text-ink">
            Post-Match Rating Awards — {contextLabel}
          </h4>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => applyPreset('Winner', winnerPreset)}
            className={`border px-2.5 py-1 text-[11px] uppercase cursor-pointer ${
              roleTag === 'Winner' && customDelta === winnerPreset
                ? 'border-ok bg-ok/20 text-ok font-bold'
                : 'border-white/15 bg-void text-ink hover:border-ok/60'
            }`}
          >
            Winner (+{winnerPreset})
          </button>
          <button
            type="button"
            onClick={() => applyPreset('MVP', mvpPreset)}
            className={`border px-2.5 py-1 text-[11px] uppercase cursor-pointer ${
              roleTag === 'MVP' && customDelta === mvpPreset
                ? 'border-cyan bg-cyan/20 text-cyan font-bold'
                : 'border-white/15 bg-void text-ink hover:border-cyan/60'
            }`}
          >
            MVP (+{mvpPreset})
          </button>
          {(format === 'battle_royale' || topFraggerIds.length > 0) && (
            <button
              type="button"
              onClick={() => applyPreset('Most Kills', mostKillsPreset)}
              className={`border px-2.5 py-1 text-[11px] uppercase cursor-pointer ${
                roleTag === 'Most Kills' && customDelta === mostKillsPreset
                  ? 'border-warn bg-warn/20 text-warn font-bold'
                  : 'border-white/15 bg-void text-ink hover:border-warn/60'
              }`}
            >
              Most Kills (+{mostKillsPreset})
            </button>
          )}
        </div>
      </div>

      {/* Preset / Custom Controls */}
      <div className="grid gap-3 sm:grid-cols-12 items-end">
        <div className="sm:col-span-3">
          <label className="text-dim uppercase text-[10px] block">+Rating Delta</label>
          <input
            type="number"
            min="1"
            max="5000"
            value={customDelta}
            onChange={(e) => setCustomDelta(Math.max(1, parseInt(e.target.value, 10) || 1))}
            className="mt-1 w-full border border-white/15 bg-void px-2.5 py-1.5 text-ink font-bold outline-none focus:border-cyan"
          />
        </div>
        <div className="sm:col-span-3">
          <label className="text-dim uppercase text-[10px] block">Award Role Tag</label>
          <input
            value={roleTag}
            onChange={(e) => setRoleTag(e.target.value)}
            placeholder="Winner / MVP / Most Kills"
            className="mt-1 w-full border border-white/15 bg-void px-2.5 py-1.5 text-ink outline-none focus:border-cyan"
          />
        </div>
        <div className="sm:col-span-6">
          <label className="text-dim uppercase text-[10px] block">Audit Explanation (Optional)</label>
          <input
            value={reasonNote}
            onChange={(e) => setReasonNote(e.target.value)}
            placeholder={`e.g. ${contextLabel} ${roleTag} performance bonus`}
            className="mt-1 w-full border border-white/15 bg-void px-2.5 py-1.5 text-ink outline-none focus:border-cyan"
          />
        </div>
      </div>

      {/* Candidate Players Checklist */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] uppercase text-dim">
          <span>
            Select Eligible Players ({selectedIds.length} Selected · {existingAwards.length} Already Awarded)
          </span>
          <div className="flex flex-wrap gap-3">
            {winnerIds.length > 0 && (
              <button
                type="button"
                onClick={() => setSelectedIds(winnerIds)}
                className="text-ok hover:underline cursor-pointer"
              >
                Select Winner Roster ({winnerIds.length})
              </button>
            )}
            <button
              type="button"
              onClick={() => setSelectedIds(selectableIds)}
              className="text-cyan hover:underline cursor-pointer"
            >
              Select All Eligible ({selectableIds.length})
            </button>
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              className="text-dim hover:text-ink cursor-pointer"
            >
              Clear
            </button>
          </div>
        </div>

        {candidates.length === 0 ? (
          <div className="border border-dashed border-white/10 bg-void p-4 text-center text-dim">
            No resolved player accounts found for rating assignment.
          </div>
        ) : (
          <div className="grid gap-1.5 max-h-56 overflow-y-auto border border-white/10 bg-void p-2 sm:grid-cols-2">
            {candidates.map((player) => {
              const existing = awardedMap.get(player.player_id)
              const checked = selectedIds.includes(player.player_id)
              const highlightCls = existing
                ? 'border-ok/30 bg-ok/5 opacity-80'
                : checked
                ? 'border-cyan bg-cyan/10'
                : player.is_winner || player.is_top_fragger
                ? 'border-white/20 bg-surface/50'
                : 'border-white/5 bg-surface/20 hover:border-white/15'
              return (
                <label
                  key={player.player_id}
                  className={`flex items-center justify-between gap-2 border px-2.5 py-2 ${
                    existing ? 'cursor-default' : 'cursor-pointer'
                  } ${highlightCls}`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <input
                      type="checkbox"
                      disabled={Boolean(existing)}
                      checked={Boolean(existing) || checked}
                      onChange={() => togglePlayer(player.player_id)}
                      className="accent-cyan cursor-pointer disabled:cursor-not-allowed"
                    />
                    <div className="min-w-0">
                      <div className="text-ink font-bold truncate">
                        {player.display_name}
                        {player.username && player.username !== player.display_name && (
                          <span className="ml-1 text-[10px] font-normal text-dim">
                            (@{player.username})
                          </span>
                        )}
                      </div>
                      <div className="text-[10px] text-dim truncate">
                        {player.team_name}
                        {typeof player.kills === 'number' && player.kills > 0
                          ? ` · ${player.kills} Kills`
                          : ''}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0 text-[10px] uppercase">
                    {player.is_winner && (
                      <span className="text-ok font-bold">Winner</span>
                    )}
                    {player.is_top_fragger && (
                      <span className="text-warn font-bold">Most Kills</span>
                    )}
                    {existing && (
                      <span className="text-ok font-bold">
                        ✓ Awarded (+{existing.delta})
                      </span>
                    )}
                  </div>
                </label>
              )
            })}
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
        <span className="text-[10px] text-dim">
          Writes permanently to Website Leaderboard ratings &amp; audit trail. Duplicate awards per player are blocked.
        </span>
        <button
          type="button"
          disabled={submitting || selectedIds.filter((id) => !awardedMap.has(id)).length === 0}
          onClick={handleAssignRatings}
          className="border border-ok bg-ok px-4 py-2 font-bold uppercase text-void hover:brightness-110 cursor-pointer disabled:opacity-40"
        >
          {submitting
            ? 'Assigning...'
            : `Assign Website Leaderboard Rating (+${customDelta})`}
        </button>
      </div>
    </div>
  )
}
