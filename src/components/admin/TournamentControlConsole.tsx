import { useCallback, useEffect, useMemo, useState } from 'react'
import { Hud, Dot, Panel } from '../ui'
import type { Game } from '../../services/games'
import type { Tournament } from '../../services/tournaments'
import { useTournamentLiveSync } from '../../hooks/useTournamentLiveSync'
import {
  advanceRoundCompetitors,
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
  listAdminEngineMatches,
  transitionLiveTournamentStatus,
  updateEliminationLiveDeskScores,
  updateEliminationMatch,
  updateEngineBroadcast,
  updateEngineTournament,
  updateFormatRound,
  updateTournamentRules,
  type EligibleParentTournament,
  type EngineAuditLogEntry,
  type EngineFormatConfig,
  type EngineMatch,
  type EngineRound,
  type EngineStandingRow,
  type EngineStreamStatus,
  type EngineStructureResponse,
  type EngineTournamentFormat,
  type EngineTournamentSummary,
  type ParentParticipantItem,
  type RoundStandingEntry,
} from '../../services/tournamentEngine'
import { BrLiveDeskPanel } from './BrLiveDeskPanel'
import { PostMatchRatingAwardPanel, type RatingCandidatePlayer } from './PostMatchRatingAwardPanel'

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

type DeskSubTab = 'DESK' | 'STRUCTURE' | 'BROADCAST' | 'BUILDER' | 'AUDIT'

const DEFAULT_POINTS_JSON = JSON.stringify(
  { '1': 10, '2': 6, '3': 5, '4': 4, '5': 3, '6': 2, '7': 1, '8': 1 },
  null,
  2,
)

function getTournamentDisplayStatus(
  raw?: string | null,
): 'Scheduled' | 'Live' | 'Paused' | 'Completed' {
  const s = (raw || '').toLowerCase()
  if (s === 'live' || s === 'ongoing' || s === 'in_progress') return 'Live'
  if (s === 'paused' || s === 'pause' || s === 'on_hold' || s === 'frozen') return 'Paused'
  if (s === 'completed' || s === 'concluded' || s === 'finished') return 'Completed'
  return 'Scheduled'
}

function getBoxFreeStatusTextClass(status?: string | null): string {
  const s = (status || '').toLowerCase()
  if (s === 'live') return 'text-live font-bold'
  if (s === 'paused') return 'text-warn font-bold'
  if (s === 'completed' || s === 'approved') return 'text-ok font-bold'
  return 'text-dim font-medium'
}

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
  const [actionBusy, setActionBusy] = useState(false)
  const [bannerMsg, setBannerMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null)

  // Builder state (Two-Phase Extension: inherits parent metadata automatically)
  const [builderMode, setBuilderMode] = useState<'edit' | 'create'>('create')
  const [builderForm, setBuilderForm] = useState({
    format: 'battle_royale' as EngineTournamentFormat,
    lobby_capacity: 25,
    matches_per_round: 1,
    rounds_count: 1,
    points_per_kill: 1,
    points_per_zone: 0,
    quick_bonus_presets_csv: '1, 2, 4, 5, 10',
    points_table_json: DEFAULT_POINTS_JSON,
    winner_rating_delta: 10,
    mvp_rating_delta: 5,
    most_kills_rating_delta: 5,
  })

  // Editable Scoring & Website Rating Rules state (inside Structure tab)
  const [rulesDraft, setRulesDraft] = useState({
    points_per_kill: 1,
    points_per_zone: 0,
    quick_bonus_presets_csv: '1, 2, 4, 5, 10',
    points_table_json: DEFAULT_POINTS_JSON,
    winner_rating_delta: 10,
    mvp_rating_delta: 5,
    most_kills_rating_delta: 5,
  })

  // Inherited Participants & Structure state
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
        crown_champion: boolean
      }
    >
  >({})

  // Standalone Broadcast editor state (Zero OBS fields)
  const [bcastForm, setBcastForm] = useState<{
    youtube_url: string
    stream_status: EngineStreamStatus
  }>({
    youtube_url: '',
    stream_status: 'not_started',
  })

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
      setInheritedParticipants([])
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
      setSelectedRoundId((prev) => {
        if (prev && roundsList.some((r) => (r.round_id || r.id) === prev)) return prev
        const liveFirst =
          roundsList.find((r) => (r.status || '').toLowerCase() === 'live') ||
          roundsList.find((r) => (r.status || '').toLowerCase() !== 'completed') ||
          roundsList[0]
        return liveFirst ? liveFirst.round_id || liveFirst.id : ''
      })

      const nextEdits: Record<string, any> = {}
      for (const m of ms) {
        const mid = m.match_id || m.id
        const pA = m.participants?.find((p) => p.slot === 'slot_a') || m.participants?.[0]
        const pB = m.participants?.find((p) => p.slot === 'slot_b') || m.participants?.[1]
        const keyA =
          pA?.participant_key || (pA?.team_id ? `team:${pA.team_id}` : pA?.user_id ? `user:${pA.user_id}` : '')
        const keyB =
          pB?.participant_key || (pB?.team_id ? `team:${pB.team_id}` : pB?.user_id ? `user:${pB.user_id}` : '')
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
          crown_champion: Boolean(
            struct.tournament.champion?.match_id &&
              struct.tournament.champion.match_id === mid,
          ),
        }
      }
      setElimMatchEdits(nextEdits)

      const cfg = struct.tournament.format_config || {}
      setRulesDraft({
        points_per_kill: Number(cfg.points_per_kill ?? 1),
        points_per_zone: Number(cfg.points_per_zone ?? 0),
        quick_bonus_presets_csv: (cfg.quick_bonus_presets || [1, 2, 4, 5, 10]).join(', '),
        points_table_json: JSON.stringify(
          cfg.points_table || cfg.placement_points_table || JSON.parse(DEFAULT_POINTS_JSON),
          null,
          2,
        ),
        winner_rating_delta: Number(cfg.winner_rating_delta ?? 10),
        mvp_rating_delta: Number(cfg.mvp_rating_delta ?? 5),
        most_kills_rating_delta: Number(cfg.most_kills_rating_delta ?? 5),
      })

      const b = struct.tournament.broadcast
      const rawUrl = b?.youtube_url || b?.stream_url || ''
      const rawStatus: EngineStreamStatus =
        b?.stream_status === 'live' || b?.stream_status === 'paused' || b?.stream_status === 'not_started'
          ? b.stream_status
          : b?.is_live
          ? 'live'
          : 'not_started'
      setBcastForm({
        youtube_url: rawUrl,
        stream_status: rawStatus,
      })
    } catch (err: any) {
      setBannerMsg({ kind: 'err', text: err?.message || 'Unable to load tournament structure' })
    }
  }, [selectedTid])

  useEffect(() => {
    loadSelectedTournament()
  }, [loadSelectedTournament])

  useTournamentLiveSync(selectedTid, loadSelectedTournament, Boolean(selectedTid))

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
      roster_members: row.roster_members || [],
      is_alive: row.is_alive !== false && !row.is_eliminated,
      is_eliminated: Boolean(row.is_eliminated),
      placement: row.placement ?? null,
      kills: Number(row.kills || 0),
      zones_survived: Number(row.zones_survived || 0),
      zone_points: Number(row.zone_points || 0),
      placement_points: Number(row.placement_points || 0),
      bonus_points: Number(row.bonus_points || 0),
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

  const handleTournamentStatusTransition = async (
    nextStatus: 'Scheduled' | 'Live' | 'Paused' | 'Completed',
  ) => {
    if (!selectedTid) return
    setActionBusy(true)
    setBannerMsg(null)
    try {
      await transitionLiveTournamentStatus(selectedTid, nextStatus)
      setBannerMsg({
        kind: 'ok',
        text:
          nextStatus === 'Live'
            ? 'Tournament status set to Live. Live Desk is now unlocked.'
            : nextStatus === 'Paused'
            ? 'Tournament status set to Paused & broadcasted via /api/v1/ws/ticker.'
            : `Tournament status updated to ${nextStatus}.`,
      })
      onReloadAdminData()
      await loadLiveLists()
      await loadSelectedTournament()
    } catch (err: any) {
      setBannerMsg({ kind: 'err', text: err?.message || 'Status update failed' })
    } finally {
      setActionBusy(false)
    }
  }

  const handleSaveBuilder = async (e: React.FormEvent) => {
    e.preventDefault()
    setActionBusy(true)
    setBannerMsg(null)
    try {
      const quickPresets = builderForm.quick_bonus_presets_csv
        .split(',')
        .map((x) => Number(x.trim()))
        .filter((n) => Number.isFinite(n) && n > 0)
      const sharedRatingRules = {
        winner_rating_delta: Math.max(1, Math.trunc(Number(builderForm.winner_rating_delta) || 10)),
        mvp_rating_delta: Math.max(1, Math.trunc(Number(builderForm.mvp_rating_delta) || 5)),
        most_kills_rating_delta: Math.max(1, Math.trunc(Number(builderForm.most_kills_rating_delta) || 5)),
      }
      const formatConfig: EngineFormatConfig =
        builderForm.format === 'elimination'
          ? { third_place_match: false, ...sharedRatingRules }
          : {
              lobby_capacity: Number(builderForm.lobby_capacity),
              matches_per_round: Number(builderForm.matches_per_round),
              rounds_count: Number(builderForm.rounds_count),
              points_per_kill: Number(builderForm.points_per_kill),
              points_per_zone: Number(builderForm.points_per_zone),
              quick_bonus_presets: quickPresets.length > 0 ? quickPresets : [1, 2, 4, 5, 10],
              points_table: JSON.parse(builderForm.points_table_json),
              ...sharedRatingRules,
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
      points_per_zone: cfg.points_per_zone ?? 0,
      quick_bonus_presets_csv: (cfg.quick_bonus_presets || [1, 2, 4, 5, 10]).join(', '),
      points_table_json: JSON.stringify(
        cfg.points_table || cfg.placement_points_table || JSON.parse(DEFAULT_POINTS_JSON),
        null,
        2,
      ),
      winner_rating_delta: cfg.winner_rating_delta ?? 10,
      mvp_rating_delta: cfg.mvp_rating_delta ?? 5,
      most_kills_rating_delta: cfg.most_kills_rating_delta ?? 5,
    })
  }

  const handleSaveRules = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!selectedTid || !structure) return
    setActionBusy(true)
    setBannerMsg(null)
    try {
      const quickPresets = rulesDraft.quick_bonus_presets_csv
        .split(',')
        .map((x) => Number(x.trim()))
        .filter((n) => Number.isFinite(n) && n > 0)
      const payload: Partial<EngineFormatConfig> = {
        winner_rating_delta: Math.max(1, Math.trunc(Number(rulesDraft.winner_rating_delta) || 10)),
        mvp_rating_delta: Math.max(1, Math.trunc(Number(rulesDraft.mvp_rating_delta) || 5)),
        most_kills_rating_delta: Math.max(1, Math.trunc(Number(rulesDraft.most_kills_rating_delta) || 5)),
      }
      if (structure.tournament.format === 'battle_royale') {
        payload.points_per_kill = Number(rulesDraft.points_per_kill)
        payload.points_per_zone = Number(rulesDraft.points_per_zone)
        payload.quick_bonus_presets = quickPresets.length > 0 ? quickPresets : [1, 2, 4, 5, 10]
        payload.points_table = JSON.parse(rulesDraft.points_table_json)
      }
      await updateTournamentRules(selectedTid, payload)
      setBannerMsg({ kind: 'ok', text: 'Pre-configured scoring & Website Leaderboard rating rules saved.' })
      await loadSelectedTournament()
    } catch (err: any) {
      setBannerMsg({ kind: 'err', text: err?.message || 'Failed to save scoring rules' })
    } finally {
      setActionBusy(false)
    }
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
        roster_members: found?.roster_members || [],
        is_alive: true,
        is_eliminated: false,
        placement: null,
        kills: 0,
        zones_survived: 0,
        zone_points: 0,
        placement_points: 0,
        bonus_points: 0,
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

  const handleSaveRoundStructure = async () => {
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
      })
      setBannerMsg({ kind: 'ok', text: `Saved round structure for "${roundDraft.name}".` })
      await loadSelectedTournament()
    } catch (err: any) {
      setBannerMsg({ kind: 'err', text: err?.message || 'Failed to update round structure' })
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

  const handleSaveElimMatchStructure = async (matchId: string) => {
    if (!selectedTid) return
    const draft = elimMatchEdits[matchId]
    if (!draft) return
    setActionBusy(true)
    setBannerMsg(null)
    try {
      await updateEliminationMatch(selectedTid, matchId, {
        status: draft.status,
        competitor_a_id: draft.competitor_a_id || undefined,
        competitor_b_id: draft.is_bye ? undefined : draft.competitor_b_id || undefined,
        clear_competitor_a: !draft.competitor_a_id,
        clear_competitor_b: draft.is_bye || !draft.competitor_b_id,
        is_bye: draft.is_bye,
        label: draft.label.trim() || undefined,
        room_id: draft.room_id,
        room_password: draft.room_password,
      })
      setBannerMsg({ kind: 'ok', text: 'Match matchup & room structure saved.' })
      await loadSelectedTournament()
    } catch (err: any) {
      setBannerMsg({ kind: 'err', text: err?.message || 'Unable to save match structure' })
    } finally {
      setActionBusy(false)
    }
  }

  const handleSaveElimLiveScores = async (matchId: string) => {
    if (!selectedTid) return
    const draft = elimMatchEdits[matchId]
    if (!draft) return
    setActionBusy(true)
    setBannerMsg(null)
    try {
      await updateEliminationLiveDeskScores(selectedTid, matchId, {
        score_a: Number(draft.score_a),
        score_b: Number(draft.score_b),
        winner_id: draft.winner_id || '',
        status: draft.status,
        crown_champion: Boolean(draft.crown_champion && draft.winner_id),
      })
      setBannerMsg({ kind: 'ok', text: 'Live match scores saved & broadcasted.' })
      await loadSelectedTournament()
    } catch (err: any) {
      setBannerMsg({ kind: 'err', text: err?.message || 'Unable to save live scores' })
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

  const handleSaveBroadcast = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!selectedTid) return
    setActionBusy(true)
    setBannerMsg(null)
    try {
      const cleanUrl = bcastForm.youtube_url.trim() || null
      await updateEngineBroadcast(selectedTid, {
        youtube_url: cleanUrl,
        stream_url: cleanUrl,
        stream_status: bcastForm.stream_status,
      })
      setBannerMsg({ kind: 'ok', text: 'Broadcast configuration saved & synchronized.' })
      await loadSelectedTournament()
    } catch (err: any) {
      setBannerMsg({ kind: 'err', text: err?.message || 'Broadcast validation failed.' })
    } finally {
      setActionBusy(false)
    }
  }

  const isBr = structure?.tournament.format === 'battle_royale'
  const displayTournamentStatus = getTournamentDisplayStatus(structure?.tournament.status)
  const isTournamentLive = displayTournamentStatus === 'Live'
  const isTournamentPaused = displayTournamentStatus === 'Paused'
  const isTournamentCompleted = displayTournamentStatus === 'Completed'

  const activeRoundMatches = useMemo(() => {
    if (!activeRound) return []
    const rid = activeRound.round_id || activeRound.id
    return adminMatches.filter((m) => m.round_id === rid)
  }, [activeRound, adminMatches])

  const previousRoundWinners = useMemo(() => {
    const allPool = structure?.previous_round_winners || []
    if (!activeRound) return allPool
    const curNum = Number(activeRound.round_number || 1)
    const earlier = allPool.filter((w) => Number(w.source_round_number || 0) < curNum)
    return curNum > 1 ? earlier : allPool
  }, [structure?.previous_round_winners, activeRound])

  const handleAssignPreviousWinnersToBrRound = () => {
    if (!roundDraft || previousRoundWinners.length === 0) return
    const nextKeys = [...roundDraft.participant_keys]
    const existingByKey = new Map(roundDraft.standings.map((s) => [s.participant_key, s]))
    const nextStandings = [...roundDraft.standings]
    for (const pw of previousRoundWinners) {
      if (!nextKeys.includes(pw.participant_key)) {
        nextKeys.push(pw.participant_key)
      }
      if (!existingByKey.has(pw.participant_key)) {
        nextStandings.push({
          participant_key: pw.participant_key,
          user_id: pw.user_id,
          team_id: pw.team_id || null,
          team_name: pw.team_name,
          username: pw.username,
          roster_user_ids: pw.roster_user_ids || [],
          roster_members: pw.roster_members || [],
          is_alive: true,
          is_eliminated: false,
          placement: null,
          kills: 0,
          zones_survived: 0,
          zone_points: 0,
          placement_points: 0,
          bonus_points: 0,
          total_points: 0,
          rank: nextStandings.length + 1,
          qualified: false,
          auto_compute_total: true,
        })
      }
    }
    setRoundDraft({
      ...roundDraft,
      participant_keys: nextKeys,
      standings: nextStandings,
    })
  }

  return (
    <div className="space-y-6">
      {/* Top Header & Global Live Tournament Selector */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-white/10 pb-4">
        <div>
          <div className="flex items-center gap-2">
            <Dot c="bg-cyan" pulse />
            <Hud className="text-cyan">UNIFIED TOURNAMENT ENGINE</Hud>
          </div>
          <h2 className="mt-1 font-display text-3xl font-black uppercase text-ink">
            Live Tournament Control Workspace
          </h2>
          <p className="font-mono text-xs text-dim">
            Operate Live Desk scores, configure Structure, manage Broadcast streams, schedule tournaments, and review audit logs.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
          <select
            value={selectedTid}
            onChange={(e) => {
              setSelectedTid(e.target.value)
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

      {/* Selected Tournament Lifecycle Bar (Scheduled -> Live -> Completed) */}
      {structure && (
        <div className="flex flex-wrap items-center justify-between gap-4 border border-white/10 bg-surface/40 px-4 py-3 font-mono text-xs">
          <div className="flex flex-wrap items-center gap-4">
            <div>
              <span className="text-dim uppercase text-[10px] block">Selected Tournament</span>
              <span className="font-bold text-ink">{structure.tournament.name}</span>
            </div>
            <span className="text-white/15">|</span>
            <div>
              <span className="text-dim uppercase text-[10px] block">Format</span>
              <span className="font-bold text-cyan">
                {isBr ? 'Battle Royale' : 'Elimination'} · {structure.tournament.is_solo ? 'Solo' : 'Team'}
              </span>
            </div>
            <span className="text-white/15">|</span>
            <div>
              <span className="text-dim uppercase text-[10px] block">Tournament Status</span>
              <span className={`inline-flex items-center gap-1.5 uppercase ${getBoxFreeStatusTextClass(displayTournamentStatus)}`}>
                {isTournamentLive && <Dot c="bg-live" pulse />}
                {isTournamentPaused && <Dot c="bg-warn" />}
                {displayTournamentStatus}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!isTournamentLive && !isTournamentCompleted && (
              <>
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={() => handleTournamentStatusTransition('Live')}
                  className="border border-live bg-live px-3.5 py-1.5 font-bold uppercase text-void hover:brightness-110 cursor-pointer disabled:opacity-50"
                >
                  {isTournamentPaused ? 'Resume: Live' : 'Set Status: Live (Unlock Live Desk)'}
                </button>
                {!isTournamentPaused ? (
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={() => handleTournamentStatusTransition('Paused')}
                    className="border border-warn/60 px-3 py-1.5 uppercase text-warn hover:bg-warn/10 cursor-pointer disabled:opacity-50"
                  >
                    Set Paused
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={() => handleTournamentStatusTransition('Scheduled')}
                    className="border border-white/20 px-3 py-1.5 uppercase text-dim hover:text-ink cursor-pointer disabled:opacity-50"
                  >
                    Set Scheduled
                  </button>
                )}
              </>
            )}
            {isTournamentLive && (
              <>
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={() => handleTournamentStatusTransition('Paused')}
                  className="border border-warn bg-warn/15 px-3 py-1.5 font-bold uppercase text-warn hover:bg-warn/25 cursor-pointer disabled:opacity-50"
                >
                  Pause Tournament
                </button>
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={() => handleTournamentStatusTransition('Scheduled')}
                  className="border border-white/20 px-3 py-1.5 uppercase text-dim hover:text-ink cursor-pointer disabled:opacity-50"
                >
                  Set Scheduled
                </button>
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={() => handleTournamentStatusTransition('Completed')}
                  className="border border-ok bg-ok px-3.5 py-1.5 font-bold uppercase text-void hover:brightness-110 cursor-pointer disabled:opacity-50"
                >
                  Mark Completed
                </button>
              </>
            )}
            {isTournamentCompleted && (
              <button
                type="button"
                disabled={actionBusy}
                onClick={() => handleTournamentStatusTransition('Live')}
                className="border border-white/20 px-3 py-1.5 uppercase text-dim hover:text-cyan cursor-pointer disabled:opacity-50"
              >
                Reopen Live Status
              </button>
            )}
          </div>
        </div>
      )}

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

      {/* Two-Group Navigation Bar with Clear Left / Right Gap */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-2 font-mono text-xs">
        {/* Left Group: Tournament Management */}
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              ['DESK', 'Live Desk'],
              ['STRUCTURE', 'Structure'],
              ['BROADCAST', 'Broadcast'],
            ] as Array<[DeskSubTab, string]>
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => setSubTab(k)}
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

        {/* Right Group: Builder & Audit */}
        <div className="flex flex-wrap gap-1.5">
          {(
            [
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
      </div>

      {/* SUBTAB 1: LIVE DESK (STRICT SCORE-ONLY MODE, LOCKED UNTIL LIVE) */}
      {subTab === 'DESK' && (
        <Panel className="p-6 space-y-5 font-mono text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
            <div>
              <Hud className="text-cyan">LIVE DESK</Hud>
              <h3 className="mt-1 font-display text-xl font-black uppercase text-ink">
                Live Desk — Active Round Score Updates
              </h3>
            </div>
            {structure && (
              <span className={`uppercase ${getBoxFreeStatusTextClass(displayTournamentStatus)}`}>
                {isTournamentLive ? '● Live Unlocked' : `Locked (${displayTournamentStatus})`}
              </span>
            )}
          </div>

          {!structure ? (
            <div className="border border-dashed border-white/15 bg-void p-10 text-center text-dim">
              Select a Live Tournament above or schedule one in Tournament Builder.
            </div>
          ) : !isTournamentLive ? (
            <div className="border border-dashed border-warn/40 bg-void p-8 text-center space-y-4">
              <Hud className="text-warn block">
                {isTournamentPaused ? 'TOURNAMENT PAUSED — LIVE DESK LOCKED' : 'LIVE DESK LOCKED'}
              </Hud>
              <p className="text-ink/90 max-w-lg mx-auto">
                {isTournamentPaused
                  ? 'This tournament is currently Paused. Public Live tab shows "The match is currently not live". Resume status to Live when play continues.'
                  : displayTournamentStatus === 'Scheduled'
                  ? 'Live Desk is locked while this tournament is Scheduled. Set the tournament status to Live to manage match scores.'
                  : 'Live Desk is locked while this tournament is Completed. Set the tournament status to Live to manage match scores.'}
              </p>
              <button
                type="button"
                disabled={actionBusy}
                onClick={() => handleTournamentStatusTransition('Live')}
                className="border border-live bg-live px-4 py-2 font-bold uppercase text-void hover:brightness-110 cursor-pointer disabled:opacity-50"
              >
                {isTournamentPaused ? 'Resume Tournament: Live →' : 'Set Tournament Status to Live →'}
              </button>
            </div>
          ) : (structure.rounds || []).length === 0 ? (
            <div className="border border-dashed border-white/15 bg-void p-8 text-center space-y-3">
              <p className="text-dim">
                No active rounds configured yet for {structure.tournament.name}. Create rounds in the Structure tab first.
              </p>
              <button
                type="button"
                onClick={() => setSubTab('STRUCTURE')}
                className="border border-cyan px-4 py-2 uppercase text-cyan hover:bg-cyan/10 cursor-pointer"
              >
                Go to Structure →
              </button>
            </div>
          ) : (
            <div className="space-y-5">
              {/* Active Round Switcher */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-dim uppercase text-[10px]">Active Round:</span>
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
                        {r.name}
                      </button>
                    )
                  })}
                </div>
                {activeRound && (
                  <span className={`uppercase text-[11px] ${getBoxFreeStatusTextClass(activeRound.status)}`}>
                    {activeRound.status}
                  </span>
                )}
              </div>

              {/* HIGH-SPEED SOLO-ADMIN LIVE DESK: BATTLE ROYALE */}
              {isBr && roundDraft && activeRound && (
                <BrLiveDeskPanel
                  tournamentId={selectedTid}
                  isSolo={Boolean(structure.tournament.is_solo)}
                  formatConfig={structure.tournament.format_config || {}}
                  round={activeRound}
                  standings={roundDraft.standings}
                  actionBusy={actionBusy}
                  onBusyChange={setActionBusy}
                  onStandingsChange={(nextStandings) =>
                    setRoundDraft((prev) => (prev ? { ...prev, standings: nextStandings } : prev))
                  }
                  onReload={loadSelectedTournament}
                  onMessage={(msg) => setBannerMsg(msg)}
                />
              )}

              {/* LIVE DESK: ELIMINATION */}
              {!isBr && (
                <div className="space-y-4">
                  {activeRoundMatches.length === 0 ? (
                    <div className="border border-dashed border-white/15 bg-void p-8 text-center text-dim">
                      No matches in {activeRound?.name || 'this round'}. Add manual matches in the Structure tab.
                    </div>
                  ) : (
                    activeRoundMatches.map((m) => {
                      const mid = m.match_id || m.id
                      const draft = elimMatchEdits[mid]
                      if (!draft) return null
                      const setDraft = (patch: Partial<typeof draft>) =>
                        setElimMatchEdits({
                          ...elimMatchEdits,
                          [mid]: { ...draft, ...patch },
                        })
                      const nameA = m.participants?.[0]?.team_name || 'TBD'
                      const nameB = m.is_bye ? 'BYE' : m.participants?.[1]?.team_name || 'TBD'

                      // Build rating candidates from both competitors' squad/solo rosters
                      const matchCandidates: RatingCandidatePlayer[] = []
                      const seenCands = new Set<string>()
                      for (const p of m.participants || []) {
                        const isWinPart = Boolean(
                          m.winner_participant_id && p.participant_id === m.winner_participant_id,
                        )
                        const members =
                          p.roster_members && p.roster_members.length > 0
                            ? p.roster_members
                            : [
                                {
                                  user_id: p.user_id,
                                  username: p.username || p.team_name,
                                  display_name: p.team_name || p.username,
                                  kills: 0,
                                },
                              ]
                        for (const rm of members) {
                          if (!rm.user_id || seenCands.has(rm.user_id)) continue
                          seenCands.add(rm.user_id)
                          matchCandidates.push({
                            player_id: rm.user_id,
                            username: rm.username,
                            display_name: rm.display_name || rm.username,
                            team_name: p.team_name,
                            participant_key:
                              p.participant_key || (p.team_id ? `team:${p.team_id}` : `user:${p.user_id}`),
                            is_winner: isWinPart,
                          })
                        }
                      }

                      return (
                        <div key={mid} className="border border-white/15 bg-void p-4 space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2">
                            <span className="font-bold text-cyan">{m.label}</span>
                            <span className={`uppercase text-[11px] ${getBoxFreeStatusTextClass(draft.status)}`}>
                              {m.is_bye ? 'BYE' : draft.status}
                            </span>
                          </div>

                          <div className="grid gap-3 sm:grid-cols-12 items-end">
                            <div className="sm:col-span-3">
                              <span className="block text-dim uppercase text-[10px]">Competitor A</span>
                              <span className="font-display text-base font-bold uppercase text-ink block mt-1">
                                {nameA}
                              </span>
                            </div>
                            <div className="sm:col-span-2">
                              <label className="text-dim uppercase text-[10px]">Score A</label>
                              <input
                                type="number"
                                min="0"
                                value={draft.score_a}
                                onChange={(e) => setDraft({ score_a: Number(e.target.value) || 0 })}
                                className="mt-1 w-full border border-white/15 bg-surface px-2.5 py-1.5 text-ink outline-none"
                              />
                            </div>
                            <div className="sm:col-span-3">
                              <span className="block text-dim uppercase text-[10px]">Competitor B</span>
                              <span className="font-display text-base font-bold uppercase text-ink block mt-1">
                                {nameB}
                              </span>
                            </div>
                            <div className="sm:col-span-2">
                              <label className="text-dim uppercase text-[10px]">Score B</label>
                              <input
                                type="number"
                                min="0"
                                disabled={m.is_bye}
                                value={draft.score_b}
                                onChange={(e) => setDraft({ score_b: Number(e.target.value) || 0 })}
                                className="mt-1 w-full border border-white/15 bg-surface px-2.5 py-1.5 text-ink outline-none disabled:opacity-50"
                              />
                            </div>
                            <div className="sm:col-span-2 flex justify-end">
                              <button
                                type="button"
                                disabled={actionBusy || m.is_bye}
                                onClick={() => handleSaveElimLiveScores(mid)}
                                className="w-full border border-cyan bg-cyan px-3 py-2 font-bold uppercase text-void hover:brightness-110 cursor-pointer disabled:opacity-50"
                              >
                                Save &amp; Broadcast
                              </button>
                            </div>
                          </div>

                          {!m.is_bye && (
                            <div className="grid gap-3 sm:grid-cols-3 pt-1 border-t border-white/5 items-end">
                              <div>
                                <label className="text-dim uppercase text-[10px]">Match Status</label>
                                <select
                                  value={draft.status}
                                  onChange={(e) => setDraft({ status: e.target.value })}
                                  className="mt-1 w-full border border-white/15 bg-surface px-2 py-1.5 text-ink outline-none"
                                >
                                  <option value="Scheduled">Scheduled</option>
                                  <option value="Live">Live</option>
                                  <option value="Completed">Completed</option>
                                </select>
                              </div>
                              <div>
                                <label className="text-dim uppercase text-[10px]">Match Winner</label>
                                <select
                                  value={draft.winner_id}
                                  onChange={(e) => setDraft({ winner_id: e.target.value })}
                                  className="mt-1 w-full border border-white/15 bg-surface px-2 py-1.5 text-ink outline-none"
                                >
                                  <option value="">— Pending —</option>
                                  {draft.competitor_a_id && <option value={draft.competitor_a_id}>{nameA}</option>}
                                  {draft.competitor_b_id && <option value={draft.competitor_b_id}>{nameB}</option>}
                                </select>
                              </div>
                              <label className="flex items-center gap-2 pb-1.5 text-[11px] text-ink cursor-pointer">
                                <input
                                  type="checkbox"
                                  disabled={!draft.winner_id}
                                  checked={Boolean(draft.crown_champion)}
                                  onChange={(e) => setDraft({ crown_champion: e.target.checked })}
                                  className="accent-ok cursor-pointer disabled:opacity-40"
                                />
                                <span>Crown Winner as Tournament Champion</span>
                              </label>
                            </div>
                          )}

                          {!m.is_bye && (
                            <PostMatchRatingAwardPanel
                              tournamentId={selectedTid}
                              format="elimination"
                              formatConfig={structure.tournament.format_config || {}}
                              roundId={m.round_id}
                              matchId={mid}
                              contextLabel={m.label || `Match ${m.match_number}`}
                              isCompleted={(m.status || '').toLowerCase() === 'completed'}
                              candidates={matchCandidates}
                              onAwardSuccess={(text) => {
                                setBannerMsg({ kind: 'ok', text })
                                loadSelectedTournament()
                              }}
                              onAwardError={(text) => setBannerMsg({ kind: 'err', text })}
                            />
                          )}
                        </div>
                      )
                    })
                  )}
                </div>
              )}
            </div>
          )}
        </Panel>
      )}

      {/* SUBTAB 2: STANDALONE STRUCTURE WORKSPACE */}
      {subTab === 'STRUCTURE' && (
        <div className="space-y-6 font-mono text-xs">
          {!structure ? (
            <Panel className="p-8 text-center text-dim">
              Select a scheduled or live tournament above to inspect participants and configure its structure.
            </Panel>
          ) : (
            <>
              {/* Tournament Summary & Inherited Registered Participants */}
              <Panel className="p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3">
                  <div>
                    <Hud className="text-cyan">TOURNAMENT STRUCTURE &amp; INHERITED ROSTER</Hud>
                    <h3 className="mt-1 font-display text-xl font-black uppercase text-ink">
                      {structure.tournament.name} — {isBr ? 'Battle Royale' : 'Elimination'}
                    </h3>
                  </div>
                  <div className="text-right">
                    <span className="text-dim uppercase text-[10px] block">Competition Format (Locked)</span>
                    <span className="font-bold text-cyan uppercase">
                      {isBr ? 'Battle Royale' : 'Elimination'} · {structure.tournament.is_solo ? 'Solo Players' : 'Teams'}
                    </span>
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between text-dim uppercase text-[10px]">
                    <span>
                      Inherited Registered {structure.tournament.is_solo ? 'Players' : 'Teams'} (
                      {inheritedParticipants.length})
                    </span>
                  </div>
                  {inheritedParticipants.length === 0 ? (
                    <div className="border border-dashed border-white/10 bg-void p-4 text-dim">
                      No confirmed participants found on parent tournament.
                    </div>
                  ) : (
                    <div className="flex flex-wrap gap-1.5 max-h-40 overflow-y-auto border border-white/10 bg-void p-3">
                      {inheritedParticipants.map((p) => {
                        const members = p.roster_members || []
                        return (
                          <div
                            key={p.participant_key}
                            className="border border-white/10 bg-surface px-2.5 py-1.5 text-[11px] text-ink"
                          >
                            <span className="font-bold">{p.team_name}</span>
                            {p.is_solo && p.username && p.username !== p.team_name && (
                              <span className="ml-1 text-dim">({p.username})</span>
                            )}
                            {!p.is_solo && members.length > 0 && (
                              <span className="ml-1.5 text-[10px] text-dim">
                                [{members.map((m) => `@${m.username}`).join(', ')}]
                              </span>
                            )}
                          </div>
                        )
                      })}
                    </div>
                  )}
                </div>
              </Panel>

              {/* Pre-Configured Match Scoring & Website Leaderboard Rating Rules */}
              <Panel className="p-5 space-y-4">
                <div className="border-b border-white/10 pb-3">
                  <Hud className="text-ok">TOURNAMENT RULES &amp; LEADERBOARD RATING PRESETS</Hud>
                  <h4 className="mt-1 font-display text-lg font-black uppercase text-ink">
                    Pre-Configured Scoring &amp; Website Leaderboard Rating Presets
                  </h4>
                  <p className="text-dim mt-0.5">
                    Configure scoring weights and default Website Leaderboard Rating deltas once here; Live Desk uses them automatically.
                  </p>
                </div>

                <form onSubmit={handleSaveRules} className="space-y-4">
                  {isBr && (
                    <div className="grid gap-4 sm:grid-cols-12">
                      <div className="sm:col-span-2">
                        <label className="text-dim uppercase text-[10px]">Points / Kill</label>
                        <input
                          type="number"
                          min="0"
                          step="0.5"
                          value={rulesDraft.points_per_kill}
                          onChange={(e) =>
                            setRulesDraft({ ...rulesDraft, points_per_kill: Number(e.target.value) })
                          }
                          className="mt-1 w-full border border-white/15 bg-void px-2.5 py-2 text-ink outline-none"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="text-dim uppercase text-[10px]">Points / Zone</label>
                        <input
                          type="number"
                          min="0"
                          step="0.5"
                          value={rulesDraft.points_per_zone}
                          onChange={(e) =>
                            setRulesDraft({ ...rulesDraft, points_per_zone: Number(e.target.value) })
                          }
                          className="mt-1 w-full border border-white/15 bg-void px-2.5 py-2 text-ink outline-none"
                        />
                      </div>
                      <div className="sm:col-span-3">
                        <label className="text-dim uppercase text-[10px]">Quick Bonus Presets</label>
                        <input
                          value={rulesDraft.quick_bonus_presets_csv}
                          onChange={(e) =>
                            setRulesDraft({ ...rulesDraft, quick_bonus_presets_csv: e.target.value })
                          }
                          placeholder="1, 2, 4, 5, 10"
                          className="mt-1 w-full border border-white/15 bg-void px-2.5 py-2 text-ink outline-none"
                        />
                      </div>
                      <div className="sm:col-span-5">
                        <label className="text-dim uppercase text-[10px]">
                          Placement Points Table (Rank -&gt; Pts JSON)
                        </label>
                        <textarea
                          rows={2}
                          value={rulesDraft.points_table_json}
                          onChange={(e) =>
                            setRulesDraft({ ...rulesDraft, points_table_json: e.target.value })
                          }
                          className="mt-1 w-full border border-white/15 bg-void px-2.5 py-1.5 text-ink outline-none"
                        />
                      </div>
                    </div>
                  )}

                  <div className="grid gap-4 sm:grid-cols-4 items-end border-t border-white/10 pt-3">
                    <div>
                      <label className="text-dim uppercase text-[10px]">Winner +Rating (Global)</label>
                      <input
                        type="number"
                        min="1"
                        value={rulesDraft.winner_rating_delta}
                        onChange={(e) =>
                          setRulesDraft({
                            ...rulesDraft,
                            winner_rating_delta: Math.max(1, parseInt(e.target.value, 10) || 1),
                          })
                        }
                        className="mt-1 w-full border border-white/15 bg-void px-2.5 py-2 text-ink outline-none"
                      />
                    </div>
                    <div>
                      <label className="text-dim uppercase text-[10px]">MVP +Rating (Global)</label>
                      <input
                        type="number"
                        min="1"
                        value={rulesDraft.mvp_rating_delta}
                        onChange={(e) =>
                          setRulesDraft({
                            ...rulesDraft,
                            mvp_rating_delta: Math.max(1, parseInt(e.target.value, 10) || 1),
                          })
                        }
                        className="mt-1 w-full border border-white/15 bg-void px-2.5 py-2 text-ink outline-none"
                      />
                    </div>
                    <div>
                      <label className="text-dim uppercase text-[10px]">Most Kills +Rating</label>
                      <input
                        type="number"
                        min="1"
                        value={rulesDraft.most_kills_rating_delta}
                        onChange={(e) =>
                          setRulesDraft({
                            ...rulesDraft,
                            most_kills_rating_delta: Math.max(1, parseInt(e.target.value, 10) || 1),
                          })
                        }
                        className="mt-1 w-full border border-white/15 bg-void px-2.5 py-2 text-ink outline-none"
                      />
                    </div>
                    <div className="flex justify-end">
                      <button
                        type="submit"
                        disabled={actionBusy}
                        className="w-full border border-ok bg-ok px-4 py-2 font-bold uppercase text-void hover:brightness-110 cursor-pointer disabled:opacity-50"
                      >
                        Save Scoring &amp; Rating Rules
                      </button>
                    </div>
                  </div>
                </form>
              </Panel>

              {/* Format-Specific Structure Builder */}
              {isBr ? (
                <Panel className="p-5 space-y-5">
                  <div className="border-b border-white/10 pb-3">
                    <Hud className="text-cyan">BATTLE ROYALE — ROUNDS SETUP (NO SUB-MATCHES)</Hud>
                    <h4 className="mt-1 font-display text-lg font-black uppercase text-ink">
                      Configure Lobby Rounds &amp; Participant Assignments
                    </h4>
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

                  {(structure.rounds || []).length === 0 ? (
                    <div className="border border-dashed border-white/15 bg-void p-8 text-center text-dim">
                      No rounds created yet. Add Round 1 above to assign inherited {structure.tournament.is_solo ? 'players' : 'teams'}.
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
                        <div className="space-y-4">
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

                          {(inheritedParticipants.length > 0 || previousRoundWinners.length > 0) && (
                            <div className="border border-white/10 bg-void/40 p-3 space-y-3">
                              {previousRoundWinners.length > 0 && (
                                <div className="border border-ok/30 bg-ok/5 p-3 space-y-2">
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <span className="text-ok font-bold uppercase text-[10px]">
                                      Previous Round Winners / Qualified ({previousRoundWinners.length})
                                    </span>
                                    <button
                                      type="button"
                                      onClick={handleAssignPreviousWinnersToBrRound}
                                      className="border border-ok bg-ok px-2.5 py-1 font-bold uppercase text-[10px] text-void hover:brightness-110 cursor-pointer"
                                    >
                                      + Add All Qualified to {roundDraft.name}
                                    </button>
                                  </div>
                                  <div className="flex flex-wrap gap-1.5">
                                    {previousRoundWinners.map((pw) => {
                                      const checked = roundDraft.participant_keys.includes(pw.participant_key)
                                      return (
                                        <button
                                          key={`${pw.source_round_id}-${pw.participant_key}`}
                                          type="button"
                                          onClick={() => handleToggleRoundParticipant(pw.participant_key)}
                                          className={`border px-2 py-1 text-[11px] cursor-pointer ${
                                            checked
                                              ? 'border-ok bg-ok/20 text-ok font-bold'
                                              : 'border-white/15 bg-surface text-ink hover:border-ok/60'
                                          }`}
                                        >
                                          {checked ? '✓ ' : '+ '}
                                          {pw.team_name} ({pw.source_round_name}
                                          {pw.rank ? ` #${pw.rank}` : ''})
                                        </button>
                                      )
                                    })}
                                  </div>
                                </div>
                              )}

                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="text-dim uppercase text-[10px]">
                                  Round Lobby Roster ({roundDraft.participant_keys.length} / {inheritedParticipants.length}{' '}
                                  Selected)
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setRoundDraft({
                                      ...roundDraft,
                                      participant_keys: inheritedParticipants.map((p) => p.participant_key),
                                    })
                                  }
                                  className="text-cyan hover:underline uppercase text-[10px] cursor-pointer"
                                >
                                  Select All Inherited
                                </button>
                              </div>
                              <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto">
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
                              onClick={handleSaveRoundStructure}
                              className="border border-cyan bg-cyan px-4 py-2 font-bold uppercase text-void hover:brightness-110 cursor-pointer disabled:opacity-50"
                            >
                              Save Round Structure
                            </button>
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </Panel>
              ) : (
                <div className="space-y-6">
                  <Panel className="p-5 space-y-5">
                    <div className="border-b border-white/10 pb-3">
                      <Hud className="text-cyan">ELIMINATION — 100% MANUAL ROUNDS &amp; 2-SLOT MATCHUPS</Hud>
                      <h4 className="mt-1 font-display text-lg font-black uppercase text-ink">
                        Manual Bracket Rounds &amp; Head-to-Head Matchups
                      </h4>
                    </div>

                    {/* Add Round */}
                    <div className="flex flex-wrap items-end gap-2 border border-white/10 bg-void/60 p-3">
                      <div className="flex-1 min-w-[200px]">
                        <label className="text-dim uppercase text-[10px]">New Round Name</label>
                        <input
                          value={newRoundName}
                          onChange={(e) => setNewRoundName(e.target.value)}
                          placeholder={`e.g. Qualifiers 1, Semi-finals, Final`}
                          className="mt-1 w-full border border-white/15 bg-surface px-2.5 py-2 text-ink outline-none"
                        />
                      </div>
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={() => handleCreateRound(false)}
                        className="border border-cyan bg-cyan px-4 py-2 font-bold uppercase text-void hover:brightness-110 cursor-pointer disabled:opacity-50"
                      >
                        + Add Round
                      </button>
                    </div>

                    {(structure.rounds || []).length === 0 ? (
                      <div className="border border-dashed border-white/15 bg-void p-8 text-center text-dim">
                        No Elimination rounds yet. Create your first manual Round above.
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
                                  onClick={handleSaveRoundStructure}
                                  className="border border-cyan px-3 py-1.5 uppercase text-cyan hover:bg-cyan/10 cursor-pointer"
                                >
                                  Save Round
                                </button>
                              </div>

                              <div className="flex flex-wrap gap-2">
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

                            {/* Dynamic Previous Round Winners Pool */}
                            {previousRoundWinners.length > 0 && (
                              <div className="border border-ok/30 bg-ok/5 p-3 space-y-2">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <span className="text-ok font-bold uppercase text-[10px]">
                                    Previous Round Winners Pool ({previousRoundWinners.length}) — Click to Fill Competitor A / B
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setNewElimMatch({
                                        ...newElimMatch,
                                        competitor_a_id: '',
                                        competitor_b_id: '',
                                      })
                                    }
                                    className="text-[10px] uppercase text-dim hover:text-ink cursor-pointer"
                                  >
                                    Clear Match Draft
                                  </button>
                                </div>
                                <div className="flex flex-wrap gap-1.5">
                                  {previousRoundWinners.map((pw) => {
                                    const pickedA = newElimMatch.competitor_a_id === pw.participant_key
                                    const pickedB = newElimMatch.competitor_b_id === pw.participant_key
                                    return (
                                      <button
                                        key={`${pw.source_round_id}-${pw.source_match_id || ''}-${pw.participant_key}`}
                                        type="button"
                                        onClick={() => {
                                          if (!newElimMatch.competitor_a_id) {
                                            setNewElimMatch({
                                              ...newElimMatch,
                                              competitor_a_id: pw.participant_key,
                                            })
                                          } else if (
                                            !newElimMatch.is_bye &&
                                            newElimMatch.competitor_a_id !== pw.participant_key &&
                                            !newElimMatch.competitor_b_id
                                          ) {
                                            setNewElimMatch({
                                              ...newElimMatch,
                                              competitor_b_id: pw.participant_key,
                                            })
                                          } else if (newElimMatch.competitor_a_id === pw.participant_key) {
                                            setNewElimMatch({ ...newElimMatch, competitor_a_id: '' })
                                          } else if (newElimMatch.competitor_b_id === pw.participant_key) {
                                            setNewElimMatch({ ...newElimMatch, competitor_b_id: '' })
                                          }
                                        }}
                                        className={`border px-2.5 py-1 text-[11px] cursor-pointer ${
                                          pickedA || pickedB
                                            ? 'border-ok bg-ok/20 text-ok font-bold'
                                            : 'border-white/15 bg-surface text-ink hover:border-ok/60'
                                        }`}
                                      >
                                        {pickedA ? '[A] ' : pickedB ? '[B] ' : '+ '}
                                        {pw.team_name} ({pw.source_round_name}
                                        {pw.source_match_label ? ` · ${pw.source_match_label}` : ''})
                                      </button>
                                    )
                                  })}
                                </div>
                              </div>
                            )}

                            {/* Add 2-Slot Match Form */}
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
                                  {previousRoundWinners.length > 0 && (
                                    <optgroup label="★ Previous Round Winners">
                                      {previousRoundWinners.map((pw) => (
                                        <option key={`pw-a-${pw.participant_key}`} value={pw.participant_key}>
                                          {pw.team_name} ({pw.source_round_name})
                                        </option>
                                      ))}
                                    </optgroup>
                                  )}
                                  <optgroup label="All Inherited Roster">
                                    {inheritedParticipants.map((p) => (
                                      <option key={p.participant_key} value={p.participant_key}>
                                        {p.team_name} ({p.username})
                                      </option>
                                    ))}
                                  </optgroup>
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
                                  {previousRoundWinners.length > 0 && (
                                    <optgroup label="★ Previous Round Winners">
                                      {previousRoundWinners.map((pw) => (
                                        <option key={`pw-b-${pw.participant_key}`} value={pw.participant_key}>
                                          {pw.team_name} ({pw.source_round_name})
                                        </option>
                                      ))}
                                    </optgroup>
                                  )}
                                  <optgroup label="All Inherited Roster">
                                    {inheritedParticipants.map((p) => (
                                      <option key={p.participant_key} value={p.participant_key}>
                                        {p.team_name} ({p.username})
                                      </option>
                                    ))}
                                  </optgroup>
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

                            {activeRoundMatches.length === 0 ? (
                              <div className="border border-dashed border-white/15 bg-void p-6 text-center text-dim">
                                No matches inside {activeRound.name} yet. Manually add Match 1 above.
                              </div>
                            ) : (
                              <div className="space-y-3">
                                {activeRoundMatches.map((m) => {
                                  const mid = m.match_id || m.id
                                  const draft = elimMatchEdits[mid]
                                  if (!draft) return null
                                  const setDraft = (patch: Partial<typeof draft>) =>
                                    setElimMatchEdits({
                                      ...elimMatchEdits,
                                      [mid]: { ...draft, ...patch },
                                    })

                                  return (
                                    <div key={mid} className="border border-white/15 bg-void p-4 space-y-3">
                                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2">
                                        <span className="font-bold text-cyan">{m.label}</span>
                                        <button
                                          type="button"
                                          disabled={actionBusy}
                                          onClick={() => handleDeleteElimMatch(mid)}
                                          className="border border-live/40 px-2.5 py-1 uppercase text-live hover:bg-live/10 cursor-pointer"
                                        >
                                          Delete Match
                                        </button>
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
                                            {previousRoundWinners.length > 0 && (
                                              <optgroup label="★ Previous Round Winners">
                                                {previousRoundWinners.map((pw) => (
                                                  <option key={`ed-pw-a-${pw.participant_key}`} value={pw.participant_key}>
                                                    {pw.team_name} ({pw.source_round_name})
                                                  </option>
                                                ))}
                                              </optgroup>
                                            )}
                                            <optgroup label="All Inherited Roster">
                                              {inheritedParticipants.map((p) => (
                                                <option key={p.participant_key} value={p.participant_key}>
                                                  {p.team_name}
                                                </option>
                                              ))}
                                            </optgroup>
                                          </select>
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
                                            {previousRoundWinners.length > 0 && (
                                              <optgroup label="★ Previous Round Winners">
                                                {previousRoundWinners.map((pw) => (
                                                  <option key={`ed-pw-b-${pw.participant_key}`} value={pw.participant_key}>
                                                    {pw.team_name} ({pw.source_round_name})
                                                  </option>
                                                ))}
                                              </optgroup>
                                            )}
                                            <optgroup label="All Inherited Roster">
                                              {inheritedParticipants.map((p) => (
                                                <option key={p.participant_key} value={p.participant_key}>
                                                  {p.team_name}
                                                </option>
                                              ))}
                                            </optgroup>
                                          </select>
                                        </div>
                                        <div className="sm:col-span-2">
                                          <label className="text-dim uppercase text-[10px]">Match Label</label>
                                          <input
                                            value={draft.label}
                                            onChange={(e) => setDraft({ label: e.target.value })}
                                            className="mt-1 w-full border border-white/15 bg-surface px-2 py-1.5 text-ink outline-none"
                                          />
                                        </div>
                                        <div className="sm:col-span-2">
                                          <label className="text-dim uppercase text-[10px]">Room ID</label>
                                          <input
                                            value={draft.room_id}
                                            onChange={(e) => setDraft({ room_id: e.target.value })}
                                            placeholder="Optional"
                                            className="mt-1 w-full border border-white/15 bg-surface px-2 py-1.5 text-ink outline-none"
                                          />
                                        </div>
                                        <div className="sm:col-span-2 flex justify-end">
                                          <button
                                            type="button"
                                            disabled={actionBusy}
                                            onClick={() => handleSaveElimMatchStructure(mid)}
                                            className="w-full border border-cyan bg-cyan px-3 py-1.5 font-bold uppercase text-void hover:brightness-110 cursor-pointer disabled:opacity-50"
                                          >
                                            Save Pair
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
                </div>
              )}

              {/* Standings & Unique User ID Prize Payout Handoff (kept outside Live Desk) */}
              {(structure.tournament.champion || standings.length > 0) && (
                <Panel className="p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3">
                    <div>
                      <h3 className="font-display text-lg font-black uppercase text-ok">
                        Standings &amp; One-Click Prize Payout Handoff
                      </h3>
                      <p className="text-dim">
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
                        className="border border-ok bg-ok px-4 py-2 font-bold uppercase text-void hover:brightness-110 cursor-pointer"
                      >
                        Pay Champion ({structure.tournament.champion.user_id}) →
                      </button>
                    )}
                  </div>

                  {standings.length > 0 && (
                    <div className="overflow-x-auto border border-white/10 bg-void">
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
            </>
          )}
        </div>
      )}

      {/* SUBTAB 3: STANDALONE BROADCAST PANEL (YOUTUBE ONLY, ZERO OBS) */}
      {subTab === 'BROADCAST' && (
        <Panel className="p-6 space-y-5 font-mono text-xs max-w-2xl">
          <div className="border-b border-white/10 pb-3">
            <Hud className="text-cyan">STANDALONE BROADCAST</Hud>
            <h3 className="mt-1 font-display text-xl font-black uppercase text-ink">
              YouTube Live Broadcast Configuration
            </h3>
            <p className="text-dim">
              Configure the live YouTube stream link and playback state for the selected tournament. Updates synchronize immediately to the public view.
            </p>
          </div>

          <form onSubmit={handleSaveBroadcast} className="space-y-4">
            <div>
              <label className="text-dim uppercase text-[10px]">Target Live Tournament</label>
              <select
                value={selectedTid}
                onChange={(e) => setSelectedTid(e.target.value)}
                className="mt-1 w-full border border-white/15 bg-void p-2.5 text-ink outline-none"
              >
                <option value="">
                  {liveTournaments.length > 0 ? '— Select Live Tournament —' : '— No Scheduled Live Tournaments —'}
                </option>
                {liveTournaments.map((t) => (
                  <option key={t.tournament_id} value={t.tournament_id}>
                    {t.name} ({t.game})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="text-dim uppercase text-[10px]">Live YouTube Link</label>
              <input
                value={bcastForm.youtube_url}
                onChange={(e) => setBcastForm({ ...bcastForm, youtube_url: e.target.value })}
                placeholder="https://www.youtube.com/watch?v=... or https://www.youtube.com/live/..."
                className="mt-1 w-full border border-white/15 bg-void p-2.5 text-ink outline-none"
              />
            </div>

            <div>
              <label className="text-dim uppercase text-[10px]">Stream Status</label>
              <select
                value={bcastForm.stream_status}
                onChange={(e) =>
                  setBcastForm({ ...bcastForm, stream_status: e.target.value as EngineStreamStatus })
                }
                className="mt-1 w-full border border-white/15 bg-void p-2.5 text-ink outline-none"
              >
                <option value="not_started">Not Started</option>
                <option value="live">Live</option>
                <option value="paused">Paused</option>
              </select>
            </div>

            <button
              type="submit"
              disabled={actionBusy || !selectedTid}
              className="border border-cyan bg-cyan px-5 py-2.5 font-bold uppercase text-void hover:brightness-110 cursor-pointer disabled:opacity-50"
            >
              Save Broadcast Config
            </button>
          </form>
        </Panel>
      )}

      {/* SUBTAB 4: LIVE TOURNAMENT BUILDER */}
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

              {builderForm.format === 'battle_royale' && (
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
                      <label className="text-dim uppercase text-[10px]">Points Per Zone</label>
                      <input
                        type="number"
                        min="0"
                        step="0.5"
                        value={builderForm.points_per_zone}
                        onChange={(e) => setBuilderForm({ ...builderForm, points_per_zone: Number(e.target.value) })}
                        className="mt-1 w-full border border-white/15 bg-void p-2.5 text-ink outline-none"
                      />
                    </div>
                    <div>
                      <label className="text-dim uppercase text-[10px]">Quick Bonus Presets</label>
                      <input
                        value={builderForm.quick_bonus_presets_csv}
                        onChange={(e) =>
                          setBuilderForm({ ...builderForm, quick_bonus_presets_csv: e.target.value })
                        }
                        placeholder="1, 2, 4, 5, 10"
                        className="mt-1 w-full border border-white/15 bg-void p-2.5 text-ink outline-none"
                      />
                    </div>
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
              )}

              <div className="space-y-2 border-t border-white/10 pt-4">
                <span className="block text-ok uppercase text-[10px] font-bold">
                  Pre-Configured Website Leaderboard Rating Presets (Both Formats)
                </span>
                <div className="grid gap-4 sm:grid-cols-3">
                  <div>
                    <label className="text-dim uppercase text-[10px]">Winner +Rating</label>
                    <input
                      type="number"
                      min="1"
                      value={builderForm.winner_rating_delta}
                      onChange={(e) =>
                        setBuilderForm({
                          ...builderForm,
                          winner_rating_delta: Math.max(1, parseInt(e.target.value, 10) || 1),
                        })
                      }
                      className="mt-1 w-full border border-white/15 bg-void p-2.5 text-ink outline-none"
                    />
                  </div>
                  <div>
                    <label className="text-dim uppercase text-[10px]">MVP +Rating</label>
                    <input
                      type="number"
                      min="1"
                      value={builderForm.mvp_rating_delta}
                      onChange={(e) =>
                        setBuilderForm({
                          ...builderForm,
                          mvp_rating_delta: Math.max(1, parseInt(e.target.value, 10) || 1),
                        })
                      }
                      className="mt-1 w-full border border-white/15 bg-void p-2.5 text-ink outline-none"
                    />
                  </div>
                  <div>
                    <label className="text-dim uppercase text-[10px]">Most Kills +Rating</label>
                    <input
                      type="number"
                      min="1"
                      value={builderForm.most_kills_rating_delta}
                      onChange={(e) =>
                        setBuilderForm({
                          ...builderForm,
                          most_kills_rating_delta: Math.max(1, parseInt(e.target.value, 10) || 1),
                        })
                      }
                      className="mt-1 w-full border border-white/15 bg-void p-2.5 text-ink outline-none"
                    />
                  </div>
                </div>
              </div>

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
    </div>
  )
}
