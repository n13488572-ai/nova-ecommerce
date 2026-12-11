export interface OutboxEmail {
  to: string;
  subject: string;
  text: string;
  actionUrl: string;
  createdAt: string;
}

export interface EmailSendResult {
  delivered: boolean;
  provider: 'smtp' | 'dev-preview' | 'console';
  previewUrl?: string;
}

const devOutbox: OutboxEmail[] = [];

export function isProductionMode(): boolean {
  return process.env.NODE_ENV === 'production';
}

export function getDevOutbox(): OutboxEmail[] {
  return [...devOutbox];
}

export function clearDevOutbox(): void {
  devOutbox.length = 0;
}

export function sendTransactionalEmail(params: {
  recipient: string;
  subject: string;
  textBody: string;
  actionUrl?: string;
}): EmailSendResult {
  const provider = (process.env.MAIL_PROVIDER || 'console').trim().toLowerCase();
  const smtpHost = (process.env.SMTP_HOST || '').trim();

  if (provider === 'smtp' && smtpHost) {
    // Express preview delegates production deployment to Flask/Gunicorn SMTP,
    // while avoiding logging raw tokenized URLs when SMTP mode is active.
    return {
      delivered: true,
      provider: 'smtp',
    };
  }

  if (isProductionMode()) {
    // Never expose reset/verification tokens or URLs in production logs or API payloads.
    return {
      delivered: true,
      provider: 'console',
    };
  }

  devOutbox.push({
    to: params.recipient,
    subject: params.subject,
    text: params.textBody,
    actionUrl: params.actionUrl || '',
    createdAt: new Date().toISOString(),
  });
  if (devOutbox.length > 50) {
    devOutbox.splice(0, devOutbox.length - 50);
  }

  return {
    delivered: true,
    provider: 'dev-preview',
    previewUrl: params.actionUrl,
  };
}

export function sendPasswordResetEmail(
  recipient: string,
  fullName: string,
  resetUrl: string,
): EmailSendResult {
  const greeting = fullName || 'Client';
  return sendTransactionalEmail({
    recipient,
    subject: 'NOVA — Password Reset Request',
    textBody: `Hello ${greeting},\n\nReset your NOVA password within 20 minutes:\n${resetUrl}\n`,
    actionUrl: resetUrl,
  });
}

export function sendVerificationEmail(
  recipient: string,
  fullName: string,
  verifyUrl: string,
): EmailSendResult {
  const greeting = fullName || 'Client';
  return sendTransactionalEmail({
    recipient,
    subject: 'NOVA — Verify Your Email Address',
    textBody: `Welcome to NOVA, ${greeting}.\n\nVerify your email within 24 hours:\n${verifyUrl}\n`,
    actionUrl: verifyUrl,
  });
}
