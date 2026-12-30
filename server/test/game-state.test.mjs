import assert from 'node:assert/strict'
import test from 'node:test'
import {
  compareAndSetGameState,
  createGameState,
  getGameWinner,
  parseGameState,
  requestRematch,
  respondToRematch,
  startFirstMatch,
} from '../dist/lib/gameState.js'

test('initial state is valid and null state is treated as uninitialized', () => {
  const initial = createGameState()
  const legacyInitial = { ...initial }
  delete legacyInitial.revision

  assert.equal(parseGameState(null), null)
  assert.deepEqual(parseGameState(JSON.stringify(initial)), initial)
  assert.equal(parseGameState(JSON.stringify(legacyInitial)).revision, 0)
})

test('parser rejects malformed and structurally invalid game states', () => {
  assert.equal(parseGameState('{'), null)
  assert.equal(parseGameState(JSON.stringify({ ...createGameState(), version: 1 })), null)
  assert.equal(parseGameState(JSON.stringify({ ...createGameState(), board: [null] })), null)
  assert.equal(
    parseGameState(JSON.stringify({ ...createGameState(), board: ['invalid', ...Array(8).fill(null)] })),
    null,
  )
})

test('compare-and-set allows only one action against a previous state', async () => {
  const roomId = 'room-1'
  const initialValue = JSON.stringify(createGameState())
  let storedValue = initialValue

  const updateMany = async ({ where, data }) => {
    if (where.id !== roomId || where.gameState !== storedValue) return { count: 0 }
    storedValue = data.gameState
    return { count: 1 }
  }

  const first = { ...createGameState(), status: 'playing', players: { X: 'x-user', O: 'o-user' } }
  const second = { ...createGameState(), status: 'playing', players: { X: 'o-user', O: 'x-user' } }

  const results = await Promise.all([
    compareAndSetGameState(roomId, initialValue, first, updateMany),
    compareAndSetGameState(roomId, initialValue, second, updateMany),
  ])

  assert.equal(results.filter(Boolean).length, 1)
  assert.ok(parseGameState(storedValue))
  assert.notEqual(storedValue, initialValue)
})

test('compare-and-set initialization replaces null only with a valid state', async () => {
  let storedValue = null
  const initializedState = createGameState()

  const committed = await compareAndSetGameState(
    'room-2',
    null,
    initializedState,
    async ({ where, data }) => {
      if (where.gameState !== storedValue) return { count: 0 }
      storedValue = data.gameState
      return { count: 1 }
    },
  )

  assert.equal(committed, true)
  assert.deepEqual(parseGameState(storedValue), initializedState)
})

test('rematch requires the opponent response and alternates the starter', () => {
  const finished = {
    ...createGameState(),
    board: ['X', 'X', 'X', 'O', 'O', null, null, null, null],
    players: { X: 'player-x', O: 'player-o' },
    status: 'won',
    winner: 'X',
    matchId: 'match-1',
    revision: 12,
  }

  const pending = requestRematch(finished, 'player-x', 'match-1')
  assert.equal(pending.rematch.status, 'pending')
  assert.equal(pending.revision, 13)
  assert.equal(requestRematch(pending, 'player-x', 'match-1'), null)
  assert.equal(respondToRematch(pending, 'player-x', true, 'match-2'), null)

  const declined = respondToRematch(pending, 'player-o', false, 'unused')
  assert.equal(declined.rematch.status, 'declined')
  assert.deepEqual(declined.board, finished.board)

  const repeatedRequest = requestRematch(declined, 'player-o', 'match-1')
  const accepted = respondToRematch(repeatedRequest, 'player-x', true, 'match-2')
  assert.equal(accepted.players.X, 'player-o')
  assert.equal(accepted.players.O, 'player-x')
  assert.equal(accepted.status, 'playing')
  assert.equal(accepted.matchId, 'match-2')
  assert.equal(accepted.revision, 16)
  assert.ok(accepted.board.every((cell) => cell === null))
})

test('first-match starter assignment preserves the existing alternation rule', () => {
  const previous = {
    ...createGameState(),
    players: { X: 'first', O: 'second' },
    status: 'won',
    winner: 'X',
    revision: 4,
  }
  const next = startFirstMatch(previous, 'first', 'second', 'next-match')

  assert.deepEqual(next.players, { X: 'second', O: 'first' })
  assert.equal(next.revision, 5)
  assert.equal(next.matchId, 'next-match')
})

test('winner detection recognizes rows and diagonals without changing draw behavior', () => {
  assert.equal(getGameWinner(['X', 'X', 'X', 'O', null, 'O', null, null, null]), 'X')
  assert.equal(getGameWinner(['O', null, 'X', null, 'O', 'X', 'X', null, 'O']), 'O')
  assert.equal(getGameWinner(['X', 'O', 'X', 'X', 'O', 'O', 'O', 'X', 'X']), null)
})

import {
  createBlockBlastGameState,
  parseBlockBlastGameState,
  startBlockBlastGame,
  placeBlockBlastPiece,
} from '../dist/lib/blockBlastGameState.js'

test('Block Blast creates and parses a valid shared board', () => {
  const state = createBlockBlastGameState()

  assert.equal(state.board.length, 64)
  assert.equal(state.status, 'waiting')
  assert.equal(state.score, 0)
  assert.equal(parseBlockBlastGameState(JSON.stringify(state))?.matchId, state.matchId)
  assert.equal(parseBlockBlastGameState('{'), null)
})

test('Block Blast starts a match with two players', () => {
  const initial = createBlockBlastGameState()
  const started = startBlockBlastGame(initial, 'player-a', 'player-b')

  assert.equal(started.status, 'playing')
  assert.deepEqual(started.players, { A: 'player-a', B: 'player-b' })
  assert.equal(started.currentTurn, 'A')
})

test('Block Blast requires both pieces before changing turns', () => {
  const state = {
    ...createBlockBlastGameState(),
    status: 'playing',
    players: { A: 'player-a', B: 'player-b' },
    pieces: [[[0, 0]], [[0, 0]]],
  }

  const first = placeBlockBlastPiece(state, 'player-a', 0, 0, 0)
  assert.equal(first.state.currentTurn, 'A')
  assert.deepEqual(first.state.usedPieces, [true, false])

  const second = placeBlockBlastPiece(first.state, 'player-a', 1, 0, 1)
  assert.equal(second.state.currentTurn, 'B')
  assert.deepEqual(second.state.usedPieces, [false, false])
})

test('Block Blast clears a completed row and awards points', () => {
  const board = Array(64).fill(null)
  for (let col = 0; col < 7; col++) board[col] = 'B'

  const state = {
    ...createBlockBlastGameState(),
    status: 'playing',
    players: { A: 'player-a', B: 'player-b' },
    board,
    pieces: [[[0, 0]], [[0, 0]]],
  }

  const result = placeBlockBlastPiece(state, 'player-a', 0, 0, 7)

  assert.equal(result.clearedLines, 1)
  assert.equal(result.boardCleared, true)
  assert.ok(result.state.board.slice(0, 8).every(cell => cell === null))
  assert.equal(result.state.score, 11)
})

test('Block Blast rejects occupied cells and out-of-turn moves', () => {
  const state = {
    ...createBlockBlastGameState(),
    status: 'playing',
    players: { A: 'player-a', B: 'player-b' },
    board: ['B', ...Array(63).fill(null)],
    pieces: [[[0, 0]], [[0, 0]]],
  }

  assert.throws(
    () => placeBlockBlastPiece(state, 'player-a', 0, 0, 0),
    /cannot be placed/,
  )

  assert.throws(
    () => placeBlockBlastPiece(state, 'player-b', 0, 1, 1),
    /not your turn/,
  )
})
