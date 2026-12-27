import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { updateRequestStatus, findCompletedTrackFile } from "./database.js";
import { createYtDlp, baseArgs, YTDLP_BIN } from "./ytdlp.js";
import {
  reportProgress,
  clearProgress,
} from "./downloadProgress.js";
import {
  cleanBaseName,
  normalizeTitle,
  splitArtistTitle,
  uniqueFileName,
} from "./trackIdentity.js";
import logger from "./logger.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DOWNLOAD_DIR =
  process.env.DOWNLOAD_DIR || path.join(__dirname, "../downloads");

for (const profileDir of ["yoto", "dap", "sebastiano"]) {
  const dir = path.join(DOWNLOAD_DIR, profileDir);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

// ID3 tag values are cosmetic — strip quotes/backslashes so they survive
// yt-dlp's shlex parsing of postprocessor-args, then quote for safety.
const tagSafe = (s) => (s || "").replace(/["'`\\$]/g, "").trim();

function metadataArgs(request) {
  const cleaned = normalizeTitle(request.title, request.title || "");
  const { artist, trackTitle } = splitArtistTitle(cleaned);
  const artistTag = tagSafe(request.artist || artist);
  const args = [`-metadata "title=${tagSafe(trackTitle || cleaned)}"`];
  if (artistTag) args.push(`-metadata "artist=${artistTag}"`);
  return args.join(" ");
}

// yt-dlp "ETA 12:34" strings → seconds, so the UI can format one shape.
function etaSeconds(eta) {
  if (!eta) return null;
  const parts = String(eta).split(":").map(Number);
  if (parts.some((n) => !Number.isFinite(n))) return null;
  return parts.reduce((acc, n) => acc * 60 + n, 0);
}

// yt-dlp-wrap's exec() spawns and parses [download] lines into 'progress'
// events { percent, totalSize, currentSpeed, eta } — --newline keeps each
// update on its own line so the parser sees them.
function runYtDlp(args, onProgress) {
  const emitter = createYtDlp().exec(args);
  return new Promise((resolve, reject) => {
    if (onProgress) emitter.on("progress", onProgress);
    emitter.on("close", resolve);
    emitter.on("error", reject);
  });
}

async function downloadAudio(request, outputDir, fileName, profile) {
  const isYoto = profile === "yoto";
  const isDenon = profile === "sebastiano";
  const outputFile = path.join(
    outputDir,
    fileName.replace(/\.mp3$/, ".%(ext)s"),
  );

  // Build CLI args array — yt-dlp-wrap.exec() takes string[], not an options object
  const args = [
    request.url,
    "-f", "bestaudio/best",
    "-x",
    "--audio-format", "mp3",
    "--audio-quality", isYoto ? "5" : "0",
    "-o", outputFile,
    "--no-playlist",
    "--newline",
    ...baseArgs(),
  ];

  const meta = metadataArgs(request);
  if (isYoto) {
    // CBR 128kbps, 44.1kHz stereo, clean ID3v2.3 tags — Yoto player compatibility
    args.push(
      "--postprocessor-args",
      `ffmpeg:-b:a 128k -ar 44100 -ac 2 -id3v2_version 3 -write_id3v1 1 ${meta}`,
    );
  } else if (isDenon) {
    // Denon RCD-M39DAB: CBR 320kbps, 44.1kHz stereo, ID3v2.3 + ID3v1, no embedded
    // cover art (the 2-line fluorescent display doesn't show art, and CBR avoids
    // VBR track-time quirks on older Denon USB firmware).
    args.push(
      "--postprocessor-args",
      `ffmpeg:-b:a 320k -ar 44100 -ac 2 -id3v2_version 3 -write_id3v1 1 ${meta}`,
    );
  } else {
    // Best-quality MP3 with embedded cover art + ID3v2.3/ID3v1 tags for Rockbox DAP
    args.push(
      "--embed-thumbnail",
      "--postprocessor-args",
      `ffmpeg:-id3v2_version 3 -write_id3v1 1 ${meta}`,
    );
  }

  logger.info("yt-dlp invoked", { bin: YTDLP_BIN, url: request.url });
  await runYtDlp(args, (p) =>
    reportProgress(
      request.id,
      request.profile,
      "downloading",
      p.percent,
      etaSeconds(p.eta),
    ),
  );
}

// Videos are for the computer, not either player — neither can play them —
// so the file ships in whatever container yt-dlp fetches (mp4 preferred, up
// to 720p to keep files reasonable). Returns the final filename, since the
// extension isn't known until the download lands.
async function downloadVideo(request, outputDir) {
  const srcBase = cleanBaseName(request.title);
  const srcPattern = path.join(outputDir, `${srcBase}.%(ext)s`);

  const args = [
    request.url,
    "-f", "bv*[height<=720]+ba/b[height<=720]/bv*+ba/b",
    "-S", "ext:mp4:mp4v>h264:vp9",
    "-o", srcPattern,
    "--no-playlist",
    "--newline",
    ...baseArgs(),
  ];

  logger.info("yt-dlp invoked (video)", { bin: YTDLP_BIN, url: request.url });
  await runYtDlp(args, (p) =>
    reportProgress(
      request.id,
      request.profile,
      "downloading",
      p.percent,
      etaSeconds(p.eta),
    ),
  );

  // yt-dlp resolves %(ext)s itself — find whatever container it landed in
  const downloaded = fs
    .readdirSync(outputDir)
    .find((f) => f.startsWith(`${srcBase}.`));
  if (!downloaded) {
    throw new Error("Downloaded video not found after yt-dlp completed");
  }
  const ext = path.extname(downloaded).slice(1);
  const fileName = uniqueFileName(outputDir, srcBase, ext);
  fs.renameSync(
    path.join(outputDir, downloaded),
    path.join(outputDir, fileName),
  );
  return fileName;
}

export async function downloadAndUpload(request) {
  try {
    updateRequestStatus(request.id, "downloading");
    logger.info("download started", { requestId: request.id, title: request.title });

    const isVideo = request.type === "video";

    // Same track already in this device's library → point at the existing file
    // instead of downloading a second copy. Cross-device dupes still download —
    // yoto (128k CBR), dap (V0 + cover art), and sebastiano (320k CBR for Denon)
    // are different encodings, and a music MP3 can't stand in for a video request.
    const sibling = findCompletedTrackFile(
      request.track_key,
      request.profile,
      request.type,
    );
    if (sibling?.file_path) {
      const siblingPath = path.join(
        DOWNLOAD_DIR,
        sibling.file_path.replace("/api/downloads/", ""),
      );
      if (fs.existsSync(siblingPath)) {
        const size = sibling.file_size_bytes ?? fs.statSync(siblingPath).size;
        updateRequestStatus(request.id, "completed", null, sibling.file_path, size);
        logger.info("reused existing file for duplicate track", {
          requestId: request.id,
          title: request.title,
          file: sibling.file_path,
        });
        return;
      }
    }

    const outputDir = path.join(DOWNLOAD_DIR, request.profile);
    if (!fs.existsSync(outputDir)) fs.mkdirSync(outputDir, { recursive: true });

    // Library naming: "Artist - Title.<ext>", numbered on collision. For
    // video the container isn't known until yt-dlp lands, so the download
    // function names the final file itself.
    let fileName;
    if (isVideo) {
      fileName = await downloadVideo(request, outputDir);
    } else {
      fileName = uniqueFileName(outputDir, cleanBaseName(request.title), "mp3");
      await downloadAudio(request, outputDir, fileName, request.profile);
    }

    // We chose the name up front — verify it rather than guessing from a listing
    const filePath = path.join(outputDir, fileName);
    if (!fs.existsSync(filePath)) {
      throw new Error("Downloaded file not found after yt-dlp completed");
    }

    // Reject suspiciously small files (dummy/corrupt downloads)
    const stat = fs.statSync(filePath);
    if (stat.size < 1024) {
      fs.unlinkSync(filePath);
      throw new Error("Downloaded file is too small — likely a corrupt or blocked video");
    }

    const downloadUrl = `/api/downloads/${request.profile}/${fileName}`;
    updateRequestStatus(request.id, "completed", null, downloadUrl, stat.size);
    logger.info("download complete", {
      requestId: request.id,
      title: request.title,
      kilobytes: Math.round(stat.size / 1024),
    });
  } catch (error) {
    logger.error("download failed", {
      requestId: request.id,
      title: request.title,
      error: error.message,
    });
    updateRequestStatus(request.id, "failed", error.message);
  } finally {
    clearProgress(request.id);
  }
}
