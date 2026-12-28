import { useEffect, useMemo, useState } from 'react'
import {
  ArrowLeft,
  RotateCcw,
  Trophy,
  Users,
  Wifi,
  WifiOff,
} from 'lucide-react'
import type { Socket } from 'socket.io-client'

type Player = 'A' | 'B'
type Cell = Player | null

type GameState = {
  version: 1
  revision: number
  matchId: string
  players: { A: string | null; B: string | null }
  board: Cell[][]
  currentTurn: Player
  status: 'waiting' | 'playing' | 'won' | 'draw'
  winner: Player | null
  winningCells: { row: number; col: number }[]
  lastMove: { row: number; col: number; player: Player } | null
  rematchRequestedBy: Player | null
}

type Props = {
  socket: Socket | null
  roomId: string
  userId: string
  members: { user: { id: string; name: string } }[]
  onBack: () => void
}

const ROWS = 6
const COLS = 7

export default function ConnectFourGame({
  socket,
  roomId,
  userId,
  members,
  onBack,
}: Props) {
  const [game, setGame] = useState<GameState | null>(null)
  const [error, setError] = useState('')
  const [connected, setConnected] = useState(false)

  useEffect(() => {
    if (!socket) return

    const sync = () => {
      setConnected(true)
      socket.emit('connect4:sync', { roomId })
    }

    const handleDisconnect = () => setConnected(false)
    const handleState = (state: GameState) => {
      setGame(state)
      setError('')
    }
    const handleError = (message: string) => setError(message)

    socket.on('connect', sync)
    socket.on('disconnect', handleDisconnect)
    socket.on('connect4:state', handleState)
    socket.on('connect4:error', handleError)

    if (socket.connected) sync()

    return () => {
      socket.off('connect', sync)
      socket.off('disconnect', handleDisconnect)
      socket.off('connect4:state', handleState)
      socket.off('connect4:error', handleError)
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

  const isMyTurn = Boolean(
    game && mySlot && game.currentTurn === mySlot,
  )

  const winningSet = useMemo(
    () => new Set(
      (game?.winningCells ?? []).map(cell => `${cell.row}-${cell.col}`),
    ),
    [game?.winningCells],
  )

  const startMatch = (opponentId: string) => {
    setError('')
    socket?.emit('connect4:start', { roomId, opponentId })
  }

  const makeMove = (column: number) => {
    if (!game || game.status !== 'playing' || !isMyTurn) return

    setError('')
    socket?.emit('connect4:move', { roomId, column })
  }

  const requestRematch = () => {
    setError('')
    socket?.emit('connect4:rematch:request', { roomId })
  }

  const playerName = (slot: Player | null) => {
    if (!slot || !game) return 'Waiting'
    const id = game.players[slot]
    if (!id) return 'Waiting'
    if (id === userId) return 'You'
    return members.find(member => member.user.id === id)?.user.name ?? 'Opponent'
  }

  const statusText = () => {
    if (!game) return 'Connecting to game...'
    if (game.status === 'waiting') return 'Choose a friend to challenge'
    if (game.status === 'draw') return "It's a draw!"
    if (game.status === 'won') {
      return game.winner === mySlot ? 'You won!' : `${playerName(game.winner)} won!`
    }
    return isMyTurn ? 'Your turn — drop a disc' : `${opponentName}'s turn`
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
            <h2 className="text-xl font-bold text-white">Connect Four</h2>
            <p className="text-xs text-gray-500">Four in a row wins</p>
          </div>
        </div>

        <div className={`flex items-center gap-2 rounded-full px-3 py-1.5 text-xs ${
          connected
            ? 'bg-emerald-500/10 text-emerald-400'
            : 'bg-red-500/10 text-red-400'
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
          Connecting to Connect Four...
        </div>
      )}

      {game?.status === 'waiting' && (
        <div className="py-8">
          <div className="mx-auto mb-5 flex h-20 w-20 items-center justify-center rounded-3xl bg-yellow-500/10 text-yellow-400">
            <Users size={38} />
          </div>
          <h3 className="mb-2 text-center text-xl font-bold text-white">
            Challenge a friend
          </h3>
          <p className="mb-7 text-center text-sm text-gray-400">
            Choose someone in this room to start a match.
          </p>

          <div className="mx-auto max-w-md space-y-3">
            {opponents.length === 0 ? (
              <p className="rounded-xl bg-white/[0.04] p-5 text-center text-sm text-gray-400">
                No other members are currently in this room.
              </p>
            ) : (
              opponents.map(member => (
                <button
                  key={member.user.id}
                  onClick={() => startMatch(member.user.id)}
                  disabled={!connected}
                  className="flex w-full items-center justify-between rounded-xl border border-white/10 bg-white/[0.03] p-4 text-left transition hover:border-yellow-500/40 hover:bg-yellow-500/[0.06] disabled:opacity-40"
                >
                  <span className="font-medium text-white">
                    {member.user.name}
                  </span>
                  <span className="text-sm text-yellow-400">Challenge →</span>
                </button>
              ))
            )}
          </div>
        </div>
      )}

      {game && game.status !== 'waiting' && (
        <>
          <div className="mb-5 grid grid-cols-2 gap-3">
            <div className={`rounded-xl border p-3 ${
              game.currentTurn === 'A' && game.status === 'playing'
                ? 'border-red-500/50 bg-red-500/10'
                : 'border-white/[0.07] bg-white/[0.03]'
            }`}>
              <div className="mb-2 flex items-center gap-2">
                <span className="h-3 w-3 rounded-full bg-red-500" />
                <span className="text-xs text-gray-400">RED</span>
              </div>
              <p className="truncate font-semibold text-white">
                {playerName('A')}
              </p>
            </div>

            <div className={`rounded-xl border p-3 ${
              game.currentTurn === 'B' && game.status === 'playing'
                ? 'border-yellow-400/50 bg-yellow-400/10'
                : 'border-white/[0.07] bg-white/[0.03]'
            }`}>
              <div className="mb-2 flex items-center gap-2">
                <span className="h-3 w-3 rounded-full bg-yellow-400" />
                <span className="text-xs text-gray-400">YELLOW</span>
              </div>
              <p className="truncate font-semibold text-white">
                {playerName('B')}
              </p>
            </div>
          </div>

          <div className="mb-4 flex items-center justify-center gap-2 text-center">
            {game.status === 'won' && <Trophy className="text-yellow-400" size={20} />}
            <p className="font-semibold text-white">{statusText()}</p>
          </div>

          <div className="mx-auto w-full max-w-[490px]">
            <div className="grid grid-cols-7 gap-1.5 rounded-2xl border border-blue-300/10 bg-[#1748a0] p-2 shadow-[0_15px_45px_rgba(0,0,0,0.3)] sm:gap-2 sm:p-3">
              {Array.from({ length: COLS }, (_, col) => (
                <button
                  key={`column-${col}`}
                  onClick={() => makeMove(col)}
                  disabled={
                    !connected ||
                    game.status !== 'playing' ||
                    !isMyTurn ||
                    game.board[0][col] !== null
                  }
                  aria-label={`Drop disc in column ${col + 1}`}
                  className="rounded-lg p-0.5 transition hover:bg-white/10 disabled:cursor-not-allowed"
                >
                  <div className="mb-1 flex h-5 items-center justify-center text-xs font-bold text-blue-100/70">
                    {col + 1}
                  </div>
                  {Array.from({ length: ROWS }, (_, row) => {
                    const cell = game.board[row][col]
                    const isWinning = winningSet.has(`${row}-${col}`)

                    return (
                      <div
                        key={`${row}-${col}`}
                        className={`mb-1 aspect-square rounded-full border-2 transition-all sm:mb-1.5 ${
                          cell === 'A'
                            ? 'border-red-300/40 bg-red-500 shadow-inner shadow-red-950/40'
                            : cell === 'B'
                              ? 'border-yellow-200/50 bg-yellow-400 shadow-inner shadow-yellow-950/30'
                              : 'border-blue-950/50 bg-[#101a35]'
                        } ${
                          isWinning
                            ? 'ring-2 ring-white ring-offset-1 ring-offset-blue-700'
                            : ''
                        }`}
                      />
                    )
                  })}
                </button>
              ))}
            </div>
          </div>

          <p className="mt-4 text-center text-xs text-gray-500">
            {game.status === 'playing'
              ? isMyTurn
                ? 'Select any column to drop your disc.'
                : 'Waiting for your opponent to play...'
              : 'Match finished'}
          </p>

          {(game.status === 'won' || game.status === 'draw') && (
            <div className="mt-6 text-center">
              {game.rematchRequestedBy === null ? (
                <button
                  onClick={requestRematch}
                  disabled={!connected || !mySlot}
                  className="inline-flex items-center gap-2 rounded-xl bg-yellow-500 px-6 py-3 font-semibold text-black transition hover:bg-yellow-400 disabled:opacity-40"
                >
                  <RotateCcw size={17} />
                  Request rematch
                </button>
              ) : game.rematchRequestedBy === mySlot ? (
                <p className="text-sm text-yellow-400">
                  Rematch requested. Waiting for {opponentName}...
                </p>
              ) : (
                <button
                  onClick={requestRematch}
                  disabled={!connected}
                  className="inline-flex items-center gap-2 rounded-xl bg-yellow-500 px-6 py-3 font-semibold text-black transition hover:bg-yellow-400 disabled:opacity-40"
                >
                  <RotateCcw size={17} />
                  Accept rematch
                </button>
              )}
            </div>
          )}
        </>
      )}
    </section>
  )
}
