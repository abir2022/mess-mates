import { useEffect, useState, type CSSProperties } from 'react'
import { Trophy } from 'lucide-react'
import { buzz } from '../../lib/haptics'

const COLORS = ['bg-amber-300', 'bg-flame-400', 'bg-brand-300', 'bg-rose-400', 'bg-sky-300', 'bg-emerald-300']

/**
 * A one-off celebration over a finished game: confetti falls for two seconds,
 * then a trophy banner stays. `show` should flip true once, when the caller's
 * side has just won. Reduced motion keeps only the banner.
 */
export function WinBurst({ show, title, detail }: { show: boolean; title: string; detail?: string }) {
  const [burst, setBurst] = useState(false)

  useEffect(() => {
    if (!show) return
    setBurst(true)
    buzz('win')
    const timer = window.setTimeout(() => setBurst(false), 2400)
    return () => window.clearTimeout(timer)
  }, [show])

  if (!show) return null

  return (
    <div className="relative" role="status">
      {burst ? (
        <div className="win-burst pointer-events-none absolute inset-x-0 -top-6 h-64 overflow-hidden" aria-hidden="true">
          {Array.from({ length: 28 }, (_, index) => (
            <span
              key={index}
              className={`absolute top-0 block h-2.5 w-1.5 rounded-sm ${COLORS[index % COLORS.length]}`}
              style={
                {
                  left: `${(index * 37) % 100}%`,
                  '--fall-delay': `${(index % 7) * 0.09}s`,
                  '--fall-x': `${((index * 53) % 60) - 30}px`,
                  '--fall-spin': `${(index % 2 ? 1 : -1) * (180 + ((index * 41) % 360))}deg`,
                } as CSSProperties
              }
            />
          ))}
        </div>
      ) : null}
      <div className="game-callout flex items-center gap-3 rounded-2xl bg-ink-900 px-4 py-3 text-white shadow-lift dark:bg-ink-800">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber-400 text-ink-900">
          <Trophy className="h-6 w-6" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <p className="text-lg font-extrabold leading-tight">{title}</p>
          {detail ? <p className="mt-0.5 text-sm text-white/75">{detail}</p> : null}
        </div>
      </div>
    </div>
  )
}
