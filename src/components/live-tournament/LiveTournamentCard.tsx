import { useMemo } from 'react'
import { Link } from 'react-router'
import type { LiveTournamentItem } from './types'
import { Hud, Dot } from '../ui'

interface LiveTournamentCardProps {
  tournament: LiveTournamentItem
  onSelect?: (tournament: LiveTournamentItem) => void
}

export function LiveTournamentCard({ tournament, onSelect }: LiveTournamentCardProps) {
  const isLive = tournament.lifecycleStatus === 'LIVE'
  const isPaused = tournament.lifecycleStatus === 'PAUSED'
  const isCompleted = tournament.lifecycleStatus === 'COMPLETED'

  const formattedDate = useMemo(() => {
    const raw = tournament.startDate || tournament.startsAt
    if (!raw) return 'Schedule Pending'
    try {
      const d = new Date(raw)
      if (isNaN(d.getTime())) return 'Schedule Pending'
      return d.toLocaleDateString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
      })
    } catch {
      return 'Schedule Pending'
    }
  }, [tournament.startDate, tournament.startsAt])

  const detailUrl = `/live-tournaments/${tournament.slug || tournament.id}`

  return (
    <div
      className={`group relative flex flex-col justify-between border transition-all duration-300 ${
        isLive
          ? 'border-live/60 bg-surface shadow-[0_0_20px_rgba(255,59,48,0.12)] hover:border-live'
          : 'border-white/10 bg-surface/40 hover:border-white/30 hover:bg-surface/70'
      }`}
    >
      <div>
        {/* Card Header Media/Thumbnail */}
        <div className="relative aspect-[16/8] w-full overflow-hidden border-b border-white/10 bg-void">
          {tournament.bannerUrl || tournament.heroBannerUrl ? (
            <img
              src={tournament.bannerUrl || tournament.heroBannerUrl}
              alt={tournament.title}
              className="size-full object-cover transition-transform duration-500 group-hover:scale-105"
            />
          ) : (
            <div className="flex size-full items-center justify-center bg-white/[0.02]">
              <span className="font-display text-4xl font-black text-white/10">
                {tournament.gameName || 'ESPORTS'}
              </span>
            </div>
          )}

          {/* Top Status and Format Badges Overlay */}
          <div className="absolute inset-x-3 top-3 flex items-center justify-between gap-2">
            {/* Status Indicator (Operational Only — Scheduled / Live / Paused / Completed) */}
            {isLive ? (
              <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-live drop-shadow-[0_1px_4px_rgba(5,6,10,0.9)]">
                <Dot c="bg-live" pulse />
                LIVE
              </span>
            ) : isPaused ? (
              <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-warn drop-shadow-[0_1px_4px_rgba(5,6,10,0.9)]">
                <Dot c="bg-warn" />
                PAUSED
              </span>
            ) : isCompleted ? (
              <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-ok drop-shadow-[0_1px_4px_rgba(5,6,10,0.9)]">
                ✓ COMPLETED
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-dim drop-shadow-[0_1px_4px_rgba(5,6,10,0.9)]">
                SCHEDULED
              </span>
            )}

            {/* Competition Format Label (Subtle Borderless Esports Tag) */}
            <span
              className={`bg-void/90 px-2.5 py-0.5 font-mono text-[10px] uppercase font-bold tracking-wider backdrop-blur-sm ${
                tournament.competitionFormat === 'BATTLE_ROYALE'
                  ? 'text-cyan'
                  : 'text-magenta'
              }`}
            >
              {tournament.competitionFormat === 'BATTLE_ROYALE' ? 'Battle Royale' : 'Elimination'}
            </span>
          </div>

          {/* Participant Format Bottom Label */}
          <div className="absolute bottom-2 left-3">
            <span className="bg-void/90 px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-ink/85 backdrop-blur-sm">
              {tournament.participantFormat === 'SOLO'
                ? 'Solo'
                : String(tournament.participationModeRaw || '').toUpperCase().includes('DUO')
                ? 'Duo'
                : 'Squad'}
            </span>
          </div>
        </div>

        {/* Card Body */}
        <div className="p-5 space-y-4">
          <div>
            <Hud className="text-cyan text-[11px] truncate">{tournament.gameName}</Hud>
            <h3 className="mt-1 font-display text-xl font-black uppercase text-ink line-clamp-1 group-hover:text-cyan transition-colors">
              {tournament.title}
            </h3>
            {tournament.currentlyChallenging?.summary && (
              <p className="mt-1.5 font-mono text-[11px] text-cyan truncate">
                {tournament.currentlyChallenging.status === 'Live' ? '● ' : ''}
                {tournament.currentlyChallenging.summary}
              </p>
            )}
          </div>

          {/* Meta Specifications */}
          <div className="grid grid-cols-2 gap-3 border-t border-white/10 pt-3.5 text-xs font-mono tabular-nums">
            <div>
              <span className="block text-[10px] uppercase tracking-wider text-dim">Schedule</span>
              <span className="text-ink truncate block mt-0.5" title={formattedDate}>
                {formattedDate}
              </span>
            </div>
            <div>
              <span className="block text-[10px] uppercase tracking-wider text-dim">Contenders</span>
              <span className="text-ink truncate block mt-0.5 font-semibold">
                {tournament.confirmedTeamsRaw ?? tournament.registeredTeams} / {tournament.maxTeamsRaw ?? tournament.maxTeams} {tournament.participantFormat === 'SOLO' ? 'Players' : 'Teams'}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Card Action Link */}
      <div className="border-t border-white/10 p-4 bg-void/40">
        <Link
          to={detailUrl}
          onClick={() => onSelect && onSelect(tournament)}
          className={`flex items-center justify-between w-full border px-4 py-2 font-mono text-xs uppercase tracking-wider transition-colors ${
            isLive
              ? 'border-live bg-live text-void font-bold hover:bg-live/90'
              : 'border-white/20 bg-surface text-ink hover:border-cyan hover:text-cyan'
          }`}
        >
          <span>
            {isLive
              ? 'Watch Live Center'
              : isPaused
              ? 'View Paused Match'
              : isCompleted
              ? 'View Match History'
              : 'View Match Data'}
          </span>
          <span>→</span>
        </Link>
      </div>
    </div>
  )
}
