import { useEffect, useState } from 'react'
import {
  ArrowLeft, Gamepad2, Grid3X3, Hand, Crown, RotateCcw,
  Trophy, Users, Lock, Sparkles,
} from 'lucide-react'
import type { Socket } from 'socket.io-client'

type GameState = {
  board: (string | null)[]
  players: { X: string | null; O: string | null }
  currentTurn: 'X' | 'O'
  status: 'waiting' | 'playing' | 'won' | 'draw'
  winner: 'X' | 'O' | null
}

type Props = {
  socket: Socket | null
  roomId: string
  userId: string
  members: { user: { id: string; name: string } }[]
}

const games = [
  { id: 'tictactoe', name: 'Tic-Tac-Toe', description: 'A quick classic. Challenge a friend.', players: '2 Players', icon: Grid3X3, available: true },
  { id: 'rps', name: 'Rock Paper Scissors', description: 'A quick battle of luck and strategy.', players: '2 Players', icon: Hand, available: false },
  { id: 'connect4', name: 'Connect Four', description: 'Connect four pieces before your opponent.', players: '2 Players', icon: Gamepad2, available: false },
  { id: 'chess', name: 'Chess', description: 'A classic strategy match.', players: '2 Players', icon: Crown, available: false },
]

export default function TicTacToeGame({ socket, roomId, userId, members }: Props) {
  const [selectedGame, setSelectedGame] = useState<string | null>(null)
  const [game, setGame] = useState<GameState | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!socket) return

    const handleState = (state: GameState) => {
      if (state && Array.isArray(state.board) && state.board.length === 9 && state.players) {
        setGame(state)
        setError('')
      }
    }

    const handleError = (message: string) => setError(message)
    const sync = () => socket.emit('game:sync', { roomId })

    socket.on('game:state', handleState)
    socket.on('game:error', handleError)
    socket.on('connect', sync)
    if (socket.connected) sync()

    return () => {
      socket.off('connect', sync)
      socket.off('game:state', handleState)
      socket.off('game:error', handleError)
    }
  }, [socket, roomId])

  const myMark = game?.players.X === userId ? 'X' : game?.players.O === userId ? 'O' : null
  const playerName = (id: string | null) =>
    members.find((member) => member.user.id === id)?.user.name ?? 'Waiting for player'

  function startGame() {
    if (!socket?.connected) {
      setError('Room connection is not ready.')
      return
    }
    socket.emit('game:start', { roomId })
    setError('')
  }

  function makeMove(index: number) {
    if (socket?.connected && game && myMark) {
      socket.emit('game:move', { roomId, index })
    }
  }

  const statusText = !game
    ? 'Loading game lobby...'
    : game.status === 'waiting'
      ? 'Ready when you are'
      : game.status === 'won'
        ? `${playerName(game.players[game.winner!])} wins!`
        : game.status === 'draw'
          ? "It's a draw!"
          : game.players[game.currentTurn] === userId
            ? 'Your turn'
            : `${playerName(game.players[game.currentTurn])}'s turn`

  if (!selectedGame) {
    return (
      <section className="rounded-2xl border border-white/[0.07] bg-[#12121d] p-4 sm:p-6">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-violet-300">
              <span className="rounded-lg bg-violet-500/15 p-2"><Gamepad2 size={19} /></span>
              <span className="text-[10px] font-bold uppercase tracking-[0.2em]">Games Library</span>
            </div>
            <h3 className="mt-3 text-xl font-bold text-white">Choose a game</h3>
            <p className="mt-1 text-xs text-gray-400">Pick something and play with your room.</p>
          </div>
          <div className="flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.03] px-3 py-2 text-[10px] text-gray-300">
            <Users size={13} /> {members.length} members
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          {games.map((item) => {
            const Icon = item.icon
            return (
              <button
                key={item.id}
                type="button"
                disabled={!item.available}
                onClick={() => setSelectedGame(item.id)}
                className={`rounded-2xl border border-white/[0.08] bg-gradient-to-br from-violet-500/20 to-indigo-500/5 p-5 text-left transition ${
                  item.available ? 'hover:border-violet-400/40' : 'cursor-not-allowed opacity-60'
                }`}
              >
                <div className="flex items-start justify-between">
                  <span className="flex h-11 w-11 items-center justify-center rounded-xl border border-white/10 bg-[#0d0d17]/70 text-violet-200">
                    <Icon size={22} />
                  </span>
                  {item.available
                    ? <span className="rounded-full bg-emerald-400/10 px-2.5 py-1 text-[9px] font-bold text-emerald-300">PLAY NOW</span>
                    : <span className="flex items-center gap-1 rounded-full bg-white/[0.06] px-2.5 py-1 text-[9px] text-gray-400"><Lock size={10} /> COMING SOON</span>}
                </div>
                <h4 className="mt-5 text-base font-bold text-white">{item.name}</h4>
                <p className="mt-1 min-h-9 text-xs leading-relaxed text-gray-400">{item.description}</p>
                <div className="mt-4 flex justify-between">
                  <span className="text-[10px] text-gray-500">{item.players}</span>
                  {item.available && <span className="text-xs font-semibold text-violet-300">Select game →</span>}
                </div>
              </button>
            )
          })}
        </div>

        <div className="mt-5 flex items-center gap-2 rounded-xl border border-violet-400/15 bg-violet-500/[0.06] px-4 py-3 text-[11px] text-violet-200">
          <Sparkles size={14} /> More multiplayer games will be added.
        </div>
      </section>
    )
  }

  return (
    <section className="rounded-2xl border border-white/[0.07] bg-[#12121d] p-4 sm:p-6">
      <button type="button" onClick={() => setSelectedGame(null)} className="mb-5 inline-flex items-center gap-2 rounded-lg px-2 py-2 text-xs font-semibold text-gray-400 hover:bg-white/[0.05] hover:text-white">
        <ArrowLeft size={15} /> All games
      </button>

      <div className="mb-6">
        <div className="flex items-center gap-2 text-violet-300">
          <span className="rounded-lg bg-violet-500/15 p-2"><Trophy size={18} /></span>
          <span className="text-[10px] font-bold uppercase tracking-[0.2em]">Selected Game</span>
        </div>
        <h3 className="mt-3 text-xl font-bold text-white">Tic-Tac-Toe</h3>
        <p className="mt-1 text-xs text-gray-400">Get a friend ready, then start your match.</p>
      </div>

      <div className="mx-auto max-w-md">
        <div className="mb-4 grid grid-cols-2 gap-3">
          {(['X', 'O'] as const).map((mark) => {
            const playerId = game?.players[mark] ?? null
            const isTurn = game?.currentTurn === mark && game.status === 'playing'
            return (
              <div key={mark} className={`rounded-xl border p-3 ${isTurn ? 'border-violet-400/50 bg-violet-500/10' : 'border-white/[0.07] bg-white/[0.025]'}`}>
                <p className="text-[10px] font-bold uppercase text-gray-500">Player {mark}</p>
                <p className="mt-1 truncate text-sm font-semibold text-white">
                  {playerId ? playerName(playerId) : 'Not assigned'}
                  {playerId === userId ? ' (You)' : ''}
                </p>
              </div>
            )
          })}
        </div>

        <div className="mb-4 rounded-xl border border-violet-400/20 bg-violet-500/[0.07] px-4 py-3 text-center">
          <p className="text-sm font-semibold text-violet-200">{statusText}</p>
          {game?.status === 'waiting' && <p className="mt-1 text-[10px] text-gray-400">The starting player alternates between matches.</p>}
          {!myMark && game?.status === 'playing' && <p className="mt-1 text-[10px] text-gray-500">You are spectating this match.</p>}
        </div>

        {game?.status === 'playing' || game?.status === 'won' || game?.status === 'draw' ? (
          <div className="grid grid-cols-3 gap-2.5">
            {game.board.map((cell, index) => (
              <button
                key={index}
                type="button"
                disabled={!myMark || game.status !== 'playing' || game.currentTurn !== myMark || cell !== null || !socket?.connected}
                onClick={() => makeMove(index)}
                className={`flex aspect-square items-center justify-center rounded-2xl border text-4xl font-black ${
                  cell === 'X' ? 'border-violet-400/30 bg-violet-500/15 text-violet-300'
                    : cell === 'O' ? 'border-pink-400/30 bg-pink-500/15 text-pink-300'
                    : 'border-white/[0.08] bg-[#0d0d17] text-white hover:border-violet-400/40'
                } disabled:cursor-not-allowed`}
              >
                {cell}
              </button>
            ))}
          </div>
        ) : (
          <div className="flex min-h-64 flex-col items-center justify-center rounded-2xl border border-dashed border-white/10 bg-[#0d0d17] px-5 text-center">
            <Grid3X3 size={38} className="text-violet-300" />
            <h4 className="mt-4 text-base font-bold text-white">Ready to play?</h4>
            <p className="mt-2 max-w-xs text-xs leading-relaxed text-gray-400">
              {members.length < 2 ? 'Invite at least one more person to this room before starting.' : 'Start the match when everyone is ready. The starting player will be selected fairly.'}
            </p>
            <button type="button" onClick={startGame} disabled={!socket?.connected || members.length < 2} className="mt-5 rounded-xl bg-violet-500 px-6 py-3 text-xs font-bold text-white hover:bg-violet-400 disabled:opacity-40">
              Start Game
            </button>
          </div>
        )}

        {error && <p className="mt-3 text-center text-xs text-red-300">{error}</p>}

        {(game?.status === 'won' || game?.status === 'draw') && (
          <button type="button" onClick={startGame} disabled={!socket?.connected || members.length < 2} className="mt-5 flex w-full items-center justify-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-4 py-3 text-xs font-semibold text-gray-200 hover:bg-white/[0.08] disabled:opacity-40">
            <RotateCcw size={14} /> Play again
          </button>
        )}

        <p className="mt-3 text-center text-[10px] text-gray-600">Moves are synchronized with everyone in this room.</p>
      </div>
    </section>
  )
}
