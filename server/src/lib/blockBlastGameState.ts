import { randomUUID } from 'node:crypto'

export type BlockBlastPlayer = 'A' | 'B'
export type BlockBlastCell = BlockBlastPlayer | null
export type BlockBlastPiece = number[][]
export type BlockBlastStatus = 'waiting' | 'playing' | 'won' | 'lost'

export type BlockBlastGameState = {
  version: 1
  revision: number
  matchId: string
  board: BlockBlastCell[]
  players: { A: string | null; B: string | null }
  currentTurn: BlockBlastPlayer
  pieces: [BlockBlastPiece, BlockBlastPiece]
  usedPieces: [boolean, boolean]
  score: number
  status: BlockBlastStatus
  winner: BlockBlastPlayer | null
}

const BOARD_SIZE = 8

const SHAPES: BlockBlastPiece[] = [
  [[0, 0]],
  [[0, 0], [0, 1]],
  [[0, 0], [1, 0]],
  [[0, 0], [0, 1], [0, 2]],
  [[0, 0], [1, 0], [2, 0]],
  [[0, 0], [0, 1], [1, 0], [1, 1]],
  [[0, 0], [0, 1], [0, 2], [1, 1]],
  [[0, 0], [1, 0], [2, 0], [2, 1]],
  [[0, 0], [0, 1], [0, 2], [1, 0]],
  [[0, 0], [1, 0], [1, 1], [2, 1]],
  [[0, 0], [0, 1], [0, 2], [0, 3]],
  [[0, 0], [1, 0], [2, 0], [3, 0]],
  [[0, 0], [0, 1], [0, 2], [0, 3], [0, 4]],
  [[0, 0], [1, 0], [2, 0], [3, 0], [4, 0]],
  [[0, 0], [0, 1], [1, 0], [1, 1], [2, 0]],
  [[0, 0], [0, 1], [0, 2], [1, 0], [1, 1]],
]

function randomPiece(): BlockBlastPiece {
  const shape = SHAPES[Math.floor(Math.random() * SHAPES.length)]
  return shape.map(([row, col]) => [row, col])
}

function hasPlacement(
  board: BlockBlastCell[],
  piece: BlockBlastPiece,
): boolean {
  for (let row = 0; row < BOARD_SIZE; row++) {
    for (let col = 0; col < BOARD_SIZE; col++) {
      if (piece.every(([r, c]) => {
        const targetRow = row + r
        const targetCol = col + c
        return targetRow < BOARD_SIZE &&
          targetCol < BOARD_SIZE &&
          board[targetRow * BOARD_SIZE + targetCol] === null
      })) return true
    }
  }
  return false
}

export function createBlockBlastGameState(): BlockBlastGameState {
  return {
    version: 1,
    revision: 0,
    matchId: randomUUID(),
    board: Array(BOARD_SIZE * BOARD_SIZE).fill(null),
    players: { A: null, B: null },
    currentTurn: 'A',
    pieces: [randomPiece(), randomPiece()],
    usedPieces: [false, false],
    score: 0,
    status: 'waiting',
    winner: null,
  }
}

export function parseBlockBlastGameState(
  value: string | null,
): BlockBlastGameState | null {
  if (!value) return null
  try {
    const state = JSON.parse(value) as BlockBlastGameState
    if (
      state.version !== 1 ||
      !Array.isArray(state.board) ||
      state.board.length !== 64 ||
      !state.players ||
      !Array.isArray(state.pieces) ||
      state.pieces.length !== 2 ||
      !Array.isArray(state.usedPieces) ||
      state.usedPieces.length !== 2 ||
      !Number.isSafeInteger(state.revision) ||
      !Number.isFinite(state.score) ||
      !['waiting', 'playing', 'won', 'lost'].includes(state.status) ||
      !['A', 'B'].includes(state.currentTurn) ||
      !state.board.every(cell => cell === null || cell === 'A' || cell === 'B') ||
      !state.pieces.every(piece =>
        Array.isArray(piece) &&
        piece.length > 0 &&
        piece.every(cell =>
          Array.isArray(cell) &&
          cell.length === 2 &&
          cell.every(Number.isInteger) &&
          cell.every(n => n >= 0 && n < BOARD_SIZE)
        )
      )
    ) return null
    return state
  } catch {
    return null
  }
}

export function serializeBlockBlastGameState(
  state: BlockBlastGameState,
): string {
  return JSON.stringify(state)
}

export function startBlockBlastGame(
  state: BlockBlastGameState,
  playerA: string,
  playerB: string,
): BlockBlastGameState {
  if (state.status === 'playing') {
    throw new Error('A Block Blast match is already active.')
  }
  if (!playerA || !playerB || playerA === playerB) {
    throw new Error('Choose two valid players.')
  }

  return {
    ...createBlockBlastGameState(),
    players: { A: playerA, B: playerB },
    status: 'playing',
    revision: state.revision + 1,
  }
}

export function placeBlockBlastPiece(
  state: BlockBlastGameState,
  userId: string,
  pieceIndex: number,
  row: number,
  col: number,
): {
  state: BlockBlastGameState
  clearedLines: number
  boardCleared: boolean
} {
  if (state.status !== 'playing') {
    throw new Error('The match is not active.')
  }

  const player = state.players.A === userId
    ? 'A'
    : state.players.B === userId
      ? 'B'
      : null

  if (!player || player !== state.currentTurn) {
    throw new Error('It is not your turn.')
  }
  if (pieceIndex !== 0 && pieceIndex !== 1) {
    throw new Error('Invalid piece.')
  }
  if (state.usedPieces[pieceIndex]) {
    throw new Error('That piece has already been used.')
  }
  if (!Number.isInteger(row) || !Number.isInteger(col)) {
    throw new Error('Invalid placement.')
  }

  const piece = state.pieces[pieceIndex]
  const board = [...state.board]

  for (const [r, c] of piece) {
    const targetRow = row + r
    const targetCol = col + c
    if (
      targetRow < 0 || targetRow >= BOARD_SIZE ||
      targetCol < 0 || targetCol >= BOARD_SIZE ||
      board[targetRow * BOARD_SIZE + targetCol] !== null
    ) {
      throw new Error('That piece cannot be placed there.')
    }
  }

  for (const [r, c] of piece) {
    board[(row + r) * BOARD_SIZE + col + c] = player
  }

  const fullRows = Array.from({ length: BOARD_SIZE }, (_, r) =>
    board.slice(r * BOARD_SIZE, (r + 1) * BOARD_SIZE).every(Boolean) ? r : -1
  ).filter(r => r >= 0)

  const fullCols = Array.from({ length: BOARD_SIZE }, (_, c) =>
    board.every((_, index) =>
      index % BOARD_SIZE !== c || board[index] !== null
    ) ? c : -1
  ).filter(c => c >= 0)

  const cleared = new Set<number>()
  fullRows.forEach(r => {
    for (let c = 0; c < BOARD_SIZE; c++) cleared.add(r * BOARD_SIZE + c)
  })
  fullCols.forEach(c => {
    for (let r = 0; r < BOARD_SIZE; r++) cleared.add(r * BOARD_SIZE + c)
  })
  cleared.forEach(index => { board[index] = null })

  const usedPieces: [boolean, boolean] = [...state.usedPieces]
  usedPieces[pieceIndex] = true

  const linesCleared = fullRows.length + fullCols.length
  const score = state.score + piece.length + linesCleared * 10
  const boardCleared = board.every(cell => cell === null)

  let next: BlockBlastGameState = {
    ...state,
    board,
    usedPieces,
    score,
    revision: state.revision + 1,
  }

  if (boardCleared) {
    next = { ...next, status: 'playing' }
  }

  if (usedPieces.every(Boolean)) {
    const nextPlayer: BlockBlastPlayer = player === 'A' ? 'B' : 'A'
    const pieces: [BlockBlastPiece, BlockBlastPiece] = [
      randomPiece(),
      randomPiece(),
    ]
    next = {
      ...next,
      currentTurn: nextPlayer,
      pieces,
      usedPieces: [false, false],
    }
  }

  const canMove = next.pieces.some((candidate, index) =>
    !next.usedPieces[index] && hasPlacement(next.board, candidate)
  )

  if (!canMove && !boardCleared) {
    next = {
      ...next,
      status: 'lost',
      winner: next.currentTurn === 'A' ? 'B' : 'A',
    }
  }

  return { state: next, clearedLines: linesCleared, boardCleared }
}
