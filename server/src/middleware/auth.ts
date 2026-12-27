import type { RequestHandler } from 'express'
import jwt from 'jsonwebtoken'

export const requireAuth: RequestHandler = (req, res, next) => {
  const secret = process.env.JWT_SECRET
  const authorization = req.headers.authorization

  if (!secret || !authorization?.startsWith('Bearer ')) {
    res.status(401).json({
      success: false,
      message: 'Authentication required',
    })
    return
  }

  try {
    const token = authorization.slice(7)
    const payload = jwt.verify(token, secret) as jwt.JwtPayload

    if (typeof payload.userId !== 'string') {
      res.status(401).json({
        success: false,
        message: 'Invalid authentication token',
      })
      return
    }

    res.locals.userId = payload.userId
    next()
  } catch {
    res.status(401).json({
      success: false,
      message: 'Invalid or expired token',
    })
  }
}
