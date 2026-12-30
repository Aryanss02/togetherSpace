import { useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import {
  ArrowLeft, Copy, Crown, Users, Send, Gamepad2, Clapperboard, Search, Play,
  Music2, Mic, MonitorUp, MessageCircle, Sparkles,
  Headphones, Video, Lock, Radio
} from 'lucide-react'
import { io, type Socket } from 'socket.io-client'
import { apiFetch } from './services/api'
import SyncedYouTubePlayer from './components/SyncedYouTubePlayer'
import TicTacToeGame from './components/TicTacToeGame'
import VoiceRoom from './components/VoiceRoom'

type RoomDetails = {
  id: string
  name: string
  inviteCode: string
  privacy: 'PRIVATE' | 'PUBLIC'
  activeActivity: string
  watchVideoId?: string | null
  role: 'OWNER' | 'MEMBER'
  memberCount: number
  creator: { id: string; name: string }
  members: {
    role: 'OWNER' | 'MEMBER'
    joinedAt: string
    user: { id: string; name: string; avatar: string | null }
  }[]
}

type YouTubeVideo = {
  videoId: string
  title: string
  description: string
  channelTitle: string
  thumbnail: string
}
type PlaybackPayload = {
  isPlaying: boolean
  currentTime: number
  updatedAt: number
}

type ChatMessage = {
  id: string
  content: string
  createdAt: string
  user: { id: string; name: string; avatar: string | null }
}

const activities = [
  { id: 'games', name: 'Games', description: 'Play together', icon: Gamepad2, color: 'violet' },
  { id: 'watch', name: 'Watch Together', description: 'Watch videos together', icon: Clapperboard, color: 'pink' },
  { id: 'music', name: 'Music', description: 'Listen together', icon: Music2, color: 'cyan' },
  { id: 'voice', name: 'Voice Room', description: 'Talk with friends', icon: Mic, color: 'emerald' },
  { id: 'video', name: 'Video Call', description: 'See your friends', icon: Video, color: 'orange' },
  { id: 'screen', name: 'Screen Share', description: 'Share your screen', icon: MonitorUp, color: 'blue' },
] as const

type ActivityId = typeof activities[number]['id']

function isActivityId(value: unknown): value is ActivityId {
  return activities.some((activity) => activity.id === value)
}

const activityContent: Record<ActivityId, { title: string; description: string; detail: string }> = {
  games: {
    title: 'Play games together',
    description: 'Pick a game and challenge your friends.',
    detail: 'Multiplayer games are coming next. Tic-Tac-Toe will be our first game.',
  },
  watch: {
    title: 'Watch Together',
    description: 'Enjoy videos with everyone in this room.',
    detail: 'Synchronized video playback is coming next.',
  },
  music: {
    title: 'Listen together',
    description: 'Make a shared listening session.',
    detail: 'Shared music playback is coming next.',
  },
  voice: {
    title: 'Voice Room',
    description: 'Talk with everyone in your room.',
    detail: 'Live voice rooms will be powered by a real-time audio connection.',
  },
  video: {
    title: 'Video Call',
    description: 'See and talk to your friends.',
    detail: 'Live video calling is coming next.',
  },
  screen: {
    title: 'Share your screen',
    description: 'Show everyone what is on your screen.',
    detail: 'Screen sharing is coming next.',
  },
}

function getSavedUserId() {
  try {
    const saved = localStorage.getItem('togetherspace_user')
    if (!saved) return ''
    const user = JSON.parse(saved) as { id?: string }
    return user.id ?? ''
  } catch {
    return ''
  }
}

export default function RoomPage() {
  const { roomId } = useParams()
  const navigate = useNavigate()
  const [room, setRoom] = useState<RoomDetails | null>(null)
  const [onlineUserIds, setOnlineUserIds] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [messageText, setMessageText] = useState('')
  const [chatError, setChatError] = useState('')
  const [activeActivity, setActiveActivity] = useState<ActivityId>('games')
  const [activityOpened, setActivityOpened] = useState(false)
  const [watchVideoId, setWatchVideoId] = useState('')
  const [watchError, setWatchError] = useState('')
  const [watchWorkspaceOpen, setWatchWorkspaceOpen] = useState(false)
  const [watchQuery, setWatchQuery] = useState('')
  const [watchResults, setWatchResults] = useState<YouTubeVideo[]>([])
  const [watchSearching, setWatchSearching] = useState(false)
  const [watchPlayback, setWatchPlayback] = useState<PlaybackPayload | null>(null)
  const socketRef = useRef<Socket | null>(null)
  const [roomSocket, setRoomSocket] = useState<Socket | null>(null)
  const messagesEndRef = useRef<HTMLDivElement | null>(null)
  const currentUserId = getSavedUserId()

  useEffect(() => {
    let active = true

    async function loadRoom() {
      try {
        const response = await apiFetch(`/api/rooms/${roomId}`)
        const data = await response.json() as {
          success: boolean
          message?: string
          room?: RoomDetails
        }

        if (response.status === 401) {
          localStorage.removeItem('togetherspace_token')
          localStorage.removeItem('togetherspace_user')
          navigate('/login', { replace: true })
          return
        }

        if (!response.ok || !data.success || !data.room) {
          throw new Error(data.message || 'Unable to load room.')
        }

        if (active) {
setRoom(data.room)
          setWatchVideoId(data.room.watchVideoId ?? "")
        }
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : 'Unable to load room.')
      } finally {
        if (active) setLoading(false)
      }
    }

    if (roomId) void loadRoom()
    else {
      setError('Invalid room address.')
      setLoading(false)
    }

    return () => {
      active = false
    }
  }, [roomId, navigate])

  useEffect(() => {
    if (!room?.id) return

    const token = localStorage.getItem('togetherspace_token')
    if (!token) return

    const serverUrl = (
      import.meta.env.VITE_API_URL || 'http://localhost:5000'
    ).replace(/\/+$/, '')

    const socket = io(serverUrl, {
      auth: { token },
      transports: ['websocket', 'polling'],
    })

    socketRef.current = socket
    setRoomSocket(socket)

    socket.on('connect', () => {
      setChatError('')
      socket.emit('room:join', room.id)
    })
    socket.on('room:presence', (payload: unknown) => {
      if (!payload || typeof payload !== 'object') return

      const data = payload as {
        roomId?: unknown
        onlineUserIds?: unknown
      }

      if (data.roomId !== room.id || !Array.isArray(data.onlineUserIds)) return

      setOnlineUserIds(
        data.onlineUserIds.filter((id): id is string => typeof id === 'string')
      )
    })

    socket.on('room:activity', (payload: { activity?: unknown }) => {
      if (isActivityId(payload?.activity)) {
        setActiveActivity(payload.activity)
              setActivityOpened(true)
      }
    })

    socket.on('room:watch:update', (payload: { videoId?: unknown }) => {
      if (typeof payload?.videoId === 'string' && /^[a-zA-Z0-9_-]{11}$/.test(payload.videoId)) {
        setWatchVideoId(payload.videoId)
        setWatchResults([])
        setWatchQuery('')
        setWatchPlayback({
          isPlaying: false,
          currentTime: 0,
          updatedAt: Date.now(),
        })
        setWatchError('')
      }
    })

    socket.on('room:watch:workspace', (payload: { isOpen?: unknown }) => {
      if (typeof payload?.isOpen === 'boolean') {
        setWatchWorkspaceOpen(payload.isOpen)
      }
    })

    socket.on('room:watch:playback', (payload: {
      isPlaying?: unknown
      currentTime?: unknown
      updatedAt?: unknown
    }) => {
      if (
        typeof payload?.isPlaying === 'boolean' &&
        typeof payload.currentTime === 'number' &&
        Number.isFinite(payload.currentTime) &&
        payload.currentTime >= 0 &&
        typeof payload.updatedAt === 'number' &&
        Number.isFinite(payload.updatedAt)
      ) {
        setWatchPlayback({
          isPlaying: payload.isPlaying,
          currentTime: payload.currentTime,
          updatedAt: payload.updatedAt,
        })
      }
    })

    socket.on('room:messages', (history: ChatMessage[]) => {
      setMessages(history)
    })

    socket.on('room:new-message', (message: ChatMessage) => {
      setMessages((current) =>
        current.some((item) => item.id === message.id)
          ? current
          : [...current, message],
      )
    })

    socket.on('room:error', (message: string) => setChatError(message))

    socket.on('connect_error', () => {
      setChatError('Chat connection failed. Refresh the page to retry.')
    })

    return () => {
      socket.disconnect()
      socketRef.current = null
      setRoomSocket(null)
    }
  }, [room?.id])

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  async function copyInvite() {
    if (!room) return
    try {
      await navigator.clipboard.writeText(room.inviteCode)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      setError('Could not copy invite code. Please copy it manually.')
    }
  }

  async function searchYouTube(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const query = watchQuery.trim()

    if (!room || query.length < 2) {
      setWatchError('Enter at least 2 characters to search.')
      return
    }

    setWatchSearching(true)
    setWatchError('')
    setWatchResults([])

    try {
      const response = await apiFetch(
        `/api/rooms/${room.id}/youtube/search?q=${encodeURIComponent(query)}`,
      )
      const data = await response.json() as {
        success: boolean
        message?: string
        videos?: YouTubeVideo[]
      }

      if (!response.ok || !data.success) {
        throw new Error(data.message || 'YouTube search failed.')
      }

      setWatchResults(data.videos ?? [])
      if (!data.videos?.length) setWatchError('No videos found. Try another search.')
    } catch (error) {
      setWatchError(error instanceof Error ? error.message : 'YouTube search failed.')
    } finally {
      setWatchSearching(false)
    }
  }

  function selectVideo(videoId: string) {
    if (!room || !socketRef.current?.connected) {
      setWatchError('Room connection is not ready. Please try again.')
      return
    }

    socketRef.current.emit('room:watch:set', {
      roomId: room.id,
      videoId,
    })
    setWatchResults([])
    setWatchQuery('')
    setWatchError('')
  }
  function setWatchWorkspace(isOpen: boolean) {
    if (!room || !socketRef.current?.connected) {
      setWatchError("Room connection is not ready. Please try again.")
      return
    }

    socketRef.current.emit("room:watch:workspace:set", {
      roomId: room.id,
      isOpen,
    })
    setWatchError("")
  }

  function selectActivity(activity: ActivityId) {
    if (!room) return

    if (!socketRef.current?.connected) {
      setChatError('Connecting to room. Please try again.')
      return
    }

    socketRef.current.emit('room:activity:set', {
      roomId: room.id,
      activity,
    })

    setChatError('')
  }

  function sendMessage(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const content = messageText.trim()

    if (!content || !room) return

    if (!socketRef.current?.connected) {
      setChatError('Chat is connecting. Please try again.')
      return
    }

    socketRef.current.emit('room:send', { roomId: room.id, content })
    setMessageText('')
    setChatError('')
  }

  const selectedActivity = activityContent[activeActivity]

  if (loading) {
    return <main className="flex min-h-screen items-center justify-center bg-[#090911] text-gray-400">Loading room...</main>
  }

  if (error || !room) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#090911] px-4 text-white">
        <div className="rounded-2xl border border-white/10 bg-[#151522] p-8 text-center">
          <p className="text-red-300">{error || 'Room not found.'}</p>
          <button onClick={() => navigate('/dashboard')} className="mt-5 text-sm text-violet-300">Back to dashboard</button>
        </div>
      </main>
    )
  }

  return (
    <main className="min-h-screen bg-[#090911] text-white">
      <header className="sticky top-0 z-20 flex h-[68px] items-center justify-between border-b border-white/[0.07] bg-[#0d0d17]/95 px-4 backdrop-blur-xl sm:px-6">
        <div className="flex min-w-0 items-center gap-3">
          <button onClick={() => navigate('/dashboard')} className="rounded-xl border border-white/10 p-2 text-gray-400 hover:bg-white/5 hover:text-white">
            <ArrowLeft size={18} />
          </button>
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-violet-500/15 text-violet-300">
            <Video size={18} />
          </div>
          <div className="min-w-0">
            <h1 className="truncate text-sm font-bold">{room.name}</h1>
          </div>
        </div>
        <button onClick={() => void copyInvite()} className="flex shrink-0 items-center gap-2 rounded-xl border border-violet-400/20 bg-violet-500/10 px-3 py-2 text-xs font-semibold text-violet-200 hover:bg-violet-500/20">
          <Copy size={14} /> {copied ? 'Copied!' : 'Invite'}
        </button>
      </header>

      <div className="mx-auto grid max-w-[1600px] grid-cols-1 gap-4 p-4 lg:grid-cols-[300px_minmax(0,1fr)_360px] lg:gap-5 lg:p-5">
        <aside className="space-y-4 origin-top-left [zoom:0.7]">
          <section className="rounded-2xl border border-white/[0.07] bg-[#12121d] p-4">
            <p className="mb-3 text-[10px] font-bold uppercase tracking-[0.18em] text-gray-500">Your room</p>
            <div className="flex items-center gap-2 rounded-xl bg-violet-500/10 px-3 py-3 text-sm font-semibold text-violet-200">
              <Radio size={16} /> Hangout room
            </div>
            <div className="mt-3 flex items-center gap-2 px-3 py-2 text-xs text-gray-400">
              <MessageCircle size={15} /> Live room chat
            </div>
          </section>

          <section className="rounded-2xl border border-white/[0.07] bg-[#12121d] p-4">
            <div className="mb-4 flex items-center justify-between">
              <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-gray-500">Members</p>
              <span className="rounded-md bg-white/5 px-2 py-1 text-[10px] text-gray-400">{room.memberCount}</span>
            </div>
            <div className="space-y-3">
              {room.members.map((member) => (
                <div key={member.user.id} className="flex min-w-0 items-center gap-3">
                  <div className="relative flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-violet-500/20 text-xs font-bold text-violet-200">
                    {member.user.avatar
                      ? <img src={member.user.avatar} alt="" className="h-full w-full object-cover" />
                      : member.user.name.charAt(0).toUpperCase()}
                    <span className={`absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full border-2 border-[#12121d] ${onlineUserIds.includes(member.user.id) ? 'bg-emerald-400' : 'bg-gray-500'}`} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-semibold">{member.user.name}{member.user.id === currentUserId ? ' (You)' : ''}</p>
                    <p className="mt-0.5 text-[10px] text-gray-500">{member.role === 'OWNER' ? 'Room owner' : 'Member'} · {onlineUserIds.includes(member.user.id) ? 'Online' : 'Offline'}</p>
                  </div>
                  {member.role === 'OWNER' && <Crown size={14} className="shrink-0 text-amber-400" />}
                </div>
              ))}
            </div>
            <button onClick={() => void copyInvite()} className="mt-5 flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-white/10 py-2.5 text-xs text-gray-400 hover:border-violet-400/40 hover:text-violet-200">
              <Users size={14} /> Invite a friend
            </button>
          </section>

          <VoiceRoom
            socket={roomSocket}
            roomId={room.id}
            members={room.members}
          />
          {watchVideoId && (
            <section className="space-y-3 rounded-2xl border border-white/[0.07] bg-[#12121d] p-4 sm:p-5">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs font-semibold text-emerald-300">
                  <Radio size={15} />
                  ROOM MUSIC & VIDEO
                </div>
                <span className="text-[10px] text-gray-500">Synced for everyone</span>
              </div>
              <div className="overflow-hidden rounded-xl border border-white/10 bg-black">
                <div className="aspect-video">
                  <SyncedYouTubePlayer videoId={watchVideoId} roomId={room.id} socketRef={socketRef} playback={watchPlayback} />
                </div>
              </div>
            </section>
          )}

          <section className="hidden rounded-2xl border border-white/[0.07] bg-[#12121d] p-4 lg:block">
            <div className="flex items-center gap-2 text-xs font-semibold text-gray-300">
              <Lock size={14} className="text-violet-300" /> Private space
            </div>
            <p className="mt-2 text-[11px] leading-relaxed text-gray-500">Only people who join this room can access its activities and chat.</p>
          </section>
        </aside>

        <section className="min-w-0 space-y-4 origin-top-left [zoom:0.7]">
          <div className="rounded-2xl border border-white/[0.07] bg-gradient-to-br from-[#1c1730] via-[#151321] to-[#12121d] p-5 sm:p-7">
            <div className="flex items-center gap-2 text-xs font-semibold text-violet-300">
              <Sparkles size={15} /> YOUR SHARED SPACE
            </div>
            <h2 className="mt-3 text-2xl font-bold tracking-tight sm:text-3xl">Hang out together.</h2>
            <p className="mt-2 max-w-xl text-sm leading-relaxed text-gray-400">Choose something to do. Your room is the place where everyone comes together.</p>
            <div className="mt-5 flex flex-wrap items-center gap-2 text-[11px] text-gray-400">
              <span className="rounded-lg border border-white/10 bg-black/20 px-3 py-2">{room.memberCount} people in this room</span>
              <span className="rounded-lg border border-white/10 bg-black/20 px-3 py-2">Hosted by {room.creator.name}</span>
            </div>
          </div>


          <section className="rounded-2xl border border-white/[0.07] bg-[#12121d] p-4 sm:p-5">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold">Activities</h3>
                <p className="mt-1 text-[11px] text-gray-500">Choose how you want to hang out</p>
              </div>
              <Sparkles size={17} className="text-violet-300" />
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {activities.map((activity) => {
                const Icon = activity.icon
                const active = activeActivity === activity.id
                return (
                  <button
                    key={activity.id}
                    onClick={() => selectActivity(activity.id)}
                    className={`group rounded-xl border p-3 text-left transition sm:p-4 ${
                      active
                        ? 'border-violet-400/50 bg-violet-500/10'
                        : 'border-white/[0.07] bg-[#181824] hover:border-white/20 hover:bg-[#1d1d2b]'
                    }`}
                  >
                    <div className={`mb-3 flex h-9 w-9 items-center justify-center rounded-xl ${
                      active ? 'bg-violet-500/20 text-violet-200' : 'bg-white/[0.06] text-gray-400 group-hover:text-white'
                    }`}>
                      <Icon size={18} />
                    </div>
                    <p className="text-xs font-semibold">{activity.name}</p>
                    <p className="mt-1 text-[10px] leading-relaxed text-gray-500">{activity.description}</p>
                  </button>
                )
              })}
            </div>
          </section>

          {activityOpened && (activeActivity === 'watch' ? (
            <section className="space-y-4 rounded-2xl border border-white/[0.07] bg-[#12121d] p-4 sm:p-5">
              <div className="flex items-center gap-2 text-xs font-semibold text-pink-300">
                <Clapperboard size={16} /> WATCH TOGETHER
              </div>

              {!watchWorkspaceOpen ? (
                <button
                  type="button"
                  onClick={() => setWatchWorkspace(true)}
                  className="group flex min-h-[230px] w-full flex-col items-center justify-center rounded-2xl border border-pink-400/20 bg-gradient-to-br from-pink-500/10 via-[#171321] to-violet-500/10 p-6 text-center transition hover:border-pink-400/50"
                >
                  <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-pink-500/15 text-pink-300 transition group-hover:scale-110">
                    <Play size={30} fill="currentColor" />
                  </div>
                  <h3 className="mt-5 text-xl font-bold">Stream YouTube</h3>
                  <p className="mt-2 max-w-sm text-sm text-gray-400">
                    Find videos and watch them together in your room.
                  </p>
                  <span className="mt-5 rounded-xl bg-pink-600 px-5 py-3 text-sm font-semibold text-white">
                    Open YouTube
                  </span>
                </button>
              ) : (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="text-lg font-bold">YouTube together</h3>
                      <p className="mt-1 text-xs text-gray-500">Search for a video to share with your room.</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setWatchWorkspace(false)}
                      className="rounded-lg border border-white/10 px-3 py-2 text-xs text-gray-300 hover:bg-white/5"
                    >
                      Back
                    </button>
                  </div>

                  <form onSubmit={searchYouTube} className="flex flex-col gap-2 sm:flex-row">
                    <div className="flex min-w-0 flex-1 items-center gap-2 rounded-xl border border-white/10 bg-[#0d0d17] px-3 focus-within:border-pink-400/50">
                      <Search size={17} className="shrink-0 text-gray-500" />
                      <input
                        value={watchQuery}
                        onChange={(event) => setWatchQuery(event.target.value)}
                        placeholder="Search YouTube videos..."
                        className="min-w-0 flex-1 bg-transparent py-3 text-sm text-white outline-none placeholder:text-gray-600"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={watchSearching || watchQuery.trim().length < 2}
                      className="rounded-xl bg-pink-600 px-5 py-3 text-sm font-semibold text-white hover:bg-pink-500 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {watchSearching ? 'Searching...' : 'Search'}
                    </button>
                  </form>

                  {watchError && <p className="text-xs text-red-300">{watchError}</p>}


                  {watchResults.length > 0 && (
                    <div className="space-y-3">
                      <h4 className="text-xs font-semibold text-gray-300">Search results</h4>
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        {watchResults.map((video) => (
                          <button
                            key={video.videoId}
                            type="button"
                            onClick={() => selectVideo(video.videoId)}
                            className="group overflow-hidden rounded-xl border border-white/[0.08] bg-[#0d0d17] text-left hover:border-pink-400/40"
                          >
                            <img
                              src={video.thumbnail}
                              alt=""
                              className="aspect-video w-full object-cover"
                              loading="lazy"
                            />
                            <div className="p-3">
                              <p className="line-clamp-2 text-xs font-semibold text-white group-hover:text-pink-200">
                                {video.title}
                              </p>
                              <p className="mt-2 truncate text-[10px] text-gray-500">
                                {video.channelTitle}
                              </p>
                            </div>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {!watchVideoId && watchResults.length === 0 && !watchError && !watchSearching && (
                    <div className="flex min-h-[150px] flex-col items-center justify-center rounded-xl border border-dashed border-white/10 bg-[#0d0d17] px-5 text-center">
                      <Search size={28} className="text-pink-300" />
                      <p className="mt-3 text-sm font-semibold">Find something to watch</p>
                      <p className="mt-1 text-xs text-gray-500">Search for music videos, gaming and more.</p>
                    </div>
                  )}
                </>
              )}
            </section>
          ) : activeActivity === 'games' ? (
            <TicTacToeGame
              socket={roomSocket}
              roomId={room.id}
              userId={currentUserId}
              members={room.members}
            />
          ) : activeActivity === 'voice' ? (
            <section className="rounded-2xl border border-white/[0.07] bg-[#12121d] p-5 text-center">
              <p className="text-sm text-gray-400">Your voice controls are available in the persistent panel above.</p>
            </section>
          ) : (
            <section className="flex min-h-[310px] flex-col items-center justify-center rounded-2xl border border-white/[0.07] bg-[#12121d] p-6 text-center sm:min-h-[370px]">
              <div className="flex h-16 w-16 items-center justify-center rounded-2xl border border-violet-400/20 bg-violet-500/10 text-violet-300">
                {activeActivity === 'music' && <Headphones size={30} />}
                {activeActivity === 'video' && <Video size={30} />}
                {activeActivity === 'screen' && <MonitorUp size={30} />}
              </div>
              <p className="mt-5 text-[10px] font-bold uppercase tracking-[0.2em] text-violet-300">{activities.find((a) => a.id === activeActivity)?.name}</p>
              <h3 className="mt-2 text-xl font-bold">{selectedActivity.title}</h3>
              <p className="mt-2 max-w-sm text-sm text-gray-400">{selectedActivity.description}</p>
              <div className="mt-5 max-w-md rounded-xl border border-white/[0.07] bg-white/[0.03] px-4 py-3">
                <p className="text-xs leading-relaxed text-gray-400">{selectedActivity.detail}</p>
              </div>
              <div className="mt-5 inline-flex items-center gap-2 rounded-full bg-amber-400/10 px-3 py-1.5 text-[10px] font-semibold text-amber-300">
                <Lock size={12} /> Activity integration coming next
              </div>
            </section>
          ))}
        </section>

        <aside className="flex h-[70dvh] min-h-[360px] max-h-[640px] flex-col overflow-hidden rounded-2xl border border-white/[0.07] bg-[#12121d] lg:sticky lg:top-[88px] lg:h-[calc(100vh-108px)] lg:min-h-[500px] lg:max-h-none">
          <div className="flex items-center justify-between border-b border-white/[0.07] px-4 py-4">
            <div>
              <div className="flex items-center gap-2">
                <MessageCircle size={16} className="text-violet-300" />
                <h3 className="text-sm font-bold">Room chat</h3>
              </div>
              <p className="mt-1 text-[10px] text-gray-500">Talk with everyone here</p>
            </div>
            <span className="flex items-center gap-1.5 rounded-full bg-emerald-400/10 px-2.5 py-1 text-[10px] text-emerald-300">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" /> Live
            </span>
          </div>

          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain p-4">
            {messages.length === 0 ? (
              <div className="flex h-full min-h-[220px] flex-col items-center justify-center text-center">
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white/5 text-gray-500">
                  <MessageCircle size={21} />
                </div>
                <p className="mt-3 text-xs font-semibold text-gray-300">No messages yet</p>
                <p className="mt-1 text-[11px] text-gray-500">Say hello to your friends!</p>
              </div>
            ) : messages.map((message) => {
              const mine = message.user.id === currentUserId
              return (
                <div key={message.id} className={`flex w-full ${mine ? 'justify-end' : 'justify-start'}`}>
                  <div className={`flex max-w-[88%] items-end gap-2 ${mine ? 'flex-row-reverse' : ''}`}>
                    {!mine && (
                      <div className="flex h-7 w-7 shrink-0 items-center justify-center overflow-hidden rounded-full bg-white/10 text-[10px] font-bold text-gray-300">
                        {message.user.avatar
                          ? <img src={message.user.avatar} alt="" className="h-full w-full object-cover" />
                          : message.user.name.charAt(0).toUpperCase()}
                      </div>
                    )}
                    <div className={`min-w-0 ${mine ? 'text-right' : 'text-left'}`}>
                      <div className={`mb-1 flex items-center gap-2 ${mine ? 'justify-end' : ''}`}>
                        <span className="text-[10px] font-semibold text-gray-300">{mine ? 'You' : message.user.name}</span>
                        <span className="text-[9px] text-gray-600">
                          {new Date(message.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </span>
                      </div>
                      <div className={`inline-block rounded-2xl px-3 py-2 text-left text-xs leading-relaxed ${
                        mine
                          ? 'rounded-br-md bg-violet-600 text-white'
                          : 'rounded-bl-md border border-white/[0.06] bg-[#20202d] text-gray-200'
                      }`}>
                        <p className="whitespace-pre-wrap break-words">{message.content}</p>
                      </div>
                    </div>
                  </div>
                </div>
              )
            })}
            <div ref={messagesEndRef} />
          </div>

          {chatError && <p className="px-4 pb-2 text-[10px] text-red-300">{chatError}</p>}

          <form onSubmit={sendMessage} className="border-t border-white/[0.07] p-3">
            <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-[#0d0d17] p-1.5 focus-within:border-violet-400/40">
              <input
                value={messageText}
                onChange={(event) => setMessageText(event.target.value)}
                maxLength={2000}
                placeholder="Message your room..."
                className="min-w-0 flex-1 bg-transparent px-2 py-2 text-xs text-white outline-none placeholder:text-gray-600"
              />
              <button
                type="submit"
                disabled={!messageText.trim()}
                aria-label="Send message"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-violet-600 text-white transition hover:bg-violet-500 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Send size={15} />
              </button>
            </div>
            <p className="mt-2 text-center text-[9px] text-gray-600">Messages are saved in this room</p>
          </form>
        </aside>
      </div>
    </main>
  )
}
