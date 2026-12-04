import type { CSSProperties } from 'react'

/** Pip positions on a 3×3 grid (0 = top-left, 8 = bottom-right). */
const PIPS: Record<number, number[]> = {
  1: [4],
  2: [2, 6],
  3: [2, 4, 6],
  4: [0, 2, 6, 8],
  5: [0, 2, 4, 6, 8],
  6: [0, 2, 3, 5, 6, 8],
}

/** Where each face sits on the cube; opposite faces add up to seven. */
const FACES: { value: number; transform: string }[] = [
  { value: 1, transform: 'rotateY(0deg)' },
  { value: 6, transform: 'rotateY(180deg)' },
  { value: 3, transform: 'rotateY(90deg)' },
  { value: 4, transform: 'rotateY(-90deg)' },
  { value: 5, transform: 'rotateX(90deg)' },
  { value: 2, transform: 'rotateX(-90deg)' },
]

/** The cube rotation [x, y] that brings a face to the front. */
const SHOW: Record<number, [number, number]> = {
  1: [0, 0],
  6: [0, 180],
  3: [0, -90],
  4: [0, 90],
  5: [-90, 0],
  2: [90, 0],
}

/** Resting pose with no value: tilted so three faces show. */
const IDLE: [number, number] = [-24, 32]

/**
 * A real-looking six-sided die. Each new `rollKey` adds whole turns to the
 * rotation, so the cube tumbles into the new face instead of snapping to it.
 * The value is decided by the caller (or the server); this only draws it.
 */
export function Die({
  value,
  rollKey = 0,
  rolling = false,
  size = 64,
  reverse = false,
  tilt = false,
  label,
}: {
  value: number | null
  rollKey?: number
  rolling?: boolean
  size?: number
  reverse?: boolean
  /** Show the value face turned a little, so the cube reads as 3D (cover art). */
  tilt?: boolean
  label: string
}) {
  const [baseX, baseY] = value ? SHOW[value] : IDLE
  const x = baseX + (tilt && value ? -20 : 0)
  const y = baseY + (tilt && value ? (reverse ? -28 : 28) : 0)
  const direction = reverse ? -1 : 1
  const transform = `rotateX(${x + rollKey * 720 * direction}deg) rotateY(${y + rollKey * 360 * direction}deg)`
  const half = size / 2

  return (
    <div role="img" aria-label={label} className="inline-flex flex-col items-center">
      <div className={`die-scene ${rolling ? 'die-rolling' : ''}`} style={{ '--die': `${size}px` } as CSSProperties}>
        <div className="die-cube" style={{ transform }}>
          {FACES.map((face) => (
            <div
              key={face.value}
              className={`die-face ${face.value === 1 ? 'die-face-one' : ''}`}
              style={{ transform: `${face.transform} translateZ(${half}px)` }}
            >
              {Array.from({ length: 9 }, (_, index) =>
                PIPS[face.value].includes(index) ? (
                  <span
                    key={index}
                    className="die-pip"
                    style={{ gridArea: `${Math.floor(index / 3) + 1} / ${(index % 3) + 1}` }}
                  />
                ) : null,
              )}
            </div>
          ))}
        </div>
      </div>
      <div className="die-shadow" aria-hidden="true" />
    </div>
  )
}
