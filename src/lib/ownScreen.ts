import { useLayoutEffect } from 'react'
import { useLocation, useMatch } from 'react-router-dom'
import { create } from 'zustand'

const usePlaying = create(() => ({ playing: false }))

/** Below desktop these are screens of their own, with a back button and footer instead of the app's bars. */
export function useOwnScreen() {
  const { pathname, state } = useLocation()
  const review = useMatch('/review/:id')
  const { playing } = usePlaying()
  return !!review || pathname === '/analysis' || (pathname === '/play' && playing) || (pathname === '/puzzles' && !!(state as { mode?: unknown } | null)?.mode)
}

/** Play is one only while there's a game on the board. */
export function useGameScreen(playing: boolean) {
  useLayoutEffect(() => {
    usePlaying.setState({ playing })
    return () => usePlaying.setState({ playing: false })
  }, [playing])
}
