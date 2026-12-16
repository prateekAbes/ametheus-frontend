import { apiClient, getWebSocketTickerUrl } from './apiClient'

export type EngineTournamentFormat = 'elimination' | 'battle_royale'

export type EngineTournamentStatus =
  | 'draft'
  | 'scheduled'
  | 'registration_open'
  | 'registration_closed'
  | 'live'
  | 'paused'
  | 'frozen'
  | 'completed'
  | 'cancelled'

export type EngineMatchStatus =
  | 'Draft'
  | 'Scheduled'
  | 'Check-in'
  | 'Ready'
  | 'Live'
  | 'Completed'
  | 'Result Submitted'
  | 'Pending Approval'
  | 'Approved'
  | 'Disputed'
  | 'Cancelled'
  | 'Postponed'

export interface EngineStageConfig {
  name: string
  order_index: number
  stage_type: string
  rounds_count: number
  matches_per_round: number
  qualification_cutoff?: number | null
  lobby_capacity?: number | null
  allocation_strategy: string
}

export interface CustomScoringRule {
  id: string
  label: string
  points: number
}

export interface TournamentAwardRecord {
  award_id: string
  tournament_id: string
  player_id: string
  username?: string
  display_name?: string
  title: string
  rating_delta: number
  reason?: string
  previous_rating?: number | null
  new_rating?: number | null
  created_at?: string
}

export interface EngineFormatConfig {
  // Elimination
  seeding_mode?: 'seeded' | 'random' | string
  best_of?: 1 | 3 | number
  third_place_match?: boolean
  // Battle Royale
  lobby_capacity?: number
  matches_per_round?: number
  rounds_count?: number
  points_table?: Record<string, number>
  placement_points_table?: Record<string, number>
  points_per_kill?: number
  points_per_zone?: number
  custom_scoring_rules?: CustomScoringRule[]
  quick_bonus_presets?: number[]
  tiebreakers?: string[]
  allocation_strategy?: 'random' | 'balanced' | 'seeded' | string
  stage_cutoffs?: number[]
  stages?: EngineStageConfig[]
  // Website Leaderboard Rating Presets (Both formats)
  winner_rating_delta?: number
  mvp_rating_delta?: number
  most_kills_rating_delta?: number
}

export type EngineStreamStatus = 'not_started' | 'live' | 'paused'

export interface EngineBroadcast {
  youtube_url?: string | null
  stream_url?: string | null
  stream_status?: EngineStreamStatus
  is_live?: boolean
  overlay_enabled?: boolean
  featured_match_id?: string | null
}

export interface EngineChampion {
  user_id?: string
  team_name?: string
  username?: string
  participant_id?: string
  team_id?: string
  match_id?: string
  name?: string
  id?: string
}

export interface EngineStage {
  stage_id: string
  id: string
  tournament_id: string
  name: string
  order_index: number
  stage_type: string
  status: string
  qualification_cutoff?: number | null
  lobby_capacity?: number | null
  rounds_count?: number
  matches_per_round?: number
  allocation_strategy: string
}

export interface RosterMember {
  user_id: string
  username: string
  display_name: string
  kills?: number
}

export interface TopFraggerSummary {
  user_id: string
  username: string
  display_name: string
  team_name: string
  participant_key: string
  kills: number
}

export interface RatingAwardRecord {
  award_id: string
  tournament_id: string
  round_id?: string | null
  match_id?: string | null
  player_id: string
  username?: string
  delta: number
  role_tag: string
  reason?: string
  previous_rating?: number
  new_rating?: number
  created_at?: string
}

export interface PreviousRoundWinnerItem {
  participant_key: string
  user_id: string
  team_id?: string | null
  team_name: string
  username: string
  roster_user_ids?: string[]
  roster_members?: RosterMember[]
  rank?: number | null
  qualified?: boolean
  rating?: number
  source_round_id: string
  source_round_name: string
  source_round_number: number
  source_match_id?: string | null
  source_match_label?: string | null
}

export interface RoundStandingEntry {
  participant_key: string
  user_id: string
  team_id?: string | null
  team_name: string
  username: string
  roster_user_ids?: string[]
  roster_members?: RosterMember[]
  is_alive?: boolean
  is_eliminated?: boolean
  placement?: number | null
  kills: number
  zones_survived?: number
  zone_points?: number
  custom_counts?: Record<string, number>
  custom_points?: number
  placement_points: number
  bonus_points?: number
  total_points: number
  rank: number
  qualified: boolean
  rating?: number
  rating_delta?: number
  rating_award_tags?: string[]
  auto_compute_total?: boolean
  auto_compute_placement?: boolean
  sync_kills_from_roster?: boolean
}

export interface ParentParticipantItem {
  participant_key: string
  team_id?: string | null
  user_id: string
  roster_user_ids: string[]
  roster_members?: RosterMember[]
  team_name: string
  username: string
  is_solo?: boolean
  seed?: number | null
  rating?: number
}

export interface EngineRound {
  round_id: string
  id: string
  tournament_id: string
  stage_id: string
  name: string
  round_number: number
  matches_required: number
  status: string
  lobby_capacity?: number | null
  notes?: string | null
  participants?: ParentParticipantItem[]
  standings?: RoundStandingEntry[]
  top_fragger?: TopFraggerSummary | null
  is_completed?: boolean
  winners?: PreviousRoundWinnerItem[]
  rating_awards?: RatingAwardRecord[]
  matches?: EngineMatch[]
}

export interface EngineParticipant {
  participant_id: string
  id: string
  participant_key?: string
  tournament_id: string
  stage_id: string
  round_id: string
  match_id: string
  slot: string | number
  user_id: string
  roster_user_ids: string[]
  roster_members?: RosterMember[]
  team_id?: string | null
  team_name: string
  username: string
  is_solo?: boolean
  seed?: number | null
  rating?: number
  checked_in: boolean
  checked_in_at?: string | null
  alive_count?: number | null
  is_eliminated: boolean
  qualification_status?: string | null
  placement?: number | null
  eliminations: number
  placement_points: number
  kill_points: number
  bonus_points: number
  total_points: number
  result_status: string
}

export interface EngineMatch {
  match_id: string
  id: string
  tournament_id: string
  stage_id: string
  round_id: string
  match_number: number
  label: string
  scheduled_at?: string | null
  status: EngineMatchStatus | string
  map_name?: string | null
  game_mode?: string | null
  instructions?: string | null
  evidence_urls: string[]
  is_bye: boolean
  is_third_place?: boolean
  best_of?: number
  lobby_capacity?: number | null
  next_match_id?: string | null
  next_slot?: 'slot_a' | 'slot_b' | null
  third_place_match_id?: string | null
  third_place_slot?: 'slot_a' | 'slot_b' | null
  winner_participant_id?: string | null
  score_a?: number | null
  score_b?: number | null
  live_score?: Record<string, any>
  pending_result?: Record<string, any> | null
  approved_result_version?: number
  approved_at?: string | null
  updated_at?: string | null
  participants: EngineParticipant[]
  rating_awards?: RatingAwardRecord[]
  // Only populated on admin or authorized participant /my-matches endpoints
  room_credentials?: { room_id?: string | null; room_password?: string | null } | null
  credentials_visible?: boolean
  my_participant?: EngineParticipant | null
  admin_notes?: string | null
}

export interface EngineTournamentSummary {
  tournament_id: string
  id: string
  parent_tournament_id?: string
  live_tournament_scheduled?: boolean
  slug: string
  name: string
  title: string
  game: string
  game_id?: string
  format: EngineTournamentFormat
  status: EngineTournamentStatus
  display_status?: string
  is_live?: boolean
  registration_capacity: number
  max_teams?: number
  team_size: number
  is_solo?: boolean
  participation_mode?: string
  registered_teams?: number
  confirmed_teams?: number
  registered_teams_count?: number
  registered_players_count?: number
  registered_participants_count?: number
  default_lobby_capacity?: number
  lobby_capacity?: number
  participants?: ParentParticipantItem[]
  banner_url?: string
  hero_banner_url?: string | null
  registration_deadline?: string | null
  starts_at?: string | null
  entry_fee?: number
  prize_pool?: number
  prize_distribution?: Array<Record<string, any>>
  rules?: any[]
  schedule?: any[]
  format_config: EngineFormatConfig
  broadcast: EngineBroadcast
  champion?: EngineChampion | null
  final_results?: Array<Record<string, any>>
  final_winners?: Array<Record<string, any>>
  tournament_awards?: TournamentAwardRecord[]
  featured_match?: EngineMatch | null
  currently_challenging?: {
    match_id?: string
    round_id?: string
    label: string
    status: string
    summary: string
    score_a?: number | null
    score_b?: number | null
    slot_a?: string | null
    slot_b?: string | null
    teams_alive?: number
    total_teams?: number
  } | null
}

export interface EngineStructureResponse {
  tournament: EngineTournamentSummary
  stages: EngineStage[]
  rounds: EngineRound[]
  matches: EngineMatch[]
  previous_round_winners?: PreviousRoundWinnerItem[]
}

export interface EngineStandingRow {
  rank: number
  participant_id?: string
  team_id?: string | null
  user_id: string
  team_name: string
  username: string
  roster_user_ids?: string[]
  seed?: number | null
  matches_played: number
  wins: number
  total_eliminations: number
  total_placement_points: number
  total_kill_points: number
  total_custom_points?: number
  total_bonus_points: number
  total_points: number
  best_placement?: number | null
  latest_placement?: number | null
  alive_count?: number | null
  is_eliminated: boolean
  qualification_status?: string | null
  result_status?: string | null
}

export interface EngineLeaderboardResponse {
  tournament_id: string
  format: EngineTournamentFormat
  scope: 'match' | 'round' | 'overall'
  match_id?: string | null
  round_id?: string | null
  stage_id?: string | null
  approved_matches_count?: number
  matches_count?: number
  champion?: EngineChampion | null
  standings: EngineStandingRow[]
}

export interface EngineAuditLogEntry {
  audit_id: string
  id: string
  tournament_id: string
  stage_id?: string | null
  round_id?: string | null
  match_id?: string | null
  action: string
  actor_admin_id: string
  timestamp: string
  previous_value?: any
  new_value?: any
  reason?: string | null
}

export function getTournamentWebSocketUrl(): string {
  return getWebSocketTickerUrl()
}

// Public Endpoints
export async function fetchLiveTournamentsEngine(includeDrafts = false): Promise<EngineTournamentSummary[]> {
  const q = includeDrafts ? '?include_drafts=true' : ''
  const res = await apiClient<{ tournaments: EngineTournamentSummary[] }>(`/tournaments/live${q}`)
  return Array.isArray(res?.tournaments) ? res.tournaments : []
}

export async function fetchTournamentStructureEngine(tournamentId: string): Promise<EngineStructureResponse> {
  return apiClient<EngineStructureResponse>(`/tournaments/${encodeURIComponent(tournamentId)}/structure`)
}

export async function fetchTournamentLeaderboards(
  tournamentId: string,
  params: {
    scope: 'match' | 'round' | 'overall'
    match_id?: string
    round_id?: string
    stage_id?: string
  },
): Promise<EngineLeaderboardResponse> {
  const sp = new URLSearchParams({ scope: params.scope })
  if (params.match_id) sp.set('match_id', params.match_id)
  if (params.round_id) sp.set('round_id', params.round_id)
  if (params.stage_id) sp.set('stage_id', params.stage_id)
  return apiClient<EngineLeaderboardResponse>(
    `/tournaments/${encodeURIComponent(tournamentId)}/leaderboards?${sp.toString()}`,
  )
}

export async function fetchPublicMatchDetail(
  tournamentId: string,
  matchId: string,
): Promise<EngineMatch> {
  return apiClient<EngineMatch>(
    `/tournaments/${encodeURIComponent(tournamentId)}/matches/${encodeURIComponent(matchId)}`,
  )
}

// Authenticated Participant Endpoints
export async function fetchMyTournamentMatches(
  tournamentId: string,
): Promise<{ tournament_id: string; matches: EngineMatch[] }> {
  return apiClient<{ tournament_id: string; matches: EngineMatch[] }>(
    `/tournaments/${encodeURIComponent(tournamentId)}/my-matches`,
  )
}

export async function checkInMatchEngine(
  tournamentId: string,
  matchId: string,
): Promise<{ status: string; participant: EngineParticipant }> {
  return apiClient<{ status: string; participant: EngineParticipant }>(
    `/tournaments/${encodeURIComponent(tournamentId)}/matches/${encodeURIComponent(matchId)}/check-in`,
    { method: 'POST' },
  )
}

// Admin Competition Management Endpoints
export interface EligibleParentTournament {
  tournament_id: string
  id: string
  slug: string
  name: string
  title: string
  game: string
  game_name: string
  game_id?: string
  status: string
  parent_status: string
  registration_capacity: number
  max_teams: number
  team_size: number
  is_solo: boolean
  participation_mode: string
  registered_teams_count: number
  registered_teams: number
  registered_players_count?: number
  registered_team_rosters_count?: number
  registered_participants_count?: number
  default_lobby_capacity?: number
  participants?: ParentParticipantItem[]
  starts_at?: string | null
  prize_pool?: number
}

export async function fetchEligibleLiveParentTournaments(): Promise<EligibleParentTournament[]> {
  const res = await apiClient<{ tournaments: EligibleParentTournament[] }>('/admin/live-tournaments/eligible')
  return Array.isArray(res?.tournaments) ? res.tournaments : []
}

export async function fetchAdminLiveTournaments(): Promise<EngineTournamentSummary[]> {
  const res = await apiClient<{ tournaments: EngineTournamentSummary[] }>('/admin/live-tournaments')
  return Array.isArray(res?.tournaments) ? res.tournaments : []
}

export async function createEngineTournament(payload: {
  tournament_id: string
  parent_tournament_id?: string
  format: EngineTournamentFormat
  lobby_capacity?: number
  format_config?: EngineFormatConfig
  broadcast?: Partial<EngineBroadcast>
  description?: string
}): Promise<EngineTournamentSummary> {
  return apiClient<EngineTournamentSummary>('/admin/live-tournaments', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export async function updateEngineTournament(
  tournamentId: string,
  payload: Record<string, any>,
): Promise<EngineTournamentSummary> {
  return apiClient<EngineTournamentSummary>(`/admin/tournaments/${encodeURIComponent(tournamentId)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  })
}

export async function generateEngineStructure(
  tournamentId: string,
  options: { preview?: boolean; random_seed?: number } = {},
): Promise<any> {
  return apiClient(`/admin/tournaments/${encodeURIComponent(tournamentId)}/generate-structure`, {
    method: 'POST',
    body: JSON.stringify(options),
  })
}

export async function listAdminEngineMatches(
  tournamentId: string,
): Promise<{ tournament_id: string; matches: EngineMatch[] }> {
  return apiClient<{ tournament_id: string; matches: EngineMatch[] }>(
    `/admin/tournaments/${encodeURIComponent(tournamentId)}/matches`,
  )
}

export async function updateEngineAssignments(
  tournamentId: string,
  matchId: string,
  payload: { assignments: Array<Record<string, any>>; reason?: string },
): Promise<any> {
  return apiClient(
    `/admin/tournaments/${encodeURIComponent(tournamentId)}/matches/${encodeURIComponent(matchId)}/assignments`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    },
  )
}

export async function transitionEngineMatchStatus(
  tournamentId: string,
  matchId: string,
  payload: {
    status: EngineMatchStatus | string
    room_credentials?: { room_id?: string; room_password?: string }
    scheduled_at?: string
    map_name?: string
    instructions?: string
    featured_match?: boolean
    reason?: string
  },
): Promise<EngineMatch> {
  return apiClient<EngineMatch>(
    `/admin/tournaments/${encodeURIComponent(tournamentId)}/matches/${encodeURIComponent(matchId)}/status`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    },
  )
}

export async function updateEngineLiveTelemetry(
  tournamentId: string,
  matchId: string,
  payload: {
    participant_updates?: Array<{
      participant_id?: string
      user_id?: string
      alive_count?: number
      is_eliminated?: boolean
      eliminations?: number
    }>
    score_a?: number
    score_b?: number
    live_score?: Record<string, any>
  },
): Promise<any> {
  return apiClient(
    `/admin/tournaments/${encodeURIComponent(tournamentId)}/matches/${encodeURIComponent(matchId)}/live-telemetry`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    },
  )
}

export async function submitEngineMatchResult(
  tournamentId: string,
  matchId: string,
  payload: Record<string, any>,
): Promise<EngineMatch> {
  return apiClient<EngineMatch>(
    `/admin/tournaments/${encodeURIComponent(tournamentId)}/matches/${encodeURIComponent(matchId)}/submit-result`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
  )
}

export async function approveEngineMatchResult(
  tournamentId: string,
  matchId: string,
  approvalIdempotencyKey?: string,
): Promise<any> {
  return apiClient(
    `/admin/tournaments/${encodeURIComponent(tournamentId)}/matches/${encodeURIComponent(matchId)}/approve-result`,
    {
      method: 'POST',
      headers: approvalIdempotencyKey ? { 'Idempotency-Key': approvalIdempotencyKey } : undefined,
      body: JSON.stringify({ approval_idempotency_key: approvalIdempotencyKey }),
    },
  )
}

export async function overrideEngineMatchResult(
  tournamentId: string,
  matchId: string,
  payload: {
    reason: string
    winner_participant_id?: string
    winner_user_id?: string
    score_a?: number
    score_b?: number
    resolution_type?: string
    results?: Array<Record<string, any>>
    force_recalculate?: boolean
  },
): Promise<any> {
  return apiClient(
    `/admin/tournaments/${encodeURIComponent(tournamentId)}/matches/${encodeURIComponent(matchId)}/override`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
  )
}

export async function updateEngineBroadcast(
  tournamentId: string,
  payload: Partial<EngineBroadcast>,
): Promise<{ status: string; tournament_id: string; broadcast: EngineBroadcast }> {
  return apiClient(
    `/admin/tournaments/${encodeURIComponent(tournamentId)}/broadcast`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    },
  )
}

export async function fetchEngineAuditLogs(
  tournamentId: string,
  limit = 100,
): Promise<EngineAuditLogEntry[]> {
  const res = await apiClient<{ tournament_id: string; audit_logs: EngineAuditLogEntry[] }>(
    `/admin/tournaments/${encodeURIComponent(tournamentId)}/audit-logs?limit=${limit}`,
  )
  return Array.isArray(res?.audit_logs) ? res.audit_logs : []
}

export async function fetchInheritedParticipants(tournamentId: string): Promise<{
  tournament_id: string
  is_solo: boolean
  participation_mode: string
  default_lobby_capacity: number
  total_participants: number
  participants: ParentParticipantItem[]
  previous_round_winners?: PreviousRoundWinnerItem[]
}> {
  return apiClient(
    `/admin/live-tournaments/${encodeURIComponent(tournamentId)}/participants`,
  )
}

export async function createFormatRound(
  tournamentId: string,
  payload: {
    name?: string
    lobby_capacity?: number
    notes?: string
    status?: string
    participant_keys?: string[]
    assign_all_parent?: boolean
  } = {},
): Promise<EngineRound> {
  return apiClient<EngineRound>(
    `/admin/live-tournaments/${encodeURIComponent(tournamentId)}/rounds`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
  )
}

export async function updateFormatRound(
  tournamentId: string,
  roundId: string,
  payload: {
    name?: string
    status?: string
    lobby_capacity?: number
    notes?: string
    participant_keys?: string[]
    standings?: Array<{
      participant_key: string
      kills?: number
      placement_points?: number
      total_points?: number
      rank?: number
      qualified?: boolean
      auto_compute_total?: boolean
    }>
  },
): Promise<EngineRound> {
  return apiClient<EngineRound>(
    `/admin/live-tournaments/${encodeURIComponent(tournamentId)}/rounds/${encodeURIComponent(roundId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    },
  )
}

export async function deleteFormatRound(
  tournamentId: string,
  roundId: string,
): Promise<{ status: string; tournament_id: string; round_id: string }> {
  return apiClient(
    `/admin/live-tournaments/${encodeURIComponent(tournamentId)}/rounds/${encodeURIComponent(roundId)}`,
    {
      method: 'DELETE',
    },
  )
}

export async function advanceRoundCompetitors(
  tournamentId: string,
  roundId: string,
  payload: {
    top_n?: number
    qualified_only?: boolean
    target_round_id?: string
  } = {},
): Promise<any> {
  return apiClient(
    `/admin/live-tournaments/${encodeURIComponent(tournamentId)}/rounds/${encodeURIComponent(roundId)}/advance`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
  )
}

export async function createEliminationMatch(
  tournamentId: string,
  roundId: string,
  payload: {
    competitor_a_id?: string
    competitor_b_id?: string
    is_bye?: boolean
    label?: string
    status?: string
    auto_pair?: boolean
  },
): Promise<any> {
  return apiClient(
    `/admin/live-tournaments/${encodeURIComponent(tournamentId)}/rounds/${encodeURIComponent(roundId)}/matches`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
  )
}

export async function updateEliminationMatch(
  tournamentId: string,
  matchId: string,
  payload: {
    status?: string
    score_a?: number
    score_b?: number
    winner_id?: string
    competitor_a_id?: string
    competitor_b_id?: string
    is_bye?: boolean
    label?: string
    room_id?: string
    room_password?: string
    stream_url?: string
    clear_competitor_a?: boolean
    clear_competitor_b?: boolean
  },
): Promise<EngineMatch> {
  return apiClient<EngineMatch>(
    `/admin/live-tournaments/${encodeURIComponent(tournamentId)}/matches/${encodeURIComponent(matchId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    },
  )
}

export async function deleteEliminationMatch(
  tournamentId: string,
  matchId: string,
): Promise<{ status: string; tournament_id: string; match_id: string }> {
  return apiClient(
    `/admin/live-tournaments/${encodeURIComponent(tournamentId)}/matches/${encodeURIComponent(matchId)}`,
    {
      method: 'DELETE',
    },
  )
}

export async function transitionLiveTournamentStatus(
  tournamentId: string,
  status: 'Scheduled' | 'Live' | 'Paused' | 'Completed',
): Promise<any> {
  return apiClient(
    `/admin/live-tournaments/${encodeURIComponent(tournamentId)}/status`,
    {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    },
  )
}

export async function updateBrLiveDeskScores(
  tournamentId: string,
  roundId: string,
  standings: Array<Partial<RoundStandingEntry> & { participant_key: string }>,
): Promise<EngineRound> {
  return apiClient<EngineRound>(
    `/admin/live-tournaments/${encodeURIComponent(tournamentId)}/rounds/${encodeURIComponent(roundId)}/scores`,
    {
      method: 'PATCH',
      body: JSON.stringify({ standings }),
    },
  )
}

export async function updateEliminationLiveDeskScores(
  tournamentId: string,
  matchId: string,
  payload: {
    score_a: number
    score_b: number
    winner_id?: string
    status?: string
    crown_champion?: boolean
  },
): Promise<EngineMatch> {
  return apiClient<EngineMatch>(
    `/admin/live-tournaments/${encodeURIComponent(tournamentId)}/matches/${encodeURIComponent(matchId)}/scores`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    },
  )
}

export async function updateTournamentRules(
  tournamentId: string,
  rules: Partial<EngineFormatConfig>,
): Promise<{ status: string; tournament_id: string; format: string; format_config: EngineFormatConfig }> {
  return apiClient(
    `/admin/live-tournaments/${encodeURIComponent(tournamentId)}/rules`,
    {
      method: 'PATCH',
      body: JSON.stringify(rules),
    },
  )
}

export async function applyBrRoundBulkAction(
  tournamentId: string,
  roundId: string,
  payload: {
    action:
      | 'increment_zone'
      | 'increment_kill'
      | 'increment_custom_rule'
      | 'add_bonus'
      | 'set_eliminated'
      | 'set_alive'
      | 'set_placement'
      | 'player_kill'
    participant_keys?: string[]
    delta?: number
    player_user_id?: string
    placement?: number | null
    rule_id?: string
  },
): Promise<EngineRound> {
  return apiClient<EngineRound>(
    `/admin/live-tournaments/${encodeURIComponent(tournamentId)}/rounds/${encodeURIComponent(roundId)}/bulk-action`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
  )
}

export async function fetchTournamentRatingAwards(
  tournamentId: string,
  params?: { round_id?: string; match_id?: string },
): Promise<{ tournament_id: string; awards: RatingAwardRecord[] }> {
  const sp = new URLSearchParams()
  if (params?.round_id) sp.set('round_id', params.round_id)
  if (params?.match_id) sp.set('match_id', params.match_id)
  const qs = sp.toString() ? `?${sp.toString()}` : ''
  return apiClient(
    `/admin/live-tournaments/${encodeURIComponent(tournamentId)}/rating-awards${qs}`,
  )
}

export async function awardWebsiteRatings(
  tournamentId: string,
  payload: {
    round_id?: string
    match_id?: string
    awards: Array<{ player_id: string; delta: number; role_tag: string; reason?: string }>
  },
): Promise<{ status: string; tournament_id: string; round_id?: string | null; match_id?: string | null; awards: RatingAwardRecord[] }> {
  return apiClient(
    `/admin/live-tournaments/${encodeURIComponent(tournamentId)}/rating-awards`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
  )
}

export async function finalizeTournamentAwards(
  tournamentId: string,
  payload: {
    final_winners?: Array<{
      placement?: string
      participant_key?: string
      user_id?: string
      team_id?: string | null
      team_name?: string
      username?: string
    }>
    awards?: Array<{
      player_id: string
      title: string
      rating_delta?: number
      reason?: string
    }>
  },
): Promise<{
  status: string
  tournament_id: string
  final_winners: Array<Record<string, any>>
  champion?: EngineChampion | null
  awards_added: TournamentAwardRecord[]
  tournament_awards: TournamentAwardRecord[]
}> {
  return apiClient(
    `/admin/live-tournaments/${encodeURIComponent(tournamentId)}/finalize-awards`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
  )
}
