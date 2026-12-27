import 'dotenv/config'
import { createServer } from 'node:http'
import { Server } from 'socket.io'
import app from './app.js'
import { registerSocketHandlers } from './socket.js'

const PORT = Number(process.env.PORT) || 5000
const allowedOrigins = (process.env.CLIENT_URL ?? 'http://localhost:5173')
  .split(',')
  .map((origin) => origin.trim())

const httpServer = createServer(app)
const io = new Server(httpServer, {
  cors: {
    origin: allowedOrigins,
    credentials: true,
  },
})

registerSocketHandlers(io)

httpServer.listen(PORT, () => {
  console.log(`TogetherSpace API and Socket.IO running at http://localhost:${PORT}`)
})

process.on('SIGTERM', () => {
  io.close(() => process.exit(0))
})
