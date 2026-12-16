import { useEffect, useMemo, useState } from 'react'
import {
  finalizeTournamentAwards,
  type EngineRound,
  type EngineTournamentSummary,
  type ParentParticipantItem,
  type TournamentAwardRecord,
} from '../../services/tournamentEngine'

export interface PrizePayoutPrefillPayload {
  user_id: string
  tournament_id: string
  game_id?: string
  placement: string
  team_name?: string
  amount_inr?: number
}

interface TournamentFinalizationPanelProps {
  tournament: EngineTournamentSummary
  participants: ParentParticipantItem[]
  rounds: EngineRound[]
  onTriggerPrizePayout?: (prefill: PrizePayoutPrefillPayload) => void
  onFinalized: () => Promise<void>
  onMessage: (msg: { kind: 'ok' | 'err'; text: string }) => void
}

const STANDARD_TOURNAMENT_TITLES = [
  'MVP of the Tournament',
  'Most Kills',
  'Most Survived Player',
  'Most Damage',
] as const

export function TournamentFinalizationPanel({
  tournament,
  participants,
  rounds,
  onTriggerPrizePayout,
  onFinalized,
  onMessage,
}: TournamentFinalizationPanelProps) {
  const tid = tournament.tournament_id || tournament.id
  const isSolo = Boolean(tournament.is_solo)

  // Candidate players flattened from participants and latest round rosters
  const playerOptions = useMemo(() => {
    const map = new Map<
      string,
      { player_id: string; username: string; display_name: string; team_name: string }
    >()
    const addEntry = (uid?: string, uname?: string, dname?: string, tname?: string) => {
      const cleanId = String(uid || '').trim()
      if (!cleanId || map.has(cleanId)) return
      map.set(cleanId, {
        player_id: cleanId,
        username: String(uname || dname || cleanId),
        display_name: String(dname || uname || cleanId),
        team_name: String(tname || dname || uname || cleanId),
      })
    }
    for (const p of participants) {
      if (Array.isArray(p.roster_members) && p.roster_members.length > 0) {
        for (const m of p.roster_members) {
          addEntry(m.user_id, m.username, m.display_name, p.team_name)
        }
      }
      addEntry(p.user_id, p.username, p.team_name, p.team_name)
    }
    for (const r of rounds) {
      for (const s of r.standings || []) {
        if (Array.isArray(s.roster_members) && s.roster_members.length > 0) {
          for (const m of s.roster_members) {
            addEntry(m.user_id, m.username, m.display_name, s.team_name)
          }
        }
        addEntry(s.user_id, s.username, s.team_name, s.team_name)
      }
    }
    return Array.from(map.values())
  }, [participants, rounds])

  const participantOptions = useMemo(() => {
    const map = new Map<string, ParentParticipantItem>()
    for (const p of participants) {
      map.set(p.participant_key, p)
    }
    for (const r of rounds) {
      for (const s of r.standings || []) {
        if (!map.has(s.participant_key)) {
          map.set(s.participant_key, {
            participant_key: s.participant_key,
            user_id: s.user_id,
            team_id: s.team_id,
            team_name: s.team_name,
            username: s.username,
            roster_user_ids: s.roster_user_ids || [s.user_id],
            roster_members: s.roster_members || [],
          })
        }
      }
    }
    return Array.from(map.values())
  }, [participants, rounds])

  const [selectedWinnerKey, setSelectedWinnerKey] = useState<string>('')
  const [selectedPlacement, setSelectedPlacement] = useState<string>('1st')
  const [winnerRows, setWinnerRows] = useState<
    Array<{
      placement: string
      participant_key: string
      user_id: string
      team_id?: string | null
      team_name: string
      username: string
    }>
  >([])

  const [selectedAwardPlayerId, setSelectedAwardPlayerId] = useState<string>('')
  const [awardTitleChoice, setAwardTitleChoice] = useState<string>(STANDARD_TOURNAMENT_TITLES[0])
  const [customAwardTitle, setCustomAwardTitle] = useState<string>('')
  const [awardRatingDelta, setAwardRatingDelta] = useState<number>(25)
  const [awardReason, setAwardReason] = useState<string>('')
  const [payoutAmountByKey, setPayoutAmountByKey] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    const existing = Array.isArray(tournament.final_winners) ? tournament.final_winners : []
    if (existing.length > 0) {
      setWinnerRows(
        existing.map((w, idx) => ({
          placement: String(w.placement || `#${idx + 1}`),
          participant_key: String(w.participant_key || `user:${w.user_id || idx}`),
          user_id: String(w.user_id || ''),
          team_id: w.team_id || null,
          team_name: String(w.team_name || w.username || 'Winner'),
          username: String(w.username || w.team_name || ''),
        })),
      )
    } else if (tournament.champion?.user_id) {
      setWinnerRows([
        {
          placement: '1st',
          participant_key: tournament.champion.participant_id || `user:${tournament.champion.user_id}`,
          user_id: String(tournament.champion.user_id),
          team_id: tournament.champion.team_id || null,
          team_name: String(tournament.champion.team_name || tournament.champion.username || 'Champion'),
          username: String(tournament.champion.username || tournament.champion.team_name || ''),
        },
      ])
    } else {
      setWinnerRows([])
    }
  }, [tournament])

  useEffect(() => {
    if (!selectedWinnerKey && participantOptions.length > 0) {
      setSelectedWinnerKey(participantOptions[0].participant_key)
    }
  }, [participantOptions, selectedWinnerKey])

  useEffect(() => {
    if (!selectedAwardPlayerId && playerOptions.length > 0) {
      setSelectedAwardPlayerId(playerOptions[0].player_id)
    }
  }, [playerOptions, selectedAwardPlayerId])

  const finalizedAwards: TournamentAwardRecord[] = useMemo(
    () => (Array.isArray(tournament.tournament_awards) ? tournament.tournament_awards : []),
    [tournament.tournament_awards],
  )

  const handleAddWinner = () => {
    const chosen = participantOptions.find((p) => p.participant_key === selectedWinnerKey)
    if (!chosen) return
    const place = selectedPlacement.trim() || `#${winnerRows.length + 1}`
    setWinnerRows((prev) => [
      ...prev.filter((w) => w.placement !== place && w.participant_key !== chosen.participant_key),
      {
        placement: place,
        participant_key: chosen.participant_key,
        user_id: chosen.user_id,
        team_id: chosen.team_id,
        team_name: chosen.team_name,
        username: chosen.username,
      },
    ])
    if (place === '1st') setSelectedPlacement('2nd')
    else if (place === '2nd') setSelectedPlacement('3rd')
  }

  const handleSaveWinners = async () => {
    if (winnerRows.length === 0) {
      onMessage({ kind: 'err', text: 'Select at least one Final Winner placement first.' })
      return
    }
    setBusy(true)
    try {
      await finalizeTournamentAwards(tid, { final_winners: winnerRows, awards: [] })
      onMessage({
        kind: 'ok',
        text: `Saved ${winnerRows.length} final tournament winner placement(s).`,
      })
      await onFinalized()
    } catch (err: any) {
      onMessage({ kind: 'err', text: err?.message || 'Failed to save tournament winners' })
    } finally {
      setBusy(false)
    }
  }

  const handleGrantFinalAward = async () => {
    const title =
      awardTitleChoice === '__custom__' ? customAwardTitle.trim() : awardTitleChoice.trim()
    if (!selectedAwardPlayerId) {
      onMessage({ kind: 'err', text: 'Select a player to receive this tournament award.' })
      return
    }
    if (!title) {
      onMessage({ kind: 'err', text: 'Enter a tournament award title.' })
      return
    }
    const delta = Math.max(0, Math.trunc(Number(awardRatingDelta) || 0))
    setBusy(true)
    try {
      await finalizeTournamentAwards(tid, {
        awards: [
          {
            player_id: selectedAwardPlayerId,
            title,
            rating_delta: delta,
            reason: awardReason.trim() || `${tournament.title || tournament.name} — ${title}`,
          },
        ],
      })
      setCustomAwardTitle('')
      setAwardReason('')
      onMessage({
        kind: 'ok',
        text: `Assigned tournament award "${title}"${delta > 0 ? ` (+${delta} Website Leaderboard Rating)` : ''}.`,
      })
      await onFinalized()
    } catch (err: any) {
      onMessage({ kind: 'err', text: err?.message || 'Failed to grant tournament award' })
    } finally {
      setBusy(false)
    }
  }

  const payoutCandidates = useMemo(() => {
    if (winnerRows.length > 0) return winnerRows
    return participantOptions.slice(0, 8).map((p, idx) => ({
      placement: idx === 0 ? '1st' : idx === 1 ? '2nd' : idx === 2 ? '3rd' : `${idx + 1}th`,
      participant_key: p.participant_key,
      user_id: p.user_id,
      team_id: p.team_id,
      team_name: p.team_name,
      username: p.username,
    }))
  }, [winnerRows, participantOptions])

  return (
    <div className="border border-ok/40 bg-surface/40 p-5 space-y-6 font-mono text-xs">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3">
        <div>
          <span className="text-[10px] uppercase tracking-widest text-ok font-bold block">
            COMPLETED TOURNAMENT FINALIZATION
          </span>
          <h3 className="font-display text-xl font-black uppercase text-ink">
            Final Winners, Tournament-Wide Titles &amp; Prize Payout
          </h3>
        </div>
        <span className="text-[11px] uppercase text-ok font-bold">
          ● Status: Completed
        </span>
      </div>

      {/* 1. Final Tournament Winner(s) Selection */}
      <div className="border border-white/10 bg-void/70 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[10px] uppercase tracking-widest text-cyan font-bold">
            1. Final Tournament Winner(s)
          </span>
          <button
            type="button"
            disabled={busy || winnerRows.length === 0}
            onClick={handleSaveWinners}
            className="border border-cyan bg-cyan px-3.5 py-1.5 font-bold uppercase text-void hover:brightness-110 cursor-pointer disabled:opacity-40"
          >
            Save Final Winners
          </button>
        </div>

        <div className="grid gap-2 sm:grid-cols-12 items-end">
          <div className="sm:col-span-3">
            <label className="text-dim uppercase text-[10px] block">Placement</label>
            <input
              value={selectedPlacement}
              onChange={(e) => setSelectedPlacement(e.target.value)}
              placeholder="1st / 2nd / 3rd"
              className="mt-1 w-full border border-white/15 bg-surface px-2.5 py-1.5 text-ink outline-none focus:border-cyan"
            />
          </div>
          <div className="sm:col-span-7">
            <label className="text-dim uppercase text-[10px] block">
              {isSolo ? 'Winner Player' : 'Winner Team / Roster'}
            </label>
            <select
              value={selectedWinnerKey}
              onChange={(e) => setSelectedWinnerKey(e.target.value)}
              className="mt-1 w-full border border-white/15 bg-surface px-2.5 py-1.5 text-ink outline-none focus:border-cyan"
            >
              <option value="">Select entrant...</option>
              {participantOptions.map((p) => (
                <option key={p.participant_key} value={p.participant_key}>
                  {p.team_name} {p.username && p.username !== p.team_name ? `(@${p.username})` : ''} · UID: {p.user_id}
                </option>
              ))}
            </select>
          </div>
          <div className="sm:col-span-2">
            <button
              type="button"
              disabled={busy || !selectedWinnerKey}
              onClick={handleAddWinner}
              className="w-full border border-white/25 bg-surface px-3 py-1.5 uppercase font-bold text-ink hover:border-cyan hover:text-cyan cursor-pointer disabled:opacity-40"
            >
              + Add
            </button>
          </div>
        </div>

        {winnerRows.length > 0 && (
          <div className="divide-y divide-white/5 border border-white/10 bg-surface/40">
            {winnerRows.map((w, idx) => (
              <div
                key={`${w.placement}-${w.participant_key}-${idx}`}
                className="flex flex-wrap items-center justify-between gap-2 px-3 py-2"
              >
                <div className="flex items-center gap-3">
                  <span className="font-bold text-cyan uppercase">{w.placement}</span>
                  <span className="text-ink font-bold">{w.team_name}</span>
                  <span className="text-dim text-[11px]">user_id: {w.user_id}</span>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setWinnerRows((prev) => prev.filter((item) => item.participant_key !== w.participant_key))
                  }
                  className="text-live hover:underline text-[10px] uppercase cursor-pointer"
                >
                  Remove
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 2. Tournament-Wide Awards & Manual Rating Boost */}
      <div className="border border-white/10 bg-void/70 p-4 space-y-3">
        <span className="text-[10px] uppercase tracking-widest text-warn font-bold block">
          2. Tournament-Wide Honors &amp; Website Leaderboard Rating Boost
        </span>
        <div className="grid gap-3 sm:grid-cols-12 items-end">
          <div className="sm:col-span-4">
            <label className="text-dim uppercase text-[10px] block">Award Title</label>
            <select
              value={awardTitleChoice}
              onChange={(e) => setAwardTitleChoice(e.target.value)}
              className="mt-1 w-full border border-white/15 bg-surface px-2.5 py-1.5 text-ink outline-none focus:border-cyan"
            >
              {STANDARD_TOURNAMENT_TITLES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
              <option value="__custom__">Custom Title...</option>
            </select>
          </div>

          {awardTitleChoice === '__custom__' && (
            <div className="sm:col-span-4">
              <label className="text-dim uppercase text-[10px] block">Custom Title</label>
              <input
                value={customAwardTitle}
                onChange={(e) => setCustomAwardTitle(e.target.value)}
                placeholder="e.g. Clutch IGL / Crowd Favorite"
                className="mt-1 w-full border border-white/15 bg-surface px-2.5 py-1.5 text-ink outline-none focus:border-cyan"
              />
            </div>
          )}

          <div className={awardTitleChoice === '__custom__' ? 'sm:col-span-4' : 'sm:col-span-4'}>
            <label className="text-dim uppercase text-[10px] block">Player</label>
            <select
              value={selectedAwardPlayerId}
              onChange={(e) => setSelectedAwardPlayerId(e.target.value)}
              className="mt-1 w-full border border-white/15 bg-surface px-2.5 py-1.5 text-ink outline-none focus:border-cyan"
            >
              <option value="">Select player...</option>
              {playerOptions.map((pl) => (
                <option key={pl.player_id} value={pl.player_id}>
                  {pl.display_name} (@{pl.username}) — {pl.team_name}
                </option>
              ))}
            </select>
          </div>

          <div className={awardTitleChoice === '__custom__' ? 'sm:col-span-3' : 'sm:col-span-2'}>
            <label className="text-dim uppercase text-[10px] block">+Rating Points</label>
            <input
              type="number"
              min="0"
              max="5000"
              value={awardRatingDelta}
              onChange={(e) => setAwardRatingDelta(Math.max(0, parseInt(e.target.value, 10) || 0))}
              className="mt-1 w-full border border-white/15 bg-surface px-2.5 py-1.5 text-ink font-bold outline-none focus:border-cyan"
            />
          </div>

          <div className={awardTitleChoice === '__custom__' ? 'sm:col-span-6' : 'sm:col-span-8'}>
            <label className="text-dim uppercase text-[10px] block">Reason / Citation (Optional)</label>
            <input
              value={awardReason}
              onChange={(e) => setAwardReason(e.target.value)}
              placeholder="e.g. Top tournament fragger & grand final clutch"
              className="mt-1 w-full border border-white/15 bg-surface px-2.5 py-1.5 text-ink outline-none focus:border-cyan"
            />
          </div>

          <div className="sm:col-span-2">
            <button
              type="button"
              disabled={busy || !selectedAwardPlayerId}
              onClick={handleGrantFinalAward}
              className="w-full border border-ok bg-ok px-3 py-1.5 font-bold uppercase text-void hover:brightness-110 cursor-pointer disabled:opacity-40"
            >
              Assign Award
            </button>
          </div>
        </div>

        {finalizedAwards.length > 0 && (
          <div className="grid gap-2 pt-2 sm:grid-cols-2">
            {finalizedAwards.map((aw) => (
              <div
                key={aw.award_id}
                className="border border-ok/30 bg-surface/50 px-3 py-2 flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="text-warn font-bold uppercase truncate">{aw.title}</div>
                  <div className="text-ink truncate">
                    {aw.display_name || aw.username} (@{aw.username})
                  </div>
                </div>
                {aw.rating_delta > 0 && (
                  <span className="text-ok font-bold shrink-0">+{aw.rating_delta} Rating</span>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 3. Final Prize Payout Dispatch (Strictly Completed Only, Unique user_id) */}
      {onTriggerPrizePayout && (
        <div className="border border-white/10 bg-void/70 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[10px] uppercase tracking-widest text-ok font-bold">
              3. Issue Prize Payout (Unique user_id Verified)
            </span>
            {tournament.prize_pool !== undefined && Number(tournament.prize_pool) > 0 && (
              <span className="text-[11px] text-dim">
                Total Prize Pool: <strong className="text-ink">₹{tournament.prize_pool}</strong>
              </span>
            )}
          </div>

          {payoutCandidates.length === 0 ? (
            <div className="text-dim">No finalized winners or eligible participants available for payout.</div>
          ) : (
            <div className="space-y-2">
              {payoutCandidates.map((entry) => {
                const defaultAmt =
                  entry.placement === '1st' && tournament.prize_pool
                    ? String(tournament.prize_pool)
                    : ''
                const enteredAmt = payoutAmountByKey[entry.participant_key] ?? defaultAmt
                return (
                  <div
                    key={`${entry.placement}-${entry.participant_key}`}
                    className="flex flex-wrap items-center justify-between gap-3 border border-white/10 bg-surface/40 px-3 py-2"
                  >
                    <div className="min-w-0">
                      <span className="text-cyan font-bold mr-2">{entry.placement}</span>
                      <span className="text-ink font-bold">{entry.team_name}</span>
                      <span className="ml-2 text-dim text-[11px]">
                        user_id: {entry.user_id}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        min="1"
                        placeholder="₹ Amount"
                        value={enteredAmt}
                        onChange={(e) =>
                          setPayoutAmountByKey((prev) => ({
                            ...prev,
                            [entry.participant_key]: e.target.value,
                          }))
                        }
                        className="w-28 border border-white/15 bg-void px-2 py-1 text-ink outline-none focus:border-ok"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          onTriggerPrizePayout({
                            user_id: entry.user_id,
                            tournament_id: tid,
                            game_id: tournament.game_id,
                            placement: entry.placement,
                            team_name: entry.team_name,
                            amount_inr: Number(enteredAmt) > 0 ? Number(enteredAmt) : undefined,
                          })
                        }
                        className="border border-ok/50 bg-ok/15 px-3 py-1.5 font-bold uppercase text-ok hover:bg-ok hover:text-void transition-all cursor-pointer"
                      >
                        Issue Prize Payout →
                      </button>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
