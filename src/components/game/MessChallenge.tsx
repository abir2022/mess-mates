import { useEffect, useState } from 'react'
import { Clock, Swords } from 'lucide-react'
import { useApp } from '../../context/AppContext'
import { Button, CopyButton, ShareButton } from '../ui'
import { MemberPicker } from './Lobby'
import { MigrationError } from '../../lib/backend'
import { useI18n } from '../../lib/i18n'
import { challengeLink, challengeMsLeft, challengeStatus, cleanChallengeCode, splitCountdown } from '../../lib/games/challenge'
import type { MessChallenge } from '../../lib/types'

/** A clock that ticks every 30 seconds, enough for an hours-and-minutes countdown. */
function useNow(): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000)
    return () => window.clearInterval(timer)
  }, [])
  return now
}

/** "Expires in 23 h 12 min", or "Expired". */
export function ChallengeCountdown({ challenge, className = '' }: { challenge: Pick<MessChallenge, 'status' | 'expires_at'>; className?: string }) {
  const { t } = useI18n()
  const now = useNow()
  const left = challengeMsLeft(challenge, now)
  if (left === null || challenge.status !== 'open') return null
  const { hours, minutes } = splitCountdown(left)
  const text =
    left === 0
      ? t('challenge.expired')
      : hours > 0
        ? t('challenge.expiresIn', { h: hours, m: minutes })
        : t('challenge.expiresInMin', { m: minutes })
  return (
    <span className={`inline-flex items-center gap-1 text-xs font-semibold ${left === 0 ? 'text-ink-400' : hours < 2 ? 'text-flame-600' : 'text-ink-500'} ${className}`}>
      <Clock className="h-3.5 w-3.5" aria-hidden="true" /> {text}
    </span>
  )
}

/** The code itself, with copy and share. */
export function ChallengeCodeBox({ challenge, large = false }: { challenge: MessChallenge; large?: boolean }) {
  const { t } = useI18n()
  const link = challengeLink(challenge.code)
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-ink-100 px-3 py-2 dark:border-ink-700">
      <span className="min-w-0">
        <span className="block text-xs font-semibold text-ink-500">{t('challenge.code')}</span>
        <span className={`font-mono font-extrabold tracking-widest text-ink-900 ${large ? 'text-2xl' : 'text-lg'}`}>{challenge.code}</span>
      </span>
      <span className="flex items-center gap-1">
        <CopyButton value={challenge.code} label={t('challenge.copyCode')} />
        <ShareButton
          title={t('arena.challengeTitle')}
          text={t('challenge.shareText', { mess: challenge.challenger_mess_name, code: challenge.code, link })}
          label={t('challenge.share')}
        />
      </span>
    </div>
  )
}

const toggleTwo = (list: string[], id: string) =>
  list.includes(id) ? list.filter((entry) => entry !== id) : list.length >= 2 ? [list[1], id] : [...list, id]

/**
 * Challenger side: pick two mates, get a code. When the database has no 019 the
 * screen calls `onLegacy` and the old invite-code form takes over.
 */
export function ChallengeCreate({ onDone, onLegacy, onCreated }: { onDone: () => void; onLegacy: () => void; onCreated: () => void }) {
  const { ws, user, backend, run, busy } = useApp()
  const { t } = useI18n()
  const [team, setTeam] = useState<string[]>(() => (user ? [user.id] : []))
  const [created, setCreated] = useState<MessChallenge | null>(null)
  if (!ws || !user) return null

  if (created) {
    return (
      <div className="space-y-3">
        <p className="text-sm font-bold text-ink-900">{t('challenge.codeReady')}</p>
        <ChallengeCodeBox challenge={created} large />
        <ChallengeCountdown challenge={created} />
        <p className="text-sm leading-relaxed text-ink-500">{t('challenge.codeHint')}</p>
        <Button className="w-full" onClick={onDone}>
          {t('challenge.done')}
        </Button>
      </div>
    )
  }

  const create = () =>
    run(async () => {
      try {
        const challenge = await backend.openChallengeCode(team)
        setCreated(challenge)
        onCreated()
      } catch (err) {
        if (err instanceof MigrationError) {
          onLegacy()
          return
        }
        throw err
      }
    })

  return (
    <div className="space-y-3">
      <div>
        <p className="label">{t('arena.yourTeam')}</p>
        <p className="mb-2 text-sm leading-relaxed text-ink-500">{t('challenge.createSub')}</p>
        <MemberPicker members={ws.members} picked={team} exclude={[]} onToggle={(id) => setTeam((list) => toggleTwo(list, id))} />
      </div>
      <Button className="w-full" loading={busy} disabled={team.length !== 2} onClick={create}>
        <Swords className="h-4 w-4" aria-hidden="true" /> {t('challenge.createCode')}
      </Button>
    </div>
  )
}

/**
 * Rival side: enter (or follow a link with) a code, see who is asking, pick two
 * mates and accept. `onAccepted` gets the challenge id so the board can open.
 */
export function ChallengeAccept({ initialCode, onAccepted }: { initialCode: string; onAccepted: (challengeId: string) => void }) {
  const { ws, user, backend, run, busy } = useApp()
  const { t } = useI18n()
  const now = useNow()
  const [code, setCode] = useState(() => cleanChallengeCode(initialCode))
  const [peeked, setPeeked] = useState<MessChallenge | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [team, setTeam] = useState<string[]>(() => (user ? [user.id] : []))

  const check = async (value: string) => {
    setProblem(null)
    setPeeked(null)
    try {
      const found = await backend.peekChallenge(value)
      setPeeked(found)
    } catch (err) {
      setProblem(err instanceof MigrationError ? t('challenge.legacyAccept') : err instanceof Error ? err.message : String(err))
    }
  }

  // A shared link arrives with the code filled in: look it up straight away.
  useEffect(() => {
    const first = cleanChallengeCode(initialCode)
    if (first.length === 6) void check(first)
    // Only for the code the screen opened with.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialCode])

  if (!ws || !user) return null

  const status = peeked ? challengeStatus(peeked, now) : null
  const own = peeked?.challenger_mess_id === ws.mess.id
  const verdict = !peeked
    ? null
    : own
      ? t('challenge.ownCode')
      : status === 'expired'
        ? t('challenge.expiredCode')
        : status === 'cancelled'
          ? t('challenge.cancelledCode')
          : status !== 'open'
            ? t('challenge.usedCode')
            : null

  const accept = () =>
    run(async () => {
      const result = await backend.acceptChallengeCode(code, team)
      onAccepted(result.id)
    }, t('challenge.accepted'))

  return (
    <div className="space-y-3">
      <form
        className="flex items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault()
          if (code.length === 6) void check(code)
        }}
      >
        <span className="min-w-0 flex-1">
          <label htmlFor="challenge-code" className="label">
            {t('challenge.code')}
          </label>
          <input
            id="challenge-code"
            className="field font-mono uppercase tracking-widest"
            value={code}
            onChange={(event) => {
              setCode(cleanChallengeCode(event.target.value))
              setPeeked(null)
              setProblem(null)
            }}
            placeholder={t('lobby.codePlaceholder')}
            autoCapitalize="characters"
            autoComplete="off"
            inputMode="text"
          />
        </span>
        <Button type="submit" variant="secondary" disabled={code.length !== 6}>
          {t('challenge.check')}
        </Button>
      </form>

      {problem ? (
        <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-sm font-semibold text-rose-600 dark:bg-rose-900/20 dark:text-rose-200">
          {problem}
        </p>
      ) : null}

      {peeked ? (
        <div className="space-y-3 rounded-xl border border-ink-100 p-3 dark:border-ink-700">
          <div>
            <p className="text-sm font-extrabold text-ink-900">{t('challenge.from', { mess: peeked.challenger_mess_name })}</p>
            <p className="text-sm text-ink-500">
              {t('challenge.theirTeam', { names: peeked.challenger_team.map((player) => player.name).join(', ') })}
            </p>
            <ChallengeCountdown challenge={{ ...peeked, status: status ?? peeked.status }} className="mt-1" />
          </div>
          {verdict ? (
            <p role="alert" className="rounded-lg bg-ink-50 px-3 py-2 text-sm font-semibold text-ink-600 dark:bg-ink-800">
              {verdict}
            </p>
          ) : (
            <>
              <div>
                <p className="label">{t('arena.yourTeam')}</p>
                <p className="mb-2 text-sm leading-relaxed text-ink-500">{t('arena.teamHint')}</p>
                <MemberPicker members={ws.members} picked={team} exclude={[]} onToggle={(id) => setTeam((list) => toggleTwo(list, id))} />
              </div>
              <Button className="w-full" loading={busy} disabled={team.length !== 2} onClick={accept}>
                <Swords className="h-4 w-4" aria-hidden="true" /> {t('challenge.acceptNow')}
              </Button>
            </>
          )}
        </div>
      ) : null}
    </div>
  )
}
