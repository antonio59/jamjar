import express from "express";
import path from "path";
import fs from "fs";
import { randomBytes, createHash } from "crypto";
import { fileURLToPath } from "url";
import axios from "axios";
import rateLimit from "express-rate-limit";
import multer from "multer";
import { getProgress } from "../downloadProgress.js";
import {
  verifyPin,
  createRequest,
  getAllRequests,
  getPendingRequests,
  getPendingCount,
  getRequestsByProfile,
  getFamilyLibrary,
  approveRequest,
  rejectRequest,
  renameRequest,
  setRequestSynced,
  updateRequestStatus,
  deleteRequest,
  getAnalytics,
  getBlockedKeywords,
  addBlockedKeyword,
  removeBlockedKeyword,
  getRequestById,
  getDuplicateInfo,
  getArtists,
  resetRequestForRetry,
  markUploadedWithFiles,
  createUser,
  getUserByUsername,
  getUserById,
  listUsers,
  updateUser,
  updateUserPin,
  deleteUser,
  countRequestsByUser,
  createSession,
  getSession,
  deleteSession,
  purgeExpiredSessions,
  getSetting,
  setSetting,
  VALID_PROFILES,
  isAdultProfile,
} from "../database.js";
import { searchYouTube, isPlaylistUrl, getPlaylistTracks } from "../youtube.js";
import { applyCleanFilter, isCleanTitle, isExplicitTitle } from "../cleanFilter.js";
import { judgeTitleClean, typesafeEnabled, cleanThreshold } from "../typesafe.js";
import { normalizeTitle, trackKey, splitArtistTitle } from "../trackIdentity.js";
import { enqueueDownload, queueStatus } from "../downloadQueue.js";
import { healthDetails } from "./health.js";
import logger from "../logger.js";
import { signAccessToken, verifyAccessToken, accessTokenTtl } from "../accessToken.js";
import { requestEvents } from "../requestEvents.js";
import { streamZip } from "../zip.js";
import {
  sendWebhookNotification,
  sendEmailNotification,
  sendNotification,
  isValidWebhookUrl,
  getWebhookUrl,
  getResendStatus,
  isResendConfigured,
} from "../notifications.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DOWNLOAD_DIR =
  process.env.DOWNLOAD_DIR || path.join(__dirname, "../../downloads");

// Title cleanup lives in trackIdentity.js so the API, DB backfill, and
// downloader share one convention.
const cleanTitle = normalizeTitle;

const router = express.Router();

// Purge expired sessions on startup and every 6 hours
purgeExpiredSessions();
setInterval(purgeExpiredSessions, 6 * 60 * 60 * 1000).unref();

// Allowed external hostnames for video info and downloading
const ALLOWED_VIDEO_HOSTS = new Set([
  "www.youtube.com",
  "youtube.com",
  "m.youtube.com",
  "youtu.be",
  "music.youtube.com",
]);

function validateVideoUrl(url) {
  try {
    const parsed = new URL(url);
    if (!["https:", "http:"].includes(parsed.protocol)) return false;
    return ALLOWED_VIDEO_HOSTS.has(parsed.hostname);
  } catch {
    return false;
  }
}

function hashSessionId(id) {
  return createHash("sha256").update(id).digest("hex");
}

const SESSION_COOKIE = "jj_session";
const CSRF_COOKIE = "jj_csrf";
// httpOnly cookie carrying the short-lived media token, so <audio> and
// EventSource authenticate without putting it in URLs (and access logs).
const MEDIA_COOKIE = "jj_media";
const SESSION_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

// Thumbnails are proxied so kids' devices only ever talk to this server —
// DNS filters/ad-blockers commonly block img.youtube.com outright.
const THUMB_HOSTS = new Set([
  "img.youtube.com",
  "i.ytimg.com",
  "covers.openlibrary.org",
]);
// Not a dot-directory on purpose: res.sendFile refuses to serve dotfile paths.
const THUMB_DIR = path.join(DOWNLOAD_DIR, "thumbs");
const THUMB_TYPES = {
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
  "image/gif": ".gif",
};

function cookieOptions(httpOnly) {
  return {
    httpOnly,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_MAX_AGE_MS,
  };
}

function issueSessionCookies(res, rawSessionId) {
  res.cookie(SESSION_COOKIE, rawSessionId, cookieOptions(true));
  res.cookie(CSRF_COOKIE, randomBytes(24).toString("hex"), cookieOptions(false));
}

function clearSessionCookies(res) {
  res.clearCookie(SESSION_COOKIE, { path: "/" });
  res.clearCookie(CSRF_COOKIE, { path: "/" });
  res.clearCookie(MEDIA_COOKIE, { path: "/" });
}

// Cookie-authenticated writes are the only ones a cross-site page can trigger,
// so they carry a double-submit CSRF token. The X-Session-Id header path
// (scripts, non-browser clients) cannot be forged cross-site at all.
function csrfTokenMatches(req) {
  const sent = req.headers["x-csrf-token"];
  const expected = req.cookies?.[CSRF_COOKIE];
  return Boolean(sent && expected && sent === expected);
}

function authenticateSession(req, res, next) {
  const headerId = req.headers["x-session-id"];
  const cookieId = req.cookies?.[SESSION_COOKIE];
  const rawId = headerId || cookieId;
  if (!rawId) return res.status(401).json({ error: "Not authenticated" });
  const session = getSession(hashSessionId(rawId));
  if (!session) {
    if (!headerId) clearSessionCookies(res);
    return res.status(401).json({ error: "Not authenticated" });
  }
  if (!headerId && !SAFE_METHODS.has(req.method) && !csrfTokenMatches(req)) {
    return res.status(403).json({ error: "Invalid CSRF token" });
  }
  req.user = session;
  next();
}

// Session first, then the httpOnly media cookie minted by /access-token, then
// a signed ?token= kept for non-browser clients that can't carry cookies.
function resolveUser(req) {
  const rawId = req.headers["x-session-id"] || req.cookies?.[SESSION_COOKIE];
  if (rawId) return getSession(hashSessionId(rawId)) || null;
  const token = req.cookies?.[MEDIA_COOKIE] || req.query.token;
  const payload = verifyAccessToken(token);
  if (!payload) return null;
  const user = getUserById(payload.id);
  if (!user || payload.iat * 1000 < user.credentials_changed_at) return null;
  return { id: user.id, role: user.role, profile: user.profile };
}

function requireParent(req, res, next) {
  if (req.user.role !== "parent") {
    return res.status(403).json({ error: "Parent access required" });
  }
  next();
}

// Strict rate limit on login — 10 attempts per 15 min per IP
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many login attempts, please try again later" },
});

// Auth routes - PIN-based
router.post("/auth/login", loginLimiter, async (req, res) => {
  try {
    const { username, pin } = req.body;
    if (!username || !pin) {
      return res.status(400).json({ error: "Username and PIN required" });
    }

    const user = await verifyPin(username, pin);

    if (!user) {
      return res.status(401).json({ error: "Invalid username or PIN" });
    }

    const rawSessionId = randomBytes(32).toString("hex");
    createSession(hashSessionId(rawSessionId), user.id);
    issueSessionCookies(res, rawSessionId);

    res.json({
      user: {
        id: user.id,
        username: user.username,
        role: user.role,
        profile: user.profile,
        display_name: user.display_name,
        avatar_emoji: user.avatar_emoji,
      },
    });
  } catch {
    res.status(500).json({ error: "Login failed" });
  }
});

router.post("/auth/logout", (req, res) => {
  const headerId = req.headers["x-session-id"];
  if (!headerId && !csrfTokenMatches(req)) {
    return res.status(403).json({ error: "Invalid CSRF token" });
  }
  const rawId = headerId || req.cookies?.[SESSION_COOKIE];
  if (rawId) deleteSession(hashSessionId(rawId));
  clearSessionCookies(res);
  res.json({ success: true });
});

// Public profile picker — same info the login screen has always shown
// (names + avatars), just sourced from the DB so Settings changes appear.
router.get("/auth/profiles", (req, res) => {
  try {
    res.json(
      listUsers().map((u) => ({
        username: u.username,
        role: u.role,
        profile: u.profile,
        display_name: u.display_name,
        avatar_emoji: u.avatar_emoji,
      })),
    );
  } catch {
    res.status(500).json({ error: "Failed to load profiles" });
  }
});

router.get("/auth/me", authenticateSession, (req, res) => {
  res.json({
    id: req.user.id,
    username: req.user.username,
    role: req.user.role,
    profile: req.user.profile,
    display_name: req.user.display_name,
    avatar_emoji: req.user.avatar_emoji,
  });
});

// Search route (YouTube for music)
router.get("/search", authenticateSession, async (req, res) => {
  try {
    const { q, type } = req.query;
    if (!q || q.length < 2) {
      return res.json([]);
    }
    // Parents can opt past the clean filter; adult self-serve profiles (e.g. Sebastiano) always browse unfiltered
    const allowExplicit =
      isAdultProfile(req.user.profile) ||
      (req.user.role === "parent" && req.query.allowExplicit === "true");
    const results = await searchYouTube(q, type || "music", { allowExplicit });
    res.json(results);
  } catch {
    res.status(500).json({ error: "Search failed" });
  }
});

// Book search via Open Library
router.get("/search/books", authenticateSession, async (req, res) => {
  try {
    const { q } = req.query;
    if (!q || q.length < 2) return res.json([]);

    const response = await axios.get("https://openlibrary.org/search.json", {
      params: {
        q,
        fields: "key,title,author_name,cover_i,first_publish_year,subject",
        limit: 10,
      },
      timeout: 8000,
    });

    const books = (response.data.docs || []).map((doc) => ({
      id: doc.key,
      title: doc.title,
      author: doc.author_name ? doc.author_name[0] : "Unknown Author",
      year: doc.first_publish_year || null,
      thumbnail: doc.cover_i
        ? `https://covers.openlibrary.org/b/id/${doc.cover_i}-M.jpg`
        : null,
      url: `https://openlibrary.org${doc.key}`,
    }));

    res.json(books);
  } catch {
    res.status(500).json({ error: "Book search failed" });
  }
});

// Free public-domain audiobooks via LibriVox
router.get("/search/librivox", authenticateSession, async (req, res) => {
  try {
    const { q } = req.query;
    if (!q || q.length < 2) return res.json([]);

    const response = await axios.get("https://librivox.org/api/feed/audiobooks/", {
      params: { title: `^${q}`, format: "json", limit: 8 },
      timeout: 7000,
    });

    const raw = response.data?.books;
    const list = Array.isArray(raw) ? raw : [];
    const books = list.map((b) => {
      const authorObj = Array.isArray(b.authors) ? b.authors[0] : null;
      const author = authorObj
        ? [authorObj.first_name, authorObj.last_name].filter(Boolean).join(" ").trim()
        : "Public Domain";
      return {
        id: `lv-${b.id}`,
        title: b.title || "Untitled",
        author: author || "Public Domain",
        year: null,
        duration: b.totaltime || "",
        thumbnail: null,
        url: b.url_librivox || b.url_zip_file || "",
        zipUrl: b.url_zip_file || null,
        source: "librivox",
      };
    });

    res.json(books);
  } catch {
    // LibriVox returns 404 when no titles match — treat as empty list
    res.json([]);
  }
});

// YouTube playlist tracks — fetches metadata without downloading
router.get("/playlist-info", authenticateSession, async (req, res) => {
  try {
    const { url } = req.query;
    if (!url || !validateVideoUrl(url) || !isPlaylistUrl(url)) {
      return res.status(400).json({ error: "Valid YouTube playlist URL required" });
    }
    const allowExplicit =
      isAdultProfile(req.user.profile) ||
      (req.user.role === "parent" && req.query.allowExplicit === "true");
    const tracks = await getPlaylistTracks(url);
    const filtered = applyCleanFilter(tracks, { allowExplicit });
    res.json({
      title: tracks[0]?.playlistTitle || "YouTube Playlist",
      totalCount: tracks.length,
      tracks: filtered,
    });
  } catch {
    res.status(500).json({ error: "Could not load playlist" });
  }
});

// YouTube video info via oEmbed
router.get("/video-info", authenticateSession, async (req, res) => {
  try {
    const { url } = req.query;
    if (!url) return res.status(400).json({ error: "url required" });

    if (!validateVideoUrl(url)) {
      return res.status(400).json({ error: "Invalid video URL" });
    }

    const videoId = url.match(/(?:v=|youtu\.be\/)([^&?/]+)/)?.[1];
    if (!videoId) return res.status(400).json({ error: "Invalid YouTube URL" });

    // Reconstruct a safe URL rather than forwarding the raw user URL
    const safeUrl = `https://www.youtube.com/watch?v=${videoId}`;

    const oEmbed = await axios.get("https://www.youtube.com/oembed", {
      params: { url: safeUrl, format: "json" },
      timeout: 5000,
    });

    res.json({
      id: videoId,
      title: oEmbed.data.title
        .replace(/&quot;/g, '"').replace(/&#39;/g, "'")
        .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">"),
      url: safeUrl,
      thumbnail: `https://img.youtube.com/vi/${videoId}/mqdefault.jpg`,
      duration: "Unknown",
    });
  } catch {
    const videoId = req.query.url?.match(/(?:v=|youtu\.be\/)([^&?/]+)/)?.[1];
    if (videoId) {
      return res.json({
        id: videoId,
        title: "",
        url: `https://www.youtube.com/watch?v=${videoId}`,
        thumbnail: `https://img.youtube.com/vi/${videoId}/mqdefault.jpg`,
        duration: "Unknown",
      });
    }
    res.status(500).json({ error: "Could not fetch video info" });
  }
});

// Request routes
router.post("/requests", authenticateSession, async (req, res) => {
  try {
    const { profile, title, url, type, searchQuery, thumbnail, duration, direct } =
      req.body;

    if (!title || !type || !profile) {
      return res.status(400).json({ error: "Missing required fields" });
    }

    if (!VALID_PROFILES.includes(profile)) {
      return res.status(400).json({ error: "Invalid profile" });
    }

    if (!["music", "audiobook", "video"].includes(type)) {
      return res.status(400).json({ error: "Invalid type" });
    }

    // Non-parents can only submit requests to their own profile
    if (req.user.role !== "parent" && profile !== req.user.profile) {
      return res.status(403).json({ error: "Access denied" });
    }

    const isSelfServeAdult =
      isAdultProfile(profile) &&
      (req.user.role === "parent" || req.user.profile === profile);

    // Videos aren't device-bound — neither player can play them — they just
    // download to the computer. They can't be sourced by hand like an
    // audiobook, so a YouTube link is mandatory.
    if (type === "video" && !url) {
      return res.status(400).json({ error: "Video requests need a YouTube link" });
    }

    const cleanedTitle = cleanTitle(title);

    // Extract artist from "Artist - Title" format
    const dashIdx = cleanedTitle.indexOf(' - ');
    const artist = dashIdx > 0 ? cleanedTitle.substring(0, dashIdx).trim() : null;

    // Validate URL if provided
    if (url && type !== "audiobook" && !validateVideoUrl(url)) {
      return res.status(400).json({ error: "Invalid video URL" });
    }

    // Check for blocked keywords (skipped for adult self-serve profiles like Sebastiano)
    if (!isSelfServeAdult) {
      const blockedKeywords = getBlockedKeywords();
      const titleLower = title.toLowerCase();
      const violations = blockedKeywords.filter((kw) =>
        titleLower.includes(kw.keyword),
      );

      if (violations.length > 0) {
        return res.status(400).json({
          error: "Content blocked",
          violations: violations.map((kw) => kw.keyword),
        });
      }
    }

    // Explicit cuts never enter the kids' libraries unless a parent opts in;
    // adult self-serve profiles (Sebastiano) are unfiltered.
    const allowExplicit =
      isSelfServeAdult ||
      (req.user.role === "parent" && req.body.allowExplicit === true);
    if (!allowExplicit && isExplicitTitle(title)) {
      return res.status(400).json({
        error: "Explicit version blocked",
        explicit: true,
      });
    }

    // Unlabelled music titles get a Jev judgment when TypeSafe is configured —
    // labelled clean cuts pass without the extra round trip.
    if (
      !allowExplicit &&
      type === "music" &&
      typesafeEnabled() &&
      !isCleanTitle(title)
    ) {
      const p = await judgeTitleClean(cleanedTitle);
      if (p !== null && p < cleanThreshold()) {
        return res.status(400).json({
          error: "That doesn't look like the clean version",
          notClean: true,
        });
      }
    }

    let request = createRequest(
      req.user.id,
      profile,
      cleanedTitle,
      url,
      type,
      searchQuery || "",
      thumbnail,
      duration,
      artist,
    );

    // Parents (with direct) and adult self-serve profiles (Sebastiano) auto-approve and download
    if ((direct && req.user.role === "parent") || isSelfServeAdult) {
      request = approveRequest(request.id, req.user.id);
      if (type !== "audiobook") {
        enqueueDownload(request);
      }
    } else if (req.user.role === "child") {
      const who = req.user.display_name || req.user.username;
      const deviceLabel =
        profile === "yoto"
          ? "Cristina's Yoto"
          : profile === "dap"
            ? "Izzy's DAP"
            : "Sebastiano's Denon";
      sendNotification({
        event: "request.created",
        title: `New JamJar request from ${who}`,
        message: `${who} asked for "${cleanedTitle}" (${type}) on ${deviceLabel}.`,
        data: { requestId: request.id, profile, type, title: cleanedTitle, user: who },
      }).catch(() => {});
    }

    // Surface duplicate context so the UI can say "already on the DAP" even though
    // the request was accepted. The request itself is excluded — it's the one
    // being reported on, not a duplicate.
    res.json({
      ...request,
      duplicates: getDuplicateInfo(request.track_key, profile, request.id, type),
    });
  } catch {
    res.status(500).json({ error: "Failed to create request" });
  }
});

// Attach live download progress (in-memory map, fed by the downloader) to any
// row still downloading — fresh page loads and poll fallback see the same
// numbers the SSE 'progress' events push.
function withDownloadProgress(rows) {
  return rows.map((r) =>
    r.status === "downloading"
      ? { ...r, downloadProgress: getProgress(r.id) }
      : r,
  );
}

router.get("/requests", authenticateSession, (req, res) => {
  try {
    if (req.user.role === "parent") {
      res.json(withDownloadProgress(getAllRequests()));
    } else {
      res.json(withDownloadProgress(getRequestsByProfile(req.user.profile)));
    }
  } catch {
    res.status(500).json({ error: "Failed to fetch requests" });
  }
});

router.get(
  "/requests/pending",
  authenticateSession,
  requireParent,
  (req, res) => {
    try {
      res.json(getPendingRequests());
    } catch {
      res.status(500).json({ error: "Failed to fetch pending requests" });
    }
  },
);

router.get(
  "/requests/pending-count",
  authenticateSession,
  requireParent,
  (req, res) => {
    try {
      res.json({ count: getPendingCount() });
    } catch {
      res.status(500).json({ error: "Failed to fetch pending count" });
    }
  },
);

// Rename a request (parent only) — keeps artist + canonical track_key in sync
router.patch(
  "/requests/:id",
  authenticateSession,
  requireParent,
  (req, res) => {
    try {
      const existing = getRequestById(req.params.id);
      if (!existing) return res.status(404).json({ error: "Not found" });
      const rawTitle = typeof req.body?.title === "string" ? req.body.title.trim() : "";
      if (!rawTitle || rawTitle.length > 200) {
        return res.status(400).json({ error: "Title must be 1–200 characters" });
      }
      const cleaned = cleanTitle(rawTitle) || rawTitle;
      const { artist } = splitArtistTitle(cleaned);
      const updated = renameRequest(req.params.id, cleaned, artist);
      res.json(updated);
    } catch {
      res.status(500).json({ error: "Failed to rename request" });
    }
  },
);

// Mark a completed track as synced (copied onto the kid's device) or un-synced
router.post(
  "/requests/:id/synced",
  authenticateSession,
  (req, res) => {
    try {
      const existing = getRequestById(req.params.id);
      if (!existing) return res.status(404).json({ error: "Not found" });
      if (req.user.role !== "parent" && existing.profile !== req.user.profile) {
        return res.status(403).json({ error: "Access denied" });
      }
      if (existing.status !== "completed") {
        return res.status(400).json({ error: "Only completed items can be marked synced" });
      }
      const synced = req.body?.synced !== false;
      const updated = setRequestSynced(req.params.id, synced);
      res.json(updated);
    } catch {
      res.status(500).json({ error: "Failed to update sync status" });
    }
  },
);

router.post(
  "/requests/:id/approve",
  authenticateSession,
  requireParent,
  (req, res) => {
    try {
      const request = approveRequest(req.params.id, req.user.id);
      if (request.type !== "audiobook") {
        enqueueDownload(request);
      }
      res.json(request);
    } catch {
      res.status(500).json({ error: "Failed to approve request" });
    }
  },
);

router.post(
  "/requests/:id/reject",
  authenticateSession,
  requireParent,
  (req, res) => {
    try {
      const { reason } = req.body;
      const request = rejectRequest(req.params.id, reason || "Not specified");
      res.json(request);
    } catch {
      res.status(500).json({ error: "Failed to reject request" });
    }
  },
);

router.post(
  "/requests/:id/mark-uploaded",
  authenticateSession,
  requireParent,
  (req, res) => {
    try {
      const request = getRequestById(req.params.id);
      if (!request) return res.status(404).json({ error: "Not found" });
      if (request.type !== "audiobook")
        return res.status(400).json({ error: "Only audiobook requests can be marked uploaded" });
      const updated = updateRequestStatus(req.params.id, "completed");
      res.json(updated);
    } catch {
      res.status(500).json({ error: "Failed to update request" });
    }
  },
);

// Audiobook file upload — a parent posts the ripped/sourced audio files and
// the request completes just like a download did, so the parts can be fetched
// from the dashboard like anything else.
const AUDIOBOOK_EXTS = new Set([
  "mp3", "m4a", "m4b", "aac", "ogg", "oga", "opus", "flac", "wav", "aax", "mp4",
]);
const UPLOAD_MAX_FILES = 50;
const UPLOAD_MAX_BYTES = 2 * 1024 * 1024 * 1024; // a long book can exceed a GB

function safeFilePart(name) {
  // eslint-disable-next-line no-control-regex -- control chars are illegal in filenames
  return name.replace(/[<>:"/\\|?*\x00-\x1f]/g, "").trim().slice(0, 120);
}

const audiobookUpload = multer({
  storage: multer.diskStorage({
    destination(req, file, cb) {
      const dir = path.join(DOWNLOAD_DIR, req.jamRequest.profile);
      fs.mkdirSync(dir, { recursive: true });
      cb(null, dir);
    },
    filename(req, file, cb) {
      const ext = path.extname(file.originalname).slice(1).toLowerCase();
      if (!AUDIOBOOK_EXTS.has(ext)) {
        return cb(new Error(`Unsupported file type: .${ext}`));
      }
      const dir = path.join(DOWNLOAD_DIR, req.jamRequest.profile);
      const idx = String(++req.uploadIdx).padStart(2, "0");
      const base = safeFilePart(req.jamRequest.title) || "audiobook";
      const orig = safeFilePart(
        path.basename(file.originalname, path.extname(file.originalname)),
      );
      const stem = orig ? `${base} - ${idx} ${orig}` : `${base} - ${idx}`;
      let name = `${stem}.${ext}`;
      for (let n = 2; fs.existsSync(path.join(dir, name)); n++) {
        name = `${stem} (${n}).${ext}`;
      }
      cb(null, name);
    },
  }),
  limits: { fileSize: UPLOAD_MAX_BYTES, files: UPLOAD_MAX_FILES },
});

router.post(
  "/requests/:id/upload",
  authenticateSession,
  requireParent,
  (req, res, next) => {
    const request = getRequestById(req.params.id);
    if (!request) return res.status(404).json({ error: "Not found" });
    if (request.type !== "audiobook") {
      return res
        .status(400)
        .json({ error: "Only audiobook requests take file uploads" });
    }
    req.jamRequest = request;
    req.uploadIdx = 0;
    next();
  },
  (req, res, next) =>
    audiobookUpload.array("files", UPLOAD_MAX_FILES)(req, res, (err) => {
      if (!err) return next();
      // A rejected or oversized file can leave earlier parts already on disk.
      for (const f of req.files || []) {
        try {
          fs.unlinkSync(f.path);
        } catch {}
      }
      const message =
        err instanceof multer.MulterError && err.code === "LIMIT_FILE_SIZE"
          ? "File too large — split the audiobook into smaller parts"
          : err.message || "Upload failed";
      res.status(400).json({ error: message });
    }),
  (req, res) => {
    const uploaded = req.files || [];
    if (uploaded.length === 0) {
      return res.status(400).json({ error: "Attach at least one audio file" });
    }
    try {
      // Replace files from any earlier upload so re-uploads don't pile up.
      const prev = Array.isArray(req.jamRequest.files)
        ? req.jamRequest.files
        : JSON.parse(req.jamRequest.files || "[]");
      for (const f of prev) {
        try {
          fs.unlinkSync(path.join(DOWNLOAD_DIR, f.profile, f.name));
        } catch {}
      }
      const files = uploaded.map((f) => ({
        profile: req.jamRequest.profile,
        name: f.filename,
        size: f.size,
      }));
      res.json(markUploadedWithFiles(req.jamRequest.id, files));
    } catch (err) {
      for (const f of uploaded) {
        try {
          fs.unlinkSync(f.path);
        } catch {}
      }
      logger.error("audiobook upload failed", {
        requestId: req.jamRequest.id,
        error: err.message,
      });
      res.status(500).json({ error: "Failed to save upload" });
    }
  },
);

// DELETE a request — covers both "cancel" (active states) and "delete" (terminal)
// semantics. Parents can act on any request; children can only act on their own.
// Also removes the underlying download file from disk if present, so completed
// records don't leave orphaned MP3s behind.
router.delete(
  "/requests/:id",
  authenticateSession,
  (req, res) => {
    try {
      const existing = getRequestById(req.params.id);
      if (!existing) return res.status(404).json({ error: "Not found" });

      if (req.user.role !== "parent" && existing.user_id !== req.user.id) {
        return res
          .status(403)
          .json({ error: "You can only cancel your own requests" });
      }

      // Every stored file goes: file_path covers the first part, the files
      // JSON lists any extra audiobook parts uploaded alongside it.
      const storedFiles = [existing.file_path];
      try {
        const extras = Array.isArray(existing.files)
          ? existing.files
          : JSON.parse(existing.files || "[]");
        for (const f of extras) {
          storedFiles.push(`/api/downloads/${f.profile}/${f.name}`);
        }
      } catch {}
      for (const stored of new Set(storedFiles.filter(Boolean))) {
        const filePath = path.join(
          DOWNLOAD_DIR,
          stored.replace("/api/downloads/", ""),
        );
        if (fs.existsSync(filePath)) {
          try {
            fs.unlinkSync(filePath);
          } catch (err) {
            logger.error("failed to delete file on request delete", { error: err.message });
          }
        }
      }

      deleteRequest(req.params.id);
      res.json({ success: true });
    } catch {
      res.status(500).json({ error: "Failed to delete request" });
    }
  },
);

// Retry a failed or dummy-file completed download (parent, or adult self-serve owner)
router.post(
  "/requests/:id/retry",
  authenticateSession,
  (req, res) => {
    try {
      const existing = getRequestById(req.params.id);
      if (!existing) return res.status(404).json({ error: "Not found" });
      const canRetry =
        req.user.role === "parent" ||
        (isAdultProfile(req.user.profile) && existing.profile === req.user.profile);
      if (!canRetry) {
        return res.status(403).json({ error: "Parent access required" });
      }
      if (existing.type === "audiobook") {
        return res.status(400).json({ error: "Audiobooks cannot be retried" });
      }

      // Delete old dummy/corrupt file if it exists on disk
      if (existing.file_path) {
        const filePath = path.join(
          DOWNLOAD_DIR,
          existing.file_path.replace("/api/downloads/", "")
        );
        if (fs.existsSync(filePath)) {
          const stat = fs.statSync(filePath);
          // Remove if it's tiny (dummy) or on explicit retry request
          if (stat.size < 1024 || req.body.force) {
            fs.unlinkSync(filePath);
          }
        }
      }

      const request = resetRequestForRetry(req.params.id);
      enqueueDownload(request);
      res.json(request);
    } catch (err) {
      res.status(500).json({ error: "Failed to retry download" });
    }
  },
);

// Bulk retry all failed and dummy/missing completed tracks (parent only)
router.post(
  "/requests/retry-all-dummy",
  authenticateSession,
  requireParent,
  (req, res) => {
    try {
      const all = getAllRequests();
      const toRetry = all.filter((r) => {
        if (r.type === "audiobook") return false;
        if (r.status === "failed") return true;
        if (r.status !== "completed") return false;
        if (!r.file_path) return false;
        const filePath = path.join(DOWNLOAD_DIR, r.file_path.replace("/api/downloads/", ""));
        if (!fs.existsSync(filePath)) return true;
        const stat = fs.statSync(filePath);
        return stat.size < 1024; // dummy file
      });

      toRetry.forEach((r) => {
        // Remove dummy file if present
        if (r.file_path) {
          const filePath = path.join(DOWNLOAD_DIR, r.file_path.replace("/api/downloads/", ""));
          if (fs.existsSync(filePath)) {
            try { fs.unlinkSync(filePath); } catch {}
          }
        }
        const updated = resetRequestForRetry(r.id);
        enqueueDownload(updated);
      });

      res.json({
        queued: toRetry.length,
        titles: toRetry.map((r) => r.title),
        queue: queueStatus(),
      });
    } catch {
      res.status(500).json({ error: "Failed to retry downloads" });
    }
  },
);

// Per-device duplicate check — same canonical key on this device, the other
// device, or still in flight for this one.
router.get("/requests/check-duplicate", authenticateSession, (req, res) => {
  try {
    const { title } = req.query;
    const profile = VALID_PROFILES.includes(req.query.profile)
      ? req.query.profile
      : req.user.profile;
    const type = ["music", "audiobook", "video"].includes(req.query.type)
      ? req.query.type
      : null;
    if (!title || !profile) {
      return res.json({ count: 0, sameProfile: 0, otherProfile: 0, inFlight: 0 });
    }
    res.json(getDuplicateInfo(trackKey(title), profile, null, type));
  } catch {
    res.status(500).json({ error: "Failed to check duplicate" });
  }
});

// List distinct artists for filter dropdown
router.get("/library/artists", authenticateSession, (req, res) => {
  try {
    const { profile } = req.query;
    res.json(getArtists(profile || null));
  } catch {
    res.status(500).json({ error: "Failed to fetch artists" });
  }
});

// "Sister's picks" — completed tracks on the other device that aren't yet on
// the target profile, so kids can browse and request them in one tap.
router.get("/library/family", authenticateSession, (req, res) => {
  try {
    const targetProfile =
      req.user.role === "parent" && VALID_PROFILES.includes(req.query.profile)
        ? req.query.profile
        : req.user.profile;
    if (!targetProfile) return res.json([]);
    res.json(getFamilyLibrary(targetProfile));
  } catch {
    res.status(500).json({ error: "Failed to fetch family library" });
  }
});

function settingsPayload(webhookUrl) {
  return {
    webhookUrl,
    envWebhookConfigured: Boolean(process.env.WEBHOOK_URL),
    ...getResendStatus(),
  };
}

// Family settings (parent only) — notification webhook URL + Resend status
router.get("/settings", authenticateSession, requireParent, (req, res) => {
  try {
    res.json(settingsPayload(getSetting("webhook_url") || ""));
  } catch {
    res.status(500).json({ error: "Failed to load settings" });
  }
});

router.patch("/settings", authenticateSession, requireParent, (req, res) => {
  try {
    const raw = typeof req.body?.webhookUrl === "string" ? req.body.webhookUrl.trim() : "";
    if (raw && !isValidWebhookUrl(raw)) {
      return res.status(400).json({ error: "Webhook URL must start with http:// or https://" });
    }
    setSetting("webhook_url", raw);
    res.json(settingsPayload(raw));
  } catch {
    res.status(500).json({ error: "Failed to save settings" });
  }
});

router.post("/settings/webhook/test", authenticateSession, requireParent, async (req, res) => {
  try {
    const url = typeof req.body?.webhookUrl === "string" && req.body.webhookUrl.trim()
      ? req.body.webhookUrl.trim()
      : getWebhookUrl();
    if (!isValidWebhookUrl(url)) {
      return res.status(400).json({ error: "Enter a valid http:// or https:// webhook URL first" });
    }
    const result = await sendWebhookNotification(
      {
        event: "webhook.test",
        title: "JamJar test notification",
        message: "Notifications are connected — you'll get a ping when a kid asks for a song or book.",
      },
      url,
    );
    if (!result.sent) {
      return res.status(502).json({ error: result.error || "Webhook did not respond" });
    }
    res.json({ success: true });
  } catch {
    res.status(500).json({ error: "Test failed" });
  }
});

router.post("/settings/email/test", authenticateSession, requireParent, async (req, res) => {
  try {
    if (!isResendConfigured()) {
      return res.status(400).json({
        error: "Set RESEND_API_KEY, NOTIFY_EMAIL, and RESEND_FROM on the server first",
      });
    }
    const result = await sendEmailNotification({
      event: "email.test",
      title: "JamJar test email",
      message: "Email notifications are connected — you'll get a message when a kid asks for a song or book.",
    });
    if (!result.sent) {
      return res.status(502).json({ error: result.error || "Resend did not accept the test email" });
    }
    res.json({ success: true });
  } catch {
    res.status(500).json({ error: "Test failed" });
  }
});

// Analytics route (parent only)
router.get("/analytics", authenticateSession, requireParent, (req, res) => {
  try {
    res.json(getAnalytics());
  } catch {
    res.status(500).json({ error: "Failed to fetch analytics" });
  }
});

// Blocked keywords
router.get(
  "/blocked-keywords",
  authenticateSession,
  requireParent,
  (req, res) => {
    try {
      res.json(getBlockedKeywords());
    } catch {
      res.status(500).json({ error: "Failed to fetch blocked keywords" });
    }
  },
);

router.post(
  "/blocked-keywords",
  authenticateSession,
  requireParent,
  (req, res) => {
    try {
      const { keyword } = req.body;
      if (!keyword || typeof keyword !== "string") {
        return res.status(400).json({ error: "Invalid keyword" });
      }
      addBlockedKeyword(keyword, req.user.id);
      res.json({ success: true });
    } catch {
      res.status(500).json({ error: "Failed to add keyword" });
    }
  },
);

router.delete(
  "/blocked-keywords/:id",
  authenticateSession,
  requireParent,
  (req, res) => {
    try {
      removeBlockedKeyword(req.params.id);
      res.json({ success: true });
    } catch {
      res.status(500).json({ error: "Failed to remove keyword" });
    }
  },
);

// Child account management (parent only)
const PIN_PATTERN = /^\d{4,8}$/;
const USERNAME_PATTERN = /^[a-z0-9_-]{2,20}$/;
const MAX_DISPLAY_NAME = 40;
const MAX_AVATAR = 8;

function readProfileFields({ displayName, avatarEmoji }) {
  const name = typeof displayName === "string" ? displayName.trim() : null;
  const emoji = typeof avatarEmoji === "string" ? avatarEmoji.trim() : null;
  if (name && [...name].length > MAX_DISPLAY_NAME) {
    return { error: `Display name must be ${MAX_DISPLAY_NAME} characters or fewer` };
  }
  if (emoji && [...emoji].length > MAX_AVATAR) {
    return { error: "Avatar must be a single emoji" };
  }
  return { displayName: name || null, avatarEmoji: emoji || null };
}

router.get("/users", authenticateSession, requireParent, (req, res) => {
  try {
    res.json(
      listUsers().map((u) => ({ ...u, request_count: countRequestsByUser(u.id) })),
    );
  } catch {
    res.status(500).json({ error: "Failed to fetch users" });
  }
});

router.post("/users", authenticateSession, requireParent, (req, res) => {
  try {
    const { username, pin, profile, displayName, avatarEmoji } = req.body || {};
    const name = typeof username === "string" ? username.trim().toLowerCase() : "";
    if (!USERNAME_PATTERN.test(name)) {
      return res.status(400).json({
        error: "Username must be 2-20 characters: letters, numbers, - or _",
      });
    }
    if (!PIN_PATTERN.test(pin || "")) {
      return res.status(400).json({ error: "PIN must be 4–8 digits" });
    }
    if (!VALID_PROFILES.includes(profile)) {
      return res.status(400).json({ error: "Profile must be yoto, dap, or sebastiano" });
    }
    if (getUserByUsername(name)) {
      return res.status(409).json({ error: "That username is taken" });
    }
    const fields = readProfileFields({ displayName, avatarEmoji });
    if (fields.error) return res.status(400).json({ error: fields.error });
    const user = createUser(
      name,
      pin,
      "child",
      profile,
      fields.displayName || name,
      fields.avatarEmoji || "🎵",
    );
    logger.info("child account created", { by: req.user.id, userId: user.id });
    res.status(201).json(user);
  } catch {
    res.status(500).json({ error: "Failed to create user" });
  }
});

router.patch("/users/:id", authenticateSession, requireParent, (req, res) => {
  try {
    const fields = readProfileFields(req.body || {});
    if (fields.error) return res.status(400).json({ error: fields.error });
    const updated = updateUser(req.params.id, fields);
    if (!updated) return res.status(404).json({ error: "User not found" });
    res.json(updated);
  } catch {
    res.status(500).json({ error: "Failed to update user" });
  }
});

// Rotating a PIN signs that account out everywhere
router.post("/users/:id/pin", authenticateSession, requireParent, (req, res) => {
  try {
    const { pin } = req.body || {};
    if (!PIN_PATTERN.test(pin || "")) {
      return res.status(400).json({ error: "PIN must be 4–8 digits" });
    }
    const updated = updateUserPin(req.params.id, pin);
    if (!updated) return res.status(404).json({ error: "User not found" });
    logger.info("pin rotated", { by: req.user.id, userId: req.params.id });
    res.json({ success: true });
  } catch {
    res.status(500).json({ error: "Failed to update PIN" });
  }
});

router.delete("/users/:id", authenticateSession, requireParent, (req, res) => {
  try {
    const target = getUserById(req.params.id);
    if (!target) return res.status(404).json({ error: "User not found" });
    if (target.role === "parent") {
      return res.status(400).json({ error: "Parent accounts can't be deleted here" });
    }
    if (countRequestsByUser(target.id) > 0) {
      return res.status(409).json({
        error: "This child still has requests — delete those first",
      });
    }
    deleteUser(target.id);
    logger.info("child account deleted", { by: req.user.id, userId: target.id });
    res.json({ success: true });
  } catch {
    res.status(500).json({ error: "Failed to delete user" });
  }
});

// Proxy + disk-cache allowlisted thumbnail hosts. <img> sends the session
// cookie same-origin, so this rides normal auth.
router.get("/thumb", authenticateSession, async (req, res) => {
  try {
    const raw = req.query.u;
    if (typeof raw !== "string" || raw.length > 500) {
      return res.status(400).json({ error: "Invalid thumbnail URL" });
    }
    let parsed;
    try {
      parsed = new URL(raw);
    } catch {
      return res.status(400).json({ error: "Invalid thumbnail URL" });
    }
    if (parsed.protocol !== "https:" || !THUMB_HOSTS.has(parsed.hostname)) {
      return res.status(400).json({ error: "Host not allowed" });
    }

    const key = createHash("sha256").update(raw).digest("hex").slice(0, 32);
    fs.mkdirSync(THUMB_DIR, { recursive: true });
    const cached = fs
      .readdirSync(THUMB_DIR)
      .find((f) => f.startsWith(`${key}.`));
    if (cached) {
      res.set("Cache-Control", "public, max-age=604800, immutable");
      return res.sendFile(path.join(THUMB_DIR, cached));
    }

    const upstream = await axios.get(raw, {
      responseType: "arraybuffer",
      timeout: 8000,
      maxContentLength: 5 * 1024 * 1024,
    });
    const type = (upstream.headers["content-type"] || "").split(";")[0].trim();
    const ext = THUMB_TYPES[type];
    if (!ext || !upstream.data?.length) {
      return res.status(502).json({ error: "Upstream response was not an image" });
    }

    fs.writeFileSync(path.join(THUMB_DIR, key + ext), upstream.data);
    res.set("Cache-Control", "public, max-age=604800, immutable");
    res.type(type).send(upstream.data);
  } catch {
    res.status(502).json({ error: "Thumbnail unavailable" });
  }
});

// Mints the short-lived media credential. The httpOnly cookie lets <audio>
// and EventSource authenticate silently; the JSON token remains for
// non-browser clients that can't carry cookies.
router.post("/access-token", authenticateSession, (req, res) => {
  const token = signAccessToken(req.user);
  res.cookie(MEDIA_COOKIE, token, {
    ...cookieOptions(true),
    maxAge: accessTokenTtl * 1000,
  });
  res.json({ token, expiresIn: accessTokenTtl });
});

// Full health report for the logged-in parent; the public /api/health route
// in health.js deliberately exposes only liveness.
router.get("/health/details", authenticateSession, requireParent, (req, res) => {
  const details = healthDetails();
  res.status(details.status === "ok" ? 200 : 503).json(details);
});

// Server-sent request updates, replacing dashboard polling. Auth comes from
// the jj_media cookie — tokens in URLs end up in proxy access logs.
router.get("/events", (req, res) => {
  const user = resolveUser(req);
  if (!user) return res.status(401).json({ error: "Not authenticated" });

  res.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
  });
  res.write("retry: 5000\n\n");

  const onChange = (change) => {
    // Children only hear about their own profile — progress events carry the
    // profile at top level since they don't ship a full request body.
    const changeProfile = change.request?.profile ?? change.profile;
    if (user.role !== "parent" && changeProfile !== user.profile) return;
    res.write(`event: request\ndata: ${JSON.stringify(change)}\n\n`);
  };
  requestEvents.on("change", onChange);

  // Comment frames keep proxies from closing an idle stream
  const keepAlive = setInterval(() => res.write(": ping\n\n"), 25000);

  req.on("close", () => {
    clearInterval(keepAlive);
    requestEvents.off("change", onChange);
  });
});

// Media stream — session header or signed token, range request support.
// Content-Type follows the stored file so video requests preview as video.
const STREAM_TYPES = {
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  m4b: "audio/mp4",
  mp4: "video/mp4",
  m4v: "video/mp4",
  mpg: "video/mpeg",
  mpeg: "video/mpeg",
};
router.get("/stream/:profile/:filename", (req, res) => {
  const session = resolveUser(req);
  if (!session) return res.status(401).json({ error: "Not authenticated" });

  const { profile, filename } = req.params;
  if (!VALID_PROFILES.includes(profile)) {
    return res.status(400).json({ error: "Invalid profile" });
  }

  // Non-parents can only stream their own profile
  if (session.role !== "parent" && session.profile !== profile) {
    return res.status(403).json({ error: "Access denied" });
  }

  const safeName = path.basename(filename);
  // Reject any path traversal attempts
  if (safeName !== filename || safeName.includes("..")) {
    return res.status(400).json({ error: "Invalid filename" });
  }

  const filePath = path.join(DOWNLOAD_DIR, profile, safeName);
  // Ensure resolved path is inside the expected directory
  const resolved = path.resolve(filePath);
  const allowed = path.resolve(path.join(DOWNLOAD_DIR, profile));
  if (!resolved.startsWith(allowed + path.sep) && resolved !== allowed) {
    return res.status(400).json({ error: "Invalid filename" });
  }

  if (!fs.existsSync(filePath)) {
    return res.status(404).json({ error: "File not found" });
  }

  const stat = fs.statSync(filePath);
  const range = req.headers.range;
  const contentType =
    STREAM_TYPES[path.extname(safeName).slice(1).toLowerCase()] ??
    "application/octet-stream";

  if (range) {
    const [startStr, endStr] = range.replace(/bytes=/, "").split("-");
    const startRaw = parseInt(startStr, 10);
    const endRaw = endStr ? parseInt(endStr, 10) : stat.size - 1;

    if (isNaN(startRaw) || isNaN(endRaw) || startRaw < 0 || endRaw >= stat.size || startRaw > endRaw) {
      res.status(416).set("Content-Range", `bytes */${stat.size}`).end();
      return;
    }

    const start = startRaw;
    const end = Math.min(endRaw, stat.size - 1);
    const chunksize = end - start + 1;

    res.writeHead(206, {
      "Content-Range": `bytes ${start}-${end}/${stat.size}`,
      "Accept-Ranges": "bytes",
      "Content-Length": chunksize,
      "Content-Type": contentType,
    });
    fs.createReadStream(filePath, { start, end }).pipe(res);
  } else {
    res.writeHead(200, {
      "Content-Length": stat.size,
      "Content-Type": contentType,
      "Accept-Ranges": "bytes",
    });
    fs.createReadStream(filePath).pipe(res);
  }
});

// Download files (authenticated)
router.get("/downloads/:profile/:filename", authenticateSession, (req, res) => {
  try {
    const { profile, filename } = req.params;
    if (!VALID_PROFILES.includes(profile)) {
      return res.status(400).json({ error: "Invalid profile" });
    }

    // Non-parents can only download their own profile
    if (req.user.role !== "parent" && req.user.profile !== profile) {
      return res.status(403).json({ error: "Access denied" });
    }

    const safeName = path.basename(filename);
    if (safeName !== filename || safeName.includes("..")) {
      return res.status(400).json({ error: "Invalid filename" });
    }

    const filePath = path.join(DOWNLOAD_DIR, profile, safeName);
    const resolved = path.resolve(filePath);
    const allowed = path.resolve(path.join(DOWNLOAD_DIR, profile));
    if (!resolved.startsWith(allowed + path.sep) && resolved !== allowed) {
      return res.status(400).json({ error: "Invalid filename" });
    }

    if (!fs.existsSync(filePath)) {
      return res.status(404).json({ error: "File not found" });
    }
    res.download(filePath, safeName);
  } catch {
    res.status(500).json({ error: "Download failed" });
  }
});

// Resolve real existing disk files belonging to a completed request
function resolveRequestFiles(request) {
  const refs = [];
  if (Array.isArray(request.files) && request.files.length > 0) {
    for (const f of request.files) {
      if (f?.profile && f?.name) {
        refs.push({ profile: f.profile, name: path.basename(f.name) });
      }
    }
  } else if (request.file_path && request.file_path.startsWith("/api/downloads/")) {
    const rel = request.file_path.replace("/api/downloads/", "");
    const slash = rel.indexOf("/");
    if (slash > 0) {
      refs.push({
        profile: rel.slice(0, slash),
        name: path.basename(rel.slice(slash + 1)),
      });
    }
  }
  const resolved = [];
  for (const r of refs) {
    if (!VALID_PROFILES.includes(r.profile)) continue;
    const allowed = path.resolve(path.join(DOWNLOAD_DIR, r.profile));
    const full = path.resolve(path.join(allowed, r.name));
    if (!full.startsWith(allowed + path.sep)) continue;
    if (fs.existsSync(full)) {
      resolved.push({ name: r.name, filePath: full });
    }
  }
  return resolved;
}

// Read cached cover art (or fetch if allowlisted) for bundling cover.jpg into DAP zips
async function getCoverBuffer(thumbnailUrl) {
  if (!thumbnailUrl || typeof thumbnailUrl !== "string") return null;
  try {
    const parsed = new URL(thumbnailUrl);
    if (parsed.protocol !== "https:" || !THUMB_HOSTS.has(parsed.hostname)) return null;
    const key = createHash("sha256").update(thumbnailUrl).digest("hex").slice(0, 32);
    if (fs.existsSync(THUMB_DIR)) {
      const cached = fs.readdirSync(THUMB_DIR).find((f) => f.startsWith(`${key}.`));
      if (cached) return fs.readFileSync(path.join(THUMB_DIR, cached));
    }
    const upstream = await axios.get(thumbnailUrl, {
      responseType: "arraybuffer",
      timeout: 4000,
      maxContentLength: 2 * 1024 * 1024,
    });
    const type = (upstream.headers["content-type"] || "").split(";")[0].trim();
    const ext = THUMB_TYPES[type];
    if (!ext || !upstream.data?.length) return null;
    fs.mkdirSync(THUMB_DIR, { recursive: true });
    const buf = Buffer.from(upstream.data);
    fs.writeFileSync(path.join(THUMB_DIR, key + ext), buf);
    return buf;
  } catch {
    return null;
  }
}

async function buildBundleEntries(requests) {
  const entries = [];
  const coverAddedDirs = new Set();

  for (const r of requests) {
    const files = resolveRequestFiles(r);
    if (files.length === 0) continue;

    const organizeFolders = r.profile === "dap" || r.profile === "sebastiano";
    const safeTitle = safeFilePart(r.title) || "Track";
    const safeArtist = safeFilePart(r.artist || splitArtistTitle(r.title).artist || "");

    let folder = "";
    if (organizeFolders) {
      if (r.type === "audiobook") {
        folder = `Audiobooks/${safeTitle}`;
      } else if (r.type === "video") {
        folder = "Videos";
      } else {
        folder = safeArtist ? `Music/${safeArtist}` : "Music";
      }
    } else if (r.type === "audiobook" && files.length > 1) {
      folder = safeTitle;
    }

    for (const f of files) {
      entries.push({
        name: folder ? `${folder}/${f.name}` : f.name,
        filePath: f.filePath,
      });
    }

    // Bundle cover.jpg into DAP folders (for Rockbox PictureFlow) & multi-part audiobooks
    if (
      r.thumbnail &&
      folder &&
      r.profile !== "sebastiano" &&
      !coverAddedDirs.has(folder.toLowerCase()) &&
      r.type !== "video"
    ) {
      const cover = await getCoverBuffer(r.thumbnail);
      if (cover) {
        entries.push({ name: `${folder}/cover.jpg`, buffer: cover });
        coverAddedDirs.add(folder.toLowerCase());
      }
    }
  }
  return entries;
}

// Single-request ZIP bundle (ideal for multi-part audiobooks or DAP track + cover.jpg)
router.get("/requests/:id/bundle", authenticateSession, async (req, res) => {
  try {
    const request = getRequestById(req.params.id);
    if (!request) return res.status(404).json({ error: "Request not found" });
    if (req.user.role !== "parent" && request.profile !== req.user.profile) {
      return res.status(403).json({ error: "Access denied" });
    }
    if (request.status !== "completed") {
      return res.status(400).json({ error: "Request is not ready yet" });
    }

    const entries = await buildBundleEntries([request]);
    if (entries.length === 0) {
      return res.status(404).json({ error: "No files found on server" });
    }

    const zipName = `${safeFilePart(request.title) || "jamjar-download"}.zip`;
    res.setHeader("Content-Type", "application/zip");
    res.setHeader("Content-Disposition", `attachment; filename="${zipName.replace(/"/g, "")}"`);
    await streamZip(entries, res);
  } catch (err) {
    logger.error("bundle download failed", { error: err.message });
    if (!res.headersSent) res.status(500).json({ error: "Bundle download failed" });
  }
});

// Multi-request ZIP bundle — grab all selected or newly ready tracks in one click
router.post("/downloads/bundle", authenticateSession, async (req, res) => {
  try {
    const ids = Array.isArray(req.body?.ids) ? req.body.ids.slice(0, 100) : [];
    if (ids.length === 0) {
      return res.status(400).json({ error: "Select at least one track" });
    }

    const rows = ids
      .map((id) => (typeof id === "string" ? getRequestById(id) : null))
      .filter((r) => {
        if (!r || r.status !== "completed") return false;
        if (req.user.role !== "parent" && r.profile !== req.user.profile) return false;
        return true;
      });

    const entries = await buildBundleEntries(rows);
    if (entries.length === 0) {
      return res.status(404).json({ error: "No downloadable files found" });
    }

    const label =
      req.user.profile === "dap"
        ? "jamjar-dap"
        : req.user.profile === "yoto"
          ? "jamjar-yoto"
          : req.user.profile === "sebastiano"
            ? "jamjar-sebastiano"
            : "jamjar-bundle";
    const dateStamp = new Date().toISOString().slice(0, 10);
    const zipName = `${label}-${dateStamp}.zip`;
    res.setHeader("Content-Type", "application/zip");
    res.setHeader("Content-Disposition", `attachment; filename="${zipName}"`);
    await streamZip(entries, res);
  } catch (err) {
    logger.error("batch bundle failed", { error: err.message });
    if (!res.headersSent) res.status(500).json({ error: "Bundle download failed" });
  }
});

// Get request status — enforce ownership
router.get("/requests/:id/status", authenticateSession, (req, res) => {
  try {
    const request = getRequestById(req.params.id);
    if (!request) {
      return res.status(404).json({ error: "Request not found" });
    }

    // Children can only see their own profile's requests
    if (req.user.role !== "parent" && request.profile !== req.user.profile) {
      return res.status(404).json({ error: "Request not found" });
    }

    res.json({
      status: request.status,
      download_url: request.file_path,
      error_message: request.error_message,
    });
  } catch {
    res.status(500).json({ error: "Failed to fetch status" });
  }
});

export default router;
