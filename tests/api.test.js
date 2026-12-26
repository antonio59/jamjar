import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import http from 'http';
import { createHash } from 'crypto';
import axios from 'axios';
import request from 'supertest';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jamjar-test-'));
process.env.DB_PATH = path.join(tmpDir, 'test.db');
process.env.DOWNLOAD_DIR = path.join(tmpDir, 'downloads');
process.env.YOUTUBE_API_KEY = '';

// Never shell out to yt-dlp from the test suite
vi.mock('../server/downloader.js', () => ({
  downloadAndUpload: vi.fn(async () => {}),
}));

// Typesafe calls + external fetches are mocked; per-test responses are queued
// on axios.post (the TypeSafe systemone endpoint).
vi.mock('axios', () => ({
  default: { get: vi.fn(), post: vi.fn() },
}));

let app;
let parentSession;
let childSession;

function readCookie(res, name) {
  const header = (res.headers['set-cookie'] || []).find((c) =>
    c.startsWith(`${name}=`),
  );
  return header ? header.split(';')[0].slice(name.length + 1) : null;
}

// The session id only ever leaves the server in an httpOnly cookie; tests read
// it back out and keep using the X-Session-Id header for brevity.
async function login(username, pin) {
  const res = await request(app).post('/api/auth/login').send({ username, pin });
  expect(res.status).toBe(200);
  return readCookie(res, 'jj_session');
}

let db;

beforeAll(async () => {
  const database = await import('../server/database.js');
  const { createUser } = database;
  db = database.default;
  createUser('parent', '1234', 'parent');
  createUser('kid', '5678', 'child', 'yoto', 'Kid');
  app = (await import('../server/app.js')).default;
  parentSession = await login('parent', '1234');
  childSession = await login('kid', '5678');
});

// better-sqlite3 aborts the worker if its statements are finalized during
// process teardown, so close the handle while the runtime is still up.
afterAll(() => {
  db?.close();
});

describe('auth', () => {
  it('rejects a wrong PIN and unauthenticated calls', async () => {
    const bad = await request(app)
      .post('/api/auth/login')
      .send({ username: 'parent', pin: '0000' });
    expect(bad.status).toBe(401);

    const anon = await request(app).get('/api/requests');
    expect(anon.status).toBe(401);

    const forged = await request(app)
      .get('/api/requests')
      .set('X-Session-Id', 'not-a-real-session');
    expect(forged.status).toBe(401);
  });

  it('returns the logged-in user and invalidates on logout', async () => {
    const sessionId = await login('kid', '5678');
    const me = await request(app).get('/api/auth/me').set('X-Session-Id', sessionId);
    expect(me.body).toMatchObject({ username: 'kid', role: 'child', profile: 'yoto' });

    await request(app).post('/api/auth/logout').set('X-Session-Id', sessionId);
    const after = await request(app).get('/api/auth/me').set('X-Session-Id', sessionId);
    expect(after.status).toBe(401);
  });

  it('authenticates from the session cookie without exposing the id to JS', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .send({ username: 'kid', pin: '5678' });
    expect(res.body.sessionId).toBeUndefined();
    const sessionCookie = (res.headers['set-cookie'] || []).find((c) =>
      c.startsWith('jj_session='),
    );
    expect(sessionCookie).toMatch(/HttpOnly/i);
    expect(sessionCookie).toMatch(/SameSite=Lax/i);

    const cookies = (res.headers['set-cookie'] || [])
      .map((c) => c.split(';')[0])
      .join('; ');
    const me = await request(app).get('/api/auth/me').set('Cookie', cookies);
    expect(me.body).toMatchObject({ username: 'kid' });

    const noCsrf = await request(app).post('/api/access-token').set('Cookie', cookies);
    expect(noCsrf.status).toBe(403);

    const withCsrf = await request(app)
      .post('/api/access-token')
      .set('Cookie', cookies)
      .set('X-CSRF-Token', readCookie(res, 'jj_csrf'));
    expect(withCsrf.status).toBe(200);

    const forcedLogout = await request(app)
      .post('/api/auth/logout')
      .set('Cookie', cookies);
    expect(forcedLogout.status).toBe(403);
    const stillValid = await request(app).get('/api/auth/me').set('Cookie', cookies);
    expect(stillValid.status).toBe(200);
  });
});

describe('role separation', () => {
  it('keeps parent-only routes away from children', async () => {
    for (const route of ['/api/requests/pending', '/api/analytics', '/api/blocked-keywords']) {
      const res = await request(app).get(route).set('X-Session-Id', childSession);
      expect(res.status, route).toBe(403);
    }
  });

  it('lets a child see only their own profile in the library', async () => {
    const res = await request(app).get('/api/requests').set('X-Session-Id', childSession);
    expect(res.status).toBe(200);
    expect(res.body.every((r) => r.profile === 'yoto')).toBe(true);
  });
});

describe('requests', () => {
  it('creates a pending request and cleans the title', async () => {
    const res = await request(app)
      .post('/api/requests')
      .set('X-Session-Id', childSession)
      .send({
        profile: 'yoto',
        title: 'Pharrell Williams - Happy (Official Music Video)',
        url: 'https://www.youtube.com/watch?v=ZbZSe6N_BXs',
        type: 'music',
        searchQuery: 'happy',
      });

    expect(res.status).toBe(200);
    expect(res.body.title).toBe('Pharrell Williams - Happy');
    expect(res.body.artist).toBe('Pharrell Williams');
    expect(res.body.status).toBe('pending');
  });

  it('rejects non-YouTube URLs', async () => {
    const res = await request(app)
      .post('/api/requests')
      .set('X-Session-Id', childSession)
      .send({
        profile: 'yoto',
        title: 'Sketchy',
        url: 'https://evil.example.com/video',
        type: 'music',
        searchQuery: 'sketchy',
      });
    expect(res.status).toBe(400);
  });

  it('blocks explicit versions for children but lets a parent opt in', async () => {
    const payload = {
      profile: 'yoto',
      title: 'Some Song (Explicit)',
      url: 'https://www.youtube.com/watch?v=ZbZSe6N_BXs',
      type: 'music',
      searchQuery: 'some song',
    };

    const blocked = await request(app)
      .post('/api/requests')
      .set('X-Session-Id', childSession)
      .send(payload);
    expect(blocked.status).toBe(400);
    expect(blocked.body.explicit).toBe(true);

    const childOverride = await request(app)
      .post('/api/requests')
      .set('X-Session-Id', childSession)
      .send({ ...payload, allowExplicit: true });
    expect(childOverride.status).toBe(400);

    const parentOverride = await request(app)
      .post('/api/requests')
      .set('X-Session-Id', parentSession)
      .send({ ...payload, allowExplicit: true });
    expect(parentOverride.status).toBe(200);
  });

  it('blocks keywords a parent added', async () => {
    await request(app)
      .post('/api/blocked-keywords')
      .set('X-Session-Id', parentSession)
      .send({ keyword: 'scary' });

    const res = await request(app)
      .post('/api/requests')
      .set('X-Session-Id', childSession)
      .send({
        profile: 'yoto',
        title: 'A Scary Song',
        type: 'music',
        searchQuery: 'scary song',
      });
    expect(res.status).toBe(400);
    expect(res.body.violations).toContain('scary');
  });

  it('only lets a parent approve, and queues the download', async () => {
    const created = await request(app)
      .post('/api/requests')
      .set('X-Session-Id', childSession)
      .send({
        profile: 'yoto',
        title: 'Roar - Katy Perry',
        url: 'https://www.youtube.com/watch?v=CevxZvSJLk8',
        type: 'music',
        searchQuery: 'roar',
      });

    const denied = await request(app)
      .post(`/api/requests/${created.body.id}/approve`)
      .set('X-Session-Id', childSession);
    expect(denied.status).toBe(403);

    const approved = await request(app)
      .post(`/api/requests/${created.body.id}/approve`)
      .set('X-Session-Id', parentSession);
    expect(approved.status).toBe(200);

    const { downloadAndUpload } = await import('../server/downloader.js');
    expect(downloadAndUpload).toHaveBeenCalled();
  });

  it('lets a parent attach audiobook files and completes the request', async () => {
    const created = await request(app)
      .post('/api/requests')
      .set('X-Session-Id', parentSession)
      .send({
        profile: 'dap',
        title: 'R. J. Palacio - Wonder',
        type: 'audiobook',
        searchQuery: 'wonder',
      });
    expect(created.status).toBe(200);

    const res = await request(app)
      .post(`/api/requests/${created.body.id}/upload`)
      .set('X-Session-Id', parentSession)
      .attach('files', Buffer.from('ID3 fake mp3 part one'), 'part1.mp3')
      .attach('files', Buffer.from('ID3 fake mp3 part two'), 'part2.mp3');

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('completed');
    expect(res.body.files).toHaveLength(2);
    expect(res.body.file_path).toBe(
      `/api/downloads/dap/${res.body.files[0].name}`,
    );
    expect(res.body.file_size_bytes).toBeGreaterThan(0);
    for (const f of res.body.files) {
      expect(
        fs.existsSync(path.join(process.env.DOWNLOAD_DIR, 'dap', f.name)),
      ).toBe(true);
    }

    const dl = await request(app)
      .get(res.body.file_path)
      .set('X-Session-Id', parentSession);
    expect(dl.status).toBe(200);
    expect(dl.headers['content-disposition']).toContain(res.body.files[0].name);
  });

  it('rejects audiobook uploads from children and on non-audiobook requests', async () => {
    const book = await request(app)
      .post('/api/requests')
      .set('X-Session-Id', parentSession)
      .send({
        profile: 'yoto',
        title: 'Matilda',
        type: 'audiobook',
        searchQuery: 'matilda',
      });

    const asChild = await request(app)
      .post(`/api/requests/${book.body.id}/upload`)
      .set('X-Session-Id', childSession)
      .attach('files', Buffer.from('x'), 'matilda.mp3');
    expect(asChild.status).toBe(403);

    const song = await request(app)
      .post('/api/requests')
      .set('X-Session-Id', parentSession)
      .send({
        profile: 'dap',
        title: 'A Song',
        type: 'music',
        url: 'https://youtu.be/abc123def45',
        searchQuery: 'a song',
      });
    const wrongType = await request(app)
      .post(`/api/requests/${song.body.id}/upload`)
      .set('X-Session-Id', parentSession)
      .attach('files', Buffer.from('x'), 'song.mp3');
    expect(wrongType.status).toBe(400);
  });

  it('rejects non-audio file types in uploads', async () => {
    const book = await request(app)
      .post('/api/requests')
      .set('X-Session-Id', parentSession)
      .send({
        profile: 'dap',
        title: 'Some Book',
        type: 'audiobook',
        searchQuery: 'some book',
      });
    const res = await request(app)
      .post(`/api/requests/${book.body.id}/upload`)
      .set('X-Session-Id', parentSession)
      .attach('files', Buffer.from('MZ'), 'not-audio.exe');
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/unsupported/i);
  });

  it("won't let a child delete someone else's request", async () => {
    const parentRequest = await request(app)
      .post('/api/requests')
      .set('X-Session-Id', parentSession)
      .send({
        profile: 'dap',
        title: 'Parent Track',
        type: 'music',
        searchQuery: 'parent track',
      });

    const res = await request(app)
      .delete(`/api/requests/${parentRequest.body.id}`)
      .set('X-Session-Id', childSession);
    expect(res.status).toBe(403);
  });
});

describe('file routes', () => {
  it('refuses path traversal and other profiles', async () => {
    const traversal = await request(app)
      .get('/api/downloads/yoto/..%2F..%2Fetc%2Fpasswd')
      .set('X-Session-Id', parentSession);
    expect([400, 404]).toContain(traversal.status);

    const otherProfile = await request(app)
      .get('/api/downloads/dap/song.mp3')
      .set('X-Session-Id', childSession);
    expect(otherProfile.status).toBe(403);

    const badProfile = await request(app)
      .get('/api/downloads/hacker/song.mp3')
      .set('X-Session-Id', parentSession);
    expect(badProfile.status).toBe(400);
  });

  it('requires authentication to stream', async () => {
    const res = await request(app).get('/api/stream/yoto/song.mp3');
    expect(res.status).toBe(401);

    const badToken = await request(app).get(
      '/api/stream/yoto/song.mp3?token=nope',
    );
    expect(badToken.status).toBe(401);
  });

  it('streams a file with a signed access token and honours ranges', async () => {
    const dir = path.join(process.env.DOWNLOAD_DIR, 'yoto');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'token-song.mp3'), 'abcdefghij');

    const tokenRes = await request(app)
      .post('/api/access-token')
      .set('X-Session-Id', childSession);
    expect(tokenRes.status).toBe(200);
    const { token } = tokenRes.body;

    const full = await request(app).get(
      `/api/stream/yoto/token-song.mp3?token=${token}`,
    );
    expect(full.status).toBe(200);

    const ranged = await request(app)
      .get(`/api/stream/yoto/token-song.mp3?token=${token}`)
      .set('Range', 'bytes=0-3');
    expect(ranged.status).toBe(206);
    expect(ranged.headers['content-range']).toBe('bytes 0-3/10');

    // A child's token can't reach the other profile
    const otherProfile = await request(app).get(
      `/api/stream/dap/token-song.mp3?token=${token}`,
    );
    expect(otherProfile.status).toBe(403);
  });

  it('mints an httpOnly media cookie that authenticates streams', async () => {
    const dir = path.join(process.env.DOWNLOAD_DIR, 'yoto');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'cookie-song.mp3'), 'cookiebytes');

    const tokenRes = await request(app)
      .post('/api/access-token')
      .set('X-Session-Id', childSession);
    expect(tokenRes.status).toBe(200);

    const mediaCookie = (tokenRes.headers['set-cookie'] || []).find((c) =>
      c.startsWith('jj_media='),
    );
    expect(mediaCookie).toBeDefined();
    expect(mediaCookie).toMatch(/HttpOnly/i);

    // No ?token= needed — the cookie alone authenticates the stream
    const res = await request(app)
      .get('/api/stream/yoto/cookie-song.mp3')
      .set('Cookie', mediaCookie.split(';')[0]);
    expect(res.status).toBe(200);
  });
});

describe('events', () => {
  it('requires a valid token for the SSE stream', async () => {
    const anon = await request(app).get('/api/events');
    expect(anon.status).toBe(401);

    const forged = await request(app).get('/api/events?token=nope');
    expect(forged.status).toBe(401);
  });

  it('pushes request changes to a subscribed parent', async () => {
    const { token } = (
      await request(app).post('/api/access-token').set('X-Session-Id', parentSession)
    ).body;

    // Supertest buffers whole responses, so talk to a real socket instead
    const server = app.listen(0);
    const { port } = server.address();
    const res = await new Promise((resolve) => {
      const req = http.get(
        `http://127.0.0.1:${port}/api/events?token=${token}`,
        resolve,
      );
      req.on('error', () => {});
    });
    expect(res.statusCode).toBe(200);

    const received = new Promise((resolve, reject) => {
      let buffer = '';
      res.on('data', (chunk) => {
        buffer += chunk.toString();
        if (buffer.includes('event: request')) resolve(buffer);
      });
      res.on('error', reject);
      setTimeout(() => reject(new Error('no event received')), 5000);
    });

    // Give the stream a tick to attach before publishing
    await new Promise((r) => setTimeout(r, 200));
    const { publishRequestChange } = await import('../server/requestEvents.js');
    publishRequestChange({
      type: 'updated',
      request: { id: 'sse-1', profile: 'yoto', title: 'SSE Song', status: 'completed' },
    });

    const frame = await received;
    expect(frame).toContain('SSE Song');

    res.destroy();
    await new Promise((r) => server.close(r));
  });
});

describe('profiles + thumbnails', () => {
  it('lists profiles publicly with only safe fields', async () => {
    const res = await request(app).get('/api/auth/profiles');
    expect(res.status).toBe(200);
    const names = res.body.map((p) => p.username);
    expect(names).toContain('parent');
    expect(names).toContain('kid');
    expect(res.body[0]).not.toHaveProperty('pin');
    expect(res.body[0]).not.toHaveProperty('id');
  });

  it('requires auth and validates the thumbnail URL', async () => {
    const anon = await request(app).get(
      '/api/thumb?u=https://img.youtube.com/vi/x/mqdefault.jpg',
    );
    expect(anon.status).toBe(401);

    const badHost = await request(app)
      .get('/api/thumb?u=https://evil.example.com/x.jpg')
      .set('X-Session-Id', childSession);
    expect(badHost.status).toBe(400);

    const plainHttp = await request(app)
      .get('/api/thumb?u=http://img.youtube.com/vi/x/mqdefault.jpg')
      .set('X-Session-Id', childSession);
    expect(plainHttp.status).toBe(400);
  });

  it('serves a cached thumbnail with long cache headers', async () => {
    const url = 'https://img.youtube.com/vi/test123/mqdefault.jpg';
    const key = createHash('sha256').update(url).digest('hex').slice(0, 32);
    const dir = path.join(process.env.DOWNLOAD_DIR, 'thumbs');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(
      path.join(dir, `${key}.jpg`),
      Buffer.from([0xff, 0xd8, 0xff, 0xd9]),
    );

    const res = await request(app)
      .get(`/api/thumb?u=${encodeURIComponent(url)}`)
      .set('X-Session-Id', childSession);
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toContain('immutable');
  });
});

describe('search', () => {
  it('filters explicit tracks out of results for a child', async () => {
    const res = await request(app)
      .get('/api/search')
      .query({ q: 'happy' })
      .set('X-Session-Id', childSession);
    expect(res.status).toBe(200);
    expect(res.body.every((r) => !r.isExplicit)).toBe(true);
  });
});

describe('duplicate tracking', () => {
  it('counts the same recording across labels, per device', async () => {
    const first = await request(app)
      .post('/api/requests')
      .set('X-Session-Id', childSession)
      .send({
        profile: 'yoto',
        title: 'Artist X - Song Y (Official Video)',
        url: 'https://www.youtube.com/watch?v=ZbZSe6N_BXs',
        type: 'music',
        searchQuery: 'song y',
      });
    expect(first.status).toBe(200);
    expect(first.body.track_key).toBe('artist x song y');

    // Simulate the first download landing on the Yoto
    db.prepare(
      "UPDATE requests SET status = 'completed', file_path = '/api/downloads/yoto/Artist X - Song Y.mp3', downloaded_at = CURRENT_TIMESTAMP WHERE id = ?",
    ).run(first.body.id);

    const sameDevice = await request(app)
      .get('/api/requests/check-duplicate')
      .query({ title: 'Artist X - Song Y (Clean)', profile: 'yoto' })
      .set('X-Session-Id', childSession);
    expect(sameDevice.body).toMatchObject({
      count: 1,
      sameProfile: 1,
      otherProfile: 0,
    });

    const otherDevice = await request(app)
      .get('/api/requests/check-duplicate')
      .query({ title: 'artist x — song y', profile: 'dap' })
      .set('X-Session-Id', childSession);
    expect(otherDevice.body).toMatchObject({ sameProfile: 0, otherProfile: 1 });

    // A repeat request is accepted but reports the duplicate context, and the
    // request itself isn't counted in its own in-flight figure.
    const again = await request(app)
      .post('/api/requests')
      .set('X-Session-Id', childSession)
      .send({
        profile: 'yoto',
        title: 'Artist X - Song Y (Radio Edit)',
        type: 'music',
        searchQuery: 'song y',
      });
    expect(again.status).toBe(200);
    expect(again.body.duplicates.sameProfile).toBe(1);
    expect(again.body.duplicates.inFlight).toBe(0);
  });
});

describe('video requests', () => {
  it('accepts video for the Yoto and rejects video without a URL', async () => {
    const yoto = await request(app)
      .post('/api/requests')
      .set('X-Session-Id', childSession)
      .send({
        profile: 'yoto',
        title: 'A Video',
        url: 'https://www.youtube.com/watch?v=ZbZSe6N_BXs',
        type: 'video',
        searchQuery: 'a video',
      });
    expect(yoto.status).toBe(200);

    const noUrl = await request(app)
      .post('/api/requests')
      .set('X-Session-Id', parentSession)
      .send({
        profile: 'dap',
        title: 'A Video',
        type: 'video',
        searchQuery: 'a video',
      });
    expect(noUrl.status).toBe(400);
  });

  it('accepts a DAP video request and queues the download', async () => {
    const res = await request(app)
      .post('/api/requests')
      .set('X-Session-Id', parentSession)
      .send({
        profile: 'dap',
        title: 'Cool Video',
        url: 'https://www.youtube.com/watch?v=ZbZSe6N_BXs',
        type: 'video',
        searchQuery: 'cool video',
        direct: true,
      });
    expect(res.status).toBe(200);
    expect(res.body.type).toBe('video');
    expect(res.body.status).toBe('approved');

    const { downloadAndUpload } = await import('../server/downloader.js');
    expect(downloadAndUpload).toHaveBeenCalled();
  });

  it('streams .mpg with a video content type and ranges', async () => {
    const dir = path.join(process.env.DOWNLOAD_DIR, 'dap');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'clip.mpg'), 'videobytes-here');

    const full = await request(app)
      .get('/api/stream/dap/clip.mpg')
      .set('X-Session-Id', parentSession);
    expect(full.status).toBe(200);
    expect(full.headers['content-type']).toBe('video/mpeg');

    const ranged = await request(app)
      .get('/api/stream/dap/clip.mpg')
      .set('X-Session-Id', parentSession)
      .set('Range', 'bytes=0-4');
    expect(ranged.status).toBe(206);
    expect(ranged.headers['content-type']).toBe('video/mpeg');
  });

  it("doesn't count a music MP3 as a duplicate of a video request", async () => {
    const music = await request(app)
      .post('/api/requests')
      .set('X-Session-Id', parentSession)
      .send({
        profile: 'dap',
        title: 'Same Song',
        url: 'https://www.youtube.com/watch?v=ZbZSe6N_BXs',
        type: 'music',
        searchQuery: 'same song',
      });
    db.prepare(
      "UPDATE requests SET status = 'completed', file_path = '/api/downloads/dap/Same Song.mp3' WHERE id = ?",
    ).run(music.body.id);

    const videoDup = await request(app)
      .get('/api/requests/check-duplicate')
      .query({ title: 'Same Song', profile: 'dap', type: 'video' })
      .set('X-Session-Id', parentSession);
    expect(videoDup.body.count).toBe(0);

    const musicDup = await request(app)
      .get('/api/requests/check-duplicate')
      .query({ title: 'Same Song', profile: 'dap', type: 'music' })
      .set('X-Session-Id', parentSession);
    expect(musicDup.body.sameProfile).toBe(1);
  });
});

describe('clean gate (typesafe)', () => {
  it('rejects music Jev scores below threshold, passes above', async () => {
    process.env.TYPESAFE_API_KEY = 'test-key';
    try {
      axios.post.mockResolvedValueOnce({
        data: { answers: { t0: { type: 'noul', noul: 0.1 } } },
      });
      const blocked = await request(app)
        .post('/api/requests')
        .set('X-Session-Id', childSession)
        .send({
          profile: 'yoto',
          title: 'Some Band - Questionable Song',
          type: 'music',
          searchQuery: 'questionable song',
        });
      expect(blocked.status).toBe(400);
      expect(blocked.body.notClean).toBe(true);

      axios.post.mockResolvedValueOnce({
        data: { answers: { t0: { type: 'noul', noul: 0.95 } } },
      });
      const ok = await request(app)
        .post('/api/requests')
        .set('X-Session-Id', childSession)
        .send({
          profile: 'yoto',
          title: 'Some Band - Perfectly Fine Song',
          type: 'music',
          searchQuery: 'fine song',
        });
      expect(ok.status).toBe(200);
    } finally {
      delete process.env.TYPESAFE_API_KEY;
    }
  });

  it('skips the Jev call for labelled clean titles', async () => {
    process.env.TYPESAFE_API_KEY = 'test-key';
    try {
      const res = await request(app)
        .post('/api/requests')
        .set('X-Session-Id', childSession)
        .send({
          profile: 'yoto',
          title: 'Some Band - Labelled Tune (Clean)',
          type: 'music',
          searchQuery: 'labelled tune',
        });
      expect(res.status).toBe(200);
      expect(axios.post).not.toHaveBeenCalled();
    } finally {
      delete process.env.TYPESAFE_API_KEY;
    }
  });
});

describe('user management', () => {
  it('is parent-only', async () => {
    const res = await request(app)
      .get('/api/users')
      .set('X-Session-Id', childSession);
    expect(res.status).toBe(403);
  });

  it('creates a child, rotates its PIN, and invalidates its sessions', async () => {
    const created = await request(app)
      .post('/api/users')
      .set('X-Session-Id', parentSession)
      .send({ username: 'rosie', pin: '4321', profile: 'dap', displayName: 'Rosie' });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ username: 'rosie', role: 'child', profile: 'dap' });

    const session = await login('rosie', '4321');

    const rotated = await request(app)
      .post(`/api/users/${created.body.id}/pin`)
      .set('X-Session-Id', parentSession)
      .send({ pin: '9999' });
    expect(rotated.status).toBe(200);

    const stale = await request(app).get('/api/requests').set('X-Session-Id', session);
    expect(stale.status).toBe(401);

    const relogin = await request(app)
      .post('/api/auth/login')
      .send({ username: 'rosie', pin: '9999' });
    expect(relogin.status).toBe(200);
  });

  it('revokes already-issued access tokens when the PIN changes', async () => {
    const users = await request(app).get('/api/users').set('X-Session-Id', parentSession);
    const kid = users.body.find((u) => u.username === 'kid');

    const session = await login('kid', '5678');
    const token = (
      await request(app).post('/api/access-token').set('X-Session-Id', session)
    ).body.token;
    await request(app)
      .post(`/api/users/${kid.id}/pin`)
      .set('X-Session-Id', parentSession)
      .send({ pin: '5678' });

    const revoked = await request(app).get('/api/events').query({ token });
    expect(revoked.status).toBe(401);
  });

  it('rejects oversized display names', async () => {
    const res = await request(app)
      .post('/api/users')
      .set('X-Session-Id', parentSession)
      .send({
        username: 'longname',
        pin: '1234',
        profile: 'yoto',
        displayName: 'x'.repeat(41),
      });
    expect(res.status).toBe(400);
  });

  it('validates usernames, PINs and duplicates', async () => {
    const badPin = await request(app)
      .post('/api/users')
      .set('X-Session-Id', parentSession)
      .send({ username: 'jo', pin: '12', profile: 'yoto' });
    expect(badPin.status).toBe(400);

    const badName = await request(app)
      .post('/api/users')
      .set('X-Session-Id', parentSession)
      .send({ username: 'Bad Name!', pin: '1111', profile: 'yoto' });
    expect(badName.status).toBe(400);

    const dupe = await request(app)
      .post('/api/users')
      .set('X-Session-Id', parentSession)
      .send({ username: 'kid', pin: '1111', profile: 'yoto' });
    expect(dupe.status).toBe(409);
  });

  it('refuses to delete a child that still has requests', async () => {
    const users = await request(app).get('/api/users').set('X-Session-Id', parentSession);
    const kid = users.body.find((u) => u.username === 'kid');
    expect(kid.request_count).toBeGreaterThan(0);

    const blocked = await request(app)
      .delete(`/api/users/${kid.id}`)
      .set('X-Session-Id', parentSession);
    expect(blocked.status).toBe(409);

    const rosie = users.body.find((u) => u.username === 'rosie');
    const removed = await request(app)
      .delete(`/api/users/${rosie.id}`)
      .set('X-Session-Id', parentSession);
    expect(removed.status).toBe(200);
  });
});

describe('self-serve & parent enhancements', () => {
  let freshChildSession;
  beforeAll(async () => {
    // Earlier user-management test rotated kid's PIN, invalidating childSession
    freshChildSession = await login('kid', '5678');
  });

  it('lets a parent rename a request and recomputes artist + track_key', async () => {
    const created = await request(app)
      .post('/api/requests')
      .set('X-Session-Id', freshChildSession)
      .send({
        profile: 'yoto',
        title: 'Untitled YouTube track',
        url: 'https://www.youtube.com/watch?v=ZbZSe6N_BXs',
        type: 'music',
        searchQuery: 'happy',
      });

    const denied = await request(app)
      .patch(`/api/requests/${created.body.id}`)
      .set('X-Session-Id', freshChildSession)
      .send({ title: 'Kid Rename' });
    expect(denied.status).toBe(403);

    const renamed = await request(app)
      .patch(`/api/requests/${created.body.id}`)
      .set('X-Session-Id', parentSession)
      .send({ title: 'Bruno Mars - Count on Me (Official Audio)' });
    expect(renamed.status).toBe(200);
    expect(renamed.body.title).toBe('Bruno Mars - Count on Me');
    expect(renamed.body.artist).toBe('Bruno Mars');
  });

  it('tracks device sync status and builds a ZIP bundle with cover.jpg for DAP', async () => {
    const created = await request(app)
      .post('/api/requests')
      .set('X-Session-Id', parentSession)
      .send({
        profile: 'dap',
        title: 'Roald Dahl - Matilda',
        type: 'audiobook',
        searchQuery: 'matilda',
      });

    const uploaded = await request(app)
      .post(`/api/requests/${created.body.id}/upload`)
      .set('X-Session-Id', parentSession)
      .attach('files', Buffer.from('ID3-chapter-1'), '01-ch1.mp3')
      .attach('files', Buffer.from('ID3-chapter-2'), '02-ch2.mp3');
    expect(uploaded.status).toBe(200);

    // Toggle synced_at on and off
    const synced = await request(app)
      .post(`/api/requests/${created.body.id}/synced`)
      .set('X-Session-Id', parentSession)
      .send({ synced: true });
    expect(synced.status).toBe(200);
    expect(synced.body.synced_at).toBeTruthy();

    const unsynced = await request(app)
      .post(`/api/requests/${created.body.id}/synced`)
      .set('X-Session-Id', parentSession)
      .send({ synced: false });
    expect(unsynced.status).toBe(200);
    expect(unsynced.body.synced_at).toBeNull();

    // Single-request ZIP bundle puts DAP audiobook chapters inside Audiobooks/<Title>/
    const bundleRes = await request(app)
      .get(`/api/requests/${created.body.id}/bundle`)
      .set('X-Session-Id', parentSession)
      .buffer(true)
      .parse((res, cb) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    expect(bundleRes.status).toBe(200);
    expect(bundleRes.headers['content-type']).toContain('application/zip');
    expect(bundleRes.body.readUInt32LE(0)).toBe(0x04034b50);
    expect(bundleRes.body.toString('utf8')).toContain('Audiobooks/Roald Dahl - Matilda/');

    // Family library shows DAP's completed book to the Yoto child!
    const fam = await request(app)
      .get('/api/library/family')
      .set('X-Session-Id', freshChildSession);
    expect(fam.status).toBe(200);
    expect(fam.body.some((r) => r.id === created.body.id)).toBe(true);
  });

  it('retries failed downloads via retry-all-dummy', async () => {
    const created = await request(app)
      .post('/api/requests')
      .set('X-Session-Id', parentSession)
      .send({
        profile: 'yoto',
        title: 'Failed Track - Artist',
        url: 'https://www.youtube.com/watch?v=ZbZSe6N_BXs',
        type: 'music',
        searchQuery: 'failed',
      });
    db.prepare("UPDATE requests SET status = 'failed', error_message = 'network error' WHERE id = ?").run(
      created.body.id,
    );

    const retried = await request(app)
      .post('/api/requests/retry-all-dummy')
      .set('X-Session-Id', parentSession);
    expect(retried.status).toBe(200);
    expect(retried.body.queued).toBeGreaterThanOrEqual(1);
    expect(retried.body.titles).toContain('Failed Track - Artist');
  });

  it('saves and validates parent notification webhook settings', async () => {
    const denied = await request(app)
      .get('/api/settings')
      .set('X-Session-Id', freshChildSession);
    expect(denied.status).toBe(403);

    const bad = await request(app)
      .patch('/api/settings')
      .set('X-Session-Id', parentSession)
      .send({ webhookUrl: 'not-a-url' });
    expect(bad.status).toBe(400);

    const saved = await request(app)
      .patch('/api/settings')
      .set('X-Session-Id', parentSession)
      .send({ webhookUrl: 'https://ntfy.sh/jamjar-test-topic' });
    expect(saved.status).toBe(200);
    expect(saved.body.webhookUrl).toBe('https://ntfy.sh/jamjar-test-topic');

    const loaded = await request(app)
      .get('/api/settings')
      .set('X-Session-Id', parentSession);
    expect(loaded.status).toBe(200);
    expect(loaded.body.webhookUrl).toBe('https://ntfy.sh/jamjar-test-topic');

    // Clear webhook so subsequent tests don't trigger outbound calls
    await request(app)
      .patch('/api/settings')
      .set('X-Session-Id', parentSession)
      .send({ webhookUrl: '' });
  });

  it('exposes Resend status without leaking the API key', async () => {
    process.env.RESEND_API_KEY = 're_secret_should_not_leak';
    process.env.NOTIFY_EMAIL = 'antonio@example.com';
    process.env.RESEND_FROM = 'JamJar <alerts@example.com>';

    const loaded = await request(app)
      .get('/api/settings')
      .set('X-Session-Id', parentSession);
    expect(loaded.status).toBe(200);
    expect(loaded.body.resendConfigured).toBe(true);
    expect(loaded.body.resendApiKeyConfigured).toBe(true);
    expect(loaded.body.notifyEmail).toBe('antonio@example.com');
    expect(loaded.body.resendFrom).toBe('JamJar <alerts@example.com>');
    expect(JSON.stringify(loaded.body)).not.toContain('re_secret_should_not_leak');
    expect(loaded.body.RESEND_API_KEY).toBeUndefined();
    expect(loaded.body.resendApiKey).toBeUndefined();

    delete process.env.RESEND_API_KEY;
    delete process.env.NOTIFY_EMAIL;
    delete process.env.RESEND_FROM;
  });

  it('rejects a Resend test email when email notifications are not configured', async () => {
    delete process.env.RESEND_API_KEY;
    delete process.env.NOTIFY_EMAIL;
    delete process.env.RESEND_FROM;

    const denied = await request(app)
      .post('/api/settings/email/test')
      .set('X-Session-Id', freshChildSession);
    expect(denied.status).toBe(403);

    const res = await request(app)
      .post('/api/settings/email/test')
      .set('X-Session-Id', parentSession);
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/RESEND_API_KEY/);
  });

  it('sends a Resend test email from parent settings', async () => {
    process.env.RESEND_API_KEY = 're_test_key';
    process.env.NOTIFY_EMAIL = 'antonio@example.com';
    process.env.RESEND_FROM = 'JamJar <alerts@example.com>';
    axios.post.mockResolvedValueOnce({ data: { id: 'email_test' } });

    const res = await request(app)
      .post('/api/settings/email/test')
      .set('X-Session-Id', parentSession);
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);

    const resendCall = axios.post.mock.calls.find(
      (call) => call[0] === 'https://api.resend.com/emails',
    );
    expect(resendCall).toBeTruthy();
    expect(resendCall[1].to).toEqual(['antonio@example.com']);
    expect(resendCall[2].headers.Authorization).toBe('Bearer re_test_key');
    expect(resendCall[2].timeout).toBe(5000);

    delete process.env.RESEND_API_KEY;
    delete process.env.NOTIFY_EMAIL;
    delete process.env.RESEND_FROM;
  });

  it('returns 502 when the Resend test email fails', async () => {
    process.env.RESEND_API_KEY = 're_test_key';
    process.env.NOTIFY_EMAIL = 'antonio@example.com';
    process.env.RESEND_FROM = 'JamJar <alerts@example.com>';
    const apiError = new Error('Request failed with status code 401');
    apiError.response = { data: { message: 'API key is invalid' } };
    axios.post.mockRejectedValueOnce(apiError);

    const res = await request(app)
      .post('/api/settings/email/test')
      .set('X-Session-Id', parentSession);
    expect(res.status).toBe(502);
    expect(res.body.error).toMatch(/API key is invalid/);

    delete process.env.RESEND_API_KEY;
    delete process.env.NOTIFY_EMAIL;
    delete process.env.RESEND_FROM;
  });

  it('auto-approves and downloads Sebastiano requests unfiltered without leaking into kids library', async () => {
    const createdUser = await request(app)
      .post('/api/users')
      .set('X-Session-Id', parentSession)
      .send({
        username: 'sebastiano',
        pin: '7777',
        profile: 'sebastiano',
        displayName: 'Sebastiano',
        avatarEmoji: '🔊',
      });
    expect(createdUser.status).toBe(201);
    expect(createdUser.body.profile).toBe('sebastiano');

    const sebSession = await login('sebastiano', '7777');

    // Can request explicit/kid-blocked-keyword music and it auto-approves immediately
    const reqRes = await request(app)
      .post('/api/requests')
      .set('X-Session-Id', sebSession)
      .send({
        profile: 'sebastiano',
        title: 'Pink Floyd - Scary Time (Explicit)',
        url: 'https://www.youtube.com/watch?v=ZbZSe6N_BXs',
        type: 'music',
        searchQuery: 'pink floyd',
      });
    expect(reqRes.status).toBe(200);
    expect(reqRes.body.status).toBe('approved');

    // Cannot submit to a kid's profile
    const crossProfile = await request(app)
      .post('/api/requests')
      .set('X-Session-Id', sebSession)
      .send({
        profile: 'yoto',
        title: 'Wrong Profile Song',
        url: 'https://www.youtube.com/watch?v=ZbZSe6N_BXs',
        type: 'music',
        searchQuery: 'wrong',
      });
    expect(crossProfile.status).toBe(403);

    // Can retry his own failed download
    db.prepare("UPDATE requests SET status = 'failed' WHERE id = ?").run(reqRes.body.id);
    const retryRes = await request(app)
      .post(`/api/requests/${reqRes.body.id}/retry`)
      .set('X-Session-Id', sebSession)
      .send({ force: true });
    expect(retryRes.status).toBe(200);
    expect(retryRes.body.status).toBe('approved');

    // Completed Sebastiano track bundles into Music/<Artist>/ and NEVER appears in kids' family library
    const sebDir = path.join(process.env.DOWNLOAD_DIR, 'sebastiano');
    fs.mkdirSync(sebDir, { recursive: true });
    const fileName = 'Pink Floyd - Scary Time.mp3';
    fs.writeFileSync(path.join(sebDir, fileName), Buffer.from('ID3-denon-audio'));
    db.prepare(
      "UPDATE requests SET status = 'completed', file_path = ?, file_size_bytes = 2048 WHERE id = ?",
    ).run(`/api/downloads/sebastiano/${fileName}`, reqRes.body.id);

    const kidFamily = await request(app)
      .get('/api/library/family')
      .set('X-Session-Id', freshChildSession);
    expect(kidFamily.status).toBe(200);
    expect(kidFamily.body.some((r) => r.id === reqRes.body.id)).toBe(false);

    const bundle = await request(app)
      .get(`/api/requests/${reqRes.body.id}/bundle`)
      .set('X-Session-Id', sebSession)
      .buffer(true)
      .parse((res, cb) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    expect(bundle.status).toBe(200);
    expect(bundle.body.toString('utf8')).toContain('Music/Pink Floyd/Pink Floyd - Scary Time.mp3');
  });
});
