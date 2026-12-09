import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import { defineConfig } from 'vite'

export default defineConfig({
  base: process.env.GITHUB_ACTIONS
    ? `/${process.env.GITHUB_REPOSITORY?.split('/')[1] ?? ''}/`
    : '/',
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['wellnote-icon.svg'],
      manifest: {
        name: 'wellnote — 自分のペースで整える',
        short_name: 'wellnote',
        description: '体形・食事・運動・睡眠を記録するウェルネスノート',
        lang: 'ja',
        theme_color: '#f7f7f4',
        background_color: '#f7f7f4',
        display: 'standalone',
        start_url: './',
        icons: [
          {
            src: 'wellnote-icon.svg',
            sizes: 'any',
            type: 'image/svg+xml',
            purpose: 'any maskable',
          },
        ],
      },
    }),
  ],
})
