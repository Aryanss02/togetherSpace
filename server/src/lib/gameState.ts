export type TicTacToeState = {
  board: ('X' | 'O' | null)[]
  players: { X: string | null; O: string | null }
  currentTurn: 'X' | 'O'
  status: 'waiting' | 'playing' | 'won' | 'draw'
  winner: 'X' | 'O' | null
  version: 2
  revision: number
  matchId: string | null
  rematch: RematchState | null
}

export type RematchState = {
  status: 'pending' | 'accepted' | 'declined'
  requestedBy: string
  decidedBy: string | null
}

type StateUpdate = {
  where: { id: string; gameState: string | null }
  data: { gameState: string }
}

export type GameStateCompareAndSet = (
  update: StateUpdate,
) => Promise<{ count: number }>

export function createGameState(): TicTacToeState {
  return {
    board: Array(9).fill(null),
    players: { X: null, O: null },
    currentTurn: 'X',
    status: 'waiting',
    winner: null,
    version: 2,
    revision: 0,
    matchId: null,
    rematch: null,
  }
}

export function parseGameState(value: string | null): TicTacToeState | null {
  if (value === null) return null

  let candidate: unknown
  try {
    candidate = JSON.parse(value)
  } catch {
    return null
  }

  if (!candidate || typeof candidate !== 'object') return null

  const state = candidate as Record<string, unknown>
  const board = state.board
  const players = state.players
  const rematch = state.rematch
  const status = state.status
  const winner = state.winner
  const playerRecord = players && typeof players === 'object'
    ? players as Record<string, unknown>
    : null
  const validPlayer = (player: unknown) =>
    player === null || typeof player === 'string'

  if (
    state.version !== 2 ||
    (state.revision !== undefined &&
      (!Number.isSafeInteger(state.revision) || (state.revision as number) < 0)) ||
    !Array.isArray(board) ||
    board.length !== 9 ||
    !board.every((cell) => cell === null || cell === 'X' || cell === 'O') ||
    !players || typeof players !== 'object' ||
    !validPlayer((players as Record<string, unknown>).X) ||
    !validPlayer((players as Record<string, unknown>).O) ||
    (state.currentTurn !== 'X' && state.currentTurn !== 'O') ||
    !['waiting', 'playing', 'won', 'draw'].includes(String(status)) ||
    (winner !== null && winner !== 'X' && winner !== 'O') ||
    (['playing', 'won', 'draw'].includes(String(status)) && (
      typeof playerRecord?.X !== 'string' ||
      typeof playerRecord?.O !== 'string' ||
      playerRecord.X === playerRecord.O
    )) ||
    (status === 'won' && winner !== 'X' && winner !== 'O') ||
    (status !== 'won' && winner !== null) ||
    (state.matchId !== undefined && state.matchId !== null && typeof state.matchId !== 'string') ||
    (rematch !== undefined && rematch !== null && (
      typeof rematch !== 'object' ||
      !['pending', 'accepted', 'declined'].includes(String((rematch as Record<string, unknown>).status)) ||
      typeof (rematch as Record<string, unknown>).requestedBy !== 'string' ||
      !((rematch as Record<string, unknown>).decidedBy === null || typeof (rematch as Record<string, unknown>).decidedBy === 'string')
    ))
  ) {
    return null
  }

  return {
    ...state,
    revision: typeof state.revision === 'number' ? state.revision : 0,
    matchId: typeof state.matchId === 'string' ? state.matchId : null,
    rematch: rematch && typeof rematch === 'object' ? rematch as RematchState : null,
  } as unknown as TicTacToeState
}

export function serializeGameState(state: TicTacToeState): string {
  return JSON.stringify(state)
}

export function requestRematch(
  previous: TicTacToeState,
  userId: string,
  matchId: string,
): TicTacToeState | null {
  if (
    (previous.status !== 'won' && previous.status !== 'draw') ||
    ![previous.players.X, previous.players.O].includes(userId) ||
    previous.rematch?.status === 'pending'
  ) return null

  return {
    ...previous,
    matchId,
    revision: previous.revision + 1,
    rematch: { status: 'pending', requestedBy: userId, decidedBy: null },
  }
}

export function respondToRematch(
  previous: TicTacToeState,
  userId: string,
  accept: boolean,
  nextMatchId: string,
): TicTacToeState | null {
  if (
    (previous.status !== 'won' && previous.status !== 'draw') ||
    previous.rematch?.status !== 'pending' ||
    previous.rematch.requestedBy === userId ||
    ![previous.players.X, previous.players.O].includes(userId) ||
    !previous.players.X ||
    !previous.players.O
  ) return null

  if (!accept) {
    return {
      ...previous,
      revision: previous.revision + 1,
      rematch: { ...previous.rematch, status: 'declined', decidedBy: userId },
    }
  }

  return {
    board: Array(9).fill(null),
    players: { X: previous.players.O, O: previous.players.X },
    currentTurn: 'X',
    status: 'playing',
    winner: null,
    version: 2,
    revision: previous.revision + 1,
    matchId: nextMatchId,
    rematch: {
      status: 'accepted',
      requestedBy: previous.rematch.requestedBy,
      decidedBy: userId,
    },
  }
}

export function startFirstMatch(
  previous: TicTacToeState | null,
  firstMemberId: string,
  secondMemberId: string,
  matchId: string,
): TicTacToeState {
  const previousStarter = previous?.players.X ?? null
  const nextStarter = previousStarter === firstMemberId ? secondMemberId : firstMemberId
  const otherPlayer = nextStarter === firstMemberId ? secondMemberId : firstMemberId

  return {
    board: Array(9).fill(null),
    version: 2,
    revision: (previous?.revision ?? 0) + 1,
    matchId,
    rematch: null,
    players: { X: nextStarter, O: otherPlayer },
    currentTurn: 'X',
    status: 'playing',
    winner: null,
  }
}

export async function compareAndSetGameState(
  roomId: string,
  previousValue: string | null,
  nextState: TicTacToeState,
  updateMany: GameStateCompareAndSet,
): Promise<boolean> {
  const result = await updateMany({
    where: { id: roomId, gameState: previousValue },
    data: { gameState: serializeGameState(nextState) },
  })

  return result.count === 1
}

export function getGameWinner(board: ('X' | 'O' | null)[]): 'X' | 'O' | null {
  const lines = [
    [0, 1, 2], [3, 4, 5], [6, 7, 8],
    [0, 3, 6], [1, 4, 7], [2, 5, 8],
    [0, 4, 8], [2, 4, 6],
  ]

  for (const [a, b, c] of lines) {
    if (board[a] && board[a] === board[b] && board[a] === board[c]) {
      return board[a]
    }
  }
  return null
}
