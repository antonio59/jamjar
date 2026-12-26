import axios from 'axios';
import { getSetting } from './database.js';
import logger from './logger.js';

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
