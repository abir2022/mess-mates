/**
 * The MessGuild mark: a mess plate seen from above, cut into four equal
 * shares, with one share (flame) lifted off the plate — "your share", the
 * number the app settles. Same geometry as `public/icon.svg`; colours come
 * from the brand/ink/flame tokens through Tailwind fill/stroke classes.
 *
 * `animated` plays the serve once (plate, three shares, then yours lifts out).
 * `animated="loop"` serves once, then your share settles back onto the plate
 * and lifts again until the component unmounts — the loading state.
 * Reduced motion shows the finished mark with no movement.
 */
import { useI18n } from '../lib/i18n'

type Props = {
  /** Rendered size comes from className (e.g. `h-10 w-10`). */
  className?: string
  /** Draw the rounded ink tile behind the plate. Off on dark chrome. */
  tile?: boolean
  animated?: boolean | 'loop'
  /** Accessible name; pass '' when a visible "MessGuild" label sits next to it. */
  title?: string
}

// Quarter wedges of radius 122 around (256,256): top-right, bottom-right, bottom-left, top-left.
const SHARES = [
  { d: 'M256 256L256 134A122 122 0 0 1 378 256Z', x: 35.4, y: -35.4, you: true },
  { d: 'M256 256L378 256A122 122 0 0 1 256 378Z', x: 15.6, y: 15.6, you: false },
  { d: 'M256 256L256 378A122 122 0 0 1 134 256Z', x: -15.6, y: 15.6, you: false },
  { d: 'M256 256L134 256A122 122 0 0 1 256 134Z', x: -15.6, y: -15.6, you: false },
]

export function LogoMark({ className = 'h-10 w-10', tile = true, animated = false, title = 'MessGuild' }: Props) {
  const labelled = title !== ''
  return (
    <svg
      viewBox="0 0 512 512"
      className={`${animated ? 'logo-serve ' : ''}${animated === 'loop' ? 'logo-loop ' : ''}${className}`}
      role={labelled ? 'img' : undefined}
      aria-label={labelled ? title : undefined}
      aria-hidden={labelled ? undefined : true}
      focusable="false"
    >
      {tile && <rect width="512" height="512" rx="112" className="fill-ink-900" />}
      <circle cx="256" cy="256" r="178" strokeWidth="11" className="logo-plate fill-ink-800 stroke-ink-700" />
      {SHARES.map((share, i) => (
        <g key={share.d} className={share.you ? 'logo-you' : `logo-share logo-share-${i}`}>
          <path
            d={share.d}
            transform={`translate(${share.x} ${share.y})`}
            strokeWidth="18"
            strokeLinejoin="round"
            className={share.you ? 'fill-flame-500 stroke-flame-500' : 'fill-brand-400 stroke-brand-400'}
          />
        </g>
      ))}
    </svg>
  )
}

/** Page and panel loading state: the looping logo with a screen-reader label. */
export function LogoLoader({ className = 'py-16', size = 'h-12 w-12' }: { className?: string; size?: string }) {
  const { t } = useI18n()
  return (
    <div role="status" className={`flex items-center justify-center ${className}`}>
      <LogoMark animated="loop" className={size} title="" />
      <span className="sr-only">{t('common.loading')}</span>
    </div>
  )
}
