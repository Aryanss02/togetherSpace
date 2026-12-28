import { useEffect, useState } from 'react'
import type { Socket } from 'socket.io-client'
import { ArrowLeft, Hand, Loader2, Trophy, Users } from 'lucide-react'

type Choice = 'rock' | 'paper' | 'scissors'
type Slot = 'A' | 'B'

type RpsState = {
  revision: number
  players: Record<Slot, string | null>
  choices: Record<Slot, Choice | null>
  submitted: Record<Slot, boolean>
  scores: Record<Slot, number>
  round: number
  lastRound: {
    choices: Record<Slot, Choice>
    winner: Slot | 'draw'
  } | null
  status: 'waiting' | 'playing' | 'finished'
  matchWinner: Slot | null
  rematchRequestedBy: string | null
}

type Props = {
  socket: Socket | null
  roomId: string
  userId: string
  members: { user: { id: string; name: string } }[]
  onBack: () => void
}

const choices: { id: Choice; emoji: string; label: string }[] = [
  { id: 'rock', emoji: '✊', label: 'Rock' },
  { id: 'paper', emoji: '✋', label: 'Paper' },
  { id: 'scissors', emoji: '✌️', label: 'Scissors' },
]

export default function RockPaperScissorsGame({
  socket,
  roomId,
  userId,
  members,
  onBack,
}: Props) {
  const [game, setGame] = useState<RpsState | null>(null)
  const [error, setError] = useState('')
  const [connected, setConnected] = useState(Boolean(socket?.connected))

  useEffect(() => {
    if (!socket) return

    const sync = () => {
      setConnected(true)
      socket.emit('rps:sync', { roomId })
    }

    const handleDisconnect = () => setConnected(false)
    const handleState = (next: RpsState) => {
      setGame(next)
      setError('')
    }
    const handleError = (message: string) => setError(message)

    socket.on('connect', sync)
    socket.on('disconnect', handleDisconnect)
    socket.on('rps:state', handleState)
    socket.on('rps:error', handleError)

    if (socket.connected) sync()

    return () => {
      socket.off('connect', sync)
      socket.off('disconnect', handleDisconnect)
      socket.off('rps:state', handleState)
      socket.off('rps:error', handleError)
    }
  }, [socket, roomId])

  const mySlot: Slot | null = game
    ? game.players.A === userId
      ? 'A'
      : game.players.B === userId
        ? 'B'
        : null
    : null

  const opponentSlot: Slot | null = mySlot === 'A' ? 'B' : mySlot === 'B' ? 'A' : null

  const playerName = (slot: Slot | null) => {
    if (!slot || !game?.players[slot]) return 'Waiting for player'
    return members.find((member) => member.user.id === game.players[slot])?.user.name
      ?? 'Room member'
  }

  const startMatch = (opponentId: string) => {
    setError('')
    socket?.emit('rps:start', { roomId, opponentId })
  }

  const submitChoice = (choice: Choice) => {
    setError('')
    socket?.emit('rps:choice', { roomId, choice })
  }

  const nextRound = () => {
    setError('')
    socket?.emit('rps:next-round', { roomId })
  }

  const requestRematch = () => {
    setError('')
    socket?.emit('rps:rematch:request', { roomId })
  }

  const respondRematch = (accepted: boolean) => {
    setError('')
    socket?.emit('rps:rematch:respond', { roomId, accepted })
  }

  const opponents = members.filter((member) => member.user.id !== userId)

  return (
    <section className="relative rounded-2xl border border-white/[0.07] bg-[#12121d] p-4 sm:p-6">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 rounded-lg px-2 py-2 text-xs font-semibold text-gray-400 transition hover:bg-white/[0.05] hover:text-white"
        >
          <ArrowLeft size={15} /> All games
        </button>

        <div className="flex items-center gap-2 text-xs text-gray-400">
          <span className={`h-2 w-2 rounded-full ${connected ? 'bg-emerald-400' : 'bg-red-400'}`} />
          {connected ? 'Connected' : 'Reconnecting...'}
        </div>
      </div>

      <div className="mb-7 text-center">
        <div className="mb-2 inline-flex h-14 w-14 items-center justify-center rounded-2xl bg-violet-500/15 text-violet-300">
          <Hand size={28} />
        </div>
        <h2 className="text-2xl font-bold text-white">Rock Paper Scissors</h2>
        <p className="mt-1 text-sm text-gray-400">First player to win 2 rounds takes the match.</p>
      </div>

      {!socket && (
        <p className="rounded-xl bg-white/[0.04] p-4 text-center text-sm text-gray-400">
          Connecting to the game server...
        </p>
      )}

      {socket && !game && (
        <div className="flex items-center justify-center gap-2 py-12 text-sm text-gray-400">
          <Loader2 className="animate-spin" size={18} />
          Loading game...
        </div>
      )}

      {game && game.status === 'waiting' && (
        <div className="mx-auto max-w-lg rounded-2xl border border-white/[0.08] bg-white/[0.025] p-5 text-center">
          <Users className="mx-auto mb-3 text-violet-300" size={30} />
          <h3 className="text-lg font-semibold text-white">Choose your opponent</h3>
          <p className="mb-5 mt-1 text-sm text-gray-400">
            Select someone currently in this room to start a match.
          </p>

          {opponents.length === 0 ? (
            <p className="text-sm text-gray-500">Waiting for another room member to join.</p>
          ) : (
            <div className="space-y-2">
              {opponents.map((member) => (
                <button
                  key={member.user.id}
                  type="button"
                  onClick={() => startMatch(member.user.id)}
                  disabled={!connected}
                  className="flex w-full items-center justify-between rounded-xl border border-white/10 bg-white/[0.04] px-4 py-3 text-left text-sm font-medium text-white transition hover:border-violet-400/40 hover:bg-violet-500/10 disabled:opacity-40"
                >
                  <span>{member.user.name}</span>
                  <span className="text-xs text-violet-300">Challenge →</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {game && game.players.A && game.players.B && (
        <>
          <div className="mb-6 grid grid-cols-[1fr_auto_1fr] items-center gap-3 rounded-2xl border border-white/[0.08] bg-white/[0.025] p-4">
            <div className="min-w-0 text-center">
              <p className="truncate text-sm font-semibold text-white">{playerName('A')}</p>
              <p className="mt-1 text-3xl font-bold text-violet-300">{game.scores.A}</p>
              <p className="text-[10px] uppercase tracking-wider text-gray-500">Player A</p>
            </div>

            <div className="text-center">
              <span className="text-xs font-bold text-gray-500">VS</span>
              <p className="mt-1 text-[10px] text-gray-500">Round {game.round}</p>
            </div>

            <div className="min-w-0 text-center">
              <p className="truncate text-sm font-semibold text-white">{playerName('B')}</p>
              <p className="mt-1 text-3xl font-bold text-pink-300">{game.scores.B}</p>
              <p className="text-[10px] uppercase tracking-wider text-gray-500">Player B</p>
            </div>
          </div>

          {mySlot && game.status === 'playing' && !game.lastRound && (
            <div className="rounded-2xl border border-white/[0.08] bg-white/[0.025] p-5 text-center">
              <h3 className="mb-1 text-lg font-semibold text-white">Make your move</h3>
              <p className="mb-5 text-sm text-gray-400">
                {game.submitted[mySlot]
                  ? 'Your choice is locked. Waiting for your opponent...'
                  : 'Choose one. Your opponent cannot see your choice yet.'}
              </p>

              <div className="grid grid-cols-3 gap-3">
                {choices.map((choice) => (
                  <button
                    key={choice.id}
                    type="button"
                    disabled={game.submitted[mySlot] || !connected}
                    onClick={() => submitChoice(choice.id)}
                    className="flex flex-col items-center gap-2 rounded-2xl border border-white/10 bg-white/[0.04] p-4 transition hover:border-violet-400/50 hover:bg-violet-500/10 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <span className="text-4xl">{choice.emoji}</span>
                    <span className="text-xs font-semibold text-white">{choice.label}</span>
                  </button>
                ))}
              </div>

              <div className="mt-5 flex justify-center gap-5 text-xs text-gray-400">
                <span>You: {game.submitted[mySlot] ? '✓ Submitted' : 'Not submitted'}</span>
                <span>Opponent: {game.submitted[opponentSlot!] ? '✓ Submitted' : 'Waiting'}</span>
              </div>
            </div>
          )}

          {!mySlot && game.status === 'playing' && (
            <p className="rounded-xl bg-white/[0.04] p-4 text-center text-sm text-gray-400">
              You are watching this match. Only the two players can make moves.
            </p>
          )}

          {game.lastRound && (
            <div className="rounded-2xl border border-violet-400/20 bg-violet-500/[0.06] p-5 text-center">
              <p className="mb-4 text-xs font-semibold uppercase tracking-widest text-violet-300">
                Round {game.round} result
              </p>

              <div className="grid grid-cols-3 items-center gap-2">
                <div>
                  <p className="mb-2 truncate text-xs text-gray-400">{playerName('A')}</p>
                  <p className="text-4xl">
                    {choices.find((item) => item.id === game.lastRound!.choices.A)?.emoji}
                  </p>
                </div>
                <span className="text-xs font-bold text-gray-500">VS</span>
                <div>
                  <p className="mb-2 truncate text-xs text-gray-400">{playerName('B')}</p>
                  <p className="text-4xl">
                    {choices.find((item) => item.id === game.lastRound!.choices.B)?.emoji}
                  </p>
                </div>
              </div>

              <p className="mt-5 text-lg font-bold text-white">
                {game.lastRound.winner === 'draw'
                  ? "It's a draw!"
                  : `${playerName(game.lastRound.winner)} wins this round!`}
              </p>

              {game.status === 'playing' && mySlot && (
                <button
                  type="button"
                  onClick={nextRound}
                  disabled={!connected}
                  className="mt-5 rounded-xl bg-violet-600 px-6 py-3 text-sm font-semibold text-white transition hover:bg-violet-500 disabled:opacity-40"
                >
                  Start next round
                </button>
              )}
            </div>
          )}

          {game.status === 'finished' && (
            <div className="rounded-2xl border border-amber-400/20 bg-amber-500/[0.06] p-6 text-center">
              <Trophy className="mx-auto mb-3 text-amber-300" size={38} />
              <h3 className="text-2xl font-bold text-white">
                {playerName(game.matchWinner)} wins!
              </h3>
              <p className="mt-2 text-sm text-gray-400">
                Final score: {game.scores.A} - {game.scores.B}
              </p>

              {mySlot && game.rematchRequestedBy === null && (
                <button
                  type="button"
                  onClick={requestRematch}
                  disabled={!connected}
                  className="mt-5 rounded-xl bg-violet-600 px-6 py-3 text-sm font-semibold text-white hover:bg-violet-500 disabled:opacity-40"
                >
                  Request rematch
                </button>
              )}

              {mySlot && game.rematchRequestedBy === userId && (
                <p className="mt-5 text-sm text-violet-300">Rematch requested. Waiting for opponent...</p>
              )}

              {mySlot && game.rematchRequestedBy && game.rematchRequestedBy !== userId && (
                <div className="mt-5">
                  <p className="mb-3 text-sm text-violet-300">Your opponent wants a rematch!</p>
                  <div className="flex justify-center gap-3">
                    <button
                      type="button"
                      onClick={() => respondRematch(true)}
                      disabled={!connected}
                      className="rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-500 disabled:opacity-40"
                    >
                      Accept
                    </button>
                    <button
                      type="button"
                      onClick={() => respondRematch(false)}
                      disabled={!connected}
                      className="rounded-xl bg-white/10 px-5 py-2.5 text-sm font-semibold text-white hover:bg-white/15 disabled:opacity-40"
                    >
                      Decline
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </>
      )}

      {error && (
        <p className="mt-4 rounded-xl border border-red-400/20 bg-red-500/10 px-4 py-3 text-sm text-red-300">
          {error}
        </p>
      )}
    </section>
  )
}
