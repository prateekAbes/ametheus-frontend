import { useState, useMemo, useEffect } from 'react'
import { Link } from 'react-router'
import type { LiveTournamentItem, BattleRoyaleRound, KnockoutRound, FinalStandingRecord } from './types'
import { LiveBroadcast } from './LiveBroadcast'
import { BattleRoyaleView } from './BattleRoyaleView'
import { KnockoutView } from './KnockoutView'
import { ParticipantsRosters } from './ParticipantsRosters'
import { FinalResultsView } from './FinalResultsView'
import { Dot } from '../ui'
import {
  formatCompetitionStructure,
  formatParticipationMode,
  mapBackendKnockoutRounds,
} from './liveTournamentHelpers'

interface LiveTournamentDetailProps {
  tournament: LiveTournamentItem
  onBack?: () => void
}

export function LiveTournamentDetail({ tournament, onBack }: LiveTournamentDetailProps) {
  const isBattleRoyale = tournament.competitionFormat === 'BATTLE_ROYALE'
  const isSolo = tournament.participantFormat === 'SOLO'
  const isLive = tournament.lifecycleStatus === 'LIVE'
  const isCompleted = tournament.lifecycleStatus === 'COMPLETED'

  // Sub-navigation tabs within the detail view
  const TABS = useMemo(() => {
    const list: string[] = []
    list.push(isBattleRoyale ? 'ROUNDS & SCORES' : 'KNOCKOUT FIXTURES')
    list.push(isSolo ? 'CONTENDERS' : 'TEAM ROSTERS')
    if (isCompleted || (tournament.standings && tournament.standings.length > 0)) {
      list.push('FINAL RESULTS')
    }
    list.push('TOURNAMENT INFO')
    return list
  }, [isBattleRoyale, isSolo, isCompleted, tournament.standings])

  const [activeTab, setActiveTab] = useState<string>(TABS[0])

  useEffect(() => {
    if (!TABS.includes(activeTab)) {
      setActiveTab(TABS[0])
    }
  }, [TABS, activeTab])

  const participationFormatLabel = useMemo(() => {
    return formatParticipationMode(
      tournament.participationModeRaw ?? (tournament as any).participation_mode
    )
  }, [tournament])

  const competitionStructureLabel = useMemo(() => {
    const raw =
      tournament.competitionStructure ??
      (tournament as any).competition_structure ??
      (tournament as any).match_structure ??
      (tournament as any).tournament_type
    return formatCompetitionStructure(raw)
  }, [tournament])

  // Extract Battle Royale rounds from tournament object if available
  const brRounds: BattleRoyaleRound[] = useMemo(() => {
    if (!isBattleRoyale) return []

    // 1. Check if tournament has stages with rounds
    if (Array.isArray((tournament as any).stages)) {
      const extracted: BattleRoyaleRound[] = []
      for (const st of (tournament as any).stages) {
        if (Array.isArray(st.rounds)) {
          for (const r of st.rounds) {
            extracted.push({
              id: r.id || r.round_id || `r-${r.round_number}`,
              roundNumber: r.round_number || r.round_order || 1,
              name: r.name || r.round_name || `Round ${r.round_number || 1}`,
              status: r.status === 'IN_PROGRESS' || r.status === 'LIVE' ? 'LIVE' : r.status === 'COMPLETED' ? 'COMPLETED' : 'UPCOMING',
              scheduledTime: r.scheduled_time,
              participants: [],
            })
          }
        }
      }
      if (extracted.length > 0) return extracted
    }

    // 2. Check custom rounds or schedule
    if (Array.isArray((tournament as any).custom_rounds) && (tournament as any).custom_rounds.length > 0) {
      return (tournament as any).custom_rounds.map((name: string, i: number) => ({
        id: `cr-${i + 1}`,
        roundNumber: i + 1,
        name: name || `Round 0${i + 1}`,
        status: i === 0 && isLive ? 'LIVE' : isCompleted ? 'COMPLETED' : 'UPCOMING',
        participants: [],
      }))
    }

    return []
  }, [isBattleRoyale, tournament, isLive, isCompleted])

  // Extract Knockout rounds and matches from tournament object if available
  const koRounds: KnockoutRound[] = useMemo(() => {
    if (isBattleRoyale) return []
    const rawRounds =
      Array.isArray(tournament.bracketRounds) && tournament.bracketRounds.length > 0
        ? tournament.bracketRounds
        : (tournament as any).bracket_rounds
    return mapBackendKnockoutRounds(rawRounds, tournament.lifecycleStatus)
  }, [isBattleRoyale, tournament])

  // Extract Final standings
  const finalStandings: FinalStandingRecord[] = useMemo(() => {
    const rawList = tournament.finalResults || (tournament as any).final_results || tournament.standings || []
    if (Array.isArray(rawList) && rawList.length > 0) {
      return rawList.map((st: any, idx: number) => ({
        rank: st.rank || st.position || idx + 1,
        participantId: st.participant_id || st.team_id || st.recipient_id || `p-${idx}`,
        participantName: st.participant_name || st.team_name || st.recipient_name || `Participant ${idx + 1}`,
        participantTag: st.team_tag || st.tag,
        isSolo,
        totalPoints: st.total_points || st.points || st.score,
        kills: st.kills || st.eliminations,
        wins: st.wins,
        prizeAmountInr: st.prize_amount || st.prize_inr || st.amount,
        awardName: st.award_name,
        isChampion: (st.rank || idx + 1) === 1,
      }))
    }
    return []
  }, [tournament, isSolo])

  return (
    <div className="space-y-8">
      {/* Back button & Breadcrumbs */}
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
            <span className="flex items-center gap-1.5 border border-live/80 bg-live/10 px-2.5 py-1 font-mono text-xs font-bold uppercase text-live">
              <Dot c="bg-live" pulse />
              LIVE
            </span>
          ) : isCompleted ? (
            <span className="border border-ok/40 bg-ok/10 px-2.5 py-1 font-mono text-xs font-bold uppercase text-ok">
              COMPLETED
            </span>
          ) : (
            <span className="border border-white/10 bg-white/5 px-2.5 py-1 font-mono text-xs uppercase text-dim">
              SCHEDULED
            </span>
          )}
        </div>
      </div>

      {/* Hero Header */}
      <div className="border border-white/10 bg-surface/50 px-6 py-5 sm:px-8 sm:py-7">
        <h1 className="font-display text-3xl sm:text-4xl lg:text-5xl font-black uppercase text-ink tracking-tight break-words">
          {tournament.title}
        </h1>
      </div>

      {/* Live Broadcast Feed (Rendered ONLY if stream URL is configured) */}
      <LiveBroadcast
        streamUrl={tournament.streamUrl || (tournament as any).stream_url || (tournament as any).live_stream_url}
        title={tournament.title}
        isLive={isLive}
      />

      {/* Detail Section Tabs */}
      <div className="border-b border-white/10 pb-px">
        <div className="no-scrollbar flex gap-2 overflow-x-auto">
          {TABS.map((tab) => (
            <button
              key={tab}
              onClick={() => setActiveTab(tab)}
              className={`shrink-0 border-b-2 px-5 py-3 font-mono text-xs uppercase tracking-[0.16em] transition-colors ${
                activeTab === tab
                  ? 'border-cyan bg-cyan/10 text-cyan font-bold'
                  : 'border-transparent text-dim hover:text-ink hover:bg-white/[0.02]'
              }`}
            >
              {tab}
            </button>
          ))}
        </div>
      </div>

      {/* TAB 1: COMPETITION STRUCTURE */}
      {activeTab === (isBattleRoyale ? 'ROUNDS & SCORES' : 'KNOCKOUT FIXTURES') && (
        <div>
          {isBattleRoyale ? (
            <BattleRoyaleView
              isSolo={isSolo}
              rounds={brRounds}
              tournamentStatus={tournament.lifecycleStatus}
              confirmedParticipants={
                tournament.registeredRosters?.map((r) => r.name) || []
              }
            />
          ) : (
            <KnockoutView
              rounds={koRounds}
            />
          )}
        </div>
      )}

      {/* TAB 2: PARTICIPANTS & ROSTERS */}
      {activeTab === (isSolo ? 'CONTENDERS' : 'TEAM ROSTERS') && (
        <ParticipantsRosters
          isSolo={isSolo}
          rosters={tournament.registeredRosters}
          registeredCount={tournament.confirmedTeamsRaw ?? tournament.confirmedTeams ?? tournament.registeredTeams}
          maxCapacity={tournament.maxTeamsRaw ?? tournament.maxTeams}
          currentRoundName={brRounds[0]?.name}
        />
      )}

      {/* TAB 3: FINAL RESULTS */}
      {activeTab === 'FINAL RESULTS' && (
        <FinalResultsView
          isSolo={isSolo}
          champion={tournament.champion}
          mvp={tournament.tournamentMvp || (tournament as any).tournament_mvp}
          standings={finalStandings}
          completedAt={tournament.completedAt || (tournament as any).completed_at}
          isBattleRoyale={isBattleRoyale}
        />
      )}

      {/* TAB 4: TOURNAMENT INFO & RULES */}
      {activeTab === 'TOURNAMENT INFO' && (
        <div className="border border-white/10 bg-surface/40 p-6 sm:p-8 space-y-8">
          <div className="grid gap-6 sm:grid-cols-2">
            <div className="border border-white/10 bg-void p-6 sm:p-7 space-y-2.5">
              <span className="block font-mono text-xs uppercase tracking-[0.16em] text-dim">
                Participation Format
              </span>
              <p className={`font-display text-2xl sm:text-3xl font-bold uppercase tracking-tight ${
                participationFormatLabel ? 'text-ink' : 'text-dim'
              }`}>
                {participationFormatLabel || 'Not specified'}
              </p>
            </div>

            <div className="border border-white/10 bg-void p-6 sm:p-7 space-y-2.5">
              <span className="block font-mono text-xs uppercase tracking-[0.16em] text-dim">
                Competition Structure
              </span>
              <p className={`font-display text-2xl sm:text-3xl font-bold uppercase tracking-tight ${
                competitionStructureLabel ? 'text-ink' : 'text-dim'
              }`}>
                {competitionStructureLabel || 'Not specified'}
              </p>
            </div>
          </div>

          {tournament.rules && Array.isArray(tournament.rules) && tournament.rules.length > 0 && (
            <div className="border-t border-white/10 pt-6 space-y-3">
              <span className="block font-mono text-xs uppercase tracking-[0.16em] text-dim">
                Rules
              </span>
              <ul className="list-disc list-inside space-y-2 font-mono text-sm text-ink/85 leading-relaxed">
                {tournament.rules.map((rule: any, idx: number) => (
                  <li key={idx}>{typeof rule === 'string' ? rule : rule.title || rule.name}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
