import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Users, Plus, Gamepad2, Clapperboard, MessageCircle, Sparkles } from 'lucide-react'
import { apiFetch } from './services/api'

type GuestResponse = {
  success: boolean
  message?: string
  token: string
  user: { id: string; name: string; isGuest: boolean }
}

export default function LandingPage() {
  const navigate = useNavigate()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  async function continueAsGuest(selectedAction: 'create' | 'join') {
    if (loading) return

    setLoading(true)
    setError('')

    try {
      const guestName = `Guest-${Math.floor(1000 + Math.random() * 9000)}`

      const response = await apiFetch('/api/auth/guest', {
        method: 'POST',
        body: JSON.stringify({ name: guestName }),
      })

      const data = await response.json() as GuestResponse

      if (!response.ok || !data.success || !data.token || !data.user) {
        throw new Error(data.message || 'Unable to start guest session.')
      }

      localStorage.setItem('togetherspace_token', data.token)
      localStorage.setItem('togetherspace_user', JSON.stringify(data.user))
      localStorage.setItem('togetherspace_pending_action', selectedAction)

      navigate('/dashboard')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to start guest session.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <main className="relative min-h-screen overflow-hidden bg-[#090910] text-white">
      <div className="pointer-events-none absolute -left-40 top-10 h-96 w-96 rounded-full bg-violet-600/20 blur-[130px]" />
      <div className="pointer-events-none absolute -right-40 top-40 h-96 w-96 rounded-full bg-blue-600/15 blur-[130px]" />

      <header className="relative z-10 mx-auto flex max-w-7xl items-center justify-between px-6 py-6 lg:px-10">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-violet-500 to-blue-500 shadow-lg shadow-violet-500/20">
            <Sparkles size={21} />
          </div>
          <span className="text-xl font-bold tracking-tight">
            Together<span className="text-violet-400">Space</span>
          </span>
        </div>
        <a href="/login" className="rounded-xl border border-white/10 px-4 py-2.5 text-sm font-medium text-gray-300 transition hover:border-violet-400/40 hover:text-white">
          Log in
        </a>
      </header>

      <section className="relative z-10 mx-auto flex max-w-7xl flex-col items-center px-6 pb-20 pt-20 text-center sm:pt-28">
        <div className="mb-7 inline-flex items-center gap-2 rounded-full border border-violet-400/20 bg-violet-500/10 px-4 py-2 text-xs font-medium text-violet-200">
          <span className="h-2 w-2 rounded-full bg-emerald-400" />
          Your space. Your people. Your moments.
        </div>

        <h1 className="max-w-4xl text-4xl font-extrabold leading-tight tracking-tight sm:text-6xl lg:text-7xl">
          Better moments happen
          <span className="block bg-gradient-to-r from-violet-400 via-fuchsia-400 to-blue-400 bg-clip-text text-transparent">
            together.
          </span>
        </h1>

        <p className="mt-7 max-w-2xl text-base leading-7 text-gray-400 sm:text-lg">
          Create a room, invite your friends, watch videos, play games,
          chat and hang out — all in one shared space.
        </p>

        <div className="mt-10 flex w-full max-w-md flex-col gap-3 sm:flex-row">
          <button
            onClick={() => void continueAsGuest('create')}
            className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-violet-600 px-6 py-4 text-sm font-bold shadow-xl shadow-violet-600/20 transition hover:bg-violet-500"
          >
            <Plus size={18} /> Create a Room
          </button>
          <button
            onClick={() => void continueAsGuest('join')}
            className="flex flex-1 items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/[0.04] px-6 py-4 text-sm font-bold transition hover:border-violet-400/40 hover:bg-white/[0.08]"
          >
            <Users size={18} /> Join a Room
          </button>
        </div>

        <p className="mt-4 text-xs text-gray-500">
          No signup required. Start as a guest.
        </p>

        <div className="mt-24 grid w-full max-w-4xl gap-4 sm:grid-cols-3">
          {[
            { icon: Gamepad2, title: 'Play together', description: 'Challenge your friends with multiplayer games.' },
            { icon: Clapperboard, title: 'Watch together', description: 'Enjoy videos and shared watch sessions.' },
            { icon: MessageCircle, title: 'Stay connected', description: 'Chat and talk inside your private room.' },
          ].map(({ icon: Icon, title, description }) => (
            <div key={title} className="rounded-2xl border border-white/[0.08] bg-white/[0.035] p-6 text-left transition hover:border-violet-400/30">
              <div className="mb-5 flex h-11 w-11 items-center justify-center rounded-xl bg-violet-500/15 text-violet-300">
                <Icon size={21} />
              </div>
              <h2 className="font-bold">{title}</h2>
              <p className="mt-2 text-sm leading-6 text-gray-400">{description}</p>
            </div>
          ))}
        </div>
      </section>

      <footer className="relative z-10 border-t border-white/[0.07] px-6 py-6 text-center text-xs text-gray-600">
        Made for the moments that bring us closer. TogetherSpace.
      </footer>

      {loading && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70">
          <div className="rounded-xl border border-white/10 bg-[#171722] px-6 py-5 text-sm text-gray-300">
            Starting your guest session...
          </div>
        </div>
      )}

      {error && !loading && (
        <div className="fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-xl border border-red-400/20 bg-[#171722] px-5 py-3 text-sm text-red-300">
          {error}
        </div>
      )}
    </main>
  )
}
