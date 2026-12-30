import { useEffect, useMemo, useRef, useState, type ChangeEvent, type PointerEvent as ReactPointerEvent } from 'react'
import {
  ArrowLeft, CheckCircle2, Eye, ImagePlus, LoaderCircle,
  Trophy, Users, Volume2, VolumeX, RefreshCw,
} from 'lucide-react'
import type { Socket } from 'socket.io-client'
import type { GameSound } from '../hooks/useGameSounds'
import JigsawPieceGraphic from './JigsawPieceGraphic'

type PieceCount = 50 | 60 | 70 | 80 | 90 | 100 | 110 | 120 | 130 | 140 | 150 | 160 | 170 | 180 | 190 | 200 | 210 | 220 | 230 | 240 | 250 | 260 | 270 | 280 | 290 | 300

type PuzzleRematch = {
  status: 'pending' | 'declined'
  requestedBy: string
  decidedBy: string | null
}

type PuzzleState = {
  version: 2
  revision: number
  status: 'waiting' | 'playing' | 'completed'
  pieceCount: PieceCount
  rows: number
  columns: number
  playerIds: { A: string; B: string | null }
  scores: { A: number; B: number }
  shuffledPieceIds: number[]
  placedBy: Record<string, string>
  positions: Record<string, { x: number; y: number; by: string }>
  rematch: PuzzleRematch | null
}

type ActiveDrag = {
  pieceId: number
  pointerId: number
  clientX: number
  clientY: number
  offsetX: number
  offsetY: number
}

type Props = {
  socket: Socket | null
  roomId: string
  userId: string
  members: { user: { id: string; name: string } }[]
  onBack: () => void
  muted: boolean
  play: (sound: GameSound) => void
  toggleMuted: () => void
}

const PIECE_COUNTS: PieceCount[] = [
  50, 60, 70, 80, 90, 100, 110, 120, 130,
  140, 150, 160, 170, 180, 190, 200, 210,
  220, 230, 240, 250, 260, 270, 280, 290, 300,
]

function chooseGrid(count: number, imageAspect: number) {
  let best = { rows: 1, columns: count, score: Number.POSITIVE_INFINITY }

  for (let rows = 1; rows <= count; rows++) {
    if (count % rows !== 0) continue

    const columns = count / rows
    const gridAspect = columns / rows
    const score = Math.abs(Math.log(gridAspect / imageAspect))

    if (score < best.score) {
      best = { rows, columns, score }
    }
  }

  return best
}

function validPuzzleState(value: unknown): value is PuzzleState {
  if (!value || typeof value !== 'object') return false

  const state = value as PuzzleState

  return (
    state.version === 2 &&
    Number.isSafeInteger(state.revision) &&
    ['waiting', 'playing', 'completed'].includes(state.status) &&
    PIECE_COUNTS.includes(state.pieceCount) &&
    Number.isSafeInteger(state.rows) &&
    Number.isSafeInteger(state.columns) &&
    state.rows * state.columns === state.pieceCount &&
    !!state.playerIds &&
    typeof state.playerIds.A === 'string' &&
    (state.playerIds.B === null || typeof state.playerIds.B === 'string') &&
    Array.isArray(state.shuffledPieceIds) &&
    !!state.placedBy &&
    typeof state.placedBy === 'object' &&
    !!state.positions &&
    typeof state.positions === 'object' &&
    !Array.isArray(state.positions) &&
    (state.rematch === null ||
      (
        !!state.rematch &&
        ['pending', 'declined'].includes(state.rematch.status) &&
        typeof state.rematch.requestedBy === 'string' &&
        (state.rematch.decidedBy === null ||
          typeof state.rematch.decidedBy === 'string')
      )) &&
    !!state.scores &&
    Number.isSafeInteger(state.scores.A) &&
    Number.isSafeInteger(state.scores.B)
  )
}

export default function ImagePuzzleGame({
  socket, roomId, userId, members, onBack,
  muted, play, toggleMuted,
}: Props) {
  const [game, setGame] = useState<PuzzleState | null>(null)
  const [imageData, setImageData] = useState('')
  const [imageAspect, setImageAspect] = useState(1.5)
  const [pendingImage, setPendingImage] = useState('')
  const [pendingAspect, setPendingAspect] = useState(1.5)
  const [pieceCount, setPieceCount] = useState<PieceCount>(100)
  const [error, setError] = useState('')
  const [loadingImage, setLoadingImage] = useState(false)
  const [creating, setCreating] = useState(false)
  const [dragging, setDragging] = useState<ActiveDrag | null>(null)

  const boardRef = useRef<HTMLDivElement | null>(null)
  const gameRef = useRef<PuzzleState | null>(null)
  const joinRequestedRef = useRef(false)
  const playedSoundsRef = useRef(new Set<string>())

  useEffect(() => {
    if (!socket) return

    joinRequestedRef.current = false

    const handleState = (payload: unknown) => {
      if (!payload || typeof payload !== 'object') return

      const data = payload as { state?: unknown; imageData?: unknown }

      if (data.state === null) {
        joinRequestedRef.current = false
        gameRef.current = null
        setGame(null)
        setImageData('')
        setPendingImage('')
        setPendingAspect(1.5)
        setImageAspect(1.5)
        setDragging(null)
        setCreating(false)
        setError('')
        return
      }

      if (!validPuzzleState(data.state)) return

      const incoming = data.state
      const current = gameRef.current

      // Allow a fresh puzzle after a completed one resets its revision.
      if (
        current &&
        incoming.revision < current.revision &&
        current.status !== 'completed'
      ) return

      gameRef.current = incoming
      setGame(incoming)
      setError('')
      setCreating(false)

      if (typeof data.imageData === 'string' && data.imageData.length > 0) {
        setImageData(data.imageData)
      }

      if (!joinRequestedRef.current) {
        joinRequestedRef.current = true
        socket.emit('puzzle:join', { roomId })
      }
    }

    const handleError = (message: unknown) => {
      setCreating(false)
      setError(typeof message === 'string' ? message : 'Puzzle operation failed.')
    }

    const handlePlacementResult = (payload: unknown) => {
      if (!payload || typeof payload !== 'object') return

      const result = payload as { outcome?: unknown }

      if (result.outcome === 'placed') {
        setError('')
      } else if (result.outcome === 'moved' || result.outcome === 'incorrect') {
        setError('Not quite! This piece stays where you dropped it. You can drag it again.')
      } else if (result.outcome === 'not-player') {
        setError('Only the two assigned players can place pieces.')
      } else {
        setError('That piece could not be moved.')
      }
    }

    const handleSound = (payload: unknown) => {
      if (!payload || typeof payload !== 'object') return

      const sound = payload as { eventId?: unknown; sound?: unknown }

      if (
        typeof sound.eventId !== 'string' ||
        sound.sound !== 'snap' ||
        playedSoundsRef.current.has(sound.eventId)
      ) return

      playedSoundsRef.current.add(sound.eventId)
      play('snap')
    }

    const sync = () => {
      joinRequestedRef.current = false
      socket.emit('puzzle:sync', { roomId })
    }

    socket.on('puzzle:state', handleState)
    socket.on('puzzle:error', handleError)
    socket.on('puzzle:placement-result', handlePlacementResult)
    socket.on('puzzle:sound', handleSound)
    socket.on('connect', sync)

    if (socket.connected) sync()

    return () => {
      socket.off('connect', sync)
      socket.off('puzzle:state', handleState)
      socket.off('puzzle:error', handleError)
      socket.off('puzzle:placement-result', handlePlacementResult)
      socket.off('puzzle:sound', handleSound)
    }
  }, [socket, roomId, play])

  const playerAName =
    members.find((member) => member.user.id === game?.playerIds.A)?.user.name
    ?? 'Player A'

  const playerBName =
    members.find((member) => member.user.id === game?.playerIds.B)?.user.name
    ?? 'Waiting for player'

  const isPlayer =
    !!game && (game.playerIds.A === userId || game.playerIds.B === userId)

  const solvedCount = game ? Object.keys(game.placedBy).length : 0

  const remainingPieces = useMemo(() => {
    if (!game) return []

    return game.shuffledPieceIds.filter(
      (id) => !game.placedBy[String(id)] && !game.positions[String(id)],
    )
  }, [game])

  const loosePieceGroups = useMemo(() => {
    const groups: number[][] = [[], [], [], []]
    remainingPieces.forEach((pieceId, index) => groups[index % 4].push(pieceId))
    return groups
  }, [remainingPieces])

  const tileAspect = game
    ? imageAspect * game.rows / game.columns
    : 1

  async function handleImageChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''

    if (!file) return

    if (!file.type.startsWith('image/')) {
      setError('Please choose an image file.')
      return
    }

    if (file.size > 12 * 1024 * 1024) {
      setError('Choose an image smaller than 12 MB.')
      return
    }

    setLoadingImage(true)
    setError('')

    const objectUrl = URL.createObjectURL(file)

    try {
      const image = new Image()

      await new Promise<void>((resolve, reject) => {
        image.onload = () => resolve()
        image.onerror = () => reject(new Error('Unable to open this image.'))
        image.src = objectUrl
      })

      const aspect = image.naturalWidth / image.naturalHeight
      const canvas = document.createElement('canvas')
      const context = canvas.getContext('2d')

      if (!context) throw new Error('Image processing is unavailable.')

      const render = (maxDimension: number, quality: number) => {
        const scale = Math.min(1, maxDimension / Math.max(image.naturalWidth, image.naturalHeight))
        canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
        canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
        context.drawImage(image, 0, 0, canvas.width, canvas.height)
        return canvas.toDataURL('image/jpeg', quality)
      }

      let compressed = render(900, 0.68)

      if (compressed.length > 700000) {
        compressed = render(760, 0.56)
      }

      if (compressed.length > 700000) {
        throw new Error('This image is too detailed. Please choose a smaller image.')
      }

      setPendingImage(compressed)
      setPendingAspect(aspect)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to process image.')
    } finally {
      URL.revokeObjectURL(objectUrl)
      setLoadingImage(false)
    }
  }

  function createPuzzle() {
    if (!socket?.connected) {
      setError('Room connection is not ready.')
      return
    }

    if (!pendingImage) {
      setError('Choose an image first.')
      return
    }

    const { rows, columns } = chooseGrid(pieceCount, pendingAspect)

    gameRef.current = null
    setGame(null)
    setImageData(pendingImage)
    setImageAspect(pendingAspect)
    setDragging(null)
    setCreating(true)
    setError('')

    socket.emit('puzzle:create', {
      roomId,
      imageData: pendingImage,
      pieceCount,
      rows,
      columns,
    })
  }

  function beginPieceDrag(
    event: ReactPointerEvent<HTMLButtonElement>,
    pieceId: number,
  ) {
    if (
      !socket?.connected ||
      !game ||
      !isPlayer ||
      game.status !== 'playing' ||
      game.placedBy[String(pieceId)]
    ) return

    event.preventDefault()
    const bounds = event.currentTarget.getBoundingClientRect()

    try {
      event.currentTarget.setPointerCapture(event.pointerId)
    } catch {
      // Pointer capture can fail if the pointer was already released.
    }

    setDragging({
      pieceId,
      pointerId: event.pointerId,
      clientX: event.clientX,
      clientY: event.clientY,
      offsetX: (event.clientX - (bounds.left + bounds.width / 2)) / bounds.width,
      offsetY: (event.clientY - (bounds.top + bounds.height / 2)) / bounds.height,
    })
    setError('')
  }

  function movePieceDrag(event: ReactPointerEvent<HTMLButtonElement>) {
    setDragging((current) => {
      if (!current || current.pointerId !== event.pointerId) return current
      return { ...current, clientX: event.clientX, clientY: event.clientY }
    })
  }

  function finishPieceDrag(event: ReactPointerEvent<HTMLButtonElement>) {
    if (!dragging || dragging.pointerId !== event.pointerId || !game) return

    const rect = boardRef.current?.getBoundingClientRect()
    const centerX = event.clientX - dragging.offsetX * (rect ? rect.width * 1.52 / game.columns : 0)
    const centerY = event.clientY - dragging.offsetY * (rect ? rect.height * 1.52 / game.rows : 0)

    if (
      rect && rect.width > 0 && rect.height > 0 &&
      centerX >= rect.left && centerX <= rect.right &&
      centerY >= rect.top && centerY <= rect.bottom &&
      socket?.connected
    ) {
      const x = Math.max(0, Math.min(1, (centerX - rect.left) / rect.width))
      const y = Math.max(0, Math.min(1, (centerY - rect.top) / rect.height))

      socket.emit('puzzle:place', {
        roomId,
        pieceId: dragging.pieceId,
        x,
        y,
      })
    }

    setDragging(null)
  }

  function cancelPieceDrag(event: ReactPointerEvent<HTMLButtonElement>) {
    if (dragging?.pointerId === event.pointerId) setDragging(null)
  }
  function requestRematch() {
    if (!socket?.connected) {
      setError('Room connection is not ready.')
      return
    }

    socket.emit('puzzle:rematch:request', { roomId })
    setError('')
  }

  function respondRematch(accept: boolean) {
    if (!socket?.connected) {
      setError('Room connection is not ready.')
      return
    }

    socket.emit('puzzle:rematch:respond', { roomId, accept })
    setError('')
  }

  function renderLoosePiece(pieceId: number) {
    if (!game) return null

    return (
      <button
        key={pieceId}
        type="button"
        aria-label={`Drag puzzle piece ${pieceId + 1}`}
        disabled={!isPlayer || !socket?.connected}
        onPointerDown={(event) => beginPieceDrag(event, pieceId)}
        onPointerMove={movePieceDrag}
        onPointerUp={finishPieceDrag}
        onPointerCancel={cancelPieceDrag}
        style={{
          width: 'clamp(44px, 5vw, 68px)',
          aspectRatio: String(tileAspect),
          touchAction: 'none',
          opacity: dragging?.pieceId === pieceId ? 0.2 : 1,
        }}
        className="m-0 shrink-0 overflow-visible border-0 bg-transparent p-0 outline-none"
      >
        <JigsawPieceGraphic
          pieceId={pieceId}
          rows={game.rows}
          columns={game.columns}
          imageData={imageData}
          className="h-full w-full overflow-visible"
        />
      </button>
    )
  }
  const canCreate = !game || game.status === 'completed'

  return (
    <section className="rounded-2xl border border-white/[0.08] bg-[#12121d] p-4 sm:p-6">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 rounded-lg px-2 py-2 text-xs font-semibold text-gray-400 hover:bg-white/[0.05] hover:text-white"
        >
          <ArrowLeft size={15} /> All games
        </button>

        <button
          type="button"
          onClick={toggleMuted}
          aria-label={muted ? 'Unmute game sounds' : 'Mute game sounds'}
          className="rounded-lg border border-white/10 p-2 text-gray-300 hover:bg-white/[0.06]"
        >
          {muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
        </button>
      </div>

      <div className="mb-6">
        <div className="flex items-center gap-3">
          <div className="rounded-xl bg-violet-500/15 p-3 text-violet-300">
            <ImagePlus size={23} />
          </div>
          <div>
            <h3 className="text-lg font-bold text-white">Together Puzzle</h3>
            <p className="text-xs text-gray-400">
              Two players. One shared image. Solve it together.
            </p>
          </div>
        </div>
      </div>

      {error && (
        <div className="mb-4 rounded-xl border border-rose-400/20 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
          {error}
        </div>
      )}

      {game && game.status === 'completed' && (
        <div className="mb-5 flex items-center gap-3 rounded-xl border border-emerald-400/20 bg-emerald-500/10 p-4">
          <Trophy className="shrink-0 text-emerald-300" size={24} />
          <div>
            <p className="font-bold text-emerald-200">Puzzle completed!</p>
            <p className="text-xs text-emerald-100/70">
              Both players solved all {game.pieceCount} pieces together.
            </p>
          </div>
        </div>
      )}

      {canCreate && (
        <div className="rounded-2xl border border-white/10 bg-white/[0.025] p-4 sm:p-5">
          <h4 className="font-bold text-white">Create a new puzzle</h4>
          <p className="mt-1 text-xs text-gray-400">
            Choose an image from your device and select the difficulty.
          </p>

          <label className="mt-4 flex min-h-36 cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-violet-400/30 bg-violet-500/[0.06] p-4 text-center hover:bg-violet-500/10">
            {loadingImage ? (
              <LoaderCircle className="animate-spin text-violet-300" size={28} />
            ) : pendingImage ? (
              <img
                src={pendingImage}
                alt="Puzzle preview"
                className="max-h-48 max-w-full rounded-lg object-contain"
              />
            ) : (
              <>
                <ImagePlus className="mb-2 text-violet-300" size={30} />
                <span className="text-sm font-semibold text-white">Choose image</span>
                <span className="mt-1 text-[11px] text-gray-500">JPG, PNG or other image formats Â· Max 12 MB</span>
              </>
            )}
            <input
              type="file"
              accept="image/*"
              onChange={handleImageChange}
              disabled={loadingImage || creating}
              className="hidden"
            />
          </label>

          {pendingImage && (
            <p className="mt-2 text-[11px] text-emerald-300">
              Image ready. It will be shared with everyone in this room.
            </p>
          )}

          <div className="mt-4">
            <label className="mb-2 block text-xs font-semibold text-gray-300">
              Difficulty
            </label>
            <select
              value={pieceCount}
              onChange={(event) => setPieceCount(Number(event.target.value) as PieceCount)}
              className="w-full rounded-xl border border-white/10 bg-[#1b1b29] px-3 py-3 text-sm text-white outline-none focus:border-violet-400/50"
            >
              {PIECE_COUNTS.map((count) => (
                <option key={count} value={count}>{count} pieces</option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={createPuzzle}
            disabled={!pendingImage || loadingImage || creating || !socket?.connected}
            className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-violet-500 px-4 py-3 text-sm font-bold text-white hover:bg-violet-400 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {creating && <LoaderCircle size={16} className="animate-spin" />}
            Create shared puzzle
          </button>
        </div>
      )}

      {game && imageData && (
        <>
          <div className="mb-5 grid grid-cols-2 gap-3">
            <div className="rounded-xl border border-violet-400/20 bg-violet-500/[0.07] p-3">
              <p className="text-[11px] text-gray-400">Player A Â· {playerAName}</p>
              <p className="mt-1 text-2xl font-black text-violet-200 tabular-nums">
                {game.scores.A}
              </p>
              <p className="text-[10px] text-gray-500">pieces placed</p>
            </div>
            <div className="rounded-xl border border-cyan-400/20 bg-cyan-500/[0.06] p-3">
              <p className="text-[11px] text-gray-400">Player B Â· {playerBName}</p>
              <p className="mt-1 text-2xl font-black text-cyan-200 tabular-nums">
                {game.scores.B}
              </p>
              <p className="text-[10px] text-gray-500">pieces placed</p>
            </div>
          </div>

          <div className="mb-4">
            <div className="mb-2 flex items-center justify-between text-xs">
              <span className="font-semibold text-gray-300">Shared progress</span>
              <span className="font-bold text-white tabular-nums">
                {solvedCount} / {game.pieceCount}
              </span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-white/10">
              <div
                className="h-full rounded-full bg-gradient-to-r from-violet-500 to-cyan-400 transition-all"
                style={{ width: `${solvedCount / game.pieceCount * 100}%` }}
              />
            </div>
          </div>

          {game.playerIds.B && isPlayer && (
            <div className="mb-4 rounded-xl border border-violet-400/20 bg-violet-500/[0.06] p-4">
              {game.rematch?.status === 'pending' ? (
                game.rematch.requestedBy === userId ? (
                  <div>
                    <p className="text-sm font-bold text-violet-200">
                      <RefreshCw size={15} className="mr-2 inline" />
                      Rematch requested
                    </p>
                    <p className="mt-1 text-xs text-gray-400">
                      Waiting for {game.playerIds.A === userId ? playerBName : playerAName} to respond.
                    </p>
                  </div>
                ) : (
                  <div>
                    <p className="text-sm font-bold text-violet-200">
                      Your teammate wants a rematch!
                    </p>
                    <p className="mt-1 text-xs text-gray-400">
                      Keep the same image and difficulty, and start a fresh round?
                    </p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => respondRematch(true)}
                        disabled={!socket?.connected}
                        className="rounded-lg bg-emerald-500 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-400 disabled:opacity-40"
                      >
                        Accept Rematch
                      </button>
                      <button
                        type="button"
                        onClick={() => respondRematch(false)}
                        disabled={!socket?.connected}
                        className="rounded-lg border border-white/15 px-4 py-2 text-xs font-semibold text-gray-300 hover:bg-white/[0.06] disabled:opacity-40"
                      >
                        Decline
                      </button>
                    </div>
                  </div>
                )
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-bold text-white">
                      {game.rematch?.status === 'declined' ? 'Rematch declined' : 'Play another round?'}
                    </p>
                    <p className="mt-1 text-xs text-gray-400">
                      Keep the same image and difficulty. Reset scores and shuffle the pieces.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={requestRematch}
                    disabled={!socket?.connected}
                    className="inline-flex items-center gap-2 rounded-lg bg-violet-500 px-4 py-2.5 text-xs font-bold text-white hover:bg-violet-400 disabled:opacity-40"
                  >
                    <RefreshCw size={14} />
                    Request Rematch
                  </button>
                </div>
              )}
            </div>
          )}
          {game.status === 'waiting' && (
            <div className="mb-4 rounded-xl border border-amber-400/20 bg-amber-500/10 p-3 text-xs text-amber-200">
              Waiting for another player to join the shared puzzle.
            </div>
          )}

          {!isPlayer && (
            <div className="mb-4 flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.03] p-3 text-xs text-gray-300">
              <Eye size={16} /> You are spectating. Only the two assigned players can place pieces.
            </div>
          )}

          {isPlayer && game.status === 'playing' && (
            <p className="mb-3 text-xs text-gray-400">
              Drag any piece from the tray or board onto any position. Incorrectly placed pieces stay movable; correct placements lock.
            </p>
          )}

          <div className="mx-auto mb-6 w-full max-w-[1200px]">
            {game.status === 'playing' && (
              <div className="mb-3 flex min-h-[64px] flex-wrap items-center justify-center gap-3 overflow-visible">
                {loosePieceGroups[0].map(renderLoosePiece)}
              </div>
            )}

            <div className="block w-full">
          <div className="mb-6 overflow-visible rounded-xl border border-white/10 bg-[#0c0c15] p-2 sm:p-3">
            <div
              ref={boardRef}
              className="relative mx-auto w-full max-w-[760px] overflow-visible"
              style={{ aspectRatio: String(imageAspect), touchAction: 'none' }}
            >
              {Array.from({ length: game.pieceCount }, (_, pieceId) => {
                const row = Math.floor(pieceId / game.columns)
                const column = pieceId % game.columns
                const centerX = (column + 0.5) / game.columns
                const centerY = (row + 0.5) / game.rows

                return (
                  <div
                    key={`slot-${pieceId}`}
                    className="pointer-events-none absolute"
                    style={{
                      left: `${centerX * 100}%`,
                      top: `${centerY * 100}%`,
                      width: `${152 / game.columns}%`,
                      height: `${152 / game.rows}%`,
                      transform: 'translate(-50%, -50%)',
                    }}
                  >
                    <JigsawPieceGraphic
                      pieceId={pieceId}
                      rows={game.rows}
                      columns={game.columns}
                      outlined
                      className="h-full w-full overflow-visible"
                    />
                  </div>
                )
              })}

              {game.shuffledPieceIds.map((pieceId) => {
                const position = game.positions[String(pieceId)]
                if (!position) return null

                const isPlaced = !!game.placedBy[String(pieceId)]
                const row = Math.floor(pieceId / game.columns)
                const column = pieceId % game.columns
                const displayX = isPlaced ? (column + 0.5) / game.columns : position.x
                const displayY = isPlaced ? (row + 0.5) / game.rows : position.y
                const isDragging = dragging?.pieceId === pieceId

                return (
                  <button
                    key={`board-piece-${pieceId}`}
                    type="button"
                    aria-label={`Puzzle piece ${pieceId + 1}${isPlaced ? ', locked' : ', draggable'}`}
                    disabled={!isPlayer || game.status !== 'playing' || isPlaced || !socket?.connected}
                    onPointerDown={(event) => beginPieceDrag(event, pieceId)}
                    onPointerMove={movePieceDrag}
                    onPointerUp={finishPieceDrag}
                    onPointerCancel={cancelPieceDrag}
                    style={{
                      position: 'absolute',
                      left: `${displayX * 100}%`,
                      top: `${displayY * 100}%`,
                      width: `${152 / game.columns}%`,
                      height: `${152 / game.rows}%`,
                      transform: 'translate(-50%, -50%)',
                      zIndex: isDragging ? 40 : isPlaced ? 4 : 20,
                      opacity: isDragging ? 0.2 : 1,
                      touchAction: 'none',
                      cursor: isPlaced ? 'default' : 'grab',
                    }}
                    className="absolute m-0 overflow-visible border-0 bg-transparent p-0 outline-none"
                  >
                    <JigsawPieceGraphic
                      pieceId={pieceId}
                      rows={game.rows}
                      columns={game.columns}
                      imageData={imageData}
                      className="h-full w-full overflow-visible"
                    />
                  </button>
                )
              })}
            </div>
          </div>
            </div>

            {game.status === 'playing' && (
              <div className="mt-3 flex min-h-[64px] flex-wrap items-center justify-center gap-3 overflow-visible">
                {loosePieceGroups[3].map(renderLoosePiece)}
              </div>
            )}

            {game.status === 'playing' && (
              <p className="mt-2 text-center text-[11px] text-gray-500">
                {remainingPieces.length} loose pieces remaining
              </p>
            )}
          </div>
          {dragging && (
            <div
              className="pointer-events-none fixed z-[1000]"
              style={{
                left: dragging.clientX - dragging.offsetX * (boardRef.current ? boardRef.current.clientWidth * 1.52 / game.columns : 0),
                top: dragging.clientY - dragging.offsetY * (boardRef.current ? boardRef.current.clientHeight * 1.52 / game.rows : 0),
                width: boardRef.current
                  ? `${boardRef.current.clientWidth * 1.52 / game.columns}px`
                  : '72px',
                height: boardRef.current
                  ? `${boardRef.current.clientHeight * 1.52 / game.rows}px`
                  : '72px',
                transform: 'translate(-50%, -50%)',
              }}
            >
              <JigsawPieceGraphic
                pieceId={dragging.pieceId}
                rows={game.rows}
                columns={game.columns}
                imageData={imageData}
                className="h-full w-full overflow-visible drop-shadow-2xl"
              />
            </div>
          )}


          {game.status === 'completed' && (
            <div className="rounded-xl border border-emerald-400/20 bg-emerald-500/10 p-4 text-center">
              <CheckCircle2 className="mx-auto mb-2 text-emerald-300" size={30} />
              <p className="font-bold text-emerald-200">You solved it together!</p>
              <p className="mt-1 text-xs text-emerald-100/70">
                {game.pieceCount} pieces successfully placed.
              </p>
            </div>
          )}

          {game.status === 'playing' && (
            <div className="mt-4 flex items-center gap-2 text-[10px] text-gray-500">
              <Users size={13} />
              Both players work on the same board. Correct placements sync instantly.
            </div>
          )}
        </>
      )}
    </section>
  )
}