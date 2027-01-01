import { Server, type Socket } from 'socket.io'
import { randomUUID } from 'node:crypto'
import jwt from 'jsonwebtoken'
import { prisma } from './lib/prisma.js'
import {
  createRpsGameState,
  parseRpsGameState,
  serializeRpsGameState,
  submitRpsChoice,
  startNextRpsRound,
  requestRpsRematch,
  respondToRpsRematch,
  type RpsGameState,
  type RpsChoice,
} from './lib/rpsGameState.js'
import {
  createConnectFourGameState,
  parseConnectFourGameState,
  serializeConnectFourGameState,
  makeConnectFourMove,
  requestConnectFourRematch,
  type ConnectFourGameState,
} from './lib/connectFourGameState.js'

import {
  createChessGameState,
  startChessMatch,
  makeChessMove,
  requestChessRematch,
  requestChessRestart,
  respondChessRestart,
  parseChessGameState,
  serializeChessGameState,
  type ChessGameState,
  type ChessMove,
} from './lib/chessGameState.js'
import {
  createHangmanGameState,
  parseHangmanGameState,
  serializeHangmanGameState,
  startHangmanMatch,
  setHangmanWord,
  guessHangmanLetter,
  requestHangmanRematch,
  respondHangmanRematch,
  type HangmanGameState,
} from './lib/hangmanGameState.js'
import {
  createImagePuzzleGameState,
  isImagePuzzlePieceCount,
  joinImagePuzzleGame,
  parseImagePuzzleGameState,
  placeImagePuzzlePiece,
  requestImagePuzzleRematch,
  respondImagePuzzleRematch,
  serializeImagePuzzleGameState,
} from './lib/imagePuzzleState.js'
import {
  createDrawGuessGameState,
  parseDrawGuessGameState,
  serializeDrawGuessGameState,
  toPrivateDrawGuessState,
  startDrawGuessGame,
  selectDrawGuessWord,
  addDrawGuessStroke,
  undoLastDrawGuessStroke,
  guessDrawGuessWord,
  expireDrawGuessTurn,
  revealDrawGuessHint,
  requestDrawGuessStop,
  type DrawGuessGameState,
} from './lib/drawGuessGameState.js'
import {
  createBlockBlastGameState,
  parseBlockBlastGameState,
  serializeBlockBlastGameState,
  startBlockBlastGame,
  placeBlockBlastPiece,
  type BlockBlastGameState,
} from './lib/blockBlastGameState.js'
import {
  compareAndSetGameState,
  createGameState,
  getGameWinner,
  parseGameState,
  requestRematch,
  respondToRematch,
  startFirstMatch,
  type TicTacToeState,
} from './lib/gameState.js'

type AuthenticatedSocket = Socket & {
  data: { userId?: string }
}

export function registerSocketHandlers(io: Server) {
  const lastReactionAt = new Map<string, number>()
  const drawGuessTimers = new Map<string, {
    key: string
    countdown: ReturnType<typeof setTimeout> | null
    hint60: ReturnType<typeof setTimeout> | null
    hint90: ReturnType<typeof setTimeout> | null
    expiry: ReturnType<typeof setTimeout> | null
  }>()

  const persistIfUnchanged = (
    roomId: string,
    previousValue: string | null,
    nextState: TicTacToeState,
    completedMatch?: {
      id: string
      xPlayerId: string
      oPlayerId: string
      winnerId: string | null
    },
  ) => prisma.$transaction(async (tx) => {
    const committed = await compareAndSetGameState(
      roomId,
      previousValue,
      nextState,
      (update) => tx.room.updateMany(update),
    )
    if (!committed || !completedMatch) return committed

    await tx.gameMatch.create({
      data: { ...completedMatch, roomId },
    })

    const outcomes = [
      { userId: completedMatch.xPlayerId, mark: 'X' as const },
      { userId: completedMatch.oPlayerId, mark: 'O' as const },
    ]

    for (const player of outcomes) {
      const won = nextState.winner === player.mark
      const drew = nextState.status === 'draw'
      const existing = await tx.gamePlayerStat.findUnique({
        where: { roomId_userId: { roomId, userId: player.userId } },
        select: { wins: true, totalMatches: true },
      })
      const wins = (existing?.wins ?? 0) + (won ? 1 : 0)
      const totalMatches = (existing?.totalMatches ?? 0) + 1

      await tx.gamePlayerStat.upsert({
        where: { roomId_userId: { roomId, userId: player.userId } },
        create: {
          roomId,
          userId: player.userId,
          wins: won ? 1 : 0,
          losses: !won && !drew ? 1 : 0,
          draws: drew ? 1 : 0,
          totalMatches: 1,
          winRate: won ? 1 : 0,
        },
        update: {
          wins: { increment: won ? 1 : 0 },
          losses: { increment: !won && !drew ? 1 : 0 },
          draws: { increment: drew ? 1 : 0 },
          totalMatches: { increment: 1 },
          winRate: wins / totalMatches,
        },
      })
    }

    return true
  })

  const emitGameSound = (
    roomId: string,
    matchId: string,
    revision: number,
    sound: 'move' | 'win' | 'draw' | 'rematch' | 'notification' | 'correct' | 'countdown',
  ) => {
    io.to(roomId).emit('game:sound', {
      eventId: `${matchId}:${revision}:${sound}`,
      sound,
    })
  }

  const loadOrInitializeGameState = async (roomId: string) => {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const room = await prisma.room.findUnique({
        where: { id: roomId },
        select: { gameState: true },
      })

      if (!room) return null

      const state = parseGameState(room.gameState)
      if (state) return state

      const initialState = createGameState()
      const initialized = await persistIfUnchanged(
        roomId,
        room.gameState,
        initialState,
      )
      if (initialized) return initialState
    }

    throw new Error('Game state changed repeatedly while initializing.')
  }

  io.use((socket, next) => {
    const token = socket.handshake.auth?.token
    const secret = process.env.JWT_SECRET

    if (typeof token !== 'string' || !secret) {
      return next(new Error('Authentication required'))
    }

    try {
      const payload = jwt.verify(token, secret) as jwt.JwtPayload

      if (typeof payload.userId !== 'string') {
        return next(new Error('Invalid token'))
      }

      socket.data.userId = payload.userId
      next()
    } catch {
      next(new Error('Invalid or expired token'))
    }
  })

  io.on('connection', (rawSocket) => {
    const socket = rawSocket as AuthenticatedSocket
    const userId = socket.data.userId

    // Live drawing authorization cache, scoped to this socket.
    const authorizedDrawGuessStrokes = new Map<
      string,
      { validatedAt: number; pending?: Promise<boolean> }
    >()

    if (!userId) {
      socket.disconnect(true)
      return
    }

    const broadcastRoomPresence = async (roomId: string, excludeSocketId?: string) => {
      const peers = await io.in(roomId).fetchSockets()
      const onlineUserIds = [...new Set(
        peers
          .filter(peer => peer.id !== excludeSocketId)
          .map(peer => peer.data.userId)
          .filter((id): id is string => typeof id === 'string')
      )]

      io.to(roomId).emit('room:presence', {
        roomId,
        onlineUserIds,
      })
    }
    socket.on('room:join', async (roomId: unknown) => {
      try {
        if (typeof roomId !== 'string' || roomId.length > 100) {
          socket.emit('room:error', 'Invalid room.')
          return
        }

        const membership = await prisma.roomMember.findUnique({
          where: { userId_roomId: { userId, roomId } },
        })

        if (!membership) {
          socket.emit('room:error', 'You are not a member of this room.')
          return
        }

        await socket.join(roomId)
        await broadcastRoomPresence(roomId)

        const activeVoiceSockets = await io.in(`voice:${roomId}`).fetchSockets()
        socket.emit('voice:presence', activeVoiceSockets.map(peer => ({
          socketId: peer.id,
          userId: peer.data.userId,
        })))
        const messages = await prisma.message.findMany({
          where: { roomId },
          orderBy: { createdAt: 'asc' },
          take: 100,
          include: {
            user: {
              select: { id: true, name: true, avatar: true },
            },
          },
        })

        socket.emit('room:messages', messages)

        const room = await prisma.room.findUnique({
          where: { id: roomId },
          select: { activeActivity: true, watchVideoId: true, watchWorkspaceOpen: true, watchIsPlaying: true, watchCurrentTime: true, watchUpdatedAt: true, gameState: true },
        })

        if (room) {
          socket.emit('room:watch:workspace', {
            isOpen: room.watchWorkspaceOpen,
          })
          socket.emit('room:activity:snapshot', {
            activity: room.activeActivity,
          })
          if (room.watchVideoId) {
            socket.emit('room:watch:update', {
              videoId: room.watchVideoId,
              updatedBy: null,
            })
          }

          socket.emit('room:watch:playback', {
            isPlaying: room.watchIsPlaying,
            currentTime: room.watchCurrentTime,
            updatedAt: room.watchUpdatedAt.getTime(),
          })

          const gameState = await loadOrInitializeGameState(roomId)
          if (gameState) socket.emit('game:state', gameState)
        }
      } catch (error) {
        console.error('Socket room join error:', error)
        socket.emit('room:error', 'Unable to join room chat.')
      }
    })

    // ================= VOICE ROOM SIGNALING =================

    socket.on('voice:join', async (payload: unknown) => {
      try {
        console.log('[VOICE DEBUG] Join request:', {
          socketId: socket.id,
          userId,
          roomId: (payload as { roomId?: unknown })?.roomId,
        })
        if (!payload || typeof payload !== 'object') return
        const data = payload as { roomId?: unknown }

        if (typeof data.roomId !== 'string' || data.roomId.length > 100) return

        const membership = await prisma.roomMember.findUnique({
          where: { userId_roomId: { userId, roomId: data.roomId } },
          select: { userId: true },
        })

        if (!membership) {
          socket.emit('voice:error', 'You are not a member of this room.')
          return
        }

        const voiceRoom = `voice:${data.roomId}`
        const existingSockets = await io.in(voiceRoom).fetchSockets()

        console.log('[VOICE DEBUG] Existing participants:', {
          voiceRoom,
          currentSocket: socket.id,
          existing: existingSockets.map(peer => ({
            socketId: peer.id,
            userId: peer.data.userId,
          })),
        })

        await socket.join(voiceRoom)

        const presence = (await io.in(voiceRoom).fetchSockets()).map(peer => ({
          socketId: peer.id,
          userId: peer.data.userId,
        }))

        io.to(data.roomId).emit('voice:presence', presence)

        console.log('[VOICE DEBUG] Joined voice room:', {
          socketId: socket.id,
          rooms: [...socket.rooms],
        })

        socket.emit('voice:peers', existingSockets.map(peer => ({
          socketId: peer.id,
          userId: peer.data.userId,
        })))

        socket.to(voiceRoom).emit('voice:peer-joined', {
          socketId: socket.id,
          userId,
        })
      } catch (error) {
        console.error('Voice join error:', error)
        socket.emit('voice:error', 'Unable to join voice room.')
      }
    })

    socket.on('voice:signal', async (payload: unknown) => {
      try {
        if (!payload || typeof payload !== 'object') return

        const data = payload as {
          roomId?: unknown
          targetSocketId?: unknown
          signalType?: unknown
          signal?: unknown
        }

        if (
          typeof data.roomId !== 'string' ||
          data.roomId.length > 100 ||
          typeof data.targetSocketId !== 'string' ||
          data.targetSocketId.length > 100 ||
          !['offer', 'answer', 'ice-candidate'].includes(data.signalType as string) ||
          !data.signal ||
          typeof data.signal !== 'object'
        ) return

        const voiceRoom = `voice:${data.roomId}`

        if (!socket.rooms.has(voiceRoom)) return

        const targetSockets = await io.in(voiceRoom).fetchSockets()
        const targetExists = targetSockets.some(peer => peer.id === data.targetSocketId)

        if (!targetExists) return

        socket.to(data.targetSocketId).emit('voice:signal', {
          fromSocketId: socket.id,
          signalType: data.signalType,
          signal: data.signal,
        })
      } catch (error) {
        console.error('Voice signaling error:', error)
      }
    })

    socket.on('voice:leave', (payload: unknown) => {
      if (!payload || typeof payload !== 'object') return
      const data = payload as { roomId?: unknown }

      if (typeof data.roomId !== 'string' || data.roomId.length > 100) return

      const voiceRoom = `voice:${data.roomId}`
      if (!socket.rooms.has(voiceRoom)) return

      socket.to(voiceRoom).emit('voice:peer-left', {
        socketId: socket.id,
      })

      socket.leave(voiceRoom)

      void io.in(voiceRoom).fetchSockets().then(peers => {
        io.to(data.roomId as string).emit('voice:presence', peers.map(peer => ({
          socketId: peer.id,
          userId: peer.data.userId,
        })))
      })
    })

    // ================= END VOICE ROOM SIGNALING =================
    socket.on('room:watch:workspace:set', async (payload: unknown) => {
      try {
        if (!payload || typeof payload !== 'object') return

        const data = payload as { roomId?: unknown; isOpen?: unknown }

        if (
          typeof data.roomId !== 'string' ||
          typeof data.isOpen !== 'boolean'
        ) {
          socket.emit('room:error', 'Invalid workspace state.')
          return
        }

        const membership = await prisma.roomMember.findUnique({
          where: {
            userId_roomId: {
              userId,
              roomId: data.roomId,
            },
          },
        })

        if (!membership) {
          socket.emit('room:error', 'You are not a member of this room.')
          return
        }

        await socket.join(data.roomId)

        await prisma.room.update({
          where: { id: data.roomId },
          data: { watchWorkspaceOpen: data.isOpen },
        })

        io.to(data.roomId).emit('room:watch:workspace', {
          isOpen: data.isOpen,
          updatedBy: userId,
        })
      } catch (error) {
        console.error('Watch workspace error:', error)
        socket.emit('room:error', 'Unable to update Watch Together workspace.')
      }
    })

    socket.on('room:activity:set', async (payload: unknown) => {
      try {
        if (!payload || typeof payload !== 'object') return

        const data = payload as {
          roomId?: unknown
          activity?: unknown
        }

        const validActivities = [
          'games',
          'watch',
          'music',
          'voice',
          'video',
          'screen',
        ]

        if (
          typeof data.roomId !== 'string' ||
          typeof data.activity !== 'string' ||
          !validActivities.includes(data.activity)
        ) {
          socket.emit('room:error', 'Invalid activity selection.')
          return
        }

        const membership = await prisma.roomMember.findUnique({
          where: {
            userId_roomId: {
              userId,
              roomId: data.roomId,
            },
          },
        })

        if (!membership) {
          socket.emit('room:error', 'You are not a member of this room.')
          return
        }

        await socket.join(data.roomId)

        const room = await prisma.room.update({
          where: { id: data.roomId },
          data: { activeActivity: data.activity },
          select: { activeActivity: true },
        })

        io.to(data.roomId).emit('room:activity', {
          activity: room.activeActivity,
        })
      } catch (error) {
        console.error('Room activity error:', error)
        socket.emit('room:error', 'Unable to change room activity.')
      }
    })

    socket.on('room:watch:set', async (payload: unknown) => {
      try {
        if (!payload || typeof payload !== 'object') return

        const data = payload as { roomId?: unknown; videoId?: unknown }

        if (
          typeof data.roomId !== 'string' ||
          typeof data.videoId !== 'string' ||
          !/^[a-zA-Z0-9_-]{11}$/.test(data.videoId)
        ) {
          socket.emit('room:error', 'Invalid YouTube video.')
          return
        }

        const membership = await prisma.roomMember.findUnique({
          where: {
            userId_roomId: {
              userId,
              roomId: data.roomId,
            },
          },
        })

        if (!membership) {
          socket.emit('room:error', 'You are not a member of this room.')
          return
        }

        await socket.join(data.roomId)

        await prisma.room.update({
          where: { id: data.roomId },
          data: {
            watchVideoId: data.videoId,
            watchIsPlaying: false,
            watchCurrentTime: 0,
            watchUpdatedAt: new Date(),
          },
        })

        io.to(data.roomId).emit('room:watch:update', {
          videoId: data.videoId,
          updatedBy: userId,
        })
      } catch (error) {
        console.error('Watch Together error:', error)
        socket.emit('room:error', 'Unable to load shared video.')
      }
    })
    socket.on('room:watch:playback:set', async (payload: unknown) => {
      try {
        if (!payload || typeof payload !== 'object') return

        const data = payload as {
          roomId?: unknown
          isPlaying?: unknown
          currentTime?: unknown
        }

        if (
          typeof data.roomId !== 'string' ||
          typeof data.isPlaying !== 'boolean' ||
          typeof data.currentTime !== 'number' ||
          !Number.isFinite(data.currentTime) ||
          data.currentTime < 0 ||
          data.currentTime > 86400
        ) {
          socket.emit('room:error', 'Invalid playback state.')
          return
        }

        const membership = await prisma.roomMember.findUnique({
          where: {
            userId_roomId: {
              userId,
              roomId: data.roomId,
            },
          },
        })

        if (!membership) {
          socket.emit('room:error', 'You are not a member of this room.')
          return
        }

        await socket.join(data.roomId)

        const updatedAt = new Date()

        await prisma.room.update({
          where: { id: data.roomId },
          data: {
            watchIsPlaying: data.isPlaying,
            watchCurrentTime: data.currentTime,
            watchUpdatedAt: updatedAt,
          },
        })

        io.to(data.roomId).except(socket.id).emit('room:watch:playback', {
          isPlaying: data.isPlaying,
          currentTime: data.currentTime,
          updatedAt: updatedAt.getTime(),
        })
      } catch (error) {
        console.error('Watch playback error:', error)
        socket.emit('room:error', 'Unable to synchronize video playback.')
      }
    })
    socket.on('game:sync', async (payload: unknown) => {
      try {
        if (!payload || typeof payload !== 'object') return
        const data = payload as { roomId?: unknown }

        if (
          typeof data.roomId !== 'string' ||
          !socket.rooms.has(data.roomId)
        ) {
          socket.emit('game:error', 'Invalid game room.')
          return
        }

        const membership = await prisma.roomMember.findUnique({
          where: { userId_roomId: { userId, roomId: data.roomId } },
        })

        if (!membership) {
          socket.emit('game:error', 'You are not a room member.')
          return
        }

        const state = await loadOrInitializeGameState(data.roomId)
        if (state) socket.emit('game:state', state)
      } catch (error) {
        console.error('Game sync error:', error)
        socket.emit('game:error', 'Unable to load the game.')
      }
    })
    socket.on('game:move', async (payload: unknown) => {
      try {
        if (!payload || typeof payload !== 'object') return
        const data = payload as { roomId?: unknown; index?: unknown }

        if (
          typeof data.roomId !== 'string' ||
          !Number.isInteger(data.index) ||
          (data.index as number) < 0 ||
          (data.index as number) > 8 ||
          !socket.rooms.has(data.roomId)
        ) {
          socket.emit('game:error', 'Invalid move.')
          return
        }

        const membership = await prisma.roomMember.findUnique({
          where: { userId_roomId: { userId, roomId: data.roomId } },
        })
        if (!membership) {
          socket.emit('game:error', 'You are not a room member.')
          return
        }

        const room = await prisma.room.findUnique({
          where: { id: data.roomId },
          select: { gameState: true },
        })
        if (!room) return

        const state = parseGameState(room.gameState)

        if (!state || state.version !== 2) {
          socket.emit('game:error', 'Start a game before making a move.')
          return
        }

        const mark = state.players.X === userId
          ? 'X'
          : state.players.O === userId
            ? 'O'
            : null

        if (
          !mark ||
          state.status !== 'playing' ||
          state.currentTurn !== mark ||
          state.board[data.index as number] !== null
        ) {
          socket.emit('game:error', 'That move is not allowed.')
          return
        }

        const board = [...state.board]
        board[data.index as number] = mark

        const winner = getGameWinner(board) as 'X' | 'O' | null
        const draw = !winner && board.every((cell) => cell !== null)
        const completed = Boolean(winner || draw)
        const matchId = completed ? state.matchId ?? randomUUID() : state.matchId

        const nextState: TicTacToeState = {
          ...state,
          board,
          currentTurn: mark === 'X' ? 'O' : 'X',
          status: winner ? 'won' : draw ? 'draw' : 'playing',
          winner,
          revision: state.revision + 1,
          matchId,
          rematch: null,
        }

        const completedMatch = completed &&
          typeof state.players.X === 'string' &&
          typeof state.players.O === 'string' &&
          matchId
          ? {
              id: matchId,
              xPlayerId: state.players.X,
              oPlayerId: state.players.O,
              winnerId: winner ? state.players[winner] : null,
            }
          : undefined

        const committed = await persistIfUnchanged(
          data.roomId,
          room.gameState,
          nextState,
          completedMatch,
        )

        if (!committed) {
          socket.emit('game:error', 'Game state changed. Please sync and try again.')
          return
        }

        io.to(data.roomId).emit('game:state', nextState)
        if (matchId) emitGameSound(data.roomId, matchId, nextState.revision, 'move')
        if (winner && matchId) emitGameSound(data.roomId, matchId, nextState.revision, 'win')
        if (draw && matchId) emitGameSound(data.roomId, matchId, nextState.revision, 'draw')
      } catch (error) {
        console.error('Game move error:', error)
        socket.emit('game:error', 'Unable to process that move.')
      }
    })

    socket.on('game:start', async (payload: unknown) => {
      try {
        if (!payload || typeof payload !== 'object') return
        const data = payload as { roomId?: unknown }

        if (typeof data.roomId !== 'string' || !socket.rooms.has(data.roomId)) {
          socket.emit('game:error', 'Invalid game room.')
          return
        }

        const membership = await prisma.roomMember.findUnique({
          where: { userId_roomId: { userId, roomId: data.roomId } },
        })
        if (!membership) {
          socket.emit('game:error', 'You are not a room member.')
          return
        }

        const members = await prisma.roomMember.findMany({
          where: { roomId: data.roomId },
          orderBy: { joinedAt: 'asc' },
          select: { userId: true },
        })

        if (members.length < 2) {
          socket.emit('game:error', 'At least two room members are needed.')
          return
        }

        const room = await prisma.room.findUnique({
          where: { id: data.roomId },
          select: { gameState: true },
        })

        if (!room) return

        const previous = parseGameState(room.gameState)
        if (previous && previous.status !== 'waiting') {
          socket.emit('game:error', 'Use the rematch request after a match ends.')
          return
        }
        const firstMember = members[0].userId
        const secondMember = members[1].userId
        const state = startFirstMatch(previous, firstMember, secondMember, randomUUID())

        const committed = await persistIfUnchanged(
          data.roomId,
          room.gameState,
          state,
        )

        if (!committed) {
          socket.emit('game:error', 'Game state changed. Please sync and try again.')
          return
        }

        io.to(data.roomId).emit('game:state', state)
        emitGameSound(data.roomId, state.matchId!, state.revision, 'notification')
      } catch (error) {
        console.error('Game start error:', error)
        socket.emit('game:error', 'Unable to start the game.')
      }
    })
    socket.on('game:rematch:request', async (payload: unknown) => {
      try {
        if (!payload || typeof payload !== 'object') return
        const data = payload as { roomId?: unknown }
        if (typeof data.roomId !== 'string' || !socket.rooms.has(data.roomId)) {
          socket.emit('game:error', 'Invalid game room.')
          return
        }

        const membership = await prisma.roomMember.findUnique({
          where: { userId_roomId: { userId, roomId: data.roomId } },
        })
        if (!membership) {
          socket.emit('game:error', 'You are not a room member.')
          return
        }

        const room = await prisma.room.findUnique({
          where: { id: data.roomId },
          select: { gameState: true },
        })
        if (!room) return

        const previous = parseGameState(room.gameState)
        if (!previous || !['won', 'draw'].includes(previous.status)) {
          socket.emit('game:error', 'A rematch can be requested after a completed match.')
          return
        }
        if (![previous.players.X, previous.players.O].includes(userId)) {
          socket.emit('game:error', 'Only a player in the match can request a rematch.')
          return
        }
        if (previous.rematch?.status === 'pending') {
          socket.emit('game:error', 'A rematch request has already been made for this match.')
          return
        }

        const matchId = previous.matchId ?? randomUUID()
        const state = requestRematch(previous, userId, matchId)
        if (!state) {
          socket.emit('game:error', 'That rematch request is no longer available.')
          return
        }
        const committed = await persistIfUnchanged(data.roomId, room.gameState, state)
        if (!committed) {
          socket.emit('game:error', 'Game state changed. Please sync and try again.')
          return
        }

        io.to(data.roomId).emit('game:state', state)
        emitGameSound(data.roomId, matchId, state.revision, 'rematch')
      } catch (error) {
        console.error('Rematch request error:', error)
        socket.emit('game:error', 'Unable to request a rematch.')
      }
    })

    socket.on('game:rematch:respond', async (payload: unknown) => {
      try {
        if (!payload || typeof payload !== 'object') return
        const data = payload as {
          roomId?: unknown
          matchId?: unknown
          accept?: unknown
        }
        if (
          typeof data.roomId !== 'string' ||
          typeof data.matchId !== 'string' ||
          typeof data.accept !== 'boolean' ||
          !socket.rooms.has(data.roomId)
        ) {
          socket.emit('game:error', 'Invalid rematch response.')
          return
        }

        const membership = await prisma.roomMember.findUnique({
          where: { userId_roomId: { userId, roomId: data.roomId } },
        })
        if (!membership) {
          socket.emit('game:error', 'You are not a room member.')
          return
        }

        const room = await prisma.room.findUnique({
          where: { id: data.roomId },
          select: { gameState: true },
        })
        if (!room) return

        const previous = parseGameState(room.gameState)
        if (
          !previous ||
          previous.matchId !== data.matchId ||
          !previous.rematch ||
          previous.rematch.status !== 'pending' ||
          previous.rematch.requestedBy === userId ||
          ![previous.players.X, previous.players.O].includes(userId)
        ) {
          socket.emit('game:error', 'That rematch request is no longer available.')
          return
        }

        const state = respondToRematch(previous, userId, data.accept, randomUUID())
        if (!state) {
          socket.emit('game:error', 'That rematch request is no longer available.')
          return
        }

        const committed = await persistIfUnchanged(data.roomId, room.gameState, state)
        if (!committed) {
          socket.emit('game:error', 'Game state changed. Please sync and try again.')
          return
        }

        io.to(data.roomId).emit('game:state', state)
        if (state.matchId) emitGameSound(data.roomId, state.matchId, state.revision, 'notification')
      } catch (error) {
        console.error('Rematch response error:', error)
        socket.emit('game:error', 'Unable to respond to the rematch request.')
      }
    })

    socket.on('game:reaction:send', async (payload: unknown) => {
      try {
        if (!payload || typeof payload !== 'object') return
        const data = payload as { roomId?: unknown; emoji?: unknown }
        const validEmojis = ['ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â°ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â¦ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¸ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â¹ÃƒÆ’Ã¢â‚¬Â¦ÃƒÂ¢Ã¢â€šÂ¬Ã…â€œÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡', 'ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â°ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â¦ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¸ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚ÂÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¥', 'ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚ÂÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¤ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¯ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¸ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â', 'ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â°ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â¦ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¸ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â¹ÃƒÆ’Ã¢â‚¬Â¦ÃƒÂ¢Ã¢â€šÂ¬Ã…â€œÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â¦ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â½', 'ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â°ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â¦ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¸ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¹Ãƒâ€¦Ã¢â‚¬Å“ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â', 'ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â°ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â¦ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¸ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â¹ÃƒÆ’Ã¢â‚¬Â¦ÃƒÂ¢Ã¢â€šÂ¬Ã…â€œÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â­']
        if (
          typeof data.roomId !== 'string' ||
          typeof data.emoji !== 'string' ||
          !validEmojis.includes(data.emoji) ||
          !socket.rooms.has(data.roomId)
        ) {
          socket.emit('game:error', 'Invalid game reaction.')
          return
        }

        const membership = await prisma.roomMember.findUnique({
          where: { userId_roomId: { userId, roomId: data.roomId } },
        })
        if (!membership) {
          socket.emit('game:error', 'You are not a room member.')
          return
        }

        const key = `${data.roomId}:${userId}`
        const now = Date.now()
        const lastSentAt = lastReactionAt.get(key) ?? 0
        if (now - lastSentAt < 800) {
          socket.emit('game:error', 'Please wait before sending another reaction.')
          return
        }
        lastReactionAt.set(key, now)
        if (lastReactionAt.size > 5000) {
          for (const [reactionKey, sentAt] of lastReactionAt) {
            if (now - sentAt > 60_000) lastReactionAt.delete(reactionKey)
          }
        }

        io.to(data.roomId).emit('game:reaction', {
          id: randomUUID(),
          userId,
          emoji: data.emoji,
          createdAt: now,
        })
      } catch (error) {
        console.error('Game reaction error:', error)
        socket.emit('game:error', 'Unable to send reaction.')
      }
    })

    socket.on('room:send', async (payload: unknown) => {
      try {
        if (!payload || typeof payload !== 'object') return

        const data = payload as { roomId?: unknown; content?: unknown }
        const roomId = data.roomId
        const content = typeof data.content === 'string' ? data.content.trim() : ''

        if (
          typeof roomId !== 'string' ||
          !socket.rooms.has(roomId) ||
          !content ||
          content.length > 2000
        ) {
          socket.emit('room:error', 'Invalid message or room.')
          return
        }

        const membership = await prisma.roomMember.findUnique({
          where: { userId_roomId: { userId, roomId } },
        })

        if (!membership) {
          await socket.leave(roomId)
          socket.emit('room:error', 'You are not a member of this room.')
          return
        }

        const message = await prisma.message.create({
          data: { roomId, userId, content },
          include: {
            user: {
              select: { id: true, name: true, avatar: true },
            },
          },
        })

        io.to(roomId).emit('room:new-message', message)
      } catch (error) {
        console.error('Socket message error:', error)
        socket.emit('room:error', 'Message could not be sent.')
      }
    })

// ================= ROCK PAPER SCISSORS =================

  const emitRpsState = (roomId: string, state: RpsGameState) => {
    const bothSubmitted = Boolean(state.choices.A && state.choices.B)

    io.to(roomId).emit('rps:state', {
      ...state,
      choices: bothSubmitted
        ? state.choices
        : { A: null, B: null },
      submitted: {
        A: Boolean(state.choices.A),
        B: Boolean(state.choices.B),
      },
    })
  }

  const saveRpsState = async (
    roomId: string,
    previous: string | null,
    next: RpsGameState,
  ) => {
    const result = await prisma.room.updateMany({
      where: { id: roomId, rpsGameState: previous },
      data: { rpsGameState: serializeRpsGameState(next) },
    })

    return result.count === 1
  }

  const loadRpsState = async (roomId: string) => {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const room = await prisma.room.findUnique({
        where: { id: roomId },
        select: { rpsGameState: true },
      })

      if (!room) throw new Error('Room not found.')

      const existing = parseRpsGameState(room.rpsGameState)

      if (existing) return existing

      if (room.rpsGameState !== null) {
        throw new Error('Stored RPS game state is invalid.')
      }

      const initial = createRpsGameState()

      if (await saveRpsState(roomId, null, initial)) {
        return initial
      }
    }

    throw new Error('Unable to initialize RPS game.')
  }

  const mutateRpsState = async (
    roomId: string,
    mutate: (state: RpsGameState) => RpsGameState,
  ) => {
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const room = await prisma.room.findUnique({
        where: { id: roomId },
        select: { rpsGameState: true },
      })

      if (!room) throw new Error('Room not found.')

      const current = parseRpsGameState(room.rpsGameState)

      if (!current) throw new Error('RPS game has not been initialized.')

      const next = mutate(current)

      if (await saveRpsState(roomId, room.rpsGameState, next)) {
        emitRpsState(roomId, next)
        return next
      }
    }

    throw new Error('Game state changed. Please try again.')
  }

  const verifyRpsMembership = async (roomId: string) => {
    const membership = await prisma.roomMember.findUnique({
      where: { userId_roomId: { userId, roomId } },
    })

    if (!membership) {
      throw new Error('You are not a member of this room.')
    }
  }

  // ================= CONNECT FOUR STATE HELPERS =================

  const emitConnectFourState = (roomId: string, state: ConnectFourGameState) => {
    io.to(roomId).emit('connect4:state', state)
  }

  const saveConnectFourState = async (
    roomId: string,
    previous: string | null,
    next: ConnectFourGameState,
  ) => {
    const result = await prisma.room.updateMany({
      where: { id: roomId, connectFourGameState: previous },
      data: { connectFourGameState: serializeConnectFourGameState(next) },
    })

    return result.count === 1
  }

  const loadConnectFourState = async (roomId: string) => {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const room = await prisma.room.findUnique({
        where: { id: roomId },
        select: { connectFourGameState: true },
      })

      if (!room) throw new Error('Room not found.')

      const existing = parseConnectFourGameState(room.connectFourGameState)

      if (existing) return existing

      if (room.connectFourGameState !== null) {
        throw new Error('Stored Connect Four game state is invalid.')
      }

      const initial = createConnectFourGameState()

      if (await saveConnectFourState(roomId, null, initial)) {
        return initial
      }
    }

    throw new Error('Unable to initialize Connect Four game.')
  }

  const mutateConnectFourState = async (
    roomId: string,
    mutate: (state: ConnectFourGameState) => ConnectFourGameState,
  ) => {
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const room = await prisma.room.findUnique({
        where: { id: roomId },
        select: { connectFourGameState: true },
      })

      if (!room) throw new Error('Room not found.')

      const current = parseConnectFourGameState(room.connectFourGameState)

      if (!current) throw new Error('Connect Four game has not been initialized.')

      const next = mutate(current)

      if (await saveConnectFourState(roomId, room.connectFourGameState, next)) {
        emitConnectFourState(roomId, next)
        return next
      }
    }

    throw new Error('Game state changed. Please try again.')
  }

  const verifyConnectFourMembership = async (roomId: string) => {
    const membership = await prisma.roomMember.findUnique({
      where: { userId_roomId: { userId, roomId } },
    })

    if (!membership) {
      throw new Error('You are not a member of this room.')
    }
  }

  // ================= CHESS STATE HELPERS =================

  const emitChessState = (roomId: string, state: ChessGameState) => {
    io.to(roomId).emit('chess:state', state)
  }

  const saveChessState = async (
    roomId: string,
    previous: string | null,
    next: ChessGameState,
  ) => {
    const result = await prisma.room.updateMany({
      where: { id: roomId, chessGameState: previous },
      data: { chessGameState: serializeChessGameState(next) },
    })
    return result.count === 1
  }

  const loadChessState = async (roomId: string): Promise<ChessGameState> => {
    for (let attempt = 0; attempt < 5; attempt++) {
      const room = await prisma.room.findUnique({
        where: { id: roomId },
        select: { chessGameState: true },
      })
      if (!room) throw new Error('Room not found.')

      if (room.chessGameState) {
        const parsed = parseChessGameState(room.chessGameState)
        if (!parsed) throw new Error('Invalid stored Chess state.')
        return parsed
      }

      const initial = createChessGameState()
      if (await saveChessState(roomId, null, initial)) return initial
    }
    throw new Error('Could not initialize Chess state. Please retry.')
  }

  const mutateChessState = async (
    roomId: string,
    mutate: (state: ChessGameState) => ChessGameState,
  ) => {
    for (let attempt = 0; attempt < 5; attempt++) {
      const room = await prisma.room.findUnique({
        where: { id: roomId },
        select: { chessGameState: true },
      })
      if (!room) throw new Error('Room not found.')

      const parsed = room.chessGameState ? parseChessGameState(room.chessGameState) : null
      if (room.chessGameState && !parsed) throw new Error('Invalid stored Chess state.')
      const current: ChessGameState = parsed ?? createChessGameState()

      const next = mutate(current)
      if (await saveChessState(roomId, room.chessGameState, next)) {
        emitChessState(roomId, next)
        return next
      }
    }
    throw new Error('Chess state changed. Please retry your move.')
  }

  const verifyChessMembership = async (roomId: string) => {
    const membership = await prisma.roomMember.findUnique({
      where: { userId_roomId: { userId, roomId } },
      select: { userId: true },
    })
    if (!membership) throw new Error('You are not a member of this room.')
  }

  // ================= HANGMAN STATE HELPERS =================

  const toPublicHangmanState = (state: HangmanGameState, viewerId: string) => {
    const finished = state.status === 'won' || state.status === 'lost'
    const canSeeWord = state.players.A === viewerId || finished
    const word = state.word

    return {
      ...state,
      word: canSeeWord ? word : null,
      maskedWord: word
        ? [...word].map(letter =>
            canSeeWord || state.guessedLetters.includes(letter) ? letter : null,
          )
        : [],
    }
  }

  const emitHangmanState = async (roomId: string, state: HangmanGameState) => {
    const peers = await io.in(roomId).fetchSockets()

    for (const peer of peers) {
      const peerUserId = (peer.data as { userId?: string }).userId
      if (peerUserId) {
        peer.emit('hangman:state', toPublicHangmanState(state, peerUserId))
      }
    }
  }

  const saveHangmanState = async (
    roomId: string,
    previous: string | null,
    next: HangmanGameState,
  ) => {
    const result = await prisma.room.updateMany({
      where: { id: roomId, hangmanGameState: previous },
      data: { hangmanGameState: serializeHangmanGameState(next) },
    })
    return result.count === 1
  }

  const loadHangmanState = async (roomId: string): Promise<HangmanGameState> => {
    for (let attempt = 0; attempt < 5; attempt++) {
      const room = await prisma.room.findUnique({
        where: { id: roomId },
        select: { hangmanGameState: true },
      })

      if (!room) throw new Error('Room not found.')

      if (room.hangmanGameState) {
        const parsed = parseHangmanGameState(room.hangmanGameState)
        if (!parsed) throw new Error('Invalid stored Hangman state.')
        return parsed
      }

      const initial = createHangmanGameState()
      if (await saveHangmanState(roomId, null, initial)) return initial
    }

    throw new Error('Could not initialize Hangman. Please retry.')
  }

  const mutateHangmanState = async (
    roomId: string,
    mutate: (state: HangmanGameState) => HangmanGameState,
  ) => {
    for (let attempt = 0; attempt < 5; attempt++) {
      const room = await prisma.room.findUnique({
        where: { id: roomId },
        select: { hangmanGameState: true },
      })

      if (!room) throw new Error('Room not found.')

      const parsed = room.hangmanGameState
        ? parseHangmanGameState(room.hangmanGameState)
        : null

      if (room.hangmanGameState && !parsed) {
        throw new Error('Invalid stored Hangman state.')
      }

      const current = parsed ?? createHangmanGameState()
      const next = mutate(current)

      if (await saveHangmanState(roomId, room.hangmanGameState, next)) {
        await emitHangmanState(roomId, next)
        return next
      }
    }

    throw new Error('Hangman state changed. Please retry.')
  }

  const verifyHangmanMembership = async (roomId: string) => {
    const membership = await prisma.roomMember.findUnique({
      where: { userId_roomId: { userId, roomId } },
      select: { userId: true },
    })

    if (!membership) throw new Error('You are not a member of this room.')
  }

  // ================= DRAW GUESS STATE HELPERS =================

  const emitDrawGuessState = async (roomId: string, state: DrawGuessGameState) => {
    const peers = await io.in(roomId).fetchSockets()

    for (const peer of peers) {
      const peerUserId = (peer.data as { userId?: string }).userId
      if (peerUserId) {
        peer.emit('drawguess:state', toPrivateDrawGuessState(state, peerUserId))
      }
    }
  }

  const saveDrawGuessState = async (
    roomId: string,
    previous: string | null,
    next: DrawGuessGameState,
  ) => {
    const result = await prisma.room.updateMany({
      where: { id: roomId, drawGuessGameState: previous },
      data: { drawGuessGameState: serializeDrawGuessGameState(next) },
    })
    return result.count === 1
  }

  const loadDrawGuessState = async (roomId: string): Promise<DrawGuessGameState> => {
    for (let attempt = 0; attempt < 5; attempt++) {
      const room = await prisma.room.findUnique({
        where: { id: roomId },
        select: { drawGuessGameState: true },
      })

      if (!room) throw new Error('Room not found.')

      if (room.drawGuessGameState) {
        const parsed = parseDrawGuessGameState(room.drawGuessGameState)
        if (!parsed) throw new Error('Invalid stored Draw & Guess state.')
        return parsed
      }

      const initial = createDrawGuessGameState()
      if (await saveDrawGuessState(roomId, null, initial)) return initial
    }

    throw new Error('Could not initialize Draw & Guess. Please retry.')
  }

  const mutateDrawGuessState = async (
    roomId: string,
    mutate: (state: DrawGuessGameState) => DrawGuessGameState,
  ) => {
    for (let attempt = 0; attempt < 5; attempt++) {
      const room = await prisma.room.findUnique({
        where: { id: roomId },
        select: { drawGuessGameState: true },
      })

      if (!room) throw new Error('Room not found.')

      const parsed = room.drawGuessGameState
        ? parseDrawGuessGameState(room.drawGuessGameState)
        : null

      if (room.drawGuessGameState && !parsed) {
        throw new Error('Invalid stored Draw & Guess state.')
      }

      const current = parsed ?? createDrawGuessGameState()
      const next = mutate(current)

      if (await saveDrawGuessState(roomId, room.drawGuessGameState, next)) {
        await emitDrawGuessState(roomId, next)
        return next
      }
    }

    throw new Error('Draw & Guess state changed. Please retry.')
  }

  const verifyDrawGuessMembership = async (roomId: string) => {
    const membership = await prisma.roomMember.findUnique({
      where: { userId_roomId: { userId, roomId } },
      select: { userId: true },
    })

    if (!membership) throw new Error('You are not a member of this room.')
  }

  // ================= BLOCK BLAST STATE HELPERS =================

  const emitBlockBlastState = (roomId: string, state: BlockBlastGameState) => {
    io.to(roomId).emit('blockblast:state', state)
  }

  const saveBlockBlastState = async (
    roomId: string,
    previous: string | null,
    next: BlockBlastGameState,
  ) => {
    const result = await prisma.room.updateMany({
      where: { id: roomId, blockBlastGameState: previous },
      data: { blockBlastGameState: serializeBlockBlastGameState(next) },
    })
    return result.count === 1
  }

  const loadBlockBlastState = async (
    roomId: string,
  ): Promise<BlockBlastGameState> => {
    for (let attempt = 0; attempt < 5; attempt++) {
      const room = await prisma.room.findUnique({
        where: { id: roomId },
        select: { blockBlastGameState: true },
      })

      if (!room) throw new Error('Room not found.')

      if (room.blockBlastGameState) {
        const parsed = parseBlockBlastGameState(room.blockBlastGameState)
        if (!parsed) throw new Error('Invalid stored Block Blast state.')
        return parsed
      }

      const initial = createBlockBlastGameState()
      if (await saveBlockBlastState(roomId, null, initial)) return initial
    }

    throw new Error('Could not initialize Block Blast. Please retry.')
  }

  const mutateBlockBlastState = async <T,>(
    roomId: string,
    mutate: (state: BlockBlastGameState) => {
      state: BlockBlastGameState
      result: T
    },
  ) => {
    for (let attempt = 0; attempt < 5; attempt++) {
      const room = await prisma.room.findUnique({
        where: { id: roomId },
        select: { blockBlastGameState: true },
      })

      if (!room) throw new Error('Room not found.')

      const parsed = room.blockBlastGameState
        ? parseBlockBlastGameState(room.blockBlastGameState)
        : null

      if (room.blockBlastGameState && !parsed) {
        throw new Error('Invalid stored Block Blast state.')
      }

      const current = parsed ?? createBlockBlastGameState()
      const mutation = mutate(current)

      if (await saveBlockBlastState(
        roomId,
        room.blockBlastGameState,
        mutation.state,
      )) {
        emitBlockBlastState(roomId, mutation.state)
        return {
          previous: current,
          next: mutation.state,
          result: mutation.result,
        }
      }
    }

    throw new Error('Block Blast state changed. Please retry.')
  }

  const verifyBlockBlastMembership = async (roomId: string) => {
    const membership = await prisma.roomMember.findUnique({
      where: { userId_roomId: { userId, roomId } },
      select: { userId: true },
    })

    if (!membership) throw new Error('You are not a member of this room.')
  }

  // ================= END BLOCK BLAST STATE HELPERS =================
  const scheduleDrawGuessTimers = (
    roomId: string,
    state: DrawGuessGameState,
  ) => {
    const existing = drawGuessTimers.get(roomId)

    if (state.status !== 'drawing' || !state.deadline) {
      if (existing?.countdown) clearTimeout(existing.countdown)
      if (existing?.hint60) clearTimeout(existing.hint60)
      if (existing?.hint90) clearTimeout(existing.hint90)
      if (existing?.expiry) clearTimeout(existing.expiry)
      drawGuessTimers.delete(roomId)
      return
    }

    const key = `${state.matchId}:${state.currentTurnIndex}:${state.deadline}`

    // Strokes and hints must not restart the current turn timer.
    if (existing?.key === key) return

    if (existing?.countdown) clearTimeout(existing.countdown)
    if (existing?.hint60) clearTimeout(existing.hint60)
    if (existing?.hint90) clearTimeout(existing.hint90)
    if (existing?.expiry) clearTimeout(existing.expiry)

    const timer = {
      key,
      countdown: null as ReturnType<typeof setTimeout> | null,
      hint60: null as ReturnType<typeof setTimeout> | null,
      hint90: null as ReturnType<typeof setTimeout> | null,
      expiry: null as ReturnType<typeof setTimeout> | null,
    }

    drawGuessTimers.set(roomId, timer)

    const revealHint = async () => {
      if (drawGuessTimers.get(roomId) !== timer) return

      try {
        const current = await loadDrawGuessState(roomId)
        const currentKey =
          `${current.matchId}:${current.currentTurnIndex}:${current.deadline}`

        if (currentKey !== key || current.status !== 'drawing') return

        await mutateDrawGuessState(roomId, latest =>
          revealDrawGuessHint(latest, Date.now()),
        )
      } catch (error) {
        console.error('[DrawGuess] Hint reveal failed:', error)
      }
    }

    const countdownDelay = state.deadline - Date.now() - 10_000

    if (countdownDelay > 0) {
      timer.countdown = setTimeout(() => {
        if (drawGuessTimers.get(roomId) !== timer) return

        io.to(roomId).emit('game:sound', {
          eventId: `${state.matchId}:${state.deadline}:countdown`,
          sound: 'countdown',
        })
      }, countdownDelay)
    }

    // Reveal the first letter at 60 seconds.
    const hint60Delay = Math.max(
      0,
      state.deadline - Date.now() - 60_000,
    )

    timer.hint60 = setTimeout(() => {
      void revealHint()
    }, hint60Delay)

    // Reveal the second letter at 90 seconds elapsed (30 seconds remaining).
    const hint90Delay = Math.max(
      0,
      state.deadline - Date.now() - 30_000,
    )

    timer.hint90 = setTimeout(() => {
      void revealHint()
    }, hint90Delay)

    const expiryDelay = Math.max(0, state.deadline - Date.now())

    timer.expiry = setTimeout(async () => {
      if (drawGuessTimers.get(roomId) !== timer) return

      try {
        const current = await loadDrawGuessState(roomId)
        const currentKey =
          `${current.matchId}:${current.currentTurnIndex}:${current.deadline}`

        if (currentKey !== key || current.status !== 'drawing') {
          scheduleDrawGuessTimers(roomId, current)
          return
        }

        const remaining = (current.deadline ?? 0) - Date.now()

        if (remaining > 0) {
          if (drawGuessTimers.get(roomId) === timer) {
            drawGuessTimers.delete(roomId)
          }
          scheduleDrawGuessTimers(roomId, current)
          return
        }

        const next = await mutateDrawGuessState(roomId, latest =>
          expireDrawGuessTurn(latest, Date.now()),
        )

        scheduleDrawGuessTimers(roomId, next)
      } catch (error) {
        console.error('[DrawGuess] Turn expiry failed:', error)
      }
    }, expiryDelay)
  }
  // ================= END DRAW GUESS STATE HELPERS =================
  // ================= END HANGMAN STATE HELPERS =================
  // ================= END CHESS STATE HELPERS =================
  // ================= END CONNECT FOUR STATE HELPERS =================
  socket.on('rps:sync', async (payload: unknown) => {
    try {
      if (!payload || typeof payload !== 'object') return

      const data = payload as { roomId?: unknown }

      if (typeof data.roomId !== 'string' || data.roomId.length > 100) {
        throw new Error('Invalid room.')
      }

      await verifyRpsMembership(data.roomId)
      await socket.join(data.roomId)

      const state = await loadRpsState(data.roomId)
      socket.emit('rps:state', {
        ...state,
        choices: state.choices.A && state.choices.B
          ? state.choices
          : { A: null, B: null },
        submitted: {
          A: Boolean(state.choices.A),
          B: Boolean(state.choices.B),
        },
      })
    } catch (error) {
      socket.emit(
        'rps:error',
        error instanceof Error ? error.message : 'Unable to sync game.',
      )
    }
  })

  socket.on('rps:start', async (payload: unknown) => {
    try {
      if (!payload || typeof payload !== 'object') return

      const data = payload as {
        roomId?: unknown
        opponentId?: unknown
      }

      if (
        typeof data.roomId !== 'string' ||
        typeof data.opponentId !== 'string' ||
        data.roomId.length > 100 ||
        data.opponentId === userId
      ) {
        throw new Error('Invalid players or room.')
      }

      await verifyRpsMembership(data.roomId)

      const opponent = await prisma.roomMember.findUnique({
        where: {
          userId_roomId: {
            userId: data.opponentId,
            roomId: data.roomId,
          },
        },
      })

      if (!opponent) throw new Error('Opponent is not a member of this room.')

      await loadRpsState(data.roomId)

      await mutateRpsState(data.roomId, (state) => {
        if (state.status !== 'waiting') {
          throw new Error('A match is already active or finished.')
        }

        return {
          ...createRpsGameState(userId, data.opponentId as string),
          revision: state.revision + 1,
        }
      })
    } catch (error) {
      socket.emit(
        'rps:error',
        error instanceof Error ? error.message : 'Unable to start match.',
      )
    }
  })

  socket.on('rps:choice', async (payload: unknown) => {
    try {
      if (!payload || typeof payload !== 'object') return

      const data = payload as {
        roomId?: unknown
        choice?: unknown
      }

      if (
        typeof data.roomId !== 'string' ||
        !['rock', 'paper', 'scissors'].includes(data.choice as string)
      ) {
        throw new Error('Invalid room or choice.')
      }

      await verifyRpsMembership(data.roomId)

      await mutateRpsState(data.roomId, (state) =>
        submitRpsChoice(state, userId, data.choice as RpsChoice),
      )
    } catch (error) {
      socket.emit(
        'rps:error',
        error instanceof Error ? error.message : 'Unable to submit choice.',
      )
    }
  })

  socket.on('rps:next-round', async (payload: unknown) => {
    try {
      if (!payload || typeof payload !== 'object') return

      const data = payload as { roomId?: unknown }

      if (typeof data.roomId !== 'string') {
        throw new Error('Invalid room.')
      }

      await verifyRpsMembership(data.roomId)

      await mutateRpsState(data.roomId, (state) => {
        if (!Object.values(state.players).includes(userId)) {
          throw new Error('You are not playing this match.')
        }

        return startNextRpsRound(state)
      })
    } catch (error) {
      socket.emit(
        'rps:error',
        error instanceof Error ? error.message : 'Unable to start next round.',
      )
    }
  })

  socket.on('rps:rematch:request', async (payload: unknown) => {
    try {
      if (!payload || typeof payload !== 'object') return

      const data = payload as { roomId?: unknown }

      if (typeof data.roomId !== 'string') {
        throw new Error('Invalid room.')
      }

      await verifyRpsMembership(data.roomId)

      await mutateRpsState(data.roomId, (state) =>
        requestRpsRematch(state, userId),
      )
    } catch (error) {
      socket.emit(
        'rps:error',
        error instanceof Error ? error.message : 'Unable to request rematch.',
      )
    }
  })

  socket.on('rps:rematch:respond', async (payload: unknown) => {
    try {
      if (!payload || typeof payload !== 'object') return

      const data = payload as {
        roomId?: unknown
        accepted?: unknown
      }

      if (
        typeof data.roomId !== 'string' ||
        typeof data.accepted !== 'boolean'
      ) {
        throw new Error('Invalid rematch response.')
      }

      await verifyRpsMembership(data.roomId)

      await mutateRpsState(data.roomId, (state) =>
        respondToRpsRematch(state, userId, data.accepted as boolean),
      )
    } catch (error) {
      socket.emit(
        'rps:error',
        error instanceof Error ? error.message : 'Unable to respond to rematch.',
      )
    }
  })

  // ================= CONNECT FOUR EVENTS =================

  socket.on('connect4:sync', async (payload: unknown) => {
    try {
      if (!payload || typeof payload !== 'object') return

      const data = payload as { roomId?: unknown }

      if (typeof data.roomId !== 'string' || data.roomId.length > 100) {
        throw new Error('Invalid room.')
      }

      await verifyConnectFourMembership(data.roomId)
      await socket.join(data.roomId)

      const state = await loadConnectFourState(data.roomId)
      socket.emit('connect4:state', state)
    } catch (error) {
      socket.emit(
        'connect4:error',
        error instanceof Error ? error.message : 'Unable to sync Connect Four.',
      )
    }
  })

  socket.on('connect4:start', async (payload: unknown) => {
    try {
      if (!payload || typeof payload !== 'object') return

      const data = payload as {
        roomId?: unknown
        opponentId?: unknown
      }

      if (
        typeof data.roomId !== 'string' ||
        typeof data.opponentId !== 'string' ||
        data.opponentId === userId
      ) {
        throw new Error('Invalid players or room.')
      }

      await verifyConnectFourMembership(data.roomId)

      const opponent = await prisma.roomMember.findUnique({
        where: {
          userId_roomId: {
            userId: data.opponentId,
            roomId: data.roomId,
          },
        },
      })

      if (!opponent) throw new Error('Opponent is not a member of this room.')

      await loadConnectFourState(data.roomId)

      await mutateConnectFourState(data.roomId, (state) => {
        if (state.status !== 'waiting') {
          throw new Error('A match is already active or finished.')
        }

        return {
          ...createConnectFourGameState(),
          players: {
            A: userId,
            B: data.opponentId as string,
          },
          status: 'playing',
          revision: state.revision + 1,
        }
      })
    } catch (error) {
      socket.emit(
        'connect4:error',
        error instanceof Error ? error.message : 'Unable to start Connect Four.',
      )
    }
  })

  socket.on('connect4:move', async (payload: unknown) => {
    try {
      if (!payload || typeof payload !== 'object') return

      const data = payload as {
        roomId?: unknown
        column?: unknown
      }

      if (
        typeof data.roomId !== 'string' ||
        typeof data.column !== 'number'
      ) {
        throw new Error('Invalid room or column.')
      }

      await verifyConnectFourMembership(data.roomId)

      await mutateConnectFourState(data.roomId, (state) =>
        makeConnectFourMove(state, userId, data.column as number),
      )
    } catch (error) {
      socket.emit(
        'connect4:error',
        error instanceof Error ? error.message : 'Unable to make move.',
      )
    }
  })

  socket.on('connect4:rematch:request', async (payload: unknown) => {
    try {
      if (!payload || typeof payload !== 'object') return

      const data = payload as { roomId?: unknown }

      if (typeof data.roomId !== 'string') {
        throw new Error('Invalid room.')
      }

      await verifyConnectFourMembership(data.roomId)

      await mutateConnectFourState(data.roomId, (state) =>
        requestConnectFourRematch(state, userId),
      )
    } catch (error) {
      socket.emit(
        'connect4:error',
        error instanceof Error ? error.message : 'Unable to request rematch.',
      )
    }
  })

  // ================= CHESS EVENTS =================

  socket.on('chess:sync', async (payload: unknown) => {
    try {
      if (!payload || typeof payload !== 'object') return

      const data = payload as { roomId?: unknown }
      if (typeof data.roomId !== 'string' || data.roomId.length > 100) {
        throw new Error('Invalid room.')
      }

      await verifyChessMembership(data.roomId)
      await socket.join(data.roomId)

      const state = await loadChessState(data.roomId)
      socket.emit('chess:state', state)
    } catch (error) {
      socket.emit(
        'chess:error',
        error instanceof Error ? error.message : 'Unable to sync Chess.',
      )
    }
  })

  socket.on('chess:start', async (payload: unknown) => {
    try {
      if (!payload || typeof payload !== 'object') return

      const data = payload as {
        roomId?: unknown
        opponentId?: unknown
      }

      if (
        typeof data.roomId !== 'string' ||
        data.roomId.length > 100 ||
        typeof data.opponentId !== 'string' ||
        data.opponentId === userId
      ) {
        throw new Error('Invalid players or room.')
      }

      await verifyChessMembership(data.roomId)

      const opponent = await prisma.roomMember.findUnique({
        where: {
          userId_roomId: {
            userId: data.opponentId,
            roomId: data.roomId,
          },
        },
      })

      if (!opponent) throw new Error('Opponent is not a member of this room.')

      await loadChessState(data.roomId)

      await mutateChessState(data.roomId, (state) =>
        startChessMatch(state, userId, data.opponentId as string),
      )
    } catch (error) {
      socket.emit(
        'chess:error',
        error instanceof Error ? error.message : 'Unable to start Chess.',
      )
    }
  })

  socket.on('chess:move', async (payload: unknown) => {
    try {
      if (!payload || typeof payload !== 'object') return

      const data = payload as {
        roomId?: unknown
        from?: unknown
        to?: unknown
        promotion?: unknown
      }

      if (
        typeof data.roomId !== 'string' ||
        data.roomId.length > 100 ||
        typeof data.from !== 'string' ||
        typeof data.to !== 'string' ||
        (data.promotion !== undefined &&
          !['q', 'r', 'b', 'n'].includes(data.promotion as string))
      ) {
        throw new Error('Invalid Chess move.')
      }

      await verifyChessMembership(data.roomId)

      await mutateChessState(data.roomId, (state) =>
        makeChessMove(state, userId, {
          from: data.from as string,
          to: data.to as string,
          promotion: data.promotion as 'q' | 'r' | 'b' | 'n' | undefined,
        }),
      )
    } catch (error) {
      socket.emit(
        'chess:error',
        error instanceof Error ? error.message : 'Unable to make Chess move.',
      )
    }
  })


  socket.on('chess:restart:request', async (payload: unknown) => {
    try {
      if (!payload || typeof payload !== 'object') return
      const data = payload as { roomId?: unknown }
      if (typeof data.roomId !== 'string' || data.roomId.length > 100) {
        throw new Error('Invalid room.')
      }

      await verifyChessMembership(data.roomId)
      await mutateChessState(data.roomId, state =>
        requestChessRestart(state, userId),
      )
    } catch (error) {
      socket.emit('chess:error', error instanceof Error ? error.message : 'Unable to request restart.')
    }
  })

  socket.on('chess:restart:respond', async (payload: unknown) => {
    try {
      if (!payload || typeof payload !== 'object') return
      const data = payload as { roomId?: unknown; approved?: unknown }
      if (
        typeof data.roomId !== 'string' ||
        data.roomId.length > 100 ||
        typeof data.approved !== 'boolean'
      ) {
        throw new Error('Invalid restart response.')
      }

      await verifyChessMembership(data.roomId)
      await mutateChessState(data.roomId, state =>
        respondChessRestart(state, userId, data.approved as boolean),
      )
    } catch (error) {
      socket.emit('chess:error', error instanceof Error ? error.message : 'Unable to respond to restart.')
    }
  })
  socket.on('chess:rematch:request', async (payload: unknown) => {
    try {
      if (!payload || typeof payload !== 'object') return

      const data = payload as { roomId?: unknown }

      if (typeof data.roomId !== 'string' || data.roomId.length > 100) {
        throw new Error('Invalid room.')
      }

      await verifyChessMembership(data.roomId)

      await mutateChessState(data.roomId, (state) =>
        requestChessRematch(state, userId),
      )
    } catch (error) {
      socket.emit(
        'chess:error',
        error instanceof Error ? error.message : 'Unable to request Chess rematch.',
      )
    }
  })

  // ================= HANGMAN EVENTS =================

  socket.on('hangman:sync', async (payload: unknown) => {
    try {
      if (!payload || typeof payload !== 'object') return
      const data = payload as { roomId?: unknown }

      if (typeof data.roomId !== 'string' || data.roomId.length > 100) {
        throw new Error('Invalid room.')
      }

      await verifyHangmanMembership(data.roomId)
      await socket.join(data.roomId)

      const state = await loadHangmanState(data.roomId)
      socket.emit('hangman:state', toPublicHangmanState(state, userId))
    } catch (error) {
      socket.emit('hangman:error', error instanceof Error ? error.message : 'Unable to sync Hangman.')
    }
  })

  socket.on('hangman:start', async (payload: unknown) => {
    try {
      if (!payload || typeof payload !== 'object') return
      const data = payload as { roomId?: unknown; opponentId?: unknown }

      if (
        typeof data.roomId !== 'string' || data.roomId.length > 100 ||
        typeof data.opponentId !== 'string' || data.opponentId.length > 100 ||
        data.opponentId === userId
      ) throw new Error('Invalid players or room.')

      await verifyHangmanMembership(data.roomId)

      const opponent = await prisma.roomMember.findUnique({
        where: {
          userId_roomId: {
            userId: data.opponentId,
            roomId: data.roomId,
          },
        },
        select: { userId: true },
      })

      if (!opponent) throw new Error('Opponent is not a member of this room.')

      await loadHangmanState(data.roomId)
      await mutateHangmanState(data.roomId, state =>
        startHangmanMatch(state, userId, data.opponentId as string),
      )
    } catch (error) {
      socket.emit('hangman:error', error instanceof Error ? error.message : 'Unable to start Hangman.')
    }
  })

  socket.on('hangman:word:set', async (payload: unknown) => {
    try {
      if (!payload || typeof payload !== 'object') return
      const data = payload as { roomId?: unknown; word?: unknown }

      if (
        typeof data.roomId !== 'string' || data.roomId.length > 100 ||
        typeof data.word !== 'string' || data.word.length > 100
      ) throw new Error('Invalid Hangman word.')

      await verifyHangmanMembership(data.roomId)
      await mutateHangmanState(data.roomId, state =>
        setHangmanWord(state, userId, data.word as string),
      )
    } catch (error) {
      socket.emit('hangman:error', error instanceof Error ? error.message : 'Unable to set the word.')
    }
  })

  socket.on('hangman:guess', async (payload: unknown) => {
    try {
      if (!payload || typeof payload !== 'object') return
      const data = payload as { roomId?: unknown; letter?: unknown }

      if (
        typeof data.roomId !== 'string' || data.roomId.length > 100 ||
        typeof data.letter !== 'string' || data.letter.length > 10
      ) throw new Error('Invalid Hangman guess.')

      await verifyHangmanMembership(data.roomId)
      await mutateHangmanState(data.roomId, state =>
        guessHangmanLetter(state, userId, data.letter as string),
      )
    } catch (error) {
      socket.emit('hangman:error', error instanceof Error ? error.message : 'Unable to process guess.')
    }
  })

  socket.on('hangman:rematch:request', async (payload: unknown) => {
    try {
      if (!payload || typeof payload !== 'object') return
      const data = payload as { roomId?: unknown }

      if (typeof data.roomId !== 'string' || data.roomId.length > 100) {
        throw new Error('Invalid room.')
      }

      await verifyHangmanMembership(data.roomId)
      await mutateHangmanState(data.roomId, state =>
        requestHangmanRematch(state, userId),
      )
    } catch (error) {
      socket.emit('hangman:error', error instanceof Error ? error.message : 'Unable to request rematch.')
    }
  })

  socket.on('hangman:rematch:respond', async (payload: unknown) => {
    try {
      if (!payload || typeof payload !== 'object') return
      const data = payload as { roomId?: unknown; approved?: unknown }

      if (
        typeof data.roomId !== 'string' || data.roomId.length > 100 ||
        typeof data.approved !== 'boolean'
      ) throw new Error('Invalid rematch response.')

      await verifyHangmanMembership(data.roomId)
      await mutateHangmanState(data.roomId, state =>
        respondHangmanRematch(state, userId, data.approved as boolean),
      )
    } catch (error) {
      socket.emit('hangman:error', error instanceof Error ? error.message : 'Unable to respond to rematch.')
    }
  })

  // ================= DRAW GUESS SOCKET EVENTS =================

  socket.on('drawguess:sync', async (payload: unknown) => {
    try {
      if (!payload || typeof payload !== 'object') return
      const data = payload as { roomId?: unknown }

      if (typeof data.roomId !== 'string' || data.roomId.length > 100) {
        throw new Error('Invalid room.')
      }

      await verifyDrawGuessMembership(data.roomId)
      await socket.join(data.roomId)

      const state = await loadDrawGuessState(data.roomId)
      scheduleDrawGuessTimers(data.roomId, state)
      socket.emit('drawguess:state', toPrivateDrawGuessState(state, userId))
    } catch (error) {
      socket.emit('drawguess:error', error instanceof Error
        ? error.message
        : 'Unable to sync Draw & Guess.')
    }
  })

  socket.on('drawguess:start', async (payload: unknown) => {
    try {
      if (!payload || typeof payload !== 'object') return
      const data = payload as { roomId?: unknown }

      if (typeof data.roomId !== 'string' || data.roomId.length > 100) {
        throw new Error('Invalid room.')
      }

      await verifyDrawGuessMembership(data.roomId)

      const members = await prisma.roomMember.findMany({
        where: { roomId: data.roomId },
        orderBy: { joinedAt: 'asc' },
        select: { userId: true },
      })

      const playerIds = members.map(member => member.userId)

      await loadDrawGuessState(data.roomId)
      const next = await mutateDrawGuessState(data.roomId, state =>
        startDrawGuessGame(state, playerIds),
      )
      scheduleDrawGuessTimers(data.roomId, next)
    } catch (error) {
      socket.emit('drawguess:error', error instanceof Error
        ? error.message
        : 'Unable to start Draw & Guess.')
    }
  })

  socket.on('drawguess:word:select', async (payload: unknown) => {
    try {
      if (!payload || typeof payload !== 'object') return
      const data = payload as { roomId?: unknown; word?: unknown }

      if (
        typeof data.roomId !== 'string' || data.roomId.length > 100 ||
        typeof data.word !== 'string' || data.word.length > 40
      ) {
        throw new Error('Invalid word selection.')
      }

      await verifyDrawGuessMembership(data.roomId)
      const next = await mutateDrawGuessState(data.roomId, state =>
        selectDrawGuessWord(state, userId, data.word as string),
      )
      scheduleDrawGuessTimers(data.roomId, next)
    } catch (error) {
      socket.emit('drawguess:error', error instanceof Error
        ? error.message
        : 'Unable to select the word.')
    }
  })

  socket.on('drawguess:stroke:live', async (payload: unknown) => {
    try {
      if (!payload || typeof payload !== 'object') return

      const data = payload as {
        roomId?: unknown
        strokeId?: unknown
        points?: unknown
        point?: unknown
        color?: unknown
        width?: unknown
        mode?: unknown
      }

      if (
        typeof data.roomId !== 'string' || data.roomId.length > 100 ||
        typeof data.strokeId !== 'string' || data.strokeId.length > 80 ||
        typeof data.color !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(data.color) ||
        typeof data.width !== 'number' || !Number.isFinite(data.width) ||
        data.width < 1 || data.width > 30 ||
        (data.mode !== 'draw' && data.mode !== 'erase')
      ) {
        throw new Error('Invalid live drawing data.')
      }

      const points = Array.isArray(data.points)
        ? data.points
        : data.point ? [data.point] : []

      if (!points.length || points.length > 64) {
        throw new Error('Invalid drawing batch.')
      }

      for (const value of points) {
        if (!value || typeof value !== 'object') {
          throw new Error('Invalid drawing point.')
        }

        const point = value as { x?: unknown; y?: unknown }
        if (
          typeof point.x !== 'number' || !Number.isFinite(point.x) ||
          typeof point.y !== 'number' || !Number.isFinite(point.y) ||
          point.x < 0 || point.x > 1 || point.y < 0 || point.y > 1
        ) {
          throw new Error('Invalid drawing point.')
        }
      }

      const cacheKey = `${data.roomId}:${data.strokeId}`
      const now = Date.now()
      let entry = authorizedDrawGuessStrokes.get(cacheKey)

      if (!entry) {
        entry = { validatedAt: 0 }
        authorizedDrawGuessStrokes.set(cacheKey, entry)
      }

      if (entry.pending) {
        const allowed = await entry.pending
        if (!allowed) return
        entry.validatedAt = Date.now()
        entry.pending = undefined
      } else if (now - entry.validatedAt >= 1000) {
        const currentEntry = entry
        currentEntry.pending = (async () => {
          await verifyDrawGuessMembership(data.roomId as string)
          const state = await loadDrawGuessState(data.roomId as string)
          return (
            state.status === 'drawing' &&
            state.players[state.currentTurnIndex]?.userId === userId
          )
        })()

        try {
          const allowed = await currentEntry.pending
          currentEntry.pending = undefined
          if (!allowed) {
            authorizedDrawGuessStrokes.delete(cacheKey)
            return
          }
          currentEntry.validatedAt = Date.now()
        } catch (error) {
          authorizedDrawGuessStrokes.delete(cacheKey)
          throw error
        }
      }

      for (const [key, value] of authorizedDrawGuessStrokes) {
        if (!value.pending && now - value.validatedAt > 5000) {
          authorizedDrawGuessStrokes.delete(key)
        }
      }

      socket.to(data.roomId).emit('drawguess:stroke:live', {
        strokeId: data.strokeId,
        points,
        color: data.color,
        width: data.width,
        mode: data.mode,
      })
    } catch (error) {
      socket.emit(
        'drawguess:error',
        error instanceof Error ? error.message : 'Unable to sync live drawing.',
      )
    }
  })
  socket.on('drawguess:stroke', async (payload: unknown) => {
    try {
      if (!payload || typeof payload !== 'object') return
      const data = payload as {
        roomId?: unknown
        stroke?: unknown
      }

      if (
        typeof data.roomId !== 'string' || data.roomId.length > 100 ||
        !data.stroke || typeof data.stroke !== 'object'
      ) {
        throw new Error('Invalid drawing data.')
      }

      const stroke = data.stroke as {
        color: string
        width: number
        points: { x: number; y: number }[]
      }

      await verifyDrawGuessMembership(data.roomId)
      await mutateDrawGuessState(data.roomId, state =>
        addDrawGuessStroke(state, userId, stroke),
      )
    } catch (error) {
      socket.emit('drawguess:error', error instanceof Error
        ? error.message
        : 'Unable to add drawing stroke.')
    }
  })

  socket.on('drawguess:undo', async (payload: unknown) => {
    try {
      if (!payload || typeof payload !== 'object') return
      const data = payload as { roomId?: unknown }
      if (typeof data.roomId !== 'string' || data.roomId.length > 100) {
        throw new Error('Invalid room.')
      }
      await verifyDrawGuessMembership(data.roomId)
      const next = await mutateDrawGuessState(data.roomId, state =>
        undoLastDrawGuessStroke(state, userId),
      )
      scheduleDrawGuessTimers(data.roomId, next)
    } catch (error) {
      socket.emit('drawguess:error', error instanceof Error
        ? error.message
        : 'Unable to undo the last stroke.')
    }
  })

  socket.on('drawguess:stop', async (payload: unknown) => {
    try {
      if (!payload || typeof payload !== 'object') return

      const data = payload as { roomId?: unknown }

      if (typeof data.roomId !== 'string' || data.roomId.length > 100) {
        throw new Error('Invalid room.')
      }

      await verifyDrawGuessMembership(data.roomId)

      const next = await mutateDrawGuessState(data.roomId, state =>
        requestDrawGuessStop(state, userId),
      )

      scheduleDrawGuessTimers(data.roomId, next)
    } catch (error) {
      socket.emit(
        'drawguess:error',
        error instanceof Error ? error.message : 'Unable to request game stop.',
      )
    }
  })
  socket.on('drawguess:guess', async (payload: unknown) => {
    try {
      if (!payload || typeof payload !== 'object') return
      const data = payload as { roomId?: unknown; guess?: unknown }

      if (
        typeof data.roomId !== 'string' || data.roomId.length > 100 ||
        typeof data.guess !== 'string' || data.guess.length > 40
      ) {
        throw new Error('Invalid guess.')
      }

      await verifyDrawGuessMembership(data.roomId)

      const previous = await loadDrawGuessState(data.roomId)
      const next = await mutateDrawGuessState(data.roomId, state =>
        guessDrawGuessWord(state, userId, data.guess as string),
      )

      scheduleDrawGuessTimers(data.roomId, next)

      if (
        previous.status === 'drawing' &&
        previous.matchId === next.matchId &&
        next.lastRoundResult?.guessedBy === userId &&
        next.revision > previous.revision
      ) {
        io.to(data.roomId).emit('game:sound', {
          eventId: `${next.matchId}:${next.revision}:correct`,
          sound: 'correct',
        })
      }
    } catch (error) {
      socket.emit('drawguess:error', error instanceof Error
        ? error.message
        : 'Unable to submit guess.')
    }
  })

  // ================= END DRAW GUESS SOCKET EVENTS =================
  // ================= BLOCK BLAST SOCKET EVENTS =================

  socket.on('blockblast:sync', async (payload: unknown) => {
    try {
      if (!payload || typeof payload !== 'object') return
      const data = payload as { roomId?: unknown }

      if (typeof data.roomId !== 'string' || data.roomId.length > 100) {
        throw new Error('Invalid room.')
      }

      await verifyBlockBlastMembership(data.roomId)
      await socket.join(data.roomId)

      const state = await loadBlockBlastState(data.roomId)
      socket.emit('blockblast:state', state)
    } catch (error) {
      socket.emit('blockblast:error', error instanceof Error
        ? error.message
        : 'Unable to sync Block Blast.')
    }
  })

  socket.on('blockblast:start', async (payload: unknown) => {
    try {
      if (!payload || typeof payload !== 'object') return
      const data = payload as { roomId?: unknown }

      if (typeof data.roomId !== 'string' || data.roomId.length > 100) {
        throw new Error('Invalid room.')
      }

      await verifyBlockBlastMembership(data.roomId)

      const members = await prisma.roomMember.findMany({
        where: { roomId: data.roomId },
        orderBy: { joinedAt: 'asc' },
        select: { userId: true },
      })

      if (members.length !== 2) {
        throw new Error('Block Blast requires exactly two room members.')
      }

      await socket.join(data.roomId)

      await mutateBlockBlastState(data.roomId, state => ({
        state: startBlockBlastGame(
          state,
          members[0].userId,
          members[1].userId,
        ),
        result: undefined,
      }))
    } catch (error) {
      socket.emit('blockblast:error', error instanceof Error
        ? error.message
        : 'Unable to start Block Blast.')
    }
  })

  socket.on('blockblast:place', async (payload: unknown) => {
    try {
      if (!payload || typeof payload !== 'object') return

      const data = payload as {
        roomId?: unknown
        pieceIndex?: unknown
        row?: unknown
        col?: unknown
      }

      if (
        typeof data.roomId !== 'string' ||
        data.roomId.length > 100 ||
        !Number.isInteger(data.pieceIndex) ||
        !Number.isInteger(data.row) ||
        !Number.isInteger(data.col) ||
        (data.pieceIndex !== 0 && data.pieceIndex !== 1) ||
        (data.row as number) < 0 ||
        (data.row as number) > 7 ||
        (data.col as number) < 0 ||
        (data.col as number) > 7
      ) {
        throw new Error('Invalid Block Blast placement.')
      }

      await verifyBlockBlastMembership(data.roomId)

      const committed = await mutateBlockBlastState(
        data.roomId,
        state => {
          const placement = placeBlockBlastPiece(
            state,
            userId,
            data.pieceIndex as number,
            data.row as number,
            data.col as number,
          )

          return {
            state: placement.state,
            result: {
              clearedLines: placement.clearedLines,
              boardCleared: placement.boardCleared,
            },
          }
        },
      )

      const eventBase = `${committed.next.matchId}:${committed.next.revision}`

      io.to(data.roomId).emit('blockblast:sound', {
        eventId: `${eventBase}:place`,
        sound: 'blockPlace',
      })

      if (committed.result.clearedLines > 0) {
        io.to(data.roomId).emit('blockblast:sound', {
          eventId: `${eventBase}:line-clear`,
          sound: 'lineClear',
        })
      }

      if (committed.result.boardCleared) {
        io.to(data.roomId).emit('blockblast:sound', {
          eventId: `${eventBase}:board-clear`,
          sound: 'boardClear',
        })
      }
    } catch (error) {
      socket.emit('blockblast:error', error instanceof Error
        ? error.message
        : 'Unable to place Block Blast piece.')
    }
  })

  // ================= END BLOCK BLAST SOCKET EVENTS =================
  // ================= MULTIPLAYER IMAGE PUZZLE =================

  socket.on('puzzle:sync', async (payload: unknown) => {
    try {
      if (!payload || typeof payload !== 'object') return
      const data = payload as { roomId?: unknown }
      if (typeof data.roomId !== 'string' || data.roomId.length > 100) return

      const membership = await prisma.roomMember.findUnique({
        where: { userId_roomId: { userId, roomId: data.roomId } },
        select: { id: true },
      })

      if (!membership) {
        socket.emit('puzzle:error', 'You are not a member of this room.')
        return
      }

      const room = await prisma.room.findUnique({
        where: { id: data.roomId },
        select: { puzzleGameState: true, puzzleImageData: true },
      })

      if (!room) {
        socket.emit('puzzle:error', 'Room not found.')
        return
      }

      const state = parseImagePuzzleGameState(room.puzzleGameState)

      socket.emit('puzzle:state', {
        state,
        imageData: state ? room.puzzleImageData : null,
      })
    } catch (error) {
      console.error('Puzzle sync error:', error)
      socket.emit('puzzle:error', 'Unable to load the puzzle.')
    }
  })

  socket.on('puzzle:create', async (payload: unknown) => {
    try {
      if (!payload || typeof payload !== 'object') return

      const data = payload as {
        roomId?: unknown
        imageData?: unknown
        pieceCount?: unknown
        rows?: unknown
        columns?: unknown
      }

      if (
        typeof data.roomId !== 'string' ||
        data.roomId.length > 100 ||
        typeof data.imageData !== 'string' ||
        data.imageData.length > 700000 ||
        !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/.test(data.imageData) ||
        !isImagePuzzlePieceCount(data.pieceCount) ||
        !Number.isSafeInteger(data.rows) ||
        !Number.isSafeInteger(data.columns) ||
        (data.rows as number) < 1 ||
        (data.columns as number) < 1 ||
        (data.rows as number) * (data.columns as number) !== data.pieceCount
      ) {
        socket.emit('puzzle:error', 'Invalid puzzle image or difficulty.')
        return
      }

      const roomId = data.roomId

      const membership = await prisma.roomMember.findUnique({
        where: { userId_roomId: { userId, roomId } },
        select: { id: true },
      })

      if (!membership) {
        socket.emit('puzzle:error', 'You are not a member of this room.')
        return
      }

      const room = await prisma.room.findUnique({
        where: { id: roomId },
        select: { puzzleGameState: true },
      })

      if (!room) {
        socket.emit('puzzle:error', 'Room not found.')
        return
      }

      const previousState = parseImagePuzzleGameState(room.puzzleGameState)

      if (
        room.puzzleGameState !== null &&
        (!previousState || previousState.status !== 'completed')
      ) {
        socket.emit('puzzle:error', 'Finish the current puzzle before creating another.')
        return
      }

      const state = createImagePuzzleGameState({
        pieceCount: data.pieceCount,
        rows: data.rows as number,
        columns: data.columns as number,
        playerAId: userId,
        playerBId: null,
      })

      const saved = await prisma.room.updateMany({
        where: {
          id: roomId,
          puzzleGameState: room.puzzleGameState,
        },
        data: {
          puzzleGameState: serializeImagePuzzleGameState(state),
          puzzleImageData: data.imageData,
        },
      })

      if (!saved.count) {
        socket.emit('puzzle:error', 'Another player changed the puzzle. Please retry.')
        return
      }

      io.to(roomId).emit('puzzle:state', {
        state,
        imageData: data.imageData,
      })
    } catch (error) {
      console.error('Puzzle creation error:', error)
      socket.emit('puzzle:error', 'Unable to create the puzzle.')
    }
  })

  socket.on('puzzle:join', async (payload: unknown) => {
    try {
      if (!payload || typeof payload !== 'object') return
      const data = payload as { roomId?: unknown }

      if (typeof data.roomId !== 'string' || data.roomId.length > 100) return

      const roomId = data.roomId

      const membership = await prisma.roomMember.findUnique({
        where: { userId_roomId: { userId, roomId } },
        select: { id: true },
      })

      if (!membership) {
        socket.emit('puzzle:error', 'You are not a member of this room.')
        return
      }

      for (let attempt = 0; attempt < 5; attempt++) {
        const room = await prisma.room.findUnique({
          where: { id: roomId },
          select: { puzzleGameState: true },
        })

        if (!room) {
          socket.emit('puzzle:error', 'Room not found.')
          return
        }

        const current = parseImagePuzzleGameState(room.puzzleGameState)

        if (!current) {
          socket.emit('puzzle:error', 'No puzzle has been created yet.')
          return
        }

        const next = joinImagePuzzleGame(current, userId)

        if (next === current) {
          socket.emit('puzzle:state', { state: current })
          return
        }

        const saved = await prisma.room.updateMany({
          where: {
            id: roomId,
            puzzleGameState: room.puzzleGameState,
          },
          data: {
            puzzleGameState: serializeImagePuzzleGameState(next),
          },
        })

        if (saved.count) {
          io.to(roomId).emit('puzzle:state', { state: next })
          return
        }
      }

      socket.emit('puzzle:error', 'Puzzle changed repeatedly. Please retry.')
    } catch (error) {
      console.error('Puzzle join error:', error)
      socket.emit('puzzle:error', 'Unable to join the puzzle.')
    }
  })

  socket.on('puzzle:place', async (payload: unknown) => {
    try {
      if (!payload || typeof payload !== 'object') return

      const data = payload as {
        roomId?: unknown
        pieceId?: unknown
        x?: unknown
        y?: unknown
      }

      if (
        typeof data.roomId !== 'string' ||
        data.roomId.length > 100 ||
        typeof data.pieceId !== 'number' ||
        !Number.isSafeInteger(data.pieceId) ||
        typeof data.x !== 'number' ||
        !Number.isFinite(data.x) ||
        typeof data.y !== 'number' ||
        !Number.isFinite(data.y) ||
        data.x < 0 || data.x > 1 ||
        data.y < 0 || data.y > 1
      ) {
        socket.emit('puzzle:error', 'Invalid puzzle piece placement.')
        return
      }

      const roomId = data.roomId

      const membership = await prisma.roomMember.findUnique({
        where: { userId_roomId: { userId, roomId } },
        select: { id: true },
      })

      if (!membership) {
        socket.emit('puzzle:error', 'You are not a member of this room.')
        return
      }

      for (let attempt = 0; attempt < 5; attempt++) {
        const room = await prisma.room.findUnique({
          where: { id: roomId },
          select: { puzzleGameState: true },
        })

        if (!room) {
          socket.emit('puzzle:error', 'Room not found.')
          return
        }

        const current = parseImagePuzzleGameState(room.puzzleGameState)

        if (!current) {
          socket.emit('puzzle:error', 'Puzzle state is unavailable.')
          return
        }

        const result = placeImagePuzzlePiece(
          current,
          userId,
          data.pieceId,
          data.x,
          data.y,
        )

        if (result.outcome !== 'moved' && result.outcome !== 'placed') {
          socket.emit('puzzle:placement-result', {
            pieceId: data.pieceId,
            outcome: result.outcome,
          })
          return
        }

        const saved = await prisma.room.updateMany({
          where: {
            id: roomId,
            puzzleGameState: room.puzzleGameState,
          },
          data: {
            puzzleGameState: serializeImagePuzzleGameState(result.state),
          },
        })

        if (!saved.count) continue

        // Broadcast every drop, including incorrect placements.
        io.to(roomId).emit('puzzle:state', {
          state: result.state,
        })

        // Only correctly placed pieces produce a snap sound.
        if (result.outcome === 'placed') {
          io.to(roomId).emit('puzzle:sound', {
            eventId: `${roomId}:${result.state.revision}:snap`,
            sound: 'snap',
          })
        }

        return
      }

      socket.emit('puzzle:error', 'Puzzle changed repeatedly. Please try again.')
    } catch (error) {
      console.error('Puzzle placement error:', error)
      socket.emit('puzzle:error', 'Unable to place the puzzle piece.')
    }
  })
  socket.on('puzzle:rematch:request', async (payload: unknown) => {
    try {
      if (!payload || typeof payload !== 'object') return

      const data = payload as { roomId?: unknown }

      if (typeof data.roomId !== 'string' || data.roomId.length > 100) {
        socket.emit('puzzle:error', 'Invalid rematch request.')
        return
      }

      const roomId = data.roomId

      const membership = await prisma.roomMember.findUnique({
        where: { userId_roomId: { userId, roomId } },
        select: { id: true },
      })

      if (!membership) {
        socket.emit('puzzle:error', 'You are not a member of this room.')
        return
      }

      for (let attempt = 0; attempt < 5; attempt++) {
        const room = await prisma.room.findUnique({
          where: { id: roomId },
          select: { puzzleGameState: true },
        })

        if (!room) {
          socket.emit('puzzle:error', 'Room not found.')
          return
        }

        const current = parseImagePuzzleGameState(room.puzzleGameState)

        if (!current) {
          socket.emit('puzzle:error', 'Puzzle state is unavailable.')
          return
        }

        const result = requestImagePuzzleRematch(current, userId)

        if (result.outcome !== 'requested') {
          socket.emit('puzzle:rematch-result', {
            outcome: result.outcome,
          })
          return
        }

        const saved = await prisma.room.updateMany({
          where: {
            id: roomId,
            puzzleGameState: room.puzzleGameState,
          },
          data: {
            puzzleGameState: serializeImagePuzzleGameState(result.state),
          },
        })

        if (!saved.count) continue

        io.to(roomId).emit('puzzle:state', {
          state: result.state,
        })

        io.to(roomId).emit('puzzle:rematch-result', {
          outcome: 'requested',
          requestedBy: userId,
        })

        return
      }

      socket.emit('puzzle:error', 'Puzzle changed repeatedly. Please retry.')
    } catch (error) {
      console.error('Puzzle rematch request error:', error)
      socket.emit('puzzle:error', 'Unable to request a rematch.')
    }
  })

  socket.on('puzzle:rematch:respond', async (payload: unknown) => {
    try {
      if (!payload || typeof payload !== 'object') return

      const data = payload as {
        roomId?: unknown
        accept?: unknown
      }

      if (
        typeof data.roomId !== 'string' ||
        data.roomId.length > 100 ||
        typeof data.accept !== 'boolean'
      ) {
        socket.emit('puzzle:error', 'Invalid rematch response.')
        return
      }

      const roomId = data.roomId

      const membership = await prisma.roomMember.findUnique({
        where: { userId_roomId: { userId, roomId } },
        select: { id: true },
      })

      if (!membership) {
        socket.emit('puzzle:error', 'You are not a member of this room.')
        return
      }

      for (let attempt = 0; attempt < 5; attempt++) {
        const room = await prisma.room.findUnique({
          where: { id: roomId },
          select: { puzzleGameState: true },
        })

        if (!room) {
          socket.emit('puzzle:error', 'Room not found.')
          return
        }

        const current = parseImagePuzzleGameState(room.puzzleGameState)

        if (!current) {
          socket.emit('puzzle:error', 'Puzzle state is unavailable.')
          return
        }

        const result = respondImagePuzzleRematch(
          current,
          userId,
          data.accept,
        )

        if (result.outcome !== 'accepted' && result.outcome !== 'declined') {
          socket.emit('puzzle:rematch-result', {
            outcome: result.outcome,
          })
          return
        }

        const saved = await prisma.room.updateMany({
          where: {
            id: roomId,
            puzzleGameState: room.puzzleGameState,
          },
          data: result.outcome === 'accepted'
            ? {
                puzzleGameState: null,
                puzzleImageData: null,
              }
            : {
                puzzleGameState: serializeImagePuzzleGameState(result.state),
              },
        })

        if (!saved.count) continue

        io.to(roomId).emit('puzzle:state', result.outcome === 'accepted'
          ? {
              state: null,
              imageData: null,
            }
          : {
              state: result.state,
            })

io.to(roomId).emit('puzzle:rematch-result', {
          outcome: result.outcome,
          decidedBy: userId,
        })

        return
      }

      socket.emit('puzzle:error', 'Puzzle changed repeatedly. Please retry.')
    } catch (error) {
      console.error('Puzzle rematch response error:', error)
      socket.emit('puzzle:error', 'Unable to respond to the rematch.')
    }
  })
  // ================= END MULTIPLAYER IMAGE PUZZLE =================

  socket.on('disconnecting', () => {
    for (const room of socket.rooms) {
      if (room.startsWith('voice:')) {
        socket.to(room).emit('voice:peer-left', {
          socketId: socket.id,
        })

        const roomId = room.slice('voice:'.length)
        void io.in(room).fetchSockets().then(peers => {
          io.to(roomId).emit('voice:presence', peers
            .filter(peer => peer.id !== socket.id)
            .map(peer => ({
              socketId: peer.id,
              userId: peer.data.userId,
            })))
        })
      }
    }
  })
  socket.on('disconnecting', () => {
    for (const room of socket.rooms) {
      if (room !== socket.id && !room.startsWith('voice:')) {
        void broadcastRoomPresence(room, socket.id).catch(error => {
          console.error('Room presence disconnect error:', error)
        })
      }
    }
  })
  // ================= END HANGMAN EVENTS =================
  // ================= END CHESS EVENTS =================
  // ================= END CONNECT FOUR EVENTS =================
  // ================= END ROCK PAPER SCISSORS =================
  })
}
