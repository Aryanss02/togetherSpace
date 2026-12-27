import express from 'express'
import cors from 'cors'
import helmet from 'helmet'
import { prisma } from './lib/prisma.js'
import authRouter from './routes/auth.js'
import roomsRouter from './routes/rooms.js'

const app = express()

const allowedOrigins = (process.env.CLIENT_URL ?? 'http://localhost:5173')
  .split(',')
  .map((origin) => origin.trim())

app.use(helmet())
app.use(cors({
  origin: allowedOrigins,
  credentials: true,
}))
app.use(express.json({ limit: '1mb' }))
app.use('/api/auth', authRouter)
app.use('/api/rooms', roomsRouter)

app.get('/api/health', (_req, res) => {
  res.status(200).json({
    success: true,
    message: 'TogetherSpace API is running',
    timestamp: new Date().toISOString(),
  })
})

app.get('/api/health/db', async (_req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`

    res.status(200).json({
      success: true,
      message: 'Database connection successful',
    })
  } catch {
    res.status(503).json({
      success: false,
      message: 'Database connection unavailable',
    })
  }
})

export default app

