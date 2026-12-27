import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { apiFetch } from './services/api'
import {
  ArrowLeft,
  Eye,
  EyeOff,
  LockKeyhole,
  Mail,
  Sparkles,
  UserRound,
} from 'lucide-react'

interface AuthPageProps {
  mode: 'login' | 'signup'
}

function AuthPage({ mode }: AuthPageProps) {
  const isSignup = mode === 'signup'
  const navigate = useNavigate()

  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [message, setMessage] = useState('')
  const [isLoading, setIsLoading] = useState(false)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setMessage('')
    setIsLoading(true)

    try {
      const endpoint = isSignup ? 'register' : 'login'

      const response = await apiFetch(
        `/api/auth/${endpoint}`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(
            isSignup
              ? { name: name.trim(), email: email.trim(), password }
              : { email: email.trim(), password }
          ),
        }
      )

      const data = await response.json() as {
        success?: boolean
        message?: string
        token?: string
        user?: { id: string; name: string; email: string }
      }

      if (!response.ok || !data.success || !data.token || !data.user) {
        throw new Error(data.message || 'Authentication failed.')
      }

      localStorage.setItem('togetherspace_token', data.token)
      localStorage.setItem('togetherspace_user', JSON.stringify(data.user))

      navigate('/dashboard')
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : 'Unable to connect to the server. Please try again.'
      )
    } finally {
      setIsLoading(false)
    }
  }

  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden bg-[#0b0b12] px-4 py-10 text-white">
      <div className="pointer-events-none absolute -left-40 -top-40 h-96 w-96 rounded-full bg-violet-600/10 blur-[120px]" />
      <div className="pointer-events-none absolute -bottom-40 -right-40 h-96 w-96 rounded-full bg-fuchsia-600/10 blur-[120px]" />

      <div className="relative w-full max-w-md">
        <Link
          to="/"
          className="mb-8 inline-flex items-center gap-2 text-sm text-gray-400 transition hover:text-white"
        >
          <ArrowLeft size={16} />
          Back to home
        </Link>

        <div className="rounded-3xl border border-white/[0.08] bg-[#12121d] p-6 shadow-2xl shadow-black/30 sm:p-9">
          <Link to="/" className="mb-9 flex items-center justify-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-violet-500 to-fuchsia-500 shadow-lg shadow-violet-500/20">
              <Sparkles size={22} />
            </div>
            <span className="text-xl font-bold tracking-tight">
              Together<span className="text-violet-400">Space</span>
            </span>
          </Link>

          <div className="mb-8 text-center">
            <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
              {isSignup ? 'Create your account' : 'Welcome back'}
            </h1>
            <p className="mt-3 text-sm leading-6 text-gray-400">
              {isSignup
                ? 'Your people are waiting. LetÃ¢â‚¬â„¢s make some memories.'
                : 'Good to see you again. Pick up where you left off.'}
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-5">
            {isSignup && (
              <div>
                <label htmlFor="name" className="mb-2 block text-xs font-medium text-gray-300">
                  Your name
                </label>
                <div className="relative">
                  <UserRound size={17} className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-500" />
                  <input
                    id="name"
                    type="text"
                    autoComplete="name"
                    required
                    minLength={2}
                    maxLength={50}
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    placeholder="Enter your name"
                    className="w-full rounded-xl border border-white/10 bg-black/20 py-3.5 pl-11 pr-4 text-sm outline-none transition placeholder:text-gray-600 focus:border-violet-400"
                  />
                </div>
              </div>
            )}

            <div>
              <label htmlFor="email" className="mb-2 block text-xs font-medium text-gray-300">
                Email address
              </label>
              <div className="relative">
                <Mail size={17} className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-500" />
                <input
                  id="email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder="you@example.com"
                  className="w-full rounded-xl border border-white/10 bg-black/20 py-3.5 pl-11 pr-4 text-sm outline-none transition placeholder:text-gray-600 focus:border-violet-400"
                />
              </div>
            </div>

            <div>
              <label htmlFor="password" className="mb-2 block text-xs font-medium text-gray-300">
                Password
              </label>
              <div className="relative">
                <LockKeyhole size={17} className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-500" />
                <input
                  id="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete={isSignup ? 'new-password' : 'current-password'}
                  required
                  minLength={8}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder="At least 8 characters"
                  className="w-full rounded-xl border border-white/10 bg-black/20 py-3.5 pl-11 pr-12 text-sm outline-none transition placeholder:text-gray-600 focus:border-violet-400"
                />
                <button
                  type="button"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  onClick={() => setShowPassword((visible) => !visible)}
                  className="absolute right-4 top-1/2 -translate-y-1/2 text-gray-500 hover:text-white"
                >
                  {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                </button>
              </div>
            </div>

            {message && (
              <p role="status" className="rounded-xl border border-amber-400/20 bg-amber-400/10 p-3 text-xs leading-5 text-amber-200">
                {message}
              </p>
            )}

            <button
              type="submit"
              className="w-full rounded-xl bg-violet-600 py-3.5 text-sm font-semibold shadow-lg shadow-violet-600/20 transition hover:bg-violet-500"
            >
              {isLoading ? 'Please wait...' : isSignup ? 'Create account' : 'Log in'}
            </button>
          </form>

          <p className="mt-7 text-center text-sm text-gray-400">
            {isSignup ? 'Already have an account?' : "Don't have an account?"}{' '}
            <Link
              to={isSignup ? '/login' : '/signup'}
              className="font-semibold text-violet-300 transition hover:text-violet-200"
            >
              {isSignup ? 'Log in' : 'Sign up'}
            </Link>
          </p>
        </div>

        <p className="mt-6 text-center text-xs text-gray-600">
          Made for the moments that bring us closer.
        </p>
      </div>
    </main>
  )
}

export default AuthPage

