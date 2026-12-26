import { useMemo, useState } from "react";
import { AnimatePresence } from "framer-motion";
import {
  ChevronDown,
  ChevronRight,
  Music,
  X,
  Archive,
  CheckCircle2,
  Sparkles,
} from "lucide-react";
import useStore from "../../store/useStore";
import { PROFILE_LIST, getProfileMeta } from "../../config/profiles";
import {
  Button,
  SearchField,
  Select,
  EmptyState,
  Badge,
  Card,
  cx,
} from "../ui";
import RequestRow from "./RequestRow";

function parseArtist(title) {
  const idx = title.indexOf(" - ");
  return idx > 0 ? title.substring(0, idx).trim() : null;
}

const SORT_FNS = {
  recent: (a, b) => new Date(b.created_at) - new Date(a.created_at),
  oldest: (a, b) => new Date(a.created_at) - new Date(b.created_at),
  "title-asc": (a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: "base" }),
  "title-desc": (a, b) => b.title.localeCompare(a.title, undefined, { sensitivity: "base" }),
  downloaded: (a, b) => {
    if (a.downloaded_at && b.downloaded_at)
      return new Date(b.downloaded_at) - new Date(a.downloaded_at);
    if (a.downloaded_at) return -1;
    if (b.downloaded_at) return 1;
    return new Date(b.created_at) - new Date(a.created_at);
  },
};

const SORT_OPTIONS = [
  { value: "recent", label: "Most recent" },
  { value: "oldest", label: "Oldest first" },
  { value: "title-asc", label: "Title A → Z" },
  { value: "title-desc", label: "Title Z → A" },
  { value: "downloaded", label: "Recently downloaded" },
];

export default function LibraryView({
  requests,
  userRole,
  userProfile,
  onDelete,
  onRetry,
  onRename,
  onToggleSynced,
  onShowUploadGuide,
}) {
  const downloadBundle = useStore((s) => s.downloadBundle);
  const showToast = useStore((s) => s.showToast);

  const isChild = userRole === "child";
  const profileMeta = getProfileMeta(userProfile);

  // Kid-friendly quick filter pill: "all" | "ready-new" | "waiting" | "synced"
  const [kidTab, setKidTab] = useState("all");

  // Shared / parent filter state
  const [searchQ, setSearchQ] = useState("");
  const [filterStatus, setFilterStatus] = useState("all");
  const [filterType, setFilterType] = useState("all");
  const [filterProfile, setFilterProfile] = useState("all");
  const [filterArtist, setFilterArtist] = useState("all");
  const [filterSync, setFilterSync] = useState("all");
  const [sortBy, setSortBy] = useState("recent");
  const [groupByArtist, setGroupByArtist] = useState(false);

  // Multi-select for batch ZIP download
  const [selected, setSelected] = useState(new Set());
  const [bundling, setBundling] = useState(false);
  const [lastBundledIds, setLastBundledIds] = useState([]);

  const artists = useMemo(() => {
    const set = new Set();
    requests.forEach((r) => {
      const a = parseArtist(r.title);
      if (a) set.add(a);
    });
    return [...set].sort();
  }, [requests]);

  const downloadCounts = useMemo(() => {
    const counts = {};
    requests.forEach((r) => {
      if (r.status === "completed") {
        const k = r.title.toLowerCase();
        counts[k] = (counts[k] || 0) + 1;
      }
    });
    return counts;
  }, [requests]);

  // Tracks ready to copy onto device (completed with files and not yet marked synced)
  const readyUnsynced = useMemo(
    () =>
      requests.filter(
        (r) =>
          r.status === "completed" &&
          !!r.file_path &&
          !r.synced_at &&
          r.type !== "video",
      ),
    [requests],
  );

  const waitingCount = useMemo(
    () =>
      requests.filter((r) =>
        ["pending", "approved", "downloading"].includes(r.status),
      ).length,
    [requests],
  );

  const syncedCount = useMemo(
    () =>
      requests.filter((r) => r.status === "completed" && !!r.synced_at).length,
    [requests],
  );

  const filtered = useMemo(() => {
    const result = requests.filter((r) => {
      if (isChild) {
        if (kidTab === "ready-new") {
          if (r.status !== "completed" || !r.file_path || r.synced_at) return false;
        } else if (kidTab === "waiting") {
          if (!["pending", "approved", "downloading"].includes(r.status)) return false;
        } else if (kidTab === "synced") {
          if (r.status !== "completed" || !r.synced_at) return false;
        }
      } else {
        if (filterStatus !== "all" && r.status !== filterStatus) return false;
        if (filterProfile !== "all" && r.profile !== filterProfile) return false;
        if (filterArtist !== "all" && parseArtist(r.title) !== filterArtist) return false;
        if (filterSync === "synced" && !r.synced_at) return false;
        if (filterSync === "unsynced" && (r.status !== "completed" || r.synced_at)) return false;
      }
      if (filterType !== "all" && r.type !== filterType) return false;
      if (searchQ && !r.title.toLowerCase().includes(searchQ.toLowerCase())) return false;
      return true;
    });
    return result.sort(SORT_FNS[sortBy] || SORT_FNS.recent);
  }, [
    requests,
    isChild,
    kidTab,
    filterStatus,
    filterType,
    filterProfile,
    filterArtist,
    filterSync,
    searchQ,
    sortBy,
  ]);

  const hasActiveFilter = isChild
    ? Boolean(searchQ || filterType !== "all" || kidTab !== "all")
    : Boolean(
        searchQ ||
          filterStatus !== "all" ||
          filterType !== "all" ||
          filterProfile !== "all" ||
          filterArtist !== "all" ||
          filterSync !== "all",
      );

  const clearFilters = () => {
    setSearchQ("");
    setKidTab("all");
    setFilterStatus("all");
    setFilterType("all");
    setFilterProfile("all");
    setFilterArtist("all");
    setFilterSync("all");
  };

  const toggleSelect = (id) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleDownloadZip = async (ids) => {
    if (!ids.length) return;
    setBundling(true);
    try {
      await downloadBundle(ids);
      setLastBundledIds(ids);
      setSelected(new Set());
      showToast(
        `Downloaded ZIP with ${ids.length} item${ids.length === 1 ? "" : "s"}!`,
        "success",
      );
    } catch {
      showToast("Couldn't create ZIP — try again.", "error");
    } finally {
      setBundling(false);
    }
  };

  const handleMarkBundledSynced = async () => {
    const ids = lastBundledIds;
    setLastBundledIds([]);
    for (const id of ids) {
      await onToggleSynced?.(id, true);
    }
    showToast(`Marked ${ids.length} item${ids.length === 1 ? "" : "s"} as on ${profileMeta.shortLabel}!`, "success");
  };

  const downloadableSelectedIds = useMemo(
    () =>
      filtered
        .filter((r) => selected.has(r.id) && r.status === "completed" && r.file_path)
        .map((r) => r.id),
    [filtered, selected],
  );

  const grouped = useMemo(() => {
    if (!groupByArtist) return null;
    const map = {};
    filtered.forEach((r) => {
      const a = parseArtist(r.title) || "Unknown artist";
      (map[a] = map[a] || []).push(r);
    });
    return Object.entries(map).sort(([a], [b]) => a.localeCompare(b));
  }, [filtered, groupByArtist]);

  return (
    <div className="space-y-4">
      {/* Kid-friendly "Ready to grab" banner when multiple new tracks are waiting to copy */}
      {isChild && readyUnsynced.length > 0 && (
        <Card className="border-[var(--brand-soft-strong)] bg-[var(--brand-soft)]/70">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-start gap-2.5 min-w-0">
              <Sparkles className="w-5 h-5 text-[var(--brand)] flex-shrink-0 mt-0.5" />
              <div className="min-w-0">
                <p className="text-sm font-semibold text-[var(--text-primary)]">
                  {readyUnsynced.length} new {readyUnsynced.length === 1 ? "item" : "items"} ready for {profileMeta.definiteLabel}!
                </p>
                <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                  {userProfile === "dap"
                    ? "Grab them in one ZIP — already sorted into Music & Audiobooks folders with cover.jpg."
                    : userProfile === "sebastiano"
                      ? "Grab them in one ZIP — already sorted into Music/Artist folders ready for your Denon USB stick."
                      : "Grab them in one ZIP, ready to upload in Yoto Studio or the Yoto app."}
                </p>
              </div>
            </div>
            <Button
              size="sm"
              variant="primary"
              loading={bundling}
              onClick={() => handleDownloadZip(readyUnsynced.map((r) => r.id))}
              iconLeft={<Archive className="w-4 h-4" />}
            >
              Grab all new (.zip)
            </Button>
          </div>
        </Card>
      )}

      {/* Post-ZIP prompt to mark those tracks as synced */}
      {lastBundledIds.length > 0 && onToggleSynced && (
        <Card className="border-[var(--success-border)] bg-[var(--success-soft)]">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <p className="text-sm text-[var(--text-primary)]">
              Copied those {lastBundledIds.length} items onto {profileMeta.definiteLabel}?
            </p>
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                variant="success"
                onClick={handleMarkBundledSynced}
                iconLeft={<CheckCircle2 className="w-4 h-4" />}
              >
                Mark as on {profileMeta.shortLabel}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setLastBundledIds([])}>
                Not yet
              </Button>
            </div>
          </div>
        </Card>
      )}

      {/* Kid quick filter pills */}
      {isChild ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="Filter requests">
            {[
              { id: "all", label: "All", count: requests.length },
              { id: "ready-new", label: "Ready to grab", count: readyUnsynced.length, highlight: readyUnsynced.length > 0 },
              { id: "waiting", label: "Waiting", count: waitingCount },
              { id: "synced", label: `On ${profileMeta.shortLabel}`, count: syncedCount },
            ].map((pill) => {
              const active = kidTab === pill.id;
              return (
                <button
                  key={pill.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setKidTab(pill.id)}
                  className={cx(
                    "inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[var(--r-pill)] text-xs font-semibold border transition-colors cursor-pointer",
                    active
                      ? "bg-[var(--brand)] text-[var(--brand-on)] border-[var(--brand)]"
                      : "bg-[var(--surface)] text-[var(--text-secondary)] border-[var(--border-default)] hover:bg-[var(--surface-2)]",
                  )}
                >
                  {pill.label}
                  <span
                    className={cx(
                      "px-1.5 py-0.2 rounded-full text-[11px] tabular-nums",
                      active
                        ? "bg-white/20 text-[var(--brand-on)]"
                        : pill.highlight
                          ? "bg-[var(--brand-soft)] text-[var(--brand)]"
                          : "bg-[var(--surface-2)] text-[var(--text-muted)]",
                    )}
                  >
                    {pill.count}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <SearchField
              value={searchQ}
              onChange={setSearchQ}
              placeholder="Search your songs & books…"
              className="flex-1 min-w-[12rem]"
            />
            <FilterChip
              label="Type"
              value={filterType}
              onChange={setFilterType}
              options={[
                { value: "all", label: "All" },
                { value: "music", label: "Music" },
                { value: "audiobook", label: "Audiobook" },
                { value: "video", label: "Video" },
              ]}
            />
          </div>
        </div>
      ) : (
        /* Parent full toolbar */
        <div className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-2">
            <SearchField
              value={searchQ}
              onChange={setSearchQ}
              placeholder="Search titles or artists…"
            />
            <Button
              variant={groupByArtist ? "primary" : "secondary"}
              onClick={() => setGroupByArtist((v) => !v)}
            >
              Group by artist
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <FilterChip
              label="Sort"
              value={sortBy}
              onChange={setSortBy}
              options={SORT_OPTIONS}
            />
            <FilterChip
              label="Status"
              value={filterStatus}
              onChange={setFilterStatus}
              options={[
                { value: "all", label: "All" },
                { value: "completed", label: "Ready" },
                { value: "downloading", label: "Downloading" },
                { value: "pending", label: "Pending" },
                { value: "approved", label: "Approved" },
                { value: "failed", label: "Failed" },
                { value: "rejected", label: "Rejected" },
              ]}
            />
            <FilterChip
              label="Type"
              value={filterType}
              onChange={setFilterType}
              options={[
                { value: "all", label: "All" },
                { value: "music", label: "Music" },
                { value: "video", label: "Video" },
                { value: "audiobook", label: "Audiobook" },
              ]}
            />
            <FilterChip
              label="Profile"
              value={filterProfile}
              onChange={setFilterProfile}
              options={[
                { value: "all", label: "All" },
                ...PROFILE_LIST.map((p) => ({ value: p.key, label: p.label })),
              ]}
            />
            <FilterChip
              label="Synced"
              value={filterSync}
              onChange={setFilterSync}
              options={[
                { value: "all", label: "All" },
                { value: "unsynced", label: "Not yet copied" },
                { value: "synced", label: "On device" },
              ]}
            />
            {artists.length > 0 && (
              <FilterChip
                label="Artist"
                value={filterArtist}
                onChange={setFilterArtist}
                options={[
                  { value: "all", label: "All" },
                  ...artists.map((a) => ({ value: a, label: a })),
                ]}
              />
            )}
            {hasActiveFilter && (
              <button
                onClick={clearFilters}
                className="inline-flex items-center gap-1 text-xs text-[var(--text-muted)] hover:text-[var(--danger)] px-2 py-1"
              >
                <X className="w-3 h-3" />
                Clear filters
              </button>
            )}
            {hasActiveFilter && (
              <span className="ml-auto text-xs text-[var(--text-muted)] tabular-nums">
                {filtered.length} of {requests.length}
              </span>
            )}
          </div>
        </div>
      )}

      {/* Floating batch ZIP action bar when items are selected */}
      {downloadableSelectedIds.length > 0 && (
        <div className="flex items-center justify-between gap-3 p-3 rounded-[var(--r-lg)] bg-[var(--brand-soft)] border border-[var(--brand-soft-strong)] flex-wrap">
          <span className="text-sm font-medium text-[var(--text-primary)]">
            {downloadableSelectedIds.length} ready{" "}
            {downloadableSelectedIds.length === 1 ? "item" : "items"} selected
          </span>
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="primary"
              loading={bundling}
              onClick={() => handleDownloadZip(downloadableSelectedIds)}
              iconLeft={<Archive className="w-3.5 h-3.5" />}
            >
              Download ZIP ({downloadableSelectedIds.length})
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setSelected(new Set())}
            >
              Clear
            </Button>
          </div>
        </div>
      )}

      {/* List */}
      {filtered.length === 0 ? (
        <EmptyState
          icon={<Music className="w-5 h-5" />}
          title={
            requests.length === 0 ? "No requests yet" : "Nothing matches right now"
          }
          description={
            requests.length === 0
              ? isChild
                ? userProfile === "sebastiano"
                  ? "Head to Add music to download your first track or playlist."
                  : "Head to the Request page to send your first song or book."
                : "Approved and historical requests show up here."
              : "Try switching tabs or clearing your search."
          }
          action={
            hasActiveFilter && (
              <Button size="sm" variant="secondary" onClick={clearFilters}>
                Show all
              </Button>
            )
          }
        />
      ) : grouped ? (
        <div className="space-y-3">
          {grouped.map(([artist, items]) => (
            <ArtistGroup
              key={artist}
              artist={artist}
              items={items}
              downloadCounts={downloadCounts}
              userRole={userRole}
              selected={selected}
              onToggleSelect={toggleSelect}
              onDelete={onDelete}
              onRetry={onRetry}
              onRename={onRename}
              onToggleSynced={onToggleSynced}
              onShowUploadGuide={onShowUploadGuide}
            />
          ))}
        </div>
      ) : (
        <div className="space-y-2">
          <AnimatePresence initial={false}>
            {filtered.map((r) => (
              <RequestRow
                key={r.id}
                request={r}
                downloadCount={downloadCounts[r.title.toLowerCase()] || 0}
                userRole={userRole}
                selectable={r.status === "completed" && !!r.file_path}
                selected={selected.has(r.id)}
                onToggleSelect={toggleSelect}
                onDelete={onDelete}
                onRetry={onRetry}
                onRename={onRename}
                onToggleSynced={onToggleSynced}
                onShowUploadGuide={onShowUploadGuide}
              />
            ))}
          </AnimatePresence>
        </div>
      )}
    </div>
  );
}

function FilterChip({ label, value, onChange, options }) {
  const active = value !== "all";
  return (
    <div className="inline-flex items-center gap-1.5 text-xs">
      <span className={cx("font-medium", active ? "text-[var(--text-primary)]" : "text-[var(--text-muted)]")}>
        {label}
      </span>
      <Select size="sm" value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </Select>
    </div>
  );
}

function ArtistGroup({
  artist,
  items,
  downloadCounts,
  userRole,
  selected,
  onToggleSelect,
  onDelete,
  onRetry,
  onRename,
  onToggleSynced,
  onShowUploadGuide,
}) {
  const [open, setOpen] = useState(true);
  const ready = items.filter((r) => r.status === "completed").length;

  return (
    <div className="border border-[var(--border-subtle)] rounded-[var(--r-lg)] overflow-hidden bg-[var(--surface)]">
      <button
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-center gap-2 px-4 py-2.5 bg-[var(--surface-2)] hover:bg-[var(--border-subtle)] transition-colors text-left"
      >
        {open ? (
          <ChevronDown className="w-4 h-4 text-[var(--text-muted)]" />
        ) : (
          <ChevronRight className="w-4 h-4 text-[var(--text-muted)]" />
        )}
        <span className="text-sm font-semibold text-[var(--text-primary)]">
          {artist}
        </span>
        <Badge tone="neutral" size="xs">
          {items.length} track{items.length !== 1 ? "s" : ""}
          {ready > 0 ? ` · ${ready} ready` : ""}
        </Badge>
      </button>
      {open && (
        <div className="p-2 space-y-2">
          {items.map((r) => (
            <RequestRow
              key={r.id}
              request={r}
              downloadCount={downloadCounts[r.title.toLowerCase()] || 0}
              userRole={userRole}
              selectable={r.status === "completed" && !!r.file_path}
              selected={selected.has(r.id)}
              onToggleSelect={onToggleSelect}
              onDelete={onDelete}
              onRetry={onRetry}
              onRename={onRename}
              onToggleSynced={onToggleSynced}
              onShowUploadGuide={onShowUploadGuide}
            />
          ))}
        </div>
      )}
    </div>
  );
}
