import { Router } from 'express'
import { z } from 'zod'
import { prisma } from '../lib/prisma.js'
import { requireAuth } from '../middleware/auth.js'

const router = Router()

const createRoomSchema = z.object({
  name: z.string().trim().min(2).max(60),
  privacy: z.enum(['PRIVATE', 'PUBLIC']).optional(),
})

const joinRoomSchema = z.object({
  inviteCode: z.string().trim().min(1).max(100),
})

// Create a room. Its creator automatically becomes OWNER.
router.post('/', requireAuth, async (req, res) => {
  const validation = createRoomSchema.safeParse(req.body)

  if (!validation.success) {
    return res.status(400).json({
      success: false,
      message: 'Invalid room details',
      errors: validation.error.flatten().fieldErrors,
    })
  }

  try {
    const userId = res.locals.userId as string

    const room = await prisma.room.create({
      data: {
        name: validation.data.name,
        privacy: validation.data.privacy ?? 'PRIVATE',
        creatorId: userId,
        members: {
          create: {
            userId,
            role: 'OWNER',
          },
        },
      },
      select: {
        id: true,
        name: true,
        inviteCode: true,
        privacy: true,
        createdAt: true,
        members: {
          select: {
            role: true,
            userId: true,
          },
        },
      },
    })

    return res.status(201).json({
      success: true,
      message: 'Room created successfully',
      room,
    })
  } catch (error) {
    console.error('Create room error:', error)

    return res.status(500).json({
      success: false,
      message: 'Unable to create room',
    })
  }
})

// List rooms belonging to the authenticated user.
router.get('/', requireAuth, async (_req, res) => {
  try {
    const userId = res.locals.userId as string

    const memberships = await prisma.roomMember.findMany({
      where: { userId },
      orderBy: { joinedAt: 'desc' },
      select: {
        role: true,
        joinedAt: true,
        room: {
          select: {
            id: true,
            name: true,
            inviteCode: true,
            privacy: true,
            createdAt: true,
            updatedAt: true,
            creator: {
              select: {
                id: true,
                name: true,
              },
            },
            _count: {
              select: {
                members: true,
              },
            },
          },
        },
      },
    })

    return res.status(200).json({
      success: true,
      rooms: memberships.map(({ room, role, joinedAt }) => ({
        ...room,
        role,
        joinedAt,
        memberCount: room._count.members,
      })),
    })
  } catch (error) {
    console.error('List rooms error:', error)

    return res.status(500).json({
      success: false,
      message: 'Unable to fetch rooms',
    })
  }
})



// Search public YouTube videos. Only room members can search.
router.get('/:roomId/youtube/search', requireAuth, async (req, res) => {
  const roomId = String(req.params.roomId)
  const query = typeof req.query.q === 'string' ? req.query.q.trim() : ''

  if (query.length < 2 || query.length > 100) {
    return res.status(400).json({
      success: false,
      message: 'Search must be between 2 and 100 characters.',
    })
  }

  try {
    const userId = res.locals.userId as string
    const membership = await prisma.roomMember.findUnique({
      where: { userId_roomId: { userId, roomId } },
    })

    if (!membership) {
      return res.status(404).json({
        success: false,
        message: 'Room not found or you are not a member.',
      })
    }

    const apiKey = process.env.YOUTUBE_API_KEY
    if (!apiKey) {
      return res.status(503).json({
        success: false,
        message: 'YouTube search is not configured.',
      })
    }

    const params = new URLSearchParams({
      part: 'snippet',
      type: 'video',
      maxResults: '12',
      q: query,
      key: apiKey,
      safeSearch: 'moderate',
    })

    const response = await fetch(
      `https://www.googleapis.com/youtube/v3/search?${params.toString()}`,
    )

    const result = await response.json() as {
      error?: { message?: string }
      items?: Array<{
        id?: { videoId?: string }
        snippet?: {
          title?: string
          description?: string
          channelTitle?: string
          thumbnails?: {
            medium?: { url?: string }
            high?: { url?: string }
          }
        }
      }>
    }

    if (!response.ok) {
      console.error('YouTube API error:', result.error?.message)
      return res.status(502).json({
        success: false,
        message: 'YouTube search is temporarily unavailable.',
      })
    }

    const videos = (result.items ?? [])
      .filter((item) => typeof item.id?.videoId === 'string')
      .map((item) => ({
        videoId: item.id!.videoId!,
        title: item.snippet?.title ?? 'Untitled video',
        description: item.snippet?.description ?? '',
        channelTitle: item.snippet?.channelTitle ?? '',
        thumbnail:
          item.snippet?.thumbnails?.medium?.url ??
          item.snippet?.thumbnails?.high?.url ??
          '',
      }))

    return res.status(200).json({ success: true, videos })
  } catch (error) {
    console.error('YouTube search error:', error)
    return res.status(500).json({
      success: false,
      message: 'Unable to search YouTube videos.',
    })
  }
})
// Get room details. Only existing room members can access it.
router.get('/:roomId/games/tictactoe/leaderboard', requireAuth, async (req, res) => {
  try {
    const roomId = String(req.params.roomId)
    const userId = res.locals.userId as string
    const membership = await prisma.roomMember.findUnique({
      where: { userId_roomId: { userId, roomId } },
      select: { id: true },
    })

    if (!membership) {
      return res.status(404).json({
        success: false,
        message: 'Room not found or you are not a member.',
      })
    }

    const stats = await prisma.gamePlayerStat.findMany({
      where: { roomId, totalMatches: { gt: 0 } },
      orderBy: [
        { wins: 'desc' },
        { winRate: 'desc' },
        { totalMatches: 'desc' },
      ],
      take: 50,
      include: {
        user: { select: { id: true, name: true, avatar: true } },
      },
    })

    return res.status(200).json({
      success: true,
      leaderboard: stats.map((stat) => ({
        userId: stat.userId,
        name: stat.user.name,
        avatar: stat.user.avatar,
        wins: stat.wins,
        losses: stat.losses,
        draws: stat.draws,
        totalMatches: stat.totalMatches,
        winRate: stat.winRate,
      })),
    })
  } catch (error) {
    console.error('Tic-Tac-Toe leaderboard error:', error)
    return res.status(500).json({
      success: false,
      message: 'Unable to load the game leaderboard.',
    })
  }
})

router.get('/:roomId', requireAuth, async (req, res) => {
  try {
    const userId = res.locals.userId as string
    const roomId = String(req.params.roomId)

    const membership = await prisma.roomMember.findFirst({
      where: { userId, roomId },
      select: { role: true, joinedAt: true },
    })

    if (!membership) {
      return res.status(404).json({
        success: false,
        message: 'Room not found or you are not a member.',
      })
    }

    const room = await prisma.room.findUnique({
      where: { id: roomId },
      select: {
        id: true,
        name: true,
        inviteCode: true,
        privacy: true,
        activeActivity: true,
        watchVideoId: true,
        createdAt: true,
        creator: {
          select: { id: true, name: true },
        },
        members: {
          orderBy: { joinedAt: 'asc' },
          select: {
            role: true,
            joinedAt: true,
            user: {
              select: {
                id: true,
                name: true,
                avatar: true,
              },
            },
          },
        },
      },
    })

    if (!room) {
      return res.status(404).json({
        success: false,
        message: 'Room not found.',
      })
    }

    return res.status(200).json({
      success: true,
      room: {
        ...room,
        role: membership.role,
        joinedAt: membership.joinedAt,
        memberCount: room.members.length,
      },
    })
  } catch (error) {
    console.error('Room details error:', error)
    return res.status(500).json({
      success: false,
      message: 'Unable to load room details.',
    })
  }
})
// Join a room using its invite code.
router.post('/join', requireAuth, async (req, res) => {
  const validation = joinRoomSchema.safeParse(req.body)

  if (!validation.success) {
    return res.status(400).json({
      success: false,
      message: 'A valid invite code is required',
    })
  }

  try {
    const userId = res.locals.userId as string

    const room = await prisma.room.findUnique({
      where: { inviteCode: validation.data.inviteCode },
      select: {
        id: true,
        name: true,
        inviteCode: true,
        privacy: true,
      },
    })

    if (!room) {
      return res.status(404).json({
        success: false,
        message: 'Room not found. Check the invite code.',
      })
    }

    const existingMembership = await prisma.roomMember.findUnique({
      where: {
        userId_roomId: {
          userId,
          roomId: room.id,
        },
      },
    })

    const membership = await prisma.roomMember.upsert({
      where: {
        userId_roomId: {
          userId,
          roomId: room.id,
        },
      },
      create: {
        userId,
        roomId: room.id,
        role: 'MEMBER',
      },
      update: {},
      select: {
        role: true,
        joinedAt: true,
      },
    })

    return res.status(200).json({
      success: true,
      message: existingMembership
        ? 'You are already a member of this room'
        : 'Joined room successfully',
      alreadyMember: Boolean(existingMembership),
      room: {
        ...room,
        role: membership.role,
        joinedAt: membership.joinedAt,
      },
    })
  } catch (error) {
    console.error('Join room error:', error)

    return res.status(500).json({
      success: false,
      message: 'Unable to join room',
    })
  }
})

export default router




