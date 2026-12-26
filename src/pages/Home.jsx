import { useState, useRef, useEffect, useCallback } from "react";
import { Link as RouterLink } from "react-router-dom";
import { motion, AnimatePresence } from "framer-motion";
import {
  Music,
  Book,
  Film,
  Search,
  Link as LinkIcon,
  CheckCircle,
  Sparkles,
  AlertTriangle,
  Loader2,
  ListMusic,
  Heart,
  PenLine,
  ArrowRight,
  Check,
} from "lucide-react";
import useStore from "../store/useStore";
import { thumbUrl } from "../api/client";
import {
  PROFILE_LIST,
  getProfileMeta,
  getOtherProfile,
  isSelfServeProfile,
} from "../config/profiles";
import ConfettiBurst from "../components/ConfettiBurst";
import {
  Card,
  SegmentedControl,
  Button,
  Badge,
  SearchField,
  Label,
  Input,
  EmptyState,
  cx,
} from "../components/ui";

function isYouTubeUrl(s = "") {
  return /youtube\.com|youtu\.be/.test(s);
}

function isPlaylistUrl(s = "") {
  return s.includes("playlist?") || s.includes("list=");
}

const TYPE_CARDS = [
  {
    value: "music",
    label: "Music",
    hint: "Songs & playlists",
    icon: Music,
    emoji: "🎵",
  },
  {
    value: "audiobook",
    label: "Audiobook",
    hint: "Stories & books",
    icon: Book,
    emoji: "📚",
  },
  {
    value: "video",
    label: "Video",
    hint: "Saved for computer",
    icon: Film,
    emoji: "🎬",
  },
];

const TYPE_LABELS = { music: "Music", video: "Video", audiobook: "Audiobook" };

// Per-device duplicate wording
function duplicateMessage(dup, profile) {
  if (!dup) return null;
  const here = getProfileMeta(profile).definiteLabel;
  const other = getOtherProfile(profile)?.definiteLabel || "the other device";
  const parts = [];
  if (dup.sameProfile > 0) parts.push(`already in ${here} library`);
  if (dup.otherProfile > 0) parts.push(`already on ${other}`);
  if (dup.inFlight > 0 && dup.sameProfile === 0)
    parts.push(`already on its way to ${here}`);
  if (parts.length === 0) return null;
  return `This track is ${parts.join(" and ")}.`;
}

export default function Home() {
  const {
    user,
    createRequest,
    search,
    searchBooks,
    searchLibriVox,
    getVideoInfo,
    getPlaylistInfo,
    getFamilyLibrary,
    checkDuplicate,
    showToast,
  } = useStore();

  const isParent = user.role === "parent";
  const isSelfServeAdult = !isParent && isSelfServeProfile(user.profile);
  const isAutoApproved = isParent || isSelfServeAdult;

  // ── Core selection state ──────────────────────────────────────────────────
  const [profile, setProfile] = useState(isParent ? "yoto" : user.profile);
  const [type, setType] = useState("music");
  const [source, setSource] = useState("search"); // search | url | family | manual
  const [allowExplicit, setAllowExplicit] = useState(false);

  // ── Search state (debounced + race-safe) ──────────────────────────────────
  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [librivoxResults, setLibrivoxResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [searchedOnce, setSearchedOnce] = useState(false);
  const [selectedTrack, setSelectedTrack] = useState(null);
  const [duplicateInfo, setDuplicateInfo] = useState(null);
  const searchTimerRef = useRef(null);
  const searchAbortRef = useRef(null);

  // ── URL / Playlist paste state ────────────────────────────────────────────
  const [urlInput, setUrlInput] = useState("");
  const [urlTitle, setUrlTitle] = useState("");
  const [urlPreview, setUrlPreview] = useState(null);
  const [playlistInfo, setPlaylistInfo] = useState(null);
  const [playlistSelected, setPlaylistSelected] = useState(new Set());
  const [urlLoading, setUrlLoading] = useState(false);
  const [urlError, setUrlError] = useState(null);
  const urlDebounce = useRef(null);

  // ── Free-text audiobook fallback ──────────────────────────────────────────
  const [manualBookTitle, setManualBookTitle] = useState("");
  const [manualBookAuthor, setManualBookAuthor] = useState("");

  // ── Sister's picks (family library) ───────────────────────────────────────
  const [familyItems, setFamilyItems] = useState([]);
  const [familyLoading, setFamilyLoading] = useState(false);

  // ── Submission state ──────────────────────────────────────────────────────
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(null);

  const profileMeta = getProfileMeta(profile);
  const otherProfile = getOtherProfile(profile);

  const clearSelection = useCallback(() => {
    clearTimeout(searchTimerRef.current);
    searchAbortRef.current?.abort();
    clearTimeout(urlDebounce.current);
    setQuery("");
    setResults([]);
    setLibrivoxResults([]);
    setSearching(false);
    setSearchedOnce(false);
    setSelectedTrack(null);
    setDuplicateInfo(null);
    setUrlInput("");
    setUrlTitle("");
    setUrlPreview(null);
    setPlaylistInfo(null);
    setPlaylistSelected(new Set());
    setUrlLoading(false);
    setUrlError(null);
    setManualBookTitle("");
    setManualBookAuthor("");
  }, []);

  const loadFamilyLibrary = useCallback(
    (targetProfile) => {
      setFamilyLoading(true);
      getFamilyLibrary(targetProfile)
        .then((items) => setFamilyItems(items || []))
        .finally(() => setFamilyLoading(false));
    },
    [getFamilyLibrary],
  );

  // Duplicate check whenever a track is selected
  useEffect(() => {
    if (!selectedTrack) return;
    let active = true;
    checkDuplicate(selectedTrack.title, profile, type).then((info) => {
      if (active) setDuplicateInfo(info);
    });
    return () => {
      active = false;
    };
  }, [selectedTrack, profile, type, checkDuplicate]);

  // ── Debounced search runner ───────────────────────────────────────────────
  const runSearch = useCallback(
    async (q, explicitOverride = null) => {
      const trimmed = q.trim();
      searchAbortRef.current?.abort();
      if (trimmed.length < 2) {
        setResults([]);
        setLibrivoxResults([]);
        setSearching(false);
        setSearchedOnce(false);
        return;
      }

      const controller = new AbortController();
      searchAbortRef.current = controller;
      setSearching(true);
      const useExplicit = explicitOverride !== null ? explicitOverride : allowExplicit;

      try {
        if (type === "audiobook") {
          const [openLib, lv] = await Promise.all([
            searchBooks(trimmed, { signal: controller.signal }),
            searchLibriVox(trimmed, { signal: controller.signal }),
          ]);
          if (controller.signal.aborted) return;
          setResults(openLib || []);
          setLibrivoxResults(lv || []);
        } else {
          const r = await search(trimmed, type, {
            allowExplicit: isParent && useExplicit,
            signal: controller.signal,
          });
          if (controller.signal.aborted) return;
          setResults(r || []);
          setLibrivoxResults([]);
        }
        setSearchedOnce(true);
      } catch (err) {
        if (err?.name === "CanceledError" || err?.code === "ERR_CANCELED") return;
      } finally {
        if (!controller.signal.aborted) setSearching(false);
      }
    },
    [type, isParent, allowExplicit, search, searchBooks, searchLibriVox],
  );

  const handleQueryChange = (val) => {
    setQuery(val);
    setSelectedTrack(null);
    setDuplicateInfo(null);
    clearTimeout(searchTimerRef.current);
    if (val.trim().length < 2) {
      searchAbortRef.current?.abort();
      setResults([]);
      setLibrivoxResults([]);
      setSearching(false);
      setSearchedOnce(false);
      return;
    }
    searchTimerRef.current = setTimeout(() => {
      runSearch(val);
    }, 380);
  };

  // Cleanup timers/aborts on unmount
  useEffect(() => {
    return () => {
      clearTimeout(searchTimerRef.current);
      clearTimeout(urlDebounce.current);
      searchAbortRef.current?.abort();
    };
  }, []);

  // ── URL / Playlist input handler ──────────────────────────────────────────
  const handleUrlChange = (val) => {
    setUrlInput(val);
    setUrlPreview(null);
    setPlaylistInfo(null);
    setPlaylistSelected(new Set());
    setUrlTitle("");
    setUrlError(null);
    clearTimeout(urlDebounce.current);
    if (!val.trim()) return;
    if (!isYouTubeUrl(val)) {
      setUrlError(
        "Doesn't look like a YouTube link. Try a youtube.com or youtu.be URL.",
      );
      return;
    }

    urlDebounce.current = setTimeout(async () => {
      setUrlLoading(true);
      try {
        if (isPlaylistUrl(val)) {
          const info = await getPlaylistInfo(val, {
            allowExplicit: isParent && allowExplicit,
          });
          if (info?.tracks?.length > 0) {
            setPlaylistInfo(info);
            setPlaylistSelected(new Set(info.tracks.slice(0, 10).map((t) => t.id)));
          } else {
            // Fall back to single video preview if it's a video with a mix/list param
            const single = await getVideoInfo(val);
            if (single?.title) {
              setUrlPreview(single);
              setUrlTitle(single.title);
            } else {
              setUrlError("Couldn't read that playlist. Make sure it's public or unlisted.");
            }
          }
        } else {
          const info = await getVideoInfo(val);
          if (info?.title) {
            setUrlPreview(info);
            setUrlTitle(info.title);
          } else {
            setUrlError(
              "Couldn't read that video. It may be private, removed, or region-locked.",
            );
          }
        }
      } catch {
        setUrlError(
          "Couldn't read that link. It may be private, removed, or region-locked.",
        );
      }
      setUrlLoading(false);
    }, 450);
  };

  // ── Build single or multi-track payload ───────────────────────────────────
  const buildPayloads = () => {
    const explicitFlag = isParent && allowExplicit ? { allowExplicit: true } : {};

    if (source === "url" && playlistInfo && playlistSelected.size > 0) {
      return playlistInfo.tracks
        .filter((t) => playlistSelected.has(t.id))
        .map((t) => ({
          profile,
          title: t.title,
          url: t.url,
          type,
          searchQuery: urlInput,
          thumbnail: t.thumbnail || "",
          duration: t.duration || "Unknown",
          direct: isParent,
          ...explicitFlag,
        }));
    }

    if (type === "audiobook" && source === "manual") {
      const t = manualBookTitle.trim();
      if (!t) return [];
      const a = manualBookAuthor.trim();
      return [
        {
          profile,
          title: a ? `${t} — ${a}` : t,
          url: "",
          type: "audiobook",
          searchQuery: t,
          thumbnail: "",
          duration: "",
          direct: isParent,
        },
      ];
    }

    if (type !== "audiobook") {
      if ((source === "search" || source === "family") && selectedTrack) {
        return [
          {
            profile,
            title: selectedTrack.title,
            url: selectedTrack.url,
            type: selectedTrack.type || type,
            searchQuery: query || selectedTrack.title,
            thumbnail: selectedTrack.thumbnail || "",
            duration: selectedTrack.duration || "",
            direct: isParent,
            ...explicitFlag,
          },
        ];
      }
      if (source === "url" && isYouTubeUrl(urlInput) && !urlError) {
        return [
          {
            profile,
            title: urlTitle.trim() || urlPreview?.title || "Untitled YouTube track",
            url: urlPreview?.url || urlInput,
            type,
            searchQuery: urlInput,
            thumbnail: urlPreview?.thumbnail || "",
            duration: urlPreview?.duration || "Unknown",
            direct: isParent,
            ...explicitFlag,
          },
        ];
      }
    }

    if (type === "audiobook" && selectedTrack) {
      return [
        {
          profile,
          title: selectedTrack.author
            ? `${selectedTrack.title} — ${selectedTrack.author}`
            : selectedTrack.title,
          url: selectedTrack.url || "",
          type: "audiobook",
          searchQuery: query || selectedTrack.title,
          thumbnail: selectedTrack.thumbnail || "",
          duration: selectedTrack.duration || "",
          direct: isParent,
        },
      ];
    }

    return [];
  };

  const payloads = buildPayloads();
  const canSubmit = payloads.length > 0 && !submitting;

  const handleSubmit = async () => {
    if (payloads.length === 0) return;
    setSubmitting(true);
    let succeeded = 0;
    let lastError = null;

    for (const payload of payloads) {
      try {
        await createRequest(payload);
        succeeded += 1;
      } catch (err) {
        lastError = err;
      }
    }

    setSubmitting(false);

    if (succeeded > 0) {
      setSubmitted({
        type: payloads[0].type,
        isParent,
        isSelfServeAdult,
        profile,
        count: succeeded,
        title: succeeded === 1 ? payloads[0].title : `${succeeded} tracks`,
      });
      showToast(
        isAutoApproved
          ? payloads[0].type === "audiobook"
            ? "Audiobook queued — ready for file upload."
            : succeeded > 1
              ? `Added ${succeeded} tracks — downloading now.`
              : payloads[0].type === "video"
                ? "Added — downloading to the computer."
                : "Added — downloading now."
          : succeeded > 1
            ? `Sent ${succeeded} requests — a grown-up will review them soon.`
            : "Request sent — a grown-up will review it soon.",
        "success",
      );
      return;
    }

    const status = lastError?.response?.status;
    let msg = lastError?.response?.data?.error || "Couldn't send the request.";
    if (status === 401 || status === 403)
      msg = "Please ask a grown-up to log in again.";
    if (status === 429) msg = "Going too fast! Wait a moment and try again.";
    if (lastError?.response?.data?.explicit)
      msg = "That's the explicit version — look for the clean one instead.";
    if (lastError?.response?.data?.notClean)
      msg = "That doesn't look like the clean version — pick the result marked Clean.";
    showToast(msg, "error");
  };

  const handleQuickFamilyRequest = async (item) => {
    setSubmitting(true);
    try {
      await createRequest({
        profile,
        title: item.title,
        url: item.url,
        type: item.type,
        searchQuery: item.title,
        thumbnail: item.thumbnail || "",
        duration: item.duration || "",
        direct: isParent,
      });
      setFamilyItems((prev) => prev.filter((x) => x.id !== item.id));
      showToast(
        isParent
          ? `Added "${item.title}" to ${profileMeta.label}`
          : `Requested "${item.title}" for ${profileMeta.label}!`,
        "success",
      );
    } catch (err) {
      showToast(err?.response?.data?.error || "Couldn't send the request.", "error");
    } finally {
      setSubmitting(false);
    }
  };

  const resetAll = () => {
    clearSelection();
    setType("music");
    setSource("search");
    setSubmitted(null);
  };

  // ── Success view ──────────────────────────────────────────────────────────
  if (submitted) {
    return <SuccessCard submitted={submitted} onAddAnother={resetAll} />;
  }

  // Source tabs per content type
  const sourceOptions =
    type === "audiobook"
      ? [
          { value: "search", label: "Search books", icon: <Search className="w-4 h-4" /> },
          { value: "manual", label: "Type a title", icon: <PenLine className="w-4 h-4" /> },
          ...(otherProfile
            ? [{ value: "family", label: `On ${otherProfile.shortLabel}`, icon: <Heart className="w-4 h-4" /> }]
            : []),
        ]
      : [
          { value: "search", label: "Search", icon: <Search className="w-4 h-4" /> },
          { value: "url", label: "Paste YouTube / playlist", icon: <LinkIcon className="w-4 h-4" /> },
          ...(otherProfile
            ? [{ value: "family", label: `On ${otherProfile.shortLabel}`, icon: <Heart className="w-4 h-4" /> }]
            : []),
        ];

  const familyFiltered = familyItems.filter((item) => item.type === type);

  return (
    <div className="max-w-2xl mx-auto space-y-5">
      <header>
        <h1 className="text-2xl sm:text-3xl font-bold text-[var(--text-primary)] tracking-tight">
          {isParent
            ? "Add to library"
            : isSelfServeAdult
              ? "Add music for your Denon"
              : "What do you want to hear?"}
        </h1>
        <p className="text-sm text-[var(--text-muted)] mt-1">
          {isParent
            ? "Add music, videos, or audiobooks directly — no approval needed."
            : isSelfServeAdult
              ? `Hi ${user.display_name || user.username}! Search or paste any YouTube song or playlist — it downloads straight away for ${profileMeta.definiteLabel}.`
              : `Hi ${user.display_name || user.username}! Pick a song, audiobook, or video for ${profileMeta.definiteLabel}.`}
        </p>
      </header>

      {/* Parent device picker */}
      {isParent && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3" role="radiogroup" aria-label="Target device">
          {PROFILE_LIST.map((opt) => {
            const active = profile === opt.key;
            return (
              <button
                key={opt.key}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => {
                  setProfile(opt.key);
                  setDuplicateInfo(null);
                  if (source === "family") loadFamilyLibrary(opt.key);
                }}
                className={cx(
                  "flex items-center gap-3 p-3.5 rounded-[var(--r-lg)] border-2 text-left transition-all cursor-pointer",
                  active
                    ? "border-[var(--brand)] bg-[var(--brand-soft)]"
                    : "border-[var(--border-subtle)] bg-[var(--surface)] hover:border-[var(--border-default)]",
                )}
              >
                <span className="text-2xl select-none" aria-hidden>
                  {opt.emoji}
                </span>
                <div className="min-w-0">
                  <p className="font-semibold text-sm text-[var(--text-primary)]">
                    {opt.label}
                  </p>
                  <p className="text-xs text-[var(--text-muted)] mt-0.5 line-clamp-1">
                    {opt.description}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Content type picker — always visible & tactile so kids never miss Audiobooks/Videos */}
      <div className="grid grid-cols-3 gap-2.5" role="radiogroup" aria-label="Content type">
        {TYPE_CARDS.map((card) => {
          const active = type === card.value;
          return (
            <button
              key={card.value}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => {
                if (card.value === type) return;
                setType(card.value);
                setSource("search");
                clearSelection();
              }}
              className={cx(
                "flex flex-col items-center justify-center gap-1 p-3 sm:p-4 rounded-[var(--r-lg)] border-2 transition-all cursor-pointer text-center",
                active
                  ? "border-[var(--brand)] bg-[var(--brand-soft)] shadow-[var(--shadow-sm)]"
                  : "border-[var(--border-subtle)] bg-[var(--surface)] hover:border-[var(--border-default)]",
              )}
            >
              <span className="text-2xl select-none" aria-hidden>
                {card.emoji}
              </span>
              <span className="text-sm font-semibold text-[var(--text-primary)]">
                {card.label}
              </span>
              <span className="text-[11px] text-[var(--text-muted)] hidden sm:block">
                {card.hint}
              </span>
            </button>
          );
        })}
      </div>

      {/* Main finder card */}
      <Card padding="lg" className="space-y-4">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <SegmentedControl
            value={source}
            onChange={(s) => {
              setSource(s);
              clearSelection();
              if (s === "family") loadFamilyLibrary(profile);
            }}
            options={sourceOptions}
            ariaLabel="Find method"
          />
          {isParent && type === "music" && source !== "family" && (
            <label className="inline-flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={allowExplicit}
                onChange={(e) => {
                  const next = e.target.checked;
                  setAllowExplicit(next);
                  if (query.trim().length >= 2 && source === "search") {
                    runSearch(query, next);
                  }
                }}
                className="w-3.5 h-3.5 rounded border-[var(--border-default)] text-[var(--brand)] focus:ring-[var(--brand)]"
              />
              Include explicit results
            </label>
          )}
        </div>

        {/* Search mode */}
        {source === "search" && (
          <div className="space-y-3">
            <SearchField
              value={query}
              onChange={handleQueryChange}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  clearTimeout(searchTimerRef.current);
                  runSearch(query);
                }
              }}
              placeholder={
                type === "audiobook"
                  ? "Search a book title or author (e.g. Wonder, Roald Dahl)…"
                  : type === "video"
                    ? "Search a music video, cartoon, or show…"
                    : "Search a song name, artist, or both…"
              }
              loading={searching}
              size="lg"
            />

            {!searchedOnce && !selectedTrack && (
              <p className="text-xs text-[var(--text-muted)] px-1">
                {type === "audiobook"
                  ? "Searches Open Library & free LibriVox classics."
                  : type === "video"
                    ? "Videos download to the computer — keep it short."
                    : isSelfServeAdult
                      ? "Tip: include artist + song for the best match. Downloads automatically as high-quality MP3."
                      : "Tip: type artist + song for the best clean match."}
              </p>
            )}

            {searchedOnce &&
              !searching &&
              results.length === 0 &&
              librivoxResults.length === 0 &&
              !selectedTrack && (
                <EmptyState
                  icon={<Search className="w-5 h-5" />}
                  title="Nothing matched"
                  description={
                    type === "audiobook"
                      ? "Try another title or switch to “Type a title” to ask for any book."
                      : "Try a different spelling or include the artist."
                  }
                  action={
                    type === "audiobook" ? (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                          setManualBookTitle(query);
                          setSource("manual");
                        }}
                      >
                        Request “{query}” by title
                      </Button>
                    ) : null
                  }
                />
              )}

            {/* Free public-domain LibriVox audiobooks */}
            {type === "audiobook" && librivoxResults.length > 0 && !selectedTrack && (
              <div className="space-y-1.5">
                <p className="text-xs font-semibold uppercase tracking-wide text-[var(--success)] px-1">
                  Free public-domain audiobooks (LibriVox)
                </p>
                <div className="border border-[var(--success-border)] rounded-[var(--r-lg)] divide-y divide-[var(--border-subtle)] overflow-hidden max-h-52 overflow-y-auto bg-[var(--surface)]">
                  {librivoxResults.map((b) => (
                    <ResultRow
                      key={b.id}
                      item={b}
                      type="audiobook"
                      onSelect={() => {
                        setSelectedTrack(b);
                        setQuery(b.title);
                        setResults([]);
                        setLibrivoxResults([]);
                      }}
                    />
                  ))}
                </div>
              </div>
            )}

            {/* Primary search results (YouTube or Open Library) */}
            {results.length > 0 && !selectedTrack && (
              <div className="space-y-1.5">
                {type === "audiobook" && librivoxResults.length > 0 && (
                  <p className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)] px-1">
                    Open Library
                  </p>
                )}
                <div className="border border-[var(--border-subtle)] rounded-[var(--r-lg)] divide-y divide-[var(--border-subtle)] overflow-hidden max-h-80 overflow-y-auto bg-[var(--surface)]">
                  {results.map((r) => (
                    <ResultRow
                      key={r.id}
                      item={r}
                      type={type}
                      onSelect={() => {
                        setSelectedTrack(r);
                        setQuery(r.title);
                        setResults([]);
                        setLibrivoxResults([]);
                      }}
                    />
                  ))}
                </div>
              </div>
            )}

            {selectedTrack && (
              <SelectedTrackCard
                track={selectedTrack}
                type={type}
                duplicateInfo={duplicateInfo}
                profile={profile}
                onClear={() => {
                  setSelectedTrack(null);
                  setDuplicateInfo(null);
                }}
              />
            )}
          </div>
        )}

        {/* Paste YouTube URL or playlist */}
        {source === "url" && type !== "audiobook" && (
          <UrlPasteSection
            urlInput={urlInput}
            urlTitle={urlTitle}
            urlPreview={urlPreview}
            playlistInfo={playlistInfo}
            playlistSelected={playlistSelected}
            onTogglePlaylistTrack={(id) =>
              setPlaylistSelected((prev) => {
                const next = new Set(prev);
                if (next.has(id)) next.delete(id);
                else next.add(id);
                return next;
              })
            }
            onSelectAllPlaylist={() =>
              setPlaylistSelected(new Set((playlistInfo?.tracks || []).map((t) => t.id)))
            }
            onClearPlaylistSelection={() => setPlaylistSelected(new Set())}
            urlLoading={urlLoading}
            urlError={urlError}
            onUrlChange={handleUrlChange}
            onUrlTitleChange={setUrlTitle}
            onClearUrl={() => {
              setUrlInput("");
              setUrlTitle("");
              setUrlPreview(null);
              setPlaylistInfo(null);
              setPlaylistSelected(new Set());
              setUrlError(null);
            }}
          />
        )}

        {/* Free-text audiobook request */}
        {source === "manual" && type === "audiobook" && (
          <div className="space-y-3">
            <p className="text-sm text-[var(--text-muted)]">
              Can't find the exact book or edition in search? Type the title and author so a grown-up knows which book to grab.
            </p>
            <div>
              <Label htmlFor="manual-book-title" required>
                Book title
              </Label>
              <Input
                id="manual-book-title"
                size="lg"
                value={manualBookTitle}
                onChange={(e) => setManualBookTitle(e.target.value)}
                placeholder="e.g. Percy Jackson: The Sea of Monsters (Book 2)"
              />
            </div>
            <div>
              <Label htmlFor="manual-book-author" hint="Optional — helps a grown-up find the right version">
                Author
              </Label>
              <Input
                id="manual-book-author"
                value={manualBookAuthor}
                onChange={(e) => setManualBookAuthor(e.target.value)}
                placeholder="e.g. Rick Riordan"
              />
            </div>
          </div>
        )}

        {/* Sister's picks (Family library) */}
        {source === "family" && (
          <div className="space-y-3">
            <p className="text-sm text-[var(--text-muted)]">
              Already approved on{" "}
              <strong className="text-[var(--text-primary)]">
                {otherProfile?.label || "the other device"}
              </strong>{" "}
              — tap to request it for {profileMeta.definiteLabel} too!
            </p>
            {familyLoading ? (
              <div className="flex items-center justify-center py-8 text-sm text-[var(--text-muted)] gap-2">
                <Loader2 className="w-4 h-4 animate-spin" /> Loading family library…
              </div>
            ) : familyFiltered.length === 0 ? (
              <EmptyState
                icon={<Heart className="w-5 h-5" />}
                title={`No new ${TYPE_LABELS[type].toLowerCase()} to borrow`}
                description={`Everything ready on ${otherProfile?.label || "the other device"} is already on ${profileMeta.definiteLabel}.`}
              />
            ) : (
              <div className="border border-[var(--border-subtle)] rounded-[var(--r-lg)] divide-y divide-[var(--border-subtle)] max-h-96 overflow-y-auto">
                {familyFiltered.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center gap-3 p-3 bg-[var(--surface)] hover:bg-[var(--surface-2)] transition-colors"
                  >
                    {item.thumbnail ? (
                      <img
                        src={thumbUrl(item.thumbnail)}
                        alt=""
                        className="w-11 h-11 rounded object-cover flex-shrink-0 bg-[var(--surface-2)]"
                      />
                    ) : (
                      <div className="w-11 h-11 rounded bg-[var(--surface-2)] flex items-center justify-center text-[var(--text-muted)] flex-shrink-0">
                        {item.type === "audiobook" ? (
                          <Book className="w-4 h-4" />
                        ) : item.type === "video" ? (
                          <Film className="w-4 h-4" />
                        ) : (
                          <Music className="w-4 h-4" />
                        )}
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-[var(--text-primary)] truncate">
                        {item.title}
                      </p>
                      <p className="text-xs text-[var(--text-muted)] mt-0.5">
                        {otherProfile?.emoji} On {otherProfile?.label}
                        {item.duration && item.duration !== "Unknown" ? ` · ${item.duration}` : ""}
                      </p>
                    </div>
                    <Button
                      size="sm"
                      variant="primary"
                      disabled={submitting}
                      onClick={() => handleQuickFamilyRequest(item)}
                      iconLeft={<Sparkles className="w-3.5 h-3.5" />}
                    >
                      {isParent ? "Add" : "Ask for it"}
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Inline confirmation & submit bar when ready */}
        <AnimatePresence>
          {source !== "family" && payloads.length > 0 && (
            <motion.div
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 6 }}
              className="pt-4 border-t border-[var(--border-subtle)] space-y-3"
            >
              <div className="text-xs text-[var(--text-secondary)] p-3 bg-[var(--info-soft)] border border-[var(--info-border)] rounded-[var(--r-md)] space-y-1">
                <p className="font-semibold text-[var(--text-primary)]">What happens next:</p>
                {!isAutoApproved && (
                  <p>• A grown-up reviews your request (they see the title before approving).</p>
                )}
                {type === "audiobook" ? (
                  <p>
                    • Audiobooks are uploaded manually, then show up ready to download in{" "}
                    <strong>
                      {isParent ? "Dashboard → Needs upload" : isSelfServeAdult ? "My music" : "My requests"}
                    </strong>
                    .
                  </p>
                ) : (
                  <p>
                    • {isAutoApproved ? "Starts downloading right away." : "Once approved, it downloads automatically."}{" "}
                    Find it under{" "}
                    <strong>
                      {isParent ? "Dashboard → Library" : isSelfServeAdult ? "My music" : "My requests"}
                    </strong>{" "}
                    when ready.
                  </p>
                )}
              </div>

              <div className="flex items-center justify-end gap-3">
                <Button
                  variant="primary"
                  size="lg"
                  fullWidth
                  loading={submitting}
                  disabled={!canSubmit}
                  onClick={handleSubmit}
                  iconLeft={<Sparkles className="w-4 h-4" />}
                >
                  {payloads.length > 1
                    ? isAutoApproved
                      ? `Download ${payloads.length} tracks to ${profileMeta.label}`
                      : `Send ${payloads.length} requests`
                    : isAutoApproved
                      ? type === "audiobook"
                        ? "Add to upload list"
                        : `Download to ${profileMeta.label}`
                      : "Send request"}
                </Button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </Card>
    </div>
  );
}

/* ─── Search result row ─────────────────────────────────────────────────── */
function ResultRow({ item, type, onSelect }) {
  return (
    <button
      type="button"
      onClick={onSelect}
      className="w-full flex items-start gap-3 p-3 text-left hover:bg-[var(--surface-2)] transition-colors cursor-pointer"
    >
      {item.thumbnail ? (
        <img
          src={thumbUrl(item.thumbnail)}
          alt=""
          className={cx(
            "rounded object-cover bg-[var(--surface-2)] flex-shrink-0",
            type === "audiobook" ? "w-10 h-14" : "w-12 h-12",
          )}
        />
      ) : (
        <div
          className={cx(
            "rounded bg-[var(--surface-2)] flex items-center justify-center text-[var(--text-muted)] flex-shrink-0",
            type === "audiobook" ? "w-10 h-14" : "w-12 h-12",
          )}
        >
          {type === "audiobook" ? (
            <Book className="w-4 h-4" />
          ) : type === "video" ? (
            <Film className="w-4 h-4" />
          ) : (
            <Music className="w-4 h-4" />
          )}
        </div>
      )}
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-[var(--text-primary)] truncate">
          {item.title}
        </p>
        <div className="flex items-center gap-1.5 flex-wrap mt-0.5">
          {item.isCleanLabelled && (
            <Badge tone="success" size="xs">
              Clean
            </Badge>
          )}
          {item.source === "librivox" && (
            <Badge tone="success" size="xs">
              Free · LibriVox
            </Badge>
          )}
          <span className="text-xs text-[var(--text-muted)] truncate">
            {type === "audiobook"
              ? `${item.author}${item.year ? ` · ${item.year}` : ""}${item.duration ? ` · ${item.duration}` : ""}`
              : item.duration || "—"}
          </span>
        </div>
      </div>
    </button>
  );
}

/* ─── Selected track preview ────────────────────────────────────────────── */
function SelectedTrackCard({ track, type, duplicateInfo, profile, onClear }) {
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-3 p-3 bg-[var(--brand-soft)] border border-[var(--brand-soft-strong)] rounded-[var(--r-lg)]">
        {track.thumbnail ? (
          <img
            src={thumbUrl(track.thumbnail)}
            alt=""
            className={cx(
              "rounded object-cover bg-[var(--surface-2)] flex-shrink-0",
              type === "audiobook" ? "w-10 h-14" : "w-12 h-12",
            )}
          />
        ) : null}
        <div className="min-w-0 flex-1">
          <p className="text-xs font-medium text-[var(--brand)] uppercase tracking-wide mb-0.5">
            Selected
          </p>
          <p className="text-sm font-semibold text-[var(--text-primary)] truncate">
            {track.title}
          </p>
          <p className="text-xs text-[var(--text-secondary)] truncate">
            {type === "audiobook"
              ? `by ${track.author}${track.duration ? ` · ${track.duration}` : ""}`
              : track.duration || "—"}
          </p>
          <div className="flex items-center gap-1.5 mt-1">
            {track.isCleanLabelled && (
              <Badge tone="success" size="xs">
                Clean
              </Badge>
            )}
            {track.source === "librivox" && (
              <Badge tone="success" size="xs">
                Free · LibriVox
              </Badge>
            )}
          </div>
        </div>
        <div className="flex items-center gap-1 flex-shrink-0">
          <CheckCircle className="w-5 h-5 text-[var(--brand)]" />
          <button
            type="button"
            onClick={onClear}
            className="text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)] px-1.5 py-1"
          >
            Change
          </button>
        </div>
      </div>
      {duplicateMessage(duplicateInfo, profile) && (
        <div className="flex items-start gap-2 p-3 bg-[var(--warning-soft)] border border-[var(--warning-border)] rounded-[var(--r-md)]">
          <AlertTriangle className="w-4 h-4 text-[var(--warning)] flex-shrink-0 mt-0.5" />
          <p className="text-sm text-[var(--text-secondary)]">
            <span className="font-medium text-[var(--text-primary)]">Already have it.</span>{" "}
            {duplicateMessage(duplicateInfo, profile)}{" "}
            {duplicateInfo?.sameProfile > 0
              ? "Adding it again won't download a second copy."
              : "You can still add it — it'll be downloaded for this device too."}
          </p>
        </div>
      )}
    </div>
  );
}

/* ─── URL & Playlist paste section ──────────────────────────────────────── */
function UrlPasteSection({
  urlInput,
  urlTitle,
  urlPreview,
  playlistInfo,
  playlistSelected,
  onTogglePlaylistTrack,
  onSelectAllPlaylist,
  onClearPlaylistSelection,
  urlLoading,
  urlError,
  onUrlChange,
  onUrlTitleChange,
  onClearUrl,
}) {
  return (
    <div className="space-y-3">
      <div>
        <Label
          htmlFor="yt-url"
          hint="Paste any YouTube video or playlist link."
        >
          YouTube URL
        </Label>
        <div className="relative">
          <LinkIcon className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--text-muted)] pointer-events-none" />
          <Input
            id="yt-url"
            size="lg"
            value={urlInput}
            onChange={(e) => onUrlChange(e.target.value)}
            placeholder="https://youtube.com/watch?v=… or playlist?list=…"
            className="pl-10 pr-10"
          />
          {urlLoading && (
            <Loader2 className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--brand)] animate-spin" />
          )}
          {urlInput && !urlLoading && (
            <button
              type="button"
              onClick={onClearUrl}
              aria-label="Clear"
              className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)] p-1"
            >
              ×
            </button>
          )}
        </div>
        {urlError && (
          <p className="text-sm text-[var(--danger)] mt-2 flex items-start gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5 flex-shrink-0 mt-0.5" />
            {urlError}
          </p>
        )}
      </div>

      {/* Playlist track picker */}
      {playlistInfo && (
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2">
              <ListMusic className="w-4 h-4 text-[var(--brand)]" />
              <span className="text-sm font-semibold text-[var(--text-primary)]">
                {playlistInfo.title}
              </span>
              <Badge tone="brand" size="xs">
                {playlistSelected.size} of {playlistInfo.tracks.length} selected
              </Badge>
            </div>
            <div className="flex items-center gap-2 text-xs">
              <button
                type="button"
                onClick={onSelectAllPlaylist}
                className="text-[var(--brand)] hover:underline"
              >
                Select all
              </button>
              <span className="text-[var(--border-default)]">·</span>
              <button
                type="button"
                onClick={onClearPlaylistSelection}
                className="text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                Clear
              </button>
            </div>
          </div>

          <div className="border border-[var(--border-subtle)] rounded-[var(--r-lg)] divide-y divide-[var(--border-subtle)] max-h-72 overflow-y-auto bg-[var(--surface)]">
            {playlistInfo.tracks.map((t) => {
              const checked = playlistSelected.has(t.id);
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => onTogglePlaylistTrack(t.id)}
                  className={cx(
                    "w-full flex items-center gap-3 p-2.5 text-left transition-colors cursor-pointer",
                    checked ? "bg-[var(--brand-soft)]/50" : "hover:bg-[var(--surface-2)]",
                  )}
                >
                  <span
                    className={cx(
                      "w-5 h-5 rounded flex items-center justify-center flex-shrink-0 border transition-colors",
                      checked
                        ? "bg-[var(--brand)] border-[var(--brand)] text-[var(--brand-on)]"
                        : "border-[var(--border-strong)] bg-[var(--surface)]",
                    )}
                  >
                    {checked && <Check className="w-3.5 h-3.5" />}
                  </span>
                  {t.thumbnail && (
                    <img
                      src={thumbUrl(t.thumbnail)}
                      alt=""
                      className="w-10 h-10 rounded object-cover flex-shrink-0 bg-[var(--surface-2)]"
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-[var(--text-primary)] truncate">
                      {t.title}
                    </p>
                    <p className="text-xs text-[var(--text-muted)]">
                      {t.duration || "—"}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Single video preview */}
      <AnimatePresence>
        {!playlistInfo && isYouTubeUrl(urlInput) && !urlError && (
          <motion.div
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            className="space-y-3"
          >
            {urlPreview?.thumbnail && (
              <div className="flex items-center gap-3 p-3 bg-[var(--surface-2)] rounded-[var(--r-lg)] border border-[var(--border-subtle)]">
                <img
                  src={thumbUrl(urlPreview.thumbnail)}
                  alt=""
                  className="w-20 h-14 rounded object-cover"
                />
                <div className="min-w-0">
                  <Badge tone="success" size="xs" icon={<CheckCircle className="w-3 h-3" />}>
                    Video found
                  </Badge>
                  {urlPreview.title && (
                    <p className="text-sm text-[var(--text-primary)] mt-1 line-clamp-2">
                      {urlPreview.title}
                    </p>
                  )}
                </div>
              </div>
            )}
            <div>
              <Label htmlFor="yt-title" hint="Becomes the library title — keep it tidy.">
                Title
              </Label>
              <Input
                id="yt-title"
                size="lg"
                value={urlTitle}
                onChange={(e) => onUrlTitleChange(e.target.value)}
                placeholder="e.g. Artist - Song name"
              />
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/* ─── Success card ──────────────────────────────────────────────────────── */
function SuccessCard({ submitted, onAddAnother }) {
  const { type, isParent, isSelfServeAdult, profile, count = 1 } = submitted;
  const meta = getProfileMeta(profile);
  const autoApproved = isParent || isSelfServeAdult;
  return (
    <motion.div
      initial={{ scale: 0.95, opacity: 0 }}
      animate={{ scale: 1, opacity: 1 }}
      className="max-w-md mx-auto mt-10"
    >
      <Card
        padding="lg"
        className="relative border-[var(--success-border)] bg-[var(--success-soft)] text-center overflow-visible"
      >
        <ConfettiBurst />
        <div className="w-14 h-14 rounded-full bg-[var(--success-solid)] text-white flex items-center justify-center mx-auto mb-4">
          <CheckCircle className="w-7 h-7" />
        </div>
        <h2 className="text-xl font-bold text-[var(--text-primary)]">
          {autoApproved
            ? type === "audiobook"
              ? "Added to the upload list"
              : count > 1
                ? `Downloading ${count} tracks for ${meta.label}`
                : `Downloading for ${meta.label}!`
            : count > 1
              ? `Sent ${count} requests!`
              : "Request sent!"}
        </h2>
        <p className="text-sm text-[var(--text-secondary)] mt-2 max-w-xs mx-auto">
          {isParent
            ? type === "audiobook"
              ? "Open Dashboard → Needs upload to attach the audiobook files."
              : "Track the download in Dashboard → Library."
            : isSelfServeAdult
              ? "Track progress and grab your MP3 or Denon USB ZIP in My music."
              : "A grown-up will review it soon. Check My requests to grab it once it's ready."}
        </p>
        <div className="flex items-center justify-center gap-2 flex-wrap mt-5">
          <Button variant="primary" onClick={onAddAnother}>
            Add another
          </Button>
          <Button
            as={RouterLink}
            to="/dashboard"
            variant="secondary"
            iconRight={<ArrowRight className="w-4 h-4" />}
          >
            {isParent ? "Open Dashboard" : isSelfServeAdult ? "My music" : "My requests"}
          </Button>
        </div>
      </Card>
    </motion.div>
  );
}
