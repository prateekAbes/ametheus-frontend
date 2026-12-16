import { useState, useMemo, useEffect, useCallback } from 'react'
import { Link } from 'react-router'
import type { LiveTournamentItem } from './types'
import { LiveBroadcast } from './LiveBroadcast'
import { MyMatchPanel } from './MyMatchPanel'
import { MatchInspectModal } from './MatchInspectModal'
import { Dot } from '../ui'
import { useAuthContext } from '../../context/AuthContext'
import { useTournamentLiveSync } from '../../hooks/useTournamentLiveSync'
import {
  fetchMyTournamentMatches,
  fetchTournamentStructureEngine,
  type EngineChampion,
  type EngineMatch,
  type EngineRound,
  type EngineStructureResponse,
} from '../../services/tournamentEngine'
import { formatParticipationMode } from './liveTournamentHelpers'

interface LiveTournamentDetailProps {
  tournament: LiveTournamentItem
  onBack?: () => void
}

const DETAIL_TABS = ['LIVE', 'MATCH DATA', 'HISTORY', 'RULES'] as const
type DetailTab = (typeof DETAIL_TABS)[number]

function getBoxFreeStatusColor(status: string): string {
  const s = (status || '').toLowerCase()
  if (s === 'live') return 'text-live font-bold'
  if (s === 'paused') return 'text-warn font-bold'
  if (s === 'approved' || s === 'completed') return 'text-ok font-bold'
  if (s === 'check-in' || s === 'ready') return 'text-cyan font-bold'
  return 'text-dim'
}

export function LiveTournamentDetail({ tournament, onBack }: LiveTournamentDetailProps) {
  const { isSignedIn } = useAuthContext()
  const [engineStructure, setEngineStructure] = useState<EngineStructureResponse | null>(null)
  const [myMatches, setMyMatches] = useState<EngineMatch[]>([])
  const [inspectedMatch, setInspectedMatch] = useState<EngineMatch | null>(null)
  const [activeTab, setActiveTab] = useState<DetailTab>('LIVE')
  const [matchDataRoundId, setMatchDataRoundId] = useState<string>('')
  const [historyRoundId, setHistoryRoundId] = useState<string>('')
  const [liveBrRoundId, setLiveBrRoundId] = useState<string>('')

  const tournamentKey =
    engineStructure?.tournament.tournament_id || tournament.id || tournament.slug

  const syncEngineData = useCallback(async () => {
    const idOrSlug = tournament.slug || tournament.id
    if (!idOrSlug) return
    try {
      const struct = await fetchTournamentStructureEngine(idOrSlug)
      setEngineStructure(struct)
    } catch {
      // Non-fatal fallback
    }
    if (isSignedIn) {
      fetchMyTournamentMatches(idOrSlug)
        .then((res) => setMyMatches(Array.isArray(res?.matches) ? res.matches : []))
        .catch(() => setMyMatches([]))
    } else {
      setMyMatches([])
    }
  }, [tournament.id, tournament.slug, isSignedIn])

  useEffect(() => {
    syncEngineData()
  }, [syncEngineData])

  useTournamentLiveSync(tournamentKey, syncEngineData, true)

  const engineTour = engineStructure?.tournament
  const engineMatches = engineStructure?.matches || []
  const engineRounds = engineStructure?.rounds || []

  const isBattleRoyale =
    engineTour?.format === 'battle_royale' || tournament.competitionFormat === 'BATTLE_ROYALE'
  const isSolo =
    (engineTour ? engineTour.team_size === 1 : false) || tournament.participantFormat === 'SOLO'

  // Strict operational status normalization (Scheduled / Live / Paused / Completed — NEVER Registration Open/Closed)
  const effectiveStatus = useMemo(() => {
    const raw = (engineTour?.status || tournament.lifecycleStatus || 'scheduled').toLowerCase()
    if (raw === 'live' || raw === 'ongoing' || raw === 'in_progress') return 'live'
    if (raw === 'paused' || raw === 'pause' || raw === 'on_hold' || raw === 'frozen') return 'paused'
    if (raw === 'completed' || raw === 'concluded' || raw === 'finished') return 'completed'
    return 'scheduled'
  }, [engineTour?.status, tournament.lifecycleStatus])

  const isLive = Boolean(engineTour?.is_live || effectiveStatus === 'live')
  const isPaused = effectiveStatus === 'paused'
  const isCompleted = effectiveStatus === 'completed'

  const participationFormatLabel = useMemo(
    () =>
      formatParticipationMode(
        tournament.participationModeRaw ?? (tournament as any).participation_mode,
      ) || (isSolo ? 'Solo' : 'Team'),
    [tournament, isSolo],
  )

  const totalTeams =
    engineTour?.registration_capacity ?? tournament.maxTeamsRaw ?? tournament.maxTeams
  const registeredCount =
    engineTour?.registered_teams_count ??
    engineTour?.confirmed_teams ??
    engineTour?.registered_teams ??
    tournament.confirmedTeamsRaw ??
    tournament.confirmedTeams ??
    tournament.registeredTeams

  const sortedRounds: EngineRound[] = useMemo(
    () => [...engineRounds].sort((a, b) => (a.round_number || 0) - (b.round_number || 0)),
    [engineRounds],
  )

  const matchesByRound = useMemo(() => {
    const map = new Map<string, EngineMatch[]>()
    for (const m of engineMatches) {
      const list = map.get(m.round_id) || []
      list.push(m)
      map.set(m.round_id, list)
    }
    for (const [k, list] of map.entries()) {
      map.set(
        k,
        [...list].sort((a, b) => (a.match_number || 0) - (b.match_number || 0)),
      )
    }
    return map
  }, [engineMatches])

  // Active live items for Tab 1 (LIVE)
  const activeLiveMatches = useMemo(
    () =>
      engineMatches
        .filter((m) => (m.status || '').toLowerCase() === 'live')
        .sort((a, b) => (a.match_number || 0) - (b.match_number || 0)),
    [engineMatches],
  )

  const activeLiveBrRounds = useMemo(
    () => sortedRounds.filter((r) => (r.status || '').toLowerCase() === 'live'),
    [sortedRounds],
  )

  const hasActiveLive = isLive && (isBattleRoyale ? activeLiveBrRounds.length > 0 : activeLiveMatches.length > 0)

  // Default selected Live BR round
  useEffect(() => {
    if (activeLiveBrRounds.length === 0) {
      setLiveBrRoundId('')
      return
    }
    setLiveBrRoundId((prev) =>
      prev && activeLiveBrRounds.some((r) => (r.round_id || r.id) === prev)
        ? prev
        : activeLiveBrRounds[0].round_id || activeLiveBrRounds[0].id,
    )
  }, [activeLiveBrRounds])

  const selectedLiveBrRound = useMemo(
    () =>
      activeLiveBrRounds.find((r) => (r.round_id || r.id) === liveBrRoundId) ||
      activeLiveBrRounds[0] ||
      null,
    [activeLiveBrRounds, liveBrRoundId],
  )

  // Default selected created round for Tab 2 (MATCH DATA — progressive visibility)
  useEffect(() => {
    if (sortedRounds.length === 0) {
      setMatchDataRoundId('')
      return
    }
    setMatchDataRoundId((prev) => {
      if (prev && sortedRounds.some((r) => (r.round_id || r.id) === prev)) return prev
      const current =
        sortedRounds.find((r) => (r.status || '').toLowerCase() === 'live') ||
        sortedRounds[sortedRounds.length - 1]
      return current.round_id || current.id
    })
  }, [sortedRounds])

  const selectedMatchDataRound = useMemo(
    () =>
      sortedRounds.find((r) => (r.round_id || r.id) === matchDataRoundId) ||
      sortedRounds[0] ||
      null,
    [sortedRounds, matchDataRoundId],
  )

  // Completed rounds for Tab 3 (HISTORY)
  const completedRounds = useMemo(
    () =>
      sortedRounds.filter((r) => {
        if (r.is_completed) return true
        const st = (r.status || '').toLowerCase()
        if (st === 'completed') return true
        if (!isBattleRoyale) {
          const ms = matchesByRound.get(r.round_id || r.id) || r.matches || []
          return (
            ms.length > 0 &&
            ms.every((m) => ['completed', 'approved'].includes((m.status || '').toLowerCase()))
          )
        }
        return false
      }),
    [sortedRounds, isBattleRoyale, matchesByRound],
  )

  useEffect(() => {
    if (completedRounds.length === 0) {
      setHistoryRoundId('')
      return
    }
    setHistoryRoundId((prev) => {
      if (prev && completedRounds.some((r) => (r.round_id || r.id) === prev)) return prev
      return completedRounds[0].round_id || completedRounds[0].id
    })
  }, [completedRounds])

  const selectedHistoryRound = useMemo(
    () =>
      completedRounds.find((r) => (r.round_id || r.id) === historyRoundId) ||
      completedRounds[0] ||
      null,
    [completedRounds, historyRoundId],
  )

  const effectiveChampion = (engineTour?.champion ||
    tournament.champion) as EngineChampion | null | undefined
  const streamUrl =
    engineTour?.broadcast?.youtube_url ??
    engineTour?.broadcast?.stream_url ??
    tournament.streamUrl ??
    (tournament as any).stream_url ??
    (tournament as any).live_stream_url
  const streamStatus = engineTour?.broadcast?.stream_status
  const showBroadcastPlayer = Boolean(
    streamUrl && streamStatus && streamStatus !== 'not_started',
  )

  const formatConfig = engineTour?.format_config || {}
  const customRules = useMemo(
    () =>
      Array.isArray(formatConfig.custom_scoring_rules)
        ? formatConfig.custom_scoring_rules.filter((r) => r && r.id && r.label)
        : [],
    [formatConfig],
  )
  const finalWinners = useMemo(
    () => (Array.isArray(engineTour?.final_winners) ? engineTour.final_winners : []),
    [engineTour?.final_winners],
  )
  const tournamentAwards = useMemo(
    () => (Array.isArray(engineTour?.tournament_awards) ? engineTour.tournament_awards : []),
    [engineTour?.tournament_awards],
  )
  const placementTableEntries = useMemo(() => {
    const tbl = formatConfig.points_table || formatConfig.placement_points_table || {}
    return Object.entries(tbl).sort((a, b) => Number(a[0]) - Number(b[0]))
  }, [formatConfig])

  const parentRulesList: string[] = useMemo(() => {
    const raw = engineTour?.rules || (tournament as any).rules || []
    if (!Array.isArray(raw)) return []
    return raw
      .map((item: any) =>
        typeof item === 'string'
          ? item.trim()
          : item?.title || item?.description || item?.text || '',
      )
      .filter(Boolean)
  }, [engineTour?.rules, tournament])

  return (
    <div className="space-y-8">
      {/* Back button & Box-free Operational Status (Scheduled / Live / Paused / Completed) */}
      <div className="flex items-center justify-between border-b border-white/10 pb-4">
        <Link
          to="/live-tournaments"
          onClick={(e) => {
            if (onBack) {
              e.preventDefault()
              onBack()
            }
          }}
          className="flex items-center gap-2 font-mono text-xs uppercase text-dim hover:text-cyan transition-colors"
        >
          <span>←</span>
          <span>Back to Live Tournaments</span>
        </Link>

        <div className="flex items-center gap-2">
          {isLive ? (
            <span className="flex items-center gap-1.5 font-mono text-xs font-bold uppercase text-live">
              <Dot c="bg-live" pulse />
              LIVE
            </span>
          ) : isPaused ? (
            <span className="flex items-center gap-1.5 font-mono text-xs font-bold uppercase text-warn">
              <Dot c="bg-warn" />
              PAUSED
            </span>
          ) : isCompleted ? (
            <span className="font-mono text-xs font-bold uppercase text-ok">COMPLETED</span>
          ) : (
            <span className="font-mono text-xs font-bold uppercase text-dim">SCHEDULED</span>
          )}
        </div>
      </div>

      {/* Box-free Detail Hero Header (Zero Registration Labels) */}
      <header className="pt-2 pb-4 sm:pt-4 sm:pb-6 space-y-4">
        <h1 className="font-display text-[clamp(2.75rem,7vw,6.25rem)] font-black uppercase leading-[0.88] tracking-tight text-white text-balance break-words">
          {engineTour?.name || tournament.title}
        </h1>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 font-mono text-xs sm:text-sm tracking-wide text-dim uppercase">
          {(registeredCount != null || totalTeams != null) && (
            <span>
              <strong className="text-ink">
                {registeredCount != null && totalTeams != null && registeredCount !== totalTeams
                  ? `${registeredCount} / ${totalTeams}`
                  : (registeredCount ?? totalTeams)}
              </strong>{' '}
              {isSolo
                ? (registeredCount ?? totalTeams) === 1
                  ? 'Player'
                  : 'Players'
                : (registeredCount ?? totalTeams) === 1
                ? 'Team'
                : 'Teams'}
            </span>
          )}
          <span className="text-white/20" aria-hidden="true">·</span>
          <span>{engineTour?.game || tournament.gameName}</span>
          <span className="text-white/20" aria-hidden="true">·</span>
          <span className="text-cyan">
            {isBattleRoyale ? 'Battle Royale' : 'Elimination'}
          </span>
        </div>
      </header>

      {/* 4-Tab Bar: Live | Match Data | History | Rules */}
      <div className="border-b border-white/10 pb-px">
        <div className="no-scrollbar flex gap-2 overflow-x-auto">
          {DETAIL_TABS.map((tName) => (
            <button
              key={tName}
              type="button"
              onClick={() => setActiveTab(tName)}
              className={`shrink-0 border-b-2 px-5 py-3 font-mono text-xs uppercase tracking-[0.16em] transition-colors cursor-pointer ${
                activeTab === tName
                  ? 'border-cyan bg-cyan/10 text-cyan font-bold'
                  : 'border-transparent text-dim hover:text-ink hover:bg-white/[0.02]'
              }`}
            >
              {tName}
            </button>
          ))}
        </div>
      </div>

      {/* TAB 1: LIVE (Strict Not-Live Empty State when !isLive or no live match/round) */}
      {activeTab === 'LIVE' && (
        <div className="space-y-6">
          {!hasActiveLive ? (
            <div className="border border-white/10 bg-void px-6 py-16 text-center">
              <p className="font-mono text-sm text-dim">The match is currently not live</p>
            </div>
          ) : (
            <div className="space-y-6">
              {showBroadcastPlayer && (
                <LiveBroadcast
                  streamUrl={streamUrl}
                  streamStatus={streamStatus}
                  title={engineTour?.name || tournament.title}
                  isLive={streamStatus === 'live'}
                  featuredMatch={engineTour?.featured_match}
                  isBattleRoyale={isBattleRoyale}
                />
              )}

              {isBattleRoyale && selectedLiveBrRound ? (
                <section className="border border-white/10 bg-surface/40 p-5 sm:p-6 space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3">
                    <div>
                      <div className="flex items-center gap-2 font-mono text-[11px] text-live font-bold uppercase">
                        <Dot c="bg-live" pulse />
                        <span>LIVE LOBBY SCOREBOARD</span>
                      </div>
                      <h2 className="mt-1 font-display text-2xl font-black uppercase text-ink">
                        {selectedLiveBrRound.name}
                      </h2>
                    </div>

                    {selectedLiveBrRound.top_fragger && (
                      <div className="font-mono text-xs text-dim">
                        Most Kills:{' '}
                        <strong className="text-warn">
                          {selectedLiveBrRound.top_fragger.display_name} (
                          {selectedLiveBrRound.top_fragger.kills})
                        </strong>
                      </div>
                    )}
                  </div>

                  {activeLiveBrRounds.length > 1 && (
                    <div className="flex flex-wrap gap-2 font-mono text-xs">
                      {activeLiveBrRounds.map((r) => {
                        const rid = r.round_id || r.id
                        const active = rid === (selectedLiveBrRound.round_id || selectedLiveBrRound.id)
                        return (
                          <button
                            key={rid}
                            type="button"
                            onClick={() => setLiveBrRoundId(rid)}
                            className={`border px-3 py-1.5 uppercase cursor-pointer ${
                              active
                                ? 'border-cyan bg-cyan text-void font-bold'
                                : 'border-white/10 bg-void text-dim hover:text-ink'
                            }`}
                          >
                            {r.name}
                          </button>
                        )
                      })}
                    </div>
                  )}

                  <div className="overflow-x-auto border border-white/10 bg-void">
                    <table className="w-full text-left font-mono text-xs tabular-nums">
                      <thead>
                        <tr className="border-b border-white/10 bg-surface/60 text-dim text-[11px] uppercase">
                          <th className="p-3.5 w-16">Rank</th>
                          <th className="p-3.5">{isSolo ? 'Player' : 'Team'}</th>
                          <th className="p-3.5 text-center">Kills</th>
                          <th className="p-3.5 text-center">Zones Survived</th>
                          {customRules.length > 0 && (
                            <th className="p-3.5 text-center">Custom Rules</th>
                          )}
                          <th className="p-3.5 text-center">Match Points</th>
                          <th className="p-3.5 text-right">Rating</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/5">
                        {(selectedLiveBrRound.standings || []).map((row, idx) => {
                          const alive = row.is_alive !== false && !row.is_eliminated
                          return (
                            <tr
                              key={row.participant_key || idx}
                              className={
                                row.rank === 1
                                  ? 'bg-cyan/5 hover:bg-cyan/10'
                                  : !alive
                                  ? 'opacity-75 hover:bg-white/[0.02]'
                                  : 'hover:bg-white/[0.02]'
                              }
                            >
                              <td className="p-3.5 font-bold text-cyan">#{row.rank || idx + 1}</td>
                              <td className="p-3.5">
                                <div className="flex items-center gap-2">
                                  <span
                                    className={`size-1.5 rounded-full shrink-0 ${
                                      alive ? 'bg-ok' : 'bg-white/25'
                                    }`}
                                    aria-hidden="true"
                                  />
                                  <span className="font-display text-sm font-bold uppercase text-ink">
                                    {row.team_name}
                                  </span>
                                </div>
                                {isSolo && row.username && row.username !== row.team_name && (
                                  <div className="text-[10px] text-dim pl-3.5">{row.username}</div>
                                )}
                              </td>
                              <td className="p-3.5 text-center text-ink">{row.kills ?? 0}</td>
                              <td className="p-3.5 text-center text-ink">
                                {row.zones_survived ?? 0}
                              </td>
                              {customRules.length > 0 && (
                                <td className="p-3.5 text-center text-cyan">
                                  {(row.custom_points ?? 0) > 0 ? `+${row.custom_points}` : 0}
                                </td>
                              )}
                              <td className="p-3.5 text-center font-display text-base font-black text-cyan">
                                {row.total_points ?? 0}
                              </td>
                              <td className="p-3.5 text-right font-bold text-ink">
                                {row.rating ?? 500}
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                </section>
              ) : (
                <section className="space-y-4">
                  <div className="flex items-center gap-2 font-mono text-xs font-bold uppercase text-live">
                    <Dot c="bg-live" pulse />
                    <span>LIVE HEAD-TO-HEAD MATCHES</span>
                  </div>

                  <div className="grid gap-4 sm:grid-cols-2">
                    {activeLiveMatches.map((m) => {
                      const mid = m.match_id || m.id
                      const roundObj = sortedRounds.find((r) => (r.round_id || r.id) === m.round_id)
                      const slotA =
                        m.participants?.find((p) => String(p.slot) === 'slot_a') ||
                        m.participants?.[0]
                      const slotB =
                        m.participants?.find((p) => String(p.slot) === 'slot_b') ||
                        m.participants?.[1]

                      return (
                        <button
                          key={mid}
                          type="button"
                          onClick={() => setInspectedMatch(m)}
                          className="text-left border border-live/60 bg-surface/60 p-5 space-y-4 hover:border-live transition-colors cursor-pointer"
                        >
                          <div className="flex items-center justify-between font-mono text-xs border-b border-white/10 pb-2.5">
                            <span className="font-bold text-cyan uppercase">
                              {roundObj?.name ? `${roundObj.name} · ` : ''}
                              {m.label}
                            </span>
                            <span className="inline-flex items-center gap-1.5 text-live font-bold uppercase text-[11px]">
                              <Dot c="bg-live" pulse />
                              Live
                            </span>
                          </div>

                          <div className="space-y-2.5 font-display text-lg font-bold uppercase">
                            <div className="flex items-center justify-between text-ink">
                              <span className="truncate">{slotA?.team_name || 'TBD'}</span>
                              <span className="font-mono text-xl font-black text-cyan">
                                {m.score_a ?? 0}
                              </span>
                            </div>
                            <div className="flex items-center justify-between text-ink">
                              <span className="truncate">
                                {m.is_bye ? 'BYE' : slotB?.team_name || 'TBD'}
                              </span>
                              <span className="font-mono text-xl font-black text-cyan">
                                {m.score_b ?? 0}
                              </span>
                            </div>
                          </div>
                        </button>
                      )
                    })}
                  </div>
                </section>
              )}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: MATCH DATA (Progressive Round Visibility, Universal Naming) */}
      {activeTab === 'MATCH DATA' && (
        <div className="space-y-6">
          {isSignedIn && myMatches.length > 0 && (
            <MyMatchPanel
              tournamentId={tournamentKey}
              matches={myMatches}
              onUpdated={syncEngineData}
            />
          )}

          {sortedRounds.length === 0 ? (
            <div className="border border-dashed border-white/15 bg-void p-12 text-center font-mono text-xs text-dim">
              No rounds have been created for this tournament yet.
            </div>
          ) : (
            <div className="space-y-5">
              {/* Only Rounds Actually Created So Far */}
              <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
                {sortedRounds.map((r) => {
                  const rid = r.round_id || r.id
                  const active = rid === (selectedMatchDataRound?.round_id || selectedMatchDataRound?.id)
                  const rLive = (r.status || '').toLowerCase() === 'live'
                  return (
                    <button
                      key={rid}
                      type="button"
                      onClick={() => setMatchDataRoundId(rid)}
                      className={`border px-4 py-2 uppercase transition-colors cursor-pointer flex items-center gap-2 ${
                        active
                          ? 'border-cyan bg-cyan text-void font-bold'
                          : 'border-white/10 bg-void text-dim hover:text-ink'
                      }`}
                    >
                      {rLive && <Dot c={active ? 'bg-void' : 'bg-live'} pulse />}
                      <span>{r.name}</span>
                    </button>
                  )
                })}
              </div>

              {selectedMatchDataRound && (
                <section className="border border-white/10 bg-surface/40 p-5 sm:p-6 space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
                    <div>
                      <h2 className="font-display text-lg sm:text-xl font-black uppercase tracking-wide text-ink">
                        {isBattleRoyale ? 'Lobby Contenders & Telemetry' : 'Round Matchups & Bracket'}
                      </h2>
                      {selectedMatchDataRound.notes &&
                        selectedMatchDataRound.notes.replace(/^map\s*:\s*/i, '').trim() && (
                          <p className="font-mono text-xs text-dim mt-1">
                            {selectedMatchDataRound.notes.replace(/^map\s*:\s*/i, '').trim()}
                          </p>
                        )}
                    </div>
                    <span
                      className={`font-mono text-xs uppercase ${getBoxFreeStatusColor(
                        selectedMatchDataRound.status || 'Scheduled',
                      )}`}
                    >
                      {(selectedMatchDataRound.status || 'Scheduled').toLowerCase() === 'live' && (
                        <Dot c="bg-live mr-1.5 inline-block" pulse />
                      )}
                      {selectedMatchDataRound.status || 'Scheduled'}
                    </span>
                  </div>

                  {isBattleRoyale ? (
                    (() => {
                      const rows =
                        selectedMatchDataRound.standings && selectedMatchDataRound.standings.length > 0
                          ? selectedMatchDataRound.standings
                          : (selectedMatchDataRound.participants || []).map((p, idx) => ({
                              participant_key: p.participant_key,
                              user_id: p.user_id,
                              team_id: p.team_id,
                              team_name: p.team_name,
                              username: p.username,
                              roster_members: p.roster_members || [],
                              rank: idx + 1,
                              kills: 0,
                              zones_survived: 0,
                              total_points: 0,
                              placement_points: 0,
                              qualified: false,
                              is_alive: true,
                              rating: undefined,
                            }))
                      if (rows.length === 0) {
                        return (
                          <div className="border border-dashed border-white/10 bg-void p-8 text-center font-mono text-xs text-dim">
                            No lobby contenders assigned to {selectedMatchDataRound.name} yet.
                          </div>
                        )
                      }
                      return (
                        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 font-mono text-xs tabular-nums">
                          {rows.map((row, idx) => (
                            <div
                              key={row.participant_key || idx}
                              className="border border-white/10 bg-void p-3.5 space-y-1.5"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-display text-sm font-bold uppercase text-ink truncate">
                                  {row.team_name}
                                </span>
                                <span className="text-cyan font-bold">
                                  #{row.rank || idx + 1}
                                </span>
                              </div>
                              {!isSolo && row.roster_members && row.roster_members.length > 0 && (
                                <div className="text-[10px] text-dim truncate">
                                  {row.roster_members.map((m) => m.username).join(', ')}
                                </div>
                              )}
                              <div className="flex items-center justify-between text-[11px] pt-1 border-t border-white/5">
                                <span className="text-dim">
                                  Pts: <strong className="text-ink">{row.total_points ?? 0}</strong> · Kills:{' '}
                                  <strong className="text-ink">{row.kills ?? 0}</strong>
                                </span>
                                <span className="flex items-center gap-2">
                                  {row.qualified && (
                                    <span className="text-ok font-bold uppercase text-[10px]">
                                      ✓ Advancing
                                    </span>
                                  )}
                                  {row.rating != null && (
                                    <span className="text-dim">Rating {row.rating}</span>
                                  )}
                                </span>
                              </div>
                            </div>
                          ))}
                        </div>
                      )
                    })()
                  ) : (
                    (() => {
                      const rMatches =
                        matchesByRound.get(
                          selectedMatchDataRound.round_id || selectedMatchDataRound.id,
                        ) ||
                        selectedMatchDataRound.matches ||
                        []
                      if (rMatches.length === 0) {
                        return (
                          <div className="border border-dashed border-white/10 bg-void p-8 text-center font-mono text-xs text-dim">
                            No matchups added to {selectedMatchDataRound.name} yet.
                          </div>
                        )
                      }
                      return (
                        <div className="grid gap-4 sm:grid-cols-2">
                          {rMatches.map((m) => {
                            const mid = m.match_id || m.id
                            const slotA =
                              m.participants?.find((p) => String(p.slot) === 'slot_a') ||
                              m.participants?.[0]
                            const slotB =
                              m.participants?.find((p) => String(p.slot) === 'slot_b') ||
                              m.participants?.[1]
                            const winA = Boolean(
                              m.winner_participant_id &&
                                slotA?.participant_id === m.winner_participant_id,
                            )
                            const winB = Boolean(
                              m.winner_participant_id &&
                                slotB?.participant_id === m.winner_participant_id,
                            )

                            return (
                              <button
                                key={mid}
                                type="button"
                                onClick={() => setInspectedMatch(m)}
                                className="text-left border border-white/10 bg-void p-4 space-y-3 hover:border-cyan/40 transition-colors cursor-pointer font-mono text-xs"
                              >
                                <div className="flex items-center justify-between border-b border-white/5 pb-2">
                                  <span className="font-bold text-cyan uppercase">{m.label}</span>
                                  <span
                                    className={`uppercase text-[11px] ${getBoxFreeStatusColor(
                                      m.status,
                                    )}`}
                                  >
                                    {m.is_bye ? 'BYE' : m.status}
                                  </span>
                                </div>
                                <div className="space-y-1.5">
                                  <div
                                    className={`flex items-center justify-between ${
                                      winA ? 'text-ok font-bold' : 'text-ink'
                                    }`}
                                  >
                                    <span className="font-display text-sm uppercase truncate">
                                      {slotA?.team_name || 'TBD'}
                                    </span>
                                    <span>{m.score_a ?? '-'}</span>
                                  </div>
                                  <div
                                    className={`flex items-center justify-between ${
                                      winB ? 'text-ok font-bold' : 'text-ink'
                                    }`}
                                  >
                                    <span className="font-display text-sm uppercase truncate">
                                      {m.is_bye ? 'BYE' : slotB?.team_name || 'TBD'}
                                    </span>
                                    <span>{m.score_b ?? '-'}</span>
                                  </div>
                                </div>
                              </button>
                            )
                          })}
                        </div>
                      )
                    })()
                  )}
                </section>
              )}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: HISTORY (Completed Rounds Selector + Final Winners & Tournament Awards) */}
      {activeTab === 'HISTORY' && (
        <div className="space-y-6">
          {finalWinners.length > 0 ? (
            <div className="border border-ok/40 bg-ok/5 p-5 sm:p-6 space-y-4">
              <span className="font-mono text-[11px] uppercase tracking-widest text-ok font-bold block">
                Final Tournament Podium
              </span>
              <div className="grid gap-3 sm:grid-cols-3">
                {finalWinners.map((w, idx) => (
                  <div
                    key={`${w.placement || idx}-${w.user_id || idx}`}
                    className="border border-white/10 bg-void/80 p-4 space-y-1"
                  >
                    <span className="font-mono text-[11px] uppercase font-bold text-cyan">
                      {w.placement || `#${idx + 1}`}
                    </span>
                    <div className="font-display text-xl font-black uppercase text-ink truncate">
                      {w.team_name || w.username || 'Winner'}
                    </div>
                    {w.username && w.username !== w.team_name && (
                      <div className="font-mono text-[11px] text-dim">@{w.username}</div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          ) : (
            effectiveChampion &&
            (effectiveChampion.team_name || effectiveChampion.name || effectiveChampion.username) && (
              <div className="border border-ok/40 bg-ok/5 px-6 py-5 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <span className="font-mono text-[11px] uppercase tracking-widest text-ok font-bold block">
                    Tournament Champion
                  </span>
                  <h3 className="font-display text-2xl sm:text-3xl font-black uppercase text-ink">
                    {effectiveChampion.team_name ||
                      effectiveChampion.name ||
                      effectiveChampion.username}
                  </h3>
                </div>
                {effectiveChampion.username && (
                  <span className="font-mono text-xs text-dim">
                    Lead: <strong className="text-ink">{effectiveChampion.username}</strong>
                  </span>
                )}
              </div>
            )
          )}

          {tournamentAwards.length > 0 && (
            <div className="border border-warn/30 bg-surface/40 p-5 sm:p-6 space-y-4">
              <span className="font-mono text-[11px] uppercase tracking-widest text-warn font-bold block">
                Official Tournament Honors
              </span>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 font-mono text-xs">
                {tournamentAwards.map((aw) => (
                  <div
                    key={aw.award_id}
                    className="border border-white/10 bg-void p-3.5 space-y-1"
                  >
                    <div className="text-[10px] uppercase font-bold text-warn truncate">
                      {aw.title}
                    </div>
                    <div className="font-display text-base font-bold uppercase text-ink truncate">
                      {aw.display_name || aw.username || aw.player_id}
                    </div>
                    {aw.rating_delta > 0 && (
                      <div className="text-[11px] text-ok font-bold">
                        +{aw.rating_delta} Leaderboard Rating
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {completedRounds.length === 0 ? (
            <div className="border border-dashed border-white/15 bg-void p-12 text-center font-mono text-xs text-dim">
              No completed rounds recorded yet. Completed rounds and outcomes will appear here.
            </div>
          ) : (
            <div className="space-y-5">
              {/* Completed Round Selector */}
              <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
                <span className="text-dim uppercase text-[11px] mr-1">Completed Rounds:</span>
                {completedRounds.map((r) => {
                  const rid = r.round_id || r.id
                  const active =
                    rid === (selectedHistoryRound?.round_id || selectedHistoryRound?.id)
                  return (
                    <button
                      key={rid}
                      type="button"
                      onClick={() => setHistoryRoundId(rid)}
                      className={`border px-4 py-2 uppercase transition-colors cursor-pointer ${
                        active
                          ? 'border-ok bg-ok text-void font-bold'
                          : 'border-white/10 bg-void text-dim hover:text-ink'
                      }`}
                    >
                      {r.name}
                    </button>
                  )
                })}
              </div>

              {selectedHistoryRound && (
                <section className="border border-white/10 bg-surface/40 p-5 sm:p-6 space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
                    <div>
                      <h2 className="font-display text-xl sm:text-2xl font-black uppercase text-ink">
                        {selectedHistoryRound.name} — Final Outcome
                      </h2>
                    </div>
                    <span className="font-mono text-xs font-bold uppercase text-ok">
                      Completed
                    </span>
                  </div>

                  {isBattleRoyale ? (
                    <div className="overflow-x-auto border border-white/10 bg-void">
                      <table className="w-full text-left font-mono text-xs tabular-nums">
                        <thead>
                          <tr className="border-b border-white/10 bg-surface/60 text-dim text-[11px] uppercase">
                            <th className="p-3.5 w-16">Rank</th>
                            <th className="p-3.5">{isSolo ? 'Player' : 'Team'}</th>
                            <th className="p-3.5 text-center">Kills</th>
                            <th className="p-3.5 text-center">Zones</th>
                            <th className="p-3.5 text-center">Placement Pts</th>
                            {customRules.length > 0 && (
                              <th className="p-3.5 text-center">Custom Rules</th>
                            )}
                            <th className="p-3.5 text-center">Total Pts</th>
                            <th className="p-3.5 text-right">Awarded Rating</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-white/5">
                          {(selectedHistoryRound.standings || []).length === 0 ? (
                            <tr>
                              <td
                                colSpan={customRules.length > 0 ? 8 : 7}
                                className="p-8 text-center text-dim"
                              >
                                No standings archived for this round.
                              </td>
                            </tr>
                          ) : (
                            (selectedHistoryRound.standings || []).map((row, idx) => (
                              <tr
                                key={row.participant_key || idx}
                                className={
                                  row.rank === 1 ? 'bg-ok/5' : 'hover:bg-white/[0.02]'
                                }
                              >
                                <td className="p-3.5 font-bold text-cyan">
                                  #{row.rank || idx + 1}
                                </td>
                                <td className="p-3.5">
                                  <div className="font-display text-sm font-bold uppercase text-ink">
                                    {row.team_name}
                                  </div>
                                  {isSolo && row.username && row.username !== row.team_name && (
                                    <div className="text-[10px] text-dim">{row.username}</div>
                                  )}
                                </td>
                                <td className="p-3.5 text-center text-ink">{row.kills ?? 0}</td>
                                <td className="p-3.5 text-center text-dim">
                                  {row.zones_survived ?? 0}
                                </td>
                                <td className="p-3.5 text-center text-dim">
                                  {row.placement_points ?? 0}
                                </td>
                                {customRules.length > 0 && (
                                  <td className="p-3.5 text-center text-cyan">
                                    {(row.custom_points ?? 0) > 0 ? `+${row.custom_points}` : 0}
                                  </td>
                                )}
                                <td className="p-3.5 text-center font-display text-sm font-black text-cyan">
                                  {row.total_points ?? 0}
                                </td>
                                <td className="p-3.5 text-right font-bold">
                                  {row.rating_delta && row.rating_delta > 0 ? (
                                    <span className="text-ok">
                                      +{row.rating_delta}
                                      {row.rating_award_tags && row.rating_award_tags.length > 0 && (
                                        <span className="ml-1.5 text-[10px] font-normal text-dim">
                                          ({row.rating_award_tags.join(', ')})
                                        </span>
                                      )}
                                    </span>
                                  ) : (
                                    <span className="text-dim">—</span>
                                  )}
                                </td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    (() => {
                      const hMatches =
                        matchesByRound.get(
                          selectedHistoryRound.round_id || selectedHistoryRound.id,
                        ) ||
                        selectedHistoryRound.matches ||
                        []
                      if (hMatches.length === 0) {
                        return (
                          <div className="border border-dashed border-white/10 bg-void p-8 text-center font-mono text-xs text-dim">
                            No matches recorded inside {selectedHistoryRound.name}.
                          </div>
                        )
                      }
                      return (
                        <div className="grid gap-4 sm:grid-cols-2">
                          {hMatches.map((m) => {
                            const mid = m.match_id || m.id
                            const slotA =
                              m.participants?.find((p) => String(p.slot) === 'slot_a') ||
                              m.participants?.[0]
                            const slotB =
                              m.participants?.find((p) => String(p.slot) === 'slot_b') ||
                              m.participants?.[1]
                            const winA = Boolean(
                              m.winner_participant_id &&
                                slotA?.participant_id === m.winner_participant_id,
                            )
                            const winB = Boolean(
                              m.winner_participant_id &&
                                slotB?.participant_id === m.winner_participant_id,
                            )
                            const winnerName = winA
                              ? slotA?.team_name
                              : winB
                              ? slotB?.team_name
                              : null

                            return (
                              <button
                                key={mid}
                                type="button"
                                onClick={() => setInspectedMatch(m)}
                                className="text-left border border-white/10 bg-void p-4 space-y-3 hover:border-ok/40 transition-colors cursor-pointer font-mono text-xs"
                              >
                                <div className="flex items-center justify-between border-b border-white/10 pb-2">
                                  <span className="font-bold text-cyan uppercase">{m.label}</span>
                                  {winnerName ? (
                                    <span className="text-ok font-bold uppercase text-[11px]">
                                      Winner: {winnerName}
                                    </span>
                                  ) : (
                                    <span className="text-dim uppercase text-[11px]">
                                      {m.status}
                                    </span>
                                  )}
                                </div>

                                <div className="space-y-2">
                                  <div
                                    className={`flex items-center justify-between px-2 py-1 ${
                                      winA ? 'bg-ok/10 text-ok font-bold' : 'text-dim'
                                    }`}
                                  >
                                    <span className="font-display text-sm uppercase truncate">
                                      {slotA?.team_name || 'TBD'}
                                    </span>
                                    <span className="font-bold">{m.score_a ?? 0}</span>
                                  </div>
                                  <div
                                    className={`flex items-center justify-between px-2 py-1 ${
                                      winB ? 'bg-ok/10 text-ok font-bold' : 'text-dim'
                                    }`}
                                  >
                                    <span className="font-display text-sm uppercase truncate">
                                      {m.is_bye ? 'BYE' : slotB?.team_name || 'TBD'}
                                    </span>
                                    <span className="font-bold">{m.score_b ?? 0}</span>
                                  </div>
                                </div>

                                {m.rating_awards && m.rating_awards.length > 0 && (
                                  <div className="pt-1 border-t border-white/5 text-[10px] text-ok">
                                    Ratings:{' '}
                                    {m.rating_awards
                                      .map((a) => `${a.username || a.player_id} +${a.delta} (${a.role_tag})`)
                                      .join(' · ')}
                                  </div>
                                )}
                              </button>
                            )
                          })}
                        </div>
                      )
                    })()
                  )}
                </section>
              )}
            </div>
          )}
        </div>
      )}

      {/* TAB 4: RULES (Parent Tournament Rules + Live Scoring Rules) */}
      {activeTab === 'RULES' && (
        <div className="space-y-6 font-mono text-xs">
          <section className="border border-white/10 bg-surface/40 p-5 sm:p-6 space-y-5">
            <div className="border-b border-white/10 pb-3">
              <h2 className="font-display text-xl font-black uppercase text-ink">
                Competition Format &amp; Scoring Rules
              </h2>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="border border-white/10 bg-void p-4 space-y-1">
                <span className="block text-[10px] uppercase text-dim">Competition Format</span>
                <span className="font-display text-lg font-bold uppercase text-cyan">
                  {isBattleRoyale ? 'Battle Royale' : 'Elimination'}
                </span>
              </div>
              <div className="border border-white/10 bg-void p-4 space-y-1">
                <span className="block text-[10px] uppercase text-dim">Participant Mode</span>
                <span className="font-display text-lg font-bold uppercase text-ink">
                  {participationFormatLabel}
                </span>
              </div>
            </div>

            {isBattleRoyale && (
              <div className="space-y-4 border-t border-white/10 pt-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="border border-white/10 bg-void p-4 space-y-1">
                    <span className="block text-[10px] uppercase text-dim">Points per Kill</span>
                    <span className="font-display text-xl font-bold text-cyan">
                      +{formatConfig.points_per_kill ?? 1} pts
                    </span>
                  </div>
                  <div className="border border-white/10 bg-void p-4 space-y-1">
                    <span className="block text-[10px] uppercase text-dim">Points per Zone Survived</span>
                    <span className="font-display text-xl font-bold text-ok">
                      +{formatConfig.points_per_zone ?? 0} pts
                    </span>
                  </div>
                </div>

                {customRules.length > 0 && (
                  <div className="space-y-2">
                    <span className="block text-[10px] uppercase text-dim">
                      Custom Scoring Rules
                    </span>
                    <div className="grid gap-2 grid-cols-1 sm:grid-cols-3">
                      {customRules.map((rule) => (
                        <div
                          key={rule.id}
                          className="border border-cyan/25 bg-void px-3.5 py-2.5 flex items-center justify-between"
                        >
                          <span className="text-ink font-bold uppercase">{rule.label}</span>
                          <span className="font-bold text-cyan">+{rule.points} pts</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {placementTableEntries.length > 0 && (
                  <div className="space-y-2">
                    <span className="block text-[10px] uppercase text-dim">
                      Placement Points Breakdown
                    </span>
                    <div className="grid gap-2 grid-cols-2 sm:grid-cols-4 md:grid-cols-6 tabular-nums">
                      {placementTableEntries.map(([rankKey, pts]) => (
                        <div
                          key={rankKey}
                          className="border border-white/10 bg-void px-3 py-2 flex items-center justify-between"
                        >
                          <span className="text-dim">#{rankKey}</span>
                          <span className="font-bold text-cyan">{pts} pts</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </section>

          <section className="border border-white/10 bg-surface/40 p-5 sm:p-6 space-y-4">
            <h3 className="font-display text-lg font-black uppercase text-ink border-b border-white/10 pb-3">
              Tournament Official Rules
            </h3>
            {parentRulesList.length === 0 ? (
              <p className="text-dim">
                Official tournament conduct adheres to platform integrity and referee verification standards.
              </p>
            ) : (
              <ol className="space-y-2 list-decimal list-inside text-ink/90">
                {parentRulesList.map((ruleText, idx) => (
                  <li key={idx} className="leading-relaxed">
                    {ruleText}
                  </li>
                ))}
              </ol>
            )}
          </section>
        </div>
      )}

      {/* Click-to-Inspect Match Modal */}
      <MatchInspectModal
        tournamentId={tournamentKey}
        match={inspectedMatch}
        isBattleRoyale={isBattleRoyale}
        onClose={() => setInspectedMatch(null)}
      />
    </div>
  )
}
