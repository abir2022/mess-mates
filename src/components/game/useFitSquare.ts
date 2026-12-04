import { useEffect, useRef, useState } from 'react'

/**
 * Measures the box a board sits in and returns the largest square that fits.
 *
 * On a computer (lg and up) the game window has a fixed height, so the square
 * is limited by both the box's width and height. On a phone the table scrolls,
 * so the box only limits the width; the height is capped at the screen minus
 * `reserve` px so the board and its main controls stay on one screen.
 */
export function useFitSquare<T extends HTMLElement>(reserve = 210, min = 240, max = 880) {
  const ref = useRef<T | null>(null)
  const [size, setSize] = useState(0)

  useEffect(() => {
    const node = ref.current
    if (!node) return
    const desktop = window.matchMedia('(min-width: 1024px)')
    const measure = () => {
      const width = node.clientWidth
      const height = desktop.matches ? node.clientHeight : window.innerHeight - reserve
      const next = Math.floor(Math.max(min, Math.min(max, width, height || width)))
      setSize((current) => (current === next ? current : next))
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    window.addEventListener('resize', measure)
    desktop.addEventListener('change', measure)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', measure)
      desktop.removeEventListener('change', measure)
    }
  }, [reserve, min, max])

  return [ref, size] as const
}
