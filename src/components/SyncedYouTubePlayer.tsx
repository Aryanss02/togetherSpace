import { useEffect, useRef, useState } from 'react'
import type { Socket } from 'socket.io-client'

type PlaybackPayload = {
  isPlaying: boolean
  currentTime: number
  updatedAt: number
}

type YouTubePlayer = {
  playVideo: () => void
  pauseVideo: () => void
  seekTo: (seconds: number, allowSeekAhead: boolean) => void
  getCurrentTime: () => number
  getPlayerState: () => number
  getIframe: () => HTMLIFrameElement
  destroy: () => void
}

type YouTubePlayerEvent = {
  target: YouTubePlayer
  data: number
}

type YouTubeApi = {
  Player: new (
    element: HTMLElement,
    options: {
      videoId: string
      playerVars: Record<string, string | number>
      events: {
        onReady: (event: { target: YouTubePlayer }) => void
        onStateChange: (event: YouTubePlayerEvent) => void
      }
    },
  ) => YouTubePlayer
}

declare global {
  interface Window {
    YT?: YouTubeApi
    onYouTubeIframeAPIReady?: () => void
  }
}

type Props = {
  videoId: string
  roomId: string
  socketRef: { current: Socket | null }
  playback: PlaybackPayload | null
}

let youtubeApiPromise: Promise<void> | null = null

function loadYouTubeApi(): Promise<void> {
  if (window.YT?.Player) {
    return Promise.resolve()
  }

  if (youtubeApiPromise) {
    return youtubeApiPromise
  }

  youtubeApiPromise = new Promise<void>((resolve, reject) => {
    const previousCallback = window.onYouTubeIframeAPIReady

    window.onYouTubeIframeAPIReady = () => {
      previousCallback?.()
      resolve()
    }

    let script = document.querySelector<HTMLScriptElement>(
      'script[src="https://www.youtube.com/iframe_api"]',
    )

    if (!script) {
      script = document.createElement('script')
      script.src = 'https://www.youtube.com/iframe_api'
      script.async = true
      script.onerror = () => {
        youtubeApiPromise = null
        reject(new Error('Unable to load YouTube Player API.'))
      }
      document.head.appendChild(script)
    }
  })

  return youtubeApiPromise
}

export default function SyncedYouTubePlayer({
  videoId,
  roomId,
  socketRef,
  playback,
}: Props) {
  const hostRef = useRef<HTMLDivElement | null>(null)
  const playerRef = useRef<YouTubePlayer | null>(null)
  const playbackRef = useRef(playback)
  const suppressUntilRef = useRef(0)

  const lastSampleRef = useRef<{
    time: number
    at: number
    state: number
  } | null>(null)

  const [playerError, setPlayerError] = useState('')

  function emitPlayback(isPlaying: boolean, currentTime: number) {
    if (!Number.isFinite(currentTime) || currentTime < 0) return

    const socket = socketRef.current

    if (!socket?.connected) return

    socket.emit('room:watch:playback:set', {
      roomId,
      isPlaying,
      currentTime,
    })
  }

  function applyRemotePlayback(
    player: YouTubePlayer,
    payload: PlaybackPayload,
  ) {
    const elapsed = payload.isPlaying
      ? Math.max(0, (Date.now() - payload.updatedAt) / 1000)
      : 0

    const targetTime = payload.currentTime + elapsed
    const currentTime = player.getCurrentTime()

    suppressUntilRef.current = Date.now() + 700

    if (
      Number.isFinite(currentTime) &&
      Math.abs(currentTime - targetTime) > 0.8
    ) {
      player.seekTo(targetTime, true)
    }

    if (payload.isPlaying) {
      player.playVideo()
    } else {
      player.pauseVideo()
    }

    lastSampleRef.current = {
      time: targetTime,
      at: Date.now(),
      state: payload.isPlaying ? 1 : 2,
    }
  }

  useEffect(() => {
    playbackRef.current = playback

    const player = playerRef.current

    if (player && playback) {
      applyRemotePlayback(player, playback)
    }
  }, [playback])

  useEffect(() => {
    let cancelled = false
    let pollTimer: number | undefined

    async function initializePlayer() {
      try {
        await loadYouTubeApi()

        if (cancelled || !hostRef.current || !window.YT?.Player) {
          return
        }

        const player = new window.YT.Player(hostRef.current, {
          videoId,
          playerVars: {
            autoplay: 0,
            controls: 1,
            rel: 0,
            playsinline: 1,
            origin: window.location.origin,
          },
          events: {
            onReady: (event) => {
              if (cancelled) return

              playerRef.current = event.target

              const iframe = event.target.getIframe()
              iframe.style.width = '100%'
              iframe.style.height = '100%'
              iframe.style.border = '0'

              lastSampleRef.current = {
                time: event.target.getCurrentTime(),
                at: Date.now(),
                state: event.target.getPlayerState(),
              }

              if (playbackRef.current) {
                applyRemotePlayback(event.target, playbackRef.current)
              }
            },

            onStateChange: (event) => {
              const now = Date.now()
              const currentTime = event.target.getCurrentTime()
              const state = event.data

              if (
                now < suppressUntilRef.current ||
                !Number.isFinite(currentTime)
              ) {
                lastSampleRef.current = {
                  time: currentTime,
                  at: now,
                  state,
                }
                return
              }

              if (state === 1 || state === 2) {
                emitPlayback(state === 1, currentTime)
              }

              lastSampleRef.current = {
                time: currentTime,
                at: now,
                state,
              }
            },
          },
        })

        playerRef.current = player

        pollTimer = window.setInterval(() => {
          const currentPlayer = playerRef.current

          if (!currentPlayer) return

          const now = Date.now()
          const currentTime = currentPlayer.getCurrentTime()
          const state = currentPlayer.getPlayerState()

          if (!Number.isFinite(currentTime)) return

          const previous = lastSampleRef.current

          if (
            now >= suppressUntilRef.current &&
            previous &&
            (state === 1 || state === 2)
          ) {
            const elapsed = (now - previous.at) / 1000

            const expectedTime =
              previous.time + (previous.state === 1 ? elapsed : 0)

            if (Math.abs(currentTime - expectedTime) > 1.5) {
              emitPlayback(state === 1, currentTime)
            }
          }

          lastSampleRef.current = {
            time: currentTime,
            at: now,
            state,
          }
        }, 500)
      } catch {
        if (!cancelled) {
          setPlayerError('YouTube player could not be loaded. Refresh and try again.')
        }
      }
    }

    void initializePlayer()

    return () => {
      cancelled = true

      if (pollTimer !== undefined) {
        window.clearInterval(pollTimer)
      }

      const player = playerRef.current
      playerRef.current = null

      player?.destroy()
    }
  }, [videoId, roomId])

  return (
    <div className="relative h-full w-full bg-black">
      <div ref={hostRef} className="h-full w-full" />

      {playerError && (
        <p className="absolute inset-x-3 bottom-3 rounded-lg bg-black/80 p-3 text-xs text-red-300">
          {playerError}
        </p>
      )}
    </div>
  )
}