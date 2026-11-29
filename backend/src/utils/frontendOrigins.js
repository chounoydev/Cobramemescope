const configuredFrontendOrigins = (process.env.FRONTEND_ORIGIN || 'http://localhost:5173,http://127.0.0.1:5173')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean)

const nativeAppOrigins = new Set(['https://localhost', 'capacitor://localhost'])

const vercelFrontendOrigins = [
  process.env.VERCEL_URL,
  process.env.VERCEL_BRANCH_URL,
  process.env.VERCEL_PROJECT_PRODUCTION_URL,
]
  .filter(Boolean)
  .map((hostname) => {
    try {
      return new URL(`https://${hostname}`).origin
    } catch {
      return null
    }
  })
  .filter(Boolean)

export function isAllowedFrontendOrigin(origin) {
  if (nativeAppOrigins.has(origin) || configuredFrontendOrigins.includes(origin) || vercelFrontendOrigins.includes(origin)) return true
  if (process.env.RENDER_EXTERNAL_URL && origin === process.env.RENDER_EXTERNAL_URL) return true
  if (process.env.NODE_ENV === 'production') return false

  try {
    const { hostname, protocol } = new URL(origin)
    return ['http:', 'https:'].includes(protocol) && ['localhost', '127.0.0.1', '[::1]'].includes(hostname)
  } catch {
    return false
  }
}
