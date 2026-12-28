import { useEffect, useMemo, useState } from 'react'
import { ArrowLeft, RotateCcw, Trophy, Users, Wifi, WifiOff, Lightbulb } from 'lucide-react'
import type { Socket } from 'socket.io-client'

type Player = 'A' | 'B'

type GameState = {
  version: 1
  revision: number
  matchId: string
  players: { A: string | null; B: string | null }
  word: string | null
  maskedWord: (string | null)[]
  guessedLetters: string[]
  wrongGuesses: string[]
  attemptsLeft: number
  status: 'waiting' | 'setting' | 'playing' | 'won' | 'lost'
  winner: Player | null
  rematchRequestedBy: Player | null
}

type Props = {
  socket: Socket | null
  roomId: string
  userId: string
  members: { user: { id: string; name: string } }[]
  onBack: () => void
}

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('')

export default function HangmanGame({
  socket,
  roomId,
  userId,
  members,
  onBack,
}: Props) {
  const [game, setGame] = useState<GameState | null>(null)
  const [error, setError] = useState('')
  const [connected, setConnected] = useState(false)
  const [wordInput, setWordInput] = useState('')

  useEffect(() => {
    if (!socket) return

    const sync = () => {
      setConnected(true)
      socket.emit('hangman:sync', { roomId })
    }

    const handleDisconnect = () => setConnected(false)
    const handleState = (state: GameState) => {
      setGame(state)
      setError('')
      if (state.status !== 'setting') setWordInput('')
    }
    const handleError = (message: string) => setError(message)

    socket.on('connect', sync)
    socket.on('disconnect', handleDisconnect)
    socket.on('hangman:state', handleState)
    socket.on('hangman:error', handleError)

    if (socket.connected) sync()

    return () => {
      socket.off('connect', sync)
      socket.off('disconnect', handleDisconnect)
      socket.off('hangman:state', handleState)
      socket.off('hangman:error', handleError)
    }
  }, [socket, roomId])

  const opponents = useMemo(
    () => members.filter(member => member.user.id !== userId),
    [members, userId],
  )

  const mySlot: Player | null =
    game?.players.A === userId ? 'A' :
    game?.players.B === userId ? 'B' : null

  const opponentSlot: Player | null =
    mySlot === 'A' ? 'B' : mySlot === 'B' ? 'A' : null

  const opponentId = opponentSlot && game
    ? game.players[opponentSlot]
    : null

  const opponentName =
    members.find(member => member.user.id === opponentId)?.user.name ??
    'Opponent'

  const playerName = (slot: Player) => {
    const id = game?.players[slot]
    return members.find(member => member.user.id === id)?.user.name ??
      (id === userId ? 'You' : 'Opponent')
  }

  const isSetter = mySlot === 'A'
  const isGuesser = mySlot === 'B'
  const isFinished = game?.status === 'won' || game?.status === 'lost'

  const startMatch = (opponentId: string) => {
    setError('')
    socket?.emit('hangman:start', { roomId, opponentId })
  }

  const submitWord = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setError('')
    socket?.emit('hangman:word:set', { roomId, word: wordInput })
  }

  const guessLetter = (letter: string) => {
    if (!game || game.status !== 'playing' || !isGuesser) return
    if (game.guessedLetters.includes(letter)) return

    setError('')
    socket?.emit('hangman:guess', { roomId, letter })
  }

  const requestRematch = () => {
    setError('')
    socket?.emit('hangman:rematch:request', { roomId })
  }

  const respondRematch = (approved: boolean) => {
    setError('')
    socket?.emit('hangman:rematch:respond', { roomId, approved })
  }

  const statusText = () => {
    if (!game) return 'Connecting to Hangman...'
    if (game.status === 'waiting') return 'Choose a friend to challenge'
    if (game.status === 'setting') {
      return isSetter
        ? 'Choose a secret word for your opponent'
        : `${opponentName} is choosing a secret word`
    }
    if (game.status === 'won') {
      return game.winner === mySlot ? 'You guessed the word!' : `${playerName(game.winner!)} guessed the word!`
    }
    if (game.status === 'lost') {
      return game.winner === mySlot ? 'Your opponent ran out of attempts!' : 'You ran out of attempts!'
    }
    return isSetter
      ? `${opponentName} is guessing your word`
      : 'Guess a letter!'
  }

  return (
    <section className="relative rounded-2xl border border-white/[0.07] bg-[#12121d] p-4 sm:p-6">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            onClick={onBack}
            className="rounded-xl border border-white/10 p-2 text-gray-300 transition hover:bg-white/10"
            aria-label="Back to games"
          >
            <ArrowLeft size={19} />
          </button>
          <div>
            <h2 className="text-xl font-bold text-white">Hangman</h2>
            <p className="text-xs text-gray-500">Guess the secret word</p>
          </div>
        </div>

        <div className={`flex items-center gap-2 rounded-full px-3 py-1.5 text-xs ${
          connected ? 'bg-emerald-500/10 text-emerald-400' : 'bg-red-500/10 text-red-400'
        }`}>
          {connected ? <Wifi size={14} /> : <WifiOff size={14} />}
          {connected ? 'Connected' : 'Disconnected'}
        </div>
      </div>

      {error && (
        <div className="mb-4 rounded-xl border border-red-500/20 bg-red-500/10 px-4 py-3 text-sm text-red-300">
          {error}
        </div>
      )}

      {!game && (
        <div className="py-16 text-center text-sm text-gray-400">
          Connecting to Hangman...
        </div>
      )}

      {game?.status === 'waiting' && (
        <div className="py-8">
          <div className="mx-auto mb-5 flex h-20 w-20 items-center justify-center rounded-3xl bg-violet-500/10 text-violet-400">
            <Users size={38} />
          </div>
          <h3 className="mb-2 text-center text-xl font-bold text-white">
            Challenge a friend
          </h3>
          <p className="mb-7 text-center text-sm text-gray-400">
            You will choose a secret word. Your friend must guess it!
          </p>

          <div className="mx-auto max-w-md space-y-3">
            {opponents.length === 0 ? (
              <p className="rounded-xl bg-white/[0.04] p-5 text-center text-sm text-gray-400">
                No other members are currently in this room.
              </p>
            ) : opponents.map(member => (
              <button
                key={member.user.id}
                onClick={() => startMatch(member.user.id)}
                disabled={!connected}
                className="flex w-full items-center justify-between rounded-xl border border-white/10 bg-white/[0.03] p-4 text-left transition hover:border-violet-500/40 hover:bg-violet-500/[0.06] disabled:opacity-40"
              >
                <span className="font-medium text-white">{member.user.name}</span>
                <span className="text-sm text-violet-400">Challenge →</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {game && game.status !== 'waiting' && (
        <>
          <div className="mb-5 grid grid-cols-2 gap-3">
            {(['A', 'B'] as Player[]).map(slot => (
              <div
                key={slot}
                className={`rounded-xl border p-3 ${
                  mySlot === slot
                    ? 'border-violet-500/40 bg-violet-500/10'
                    : 'border-white/[0.07] bg-white/[0.03]'
                }`}
              >
                <div className="mb-2 flex items-center gap-2">
                  <span className={`h-2.5 w-2.5 rounded-full ${
                    slot === 'A' ? 'bg-violet-400' : 'bg-amber-400'
                  }`} />
                  <span className="text-xs text-gray-400">
                    {slot === 'A' ? 'WORD SETTER' : 'GUESSER'}
                  </span>
                </div>
                <p className="truncate font-semibold text-white">
                  {playerName(slot)}
                </p>
              </div>
            ))}
          </div>

          <div className="mb-5 flex items-center justify-center gap-2 text-center">
            {(game.status === 'won' || game.status === 'lost') && (
              <Trophy className="text-yellow-400" size={20} />
            )}
            <p className="font-semibold text-white">{statusText()}</p>
          </div>

          {game.status === 'setting' && isSetter && (
            <form onSubmit={submitWord} className="mx-auto max-w-md rounded-2xl border border-violet-500/20 bg-violet-500/[0.05] p-5">
              <div className="mb-3 flex items-center gap-2 text-violet-300">
                <Lightbulb size={18} />
                <span className="text-sm font-semibold">Set your secret word</span>
              </div>
              <p className="mb-4 text-xs text-gray-400">
                Use 3–16 English letters. Your opponent cannot see this word.
              </p>
              <input
                value={wordInput}
                onChange={event => setWordInput(event.target.value.replace(/[^a-z]/gi, '').slice(0, 16))}
                minLength={3}
                maxLength={16}
                autoComplete="off"
                placeholder="Enter a secret word"
                className="mb-3 w-full rounded-xl border border-white/10 bg-black/20 px-4 py-3 text-sm uppercase tracking-widest text-white outline-none focus:border-violet-400"
              />
              <button
                type="submit"
                disabled={!connected || wordInput.trim().length < 3}
                className="w-full rounded-xl bg-violet-500 px-5 py-3 text-sm font-bold text-white transition hover:bg-violet-400 disabled:opacity-40"
              >
                Set secret word
              </button>
            </form>
          )}

          {game.status === 'setting' && isGuesser && (
            <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-8 text-center">
              <Lightbulb className="mx-auto mb-3 text-violet-400" size={34} />
              <p className="font-semibold text-white">Get ready!</p>
              <p className="mt-2 text-sm text-gray-400">
                {opponentName} is setting a secret word for you.
              </p>
            </div>
          )}

          {(game.status === 'playing' || isFinished) && (
            <>
              <div className="mb-5 rounded-2xl border border-white/[0.07] bg-white/[0.025] p-5">
                <div className="mb-4 flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-gray-400">
                    {isSetter ? 'Your secret word' : 'Secret word'}
                  </span>
                  <span className={`rounded-full px-3 py-1 text-xs font-semibold ${
                    game.attemptsLeft <= 2 ? 'bg-red-500/10 text-red-400' : 'bg-emerald-500/10 text-emerald-400'
                  }`}>
                    {game.attemptsLeft} attempts left
                  </span>
                </div>

                <div className="flex flex-wrap justify-center gap-2">
                  {game.maskedWord.map((letter, index) => (
                    <div
                      key={`${game.matchId}-${index}`}
                      className="flex h-11 w-9 items-center justify-center border-b-2 border-violet-400 text-xl font-bold text-white sm:h-14 sm:w-11 sm:text-2xl"
                    >
                      {letter ?? ''}
                    </div>
                  ))}
                </div>

                {isFinished && game.word && (
                  <p className="mt-4 text-center text-sm text-gray-400">
                    The word was <span className="font-bold tracking-widest text-violet-300">{game.word}</span>
                  </p>
                )}
              </div>

              <div className="mb-5">
                <div className="mb-3 flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-gray-400">
                    Wrong guesses
                  </span>
                  <span className="text-xs text-gray-500">{game.wrongGuesses.length}/6</span>
                </div>
                <div className="flex min-h-9 flex-wrap gap-2">
                  {game.wrongGuesses.length === 0 ? (
                    <span className="text-xs text-gray-600">No mistakes yet</span>
                  ) : game.wrongGuesses.map(letter => (
                    <span key={letter} className="flex h-8 w-8 items-center justify-center rounded-lg bg-red-500/10 text-sm font-bold text-red-400">
                      {letter}
                    </span>
                  ))}
                </div>
              </div>

              {!isSetter && (
                <div className="mx-auto max-w-lg">
                  <p className="mb-3 text-center text-xs text-gray-400">
                    {game.status === 'playing' ? 'Choose a letter' : 'Guessing complete'}
                  </p>
                  <div className="grid grid-cols-7 gap-2 sm:grid-cols-9">
                    {ALPHABET.map(letter => {
                      const guessed = game.guessedLetters.includes(letter)
                      const wrong = game.wrongGuesses.includes(letter)
                      return (
                        <button
                          key={letter}
                          onClick={() => guessLetter(letter)}
                          disabled={!connected || game.status !== 'playing' || guessed}
                          className={`flex aspect-square items-center justify-center rounded-lg border text-sm font-bold transition disabled:cursor-not-allowed ${
                            guessed
                              ? wrong
                                ? 'border-red-500/20 bg-red-500/10 text-red-400/50'
                                : 'border-emerald-500/20 bg-emerald-500/10 text-emerald-400/50'
                              : 'border-white/10 bg-white/[0.04] text-white hover:border-violet-400/50 hover:bg-violet-500/10 disabled:opacity-40'
                          }`}
                        >
                          {letter}
                        </button>
                      )
                    })}
                  </div>
                </div>
              )}

              {isSetter && game.status === 'playing' && (
                <p className="mt-5 text-center text-xs text-gray-500">
                  Your opponent is guessing. Keep the word secret!
                </p>
              )}
            </>
          )}

          {isFinished && (
            <div className="mt-6 text-center">
              {game.rematchRequestedBy === null ? (
                <button
                  onClick={requestRematch}
                  disabled={!connected || !mySlot}
                  className="inline-flex items-center gap-2 rounded-xl bg-violet-500 px-6 py-3 font-semibold text-white transition hover:bg-violet-400 disabled:opacity-40"
                >
                  <RotateCcw size={17} />
                  Request rematch
                </button>
              ) : game.rematchRequestedBy === mySlot ? (
                <p className="text-sm text-violet-300">
                  Rematch requested. Waiting for {opponentName}...
                </p>
              ) : (
                <div className="flex flex-wrap justify-center gap-3">
                  <button
                    onClick={() => respondRematch(true)}
                    disabled={!connected}
                    className="rounded-xl bg-violet-500 px-5 py-3 text-sm font-semibold text-white hover:bg-violet-400 disabled:opacity-40"
                  >
                    Accept rematch
                  </button>
                  <button
                    onClick={() => respondRematch(false)}
                    disabled={!connected}
                    className="rounded-xl border border-white/10 px-5 py-3 text-sm font-semibold text-gray-300 hover:bg-white/10 disabled:opacity-40"
                  >
                    Decline
                  </button>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </section>
  )
}