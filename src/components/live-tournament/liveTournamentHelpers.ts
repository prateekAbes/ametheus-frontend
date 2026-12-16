import type { KnockoutRound } from './types'

const PARTICIPATION_LABELS: Record<string, string> = {
  SOLO: 'Solo',
  '1V1': 'Solo',
  DUO: 'Duo',
  '2V2': 'Duo',
  TRIO: 'Trio',
  '3V3': 'Trio',
  SQUAD: 'Squad',
  TEAM: 'Team',
}

const STRUCTURE_LABELS: Record<string, string> = {
  SINGLE_ELIMINATION: 'Single Elimination',
  DOUBLE_ELIMINATION: 'Double Elimination',
  ROUND_ROBIN: 'Round Robin',
  DOUBLE_ROUND_ROBIN: 'Double Round Robin',
  BATTLE_ROYALE: 'Battle Royale',
  BR: 'Battle Royale',
  KNOCKOUT: 'Knockout',
  SWISS: 'Swiss',
  GROUP_STAGE: 'Group Stage',
}

const MISSING_TOKENS = new Set(['UNKNOWN', 'N/A', 'NONE', 'NULL', 'UNDEFINED'])

export function formatBackendLabel(
  rawValue: string | null | undefined,
  knownMap: Record<string, string>
): string | null {
  if (!rawValue) return null
  const trimmed = String(rawValue).trim()
  if (!trimmed) return null
  const normalizedKey = trimmed.toUpperCase().replace(/[\s-]+/g, '_')
  if (MISSING_TOKENS.has(normalizedKey)) {
    return null
  }
  if (knownMap[normalizedKey]) {
    return knownMap[normalizedKey]
  }
  return trimmed
    .replace(/[_-]+/g, ' ')
    .toLowerCase()
    .replace(/\b\w/g, (char) => char.toUpperCase())
}

export function formatParticipationMode(rawValue: string | null | undefined): string | null {
  return formatBackendLabel(rawValue, PARTICIPATION_LABELS)
}

export function formatCompetitionStructure(rawValue: string | null | undefined): string | null {
  if (rawValue && /^(bo|best\s*of\s*)[1235]$/i.test(String(rawValue).trim())) {
    return null
  }
  return formatBackendLabel(rawValue, STRUCTURE_LABELS)
}

export interface RegistrationStatusDisplay {
  label: 'Registration Open' | 'Registration Closed'
  isOpen: boolean
}

export function getTournamentRegistrationStatus(
  rawStatus?: string | null,
  availableSlots?: number | null
): RegistrationStatusDisplay | null {
  if (!rawStatus) return null
  const upper = String(rawStatus).trim().toUpperCase()
  if (!upper) return null
  if (upper === 'OPEN' || upper === 'REGISTRATION_OPEN') {
    if (availableSlots !== undefined && availableSlots !== null && availableSlots <= 0) {
      return { label: 'Registration Closed', isOpen: false }
    }
    return { label: 'Registration Open', isOpen: true }
  }
  if (
    [
      'REGISTRATION_CLOSED',
      'CLOSED',
      'LIVE',
      'ONGOING',
      'IN_PROGRESS',
      'COMPLETED',
      'CONCLUDED',
      'CANCELLED',
      'COMING_SOON',
      'UPCOMING',
      'DRAFT',
    ].includes(upper)
  ) {
    return { label: 'Registration Closed', isOpen: false }
  }
  return null
}

export function mapBackendKnockoutRounds(
  rawRounds: any[] | undefined,
  tournamentStatus: 'LIVE' | 'PAUSED' | 'SCHEDULED' | 'COMPLETED'
): KnockoutRound[] {
  if (!Array.isArray(rawRounds) || rawRounds.length === 0) return []

  const defaultStatus =
    tournamentStatus === 'LIVE'
      ? 'LIVE'
      : tournamentStatus === 'COMPLETED'
      ? 'COMPLETED'
      : 'SCHEDULED'

  return rawRounds.map((r: any, rIdx: number) => ({
    id: r.id || `ko-round-${rIdx + 1}`,
    roundNumber: r.round || r.round_number || rIdx + 1,
    name: r.name || r.round_name || `Round ${r.round || r.round_number || rIdx + 1}`,
    status: r.status || defaultStatus,
    matches: Array.isArray(r.matches)
      ? r.matches.map((m: any, mIdx: number) => {
          const rawA = m.teamA
          const rawB = m.teamB
          const nameA = rawA?.name || m.team_a_name || m.team1_name || 'TBD'
          const nameB = rawB?.name || m.team_b_name || m.team2_name || 'TBD'
          const scoreA = rawA?.score ?? m.score_a ?? m.team_a_score
          const scoreB = rawB?.score ?? m.score_b ?? m.team_b_score
          const winnerId = m.winner_id || m.winner_team_id
          const winnerName = m.winner_name

          return {
            id: m.id || `m-${rIdx}-${mIdx}`,
            matchNumber: m.matchNumber || m.match_number || mIdx + 1,
            name: m.name || m.stage || `Match 0${m.matchNumber || m.match_number || mIdx + 1}`,
            status: m.status || 'SCHEDULED',
            scheduledTime: m.scheduledTime || m.scheduled_time,
            participantA: {
              name: nameA,
              tag: rawA?.tag || m.team_a_tag,
              avatarUrl: rawA?.avatarUrl || rawA?.logo_url || m.team_a_logo_url,
              score: scoreA,
              isWinner: Boolean(
                rawA?.isWinner ||
                  (winnerId && m.team_a_id && winnerId === m.team_a_id) ||
                  (winnerName && winnerName === nameA)
              ),
            },
            participantB: {
              name: nameB,
              tag: rawB?.tag || m.team_b_tag,
              avatarUrl: rawB?.avatarUrl || rawB?.logo_url || m.team_b_logo_url,
              score: scoreB,
              isWinner: Boolean(
                rawB?.isWinner ||
                  (winnerId && m.team_b_id && winnerId === m.team_b_id) ||
                  (winnerName && winnerName === nameB)
              ),
            },
          }
        })
      : [],
  }))
}
