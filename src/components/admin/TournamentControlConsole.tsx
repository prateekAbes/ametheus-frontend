import { useCallback, useEffect, useMemo, useState } from 'react'
import { Hud, Dot, Panel } from '../ui'
import type { Game } from '../../services/games'
import type { Tournament } from '../../services/tournaments'
import { inr } from '../../lib/data'
import { useTournamentLiveSync } from '../../hooks/useTournamentLiveSync'
import {
  approveEngineMatchResult,
  createEngineTournament,
  fetchEngineAuditLogs,
  fetchTournamentLeaderboards,
  fetchTournamentStructureEngine,
  generateEngineStructure,
  listAdminEngineMatches,
  overrideEngineMatchResult,
  submitEngineMatchResult,
  transitionEngineMatchStatus,
  updateEngineAssignments,
  updateEngineBroadcast,
  updateEngineLiveTelemetry,
  updateEngineTournament,
  type EngineAuditLogEntry,
  type EngineFormatConfig,
  type EngineMatch,
  type EngineStandingRow,
  type EngineStructureResponse,
  type EngineTournamentFormat,
  type EngineTournamentStatus,
} from '../../services/tournamentEngine'

export interface PrizePayoutPrefill {
  user_id: string
  tournament_id: string
  game_id?: string
  placement: string
  team_name?: string
  amount_inr?: number
}

interface TournamentControlConsoleProps {
  tournaments: Tournament[]
  games: Game[]
  onReloadAdminData: () => void
  onIssuePrizePayout: (prefill: PrizePayoutPrefill) => void
}

type DeskSubTab = 'DESK' | 'PENDING' | 'BUILDER' | 'STRUCTURE' | 'AUDIT'

const DEFAULT_POINTS_JSON = JSON.stringify(
  { '1': 10, '2': 6, '3': 5, '4': 4, '5': 3, '6': 2, '7': 1, '8': 1 },
  null,
  2,
)

export function TournamentControlConsole({
  tournaments,
  games,
  onReloadAdminData,
  onIssuePrizePayout,
}: TournamentControlConsoleProps) {
  const [selectedTid, setSelectedTid] = useState<string>(() => tournaments[0]?.id || '')
  const [subTab, setSubTab] = useState<DeskSubTab>('DESK')
  const [structure, setStructure] = useState<EngineStructureResponse | null>(null)
  const [adminMatches, setAdminMatches] = useState<EngineMatch[]>([])
  const [standings, setStandings] = useState<EngineStandingRow[]>([])
  const [auditLogs, setAuditLogs] = useState<EngineAuditLogEntry[]>([])
  const [selectedMatchId, setSelectedMatchId] = useState<string>('')
  const [actionBusy, setActionBusy] = useState(false)
  const [bannerMsg, setBannerMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null)

  // Builder / Configurator state
  const [builderMode, setBuilderMode] = useState<'edit' | 'create'>('create')
  const [builderForm, setBuilderForm] = useState({
    name: '',
    game_id: games[0]?.id || '',
    format: 'elimination' as EngineTournamentFormat,
    registration_capacity: 16,
    team_size: 1,
    prize_pool: 5000,
    entry_fee: 0,
    status: 'registration_open' as EngineTournamentStatus,
    seeding_mode: 'seeded',
    best_of: 1 as 1 | 3,
    third_place_match: false,
    lobby_capacity: 16,
    matches_per_round: 1,
    rounds_count: 1,
    points_per_kill: 1,
    points_table_json: DEFAULT_POINTS_JSON,
    allocation_strategy: 'balanced',
    stage_cutoffs_csv: '',
    description: '',
  })

  // Structure preview state
  const [structurePreview, setStructurePreview] = useState<any | null>(null)
  const [assignmentReason, setAssignmentReason] = useState('Manual bracket slot adjustment')

  // Broadcast editor state
  const [bcastForm, setBcastForm] = useState({
    stream_url: '',
    is_live: false,
    overlay_enabled: true,
    featured_match_id: '',
  })

  // Match control state
  const [credsInput, setCredsInput] = useState({ room_id: '', room_password: '', map_name: '', instructions: '' })
  const [elimSubmit, setElimSubmit] = useState({
    winner_participant_id: '',
    score_a: 0,
    score_b: 0,
    resolution_type: 'normal',
    admin_notes: '',
  })
  const [brSubmitMap, setBrSubmitMap] = useState<Record<string, { placement: string; eliminations: number; bonus_points: number; result_status: string }>>({})
  const [overrideModalMatch, setOverrideModalMatch] = useState<EngineMatch | null>(null)
  const [overrideForm, setOverrideForm] = useState({ reason: '', winner_participant_id: '', score_a: 0, score_b: 0, force_recalculate: false, results_json: '[]' })
  const [copiedOverlay, setCopiedOverlay] = useState(false)

  useEffect(() => {
    if (!selectedTid && tournaments.length > 0) {
      setSelectedTid(tournaments[0].id)
    }
  }, [tournaments, selectedTid])

  useEffect(() => {
    if (!builderForm.game_id && games.length > 0) {
      setBuilderForm((prev) => ({ ...prev, game_id: games[0].id }))
    }
  }, [games, builderForm.game_id])

  const loadSelectedTournament = useCallback(async () => {
    if (!selectedTid) return
    try {
      const [struct, admM, lb, logs] = await Promise.all([
        fetchTournamentStructureEngine(selectedTid),
        listAdminEngineMatches(selectedTid),
        fetchTournamentLeaderboards(selectedTid, { scope: 'overall' }).catch(() => null),
        fetchEngineAuditLogs(selectedTid, 100).catch(() => []),
      ])
      setStructure(struct)
      const ms = admM?.matches || []
      setAdminMatches(ms)
      setStandings(lb?.standings || [])
      setAuditLogs(logs)

      setBcastForm({
        stream_url: struct.tournament.broadcast?.stream_url || '',
        is_live: Boolean(struct.tournament.broadcast?.is_live),
        overlay_enabled: struct.tournament.broadcast?.overlay_enabled !== false,
        featured_match_id: struct.tournament.broadcast?.featured_match_id || '',
      })

      if (ms.length > 0 && !ms.some((m) => (m.match_id || m.id) === selectedMatchId)) {
        setSelectedMatchId(ms[0].match_id || ms[0].id)
      }
    } catch (err: any) {
      setBannerMsg({ kind: 'err', text: err?.message || 'Unable to load tournament structure' })
    }
  }, [selectedTid, selectedMatchId])

  useEffect(() => {
    loadSelectedTournament()
  }, [loadSelectedTournament])

  useTournamentLiveSync(selectedTid, loadSelectedTournament, Boolean(selectedTid))

  const activeMatch = useMemo(
    () => adminMatches.find((m) => (m.match_id || m.id) === selectedMatchId) || null,
    [adminMatches, selectedMatchId],
  )

  useEffect(() => {
    if (!activeMatch) return
    setCredsInput({
      room_id: activeMatch.room_credentials?.room_id || '',
      room_password: activeMatch.room_credentials?.room_password || '',
      map_name: activeMatch.map_name || '',
      instructions: activeMatch.instructions || '',
    })
    setElimSubmit({
      winner_participant_id:
        activeMatch.pending_result?.winner_participant_id ||
        activeMatch.winner_participant_id ||
        activeMatch.participants?.[0]?.participant_id ||
        '',
      score_a: activeMatch.pending_result?.score_a ?? activeMatch.score_a ?? 0,
      score_b: activeMatch.pending_result?.score_b ?? activeMatch.score_b ?? 0,
      resolution_type: activeMatch.pending_result?.resolution_type || 'normal',
      admin_notes: activeMatch.admin_notes || '',
    })
    const brMap: Record<string, { placement: string; eliminations: number; bonus_points: number; result_status: string }> = {}
    for (const p of activeMatch.participants || []) {
      brMap[p.participant_id] = {
        placement: p.placement != null ? String(p.placement) : '',
        eliminations: p.eliminations || 0,
        bonus_points: p.bonus_points || 0,
        result_status: p.result_status || 'submitted',
      }
    }
    setBrSubmitMap(brMap)
  }, [activeMatch])

  const pendingApprovalMatches = useMemo(
    () => adminMatches.filter((m) => m.status === 'Pending Approval'),
    [adminMatches],
  )

  const handleSaveBuilder = async (e: React.FormEvent) => {
    e.preventDefault()
    setActionBusy(true)
    setBannerMsg(null)
    try {
      const selectedGame = games.find((g) => g.id === builderForm.game_id)
      const formatConfig: EngineFormatConfig =
        builderForm.format === 'elimination'
          ? {
              seeding_mode: builderForm.seeding_mode,
              best_of: builderForm.best_of,
              third_place_match: builderForm.third_place_match,
            }
          : {
              lobby_capacity: Number(builderForm.lobby_capacity),
              matches_per_round: Number(builderForm.matches_per_round),
              rounds_count: Number(builderForm.rounds_count),
              points_per_kill: Number(builderForm.points_per_kill),
              points_table: JSON.parse(builderForm.points_table_json),
              allocation_strategy: builderForm.allocation_strategy,
              stage_cutoffs: builderForm.stage_cutoffs_csv
                .split(',')
                .map((x) => parseInt(x.trim(), 10))
                .filter((n) => Number.isFinite(n) && n > 0),
            }

      if (builderMode === 'create') {
        const created = await createEngineTournament({
          name: builderForm.name,
          game: selectedGame?.name || builderForm.game_id || 'Esports',
          game_id: builderForm.game_id,
          format: builderForm.format,
          registration_capacity: Number(builderForm.registration_capacity),
          team_size: Number(builderForm.team_size),
          prize_pool: Number(builderForm.prize_pool),
          entry_fee: Number(builderForm.entry_fee),
          status: builderForm.status,
          format_config: formatConfig,
          description: builderForm.description,
        })
        setSelectedTid(created.tournament_id)
        setBannerMsg({ kind: 'ok', text: `Tournament "${created.name}" created cleanly.` })
      } else if (selectedTid) {
        const updated = await updateEngineTournament(selectedTid, {
          name: builderForm.name || structure?.tournament.name,
          game_id: builderForm.game_id,
          format: builderForm.format,
          registration_capacity: Number(builderForm.registration_capacity),
          team_size: Number(builderForm.team_size),
          prize_pool: Number(builderForm.prize_pool),
          entry_fee: Number(builderForm.entry_fee),
          status: builderForm.status,
          format_config: formatConfig,
          description: builderForm.description,
        })
        setBannerMsg({ kind: 'ok', text: `Tournament "${updated.name}" updated.` })
      }
      onReloadAdminData()
      await loadSelectedTournament()
      setSubTab('STRUCTURE')
    } catch (err: any) {
      setBannerMsg({ kind: 'err', text: err?.message || 'Validation failed while saving tournament configuration.' })
    } finally {
      setActionBusy(false)
    }
  }

  const loadExistingIntoBuilder = () => {
    if (!structure) return
    const t = structure.tournament
    const cfg = t.format_config || {}
    setBuilderMode('edit')
    setBuilderForm({
      name: t.name,
      game_id: t.game_id || games[0]?.id || '',
      format: t.format,
      registration_capacity: t.registration_capacity,
      team_size: t.team_size,
      prize_pool: Number(t.prize_pool || 0),
      entry_fee: Number(t.entry_fee || 0),
      status: t.status,
      seeding_mode: cfg.seeding_mode || 'seeded',
      best_of: (cfg.best_of === 3 ? 3 : 1),
      third_place_match: Boolean(cfg.third_place_match),
      lobby_capacity: cfg.lobby_capacity || 16,
      matches_per_round: cfg.matches_per_round || 1,
      rounds_count: cfg.rounds_count || 1,
      points_per_kill: cfg.points_per_kill ?? 1,
      points_table_json: JSON.stringify(cfg.points_table || JSON.parse(DEFAULT_POINTS_JSON), null, 2),
      allocation_strategy: cfg.allocation_strategy || 'balanced',
      stage_cutoffs_csv: (cfg.stage_cutoffs || []).join(', '),
      description: '',
    })
  }

  const handleGenerateStructure = async (preview: boolean) => {
    if (!selectedTid) return
    setActionBusy(true)
    setBannerMsg(null)
    try {
      const res = await generateEngineStructure(selectedTid, { preview })
      if (preview) {
        setStructurePreview(res)
        setBannerMsg({ kind: 'ok', text: `Generated preview: ${res.matches?.length || 0} matches across ${res.rounds?.length || 0} rounds.` })
      } else {
        setStructurePreview(null)
        setBannerMsg({ kind: 'ok', text: `Committed tournament structure (${res.matches?.length || 0} matches saved).` })
        await loadSelectedTournament()
        setSubTab('DESK')
      }
    } catch (err: any) {
      setBannerMsg({ kind: 'err', text: err?.message || 'Structure generation failed.' })
    } finally {
      setActionBusy(false)
    }
  }

  const handleSaveBroadcast = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!selectedTid) return
    setActionBusy(true)
    setBannerMsg(null)
    try {
      await updateEngineBroadcast(selectedTid, {
        stream_url: bcastForm.stream_url.trim() || null,
        is_live: bcastForm.is_live,
        overlay_enabled: bcastForm.overlay_enabled,
        featured_match_id: bcastForm.featured_match_id || null,
      })
      setBannerMsg({ kind: 'ok', text: 'Broadcast configuration saved & synchronized.' })
      await loadSelectedTournament()
    } catch (err: any) {
      setBannerMsg({ kind: 'err', text: err?.message || 'Broadcast validation failed.' })
    } finally {
      setActionBusy(false)
    }
  }

  const handleMatchTransition = async (matchId: string, nextStatus: string, featured = false) => {
    if (!selectedTid) return
    setActionBusy(true)
    setBannerMsg(null)
    try {
      await transitionEngineMatchStatus(selectedTid, matchId, {
        status: nextStatus,
        room_credentials:
          credsInput.room_id || credsInput.room_password
            ? { room_id: credsInput.room_id || undefined, room_password: credsInput.room_password || undefined }
            : undefined,
        map_name: credsInput.map_name || undefined,
        instructions: credsInput.instructions || undefined,
        featured_match: featured || undefined,
      })
      setBannerMsg({ kind: 'ok', text: `Match transitioned to ${nextStatus}.` })
      await loadSelectedTournament()
    } catch (err: any) {
      setBannerMsg({ kind: 'err', text: err?.message || 'Invalid status transition' })
    } finally {
      setActionBusy(false)
    }
  }

  const handleSaveCredentials = async () => {
    if (!selectedTid || !activeMatch) return
    setActionBusy(true)
    setBannerMsg(null)
    try {
      await transitionEngineMatchStatus(selectedTid, activeMatch.match_id || activeMatch.id, {
        status: activeMatch.status,
        room_credentials: {
          room_id: credsInput.room_id,
          room_password: credsInput.room_password,
        },
        map_name: credsInput.map_name || undefined,
        instructions: credsInput.instructions || undefined,
      })
      setBannerMsg({ kind: 'ok', text: 'Match credentials & metadata updated cleanly.' })
      await loadSelectedTournament()
    } catch (err: any) {
      setBannerMsg({ kind: 'err', text: err?.message || 'Unable to save match details' })
    } finally {
      setActionBusy(false)
    }
  }

  const handleLiveTelemetryUpdate = async (participantId?: string, patch?: { alive_count?: number; is_eliminated?: boolean; eliminations?: number }) => {
    if (!selectedTid || !activeMatch) return
    setActionBusy(true)
    try {
      await updateEngineLiveTelemetry(selectedTid, activeMatch.match_id || activeMatch.id, {
        score_a: elimSubmit.score_a,
        score_b: elimSubmit.score_b,
        participant_updates: participantId && patch ? [{ participant_id: participantId, ...patch }] : undefined,
      })
      await loadSelectedTournament()
    } catch (err: any) {
      setBannerMsg({ kind: 'err', text: err?.message || 'Failed to update live telemetry' })
    } finally {
      setActionBusy(false)
    }
  }

  const handleSubmitMatchResult = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!selectedTid || !activeMatch) return
    setActionBusy(true)
    setBannerMsg(null)
    try {
      const mid = activeMatch.match_id || activeMatch.id
      const isBr = structure?.tournament.format === 'battle_royale'
      if (isBr) {
        const results = (activeMatch.participants || []).map((p) => {
          const row = brSubmitMap[p.participant_id]
          return {
            participant_id: p.participant_id,
            placement: row?.placement ? parseInt(row.placement, 10) : null,
            eliminations: Number(row?.eliminations || 0),
            bonus_points: Number(row?.bonus_points || 0),
            result_status: row?.result_status || 'submitted',
          }
        })
        await submitEngineMatchResult(selectedTid, mid, { results })
      } else {
        await submitEngineMatchResult(selectedTid, mid, {
          winner_participant_id: elimSubmit.winner_participant_id,
          score_a: Number(elimSubmit.score_a),
          score_b: Number(elimSubmit.score_b),
          resolution_type: elimSubmit.resolution_type,
          admin_notes: elimSubmit.admin_notes || undefined,
        })
      }
      setBannerMsg({ kind: 'ok', text: 'Match result submitted to Pending Approval queue.' })
      await loadSelectedTournament()
    } catch (err: any) {
      setBannerMsg({ kind: 'err', text: err?.message || 'Failed to submit result' })
    } finally {
      setActionBusy(false)
    }
  }

  const handleApproveMatch = async (matchId: string) => {
    if (!selectedTid || actionBusy) return
    setActionBusy(true)
    setBannerMsg(null)
    try {
      const key = `approve_${matchId}_${Date.now()}`
      const res = await approveEngineMatchResult(selectedTid, matchId, key)
      setBannerMsg({
        kind: 'ok',
        text: res?.champion
          ? `Match approved & Tournament Champion crowned: ${res.champion.team_name || res.champion.username}`
          : 'Match approved and downstream progression updated.',
      })
      onReloadAdminData()
      await loadSelectedTournament()
    } catch (err: any) {
      setBannerMsg({ kind: 'err', text: err?.message || 'Approval failed' })
    } finally {
      setActionBusy(false)
    }
  }

  const handleOverrideSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!selectedTid || !overrideModalMatch) return
    setActionBusy(true)
    setBannerMsg(null)
    try {
      await overrideEngineMatchResult(selectedTid, overrideModalMatch.match_id || overrideModalMatch.id, {
        reason: overrideForm.reason,
        winner_participant_id: isBr ? undefined : (overrideForm.winner_participant_id || undefined),
        score_a: isBr ? undefined : overrideForm.score_a,
        score_b: isBr ? undefined : overrideForm.score_b,
        results: isBr ? JSON.parse(overrideForm.results_json) : undefined,
        force_recalculate: overrideForm.force_recalculate,
      })
      setOverrideModalMatch(null)
      setBannerMsg({ kind: 'ok', text: 'Override recorded with full audit trail.' })
      onReloadAdminData()
      await loadSelectedTournament()
    } catch (err: any) {
      setBannerMsg({ kind: 'err', text: err?.message || 'Override blocked or invalid' })
    } finally {
      setActionBusy(false)
    }
  }

  const handlePreStartSwapSlots = async (match: EngineMatch) => {
    if (!selectedTid || !match.participants || match.participants.length < 2) return
    setActionBusy(true)
    try {
      const p0 = match.participants[0]
      const p1 = match.participants[1]
      await updateEngineAssignments(selectedTid, match.match_id || match.id, {
        reason: assignmentReason,
        assignments: [
          { ...p0, slot: p1.slot },
          { ...p1, slot: p0.slot },
        ],
      })
      setBannerMsg({ kind: 'ok', text: `Swapped slot assignments on ${match.label}.` })
      await loadSelectedTournament()
    } catch (err: any) {
      setBannerMsg({ kind: 'err', text: err?.message || 'Slot swap failed' })
    } finally {
      setActionBusy(false)
    }
  }

  const overlayUrl =
    typeof window !== 'undefined' && selectedTid
      ? `${window.location.origin}/overlay/tournaments/${selectedTid}`
      : `/overlay/tournaments/${selectedTid}`

  const isBr = structure?.tournament.format === 'battle_royale'

  return (
    <div className="space-y-6">
      {/* Header & Tournament Selector */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-white/10 pb-4">
        <div>
          <div className="flex items-center gap-2">
            <Dot c="bg-cyan" pulse />
            <Hud className="text-cyan">UNIFIED TOURNAMENT ENGINE</Hud>
          </div>
          <h2 className="mt-1 font-display text-3xl font-black uppercase text-ink">
            Live Tournament Operations Desk
          </h2>
          <p className="font-mono text-xs text-dim">
            Manage Elimination brackets, Battle Royale lobbies, pending approvals, broadcast feeds, audit history, and winner payouts.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
          <select
            value={selectedTid}
            onChange={(e) => {
              setSelectedTid(e.target.value)
              setSelectedMatchId('')
              setStructurePreview(null)
            }}
            className="border border-white/15 bg-surface px-3 py-2 text-ink outline-none min-w-[240px]"
          >
            <option value="">— Select Tournament —</option>
            {tournaments.map((t) => (
              <option key={t.id} value={t.id}>
                {t.title} ({t.format})
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => {
              setBuilderMode('create')
              setSubTab('BUILDER')
            }}
            className="border border-cyan bg-cyan px-3.5 py-2 font-bold uppercase text-void hover:brightness-110 cursor-pointer"
          >
            + New Engine Tournament
          </button>
        </div>
      </div>

      {bannerMsg && (
        <div
          className={`flex items-center justify-between border px-4 py-3 font-mono text-xs ${
            bannerMsg.kind === 'ok'
              ? 'border-ok/40 bg-ok/10 text-ok'
              : 'border-live/50 bg-live/10 text-live'
          }`}
        >
          <span>{bannerMsg.text}</span>
          <button
            type="button"
            onClick={() => setBannerMsg(null)}
            className="uppercase text-[11px] hover:underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Control Desk Navigation */}
      <div className="flex flex-wrap gap-1 border-b border-white/10 pb-2 font-mono text-xs">
        {(
          [
            ['DESK', 'Live Match Desk'],
            ['PENDING', `Pending Approval (${pendingApprovalMatches.length})`],
            ['STRUCTURE', 'Structure & Broadcast'],
            ['BUILDER', 'Tournament Builder'],
            ['AUDIT', `Audit Logs (${auditLogs.length})`],
          ] as Array<[DeskSubTab, string]>
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            onClick={() => {
              if (k === 'BUILDER' && builderMode === 'edit') loadExistingIntoBuilder()
              setSubTab(k)
            }}
            className={`border px-3.5 py-2 uppercase transition-colors cursor-pointer ${
              subTab === k
                ? 'border-cyan bg-cyan/15 text-cyan font-bold'
                : 'border-white/10 bg-surface/50 text-dim hover:text-ink'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* SUBTAB 1: LIVE MATCH DESK & COMPLETED PAYOUT HANDOFF */}
      {subTab === 'DESK' && (
        <div className="space-y-6">
          {/* Champion / Completed Tournament Standings -> Prize Payout Handoff */}
          {structure && (structure.tournament.champion || standings.length > 0) && (
            <Panel className="p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3">
                <div>
                  <h3 className="font-display text-lg font-black uppercase text-ok">
                    Standings &amp; One-Click Prize Payout Handoff
                  </h3>
                  <p className="font-mono text-xs text-dim">
                    Launch the Prize Payout form pre-filled strictly with each winner&apos;s canonical unique User ID.
                  </p>
                </div>
                {structure.tournament.champion?.user_id && (
                  <button
                    type="button"
                    onClick={() =>
                      onIssuePrizePayout({
                        user_id: structure.tournament.champion!.user_id!,
                        tournament_id: structure.tournament.tournament_id,
                        game_id: structure.tournament.game_id,
                        placement: '1st Place Champion',
                        team_name: structure.tournament.champion!.team_name,
                        amount_inr: Number(structure.tournament.prize_pool || 0) || undefined,
                      })
                    }
                    className="border border-ok bg-ok px-4 py-2 font-mono text-xs font-bold uppercase text-void hover:brightness-110 cursor-pointer"
                  >
                    Pay Champion ({structure.tournament.champion.user_id}) →
                  </button>
                )}
              </div>

              {standings.length > 0 && (
                <div className="overflow-x-auto border border-white/10 bg-void font-mono text-xs">
                  <table className="w-full text-left">
                    <thead>
                      <tr className="border-b border-white/10 bg-surface/40 text-dim text-[11px]">
                        <th className="p-3">RANK</th>
                        <th className="p-3">WINNER / TEAM</th>
                        <th className="p-3">CANONICAL USER_ID</th>
                        <th className="p-3 text-right">POINTS</th>
                        <th className="p-3 text-right">HANDOFF</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/5">
                      {standings.slice(0, 8).map((row) => (
                        <tr key={row.user_id}>
                          <td className="p-3 font-bold text-cyan">#{row.rank}</td>
                          <td className="p-3 font-bold text-ink">{row.team_name} ({row.username})</td>
                          <td className="p-3 text-cyan select-all">{row.user_id}</td>
                          <td className="p-3 text-right text-ink">{row.total_points}</td>
                          <td className="p-3 text-right">
                            <button
                              type="button"
                              onClick={() =>
                                onIssuePrizePayout({
                                  user_id: row.user_id,
                                  tournament_id: structure.tournament.tournament_id,
                                  game_id: structure.tournament.game_id,
                                  placement: `${row.rank}${row.rank === 1 ? 'st' : row.rank === 2 ? 'nd' : row.rank === 3 ? 'rd' : 'th'}`,
                                  team_name: row.team_name,
                                })
                              }
                              className="text-ok hover:underline uppercase font-bold cursor-pointer"
                            >
                              Issue Prize Payout →
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Panel>
          )}

          {/* Match List + Active Match Inspector */}
          {adminMatches.length === 0 ? (
            <div className="border border-dashed border-white/15 bg-void p-10 text-center font-mono text-xs text-dim">
              No matches generated yet for this tournament. Use Structure &amp; Broadcast tab to generate stages and matches.
            </div>
          ) : (
            <div className="grid gap-6 lg:grid-cols-12">
              <div className="lg:col-span-4 space-y-2 max-h-[620px] overflow-y-auto pr-1">
                {adminMatches.map((m) => {
                  const mid = m.match_id || m.id
                  const selected = mid === selectedMatchId
                  return (
                    <button
                      key={mid}
                      type="button"
                      onClick={() => setSelectedMatchId(mid)}
                      className={`w-full text-left border p-3.5 font-mono text-xs transition-colors cursor-pointer ${
                        selected
                          ? 'border-cyan bg-cyan/10'
                          : 'border-white/10 bg-surface/40 hover:border-white/25'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-cyan">{m.label}</span>
                        <span
                          className={`uppercase text-[10px] ${
                            m.status === 'Live'
                              ? 'text-live font-bold'
                              : m.status === 'Approved'
                              ? 'text-ok font-bold'
                              : m.status === 'Pending Approval'
                              ? 'text-warn font-bold'
                              : 'text-dim'
                          }`}
                        >
                          {m.status}
                        </span>
                      </div>
                      <div className="mt-1 text-dim truncate">
                        {isBr
                          ? `${m.participants?.length || 0} teams in lobby`
                          : `${m.participants?.[0]?.team_name || 'TBD'} vs ${m.is_bye ? 'BYE' : m.participants?.[1]?.team_name || 'TBD'}`}
                      </div>
                    </button>
                  )
                })}
              </div>

              {activeMatch && (
                <div className="lg:col-span-8 border border-white/10 bg-surface/40 p-5 space-y-6 font-mono text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3">
                    <div>
                      <h3 className="font-display text-2xl font-black uppercase text-ink">
                        {activeMatch.label} — Control Desk
                      </h3>
                      <span className="text-dim">Status: <strong className="text-cyan">{activeMatch.status}</strong></span>
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      {activeMatch.status === 'Scheduled' && (
                        <>
                          <button type="button" disabled={actionBusy} onClick={() => handleMatchTransition(activeMatch.match_id || activeMatch.id, 'Check-in')} className="border border-cyan px-2.5 py-1 text-cyan uppercase cursor-pointer">Open Check-in</button>
                          <button type="button" disabled={actionBusy} onClick={() => handleMatchTransition(activeMatch.match_id || activeMatch.id, 'Ready')} className="border border-white/20 px-2.5 py-1 text-ink uppercase cursor-pointer">Mark Ready</button>
                        </>
                      )}
                      {activeMatch.status === 'Check-in' && (
                        <button type="button" disabled={actionBusy} onClick={() => handleMatchTransition(activeMatch.match_id || activeMatch.id, 'Ready')} className="border border-cyan px-2.5 py-1 text-cyan uppercase cursor-pointer">Mark Ready</button>
                      )}
                      {activeMatch.status === 'Ready' && (
                        <button type="button" disabled={actionBusy} onClick={() => handleMatchTransition(activeMatch.match_id || activeMatch.id, 'Live', true)} className="border border-live bg-live px-2.5 py-1 text-void font-bold uppercase cursor-pointer">Go Live</button>
                      )}
                      {activeMatch.status === 'Live' && (
                        <button type="button" disabled={actionBusy} onClick={() => handleMatchTransition(activeMatch.match_id || activeMatch.id, 'Completed')} className="border border-ok px-2.5 py-1 text-ok uppercase cursor-pointer">Mark Completed</button>
                      )}
                      {activeMatch.status === 'Pending Approval' && (
                        <button type="button" disabled={actionBusy} onClick={() => handleApproveMatch(activeMatch.match_id || activeMatch.id)} className="border border-ok bg-ok px-3 py-1 text-void font-bold uppercase cursor-pointer">Approve &amp; Advance</button>
                      )}
                      {activeMatch.status === 'Approved' && (
                        <button
                          type="button"
                          onClick={() => {
                            setOverrideModalMatch(activeMatch)
                            setOverrideForm({
                              reason: '',
                              winner_participant_id: activeMatch.winner_participant_id || '',
                              score_a: activeMatch.score_a || 0,
                              score_b: activeMatch.score_b || 0,
                              force_recalculate: false,
                              results_json: JSON.stringify(
                                (activeMatch.participants || []).map((p) => ({
                                  participant_id: p.participant_id,
                                  placement: p.placement,
                                  eliminations: p.eliminations || 0,
                                  bonus_points: p.bonus_points || 0,
                                  result_status: p.result_status || 'approved',
                                })),
                                null,
                                2,
                              ),
                            })
                          }}
                          className="border border-warn px-2.5 py-1 text-warn uppercase cursor-pointer"
                        >
                          Audited Override
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Room Credentials & Metadata */}
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label className="text-dim uppercase text-[10px]">Room ID (Hidden from Public)</label>
                      <input
                        value={credsInput.room_id}
                        onChange={(e) => setCredsInput({ ...credsInput, room_id: e.target.value })}
                        placeholder="Lobby / Custom Room ID"
                        className="mt-1 w-full border border-white/15 bg-void p-2 text-ink outline-none"
                      />
                    </div>
                    <div>
                      <label className="text-dim uppercase text-[10px]">Room Password (Hidden from Public)</label>
                      <input
                        value={credsInput.room_password}
                        onChange={(e) => setCredsInput({ ...credsInput, room_password: e.target.value })}
                        placeholder="Room Password"
                        className="mt-1 w-full border border-white/15 bg-void p-2 text-ink outline-none"
                      />
                    </div>
                    <div>
                      <label className="text-dim uppercase text-[10px]">Map Name</label>
                      <input
                        value={credsInput.map_name}
                        onChange={(e) => setCredsInput({ ...credsInput, map_name: e.target.value })}
                        placeholder="e.g. Erangel / Ascent"
                        className="mt-1 w-full border border-white/15 bg-void p-2 text-ink outline-none"
                      />
                    </div>
                    <div className="flex items-end gap-2">
                      <button
                        type="button"
                        disabled={actionBusy || activeMatch.status === 'Approved'}
                        onClick={handleSaveCredentials}
                        className="border border-white/20 bg-surface px-3 py-2 uppercase text-ink hover:border-cyan cursor-pointer disabled:opacity-50"
                      >
                        Save Room Details
                      </button>
                      {!isBr && ['Draft', 'Scheduled'].includes(activeMatch.status) && (activeMatch.participants?.length || 0) >= 2 && (
                        <button
                          type="button"
                          disabled={actionBusy}
                          onClick={() => handlePreStartSwapSlots(activeMatch)}
                          className="border border-white/20 bg-surface px-3 py-2 uppercase text-dim hover:text-ink cursor-pointer"
                        >
                          Swap A/B
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Result Submission Form */}
                  {['Live', 'Completed', 'Result Submitted', 'Disputed'].includes(activeMatch.status) && (
                    <form onSubmit={handleSubmitMatchResult} className="border-t border-white/10 pt-4 space-y-4">
                      <h4 className="font-display text-sm font-bold uppercase text-cyan">
                        Submit Result for Admin Approval
                      </h4>

                      {!isBr ? (
                        <div className="grid gap-3 sm:grid-cols-4">
                          <div className="sm:col-span-2">
                            <label className="text-dim uppercase text-[10px]">Winner</label>
                            <select
                              value={elimSubmit.winner_participant_id}
                              onChange={(e) => setElimSubmit({ ...elimSubmit, winner_participant_id: e.target.value })}
                              className="mt-1 w-full border border-white/15 bg-void p-2 text-ink outline-none"
                            >
                              {(activeMatch.participants || []).map((p) => (
                                <option key={p.participant_id} value={p.participant_id}>
                                  {p.team_name} ({p.slot})
                                </option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label className="text-dim uppercase text-[10px]">Score A</label>
                            <input
                              type="number"
                              value={elimSubmit.score_a}
                              onChange={(e) => setElimSubmit({ ...elimSubmit, score_a: Number(e.target.value) })}
                              className="mt-1 w-full border border-white/15 bg-void p-2 text-ink outline-none"
                            />
                          </div>
                          <div>
                            <label className="text-dim uppercase text-[10px]">Score B</label>
                            <input
                              type="number"
                              value={elimSubmit.score_b}
                              onChange={(e) => setElimSubmit({ ...elimSubmit, score_b: Number(e.target.value) })}
                              className="mt-1 w-full border border-white/15 bg-void p-2 text-ink outline-none"
                            />
                          </div>
                        </div>
                      ) : (
                        <div className="max-h-72 overflow-y-auto border border-white/10 bg-void">
                          <table className="w-full text-left text-xs">
                            <thead>
                              <tr className="border-b border-white/10 bg-surface/40 text-dim text-[10px]">
                                <th className="p-2">TEAM</th>
                                <th className="p-2">PLACE</th>
                                <th className="p-2">ELIMS</th>
                                <th className="p-2">BONUS</th>
                                {activeMatch.status === 'Live' && <th className="p-2 text-right">TELEMETRY</th>}
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-white/5">
                              {(activeMatch.participants || []).map((p) => {
                                const row = brSubmitMap[p.participant_id] || {
                                  placement: '',
                                  eliminations: p.eliminations || 0,
                                  bonus_points: 0,
                                  result_status: 'submitted',
                                }
                                return (
                                  <tr key={p.participant_id}>
                                    <td className="p-2 font-bold text-ink">{p.team_name}</td>
                                    <td className="p-2">
                                      <input
                                        type="number"
                                        min="1"
                                        placeholder="#"
                                        value={row.placement}
                                        onChange={(e) =>
                                          setBrSubmitMap({
                                            ...brSubmitMap,
                                            [p.participant_id]: { ...row, placement: e.target.value },
                                          })
                                        }
                                        className="w-16 border border-white/15 bg-surface px-2 py-1 text-ink outline-none"
                                      />
                                    </td>
                                    <td className="p-2">
                                      <input
                                        type="number"
                                        min="0"
                                        value={row.eliminations}
                                        onChange={(e) =>
                                          setBrSubmitMap({
                                            ...brSubmitMap,
                                            [p.participant_id]: { ...row, eliminations: Number(e.target.value) },
                                          })
                                        }
                                        className="w-16 border border-white/15 bg-surface px-2 py-1 text-ink outline-none"
                                      />
                                    </td>
                                    <td className="p-2">
                                      <input
                                        type="number"
                                        step="0.5"
                                        value={row.bonus_points}
                                        onChange={(e) =>
                                          setBrSubmitMap({
                                            ...brSubmitMap,
                                            [p.participant_id]: { ...row, bonus_points: Number(e.target.value) },
                                          })
                                        }
                                        className="w-16 border border-white/15 bg-surface px-2 py-1 text-ink outline-none"
                                      />
                                    </td>
                                    {activeMatch.status === 'Live' && (
                                      <td className="p-2 text-right">
                                        <button
                                          type="button"
                                          onClick={() =>
                                            handleLiveTelemetryUpdate(p.participant_id, {
                                              eliminations: row.eliminations,
                                              is_eliminated: !p.is_eliminated,
                                            })
                                          }
                                          className={`uppercase text-[10px] cursor-pointer ${
                                            p.is_eliminated ? 'text-live' : 'text-ok'
                                          }`}
                                        >
                                          {p.is_eliminated ? 'Revive' : 'Eliminate'}
                                        </button>
                                      </td>
                                    )}
                                  </tr>
                                )
                              })}
                            </tbody>
                          </table>
                        </div>
                      )}

                      <div className="flex justify-end gap-2">
                        {activeMatch.status === 'Live' && !isBr && (
                          <button
                            type="button"
                            disabled={actionBusy}
                            onClick={() => handleLiveTelemetryUpdate()}
                            className="border border-cyan px-3 py-1.5 uppercase text-cyan cursor-pointer"
                          >
                            Push Live Score
                          </button>
                        )}
                        <button
                          type="submit"
                          disabled={actionBusy}
                          className="border border-warn bg-warn px-4 py-1.5 font-bold uppercase text-void cursor-pointer"
                        >
                          Submit Result (Pending Approval)
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* SUBTAB 2: PENDING APPROVAL QUEUE */}
      {subTab === 'PENDING' && (
        <div className="space-y-4 font-mono text-xs">
          {pendingApprovalMatches.length === 0 ? (
            <div className="border border-dashed border-white/15 bg-void p-10 text-center text-dim">
              No matches awaiting result approval.
            </div>
          ) : (
            pendingApprovalMatches.map((m) => (
              <Panel key={m.match_id || m.id} className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="font-bold text-warn uppercase">Pending Approval — {m.label}</div>
                  <div className="text-ink">
                    {m.pending_result?.format === 'elimination'
                      ? `Winner: ${m.pending_result.winner_team_name} (${m.pending_result.score_a} - ${m.pending_result.score_b})`
                      : `${m.pending_result?.results?.length || 0} Battle Royale placement entries submitted`}
                  </div>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={() => handleMatchTransition(m.match_id || m.id, 'Disputed', false)}
                    className="border border-live/50 px-3 py-1.5 uppercase text-live cursor-pointer"
                  >
                    Mark Disputed
                  </button>
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={() => handleApproveMatch(m.match_id || m.id)}
                    className="border border-ok bg-ok px-4 py-1.5 font-bold uppercase text-void cursor-pointer"
                  >
                    Approve &amp; Advance
                  </button>
                </div>
              </Panel>
            ))
          )}
        </div>
      )}

      {/* SUBTAB 3: STRUCTURE GENERATOR & BROADCAST */}
      {subTab === 'STRUCTURE' && (
        <div className="grid gap-6 lg:grid-cols-2 font-mono text-xs">
          <Panel className="p-5 space-y-4">
            <h3 className="font-display text-xl font-black uppercase text-ink">
              Dynamic Bracket / Lobby Generator
            </h3>
            <p className="text-dim">
              Reads confirmed registered teams/solo contenders directly from MongoDB. Never generates placeholder teams.
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={actionBusy || !selectedTid}
                onClick={() => handleGenerateStructure(true)}
                className="border border-cyan px-4 py-2 uppercase text-cyan hover:bg-cyan/10 cursor-pointer disabled:opacity-50"
              >
                Preview Structure
              </button>
              <button
                type="button"
                disabled={actionBusy || !selectedTid}
                onClick={() => handleGenerateStructure(false)}
                className="border border-ok bg-ok px-4 py-2 font-bold uppercase text-void hover:brightness-110 cursor-pointer disabled:opacity-50"
              >
                Commit &amp; Publish Structure
              </button>
            </div>

            {structurePreview && (
              <div className="border border-white/10 bg-void p-4 space-y-2">
                <div className="text-cyan font-bold uppercase">
                  Preview ({structurePreview.format}) — {structurePreview.participant_count} Participants
                </div>
                <div className="text-dim">
                  Stages: {structurePreview.stages?.length || 0} · Rounds: {structurePreview.rounds?.length || 0} · Matches:{' '}
                  {structurePreview.matches?.length || 0}
                  {structurePreview.bye_count ? ` · Byes: ${structurePreview.bye_count}` : ''}
                </div>
              </div>
            )}
          </Panel>

          <Panel className="p-5 space-y-4">
            <h3 className="font-display text-xl font-black uppercase text-ink">
              Broadcast &amp; OBS Overlay Configuration
            </h3>
            <form onSubmit={handleSaveBroadcast} className="space-y-3">
              <div>
                <label className="text-dim uppercase text-[10px]">Stream URL (HTTPS YouTube or Twitch Only)</label>
                <input
                  value={bcastForm.stream_url}
                  onChange={(e) => setBcastForm({ ...bcastForm, stream_url: e.target.value })}
                  placeholder="https://www.youtube.com/watch?v=... or https://www.twitch.tv/..."
                  className="mt-1 w-full border border-white/15 bg-void p-2.5 text-ink outline-none"
                />
              </div>

              <div>
                <label className="text-dim uppercase text-[10px]">Featured Currently Challenging Match</label>
                <select
                  value={bcastForm.featured_match_id}
                  onChange={(e) => setBcastForm({ ...bcastForm, featured_match_id: e.target.value })}
                  className="mt-1 w-full border border-white/15 bg-void p-2.5 text-ink outline-none"
                >
                  <option value="">— Auto-select Active / Live Match —</option>
                  {adminMatches.map((m) => (
                    <option key={m.match_id || m.id} value={m.match_id || m.id}>
                      {m.label} ({m.status})
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-wrap gap-6 pt-1">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={bcastForm.is_live}
                    onChange={(e) => setBcastForm({ ...bcastForm, is_live: e.target.checked })}
                  />
                  <span>Stream Is Live</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={bcastForm.overlay_enabled}
                    onChange={(e) => setBcastForm({ ...bcastForm, overlay_enabled: e.target.checked })}
                  />
                  <span>Enable Transparent OBS Overlay</span>
                </label>
              </div>

              <div className="border border-white/10 bg-void p-3 flex items-center justify-between gap-2">
                <span className="truncate text-cyan">{overlayUrl}</span>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(overlayUrl)
                    setCopiedOverlay(true)
                    setTimeout(() => setCopiedOverlay(false), 2000)
                  }}
                  className="uppercase text-ink hover:text-cyan shrink-0 cursor-pointer"
                >
                  {copiedOverlay ? 'Copied!' : 'Copy OBS URL'}
                </button>
              </div>

              <button
                type="submit"
                disabled={actionBusy}
                className="border border-cyan bg-cyan px-4 py-2 font-bold uppercase text-void cursor-pointer"
              >
                Save Broadcast Config
              </button>
            </form>
          </Panel>
        </div>
      )}

      {/* SUBTAB 4: TOURNAMENT BUILDER */}
      {subTab === 'BUILDER' && (
        <Panel className="p-6 space-y-5 font-mono text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
            <h3 className="font-display text-xl font-black uppercase text-ink">
              {builderMode === 'create' ? 'Create Tournament (Unified Engine)' : 'Edit Selected Tournament Rules'}
            </h3>
            {structure && (
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setBuilderMode('create')}
                  className="border border-white/15 px-3 py-1 uppercase text-dim hover:text-ink cursor-pointer"
                >
                  Switch to New
                </button>
                <button
                  type="button"
                  onClick={loadExistingIntoBuilder}
                  className="border border-cyan px-3 py-1 uppercase text-cyan cursor-pointer"
                >
                  Load Selected ({structure.tournament.name})
                </button>
              </div>
            )}
          </div>

          <form onSubmit={handleSaveBuilder} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-3">
              <div>
                <label className="text-dim uppercase text-[10px]">Tournament Name</label>
                <input
                  required
                  value={builderForm.name}
                  onChange={(e) => setBuilderForm({ ...builderForm, name: e.target.value })}
                  placeholder="Tournament Title"
                  className="mt-1 w-full border border-white/15 bg-void p-2.5 text-ink outline-none"
                />
              </div>
              <div>
                <label className="text-dim uppercase text-[10px]">Game</label>
                <select
                  value={builderForm.game_id}
                  onChange={(e) => setBuilderForm({ ...builderForm, game_id: e.target.value })}
                  className="mt-1 w-full border border-white/15 bg-void p-2.5 text-ink outline-none"
                >
                  {games.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-dim uppercase text-[10px]">Competition Format</label>
                <select
                  value={builderForm.format}
                  onChange={(e) =>
                    setBuilderForm({ ...builderForm, format: e.target.value as EngineTournamentFormat })
                  }
                  className="mt-1 w-full border border-white/15 bg-void p-2.5 text-ink outline-none"
                >
                  <option value="elimination">Elimination (Knockout)</option>
                  <option value="battle_royale">Battle Royale (Points-Based)</option>
                </select>
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-4">
              <div>
                <label className="text-dim uppercase text-[10px]">Capacity</label>
                <input
                  type="number"
                  min="2"
                  value={builderForm.registration_capacity}
                  onChange={(e) => setBuilderForm({ ...builderForm, registration_capacity: Number(e.target.value) })}
                  className="mt-1 w-full border border-white/15 bg-void p-2.5 text-ink outline-none"
                />
              </div>
              <div>
                <label className="text-dim uppercase text-[10px]">Team Size</label>
                <input
                  type="number"
                  min="1"
                  value={builderForm.team_size}
                  onChange={(e) => setBuilderForm({ ...builderForm, team_size: Number(e.target.value) })}
                  className="mt-1 w-full border border-white/15 bg-void p-2.5 text-ink outline-none"
                />
              </div>
              <div>
                <label className="text-dim uppercase text-[10px]">Prize Pool ({inr(builderForm.prize_pool)})</label>
                <input
                  type="number"
                  min="0"
                  value={builderForm.prize_pool}
                  onChange={(e) => setBuilderForm({ ...builderForm, prize_pool: Number(e.target.value) })}
                  className="mt-1 w-full border border-white/15 bg-void p-2.5 text-ink outline-none"
                />
              </div>
              <div>
                <label className="text-dim uppercase text-[10px]">Status</label>
                <select
                  value={builderForm.status}
                  onChange={(e) => setBuilderForm({ ...builderForm, status: e.target.value as EngineTournamentStatus })}
                  className="mt-1 w-full border border-white/15 bg-void p-2.5 text-ink outline-none"
                >
                  <option value="draft">draft</option>
                  <option value="registration_open">registration_open</option>
                  <option value="registration_closed">registration_closed</option>
                  <option value="live">live</option>
                  <option value="frozen">frozen</option>
                  <option value="completed">completed</option>
                  <option value="cancelled">cancelled</option>
                </select>
              </div>
            </div>

            {builderForm.format === 'elimination' ? (
              <div className="grid gap-4 sm:grid-cols-3 border-t border-white/10 pt-4">
                <div>
                  <label className="text-dim uppercase text-[10px]">Draw / Seeding Mode</label>
                  <select
                    value={builderForm.seeding_mode}
                    onChange={(e) => setBuilderForm({ ...builderForm, seeding_mode: e.target.value })}
                    className="mt-1 w-full border border-white/15 bg-void p-2.5 text-ink outline-none"
                  >
                    <option value="seeded">Seeded</option>
                    <option value="random">Random Draw</option>
                  </select>
                </div>
                <div>
                  <label className="text-dim uppercase text-[10px]">Series Length</label>
                  <select
                    value={builderForm.best_of}
                    onChange={(e) => setBuilderForm({ ...builderForm, best_of: Number(e.target.value) as 1 | 3 })}
                    className="mt-1 w-full border border-white/15 bg-void p-2.5 text-ink outline-none"
                  >
                    <option value={1}>Best of 1</option>
                    <option value={3}>Best of 3</option>
                  </select>
                </div>
                <label className="flex items-center gap-2 pt-5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={builderForm.third_place_match}
                    onChange={(e) => setBuilderForm({ ...builderForm, third_place_match: e.target.checked })}
                  />
                  <span>Enable Third-Place Match</span>
                </label>
              </div>
            ) : (
              <div className="space-y-4 border-t border-white/10 pt-4">
                <div className="grid gap-4 sm:grid-cols-4">
                  <div>
                    <label className="text-dim uppercase text-[10px]">Lobby Capacity</label>
                    <input
                      type="number"
                      min="2"
                      value={builderForm.lobby_capacity}
                      onChange={(e) => setBuilderForm({ ...builderForm, lobby_capacity: Number(e.target.value) })}
                      className="mt-1 w-full border border-white/15 bg-void p-2.5 text-ink outline-none"
                    />
                  </div>
                  <div>
                    <label className="text-dim uppercase text-[10px]">Matches / Round</label>
                    <input
                      type="number"
                      min="1"
                      value={builderForm.matches_per_round}
                      onChange={(e) => setBuilderForm({ ...builderForm, matches_per_round: Number(e.target.value) })}
                      className="mt-1 w-full border border-white/15 bg-void p-2.5 text-ink outline-none"
                    />
                  </div>
                  <div>
                    <label className="text-dim uppercase text-[10px]">Points Per Kill</label>
                    <input
                      type="number"
                      min="0"
                      step="0.5"
                      value={builderForm.points_per_kill}
                      onChange={(e) => setBuilderForm({ ...builderForm, points_per_kill: Number(e.target.value) })}
                      className="mt-1 w-full border border-white/15 bg-void p-2.5 text-ink outline-none"
                    />
                  </div>
                  <div>
                    <label className="text-dim uppercase text-[10px]">Lobby Strategy</label>
                    <select
                      value={builderForm.allocation_strategy}
                      onChange={(e) => setBuilderForm({ ...builderForm, allocation_strategy: e.target.value })}
                      className="mt-1 w-full border border-white/15 bg-void p-2.5 text-ink outline-none"
                    >
                      <option value="balanced">Balanced</option>
                      <option value="seeded">Seeded Snake</option>
                      <option value="random">Random</option>
                    </select>
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label className="text-dim uppercase text-[10px]">Stage Cutoffs (comma-separated top-K, e.g. 16)</label>
                    <input
                      value={builderForm.stage_cutoffs_csv}
                      onChange={(e) => setBuilderForm({ ...builderForm, stage_cutoffs_csv: e.target.value })}
                      placeholder="e.g. 16 (blank for single stage)"
                      className="mt-1 w-full border border-white/15 bg-void p-2.5 text-ink outline-none"
                    />
                  </div>
                  <div>
                    <label className="text-dim uppercase text-[10px]">Placement Points Table JSON</label>
                    <textarea
                      rows={3}
                      value={builderForm.points_table_json}
                      onChange={(e) => setBuilderForm({ ...builderForm, points_table_json: e.target.value })}
                      className="mt-1 w-full border border-white/15 bg-void p-2 text-ink outline-none"
                    />
                  </div>
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={actionBusy}
              className="border border-cyan bg-cyan px-5 py-2 font-bold uppercase text-void cursor-pointer"
            >
              {builderMode === 'create' ? 'Create Tournament' : 'Save Configuration'}
            </button>
          </form>
        </Panel>
      )}

      {/* SUBTAB 5: AUDIT LOGS VIEWER */}
      {subTab === 'AUDIT' && (
        <div className="overflow-x-auto border border-white/15 bg-graphite font-mono text-xs">
          <table className="w-full text-left">
            <thead>
              <tr className="border-b border-white/10 bg-surface/50 text-dim">
                <th className="p-3.5">TIME</th>
                <th className="p-3.5">ACTION</th>
                <th className="p-3.5">ACTOR</th>
                <th className="p-3.5">MATCH</th>
                <th className="p-3.5">REASON / DIFF</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {auditLogs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="p-6 text-center text-dim">
                    No tournament engine audit entries recorded yet.
                  </td>
                </tr>
              ) : (
                auditLogs.map((log) => (
                  <tr key={log.audit_id || log.id}>
                    <td className="p-3.5 text-dim whitespace-nowrap">
                      {new Date(log.timestamp).toLocaleString('en-IN')}
                    </td>
                    <td className="p-3.5 font-bold text-cyan">{log.action}</td>
                    <td className="p-3.5 text-ink">{log.actor_admin_id}</td>
                    <td className="p-3.5 text-dim">{log.match_id || '—'}</td>
                    <td className="p-3.5 text-ink/90">{log.reason || 'Recorded'}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* Controlled Override Modal */}
      {overrideModalMatch && (
        <div className="fixed inset-0 z-[110] flex items-center justify-center bg-void/85 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md border border-warn/50 bg-graphite p-6 space-y-4 font-mono text-xs">
            <h3 className="font-display text-xl font-black uppercase text-warn">
              Audited Override — {overrideModalMatch.label}
            </h3>
            <form onSubmit={handleOverrideSubmit} className="space-y-3">
              <div>
                <label className="text-dim uppercase text-[10px]">Mandatory Audit Reason</label>
                <input
                  required
                  placeholder="Describe why approved match result is being corrected..."
                  value={overrideForm.reason}
                  onChange={(e) => setOverrideForm({ ...overrideForm, reason: e.target.value })}
                  className="mt-1 w-full border border-white/15 bg-void p-2.5 text-ink outline-none"
                />
              </div>

              {!isBr ? (
                <>
                  <div>
                    <label className="text-dim uppercase text-[10px]">Corrected Winner</label>
                    <select
                      value={overrideForm.winner_participant_id}
                      onChange={(e) => setOverrideForm({ ...overrideForm, winner_participant_id: e.target.value })}
                      className="mt-1 w-full border border-white/15 bg-void p-2 text-ink outline-none"
                    >
                      {(overrideModalMatch.participants || []).map((p) => (
                        <option key={p.participant_id} value={p.participant_id}>
                          {p.team_name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="text-dim uppercase text-[10px]">Score A</label>
                      <input
                        type="number"
                        value={overrideForm.score_a}
                        onChange={(e) => setOverrideForm({ ...overrideForm, score_a: Number(e.target.value) })}
                        className="mt-1 w-full border border-white/15 bg-void p-2 text-ink outline-none"
                      />
                    </div>
                    <div>
                      <label className="text-dim uppercase text-[10px]">Score B</label>
                      <input
                        type="number"
                        value={overrideForm.score_b}
                        onChange={(e) => setOverrideForm({ ...overrideForm, score_b: Number(e.target.value) })}
                        className="mt-1 w-full border border-white/15 bg-void p-2 text-ink outline-none"
                      />
                    </div>
                  </div>
                </>
              ) : (
                <div>
                  <label className="text-dim uppercase text-[10px]">Corrected Results JSON</label>
                  <textarea
                    rows={5}
                    value={overrideForm.results_json}
                    onChange={(e) => setOverrideForm({ ...overrideForm, results_json: e.target.value })}
                    className="mt-1 w-full border border-white/15 bg-void p-2 text-ink outline-none"
                  />
                </div>
              )}

              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={overrideForm.force_recalculate}
                  onChange={(e) => setOverrideForm({ ...overrideForm, force_recalculate: e.target.checked })}
                />
                <span>Force recalculate started downstream matches</span>
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setOverrideModalMatch(null)}
                  className="border border-white/20 px-3 py-1.5 uppercase text-dim cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={actionBusy}
                  className="border border-warn bg-warn px-4 py-1.5 font-bold uppercase text-void cursor-pointer"
                >
                  Apply Audited Override
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
