import { randomUUID } from 'node:crypto'

export type RpsChoice = 'rock' | 'paper' | 'scissors'
export type RpsPlayerSlot = 'A' | 'B'

export type RpsGameState = {
  version: 1
  revision: number
  matchId: string
  players: {
    A: string | null
    B: string | null
  }
  choices: {
    A: RpsChoice | null
    B: RpsChoice | null
  }
  scores: {
    A: number
    B: number
  }
  round: number
  lastRound: {
    choices: {
      A: RpsChoice
      B: RpsChoice
    }
    winner: RpsPlayerSlot | 'draw'
  } | null
  status: 'waiting' | 'playing' | 'finished'
  matchWinner: RpsPlayerSlot | null
  rematchRequestedBy: string | null
}

export function createRpsGameState(
  playerA: string | null = null,
  playerB: string | null = null,
): RpsGameState {
  return {
    version: 1,
    revision: 0,
    matchId: randomUUID(),
    players: { A: playerA, B: playerB },
    choices: { A: null, B: null },
    scores: { A: 0, B: 0 },
    round: 1,
    lastRound: null,
    status: playerA && playerB ? 'playing' : 'waiting',
    matchWinner: null,
    rematchRequestedBy: null,
  }
}

export function parseRpsGameState(value: string | null): RpsGameState | null {
  if (!value) return null

  try {
    const parsed = JSON.parse(value) as RpsGameState

    if (
      parsed.version !== 1 ||
      !parsed.players ||
      !parsed.choices ||
      !parsed.scores ||
      !['waiting', 'playing', 'finished'].includes(parsed.status) ||
      !Number.isInteger(parsed.revision) ||
      !Number.isInteger(parsed.round)
    ) {
      return null
    }

    return parsed
  } catch {
    return null
  }
}

export function serializeRpsGameState(state: RpsGameState): string {
  return JSON.stringify(state)
}

export function getRpsWinner(
  choiceA: RpsChoice,
  choiceB: RpsChoice,
): RpsPlayerSlot | 'draw' {
  if (choiceA === choiceB) return 'draw'

  if (
    (choiceA === 'rock' && choiceB === 'scissors') ||
    (choiceA === 'paper' && choiceB === 'rock') ||
    (choiceA === 'scissors' && choiceB === 'paper')
  ) {
    return 'A'
  }

  return 'B'
}

export function submitRpsChoice(
  state: RpsGameState,
  userId: string,
  choice: RpsChoice,
): RpsGameState {
  if (!['rock', 'paper', 'scissors'].includes(choice)) {
    throw new Error('Invalid choice.')
  }

  if (state.status !== 'playing') {
    throw new Error('There is no active round.')
  }

  const slot = state.players.A === userId
    ? 'A'
    : state.players.B === userId
      ? 'B'
      : null

  if (!slot) throw new Error('You are not a player in this match.')
  if (state.choices[slot]) throw new Error('You have already submitted your choice.')

  const next: RpsGameState = {
    ...state,
    choices: { ...state.choices, [slot]: choice },
    revision: state.revision + 1,
  }

  if (!next.choices.A || !next.choices.B) return next

  const choiceA = next.choices.A
  const choiceB = next.choices.B
  const winner = getRpsWinner(choiceA, choiceB)

  const scores = { ...next.scores }

  if (winner !== 'draw') scores[winner] += 1

  const matchWinner =
    scores.A >= 2 ? 'A' :
    scores.B >= 2 ? 'B' :
    null

  return {
    ...next,
    scores,
    lastRound: {
      choices: { A: choiceA, B: choiceB },
      winner,
    },
    status: matchWinner ? 'finished' : 'playing',
    matchWinner,
    revision: next.revision + 1,
  }
}

export function startNextRpsRound(state: RpsGameState): RpsGameState {
  if (state.status !== 'playing' || !state.lastRound) {
    throw new Error('The current round is not complete.')
  }

  return {
    ...state,
    choices: { A: null, B: null },
    lastRound: null,
    round: state.round + 1,
    revision: state.revision + 1,
  }
}

export function requestRpsRematch(
  state: RpsGameState,
  userId: string,
): RpsGameState {
  if (state.status !== 'finished') {
    throw new Error('The match is not finished.')
  }

  if (!Object.values(state.players).includes(userId)) {
    throw new Error('You are not a player in this match.')
  }

  return {
    ...state,
    rematchRequestedBy: userId,
    revision: state.revision + 1,
  }
}

export function respondToRpsRematch(
  state: RpsGameState,
  userId: string,
  accepted: boolean,
): RpsGameState {
  if (state.status !== 'finished' || !state.rematchRequestedBy) {
    throw new Error('There is no rematch request.')
  }

  if (!Object.values(state.players).includes(userId)) {
    throw new Error('You are not a player in this match.')
  }

  if (state.rematchRequestedBy === userId) {
    throw new Error('You cannot respond to your own rematch request.')
  }

  if (!accepted) {
    return {
      ...state,
      rematchRequestedBy: null,
      revision: state.revision + 1,
    }
  }

  return {
    ...createRpsGameState(state.players.A, state.players.B),
    revision: state.revision + 1,
  }
}