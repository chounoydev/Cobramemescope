import './env.js'
import express from 'express'
import cors from 'cors'
import helmet from 'helmet'
import { timingSafeEqual } from 'node:crypto'
import path from 'node:path'
import { existsSync } from 'node:fs'
import { pool } from './db.js'
import authRoutes from './routes/auth.js'
import marketRoutes from './routes/market.js'
import watchlistRoutes from './routes/watchlist.js'
import walletRoutes from './routes/wallet.js'
import scanRoutes from './routes/scan.js'
import adminRoutes from './routes/admin.js'
import analyticsRoutes from './routes/analytics.js'
import contentRoutes from './routes/content.js'
import assistantRoutes from './routes/assistant.js'
import rewardsRoutes from './routes/rewards.js'
import gamesRoutes from './routes/games.js'
import promotionsRoutes from './routes/promotions.js'
import communityRoutes from './routes/community.js'
import { isAllowedFrontendOrigin } from './utils/frontendOrigins.js'
import { fileURLToPath } from 'node:url'
import { processScheduledAccountDeletions } from './services/accountDeletion.js'
import { collectMarketHistorySnapshot } from './services/marketHistoryWorker.js'

process.on('uncaughtException', (error) => {
  console.error('UNCAUGHT_EXCEPTION')
  console.error(error.stack || error.message)
})
process.on('unhandledRejection', (reason) => {
  console.error('UNHANDLED_REJECTION')
  console.error(reason instanceof Error ? reason.stack : String(reason))
})

const app = express()
app.disable('x-powered-by')
app.use(helmet())
app.use(cors({
  origin(origin, callback) {
    callback(null, !origin || isAllowedFrontendOrigin(origin))
  },
}))
app.use(express.json({ limit: '16kb' }))

app.get('/api/health', async (_request, response) => {
  const authentication = process.env.JWT_SECRET && process.env.JWT_SECRET.length >= 32
    ? 'ready'
    : 'unavailable'
  if (!process.env.DATABASE_URL) {
    return response.status(503).json({
      status: 'error',
      database: 'unavailable',
      schema: 'unavailable',
      authentication,
      error: 'DATABASE_URL is not configured in the backend environment.',
    })
  }

  try {
    const result = await pool.query(`
      SELECT to_regclass('public.users') AS users_table,
             to_regclass('public.user_profiles') AS profiles_table,
             to_regclass('public.market_price_snapshots') AS market_snapshots_table,
             to_regclass('public.market_history_tracked_tokens') AS market_history_tokens_table
    `)
    if (!result.rows[0]?.users_table || !result.rows[0]?.profiles_table
      || !result.rows[0]?.market_snapshots_table || !result.rows[0]?.market_history_tokens_table) {
      return response.status(503).json({
        status: 'error',
        database: 'connected',
        schema: 'missing',
        authentication,
        error: 'The database is reachable, but the application schema is not installed. Apply backend/schema.sql.',
      })
    }
    if (authentication !== 'ready') {
      return response.status(503).json({
        status: 'error',
        database: 'connected',
        schema: 'ready',
        authentication,
        error: 'JWT_SECRET must be set to a random string of at least 32 characters.',
      })
    }
    response.json({ status: 'ok', database: 'connected', schema: 'ready', authentication })
  } catch (error) {
    console.error('Database health check failed:', error.message)
    response.status(503).json({
      status: 'error',
      database: 'unavailable',
      schema: 'unknown',
      authentication,
      error: 'The database connection failed. Check DATABASE_URL and database network settings.',
    })
  }
})
app.get('/api/cron/account-deletions', async (request, response, next) => {
  if (
    process.env.VERCEL !== '1'
    || !request.get('user-agent')?.startsWith('vercel-cron/')
    || request.get('x-vercel-cron-schedule') !== '0 0 * * *'
  ) {
    return response.status(404).json({ error: 'Not found.' })
  }

  const cronSecret = process.env.CRON_SECRET
  if (!cronSecret) {
    return response.status(503).json({ error: 'CRON_SECRET is not configured in the backend environment.' })
  }
  if (!process.env.DATABASE_URL) {
    return response.status(503).json({ error: 'DATABASE_URL is not configured in the backend environment.' })
  }

  const authorization = request.get('authorization') || ''
  const token = authorization.match(/^Bearer (.+)$/i)?.[1]
  if (!token) return response.status(401).json({ error: 'A valid cron authorization header is required.' })

  const tokenBuffer = Buffer.from(token)
  const secretBuffer = Buffer.from(cronSecret)
  if (tokenBuffer.length !== secretBuffer.length || !timingSafeEqual(tokenBuffer, secretBuffer)) {
    return response.status(401).json({ error: 'A valid cron authorization header is required.' })
  }

  try {
    const processed = await processScheduledAccountDeletions()
    response.json({ status: 'ok', processed })
  } catch (error) {
    next(error)
  }
})
app.get('/api/cron/market-history', async (request, response, next) => {
  if (
    process.env.VERCEL !== '1'
    || !request.get('user-agent')?.startsWith('vercel-cron/')
    || request.get('x-vercel-cron-schedule') !== '*/5 * * * *'
  ) {
    return response.status(404).json({ error: 'Not found.' })
  }

  const cronSecret = process.env.CRON_SECRET
  if (!cronSecret) {
    return response.status(503).json({ error: 'CRON_SECRET is not configured in the backend environment.' })
  }
  if (!process.env.DATABASE_URL) {
    return response.status(503).json({ error: 'DATABASE_URL is not configured in the backend environment.' })
  }

  const authorization = request.get('authorization') || ''
  const token = authorization.match(/^Bearer (.+)$/i)?.[1]
  if (!token) return response.status(401).json({ error: 'A valid cron authorization header is required.' })

  const tokenBuffer = Buffer.from(token)
  const secretBuffer = Buffer.from(cronSecret)
  if (tokenBuffer.length !== secretBuffer.length || !timingSafeEqual(tokenBuffer, secretBuffer)) {
    return response.status(401).json({ error: 'A valid cron authorization header is required.' })
  }

  try {
    const result = await collectMarketHistorySnapshot()
    response.json({ status: 'ok', ...result })
  } catch (error) {
    next(error)
  }
})
app.use('/api/auth', authRoutes)
app.use('/api/market', marketRoutes)
app.use('/api/watchlist', watchlistRoutes)
app.use('/api/wallet', walletRoutes)
app.use('/api/scan', scanRoutes)
app.use('/api/admin', adminRoutes)
app.use('/api/analytics', analyticsRoutes)
app.use('/api/content', contentRoutes)
app.use('/api/assistant', assistantRoutes)
app.use('/api/rewards', rewardsRoutes)
app.use('/api/games', gamesRoutes)
app.use('/api/promotions', promotionsRoutes)
app.use('/api/community', communityRoutes)
const frontendDistPath = fileURLToPath(new URL('../../frontend/dist/', import.meta.url))
if (process.env.VERCEL !== '1' && process.env.NODE_ENV === 'production' && existsSync(frontendDistPath)) {
  app.use(express.static(frontendDistPath))
  app.get('*', (request, response, next) => {
    if (request.path.startsWith('/api/')) return next()
    response.sendFile(path.join(frontendDistPath, 'index.html'), (error) => {
      if (error) next(error)
    })
  })
}

app.use((error, _request, response, _next) => {
  console.error(error.stack || error.message)
  if (error.type === 'entity.too.large') {
    return response.status(413).json({ error: 'This image is too large. Please upload an image up to 10 MB.' })
  }
  if (!process.env.DATABASE_URL) {
    return response.status(503).json({ error: 'DATABASE_URL is not configured in the backend environment.' })
  }
  if (error.code === '28P01') {
    return response.status(503).json({ error: 'The database rejected the configured credentials. Check DATABASE_URL in the backend environment.' })
  }
  if (error.code === 'ECONNREFUSED') {
    return response.status(503).json({ error: 'The database is not accepting connections. Check DATABASE_URL and the database network settings.' })
  }
  if (error.code === '42P01' || error.code === '42703') {
    return response.status(503).json({ error: 'The application database schema is missing or outdated. Apply backend/schema.sql.' })
  }
  response.status(500).json({ error: 'The request could not be completed.' })
})

export default app

if (process.env.VERCEL !== '1') {
  const port = Number(process.env.PORT) || 3001
  const server = app.listen(port, () => console.log(`Cobra MemeScope API listening on http://localhost:${port}`))
  const accountDeletionWorkerEnabled = process.env.NODE_ENV === 'production'
    || process.env.ENABLE_LOCAL_ACCOUNT_DELETION_WORKER === 'true'
  const accountDeletionInterval = setInterval(() => {
    if (!process.env.DATABASE_URL || !accountDeletionWorkerEnabled) return
    void processScheduledAccountDeletions().catch((error) => {
      console.error('Scheduled account deletion processing failed:', error.message)
    })
  }, 60_000)
  const marketHistoryWorkerEnabled = process.env.NODE_ENV === 'production'
    || process.env.ENABLE_LOCAL_MARKET_HISTORY_WORKER === 'true'
  const marketHistoryInterval = setInterval(() => {
    if (!process.env.DATABASE_URL || !marketHistoryWorkerEnabled) return
    void collectMarketHistorySnapshot().catch((error) => {
      console.error('Scheduled market history collection failed:', error.message)
    })
  }, 5 * 60 * 1000)
  accountDeletionInterval.unref()
  marketHistoryInterval.unref()
  if (process.env.DATABASE_URL && accountDeletionWorkerEnabled) {
    void processScheduledAccountDeletions().catch((error) => {
      console.error('Initial scheduled account deletion processing failed:', error.message)
    })
  }
  if (process.env.DATABASE_URL && marketHistoryWorkerEnabled) {
    void collectMarketHistorySnapshot().catch((error) => {
      console.error('Initial market history collection failed:', error.message)
    })
  }

  async function shutdown() {
    clearInterval(accountDeletionInterval)
    clearInterval(marketHistoryInterval)
    server.close(async () => {
      await pool.end()
      process.exit(0)
    })
  }

  process.on('SIGINT', shutdown)
  process.on('SIGTERM', shutdown)
}
