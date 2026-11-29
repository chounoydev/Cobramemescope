import { query } from '../db.js'

let avatarColumnSetup

export async function ensureUserProfileAvatarColumn() {
  if (!avatarColumnSetup) {
    avatarColumnSetup = query('ALTER TABLE user_profiles ADD COLUMN IF NOT EXISTS avatar_data BYTEA')
      .catch((error) => {
        avatarColumnSetup = undefined
        throw error
      })
  }
  await avatarColumnSetup
}
