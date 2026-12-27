import { useState } from "react";
import { motion } from "framer-motion";
import {
  BookOpen,
  Radio,
  Headphones,
  Music,
  Link as LinkIcon,
  Search,
  Upload,
  Tag,
  Layers,
  ListMusic,
  Sparkles,
  AlertCircle,
  ExternalLink,
  Power,
  Bookmark,
  BatteryCharging,
  Laptop,
  Film,
  Download,
  Speaker,
  HardDrive,
  FolderTree,
} from "lucide-react";
import { Link as RouterLink } from "react-router-dom";
import useStore from "../store/useStore";
import { getProfileMeta, isSelfServeProfile } from "../config/profiles";
import { Card, SectionHeader, Button, Badge, cx } from "../components/ui";

function StepList({ items, accent = "var(--brand)" }) {
  return (
    <ol className="space-y-2">
      {items.map((it, i) => (
        <li key={i} className="flex gap-3">
          <span
            aria-hidden
            className="flex-shrink-0 inline-flex items-center justify-center w-6 h-6 rounded-full text-[10px] font-semibold mt-0.5"
            style={{
              background: `color-mix(in srgb, ${accent} 14%, transparent)`,
              color: accent,
            }}
          >
            {i + 1}
          </span>
          <div className="min-w-0 flex-1 pt-0.5">
            {typeof it === "string" ? (
              <p className="text-sm text-[var(--text-secondary)] leading-snug">{it}</p>
            ) : (
              <>
                <p className="text-sm font-medium text-[var(--text-primary)] leading-snug">
                  {it.title}
                </p>
                {it.desc && (
                  <p className="text-xs text-[var(--text-muted)] mt-0.5">
                    {it.desc}
                  </p>
                )}
              </>
            )}
          </div>
        </li>
      ))}
    </ol>
  );
}

function Callout({ icon: Icon = AlertCircle, tone = "info", children }) {
  const toneCls = {
    info: "bg-[var(--info-soft)] border-[var(--info-border)] text-[var(--text-secondary)]",
    warning: "bg-[var(--warning-soft)] border-[var(--warning-border)] text-[var(--text-secondary)]",
    brand: "bg-[var(--brand-soft)] border-[var(--brand-soft-strong)] text-[var(--text-secondary)]",
  }[tone];
  const iconColor = {
    info: "var(--info)",
    warning: "var(--warning)",
    brand: "var(--brand)",
  }[tone];

  return (
    <div className={cx("flex items-start gap-2.5 p-3 mt-4 border rounded-[var(--r-md)]", toneCls)}>
      <Icon className="w-4 h-4 flex-shrink-0 mt-0.5" style={{ color: iconColor }} />
      <p className="text-sm leading-snug">{children}</p>
    </div>
  );
}

export default function Tutorial() {
  const user = useStore((s) => s.user);
  const isParent = user?.role === "parent";
  const isSelfServeAdult = !isParent && isSelfServeProfile(user?.profile);
  const isChild = user?.role === "child" && !isSelfServeAdult;
  const userProfile = !isParent ? user?.profile : null;
  const [showAllGuides, setShowAllGuides] = useState(false);

  const showYoto = !userProfile || userProfile === "yoto" || showAllGuides;
  const showDap = !userProfile || userProfile === "dap" || showAllGuides;
  const showDenon = !userProfile || userProfile === "sebastiano" || showAllGuides;
  const profileMeta = getProfileMeta(user?.profile, user?.role);

  const denonGuide = (
    <Card padding="md" className="border-[var(--success-border)]">
      <SectionHeader
        title="Denon RCD-M39DAB USB music guide"
        description="Tailored for Sebastiano's Denon RCD-M39DAB — JamJar automatically encodes every song as 320 kbps CBR MP3 (44.1 kHz, ID3v2.3/v1, no cover-art bloat) for rock-solid playback."
        action={
          <Badge tone="sebastiano" size="sm">
            <Speaker className="w-3 h-3" /> Denon RCD-M39DAB
          </Badge>
        }
      />

      <StepList
        items={[
          {
            title: "Search or paste any song or YouTube playlist",
            desc: "Open Add music, search an artist/song or paste a YouTube link or playlist. Your tracks auto-approve and download immediately as 320 kbps CBR MP3 (44.1 kHz stereo) with clean ID3v2.3 + ID3v1 tags.",
          },
          {
            title: "Download from My music",
            desc: "Once ready, tap Download on a single track or tap “Grab all new (.zip)” to grab every new song in one click — already organized into Music/Artist folders.",
          },
          {
            title: "Unzip the download on your computer",
            desc: "The RCD-M39DAB only plays .mp3 (and .wma) files directly — it can't read inside .zip archives. On Windows, right-click the .zip → Extract All. On Mac, double-click it.",
          },
          {
            title: "Copy to your FAT32 USB stick",
            desc: "Plug a FAT32 USB stick into your computer and copy the Music folder (or individual .mp3 files) onto it. Keep total folders under 255 and files per folder under 255.",
          },
          {
            title: "Safely eject before unplugging",
            desc: "Right-click the USB drive → Eject (or drag it to Trash on Mac) and wait for the safe-to-remove message before pulling it out.",
          },
          {
            title: "Plug straight into the front USB port",
            desc: "Connect the USB stick directly into the front USB socket on the RCD-M39DAB (don't use a USB hub), then press USB on the remote or turn SOURCE to USB.",
          },
          {
            title: "Mark as On Denon USB",
            desc: "Tap “Mark on Denon USB” in JamJar after copying so next time “Grab all new (.zip)” only downloads the new songs you haven't copied yet.",
          },
        ]}
        accent="var(--sebastiano)"
      />

      <div className="mt-5 grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="p-4 border border-[var(--border-subtle)] rounded-[var(--r-lg)] bg-[var(--surface-2)]">
          <div className="flex items-center gap-2 mb-2 text-[var(--sebastiano)]">
            <HardDrive className="w-4 h-4" />
            <p className="text-sm font-semibold text-[var(--text-primary)]">
              RCD-M39DAB USB stick rules
            </p>
          </div>
          <ul className="text-xs text-[var(--text-muted)] space-y-1.5 leading-snug">
            <li>
              • <strong>FAT32 (or FAT16) only:</strong> NTFS and exFAT drives will not read. Drives over 32 GB usually ship as exFAT, so an 8 GB – 32 GB FAT32 stick works easiest out of the box.
            </li>
            <li>
              • <strong>Single partition &amp; direct plug-in:</strong> Only the first partition is read, and USB hubs aren't supported — plug the stick straight into the front USB port.
            </li>
            <li>
              • <strong>Folder &amp; file limits:</strong> Up to <strong>255 folders</strong> and <strong>255 files per folder</strong>. If you have lots of one-off songs, grouping them into mood/genre folders (e.g. <em>Italian</em>, <em>Rock</em>, <em>Jazz</em>) keeps you well under 255 folders.
            </li>
            <li>
              • <strong>Format check:</strong> Windows: right-click drive → Properties → File system. Mac: Disk Utility → select USB → Erase → <em>MS-DOS (FAT)</em> (erases the stick).
            </li>
          </ul>
        </div>

        <div className="p-4 border border-[var(--border-subtle)] rounded-[var(--r-lg)] bg-[var(--surface-2)]">
          <div className="flex items-center gap-2 mb-2 text-[var(--sebastiano)]">
            <FolderTree className="w-4 h-4" />
            <p className="text-sm font-semibold text-[var(--text-primary)]">
              Using the RCD-M39DAB remote
            </p>
          </div>
          <ul className="text-xs text-[var(--text-muted)] space-y-1.5 leading-snug">
            <li>
              • <strong>Browse folders &amp; tracks:</strong> Use <strong>FOLDER + / −</strong> to jump between artist/playlist folders and <strong>|◀◀ / ▶▶|</strong> to skip songs.
            </li>
            <li>
              • <strong>FOLDER MODE button:</strong> Switches between <strong>Folder Mode</strong> (shows <strong>FLD</strong> on the display — plays only the current folder) and <strong>All/Memory Mode</strong> (plays across all folders on the stick).
            </li>
            <li>
              • <strong>RANDOM &amp; REPEAT:</strong> Press <strong>RANDOM</strong> (while stopped) to shuffle, and <strong>REPEAT</strong> to cycle Repeat 1 track / Repeat All / Off.
            </li>
            <li>
              • <strong>INFO button:</strong> Cycles the 2-line display between File name, Title / Artist, and Title / Album using the ID3 tags JamJar writes automatically.
            </li>
          </ul>
        </div>
      </div>

      <Callout tone="info" icon={Speaker}>
        <strong>Why JamJar uses 320 kbps CBR MP3 (no embedded art) for you:</strong> The RCD-M39DAB supports MP3 up to 320 kbps (32/44.1/48 kHz) and doesn't display cover art on its text screen. Constant-bitrate 320 kbps MP3 gives maximum sound quality with accurate track times and instant loading — no VBR glitches or FLAC/M4A skips.
      </Callout>

      <Callout tone="warning">
        <strong>Display says “No Connection”, “No File”, or skips a song?</strong> Check that: (1) the USB stick is <strong>FAT32</strong> (not exFAT/NTFS), (2) you <strong>unzipped</strong> the <code>.zip</code> file so <code>.mp3</code> files are directly in folders, and (3) you haven't passed 255 folders. On a Mac, tiny hidden <code>._*</code> files are normal and can be skipped (or removed with <code>dot_clean /Volumes/YOUR_USB</code>).
      </Callout>
    </Card>
  );

  const yotoGuide = (
    <Card padding="md" className="border-[var(--warning-border)]">
      <SectionHeader
        title="Yoto Player upload guide"
        description="How to get finished songs & audiobooks onto Cristina's Yoto card."
        action={<Badge tone="warning" size="sm"><Radio className="w-3 h-3" /> Cristina's Yoto</Badge>}
      />
      <StepList
        items={[
          { title: "Wait for the download", desc: "Music downloads automatically once a grown-up approves." },
          { title: "Preview the file", desc: "Use the Preview button in My requests to make sure the track is right." },
          { title: "Download the MP3 (or Grab all new .zip)", desc: "Tap Download on a track, or tap “Grab all new (.zip)” to download all your newest songs in one click." },
          { title: "Open Yoto Studio or the app", desc: "my.yotoplay.com (computer) or the Yoto app (phone/tablet)." },
          { title: "Add audio to a blank card", desc: "Make Your Own → Add Audio → upload the MP3s → Save." },
          { title: "Mark as On Yoto", desc: "Tap “Mark on Yoto” in JamJar so you always know which songs are already on a card." },
        ]}
        accent="var(--warning)"
      />

      <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="p-4 border border-[var(--border-subtle)] rounded-[var(--r-lg)] bg-[var(--surface-2)]">
          <p className="text-sm font-semibold text-[var(--text-primary)] mb-2">📱 Yoto app</p>
          <p className="text-xs text-[var(--text-muted)] leading-snug">
            Open the app → Make Your Own → choose your blank card → Add Audio → pick the MP3 → Save.
          </p>
        </div>
        <div className="p-4 border border-[var(--border-subtle)] rounded-[var(--r-lg)] bg-[var(--surface-2)]">
          <p className="text-sm font-semibold text-[var(--text-primary)] mb-2">💻 Yoto website</p>
          <p className="text-xs text-[var(--text-muted)] leading-snug">
            Plug the player into your computer via USB, then visit{" "}
            <a
              href="https://uk.yotoplay.com/make-your-own"
              target="_blank"
              rel="noopener noreferrer"
              className="text-[var(--brand)] hover:underline inline-flex items-center gap-0.5"
            >
              yotoplay.com/make-your-own <ExternalLink className="w-3 h-3" />
            </a>
            {" "}and follow the same flow.
          </p>
        </div>
      </div>

      <Callout tone="warning">
        <strong>Plug in first.</strong> The website method needs the Yoto Player connected via USB before you visit the site.
      </Callout>

      <div className="mt-5">
        <div className="flex items-center gap-2 mb-2 text-[var(--text-muted)]">
          <Tag className="w-3.5 h-3.5" />
          <p className="text-xs font-semibold uppercase tracking-wide">Naming tips</p>
        </div>
        <p className="text-sm text-[var(--text-secondary)] leading-snug">
          In the Yoto app, tap any card → <strong>Edit</strong> to change its name, description, and image. A name like{" "}
          <em>"Bedtime — 5 Songs"</em> tells you exactly what's on the card without playing it.
        </p>
      </div>
    </Card>
  );

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      {/* Header */}
      <header className="flex items-start justify-between gap-4 flex-wrap">
        <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
          <h1 className="text-2xl sm:text-3xl font-bold text-[var(--text-primary)] tracking-tight">
            {isSelfServeAdult
              ? "Sebastiano's Denon RCD-M39DAB Guide"
              : isChild
                ? `How to use JamJar & ${profileMeta.label}`
                : "How JamJar works"}
          </h1>
          <p className="text-sm text-[var(--text-muted)] mt-1 max-w-xl">
            {isSelfServeAdult
              ? "Download music automatically and copy it onto a USB stick for your Denon system."
              : isChild
                ? `Everything you need to ask for songs & audiobooks and copy them to ${profileMeta.definiteLabel}.`
                : "Request songs, videos and audiobooks for Cristina's Yoto, Izzy's DAP, or Sebastiano's Denon USB."}
          </p>
        </motion.div>
        {!isParent && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => setShowAllGuides((v) => !v)}
          >
            {showAllGuides ? "Show only my device" : "Show all guides"}
          </Button>
        )}
      </header>

      {/* Quick start */}
      <Card padding="md">
        <SectionHeader
          title="Quick start"
          description={
            isSelfServeAdult
              ? "Three quick steps from YouTube to your Denon USB stick."
              : "Three steps that work for every request."
          }
        />
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {(isSelfServeAdult
            ? [
                { icon: Sparkles, title: "1. Pick music", body: "Search any song or artist, or paste a YouTube video or playlist link in Add music." },
                { icon: Download, title: "2. Auto-downloads", body: "No approval needed — JamJar encodes 320 kbps CBR MP3 (44.1 kHz, ID3v2.3) tailored for the RCD-M39DAB." },
                { icon: Speaker, title: "3. Copy to USB", body: "Tap “Grab all new (.zip)” in My music, unzip to your FAT32 USB stick, and play on your Denon." },
              ]
            : [
                { icon: Sparkles, title: "1. Request", body: "Pick Music, Audiobook, or Video — search, paste a YouTube link/playlist, or browse what's already in the family library." },
                { icon: ListMusic, title: "2. Review", body: isChild ? "A grown-up approves your request (and uploads audiobook files)." : "Parents approve or reject from the Triage tab on the dashboard (Sebastiano's Denon auto-approves)." },
                { icon: Upload, title: "3. Enjoy", body: "Tap Download (or “Grab all new .zip”) from My requests, copy to your player, and mark it On device!" },
              ]
          ).map((s) => (
            <div key={s.title} className="flex flex-col items-start gap-2 p-3 bg-[var(--surface-2)] border border-[var(--border-subtle)] rounded-[var(--r-lg)]">
              <s.icon className="w-5 h-5 text-[var(--brand)]" />
              <p className="font-semibold text-[var(--text-primary)] text-sm">{s.title}</p>
              <p className="text-xs text-[var(--text-muted)] leading-snug">{s.body}</p>
            </div>
          ))}
        </div>
        <div className="mt-4">
          <Button as={RouterLink} to="/" variant="primary" iconLeft={<Sparkles className="w-4 h-4" />}>
            {isSelfServeAdult ? "Add music now" : "Start a new request"}
          </Button>
        </div>
      </Card>

      {/* Personalized device guide right at the top for single-device accounts */}
      {userProfile === "yoto" && yotoGuide}
      {userProfile === "sebastiano" && denonGuide}

      {/* Music */}
      <Card padding="md">
        <SectionHeader
          title="Requesting music"
          description={
            isSelfServeAdult
              ? "Two quick ways to grab tracks — search or paste a YouTube link/playlist."
              : "Three ways to find a track — search, paste a link/playlist, or borrow from your sister."
          }
          action={<Badge tone="brand" size="sm"><Music className="w-3 h-3" /> Auto-downloads</Badge>}
        />
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="p-4 border border-[var(--border-subtle)] rounded-[var(--r-lg)]">
            <div className="flex items-center gap-2 mb-3 text-[var(--brand)]">
              <Search className="w-4 h-4" />
              <h3 className="font-semibold text-sm">Option 1 — Search</h3>
            </div>
            <StepList
              items={[
                "Open Request and tap Music",
                "Type artist + song for the best clean match",
                "Tap the result you want",
                "Tap Send request",
              ]}
            />
          </div>
          <div className="p-4 border border-[var(--border-subtle)] rounded-[var(--r-lg)]">
            <div className="flex items-center gap-2 mb-3 text-[var(--brand)]">
              <LinkIcon className="w-4 h-4" />
              <h3 className="font-semibold text-sm">Option 2 — Paste YouTube link or playlist</h3>
            </div>
            <p className="text-xs text-[var(--text-muted)] mb-2">
              Use when search misses the exact version — or paste a playlist to pick multiple songs at once.
            </p>
            <StepList
              items={[
                "Copy a YouTube video or playlist link",
                'In Request, switch to "Paste YouTube / playlist"',
                "Pick the songs you want (or tidy the title)",
                "Tap Send request",
              ]}
            />
          </div>
        </div>

        <Callout tone="info" icon={Film}>
          <strong>Videos work the same way.</strong> Tap Video — same
          search-or-paste flow. Neither player can play video, so JamJar downloads
          it straight to the computer, ready to watch. It takes a little longer than a song.
        </Callout>
      </Card>

      {/* Audiobooks (hidden for Sebastiano unless showing all guides) */}
      {(!isSelfServeAdult || showAllGuides) && (
      <Card padding="md">
        <SectionHeader
          title="Requesting audiobooks"
          description="Audiobooks are sourced and uploaded by a grown-up — JamJar tracks them so nothing slips through."
          action={<Badge tone="info" size="sm"><BookOpen className="w-3 h-3" /> Manual upload</Badge>}
        />
        <div className={cx("grid grid-cols-1 gap-4", isParent && "md:grid-cols-2")}>
          <div className="p-4 border border-[var(--border-subtle)] rounded-[var(--r-lg)]">
            <h3 className="font-semibold text-sm text-[var(--text-primary)] mb-3">For kids</h3>
            <StepList
              items={[
                { title: "Tap Audiobook", desc: "At the top of the Request page." },
                { title: "Search a title or author", desc: "Searches Open Library and free LibriVox classics — or tap “Type a title” for any book." },
                { title: "Send the request", desc: "Once a grown-up uploads the chapters, tap “Download all (.zip)” in My requests." },
              ]}
              accent="var(--info)"
            />
          </div>
          {isParent && (
            <div className="p-4 border border-[var(--border-subtle)] rounded-[var(--r-lg)]">
              <h3 className="font-semibold text-sm text-[var(--text-primary)] mb-3">For parents</h3>
              <StepList
                items={[
                  { title: "Approve in Triage", desc: "Acknowledges the request — no auto-download." },
                  { title: "Open Needs Upload tab", desc: "Drop chapter MP3/M4B files straight onto the card." },
                  { title: "Source the audiobook", desc: "Audible, LibriVox (linked directly for classics), or library rip." },
                  { title: "Done automatically", desc: "Uploading completes the request and generates a ready-to-unzip bundle with cover.jpg." },
                ]}
                accent="var(--info)"
              />
            </div>
          )}
        </div>
      </Card>
      )}

      {/* Yoto (default position for parents or when showing all) */}
      {showYoto && userProfile !== "yoto" && yotoGuide}

      {/* Denon USB (default position for parents or when showing all) */}
      {showDenon && userProfile !== "sebastiano" && denonGuide}

      {/* DAP — Izzy's HiBy R1 runs Rockbox dual-boot */}
      {showDap && (
      <Card padding="md" className="border-[var(--info-border)]">
        <SectionHeader
          title="DAP guide (Rockbox)"
          description="Izzy's DAP is a HiBy R1 running Rockbox — a touchscreen music player, like a smarter iPod. Here's how to use it and add your own songs and audiobooks."
          action={<Badge tone="info" size="sm"><Headphones className="w-3 h-3" /> Izzy's DAP</Badge>}
        />

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="p-4 border border-[var(--border-subtle)] rounded-[var(--r-lg)]">
            <div className="flex items-center gap-2 mb-3 text-[var(--info)]">
              <Power className="w-4 h-4" />
              <h3 className="font-semibold text-sm">On, off and the lock</h3>
            </div>
            <StepList
              items={[
                { title: "Turn on", desc: "Hold the Power button (the round one on the right edge) for a second. It goes straight back to whatever you were listening to." },
                { title: "Sleep / wake", desc: "A quick press of Power locks the screen; press again to wake it. Music keeps playing while it sleeps." },
                { title: "Turn off", desc: "Hold Power for a few seconds until the shutdown screen appears." },
                { title: "Auto-off", desc: "If it's paused or stopped for 10 minutes, it turns itself off to save battery." },
              ]}
              accent="var(--info)"
            />
          </div>
          <div className="p-4 border border-[var(--border-subtle)] rounded-[var(--r-lg)]">
            <div className="flex items-center gap-2 mb-3 text-[var(--info)]">
              <Headphones className="w-4 h-4" />
              <h3 className="font-semibold text-sm">Touchscreen and buttons</h3>
            </div>
            <StepList
              items={[
                { title: "Swipe = move", desc: "Drag your finger up or down to move through lists — it glides like a phone. Tap anything to open or play it." },
                { title: "Vol+ / Vol−", desc: "The two buttons below Power change the volume — they work even with the screen asleep in your pocket." },
                { title: "Long-press = extra options", desc: "Hold your finger on a song for its options menu (add to playlist, bookmark, delete)." },
                { title: "Play/Pause button", desc: "The middle hardware button pauses and plays. ◀◀ and ▶▶ skip tracks; hold them to rewind or fast-forward." },
              ]}
              accent="var(--info)"
            />
          </div>
        </div>

        <div className="mt-5">
          <div className="flex items-center gap-2 mb-2 text-[var(--text-muted)]">
            <ListMusic className="w-3.5 h-3.5" />
            <p className="text-xs font-semibold uppercase tracking-wide">Finding things (main menu)</p>
          </div>
          <p className="text-xs text-[var(--text-muted)] mb-3">
            Main menu, top to bottom: Now Playing (Resume Playback), Shortcuts, Playlists, Database, Files, Recent Bookmarks, Plugins, Settings.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="p-4 border border-[var(--border-subtle)] rounded-[var(--r-lg)] bg-[var(--surface-2)]">
              <p className="text-sm font-semibold text-[var(--text-primary)] mb-2">▶️ Now Playing / Resume Playback</p>
              <p className="text-xs text-[var(--text-muted)] leading-snug">
                Top of the main menu. Takes you back to the song or book that's on. After turning the DAP on it carries on from where you stopped
                (the very first time it may say "Nothing to resume" — that's fine).
              </p>
            </div>
            <div className="p-4 border border-[var(--border-subtle)] rounded-[var(--r-lg)] bg-[var(--surface-2)]">
              <p className="text-sm font-semibold text-[var(--text-primary)] mb-2">⭐ Shortcuts</p>
              <p className="text-xs text-[var(--text-muted)] leading-snug">
                Your quick list: <strong>Audiobooks</strong>, <strong>Music</strong>, <strong>PictureFlow</strong>, all your playlists (Pop for Kids, Hits,
                Country &amp; Folk, Hip-Hop, R&amp;B, Gospel &amp; Christian, Jazz, Rock, Reggae, Classical, Soca, Latin, K-Pop) and the sleep timer —{" "}
                <strong>Sleep in 30 minutes</strong>, <strong>Sleep in 60 minutes</strong> or <strong>Sleep timer off</strong>. Pick a playlist and it starts straight away.
              </p>
            </div>
            <div className="p-4 border border-[var(--border-subtle)] rounded-[var(--r-lg)] bg-[var(--surface-2)]">
              <p className="text-sm font-semibold text-[var(--text-primary)] mb-2">🎶 Playlists</p>
              <p className="text-xs text-[var(--text-muted)] leading-snug">
                <strong>Playlists</strong> → pick one (Pop for Kids, Hits For Kids of All Ages, Classical for Kids, Soca for Kids, Latin for Kids, K-Pop for Kids and more) → tap, and it plays the
                whole playlist in order. Want to mix it up? Long-press the middle button on Now Playing for the Quick Screen: ◀◀ side = Shuffle, ▶▶ side = Repeat.
              </p>
            </div>
            <div className="p-4 border border-[var(--border-subtle)] rounded-[var(--r-lg)] bg-[var(--surface-2)]">
              <p className="text-sm font-semibold text-[var(--text-primary)] mb-2">🎤 Database</p>
              <p className="text-xs text-[var(--text-muted)] leading-snug">
                The easiest way to find things. <strong>Songs</strong> = every song A to Z (no audiobooks) — pick one and it carries on down the list.{" "}
                <strong>Artists</strong> → pick an artist → <strong>[All tracks]</strong> at the top plays all their songs, or pick one album.{" "}
                <strong>Audiobooks</strong> = just the books → pick a book → pick Part 1. There's also Albums, Genres, Recently Added,
                Search (type a name on the keyboard that pops up) and More... for the rest. If it ever says "Database is not ready", choose <strong>Initialize Now</strong> and wait a few minutes.
              </p>
            </div>
            <div className="p-4 border border-[var(--border-subtle)] rounded-[var(--r-lg)] bg-[var(--surface-2)]">
              <p className="text-sm font-semibold text-[var(--text-primary)] mb-2">📁 Files</p>
              <p className="text-xs text-[var(--text-muted)] leading-snug">
                The folders on the DAP — music, audiobooks and playlists (no pictures or documents).{" "}
                <strong>Files → Audiobooks</strong> → pick a book → select the first part. <strong>Files → Music</strong> → Artist → Album → pick a song.{" "}
                Songs play the rest of the folder after them.
                (Database → Songs or Artists is usually quicker for music.)
              </p>
            </div>
            <div className="p-4 border border-[var(--border-subtle)] rounded-[var(--r-lg)] bg-[var(--surface-2)]">
              <p className="text-sm font-semibold text-[var(--text-primary)] mb-2">🖼️ PictureFlow (album covers)</p>
              <p className="text-xs text-[var(--text-muted)] leading-snug">
                <strong>Shortcuts → PictureFlow</strong> (or Plugins → Demos → PictureFlow). <strong>Swipe</strong> to flip through the covers,{" "}
                <strong>tap</strong> to open an album's songs, <strong>tap</strong> a song to play. Power leaves. Set up the Database first; the very first
                time it takes a minute or two to collect the covers.
              </p>
            </div>
            <div className="p-4 border border-[var(--border-subtle)] rounded-[var(--r-lg)] bg-[var(--surface-2)]">
              <p className="text-sm font-semibold text-[var(--text-primary)] mb-2">🎮 Games</p>
              <p className="text-xs text-[var(--text-muted)] leading-snug">
                <strong>Plugins → Games</strong>: Brickmania, Jewels, Rockblox (like Tetris) and Sudoku. Press Power to pause or get out.
                Your music keeps playing while you play.
              </p>
            </div>
            <div className="p-4 border border-[var(--border-subtle)] rounded-[var(--r-lg)] bg-[var(--surface-2)]">
              <p className="text-sm font-semibold text-[var(--text-primary)] mb-2">🔋 Battery</p>
              <p className="text-xs text-[var(--text-muted)] leading-snug">
                The number in the <strong>top right corner</strong> is the battery (%) — charge it when it gets below about 20%.
                The album cover shows on Now Playing for most songs.
              </p>
            </div>
          </div>
        </div>

        <div className="mt-5 p-4 border border-[var(--border-subtle)] rounded-[var(--r-lg)]">
          <div className="flex items-center gap-2 mb-3 text-[var(--info)]">
            <Film className="w-4 h-4" />
            <h3 className="font-semibold text-sm">What about videos?</h3>
          </div>
          <p className="text-sm text-[var(--text-muted)] leading-snug">
            The DAP is audio-only — it can't play films or YouTube videos. Videos requested through JamJar
            download to the computer instead, where you watch them normally. Copying a video file onto the
            player won't hurt anything; it just won't play.
          </p>
        </div>

        <div className="mt-5 grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="p-4 border border-[var(--border-subtle)] rounded-[var(--r-lg)]">
            <div className="flex items-center gap-2 mb-3 text-[var(--info)]">
              <Bookmark className="w-4 h-4" />
              <h3 className="font-semibold text-sm">Audiobooks & bookmarks</h3>
            </div>
            <StepList
              items={[
                { title: "Find a book", desc: "Database → Audiobooks → pick the book → select the first part (or Shortcuts → Audiobooks)." },
                { title: "It remembers your place", desc: "When you stop a book, the DAP saves a bookmark by itself. Open the same book again and it jumps back to your spot." },
                { title: "Recent Bookmarks", desc: "Recent Bookmarks in the main menu (just under Files) lists the books you've been listening to — pick one to carry on." },
                { title: "Save one yourself", desc: "On Now Playing, long-press the middle button → Bookmarks → Create Bookmark." },
              ]}
              accent="var(--info)"
            />
          </div>
          <div className="p-4 border border-[var(--border-subtle)] rounded-[var(--r-lg)]">
            <div className="flex items-center gap-2 mb-3 text-[var(--info)]">
              <BatteryCharging className="w-4 h-4" />
              <h3 className="font-semibold text-sm">Volume & charging</h3>
            </div>
            <StepList
              items={[
                { title: "Volume", desc: "Use the Vol+ / Vol− buttons — they work even with the screen off. It has a safe maximum, so it can't go ear-splittingly loud." },
                { title: "Charging", desc: "Plug the USB-C cable into a USB wall plug or your laptop. A full charge takes a few hours." },
                { title: "Laptop = USB drive", desc: "Plugged into a computer it becomes a USB drive for copying files, so you can't listen while it's docked — unplug to keep listening." },
                { title: "Bluetooth", desc: "Wireless headphones pair in Settings → Bluetooth — handy since there's no headphone cable to snag." },
              ]}
              accent="var(--info)"
            />
          </div>
        </div>

        <div className="mt-5 p-4 border border-[var(--border-subtle)] rounded-[var(--r-lg)]">
          <div className="flex items-center gap-2 mb-3 text-[var(--info)]">
            <Laptop className="w-4 h-4" />
            <h3 className="font-semibold text-sm">Adding songs & audiobooks (Windows laptop)</h3>
          </div>
          <StepList
            items={[
              { title: "Download from JamJar first", desc: "In My requests, tap “Grab all new (.zip)” (or Download on one item). The ZIP already organizes Music & Audiobooks folders and includes cover.jpg!" },
              { title: "Plug it in", desc: "Connect the DAP with its USB-C cable. Open File Explorer (the yellow folder on the taskbar) → This PC, and you'll see it appear as a USB drive. It's just like a USB stick — no iTunes needed." },
              { title: "Songs → Music\\Artist", desc: "Unzip the download and copy the Music folder straight onto the DAP (or drag individual .mp3 files into Music\\Artist)." },
              { title: "Books → Audiobooks\\Author - Title", desc: "Copy the book folder from the ZIP straight into Audiobooks — numbered file names keep chapters in order and cover.jpg comes included." },
              { title: "Mark as On DAP", desc: "Tap “Mark on DAP” in JamJar so you never copy the same song twice." },
              { title: "Eject before unplugging", desc: "In File Explorer, right-click the drive → Eject (or use the Safely Remove Hardware icon by the clock) and wait for the \"safe to remove\" message. Then unplug." },
              { title: "Database updates itself", desc: "New stuff is in Files straight away. Songs, Artists and Audiobooks in Database catch up by themselves the next time the DAP starts. In a hurry? Settings → General Settings → Database → Update Now." },
            ]}
            accent="var(--info)"
          />
          <Callout tone="info" icon={Download}>
            If Windows pops up <strong>"Do you want to scan and fix"</strong> on the drive, choose{" "}
            <strong>Continue without scanning</strong> — nothing is broken, Windows is just fussy about the SD card's format.
          </Callout>
          <Callout tone="warning">
            <strong>Leave the .rockbox folder alone:</strong> don't delete, rename or move it — it's what makes
            Rockbox work. And never say yes if Windows offers to <strong>format</strong> the drive — that would
            wipe everything on it.
          </Callout>

          <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="p-4 border border-[var(--border-subtle)] rounded-[var(--r-lg)] bg-[var(--surface-2)]">
              <p className="text-sm font-semibold text-[var(--text-primary)] mb-2">🔌 Always eject before unplugging</p>
              <p className="text-xs text-[var(--text-muted)] leading-snug">
                Even when the copy bar is gone, Windows can still be writing in the background. Right-click{" "}
                <strong>the drive → Eject</strong> in File Explorer (or the USB icon by the clock → Eject) and wait for the{" "}
                "safe to remove" message <em>every single time</em>. Yanking it early can corrupt the song you just copied —
                or make the whole drive unreadable and the DAP act weird until it's repaired.
              </p>
            </div>
            <div className="p-4 border border-[var(--border-subtle)] rounded-[var(--r-lg)] bg-[var(--surface-2)]">
              <p className="text-sm font-semibold text-[var(--text-primary)] mb-2">👯 No doubles</p>
              <p className="text-xs text-[var(--text-muted)] leading-snug">
                JamJar stops you <em>requesting</em> the same thing twice, but on the drive you're the dedupe. If Windows asks{" "}
                <strong>"Replace or Skip?"</strong> the file's already there — pick <strong>Skip</strong> (or Replace only if
                the first copy was cut short). Check first: open the folder before dragging. A stray{" "}
                <strong>Song (1).mp3</strong> shows twice in Database and eats space — delete it in File Explorer.
              </p>
            </div>
          </div>
        </div>

        <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="p-4 border border-[var(--border-subtle)] rounded-[var(--r-lg)] bg-[var(--surface-2)]">
            <p className="text-sm font-semibold text-[var(--text-primary)] mb-2">🧊 If it freezes</p>
            <p className="text-xs text-[var(--text-muted)] leading-snug">
              Hold the <strong>Power button</strong> for about 10 seconds until the screen goes blank — that's a forced
              power-off. Press Power again to restart; it comes back into Rockbox and your music and bookmarks are safe.
            </p>
          </div>
          <div className="p-4 border border-[var(--border-subtle)] rounded-[var(--r-lg)] bg-[var(--surface-2)]">
            <p className="text-sm font-semibold text-[var(--text-primary)] mb-2">📱 Stock HiBy mode (dual-boot)</p>
            <p className="text-xs text-[var(--text-muted)] leading-snug">
              The original HiBy software is still there for grown-up stuff like Wi-Fi and AirPlay. To reach it:
              power off, then power on and press a <strong>volume button</strong> at the boot menu to pick{" "}
              <strong>"Hiby Player"</strong>. Rebooting normally always comes back to Rockbox.
            </p>
          </div>
        </div>

        <Callout tone="warning">
          <strong>Never format or "restore" the drive</strong> — that wipes everything: Rockbox, songs, audiobooks,
          the lot. And keep the SD card inside the player; it holds all the music. If something's not right, ask
          Uncle Joseph first.
        </Callout>
        <Callout tone="info">
          Got a song or video from JamJar? Tap <strong>Download</strong> or <strong>Grab all new (.zip)</strong> in My requests, then follow the Windows laptop steps above.
        </Callout>
      </Card>
      )}

      {/* Library tips (parents) */}
      {isParent && (
      <Card padding="md">
        <SectionHeader
          title="Library tips"
          description="Keep your dashboard tidy as it grows."
        />
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div className="p-3 border border-[var(--border-subtle)] rounded-[var(--r-lg)]">
            <Layers className="w-4 h-4 text-[var(--brand)] mb-2" />
            <p className="text-sm font-semibold text-[var(--text-primary)]">Group by artist</p>
            <p className="text-xs text-[var(--text-muted)] mt-1">
              The Library tab has a "Group by artist" toggle — handy when a single artist dominates.
            </p>
          </div>
          <div className="p-3 border border-[var(--border-subtle)] rounded-[var(--r-lg)]">
            <Search className="w-4 h-4 text-[var(--brand)] mb-2" />
            <p className="text-sm font-semibold text-[var(--text-primary)]">Use filters</p>
            <p className="text-xs text-[var(--text-muted)] mt-1">
              Filter by status, type, profile, synced state, or artist. Multiple filters stack.
            </p>
          </div>
          <div className="p-3 border border-[var(--border-subtle)] rounded-[var(--r-lg)]">
            <AlertCircle className="w-4 h-4 text-[var(--brand)] mb-2" />
            <p className="text-sm font-semibold text-[var(--text-primary)]">Fix broken downloads</p>
            <p className="text-xs text-[var(--text-muted)] mt-1">
              The Maintenance tab lists failed downloads and offers a one-tap retry.
            </p>
          </div>
        </div>
      </Card>
      )}
    </div>
  );
}
