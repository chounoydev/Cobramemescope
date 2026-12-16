import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { isPasswordResetEmailConfigured } from '../src/services/passwordResetEmail.js'

const smtpKeys = ['SMTP_HOST', 'SMTP_PORT', 'SMTP_SECURE', 'SMTP_USER', 'SMTP_PASSWORD', 'SMTP_FROM']
const originalEnv = Object.fromEntries(smtpKeys.map((key) => [key, process.env[key]]))

afterEach(() => {
  for (const key of smtpKeys) {
    if (originalEnv[key] === undefined) delete process.env[key]
    else process.env[key] = originalEnv[key]
  }
})

test('password reset email requires a valid SMTP host and sender', () => {
  for (const key of smtpKeys) delete process.env[key]
  assert.equal(isPasswordResetEmailConfigured(), false)

  process.env.SMTP_HOST = 'smtp.example.com'
  process.env.SMTP_FROM = 'SHIBA RUG CHECKER <no-reply@example.com>'
  assert.equal(isPasswordResetEmailConfigured(), true)

  process.env.SMTP_PORT = '70000'
  assert.equal(isPasswordResetEmailConfigured(), false)
})

test('password reset email rejects incomplete SMTP authentication', () => {
  for (const key of smtpKeys) delete process.env[key]
  process.env.SMTP_HOST = 'smtp.example.com'
  process.env.SMTP_FROM = 'no-reply@example.com'
  process.env.SMTP_USER = 'mailer'
  assert.equal(isPasswordResetEmailConfigured(), false)
})
