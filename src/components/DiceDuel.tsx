import { useEffect, useRef, useState } from 'react'
import { Dice5, RotateCcw, Trophy } from 'lucide-react'
import { useApp } from '../context/AppContext'
import { Avatar, Button, Pill } from './ui'
import { Die } from './game/Die'
import { memberAvatar, memberName } from '../lib/ledger'
import { useI18n } from '../lib/i18n'
import { localDigits } from '../lib/format'

const ROUNDS = 3

export function DiceDuel({
  onComplete,
}: {
  /** `winnerUserId` is null on a draw, and is the real player rather than the
   *  device owner — the duel is pass-and-play, so the device is not the winner. */
  onComplete: (results: { name: string; score: number }[], winnerUserId: string | null) => void
}) {
  const { ws } = useApp()
  const { t } = useI18n()
  const activeMembers = ws?.members.filter((member) => member.status === 'active') ?? []
  const [playerIds, setPlayerIds] = useState<string[]>(activeMembers.slice(0, 2).map((member) => member.user_id))
  const [phase, setPhase] = useState<'setup' | 'play' | 'done'>('setup')
  const [scores, setScores] = useState<Record<string, number>>({})
  const [turn, setTurn] = useState(0)
  const [rolls, setRolls] = useState(0)
  const [dice, setDice] = useState<[number, number] | null>(null)
  const [rolling, setRolling] = useState(false)
  // Bumped on every throw so the dice tumble into their new faces.
  const [throws, setThrows] = useState(0)
  const [lastRoller, setLastRoller] = useState<string | null>(null)
  const reported = useRef(false)

  const nameOf = (id: string) => memberName(ws?.members.find((member) => member.user_id === id))
  const frameOf = (id: string) => ws?.members.find((member) => member.user_id === id)?.profile.avatar_frame ?? 'ring'
  const avatarOf = (id: string) => memberAvatar(ws?.members.find((member) => member.user_id === id))

  const togglePlayer = (id: string) => {
    setPlayerIds((current) => {
      if (current.includes(id)) return current.length > 2 ? current.filter((entry) => entry !== id) : current
      if (current.length >= 4) return current
      return [...current, id]
    })
  }

  const start = () => {
    const initial = Object.fromEntries(playerIds.map((id) => [id, 0]))
    setScores(initial)
    setTurn(0)
    setRolls(0)
    setDice(null)
    setPhase('play')
    reported.current = false
  }

  const roll = () => {
    if (rolling || phase !== 'play') return
    setRolling(true)
    const a = 1 + Math.floor(Math.random() * 6)
    const b = 1 + Math.floor(Math.random() * 6)
    // Show the throw at once; the score lands when the cubes have settled.
    setDice([a, b])
    setThrows((count) => count + 1)
    setLastRoller(playerIds[turn])
    setTimeout(() => {
      setRolling(false)
      const currentId = playerIds[turn]
      const nextScores = { ...scores, [currentId]: (scores[currentId] ?? 0) + a + b }
      setScores(nextScores)
      const nextRolls = rolls + 1
      setRolls(nextRolls)
      if (nextRolls >= playerIds.length * ROUNDS) {
        setPhase('done')
        if (!reported.current) {
          reported.current = true
          const rankedIds = [...playerIds].sort((x, y) => (nextScores[y] ?? 0) - (nextScores[x] ?? 0))
          const draw =
            rankedIds.length > 1 && (nextScores[rankedIds[0]] ?? 0) === (nextScores[rankedIds[1]] ?? 0)
          onComplete(
            playerIds.map((id) => ({ name: nameOf(id), score: nextScores[id] ?? 0 })),
            draw ? null : rankedIds[0],
          )
        }
      } else {
        setTurn((turn + 1) % playerIds.length)
      }
    }, 900)
  }

  useEffect(() => {
    if (phase === 'setup') reported.current = false
  }, [phase])

  const ranked = [...playerIds].sort((a, b) => (scores[b] ?? 0) - (scores[a] ?? 0))
  const winnerId = ranked[0]
  const tie = ranked.length > 1 && (scores[ranked[0]] ?? 0) === (scores[ranked[1]] ?? 0)
  const currentId = playerIds[turn]

  return (
    <div className="space-y-4">
      {phase === 'setup' ? (
        <>
          <p className="text-sm text-ink-500 dark:text-ink-300">{t('dice.body')}</p>
          <div className="space-y-2">
            {activeMembers.map((member) => {
              const selected = playerIds.includes(member.user_id)
              return (
                <button
                  key={member.user_id}
                  onClick={() => togglePlayer(member.user_id)}
                  aria-pressed={selected}
                  className={`flex min-h-12 w-full items-center justify-between rounded-xl border px-3 py-2 text-left transition ${
                    selected ? 'border-brand-400 bg-brand-50' : 'border-ink-200 hover:border-brand-300'
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <Avatar name={memberName(member)} url={memberAvatar(member)} frame={member.profile.avatar_frame} size="sm" />
                    <span className="text-sm font-bold text-ink-800">{memberName(member)}</span>
                  </span>
                  <span aria-hidden="true" className={`flex h-6 w-6 items-center justify-center rounded-full border text-xs font-extrabold ${
                    selected ? 'border-brand-600 bg-brand-600 text-white' : 'border-ink-200 text-transparent'
                  }`}
                  >
                    ✓
                  </span>
                </button>
              )
            })}
          </div>
          <Button className="w-full" onClick={start} disabled={playerIds.length < 2}>
            <Dice5 className="h-4 w-4" /> {t('dice.start', { count: playerIds.length })}
          </Button>
        </>
      ) : null}

      {phase === 'play' ? (
        <>
          <div className="game-felt rounded-2xl px-4 pb-4 pt-3 text-center">
            <div className="flex items-center justify-between gap-2 text-sm">
              <span className="flex min-w-0 items-center gap-2">
                <Avatar name={nameOf(currentId)} url={avatarOf(currentId)} frame={frameOf(currentId)} size="sm" />
                <span className="truncate font-extrabold">{nameOf(currentId)}</span>
              </span>
              <span className="shrink-0 rounded-full bg-white/10 px-2.5 py-1 text-xs font-semibold text-white/80">
                {t('dice.roundShort', { round: localDigits(Math.min(ROUNDS, Math.floor(rolls / playerIds.length) + 1)), rounds: localDigits(ROUNDS) })}
              </span>
            </div>
            <div className="mt-5 flex items-end justify-center gap-6">
              <Die value={dice?.[0] ?? null} rollKey={throws} rolling={rolling} size={72} label={dice ? t('arena.dieValue', { value: dice[0] }) : t('dice.roll')} />
              <Die value={dice?.[1] ?? null} rollKey={throws} rolling={rolling} size={72} reverse label={dice ? t('arena.dieValue', { value: dice[1] }) : t('dice.roll')} />
            </div>
            <p className="mt-2 h-8 text-2xl font-extrabold tabular-nums" aria-live="polite">
              {dice && !rolling ? <span key={throws} className="game-callout inline-block">{lastRoller ? `${nameOf(lastRoller).split(' ')[0]} ` : ''}+{localDigits(dice[0] + dice[1])}</span> : null}
            </p>
            <Button variant="gold" size="lg" className="mt-2 w-full max-w-xs" onClick={roll} disabled={rolling}>
              {t('dice.roll')}
            </Button>
            <p className="mt-2 text-xs text-white/70">{t('dice.passHint')}</p>
          </div>

          <div className="space-y-1.5">
            {playerIds.map((id, index) => {
              const thrown = Math.floor(rolls / playerIds.length) + (index < rolls % playerIds.length ? 1 : 0)
              return (
                <div
                  key={id}
                  className={`flex min-h-12 items-center justify-between gap-2 rounded-xl border px-3 py-2 ${
                    id === currentId ? 'border-brand-300 bg-brand-50/60 dark:bg-brand-900/20' : 'border-ink-100 dark:border-ink-800'
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <Avatar name={nameOf(id)} url={avatarOf(id)} frame={frameOf(id)} size="xs" />
                    <span className="truncate text-sm font-bold text-ink-800 dark:text-ink-100">{nameOf(id)}</span>
                  </span>
                  <span className="flex shrink-0 items-center gap-3">
                    <span className="flex gap-1" aria-label={t('dice.throwsDone', { done: thrown, total: ROUNDS })}>
                      {Array.from({ length: ROUNDS }, (_, step) => (
                        <span
                          key={step}
                          className={`h-2 w-2 rounded-full ${step < thrown ? 'bg-brand-500' : 'bg-ink-200 dark:bg-ink-700'}`}
                        />
                      ))}
                    </span>
                    <span className="w-8 text-right text-lg font-extrabold tabular-nums text-ink-900 dark:text-white">
                      {localDigits(scores[id] ?? 0)}
                    </span>
                  </span>
                </div>
              )
            })}
          </div>
        </>
      ) : null}

      {phase === 'done' ? (
        <div className="text-center">
          <div className="mx-auto mb-2 flex h-14 w-14 items-center justify-center rounded-full bg-amber-100 text-amber-600">
            <Trophy className="h-7 w-7" />
          </div>
          <p className="text-lg font-extrabold text-ink-900">
            {tie ? t('dice.tie') : t('dice.wins', { name: nameOf(winnerId) })}
          </p>
          <p className="mt-0.5 text-sm text-ink-500">{t('dice.reward')}</p>
          <div className="mt-4 space-y-1.5 text-left">
            {ranked.map((id, index) => (
              <div key={id} className="flex items-center justify-between rounded-xl border border-ink-100 px-3 py-2">
                <span className="flex items-center gap-2">
                  <span className="w-5 text-center text-sm font-extrabold text-ink-400">{localDigits(index + 1)}</span>
                  <Avatar name={nameOf(id)} url={avatarOf(id)} frame={frameOf(id)} size="xs" />
                  <span className="text-sm font-bold text-ink-800">{nameOf(id)}</span>
                </span>
                <Pill tone={index === 0 ? 'gold' : 'neutral'}>{t('dice.points', { pts: scores[id] ?? 0 })}</Pill>
              </div>
            ))}
          </div>
          <Button variant="secondary" className="mt-4 w-full" onClick={() => setPhase('setup')}>
            <RotateCcw className="h-4 w-4" /> {t('dice.playAgain')}
          </Button>
        </div>
      ) : null}
    </div>
  )
}
