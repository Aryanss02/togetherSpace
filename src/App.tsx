import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { Navigate, Route, Routes, useNavigate } from 'react-router-dom'
import AuthPage from './AuthPage'
import LandingPage from './LandingPage'
import RoomPage from './RoomPage'
import { apiFetch } from './services/api'
import {
  Home,
  Compass,
  Users,
  MessageCircle,
  Settings,
  Plus,
  Search,
  Bell,
  Video,
  Clock3,
  ArrowUpRight,
  X,
  Sparkles,
  ChevronRight,
  Mic,
} from 'lucide-react'
const navigation = [
  { label: 'Home', icon: Home },
  { label: 'Explore', icon: Compass },
  { label: 'Messages', icon: MessageCircle },
  { label: 'Friends', icon: Users },
]
type ApiRoom = {
  id: string
  name: string
  inviteCode: string
  privacy: 'PRIVATE' | 'PUBLIC'
  createdAt: string
  updatedAt: string
  creator: { id: string; name: string }
  memberCount: number
  role: 'OWNER' | 'MEMBER'
  joinedAt: string
}
type Room = ApiRoom & {
  host: string
  activity: string
  people: number
  color: string
  initials: string[]
}
type PublicRoom = {
  id: string
  name: string
  privacy: 'PUBLIC'
  createdAt: string
  creator: { id: string; name: string }
  memberCount: number
}
const friends = [
  { name: 'Sarah Wilson', status: 'In a room', initials: 'S', color: 'bg-violet-500' },
  { name: 'Alex Morgan', status: 'Online', initials: 'A', color: 'bg-pink-500' },
  { name: 'Jordan Lee', status: 'Online', initials: 'J', color: 'bg-cyan-600' },
  { name: 'Mia Chen', status: 'Away', initials: 'M', color: 'bg-amber-500' },
]
function Dashboard() {
  const navigate = useNavigate()
  const [profile, setProfile] = useState<{ name: string; email: string } | null>(null)
  const [rooms, setRooms] = useState<Room[]>([])
  const [publicRooms, setPublicRooms] = useState<PublicRoom[]>([])
  const [showExplore, setShowExplore] = useState(false)
  const [isLoadingPublicRooms, setIsLoadingPublicRooms] = useState(false)
  const [exploreError, setExploreError] = useState('')
  const [joiningPublicRoomId, setJoiningPublicRoomId] = useState<string | null>(null)
  const [isCreatingRoom, setIsCreatingRoom] = useState(false)
  const [showJoin, setShowJoin] = useState(false)
  const [inviteCode, setInviteCode] = useState('')
  const [isJoiningRoom, setIsJoiningRoom] = useState(false)
  useEffect(() => {
    const token = localStorage.getItem('togetherspace_token')
    if (!token) {
      navigate('/login', { replace: true })
      return
    }
    async function loadProfile() {
      try {
        const response = await apiFetch('/api/auth/me', {
          headers: { Authorization: `Bearer ${token}` },
        })
        if (response.status === 401) {
          localStorage.removeItem('togetherspace_token')
          localStorage.removeItem('togetherspace_user')
          navigate('/login', { replace: true })
          return
        }
        if (!response.ok) throw new Error('Profile request failed')
        const data = await response.json() as {
          success: boolean
          user: { id: string; name: string; email: string; avatar?: string | null }
        }
        if (data.success && data.user) {
          setProfile(data.user)
          localStorage.setItem('togetherspace_user', JSON.stringify(data.user))
        }
      } catch (error) {
        console.error('Profile loading error:', error)
        const saved = localStorage.getItem('togetherspace_user')
        if (saved) {
          try {
            setProfile(JSON.parse(saved))
          } catch {
            localStorage.removeItem('togetherspace_user')
          }
        }
      }
    }
    void loadProfile()
  }, [navigate])
  const loadRooms = useCallback(async () => {
    try {
      const response = await apiFetch('/api/rooms')
      if (response.status === 401) {
        localStorage.removeItem('togetherspace_token')
        localStorage.removeItem('togetherspace_user')
        navigate('/login', { replace: true })
        return
      }
      const data = await response.json() as {
        success: boolean
        message?: string
        rooms: ApiRoom[]
      }
      if (!response.ok || !data.success) {
        throw new Error(data.message || 'Unable to load rooms')
      }
      setRooms(data.rooms.map((room) => ({
        ...room,
        host: room.creator.name,
        activity: room.privacy === 'PRIVATE' ? 'Private hangout' : 'Public hangout',
        people: room.memberCount,
        color: 'from-violet-500 to-indigo-600',
        initials: [room.creator.name.charAt(0).toUpperCase()],
      })))
    } catch (error) {
      console.error('Room loading error:', error)
    }
  }, [navigate])
  useEffect(() => {
    void loadRooms()
  }, [loadRooms])

  const loadPublicRooms = useCallback(async () => {
    setIsLoadingPublicRooms(true)
    setExploreError('')

    try {
      const response = await apiFetch('/api/rooms/discover')
      const data = await response.json() as {
        success: boolean
        message?: string
        rooms: PublicRoom[]
      }

      if (!response.ok || !data.success) {
        throw new Error(data.message || 'Unable to discover public rooms')
      }

      setPublicRooms(data.rooms)
    } catch (error) {
      setExploreError(error instanceof Error ? error.message : 'Unable to load public rooms')
    } finally {
      setIsLoadingPublicRooms(false)
    }
  }, [])
  function logout() {
    localStorage.removeItem('togetherspace_token')
    localStorage.removeItem('togetherspace_user')
    navigate('/login', { replace: true })
  }
  const [activeNav, setActiveNav] = useState('Home')
  const [showCreate, setShowCreate] = useState(false)
  const [roomName, setRoomName] = useState('')
  const [roomPrivacy, setRoomPrivacy] = useState<'PRIVATE' | 'PUBLIC'>('PRIVATE')
  const [createdRoom, setCreatedRoom] = useState('')
  const [notice, setNotice] = useState('')
  function handleNavigation(label: string) {
    setActiveNav(label)
    if (label === 'Explore') {
      setShowExplore(true)
      void loadPublicRooms()
    }
  }
  useEffect(() => {
    const pendingAction = localStorage.getItem('togetherspace_pending_action')
    if (!pendingAction) return
    localStorage.removeItem('togetherspace_pending_action')
    if (pendingAction === 'create') setShowCreate(true)
    if (pendingAction === 'join') setShowJoin(true)
  }, [])
  async function createRoom() {
    const name = roomName.trim()
    if (!name || isCreatingRoom) return
    setIsCreatingRoom(true)
    try {
      const response = await apiFetch('/api/rooms', {
        method: 'POST',
        body: JSON.stringify({
          name,
          privacy: roomPrivacy,
        }),
      })
      const data = await response.json() as {
        success: boolean
        message?: string
        room?: { id: string; name: string; inviteCode: string }
      }
      if (!response.ok || !data.success || !data.room) {
        throw new Error(data.message || 'Unable to create room')
      }
      setCreatedRoom(data.room.name)
      setShowCreate(false)
      setRoomName('')
      setNotice(`"${data.room.name}" was saved successfully.`)
      await loadRooms()
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Room creation failed.')
    } finally {
      setIsCreatingRoom(false)
    }
  }
  async function joinRoom() {
    const code = inviteCode.trim()
    if (!code || isJoiningRoom) return
    setIsJoiningRoom(true)
    try {
      const response = await apiFetch('/api/rooms/join', {
        method: 'POST',
        body: JSON.stringify({ inviteCode: code }),
      })
      const data = await response.json() as {
        success: boolean
        message: string
        room?: { id: string; name: string }
      }
      if (!response.ok || !data.success || !data.room) {
        throw new Error(data.message || 'Unable to join room')
      }
      setShowJoin(false)
      setInviteCode('')
      await loadRooms()
      setNotice(`Joined "${data.room.name}" successfully.`)
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Unable to join room.')
    } finally {
      setIsJoiningRoom(false)
    }
  }
  async function joinPublicRoom(roomId: string) {
    if (joiningPublicRoomId) return
    setJoiningPublicRoomId(roomId)
    setExploreError('')
    try {
      const response = await apiFetch('/api/rooms/join-public', {
        method: 'POST',
        body: JSON.stringify({ roomId }),
      })
      const data = await response.json() as {
        success: boolean
        message?: string
        room?: { id: string; name: string }
      }
      if (!response.ok || !data.success || !data.room) {
        throw new Error(data.message || 'Unable to join public room')
      }
      await loadRooms()
      setShowExplore(false)
      setActiveNav('Home')
      navigate('/rooms/' + data.room.id)
    } catch (error) {
      setExploreError(error instanceof Error ? error.message : 'Unable to join public room')
    } finally {
      setJoiningPublicRoomId(null)
    }
  }
  async function copyInviteCode(room: Room) {
    try {
      await navigator.clipboard.writeText(room.inviteCode)
      setNotice(`Invite code copied for "${room.name}".`)
    } catch {
      setNotice(`Invite code for "${room.name}": ${room.inviteCode}`)
    }
  }
  return (
    <div className="min-h-screen overflow-x-hidden bg-[#0b0b12] text-white">
      <div className="mx-auto flex min-h-screen w-[125%] max-w-none origin-top-left scale-[0.8]">
        <aside className="hidden h-[125vh] w-[245px] shrink-0 flex-col border-r border-white/[0.07] bg-[#0e0e17] px-5 py-7 lg:flex">
          <a href="#" className="mb-12 flex items-center gap-3 px-2">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-gradient-to-br from-violet-500 to-fuchsia-500 shadow-lg shadow-violet-500/20">
              <Sparkles size={21} />
            </div>
            <span className="text-xl font-bold tracking-tight">
              Together<span className="text-violet-400">Space</span>
            </span>
          </a>
          <p className="mb-4 px-3 text-[10px] font-bold uppercase tracking-[0.2em] text-gray-500">
            Workspace
          </p>
          <nav className="space-y-1">
            {navigation.map(({ label, icon: Icon }) => (
              <button
                key={label}
                onClick={() => handleNavigation(label)}
                className={`flex w-full items-center gap-3 rounded-xl px-3 py-3 text-sm font-medium transition ${
                  activeNav === label
                    ? 'bg-violet-500/15 text-violet-300'
                    : 'text-gray-400 hover:bg-white/[0.05] hover:text-white'
                }`}
              >
                <Icon size={18} />
                {label}
                {label === 'Messages' && (
                  <span className="ml-auto rounded-full bg-violet-500 px-2 py-0.5 text-[10px] text-white">
                    2
                  </span>
                )}
              </button>
            ))}
          </nav>
          <div className="mt-10">
            <p className="mb-4 px-3 text-[10px] font-bold uppercase tracking-[0.2em] text-gray-500">
              Your space
            </p>
            <div className="rounded-2xl border border-white/[0.07] bg-white/[0.025] p-4">
              <div className="mb-3 flex items-center gap-2">
                <div className="h-2 w-2 rounded-full bg-emerald-400" />
                <span className="text-xs font-semibold text-gray-300">Personal space</span>
              </div>
              <p className="text-xs leading-5 text-gray-500">
                Your rooms, memories, and favorite people â€” all in one place.
              </p>
            </div>
          </div>
          <div className="mt-auto">
            <button className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-sm text-gray-400 transition hover:bg-white/[0.05] hover:text-white">
              <Settings size={18} />
              Settings
            </button>
            <div className="mt-4 flex items-center gap-3 border-t border-white/[0.07] pt-5">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-violet-400 to-pink-500 text-sm font-bold">
                {profile?.name?.charAt(0).toUpperCase() || 'A'}
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold">{profile?.name || 'Loading profile...'}</p>
                <p className="truncate text-xs text-gray-500">{profile?.email || 'TogetherSpace account'}</p>
              </div>
              <button
                type="button"
                onClick={logout}
                className="text-xs font-medium text-gray-400 transition hover:text-red-400"
              >
                Log out
              </button>
            </div>
          </div>
        </aside>
        <main className="min-w-0 flex-1 px-5 py-6 pb-24 sm:px-8 lg:px-10 lg:py-8 lg:pb-8">
          <header className="mb-10 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 lg:hidden">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-violet-600">
                <Sparkles size={19} />
              </div>
              <span className="font-bold">Together<span className="text-violet-400">Space</span></span>
            </div>
            <div className="hidden text-sm text-gray-500 lg:block">
              Sunday, December 27, 2026
            </div>
            <div className="ml-auto flex items-center gap-3">
              <button aria-label="Search" className="rounded-xl border border-white/[0.08] p-2.5 text-gray-400 hover:bg-white/[0.06] hover:text-white">
                <Search size={18} />
              </button>
              <button aria-label="Notifications" className="relative rounded-xl border border-white/[0.08] p-2.5 text-gray-400 hover:bg-white/[0.06] hover:text-white">
                <Bell size={18} />
                <span className="absolute right-2 top-2 h-1.5 w-1.5 rounded-full bg-violet-400" />
              </button>
              <div className="flex h-9 w-9 items-center justify-center rounded-full bg-gradient-to-br from-violet-400 to-pink-500 text-sm font-bold lg:hidden">
                A
              </div>
            </div>
          </header>
          <section className="mb-10">
            <p className="mb-3 flex items-center gap-2 text-sm font-medium text-violet-300">
              <Sparkles size={15} />
              YOUR LITTLE CORNER OF THE INTERNET
            </p>
            <div className="flex flex-col justify-between gap-6 xl:flex-row xl:items-end">
              <div>
                <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">
                  Good afternoon<span className="text-violet-400">.</span>
                </h1>
                <p className="mt-3 max-w-xl text-sm leading-6 text-gray-400 sm:text-base">
                  Life is better together. Catch up, watch something, play a game,
                  or simply spend time with your people.
                </p>
              </div>
              <div className="flex flex-wrap gap-3">
                <button
                  onClick={() => setShowCreate(true)}
                  className="flex items-center justify-center gap-2 rounded-xl bg-violet-600 px-5 py-3 text-sm font-semibold shadow-lg shadow-violet-600/20 transition hover:bg-violet-500"
                >
                  <Plus size={17} />
                  Create a room
                </button>
                <button
                  onClick={() => setShowJoin(true)}
                  className="flex items-center justify-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-5 py-3 text-sm font-semibold text-gray-200 transition hover:bg-white/[0.08]"
                >
                  <Users size={17} />
                  Join a room
                </button>
              </div>
            </div>
          </section>
          {notice && (
            <div className="mb-6 flex items-start justify-between gap-3 rounded-xl border border-violet-400/20 bg-violet-500/10 px-4 py-3 text-sm text-violet-200">
              <p>{notice}</p>
              <button aria-label="Dismiss message" onClick={() => setNotice('')} className="shrink-0 text-violet-300 hover:text-white">
                <X size={16} />
              </button>
            </div>
          )}
          <div className="grid gap-8 2xl:grid-cols-[minmax(0,1fr)_300px]">
            <section>
              <div className="mb-5 flex items-center justify-between">
                <div>
                  <h2 className="text-lg font-bold">Your rooms</h2>
                  <p className="mt-1 text-xs text-gray-500">Rooms you have created or joined.</p>
                </div>
                <div className="flex items-center gap-3">
                  <button onClick={() => setShowJoin(true)} className="rounded-xl border border-violet-400/30 px-3 py-2 text-xs font-semibold text-violet-300 hover:bg-violet-500/10">
                    Join with code
                  </button>
                  <button onClick={() => handleNavigation('Explore')} className="flex items-center gap-1 text-xs font-semibold text-violet-300 hover:text-violet-200">
                  Explore all <ChevronRight size={15} />
                  </button>
                </div>
              </div>
              <div className="space-y-3">
                {rooms.map((room) => (
                  <div key={room.id} role="button" tabIndex={0} onClick={() => navigate('/rooms/' + room.id)} onKeyDown={(event) => { if (event.key === 'Enter') navigate('/rooms/' + room.id) }} className="flex cursor-pointer flex-col gap-4 rounded-2xl border border-white/[0.07] bg-[#12121d] p-4 transition hover:border-white/[0.13] sm:flex-row sm:items-center sm:p-5">
                    <div className={`flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br ${room.color}`}>
                      <Video size={23} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-sm font-semibold">{room.name}</h3>
                        <span className="rounded-md bg-violet-400/10 px-2 py-0.5 text-[10px] font-semibold text-violet-300">{room.privacy}</span>
                      </div>
                      <p className="mt-1 break-words text-xs text-gray-500">
  {room.activity} Ãƒâ€šÃ‚Â· Hosted by {room.host}
</p>
                      <div className="mt-3 flex items-center">
                        <div className="flex -space-x-2">
                          {room.initials.map((initial, index) => (
                            <div key={`${room.name}-${initial}-${index}`} className="flex h-6 w-6 items-center justify-center rounded-full border-2 border-[#12121d] bg-gray-700 text-[9px] font-bold">
                              {initial}
                            </div>
                          ))}
                        </div>
                        <span className="ml-2 text-[11px] text-gray-500">{room.people} people here</span>
                      </div>
                    </div>
                    <button onClick={(event) => { event.stopPropagation(); copyInviteCode(room) }} className="flex items-center justify-center gap-2 rounded-xl border border-white/10 px-4 py-2.5 text-xs font-semibold transition hover:border-violet-400/40 hover:bg-violet-500/10 hover:text-violet-200">
                      Copy invite <ArrowUpRight size={14} />
                    </button>
                  </div>
                ))}
                {rooms.length === 0 && (
                  <div className="rounded-2xl border border-dashed border-white/10 p-6 text-center">
                    <p className="text-sm font-medium text-gray-300">No rooms yet</p>
                    <p className="mt-1 text-xs text-gray-500">Create your first room to get started.</p>
                  </div>
                )}
                {createdRoom && (
                  <div className="rounded-2xl border border-violet-400/20 bg-violet-500/[0.07] p-4">
                    <div className="flex items-center gap-2 text-sm font-semibold text-violet-200">
                      <Sparkles size={16} /> {createdRoom}
                    </div>
                    <p className="mt-1 text-xs text-gray-400">Saved to your account. Copy its invite code from the room card.</p>
                  </div>
                )}
              </div>
              <div className="mt-8 rounded-2xl border border-white/[0.07] bg-gradient-to-r from-violet-950/50 to-[#171321] p-5 sm:p-6">
                <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-violet-500/20 text-violet-300">
                    <Clock3 size={23} />
                  </div>
                  <div className="flex-1">
                    <h3 className="font-semibold">Make a memory together</h3>
                    <p className="mt-1 text-xs leading-5 text-gray-400">Your best moments deserve a place to stay. Shared memories are coming soon.</p>
                  </div>
                  <button onClick={() => setNotice('Shared memories and galleries are on the roadmap.')} className="flex items-center gap-2 text-xs font-semibold text-violet-300 hover:text-white">
                    Learn more <ChevronRight size={15} />
                  </button>
                </div>
              </div>
            </section>
            <aside className="space-y-7">
              <section className="rounded-2xl border border-white/[0.07] bg-[#12121d] p-5">
                <div className="mb-5 flex items-center justify-between">
                  <h2 className="text-sm font-bold">Your people</h2>
                  <span className="text-xs text-gray-500">4 friends</span>
                </div>
                <div className="space-y-4">
                  {friends.map((friend) => (
                    <div key={friend.name} className="flex items-center gap-3">
                      <div className={`relative flex h-9 w-9 items-center justify-center rounded-full ${friend.color} text-xs font-bold`}>
                        {friend.initials}
                        <span className={`absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full border-2 border-[#12121d] ${friend.status === 'Away' ? 'bg-amber-400' : 'bg-emerald-400'}`} />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-semibold">{friend.name}</p>
                        <p className="mt-0.5 text-[10px] text-gray-500">{friend.status}</p>
                      </div>
                      <button aria-label={`Message ${friend.name}`} onClick={() => setNotice(`Messaging ${friend.name} will be available after we build chat.`)} className="text-gray-500 hover:text-violet-300">
                        <MessageCircle size={16} />
                      </button>
                    </div>
                  ))}
                </div>
                <button onClick={() => setActiveNav('Friends')} className="mt-5 w-full rounded-xl border border-white/[0.08] py-2.5 text-xs font-semibold text-gray-300 transition hover:bg-white/[0.05]">
                  View all friends
                </button>
              </section>
              <section className="rounded-2xl border border-white/[0.07] bg-[#12121d] p-5">
                <div className="mb-3 flex items-center gap-2">
                  <Mic size={16} className="text-violet-300" />
                  <h2 className="text-sm font-bold">A little reminder</h2>
                </div>
                <p className="text-xs leading-6 text-gray-400">
                  The best conversations are not planned. Invite someone, create a room, and just be together.
                </p>
              </section>
            </aside>
          </div>
          <footer className="mt-12 border-t border-white/[0.06] pt-5 text-center text-[11px] text-gray-600">
            Made for the moments that bring us closer. <span className="text-violet-400">TogetherSpace</span>
          </footer>
        </main>
      <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-white/10 bg-[#10101a]/95 px-3 pb-[env(safe-area-inset-bottom)] pt-2 backdrop-blur-xl lg:hidden">
        <div className="mx-auto flex max-w-md items-center justify-around">
          {navigation.map(({ label, icon: Icon }) => (
            <button
              key={label}
              onClick={() => handleNavigation(label)}
              className={`flex min-w-0 flex-1 flex-col items-center gap-1 rounded-xl px-2 py-2 text-[10px] font-medium transition ${
                activeNav === label
                  ? 'text-violet-300'
                  : 'text-gray-500 hover:text-white'
              }`}
            >
              <Icon size={20} />
              <span>{label}</span>
              {label === 'Messages' && (
                <span className="absolute right-[27%] top-1 h-1.5 w-1.5 rounded-full bg-violet-400" />
              )}
            </button>
          ))}
        </div>
      </nav>
      </div>
      {showExplore && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/80 px-4 py-6 backdrop-blur-sm">
          <div className="max-h-[85vh] w-full max-w-3xl overflow-y-auto rounded-3xl border border-white/10 bg-[#151521] p-5 shadow-2xl sm:p-7">
            <div className="mb-6 flex items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2 text-violet-300">
                  <Compass size={18} />
                  <span className="text-xs font-semibold uppercase tracking-widest">Discover together</span>
                </div>
                <h2 className="mt-2 text-xl font-bold">Explore public rooms</h2>
                <p className="mt-1 text-xs text-gray-400">Find a room and join the conversation.</p>
              </div>
              <button
                aria-label="Close Explore"
                onClick={() => { setShowExplore(false); setActiveNav('Home') }}
                className="rounded-lg p-2 text-gray-400 hover:bg-white/10 hover:text-white"
              >
                <X size={19} />
              </button>
            </div>
            {exploreError && (
              <div className="mb-4 rounded-xl border border-red-400/20 bg-red-500/10 p-3 text-sm text-red-300">
                {exploreError}
                <button onClick={() => void loadPublicRooms()} className="ml-2 underline">Retry</button>
              </div>
            )}
            {isLoadingPublicRooms ? (
              <div className="py-12 text-center text-sm text-gray-400">Finding public rooms...</div>
            ) : publicRooms.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-white/10 p-8 text-center">
                <Compass size={30} className="mx-auto text-violet-300" />
                <p className="mt-4 font-semibold text-gray-200">No public rooms available</p>
                <p className="mt-2 text-xs text-gray-500">Create a public room and invite others to discover it.</p>
                <button
                  onClick={() => { setShowExplore(false); setShowCreate(true) }}
                  className="mt-5 rounded-xl bg-violet-600 px-5 py-3 text-xs font-semibold hover:bg-violet-500"
                >
                  Create a public room
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                {publicRooms.map((room) => (
                  <div key={room.id} className="flex flex-col gap-4 rounded-2xl border border-white/[0.08] bg-white/[0.025] p-4 sm:flex-row sm:items-center">
                    <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-violet-500 to-indigo-600">
                      <Users size={21} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-sm font-semibold text-white">{room.name}</h3>
                        <span className="rounded-md bg-emerald-400/10 px-2 py-1 text-[10px] font-semibold text-emerald-300">PUBLIC</span>
                      </div>
                      <p className="mt-1 text-xs text-gray-400">Hosted by {room.creator.name}</p>
                      <p className="mt-2 text-[11px] text-gray-500">{room.memberCount} members</p>
                    </div>
                    <button
                      disabled={joiningPublicRoomId !== null}
                      onClick={() => void joinPublicRoom(room.id)}
                      className="rounded-xl bg-violet-600 px-5 py-2.5 text-xs font-semibold transition hover:bg-violet-500 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {joiningPublicRoomId === room.id ? 'Joining...' : 'Join room'}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
      {showJoin && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 px-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-white/10 bg-[#171722] p-6 shadow-2xl">
            <div className="mb-5 flex items-center justify-between">
              <div>
                <h2 className="text-lg font-bold">Join a room</h2>
                <p className="mt-1 text-xs text-gray-400">Enter your friend's invite code.</p>
              </div>
              <button aria-label="Close" onClick={() => setShowJoin(false)} className="rounded-lg p-2 text-gray-400 hover:bg-white/10 hover:text-white">
                <X size={18} />
              </button>
            </div>
            <label htmlFor="invite-code" className="mb-2 block text-xs font-medium text-gray-300">Invite code</label>
            <input
              id="invite-code"
              inputMode="numeric"
              maxLength={6}
              value={inviteCode}
              onChange={(event) => setInviteCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
              onKeyDown={(event) => {
                if (event.key === 'Enter') void joinRoom()
              }}
              placeholder="Enter 6-digit invite code"
              className="w-full rounded-xl border border-white/10 bg-black/20 px-4 py-3 text-sm text-white outline-none placeholder:text-gray-600 focus:border-violet-400"
            />
            <button
              onClick={() => void joinRoom()}
              disabled={inviteCode.length !== 6 || isJoiningRoom}
              className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-violet-600 py-3 text-sm font-semibold transition hover:bg-violet-500 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {isJoiningRoom ? 'Joining...' : 'Join room'}
            </button>
          </div>
        </div>
      )}
      {showCreate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 px-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-white/10 bg-[#171722] p-6 shadow-2xl">
            <div className="mb-5 flex items-center justify-between">
              <div>
                <h2 className="text-lg font-bold">Create your room</h2>
                <p className="mt-1 text-xs text-gray-400">Give your hangout a name.</p>
              </div>
              <button aria-label="Close" onClick={() => setShowCreate(false)} className="rounded-lg p-2 text-gray-400 hover:bg-white/10 hover:text-white">
                <X size={18} />
              </button>
            </div>
            <label htmlFor="room-name" className="mb-2 block text-xs font-medium text-gray-300">Room name</label>
            <input
              id="room-name"
              autoFocus
              value={roomName}
              onChange={(event) => setRoomName(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') createRoom()
              }}
              placeholder="e.g. Friday Night Hangout"
              maxLength={50}
              className="w-full rounded-xl border border-white/10 bg-black/20 px-4 py-3 text-sm text-white outline-none placeholder:text-gray-600 focus:border-violet-400"
            />
            <label htmlFor="room-privacy" className="mb-2 mt-4 block text-xs font-medium text-gray-300">Room visibility</label>
            <select
              id="room-privacy"
              value={roomPrivacy}
              onChange={(event) => setRoomPrivacy(event.target.value as 'PRIVATE' | 'PUBLIC')}
              className="w-full rounded-xl border border-white/10 bg-[#10101a] px-4 py-3 text-sm text-white outline-none focus:border-violet-400"
            >
              <option value="PRIVATE">Private — invite code only</option>
              <option value="PUBLIC">Public — discoverable by everyone</option>
            </select>
            <button
              onClick={createRoom}
              disabled={!roomName.trim() || isCreatingRoom}
              className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-violet-600 py-3 text-sm font-semibold transition hover:bg-violet-500 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Plus size={16} /> {isCreatingRoom ? "Creating..." : "Create room"}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
function ProtectedRoute({ children }: { children: ReactNode }) {
  const token = localStorage.getItem('togetherspace_token')
  return token ? children : <Navigate to="/login" replace />
}
function GuestRoute({ children }: { children: ReactNode }) {
  const token = localStorage.getItem('togetherspace_token')
  let isGuest = false
  try {
    const user = JSON.parse(localStorage.getItem('togetherspace_user') || '{}')
    isGuest = user.isGuest === true
  } catch {
    isGuest = false
  }
  return token && !isGuest ? <Navigate to="/dashboard" replace /> : children
}
function App() {
  return (
    <Routes>
      <Route path="/rooms/:roomId" element={<ProtectedRoute><RoomPage /></ProtectedRoute>} />
      <Route path="/" element={localStorage.getItem("togetherspace_token") ? <Navigate to="/dashboard" replace /> : <LandingPage />} />
      <Route path="/dashboard" element={<ProtectedRoute><Dashboard /></ProtectedRoute>} />
      <Route path="/login" element={<GuestRoute><AuthPage mode="login" /></GuestRoute>} />
      <Route path="/signup" element={<GuestRoute><AuthPage mode="signup" /></GuestRoute>} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}
export default App
