import { Server, type Socket } from 'socket.io'
import jwt from 'jsonwebtoken'
import { prisma } from './lib/prisma.js'

type TicTacToeState = {
  board: (string | null)[]
  players: { X: string | null; O: string | null }
  currentTurn: 'X' | 'O'
  status: 'waiting' | 'playing' | 'won' | 'draw'
  winner: 'X' | 'O' | null
  version?: number
}

function createGameState(): TicTacToeState {
  return {
    board: Array(9).fill(null),
    players: { X: null, O: null },
    currentTurn: 'X',
    status: 'waiting',
    winner: null,
    version: 2,
  }
}

function getGameWinner(board: (string | null)[]): string | null {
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
type AuthenticatedSocket = Socket & {
  data: { userId?: string }
}

export function registerSocketHandlers(io: Server) {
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

    if (!userId) {
      socket.disconnect(true)
      return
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
          socket.emit('room:activity', {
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

          let gameState: TicTacToeState | null = null
          if (room.gameState) {
            try {
              gameState = JSON.parse(room.gameState) as TicTacToeState
            } catch {
              gameState = null
            }
          }

          if (!gameState || gameState.version !== 2) {
            gameState = createGameState()
            await prisma.room.update({
              where: { id: roomId },
              data: { gameState: JSON.stringify(gameState) },
            })
          }

          socket.emit('game:state', gameState)
        }
      } catch (error) {
        console.error('Socket room join error:', error)
        socket.emit('room:error', 'Unable to join room chat.')
      }
    })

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

        const room = await prisma.room.findUnique({
          where: { id: data.roomId },
          select: { gameState: true },
        })

        if (!room) return

        let state = room.gameState
          ? JSON.parse(room.gameState) as TicTacToeState
          : null

        if (!state || state.version !== 2) {
          await prisma.room.update({
            where: { id: data.roomId },
            data: { gameState: JSON.stringify(state) },
          })
        }

        socket.emit('game:state', state)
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

        let state = room.gameState
          ? JSON.parse(room.gameState) as TicTacToeState
          : null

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

        state = {
          ...state,
          board,
          currentTurn: mark === 'X' ? 'O' : 'X',
          status: winner ? 'won' : draw ? 'draw' : 'playing',
          winner,
        }

        await prisma.room.update({
          where: { id: data.roomId },
          data: { gameState: JSON.stringify(state) },
        })

        io.to(data.roomId).emit('game:state', state)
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

        let previousStarter: string | null = null
        if (room?.gameState) {
          try {
            const previous = JSON.parse(room.gameState) as TicTacToeState
            if (previous.status === 'playing') {
              socket.emit('game:error', 'The current match is still in progress.')
              return
            }
            previousStarter = previous.players?.X ?? null
          } catch {
            previousStarter = null
          }
        }

        const firstMember = members[0].userId
        const secondMember = members[1].userId

        const nextStarter = previousStarter === firstMember
          ? secondMember
          : firstMember

        const otherPlayer = nextStarter === firstMember
          ? secondMember
          : firstMember

        const state: TicTacToeState = {
          board: Array(9).fill(null),
          version: 2,
          players: { X: nextStarter, O: otherPlayer },
          currentTurn: 'X',
          status: 'playing',
          winner: null,
        }

        await prisma.room.update({
          where: { id: data.roomId },
          data: { gameState: JSON.stringify(state) },
        })

        io.to(data.roomId).emit('game:state', state)
      } catch (error) {
        console.error('Game start error:', error)
        socket.emit('game:error', 'Unable to start the game.')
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
  })
}





