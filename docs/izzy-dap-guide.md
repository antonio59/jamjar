# Izzy's DAP guide (Rockbox)

Your DAP is a HiBy R1 — a little touchscreen music player that runs Rockbox, like a smarter iPod. Here's how to use it and how to add your own songs and audiobooks from your Windows laptop.

## On, off and the lock

1. **Turn on** — Hold the Power button (the round one on the right edge) for a second. It goes straight back to whatever you were listening to.
2. **Sleep / wake** — A quick press of Power locks the screen; press again to wake it. Music keeps playing while it sleeps.
3. **Turn off** — Hold Power for a few seconds until the shutdown screen appears.
4. **Auto-off** — If it's paused or stopped for 10 minutes, it turns itself off to save battery.

## Touchscreen and buttons

1. **Swipe = move** — Drag your finger up or down to move through lists — it glides like a phone. Tap anything to open or play it.
2. **Vol+ / Vol−** — The two buttons below Power change the volume — they work even with the screen asleep in your pocket.
3. **Long-press = extra options** — Hold your finger on a song for its options menu (add to playlist, bookmark, delete).
4. **Play/Pause button** — The middle hardware button pauses and plays. ◀◀ and ▶▶ skip tracks; hold them to rewind or fast-forward.

## Finding things (main menu)

1. **Main menu order** — Top to bottom: Now Playing (Resume Playback), Shortcuts, Playlists, Database, Files, Recent Bookmarks, Plugins, Settings.
2. **Now Playing / Resume Playback** — Top of the main menu. Takes you back to the song or book that's on. After turning the DAP on it carries on from where you stopped (the very first time it may say "Nothing to resume" — that's fine).
3. **Shortcuts** — Your quick list: Audiobooks, Music, PictureFlow, all your playlists (Pop for Kids, Hits, Country & Folk, Hip-Hop, R&B, Gospel & Christian, Jazz, Rock, Reggae, Classical, Soca, Latin, K-Pop) and the sleep timer — Sleep in 30 minutes, Sleep in 60 minutes or Sleep timer off. Pick a playlist and it starts straight away.
4. **Playlists** — Playlists → pick one (Pop for Kids, Hits For Kids of All Ages, Classical for Kids, Soca for Kids, Latin for Kids, K-Pop for Kids and more) → tap, and it plays the whole playlist in order. Want to mix it up? Long-press the middle button on Now Playing for the Quick Screen: ◀◀ side = Shuffle, ▶▶ side = Repeat.
5. **Database** — The easiest way to find things. Songs = every song A to Z (no audiobooks) — pick one and it carries on down the list. Artists → pick an artist → [All tracks] at the top plays all their songs, or pick one album. Audiobooks = just the books → pick a book → pick Part 1. There's also Albums, Genres, Recently Added, Search (type a name on the keyboard that pops up) and More... for the rest. If it ever says "Database is not ready", choose Initialize Now and wait a few minutes.
6. **Files** — The folders on the DAP. It shows music, audiobooks and playlists (no pictures or documents). Files → Audiobooks → pick a book → select the first part. Files → Music → Artist → Album → pick a song. Songs play the rest of the folder after them. (Database → Songs or Artists is usually quicker for music.)
7. **PictureFlow (album covers)** — Shortcuts → PictureFlow (or Plugins → Demos → PictureFlow). Swipe to flip through the covers, tap to open an album's songs, tap a song to play. Power leaves. Set up the Database first; the very first time it takes a minute or two to collect the covers.
8. **Games** — Plugins → Games: Brickmania, Jewels, Rockblox (like Tetris) and Sudoku. Press Power to pause or get out. Your music keeps playing while you play.
9. **Battery** — The number in the top right corner is the battery (%) — charge it when it gets below about 20%. The album cover shows on Now Playing for most songs.

## What about videos?

The DAP is audio-only — it can't play films or YouTube videos. Videos requested through JamJar download to the computer instead, where you watch them normally. Copying a video file onto the player won't hurt anything; it just won't play.

## Audiobooks and bookmarks

1. **Find a book** — Database → Audiobooks → pick the book → select the first part (or Shortcuts → Audiobooks).
2. **It remembers your place** — When you stop a book, the DAP saves a bookmark by itself. Open the same book again and it jumps back to your spot.
3. **Recent Bookmarks** — Recent Bookmarks in the main menu (just under Files) lists the books you've been listening to — pick one to carry on.
4. **Save one yourself** — On Now Playing, long-press the middle button → Bookmarks → Create Bookmark.

## Volume and charging

1. **Volume** — Use the Vol+ / Vol− buttons — they work even with the screen off. It has a safe maximum, so it can't go ear-splittingly loud.
2. **Charging** — Plug the USB-C cable into a USB wall plug or your laptop. A full charge takes a few hours.
3. **Laptop = USB drive** — Plugged into a computer it becomes a USB drive for copying files, so you can't listen while it's docked — unplug to keep listening.
4. **Bluetooth** — Wireless headphones pair in Settings → Bluetooth — handy since there's no headphone cable to snag.

## Adding songs and audiobooks (Windows laptop)

1. **Download from JamJar first** — On the dashboard, find the finished item and tap Download. It lands in your Downloads folder as an .mp3.
2. **Plug it in** — Connect the DAP with its USB-C cable. Open File Explorer (the yellow folder on the taskbar) → This PC, and you'll see it appear as a USB drive. It's just like a USB stick — no iTunes needed.
3. **Songs → Music\Artist\Album** — Open Music, then the artist's folder (make a new folder if it's not there), then the album folder. Drag the .mp3 or .m4a files in.
4. **Books → Audiobooks\Author - Title** — Make a new folder in Audiobooks named like "R. J. Palacio - Wonder" and drag all the parts in. Numbered file names keep them in order.
5. **Add the cover** — Save the cover picture into the same folder as a song or book and call it cover.jpg — it shows up on Now Playing and in PictureFlow.
6. **Eject before unplugging** — In File Explorer, right-click the drive → Eject (or the Safely Remove Hardware icon by the clock) and wait for the "safe to remove" message. Then unplug.
7. **Database updates itself** — New stuff is in Files straight away. Songs, Artists and Audiobooks in Database catch up by themselves the next time the DAP starts. In a hurry? Settings → General Settings → Database → Update Now.

> **"Scan and fix" popup:** If Windows pops up "Do you want to scan and fix" on the drive, choose Continue without scanning — nothing is broken, Windows is just fussy about the SD card's format.

> **Always eject — every time:** Even when the copy bar is gone, Windows can still be writing in the background. Right-click the drive → Eject and wait for the "safe to remove" message before unplugging. Yanking it early can corrupt the song you just copied — or make the whole drive unreadable and the DAP act weird until it's repaired.

> **No doubles:** JamJar stops you *requesting* the same thing twice, but on the drive you're the dedupe. If Windows asks "Replace or Skip?" the file's already there — pick Skip (or Replace only if the first copy was cut short). Check first: open the folder before dragging. A stray "Song (1).mp3" shows twice in Database and eats space — delete it in File Explorer.

## Important stuff

> **Leave the .rockbox folder alone:** Don't delete, rename or move it — it's what makes Rockbox work. And never say yes if Windows offers to format the drive — that would wipe everything on it.

> **If it freezes:** Hold the Power button for about 10 seconds until the screen goes blank — that's a forced power-off. Press Power again to restart; it comes back into Rockbox and your music and bookmarks are safe.

> **Stock HiBy mode (dual-boot):** The original HiBy software is still there for grown-up stuff like Wi-Fi and AirPlay. To reach it: power off, then power on and press a volume button at the boot menu to pick "Hiby Player". Rebooting normally always comes back to Rockbox.

> **Never format or "restore" the drive** — that wipes everything: Rockbox, songs, audiobooks, the lot. And keep the SD card inside the player; it holds all the music. If something's not right, ask Uncle Joseph first.
