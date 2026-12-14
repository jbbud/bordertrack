import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg', 'robots.txt'],
      manifest: {
        name: 'BorderTrack',
        short_name: 'BorderTrack',
        description: 'Privacy-first travel logger - Track border crossings offline',
        theme_color: '#0ea5e9',
        background_color: '#f0f9ff',
        display: 'standalone',
        scope: '/',
        start_url: '/',
        icons: [
          {
            src: 'data:image/svg+xml,%3csvg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 192 192"%3e%3crect fill="%230ea5e9" width="192" height="192"/%3e%3ctext x="50%25" y="50%25" font-size="100" fill="white" text-anchor="middle" dy=".3em" font-weight="bold"%3e%F0%9F%8C%8D%3c/text%3e%3c/svg%3e',
            sizes: '192x192',
            type: 'image/svg+xml',
            purpose: 'any',
          },
          {
            src: 'data:image/svg+xml,%3csvg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 192 192"%3e%3crect fill="%230ea5e9" width="192" height="192"/%3e%3ctext x="50%25" y="50%25" font-size="100" fill="white" text-anchor="middle" dy=".3em" font-weight="bold"%3e%F0%9F%8C%8D%3c/text%3e%3c/svg%3e',
            sizes: '192x192',
            type: 'image/svg+xml',
            purpose: 'maskable',
          },
          {
            src: 'data:image/svg+xml,%3csvg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"%3e%3crect fill="%230ea5e9" width="512" height="512"/%3e%3ctext x="50%25" y="50%25" font-size="250" fill="white" text-anchor="middle" dy=".3em" font-weight="bold"%3e%F0%9F%8C%8D%3c/text%3e%3c/svg%3e',
            sizes: '512x512',
            type: 'image/svg+xml',
            purpose: 'any',
          },
        ],
        categories: ['travel', 'utilities'],
        screenshots: [
          {
            src: 'data:image/svg+xml,%3csvg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 540 720"%3e%3crect fill="%23f0f9ff" width="540" height="720"/%3e%3crect fill="%230ea5e9" width="540" height="80"/%3e%3ctext x="270" y="50" font-size="40" fill="white" text-anchor="middle" font-weight="bold"%3eBorderTrack%3c/text%3e%3c/svg%3e',
            sizes: '540x720',
            type: 'image/svg+xml',
            form_factor: 'narrow',
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,ico}'],
        // The world border outlines (~3.6 MB, ~1 MB gzipped) must be cached for
        // offline use: one-tap cross is most needed at borders with no signal.
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        runtimeCaching: [
          {
            urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'google-fonts-cache',
              expiration: {
                maxEntries: 10,
                maxAgeSeconds: 60 * 60 * 24 * 365, // 1 year
              },
            },
          },
        ],
      },
      devOptions: {
        enabled: true,
        suppressWarnings: true,
        navigateFallback: 'index.html',
        type: 'module',
      },
    }),
  ],
  server: {
    host: '0.0.0.0',
    port: 5173,
    open: true,
  },
})

