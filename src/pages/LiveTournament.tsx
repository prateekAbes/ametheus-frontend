import { useState, useEffect, useMemo, useCallback } from 'react'
import { useParams, useSearchParams, useNavigate } from 'react-router'
import { Container, Hud, Chips } from '../components/ui'
import {
  getTournaments,
  getTournamentBySlug,
  normalizeTournament,
  Tournament,
} from '../services/tournaments'
import { LiveTournamentCard } from '../components/live-tournament/LiveTournamentCard'
import { LiveTournamentDetail } from '../components/live-tournament/LiveTournamentDetail'
import type {
  LiveTournamentItem,
  CompetitionFormat,
  ParticipantFormat,
  TournamentLifecycle,
} from '../components/live-tournament/types'

const STATUS_FILTERS = ['ALL', 'LIVE', 'SCHEDULED', 'COMPLETED'] as const
type StatusFilter = (typeof STATUS_FILTERS)[number]

/** Normalizes a raw backend tournament into a fully typed LiveTournamentItem */
function toLiveTournamentItem(t: Tournament): LiveTournamentItem {
  const norm = normalizeTournament(t)

  // Competition format: strictly BATTLE_ROYALE or KNOCKOUT
  const fmtLower = (norm.format || (t as any).match_structure || (t as any).tournament_type || '').toLowerCase()
  const competitionFormat: CompetitionFormat =
    fmtLower.includes('battle') || fmtLower.includes('royale') || fmtLower.includes('br')
      ? 'BATTLE_ROYALE'
      : 'KNOCKOUT'

  // Participant format: strictly SOLO or TEAM
  const participantFormat: ParticipantFormat =
    norm.isSolo || (norm.participationMode || '').toUpperCase() === 'SOLO'
      ? 'SOLO'
      : 'TEAM'

  // Lifecycle status: strictly LIVE, SCHEDULED, or COMPLETED
  const stUpper = (norm.status || '').toUpperCase()
  let lifecycleStatus: TournamentLifecycle = 'SCHEDULED'
  if (['LIVE', 'ONGOING', 'IN_PROGRESS'].includes(stUpper)) {
    lifecycleStatus = 'LIVE'
  } else if (['COMPLETED', 'CONCLUDED'].includes(stUpper)) {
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
    (t as any).confirmed_teams !== undefined && (t as any).confirmed_teams !== null
      ? Number((t as any).confirmed_teams)
      : t.registered_teams !== undefined && t.registered_teams !== null
      ? Number(t.registered_teams)
      : null

  const maxTeamsRaw =
    t.max_teams !== undefined && t.max_teams !== null
      ? Number(t.max_teams)
      : (t as any).maxTeams !== undefined && (t as any).maxTeams !== null
      ? Number((t as any).maxTeams)
      : null

  const streamUrl =
    t.stream_url ||
    t.live_stream_url ||
    (t as any).streamUrl ||
    (t as any).liveStreamUrl ||
    null

  return {
    ...norm,
    competitionFormat,
    participantFormat,
    lifecycleStatus,
    competitionStructure,
    participationModeRaw,
    confirmedTeamsRaw,
    maxTeamsRaw,
    streamUrl,
  }
}

export default function LiveTournament() {
  const params = useParams<{ id?: string }>()
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()

  // Selected tournament ID from route param (/live-tournaments/:id) or query param (?id=...)
  const targetId = params.id || searchParams.get('id')

  const [tournaments, setTournaments] = useState<LiveTournamentItem[]>([])
  const [selectedTournament, setSelectedTournament] = useState<LiveTournamentItem | null>(null)
  const [loadingList, setLoadingList] = useState(true)
  const [loadingDetail, setLoadingDetail] = useState(false)
  const [errorDetail, setErrorDetail] = useState<string | null>(null)

  // Filters
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL')
  const [gameFilter, setGameFilter] = useState<string>('All Games')
  const [searchQuery, setSearchQuery] = useState('')

  // 1. Fetch tournament listing
  useEffect(() => {
    let isMounted = true
    setLoadingList(true)

    getTournaments()
      .then((data) => {
        if (!isMounted) return
        const liveItems = (data || []).map(toLiveTournamentItem)
        setTournaments(liveItems)
      })
      .catch(() => {
        if (!isMounted) return
        setTournaments([])
      })
      .finally(() => {
        if (isMounted) setLoadingList(false)
      })

    return () => {
      isMounted = false
    }
  }, [])

  // 2. Fetch specific tournament details when targetId is present
  useEffect(() => {
    if (!targetId) {
      setSelectedTournament(null)
      setErrorDetail(null)
      return
    }

    let isMounted = true
    setLoadingDetail(true)
    setErrorDetail(null)

    getTournamentBySlug(targetId)
      .then((data) => {
        if (!isMounted) return
        if (data) {
          setSelectedTournament(toLiveTournamentItem(data))
        } else {
          setErrorDetail('Tournament not found or unverified.')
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

  // Filtered tournament listing
  const filteredList = useMemo(() => {
    return tournaments.filter((item) => {
      // 1. Lifecycle filter
      if (statusFilter !== 'ALL' && item.lifecycleStatus !== statusFilter) {
        return false
      }

      // 2. Game filter
      if (gameFilter !== 'All Games') {
        const gameLower = (item.gameName || '').toLowerCase()
        const targetLower = gameFilter.toLowerCase()
        if (!gameLower.includes(targetLower)) return false
      }

      // 3. Search query
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim()
        const titleMatch = item.title.toLowerCase().includes(q)
        const gameMatch = (item.gameName || '').toLowerCase().includes(q)
        if (!titleMatch && !gameMatch) return false
      }

      return true
    })
  }, [tournaments, statusFilter, gameFilter, searchQuery])

  // Dynamic game filters derived solely from fetched tournaments (no hardcoded game lists)
  const gameFilters = useMemo(() => {
    const uniqueGames = Array.from(
      new Set(
        tournaments
          .map((t) => t.gameName?.trim())
          .filter((name): name is string => Boolean(name))
      )
    ).sort((a, b) => a.localeCompare(b))
    return ['All Games', ...uniqueGames]
  }, [tournaments])

  const handleSelectTournament = useCallback((item: LiveTournamentItem) => {
    navigate(`/live-tournaments/${item.slug || item.id}`)
  }, [navigate])

  const handleBackToList = useCallback(() => {
    navigate('/live-tournaments')
  }, [navigate])

  return (
    <div className="min-h-[calc(100vh-160px)] bg-void pt-36 pb-20">
      <Container>
        {/* ============================================================ */}
        {/* DETAIL VIEW: Dedicated Tournament View                      */}
        {/* ============================================================ */}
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
                  className="border border-white/20 bg-surface px-4 py-2 font-mono text-xs uppercase hover:border-cyan hover:text-cyan transition-colors"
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
          /* ============================================================ */
          /* LISTING VIEW: Tournament Directory by Status                */
          /* ============================================================ */
          <div className="space-y-8">
            {/* Page Header Block */}
            <div className="border-b border-white/10 pb-8">
              <div>
                <h1 className="reveal-chars font-display text-[clamp(3.5rem,12vw,12rem)] font-black uppercase leading-[0.8] tracking-tight text-white text-balance break-words">
                  LIVE TOURNAMENTS
                </h1>
              </div>

              {/* Status Tabs Bar */}
              <div className="mt-8 flex flex-wrap items-center justify-between gap-4 border-t border-white/10 pt-4">
                <div className="flex flex-wrap gap-1">
                  {STATUS_FILTERS.map((st) => (
                    <button
                      key={st}
                      onClick={() => setStatusFilter(st)}
                      className={`border px-4 py-2 font-mono text-xs uppercase tracking-wider transition-colors ${
                        statusFilter === st
                          ? 'border-cyan bg-cyan text-void font-bold'
                          : 'border-white/10 bg-surface/50 text-dim hover:text-ink hover:border-white/20'
                      }`}
                    >
                      {st}
                    </button>
                  ))}
                </div>

                {/* Search Bar */}
                <div className="relative w-full sm:w-72">
                  <input
                    type="text"
                    placeholder="Search tournaments or games..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="w-full border border-white/10 bg-surface px-3 py-2 font-mono text-xs text-ink placeholder:text-dim outline-none focus:border-cyan transition-colors"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-dim hover:text-ink font-mono"
                    >
                      ✕
                    </button>
                  )}
                </div>
              </div>

              {/* Game Chips Filter (rendered only when API tournaments provide games) */}
              {gameFilters.length > 1 && (
                <div className="mt-4 overflow-x-auto no-scrollbar">
                  <Chips
                    items={gameFilters}
                    value={gameFilter}
                    onChange={(val) => setGameFilter(val)}
                  />
                </div>
              )}
            </div>

            {/* Tournaments Grid */}
            {loadingList ? (
              <div className="border border-white/10 bg-surface/30 p-12 text-center">
                <Hud className="text-dim">LOADING TOURNAMENTS...</Hud>
              </div>
            ) : filteredList.length === 0 ? (
              <div className="border border-dashed border-white/15 bg-void p-12 text-center space-y-3">
                <Hud className="text-dim">NO TOURNAMENTS AVAILABLE</Hud>
                {(statusFilter !== 'ALL' || searchQuery || gameFilter !== 'All Games') && (
                  <div className="pt-2">
                    <button
                      type="button"
                      onClick={() => {
                        setStatusFilter('ALL')
                        setGameFilter('All Games')
                        setSearchQuery('')
                      }}
                      className="border border-white/20 bg-surface px-4 py-2 font-mono text-xs uppercase hover:border-cyan hover:text-cyan transition-colors"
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
