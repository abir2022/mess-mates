import { Die } from './Die'

/**
 * Small, original cover art for the Arena game cards: each game shows its own
 * board or kit instead of an icon in a gradient. Purely decorative.
 */
export function GameCover({ game }: { game: 'chess' | 'dice' | 'cricket' | 'ludo' }) {
  if (game === 'chess') {
    const pieces: Record<number, { glyph: string; color: 'w' | 'b' }> = {
      1: { glyph: '♚︎', color: 'b' },
      6: { glyph: '♞︎', color: 'b' },
      9: { glyph: '♛︎', color: 'w' },
      14: { glyph: '♚︎', color: 'w' },
    }
    return (
      <div aria-hidden="true" className="chess-frame w-24 rotate-[-6deg] rounded-lg p-1 shadow-lift">
        <div className="grid grid-cols-4 overflow-hidden rounded-sm">
          {Array.from({ length: 16 }, (_, index) => {
            const dark = (Math.floor(index / 4) + index) % 2 === 1
            const piece = pieces[index]
            return (
              <span key={index} className={`flex aspect-square items-center justify-center ${dark ? 'chess-dark' : 'chess-light'}`}>
                {piece ? <span className={`chess-piece chess-piece-${piece.color} text-lg`}>{piece.glyph}</span> : null}
              </span>
            )
          })}
        </div>
      </div>
    )
  }

  if (game === 'dice') {
    return (
      <div aria-hidden="true" className="flex items-end gap-2">
        <Die value={6} tilt size={40} label="" />
        <div className="-mb-1 rotate-12">
          <Die value={3} tilt reverse size={34} label="" />
        </div>
      </div>
    )
  }

  if (game === 'cricket') {
    return (
      <div aria-hidden="true" className="relative h-20 w-24">
        {/* Stumps and bails */}
        <span className="absolute bottom-1 left-3 flex gap-1.5">
          {[0, 1, 2].map((stump) => (
            <span key={stump} className="block h-14 w-1.5 rounded-sm bg-amber-100 shadow" />
          ))}
        </span>
        <span className="absolute bottom-[3.9rem] left-2 h-1.5 w-7 rounded-full bg-amber-300" />
        <span className="cricket-ball absolute bottom-2 right-1 h-11 w-11" />
      </div>
    )
  }

  const quads = ['bg-rose-500', 'bg-emerald-500', 'bg-sky-500', 'bg-amber-400']
  return (
    <div aria-hidden="true" className="ludo-board relative h-20 w-20 rotate-6 overflow-hidden rounded-md">
      <div className="grid h-full w-full grid-cols-2 grid-rows-2 gap-[22%]">
        {quads.map((tone) => (
          <span key={tone} className={`relative ${tone}`}>
            <span className="absolute inset-[18%] rounded bg-white/90" />
          </span>
        ))}
      </div>
      <svg viewBox="0 0 3 3" className="absolute left-[39%] top-[39%] h-[22%] w-[22%]">
        <polygon points="0,0 0,3 1.5,1.5" className="fill-rose-500" />
        <polygon points="0,0 3,0 1.5,1.5" className="fill-emerald-500" />
        <polygon points="3,0 3,3 1.5,1.5" className="fill-amber-400" />
        <polygon points="0,3 3,3 1.5,1.5" className="fill-sky-500" />
      </svg>
      <span className="ludo-pawn absolute left-[14%] top-[14%] h-3.5 w-3.5 text-rose-500" />
      <span className="ludo-pawn absolute bottom-[14%] right-[14%] h-3.5 w-3.5 text-amber-400" />
    </div>
  )
}
