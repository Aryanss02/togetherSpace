
import { randomUUID } from 'node:crypto'

export type DrawGuessStatus = 'waiting' | 'choosing' | 'drawing' | 'finished'

export type DrawGuessPlayer = {
  userId: string
  score: number
}

export type DrawGuessPoint = {
  x: number
  y: number
}

export type DrawGuessStroke = {
  id: string
  userId: string
  color: string
  width: number
  mode?: 'draw' | 'erase'
  points: DrawGuessPoint[]
}

export type DrawGuessGameState = {
  version: 1
  revision: number
  matchId: string
  players: DrawGuessPlayer[]
  currentTurnIndex: number
  round: number
  status: DrawGuessStatus
  wordChoices: string[]
  usedWords: string[]
  secretWord: string | null
  wordLength: number | null
  hintedPositions: number[]
  stopRequests: string[]
  deadline: number | null
  strokes: DrawGuessStroke[]
  lastRoundResult: {
    word: string
    guessedBy: string | null
  } | null
}

export type PublicDrawGuessState = Omit<
  DrawGuessGameState,
  'secretWord' | 'wordChoices' | 'usedWords'
> & {
  secretWord?: string
  hintedLetters?: { position: number; letter: string }[]
  wordChoices?: string[]
}

export const DRAW_GUESS_TURN_MS = 120_000
export const DRAW_GUESS_MIN_PLAYERS = 2
export const DRAW_GUESS_MAX_PLAYERS = 6

const WORD_SETS = [
  ['elephant', 'rainbow', 'airplane'],
  ['waterfall', 'guitar', 'butterfly'],
  ['volcano', 'popcorn', 'spaceship'],
  ['penguin', 'lighthouse', 'basketball'],
  ['hamburger', 'telescope', 'helicopter'],
  ['snowman', 'treasure', 'dinosaur'],
  ['castle', 'pineapple', 'fireworks'],
  ['octopus', 'sunglasses', 'toothbrush'],
  ['submarine', 'watermelon', 'crocodile'],
  ['windmill', 'astronaut', 'chocolate'],
]

export function createDrawGuessGameState(): DrawGuessGameState {
  return {
    version: 1,
    revision: 0,
    matchId: randomUUID(),
    players: [],
    currentTurnIndex: 0,
    round: 0,
    status: 'waiting',
    wordChoices: [],
    usedWords: [],
    secretWord: null,
    wordLength: null,
    hintedPositions: [],
    stopRequests: [],
    deadline: null,
    strokes: [],
    lastRoundResult: null,
  }
}

export function parseDrawGuessGameState(
  value: string | null,
): DrawGuessGameState | null {
  if (!value) return null

  try {
    const parsed = JSON.parse(value) as Partial<DrawGuessGameState>

    if (
      parsed.version !== 1 ||
      !Array.isArray(parsed.players) ||
      parsed.players.length > DRAW_GUESS_MAX_PLAYERS ||
      !Array.isArray(parsed.wordChoices) ||
      !Array.isArray(parsed.strokes) ||
      !['waiting', 'choosing', 'drawing', 'finished'].includes(
        parsed.status ?? '',
      )
    ) {
      return null
    }

    return {
      ...parsed,
      players: parsed.players,
      wordChoices: parsed.wordChoices,
      usedWords: Array.isArray(parsed.usedWords) ? parsed.usedWords : [],
      strokes: parsed.strokes,
      wordLength:
        typeof parsed.wordLength === 'number'
          ? parsed.wordLength
          : parsed.secretWord?.length ?? null,
      hintedPositions: Array.isArray(parsed.hintedPositions)
        ? parsed.hintedPositions
        : [],
      stopRequests: Array.isArray(parsed.stopRequests)
        ? parsed.stopRequests
        : [],
      lastRoundResult: parsed.lastRoundResult ?? null,
      deadline: parsed.deadline ?? null,
      secretWord: parsed.secretWord ?? null,
      currentTurnIndex: parsed.currentTurnIndex ?? 0,
      round: parsed.round ?? 0,
      revision: parsed.revision ?? 0,
      matchId: parsed.matchId ?? randomUUID(),
      status: parsed.status ?? 'waiting',
      version: 1,
    } as DrawGuessGameState
  } catch {
    return null
  }
}

export function serializeDrawGuessGameState(
  state: DrawGuessGameState,
): string {
  return JSON.stringify(state)
}

export function toPublicDrawGuessState(
  state: DrawGuessGameState,
): PublicDrawGuessState {
  const { secretWord, wordChoices, ...publicState } = state

  return {
    ...publicState,
    hintedLetters:
      state.status === 'drawing' && secretWord
        ? state.hintedPositions.map(position => ({
            position,
            letter: secretWord[position],
          }))
        : [],
    ...(state.status === 'finished' && secretWord
      ? { secretWord }
      : {}),
  }
}

export function toPrivateDrawGuessState(
  state: DrawGuessGameState,
  userId: string,
): PublicDrawGuessState {
  const isDrawer =
    state.players[state.currentTurnIndex]?.userId === userId

  return {
    ...toPublicDrawGuessState(state),
    ...(isDrawer && state.status === 'choosing'
      ? { wordChoices: [...state.wordChoices] }
      : {}),
    ...(isDrawer && state.status === 'drawing' && state.secretWord
      ? { secretWord: state.secretWord }
      : {}),
  }
}

export function startDrawGuessGame(
  state: DrawGuessGameState,
  playerIds: string[],
): DrawGuessGameState {
  if (state.status !== 'waiting' && state.status !== 'finished') {
    throw new Error('A Draw & Guess game is already active.')
  }

  const uniqueIds = [...new Set(playerIds)]

  if (
    uniqueIds.length < DRAW_GUESS_MIN_PLAYERS ||
    uniqueIds.length > DRAW_GUESS_MAX_PLAYERS ||
    uniqueIds.some(id => !id)
  ) {
    throw new Error('Draw & Guess requires 2â€“6 unique players.')
  }

  return {
    ...createDrawGuessGameState(),
    matchId: randomUUID(),
    players: uniqueIds.map(userId => ({ userId, score: 0 })),
    currentTurnIndex: 0,
    round: 1,
    status: 'choosing',
    wordChoices: chooseWordChoices([]),
    usedWords: [],
    revision: state.revision + 1,
  }
}

function chooseWordChoices(
  usedWords: string[],
  previousWord?: string | null,
): string[] {
  const used = new Set(usedWords.map(word => word.toLowerCase()))
  const previous = previousWord?.toLowerCase()
  let available = WORD_SETS.flat().filter(
    word => !used.has(word.toLowerCase()) && word.toLowerCase() !== previous,
  )

  // When the pool is nearly exhausted, start a fresh cycle but never repeat
  // the word from the immediately preceding turn.
  if (available.length < 3) {
    available = WORD_SETS.flat().filter(
      word => word.toLowerCase() !== previous,
    )
  }

  const choices: string[] = []
  while (choices.length < 3 && available.length > 0) {
    const index = Math.floor(Math.random() * available.length)
    choices.push(available.splice(index, 1)[0])
  }
  return choices
}

export function selectDrawGuessWord(
  state: DrawGuessGameState,
  userId: string,
  word: string,
  now = Date.now(),
): DrawGuessGameState {
  if (state.status !== 'choosing') {
    throw new Error('The game is not waiting for a word choice.')
  }

  if (state.players[state.currentTurnIndex]?.userId !== userId) {
    throw new Error('Only the current drawer can choose a word.')
  }

  const selected = state.wordChoices.find(
    choice => choice.toLowerCase() === word.trim().toLowerCase(),
  )

  if (!selected) {
    throw new Error('Choose one of the three offered words.')
  }

  return {
    ...state,
    status: 'drawing',
    secretWord: selected,
    usedWords: [...(state.usedWords ?? []), selected],
    wordLength: selected.length,
    wordChoices: [],
    deadline: now + DRAW_GUESS_TURN_MS,
    hintedPositions: [],
    strokes: [],
    lastRoundResult: null,
    revision: state.revision + 1,
  }
}

export function addDrawGuessStroke(
  state: DrawGuessGameState,
  userId: string,
  input: Omit<DrawGuessStroke, 'id' | 'userId'>,
): DrawGuessGameState {
  if (state.status !== 'drawing') {
    throw new Error('There is no active drawing turn.')
  }

  if (state.players[state.currentTurnIndex]?.userId !== userId) {
    throw new Error('Only the current drawer can draw.')
  }

  if (
    !Array.isArray(input.points) ||
    input.points.length < 1 ||
    input.points.length > 250 ||
    input.points.some(point =>
      !Number.isFinite(point.x) ||
      !Number.isFinite(point.y) ||
      point.x < 0 ||
      point.x > 1 ||
      point.y < 0 ||
      point.y > 1
    ) ||
    (input.mode !== undefined &&
      input.mode !== 'draw' &&
      input.mode !== 'erase') ||
    typeof input.color !== 'string' ||
    !/^#[0-9a-fA-F]{6}$/.test(input.color) ||
    !Number.isFinite(input.width) ||
    input.width < 1 ||
    input.width > 30
  ) {
    throw new Error('Invalid drawing stroke.')
  }

  if (state.strokes.length >= 500) {
    throw new Error('The drawing has reached its stroke limit.')
  }

  return {
    ...state,
    strokes: [
      ...state.strokes,
      {
        ...input,
        id: randomUUID(),
        userId,
        points: input.points.map(point => ({ ...point })),
      },
    ],
    revision: state.revision + 1,
  }
}

export function undoLastDrawGuessStroke(
  state: DrawGuessGameState,
  userId: string,
): DrawGuessGameState {
  if (state.status !== 'drawing') {
    throw new Error('There is no active drawing turn.')
  }
  if (state.players[state.currentTurnIndex]?.userId !== userId) {
    throw new Error('Only the current drawer can undo a stroke.')
  }
  if (state.strokes.length === 0) {
    return state
  }
  return {
    ...state,
    strokes: state.strokes.slice(0, -1),
    revision: state.revision + 1,
  }
}

export function revealDrawGuessHint(
  state: DrawGuessGameState,
  now = Date.now(),
): DrawGuessGameState {
  if (
    state.status !== 'drawing' ||
    !state.secretWord ||
    !state.deadline
  ) {
    return state
  }

  const elapsed = now - (state.deadline - DRAW_GUESS_TURN_MS)

  const requiredHints =
    elapsed >= 90_000 ? 2 : elapsed >= 60_000 ? 1 : 0

  if (requiredHints <= state.hintedPositions.length) {
    return state
  }

  const availablePositions = Array.from(
    { length: state.secretWord.length },
    (_, index) => index,
  ).filter(index => !state.hintedPositions.includes(index))

  const nextHints = [...state.hintedPositions]

  while (
    nextHints.length < requiredHints &&
    availablePositions.length > 0
  ) {
    const randomIndex = Math.floor(
      Math.random() * availablePositions.length,
    )

    nextHints.push(availablePositions.splice(randomIndex, 1)[0])
  }

  return {
    ...state,
    hintedPositions: nextHints.sort((a, b) => a - b),
    revision: state.revision + 1,
  }
}

export function guessDrawGuessWord(
  state: DrawGuessGameState,
  userId: string,
  input: string,
  now = Date.now(),
): DrawGuessGameState {
  if (state.status !== 'drawing' || !state.secretWord || !state.deadline) {
    throw new Error('There is no active guessing round.')
  }

  if (now >= state.deadline) {
    throw new Error('Time is up.')
  }

  const drawer = state.players[state.currentTurnIndex]

  if (!drawer || drawer.userId === userId) {
    throw new Error('The drawer cannot guess their own word.')
  }

  if (!state.players.some(player => player.userId === userId)) {
    throw new Error('You are not a player in this game.')
  }

  const guess = input.trim().toLowerCase()

  if (!guess || guess.length > 40) {
    throw new Error('Enter a valid guess.')
  }

  if (guess !== state.secretWord.toLowerCase()) {
    return state
  }

  const players = state.players.map(player => {
    if (player.userId === userId) {
      return { ...player, score: player.score + 2 }
    }

    if (player.userId === drawer.userId) {
      return { ...player, score: player.score + 1 }
    }

    return player
  })

  return finishDrawGuessTurn(state, players, userId)
}

export function expireDrawGuessTurn(
  state: DrawGuessGameState,
  now = Date.now(),
): DrawGuessGameState {
  if (
    state.status !== 'drawing' ||
    !state.deadline ||
    now < state.deadline
  ) {
    throw new Error('The drawing timer has not expired.')
  }

  return finishDrawGuessTurn(state, state.players, null)
}

export function requestDrawGuessStop(
  state: DrawGuessGameState,
  userId: string,
): DrawGuessGameState {
  if (state.status === 'waiting' || state.status === 'finished') {
    throw new Error('There is no active game to stop.')
  }

  if (!state.players.some(player => player.userId === userId)) {
    throw new Error('You are not a player in this game.')
  }

  if (state.stopRequests.includes(userId)) {
    return state
  }

  const stopRequests = [...state.stopRequests, userId]
  const everyoneAgreed = state.players.every(player =>
    stopRequests.includes(player.userId),
  )

  if (!everyoneAgreed) {
    return {
      ...state,
      stopRequests,
      revision: state.revision + 1,
    }
  }

  return {
    ...state,
    status: 'finished',
    wordChoices: [],
    deadline: null,
    stopRequests,
    revision: state.revision + 1,
  }
}

function finishDrawGuessTurn(
  state: DrawGuessGameState,
  players: DrawGuessPlayer[],
  guessedBy: string | null,
): DrawGuessGameState {
  const nextTurnIndex =
    (state.currentTurnIndex + 1) % state.players.length

  return {
    ...state,
    players,
    status: 'choosing',
    currentTurnIndex: nextTurnIndex,
    round: state.round + 1,
    wordChoices: chooseWordChoices(state.usedWords ?? [], state.secretWord),
    secretWord: null,
    wordLength: null,
    hintedPositions: [],
    deadline: null,
    strokes: [],
    lastRoundResult: {
      word: state.secretWord ?? '',
      guessedBy,
    },
    revision: state.revision + 1,
  }
}
