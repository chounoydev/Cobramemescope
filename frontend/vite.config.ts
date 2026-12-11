import { fileURLToPath, URL } from 'node:url'

import { defineConfig } from 'vite'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Plugin } from 'vite'
import vue from '@vitejs/plugin-vue'
import vueDevTools from 'vite-plugin-vue-devtools'

function addApkDownloadHeaders(
  request: IncomingMessage,
  response: ServerResponse,
  next: (error?: unknown) => void,
) {
  const pathname = request.url?.split('?')[0] || ''
  if (pathname.startsWith('/downloads/') && pathname.toLowerCase().endsWith('.apk')) {
    response.setHeader('Content-Type', 'application/vnd.android.package-archive')
    response.setHeader('Content-Disposition', 'attachment')
    response.setHeader('X-Content-Type-Options', 'nosniff')
  }
  next()
}

function apkDownloadHeadersPlugin(): Plugin {
  return {
    name: 'apk-download-headers',
    configureServer(server) {
      server.middlewares.use(addApkDownloadHeaders)
    },
    configurePreviewServer(server) {
      server.middlewares.use(addApkDownloadHeaders)
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    vue(),
    vueDevTools(),
    apkDownloadHeadersPlugin(),
  ],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    proxy: {
      '/api': {
        target: 'http://localhost:3001',
        changeOrigin: true,
      },
    },
  },
})
