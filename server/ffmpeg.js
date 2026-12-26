import fs from "fs";
import { spawnSync } from "child_process";
import logger from "./logger.js";

const PROBE_TIMEOUT_MS = 5000;

function probe(bin) {
  try {
    const res = spawnSync(bin, ["-version"], { timeout: PROBE_TIMEOUT_MS });
    const first = res.stdout?.toString().split("\n")[0] ?? "";
    const match = first.match(/ffmpeg version (\S+)/);
    return match ? match[1] : null;
  } catch {
    return null;
  }
}

function pathLookup() {
  try {
    const res = spawnSync("which", ["ffmpeg"], { timeout: 3000 });
    return res.stdout?.toString().trim().split("\n")[0] || null;
  } catch {
    return null;
  }
}

// FFMPEG_PATH wins when set; otherwise take the first working binary on the
// usual install paths.
function resolve() {
  if (process.env.FFMPEG_PATH) {
    return { path: process.env.FFMPEG_PATH, version: probe(process.env.FFMPEG_PATH) };
  }
  const candidates = [
    ...new Set(
      [
        pathLookup(),
        "/opt/homebrew/bin/ffmpeg",
        "/usr/local/bin/ffmpeg",
        "/usr/bin/ffmpeg",
      ].filter(Boolean),
    ),
  ];
  for (const bin of candidates) {
    if (!fs.existsSync(bin)) continue;
    const version = probe(bin);
    if (version) return { path: bin, version };
  }
  return { path: candidates.find((c) => fs.existsSync(c)) ?? "ffmpeg", version: null };
}

const resolved = resolve();
export const FFMPEG_BIN = resolved.path;
export const FFMPEG_VERSION = resolved.version;

if (!resolved.version) {
  logger.warn("ffmpeg not found — yt-dlp audio extraction will fail until it is installed", {
    bin: FFMPEG_BIN,
  });
} else {
  logger.debug("ffmpeg resolved", { bin: FFMPEG_BIN, version: resolved.version });
}
