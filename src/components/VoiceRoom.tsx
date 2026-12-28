import { useCallback, useEffect, useRef, useState } from 'react'
import Peer from 'simple-peer'
import type { Socket } from 'socket.io-client'
import {
  Mic, MicOff, Phone, PhoneOff, Users, Video, VideoOff,
} from 'lucide-react'

type VoiceMember = {
  user: {
    id: string
    name: string
    avatar?: string | null
  }
}

type VoiceRoomProps = {
  socket: Socket | null
  roomId: string
  members: VoiceMember[]
}

type VoiceSignal = {
  fromSocketId: string
  signalType: 'offer' | 'answer' | 'ice-candidate'
  signal: Peer.SignalData
}

export default function VoiceRoom({
  socket,
  roomId,
  members,
}: VoiceRoomProps) {
  const [joined, setJoined] = useState(false)
  const [muted, setMuted] = useState(false)
  const [videoEnabled, setVideoEnabled] = useState(false)
  const [error, setError] = useState('')
  const [participants, setParticipants] = useState<string[]>([])
  const [voicePresence, setVoicePresence] = useState<
    Array<{ socketId: string; userId?: string }>
  >([])
  const [, setVideoRevision] = useState(0)

  const localStreamRef = useRef<MediaStream | null>(null)
  const peersRef = useRef<Map<string, Peer.Instance>>(new Map())
  const audioRefs = useRef<Map<string, HTMLAudioElement>>(new Map())
  const videoRefs = useRef<Map<string, HTMLVideoElement>>(new Map())
  const remoteStreamsRef = useRef<Map<string, MediaStream>>(new Map())
  const peerUserIdsRef = useRef<Map<string, string>>(new Map())
  const joinedRef = useRef(false)

  const refreshVideo = () => setVideoRevision(value => value + 1)

  const cleanup = useCallback((notifyServer = true) => {
    if (notifyServer && joinedRef.current) {
      socket?.emit('voice:leave', { roomId })
    }

    joinedRef.current = false

    peersRef.current.forEach(peer => peer.destroy())
    peersRef.current.clear()
    peerUserIdsRef.current.clear()

    audioRefs.current.forEach(audio => {
      audio.srcObject = null
    })
    audioRefs.current.clear()

    videoRefs.current.forEach(video => {
      video.srcObject = null
    })
    videoRefs.current.clear()
    remoteStreamsRef.current.clear()

    localStreamRef.current?.getTracks().forEach(track => track.stop())
    localStreamRef.current = null

    setJoined(false)
    setMuted(false)
    setVideoEnabled(false)
    setParticipants([])
    setVoicePresence([])
    refreshVideo()
  }, [roomId, socket])

  useEffect(() => {
    if (!socket) return

    const createPeer = (
      targetSocketId: string,
      initiator: boolean,
      peerUserId?: string,
    ) => {
      if (!localStreamRef.current || peersRef.current.has(targetSocketId)) {
        return
      }

      const peer = new Peer({
        initiator,
        trickle: true,
        stream: localStreamRef.current,
        config: {
          iceServers: [
            { urls: 'stun:stun.l.google.com:19302' },
          ],
        },
      })

      peersRef.current.set(targetSocketId, peer)
      if (peerUserId) peerUserIdsRef.current.set(targetSocketId, peerUserId)

      peer.on('signal', signal => {
        const signalType =
          'type' in signal && signal.type === 'offer'
            ? 'offer'
            : 'type' in signal && signal.type === 'answer'
              ? 'answer'
              : 'ice-candidate'

        socket.emit('voice:signal', {
          roomId,
          targetSocketId,
          signalType,
          signal,
        })
      })

      peer.on('stream', stream => {
        remoteStreamsRef.current.set(targetSocketId, stream)

        const audio = audioRefs.current.get(targetSocketId)
        if (audio) {
          audio.srcObject = stream
          void audio.play().catch(() => {
            setError('Tap the page once to enable remote audio playback.')
          })
        }

        const video = videoRefs.current.get(targetSocketId)
        if (video) {
          video.srcObject = stream
          void video.play().catch(() => {})
        }

        stream.getVideoTracks().forEach(track => {
          track.addEventListener('ended', refreshVideo)
          track.addEventListener('mute', refreshVideo)
          track.addEventListener('unmute', refreshVideo)
        })

        stream.addEventListener('addtrack', refreshVideo)
        stream.addEventListener('removetrack', refreshVideo)
        refreshVideo()
      })

      peer.on('close', () => {
        peersRef.current.delete(targetSocketId)
        peerUserIdsRef.current.delete(targetSocketId)
        remoteStreamsRef.current.delete(targetSocketId)

        const audio = audioRefs.current.get(targetSocketId)
        if (audio) audio.srcObject = null

        const video = videoRefs.current.get(targetSocketId)
        if (video) video.srcObject = null

        audioRefs.current.delete(targetSocketId)
        videoRefs.current.delete(targetSocketId)

        setParticipants(current =>
          current.filter(id => id !== targetSocketId),
        )
        refreshVideo()
      })

      peer.on('error', peerError => {
        console.error('Voice peer error:', peerError)
      })

      setParticipants(current =>
        current.includes(targetSocketId)
          ? current
          : [...current, targetSocketId],
      )
    }

    const handlePeers = (
      peers: Array<{ socketId: string; userId?: string }>,
    ) => {
      if (!joinedRef.current || !Array.isArray(peers)) return

      peers.forEach(peer => {
        if (peer.socketId !== socket.id) {
          createPeer(peer.socketId, false, peer.userId)
        }
      })
    }

    const handlePeerJoined = (peer: {
      socketId: string
      userId?: string
    }) => {
      if (!joinedRef.current || !peer?.socketId) return
      createPeer(peer.socketId, true, peer.userId)
    }

    const handleSignal = (data: VoiceSignal) => {
      if (!joinedRef.current || !data?.fromSocketId || !data.signal) return

      let peer = peersRef.current.get(data.fromSocketId)

      if (!peer) {
        createPeer(data.fromSocketId, false)
        peer = peersRef.current.get(data.fromSocketId)
      }

      try {
        peer?.signal(data.signal)
      } catch (signalError) {
        console.error('Unable to process voice signal:', signalError)
      }
    }

    const handlePeerLeft = (data: { socketId: string }) => {
      const peer = peersRef.current.get(data.socketId)
      peer?.destroy()
      peersRef.current.delete(data.socketId)
      peerUserIdsRef.current.delete(data.socketId)
      remoteStreamsRef.current.delete(data.socketId)

      const audio = audioRefs.current.get(data.socketId)
      if (audio) audio.srcObject = null

      const video = videoRefs.current.get(data.socketId)
      if (video) video.srcObject = null

      audioRefs.current.delete(data.socketId)
      videoRefs.current.delete(data.socketId)

      setParticipants(current =>
        current.filter(id => id !== data.socketId),
      )
      refreshVideo()
    }

    const handleVoiceError = (message: string) => {
      setError(message || 'Voice connection error.')
    }

    const handleVoicePresence = (
      peers: Array<{ socketId: string; userId?: string }>,
    ) => {
      if (Array.isArray(peers)) setVoicePresence(peers)
    }

    socket.on('voice:peers', handlePeers)
    socket.on('voice:peer-joined', handlePeerJoined)
    socket.on('voice:signal', handleSignal)
    socket.on('voice:peer-left', handlePeerLeft)
    socket.on('voice:error', handleVoiceError)
    socket.on('voice:presence', handleVoicePresence)

    return () => {
      socket.off('voice:peers', handlePeers)
      socket.off('voice:peer-joined', handlePeerJoined)
      socket.off('voice:signal', handleSignal)
      socket.off('voice:peer-left', handlePeerLeft)
      socket.off('voice:error', handleVoiceError)
      socket.off('voice:presence', handleVoicePresence)
      cleanup(true)
    }
  }, [socket, roomId, cleanup])

  const joinVoice = async () => {
    if (!socket?.connected) {
      setError('Connecting to the room server. Please try again.')
      return
    }

    if (joinedRef.current) return

    setError('')

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: false,
      })

      localStreamRef.current = stream
      joinedRef.current = true
      setJoined(true)

      socket.emit('voice:join', { roomId })
    } catch (joinError) {
      console.error('Microphone access error:', joinError)
      setError(
        'Microphone access was denied or is unavailable. Check your browser permissions.',
      )
    }
  }

  const switchToVideo = async () => {
    if (!joined || !localStreamRef.current || videoEnabled) return

    setError('')

    try {
      const cameraStream = await navigator.mediaDevices.getUserMedia({
        video: true,
        audio: false,
      })

      const videoTracks = cameraStream.getVideoTracks()

      videoTracks.forEach(track => {
        localStreamRef.current?.addTrack(track)

        peersRef.current.forEach(peer => {
          peer.addTrack(track, localStreamRef.current!)
        })
      })

      setVideoEnabled(true)
      refreshVideo()
    } catch (cameraError) {
      console.error('Camera access error:', cameraError)
      setError(
        'Camera not found or permission denied. Check that a camera is connected and enabled.',
      )
    }
  }

  const switchToVoice = () => {
    const stream = localStreamRef.current
    if (!stream) return

    const videoTracks = stream.getVideoTracks()

    videoTracks.forEach(track => {
      peersRef.current.forEach(peer => {
        try {
          peer.removeTrack(track, stream)
        } catch (removeError) {
          console.error('Unable to remove camera track:', removeError)
        }
      })

      stream.removeTrack(track)
      track.stop()
    })

    setVideoEnabled(false)
    refreshVideo()
  }

  const toggleMute = () => {
    const nextMuted = !muted

    localStreamRef.current?.getAudioTracks().forEach(track => {
      track.enabled = !nextMuted
    })

    setMuted(nextMuted)
  }

  const leaveVoice = () => {
    cleanup(true)
    setError('')
  }

  const getMemberForSocket = (socketId: string) => {
    const userId = peerUserIdsRef.current.get(socketId)
    return members.find(member => member.user.id === userId)
  }

  const getNameForSocket = (socketId: string) => {
    return getMemberForSocket(socketId)?.user.name
      ?? `Participant ${socketId.slice(0, 5)}`
  }

  const hasRemoteVideo = (socketId: string) => {
    return remoteStreamsRef.current
      .get(socketId)
      ?.getVideoTracks()
      .some(track => track.readyState === 'live' && !track.muted) ?? false
  }

  const renderAvatar = (name: string, avatar?: string | null) => (
    avatar ? (
      <img
        src={avatar}
        alt={name}
        className="h-12 w-12 rounded-full object-cover"
      />
    ) : (
      <div className="flex h-12 w-12 items-center justify-center rounded-full bg-indigo-500 text-lg font-bold text-white">
        {name.charAt(0).toUpperCase()}
      </div>
    )
  )

  return (
    <section className="w-full min-w-0 rounded-2xl border border-white/10 bg-slate-900/80 p-3 text-white shadow-xl">
      <div className="mb-3 flex items-center gap-2">
        <div className="rounded-lg bg-emerald-500/15 p-2 text-emerald-400">
          <Mic size={19} />
        </div>
        <div className="min-w-0">
          <h2 className="text-base font-bold">Voice Room</h2>
          <p className="text-xs text-slate-400">
            {joined ? 'Connected' : 'Talk with your room'}
          </p>
        </div>
        {joined && (
          <span className="ml-auto flex items-center gap-1 text-xs text-emerald-400">
            <span className="h-2 w-2 rounded-full bg-emerald-400" />
            Live
          </span>
        )}
      </div>

      {joined && videoEnabled && (
        <div className="mb-3 space-y-3">
          <div className="relative aspect-video overflow-hidden rounded-xl border border-emerald-500/30 bg-slate-950">
            <video
              autoPlay
              muted
              playsInline
              ref={element => {
                if (element && localStreamRef.current) {
                  element.srcObject = localStreamRef.current
                }
              }}
              className="h-full w-full object-cover"
            />
            <span className="absolute bottom-2 left-2 rounded-md bg-black/60 px-2 py-1 text-xs">
              You {muted ? '(Muted)' : ''}
            </span>
          </div>

          {participants.map(socketId => {
            const member = getMemberForSocket(socketId)
            const name = getNameForSocket(socketId)
            const stream = remoteStreamsRef.current.get(socketId)
            const showVideo = hasRemoteVideo(socketId)

            return (
              <div
                key={socketId}
                className="relative flex aspect-video items-center justify-center overflow-hidden rounded-xl border border-white/10 bg-slate-950"
              >
                <video
                  autoPlay
                  playsInline
                  ref={element => {
                    if (element) {
                      videoRefs.current.set(socketId, element)
                      if (stream) element.srcObject = stream
                    } else {
                      videoRefs.current.delete(socketId)
                    }
                  }}
                  className={`h-full w-full object-cover ${showVideo ? '' : 'hidden'}`}
                />

                {!showVideo && (
                  <div className="flex flex-col items-center gap-2">
                    {renderAvatar(name, member?.user.avatar)}
                    <span className="text-sm text-slate-300">{name}</span>
                    <span className="text-xs text-slate-500">Camera off</span>
                  </div>
                )}

                {showVideo && (
                  <span className="absolute bottom-2 left-2 rounded-md bg-black/60 px-2 py-1 text-xs">
                    {name}
                  </span>
                )}
              </div>
            )
          })}

          {participants.length === 0 && (
            <div className="flex aspect-video items-center justify-center rounded-xl border border-dashed border-white/15 bg-slate-950 text-center text-xs text-slate-500">
              Waiting for another participant...
            </div>
          )}
        </div>
      )}

      <div className="mb-3 rounded-xl border border-white/10 bg-slate-950/50 p-3">
        <div className="mb-2 flex items-center justify-between">
          <div className="flex items-center gap-2 text-slate-300">
            <Users size={15} />
            <span className="text-xs font-medium">Participants</span>
          </div>
          <span className="text-xs text-slate-400">
            {new Set(voicePresence.map(peer => peer.userId).filter(Boolean)).size} connected
          </span>
        </div>

        {joined ? (
          <div className="flex flex-wrap gap-2">
            <span className="rounded-lg border border-emerald-500/20 bg-emerald-500/10 px-2 py-1 text-xs text-emerald-300">
              You {muted ? '(Muted)' : ''}
            </span>
            {participants.map(socketId => (
              <span
                key={socketId}
                className="rounded-lg border border-white/10 bg-white/5 px-2 py-1 text-xs"
              >
                {getNameForSocket(socketId)}
              </span>
            ))}
          </div>
        ) : (
          <p className="text-xs text-slate-500">
            Join to see who's in the voice room.
          </p>
        )}
      </div>

      <div className="flex flex-wrap gap-2">
        {!joined ? (
          <button
            onClick={joinVoice}
            disabled={!socket?.connected}
            className="inline-flex items-center gap-2 rounded-lg bg-emerald-500 px-3 py-2 text-sm font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Phone size={16} />
            Join Voice
          </button>
        ) : (
          <>
            <button
              onClick={toggleMute}
              className="inline-flex items-center gap-2 rounded-lg bg-slate-700 px-3 py-2 text-sm font-semibold transition hover:bg-slate-600"
            >
              {muted ? <MicOff size={16} /> : <Mic size={16} />}
              {muted ? 'Unmute' : 'Mute'}
            </button>

            {videoEnabled ? (
              <button
                onClick={switchToVoice}
                className="inline-flex items-center gap-2 rounded-lg bg-indigo-500/20 px-3 py-2 text-sm font-semibold text-indigo-300 transition hover:bg-indigo-500/30"
              >
                <VideoOff size={16} />
                Switch to Voice Call
              </button>
            ) : (
              <button
                onClick={switchToVideo}
                className="inline-flex items-center gap-2 rounded-lg bg-indigo-500 px-3 py-2 text-sm font-semibold text-white transition hover:bg-indigo-400"
              >
                <Video size={16} />
                Switch to Video Call
              </button>
            )}

            <button
              onClick={leaveVoice}
              className="inline-flex items-center gap-2 rounded-lg border border-red-500/30 bg-red-500/15 px-3 py-2 text-sm font-semibold text-red-300 transition hover:bg-red-500/25"
            >
              <PhoneOff size={16} />
              Leave
            </button>
          </>
        )}
      </div>

      {error && (
        <p className="mt-3 rounded-lg border border-red-500/20 bg-red-500/10 p-2 text-xs text-red-300">
          {error}
        </p>
      )}

      <div className="hidden">
        {participants.map(socketId => (
          <audio
            key={socketId}
            autoPlay
            playsInline
            ref={element => {
              if (element) {
                audioRefs.current.set(socketId, element)
                const stream = remoteStreamsRef.current.get(socketId)
                if (stream) {
                  element.srcObject = stream
                  void element.play().catch(() => {
                    setError('Tap the page once to enable remote audio playback.')
                  })
                }
              } else {
                audioRefs.current.delete(socketId)
              }
            }}
          />
        ))}
      </div>
    </section>
  )
}

