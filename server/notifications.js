import axios from 'axios';
import { getSetting } from './database.js';
import logger from './logger.js';

const RESEND_EMAILS_URL = 'https://api.resend.com/emails';

export function isValidWebhookUrl(raw) {
  if (!raw || typeof raw !== 'string') return false;
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function getWebhookUrl() {
  const fromDb = getSetting('webhook_url');
  if (fromDb) return fromDb;
  return process.env.WEBHOOK_URL || '';
}

function envValue(name) {
  const raw = process.env[name];
  return typeof raw === 'string' ? raw.trim() : '';
}

export function getResendConfig() {
  return {
    apiKey: envValue('RESEND_API_KEY'),
    notifyEmail: envValue('NOTIFY_EMAIL'),
    from: envValue('RESEND_FROM'),
  };
}

export function isResendConfigured() {
  const { apiKey, notifyEmail, from } = getResendConfig();
  return Boolean(apiKey && notifyEmail && from);
}

/**
 * Safe Resend status for the parent Settings UI. Never includes the API key.
 */
export function getResendStatus() {
  const { apiKey, notifyEmail, from } = getResendConfig();
  return {
    resendConfigured: Boolean(apiKey && notifyEmail && from),
    resendApiKeyConfigured: Boolean(apiKey),
    notifyEmail,
    resendFrom: from,
  };
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function notificationErrorMessage(err) {
  const data = err?.response?.data;
  if (typeof data === 'string' && data.trim()) return data.trim();
  if (data && typeof data === 'object') {
    if (typeof data.message === 'string' && data.message.trim()) return data.message.trim();
    if (typeof data.error === 'string' && data.error.trim()) return data.error.trim();
  }
  return err?.message || 'notification failed';
}

function emailRecipients(notifyEmail) {
  return notifyEmail
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
}

function buildEmailBodies({ title, message }) {
  const safeTitle = escapeHtml(title || 'JamJar notification');
  const safeMessage = escapeHtml(message || '').replace(/\n/g, '<br>');
  return {
    text: `${title || 'JamJar notification'}\n\n${message || ''}`.trim(),
    html: `<div style="font-family:Georgia,serif;line-height:1.5;color:#1f1a17;max-width:36rem">
  <p style="margin:0 0 0.75rem;font-size:1.05rem"><strong>${safeTitle}</strong></p>
  <p style="margin:0">${safeMessage}</p>
</div>`,
  };
}

/**
 * Send a lightweight notification to an optional family webhook (ntfy.sh,
 * Discord, Slack, or generic JSON webhook). Never throws into request paths.
 */
export async function sendWebhookNotification({ title, message, event, data = {} }, overrideUrl = null) {
  const url = (overrideUrl ?? getWebhookUrl()).trim();
  if (!isValidWebhookUrl(url)) return { sent: false, reason: 'not_configured' };

  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase();

    if (host === 'ntfy.sh' || host.startsWith('ntfy.')) {
      await axios.post(url, message, {
        headers: {
          Title: title,
          Tags: event === 'request.created' ? 'musical_note' : 'bell',
          'Content-Type': 'text/plain',
        },
        timeout: 5000,
      });
    } else if (host.includes('discord.com') || host.includes('discordapp.com')) {
      await axios.post(
        url,
        { content: `**${title}**\n${message}` },
        { timeout: 5000 },
      );
    } else if (host.includes('hooks.slack.com')) {
      await axios.post(
        url,
        { text: `*${title}*\n${message}` },
        { timeout: 5000 },
      );
    } else {
      await axios.post(
        url,
        { event, title, message, ...data },
        { timeout: 5000 },
      );
    }
    return { sent: true };
  } catch (err) {
    logger.warn('webhook notification failed', { event, error: err.message });
    return { sent: false, error: err.message };
  }
}

/**
 * Send an optional Resend email. Never throws into request paths.
 */
export async function sendEmailNotification({ title, message, event }) {
  const { apiKey, notifyEmail, from } = getResendConfig();
  if (!apiKey || !notifyEmail || !from) {
    return { sent: false, reason: 'not_configured' };
  }

  const recipients = emailRecipients(notifyEmail);
  if (recipients.length === 0) {
    return { sent: false, reason: 'not_configured' };
  }

  try {
    const { text, html } = buildEmailBodies({ title, message });
    await axios.post(
      RESEND_EMAILS_URL,
      {
        from,
        to: recipients,
        subject: title || 'JamJar notification',
        text,
        html,
      },
      {
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        timeout: 5000,
      },
    );
    return { sent: true };
  } catch (err) {
    const error = notificationErrorMessage(err);
    logger.warn('email notification failed', { event, error });
    return { sent: false, error };
  }
}

/**
 * Fan out a notification to every configured channel (webhook and/or Resend).
 * Never throws into request paths.
 */
export async function sendNotification(payload, overrideUrl = null) {
  const [webhook, email] = await Promise.all([
    sendWebhookNotification(payload, overrideUrl),
    sendEmailNotification(payload),
  ]);
  return {
    sent: Boolean(webhook.sent || email.sent),
    webhook,
    email,
  };
}
