import { useEffect, useState } from 'react'
import {
  ArrowLeft, Gamepad2, Grid3X3, Hand, Crown, Lightbulb, Pencil,
  Trophy, Users, Lock, Sparkles, Medal, Volume2, VolumeX,
} from 'lucide-react'
import type { Socket } from 'socket.io-client'
import { useRef } from 'react'
import { apiFetch } from '../services/api'
import { useGameSounds, type GameSound } from '../hooks/useGameSounds'
import RockPaperScissorsGame from './RockPaperScissorsGame'
import ConnectFourGame from './ConnectFourGame'
import ChessGame from './ChessGame'
import HangmanGame from './HangmanGame'
import ImagePuzzleGame from './ImagePuzzleGame'
import DrawGuessGame from './DrawGuessGame'
import BlockBlastGame from './BlockBlastGame'

type GameState = {
  board: (string | null)[]
  players: { X: string | null; O: string | null }
  currentTurn: 'X' | 'O'
  status: 'waiting' | 'playing' | 'won' | 'draw'
  winner: 'X' | 'O' | null
  revision: number
  matchId: string | null
  rematch: {
    status: 'pending' | 'accepted' | 'declined'
    requestedBy: string
    decidedBy: string | null
  } | null
}

type Props = {
  socket: Socket | null
  roomId: string
  userId: string
  members: { user: { id: string; name: string } }[]
}

type LeaderboardEntry = {
  userId: string
  name: string
  avatar: string | null
  wins: number
  losses: number
  draws: number
  totalMatches: number
  winRate: number
}


function winningCells(game: GameState | null): number[] {
  if (!game || game.status !== 'won' || !game.winner) return []
  const lines = [
    [0, 1, 2], [3, 4, 5], [6, 7, 8],
    [0, 3, 6], [1, 4, 7], [2, 5, 8],
    [0, 4, 8], [2, 4, 6],
  ]
  return lines.find(([a, b, c]) =>
    game.board[a] === game.winner &&
    game.board[b] === game.winner &&
    game.board[c] === game.winner,
  ) ?? []
}

const games = [
  { id: 'tictactoe', name: 'Tic-Tac-Toe', description: 'A quick classic. Challenge a friend.', players: '2 Players', icon: Grid3X3, available: true },
  { id: 'rps', name: 'Rock Paper Scissors', description: 'A quick battle of luck and strategy.', players: '2 Players', icon: Hand, available: true },
  { id: 'connect4', name: 'Connect Four', description: 'Connect four pieces before your opponent.', players: '2 Players', icon: Gamepad2, available: true },
  { id: 'chess', name: 'Chess', description: 'A classic strategy match.', players: '2 Players', icon: Crown, available: true },
  { id: 'hangman', name: 'Hangman', description: 'Guess the secret word before attempts run out.', players: '2 Players', icon: Lightbulb, available: true },
  { id: 'imagePuzzle', name: 'Together Puzzle', description: 'Solve a shared image puzzle together.', players: '2 Players', icon: Grid3X3, available: true },
  { id: 'blockBlast', name: 'Block Blast', description: 'Build together on one shared board. Clear rows and columns.', players: '2 Players', icon: Grid3X3, available: true },
  { id: 'drawGuess', name: 'Draw & Guess', description: 'Draw a secret word while your friends race to guess it.', players: '2–6 Players', icon: Pencil, available: true },
]

export default function TicTacToeGame({ socket, roomId, userId, members }: Props) {
  const [selectedGame, setSelectedGame] = useState<string | null>(null)
  const [game, setGame] = useState<GameState | null>(null)
  const [error, setError] = useState('')
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([])
  const [showLeaderboard, setShowLeaderboard] = useState(false)
  const [leaderboardLoading, setLeaderboardLoading] = useState(false)
  const [leaderboardError, setLeaderboardError] = useState('')
  const [celebratingMatchId, setCelebratingMatchId] = useState<string | null>(null)
  const { muted, play, toggleMuted } = useGameSounds()
  const gameRef = useRef<GameState | null>(null)
  const celebratedMatchesRef = useRef(new Set<string>())
  const playedSoundsRef = useRef(new Set<string>())
  const celebrationTimerRef = useRef<number | undefined>(undefined)

  useEffect(() => {
    if (!socket) return

    const handleState = (state: GameState) => {
      if (
        state &&
        Array.isArray(state.board) &&
        state.board.length === 9 &&
        state.players &&
        Number.isSafeInteger(state.revision)
      ) {
        if (gameRef.current && state.revision < gameRef.current.revision) return
        gameRef.current = state
        setGame(state)
        setError('')

        if (
          (state.status === 'won' || state.status === 'draw') &&
          state.matchId &&
          !celebratedMatchesRef.current.has(state.matchId)
        ) {
          celebratedMatchesRef.current.add(state.matchId)
          setCelebratingMatchId(state.matchId)
          if (celebrationTimerRef.current !== undefined) {
            window.clearTimeout(celebrationTimerRef.current)
          }
          celebrationTimerRef.current = window.setTimeout(() => {
            setCelebratingMatchId((current) => current === state.matchId ? null : current)
          }, 3200)
        }
      }
    }

    const handleError = (message: string) => setError(message)
    const handleSound = (payload: { eventId?: unknown; sound?: unknown }) => {
      const sounds: GameSound[] = ['move', 'win', 'draw', 'rematch', 'notification', 'correct', 'countdown']
      if (
        typeof payload.eventId !== 'string' ||
        typeof payload.sound !== 'string' ||
        !sounds.includes(payload.sound as GameSound) ||
        playedSoundsRef.current.has(payload.eventId)
      ) return
      playedSoundsRef.current.add(payload.eventId)
      play(payload.sound as GameSound)
    }
    const sync = () => socket.emit('game:sync', { roomId })

    socket.on('game:state', handleState)
    socket.on('game:error', handleError)
    socket.on('game:sound', handleSound)
    socket.on('connect', sync)
    if (socket.connected) sync()

    return () => {
      socket.off('connect', sync)
      socket.off('game:state', handleState)
      socket.off('game:error', handleError)
      socket.off('game:sound', handleSound)
    }
  }, [socket, roomId, play])

  useEffect(() => () => {
    if (celebrationTimerRef.current !== undefined) {
      window.clearTimeout(celebrationTimerRef.current)
    }
  }, [])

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

  function requestRematch() {
    if (!socket?.connected) {
      setError('Room connection is not ready.')
      return
    }
    socket.emit('game:rematch:request', { roomId })
    setError('')
  }

  function respondToRematch(accept: boolean) {
    if (!socket?.connected || !game?.matchId) return
    socket.emit('game:rematch:respond', {
      roomId,
      matchId: game.matchId,
      accept,
    })
    setError('')
  }


  async function toggleLeaderboard() {
    if (showLeaderboard) {
      setShowLeaderboard(false)
      return
    }
    setShowLeaderboard(true)
    setLeaderboardLoading(true)
    setLeaderboardError('')
    try {
      const response = await apiFetch(`/api/rooms/${roomId}/games/tictactoe/leaderboard`)
      const data = await response.json() as {
        success: boolean
        message?: string
        leaderboard?: LeaderboardEntry[]
      }
      if (!response.ok || !data.success) throw new Error(data.message || 'Unable to load leaderboard.')
      setLeaderboard(data.leaderboard ?? [])
    } catch (loadError) {
      setLeaderboardError(loadError instanceof Error ? loadError.message : 'Unable to load leaderboard.')
    } finally {
      setLeaderboardLoading(false)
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

  const isFinished = game?.status === 'won' || game?.status === 'draw'
  const rematchPending = game?.rematch?.status === 'pending'
  const canRequestRematch = Boolean(
    isFinished && myMark && game?.rematch?.status !== 'pending',
  )
  const rematchMessage = game?.rematch?.status === 'pending'
    ? game.rematch.requestedBy === userId
      ? 'Rematch requested. Waiting for your opponent.'
      : 'Your opponent requested a rematch.'
    : game?.rematch?.status === 'accepted'
      ? 'Rematch accepted. The new match is underway.'
      : game?.rematch?.status === 'declined'
        ? 'Rematch declined. Either player can request again.'
        : ''

  const rematchControls = (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-center gap-2">
        <button
          type="button"
          onClick={requestRematch}
          disabled={!canRequestRematch || !socket?.connected}
          className="rounded-xl border border-violet-300/25 bg-violet-500/10 px-4 py-2.5 text-xs font-semibold text-violet-200 hover:bg-violet-500/20 disabled:cursor-not-allowed disabled:opacity-50"
        >
          Rematch
        </button>
        {rematchPending && game?.rematch?.requestedBy !== userId && myMark && (
          <>
            <button type="button" onClick={() => respondToRematch(true)} disabled={!socket?.connected} className="rounded-xl bg-emerald-500/20 px-3 py-2.5 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/30 disabled:opacity-50">
              Accept
            </button>
            <button type="button" onClick={() => respondToRematch(false)} disabled={!socket?.connected} className="rounded-xl bg-white/[0.06] px-3 py-2.5 text-xs font-semibold text-gray-300 hover:bg-white/10 disabled:opacity-50">
              Decline
            </button>
          </>
        )}
      </div>
      {rematchMessage && <p className="text-center text-[11px] text-violet-200">{rematchMessage}</p>}
    </div>
  )

  const confetti = celebratingMatchId && game?.matchId === celebratingMatchId
    ? <div className="ttt-confetti" aria-hidden="true">
        {Array.from({ length: 48 }, (_, index) => (
          <span
            key={`${celebratingMatchId}-${index}`}
            style={{
              left: `${(index * 37) % 100}%`,
              animationDelay: `${(index % 8) * 0.075}s`,
              backgroundColor: ['#a78bfa', '#f472b6', '#34d399', '#fbbf24', '#60a5fa'][index % 5],
            }}
          />
        ))}
      </div>
    : null

  if (!selectedGame) {
    return (
      <section className="relative rounded-2xl border border-white/[0.07] bg-[#12121d] p-4 sm:p-6">
        {confetti}
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-violet-300">
              <span className="rounded-lg bg-violet-500/15 p-2"><Gamepad2 size={19} /></span>
              <span className="text-[10px] font-bold uppercase tracking-[0.2em]">Games Library</span>
            </div>
            <h3 className="mt-3 text-xl font-bold text-white">Choose a game</h3>
            <p className="mt-1 text-xs text-gray-400">Pick something and play with your room.</p>
          </div>
          <div className="flex flex-wrap items-center justify-end gap-3">
            <div className="flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.03] px-3 py-2 text-[10px] text-gray-300">
              <Users size={13} /> {members.length} members
            </div>
            <button type="button" onClick={toggleMuted} aria-label={muted ? 'Unmute game sounds' : 'Mute game sounds'} className="rounded-lg border border-white/10 p-2 text-gray-300 hover:bg-white/[0.06]">
              {muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
            </button>
          </div>
        </div>

        <div className="mb-5">{rematchControls}</div>
        {error && <p role="status" className="mb-4 text-center text-xs text-red-300">{error}</p>}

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
                  {item.available && <span className="text-xs font-semibold text-violet-300">Select game â†’</span>}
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

  if (selectedGame === 'blockBlast') {
    return (
      <BlockBlastGame
        socket={socket}
        roomId={roomId}
        userId={userId}
        members={members}
        muted={muted}
        play={play}
        toggleMuted={toggleMuted}
        onBack={() => setSelectedGame(null)}
      />
    )
  }
  if (selectedGame === 'drawGuess') {
    return (
      <DrawGuessGame
        socket={socket}
        roomId={roomId}
        userId={userId}
        members={members}
        muted={muted}
        play={play}
        toggleMuted={toggleMuted}
        onBack={() => setSelectedGame(null)}
      />
    )
  }
  if (selectedGame === 'imagePuzzle') {
    return (
      <ImagePuzzleGame
        socket={socket}
        roomId={roomId}
        userId={userId}
        members={members}
        muted={muted}
        play={play}
        toggleMuted={toggleMuted}
        onBack={() => setSelectedGame(null)}
      />
    )
  }
  if (selectedGame === 'connect4') {
    return (
      <ConnectFourGame
        socket={socket}
        roomId={roomId}
        userId={userId}
        members={members}
        onBack={() => setSelectedGame(null)}
      />
    )
  }
  if (selectedGame === 'chess') {
    return (
      <ChessGame
        socket={socket}
        roomId={roomId}
        userId={userId}
        members={members}
        onBack={() => setSelectedGame(null)}
      />
    )
  }
  if (selectedGame === 'hangman') {
    return (
      <HangmanGame
        socket={socket}
        roomId={roomId}
        userId={userId}
        members={members}
        onBack={() => setSelectedGame(null)}
      />
    )
  }
  if (selectedGame === 'rps') {
    return (
      <RockPaperScissorsGame
        socket={socket}
        roomId={roomId}
        userId={userId}
        members={members}
        onBack={() => setSelectedGame(null)}
      />
    )
  }

  return (
    <section className="relative rounded-2xl border border-white/[0.07] bg-[#12121d] p-4 sm:p-6">
      {confetti}
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <button type="button" onClick={() => setSelectedGame(null)} className="inline-flex items-center gap-2 rounded-lg px-2 py-2 text-xs font-semibold text-gray-400 hover:bg-white/[0.05] hover:text-white">
          <ArrowLeft size={15} /> All games
        </button>
        <button type="button" onClick={toggleMuted} aria-label={muted ? 'Unmute game sounds' : 'Mute game sounds'} className="rounded-lg border border-white/10 p-2 text-gray-300 hover:bg-white/[0.06]">
          {muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
        </button>
      </div>

      <div className="mb-6">
        <div className="flex items-center gap-2 text-violet-300">
          <span className="rounded-lg bg-violet-500/15 p-2"><Trophy size={18} /></span>
          <span className="text-[10px] font-bold uppercase tracking-[0.2em]">Selected Game</span>
        </div>
        <h3 className="mt-3 text-xl font-bold text-white">Tic-Tac-Toe</h3>
        <p className="mt-1 text-xs text-gray-400">Get a friend ready, then start your match.</p>
      </div>

      <div className="mx-auto max-w-md">

        <div className="mb-4 rounded-xl border border-violet-400/20 bg-violet-500/[0.07] px-4 py-3 text-center">
          <p className="text-sm font-semibold text-violet-200">{statusText}</p>
          {game?.status === 'won' && <p className="mt-1 text-xs font-semibold text-emerald-300">ðŸ† {playerName(game.players[game.winner!])} wins the match!</p>}
          {game?.status === 'draw' && <p className="mt-1 text-xs font-semibold text-amber-200">A hard fought draw. Great game!</p>}
          {game?.status === 'waiting' && <p className="mt-1 text-[10px] text-gray-400">The starting player alternates between matches.</p>}
          {!myMark && game?.status === 'playing' && <p className="mt-1 text-[10px] text-gray-500">You are spectating this match.</p>}
        </div>

        {game?.status === 'playing' || game?.status === 'won' || game?.status === 'draw' ? (
          <div className="ttt-board relative isolate overflow-hidden rounded-[1.75rem] border border-violet-400/25 bg-gradient-to-br from-violet-500/[0.12] via-[#141326] to-pink-500/[0.08] p-3 shadow-[0_20px_60px_rgba(124,58,237,0.18)]">
            <div className="ttt-board-grid grid grid-cols-3 gap-2.5">
            {game.board.map((cell, index) => (
              <button
                key={index}
                type="button"
                disabled={!myMark || game.status !== 'playing' || game.currentTurn !== myMark || cell !== null || !socket?.connected}
                onClick={() => makeMove(index)}
                className={`ttt-cell flex aspect-square items-center justify-center rounded-2xl border text-4xl font-black transition-all ${
                  cell === 'X' ? 'border-violet-400/30 bg-violet-500/15 text-violet-300'
                    : cell === 'O' ? 'border-pink-400/30 bg-pink-500/15 text-pink-300'
                    : 'border-white/[0.08] bg-[#0d0d17] text-white hover:border-violet-400/40'
                } ${winningCells(game).includes(index) ? 'winning-cell border-emerald-300 bg-emerald-400/20 shadow-lg shadow-emerald-400/20' : ''} disabled:cursor-not-allowed`}
              >
                {cell}
              </button>
            ))}
            </div>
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

        <div className="mt-4">{rematchControls}</div>

        <div className="mt-4">
          <button type="button" onClick={() => void toggleLeaderboard()} className="flex w-full items-center justify-center gap-2 rounded-xl border border-amber-300/15 bg-amber-400/[0.06] px-4 py-3 text-xs font-semibold text-amber-100 hover:bg-amber-400/10">
            <Medal size={15} /> {showLeaderboard ? 'Hide leaderboard' : 'Room leaderboard'}
          </button>
          {showLeaderboard && (
            <div className="mt-3 rounded-xl border border-white/[0.07] bg-[#0d0d17] p-3">
              {leaderboardLoading ? <p className="py-3 text-center text-xs text-gray-400">Loading leaderboardâ€¦</p>
                : leaderboardError ? <p className="py-3 text-center text-xs text-red-300">{leaderboardError}</p>
                  : leaderboard.length === 0 ? <p className="py-3 text-center text-xs text-gray-400">Completed matches will appear here.</p>
                    : <ol className="space-y-2">
                        {leaderboard.map((entry, index) => (
                          <li key={entry.userId} className="flex items-center gap-3 rounded-lg bg-white/[0.025] px-3 py-2 text-xs">
                            <span className="w-5 text-center font-bold text-violet-300">{index + 1}</span>
                            <span className="min-w-0 flex-1 truncate font-semibold text-gray-200">{entry.name}{entry.userId === userId ? ' (You)' : ''}</span>
                            <span className="text-emerald-300">{entry.wins} W</span>
                            <span className="text-gray-400">{entry.losses} L</span>
                            <span className="text-gray-400">{entry.draws} D</span>
                            <span className="text-gray-500">{entry.totalMatches} played</span>
                            <span className="text-amber-200">{Math.round(entry.winRate * 100)}%</span>
                          </li>
                        ))}
                      </ol>}
            </div>
          )}
        </div>

        <p className="mt-3 text-center text-[10px] text-gray-600">Moves are synchronized with everyone in this room.</p>
      </div>
    </section>
  )
}

