import { useCallback, useEffect, useRef, useState } from 'react'

export type GameSound = 'move' | 'win' | 'draw' | 'rematch' | 'notification' | 'snap' | 'correct' | 'countdown'

const storageKey = 'togetherspace_game_muted'

export function useGameSounds() {
  const [muted, setMuted] = useState(() =>
    localStorage.getItem(storageKey) === 'true',
  )
  const contextRef = useRef<AudioContext | null>(null)

  useEffect(() => {
    localStorage.setItem(storageKey, String(muted))
  }, [muted])

  const getContext = useCallback(() => {
    if (!contextRef.current) {
      const AudioContextConstructor = window.AudioContext
      if (!AudioContextConstructor) return null
      contextRef.current = new AudioContextConstructor()
    }
    return contextRef.current
  }, [])

  const play = useCallback((sound: GameSound) => {
    if (muted) return
    const context = getContext()
    if (!context) return

    const notes: Record<GameSound, number[]> = {
      move: [520],
      win: [523, 659, 784, 1046],
      draw: [392, 330],
      rematch: [740, 988],
      notification: [660, 880],
      correct: [660, 880, 1046],
      countdown: [440],
      snap: [880, 660],
    }

    const playNotes = () => {
      notes[sound].forEach((frequency, index) => {
        const startAt = context.currentTime + index * 0.11
        const oscillator = context.createOscillator()
        const gain = context.createGain()
        oscillator.type = sound === 'move' ? 'sine' : 'triangle'
        oscillator.frequency.setValueAtTime(frequency, startAt)
        gain.gain.setValueAtTime(0.0001, startAt)
        gain.gain.exponentialRampToValueAtTime(0.13, startAt + 0.015)
        gain.gain.exponentialRampToValueAtTime(0.0001, startAt + 0.2)
        oscillator.connect(gain)
        gain.connect(context.destination)
        oscillator.start(startAt)
        oscillator.stop(startAt + 0.22)
      })
    }

    if (context.state === 'running') {
      playNotes()
    } else {
      void context.resume().then(playNotes).catch(() => undefined)
    }
  }, [getContext, muted])

  const toggleMuted = useCallback(() => {
    setMuted((current) => !current)
    if (muted) {
      const context = getContext()
      if (context?.state === 'suspended') void context.resume().catch(() => undefined)
    }
  }, [getContext, muted])

  useEffect(() => () => {
    void contextRef.current?.close().catch(() => undefined)
  }, [])

  return { muted, play, toggleMuted }
}
