import { useCallback, useEffect, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'
import { ArrowLeft, Eraser, Pencil, Play, RotateCcw, Volume2, VolumeX } from 'lucide-react'
import type { Socket } from 'socket.io-client'

type Point = { x: number; y: number }

type Stroke = {
  id: string
  userId: string
  color: string
  width: number
  mode?: 'draw' | 'erase'
  points: Point[]
}

type Player = { userId: string; score: number }

type DrawGuessState = {
  version: 1
  revision: number
  matchId: string
  players: Player[]
  currentTurnIndex: number
  round: number
  status: 'waiting' | 'choosing' | 'drawing' | 'finished'
  wordChoices?: string[]
  secretWord?: string
  wordLength?: number | null
  hintedPositions?: number[]
  hintedLetters?: { position: number; letter: string }[]
  stopRequests?: string[]
  deadline: number | null
  strokes: Stroke[]
  lastRoundResult: { word: string; guessedBy: string | null } | null
}

type Props = {
  socket: Socket | null
  roomId: string
  userId: string
  members: { user: { id: string; name: string } }[]
  muted: boolean
  play: (sound: 'move' | 'win' | 'draw' | 'rematch' | 'notification' | 'snap' | 'correct' | 'countdown') => void
  toggleMuted: () => void
  onBack: () => void
}

const COLORS = ['#111827', '#ef4444', '#f97316', '#eab308', '#22c55e', '#3b82f6', '#a855f7', '#ec4899']
const CANVAS_WIDTH = 900
const CANVAS_HEIGHT = 500

export default function DrawGuessGame({
  socket, roomId, userId, members, muted, toggleMuted, onBack,
}: Props) {
  const [game, setGame] = useState<DrawGuessState | null>(null)
  const [guess, setGuess] = useState('')
  const [error, setError] = useState('')
  const [color, setColor] = useState(COLORS[0])
  const [brushWidth, setBrushWidth] = useState(5)
  const [tool, setTool] = useState<'draw' | 'erase'>('draw')
  const [remaining, setRemaining] = useState(120)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const activeStrokeRef = useRef<Point[] | null>(null)
  const activeStrokeIdRef = useRef<string | null>(null)
  const remoteStrokePointsRef = useRef(new Map<string, Point>())
  const pendingLivePointsRef = useRef<Point[]>([])
  const liveFlushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const currentPlayer = game?.players[game.currentTurnIndex]
  const isDrawer = currentPlayer?.userId === userId
  const myChoices = game?.wordChoices ?? []
  const memberName = useCallback((id: string) => {
    return members.find(member => member.user.id === id)?.user.name ?? 'Player'
  }, [members])

  useEffect(() => {
    if (!socket) return

    const handleState = (state: DrawGuessState) => {
      if (!state || !Array.isArray(state.players) || !Array.isArray(state.strokes)) return
      setGame(current => current && current.matchId === state.matchId && state.revision < current.revision
        ? current
        : state)
      setError('')
      setGuess('')
    }

    const handleError = (message: string) => setError(message || 'Something went wrong.')

    const handleLiveStroke = (data: {
      strokeId: string
      points?: Point[]
      point?: Point
      color: string
      width: number
      mode: 'draw' | 'erase'
    }) => {
      const ctx = canvasRef.current?.getContext('2d')
      const points = data.points ?? (data.point ? [data.point] : [])
      if (!ctx || !data?.strokeId || !points.length) return

      ctx.globalCompositeOperation = data.mode === 'erase' ? 'destination-out' : 'source-over'
      ctx.strokeStyle = data.color
      ctx.fillStyle = data.color
      ctx.lineWidth = data.width
      ctx.lineCap = 'round'
      ctx.lineJoin = 'round'

      let previous = remoteStrokePointsRef.current.get(data.strokeId)
      for (const point of points) {
        ctx.beginPath()
        if (previous) {
          ctx.moveTo(previous.x * CANVAS_WIDTH, previous.y * CANVAS_HEIGHT)
          ctx.lineTo(point.x * CANVAS_WIDTH, point.y * CANVAS_HEIGHT)
          ctx.stroke()
        } else {
          ctx.arc(point.x * CANVAS_WIDTH, point.y * CANVAS_HEIGHT, data.width / 2, 0, Math.PI * 2)
          ctx.fill()
        }
        previous = point
      }

      if (previous) remoteStrokePointsRef.current.set(data.strokeId, previous)
      ctx.globalCompositeOperation = 'source-over'
    }

    const sync = () => socket.emit('drawguess:sync', { roomId })

    socket.on('drawguess:state', handleState)
    socket.on('drawguess:error', handleError)
    socket.on('drawguess:stroke:live', handleLiveStroke)
    socket.on('connect', sync)
    if (socket.connected) sync()

    return () => {
      socket.off('drawguess:state', handleState)
      socket.off('drawguess:error', handleError)
      socket.off('drawguess:stroke:live', handleLiveStroke)
      socket.off('connect', sync)
    }
  }, [socket, roomId])

  useEffect(() => {
    if (!game?.deadline || game.status !== 'drawing') {
      setRemaining(120)
      return
    }

    const update = () => setRemaining(Math.max(0, Math.ceil((game.deadline! - Date.now()) / 1000)))
    update()
    const interval = window.setInterval(update, 250)
    return () => window.clearInterval(interval)
  }, [game?.deadline, game?.status])

  useEffect(() => {
    const canvas = canvasRef.current
    const context = canvas?.getContext('2d')
    if (!canvas || !context) return

    // Preserve the in-progress local stroke during remote state updates.
    if (activeStrokeRef.current) return

    context.clearRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT)
    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT)
    context.lineCap = 'round'
    context.lineJoin = 'round'

    for (const stroke of game?.strokes ?? []) {
      if (!stroke.points.length) continue
      context.globalCompositeOperation = stroke.mode === 'erase' ? 'destination-out' : 'source-over'
      context.beginPath()
      context.strokeStyle = stroke.color
      context.lineWidth = stroke.width
      context.moveTo(stroke.points[0].x * CANVAS_WIDTH, stroke.points[0].y * CANVAS_HEIGHT)
      for (const point of stroke.points.slice(1)) {
        context.lineTo(point.x * CANVAS_WIDTH, point.y * CANVAS_HEIGHT)
      }
      context.stroke()
    }
    context.globalCompositeOperation = 'source-over'
  }, [game?.strokes])

  const getPoint = (event: ReactPointerEvent<HTMLCanvasElement>): Point => {
    const rect = event.currentTarget.getBoundingClientRect()
    return {
      x: Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width)),
      y: Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height)),
    }
  }

  const flushLivePoints = () => {
    const points = pendingLivePointsRef.current
    const strokeId = activeStrokeIdRef.current
    if (liveFlushTimerRef.current !== null) {
      clearTimeout(liveFlushTimerRef.current)
      liveFlushTimerRef.current = null
    }
    if (!points.length || !socket || !strokeId) return

    pendingLivePointsRef.current = []
    socket.emit('drawguess:stroke:live', {
      roomId, strokeId, points,
      color,
      width: tool === 'erase' ? Math.max(brushWidth, 18) : brushWidth,
      mode: tool,
    })
  }

  const startDrawing = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!isDrawer || game?.status !== 'drawing') return

    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)

    const point = getPoint(event)
    activeStrokeRef.current = [point]
    pendingLivePointsRef.current = [point]
    const strokeId = crypto.randomUUID()
    activeStrokeIdRef.current = strokeId


    // Render immediately, including a tap without pointer movement.
    const context = canvasRef.current?.getContext('2d')
    if (!context) return

    const width = tool === 'erase' ? Math.max(brushWidth, 18) : brushWidth

    context.globalCompositeOperation =
      tool === 'erase' ? 'destination-out' : 'source-over'
    context.fillStyle = color
    context.beginPath()
    context.arc(
      point.x * CANVAS_WIDTH,
      point.y * CANVAS_HEIGHT,
      width / 2,
      0,
      Math.PI * 2,
    )
    context.fill()
    context.globalCompositeOperation = 'source-over'
  }

  const continueDrawing = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!activeStrokeRef.current) return

    event.preventDefault()

    const context = canvasRef.current?.getContext('2d')
    if (!context) return

    const nativeEvent = event.nativeEvent
    const coalescedEvents = nativeEvent.getCoalescedEvents?.() ?? []
    const pointerEvents = coalescedEvents.length
      ? coalescedEvents
      : [nativeEvent]

    for (const pointerEvent of pointerEvents) {
      const rect = event.currentTarget.getBoundingClientRect()
      const next: Point = {
        x: Math.min(1, Math.max(0, (pointerEvent.clientX - rect.left) / rect.width)),
        y: Math.min(1, Math.max(0, (pointerEvent.clientY - rect.top) / rect.height)),
      }

      const points = activeStrokeRef.current
      if (!points || points.length >= 250) break

      const previous = points[points.length - 1]
      points.push(next)

      pendingLivePointsRef.current.push(next)
      if (pendingLivePointsRef.current.length >= 24) {
        flushLivePoints()
      } else if (liveFlushTimerRef.current === null) {
        liveFlushTimerRef.current = setTimeout(flushLivePoints, 30)
      }

      context.globalCompositeOperation =
        tool === 'erase' ? 'destination-out' : 'source-over'
      context.beginPath()
      context.strokeStyle = color
      context.lineWidth = tool === 'erase' ? Math.max(brushWidth, 18) : brushWidth
      context.lineCap = 'round'
      context.lineJoin = 'round'
      context.moveTo(previous.x * CANVAS_WIDTH, previous.y * CANVAS_HEIGHT)
      context.lineTo(next.x * CANVAS_WIDTH, next.y * CANVAS_HEIGHT)
      context.stroke()
    }

    context.globalCompositeOperation = 'source-over'
  }

  const finishDrawing = () => {
    const points = activeStrokeRef.current
    flushLivePoints()
    activeStrokeRef.current = null
    activeStrokeIdRef.current = null

    if (!socket || !points?.length || !isDrawer) return

    socket.emit('drawguess:stroke', {
      roomId,
      stroke: {
        color,
        width: tool === 'erase' ? Math.max(brushWidth, 18) : brushWidth,
        mode: tool,
        points,
      },
    })
  }
  const startGame = () => {
    setError('')
    socket?.emit('drawguess:start', { roomId })
  }

  const requestStop = () => {
    socket?.emit('drawguess:stop', { roomId })
  }

  const selectWord = (word: string) => {
    socket?.emit('drawguess:word:select', { roomId, word })
  }

  const submitGuess = (event: React.FormEvent) => {
    event.preventDefault()
    const value = guess.trim()
    if (!value || !socket) return
    socket.emit('drawguess:guess', { roomId, guess: value })
    setGuess('')
  }



  return (
    <section className="w-full space-y-5 text-white">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button onClick={onBack} className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-4 py-2 text-sm hover:bg-white/10">
          <ArrowLeft size={16} /> Games
        </button>
        <div className="flex items-center gap-3">
          <span className="rounded-full bg-violet-500/15 px-3 py-1 text-sm text-violet-300">Draw & Guess</span>
          <button onClick={toggleMuted} title={muted ? 'Unmute sounds' : 'Mute sounds'} className="rounded-xl border border-white/10 p-2 hover:bg-white/10">
            {muted ? <VolumeX size={18} /> : <Volume2 size={18} />}
          </button>
        </div>
      </div>

      {error && <div role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">{error}</div>}

      <div className="grid gap-4 lg:grid-cols-[1fr_260px]">
        <div className="min-w-0 space-y-3 rounded-2xl border border-white/10 bg-[#171923] p-3 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-sm text-gray-400">Round {game?.round ?? 0}</p>
              <p className="font-semibold">
                {game?.status === 'choosing'
                  ? isDrawer ? 'Choose a word to draw' : `${memberName(currentPlayer?.userId ?? '')} is choosing a word`
                  : game?.status === 'drawing'
                    ? isDrawer ? 'Your turn â€” draw the word!' : `${memberName(currentPlayer?.userId ?? '')} is drawing`
                    : game?.status === 'finished' ? 'Game finished' : 'Ready to play?'}
              </p>
            </div>
            {game?.status === 'drawing' && (
              <div className={`rounded-xl px-4 py-2 font-mono text-lg font-bold ${remaining <= 10 ? 'bg-red-500/20 text-red-300' : 'bg-white/5'}`}>
                00:{String(remaining).padStart(2, '0')}
              </div>
            )}
          </div>

          {game?.status === 'choosing' && isDrawer && (
            <div className="rounded-xl bg-violet-500/10 p-4">
              <p className="mb-3 text-sm text-violet-200">Choose one secret word. Only you can see these choices.</p>
              <div className="flex flex-wrap gap-2">
                {myChoices.map(word => (
                  <button key={word} onClick={() => selectWord(word)} className="rounded-xl bg-violet-600 px-4 py-2 font-semibold hover:bg-violet-500">
                    {word}
                  </button>
                ))}
              </div>
            </div>
          )}

          {game?.status === 'drawing' && isDrawer && (
            <div className="space-y-3">
              <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-4 py-2 text-center">
                <span className="mr-2 text-xs uppercase tracking-wider text-emerald-300">Your word</span>
                <span className="text-lg font-bold tracking-wide text-emerald-100">{game.secretWord ?? '—'}</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
              {COLORS.map(item => (
                <button key={item} onClick={() => setColor(item)} aria-label={`Select ${item}`} className={`h-7 w-7 rounded-full border-2 ${color === item ? 'border-white' : 'border-white/20'}`} style={{ backgroundColor: item }} />
              ))}
              <input aria-label="Brush size" type="range" min="1" max="30" value={brushWidth} onChange={event => setBrushWidth(Number(event.target.value))} className="w-24" />
                            <button onClick={() => setTool('draw')} title="Pencil" aria-pressed={tool === 'draw'} className={`rounded-lg p-2 ${tool === 'draw' ? 'bg-violet-600' : 'bg-white/10 hover:bg-white/20'}`}><Pencil size={17} /></button>
              <button onClick={() => setTool('erase')} title="Eraser" aria-pressed={tool === 'erase'} className={`rounded-lg p-2 ${tool === 'erase' ? 'bg-violet-600' : 'bg-white/10 hover:bg-white/20'}`}><Eraser size={17} /></button>
              <span className="text-xs text-gray-400"><Pencil size={13} className="mr-1 inline" /> Drawing tools</span>
              <button
                onClick={() => socket?.emit('drawguess:undo', { roomId })}
                disabled={!game.strokes.length}
                title="Undo last stroke"
                className="inline-flex items-center gap-2 rounded-lg bg-white/10 px-3 py-2 text-sm hover:bg-white/20 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <RotateCcw size={16} /> Undo
              </button>
              </div>
            </div>
          )}

          {(game?.status === 'drawing' || game?.status === 'choosing') && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/20 bg-amber-500/5 px-3 py-2">
              <div className="text-xs text-amber-200">
                {(game.stopRequests ?? []).length > 0
                  ? `Stop requested by ${(game.stopRequests ?? []).length} of ${game.players.length} players.`
                  : 'The game continues until everyone agrees to stop.'}
              </div>
              <button
                onClick={requestStop}
                disabled={(game.stopRequests ?? []).includes(userId)}
                className="rounded-lg border border-amber-400/30 px-3 py-1.5 text-xs font-semibold text-amber-200 hover:bg-amber-500/10 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {(game.stopRequests ?? []).includes(userId) ? 'Stop requested' : 'Request to stop'}
              </button>
            </div>
          )}

          <div className="overflow-hidden rounded-xl bg-white">
            <canvas
              ref={canvasRef}
              width={CANVAS_WIDTH}
              height={CANVAS_HEIGHT}
              className={`block h-auto max-h-[520px] w-full touch-none ${isDrawer && game?.status === 'drawing' ? 'cursor-crosshair' : 'cursor-default'}`}
              onPointerDown={startDrawing}
              onPointerMove={continueDrawing}
              onPointerUp={finishDrawing}
              onPointerCancel={finishDrawing}
            />
          </div>

          {game?.status === 'drawing' && !isDrawer && (
            <div className="rounded-xl border border-violet-500/20 bg-violet-500/10 px-4 py-3 text-center">
              <p className="mb-2 text-xs uppercase tracking-wider text-violet-300">Guess the word</p>
              <div className="flex flex-wrap justify-center gap-2">
                {Array.from({ length: game.wordLength ?? 0 }, (_, index) => {
                  const hint = game.hintedLetters?.find(item => item.position === index)
                  return (
                    <span key={index} className="flex h-10 min-w-8 items-center justify-center border-b-2 border-violet-300 px-1 text-xl font-bold uppercase">
                      {hint?.letter ?? ''}
                    </span>
                  )
                })}
              </div>
              <p className="mt-2 text-xs text-gray-400">
                {game.hintedLetters?.length ? `${game.hintedLetters.length} letter hint${game.hintedLetters.length === 1 ? '' : 's'} revealed` : 'Letters will be revealed as time passes'}
              </p>
            </div>
          )}

          {game?.status === 'drawing' && !isDrawer && (
            <form onSubmit={submitGuess} className="flex gap-2">
              <input value={guess} onChange={event => setGuess(event.target.value)} maxLength={40} placeholder="Type your guess..." className="min-w-0 flex-1 rounded-xl border border-white/10 bg-white/5 px-4 py-3 text-white outline-none focus:border-violet-500" />
              <button type="submit" disabled={!guess.trim()} className="rounded-xl bg-violet-600 px-5 font-semibold hover:bg-violet-500 disabled:opacity-40">Guess</button>
            </form>
          )}

          {game?.status === 'finished' && (
            <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/10 p-4 text-center">
              <p className="text-lg font-bold text-emerald-300">Game stopped by mutual agreement</p>
              <p className="mt-1 text-sm text-gray-300">Everyone agreed to end the game.</p>
            </div>
          )}

          {(!game || game.status === 'waiting') && (
            <div className="space-y-3 py-5 text-center">
              <p className="text-gray-300">Draw a word while everyone else tries to guess it.</p>
              <p className="text-sm text-gray-500">6“6 players Â· 60 seconds per drawing turn</p>
              <button onClick={startGame} disabled={!socket || members.length < 2 || members.length > 6} className="mx-auto inline-flex items-center gap-2 rounded-xl bg-violet-600 px-6 py-3 font-semibold hover:bg-violet-500 disabled:opacity-40">
                <Play size={17} /> Start game
              </button>
              {members.length < 2 && <p className="text-sm text-amber-300">At least 2 room members are required.</p>}
              {members.length > 6 && <p className="text-sm text-amber-300">This game supports up to 6 room members.</p>}
            </div>
          )}

          {game?.status === 'choosing' && !isDrawer && (
            <p className="py-4 text-center text-sm text-gray-400">Waiting for the drawer to choose a wordâ€¦</p>
          )}
        </div>

        <aside className="space-y-4 rounded-2xl border border-white/10 bg-[#171923] p-4">
          <div>
            <h3 className="mb-3 font-semibold">Players & scores</h3>
            <div className="space-y-2">
              {[...(game?.players ?? [])].sort((a, b) => b.score - a.score).map((player, index) => (
                <div key={player.userId} className="flex items-center justify-between rounded-xl bg-white/5 px-3 py-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{memberName(player.userId)} {player.userId === userId ? '(You)' : ''}</p>
                    {game?.players[game.currentTurnIndex]?.userId === player.userId && game.status !== 'finished' && (
                      <p className="text-xs text-violet-300">{game.status === 'choosing' ? 'Choosing word' : 'Drawing'}</p>
                    )}
                  </div>
                  <span className="font-mono font-bold">{player.score}</span>
                  {index === 0 && player.score > 0 && <span className="text-xs text-amber-300">Leader</span>}
                </div>
              ))}
              {!game?.players.length && <p className="text-sm text-gray-500">Scores will appear here.</p>}
            </div>
          </div>

          {game?.lastRoundResult && (
            <div className="rounded-xl bg-white/5 p-3">
              <p className="text-xs uppercase tracking-wide text-gray-500">Previous word</p>
              <p className="mt-1 font-semibold">{game.lastRoundResult.word}</p>
              <p className="text-sm text-gray-400">
                {game.lastRoundResult.guessedBy
                  ? `Guessed by ${memberName(game.lastRoundResult.guessedBy)}`
                  : 'Time ran out'}
              </p>
            </div>
          )}

          {game?.status === 'finished' && (
            <button onClick={startGame} className="flex w-full items-center justify-center gap-2 rounded-xl bg-violet-600 px-4 py-3 font-semibold hover:bg-violet-500">
              <RotateCcw size={16} /> Play again
            </button>
          )}
        </aside>
      </div>
    </section>
  )
}
