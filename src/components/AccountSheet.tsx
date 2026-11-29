import { useEffect, useState } from 'react'
import { Check, Crown, Image, LogOut, ShieldCheck, Sparkles, Trophy, Users } from 'lucide-react'
import { useApp } from '../context/AppContext'
import { useMonetization } from './Monetization'
import { GuildLooks } from './GuildLooks'
import { Avatar, Button, Modal, Pill } from './ui'
import { avatarFrames, bannerClass, guildBanners } from '../lib/backend'
import { localDigits } from '../lib/format'
import { useI18n } from '../lib/i18n'
import { memberName } from '../lib/ledger'

export type AccountTab = 'you' | 'guild'

/**
 * The phone shell used to hide both logout and the profile editor behind the
 * desktop rail. This sheet is the fix: it opens from the avatar (phone and
 * desktop) and from the guild banner, edits the account and the per-mess
 * identity, signs out, and hosts the guild look vote.
 */
export function AccountSheet({
  open,
  tab,
  onClose,
}: {
  open: boolean
  tab: AccountTab
  onClose: () => void
}) {
  const { ws, user, backend, run, busy, signOut } = useApp()
  const { isPro, openUpgrade } = useMonetization()
  const { t } = useI18n()
  const [active, setActive] = useState<AccountTab>(tab)
  const [fullName, setFullName] = useState('')
  const [messName, setMessName] = useState('')
  const [photo, setPhoto] = useState('')

  const member = ws?.members.find((entry) => entry.user_id === user?.id)

  useEffect(() => {
    if (!open) return
    setActive(tab)
  }, [open, tab])

  useEffect(() => {
    if (!open || !user) return
    setFullName(user.full_name)
    setMessName(member?.display_name ?? '')
    setPhoto(member?.avatar_url ?? user.avatar_url ?? '')
  }, [open, user, member])

  if (!ws || !user) return null

  const saveName = () => {
    if (fullName.trim().length < 2) return
    void run(() => backend.updateProfile({ full_name: fullName.trim() }), t('account.saved'))
  }

  const saveIdentity = () => {
    void run(
      () =>
        backend.setMemberIdentity({
          displayName: messName.trim(),
          avatarUrl: photo.trim() || null,
        }),
      t('account.saved'),
    )
  }

  const pickFrame = (id: string, premium: boolean) => {
    if (premium && !isPro) {
      openUpgrade()
      return
    }
    void run(() => backend.unlockFrame(id), t('account.saved'))
  }

  const rank = ws.leaderboard.findIndex((row) => row.is_own) + 1

  return (
    <Modal open={open} onClose={onClose} title={t('account.sheetTitle')} subtitle={t('account.sheetSub')}>
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-1 rounded-xl bg-ink-100 p-1">
          {(['you', 'guild'] as const).map((entry) => (
            <button
              key={entry}
              type="button"
              onClick={() => setActive(entry)}
              className={`min-h-11 rounded-lg px-3 py-2 text-xs font-bold transition ${
                active === entry ? 'bg-white text-ink-900 shadow-sm' : 'text-ink-500 hover:text-ink-700'
              }`}
            >
              {entry === 'you' ? t('account.you') : t('account.guild')}
            </button>
          ))}
        </div>

        {active === 'you' ? (
          <div className="space-y-4">
            <div className="flex items-center gap-3 rounded-2xl bg-ink-50 p-3">
              <Avatar
                name={member ? memberName(member) : user.full_name}
                url={photo.trim() || null}
                frame={user.avatar_frame}
                size="lg"
              />
              <div className="min-w-0">
                <p className="truncate text-sm font-extrabold text-ink-900">{member ? memberName(member) : user.full_name}</p>
                <p className="text-[11px] font-semibold text-ink-500">{member?.profile.email || t('account.noEmail')}</p>
                <p className="mt-0.5 inline-flex items-center gap-1 text-[11px] font-bold text-brand-700">
                  <Sparkles className="h-3 w-3" /> {t('account.xp', { xp: localDigits(user.xp_points) })}
                </p>
              </div>
            </div>

            <div>
              <label className="label" htmlFor="account-name">
                {t('account.editName')}
              </label>
              <div className="flex gap-2">
                <input
                  id="account-name"
                  className="field"
                  value={fullName}
                  maxLength={60}
                  onChange={(event) => setFullName(event.target.value)}
                />
                <Button
                  size="sm"
                  className="shrink-0"
                  disabled={busy || fullName.trim().length < 2 || fullName.trim() === user.full_name}
                  onClick={saveName}
                >
                  {t('account.save')}
                </Button>
              </div>
            </div>

            <div>
              <label className="label" htmlFor="account-mess-name">
                {t('account.editMessName')}
              </label>
              <p className="mb-1 text-[10px] leading-relaxed text-ink-400">{t('account.editMessNameHint')}</p>
              <div className="flex gap-2">
                <input
                  id="account-mess-name"
                  className="field"
                  value={messName}
                  maxLength={40}
                  placeholder={user.full_name}
                  onChange={(event) => setMessName(event.target.value)}
                />
              </div>
            </div>

            <div>
              <label className="label" htmlFor="account-photo">
                {t('account.avatarUrl')}
              </label>
              <div className="flex gap-2">
                <input
                  id="account-photo"
                  className="field"
                  inputMode="url"
                  placeholder="https://…"
                  value={photo}
                  onChange={(event) => setPhoto(event.target.value)}
                />
                <Button
                  size="sm"
                  className="shrink-0"
                  disabled={busy}
                  onClick={saveIdentity}
                >
                  <Image className="h-3.5 w-3.5" /> {t('account.save')}
                </Button>
              </div>
              <p className="mt-1 text-[10px] leading-relaxed text-ink-400">{t('account.avatarHint')}</p>
            </div>

            <div>
              <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-ink-400">{t('account.frames')}</p>
              <div className="grid grid-cols-2 gap-2">
                {avatarFrames.map((frame) => (
                  <button
                    key={frame.id}
                    type="button"
                    onClick={() => pickFrame(frame.id, frame.premium)}
                    className={`flex min-h-11 items-center justify-between rounded-xl border px-3 py-2 text-left transition ${
                      user.avatar_frame === frame.id
                        ? 'border-brand-400 bg-brand-50'
                        : 'border-ink-200 hover:border-brand-300'
                    }`}
                  >
                    <span className="text-[11px] font-bold text-ink-700">{frame.label}</span>
                    {frame.premium && !isPro ? (
                      <Pill tone="gold">
                        <Crown className="h-2.5 w-2.5" /> {t('dash.pro')}
                      </Pill>
                    ) : user.avatar_frame === frame.id ? (
                      <Check className="h-3.5 w-3.5 text-brand-600" />
                    ) : null}
                  </button>
                ))}
              </div>
            </div>

            <div className={`rounded-xl border p-3 ${isPro ? 'border-amber-200 bg-amber-50' : 'border-ink-100 bg-white'}`}>
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="flex items-center gap-1.5 text-xs font-extrabold text-ink-900">
                    <Crown className={`h-4 w-4 ${isPro ? 'text-amber-500' : 'text-ink-400'}`} />
                    {isPro ? t('account.proActive') : t('account.proTitle')}
                  </p>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-ink-500">
                    {isPro ? t('account.proActiveBody') : t('account.proBody')}
                  </p>
                </div>
                {isPro ? (
                  <Pill tone="gold">{t('dash.pro')}</Pill>
                ) : (
                  <Button size="sm" variant="gold" className="shrink-0" onClick={openUpgrade}>
                    <Crown className="h-3.5 w-3.5" /> {t('account.goPro')}
                  </Button>
                )}
              </div>
            </div>

            <div className="rounded-xl border border-rose-100 bg-rose-50/60 p-3">
              <p className="flex items-center gap-1.5 text-[11px] font-bold text-rose-700">
                <ShieldCheck className="h-3.5 w-3.5" /> {t('common.signOut')}
              </p>
              <p className="mt-0.5 text-[10px] leading-relaxed text-rose-600/80">{t('account.signOutHint')}</p>
              <Button
                variant="danger"
                className="mt-2 w-full"
                loading={busy}
                onClick={() => {
                  onClose()
                  void signOut()
                }}
              >
                <LogOut className="h-4 w-4" /> {t('common.signOut')}
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className={`relative overflow-hidden rounded-2xl bg-gradient-to-br ${bannerClass(ws.mess.guild_banner)} p-4 text-white`}>
              <div className="absolute -right-8 -top-8 h-32 w-32 rounded-full bg-white/10 blur-2xl" />
              <div className="relative flex items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-3">
                  <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-white/15 text-3xl backdrop-blur">
                    {ws.mess.guild_emblem}
                  </span>
                  <div className="min-w-0">
                    <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-white/60">{t('account.guild')}</p>
                    <p className="truncate text-base font-extrabold leading-tight">{ws.mess.name}</p>
                    <p className="text-[11px] text-white/70">
                      {guildBanners.find((banner) => banner.id === ws.mess.guild_banner)?.label ?? ws.mess.guild_banner}
                    </p>
                  </div>
                </div>
                <div className="shrink-0 text-right">
                  <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-white/60">{t('account.rank')}</p>
                  <p className="text-2xl font-extrabold leading-none">#{rank || '—'}</p>
                </div>
              </div>
              <div className="relative mt-3 flex flex-wrap items-center gap-3 text-[11px] font-semibold text-white/80">
                <span className="inline-flex items-center gap-1">
                  <Trophy className="h-3.5 w-3.5" /> {t('arena.guildPoints', { points: localDigits(ws.mess.guild_points.toLocaleString()) })}
                </span>
                <span className="inline-flex items-center gap-1">
                  <Users className="h-3.5 w-3.5" /> {t('arena.mates', { count: ws.members.filter((entry) => entry.status === 'active').length })}
                </span>
                <span className="rounded-full bg-black/20 px-2 py-0.5 font-mono text-[10px] tracking-widest">
                  {ws.mess.invite_code}
                </span>
              </div>
            </div>

            <p className="rounded-xl bg-brand-50 px-3 py-2.5 text-[11px] font-semibold leading-relaxed text-brand-800 dark:bg-brand-900/20 dark:text-brand-100">
              {t('guild.bannerHint')}
            </p>

            <GuildLooks />
          </div>
        )}
      </div>
    </Modal>
  )
}
