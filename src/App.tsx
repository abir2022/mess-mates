import { lazy, Suspense, useState } from 'react'
import { Link, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { Gamepad2, LogOut, ShieldCheck } from 'lucide-react'
import { AppProvider, useApp } from './context/AppContext'
import { MonetizationProvider } from './components/Monetization'
import { AppLayout } from './components/Layout'
import { ErrorBoundary } from './components/ErrorBoundary'
import { AuthScreen, OnboardingScreen, SplashScreen } from './pages/Auth'
import { Button } from './components/ui'
import { exitDemoMode } from './lib/backend'
import { useI18n } from './lib/i18n'

// After a deploy, an open tab may ask for a chunk hash that no longer exists.
// Reload once to pick up the new build instead of showing the error screen.
const CHUNK_RELOAD_KEY = 'mm_chunk_reload'

function importWithReload<T>(load: () => Promise<T>): Promise<T> {
  return load().then((module) => {
    try {
      window.sessionStorage.removeItem(CHUNK_RELOAD_KEY)
    } catch {
      // Storage blocked: nothing to reset.
    }
    return module
  }, (error: unknown) => {
    const key = CHUNK_RELOAD_KEY
    let reloaded: boolean
    try {
      reloaded = window.sessionStorage.getItem(key) === '1'
      window.sessionStorage.setItem(key, '1')
    } catch {
      // Without storage a reload could loop, so show the error screen instead.
      reloaded = true
    }
    if (!reloaded) window.location.reload()
    throw error
  })
}

const Dashboard = lazy(() => importWithReload(() => import('./pages/Dashboard')).then((module) => ({ default: module.Dashboard })))
const MealsBazar = lazy(() => importWithReload(() => import('./pages/MealsBazar')).then((module) => ({ default: module.MealsBazar })))
const Arena = lazy(() => importWithReload(() => import('./pages/Arena')).then((module) => ({ default: module.Arena })))
const Hub = lazy(() => importWithReload(() => import('./pages/Hub')).then((module) => ({ default: module.Hub })))
const Settlement = lazy(() => importWithReload(() => import('./pages/Settlement')).then((module) => ({ default: module.Settlement })))
const Admin = lazy(() => importWithReload(() => import('./pages/Admin')).then((module) => ({ default: module.Admin })))
// Signed-in users never need the landing or legal pages, so they stay out of the entry bundle.
const LandingPage = lazy(() => importWithReload(() => import('./pages/Landing')).then((module) => ({ default: module.LandingPage })))
const LegalPage = lazy(() => importWithReload(() => import('./pages/Legal')).then((module) => ({ default: module.LegalPage })))
const DeleteAccountPage = lazy(() =>
  importWithReload(() => import('./pages/Legal')).then((module) => ({ default: module.DeleteAccountPage })),
)

function PageFallback() {
  return (
    <div className="flex items-center justify-center py-16">
      <span className="h-6 w-6 animate-spin rounded-full border-2 border-brand-200 border-t-brand-600" />
    </div>
  )
}

function Shell() {
  const { ready, user, ws, backend, refresh, signOut } = useApp()
  const location = useLocation()
  const { t } = useI18n()
  // Until migration 013 is applied, acceptance is remembered on this device so
  // a deploy cannot lock every existing account out of its own books.
  const [localConsent, setLocalConsent] = useState(() => {
    try {
      return window.localStorage.getItem('mm_terms_v1') === '1'
    } catch {
      return false
    }
  })

  // Legal and account-deletion pages stay readable before signing in. They are
  // reached two ways: a hash link inside the SPA (`#/privacy`), and a direct
  // request to `/privacy` that Vercel rewrites to index.html. HashRouter only
  // knows the hash, so the native path has to be checked as well.
  const nativePath =
    typeof window === 'undefined' ? '' : window.location.pathname.replace(/\/+$/, '')
  const publicPath = ['/privacy', '/terms', '/delete-account', '/signin'].includes(nativePath)
    ? nativePath
    : location.pathname

  if (publicPath === '/privacy' || publicPath === '/terms') {
    return (
      <Suspense fallback={<PageFallback />}>
        <LegalPage kind={publicPath === '/privacy' ? 'privacy' : 'terms'} />
      </Suspense>
    )
  }
  if (publicPath === '/delete-account') {
    return (
      <Suspense fallback={<PageFallback />}>
        <DeleteAccountPage />
      </Suspense>
    )
  }

  if (!ready) return <SplashScreen />
  if (!user) {
    // The marketing page is the public home; the sign-in card lives at /signin
    // so a shared link never drops a stranger on a login form.
    return publicPath === '/signin' ? (
      <AuthScreen />
    ) : (
      <Suspense fallback={<PageFallback />}>
        <LandingPage />
      </Suspense>
    )
  }

  if (user.deleted_at) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-ink-50 px-4">
        <div className="card w-full max-w-md p-6 text-center">
          <ShieldCheck className="mx-auto h-8 w-8 text-ink-300" />
          <h1 className="mt-3 text-lg font-extrabold text-ink-900">{t('auth.deletedTitle')}</h1>
          <p className="mt-1 text-sm leading-relaxed text-ink-500">{t('auth.deletedBody')}</p>
          <Button className="mt-4 w-full" onClick={() => void signOut()}>
            <LogOut className="h-4 w-4" /> {t('common.signOut')}
          </Button>
        </div>
      </div>
    )
  }

  // Play requires terms acceptance before a member can post. Existing accounts
  // see this once, after migration 013 adds the column.
  if (backend.mode === 'supabase' && !user.terms_accepted_at && !localConsent) {
    return (
      <ConsentScreen
        onAccept={async () => {
          try {
            await backend.acceptTerms()
            await refresh()
          } catch (err) {
            const message = err instanceof Error ? err.message : ''
            if (!/function|schema cache|does not exist|could not find/i.test(message)) throw err
            try {
              window.localStorage.setItem('mm_terms_v1', '1')
            } catch {
              // Private mode: the gate returns next reload, which is acceptable.
            }
            setLocalConsent(true)
          }
        }}
      />
    )
  }

  if (!ws) return <OnboardingScreen />

  return (
    <AppLayout>
      {backend.mode === 'demo' ? (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] font-bold text-amber-900">
          <span className="flex items-center gap-1.5">
            <Gamepad2 className="h-3.5 w-3.5" /> {t('auth.demoBanner')}
          </span>
          <button
            type="button"
            onClick={exitDemoMode}
            className="min-h-11 rounded-lg px-2 text-[11px] font-bold underline underline-offset-2 hover:bg-amber-100"
          >
            {t('auth.exitDemo')}
          </button>
        </div>
      ) : null}
      {/* One broken screen no longer takes the whole shell down: the sidebar,
          bottom bar and toasts stay alive, and navigating away resets it. */}
      <ErrorBoundary compact resetKey={location.pathname}>
        <Suspense fallback={<PageFallback />}>
          <Routes>
            <Route path="/" element={<Dashboard />} />
            <Route path="/meals" element={<MealsBazar />} />
            <Route path="/arena" element={<Arena />} />
            <Route path="/hub" element={<Hub />} />
            <Route path="/settlement" element={<Settlement />} />
            <Route path="/admin" element={<Admin />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
      </ErrorBoundary>
    </AppLayout>
  )
}

function ConsentScreen({ onAccept }: { onAccept: () => Promise<void> }) {
  const { t } = useI18n()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  return (
    <div className="flex min-h-dvh items-center justify-center bg-ink-50 px-4 py-8">
      <div className="card w-full max-w-lg p-5 sm:p-6">
        <p className="hud-kicker">MessGuild</p>
        <h1 className="mt-1 text-xl font-extrabold tracking-tight text-ink-900">{t('consent.title')}</h1>
        <p className="mt-2 text-sm leading-relaxed text-ink-600">{t('consent.body')}</p>
        <p className="mt-3 rounded-xl bg-ink-50 px-3 py-2 text-[11px] leading-relaxed text-ink-500">
          <Link className="font-bold text-brand-700 underline-offset-2 hover:underline" to="/terms">
            {t('legal.termsTitle')}
          </Link>
          {' · '}
          <Link className="font-bold text-brand-700 underline-offset-2 hover:underline" to="/privacy">
            {t('legal.privacyTitle')}
          </Link>
        </p>
        {error ? (
          <p className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-600">{error}</p>
        ) : null}
        <Button
          className="mt-4 w-full"
          loading={busy}
          onClick={async () => {
            setBusy(true)
            setError(null)
            try {
              await onAccept()
            } catch {
              setError(t('consent.error'))
            } finally {
              setBusy(false)
            }
          }}
        >
          <ShieldCheck className="h-4 w-4" /> {t('consent.accept')}
        </Button>
      </div>
    </div>
  )
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppProvider>
        <MonetizationProvider>
          <Shell />
        </MonetizationProvider>
      </AppProvider>
    </ErrorBoundary>
  )
}
