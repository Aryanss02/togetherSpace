import { useCallback, useEffect, useRef, useState } from 'react'
import {
  ArrowLeft, Play, Volume2, VolumeX, RotateCcw,
  Trophy, Users, Grid3X3, Sparkles,
} from 'lucide-react'
import type { PointerEvent as ReactPointerEvent } from 'react'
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

type DragState = {
  pieceIndex: number
  x: number
  y: number
  row: number
  col: number
  valid: boolean
}

const BOARD_SIZE = 8
const PLAYER_COLORS: Record<Player, string> = {
  A: 'from-violet-400 via-fuchsia-500 to-pink-500',
  B: 'from-cyan-300 via-sky-500 to-blue-600',
}
const BLOCK_SHADOW: Record<Player, string> = {
  A: 'shadow-[inset_0_2px_1px_rgba(255,255,255,.55),inset_0_-3px_4px_rgba(76,29,149,.35),0_2px_5px_rgba(168,85,247,.28)]',
  B: 'shadow-[inset_0_2px_1px_rgba(255,255,255,.6),inset_0_-3px_4px_rgba(8,47,73,.35),0_2px_5px_rgba(6,182,212,.25)]',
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
    state.pieces.every(piece =>
      Array.isArray(piece) && piece.length > 0 &&
      piece.every(cell => Array.isArray(cell) && cell.length === 2 &&
        Number.isInteger(cell[0]) && Number.isInteger(cell[1]) &&
        cell[0] >= 0 && cell[0] < BOARD_SIZE &&
        cell[1] >= 0 && cell[1] < BOARD_SIZE),
    ) &&
    Array.isArray(state.usedPieces) &&
    state.usedPieces.length === 2 &&
    ['waiting', 'playing', 'won', 'lost'].includes(state.status) &&
    (state.currentTurn === 'A' || state.currentTurn === 'B')
  )
}

function pieceBounds(piece: Piece) {
  return {
    rows: Math.max(...piece.map(([row]) => row)) + 1,
    cols: Math.max(...piece.map(([, col]) => col)) + 1,
  }
}

function pieceFits(
  board: (Player | null)[],
  piece: Piece,
  row: number,
  col: number,
) {
  return piece.every(([r, c]) => {
    const targetRow = row + r
    const targetCol = col + c
    return targetRow >= 0 && targetRow < BOARD_SIZE &&
      targetCol >= 0 && targetCol < BOARD_SIZE &&
      board[targetRow * BOARD_SIZE + targetCol] === null
  })
}

export default function BlockBlastGame({
  socket, roomId, userId, members, onBack, muted, play, toggleMuted,
}: Props) {
  const [game, setGame] = useState<BlockBlastState | null>(null)
  const [error, setError] = useState('')
  const [drag, setDrag] = useState<DragState | null>(null)
  const [displayScore, setDisplayScore] = useState(0)
  const [scoreBurst, setScoreBurst] = useState<number | null>(null)
  const [clearCells, setClearCells] = useState<number[]>([])
  const [combo, setCombo] = useState(0)
  const boardGridRef = useRef<HTMLDivElement>(null)
  const playedSoundsRef = useRef(new Set<string>())
  const previousStateRef = useRef<BlockBlastState | null>(null)
  const clearTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const burstTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const comboTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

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
        if (current && current.matchId === value.matchId &&
            value.revision < current.revision) return current
        const previous = previousStateRef.current
        if (previous && previous.matchId === value.matchId &&
            value.revision > previous.revision) {
          const removed = previous.board
            .map((cell, index) => cell !== null && value.board[index] === null ? index : -1)
            .filter(index => index >= 0)
          const scoreDelta = Math.max(0, value.score - previous.score)
          if (removed.length) {
            setClearCells(removed)
            if (clearTimerRef.current) clearTimeout(clearTimerRef.current)
            clearTimerRef.current = setTimeout(() => setClearCells([]), 480)
            setCombo(currentCombo => {
              const next = currentCombo + 1
              if (comboTimerRef.current) clearTimeout(comboTimerRef.current)
              comboTimerRef.current = setTimeout(() => setCombo(0), 2600)
              return next
            })
          } else if (scoreDelta > 0) {
            setCombo(0)
          }
          if (scoreDelta > 0) {
            setScoreBurst(scoreDelta)
            if (burstTimerRef.current) clearTimeout(burstTimerRef.current)
            burstTimerRef.current = setTimeout(() => setScoreBurst(null), 1100)
          }
        }
        previousStateRef.current = value
        return value
      })
      setError('')
      setDrag(null)
    }
    const handleError = (message: string) => {
      setError(message || 'Something went wrong.')
      setDrag(null)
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
    if (!game) {
      setDisplayScore(0)
      return
    }
    const target = game.score
    const timer = setInterval(() => {
      setDisplayScore(current => {
        if (current === target) return current
        const difference = target - current
        const step = Math.max(1, Math.ceil(Math.abs(difference) / 5))
        return difference > 0
          ? Math.min(target, current + step)
          : Math.max(target, current - step)
      })
    }, 24)
    return () => clearInterval(timer)
  }, [game?.score, game?.matchId])

  useEffect(() => {
    if (!socket) return
    const handleSound = (payload: { eventId?: string; sound?: string }) => {
      if (!payload?.eventId || typeof payload.sound !== 'string' ||
          playedSoundsRef.current.has(payload.eventId)) return
      playedSoundsRef.current.add(payload.eventId)
      if (playedSoundsRef.current.size > 300) {
        const oldest = playedSoundsRef.current.values().next().value
        if (oldest) playedSoundsRef.current.delete(oldest)
      }
      if (muted) return
      if (payload.sound === 'blockPlace') play('snap')
      else if (payload.sound === 'lineClear') play('correct')
      else if (payload.sound === 'boardClear' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel()
        const utterance = new SpeechSynthesisUtterance('Amazing!')
        utterance.lang = 'en-US'
        utterance.rate = 0.95
        window.speechSynthesis.speak(utterance)
      }
    }
    socket.on('blockblast:sound', handleSound)
    return () => {
      socket.off('blockblast:sound', handleSound)
    }
  }, [socket, muted, play])

  useEffect(() => () => {
    if (clearTimerRef.current) clearTimeout(clearTimerRef.current)
    if (burstTimerRef.current) clearTimeout(burstTimerRef.current)
    if (comboTimerRef.current) clearTimeout(comboTimerRef.current)
  }, [])

  const startGame = () => {
    if (!socket) return
    if (members.length !== 2) {
      setError('Block Blast requires exactly two room members.')
      return
    }
    setError('')
    socket.emit('blockblast:start', { roomId })
  }

  const previewAt = (pieceIndex: number, clientX: number, clientY: number) => {
    if (!game || !boardGridRef.current) return null
    const rect = boardGridRef.current.getBoundingClientRect()
    const stepX = rect.width / BOARD_SIZE
    const stepY = rect.height / BOARD_SIZE
    const piece = game.pieces[pieceIndex]
    const { rows, cols } = pieceBounds(piece)
    const col = Math.floor((clientX - rect.left) / stepX) - Math.floor(cols / 2)
    const row = Math.floor((clientY - rect.top) / stepY) - Math.floor(rows / 2)
    return { row, col, valid: pieceFits(game.board, piece, row, col) }
  }

  const beginDrag = (event: ReactPointerEvent<HTMLButtonElement>, pieceIndex: number) => {
    if (!isMyTurn || !game || game.usedPieces[pieceIndex]) return
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    const preview = previewAt(pieceIndex, event.clientX, event.clientY)
    setDrag({
      pieceIndex, x: event.clientX, y: event.clientY,
      row: preview?.row ?? -1, col: preview?.col ?? -1,
      valid: preview?.valid ?? false,
    })
  }

  const moveDrag = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (!drag || !game) return
    const preview = previewAt(drag.pieceIndex, event.clientX, event.clientY)
    setDrag({
      ...drag, x: event.clientX, y: event.clientY,
      row: preview?.row ?? -1, col: preview?.col ?? -1,
      valid: preview?.valid ?? false,
    })
  }

  const endDrag = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (!drag) return
    const preview = previewAt(drag.pieceIndex, event.clientX, event.clientY)
    if (preview?.valid && socket && game && isMyTurn &&
        !game.usedPieces[drag.pieceIndex]) {
      socket.emit('blockblast:place', {
        roomId, pieceIndex: drag.pieceIndex,
        row: preview.row, col: preview.col,
      })
    }
    setDrag(null)
  }

  const renderPiece = (piece: Piece, player: Player, size: string, gap: string) => {
    const { rows, cols } = pieceBounds(piece)
    return (
      <div className="grid" style={{
        gridTemplateColumns: `repeat(${cols}, ${size})`,
        gridTemplateRows: `repeat(${rows}, ${size})`,
        gap,
      }}>
        {Array.from({ length: rows * cols }, (_, index) => {
          const row = Math.floor(index / cols)
          const col = index % cols
          const filled = piece.some(cell => cell[0] === row && cell[1] === col)
          return <span key={index} className={`block rounded-[5px] ${filled
            ? `bg-gradient-to-br ${PLAYER_COLORS[player]} ${BLOCK_SHADOW[player]}`
            : 'bg-transparent'}`} />
        })}
      </div>
    )
  }

  const activePlayer = game?.currentTurn ?? 'A'

  return (
    <section className="w-full space-y-5 text-white">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button onClick={onBack}
          className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-4 py-2 text-sm hover:bg-white/10">
          <ArrowLeft size={16} /> Games
        </button>
        <div className="flex items-center gap-2">
          <span className="rounded-full bg-violet-500/15 px-3 py-1 text-sm font-semibold text-violet-300">Block Blast</span>
          <button onClick={toggleMuted} title={muted ? 'Unmute sounds' : 'Mute sounds'}
            className="rounded-xl border border-white/10 p-2 hover:bg-white/10">
            {muted ? <VolumeX size={18} /> : <Volume2 size={18} />}
          </button>
        </div>
      </div>

      <div className="rounded-2xl border border-white/10 bg-[#12121d] p-4 sm:p-6">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-2xl font-bold">Block Blast</h2>
            <p className="mt-1 text-sm text-gray-400">Drag a piece onto the board. Clear lines together!</p>
          </div>
          <div className="relative rounded-xl border border-violet-400/20 bg-gradient-to-br from-violet-500/15 to-fuchsia-500/10 px-5 py-2 text-center">
            <p className="text-xs text-gray-400">LIVE TEAM SCORE</p>
            <p className="text-3xl font-black tabular-nums text-violet-200 transition-transform duration-200">{displayScore.toLocaleString()}</p>
            {scoreBurst !== null && <span key={`${game?.revision}-${scoreBurst}`}
              className="pointer-events-none absolute -right-3 -top-4 animate-bounce rounded-full bg-emerald-400 px-2 py-1 text-xs font-black text-emerald-950">+{scoreBurst}</span>}
            {combo > 1 && <span className="mt-1 inline-flex items-center gap-1 text-xs font-bold text-amber-300"><Sparkles size={12} /> {combo} CLEAR COMBO!</span>}
          </div>
        </div>

        <div className="mb-5 grid grid-cols-2 gap-3">
          {(['A', 'B'] as Player[]).map(player => {
            const active = game?.currentTurn === player && game.status === 'playing'
            return <div key={player} className={`rounded-xl border p-3 transition-all ${
              active ? 'border-violet-400 bg-violet-500/10 shadow-[0_0_22px_rgba(139,92,246,.12)]' : 'border-white/10 bg-white/[0.03]'}`}>
              <div className="flex items-center gap-2">
                <span className={`h-3 w-3 rounded-sm bg-gradient-to-br ${PLAYER_COLORS[player]}`} />
                <span className="text-sm font-semibold">{memberName(game?.players[player] ?? null)}</span>
              </div>
              <p className="mt-1 text-xs text-gray-400">{active ? 'Playing now' : `Player ${player}`}</p>
            </div>
          })}
        </div>

        {!game || game.status === 'waiting' || game.status === 'lost' || game.status === 'won' ? (
          <div className="rounded-2xl border border-white/10 bg-white/[0.03] px-5 py-10 text-center">
            <Grid3X3 className="mx-auto mb-3 text-violet-400" size={42} />
            <h3 className="text-xl font-bold">{game?.status === 'lost' || game?.status === 'won' ? 'Game over!' : 'Ready to play?'}</h3>
            <p className="mx-auto mt-2 max-w-md text-sm text-gray-400">
              {members.length !== 2 ? 'Two players must be in this room to start.' : 'Both players share one board and take turns placing two pieces.'}
            </p>
            <button onClick={startGame} disabled={!socket || members.length !== 2}
              className="mt-6 inline-flex items-center gap-2 rounded-xl bg-violet-600 px-6 py-3 font-semibold hover:bg-violet-500 disabled:cursor-not-allowed disabled:opacity-40">
              {game?.status === 'lost' || game?.status === 'won' ? <RotateCcw size={17} /> : <Play size={17} />}
              {game?.status === 'lost' || game?.status === 'won' ? 'Play again' : 'Start Block Blast'}
            </button>
          </div>
        ) : (
          <>
            <div className="mx-auto w-full max-w-[560px]">
              <div className="rounded-2xl border border-white/10 bg-gradient-to-br from-[#17172a] to-[#090912] p-2 shadow-[0_12px_40px_rgba(0,0,0,.3)]">
                <div ref={boardGridRef} className="grid grid-cols-8 gap-[3px] sm:gap-1 touch-none">
                  {game.board.map((cell, index) => {
                    const row = Math.floor(index / BOARD_SIZE)
                    const col = index % BOARD_SIZE
                    const isPreview = !!drag && game.pieces[drag.pieceIndex].some(([r, c]) => drag.row + r === row && drag.col + c === col)
                    const previewValid = !!drag?.valid
                    return <div key={index} className={`relative aspect-square min-w-0 overflow-hidden rounded-[5px] border transition-all duration-150 ${
                      cell
                        ? `border-white/25 bg-gradient-to-br ${PLAYER_COLORS[cell]} ${BLOCK_SHADOW[cell]}`
                        : 'border-white/[0.08] bg-white/[0.045]'
                    } ${isPreview ? previewValid
                      ? 'scale-[.96] border-emerald-200 bg-emerald-300/50 ring-2 ring-emerald-300/70'
                      : 'scale-[.96] border-rose-300 bg-rose-500/45 ring-2 ring-rose-400/70'
                      : ''} ${clearCells.includes(index) ? 'animate-ping !bg-white !opacity-90' : ''}`}>
                      {cell && <span className="pointer-events-none absolute inset-x-[15%] top-[8%] h-[18%] rounded-full bg-white/30 blur-[1px]" />}
                      {!cell && isPreview && <span className="absolute inset-0 bg-white/10" />}
                    </div>
                  })}
                </div>
              </div>
              {drag && <div className="pointer-events-none fixed z-[100] -translate-x-1/2 -translate-y-1/2 opacity-90"
                style={{ left: drag.x, top: drag.y }}>
                {renderPiece(game.pieces[drag.pieceIndex], activePlayer, 'clamp(13px, 3vw, 24px)', '3px')}
              </div>}
            </div>

            <div className="mt-5 text-center">
              <p className={`text-sm font-semibold ${isMyTurn ? 'text-emerald-300' : 'text-gray-400'}`}>
                {isMyTurn ? 'Drag a piece onto the glowing board preview' : 'Waiting for the other player...'}
              </p>
              <p className="mt-1 text-xs text-gray-500">Both pieces must be used before the next turn.</p>
            </div>

            <div className="mt-5">
              <p className="mb-3 text-center text-sm font-semibold text-gray-300">Your pieces <span className="font-normal text-gray-500">Â· drag and drop</span></p>
              <div className="flex flex-wrap justify-center gap-4">
                {game.pieces.map((piece, pieceIndex) => {
                  const used = game.usedPieces[pieceIndex]
                  const selected = drag?.pieceIndex === pieceIndex
                  return <button key={`${game.matchId}-${pieceIndex}`} type="button"
                    disabled={!isMyTurn || used}
                    onPointerDown={event => beginDrag(event, pieceIndex)}
                    onPointerMove={moveDrag}
                    onPointerUp={endDrag}
                    onPointerCancel={() => setDrag(null)}
                    className={`touch-none select-none rounded-2xl border p-4 transition-all duration-200 ${
                      used ? 'cursor-not-allowed border-white/5 opacity-20 grayscale'
                        : selected ? 'scale-95 border-violet-300 bg-violet-500/20 shadow-lg shadow-violet-500/20'
                          : 'cursor-grab border-white/10 bg-white/[0.04] hover:-translate-y-1 hover:border-violet-300/60 hover:bg-violet-500/10 active:cursor-grabbing'
                    }`}>
                    {renderPiece(piece, activePlayer, 'clamp(17px, 4vw, 27px)', '4px')}
                    <p className="mt-3 text-xs font-semibold text-gray-300">Piece {pieceIndex + 1} {used ? 'âœ“' : ''}</p>
                  </button>
                })}
              </div>
            </div>
          </>
        )}

        {error && <p className="mt-4 rounded-lg border border-red-500/20 bg-red-500/10 px-3 py-2 text-sm text-red-300">{error}</p>}

        <div className="mt-5 flex flex-wrap items-center justify-center gap-4 text-xs text-gray-400">
          <span className="flex items-center gap-2"><span className={`h-3 w-3 rounded-sm bg-gradient-to-br ${PLAYER_COLORS.A}`} /> Player A</span>
          <span className="flex items-center gap-2"><span className={`h-3 w-3 rounded-sm bg-gradient-to-br ${PLAYER_COLORS.B}`} /> Player B</span>
          <span className="flex items-center gap-2"><Users size={14} /> Shared board</span>
          <span className="flex items-center gap-2"><Trophy size={14} /> Team score</span>
        </div>
      </div>
    </section>
  )
}