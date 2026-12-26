import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('axios', () => ({
  default: { get: vi.fn(), post: vi.fn() },
}));

vi.mock('../server/database.js', () => ({
  getSetting: vi.fn(() => ''),
}));

async function load() {
  const axios = (await import('axios')).default;
  const database = await import('../server/database.js');
  const logger = (await import('../server/logger.js')).default;
  const notifications = await import('../server/notifications.js');
  return { axios, database, logger, notifications };
}

const ORIGINAL_ENV = {
  WEBHOOK_URL: process.env.WEBHOOK_URL,
  RESEND_API_KEY: process.env.RESEND_API_KEY,
  NOTIFY_EMAIL: process.env.NOTIFY_EMAIL,
  RESEND_FROM: process.env.RESEND_FROM,
};

function restoreEnv() {
  for (const [key, value] of Object.entries(ORIGINAL_ENV)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
}

beforeEach(async () => {
  vi.clearAllMocks();
  delete process.env.WEBHOOK_URL;
  delete process.env.RESEND_API_KEY;
  delete process.env.NOTIFY_EMAIL;
  delete process.env.RESEND_FROM;
  const { database } = await load();
  database.getSetting.mockReturnValue('');
});

afterEach(() => {
  restoreEnv();
});

const PAYLOAD = {
  event: 'request.created',
  title: 'New JamJar request from Cristina',
  message: 'Cristina asked for "Yellow Submarine" (music) on Cristina\'s Yoto.',
  data: { requestId: 'req-1' },
};

describe('Resend email notifications', () => {
  it('does nothing when Resend is not configured', async () => {
    const { axios, notifications } = await load();
    const result = await notifications.sendEmailNotification(PAYLOAD);
    expect(result).toEqual({ sent: false, reason: 'not_configured' });
    expect(axios.post).not.toHaveBeenCalled();
    expect(notifications.isResendConfigured()).toBe(false);
  });

  it('sends a readable email through the Resend API when configured', async () => {
    process.env.RESEND_API_KEY = 're_test_key';
    process.env.NOTIFY_EMAIL = 'antonio@example.com';
    process.env.RESEND_FROM = 'JamJar <alerts@example.com>';

    const { axios, notifications } = await load();
    axios.post.mockResolvedValueOnce({ data: { id: 'email_123' } });

    const result = await notifications.sendEmailNotification(PAYLOAD);
    expect(result).toEqual({ sent: true });
    expect(axios.post).toHaveBeenCalledTimes(1);

    const [url, body, opts] = axios.post.mock.calls[0];
    expect(url).toBe('https://api.resend.com/emails');
    expect(body.from).toBe('JamJar <alerts@example.com>');
    expect(body.to).toEqual(['antonio@example.com']);
    expect(body.subject).toBe(PAYLOAD.title);
    expect(body.text).toContain(PAYLOAD.message);
    expect(body.html).toContain('Yellow Submarine');
    expect(opts.timeout).toBe(5000);
    expect(opts.headers.Authorization).toBe('Bearer re_test_key');
  });

  it('logs a warning and does not throw when the Resend API fails', async () => {
    process.env.RESEND_API_KEY = 're_test_key';
    process.env.NOTIFY_EMAIL = 'antonio@example.com';
    process.env.RESEND_FROM = 'JamJar <alerts@example.com>';

    const { axios, logger, notifications } = await load();
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {});
    axios.post.mockRejectedValueOnce(new Error('upstream down'));

    await expect(notifications.sendEmailNotification(PAYLOAD)).resolves.toEqual({
      sent: false,
      error: 'upstream down',
    });
    expect(warn).toHaveBeenCalledWith(
      'email notification failed',
      expect.objectContaining({ event: 'request.created', error: 'upstream down' }),
    );
    warn.mockRestore();
  });

  it('surfaces the Resend API error message when the response includes one', async () => {
    process.env.RESEND_API_KEY = 're_test_key';
    process.env.NOTIFY_EMAIL = 'antonio@example.com';
    process.env.RESEND_FROM = 'JamJar <alerts@example.com>';

    const { axios, logger, notifications } = await load();
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {});
    const apiError = new Error('Request failed with status code 401');
    apiError.response = { data: { statusCode: 401, message: 'API key is invalid' } };
    axios.post.mockRejectedValueOnce(apiError);

    await expect(notifications.sendEmailNotification(PAYLOAD)).resolves.toEqual({
      sent: false,
      error: 'API key is invalid',
    });
    expect(warn).toHaveBeenCalledWith(
      'email notification failed',
      expect.objectContaining({ event: 'request.created', error: 'API key is invalid' }),
    );
    warn.mockRestore();
  });

  it('never exposes the API key in status helpers', async () => {
    process.env.RESEND_API_KEY = 're_secret_should_not_leak';
    process.env.NOTIFY_EMAIL = 'antonio@example.com';
    process.env.RESEND_FROM = 'JamJar <alerts@example.com>';

    const { notifications } = await load();
    const status = notifications.getResendStatus();
    expect(status).toEqual({
      resendConfigured: true,
      resendApiKeyConfigured: true,
      notifyEmail: 'antonio@example.com',
      resendFrom: 'JamJar <alerts@example.com>',
    });
    expect(JSON.stringify(status)).not.toContain('re_secret_should_not_leak');
  });
});

describe('sendNotification channel combinations', () => {
  it('sends neither channel when nothing is configured', async () => {
    const { axios, notifications } = await load();
    const result = await notifications.sendNotification(PAYLOAD);
    expect(result.sent).toBe(false);
    expect(result.webhook).toEqual({ sent: false, reason: 'not_configured' });
    expect(result.email).toEqual({ sent: false, reason: 'not_configured' });
    expect(axios.post).not.toHaveBeenCalled();
  });

  it('sends webhook-only when Resend is unset', async () => {
    process.env.WEBHOOK_URL = 'https://ntfy.sh/jamjar-family';
    const { axios, notifications } = await load();
    axios.post.mockResolvedValueOnce({ data: 'ok' });

    const result = await notifications.sendNotification(PAYLOAD);
    expect(result.webhook.sent).toBe(true);
    expect(result.email).toEqual({ sent: false, reason: 'not_configured' });
    expect(axios.post).toHaveBeenCalledTimes(1);
    expect(axios.post.mock.calls[0][0]).toBe('https://ntfy.sh/jamjar-family');
  });

  it('sends Resend-only when no webhook is set', async () => {
    process.env.RESEND_API_KEY = 're_test_key';
    process.env.NOTIFY_EMAIL = 'antonio@example.com';
    process.env.RESEND_FROM = 'JamJar <alerts@example.com>';

    const { axios, notifications } = await load();
    axios.post.mockResolvedValueOnce({ data: { id: 'email_123' } });

    const result = await notifications.sendNotification(PAYLOAD);
    expect(result.email.sent).toBe(true);
    expect(result.webhook).toEqual({ sent: false, reason: 'not_configured' });
    expect(axios.post).toHaveBeenCalledTimes(1);
    expect(axios.post.mock.calls[0][0]).toBe('https://api.resend.com/emails');
  });

  it('sends both webhook and Resend when both are configured', async () => {
    process.env.WEBHOOK_URL = 'https://ntfy.sh/jamjar-family';
    process.env.RESEND_API_KEY = 're_test_key';
    process.env.NOTIFY_EMAIL = 'antonio@example.com';
    process.env.RESEND_FROM = 'JamJar <alerts@example.com>';

    const { axios, notifications } = await load();
    axios.post.mockResolvedValue({ data: 'ok' });

    const result = await notifications.sendNotification(PAYLOAD);
    expect(result.sent).toBe(true);
    expect(result.webhook.sent).toBe(true);
    expect(result.email.sent).toBe(true);
    expect(axios.post).toHaveBeenCalledTimes(2);
    const urls = axios.post.mock.calls.map((call) => call[0]).sort();
    expect(urls).toEqual([
      'https://api.resend.com/emails',
      'https://ntfy.sh/jamjar-family',
    ]);
  });
});
