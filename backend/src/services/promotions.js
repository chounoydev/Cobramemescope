import { pool, query } from '../db.js'

export const PROMOTION_BASE_PRICE_USD = 10
const PROMOTION_PERIOD_DAYS = 21
const USDC_MINT = process.env.SOLANA_USDC_MINT || 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'
const USDT_MINT = process.env.SOLANA_USDT_MINT || 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB'
const solPriceCacheTtlMs = 60_000

let promotionsTableSetup
let solPriceCache

export function promotionPriceUsd(days) {
  const safeDays = Math.max(PROMOTION_PERIOD_DAYS, Math.min(365, Math.floor(Number(days) || PROMOTION_PERIOD_DAYS)))
  return Math.round((PROMOTION_BASE_PRICE_USD * safeDays / PROMOTION_PERIOD_DAYS) * 100) / 100
}

export function promotionPriceSol(days, solPriceUsd) {
  if (!Number.isFinite(solPriceUsd) || solPriceUsd <= 0) {
    throw new Error('A valid SOL/USD rate is required to calculate promotion pricing.')
  }
  return Math.ceil((promotionPriceUsd(days) / solPriceUsd) * 1_000_000) / 1_000_000
}

export function promotionPriceAmount(days, currency, solPriceUsd) {
  if (currency === 'SOL') return promotionPriceSol(days, solPriceUsd)
  if (currency === 'USDT' || currency === 'USDC') return promotionPriceUsd(days)
  throw new Error('Unsupported promotion payment currency.')
}

export async function getSolPriceUsd() {
  if (solPriceCache && Date.now() - solPriceCache.fetchedAt < solPriceCacheTtlMs) {
    return solPriceCache.price
  }

  const url = new URL('https://api.coingecko.com/api/v3/simple/price')
  url.search = new URLSearchParams({ ids: 'solana', vs_currencies: 'usd' }).toString()
  const headers = { accept: 'application/json' }
  if (process.env.COINGECKO_DEMO_API_KEY) {
    headers['x-cg-demo-api-key'] = process.env.COINGECKO_DEMO_API_KEY
  }

  const response = await fetch(url, { headers, signal: AbortSignal.timeout(10_000) })
  if (!response.ok) throw new Error(`SOL/USD pricing is temporarily unavailable (market provider returned ${response.status}).`)
  const payload = await response.json()
  const price = Number(payload?.solana?.usd)
  if (!Number.isFinite(price) || price <= 0) throw new Error('Market provider returned an invalid SOL/USD price.')

  solPriceCache = { price, fetchedAt: Date.now() }
  return price
}

export async function ensurePromotionTables() {
  if (!promotionsTableSetup) {
    promotionsTableSetup = (async () => {
      await query(`
        CREATE TABLE IF NOT EXISTS token_promotions (
          id BIGSERIAL PRIMARY KEY,
          identity_key TEXT NOT NULL,
          name TEXT NOT NULL,
          symbol TEXT NOT NULL,
          chain TEXT NOT NULL DEFAULT 'solana',
          mint_address TEXT NOT NULL,
          image_url TEXT NOT NULL DEFAULT '',
          website_url TEXT NOT NULL DEFAULT '',
          social_url TEXT NOT NULL DEFAULT '',
          description TEXT NOT NULL DEFAULT '',
          days INTEGER NOT NULL CHECK (days BETWEEN 21 AND 365),
          price_sol NUMERIC(12,6) NOT NULL,
          currency TEXT NOT NULL CHECK (currency IN ('SOL', 'USDC', 'USDT')),
          payment_signature TEXT,
          status TEXT NOT NULL DEFAULT 'pending_payment'
            CHECK (status IN ('pending_payment', 'paid', 'listed', 'expired', 'rejected')),
          listed_at TIMESTAMPTZ,
          expires_at TIMESTAMPTZ,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          UNIQUE (payment_signature)
        )
      `)
      await query(`CREATE INDEX IF NOT EXISTS token_promotions_active_idx
                   ON token_promotions(status, expires_at DESC)`)
    })().catch((error) => { promotionsTableSetup = undefined; throw error })
  }
  await promotionsTableSetup
}

export function isValidPromotionAddress(address) {
  return typeof address === 'string' && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(address.trim())
}

export async function rpc(method, params = []) {
  const response = await fetch(process.env.SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  })
  if (!response.ok) throw new Error('Solana RPC is unavailable.')
  const payload = await response.json()
  if (payload.error) throw new Error(payload.error.message || 'Solana RPC rejected the request.')
  return payload.result
}

export async function verifyPromotionPayment({ signature, currency, expectedAmount }) {
  const transaction = await rpc('getTransaction', [signature, { encoding: 'jsonParsed', commitment: 'confirmed', maxSupportedTransactionVersion: 0 }])
  if (!transaction) return false
  if (transaction.meta?.err) return false
  const recipient = (process.env.PROMOTION_SOLANA_RECEIVER || process.env.DONATION_SOLANA_ADDRESS || 'J4SBuzguguPJh6uU6SiVPX4qfsUDoDbRcEPXa6R8Jbob').trim()
  if (!recipient) return false

  if (currency === 'SOL') {
    const accountKeys = transaction.transaction.message.accountKeys.map((entry) => typeof entry === 'string' ? entry : entry.pubkey)
    const recipientIndex = accountKeys.indexOf(recipient)
    if (recipientIndex < 0) return false
    const delta = Number(transaction.meta.postBalances[recipientIndex] || 0) - Number(transaction.meta.preBalances[recipientIndex] || 0)
    const requiredLamports = Math.round(expectedAmount * 1_000_000_000)
    return delta >= requiredLamports
  }

  const mint = currency === 'USDC' ? USDC_MINT : USDT_MINT
  const recipientBalances = transaction.meta?.postTokenBalances?.filter((balance) => balance.mint === mint && balance.owner === recipient)
  for (const postBalance of recipientBalances) {
    const preBalance = transaction.meta.preTokenBalances?.find((balance) => balance.accountIndex === postBalance.accountIndex && balance.mint === mint)
    const before = Number(preBalance?.uiTokenAmount?.uiAmount || 0)
    const after = Number(postBalance.uiTokenAmount?.uiAmount || 0)
    if (after - before >= expectedAmount) return true
  }
  return false
}

export async function getActivePromotions() {
  await ensurePromotionTables()
  await query(`UPDATE token_promotions SET status = 'expired', updated_at = NOW()
               WHERE status = 'listed' AND expires_at <= NOW()`)
  const result = await query(`
    SELECT name, symbol, mint_address AS address, image_url AS image, chain, description,
           listed_at, expires_at
    FROM token_promotions
    WHERE status = 'listed' AND expires_at > NOW()
    ORDER BY listed_at DESC
  `)
  return result.rows
}

export async function getPaidPromotionsAwaitingApproval() {
  await ensurePromotionTables()
  const result = await query(`
    SELECT id::TEXT AS id, name, symbol, mint_address AS address, image_url AS image,
           website_url AS website, social_url AS social, description, days, currency,
           price_sol AS price_amount, payment_signature AS payment_signature,
           created_at, updated_at
    FROM token_promotions
    WHERE status = 'paid' AND payment_signature IS NOT NULL
    ORDER BY updated_at ASC, id ASC
  `)
  return result.rows.map((row) => ({ ...row, price_amount: Number(row.price_amount) }))
}

export async function approvePaidPromotion(id) {
  await ensurePromotionTables()
  const result = await query(`
    UPDATE token_promotions
    SET status = 'listed',
        listed_at = NOW(),
        expires_at = NOW() + (days * INTERVAL '1 day'),
        updated_at = NOW()
    WHERE id = $1 AND status = 'paid' AND payment_signature IS NOT NULL
    RETURNING id::TEXT AS id, name, symbol, mint_address AS address, expires_at
  `, [id])
  return result.rows[0] || null
}
