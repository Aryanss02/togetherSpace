import { randomUUID } from 'node:crypto'

export type HangmanPlayer = 'A' | 'B'
export type HangmanStatus = 'waiting' | 'setting' | 'playing' | 'won' | 'lost'

export type HangmanGameState = {
  version: 1
  revision: number
  matchId: string
  players: { A: string | null; B: string | null }
  word: string | null
  guessedLetters: string[]
  wrongGuesses: string[]
  attemptsLeft: number
  status: HangmanStatus
  winner: HangmanPlayer | null
  rematchRequestedBy: HangmanPlayer | null
}

export function createHangmanGameState(): HangmanGameState {
  return {
    version: 1,
    revision: 0,
    matchId: randomUUID(),
    players: { A: null, B: null },
    word: null,
    guessedLetters: [],
    wrongGuesses: [],
    attemptsLeft: 6,
    status: 'waiting',
    winner: null,
    rematchRequestedBy: null,
  }
}

export function parseHangmanGameState(value: string | null): HangmanGameState | null {
  if (!value) return null
  try {
    const state = JSON.parse(value) as HangmanGameState
    if (
      state.version !== 1 ||
      !state.players ||
      !Array.isArray(state.guessedLetters) ||
      !Array.isArray(state.wrongGuesses) ||
      !['waiting', 'setting', 'playing', 'won', 'lost'].includes(state.status)
    ) return null
    return state
  } catch {
    return null
  }
}

export function serializeHangmanGameState(state: HangmanGameState): string {
  return JSON.stringify(state)
}

export function startHangmanMatch(
  state: HangmanGameState,
  starterId: string,
  opponentId: string,
): HangmanGameState {
  if (state.status !== 'waiting') throw new Error('A Hangman match is already active.')
  if (!starterId || !opponentId || starterId === opponentId) {
    throw new Error('Choose a valid opponent.')
  }

  return {
    ...createHangmanGameState(),
    players: { A: starterId, B: opponentId },
    status: 'setting',
    revision: state.revision + 1,
  }
}

export function setHangmanWord(
  state: HangmanGameState,
  userId: string,
  input: string,
): HangmanGameState {
  if (state.status !== 'setting' || state.players.A !== userId) {
    throw new Error('Only the word setter can choose the secret word.')
  }

  const word = input.trim().toUpperCase()
  if (!/^[A-Z]{3,16}$/.test(word)) {
    throw new Error('Enter a word containing 3–16 English letters only.')
  }

  return {
    ...state,
    word,
    status: 'playing',
    revision: state.revision + 1,
  }
}

export function guessHangmanLetter(
  state: HangmanGameState,
  userId: string,
  input: string,
): HangmanGameState {
  if (state.status !== 'playing' || state.players.B !== userId || !state.word) {
    throw new Error('You cannot guess right now.')
  }

  const letter = input.trim().toUpperCase()
  if (!/^[A-Z]$/.test(letter)) throw new Error('Choose one English letter.')
  if (state.guessedLetters.includes(letter)) throw new Error('That letter was already guessed.')

  const guessedLetters = [...state.guessedLetters, letter]
  const correct = state.word.includes(letter)
  const wrongGuesses = correct ? state.wrongGuesses : [...state.wrongGuesses, letter]
  const attemptsLeft = correct ? state.attemptsLeft : state.attemptsLeft - 1
  const won = [...state.word].every(char => guessedLetters.includes(char))
  const lost = attemptsLeft <= 0

  return {
    ...state,
    guessedLetters,
    wrongGuesses,
    attemptsLeft,
    status: won ? 'won' : lost ? 'lost' : 'playing',
    winner: won ? 'B' : lost ? 'A' : null,
    revision: state.revision + 1,
    rematchRequestedBy: null,
  }
}

export function requestHangmanRematch(
  state: HangmanGameState,
  userId: string,
): HangmanGameState {
  if (!['won', 'lost'].includes(state.status)) {
    throw new Error('The match is not finished.')
  }

  const player: HangmanPlayer | null =
    state.players.A === userId ? 'A' :
    state.players.B === userId ? 'B' : null

  if (!player) throw new Error('You are not a player in this match.')
  if (state.rematchRequestedBy) throw new Error('A rematch request is already pending.')

  return {
    ...state,
    rematchRequestedBy: player,
    revision: state.revision + 1,
  }
}

export function respondHangmanRematch(
  state: HangmanGameState,
  userId: string,
  approved: boolean,
): HangmanGameState {
  if (!state.rematchRequestedBy) throw new Error('No rematch request is pending.')

  const requester = state.rematchRequestedBy
  const responderId = state.players[requester === 'A' ? 'B' : 'A']
  if (responderId !== userId) throw new Error('Only the other player can respond.')

  if (!approved) {
    return { ...state, rematchRequestedBy: null, revision: state.revision + 1 }
  }

  return {
    ...createHangmanGameState(),
    players: { A: state.players.B, B: state.players.A },
    status: 'setting',
    revision: state.revision + 1,
  }
}
