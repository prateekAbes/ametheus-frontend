import { useCallback, useEffect, useState } from 'react'
import { useParams } from 'react-router'
import { Dot } from '../components/ui'
import { useTournamentLiveSync } from '../hooks/useTournamentLiveSync'
import {
  fetchTournamentLeaderboards,
  fetchTournamentStructureEngine,
  type EngineLeaderboardResponse,
  type EngineStructureResponse,
} from '../services/tournamentEngine'

/**
 * Transparent OBS Browser-Source Overlay (/overlay/tournaments/:id).
 * Renders cleanly with transparent canvas outside the platform Header/Footer shell.
 */
export default function TournamentOverlay() {
  const { id } = useParams<{ id: string }>()
  const [structure, setStructure] = useState<EngineStructureResponse | null>(null)
  const [leaderboard, setLeaderboard] = useState<EngineLeaderboardResponse | null>(null)

  const syncOverlay = useCallback(async () => {
    if (!id) return
    try {
      const struct = await fetchTournamentStructureEngine(id)
      setStructure(struct)
      if (struct.tournament.format === 'battle_royale') {
        const featuredId = struct.tournament.featured_match?.match_id
        const lb = await fetchTournamentLeaderboards(id, {
          scope: featuredId ? 'match' : 'overall',
          match_id: featuredId,
        }).catch(() => null)
        if (lb && lb.standings.length > 0) {
          setLeaderboard(lb)
        } else {
          const overall = await fetchTournamentLeaderboards(id, { scope: 'overall' }).catch(() => null)
          if (overall) setLeaderboard(overall)
        }
      }
    } catch {
      // Fail gracefully without crashing OBS source
    }
  }, [id])

  useEffect(() => {
    syncOverlay()
  }, [syncOverlay])

  useTournamentLiveSync(structure?.tournament.tournament_id || id, syncOverlay, Boolean(id))

  if (!structure || structure.tournament.broadcast?.overlay_enabled === false) {
    return <div className="min-h-screen w-full bg-transparent" />
  }

  const t = structure.tournament
  const featured = t.featured_match || structure.matches.find((m) => m.status === 'Live') || structure.matches[0]
  const isBr = t.format === 'battle_royale'

  const slotA = featured?.participants?.find((p) => String(p.slot) === 'slot_a') || featured?.participants?.[0]
  const slotB = featured?.participants?.find((p) => String(p.slot) === 'slot_b') || featured?.participants?.[1]
  const aliveCount = featured?.participants?.filter((p) => !p.is_eliminated).length ?? 0
  const totalLobbyCount = featured?.participants?.length ?? 0

  return (
    <div className="min-h-screen w-full bg-transparent p-6 flex flex-col justify-between select-none pointer-events-none">
      {/* Top Broadcast HUD Strip */}
      <div className="flex items-center justify-between gap-4 border border-white/15 bg-void/90 px-5 py-3 backdrop-blur-md">
        <div className="flex items-center gap-3">
          {t.status === 'live' && <Dot c="bg-live" pulse />}
          <span className="font-mono text-xs font-bold uppercase tracking-widest text-cyan">
            {t.game}
          </span>
          <span className="text-white/25">·</span>
          <span className="font-display text-lg font-black uppercase text-ink tracking-tight">
            {t.name}
          </span>
        </div>

        {t.champion ? (
          <div className="font-mono text-xs uppercase text-ok font-bold">
            Champion: {t.champion.team_name || t.champion.name || t.champion.username}
          </div>
        ) : featured ? (
          <div className="flex items-center gap-3 font-mono text-xs">
            <span className="text-dim uppercase">{featured.label}</span>
            <span className={featured.status === 'Live' ? 'text-live font-bold uppercase' : 'text-dim uppercase'}>
              {featured.status}
            </span>
          </div>
        ) : null}
      </div>

      {/* Bottom Currently Challenging / Standings Bar */}
      <div className="space-y-2">
        {!isBr && featured && (
          <div className="mx-auto max-w-2xl border border-white/15 bg-void/92 px-6 py-3 backdrop-blur-md flex items-center justify-between gap-6">
            <span className="font-display text-xl font-black uppercase text-ink truncate">
              {slotA?.team_name || 'TBD'}
            </span>
            <span className="font-mono text-2xl font-black text-cyan shrink-0">
              {featured.score_a ?? 0} — {featured.score_b ?? 0}
            </span>
            <span className="font-display text-xl font-black uppercase text-ink truncate text-right">
              {slotB?.team_name || 'TBD'}
            </span>
          </div>
        )}

        {isBr && (
          <div className="border border-white/15 bg-void/92 px-5 py-3 backdrop-blur-md space-y-2 font-mono text-xs">
            <div className="flex items-center justify-between border-b border-white/10 pb-1.5">
              <span className="uppercase text-cyan font-bold">
                {featured ? `${featured.label} — ${aliveCount}/${totalLobbyCount} Alive` : 'Battle Royale Standings'}
              </span>
              <span className="text-dim uppercase">Live Ticker</span>
            </div>
            <div className="grid grid-cols-5 gap-3">
              {(leaderboard?.standings || []).slice(0, 5).map((row) => (
                <div key={row.user_id} className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="text-ink truncate">
                    <span className="text-cyan font-bold mr-1">#{row.rank}</span>
                    {row.team_name}
                  </span>
                  <span className="text-dim shrink-0">{row.total_points} pts</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
