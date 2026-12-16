import { useState, useEffect, useMemo, useCallback } from 'react'
import { useParams, useSearchParams, useNavigate } from 'react-router'
import { Container, Hud } from '../components/ui'
import {
  getTournamentBySlug,
  normalizeTournament,
  Tournament,
} from '../services/tournaments'
import {
  fetchLiveTournamentsEngine,
  type EngineTournamentSummary,
} from '../services/tournamentEngine'
import { useTournamentLiveSync } from '../hooks/useTournamentLiveSync'
import { LiveTournamentCard } from '../components/live-tournament/LiveTournamentCard'
import { LiveTournamentDetail } from '../components/live-tournament/LiveTournamentDetail'
import type {
  LiveTournamentItem,
  CompetitionFormat,
  ParticipantFormat,
  TournamentLifecycle,
} from '../components/live-tournament/types'

const STATUS_FILTERS = ['ALL', 'LIVE', 'PAUSED', 'SCHEDULED', 'COMPLETED'] as const
type StatusFilter = (typeof STATUS_FILTERS)[number]

/** Normalizes a backend tournament (merged with live engine summary if present) into LiveTournamentItem */
function toLiveTournamentItem(t: Tournament, engineMeta?: EngineTournamentSummary): LiveTournamentItem {
  const norm = normalizeTournament(t)

  const fmtSource = engineMeta?.format || norm.format || (t as any).match_structure || (t as any).tournament_type || ''
  const fmtLower = fmtSource.toLowerCase()
  const competitionFormat: CompetitionFormat =
    fmtLower.includes('battle') || fmtLower.includes('royale') || fmtLower.includes('br')
      ? 'BATTLE_ROYALE'
      : 'KNOCKOUT'

  const participantFormat: ParticipantFormat =
    norm.isSolo || (norm.participationMode || '').toUpperCase() === 'SOLO' || engineMeta?.team_size === 1
      ? 'SOLO'
      : 'TEAM'

  const stUpper = (engineMeta?.status || norm.status || '').toUpperCase()
  let lifecycleStatus: TournamentLifecycle = 'SCHEDULED'
  if (engineMeta?.is_live || ['LIVE', 'ONGOING', 'IN_PROGRESS'].includes(stUpper)) {
    lifecycleStatus = 'LIVE'
  } else if (['PAUSED', 'PAUSE', 'ON_HOLD', 'FROZEN'].includes(stUpper)) {
    lifecycleStatus = 'PAUSED'
  } else if (['COMPLETED', 'CONCLUDED', 'FINISHED'].includes(stUpper)) {
    lifecycleStatus = 'COMPLETED'
  } else {
    lifecycleStatus = 'SCHEDULED'
  }

  const rawMatchFmt = String((t as any).match_format || '').trim()
  const competitionStructure =
    (t as any).competition_structure ??
    (rawMatchFmt && !/^(bo|best\s*of\s*)[1235]$/i.test(rawMatchFmt) ? rawMatchFmt : null) ??
    (t as any).tournament_type ??
    (t as any).match_structure ??
    t.format ??
    null

  const participationModeRaw =
    (t as any).participation_mode ??
    (t as any).participationMode ??
    (t as any).registration_type ??
    null

  const confirmedTeamsRaw =
    engineMeta?.confirmed_teams ??
    engineMeta?.registered_teams_count ??
    engineMeta?.registered_teams ??
    ((t as any).confirmed_teams !== undefined && (t as any).confirmed_teams !== null
      ? Number((t as any).confirmed_teams)
      : t.registered_teams !== undefined && t.registered_teams !== null
      ? Number(t.registered_teams)
      : null)

  const maxTeamsRaw =
    engineMeta?.registration_capacity ??
    engineMeta?.max_teams ??
    (t.max_teams !== undefined && t.max_teams !== null
      ? Number(t.max_teams)
      : (t as any).maxTeams !== undefined && (t as any).maxTeams !== null
      ? Number((t as any).maxTeams)
      : null)

  const streamUrl =
    engineMeta?.broadcast?.stream_url ||
    t.stream_url ||
    t.live_stream_url ||
    (t as any).streamUrl ||
    (t as any).liveStreamUrl ||
    null

  return {
    ...norm,
    gameName: engineMeta?.game || norm.gameName,
    competitionFormat,
    participantFormat,
    lifecycleStatus,
    competitionStructure,
    participationModeRaw,
    confirmedTeamsRaw,
    maxTeamsRaw,
    streamUrl,
    currentlyChallenging: engineMeta?.currently_challenging || null,
  }
}

export default function LiveTournament() {
  const params = useParams<{ id?: string }>()
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()

  const targetId = params.id || searchParams.get('id')

  const [tournaments, setTournaments] = useState<LiveTournamentItem[]>([])
  const [selectedTournament, setSelectedTournament] = useState<LiveTournamentItem | null>(null)
  const [loadingList, setLoadingList] = useState(true)
  const [loadingDetail, setLoadingDetail] = useState(false)
  const [errorDetail, setErrorDetail] = useState<string | null>(null)

  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL')

  const loadListing = useCallback(async () => {
    try {
      const engineLive = await fetchLiveTournamentsEngine().catch(() => [] as EngineTournamentSummary[])
      const items: LiveTournamentItem[] = engineLive.map((em) =>
        toLiveTournamentItem(
          {
            id: em.tournament_id,
            slug: em.slug,
            game_id: em.game_id || '',
            game_name: em.game,
            title: em.name,
            prize_pool_inr: em.prize_pool || 0,
            entry_fee_inr: em.entry_fee || 0,
            status: em.status,
            starts_at: em.starts_at || '',
            max_teams: em.registration_capacity ?? em.max_teams ?? 16,
            registered_teams: em.registered_teams ?? em.registered_teams_count ?? 0,
            confirmed_teams: em.confirmed_teams ?? em.registered_teams_count ?? 0,
            format: em.format === 'battle_royale' ? 'Battle Royale' : 'Elimination',
            is_solo: em.is_solo ?? em.team_size === 1,
            participation_mode: em.participation_mode,
            banner_url: em.banner_url || '',
            hero_banner_url: em.hero_banner_url || undefined,
            live_tournament_scheduled: true,
            parent_tournament_id: em.parent_tournament_id || em.tournament_id,
            rules: [],
            prizes: [],
            schedule: [],
          } as unknown as Tournament,
          em,
        ),
      )
      setTournaments(items)
    } catch {
      setTournaments([])
    } finally {
      setLoadingList(false)
    }
  }, [])

  useEffect(() => {
    setLoadingList(true)
    loadListing()
  }, [loadListing])

  useTournamentLiveSync(null, loadListing, !targetId)

  useEffect(() => {
    if (!targetId) {
      setSelectedTournament(null)
      setErrorDetail(null)
      return
    }

    let isMounted = true
    setLoadingDetail(true)
    setErrorDetail(null)

    Promise.all([
      getTournamentBySlug(targetId).catch(() => null),
      fetchLiveTournamentsEngine().catch(() => [] as EngineTournamentSummary[]),
    ])
      .then(([data, liveList]) => {
        if (!isMounted) return
        const engineMeta = liveList.find(
          (em) => em.tournament_id === targetId || em.slug === targetId || em.id === targetId,
        )
        const isScheduled = Boolean(data?.live_tournament_scheduled || engineMeta)
        if (data && isScheduled) {
          setSelectedTournament(toLiveTournamentItem(data, engineMeta))
        } else if (engineMeta) {
          setSelectedTournament(
            toLiveTournamentItem(
              {
                id: engineMeta.tournament_id,
                slug: engineMeta.slug,
                game_id: engineMeta.game_id || '',
                game_name: engineMeta.game,
                title: engineMeta.name,
                prize_pool_inr: engineMeta.prize_pool || 0,
                entry_fee_inr: engineMeta.entry_fee || 0,
                status: engineMeta.status,
                starts_at: engineMeta.starts_at || '',
                max_teams: engineMeta.registration_capacity ?? engineMeta.max_teams ?? 16,
                registered_teams: engineMeta.registered_teams ?? engineMeta.registered_teams_count ?? 0,
                confirmed_teams: engineMeta.confirmed_teams ?? engineMeta.registered_teams_count ?? 0,
                format: engineMeta.format === 'battle_royale' ? 'Battle Royale' : 'Elimination',
                is_solo: engineMeta.is_solo ?? engineMeta.team_size === 1,
                participation_mode: engineMeta.participation_mode,
                banner_url: engineMeta.banner_url || '',
                hero_banner_url: engineMeta.hero_banner_url || undefined,
                live_tournament_scheduled: true,
                parent_tournament_id: engineMeta.parent_tournament_id || engineMeta.tournament_id,
                rules: [],
                prizes: [],
                schedule: [],
              } as unknown as Tournament,
              engineMeta,
            ),
          )
        } else {
          setErrorDetail('This tournament has not been scheduled as a Live Tournament.')
        }
      })
      .catch((err) => {
        if (!isMounted) return
        setErrorDetail(err?.message || 'Unable to load tournament live center.')
      })
      .finally(() => {
        if (isMounted) setLoadingDetail(false)
      })

    return () => {
      isMounted = false
    }
  }, [targetId])

  const filteredList = useMemo(() => {
    return tournaments.filter((item) => {
      if (statusFilter !== 'ALL' && item.lifecycleStatus !== statusFilter) {
        return false
      }
      return true
    })
  }, [tournaments, statusFilter])

  const handleSelectTournament = useCallback((item: LiveTournamentItem) => {
    navigate(`/live-tournaments/${item.slug || item.id}`)
  }, [navigate])

  const handleBackToList = useCallback(() => {
    navigate('/live-tournaments')
  }, [navigate])

  return (
    <div className="min-h-[calc(100vh-160px)] bg-void pt-36 pb-20">
      <Container>
        {targetId ? (
          loadingDetail ? (
            <div className="border border-white/10 bg-surface/30 p-12 text-center space-y-4">
              <span className="size-3 rounded-full bg-cyan inline-block animate-ping" />
              <Hud className="text-cyan block">SYNCHRONIZING LIVE TOURNAMENT DATA...</Hud>
              <p className="font-mono text-xs text-dim">
                Fetching verified tournament progression, broadcast feeds, and official rosters.
              </p>
            </div>
          ) : errorDetail || !selectedTournament ? (
            <div className="border border-dashed border-warn/40 bg-void p-12 text-center space-y-4">
              <Hud className="text-warn">TOURNAMENT NOT FOUND</Hud>
              <h2 className="font-display text-2xl font-black uppercase text-ink">
                Tournament Data Unavailable
              </h2>
              <p className="font-mono text-xs text-dim max-w-md mx-auto">
                {errorDetail || 'The specified tournament could not be located in the official platform registry.'}
              </p>
              <div className="pt-4">
                <button
                  type="button"
                  onClick={handleBackToList}
                  className="border border-white/20 bg-surface px-4 py-2 font-mono text-xs uppercase hover:border-cyan hover:text-cyan transition-colors cursor-pointer"
                >
                  ← Return to Live Tournaments Listing
                </button>
              </div>
            </div>
          ) : (
            <LiveTournamentDetail
              key={selectedTournament.id}
              tournament={selectedTournament}
              onBack={handleBackToList}
            />
          )
        ) : (
          <div className="space-y-8">
            <div className="border-b border-white/10 pb-8">
              <div>
                <h1 className="reveal-chars font-display text-[clamp(3.5rem,12vw,12rem)] font-black uppercase leading-[0.8] tracking-tight text-white text-balance break-words">
                  LIVE TOURNAMENTS
                </h1>
              </div>

              {/* Status Filter Bar (No Game Filters or Search Bars) */}
              <div className="mt-8 flex flex-wrap items-center justify-between gap-4 border-t border-white/10 pt-4">
                <div className="flex flex-wrap gap-1">
                  {STATUS_FILTERS.map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setStatusFilter(st)}
                      className={`border px-4 py-2 font-mono text-xs uppercase tracking-wider transition-colors cursor-pointer ${
                        statusFilter === st
                          ? 'border-cyan bg-cyan text-void font-bold'
                          : 'border-white/10 bg-surface/50 text-dim hover:text-ink hover:border-white/20'
                      }`}
                    >
                      {st}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {loadingList ? (
              <div className="border border-white/10 bg-surface/30 p-12 text-center">
                <Hud className="text-dim">LOADING TOURNAMENTS...</Hud>
              </div>
            ) : filteredList.length === 0 ? (
              <div className="border border-dashed border-white/15 bg-void p-12 text-center space-y-3">
                <Hud className="text-dim">NO TOURNAMENTS AVAILABLE</Hud>
                {statusFilter !== 'ALL' && (
                  <div className="pt-2">
                    <button
                      type="button"
                      onClick={() => setStatusFilter('ALL')}
                      className="border border-white/20 bg-surface px-4 py-2 font-mono text-xs uppercase hover:border-cyan hover:text-cyan transition-colors cursor-pointer"
                    >
                      Reset Filters
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
                {filteredList.map((item) => (
                  <LiveTournamentCard
                    key={item.id}
                    tournament={item}
                    onSelect={handleSelectTournament}
                  />
                ))}
              </div>
            )}
          </div>
        )}
      </Container>
    </div>
  )
}
