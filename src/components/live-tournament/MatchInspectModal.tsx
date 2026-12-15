import { useEffect, useState } from 'react'
import { Portal, Dot, Hud } from '../ui'
import { fetchPublicMatchDetail, type EngineMatch } from '../../services/tournamentEngine'

interface MatchInspectModalProps {
  tournamentId: string
  match: EngineMatch | null
  isBattleRoyale: boolean
  onClose: () => void
}

export function MatchInspectModal({
  tournamentId,
  match,
  isBattleRoyale,
  onClose,
}: MatchInspectModalProps) {
  const [freshMatch, setFreshMatch] = useState<EngineMatch | null>(match)
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    setFreshMatch(match)
    if (!match) return
    const mid = match.match_id || match.id
    let mounted = true
    setLoading(true)
    fetchPublicMatchDetail(tournamentId, mid)
      .then((res) => {
        if (mounted && res) setFreshMatch(res)
      })
      .catch(() => {})
      .finally(() => {
        if (mounted) setLoading(false)
      })
    return () => {
      mounted = false
    }
  }, [tournamentId, match])

  if (!match || !freshMatch) return null

  const sortedParticipants = [...(freshMatch.participants || [])].sort((a, b) => {
    if (isBattleRoyale) {
      if (a.placement != null && b.placement != null) return a.placement - b.placement
      return (b.total_points || 0) - (a.total_points || 0)
    }
    return String(a.slot).localeCompare(String(b.slot))
  })

  return (
    <Portal lockScroll>
      <div
        role="dialog"
        aria-modal
        className="fixed inset-0 z-[100] flex items-center justify-center bg-void/85 p-4 backdrop-blur-md"
        onClick={onClose}
      >
        <div
          className="relative w-full max-w-2xl max-h-[85vh] overflow-y-auto border border-white/15 bg-graphite p-6 space-y-5 font-mono text-xs"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-start justify-between gap-4 border-b border-white/10 pb-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2.5">
                {freshMatch.status === 'Live' && <Dot c="bg-live" pulse />}
                <Hud className={freshMatch.status === 'Live' ? 'text-live' : freshMatch.status === 'Approved' ? 'text-ok' : 'text-cyan'}>
                  {freshMatch.status}
                </Hud>
                {freshMatch.is_bye && <span className="text-dim uppercase">· BYE</span>}
              </div>
              <h3 className="font-display text-2xl font-black uppercase text-ink">
                {freshMatch.label || `Match ${freshMatch.match_number}`}
              </h3>
              <div className="text-dim text-[11px] flex flex-wrap gap-3">
                {freshMatch.map_name && <span>Map: {freshMatch.map_name}</span>}
                {freshMatch.game_mode && <span>Mode: {freshMatch.game_mode}</span>}
                {freshMatch.scheduled_at && (
                  <span>Scheduled: {new Date(freshMatch.scheduled_at).toLocaleString('en-IN')}</span>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="text-dim hover:text-ink uppercase text-xs cursor-pointer"
            >
              Close ✕
            </button>
          </div>

          {loading && <div className="text-dim text-[11px]">Refreshing latest match telemetry...</div>}

          {!isBattleRoyale && (freshMatch.score_a != null || freshMatch.score_b != null) && (
            <div className="border border-white/10 bg-surface/40 px-4 py-3 flex items-center justify-between">
              <span className="text-dim uppercase">Official Series Score</span>
              <span className="font-display text-xl font-black text-cyan">
                {freshMatch.score_a ?? 0} — {freshMatch.score_b ?? 0}
              </span>
            </div>
          )}

          <div className="space-y-2">
            <div className="text-dim uppercase text-[11px]">Participants &amp; Result Breakdown</div>
            {sortedParticipants.length === 0 ? (
              <div className="border border-dashed border-white/10 p-6 text-center text-dim">
                Awaiting participant qualification into this fixture.
              </div>
            ) : (
              <div className="overflow-x-auto border border-white/10 bg-void">
                <table className="w-full text-left">
                  <thead>
                    <tr className="border-b border-white/10 bg-surface/40 text-dim text-[11px]">
                      <th className="p-3">{isBattleRoyale ? 'PLACE' : 'SLOT'}</th>
                      <th className="p-3">PARTICIPANT</th>
                      {isBattleRoyale && <th className="p-3 text-right">ELIMS</th>}
                      {isBattleRoyale && <th className="p-3 text-right">PLACE PTS</th>}
                      {isBattleRoyale && <th className="p-3 text-right">TOTAL PTS</th>}
                      <th className="p-3 text-right">STATUS</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/5">
                    {sortedParticipants.map((p) => {
                      const isWinner = freshMatch.winner_participant_id === p.participant_id
                      return (
                        <tr key={p.participant_id}>
                          <td className="p-3 text-dim">
                            {isBattleRoyale
                              ? p.placement != null
                                ? `#${p.placement}`
                                : `L${p.slot}`
                              : String(p.slot).replace('slot_', '').toUpperCase()}
                          </td>
                          <td className="p-3">
                            <div className="font-bold text-ink">
                              {p.team_name}
                              {isWinner && <span className="ml-2 text-cyan uppercase text-[10px]">Winner</span>}
                            </div>
                            <div className="text-[11px] text-dim">{p.username}</div>
                          </td>
                          {isBattleRoyale && <td className="p-3 text-right text-ink">{p.eliminations ?? 0}</td>}
                          {isBattleRoyale && <td className="p-3 text-right text-dim">{p.placement_points ?? 0}</td>}
                          {isBattleRoyale && <td className="p-3 text-right font-bold text-cyan">{p.total_points ?? 0}</td>}
                          <td className="p-3 text-right">
                            <span
                              className={`uppercase text-[11px] ${
                                p.qualification_status === 'qualified' || p.qualification_status === 'champion'
                                  ? 'text-ok font-bold'
                                  : p.is_eliminated
                                  ? 'text-live'
                                  : 'text-dim'
                              }`}
                            >
                              {p.qualification_status || p.result_status}
                            </span>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {freshMatch.evidence_urls && freshMatch.evidence_urls.length > 0 && (
            <div className="space-y-1.5 border-t border-white/10 pt-3">
              <div className="text-dim uppercase text-[11px]">Verification Evidence</div>
              <div className="flex flex-wrap gap-3">
                {freshMatch.evidence_urls.map((url, idx) => (
                  <a
                    key={idx}
                    href={url}
                    target="_blank"
                    rel="noreferrer"
                    className="text-cyan hover:underline"
                  >
                    Evidence #{idx + 1} ↗
                  </a>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </Portal>
  )
}
