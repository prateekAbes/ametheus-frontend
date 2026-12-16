import { useCallback, useEffect, useMemo, useState } from 'react'
import { Hud, Dot, Panel } from '../ui'
import type { Game } from '../../services/games'
import type { Tournament } from '../../services/tournaments'
import { useTournamentLiveSync } from '../../hooks/useTournamentLiveSync'
import {
  advanceRoundCompetitors,
  approveEngineMatchResult,
  createEliminationMatch,
  createEngineTournament,
  createFormatRound,
  deleteEliminationMatch,
  deleteFormatRound,
  fetchAdminLiveTournaments,
  fetchEligibleLiveParentTournaments,
  fetchEngineAuditLogs,
  fetchInheritedParticipants,
  fetchTournamentLeaderboards,
  fetchTournamentStructureEngine,
  generateEngineStructure,
  listAdminEngineMatches,
  overrideEngineMatchResult,
  submitEngineMatchResult,
  transitionEngineMatchStatus,
  updateEliminationMatch,
  updateEngineAssignments,
  updateEngineBroadcast,
  updateEngineLiveTelemetry,
  updateEngineTournament,
  updateFormatRound,
  type EligibleParentTournament,
  type EngineAuditLogEntry,
  type EngineFormatConfig,
  type EngineMatch,
  type EngineRound,
  type EngineStandingRow,
  type EngineStructureResponse,
  type EngineTournamentFormat,
  type EngineTournamentSummary,
  type ParentParticipantItem,
  type RoundStandingEntry,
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
  games: _games,
  onReloadAdminData,
  onIssuePrizePayout,
}: TournamentControlConsoleProps) {
  const [liveTournaments, setLiveTournaments] = useState<EngineTournamentSummary[]>([])
  const [eligibleParents, setEligibleParents] = useState<EligibleParentTournament[]>([])
  const [loadingEligible, setLoadingEligible] = useState(false)
  const [selectedParentTid, setSelectedParentTid] = useState<string>('')
  const [selectedTid, setSelectedTid] = useState<string>(
    () => tournaments.find((t) => Boolean(t.live_tournament_scheduled))?.id || '',
  )
  const [subTab, setSubTab] = useState<DeskSubTab>('DESK')
  const [structure, setStructure] = useState<EngineStructureResponse | null>(null)
  const [adminMatches, setAdminMatches] = useState<EngineMatch[]>([])
  const [standings, setStandings] = useState<EngineStandingRow[]>([])
  const [auditLogs, setAuditLogs] = useState<EngineAuditLogEntry[]>([])
  const [selectedMatchId, setSelectedMatchId] = useState<string>('')
  const [actionBusy, setActionBusy] = useState(false)
  const [bannerMsg, setBannerMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null)

  // Builder / Configurator state (Two-Phase Extension: inherits parent metadata automatically)
  const [builderMode, setBuilderMode] = useState<'edit' | 'create'>('create')
  const [builderForm, setBuilderForm] = useState({
    format: 'battle_royale' as EngineTournamentFormat,
    lobby_capacity: 25,
    matches_per_round: 1,
    rounds_count: 1,
    points_per_kill: 1,
    points_table_json: DEFAULT_POINTS_JSON,
    allocation_strategy: 'balanced',
    stage_cutoffs_csv: '',
  })

  // Format-driven Rounds & Elimination Matches state
  const [inheritedParticipants, setInheritedParticipants] = useState<ParentParticipantItem[]>([])
  const [selectedRoundId, setSelectedRoundId] = useState<string>('')
  const [newRoundName, setNewRoundName] = useState('')
  const [newRoundCapacity, setNewRoundCapacity] = useState<string>('')
  const [newRoundNotes, setNewRoundNotes] = useState('')
  const [roundDraft, setRoundDraft] = useState<{
    name: string
    status: string
    lobby_capacity: number
    notes: string
    participant_keys: string[]
    standings: RoundStandingEntry[]
  } | null>(null)
  const [advanceTopN, setAdvanceTopN] = useState<string>('')
  const [newElimMatch, setNewElimMatch] = useState({
    competitor_a_id: '',
    competitor_b_id: '',
    is_bye: false,
    label: '',
    status: 'Scheduled',
  })
  const [elimMatchEdits, setElimMatchEdits] = useState<
    Record<
      string,
      {
        status: string
        score_a: number
        score_b: number
        winner_id: string
        competitor_a_id: string
        competitor_b_id: string
        is_bye: boolean
        label: string
        room_id: string
        room_password: string
        stream_url: string
      }
    >
  >({})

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

  const loadLiveLists = useCallback(async () => {
    setLoadingEligible(true)
    try {
      const [liveList, eligList] = await Promise.all([
        fetchAdminLiveTournaments().catch(() => [] as EngineTournamentSummary[]),
        fetchEligibleLiveParentTournaments().catch(() => [] as EligibleParentTournament[]),
      ])
      setLiveTournaments(liveList)
      setEligibleParents(eligList)
      setSelectedTid((prev) =>
        prev && liveList.some((t) => t.tournament_id === prev)
          ? prev
          : liveList[0]?.tournament_id || '',
      )
      setSelectedParentTid((prev) =>
        prev && eligList.some((p) => p.tournament_id === prev)
          ? prev
          : eligList[0]?.tournament_id || '',
      )
    } finally {
      setLoadingEligible(false)
    }
  }, [])

  useEffect(() => {
    loadLiveLists()
  }, [loadLiveLists, tournaments])

  const selectedParent = useMemo(
    () => eligibleParents.find((p) => p.tournament_id === selectedParentTid) || null,
    [eligibleParents, selectedParentTid],
  )

  const loadSelectedTournament = useCallback(async () => {
    if (!selectedTid) {
      setStructure(null)
      setAdminMatches([])
      setStandings([])
      setAuditLogs([])
      return
    }
    try {
      const [struct, admM, lb, logs, inheritedRes] = await Promise.all([
        fetchTournamentStructureEngine(selectedTid),
        listAdminEngineMatches(selectedTid),
        fetchTournamentLeaderboards(selectedTid, { scope: 'overall' }).catch(() => null),
        fetchEngineAuditLogs(selectedTid, 100).catch(() => []),
        fetchInheritedParticipants(selectedTid).catch(() => null),
      ])
      setStructure(struct)
      const ms = admM?.matches || []
      setAdminMatches(ms)
      setStandings(lb?.standings || [])
      setAuditLogs(logs)
      setInheritedParticipants(inheritedRes?.participants || struct.tournament.participants || [])

      const roundsList = struct.rounds || []
      setSelectedRoundId((prev) =>
        prev && roundsList.some((r) => (r.round_id || r.id) === prev)
          ? prev
          : roundsList[0]?.round_id || roundsList[0]?.id || '',
      )

      const nextEdits: Record<string, any> = {}
      for (const m of ms) {
        const mid = m.match_id || m.id
        const pA = m.participants?.find((p) => p.slot === 'slot_a') || m.participants?.[0]
        const pB = m.participants?.find((p) => p.slot === 'slot_b') || m.participants?.[1]
        const keyA = pA?.participant_key || (pA?.team_id ? `team:${pA.team_id}` : pA?.user_id ? `user:${pA.user_id}` : '')
        const keyB = pB?.participant_key || (pB?.team_id ? `team:${pB.team_id}` : pB?.user_id ? `user:${pB.user_id}` : '')
        let wKey = ''
        if (m.winner_participant_id) {
          if (pA && pA.participant_id === m.winner_participant_id) wKey = keyA
          else if (pB && pB.participant_id === m.winner_participant_id) wKey = keyB
        }
        nextEdits[mid] = {
          status: m.status || 'Scheduled',
          score_a: Number(m.score_a ?? 0),
          score_b: Number(m.score_b ?? 0),
          winner_id: wKey,
          competitor_a_id: keyA,
          competitor_b_id: keyB,
          is_bye: Boolean(m.is_bye),
          label: m.label || '',
          room_id: m.room_credentials?.room_id || '',
          room_password: m.room_credentials?.room_password || '',
          stream_url: (m as any).stream_url || '',
        }
      }
      setElimMatchEdits(nextEdits)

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

  useEffect(() => {
    if (selectedParent?.default_lobby_capacity && builderMode === 'create') {
      setBuilderForm((prev) => ({
        ...prev,
        lobby_capacity: selectedParent.default_lobby_capacity || prev.lobby_capacity,
      }))
    }
  }, [selectedParent, builderMode])

  const activeRound: EngineRound | null = useMemo(() => {
    const rounds = structure?.rounds || []
    return rounds.find((r) => (r.round_id || r.id) === selectedRoundId) || rounds[0] || null
  }, [structure, selectedRoundId])

  useEffect(() => {
    if (!activeRound) {
      setRoundDraft(null)
      return
    }
    const defaultCap =
      activeRound.lobby_capacity ||
      structure?.tournament.default_lobby_capacity ||
      structure?.tournament.format_config?.lobby_capacity ||
      (structure?.tournament.is_solo ? 100 : 25)
    const stRows: RoundStandingEntry[] = (activeRound.standings || []).map((row, idx) => ({
      participant_key: row.participant_key,
      user_id: row.user_id,
      team_id: row.team_id,
      team_name: row.team_name,
      username: row.username,
      roster_user_ids: row.roster_user_ids || [],
      kills: Number(row.kills || 0),
      placement_points: Number(row.placement_points || 0),
      total_points: Number(row.total_points || 0),
      rank: Number(row.rank || idx + 1),
      qualified: Boolean(row.qualified),
      auto_compute_total: true,
    }))
    const pKeys = (activeRound.participants || []).map((p) => p.participant_key)
    setRoundDraft({
      name: activeRound.name || `Round ${activeRound.round_number}`,
      status: activeRound.status || 'Scheduled',
      lobby_capacity: defaultCap,
      notes: activeRound.notes || '',
      participant_keys: pKeys.length > 0 ? pKeys : stRows.map((s) => s.participant_key),
      standings: stRows,
    })
  }, [activeRound, structure])

  const handleSaveBuilder = async (e: React.FormEvent) => {
    e.preventDefault()
    setActionBusy(true)
    setBannerMsg(null)
    try {
      const formatConfig: EngineFormatConfig =
        builderForm.format === 'elimination'
          ? {
              third_place_match: false,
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
        if (!selectedParent) {
          setBannerMsg({
            kind: 'err',
            text: 'Select a Registration Closed parent tournament before scheduling a Live Tournament.',
          })
          return
        }
        const created = await createEngineTournament({
          tournament_id: selectedParent.tournament_id,
          parent_tournament_id: selectedParent.tournament_id,
          format: builderForm.format,
          format_config: formatConfig,
        })
        setSelectedTid(created.tournament_id)
        setBannerMsg({
          kind: 'ok',
          text: `Live tournament "${created.name}" scheduled cleanly from parent tournament.`,
        })
      } else if (selectedTid) {
        const updated = await updateEngineTournament(selectedTid, {
          format: builderForm.format,
          format_config: formatConfig,
        })
        setBannerMsg({ kind: 'ok', text: `Live tournament "${updated.name}" configuration saved.` })
      }
      await loadLiveLists()
      onReloadAdminData()
      await loadSelectedTournament()
      setSubTab('STRUCTURE')
    } catch (err: any) {
      setBannerMsg({ kind: 'err', text: err?.message || 'Validation failed while saving live tournament configuration.' })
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
      format: t.format,
      lobby_capacity: cfg.lobby_capacity || t.default_lobby_capacity || (t.is_solo ? 100 : 25),
      matches_per_round: cfg.matches_per_round || 1,
      rounds_count: cfg.rounds_count || 1,
      points_per_kill: cfg.points_per_kill ?? 1,
      points_table_json: JSON.stringify(cfg.points_table || JSON.parse(DEFAULT_POINTS_JSON), null, 2),
      allocation_strategy: cfg.allocation_strategy || 'balanced',
      stage_cutoffs_csv: (cfg.stage_cutoffs || []).join(', '),
    })
  }

  const handleCreateRound = async (assignAllParent: boolean) => {
    if (!selectedTid) return
    setActionBusy(true)
    setBannerMsg(null)
    try {
      const parsedCap = newRoundCapacity.trim() ? parseInt(newRoundCapacity.trim(), 10) : undefined
      const created = await createFormatRound(selectedTid, {
        name: newRoundName.trim() || undefined,
        lobby_capacity: parsedCap && parsedCap > 1 ? parsedCap : undefined,
        notes: newRoundNotes.trim() || undefined,
        status: 'Scheduled',
        assign_all_parent: assignAllParent,
      })
      setNewRoundName('')
      setNewRoundCapacity('')
      setNewRoundNotes('')
      setSelectedRoundId(created.round_id || created.id)
      setBannerMsg({ kind: 'ok', text: `Created ${created.name}.` })
      await loadSelectedTournament()
    } catch (err: any) {
      setBannerMsg({ kind: 'err', text: err?.message || 'Failed to create round' })
    } finally {
      setActionBusy(false)
    }
  }

  const handleToggleRoundParticipant = (pKey: string) => {
    if (!roundDraft) return
    const exists = roundDraft.participant_keys.includes(pKey)
    const nextKeys = exists
      ? roundDraft.participant_keys.filter((k) => k !== pKey)
      : [...roundDraft.participant_keys, pKey]
    const existingByKey = new Map(roundDraft.standings.map((s) => [s.participant_key, s]))
    const nextStandings: RoundStandingEntry[] = nextKeys.map((k, idx) => {
      const old = existingByKey.get(k)
      if (old) return old
      const found = inheritedParticipants.find((p) => p.participant_key === k)
      return {
        participant_key: k,
        user_id: found?.user_id || k,
        team_id: found?.team_id || null,
        team_name: found?.team_name || k,
        username: found?.username || k,
        roster_user_ids: found?.roster_user_ids || [],
        kills: 0,
        placement_points: 0,
        total_points: 0,
        rank: idx + 1,
        qualified: false,
        auto_compute_total: true,
      }
    })
    setRoundDraft({
      ...roundDraft,
      participant_keys: nextKeys,
      standings: nextStandings,
    })
  }

  const handleSaveRound = async () => {
    if (!selectedTid || !activeRound || !roundDraft) return
    setActionBusy(true)
    setBannerMsg(null)
    try {
      const rid = activeRound.round_id || activeRound.id
      await updateFormatRound(selectedTid, rid, {
        name: roundDraft.name.trim() || activeRound.name,
        status: roundDraft.status,
        lobby_capacity: structure?.tournament.format === 'battle_royale' ? Number(roundDraft.lobby_capacity) : undefined,
        notes: roundDraft.notes,
        participant_keys:
          structure?.tournament.format === 'battle_royale' ? roundDraft.participant_keys : undefined,
        standings:
          structure?.tournament.format === 'battle_royale'
            ? roundDraft.standings.map((row) => ({
                participant_key: row.participant_key,
                kills: Number(row.kills || 0),
                placement_points: Number(row.placement_points || 0),
                total_points: Number(row.total_points || 0),
                qualified: Boolean(row.qualified),
                auto_compute_total: row.auto_compute_total !== false,
              }))
            : undefined,
      })
      setBannerMsg({ kind: 'ok', text: `Saved "${roundDraft.name}" & broadcasted live standings.` })
      await loadSelectedTournament()
    } catch (err: any) {
      setBannerMsg({ kind: 'err', text: err?.message || 'Failed to update round' })
    } finally {
      setActionBusy(false)
    }
  }

  const handleDeleteRound = async (roundId: string) => {
    if (!selectedTid) return
    setActionBusy(true)
    setBannerMsg(null)
    try {
      await deleteFormatRound(selectedTid, roundId)
      if (selectedRoundId === roundId) setSelectedRoundId('')
      setBannerMsg({ kind: 'ok', text: 'Round removed cleanly.' })
      await loadSelectedTournament()
    } catch (err: any) {
      setBannerMsg({ kind: 'err', text: err?.message || 'Unable to delete round' })
    } finally {
      setActionBusy(false)
    }
  }

  const handleAdvanceRound = async () => {
    if (!selectedTid || !activeRound) return
    setActionBusy(true)
    setBannerMsg(null)
    try {
      const rid = activeRound.round_id || activeRound.id
      const parsedN = advanceTopN.trim() ? parseInt(advanceTopN.trim(), 10) : undefined
      const res = await advanceRoundCompetitors(selectedTid, rid, {
        top_n: parsedN && parsedN > 0 ? parsedN : undefined,
        qualified_only: !(parsedN && parsedN > 0),
      })
      const nextRound = res?.target_round
      if (nextRound?.round_id) {
        setSelectedRoundId(nextRound.round_id)
      }
      setBannerMsg({
        kind: 'ok',
        text: `Advanced ${res?.advanced_count || 0} competitors to ${nextRound?.name || 'Next Round'}.`,
      })
      await loadSelectedTournament()
    } catch (err: any) {
      setBannerMsg({ kind: 'err', text: err?.message || 'Advancement failed' })
    } finally {
      setActionBusy(false)
    }
  }

  const handleCreateElimMatch = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!selectedTid || !activeRound) return
    setActionBusy(true)
    setBannerMsg(null)
    try {
      const rid = activeRound.round_id || activeRound.id
      await createEliminationMatch(selectedTid, rid, {
        competitor_a_id: newElimMatch.competitor_a_id || undefined,
        competitor_b_id: newElimMatch.is_bye ? undefined : newElimMatch.competitor_b_id || undefined,
        is_bye: newElimMatch.is_bye,
        label: newElimMatch.label.trim() || undefined,
        status: newElimMatch.status || 'Scheduled',
      })
      setNewElimMatch({ competitor_a_id: '', competitor_b_id: '', is_bye: false, label: '', status: 'Scheduled' })
      setBannerMsg({ kind: 'ok', text: 'Head-to-head match added.' })
      await loadSelectedTournament()
    } catch (err: any) {
      setBannerMsg({ kind: 'err', text: err?.message || 'Failed to add match' })
    } finally {
      setActionBusy(false)
    }
  }

  const handleAutoPairElimMatches = async () => {
    if (!selectedTid || !activeRound) return
    setActionBusy(true)
    setBannerMsg(null)
    try {
      const rid = activeRound.round_id || activeRound.id
      const res = await createEliminationMatch(selectedTid, rid, { auto_pair: true })
      setBannerMsg({ kind: 'ok', text: `Auto-paired ${res?.matches?.length || 0} head-to-head matches.` })
      await loadSelectedTournament()
    } catch (err: any) {
      setBannerMsg({ kind: 'err', text: err?.message || 'Auto-pairing failed' })
    } finally {
      setActionBusy(false)
    }
  }

  const handleSaveElimMatch = async (matchId: string) => {
    if (!selectedTid) return
    const draft = elimMatchEdits[matchId]
    if (!draft) return
    setActionBusy(true)
    setBannerMsg(null)
    try {
      await updateEliminationMatch(selectedTid, matchId, {
        status: draft.status,
        score_a: Number(draft.score_a),
        score_b: Number(draft.score_b),
        winner_id: draft.winner_id || '',
        competitor_a_id: draft.competitor_a_id || undefined,
        competitor_b_id: draft.is_bye ? undefined : draft.competitor_b_id || undefined,
        clear_competitor_a: !draft.competitor_a_id,
        clear_competitor_b: draft.is_bye || !draft.competitor_b_id,
        is_bye: draft.is_bye,
        label: draft.label.trim() || undefined,
        room_id: draft.room_id,
        room_password: draft.room_password,
        stream_url: draft.stream_url.trim() || undefined,
      })
      setBannerMsg({ kind: 'ok', text: 'Match score, winner & status saved.' })
      await loadSelectedTournament()
    } catch (err: any) {
      setBannerMsg({ kind: 'err', text: err?.message || 'Unable to update match' })
    } finally {
      setActionBusy(false)
    }
  }

  const handleDeleteElimMatch = async (matchId: string) => {
    if (!selectedTid) return
    setActionBusy(true)
    setBannerMsg(null)
    try {
      await deleteEliminationMatch(selectedTid, matchId)
      setBannerMsg({ kind: 'ok', text: 'Match removed.' })
      await loadSelectedTournament()
    } catch (err: any) {
      setBannerMsg({ kind: 'err', text: err?.message || 'Unable to delete match' })
    } finally {
      setActionBusy(false)
    }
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
            <option value="">
              {liveTournaments.length > 0 ? '— Select Live Tournament —' : '— No Scheduled Live Tournaments —'}
            </option>
            {liveTournaments.map((t) => (
              <option key={t.tournament_id} value={t.tournament_id}>
                {t.name} ({t.format === 'battle_royale' ? 'Battle Royale' : 'Elimination'})
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => {
              setBuilderMode('create')
              loadLiveLists()
              setSubTab('BUILDER')
            }}
            className="border border-cyan bg-cyan px-3.5 py-2 font-bold uppercase text-void hover:brightness-110 cursor-pointer"
          >
            + New Live Tournament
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
            ['DESK', isBr ? 'Rounds & Standings' : 'Rounds & Matches'],
            ['PENDING', `Pending Approval (${pendingApprovalMatches.length})`],
            ['STRUCTURE', isBr ? 'Broadcast & Setup' : 'Bracket & Broadcast'],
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

          {/* Format-Driven Competition Architecture */}
          {!structure ? (
            <div className="border border-dashed border-white/15 bg-void p-10 text-center font-mono text-xs text-dim">
              Select a scheduled Live Tournament above or click + New Live Tournament to get started.
            </div>
          ) : isBr ? (
            <Panel className="p-5 space-y-5 font-mono text-xs">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3">
                <div>
                  <Hud className="text-cyan">BATTLE ROYALE — TOURNAMENT → ROUNDS (NO SUB-MATCHES)</Hud>
                  <h3 className="mt-1 font-display text-xl font-black uppercase text-ink">
                    Rounds, Lobby Standings &amp; Top-N Advancement
                  </h3>
                  <p className="text-dim">
                    Inherited Roster: {inheritedParticipants.length}{' '}
                    {structure.tournament.is_solo ? 'Solo Players' : 'Teams'} · Points/Kill:{' '}
                    {structure.tournament.format_config?.points_per_kill ?? 1}
                  </p>
                </div>
              </div>

              {/* Add Round Bar */}
              <div className="grid gap-2 sm:grid-cols-12 border border-white/10 bg-void/60 p-3 items-end">
                <div className="sm:col-span-3">
                  <label className="text-dim uppercase text-[10px]">Round Name</label>
                  <input
                    value={newRoundName}
                    onChange={(e) => setNewRoundName(e.target.value)}
                    placeholder={`e.g. Round ${(structure.rounds?.length || 0) + 1}`}
                    className="mt-1 w-full border border-white/15 bg-surface px-2.5 py-2 text-ink outline-none"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="text-dim uppercase text-[10px]">Lobby Cap</label>
                  <input
                    type="number"
                    min="2"
                    value={newRoundCapacity}
                    onChange={(e) => setNewRoundCapacity(e.target.value)}
                    placeholder={String(structure.tournament.default_lobby_capacity || (structure.tournament.is_solo ? 100 : 25))}
                    className="mt-1 w-full border border-white/15 bg-surface px-2.5 py-2 text-ink outline-none"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="text-dim uppercase text-[10px]">Notes / Map</label>
                  <input
                    value={newRoundNotes}
                    onChange={(e) => setNewRoundNotes(e.target.value)}
                    placeholder="Optional lobby notes or map"
                    className="mt-1 w-full border border-white/15 bg-surface px-2.5 py-2 text-ink outline-none"
                  />
                </div>
                <div className="sm:col-span-4 flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={() => handleCreateRound(true)}
                    className="border border-cyan bg-cyan px-3 py-2 font-bold uppercase text-void hover:brightness-110 cursor-pointer disabled:opacity-50"
                  >
                    + Add Round (All Inherited)
                  </button>
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={() => handleCreateRound(false)}
                    className="border border-white/20 px-3 py-2 uppercase text-ink hover:border-cyan cursor-pointer disabled:opacity-50"
                  >
                    + Empty Round
                  </button>
                </div>
              </div>

              {/* Round Tabs */}
              {(structure.rounds || []).length === 0 ? (
                <div className="border border-dashed border-white/15 bg-void p-8 text-center text-dim">
                  No Battle Royale rounds configured yet. Add Round 1 above to inherit registered{' '}
                  {structure.tournament.is_solo ? 'players' : 'teams'} directly without sub-matches.
                </div>
              ) : (
                <>
                  <div className="flex flex-wrap gap-2 border-b border-white/10 pb-3">
                    {(structure.rounds || []).map((r) => {
                      const rid = r.round_id || r.id
                      const isSel = rid === (activeRound?.round_id || activeRound?.id)
                      return (
                        <button
                          key={rid}
                          type="button"
                          onClick={() => setSelectedRoundId(rid)}
                          className={`border px-3 py-1.5 uppercase cursor-pointer transition-colors ${
                            isSel
                              ? 'border-cyan bg-cyan/15 text-cyan font-bold'
                              : 'border-white/10 bg-void text-dim hover:text-ink'
                          }`}
                        >
                          {r.name} · {r.status}
                        </button>
                      )
                    })}
                  </div>

                  {activeRound && roundDraft && (
                    <div className="space-y-4">
                      {/* Round Config & Status */}
                      <div className="grid gap-3 sm:grid-cols-12 items-end border border-white/10 bg-void/50 p-3">
                        <div className="sm:col-span-3">
                          <label className="text-dim uppercase text-[10px]">Round Name</label>
                          <input
                            value={roundDraft.name}
                            onChange={(e) => setRoundDraft({ ...roundDraft, name: e.target.value })}
                            className="mt-1 w-full border border-white/15 bg-surface px-2.5 py-1.5 text-ink outline-none"
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <label className="text-dim uppercase text-[10px]">Round Status</label>
                          <select
                            value={roundDraft.status}
                            onChange={(e) => setRoundDraft({ ...roundDraft, status: e.target.value })}
                            className="mt-1 w-full border border-white/15 bg-surface px-2.5 py-1.5 text-ink outline-none"
                          >
                            <option value="Scheduled">Scheduled</option>
                            <option value="Live">Live</option>
                            <option value="Completed">Completed</option>
                            <option value="Cancelled">Cancelled</option>
                          </select>
                        </div>
                        <div className="sm:col-span-2">
                          <label className="text-dim uppercase text-[10px]">Lobby Capacity</label>
                          <input
                            type="number"
                            min="2"
                            value={roundDraft.lobby_capacity}
                            onChange={(e) =>
                              setRoundDraft({ ...roundDraft, lobby_capacity: Number(e.target.value) || 2 })
                            }
                            className="mt-1 w-full border border-white/15 bg-surface px-2.5 py-1.5 text-ink outline-none"
                          />
                        </div>
                        <div className="sm:col-span-3">
                          <label className="text-dim uppercase text-[10px]">Notes</label>
                          <input
                            value={roundDraft.notes}
                            onChange={(e) => setRoundDraft({ ...roundDraft, notes: e.target.value })}
                            placeholder="Optional round notes"
                            className="mt-1 w-full border border-white/15 bg-surface px-2.5 py-1.5 text-ink outline-none"
                          />
                        </div>
                        <div className="sm:col-span-2 flex justify-end">
                          <button
                            type="button"
                            disabled={actionBusy}
                            onClick={() => handleDeleteRound(activeRound.round_id || activeRound.id)}
                            className="border border-live/40 px-3 py-1.5 uppercase text-live hover:bg-live/10 cursor-pointer"
                          >
                            Delete Round
                          </button>
                        </div>
                      </div>

                      {/* Participant Assignment Picker */}
                      {inheritedParticipants.length > 0 && (
                        <div className="border border-white/10 bg-void/40 p-3 space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-dim uppercase text-[10px]">
                              Round Lobby Assignment ({roundDraft.participant_keys.length} / {inheritedParticipants.length}{' '}
                              {structure.tournament.is_solo ? 'Players' : 'Teams'} Selected)
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                const allKeys = inheritedParticipants.map((p) => p.participant_key)
                                const existingByKey = new Map(roundDraft.standings.map((s) => [s.participant_key, s]))
                                const merged = inheritedParticipants.map((p, idx) => {
                                  const old = existingByKey.get(p.participant_key)
                                  return (
                                    old || {
                                      participant_key: p.participant_key,
                                      user_id: p.user_id,
                                      team_id: p.team_id || null,
                                      team_name: p.team_name,
                                      username: p.username,
                                      roster_user_ids: p.roster_user_ids || [],
                                      kills: 0,
                                      placement_points: 0,
                                      total_points: 0,
                                      rank: idx + 1,
                                      qualified: false,
                                      auto_compute_total: true,
                                    }
                                  )
                                })
                                setRoundDraft({ ...roundDraft, participant_keys: allKeys, standings: merged })
                              }}
                              className="text-cyan hover:underline uppercase text-[10px] cursor-pointer"
                            >
                              Select All Inherited
                            </button>
                          </div>
                          <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                            {inheritedParticipants.map((p) => {
                              const checked = roundDraft.participant_keys.includes(p.participant_key)
                              return (
                                <button
                                  key={p.participant_key}
                                  type="button"
                                  onClick={() => handleToggleRoundParticipant(p.participant_key)}
                                  className={`border px-2 py-1 text-[11px] cursor-pointer ${
                                    checked
                                      ? 'border-cyan bg-cyan/15 text-cyan'
                                      : 'border-white/10 bg-surface text-dim hover:text-ink'
                                  }`}
                                >
                                  {checked ? '✓ ' : '+ '}
                                  {p.team_name}
                                </button>
                              )
                            })}
                          </div>
                        </div>
                      )}

                      {/* Lobby Standings / Points Editor Table */}
                      <div className="overflow-x-auto border border-white/10 bg-void">
                        <table className="w-full text-left">
                          <thead>
                            <tr className="border-b border-white/10 bg-surface/50 text-dim text-[11px]">
                              <th className="p-2.5">RANK</th>
                              <th className="p-2.5">{structure.tournament.is_solo ? 'PLAYER' : 'TEAM'}</th>
                              <th className="p-2.5">KILLS</th>
                              <th className="p-2.5">PLACEMENT PTS</th>
                              <th className="p-2.5">TOTAL PTS</th>
                              <th className="p-2.5 text-center">QUALIFIED</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-white/5">
                            {roundDraft.standings.length === 0 ? (
                              <tr>
                                <td colSpan={6} className="p-6 text-center text-dim">
                                  No participants assigned to {roundDraft.name} yet. Select participants above and save.
                                </td>
                              </tr>
                            ) : (
                              roundDraft.standings.map((row) => {
                                const ppk = Number(structure.tournament.format_config?.points_per_kill ?? 1)
                                return (
                                  <tr key={row.participant_key} className="hover:bg-white/[0.02]">
                                    <td className="p-2.5 font-bold text-cyan">#{row.rank}</td>
                                    <td className="p-2.5 font-bold text-ink">
                                      {row.team_name}
                                      <span className="ml-1.5 text-[10px] font-normal text-dim">({row.username})</span>
                                    </td>
                                    <td className="p-2.5">
                                      <input
                                        type="number"
                                        min="0"
                                        value={row.kills}
                                        onChange={(e) => {
                                          const kills = Number(e.target.value) || 0
                                          const total = Math.round((kills * ppk + Number(row.placement_points || 0)) * 100) / 100
                                          setRoundDraft({
                                            ...roundDraft,
                                            standings: roundDraft.standings.map((s) =>
                                              s.participant_key === row.participant_key
                                                ? { ...s, kills, total_points: total, auto_compute_total: true }
                                                : s,
                                            ),
                                          })
                                        }}
                                        className="w-20 border border-white/15 bg-surface px-2 py-1 text-ink outline-none"
                                      />
                                    </td>
                                    <td className="p-2.5">
                                      <input
                                        type="number"
                                        step="0.5"
                                        value={row.placement_points}
                                        onChange={(e) => {
                                          const placement_points = Number(e.target.value) || 0
                                          const total = Math.round((Number(row.kills || 0) * ppk + placement_points) * 100) / 100
                                          setRoundDraft({
                                            ...roundDraft,
                                            standings: roundDraft.standings.map((s) =>
                                              s.participant_key === row.participant_key
                                                ? { ...s, placement_points, total_points: total, auto_compute_total: true }
                                                : s,
                                            ),
                                          })
                                        }}
                                        className="w-24 border border-white/15 bg-surface px-2 py-1 text-ink outline-none"
                                      />
                                    </td>
                                    <td className="p-2.5">
                                      <input
                                        type="number"
                                        step="0.5"
                                        value={row.total_points}
                                        onChange={(e) => {
                                          const total_points = Number(e.target.value) || 0
                                          setRoundDraft({
                                            ...roundDraft,
                                            standings: roundDraft.standings.map((s) =>
                                              s.participant_key === row.participant_key
                                                ? { ...s, total_points, auto_compute_total: false }
                                                : s,
                                            ),
                                          })
                                        }}
                                        className="w-24 border border-white/15 bg-surface px-2 py-1 font-bold text-ok outline-none"
                                      />
                                    </td>
                                    <td className="p-2.5 text-center">
                                      <input
                                        type="checkbox"
                                        checked={row.qualified}
                                        onChange={(e) =>
                                          setRoundDraft({
                                            ...roundDraft,
                                            standings: roundDraft.standings.map((s) =>
                                              s.participant_key === row.participant_key
                                                ? { ...s, qualified: e.target.checked }
                                                : s,
                                            ),
                                          })
                                        }
                                        className="accent-ok cursor-pointer"
                                      />
                                    </td>
                                  </tr>
                                )
                              })
                            )}
                          </tbody>
                        </table>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            type="number"
                            min="1"
                            value={advanceTopN}
                            onChange={(e) => setAdvanceTopN(e.target.value)}
                            placeholder="Top N (or blank = Qualified)"
                            className="w-48 border border-white/15 bg-surface px-2.5 py-2 text-ink outline-none"
                          />
                          <button
                            type="button"
                            disabled={actionBusy}
                            onClick={handleAdvanceRound}
                            className="border border-ok/60 px-3.5 py-2 uppercase text-ok hover:bg-ok/10 cursor-pointer disabled:opacity-50"
                          >
                            Advance to Next Round →
                          </button>
                        </div>
                        <button
                          type="button"
                          disabled={actionBusy}
                          onClick={handleSaveRound}
                          className="border border-cyan bg-cyan px-4 py-2 font-bold uppercase text-void hover:brightness-110 cursor-pointer disabled:opacity-50"
                        >
                          Save Round &amp; Broadcast Live Update
                        </button>
                      </div>
                    </div>
                  )}
                </>
              )}
            </Panel>
          ) : (
            <div className="space-y-6">
              <Panel className="p-5 space-y-5 font-mono text-xs">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3">
                  <div>
                    <Hud className="text-cyan">ELIMINATION — TOURNAMENT → ROUNDS → MATCHES (2 SLOTS)</Hud>
                    <h3 className="mt-1 font-display text-xl font-black uppercase text-ink">
                      Knockout Rounds &amp; Head-to-Head Matchups
                    </h3>
                    <p className="text-dim">
                      Inherited Roster: {inheritedParticipants.length}{' '}
                      {structure.tournament.is_solo ? 'Solo Contenders' : 'Teams'} · Each match pairs strictly 2 competitor slots.
                    </p>
                  </div>
                </div>

                {/* Add Round Bar */}
                <div className="flex flex-wrap items-end gap-2 border border-white/10 bg-void/60 p-3">
                  <div className="flex-1 min-w-[200px]">
                    <label className="text-dim uppercase text-[10px]">New Round Name</label>
                    <input
                      value={newRoundName}
                      onChange={(e) => setNewRoundName(e.target.value)}
                      placeholder={`e.g. Round ${(structure.rounds?.length || 0) + 1} / Semi-finals`}
                      className="mt-1 w-full border border-white/15 bg-surface px-2.5 py-2 text-ink outline-none"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={() => handleCreateRound(false)}
                    className="border border-cyan bg-cyan px-4 py-2 font-bold uppercase text-void hover:brightness-110 cursor-pointer disabled:opacity-50"
                  >
                    + Add Elimination Round
                  </button>
                </div>

                {/* Round Selector Tabs */}
                {(structure.rounds || []).length === 0 ? (
                  <div className="border border-dashed border-white/15 bg-void p-8 text-center text-dim">
                    No Elimination rounds created yet. Add a Round above or use Bracket &amp; Broadcast auto-generation.
                  </div>
                ) : (
                  <>
                    <div className="flex flex-wrap gap-2 border-b border-white/10 pb-3">
                      {(structure.rounds || []).map((r) => {
                        const rid = r.round_id || r.id
                        const isSel = rid === (activeRound?.round_id || activeRound?.id)
                        return (
                          <button
                            key={rid}
                            type="button"
                            onClick={() => setSelectedRoundId(rid)}
                            className={`border px-3 py-1.5 uppercase cursor-pointer ${
                              isSel
                                ? 'border-cyan bg-cyan/15 text-cyan font-bold'
                                : 'border-white/10 bg-void text-dim hover:text-ink'
                            }`}
                          >
                            {r.name} · {r.status}
                          </button>
                        )
                      })}
                    </div>

                    {activeRound && roundDraft && (
                      <div className="space-y-5">
                        {/* Round Status Bar & Round Actions */}
                        <div className="flex flex-wrap items-end justify-between gap-3 border border-white/10 bg-void/50 p-3">
                          <div className="flex flex-wrap items-end gap-2">
                            <div>
                              <label className="text-dim uppercase text-[10px]">Round Name</label>
                              <input
                                value={roundDraft.name}
                                onChange={(e) => setRoundDraft({ ...roundDraft, name: e.target.value })}
                                className="mt-1 border border-white/15 bg-surface px-2.5 py-1.5 text-ink outline-none"
                              />
                            </div>
                            <div>
                              <label className="text-dim uppercase text-[10px]">Round Status</label>
                              <select
                                value={roundDraft.status}
                                onChange={(e) => setRoundDraft({ ...roundDraft, status: e.target.value })}
                                className="mt-1 border border-white/15 bg-surface px-2.5 py-1.5 text-ink outline-none"
                              >
                                <option value="Scheduled">Scheduled</option>
                                <option value="Live">Live</option>
                                <option value="Completed">Completed</option>
                                <option value="Cancelled">Cancelled</option>
                              </select>
                            </div>
                            <button
                              type="button"
                              disabled={actionBusy}
                              onClick={handleSaveRound}
                              className="border border-cyan px-3 py-1.5 uppercase text-cyan hover:bg-cyan/10 cursor-pointer"
                            >
                              Save Round
                            </button>
                          </div>

                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              disabled={actionBusy || inheritedParticipants.length === 0}
                              onClick={handleAutoPairElimMatches}
                              className="border border-white/25 px-3 py-1.5 uppercase text-ink hover:border-cyan cursor-pointer disabled:opacity-50"
                            >
                              Auto-Pair Inherited Matches
                            </button>
                            <button
                              type="button"
                              disabled={actionBusy}
                              onClick={handleAdvanceRound}
                              className="border border-ok/60 px-3 py-1.5 uppercase text-ok hover:bg-ok/10 cursor-pointer disabled:opacity-50"
                            >
                              Advance Winners → Next Round
                            </button>
                            <button
                              type="button"
                              disabled={actionBusy}
                              onClick={() => handleDeleteRound(activeRound.round_id || activeRound.id)}
                              className="border border-live/40 px-3 py-1.5 uppercase text-live hover:bg-live/10 cursor-pointer"
                            >
                              Delete Round
                            </button>
                          </div>
                        </div>

                        {/* Add 2-Slot Head-to-Head Match Form */}
                        <form
                          onSubmit={handleCreateElimMatch}
                          className="grid gap-3 sm:grid-cols-12 border border-white/10 bg-void/40 p-3 items-end"
                        >
                          <div className="sm:col-span-3">
                            <label className="text-dim uppercase text-[10px]">Competitor A</label>
                            <select
                              value={newElimMatch.competitor_a_id}
                              onChange={(e) => setNewElimMatch({ ...newElimMatch, competitor_a_id: e.target.value })}
                              className="mt-1 w-full border border-white/15 bg-surface px-2.5 py-2 text-ink outline-none"
                            >
                              <option value="">TBD</option>
                              {inheritedParticipants.map((p) => (
                                <option key={p.participant_key} value={p.participant_key}>
                                  {p.team_name} ({p.username})
                                </option>
                              ))}
                            </select>
                          </div>
                          <div className="sm:col-span-3">
                            <label className="text-dim uppercase text-[10px]">Competitor B</label>
                            <select
                              disabled={newElimMatch.is_bye}
                              value={newElimMatch.competitor_b_id}
                              onChange={(e) => setNewElimMatch({ ...newElimMatch, competitor_b_id: e.target.value })}
                              className="mt-1 w-full border border-white/15 bg-surface px-2.5 py-2 text-ink outline-none disabled:opacity-50"
                            >
                              <option value="">{newElimMatch.is_bye ? 'BYE' : 'TBD'}</option>
                              {inheritedParticipants.map((p) => (
                                <option key={p.participant_key} value={p.participant_key}>
                                  {p.team_name} ({p.username})
                                </option>
                              ))}
                            </select>
                          </div>
                          <div className="sm:col-span-2">
                            <label className="text-dim uppercase text-[10px]">Match Label</label>
                            <input
                              value={newElimMatch.label}
                              onChange={(e) => setNewElimMatch({ ...newElimMatch, label: e.target.value })}
                              placeholder="Optional label"
                              className="mt-1 w-full border border-white/15 bg-surface px-2.5 py-2 text-ink outline-none"
                            />
                          </div>
                          <div className="sm:col-span-2 flex items-center gap-2 pb-2">
                            <input
                              type="checkbox"
                              checked={newElimMatch.is_bye}
                              onChange={(e) => setNewElimMatch({ ...newElimMatch, is_bye: e.target.checked })}
                            />
                            <span className="text-dim">Auto-BYE</span>
                          </div>
                          <div className="sm:col-span-2">
                            <button
                              type="submit"
                              disabled={actionBusy}
                              className="w-full border border-cyan bg-cyan px-3 py-2 font-bold uppercase text-void hover:brightness-110 cursor-pointer disabled:opacity-50"
                            >
                              + Add Match
                            </button>
                          </div>
                        </form>

                        {/* Matches inside Active Elimination Round */}
                        {adminMatches.filter((m) => m.round_id === (activeRound.round_id || activeRound.id)).length === 0 ? (
                          <div className="border border-dashed border-white/15 bg-void p-6 text-center text-dim">
                            No head-to-head matches inside {activeRound.name} yet. Add a 2-slot match above or auto-pair.
                          </div>
                        ) : (
                          <div className="space-y-3">
                            {adminMatches
                              .filter((m) => m.round_id === (activeRound.round_id || activeRound.id))
                              .map((m) => {
                                const mid = m.match_id || m.id
                                const draft = elimMatchEdits[mid] || {
                                  status: m.status || 'Scheduled',
                                  score_a: Number(m.score_a ?? 0),
                                  score_b: Number(m.score_b ?? 0),
                                  winner_id: '',
                                  competitor_a_id: '',
                                  competitor_b_id: '',
                                  is_bye: Boolean(m.is_bye),
                                  label: m.label || '',
                                  room_id: '',
                                  room_password: '',
                                  stream_url: '',
                                }
                                const setDraft = (patch: Partial<typeof draft>) =>
                                  setElimMatchEdits({
                                    ...elimMatchEdits,
                                    [mid]: { ...draft, ...patch },
                                  })
                                const nameA =
                                  inheritedParticipants.find((p) => p.participant_key === draft.competitor_a_id)?.team_name ||
                                  m.participants?.[0]?.team_name ||
                                  'TBD'
                                const nameB = draft.is_bye
                                  ? 'BYE'
                                  : inheritedParticipants.find((p) => p.participant_key === draft.competitor_b_id)?.team_name ||
                                    m.participants?.[1]?.team_name ||
                                    'TBD'

                                return (
                                  <div key={mid} className="border border-white/15 bg-void p-4 space-y-3">
                                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2">
                                      <div className="flex items-center gap-3">
                                        <span className="font-bold text-cyan">{m.label}</span>
                                        <span className="text-ink font-bold">
                                          {nameA} <span className="text-dim">vs</span> {nameB}
                                        </span>
                                      </div>
                                      <div className="flex items-center gap-2">
                                        <select
                                          value={draft.status}
                                          onChange={(e) => setDraft({ status: e.target.value })}
                                          className="border border-white/15 bg-surface px-2 py-1 text-ink outline-none"
                                        >
                                          <option value="Scheduled">Scheduled</option>
                                          <option value="Live">Live</option>
                                          <option value="Completed">Completed</option>
                                          <option value="Cancelled">Cancelled</option>
                                        </select>
                                        <button
                                          type="button"
                                          disabled={actionBusy}
                                          onClick={() => handleDeleteElimMatch(mid)}
                                          className="border border-live/40 px-2.5 py-1 uppercase text-live hover:bg-live/10 cursor-pointer"
                                        >
                                          Delete
                                        </button>
                                      </div>
                                    </div>

                                    <div className="grid gap-3 sm:grid-cols-12 items-end">
                                      <div className="sm:col-span-3">
                                        <label className="text-dim uppercase text-[10px]">Competitor A</label>
                                        <select
                                          value={draft.competitor_a_id}
                                          onChange={(e) => setDraft({ competitor_a_id: e.target.value })}
                                          className="mt-1 w-full border border-white/15 bg-surface px-2 py-1.5 text-ink outline-none"
                                        >
                                          <option value="">TBD</option>
                                          {inheritedParticipants.map((p) => (
                                            <option key={p.participant_key} value={p.participant_key}>
                                              {p.team_name}
                                            </option>
                                          ))}
                                        </select>
                                      </div>
                                      <div className="sm:col-span-2">
                                        <label className="text-dim uppercase text-[10px]">Score A</label>
                                        <input
                                          type="number"
                                          min="0"
                                          value={draft.score_a}
                                          onChange={(e) => setDraft({ score_a: Number(e.target.value) || 0 })}
                                          className="mt-1 w-full border border-white/15 bg-surface px-2 py-1.5 text-ink outline-none"
                                        />
                                      </div>
                                      <div className="sm:col-span-3">
                                        <label className="text-dim uppercase text-[10px]">Competitor B</label>
                                        <select
                                          disabled={draft.is_bye}
                                          value={draft.competitor_b_id}
                                          onChange={(e) => setDraft({ competitor_b_id: e.target.value })}
                                          className="mt-1 w-full border border-white/15 bg-surface px-2 py-1.5 text-ink outline-none disabled:opacity-50"
                                        >
                                          <option value="">{draft.is_bye ? 'BYE' : 'TBD'}</option>
                                          {inheritedParticipants.map((p) => (
                                            <option key={p.participant_key} value={p.participant_key}>
                                              {p.team_name}
                                            </option>
                                          ))}
                                        </select>
                                      </div>
                                      <div className="sm:col-span-2">
                                        <label className="text-dim uppercase text-[10px]">Score B</label>
                                        <input
                                          type="number"
                                          min="0"
                                          value={draft.score_b}
                                          onChange={(e) => setDraft({ score_b: Number(e.target.value) || 0 })}
                                          className="mt-1 w-full border border-white/15 bg-surface px-2 py-1.5 text-ink outline-none"
                                        />
                                      </div>
                                      <div className="sm:col-span-2">
                                        <label className="text-dim uppercase text-[10px]">Winner</label>
                                        <select
                                          value={draft.winner_id}
                                          onChange={(e) => setDraft({ winner_id: e.target.value })}
                                          className="mt-1 w-full border border-white/15 bg-surface px-2 py-1.5 text-ink outline-none"
                                        >
                                          <option value="">— Select Winner —</option>
                                          {draft.competitor_a_id && (
                                            <option value={draft.competitor_a_id}>{nameA}</option>
                                          )}
                                          {draft.competitor_b_id && !draft.is_bye && (
                                            <option value={draft.competitor_b_id}>{nameB}</option>
                                          )}
                                        </select>
                                      </div>
                                    </div>

                                    <div className="grid gap-3 sm:grid-cols-12 items-end pt-1">
                                      <div className="sm:col-span-3">
                                        <label className="text-dim uppercase text-[10px]">Room ID (Optional)</label>
                                        <input
                                          value={draft.room_id}
                                          onChange={(e) => setDraft({ room_id: e.target.value })}
                                          placeholder="Private room ID"
                                          className="mt-1 w-full border border-white/15 bg-surface px-2 py-1 text-ink outline-none"
                                        />
                                      </div>
                                      <div className="sm:col-span-3">
                                        <label className="text-dim uppercase text-[10px]">Room Password (Optional)</label>
                                        <input
                                          value={draft.room_password}
                                          onChange={(e) => setDraft({ room_password: e.target.value })}
                                          placeholder="Room password"
                                          className="mt-1 w-full border border-white/15 bg-surface px-2 py-1 text-ink outline-none"
                                        />
                                      </div>
                                      <div className="sm:col-span-4">
                                        <label className="text-dim uppercase text-[10px]">Stream URL Override (Optional)</label>
                                        <input
                                          value={draft.stream_url}
                                          onChange={(e) => setDraft({ stream_url: e.target.value })}
                                          placeholder="https://youtube.com/..."
                                          className="mt-1 w-full border border-white/15 bg-surface px-2 py-1 text-ink outline-none"
                                        />
                                      </div>
                                      <div className="sm:col-span-2 flex justify-end">
                                        <button
                                          type="button"
                                          disabled={actionBusy}
                                          onClick={() => handleSaveElimMatch(mid)}
                                          className="w-full border border-cyan bg-cyan px-3 py-1.5 font-bold uppercase text-void hover:brightness-110 cursor-pointer disabled:opacity-50"
                                        >
                                          Save Match
                                        </button>
                                      </div>
                                    </div>
                                  </div>
                                )
                              })}
                          </div>
                        )}
                      </div>
                    )}
                  </>
                )}
              </Panel>

              {/* Legacy Bracket Approval / Detailed Room Inspector when bracket matches exist */}
              {adminMatches.length > 0 && (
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

      {/* SUBTAB 4: LIVE TOURNAMENT BUILDER (TWO-PHASE EXTENSION) */}
      {subTab === 'BUILDER' && (
        <Panel className="p-6 space-y-5 font-mono text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
            <h3 className="font-display text-xl font-black uppercase text-ink">
              {builderMode === 'create' ? 'New Live Tournament (From Registration Closed)' : 'Edit Live Tournament Format'}
            </h3>
            {structure && (
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setBuilderMode('create')
                    loadLiveLists()
                  }}
                  className="border border-white/15 px-3 py-1 uppercase text-dim hover:text-ink cursor-pointer"
                >
                  Schedule New
                </button>
                <button
                  type="button"
                  onClick={loadExistingIntoBuilder}
                  className="border border-cyan px-3 py-1 uppercase text-cyan cursor-pointer"
                >
                  Edit Selected ({structure.tournament.name})
                </button>
              </div>
            )}
          </div>

          {builderMode === 'create' && loadingEligible && eligibleParents.length === 0 ? (
            <div className="border border-white/10 bg-void p-8 text-center text-dim uppercase">
              Checking eligible Registration Closed tournaments...
            </div>
          ) : builderMode === 'create' && eligibleParents.length === 0 ? (
            <div className="border border-dashed border-white/15 bg-void p-8 text-center space-y-2">
              <Hud className="text-dim">No Closed-Registration Tournaments Ready</Hud>
              <p className="text-ink/80 max-w-lg mx-auto">
                Only regular tournaments currently in Registration Closed status (and not already scheduled) can become a Live Tournament. Close registration on a regular tournament first.
              </p>
            </div>
          ) : (
            <form onSubmit={handleSaveBuilder} className="space-y-4">
              {builderMode === 'create' ? (
                <>
                  <div>
                    <label className="text-dim uppercase text-[10px]">
                      Select Parent Tournament (Registration Closed Only)
                    </label>
                    <select
                      value={selectedParentTid}
                      onChange={(e) => setSelectedParentTid(e.target.value)}
                      className="mt-1 w-full border border-white/15 bg-void p-2.5 text-ink outline-none"
                    >
                      {eligibleParents.map((p) => (
                        <option key={p.tournament_id} value={p.tournament_id}>
                          {p.name} — {p.game} ({p.registered_teams_count} {p.is_solo ? 'Players' : 'Teams'} Registered)
                        </option>
                      ))}
                    </select>
                  </div>

                  {selectedParent && (
                    <div className="space-y-3 border border-white/10 bg-void/60 p-4 text-[11px]">
                      <div className="grid gap-3 sm:grid-cols-4">
                        <div>
                          <span className="block text-dim uppercase text-[10px]">Tournament Name</span>
                          <span className="font-bold text-ink">{selectedParent.name}</span>
                        </div>
                        <div>
                          <span className="block text-dim uppercase text-[10px]">Game</span>
                          <span className="font-bold text-cyan">{selectedParent.game}</span>
                        </div>
                        <div>
                          <span className="block text-dim uppercase text-[10px]">Parent Status</span>
                          <span className="font-bold text-ink">Registration Closed</span>
                        </div>
                        <div>
                          <span className="block text-dim uppercase text-[10px]">
                            Inherited {selectedParent.is_solo ? 'Players (Solo)' : 'Teams'}
                          </span>
                          <span className="font-bold text-ink">
                            {selectedParent.registered_participants_count ?? selectedParent.registered_teams_count}{' '}
                            {selectedParent.is_solo ? 'Players' : 'Teams'}
                          </span>
                        </div>
                      </div>

                      {selectedParent.participants && selectedParent.participants.length > 0 && (
                        <div className="border-t border-white/10 pt-2">
                          <span className="block text-dim uppercase text-[10px] mb-1.5">
                            Inherited Registered {selectedParent.is_solo ? 'Players' : 'Teams'} ({selectedParent.participants.length})
                          </span>
                          <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
                            {selectedParent.participants.map((part) => (
                              <span
                                key={part.participant_key}
                                className="border border-white/10 bg-surface px-2 py-0.5 text-[10px] text-ink"
                              >
                                {part.team_name}
                                {part.username && part.username !== part.team_name ? ` (${part.username})` : ''}
                              </span>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </>
              ) : (
                structure && (
                  <div className="grid gap-3 sm:grid-cols-3 border border-white/10 bg-void/60 p-4 text-[11px]">
                    <div>
                      <span className="block text-dim uppercase text-[10px]">Tournament Name</span>
                      <span className="font-bold text-ink">{structure.tournament.name}</span>
                    </div>
                    <div>
                      <span className="block text-dim uppercase text-[10px]">Game</span>
                      <span className="font-bold text-cyan">{structure.tournament.game}</span>
                    </div>
                    <div>
                      <span className="block text-dim uppercase text-[10px]">Tournament ID</span>
                      <span className="text-ink truncate block">{structure.tournament.tournament_id}</span>
                    </div>
                  </div>
                )
              )}

              <div>
                <label className="text-dim uppercase text-[10px]">Competition Format</label>
                <select
                  value={builderForm.format}
                  onChange={(e) =>
                    setBuilderForm({ ...builderForm, format: e.target.value as EngineTournamentFormat })
                  }
                  className="mt-1 w-full sm:w-80 block border border-white/15 bg-void p-2.5 text-ink outline-none"
                >
                  <option value="battle_royale">Battle Royale</option>
                  <option value="elimination">Elimination</option>
                </select>
              </div>

              {builderForm.format === 'elimination' ? (
                <div className="border-t border-white/10 pt-3 text-dim">
                  Elimination tournaments organize rounds and strictly 2-competitor head-to-head matches using inherited parent participants.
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
                disabled={actionBusy || (builderMode === 'create' && !selectedParent)}
                className="border border-cyan bg-cyan px-5 py-2 font-bold uppercase text-void cursor-pointer disabled:opacity-50"
              >
                {builderMode === 'create' ? 'Schedule Live Tournament' : 'Save Configuration'}
              </button>
            </form>
          )}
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
