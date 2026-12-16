import { useMemo } from 'react'
import { Hud, Dot } from '../ui'
import type { EngineMatch } from '../../services/tournamentEngine'

interface LiveBroadcastProps {
  streamUrl?: string | null
  streamStatus?: 'not_started' | 'live' | 'paused'
  title?: string
  isLive?: boolean
  featuredMatch?: EngineMatch | null
  isBattleRoyale?: boolean
}

/**
 * Parses any incoming stream URL (YouTube Watch, YouTube Live, YouTube Embed, Twitch)
 * into a safe, valid embeddable iframe URL.
 * Returns null if the URL is missing, invalid, or unconfigured.
 */
export function getEmbedStreamUrl(rawUrl?: string | null): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null
  const trimmed = rawUrl.trim()
  if (!trimmed) return null

  try {
    // 1. YouTube Live or Watch URL
    const ytMatch = trimmed.match(
      /(?:youtube\.com\/(?:watch\?v=|live\/|embed\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/
    )
    if (ytMatch && ytMatch[1]) {
      return `https://www.youtube-nocookie.com/embed/${ytMatch[1]}?autoplay=0&rel=0`
    }

    // 2. Twitch Stream
    const twitchMatch = trimmed.match(/twitch\.tv\/([a-zA-Z0-9_]{3,25})/)
    if (twitchMatch && twitchMatch[1]) {
      const hostname = typeof window !== 'undefined' ? window.location.hostname : 'localhost'
      return `https://player.twitch.tv/?channel=${twitchMatch[1]}&parent=${hostname}&autoplay=false`
    }

    // 3. Direct embed iframe URL (must be valid HTTPS from YouTube/Twitch)
    if (trimmed.startsWith('https://player.twitch.tv/') || trimmed.startsWith('https://www.youtube-nocookie.com/')) {
      return trimmed
    }
  } catch {
    return null
  }

  return null
}

export function LiveBroadcast({
  streamUrl,
  streamStatus,
  title,
  isLive,
  featuredMatch,
  isBattleRoyale,
}: LiveBroadcastProps) {
  const embedUrl = useMemo(() => getEmbedStreamUrl(streamUrl), [streamUrl])
  const effectiveStreamStatus: 'not_started' | 'live' | 'paused' =
    streamStatus || (isLive ? 'live' : 'not_started')

  if (!embedUrl && !featuredMatch) {
    return null
  }

  const slotA = featuredMatch?.participants?.find((p) => String(p.slot) === 'slot_a') || featuredMatch?.participants?.[0]
  const slotB = featuredMatch?.participants?.find((p) => String(p.slot) === 'slot_b') || featuredMatch?.participants?.[1]
  const teamsAlive = featuredMatch?.participants?.filter((p) => !p.is_eliminated).length ?? 0
  const totalTeams = featuredMatch?.participants?.length ?? 0

  return (
    <section className="border border-white/10 bg-surface/50 p-4 sm:p-6 space-y-4">
      {embedUrl && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
            <div className="flex items-center gap-2.5">
              {effectiveStreamStatus === 'live' ? (
                <>
                  <Dot c="bg-live" pulse />
                  <Hud className="text-live font-bold">LIVE</Hud>
                </>
              ) : effectiveStreamStatus === 'paused' ? (
                <>
                  <Dot c="bg-warn" />
                  <Hud className="text-warn font-bold">PAUSED</Hud>
                </>
              ) : (
                <>
                  <Dot c="bg-dim" />
                  <Hud className="text-dim">NOT STARTED</Hud>
                </>
              )}
              {title && (
                <span className="hidden font-mono text-xs text-dim sm:inline truncate max-w-md">
                  — {title}
                </span>
              )}
            </div>
          </div>

          <div className="relative aspect-video w-full overflow-hidden border border-white/10 bg-void">
            <iframe
              src={embedUrl}
              title={title || 'Tournament Live Broadcast'}
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
              allowFullScreen
              className="absolute inset-0 size-full border-0"
            />
          </div>
        </>
      )}

      {featuredMatch && (
        <div className="flex flex-wrap items-center justify-between gap-4 border border-white/10 bg-void/90 px-4 py-3 font-mono text-xs">
          <div className="flex items-center gap-3">
            {featuredMatch.status === 'Live' && <Dot c="bg-live" pulse />}
            <span className="text-dim uppercase">Currently Challenging:</span>
            <span className="font-bold text-cyan">{featuredMatch.label}</span>
            <span className={`uppercase ${featuredMatch.status === 'Live' ? 'text-live font-bold' : 'text-dim'}`}>
              {featuredMatch.status}
            </span>
          </div>

          {isBattleRoyale ? (
            <div className="flex items-center gap-4 text-ink">
              <span>
                Teams Alive: <strong className="text-cyan">{teamsAlive}</strong> / {totalTeams}
              </span>
              {featuredMatch.map_name && <span className="text-dim">Map: {featuredMatch.map_name}</span>}
            </div>
          ) : (
            <div className="flex items-center gap-3 text-ink font-display text-base uppercase">
              <span className="font-bold">{slotA?.team_name || 'TBD'}</span>
              <span className="font-mono text-sm font-black text-cyan px-2">
                {featuredMatch.score_a ?? 0} : {featuredMatch.score_b ?? 0}
              </span>
              <span className="font-bold">{slotB?.team_name || 'TBD'}</span>
            </div>
          )}
        </div>
      )}
    </section>
  )
}
