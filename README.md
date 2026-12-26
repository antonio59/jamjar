# JamJar 🫙

Full-stack family music request app with Express, SQLite, and React.

## Features
- Kid profiles (Yoto/DAP) with themed UIs
- Parent approval dashboard with Tinder-style swipe UI
- YouTube search with safe filtering + playlist support
- yt-dlp download pipeline
- Video requests — downloaded to the computer (neither player plays video; mp4 preferred, up to 720p)
- Audiobook uploads — parents attach multi-part audio files to a request; kids download them from the dashboard
- Real-time request tracking
- Blocked keywords for content safety
- Clean-version-only music: explicit/age-restricted results are filtered out and labelled clean edits ranked first
- PIN-based authentication (simple, family-friendly)
- Dark mode + toast notifications
- Optional request alerts via webhook (ntfy.sh, Discord, Slack, JSON) and/or Resend email
- Analytics dashboard with metrics

## Quick Start

```bash
# Install dependencies (using pnpm)
pnpm install

# Start both frontend and backend
pnpm dev

# Or separately:
pnpm dev:server   # Backend on :3001
pnpm dev:vite     # Frontend on :3000
```

## First-Time Setup

Seed the database with a parent + two child accounts (PINs come from `.env`):

```bash
PARENT_PIN=111111 CRISTINA_PIN=222222 ISABELLA_PIN=333333 pnpm seed
```

Then log in as **parent** → Settings to rename accounts, change avatars, add
more children, or rotate PINs.

## Environment Variables (optional)

```env
PORT=3001
HOST=127.0.0.1                 # loopback only; set 0.0.0.0 to listen on all interfaces
YOUTUBE_API_KEY=your_youtube_api_key
DOWNLOAD_DIR=./downloads
MAX_CONCURRENT_DOWNLOADS=2
DB_PATH=./data/jamjar.db
BACKUP_DIR=./data/backups
BACKUP_KEEP=7
LOG_LEVEL=info
ACCESS_TOKEN_SECRET=change-me
ACCESS_TOKEN_TTL=300
ALLOWED_ORIGIN=https://your-domain.example
YTDLP_PATH=/usr/local/bin/yt-dlp   # optional — newest working binary is auto-detected
YTDLP_COOKIES_FILE=./cookies.txt
FFMPEG_PATH=/opt/homebrew/bin/ffmpeg  # optional — used by yt-dlp's audio postprocessing
TYPESAFE_API_KEY=                  # optional — AI clean-version check via TypeSafe (Jev)
TYPESAFE_CLEAN_THRESHOLD=0.5       # optional — noul probability floor for unlabelled tracks
WEBHOOK_URL=                       # optional — ntfy.sh / Discord / Slack / JSON webhook
RESEND_API_KEY=                    # optional — Resend API key for email alerts
NOTIFY_EMAIL=                      # optional — inbox that receives request emails
RESEND_FROM=                       # optional — verified Resend sender, e.g. JamJar <alerts@your-domain.example>
```

Webhook and Resend email notifications are independent: either, both, or neither
can be configured. Parent → Settings shows whether Resend is ready (never the
API key) and can send a test email.

Files are named `Artist - Title.mp3` (numbered on collision) and tagged via
ID3, so libraries stay tidy on both the DAP and Yoto. Video requests are
device-agnostic — they land as `Artist - Title.mp4` for watching on a
computer. Tracks are deduplicated on a
canonical key — the same recording under different upload labels
("(Official Video)", "(Clean)", "Radio Edit") counts as one track per device;
a repeat request on the same device reuses the existing file instead of
downloading again.

## Operations

- The API binds to `HOST` (default `127.0.0.1`) so it is only reachable through a local reverse proxy. Point that proxy at `127.0.0.1`, not the hostname `localhost`, which may resolve to `::1`. Set `HOST=0.0.0.0` only when the process itself must accept connections from other machines.
- `GET /api/health` — unauthenticated liveness check (database, download dir, queue, last backup). Returns 503 when degraded, so it can drive systemd/nginx/uptime monitoring.
- Logs are structured JSON lines in production (`LOG_LEVEL` controls verbosity), pretty single lines in development.
- The database is backed up with `VACUUM INTO` at startup and daily into `BACKUP_DIR`, keeping the newest `BACKUP_KEEP` copies.
- Audio previews and the dashboard event stream authenticate with a short-lived token from `POST /api/access-token`, signed with `ACCESS_TOKEN_SECRET` (set it in production, otherwise tokens are invalidated by every restart) and valid for `ACCESS_TOKEN_TTL` seconds.
- `GET /api/events` is a server-sent event stream of request changes; the dashboard falls back to polling if it can't connect, so any reverse proxy in front of the app must not buffer it (`proxy_buffering off;` in nginx).

## Production Deployment

### Option 1: Hostinger VPS (Recommended)

If you have a VPS (Hostinger, DigitalOcean, Hetzner, etc.):

```bash
# On your VPS, run the deployment script:
sudo bash deploy-vps.sh
```

This script:
- Installs Node.js, Nginx, yt-dlp, Certbot
- Sets up systemd service (auto-start on boot)
- Configures Nginx reverse proxy
- Gets SSL certificate from Let's Encrypt
- Seeds the database with default accounts

### Option 2: Manual VPS Setup

See `DEPLOY_VPS.md` for step-by-step manual instructions.

### Option 3: Local/Home Server

Run on a Raspberry Pi or old laptop:
```bash
pnpm install
pnpm build
pnpm start
```

Use Cloudflare Tunnel for public access (no port forwarding needed).

## Tech Stack
- **Backend:** Express 5 + SQLite (better-sqlite3)
- **Frontend:** React 19 + Vite + TailwindCSS v4
- **Auth:** Cookie sessions with PINs (4–8 digits) + CSRF protection
- **Animations:** Framer Motion
- **State:** Zustand
- **Downloader:** yt-dlp
- **Storage:** Local filesystem (`DOWNLOAD_DIR`), served over authenticated routes

## Contributing

1. Fork the repository
2. Create a feature branch
3. Submit a pull request

## License

MIT — Built with love for the family ❤️
