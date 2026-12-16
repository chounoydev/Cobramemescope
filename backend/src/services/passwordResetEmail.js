import nodemailer from 'nodemailer'

function getSmtpSettings() {
  const host = process.env.SMTP_HOST?.trim()
  const from = process.env.SMTP_FROM?.trim()
  const port = Number(process.env.SMTP_PORT || 587)
  const user = process.env.SMTP_USER?.trim()
  const password = process.env.SMTP_PASSWORD
  if (!host || !from || !Number.isInteger(port) || port < 1 || port > 65535) return null
  if (Boolean(user) !== Boolean(password)) return null
  return {
    host,
    port,
    secure: process.env.SMTP_SECURE === 'true',
    from,
    auth: user ? { user, pass: password } : undefined,
  }
}

export function isPasswordResetEmailConfigured() {
  return getSmtpSettings() !== null
}

export async function sendPasswordResetEmail(to, resetUrl) {
  const settings = getSmtpSettings()
  if (!settings) throw new Error('SMTP password reset email delivery is not configured.')
  const { from, ...transportOptions } = settings
  const transport = nodemailer.createTransport(transportOptions)
  try {
    await transport.sendMail({
      from,
      to,
      subject: 'Reset your SHIBA RUG CHECKER password',
      text: `We received a request to reset your SHIBA RUG CHECKER password.\n\nUse this link within 30 minutes:\n${resetUrl}\n\nIf you did not request a reset, you can ignore this email.`,
      html: `<p>We received a request to reset your SHIBA RUG CHECKER password.</p><p><a href="${resetUrl}">Reset your password</a></p><p>This link expires in 30 minutes. If you did not request a reset, you can ignore this email.</p>`,
    })
  } finally {
    transport.close()
  }
}
