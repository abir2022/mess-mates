import { Suspense, lazy, useCallback, useEffect, useState } from 'react'
import {
  Bot,
  Check,
  Crown,
  Dices,
  Gamepad2,
  Lock,
  Megaphone,
  Plus,
  RefreshCw,
  Sparkles,
  Swords,
  ShieldCheck,
  Target,
  Trash2,
  Trophy,
  Users,
  Vote,
} from 'lucide-react'
import { useApp } from '../context/AppContext'
import { useMonetization } from '../components/Monetization'
import { Avatar, Button, EmptyState, Modal, Pill, SectionHeading, Tabs } from '../components/ui'
import { START_FEN } from '../lib/chess'
import { createHandCricket } from '../lib/games/handCricket'
import { createLudo } from '../lib/games/ludo'
import { THIEF_MAX_PLAYERS, THIEF_MIN_PLAYERS } from '../lib/games/thief'
import type { GameRoom, GameType, MessChallenge, MessMember } from '../lib/types'
import { pollProgress } from '../lib/governance'
import { GameCover } from '../components/game/GameCovers'
import { GamesMigrationError, MigrationError, avatarFrames, bannerClass, guildBanners, guildEmblems } from '../lib/backend'
import { GuildLooks } from '../components/GuildLooks'
import { localDigits, timeAgo } from '../lib/format'
import { memberAvatar, memberName } from '../lib/ledger'
import { useI18n, type MessageKey } from '../lib/i18n'

// The board and chess.js only load when somebody opens a room.
const ChessGame = lazy(() => import('../components/ChessGame').then((module) => ({ default: module.ChessGame })))
const HandCricket = lazy(() =>
  import('../components/HandCricket').then((module) => ({ default: module.HandCricket })),
)
const ChessBotGame = lazy(() => import('../components/chess/ChessBotGame').then((module) => ({ default: module.ChessBotGame })))
const MessThief = lazy(() => import('../components/MessThief').then((module) => ({ default: module.MessThief })))
const LudoGame = lazy(() => import('../components/LudoGame').then((module) => ({ default: module.LudoGame })))

type ArenaTab = 'polls' | 'games' | 'guild'

export function Arena() {
  const [tab, setTab] = useState<ArenaTab>('polls')
  const { ws } = useApp()
  const { t } = useI18n()

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3" data-tour="arena-points">
        <div>
          <p className="hud-kicker">{t('arena.kicker')}</p>
          <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-ink-900">{t('nav.arena')}</h1>
          <p className="mt-1 text-sm text-ink-500">{t('arena.subtitle')}</p>
        </div>
        {ws ? (
          <Pill tone="gold">
            <Trophy className="h-3 w-3" />{' '}
            {t('arena.guildPoints', { points: localDigits(ws.mess.guild_points.toLocaleString()) })}
          </Pill>
        ) : null}
      </div>

      <div data-tour="arena-tabs">
        <Tabs
          value={tab}
          onChange={setTab}
          tabs={[
            { id: 'polls', label: t('arena.tabPolls'), icon: <Vote className="h-3.5 w-3.5" /> },
            { id: 'games', label: t('arena.tabGames'), icon: <Gamepad2 className="h-3.5 w-3.5" /> },
            { id: 'guild', label: t('arena.tabGuild'), icon: <Trophy className="h-3.5 w-3.5" /> },
          ]}
        />
      </div>

      {tab === 'polls' ? <PollsTab /> : null}
      {tab === 'games' ? <GamesTab /> : null}
      {tab === 'guild' ? <GuildTab /> : null}
    </div>
  )
}

function closingLabel(closesAt: string): {
  key: MessageKey
  vars?: Record<string, number>
  closed: boolean
} {
  const diff = new Date(closesAt).getTime() - Date.now()
  if (diff <= 0) return { key: 'arena.closed', closed: true }
  const hours = Math.round(diff / 3_600_000)
  if (hours < 1) return { key: 'arena.closesSoon', closed: false }
  if (hours < 24) return { key: 'arena.hoursLeft', vars: { hours }, closed: false }
  return { key: 'arena.daysLeft', vars: { days: Math.round(hours / 24) }, closed: false }
}

function PollsTab() {
  const { ws, user, backend, run, busy } = useApp()
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  const [question, setQuestion] = useState('')
  const [options, setOptions] = useState<string[]>(['', ''])
  const [days, setDays] = useState('2')

  if (!ws || !user) return null

  const myRole = ws.members.find((member) => member.user_id === user.id)?.role ?? 'member'
  const canManage = myRole === 'admin' || myRole === 'manager'
  const nameOf = (id: string) => memberName(ws.members.find((member) => member.user_id === id))
  const polls = [...ws.polls].sort((a, b) => b.created_at.localeCompare(a.created_at))
  const activeMembers = ws.members.filter((member) => member.status === 'active').length

  const reset = () => {
    setQuestion('')
    setOptions(['', ''])
    setDays('2')
  }

  const create = async () => {
    const clean = options.map((option) => option.trim()).filter(Boolean)
    if (!question.trim() || clean.length < 2) return
    const closesAt = new Date(Date.now() + Number(days) * 86400_000).toISOString()
    const ok = await run(() => backend.createPoll({ question: question.trim(), options: clean, closesAt }), 'Poll published')
    if (ok) {
      setOpen(false)
      reset()
    }
  }

  return (
    <div className="space-y-3" data-tour="arena-polls">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <SectionHeading title={t('arena.openBallots')} hint={t('arena.openBallotsHint')} />
        <Button size="sm" onClick={() => setOpen(true)}>
          <Plus className="h-3.5 w-3.5" /> {t('arena.newPoll')}
        </Button>
      </div>

      {polls.length === 0 ? (
        <div className="card p-6">
          <EmptyState icon={<Vote className="h-4 w-4" />} title={t('arena.noPolls')} body={t('arena.noPollsBody')} />
        </div>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {polls.map((poll) => {
            const votes = ws.votes.filter((vote) => vote.poll_id === poll.id)
            const myVote = votes.find((vote) => vote.user_id === user.id)
            const total = votes.length
            const status = closingLabel(poll.closes_at)
            return (
              <div key={poll.id} className="hud-panel p-4">
                <p className="hud-kicker">
                  {poll.kind === 'general'
                    ? t('arena.tabPolls')
                    : poll.kind === 'member_removal'
                      ? t('gov.removal')
                      : t('gov.electionTitle')}
                </p>
                <div className="mt-1.5 flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-extrabold leading-snug text-ink-900">{poll.question}</p>
                    <p className="mt-1 text-[11px] text-ink-400">
                      {t('arena.by', { name: nameOf(poll.created_by), status: t(status.key, status.vars) })}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <Pill tone={status.closed ? 'neutral' : 'brand'}>
                      {status.closed ? <Lock className="h-3 w-3" /> : <Vote className="h-3 w-3" />}{' '}
                      {t('arena.votes', { count: total })}
                    </Pill>
                  </div>
                </div>

                {poll.kind !== 'general' ? (
                  (() => {
                    const progress = pollProgress(poll, votes, activeMembers)
                    return (
                      <p className="mt-2 text-[10px] font-semibold text-ink-500">
                        {t('gov.turnout', {
                          votes: progress.votes,
                          members: progress.activeMembers,
                          required: progress.required,
                        })}
                        {progress.quorumMet
                          ? ` · ${t('gov.quorumMet')}`
                          : ` · ${t('gov.quorumMissing', { count: Math.max(0, progress.required - progress.votes) })}`}
                      </p>
                    )
                  })()
                ) : null}

                <div className="mt-3 space-y-2">
                  {poll.options.map((option, index) => {
                    const count = votes.filter((vote) => vote.option_index === index).length
                    const pct = total > 0 ? Math.round((count / total) * 100) : 0
                    const isMine = myVote?.option_index === index
                    const showBars = Boolean(myVote) || status.closed
                    return (
                      <button
                        key={`${poll.id}-${index}`}
                        disabled={status.closed || busy}
                        onClick={() => run(() => backend.vote(poll.id, index), 'Vote counted')}
                        className={`relative flex min-h-11 w-full items-center justify-between overflow-hidden rounded-xl border px-3 py-2.5 text-left transition ${
                          isMine ? 'border-brand-400 bg-brand-50/80' : 'border-ink-200 hover:border-brand-300'
                        } disabled:cursor-default`}
                      >
                        {showBars ? (
                          <>
                            <span
                              className={`absolute inset-y-0 left-0 ${
                                isMine ? 'bg-gradient-to-r from-brand-300/70 to-brand-100/40' : 'bg-ink-100/80'
                              }`}
                              style={{ width: `${pct}%` }}
                            />
                            <span className="hud-segments pointer-events-none absolute inset-0 opacity-[0.12]" />
                          </>
                        ) : null}
                        <span className="relative flex items-center gap-1.5 text-xs font-bold text-ink-800">
                          {isMine ? <Check className="h-3.5 w-3.5 text-brand-600" /> : null}
                          {option}
                        </span>
                        {showBars ? (
                          <span className="relative text-[11px] font-extrabold tabular-nums text-ink-500">{pct}%</span>
                        ) : null}
                      </button>
                    )
                  })}
                </div>

                <div className="mt-2.5 flex items-center justify-between text-[10px] text-ink-400">
                  <span>
                    {myVote
                      ? t('arena.votedHint')
                      : status.closed
                        ? t('arena.votingClosed')
                        : t('arena.tapVote')}
                  </span>
                  {poll.kind === 'general' && (canManage || poll.created_by === user.id) ? (
                    <button
                      onClick={() => run(() => backend.deletePoll(poll.id), 'Poll removed')}
                      className="-my-2 inline-flex min-h-11 items-center gap-1 px-1 font-bold text-ink-400 hover:text-rose-500"
                    >
                      <Trash2 className="h-3 w-3" /> {t('arena.delete')}
                    </button>
                  ) : null}
                </div>
              </div>
            )
          })}
        </div>
      )}

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={t('arena.createPoll')}
        subtitle={t('arena.createPollSub')}
        footer={
          <div className="flex gap-2">
            <Button variant="secondary" className="flex-1" onClick={() => setOpen(false)}>
              {t('arena.cancel')}
            </Button>
            <Button className="flex-1" onClick={create} loading={busy} disabled={!question.trim() || options.filter((o) => o.trim()).length < 2}>
              {t('arena.publish')}
            </Button>
          </div>
        }
      >
        <div className="space-y-3">
          <div>
            <label className="label">{t('arena.question')}</label>
            <input
              className="field"
              placeholder={t('arena.questionPlaceholder')}
              value={question}
              onChange={(event) => setQuestion(event.target.value)}
            />
          </div>
          <div className="space-y-2">
            <label className="label">{t('arena.options')}</label>
            {options.map((option, index) => (
              <div key={index} className="flex gap-2">
                <input
                  className="field"
                  placeholder={t('arena.optionN', { n: index + 1 })}
                  value={option}
                  onChange={(event) =>
                    setOptions((current) => current.map((entry, position) => (position === index ? event.target.value : entry)))
                  }
                />
                {options.length > 2 ? (
                  <button
                    onClick={() => setOptions((current) => current.filter((_, position) => position !== index))}
                    className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg px-2 text-ink-400 hover:bg-rose-50 hover:text-rose-500"
                    aria-label={t('arena.removeOption')}
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                ) : null}
              </div>
            ))}
            {options.length < 4 ? (
              <Button size="sm" variant="ghost" onClick={() => setOptions((current) => [...current, ''])}>
                <Plus className="h-3.5 w-3.5" /> {t('arena.addOption')}
              </Button>
            ) : null}
          </div>
          <div>
            <label className="label">{t('arena.closesIn')}</label>
            <select className="field" value={days} onChange={(event) => setDays(event.target.value)}>
              <option value="1">{t('arena.day1')}</option>
              <option value="2">{t('arena.day2')}</option>
              <option value="3">{t('arena.day3')}</option>
              <option value="7">{t('arena.week1')}</option>
            </select>
          </div>
        </div>
      </Modal>
    </div>
  )
}

/** A tappable member list for choosing who plays; `tag` labels a pick by its order. */
function PlayerPicker({
  members,
  picked,
  onToggle,
  tag,
}: {
  members: MessMember[]
  picked: string[]
  onToggle: (id: string) => void
  tag?: (index: number) => string | null
}) {
  return (
    <div className="space-y-2">
      {members.map((member) => {
        const index = picked.indexOf(member.user_id)
        const label = index >= 0 && tag ? tag(index) : null
        return (
          <button
            key={member.user_id}
            type="button"
            aria-pressed={index >= 0}
            onClick={() => onToggle(member.user_id)}
            className={`flex min-h-12 w-full items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left transition ${
              index >= 0 ? 'border-brand-400 bg-brand-50 dark:bg-brand-900/20' : 'border-ink-200 hover:border-brand-300 dark:border-ink-700'
            }`}
          >
            <span className="flex min-w-0 items-center gap-2">
              <Avatar name={memberName(member)} url={memberAvatar(member)} frame={member.profile.avatar_frame} size="sm" />
              <span className="truncate text-sm font-bold text-ink-800 dark:text-ink-100">{memberName(member)}</span>
              {label ? <Pill tone="brand">{label}</Pill> : null}
            </span>
            {index >= 0 ? <Check className="h-4 w-4 shrink-0 text-brand-600" aria-hidden="true" /> : null}
          </button>
        )
      })}
    </div>
  )
}

function GamesTab() {
  const { ws, user, backend, run, refresh, busy, setNotice } = useApp()
  const { t } = useI18n()
  const [roomId, setRoomId] = useState<string | null>(null)
  const [chessOpen, setChessOpen] = useState(false)
  const [chessBotOpen, setChessBotOpen] = useState(false)
  const [chessSeats, setChessSeats] = useState<string[]>([])
  const [thiefOpen, setThiefOpen] = useState(false)
  const [thiefSeats, setThiefSeats] = useState<string[]>([])
  const [winsLeft, setWinsLeft] = useState<number | null>(null)
  const [cricketOpen, setCricketOpen] = useState(false)
  const [ludoOpen, setLudoOpen] = useState(false)
  const [cricketSeats, setCricketSeats] = useState<string[]>([])
  const [ludoMode, setLudoMode] = useState<'duo' | 'squad'>('duo')
  const [ludoSeats, setLudoSeats] = useState<string[]>([])
  const [migrationNeeded, setMigrationNeeded] = useState(false)
  const [challengeOpen, setChallengeOpen] = useState(false)
  const [challengeCode, setChallengeCode] = useState('')
  const [challengeTeam, setChallengeTeam] = useState<string[]>([])
  const [challenges, setChallenges] = useState<MessChallenge[] | null>(null)
  const [challengesBlocked, setChallengesBlocked] = useState(false)
  const [accepting, setAccepting] = useState<MessChallenge | null>(null)
  const [acceptTeam, setAcceptTeam] = useState<string[]>([])
  const [challengeRoom, setChallengeRoom] = useState<GameRoom | null>(null)

  const loadChallenges = useCallback(async () => {
    try {
      const next = await backend.listChallenges()
      if (next === null) {
        setChallengesBlocked(true)
        setChallenges([])
        return
      }
      setChallengesBlocked(false)
      setChallenges(next)
    } catch {
      setChallenges([])
    }
  }, [backend])

  useEffect(() => {
    void loadChallenges()
  }, [loadChallenges])

  // Paid wins left today; refreshed whenever a room changes (a win spends one).
  const gamesVersion = ws?.games.map((game) => `${game.id}:${game.points_awarded}`).join('|') ?? ''
  useEffect(() => {
    let cancelled = false
    void backend
      .gameWinsLeft()
      .then((left) => {
        if (!cancelled) setWinsLeft(left)
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [backend, gamesVersion])

  // A challenge room belongs to neither side's workspace query, so the open
  // board refreshes itself while the modal is up. This also picks up the other
  // mess's move within a couple of seconds.
  const challengeRoomId = challengeRoom?.id ?? null
  useEffect(() => {
    if (!challengeRoomId) return
    let cancelled = false
    const tick = async () => {
      const next = await backend.listChallenges().catch(() => null)
      if (cancelled || !next) return
      setChallenges(next)
      const fresh = next.find((entry) => entry.room?.id === challengeRoomId)
      if (fresh?.room) setChallengeRoom(fresh.room)
    }
    const timer = window.setInterval(() => void tick(), 2500)
    return () => {
      cancelled = true
      window.clearInterval(timer)
    }
  }, [backend, challengeRoomId])

  if (!ws || !user) return null

  // Dice Duel is pass-and-play with no room to reopen; the rest keep a room.
  const rooms = ws.games.filter((game) => game.game_type !== 'dice')
  const activeRoom = rooms.find((room) => room.id === roomId) ?? null
  const activeMembers = ws.members.filter((member) => member.status === 'active')

  const roomTitle = (type: GameType) => {
    if (type === 'hand_cricket') return t('arena.handCricketTitle')
    if (type === 'ludo') return t('arena.ludoTitle')
    if (type === 'thief') return t('thief.title')
    if (type === 'challenge') return t('arena.challengeRoom')
    return t('arena.chessTitle')
  }

  const toggleSeat = (list: string[], setList: (next: string[]) => void, id: string, max: number) => {
    if (list.includes(id)) setList(list.filter((entry) => entry !== id))
    else if (list.length < max) setList([...list, id])
  }

  const openCricket = () => {
    setCricketSeats([user.id])
    setMigrationNeeded(false)
    setCricketOpen(true)
  }

  const openLudo = () => {
    setLudoSeats([user.id])
    setLudoMode('duo')
    setMigrationNeeded(false)
    setLudoOpen(true)
  }

  // A database without 011 refuses the two new types with a check-constraint
  // error. Show the translated "run migration 011" note instead of that text.
  const startCricket = () => {
    setMigrationNeeded(false)
    return run(async () => {
      const seats: [string | null, string | null] = [cricketSeats[0] ?? user.id, cricketSeats[1] ?? null]
      // Migration 016 runs the match on the server so each player can use their
      // own phone; before it, the match is pass-and-play on one phone.
      const served = await backend.createCricket(seats)
      if (served) {
        setCricketOpen(false)
        setRoomId(served.id)
        return
      }
      try {
        const room = await backend.createGame(
          'hand_cricket',
          createHandCricket(seats) as unknown as Record<string, unknown>,
        )
        setCricketOpen(false)
        setRoomId(room.id)
      } catch (err) {
        if (!(err instanceof GamesMigrationError)) throw err
        setMigrationNeeded(true)
      }
    }, t('arena.handCricketTitle'))
  }

  const startLudo = () => {
    setMigrationNeeded(false)
    return run(async () => {
      const picked = ludoSeats.length ? ludoSeats : [user.id]
      const seats =
        ludoMode === 'duo'
          ? [picked[0] ?? null, picked[1] ?? null, picked[0] ?? null, picked[1] ?? null]
          : [picked[0] ?? null, picked[1] ?? null, picked[2] ?? null, picked[3] ?? null]
      try {
        const room = await backend.createGame('ludo', createLudo(seats) as unknown as Record<string, unknown>)
        setLudoOpen(false)
        setRoomId(room.id)
      } catch (err) {
        if (!(err instanceof GamesMigrationError)) throw err
        setMigrationNeeded(true)
      }
    }, t('arena.ludoTitle'))
  }

  const openChess = () => {
    setChessSeats([user.id])
    setChessOpen(true)
  }

  // The first pick plays White. Named players are what make a board score.
  const createChess = () =>
    run(async () => {
      const [white, black] = chessSeats
      const room = await backend.createGame('chess', {
        fen: START_FEN,
        history: [],
        lastMove: null,
        players: { w: white, b: black },
      })
      setChessOpen(false)
      setRoomId(room.id)
    }, t('chess.opened'))

  const openThief = () => {
    setThiefSeats([user.id])
    setMigrationNeeded(false)
    setThiefOpen(true)
  }

  const startThief = () => {
    setMigrationNeeded(false)
    return run(async () => {
      const room = await backend.createThief(thiefSeats)
      if (!room) {
        setMigrationNeeded(true)
        return
      }
      setThiefOpen(false)
      setRoomId(room.id)
    }, t('thief.title'))
  }

  // Mess-vs-mess: the rival enters an invite code, and each side picks two
  // players from its own mess. The database validates both rosters, so a team
  // cannot borrow players from anywhere else.
  const openChallenge = () => {
    setChallengeCode('')
    setChallengeTeam([user.id])
    setChallengesBlocked(false)
    setChallengeOpen(true)
  }

  const sendChallenge = async () => {
    if (challengeTeam.length !== 2) {
      setNotice(t('arena.pickTwo'))
      return
    }
    const ok = await run(async () => {
      try {
        await backend.createChallenge({ inviteCode: challengeCode, team: challengeTeam })
      } catch (err) {
        if (err instanceof MigrationError) {
          setChallengesBlocked(true)
          throw new Error(t('arena.needMigration12'), { cause: err })
        }
        throw err
      }
    }, t('arena.challengeSent'))
    if (ok) {
      setChallengeOpen(false)
      setChallengeCode('')
      setChallengeTeam([])
      await loadChallenges()
    }
  }

  const acceptChallengeNow = async () => {
    if (!accepting) return
    if (acceptTeam.length !== 2) {
      setNotice(t('arena.pickTwo'))
      return
    }
    const ok = await run(async () => {
      try {
        await backend.acceptChallenge(accepting.id, acceptTeam)
      } catch (err) {
        if (err instanceof MigrationError) {
          setChallengesBlocked(true)
          throw new Error(t('arena.needMigration12'), { cause: err })
        }
        throw err
      }
    }, t('arena.challengeAccepted'))
    if (ok) {
      setAccepting(null)
      setAcceptTeam([])
      await loadChallenges()
    }
  }

  const declineChallengeNow = async (challenge: MessChallenge) => {
    const ok = await run(async () => {
      try {
        await backend.declineChallenge(challenge.id)
      } catch (err) {
        if (err instanceof MigrationError) {
          setChallengesBlocked(true)
          throw new Error(t('arena.needMigration12'), { cause: err })
        }
        throw err
      }
    }, t('arena.declined'))
    if (ok) await loadChallenges()
  }

  const openChallengeRoom = async (challenge: MessChallenge) => {
    const fresh = await backend.listChallenges().catch(() => null)
    const current = fresh?.find((entry) => entry.id === challenge.id)
    if (fresh) setChallenges(fresh)
    const room = current?.room ?? challenge.room
    if (room) setChallengeRoom(room)
  }

  const teamNames = (players: { name: string }[]) =>
    players.length > 0 ? players.map((player) => player.name).join(', ') : t('arena.rivalTeamPending')

  const roomRoster = (room: GameRoom): string => {
    const state = room.state as { seats?: (string | null)[]; players?: unknown }
    const seats = Array.isArray(state.players)
      ? (state.players as string[])
      : state.players && typeof state.players === 'object'
        ? [(state.players as { w?: string }).w ?? null, (state.players as { b?: string }).b ?? null]
        : state.seats
    if (!Array.isArray(seats)) return ''
    // A duo Ludo player holds two seats; name them once.
    return [...new Set(seats)]
      .filter((id): id is string => Boolean(id))
      .map((id) => {
        const member = ws.members.find((entry) => entry.user_id === id)
        return member ? memberName(member) : ''
      })
      .filter(Boolean)
      .join(', ')
  }

  return (
    <div className="space-y-4">
      <div className="flex items-start gap-2.5 rounded-xl bg-ink-50 px-3.5 py-3 text-sm text-ink-600 dark:bg-ink-800/60 dark:text-ink-200">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" aria-hidden="true" />
        <p>
          {t('arena.fairPlay')}
          {winsLeft !== null ? (
            <span className="font-bold text-ink-800 dark:text-ink-100"> {t('arena.winsLeft', { count: localDigits(winsLeft) })}</span>
          ) : null}
        </p>
      </div>

      <div className="card overflow-hidden">
        <div className="game-felt game-night flex min-h-[9rem] items-center justify-between gap-3 p-4 sm:p-5">
          <div className="min-w-0">
            <p className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-1 text-xs font-bold text-amber-200">
              <Users className="h-3.5 w-3.5" aria-hidden="true" /> {t('thief.players')}
            </p>
            <p className="mt-2 text-xl font-extrabold">{t('thief.title')}</p>
            <p className="mt-1 max-w-md text-sm text-white/75">{t('thief.body')}</p>
          </div>
          <div className="shrink-0 pr-1">
            <GameCover game="thief" />
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 p-3.5">
          <Button onClick={openThief}>
            <Plus className="h-4 w-4" /> {t('thief.new')}
          </Button>
          <span className="text-xs font-semibold text-ink-400">{t('thief.reward')}</span>
        </div>
      </div>

      <div className="grid gap-3 md:grid-cols-3">
        <div className="card flex flex-col overflow-hidden">
          <div className="game-felt flex min-h-[8rem] flex-1 items-center justify-between gap-3 p-4">
            <div className="min-w-0">
              <p className="text-lg font-extrabold">{t('arena.chessTitle')}</p>
              <p className="mt-1 text-sm text-white/75">{t('arena.chessBody')}</p>
            </div>
            <div className="shrink-0 pr-1">
              <GameCover game="chess" />
            </div>
          </div>
          <div className="flex items-center justify-between gap-2 p-3.5">
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" onClick={openChess}>
                <Plus className="h-3.5 w-3.5" /> {t('arena.newBoard')}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setChessBotOpen(true)}>
                <Bot className="h-3.5 w-3.5" aria-hidden="true" /> {t('chessBot.play')}
              </Button>
            </div>
          </div>
        </div>
        <div className="card flex flex-col overflow-hidden">
          <div className="game-felt flex min-h-[8rem] flex-1 items-center justify-between gap-3 p-4">
            <div className="min-w-0">
              <p className="text-lg font-extrabold">{t('arena.handCricketTitle')}</p>
              <p className="mt-1 text-sm text-white/75">{t('arena.handCricketBody')}</p>
            </div>
            <div className="shrink-0 pr-1">
              <GameCover game="cricket" />
            </div>
          </div>
          <div className="flex items-center justify-between gap-2 p-3.5">
            <Button size="sm" variant="secondary" onClick={openCricket}>
              <Plus className="h-3.5 w-3.5" /> {t('arena.newCricket')}
            </Button>
            <span className="text-xs font-semibold text-ink-400">{t('arena.winGuild')}</span>
          </div>
        </div>
        <div className="card flex flex-col overflow-hidden">
          <div className="game-felt flex min-h-[8rem] flex-1 items-center justify-between gap-3 p-4">
            <div className="min-w-0">
              <p className="text-lg font-extrabold">{t('arena.ludoTitle')}</p>
              <p className="mt-1 text-sm text-white/75">{t('arena.ludoBody')}</p>
            </div>
            <div className="shrink-0 pr-1">
              <GameCover game="ludo" />
            </div>
          </div>
          <div className="flex items-center justify-between gap-2 p-3.5">
            <Button size="sm" variant="secondary" onClick={openLudo}>
              <Plus className="h-3.5 w-3.5" /> {t('arena.newLudo')}
            </Button>
            <span className="text-xs font-semibold text-ink-400">{t('arena.serverRoll')}</span>
          </div>
        </div>
      </div>

      <div className="card flex flex-col gap-2.5 border-amber-200 bg-gradient-to-r from-amber-50 to-white p-3.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <div>
          <p className="flex items-center gap-1.5 text-xs font-extrabold text-amber-900">
            <Crown className="h-3.5 w-3.5" /> {t('arena.challengeTitle')}
          </p>
          <p className="mt-0.5 text-[11px] text-amber-700">{t('arena.challengeBody')}</p>
        </div>
        <Button size="sm" variant="gold" onClick={openChallenge} className="sm:w-auto w-full">
          <Sparkles className="h-3.5 w-3.5" /> {t('arena.unlockChallenge')}
        </Button>
      </div>

      <div>
        <SectionHeading title={t('arena.challenges')} hint={t('arena.challengesHint')} />
        {challengesBlocked ? (
          <p
            role="alert"
            className="rounded-xl bg-rose-50 px-3 py-2.5 text-[11px] font-semibold text-rose-600 dark:bg-rose-900/20 dark:text-rose-200"
          >
            {t('arena.needMigration12')}
          </p>
        ) : challenges === null ? (
          <p className="rounded-xl bg-ink-50 px-3 py-2.5 text-[11px] text-ink-500">{t('app.loading')}</p>
        ) : challenges.length === 0 ? (
          <div className="card p-5">
            <EmptyState
              icon={<Swords className="h-4 w-4" />}
              title={t('arena.noChallenges')}
              body={t('arena.noChallengesBody')}
            />
          </div>
        ) : (
          <div className="hud-panel divide-y divide-ink-100">
            {challenges.map((challenge) => {
              const iAmOpponent = challenge.opponent_mess_id === ws.mess.id
              const iAmChallenger = challenge.challenger_mess_id === ws.mess.id
              return (
                <div key={challenge.id} className="space-y-2 p-3.5">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-extrabold text-ink-900">
                        {challenge.challenger_mess_name}{' '}
                        <span className="text-ink-300">vs</span> {challenge.opponent_mess_name}
                      </p>
                      <p className="mt-0.5 text-[11px] text-ink-500">
                        <span className="font-bold text-ink-600">{t('arena.challenger')}:</span>{' '}
                        {teamNames(challenge.challenger_team)}
                      </p>
                      <p className="text-[11px] text-ink-500">
                        <span className="font-bold text-ink-600">{t('arena.rival')}:</span>{' '}
                        {teamNames(challenge.opponent_team)}
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <Pill
                        tone={
                          challenge.status === 'active'
                            ? 'brand'
                            : challenge.status === 'finished'
                              ? 'success'
                              : challenge.status === 'declined'
                                ? 'danger'
                                : 'neutral'
                        }
                      >
                        {challenge.status === 'open'
                          ? t('arena.waitingRival')
                          : challenge.status === 'active'
                            ? t('arena.open')
                            : challenge.status === 'finished'
                              ? t('arena.scored')
                              : t('arena.declined')}
                      </Pill>
                      <span className="font-mono text-[10px] text-ink-400">{challenge.code}</span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {challenge.status === 'active' && challenge.room ? (
                      <Button size="sm" onClick={() => void openChallengeRoom(challenge)}>
                        <Swords className="h-3.5 w-3.5" /> {t('arena.openRoom')}
                      </Button>
                    ) : null}
                    {challenge.status === 'open' && iAmOpponent ? (
                      <>
                        <Button
                          size="sm"
                          onClick={() => {
                            setAccepting(challenge)
                            setAcceptTeam([user.id])
                          }}
                        >
                          <Check className="h-3.5 w-3.5" /> {t('arena.accept')}
                        </Button>
                        <Button size="sm" variant="danger" onClick={() => void declineChallengeNow(challenge)}>
                          {t('arena.decline')}
                        </Button>
                      </>
                    ) : null}
                    {challenge.status === 'open' && iAmChallenger ? (
                      <span className="text-[10px] font-semibold text-ink-400">{t('arena.challengeWaiting')}</span>
                    ) : null}
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>

      <div>
        <SectionHeading
          title={t('arena.openRooms')}
          hint={t('arena.openRoomsHint')}
          action={
            <button onClick={() => refresh()} className="-mr-2 inline-flex min-h-11 items-center gap-1 rounded-lg px-2 text-xs font-bold text-brand-700 hover:text-brand-800 sm:min-h-0 sm:py-1">
              <RefreshCw className="h-3 w-3" aria-hidden="true" /> {t('arena.syncRooms')}
            </button>
          }
        />
        <div className="hud-panel divide-y divide-ink-100">
          {rooms.length === 0 ? (
            <div className="p-4">
              <EmptyState icon={<Swords className="h-4 w-4" />} title={t('arena.noBoards')} body={t('arena.noBoardsBody')} />
            </div>
          ) : (
            rooms.map((room) => (
              <button
                key={room.id}
                onClick={() => setRoomId(room.id)}
                className="flex w-full items-center justify-between gap-3 p-3.5 text-left transition hover:bg-brand-50/40"
              >
                <div className="flex min-w-0 flex-1 items-center gap-2.5">
                  <span
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                      room.game_type === 'chess'
                        ? 'bg-gradient-to-br from-brand-500 to-brand-700 text-white'
                        : 'bg-gradient-to-br from-amber-400 to-flame-500 text-white'
                    }`}
                  >
                    {room.game_type === 'chess' ? (
                      <Swords className="h-4 w-4" />
                    ) : room.game_type === 'ludo' ? (
                      <Dices className="h-4 w-4" />
                    ) : room.game_type === 'hand_cricket' ? (
                      <Target className="h-4 w-4" />
                    ) : room.game_type === 'thief' ? (
                      <Users className="h-4 w-4" />
                    ) : (
                      <Crown className="h-4 w-4" />
                    )}
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-xs font-bold text-ink-900">
                      {roomTitle(room.game_type)}{' '}
                      <span className="font-mono text-[10px] text-ink-400">{room.code}</span>
                    </p>
                    <p className="text-[10px] text-ink-400">
                      {t('arena.updated', { status: room.status, when: timeAgo(room.updated_at) })}
                    </p>
                    {roomRoster(room) ? (
                      <p className="mt-0.5 truncate text-[10px] font-semibold text-ink-400">
                        {t('arena.withPlayers', { names: roomRoster(room) })}
                      </p>
                    ) : null}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {room.points_awarded ? (
                    <Pill tone="gold">{t('arena.scored')}</Pill>
                  ) : (
                    <Pill tone="brand">{t('arena.open')}</Pill>
                  )}
                  <span className="text-[11px] font-bold text-brand-700">{t('arena.play')}</span>
                </div>
              </button>
            ))
          )}
        </div>
      </div>

      <Modal
        open={Boolean(activeRoom)}
        onClose={() => setRoomId(null)}
        title={activeRoom ? roomTitle(activeRoom.game_type) : t('arena.openRooms')}
        subtitle={activeRoom ? t('arena.roomCode', { code: activeRoom.code }) : undefined}
        game
      >
        <Suspense
          fallback={
            <div className="flex items-center justify-center py-10">
              <span className="h-6 w-6 animate-spin rounded-full border-2 border-brand-200 border-t-brand-600" />
            </div>
          }
        >
          {activeRoom?.game_type === 'ludo' ? (
            <LudoGame room={activeRoom} />
          ) : activeRoom?.game_type === 'hand_cricket' ? (
            // The game window does not scroll on PC; these one-column games scroll here.
            <div className="mx-auto w-full max-w-2xl lg:h-full lg:overflow-y-auto lg:pr-1">
              <HandCricket room={activeRoom} onOpenRoom={setRoomId} />
            </div>
          ) : activeRoom?.game_type === 'thief' ? (
            <div className="mx-auto w-full max-w-2xl lg:h-full lg:overflow-y-auto lg:pr-1">
              <MessThief room={activeRoom} />
            </div>
          ) : activeRoom ? (
            <ChessGame room={activeRoom} />
          ) : null}
        </Suspense>
      </Modal>

      <Modal open={chessBotOpen} onClose={() => setChessBotOpen(false)} title={t('chessBot.title')} subtitle={t('chessBot.subtitle')} game>
        <Suspense
          fallback={
            <div className="flex items-center justify-center py-10">
              <span className="h-6 w-6 animate-spin rounded-full border-2 border-brand-200 border-t-brand-600" />
            </div>
          }
        >
          {chessBotOpen ? <ChessBotGame /> : null}
        </Suspense>
      </Modal>

      <Modal open={chessOpen} onClose={() => setChessOpen(false)} title={t('arena.chessTitle')} subtitle={t('chess.pickPlayers')}>
        <div className="space-y-3">
          <PlayerPicker
            members={activeMembers}
            picked={chessSeats}
            onToggle={(id) => toggleSeat(chessSeats, setChessSeats, id, 2)}
            tag={(index) => (index === 0 ? t('chess.white') : t('chess.black'))}
          />
          <p className="text-sm text-ink-500 dark:text-ink-300">{t('chess.pickHint')}</p>
          <Button className="w-full" onClick={createChess} disabled={busy || chessSeats.length !== 2}>
            {t('arena.startGame')}
          </Button>
        </div>
      </Modal>

      <Modal open={thiefOpen} onClose={() => setThiefOpen(false)} title={t('thief.title')} subtitle={t('thief.pickPlayers')}>
        <div className="space-y-3">
          <PlayerPicker
            members={activeMembers}
            picked={thiefSeats}
            onToggle={(id) => {
              if (id === user.id) return
              toggleSeat(thiefSeats, setThiefSeats, id, THIEF_MAX_PLAYERS)
            }}
            tag={(index) => (index === 0 ? t('thief.host') : null)}
          />
          <p className="text-sm text-ink-500 dark:text-ink-300">
            {t('thief.picked', { count: localDigits(thiefSeats.length), min: localDigits(THIEF_MIN_PLAYERS), max: localDigits(THIEF_MAX_PLAYERS) })}
          </p>
          {activeMembers.length < THIEF_MIN_PLAYERS ? (
            <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-800 dark:bg-amber-900/20 dark:text-amber-200">
              {t('thief.notEnough', { min: localDigits(THIEF_MIN_PLAYERS) })}
            </p>
          ) : null}
          {migrationNeeded ? (
            <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-sm font-semibold text-rose-600 dark:bg-rose-900/20 dark:text-rose-200">
              {t('thief.needMigration')}
            </p>
          ) : null}
          <Button
            className="w-full"
            onClick={startThief}
            disabled={busy || thiefSeats.length < THIEF_MIN_PLAYERS || thiefSeats.length > THIEF_MAX_PLAYERS}
          >
            {t('thief.start')}
          </Button>
        </div>
      </Modal>

      <Modal
        open={cricketOpen}
        onClose={() => setCricketOpen(false)}
        title={t('arena.handCricketTitle')}
        subtitle={t('arena.chooseSeats')}
      >
        <div className="space-y-3">
          <p className="text-[11px] text-ink-500">{t('arena.ballHint')}</p>
          <div className="space-y-2">
            {activeMembers.map((member) => {
              const picked = cricketSeats.includes(member.user_id)
              return (
                <button
                  key={member.user_id}
                  onClick={() => toggleSeat(cricketSeats, setCricketSeats, member.user_id, 2)}
                  className={`flex w-full min-h-11 items-center justify-between rounded-xl border px-3 py-2 text-left transition ${
                    picked ? 'border-brand-400 bg-brand-50' : 'border-ink-200 hover:border-brand-300'
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <Avatar name={memberName(member)} url={memberAvatar(member)} frame={member.profile.avatar_frame} size="sm" />
                    <span className="text-xs font-bold text-ink-800">{memberName(member)}</span>
                  </span>
                  {picked ? <Check className="h-4 w-4 text-brand-600" /> : null}
                </button>
              )
            })}
          </div>
          {migrationNeeded ? (
            <p
              role="alert"
              className="rounded-lg bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-600 dark:bg-rose-900/20 dark:text-rose-200"
            >
              {t('arena.needMigration')}
            </p>
          ) : null}
          <Button className="w-full" onClick={startCricket} disabled={busy || !cricketSeats.length}>
            {t('arena.startGame')}
          </Button>
        </div>
      </Modal>

      <Modal open={ludoOpen} onClose={() => setLudoOpen(false)} title={t('arena.ludoTitle')} subtitle={t('arena.chooseSeats')}>
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-2">
            {(['duo', 'squad'] as const).map((mode) => (
              <button
                key={mode}
                onClick={() => setLudoMode(mode)}
                className={`min-h-11 rounded-xl border px-3 py-2 text-left text-[11px] font-bold transition ${
                  ludoMode === mode ? 'border-brand-400 bg-brand-50 text-brand-800' : 'border-ink-200 text-ink-500'
                }`}
              >
                {mode === 'duo' ? t('arena.duoHint') : t('arena.squadHint')}
              </button>
            ))}
          </div>
          <div className="space-y-2">
            {activeMembers.map((member) => {
              const picked = ludoSeats.includes(member.user_id)
              return (
                <button
                  key={member.user_id}
                  onClick={() => toggleSeat(ludoSeats, setLudoSeats, member.user_id, ludoMode === 'duo' ? 2 : 4)}
                  className={`flex w-full min-h-11 items-center justify-between rounded-xl border px-3 py-2 text-left transition ${
                    picked ? 'border-brand-400 bg-brand-50' : 'border-ink-200 hover:border-brand-300'
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <Avatar name={memberName(member)} url={memberAvatar(member)} frame={member.profile.avatar_frame} size="sm" />
                    <span className="text-xs font-bold text-ink-800">{memberName(member)}</span>
                    {ludoSeats.indexOf(member.user_id) >= 0 && ludoMode === 'duo' ? (
                      <Pill tone="brand">{t('arena.partnerTag')}</Pill>
                    ) : null}
                  </span>
                  {picked ? <Check className="h-4 w-4 text-brand-600" /> : null}
                </button>
              )
            })}
          </div>
          <p className="text-[10px] text-ink-400">{t('arena.ludoHint')}</p>
          {migrationNeeded ? (
            <p
              role="alert"
              className="rounded-lg bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-600 dark:bg-rose-900/20 dark:text-rose-200"
            >
              {t('arena.needMigration')}
            </p>
          ) : null}
          <Button className="w-full" onClick={startLudo} disabled={busy || !ludoSeats.length}>
            {t('arena.startGame')}
          </Button>
        </div>
      </Modal>

      <Modal
        open={challengeOpen}
        onClose={() => setChallengeOpen(false)}
        title={t('arena.challengeTitle')}
        subtitle={t('arena.challengeSub')}
        footer={
          <div className="flex gap-2">
            <Button variant="secondary" className="flex-1" onClick={() => setChallengeOpen(false)}>
              {t('arena.cancel')}
            </Button>
            <Button
              className="flex-1"
              loading={busy}
              disabled={challengeCode.trim().length < 4 || challengeTeam.length !== 2}
              onClick={sendChallenge}
            >
              {t('arena.sendChallenge')}
            </Button>
          </div>
        }
      >
        <div className="space-y-3">
          <div>
            <label className="label">{t('arena.rivalCode')}</label>
            <input
              className="field font-mono uppercase tracking-widest"
              maxLength={8}
              placeholder="ABC123"
              value={challengeCode}
              onChange={(event) => setChallengeCode(event.target.value.toUpperCase())}
            />
          </div>
          <div>
            <p className="label">{t('arena.yourTeam')}</p>
            <p className="mb-1.5 text-[10px] leading-relaxed text-ink-400">{t('arena.teamHint')}</p>
            <div className="space-y-2">
              {activeMembers.map((member) => {
                const picked = challengeTeam.includes(member.user_id)
                return (
                  <button
                    key={member.user_id}
                    type="button"
                    onClick={() => toggleSeat(challengeTeam, setChallengeTeam, member.user_id, 2)}
                    className={`flex min-h-11 w-full items-center justify-between rounded-xl border px-3 py-2 text-left transition ${
                      picked ? 'border-brand-400 bg-brand-50' : 'border-ink-200 hover:border-brand-300'
                    }`}
                  >
                    <span className="flex items-center gap-2">
                      <Avatar name={memberName(member)} url={memberAvatar(member)} frame={member.profile.avatar_frame} size="sm" />
                      <span className="text-xs font-bold text-ink-800">{memberName(member)}</span>
                    </span>
                    {picked ? <Check className="h-4 w-4 text-brand-600" /> : null}
                  </button>
                )
              })}
            </div>
          </div>
          {challengesBlocked ? (
            <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-600 dark:bg-rose-900/20 dark:text-rose-200">
              {t('arena.needMigration12')}
            </p>
          ) : null}
        </div>
      </Modal>

      <Modal
        open={Boolean(accepting)}
        onClose={() => {
          setAccepting(null)
          setAcceptTeam([])
        }}
        title={t('arena.accept')}
        subtitle={accepting ? `${accepting.challenger_mess_name} vs ${accepting.opponent_mess_name}` : undefined}
        footer={
          <div className="flex gap-2">
            <Button
              variant="secondary"
              className="flex-1"
              onClick={() => {
                setAccepting(null)
                setAcceptTeam([])
              }}
            >
              {t('arena.cancel')}
            </Button>
            <Button className="flex-1" loading={busy} disabled={acceptTeam.length !== 2} onClick={acceptChallengeNow}>
              {t('arena.acceptTeam')}
            </Button>
          </div>
        }
      >
        <div className="space-y-3">
          <p className="text-[11px] text-ink-500">{t('arena.teamHint')}</p>
          <div className="space-y-2">
            {activeMembers.map((member) => {
              const picked = acceptTeam.includes(member.user_id)
              return (
                <button
                  key={member.user_id}
                  type="button"
                  onClick={() => toggleSeat(acceptTeam, setAcceptTeam, member.user_id, 2)}
                  className={`flex min-h-11 w-full items-center justify-between rounded-xl border px-3 py-2 text-left transition ${
                    picked ? 'border-brand-400 bg-brand-50' : 'border-ink-200 hover:border-brand-300'
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <Avatar name={memberName(member)} url={memberAvatar(member)} frame={member.profile.avatar_frame} size="sm" />
                    <span className="text-xs font-bold text-ink-800">{memberName(member)}</span>
                  </span>
                  {picked ? <Check className="h-4 w-4 text-brand-600" /> : null}
                </button>
              )
            })}
          </div>
        </div>
      </Modal>

      <Modal
        open={Boolean(challengeRoom)}
        onClose={() => setChallengeRoom(null)}
        title={t('arena.challengeRoom')}
        subtitle={challengeRoom ? t('arena.roomCode', { code: challengeRoom.code }) : undefined}
        wide
      >
        <Suspense
          fallback={
            <div className="flex items-center justify-center py-10">
              <span className="h-6 w-6 animate-spin rounded-full border-2 border-brand-200 border-t-brand-600" />
            </div>
          }
        >
          {challengeRoom ? <LudoGame room={challengeRoom} /> : null}
        </Suspense>
      </Modal>
    </div>
  )
}

function GuildTab() {
  const { ws, user, backend, run, busy } = useApp()
  const { isPro, openUpgrade } = useMonetization()
  const { t } = useI18n()

  if (!ws || !user) return null

  const myRole = ws.members.find((member) => member.user_id === user.id)?.role ?? 'member'
  const canManage = myRole === 'admin' || myRole === 'manager'
  const rank = ws.leaderboard.findIndex((row) => row.is_own) + 1
  const myRow = ws.leaderboard.find((row) => row.is_own)

  const applyFrame = (id: string, premium: boolean) => {
    // Premium frames are the one real Pro perk, so the honest thing to show a
    // free mess is the upgrade sheet, not a fake video slot.
    if (premium && !isPro) {
      openUpgrade()
      return
    }
    run(() => backend.unlockFrame(id), 'Avatar frame updated')
  }

  return (
    <div className="space-y-4">
      <div className={`card relative overflow-hidden bg-gradient-to-br ${bannerClass(ws.mess.guild_banner)} p-4 text-white sm:p-5`}>
        <div className="absolute -right-10 -top-10 h-40 w-40 rounded-full bg-white/10 blur-2xl" />
        <div className="relative flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-white/15 text-3xl backdrop-blur sm:h-16 sm:w-16 sm:text-4xl">
              {ws.mess.guild_emblem}
            </span>
            <div>
              <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-white/60">{t('arena.guildProfile')}</p>
              <p className="text-lg font-extrabold leading-tight">{ws.mess.name}</p>
              <p className="mt-0.5 text-[11px] text-white/70">
                {t('arena.guildPoints', { points: localDigits(ws.mess.guild_points.toLocaleString()) })} ·{' '}
                {t('arena.mates', { count: ws.members.filter((m) => m.status === 'active').length })}
              </p>
            </div>
          </div>
          <div className="text-right">
            <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-white/60">{t('arena.globalRank')}</p>
            <p className="text-3xl font-extrabold">#{rank || '—'}</p>
            {myRow ? (
              <p className="text-[10px] text-white/60">{t('arena.ofGuilds', { count: ws.leaderboard.length })}</p>
            ) : null}
          </div>
        </div>
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        <div className="card p-4">
          <SectionHeading
            title={canManage ? t('guild.quickChange') : t('arena.guildBanner')}
            hint={canManage ? t('arena.guildBannerHint') : t('guild.membersOnly')}
          />
          {canManage ? (
            <>
              <div className="grid grid-cols-2 gap-2">
                {guildBanners.map((banner) => (
                  <button
                    key={banner.id}
                    onClick={() => run(() => backend.updateMess({ guild_banner: banner.id }), t('guild.bannerSaved'))}
                    disabled={busy}
                    aria-pressed={ws.mess.guild_banner === banner.id}
                    className={`min-h-14 overflow-hidden rounded-xl border-2 transition last:col-span-2 ${
                      ws.mess.guild_banner === banner.id ? 'border-brand-500' : 'border-transparent hover:border-brand-200'
                    }`}
                  >
                    <span className={`flex h-full min-h-14 items-center bg-gradient-to-br ${banner.className} px-3 py-4 text-left text-[10px] font-bold uppercase tracking-wide text-white`}>
                      {t(banner.label)}
                    </span>
                  </button>
                ))}
              </div>

              <p className="mt-4 text-[10px] font-bold uppercase tracking-wide text-ink-400">{t('arena.emblem')}</p>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {guildEmblems.map((emblem) => (
                  <button
                    key={emblem}
                    onClick={() => run(() => backend.updateMess({ guild_emblem: emblem }), t('guild.emblemSaved'))}
                    className={`flex h-11 w-11 items-center justify-center rounded-lg border text-lg transition ${
                      ws.mess.guild_emblem === emblem ? 'border-brand-500 bg-brand-50' : 'border-ink-200 hover:border-brand-300'
                    }`}
                  >
                    {emblem}
                  </button>
                ))}
              </div>
            </>
          ) : (
            <p className="rounded-xl bg-ink-50 px-3 py-2.5 text-[11px] leading-relaxed text-ink-500">
              {t('guild.membersOnly')}
            </p>
          )}
        </div>

        <div className="card p-4">
          <SectionHeading title={t('arena.avatarFrames')} hint={t('arena.avatarFramesHint')} />
          <div className="flex items-center gap-3 rounded-xl bg-ink-50 p-3">
            <Avatar name={ws.profile.full_name} url={ws.profile.avatar_url} frame={ws.profile.avatar_frame} size="lg" />
            <div>
              <p className="text-xs font-extrabold text-ink-900">{ws.profile.full_name}</p>
              <p className="text-[11px] text-ink-500">
                {t('arena.xp', { xp: ws.profile.xp_points })} ·{' '}
                {ws.profile.frame_unlocked_until && new Date(ws.profile.frame_unlocked_until) > new Date()
                  ? t('arena.premiumActive')
                  : t('arena.standardFrames')}
              </p>
            </div>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2">
            {avatarFrames.map((frame) => (
              <button
                key={frame.id}
                onClick={() => applyFrame(frame.id, frame.premium)}
                className={`flex min-h-11 items-center justify-between rounded-xl border px-3 py-2 text-left transition ${
                  ws.profile.avatar_frame === frame.id ? 'border-brand-400 bg-brand-50' : 'border-ink-200 hover:border-brand-300'
                }`}
              >
                <span className="text-[11px] font-bold text-ink-700">{t(frame.label)}</span>
                {frame.premium && !isPro ? (
                  <Pill tone="gold">
                    <Lock className="h-2.5 w-2.5" /> {t('dash.pro')}
                  </Pill>
                ) : ws.profile.avatar_frame === frame.id ? (
                  <Check className="h-3.5 w-3.5 text-brand-600" />
                ) : null}
              </button>
            ))}
          </div>

          {!isPro ? (
            <Button className="mt-3 w-full" variant="gold" size="sm" onClick={openUpgrade}>
              <Crown className="h-3.5 w-3.5" /> {t('arena.upgrade')}
            </Button>
          ) : (
            <div className="mt-3 flex items-center justify-center gap-1.5 rounded-lg bg-amber-50 px-3 py-2 text-[11px] font-bold text-amber-800">
              <Crown className="h-3.5 w-3.5" /> {t('arena.proGuild')}
            </div>
          )}
        </div>
      </div>

      <GuildLooks />

      <div>
        <SectionHeading title={t('arena.leaderboard')} hint={t('arena.leaderboardHint')} />
        <div className="hud-panel divide-y divide-ink-100">
          {ws.leaderboard.map((row, index) => (
            <div key={row.id} className={`flex items-center gap-3 p-3.5 ${row.is_own ? 'bg-brand-50/50' : ''}`}>
              <span
                className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-xs font-extrabold ${
                  index === 0
                    ? 'bg-gradient-to-br from-amber-300 to-amber-500 text-amber-950 shadow-[0_8px_16px_-12px_rgba(245,158,11,0.9)]'
                    : index === 1
                      ? 'bg-gradient-to-br from-ink-200 to-ink-300 text-ink-800'
                      : index === 2
                        ? 'bg-gradient-to-br from-orange-300 to-orange-500 text-orange-950'
                        : 'bg-ink-100 text-ink-500'
                }`}
              >
                {index + 1}
              </span>
              <span className="flex h-9 w-9 items-center justify-center rounded-xl border border-ink-100 bg-ink-50 text-lg">{row.guild_emblem}</span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-bold text-ink-900">
                  {row.name} {row.is_own ? <span className="text-brand-600">{t('dash.you')}</span> : null}
                </p>
                <p className="text-[10px] text-ink-400">{t('arena.leagueRank', { rank: index + 1 })}</p>
              </div>
              <div className="flex items-center gap-2">
                <Users className="h-3.5 w-3.5 text-ink-300" />
                <span className="text-xs font-extrabold tabular-nums text-ink-900">{localDigits(row.guild_points.toLocaleString())}</span>
              </div>
            </div>
          ))}
        </div>
        <p className="mt-2 flex items-center gap-1 text-[10px] text-ink-400">
          <Megaphone className="h-3 w-3" /> {t('arena.climb')}
        </p>
      </div>
    </div>
  )
}
