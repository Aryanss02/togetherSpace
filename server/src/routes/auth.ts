import { Router } from 'express'
import { randomBytes, randomUUID } from 'node:crypto'
import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'
import { z } from 'zod'
import { prisma } from '../lib/prisma.js'
import { requireAuth } from '../middleware/auth.js'

const router = Router()

const registerSchema = z.object({
  name: z.string().trim().min(2).max(40),
  email: z.string().trim().email().max(254),
  password: z.string().min(8).max(72),
})

const loginSchema = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(1).max(72),
})

function createToken(userId: string) {
  const secret = process.env.JWT_SECRET

  if (!secret) {
    throw new Error('JWT_SECRET is not configured')
  }

  return jwt.sign({ userId }, secret, { expiresIn: '7d' })
}

router.post('/register', async (req, res) => {
  const validation = registerSchema.safeParse(req.body)

  if (!validation.success) {
    return res.status(400).json({
      success: false,
      message: 'Invalid registration details',
      errors: validation.error.flatten().fieldErrors,
    })
  }

  const name = validation.data.name
  const email = validation.data.email.toLowerCase()
  const password = validation.data.password

  try {
    const existingUser = await prisma.user.findUnique({
      where: { email },
    })

    if (existingUser) {
      return res.status(409).json({
        success: false,
        message: 'An account with this email already exists',
      })
    }

    const passwordHash = await bcrypt.hash(password, 12)

    const user = await prisma.user.create({
      data: {
        name,
        email,
        passwordHash,
      },
      select: {
        id: true,
        name: true,
        email: true,
        createdAt: true,
      },
    })

    return res.status(201).json({
      success: true,
      message: 'Account created successfully',
      token: createToken(user.id),
      user,
    })
  } catch (error) {
    console.error('Registration error:', error)

    return res.status(500).json({
      success: false,
      message: 'Unable to create account',
    })
  }
})

router.post('/login', async (req, res) => {
  const validation = loginSchema.safeParse(req.body)

  if (!validation.success) {
    return res.status(400).json({
      success: false,
      message: 'Invalid login details',
      errors: validation.error.flatten().fieldErrors,
    })
  }

  const email = validation.data.email.toLowerCase()
  const password = validation.data.password

  try {
    const user = await prisma.user.findUnique({
      where: { email },
    })

    if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
      return res.status(401).json({
        success: false,
        message: 'Invalid email or password',
      })
    }

    return res.status(200).json({
      success: true,
      message: 'Login successful',
      token: createToken(user.id),
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
      },
    })
  } catch (error) {
    console.error('Login error:', error)

    return res.status(500).json({
      success: false,
      message: 'Unable to log in',
    })
  }
})



// Guest session
const guestSchema = z.object({
  name: z.string().trim().min(2).max(40),
})

router.post('/guest', async (req, res) => {
  const validation = guestSchema.safeParse(req.body)

  if (!validation.success) {
    return res.status(400).json({ success: false, message: 'Guest name must be between 2 and 40 characters' })
  }

  try {
    const user = await prisma.user.create({
      data: {
        name: validation.data.name,
        email: `guest-${randomUUID()}@guest.togetherspace.local`,
        passwordHash: randomBytes(32).toString('hex'),
        isGuest: true,
      },
      select: { id: true, name: true, isGuest: true },
    })

    return res.status(201).json({
      success: true,
      message: 'Guest session created',
      token: createToken(user.id),
      user,
    })
  } catch (error) {
    console.error('Guest session error:', error)
    return res.status(500).json({ success: false, message: 'Unable to create guest session' })
  }
})
router.get('/me', requireAuth, async (_req, res) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: res.locals.userId as string },
      select: {
        id: true,
        name: true,
        email: true,
        avatar: true,
        bio: true,
        createdAt: true,
      },
    })

    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found',
      })
    }

    return res.status(200).json({
      success: true,
      user,
    })
  } catch (error) {
    console.error('Profile error:', error)

    return res.status(500).json({
      success: false,
      message: 'Unable to fetch profile',
    })
  }
})
export default router
