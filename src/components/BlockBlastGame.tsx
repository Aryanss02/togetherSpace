import { useCallback, useEffect, useRef, useState } from 'react'
import {
  ArrowLeft, Play, Volume2, VolumeX, RotateCcw,
  Trophy, Users, Grid3X3,
} from 'lucide-react'
import type { Socket } from 'socket.io-client'
import type { GameSound } from '../hooks/useGameSounds'

type Player = 'A' | 'B'
type Piece = number[][]

type BlockBlastState = {
  version: 1
  revision: number
  matchId: string
  board: (Player | null)[]
  players: { A: string | null; B: string | null }
  currentTurn: Player
  pieces: [Piece, Piece]
  usedPieces: [boolean, boolean]
  score: number
  status: 'waiting' | 'playing' | 'won' | 'lost'
  winner: Player | null
}

type Props = {
  socket: Socket | null
  roomId: string
  userId: string
  members: { user: { id: string; name: string } }[]
  onBack: () => void
  muted: boolean
  play: (sound: GameSound) => void
  toggleMuted: () => void
}

const BOARD_SIZE = 8

const COLORS: Record<Player, string> = {
  A: 'bg-violet-500 border-violet-300',
  B: 'bg-cyan-500 border-cyan-300',
}

function validState(value: unknown): value is BlockBlastState {
  if (!value || typeof value !== 'object') return false
  const state = value as BlockBlastState

  return (
    state.version === 1 &&
    Number.isSafeInteger(state.revision) &&
    Array.isArray(state.board) &&
    state.board.length === 64 &&
    state.board.every(cell => cell === null || cell === 'A' || cell === 'B') &&
    !!state.players &&
    Array.isArray(state.pieces) &&
    state.pieces.length === 2 &&
    Array.isArray(state.usedPieces) &&
    state.usedPieces.length === 2 &&
    ['waiting', 'playing', 'won', 'lost'].includes(state.status) &&
    (state.currentTurn === 'A' || state.currentTurn === 'B')
  )
}

export default function BlockBlastGame({
  socket, roomId, userId, members, onBack, muted, play, toggleMuted,
}: Props) {
  const [game, setGame] = useState<BlockBlastState | null>(null)
  const [selectedPiece, setSelectedPiece] = useState(0)
  const [error, setError] = useState('')
  const playedSoundsRef = useRef(new Set<string>())

  const memberName = useCallback((id: string | null) => {
    if (!id) return 'Waiting for player'
    return members.find(member => member.user.id === id)?.user.name ?? 'Player'
  }, [members])

  const myPlayer: Player | null = game?.players.A === userId
    ? 'A'
    : game?.players.B === userId
      ? 'B'
      : null

  const isMyTurn = !!game && !!myPlayer &&
    game.currentTurn === myPlayer && game.status === 'playing'

  useEffect(() => {
    if (!socket) return

    const handleState = (value: unknown) => {
      if (!validState(value)) return

      setGame(current => {
        if (
          current &&
          current.matchId === value.matchId &&
          value.revision < current.revision
        ) return current

        return value
      })
      setError('')
    }

    const handleError = (message: string) => {
      setError(message || 'Something went wrong.')
    }

    const sync = () => socket.emit('blockblast:sync', { roomId })

    socket.on('blockblast:state', handleState)
    socket.on('blockblast:error', handleError)
    socket.on('connect', sync)

    if (socket.connected) sync()

    return () => {
      socket.off('blockblast:state', handleState)
      socket.off('blockblast:error', handleError)
      socket.off('connect', sync)
    }
  }, [socket, roomId])

  useEffect(() => {
    if (!socket) return

    const handleSound = (payload: {
      eventId?: string
      sound?: string
    }) => {
      if (
        !payload?.eventId ||
        typeof payload.sound !== 'string' ||
        playedSoundsRef.current.has(payload.eventId)
      ) return

      playedSoundsRef.current.add(payload.eventId)

      if (playedSoundsRef.current.size > 300) {
        const oldest = playedSoundsRef.current.values().next().value
        if (oldest) playedSoundsRef.current.delete(oldest)
      }

      if (muted) return

      if (payload.sound === 'blockPlace') {
        play('snap')
      } else if (payload.sound === 'lineClear') {
        play('correct')
      } else if (payload.sound === 'boardClear') {
        if ('speechSynthesis' in window) {
          window.speechSynthesis.cancel()
          const utterance = new SpeechSynthesisUtterance('Damn... Crazy')
          utterance.lang = 'en-US'
          utterance.rate = 0.95

          const voices = window.speechSynthesis.getVoices()
          const femaleVoice = voices.find(voice =>
            /female|samantha|zira|victoria|karen|google us english/i.test(
              voice.name,
            ),
          )

          if (femaleVoice) utterance.voice = femaleVoice
          window.speechSynthesis.speak(utterance)
        }
      }
    }

    socket.on('blockblast:sound', handleSound)

    return () => {
      socket.off('blockblast:sound', handleSound)
    }
  }, [socket, muted, play])

  useEffect(() => {
    setSelectedPiece(0)
  }, [game?.matchId, game?.currentTurn, game?.revision])

  const startGame = () => {
    if (!socket) return
    if (members.length !== 2) {
      setError('Block Blast requires exactly two room members.')
      return
    }
    setError('')
    socket.emit('blockblast:start', { roomId })
  }

  const placePiece = (row: number, col: number) => {
    if (!socket || !game || !isMyTurn) return
    if (game.usedPieces[selectedPiece]) return

    socket.emit('blockblast:place', {
      roomId,
      pieceIndex: selectedPiece,
      row,
      col,
    })
  }

  return (
    <section className="w-full space-y-5 text-white">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          onClick={onBack}
          className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-4 py-2 text-sm hover:bg-white/10"
        >
          <ArrowLeft size={16} /> Games
        </button>

        <div className="flex items-center gap-2">
          <span className="rounded-full bg-violet-500/15 px-3 py-1 text-sm font-semibold text-violet-300">
            Block Blast
          </span>
          <button
            onClick={toggleMuted}
            title={muted ? 'Unmute sounds' : 'Mute sounds'}
            className="rounded-xl border border-white/10 p-2 hover:bg-white/10"
          >
            {muted ? <VolumeX size={18} /> : <Volume2 size={18} />}
          </button>
        </div>
      </div>

      <div className="rounded-2xl border border-white/10 bg-[#12121d] p-4 sm:p-6">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-2xl font-bold">Block Blast</h2>
            <p className="mt-1 text-sm text-gray-400">
              One shared board. Two pieces each turn. Clear rows and columns!
            </p>
          </div>

          <div className="rounded-xl bg-violet-500/10 px-4 py-2 text-center">
            <p className="text-xs text-gray-400">Team score</p>
            <p className="text-2xl font-bold text-violet-300">
              {game?.score ?? 0}
            </p>
          </div>
        </div>

        <div className="mb-5 grid grid-cols-2 gap-3">
          {(['A', 'B'] as Player[]).map(player => {
            const active = game?.currentTurn === player &&
              game.status === 'playing'

            return (
              <div
                key={player}
                className={`rounded-xl border p-3 ${
                  active
                    ? 'border-violet-400 bg-violet-500/10'
                    : 'border-white/10 bg-white/[0.03]'
                }`}
              >
                <div className="flex items-center gap-2">
                  <span className={`h-3 w-3 rounded-sm ${
                    player === 'A' ? 'bg-violet-400' : 'bg-cyan-400'
                  }`} />
                  <span className="text-sm font-semibold">
                    {memberName(game?.players[player] ?? null)}
                  </span>
                </div>
                <p className="mt-1 text-xs text-gray-400">
                  {active ? 'Playing now' : `Player ${player}`}
                </p>
              </div>
            )
          })}
        </div>

        {!game || game.status === 'waiting' || game.status === 'lost' || game.status === 'won' ? (
          <div className="rounded-2xl border border-white/10 bg-white/[0.03] px-5 py-10 text-center">
            <Grid3X3 className="mx-auto mb-3 text-violet-400" size={42} />

            <h3 className="text-xl font-bold">
              {game?.status === 'lost' || game?.status === 'won'
                ? 'Game over!'
                : 'Ready to play?'}
            </h3>

            <p className="mx-auto mt-2 max-w-md text-sm text-gray-400">
              {members.length !== 2
                ? 'Two players must be in this room to start.'
                : 'Both players share one board and take turns placing two pieces.'}
            </p>

            <button
              onClick={startGame}
              disabled={!socket || members.length !== 2}
              className="mt-6 inline-flex items-center gap-2 rounded-xl bg-violet-600 px-6 py-3 font-semibold hover:bg-violet-500 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {game?.status === 'lost' || game?.status === 'won'
                ? <RotateCcw size={17} />
                : <Play size={17} />}
              {game?.status === 'lost' || game?.status === 'won'
                ? 'Play again'
                : 'Start Block Blast'}
            </button>
          </div>
        ) : (
          <>
            <div className="mx-auto w-full max-w-[520px]">
              <div className="grid grid-cols-8 gap-1 rounded-xl border border-white/10 bg-[#090912] p-2">
                {game.board.map((cell, index) => (
                  <button
                    key={index}
                    type="button"
                    disabled={!isMyTurn || game.usedPieces[selectedPiece]}
                    onClick={() => placePiece(
                      Math.floor(index / BOARD_SIZE),
                      index % BOARD_SIZE,
                    )}
                    className={`aspect-square min-w-0 rounded-[4px] border transition ${
                      cell
                        ? COLORS[cell]
                        : 'border-white/[0.07] bg-white/[0.045] hover:border-violet-400/60 hover:bg-violet-400/10'
                    } ${isMyTurn ? 'cursor-pointer' : 'cursor-not-allowed'}`}
                    aria-label={`Row ${Math.floor(index / BOARD_SIZE) + 1}, column ${index % BOARD_SIZE + 1}`}
                  />
                ))}
              </div>
            </div>

            <div className="mt-5 text-center">
              <p className={`text-sm font-semibold ${
                isMyTurn ? 'text-emerald-300' : 'text-gray-400'
              }`}>
                {isMyTurn ? 'Your turn — select a piece and place it' : 'Waiting for the other player...'}
              </p>
              <p className="mt-1 text-xs text-gray-500">
                Both pieces must be used before the next turn.
              </p>
            </div>

            <div className="mt-5">
              <p className="mb-3 text-sm font-semibold text-gray-300">
                Your pieces
              </p>

              <div className="flex flex-wrap justify-center gap-4">
                {game.pieces.map((piece, pieceIndex) => {
                  const used = game.usedPieces[pieceIndex]
                  const selected = selectedPiece === pieceIndex

                  const rows = Math.max(...piece.map(cell => cell[0])) + 1
                  const cols = Math.max(...piece.map(cell => cell[1])) + 1

                  return (
                    <button
                      key={`${game.matchId}-${game.revision}-${pieceIndex}`}
                      type="button"
                      disabled={!isMyTurn || used}
                      onClick={() => setSelectedPiece(pieceIndex)}
                      className={`rounded-xl border p-3 transition ${
                        used
                          ? 'cursor-not-allowed border-white/5 opacity-25'
                          : selected
                            ? 'border-violet-400 bg-violet-500/15'
                            : 'border-white/10 bg-white/[0.03] hover:border-white/30'
                      }`}
                    >
                      <div
                        className="grid gap-1"
                        style={{
                          gridTemplateColumns: `repeat(${cols}, 20px)`,
                          gridTemplateRows: `repeat(${rows}, 20px)`,
                        }}
                      >
                        {Array.from({ length: rows * cols }, (_, index) => {
                          const row = Math.floor(index / cols)
                          const col = index % cols
                          const filled = piece.some(
                            cell => cell[0] === row && cell[1] === col,
                          )

                          return (
                            <span
                              key={index}
                              className={`h-5 w-5 rounded-[4px] ${
                                filled ? 'bg-violet-400' : 'bg-transparent'
                              }`}
                            />
                          )
                        })}
                      </div>
                      <p className="mt-2 text-xs text-gray-400">
                        Piece {pieceIndex + 1} {used ? '✓' : ''}
                      </p>
                    </button>
                  )
                })}
              </div>
            </div>
          </>
        )}

        {error && (
          <p className="mt-4 rounded-lg border border-red-500/20 bg-red-500/10 px-3 py-2 text-sm text-red-300">
            {error}
          </p>
        )}

        <div className="mt-5 flex flex-wrap items-center justify-center gap-4 text-xs text-gray-400">
          <span className="flex items-center gap-2">
            <span className="h-3 w-3 rounded-sm bg-violet-500" /> Player A
          </span>
          <span className="flex items-center gap-2">
            <span className="h-3 w-3 rounded-sm bg-cyan-500" /> Player B
          </span>
          <span className="flex items-center gap-2">
            <Users size={14} /> Shared board
          </span>
          <span className="flex items-center gap-2">
            <Trophy size={14} /> Team score
          </span>
        </div>
      </div>
    </section>
  )
}
