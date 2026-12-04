import { useCallback, useEffect, useState } from 'react'
import { Check, Crown, Plus, Trash2, Vote } from 'lucide-react'
import { useApp } from '../context/AppContext'
import { Button, EmptyState, Modal, Pill, SectionHeading } from './ui'
import { bannerClass, guildBanners, guildEmblems, MigrationError } from '../lib/backend'
import type { GuildLook, GuildLookPoll } from '../lib/types'
import { useI18n } from '../lib/i18n'

const MAX_OPTIONS = 4

function looksEqual(first: GuildLook, second: GuildLook): boolean {
  return first.banner === second.banner && first.emblem === second.emblem
}

/**
 * Guild appearance is a mess decision, not a manager switch: any active mate
 * can put two to four looks on a ballot, everyone votes once, and the winner is
 * applied after 60% turnout. Migration 012 holds the tables and the RPCs; a
 * project that has not run it yet sees a translated note, not a raw error.
 */
export function GuildLooks() {
  const { ws, user, backend, run, busy, setNotice } = useApp()
  const { t } = useI18n()
  const [polls, setPolls] = useState<GuildLookPoll[] | null>(null)
  const [needsMigration, setNeedsMigration] = useState(false)
  const [builderOpen, setBuilderOpen] = useState(false)
  const [options, setOptions] = useState<GuildLook[]>([])
  const [days, setDays] = useState('2')
  const [applying, setApplying] = useState<string | null>(null)
  // A ticking clock, so "closed" is not read from Date.now() during render.
  const [now, setNow] = useState(0)

  useEffect(() => {
    const tick = () => setNow(Date.now())
    tick()
    const timer = window.setInterval(tick, 30_000)
    return () => window.clearInterval(timer)
  }, [])

  const load = useCallback(async () => {
    const next = await backend.listGuildLooks()
    if (next === null) {
      setNeedsMigration(true)
      setPolls([])
      return
    }
    setNeedsMigration(false)
    setPolls(next)
  }, [backend])

  useEffect(() => {
    load().catch(() => setPolls([]))
  }, [load])

  if (!ws || !user) return null

  const activeMembers = ws.members.filter((member) => member.status === 'active').length
  const required = Math.max(1, Math.ceil(activeMembers * 0.6))

  const openBuilder = () => {
    setOptions([
      { banner: ws.mess.guild_banner, emblem: ws.mess.guild_emblem },
      { banner: guildBanners.find((banner) => banner.id !== ws.mess.guild_banner)?.id ?? 'sunrise', emblem: '🔥' },
    ])
    setDays('2')
    setBuilderOpen(true)
  }

  const updateOption = (index: number, patch: Partial<GuildLook>) => {
    setOptions((current) => current.map((option, position) => (position === index ? { ...option, ...patch } : option)))
  }

  const publish = async () => {
    const clean: GuildLook[] = []
    for (const option of options) {
      if (clean.some((entry) => looksEqual(entry, option))) continue
      clean.push(option)
    }
    if (clean.length < 2) {
      setNotice(t('guild.needTwoOptions'))
      return
    }
    const closesAt = new Date(Date.now() + Number(days) * 86_400_000).toISOString()
    const ok = await run(async () => {
      try {
        await backend.openGuildLook(clean, closesAt)
      } catch (error) {
        if (error instanceof MigrationError) {
          setNeedsMigration(true)
          throw new Error(t('guild.needMigration'), { cause: error })
        }
        throw error
      }
    }, t('guild.voteStarted'))
    if (ok) {
      setBuilderOpen(false)
      await load()
    }
  }

  const vote = async (poll: GuildLookPoll, index: number) => {
    const ok = await run(async () => {
      try {
        await backend.voteGuildLook(poll.id, index)
      } catch (error) {
        if (error instanceof MigrationError) {
          setNeedsMigration(true)
          throw new Error(t('guild.needMigration'), { cause: error })
        }
        throw error
      }
    }, t('guild.voted'))
    if (ok) await load()
  }

  const apply = async (poll: GuildLookPoll) => {
    setApplying(poll.id)
    const ok = await run(async () => {
      try {
        await backend.applyGuildLook(poll.id)
      } catch (error) {
        if (error instanceof MigrationError) {
          setNeedsMigration(true)
          throw new Error(t('guild.needMigration'), { cause: error })
        }
        throw error
      }
    }, t('guild.applied'))
    setApplying(null)
    if (ok) await load()
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <SectionHeading title={t('guild.voteTitle')} hint={t('guild.voteHint')} />
        <Button size="sm" onClick={openBuilder} disabled={needsMigration}>
          <Vote className="h-3.5 w-3.5" /> {t('guild.newVote')}
        </Button>
      </div>

      {needsMigration ? (
        <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-[11px] font-semibold text-rose-600 dark:bg-rose-900/20 dark:text-rose-200">
          {t('guild.needMigration')}
        </p>
      ) : null}

      {polls === null ? (
        <p className="rounded-xl bg-ink-50 px-3 py-2.5 text-[11px] text-ink-500">{t('app.loading')}</p>
      ) : polls.length === 0 ? (
        <div className="card p-5">
          <EmptyState icon={<Vote className="h-4 w-4" />} title={t('guild.noVotes')} body={t('guild.noVotesBody')} />
        </div>
      ) : (
        polls.map((poll) => {
          const total = poll.votes.length
          const closed = now > 0 && new Date(poll.closes_at).getTime() <= now
          const myVote = poll.votes.find((entry) => entry.user_id === user.id)
          const winnerIndex = poll.options.reduce(
            (best, _option, index) =>
              poll.votes.filter((voteRow) => voteRow.option_index === index).length >
              poll.votes.filter((voteRow) => voteRow.option_index === best).length
                ? index
                : best,
            0,
          )
          const canApply = !poll.applied && closed && total >= required
          return (
            <div key={poll.id} className="hud-panel p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="hud-kicker">{t('guild.voteTitle')}</p>
                  <p className="mt-1 text-[11px] text-ink-400">
                    {t('guild.turnout', { votes: total, members: activeMembers, required })}
                  </p>
                </div>
                <Pill tone={poll.applied ? 'success' : closed ? 'neutral' : 'brand'}>
                  {poll.applied ? <Check className="h-3 w-3" /> : <Vote className="h-3 w-3" />}{' '}
                  {poll.applied ? t('guild.appliedPill') : closed ? t('guild.closed') : t('guild.open')}
                </Pill>
              </div>

              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                {poll.options.map((option, index) => {
                  const count = poll.votes.filter((entry) => entry.option_index === index).length
                  const pct = total > 0 ? Math.round((count / total) * 100) : 0
                  const mine = myVote?.option_index === index
                  const leading = !closed && total > 0 && index === winnerIndex
                  return (
                    <button
                      key={`${poll.id}-${index}`}
                      type="button"
                      disabled={closed || poll.applied || busy}
                      onClick={() => vote(poll, index)}
                      className={`relative overflow-hidden rounded-xl border-2 text-left transition ${
                        mine ? 'border-brand-500' : leading ? 'border-brand-300' : 'border-transparent hover:border-brand-200'
                      } disabled:cursor-default`}
                    >
                      <span className={`flex items-center gap-2 bg-gradient-to-br ${bannerClass(option.banner)} px-3 py-3 text-white`}>
                        <span className="text-2xl leading-none">{option.emblem}</span>
                        <span className="min-w-0 flex-1 truncate text-[11px] font-extrabold">
                          {t(guildBanners.find((banner) => banner.id === option.banner)?.label ?? 'banner.midnight')}
                        </span>
                        {mine ? <Check className="h-3.5 w-3.5 shrink-0" /> : null}
                      </span>
                      <span className="flex items-center justify-between px-3 py-1.5 text-[10px] font-bold text-ink-500">
                        <span>{count} · {pct}%</span>
                        {poll.applied && index === poll.result_index ? (
                          <span className="text-emerald-600">{t('guild.winner')}</span>
                        ) : null}
                      </span>
                      {total > 0 ? (
                        <span className="absolute inset-x-0 bottom-0 h-1 bg-ink-100">
                          <span className="block h-full bg-brand-500" style={{ width: `${pct}%` }} />
                        </span>
                      ) : null}
                    </button>
                  )
                })}
              </div>

              <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                <span className="text-[10px] text-ink-400">
                  {myVote ? t('guild.youVoted') : closed ? t('guild.closed') : t('guild.tapVote')}
                </span>
                {canApply ? (
                  <Button size="sm" loading={applying === poll.id} onClick={() => apply(poll)}>
                    <Crown className="h-3.5 w-3.5" /> {t('guild.apply')}
                  </Button>
                ) : null}
              </div>
            </div>
          )
        })
      )}

      <Modal
        open={builderOpen}
        onClose={() => setBuilderOpen(false)}
        title={t('guild.newVote')}
        subtitle={t('guild.voteHint')}
        footer={
          <div className="flex gap-2">
            <Button variant="secondary" className="flex-1" onClick={() => setBuilderOpen(false)}>
              {t('arena.cancel')}
            </Button>
            <Button className="flex-1" loading={busy} onClick={publish}>
              {t('guild.publish')}
            </Button>
          </div>
        }
      >
        <div className="space-y-3">
          {options.map((option, index) => (
            <div key={index} className="rounded-xl border border-ink-100 p-3">
              <div className="flex items-center justify-between">
                <p className="text-[10px] font-bold uppercase tracking-wide text-ink-400">
                  {t('guild.option', { n: index + 1 })}
                </p>
                {options.length > 2 ? (
                  <button
                    type="button"
                    onClick={() => setOptions((current) => current.filter((_, position) => position !== index))}
                    className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg text-ink-400 hover:bg-rose-50 hover:text-rose-500"
                    aria-label={t('arena.removeOption')}
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                ) : null}
              </div>
              <div className={`mt-2 flex items-center gap-2 rounded-lg bg-gradient-to-br ${bannerClass(option.banner)} px-3 py-2.5 text-white`}>
                <span className="text-2xl leading-none">{option.emblem}</span>
                <span className="text-[11px] font-bold">
                  {t(guildBanners.find((banner) => banner.id === option.banner)?.label ?? 'banner.midnight')}
                </span>
              </div>
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                <select
                  className="field"
                  aria-label={t('guild.banner')}
                  value={option.banner}
                  onChange={(event) => updateOption(index, { banner: event.target.value })}
                >
                  {guildBanners.map((banner) => (
                    <option key={banner.id} value={banner.id}>
                      {t(banner.label)}
                    </option>
                  ))}
                </select>
                <select
                  className="field"
                  aria-label={t('guild.emblem')}
                  value={option.emblem}
                  onChange={(event) => updateOption(index, { emblem: event.target.value })}
                >
                  {guildEmblems.map((emblem) => (
                    <option key={emblem} value={emblem}>
                      {emblem}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          ))}

          {options.length < MAX_OPTIONS ? (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setOptions((current) => [...current, { banner: 'royal', emblem: '🐉' }])}
            >
              <Plus className="h-3.5 w-3.5" /> {t('guild.addOption')}
            </Button>
          ) : null}

          <div>
            <label className="label">{t('guild.closesIn')}</label>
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

