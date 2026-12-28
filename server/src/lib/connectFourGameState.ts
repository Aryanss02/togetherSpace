export type ConnectFourPlayer = 'A' | 'B'
export type ConnectFourCell = ConnectFourPlayer | null

export type ConnectFourGameState = {
  version: 1
  revision: number
  matchId: string
  players: {
    A: string | null
    B: string | null
  }
  board: ConnectFourCell[][]
  currentTurn: ConnectFourPlayer
  status: 'waiting' | 'playing' | 'won' | 'draw'
  winner: ConnectFourPlayer | null
  winningCells: { row: number; col: number }[]
  lastMove: { row: number; col: number; player: ConnectFourPlayer } | null
  rematchRequestedBy: ConnectFourPlayer | null
}

export const ROWS = 6
export const COLS = 7

export function createConnectFourGameState(): ConnectFourGameState {
  return {
    version: 1,
    revision: 0,
    matchId: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
    players: { A: null, B: null },
    board: Array.from({ length: ROWS }, () => Array(COLS).fill(null)),
    currentTurn: 'A',
    status: 'waiting',
    winner: null,
    winningCells: [],
    lastMove: null,
    rematchRequestedBy: null,
  }
}

export function parseConnectFourGameState(value: string | null): ConnectFourGameState | null {
  if (!value) return null

  try {
    const state = JSON.parse(value) as ConnectFourGameState
    if (
      state.version !== 1 ||
      !Array.isArray(state.board) ||
      state.board.length !== ROWS ||
      state.board.some(row => !Array.isArray(row) || row.length !== COLS)
    ) return null

    return state
  } catch {
    return null
  }
}

export function serializeConnectFourGameState(state: ConnectFourGameState): string {
  return JSON.stringify(state)
}

function getWinningCells(
  board: ConnectFourCell[][],
  row: number,
  col: number,
  player: ConnectFourPlayer,
): { row: number; col: number }[] {
  const directions = [
    [0, 1],
    [1, 0],
    [1, 1],
    [1, -1],
  ]

  for (const [dr, dc] of directions) {
    const cells = [{ row, col }]

    for (const sign of [-1, 1]) {
      let r = row + dr * sign
      let c = col + dc * sign

      while (
        r >= 0 && r < ROWS &&
        c >= 0 && c < COLS &&
        board[r][c] === player
      ) {
        cells.push({ row: r, col: c })
        r += dr * sign
        c += dc * sign
      }
    }

    if (cells.length >= 4) return cells
  }

  return []
}

export function makeConnectFourMove(
  state: ConnectFourGameState,
  userId: string,
  column: number,
): ConnectFourGameState {
  if (state.status !== 'playing') throw new Error('Game is not active.')
  if (!Number.isInteger(column) || column < 0 || column >= COLS) {
    throw new Error('Invalid column.')
  }

  const player: ConnectFourPlayer =
    state.players.A === userId ? 'A' :
    state.players.B === userId ? 'B' :
    (() => { throw new Error('You are not a player in this game.') })()

  if (state.currentTurn !== player) throw new Error('It is not your turn.')

  const board = state.board.map(row => [...row])
  let targetRow = -1

  for (let row = ROWS - 1; row >= 0; row--) {
    if (board[row][column] === null) {
      targetRow = row
      break
    }
  }

  if (targetRow === -1) throw new Error('This column is full.')

  board[targetRow][column] = player

  const winningCells = getWinningCells(board, targetRow, column, player)
  const isDraw = winningCells.length === 0 && board.every(row => row.every(Boolean))

  return {
    ...state,
    revision: state.revision + 1,
    board,
    currentTurn: player === 'A' ? 'B' : 'A',
    status: winningCells.length ? 'won' : isDraw ? 'draw' : 'playing',
    winner: winningCells.length ? player : null,
    winningCells,
    lastMove: { row: targetRow, col: column, player },
  }
}

export function requestConnectFourRematch(
  state: ConnectFourGameState,
  userId: string,
): ConnectFourGameState {
  if (state.status !== 'won' && state.status !== 'draw') {
    throw new Error('The current game has not finished.')
  }

  const player: ConnectFourPlayer =
    state.players.A === userId ? 'A' :
    state.players.B === userId ? 'B' :
    (() => { throw new Error('You are not a player in this game.') })()

  if (state.rematchRequestedBy === player) {
    throw new Error('You already requested a rematch.')
  }

  if (state.rematchRequestedBy !== null) {
    const next = createConnectFourGameState()
    next.players = { ...state.players }
    next.status = 'playing'
    next.revision = state.revision + 1
    return next
  }

  return {
    ...state,
    revision: state.revision + 1,
    rematchRequestedBy: player,
  }
}
