import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { Check, Crown, ShieldCheck, Sparkles } from 'lucide-react'
import { useApp } from '../context/AppContext'
import { dhakaDate, shortDate } from '../lib/format'
import { useI18n } from '../lib/i18n'
import { Button, Modal, Pill } from './ui'

/**
 * Pro is free during launch and nothing is sold in the app.
 *
 * Play policy allows a free product and a non-transactional request, but not a
 * price, a checkout, or a link that leads to an outside payment method. So this
 * sheet only records interest: request_pro_access() writes one row per mess and
 * the team grants the entitlement in SQL (006_pro_entitlement.sql). When a
 * gateway exists, billing is added here behind Play Billing for the Android
 * build.
 */
interface MonetizationValue {
  isPro: boolean
  openUpgrade: () => void
}

const MonetizationContext = createContext<MonetizationValue | null>(null)

export function MonetizationProvider({ children }: { children: ReactNode }) {
  const { ws, backend, setNotice } = useApp()
  const { t } = useI18n()
  const isPro = Boolean(ws?.mess.is_pro_mess || ws?.profile.is_pro)
  const [upgradeOpen, setUpgradeOpen] = useState(false)
  const [sending, setSending] = useState(false)
  const [requested, setRequested] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // A request survives a reload and is per account, not per device.
  useEffect(() => {
    let active = true
    backend
      .proRequestStatus()
      .then((status) => {
        if (active) setRequested(status === 'new' || status === 'granted')
      })
      .catch(() => undefined)
    return () => {
      active = false
    }
  }, [backend, ws?.profile.id])

  const value: MonetizationValue = {
    isPro,
    openUpgrade: () => {
      setError(null)
      setUpgradeOpen(true)
    },
  }

  const request = async () => {
    setSending(true)
    setError(null)
    try {
      await backend.requestProAccess('Requested from the Pro sheet')
      setRequested(true)
      setUpgradeOpen(false)
      setNotice(t('pro.requested'))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send the request.')
    } finally {
      setSending(false)
    }
  }

  return (
    <MonetizationContext.Provider value={value}>
      {children}

      <Modal
        open={upgradeOpen}
        onClose={() => setUpgradeOpen(false)}
        title={t('pro.title')}
        subtitle={t('pro.subtitle')}
      >
        <div className="space-y-4">
          <div className="rounded-2xl bg-gradient-to-br from-ink-900 via-brand-800 to-brand-600 p-5 text-white">
            <div className="flex flex-wrap items-center gap-2">
              <Crown className="h-5 w-5 text-amber-300" />
              <span className="text-sm font-extrabold">{t('pro.plan')}</span>
              <Pill tone="gold">{t('pro.price')}</Pill>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-brand-50/80">{t('pro.lead')}</p>
            {isPro && ws?.mess.pro_until ? (
              <p className="mt-2 inline-flex rounded-full bg-white/15 px-2.5 py-1 text-[10px] font-bold text-white">
                {t('pro.activeUntil', { date: shortDate(dhakaDate(new Date(ws.mess.pro_until))) })}
              </p>
            ) : null}
          </div>

          <p className="rounded-xl bg-brand-50 px-3 py-2.5 text-[11px] font-semibold leading-relaxed text-brand-800">
            {t('pro.freeCore')}
          </p>

          <ul className="space-y-2.5 text-sm text-ink-700">
            {[t('pro.feature1'), t('pro.feature2'), t('pro.feature3')].map((benefit) => (
              <li key={benefit} className="flex items-start gap-2">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" />
                {benefit}
              </li>
            ))}
          </ul>

          <p className="rounded-xl border border-ink-100 bg-ink-50/70 px-3 py-2.5 text-[11px] leading-relaxed text-ink-500">
            {t('pro.contactNumberHint')}
          </p>

          {isPro ? (
            <p className="rounded-xl bg-amber-50 px-3 py-2.5 text-xs font-semibold text-amber-800">
              {t('pro.contactLabel')}
            </p>
          ) : requested ? (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2.5">
              <p className="flex items-center gap-1.5 text-xs font-bold text-emerald-800">
                <Check className="h-4 w-4" /> {t('pro.requestedButton')}
              </p>
              <p className="mt-1 text-[11px] leading-relaxed text-emerald-700">{t('pro.requestedHint')}</p>
            </div>
          ) : (
            <Button variant="gold" className="w-full" loading={sending} disabled={sending} onClick={request}>
              <Sparkles className="h-4 w-4" /> {t('pro.contact')}
            </Button>
          )}

          {error ? (
            <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-600">{error}</p>
          ) : null}

          <p className="text-center text-[11px] leading-relaxed text-ink-400">
            {t('pro.contactHint')} {t('pro.earlyNote')}
          </p>
        </div>
      </Modal>
    </MonetizationContext.Provider>
  )
}

export function useMonetization(): MonetizationValue {
  const context = useContext(MonetizationContext)
  if (!context) throw new Error('useMonetization must be used inside MonetizationProvider')
  return context
}
