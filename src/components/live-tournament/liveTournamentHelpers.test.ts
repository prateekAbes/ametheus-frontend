import assert from 'node:assert/strict'
import test from 'node:test'
import {
  formatCompetitionStructure,
  formatParticipationMode,
  getTournamentRegistrationStatus,
  mapBackendKnockoutRounds,
} from './liveTournamentHelpers.ts'

test('getTournamentRegistrationStatus maps backend status and available slots without guessing', () => {
  assert.deepEqual(getTournamentRegistrationStatus('REGISTRATION_OPEN', 4), {
    label: 'Registration Open',
    isOpen: true,
  })
  assert.deepEqual(getTournamentRegistrationStatus('OPEN', 1), {
    label: 'Registration Open',
    isOpen: true,
  })
  assert.deepEqual(getTournamentRegistrationStatus('REGISTRATION_OPEN', 0), {
    label: 'Registration Closed',
    isOpen: false,
  })
  assert.deepEqual(getTournamentRegistrationStatus('REGISTRATION_CLOSED', 5), {
    label: 'Registration Closed',
    isOpen: false,
  })
  assert.deepEqual(getTournamentRegistrationStatus('LIVE', 0), {
    label: 'Registration Closed',
    isOpen: false,
  })
  assert.deepEqual(getTournamentRegistrationStatus('COMPLETED', 0), {
    label: 'Registration Closed',
    isOpen: false,
  })
  assert.equal(getTournamentRegistrationStatus(null, null), null)
  assert.equal(getTournamentRegistrationStatus('', 5), null)
})

test('formatParticipationMode maps backend participation codes and rejects missing/unknown values', () => {
  assert.equal(formatParticipationMode('SOLO'), 'Solo')
  assert.equal(formatParticipationMode('DUO'), 'Duo')
  assert.equal(formatParticipationMode('TRIO'), 'Trio')
  assert.equal(formatParticipationMode('SQUAD'), 'Squad')
  assert.equal(formatParticipationMode('TEAM'), 'Team')
  assert.equal(formatParticipationMode('5V5_TEAM'), '5v5 Team')
  assert.equal(formatParticipationMode(null), null)
  assert.equal(formatParticipationMode(undefined), null)
  assert.equal(formatParticipationMode(''), null)
  assert.equal(formatParticipationMode('unknown'), null)
  assert.equal(formatParticipationMode('N/A'), null)
})

test('formatCompetitionStructure maps backend competition structures without defaulting series format codes', () => {
  assert.equal(formatCompetitionStructure('SINGLE_ELIMINATION'), 'Single Elimination')
  assert.equal(formatCompetitionStructure('Double Elimination'), 'Double Elimination')
  assert.equal(formatCompetitionStructure('ROUND_ROBIN'), 'Round Robin')
  assert.equal(formatCompetitionStructure('BATTLE_ROYALE'), 'Battle Royale')
  assert.equal(formatCompetitionStructure('KNOCKOUT'), 'Knockout')
  assert.equal(formatCompetitionStructure('SWISS'), 'Swiss')
  assert.equal(formatCompetitionStructure('BO1'), null)
  assert.equal(formatCompetitionStructure('BO3'), null)
  assert.equal(formatCompetitionStructure(null), null)
  assert.equal(formatCompetitionStructure('unknown'), null)
})

test('mapBackendKnockoutRounds preserves backend teamA/teamB and legacy team_a_name match shapes', () => {
  const mapped = mapBackendKnockoutRounds(
    [
      {
        name: 'Round 1',
        matches: [
          {
            id: 'm1',
            matchNumber: 1,
            status: 'COMPLETED',
            scheduledTime: '18:00 IST',
            teamA: { name: 'Alpha Five', tag: 'A5', score: 13, isWinner: true },
            teamB: { name: 'Beta Squad', tag: 'BETA', score: 9, isWinner: false },
          },
          {
            id: 'm2',
            match_number: 2,
            status: 'SCHEDULED',
            team_a_id: 'ta',
            team_b_id: 'tb',
            team_a_name: 'Gamma',
            team_b_name: 'Delta',
            winner_id: 'tb',
          },
        ],
      },
    ],
    'LIVE'
  )

  assert.equal(mapped.length, 1)
  assert.equal(mapped[0].matches[0].participantA.name, 'Alpha Five')
  assert.equal(mapped[0].matches[0].participantA.score, 13)
  assert.equal(mapped[0].matches[0].participantA.isWinner, true)
  assert.equal(mapped[0].matches[1].participantB.name, 'Delta')
  assert.equal(mapped[0].matches[1].participantB.isWinner, true)
})
