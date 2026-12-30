import { randomInt } from 'node:crypto'

export const IMAGE_PUZZLE_PIECE_COUNTS = [
  50, 60, 70, 80, 90, 100, 110, 120, 130,
  140, 150, 160, 170, 180, 190, 200, 210,
  220, 230, 240, 250, 260, 270, 280, 290, 300,
] as const

export type ImagePuzzlePieceCount =
  typeof IMAGE_PUZZLE_PIECE_COUNTS[number]

export type ImagePuzzlePiecePosition = {
  x: number
  y: number
  by: string
}

export type ImagePuzzleRematch = {
  status: 'pending' | 'declined'
  requestedBy: string
  decidedBy: string | null
}

export type ImagePuzzleGameState = {
  version: 2
  revision: number
  status: 'waiting' | 'playing' | 'completed'
  pieceCount: ImagePuzzlePieceCount
  rows: number
  columns: number
  playerIds: {
    A: string
    B: string | null
  }
  scores: {
    A: number
    B: number
  }
  shuffledPieceIds: number[]
  placedBy: Record<string, string>
  positions: Record<string, ImagePuzzlePiecePosition>
  rematch: ImagePuzzleRematch | null
}

export function isImagePuzzlePieceCount(
  value: unknown,
): value is ImagePuzzlePieceCount {
  return IMAGE_PUZZLE_PIECE_COUNTS.some((count) => count === value)
}

function shufflePieces(count: number): number[] {
  const pieces = Array.from({ length: count }, (_, index) => index)

  for (let i = pieces.length - 1; i > 0; i--) {
    const j = randomInt(i + 1)
    ;[pieces[i], pieces[j]] = [pieces[j], pieces[i]]
  }

  return pieces
}

export function getImagePuzzleTargetCenter(
  pieceId: number,
  rows: number,
  columns: number,
) {
  const row = Math.floor(pieceId / columns)
  const column = pieceId % columns

  return {
    x: (column + 0.5) / columns,
    y: (row + 0.5) / rows,
  }
}

export function createImagePuzzleGameState(input: {
  pieceCount: ImagePuzzlePieceCount
  rows: number
  columns: number
  playerAId: string
  playerBId: string | null
}): ImagePuzzleGameState {
  if (
    !input.playerAId ||
    input.playerBId === input.playerAId ||
    !Number.isSafeInteger(input.rows) ||
    !Number.isSafeInteger(input.columns) ||
    input.rows < 1 ||
    input.columns < 1 ||
    input.rows * input.columns !== input.pieceCount
  ) {
    throw new Error('Invalid image puzzle configuration.')
  }

  return {
    version: 2,
    revision: 0,
    status: input.playerBId ? 'playing' : 'waiting',
    pieceCount: input.pieceCount,
    rows: input.rows,
    columns: input.columns,
    playerIds: {
      A: input.playerAId,
      B: input.playerBId,
    },
    scores: {
      A: 0,
      B: 0,
    },
    shuffledPieceIds: shufflePieces(input.pieceCount),
    placedBy: {},
    positions: {},
    rematch: null,
  }
}

export function parseImagePuzzleGameState(
  raw: string | null,
): ImagePuzzleGameState | null {
  if (!raw) return null

  try {
    const parsed = JSON.parse(raw) as Record<string, any>

    if (
      !parsed ||
      (parsed.version !== 1 && parsed.version !== 2) ||
      !Number.isSafeInteger(parsed.revision) ||
      parsed.revision < 0 ||
      !['waiting', 'playing', 'completed'].includes(parsed.status) ||
      !isImagePuzzlePieceCount(parsed.pieceCount) ||
      !Number.isSafeInteger(parsed.rows) ||
      !Number.isSafeInteger(parsed.columns) ||
      parsed.rows < 1 ||
      parsed.columns < 1 ||
      parsed.rows * parsed.columns !== parsed.pieceCount ||
      !parsed.playerIds ||
      typeof parsed.playerIds.A !== 'string' ||
      !parsed.playerIds.A ||
      (parsed.playerIds.B !== null &&
        (typeof parsed.playerIds.B !== 'string' ||
          parsed.playerIds.B === parsed.playerIds.A)) ||
      !parsed.scores ||
      !Number.isSafeInteger(parsed.scores.A) ||
      !Number.isSafeInteger(parsed.scores.B) ||
      !Array.isArray(parsed.shuffledPieceIds) ||
      parsed.shuffledPieceIds.length !== parsed.pieceCount ||
      !parsed.placedBy ||
      typeof parsed.placedBy !== 'object' ||
      Array.isArray(parsed.placedBy)
    ) {
      return null
    }

    const uniquePieces = new Set(parsed.shuffledPieceIds)

    if (
      uniquePieces.size !== parsed.pieceCount ||
      parsed.shuffledPieceIds.some(
        (id: unknown) =>
          !Number.isSafeInteger(id) ||
          (id as number) < 0 ||
          (id as number) >= parsed.pieceCount,
      )
    ) {
      return null
    }

    const placements = Object.entries(parsed.placedBy) as [string, string][]

    if (
      placements.length > parsed.pieceCount ||
      placements.some(([id, playerId]) =>
        !/^\d+$/.test(id) ||
        Number(id) < 0 ||
        Number(id) >= parsed.pieceCount ||
        (playerId !== parsed.playerIds.A &&
          playerId !== parsed.playerIds.B)
      )
    ) {
      return null
    }

    const positions: Record<string, ImagePuzzlePiecePosition> =
      parsed.positions && typeof parsed.positions === 'object'
        ? { ...parsed.positions }
        : {}

    // Upgrade previously completed version-1 placements.
    for (const [id, playerId] of placements) {
      if (!positions[id] && parsed.version === 1) {
        const target = getImagePuzzleTargetCenter(
          Number(id),
          parsed.rows,
          parsed.columns,
        )

        positions[id] = {
          ...target,
          by: playerId,
        }
      }
    }

    const positionEntries = Object.entries(positions)

    if (
      (parsed.version === 2 &&
        (!parsed.positions ||
          typeof parsed.positions !== 'object' ||
          Array.isArray(parsed.positions))) ||
      positionEntries.length > parsed.pieceCount ||
      positionEntries.some(([id, position]) =>
        !/^\d+$/.test(id) ||
        Number(id) < 0 ||
        Number(id) >= parsed.pieceCount ||
        !position ||
        !Number.isFinite(position.x) ||
        !Number.isFinite(position.y) ||
        position.x < 0 ||
        position.x > 1 ||
        position.y < 0 ||
        position.y > 1 ||
        (position.by !== parsed.playerIds.A &&
          position.by !== parsed.playerIds.B)
      ) ||
      placements.some(([id, playerId]) =>
        !positions[id] || positions[id].by !== playerId
      )
    ) {
      return null
    }

    const rematch = parsed.rematch ?? null

    if (
      rematch !== null &&
      (
        typeof rematch !== 'object' ||
        Array.isArray(rematch) ||
        !['pending', 'declined'].includes(rematch.status) ||
        (rematch.requestedBy !== parsed.playerIds.A &&
          rematch.requestedBy !== parsed.playerIds.B) ||
        (rematch.status === 'pending' &&
          rematch.decidedBy !== null) ||
        (rematch.status === 'declined' &&
          (
            rematch.decidedBy === null ||
            rematch.decidedBy === rematch.requestedBy ||
            (rematch.decidedBy !== parsed.playerIds.A &&
              rematch.decidedBy !== parsed.playerIds.B)
          ))
      )
    ) {
      return null
    }

    const scoreA = placements.filter(
      ([, id]) => id === parsed.playerIds.A,
    ).length

    const scoreB = placements.filter(
      ([, id]) => id === parsed.playerIds.B,
    ).length

    if (
      scoreA !== parsed.scores.A ||
      scoreB !== parsed.scores.B
    ) {
      return null
    }

    return {
      ...parsed,
      version: 2,
      positions,
      rematch,
    } as ImagePuzzleGameState
  } catch {
    return null
  }
}

export function serializeImagePuzzleGameState(
  state: ImagePuzzleGameState,
): string {
  return JSON.stringify(state)
}

export function joinImagePuzzleGame(
  state: ImagePuzzleGameState,
  userId: string,
): ImagePuzzleGameState {
  if (
    state.playerIds.A === userId ||
    state.playerIds.B === userId ||
    state.playerIds.B !== null ||
    state.status !== 'waiting'
  ) {
    return state
  }

  return {
    ...state,
    revision: state.revision + 1,
    status: 'playing',
    playerIds: {
      ...state.playerIds,
      B: userId,
    },
  }
}

export type ImagePuzzleRematchOutcome =
  | 'requested'
  | 'accepted'
  | 'declined'
  | 'already-pending'
  | 'no-request'
  | 'cannot-respond'
  | 'not-player'
  | 'not-ready'

export function requestImagePuzzleRematch(
  state: ImagePuzzleGameState,
  userId: string,
): {
  state: ImagePuzzleGameState
  outcome: ImagePuzzleRematchOutcome
} {
  const isPlayer =
    state.playerIds.A === userId ||
    state.playerIds.B === userId

  if (!isPlayer) {
    return { state, outcome: 'not-player' }
  }

  if (!state.playerIds.B || state.status === 'waiting') {
    return { state, outcome: 'not-ready' }
  }

  if (state.rematch?.status === 'pending') {
    return { state, outcome: 'already-pending' }
  }

  return {
    outcome: 'requested',
    state: {
      ...state,
      revision: state.revision + 1,
      rematch: {
        status: 'pending',
        requestedBy: userId,
        decidedBy: null,
      },
    },
  }
}

export function respondImagePuzzleRematch(
  state: ImagePuzzleGameState,
  userId: string,
  accept: boolean,
): {
  state: ImagePuzzleGameState
  outcome: ImagePuzzleRematchOutcome
} {
  const isPlayer =
    state.playerIds.A === userId ||
    state.playerIds.B === userId

  if (!isPlayer) {
    return { state, outcome: 'not-player' }
  }

  if (!state.rematch || state.rematch.status !== 'pending') {
    return { state, outcome: 'no-request' }
  }

  if (state.rematch.requestedBy === userId) {
    return { state, outcome: 'cannot-respond' }
  }

  if (!accept) {
    return {
      outcome: 'declined',
      state: {
        ...state,
        revision: state.revision + 1,
        rematch: {
          ...state.rematch,
          status: 'declined',
          decidedBy: userId,
        },
      },
    }
  }

  return {
    outcome: 'accepted',
    state: {
      ...state,
      revision: state.revision + 1,
      status: 'playing',
      scores: {
        A: 0,
        B: 0,
      },
      shuffledPieceIds: shufflePieces(state.pieceCount),
      placedBy: {},
      positions: {},
      rematch: null,
    },
  }
}

export type ImagePuzzlePlacementOutcome =
  | 'moved'
  | 'placed'
  | 'already-placed'
  | 'not-player'
  | 'not-ready'
  | 'invalid-piece'
  | 'invalid-position'

export function placeImagePuzzlePiece(
  state: ImagePuzzleGameState,
  userId: string,
  pieceId: number,
  x: number,
  y: number,
): {
  state: ImagePuzzleGameState
  outcome: ImagePuzzlePlacementOutcome
} {
  const slot =
    state.playerIds.A === userId
      ? 'A'
      : state.playerIds.B === userId
        ? 'B'
        : null

  if (!slot) return { state, outcome: 'not-player' }
  if (state.status !== 'playing') return { state, outcome: 'not-ready' }

  if (
    !Number.isSafeInteger(pieceId) ||
    pieceId < 0 ||
    pieceId >= state.pieceCount ||
    !state.shuffledPieceIds.includes(pieceId)
  ) {
    return { state, outcome: 'invalid-piece' }
  }

  if (state.placedBy[String(pieceId)]) {
    return { state, outcome: 'already-placed' }
  }

  if (
    !Number.isFinite(x) ||
    !Number.isFinite(y) ||
    x < 0 || x > 1 ||
    y < 0 || y > 1
  ) {
    return { state, outcome: 'invalid-position' }
  }

  const target = getImagePuzzleTargetCenter(
    pieceId,
    state.rows,
    state.columns,
  )

  const isCorrect =
    Math.abs(x - target.x) <= 0.30 / state.columns &&
    Math.abs(y - target.y) <= 0.30 / state.rows

  const positions = {
    ...state.positions,
    [String(pieceId)]: {
      x: isCorrect ? target.x : x,
      y: isCorrect ? target.y : y,
      by: userId,
    },
  }

  if (!isCorrect) {
    return {
      outcome: 'moved',
      state: {
        ...state,
        revision: state.revision + 1,
        positions,
      },
    }
  }

  const placedBy = {
    ...state.placedBy,
    [String(pieceId)]: userId,
  }

  const scores = {
    ...state.scores,
    [slot]: state.scores[slot] + 1,
  }

  const completed =
    Object.keys(placedBy).length === state.pieceCount

  return {
    outcome: 'placed',
    state: {
      ...state,
      revision: state.revision + 1,
      status: completed ? 'completed' : 'playing',
      scores,
      placedBy,
      positions,
    },
  }
}