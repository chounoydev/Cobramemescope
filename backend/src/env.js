import dotenv from 'dotenv'
import { fileURLToPath } from 'node:url'

dotenv.config({ path: fileURLToPath(new URL('../../.env.local', import.meta.url)) })
dotenv.config({ path: fileURLToPath(new URL('../.env', import.meta.url)) })

if (process.env.DATABASE_DISABLED === 'true') {
  delete process.env.DATABASE_URL
  delete process.env.DATABASE_URL_UNPOOLED
}
