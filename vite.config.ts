import { defineConfig, loadEnv, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'

/** Where the production app lives. Override with VITE_PUBLIC_ORIGIN in the host's env. */
const DEFAULT_PUBLIC_ORIGIN = 'https://messguild.pages.dev'

/**
 * index.html needs an absolute address in its share-preview (og:/twitter:)
 * tags. `__PUBLIC_ORIGIN__` there becomes VITE_PUBLIC_ORIGIN, or the default.
 * The client's own env is left alone, so dev share links keep the address you
 * opened (see src/lib/site.ts).
 */
function publicOriginInHtml(origin: string): Plugin {
  return {
    name: 'messguild-public-origin',
    transformIndexHtml: (html) => html.replaceAll('__PUBLIC_ORIGIN__', origin),
  }
}

export default defineConfig(({ mode }) => {
  const configured = (loadEnv(mode, '.', 'VITE_').VITE_PUBLIC_ORIGIN ?? '').trim().replace(/\/+$/, '')
  return {
    plugins: [react(), publicOriginInHtml(configured || DEFAULT_PUBLIC_ORIGIN)],
    server: { host: '127.0.0.1', port: 5273 },
    build: {
      rollupOptions: {
        output: {
          // React and Supabase change far less often than app code, so giving them
          // their own chunks keeps them cached across deploys and keeps the entry
          // chunk small enough to parse quickly on a budget phone.
          manualChunks: {
            react: ['react', 'react-dom', 'react-router-dom'],
            supabase: ['@supabase/supabase-js'],
          },
        },
      },
    },
  }
})
