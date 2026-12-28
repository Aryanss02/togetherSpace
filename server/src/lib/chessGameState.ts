import { Chess, type Square } from 'chess.js'
import { randomUUID } from 'node:crypto'

export type ChessPlayer = 'A' | 'B'

export type ChessMove = {
  from: string
  to: string
  promotion?: 'q' | 'r' | 'b' | 'n'
}

export type ChessGameState = {
  version: 1
  revision: number
  matchId: string
  players: { A: string | null; B: string | null }
  moves: ChessMove[]
  fen: string
  status: 'waiting' | 'playing' | 'won' | 'draw'
  winner: ChessPlayer | null
  drawReason: string | null
  rematchRequestedBy: ChessPlayer | null
  restartRequestedBy: ChessPlayer | null
  lastMove: {
    from: string
    to: string
    san: string
    color: 'w' | 'b'
  } | null
}

const validMove = (move: unknown): move is ChessMove => {
  if (!move || typeof move !== 'object') return false

  const value = move as Record<string, unknown>

  return (
    typeof value.from === 'string' &&
    /^[a-h][1-8]$/.test(value.from) &&
    typeof value.to === 'string' &&
    /^[a-h][1-8]$/.test(value.to) &&
    (value.promotion === undefined ||
      ['q', 'r', 'b', 'n'].includes(value.promotion as string))
  )
}

const replay = (moves: ChessMove[]) => {
  const chess = new Chess()

  for (const move of moves) {
    if (!validMove(move)) throw new Error('Invalid stored Chess move.')

    const result = chess.move({
      from: move.from as Square,
      to: move.to as Square,
      ...(move.promotion ? { promotion: move.promotion } : {}),
    })

    if (!result) throw new Error('Invalid stored Chess history.')
  }

  return chess
}

const getOutcome = (chess: Chess) => {
  if (chess.isCheckmate()) {
    return {
      status: 'won' as const,
      winner: chess.turn() === 'w' ? 'B' as const : 'A' as const,
      drawReason: null,
    }
  }

  if (chess.isStalemate()) {
    return { status: 'draw' as const, winner: null, drawReason: 'Stalemate' }
  }

  if (chess.isInsufficientMaterial()) {
    return { status: 'draw' as const, winner: null, drawReason: 'Insufficient material' }
  }

  if (chess.isThreefoldRepetition()) {
    return { status: 'draw' as const, winner: null, drawReason: 'Threefold repetition' }
  }

  if (chess.isDrawByFiftyMoves()) {
    return { status: 'draw' as const, winner: null, drawReason: '50-move rule' }
  }

  return { status: 'playing' as const, winner: null, drawReason: null }
}

export function createChessGameState(): ChessGameState {
  const chess = new Chess()

  return {
    version: 1,
    revision: 0,
    matchId: randomUUID(),
    players: { A: null, B: null },
    moves: [],
    fen: chess.fen(),
    status: 'waiting',
    winner: null,
    drawReason: null,
    rematchRequestedBy: null,
    restartRequestedBy: null,
  
    lastMove: null,
  }
}

export function startChessMatch(
  state: ChessGameState,
  whitePlayerId: string,
  blackPlayerId: string,
): ChessGameState {
  if (state.status !== 'waiting') {
    throw new Error('A Chess match is already active or finished.')
  }

  if (!whitePlayerId || !blackPlayerId || whitePlayerId === blackPlayerId) {
    throw new Error('Invalid Chess players.')
  }

  const chess = new Chess()

  return {
    ...createChessGameState(),
    revision: state.revision + 1,
    players: { A: whitePlayerId, B: blackPlayerId },
    status: 'playing',
    fen: chess.fen(),
  }
}

export function makeChessMove(
  state: ChessGameState,
  userId: string,
  move: ChessMove,
): ChessGameState {
  if (state.status !== 'playing') throw new Error('Chess match is not active.')
  if (state.restartRequestedBy) throw new Error('A restart request is pending.')
  if (!validMove(move)) throw new Error('Invalid Chess move.')

  const player: ChessPlayer | null =
    state.players.A === userId ? 'A' :
    state.players.B === userId ? 'B' : null

  if (!player) throw new Error('You are not a player in this match.')

  const chess = replay(state.moves)
  const expectedPlayer = chess.turn() === 'w' ? 'A' : 'B'

  if (player !== expectedPlayer) throw new Error('It is not your turn.')

  let result

  try {
    result = chess.move({
      from: move.from as Square,
      to: move.to as Square,
      ...(move.promotion ? { promotion: move.promotion } : {}),
    })
  } catch {
    throw new Error('Illegal Chess move.')
  }

  if (!result) throw new Error('Illegal Chess move.')

  const moves = [
    ...state.moves,
    {
      from: result.from,
      to: result.to,
      ...(result.promotion ? { promotion: result.promotion as ChessMove['promotion'] } : {}),
    },
  ]

  const outcome = getOutcome(chess)

  return {
    ...state,
    revision: state.revision + 1,
    moves,
    fen: chess.fen(),
    status: outcome.status,
    winner: outcome.winner,
    drawReason: outcome.drawReason,
    rematchRequestedBy: null,
    restartRequestedBy: null,
  
    lastMove: {
      from: result.from,
      to: result.to,
      san: result.san,
      color: result.color,
    },
  }
}

export function requestChessRematch(
  state: ChessGameState,
  userId: string,
): ChessGameState {
  if (state.status !== 'won' && state.status !== 'draw') {
    throw new Error('The Chess match is not finished.')
  }

  const player: ChessPlayer | null =
    state.players.A === userId ? 'A' :
    state.players.B === userId ? 'B' : null

  if (!player) throw new Error('You are not a player in this match.')

  if (state.rematchRequestedBy === player) {
    throw new Error('You have already requested a rematch.')
  }

  if (state.rematchRequestedBy !== null) {
    const next = createChessGameState()
    const chess = new Chess()

    return {
      ...next,
      revision: state.revision + 1,
      players: state.players,
      status: 'playing',
      fen: chess.fen(),
    }
  }

  return {
    ...state,
    revision: state.revision + 1,
    rematchRequestedBy: player,
  }
}


export function requestChessRestart(
  state: ChessGameState,
  userId: string,
): ChessGameState {
  if (state.status === 'waiting') {
    throw new Error('Start a Chess match first.')
  }

  const player: ChessPlayer | null =
    state.players.A === userId ? 'A' :
    state.players.B === userId ? 'B' : null

  if (!player) throw new Error('You are not a player in this match.')
  if (state.restartRequestedBy) throw new Error('A restart request is already pending.')

  return {
    ...state,
    revision: state.revision + 1,
    restartRequestedBy: player,
  }
}

export function respondChessRestart(
  state: ChessGameState,
  userId: string,
  approved: boolean,
): ChessGameState {
  const requester = state.restartRequestedBy
  if (!requester) throw new Error('There is no pending restart request.')

  const player: ChessPlayer | null =
    state.players.A === userId ? 'A' :
    state.players.B === userId ? 'B' : null

  if (!player) throw new Error('You are not a player in this match.')
  if (player === requester) throw new Error('Only your opponent can respond.')

  if (!approved) {
    return {
      ...state,
      revision: state.revision + 1,
      restartRequestedBy: null,
    }
  }

  const next = createChessGameState()
  return {
    ...next,
    revision: state.revision + 1,
    players: state.players,
    status: 'playing',
  }
}
export function parseChessGameState(value: string | null): ChessGameState | null {
  if (!value) return null

  try {
    const state = JSON.parse(value) as ChessGameState

    if (
      state.version !== 1 ||
      !Number.isInteger(state.revision) ||
      !Array.isArray(state.moves) ||
      !state.players ||
      !['waiting', 'playing', 'won', 'draw'].includes(state.status)
    ) return null

    const chess = replay(state.moves)

    if (chess.fen() !== state.fen) return null

    const outcome = state.status === 'waiting'
      ? { status: 'waiting', winner: null, drawReason: null }
      : getOutcome(chess)

    if (
      outcome.status !== state.status ||
      outcome.winner !== state.winner ||
      outcome.drawReason !== state.drawReason
    ) return null

    return state
  } catch {
    return null
  }
}

export function serializeChessGameState(state: ChessGameState): string {
  return JSON.stringify(state)
}



