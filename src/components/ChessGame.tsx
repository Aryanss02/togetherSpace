import { useEffect, useMemo, useState } from 'react'
import { Chess, type Square } from 'chess.js'
import { ArrowLeft, RotateCcw, Crown, Wifi, WifiOff } from 'lucide-react'
import type { Socket } from 'socket.io-client'

type Player = 'A' | 'B'
type Promotion = 'q' | 'r' | 'b' | 'n'

type GameState = {
  version: 1
  revision: number
  matchId: string
  players: { A: string | null; B: string | null }
  moves: { from: string; to: string; promotion?: Promotion }[]
  fen: string
  status: 'waiting' | 'playing' | 'won' | 'draw'
  winner: Player | null
  drawReason: string | null
  rematchRequestedBy: Player | null
  restartRequestedBy: Player | null
  lastMove: { from: string; to: string; san: string; color: 'w' | 'b' } | null
}

type Props = {
  socket: Socket | null
  roomId: string
  userId: string
  members: { user: { id: string; name: string } }[]
  onBack: () => void
}

const PIECES: Record<string, string> = {
  wk: '♔', wq: '♕', wr: '♖', wb: '♗', wn: '♘', wp: '♙',
  bk: '♚', bq: '♛', br: '♜', bb: '♝', bn: '♞', bp: '♟',
}

const PROMOTIONS: { value: Promotion; label: string }[] = [
  { value: 'q', label: 'Queen' },
  { value: 'r', label: 'Rook' },
  { value: 'b', label: 'Bishop' },
  { value: 'n', label: 'Knight' },
]

export default function ChessGame({
  socket,
  roomId,
  userId,
  members,
  onBack,
}: Props) {
  const [game, setGame] = useState<GameState | null>(null)
  const [error, setError] = useState('')
  const [selected, setSelected] = useState<Square | null>(null)
  const [pendingPromotion, setPendingPromotion] = useState<{
    from: Square
    to: Square
  } | null>(null)

  useEffect(() => {
    if (!socket) return

    const sync = () => {
      socket.emit('chess:sync', { roomId })
    }
    const handleState = (state: GameState) => {
      setGame(state)
      setError('')
      setSelected(null)
      setPendingPromotion(null)
    }
    const handleError = (message: string) => setError(message)

    socket.on('connect', sync)
    socket.on('chess:state', handleState)
    socket.on('chess:error', handleError)

    if (socket.connected) sync()

    return () => {
      socket.off('connect', sync)
      socket.off('chess:state', handleState)
      socket.off('chess:error', handleError)
    }
  }, [socket, roomId])

  const opponents = useMemo(
    () => members.filter(member => member.user.id !== userId),
    [members, userId],
  )

  const chess = useMemo(() => {
    try {
      return new Chess(game?.fen)
    } catch {
      return new Chess()
    }
  }, [game?.fen])

  const board = chess.board()
  const mySlot: Player | null =
    game?.players.A === userId ? 'A' :
    game?.players.B === userId ? 'B' : null

  const myColor = mySlot === 'A' ? 'w' : mySlot === 'B' ? 'b' : null
  const isMyTurn = Boolean(
    game?.status === 'playing' && myColor && chess.turn() === myColor,
  )
  const opponentSlot: Player | null =
    mySlot === 'A' ? 'B' : mySlot === 'B' ? 'A' : null
  const opponentId = opponentSlot && game ? game.players[opponentSlot] : null
  const opponentName =
    members.find(member => member.user.id === opponentId)?.user.name ?? 'Opponent'

  const legalTargets = useMemo(() => {
    if (!selected || !isMyTurn) return new Set<string>()
    return new Set(
      chess.moves({ square: selected, verbose: true }).map(move => move.to),
    )
  }, [chess, selected, isMyTurn])

  const playerName = (slot: Player | null) => {
    if (!slot || !game?.players[slot]) return 'Waiting'
    if (game.players[slot] === userId) return 'You'
    return members.find(member => member.user.id === game.players[slot])?.user.name ?? 'Opponent'
  }

  const startMatch = (opponentId: string) => {
    setError('')
    socket?.emit('chess:start', { roomId, opponentId })
  }

  const sendMove = (from: Square, to: Square, promotion?: Promotion) => {
    setError('')
    socket?.emit('chess:move', { roomId, from, to, ...(promotion ? { promotion } : {}) })
    setSelected(null)
    setPendingPromotion(null)
  }

  const chooseSquare = (square: Square) => {
    if (!game || game.status !== 'playing' || !isMyTurn || !socket?.connected) return

    if (selected) {
      const moves = chess.moves({ square: selected, verbose: true })
      const matching = moves.filter(move => move.to === square)

      if (matching.length > 0) {
        if (matching.some(move => move.promotion)) {
          setPendingPromotion({ from: selected, to: square })
        } else {
          sendMove(selected, square)
        }
        return
      }
    }

    const piece = chess.get(square)
    if (piece && piece.color === myColor) {
      setSelected(square)
    } else {
      setSelected(null)
    }
  }

  const requestRematch = () => {
    setError('')
    socket?.emit('chess:rematch:request', { roomId })
  }


  const requestRestart = () => {
    setError('')
    socket?.emit('chess:restart:request', { roomId })
  }

  const respondRestart = (approved: boolean) => {
    setError('')
    socket?.emit('chess:restart:respond', { roomId, approved })
  }
  const statusText = () => {
    if (!game) return 'Connecting to Chess...'
    if (game.status === 'waiting') return 'Choose a friend to challenge'
    if (game.status === 'draw') return "It's a draw!"
    if (game.status === 'won') {
      return game.winner === mySlot ? 'You won!' : `${playerName(game.winner)} won!`
    }
    return isMyTurn ? 'Your turn' : `${opponentName}'s turn`
  }

  const files = myColor === 'b'
    ? ['h', 'g', 'f', 'e', 'd', 'c', 'b', 'a']
    : ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']
  const ranks = myColor === 'b'
    ? [1, 2, 3, 4, 5, 6, 7, 8]
    : [8, 7, 6, 5, 4, 3, 2, 1]

  return (
    <section className="rounded-2xl border border-white/[0.07] bg-[#12121d] p-4 sm:p-6">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <button type="button" onClick={onBack} className="inline-flex items-center gap-2 rounded-lg px-2 py-2 text-xs font-semibold text-gray-400 hover:bg-white/[0.05] hover:text-white">
          <ArrowLeft size={15} /> All games
        </button>
        <div className="flex items-center gap-2 text-[10px] text-gray-400">
          {socket?.connected ? <Wifi size={14} className="text-emerald-400" /> : <WifiOff size={14} className="text-red-400" />}
          {socket?.connected ? 'Connected' : 'Disconnected'}
        </div>
      </div>

      <div className="mb-5 flex items-center gap-3">
        <span className="rounded-xl border border-violet-400/20 bg-violet-500/10 p-3 text-violet-200"><Crown size={22} /></span>
        <div>
          <h2 className="text-xl font-bold text-white">Chess</h2>
          <p className="text-xs text-gray-400">A classic battle of strategy.</p>
        </div>
      </div>

      <div className="mx-auto max-w-2xl">
        <div className="mb-4 rounded-xl border border-violet-400/20 bg-violet-500/[0.07] px-4 py-3 text-center">
          <p className="text-sm font-semibold text-violet-200">{statusText()}</p>
          {game?.status === 'playing' && chess.isCheck() && (
            <p className="mt-1 text-xs font-bold text-amber-300">Check!</p>
          )}
          {game?.status === 'draw' && game.drawReason && (
            <p className="mt-1 text-xs text-gray-400">{game.drawReason}</p>
          )}
        </div>

        {game?.status === 'waiting' && (
          <div className="mb-4 rounded-xl border border-white/10 bg-[#0d0d17] p-4">
            <p className="mb-3 text-xs font-semibold text-gray-300">Choose an opponent</p>
            <div className="flex flex-wrap gap-2">
              {opponents.map(member => (
                <button
                  key={member.user.id}
                  type="button"
                  onClick={() => startMatch(member.user.id)}
                  disabled={!socket?.connected}
                  className="rounded-lg bg-violet-500 px-4 py-2 text-xs font-semibold text-white hover:bg-violet-400 disabled:opacity-40"
                >
                  Challenge {member.user.name}
                </button>
              ))}
              {opponents.length === 0 && (
                <p className="text-xs text-gray-500">Invite another member to this room first.</p>
              )}
            </div>
          </div>
        )}

        {game?.status !== 'waiting' && (
          <div className="mb-3 flex items-center justify-between rounded-xl border border-white/[0.07] bg-[#0d0d17] px-3 py-2 text-xs">
            <span className="font-semibold text-gray-200">♔ White: {playerName('A')}</span>
            <span className="font-semibold text-gray-200">♚ Black: {playerName('B')}</span>
          </div>
        )}

        {game?.status !== 'waiting' && (
          <div className="mx-auto max-w-[560px] overflow-hidden rounded-xl border border-white/10 shadow-2xl">
            <div className="grid grid-cols-8">
              {ranks.flatMap(rank =>
                files.map(file => {
                  const square = `${file}${rank}` as Square
                  const piece = board[8 - rank][file.charCodeAt(0) - 97]
                  const isLight = (file.charCodeAt(0) - 97 + rank) % 2 === 0
                  const isSelected = selected === square
                  const isTarget = legalTargets.has(square)
                  const isLastMove = game?.lastMove?.from === square || game?.lastMove?.to === square
                  const isKingInCheck = piece?.type === 'k' && piece.color === chess.turn() && chess.isCheck()

                  return (
                    <button
                      key={square}
                      type="button"
                      onClick={() => chooseSquare(square)}
                      disabled={!socket?.connected || game?.status !== 'playing' || !isMyTurn}
                      aria-label={`${square}${piece ? ` ${piece.color === 'w' ? 'white' : 'black'} ${piece.type}` : ''}`}
                      className={`relative flex aspect-square items-center justify-center text-[clamp(1.5rem,6vw,3.25rem)] leading-none transition-colors disabled:cursor-default ${
                        isLight ? 'bg-[#f0d9b5]' : 'bg-[#b58863]'
                      } ${isSelected ? '!bg-[#eabf4a]' : ''} ${isLastMove && !isSelected ? 'after:absolute after:inset-0 after:bg-yellow-300/20' : ''} ${isKingInCheck ? '!bg-red-500/70' : ''}`}
                    >
                      {isTarget && !piece && <span className="absolute h-[28%] w-[28%] rounded-full bg-black/25" />}
                      {isTarget && piece && <span className="absolute inset-1 rounded-full border-[5px] border-black/25" />}
                      {piece && (
                        <span className={`relative z-10 drop-shadow-sm ${piece.color === 'w' ? 'text-white [text-shadow:0_2px_3px_rgba(0,0,0,0.8)]' : 'text-[#17131a] [text-shadow:0_1px_1px_rgba(255,255,255,0.25)]'}`}>
                          {PIECES[`${piece.color}${piece.type}`]}
                        </span>
                      )}
                      {file === files[0] && (
                        <span className="absolute left-1 top-0.5 text-[9px] font-bold text-black/50">{rank}</span>
                      )}
                      {rank === ranks[ranks.length - 1] && (
                        <span className="absolute bottom-0.5 right-1 text-[9px] font-bold text-black/50">{file}</span>
                      )}
                    </button>
                  )
                }),
              )}
            </div>
          </div>
        )}

        {pendingPromotion && (
          <div className="mt-4 rounded-xl border border-violet-400/20 bg-violet-500/[0.07] p-3">
            <p className="mb-2 text-center text-xs font-semibold text-violet-200">Choose promotion piece</p>
            <div className="flex justify-center gap-2">
              {PROMOTIONS.map(item => (
                <button key={item.value} type="button" onClick={() => sendMove(pendingPromotion.from, pendingPromotion.to, item.value)} className="rounded-lg border border-white/10 bg-[#0d0d17] px-3 py-2 text-xs text-white hover:border-violet-400/50">
                  {item.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {game?.moves && game.moves.length > 0 && (
          <div className="mt-4 rounded-xl border border-white/[0.07] bg-[#0d0d17] p-3">
            <p className="mb-2 text-[10px] font-bold uppercase tracking-wider text-gray-500">Move history</p>
            <div className="flex max-h-24 flex-wrap gap-2 overflow-y-auto">
              {game.moves.map((move, index) => (
                <span key={`${index}-${move.from}-${move.to}`} className="rounded-md bg-white/[0.05] px-2 py-1 text-[10px] text-gray-300">
                  {Math.floor(index / 2) + 1}{index % 2 === 0 ? '.' : '...'} {move.from}–{move.to}{move.promotion ? `=${move.promotion.toUpperCase()}` : ''}
                </span>
              ))}
            </div>
          </div>
        )}

        {game && game.status !== 'waiting' && (
          <div className="mt-5 rounded-xl border border-amber-400/20 bg-amber-500/[0.06] p-4 text-center">
            {!game.restartRequestedBy ? (
              <>
                <p className="mb-3 text-xs text-gray-300">
                  Want to start a fresh match? Both players must agree.
                </p>
                <button
                  type="button"
                  onClick={requestRestart}
                  disabled={!socket?.connected || !mySlot}
                  className="inline-flex items-center gap-2 rounded-xl border border-amber-400/30 bg-amber-500/10 px-5 py-2.5 text-xs font-bold text-amber-200 hover:bg-amber-500/20 disabled:opacity-40"
                >
                  <RotateCcw size={15} /> Request Restart
                </button>
              </>
            ) : game.restartRequestedBy === mySlot ? (
              <p className="text-xs font-semibold text-amber-200">
                Restart request sent. Waiting for {opponentName} to approve...
              </p>
            ) : (
              <>
                <p className="mb-3 text-sm font-semibold text-amber-200">
                  {opponentName} wants to restart the match.
                </p>
                <div className="flex justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => respondRestart(true)}
                    disabled={!socket?.connected}
                    className="rounded-lg bg-emerald-500 px-5 py-2.5 text-xs font-bold text-white hover:bg-emerald-400 disabled:opacity-40"
                  >
                    Approve & Restart
                  </button>
                  <button
                    type="button"
                    onClick={() => respondRestart(false)}
                    disabled={!socket?.connected}
                    className="rounded-lg border border-white/15 px-5 py-2.5 text-xs font-semibold text-gray-300 hover:bg-white/[0.06] disabled:opacity-40"
                  >
                    Decline
                  </button>
                </div>
              </>
            )}
          </div>
        )}
        {(game?.status === 'won' || game?.status === 'draw') && (
          <div className="mt-5 text-center">
            {game.rematchRequestedBy === null ? (
              <button type="button" onClick={requestRematch} disabled={!socket?.connected || !mySlot} className="inline-flex items-center gap-2 rounded-xl bg-yellow-500 px-6 py-3 text-xs font-bold text-black hover:bg-yellow-400 disabled:opacity-40">
                <RotateCcw size={16} /> Request rematch
              </button>
            ) : game.rematchRequestedBy === mySlot ? (
              <p className="text-xs text-yellow-300">Rematch requested. Waiting for {opponentName}...</p>
            ) : (
              <button type="button" onClick={requestRematch} disabled={!socket?.connected} className="inline-flex items-center gap-2 rounded-xl bg-yellow-500 px-6 py-3 text-xs font-bold text-black hover:bg-yellow-400 disabled:opacity-40">
                <RotateCcw size={16} /> Accept rematch
              </button>
            )}
          </div>
        )}

        {error && <p role="alert" className="mt-4 text-center text-xs text-red-300">{error}</p>}
        <p className="mt-4 text-center text-[10px] text-gray-600">Moves are validated by the server and synchronized with your room.</p>
      </div>
    </section>
  )
}



