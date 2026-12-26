import { useState, useRef } from "react";
import { motion } from "framer-motion";
import {
  Music,
  BookOpen,
  Film,
  Trash2,
  RotateCcw,
  Download,
  Play,
  Pause,
  UploadCloud,
  Check,
  X,
  AlertTriangle,
  HelpCircle,
  XCircle,
  Pencil,
  ExternalLink,
  Archive,
  CheckCircle2,
  Circle,
  MessageSquare,
} from "lucide-react";
import useStore from "../../store/useStore";
import { thumbUrl } from "../../api/client";
import { getProfileMeta, isSelfServeProfile } from "../../config/profiles";
import {
  Badge,
  StatusBadge,
  Button,
  ConfirmDialog,
  Input,
  Select,
  cx,
} from "../ui";

const ACTIVE_STATUSES = new Set(["pending", "approved", "downloading"]);

const REJECTION_REASONS = [
  { id: "age", label: "Not age-appropriate" },
  { id: "duplicate", label: "Already have this" },
  { id: "inappropriate", label: "Inappropriate content" },
  { id: "quality", label: "Poor audio quality" },
  { id: "other", label: "Other" },
];

const TYPE_META = {
  music: { label: "Music", tone: "neutral", icon: Music },
  video: { label: "Video", tone: "brand", icon: Film },
  audiobook: { label: "Audiobook", tone: "info", icon: BookOpen },
};

function typeMeta(type) {
  return TYPE_META[type] ?? TYPE_META.music;
}

function formatDate(d) {
  if (!d) return "";
  const date = new Date(d);
  const now = new Date();
  const diff = (now - date) / 1000;
  if (diff < 60) return "just now";
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  if (diff < 604800) return `${Math.floor(diff / 86400)}d ago`;
  return date.toLocaleDateString();
}

function looksGeneric(title) {
  if (!title) return true;
  const lower = title.toLowerCase().trim();
  return (
    lower === "video from url" ||
    lower === "youtube video" ||
    lower === "song" ||
    lower.startsWith("untitled")
  );
}

export default function RequestRow({
  request,
  downloadCount = 0,
  userRole,
  selectable = false,
  selected = false,
  onToggleSelect,
  onDelete,
  onApprove,
  onReject,
  onRetry,
  onRename,
  onToggleSynced,
  onMarkUploaded,
  onShowUploadGuide,
}) {
  const profile = getProfileMeta(request.profile);
  const typeInfo = typeMeta(request.type);
  const isParent = userRole === "parent";
  const isDuplicate = downloadCount > 1 && request.status === "completed";
  const isGenericTitle = looksGeneric(request.title);
  const [busy, setBusy] = useState(null);
  const [editingTitle, setEditingTitle] = useState(false);
  const [draftTitle, setDraftTitle] = useState(request.title || "");

  const run = (key, fn) => async (...args) => {
    setBusy(key);
    try {
      await fn(...args);
    } finally {
      setBusy(null);
    }
  };

  const handleSaveRename = async (e) => {
    e.preventDefault();
    const cleaned = draftTitle.trim();
    if (!cleaned || cleaned === request.title) {
      setEditingTitle(false);
      return;
    }
    setBusy("rename");
    try {
      await onRename?.(request.id, cleaned);
      setEditingTitle(false);
    } finally {
      setBusy(null);
    }
  };

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.98 }}
      className={cx(
        "group bg-[var(--surface)] border rounded-[var(--r-lg)] p-3 sm:p-4 transition-colors",
        selected
          ? "border-[var(--brand)] ring-1 ring-[var(--brand)]"
          : "border-[var(--border-subtle)] hover:border-[var(--border-default)]",
      )}
    >
      <div className="flex items-start gap-3">
        {/* Optional bulk-select checkbox */}
        {selectable && (
          <label className="flex items-center pt-1 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={selected}
              onChange={() => onToggleSelect?.(request.id)}
              aria-label={`Select ${request.title}`}
              className="w-4 h-4 rounded border-[var(--border-default)] text-[var(--brand)] focus:ring-[var(--brand)]"
            />
          </label>
        )}

        {/* Thumbnail */}
        <div className="flex-shrink-0">
          {request.thumbnail ? (
            <img
              src={thumbUrl(request.thumbnail)}
              alt=""
              className="w-12 h-12 sm:w-14 sm:h-14 rounded-[var(--r-md)] object-cover bg-[var(--surface-2)]"
            />
          ) : (
            <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-[var(--r-md)] bg-[var(--surface-2)] flex items-center justify-center text-[var(--text-muted)]">
              <typeInfo.icon className="w-5 h-5" />
            </div>
          )}
        </div>

        {/* Main content */}
        <div className="flex-1 min-w-0">
          {/* Title row / inline rename for parents */}
          {editingTitle ? (
            <form onSubmit={handleSaveRename} className="flex items-center gap-1.5 flex-wrap">
              <Input
                size="sm"
                value={draftTitle}
                onChange={(e) => setDraftTitle(e.target.value)}
                autoFocus
                aria-label="Edit title"
                className="flex-1 min-w-[12rem]"
              />
              <Button type="submit" size="xs" variant="primary" loading={busy === "rename"}>
                Save
              </Button>
              <Button
                type="button"
                size="xs"
                variant="ghost"
                onClick={() => {
                  setDraftTitle(request.title || "");
                  setEditingTitle(false);
                }}
              >
                Cancel
              </Button>
            </form>
          ) : (
            <div className="flex items-start gap-1.5">
              <h3 className="text-sm font-semibold text-[var(--text-primary)] leading-snug line-clamp-2 min-w-0 flex-1">
                {request.title || "Untitled"}
                {isGenericTitle && isParent && (
                  <span
                    className="ml-1.5 inline-flex items-center gap-0.5 text-[10px] font-normal text-[var(--warning)] align-middle"
                    title="Generic title — click the pencil to rename"
                  >
                    <AlertTriangle className="w-3 h-3" />
                    generic
                  </span>
                )}
              </h3>
              {isParent && onRename && (
                <button
                  type="button"
                  onClick={() => {
                    setDraftTitle(request.title || "");
                    setEditingTitle(true);
                  }}
                  aria-label={`Rename ${request.title}`}
                  title="Rename"
                  className={cx(
                    "p-1 rounded text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-2)] transition-opacity flex-shrink-0",
                    isGenericTitle ? "opacity-100 text-[var(--warning)]" : "opacity-60 group-hover:opacity-100",
                  )}
                >
                  <Pencil className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          )}

          {/* Meta row — compact badges */}
          <div className="flex items-center flex-wrap gap-1.5 mt-1.5">
            <StatusBadge status={request.status} />
            {request.status === "completed" && request.synced_at && (
              <Badge tone="success" size="xs" icon={<CheckCircle2 className="w-3 h-3" />}>
                On {profile.shortLabel}
              </Badge>
            )}
            <Badge tone={profile.tone} size="xs">
              <span aria-hidden>{profile.emoji}</span> {profile.label}
            </Badge>
            <Badge tone={typeInfo.tone} size="xs">
              {typeInfo.label}
            </Badge>
            {isParent && request.requester_name && (
              <span className="text-[11px] text-[var(--text-muted)]">
                by {request.requester_avatar ? `${request.requester_avatar} ` : ""}
                {request.requester_name}
              </span>
            )}
            {Array.isArray(request.files) && request.files.length > 1 && (
              <Badge tone="neutral" size="xs">
                {request.files.length} parts
              </Badge>
            )}
            <span className="text-[11px] text-[var(--text-muted)]">
              {formatDate(request.created_at)}
            </span>
            {isDuplicate && (
              <Badge tone="warning" size="xs" icon={<AlertTriangle className="w-3 h-3" />}>
                {downloadCount}× downloaded
              </Badge>
            )}
          </div>

          {/* Rejection reason — shown clearly so kids know why it wasn't approved */}
          {request.status === "rejected" && request.rejected_reason && (
            <p className="inline-flex items-start gap-1.5 text-xs text-[var(--text-secondary)] bg-[var(--surface-2)] border border-[var(--border-subtle)] rounded-[var(--r-md)] px-2.5 py-1.5 mt-2">
              <MessageSquare className="w-3.5 h-3.5 text-[var(--text-muted)] flex-shrink-0 mt-0.5" />
              <span>
                <span className="font-medium text-[var(--text-primary)]">Note:</span>{" "}
                {request.rejected_reason}
              </span>
            </p>
          )}

          {/* Error message */}
          {request.status === "failed" && request.error_message && (
            <p className="text-xs text-[var(--danger)] mt-2 line-clamp-2">
              {request.error_message}
            </p>
          )}

          {/* Live download progress — fed by SSE 'progress' events */}
          {request.status === "downloading" && (
            <DownloadProgress progress={request.downloadProgress} />
          )}

          {/* Audio/video preview — only when ready and has playable URL */}
          {request.status === "completed" && request.file_path && (
            <MiniPlayer request={request} className="mt-3" />
          )}

          {/* Action groups — grouped by intent, never mixed */}
          <RowActions
            request={request}
            userRole={userRole}
            busy={busy}
            onApprove={run("approve", onApprove)}
            onReject={run("reject", onReject)}
            onRetry={run("retry", onRetry)}
            onToggleSynced={onToggleSynced ? run("sync", onToggleSynced) : null}
            onMarkUploaded={run("uploaded", onMarkUploaded)}
            onDelete={onDelete}
            onShowUploadGuide={onShowUploadGuide}
          />
        </div>
      </div>
    </motion.div>
  );
}

/* ─── Row Actions — strict grouping ────────────────────────────────────────── */
function RowActions({
  request,
  userRole,
  busy,
  onApprove,
  onReject,
  onRetry,
  onToggleSynced,
  onMarkUploaded,
  onDelete,
  onShowUploadGuide,
}) {
  const currentUserId = useStore((s) => s.user?.id);
  const currentUserProfile = useStore((s) => s.user?.profile);
  const isParent = userRole === "parent";
  const ownsRequest = isParent || request.user_id === currentUserId;
  const canRecover =
    isParent ||
    (isSelfServeProfile(currentUserProfile) && request.profile === currentUserProfile);
  const profile = getProfileMeta(request.profile);
  const lanes = [];

  // Decisions — pending only (with reject reason picker + external preview link)
  if (isParent && request.status === "pending") {
    lanes.push(
      <div key="decisions" className="flex items-center gap-2 flex-wrap">
        <Button
          size="sm"
          variant="success"
          loading={busy === "approve"}
          onClick={() => onApprove(request.id)}
          iconLeft={<Check className="w-4 h-4" />}
        >
          Approve
        </Button>
        <RejectAction
          loading={busy === "reject"}
          onReject={(reason) => onReject(request.id, reason)}
        />
        {request.url && (
          <a
            href={request.url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-xs text-[var(--text-muted)] hover:text-[var(--brand)] px-2 py-1"
          >
            Check source <ExternalLink className="w-3 h-3" />
          </a>
        )}
      </div>,
    );
  }

  // Library — one-tap download, optional rename / ZIP bundle, and "On my device" sync toggle
  if (request.status === "completed" && request.file_path) {
    lanes.push(
      <div key="library" className="flex items-center gap-2 flex-wrap">
        <DownloadAction request={request} />
        {onToggleSynced && request.type !== "video" && (
          <Button
            size="sm"
            variant={request.synced_at ? "subtle" : "secondary"}
            loading={busy === "sync"}
            onClick={() => onToggleSynced(request.id, !request.synced_at)}
            iconLeft={
              request.synced_at ? (
                <CheckCircle2 className="w-3.5 h-3.5 text-[var(--success)]" />
              ) : (
                <Circle className="w-3.5 h-3.5" />
              )
            }
            title={
              request.synced_at
                ? `Marked as on ${profile.definiteLabel} — tap to undo`
                : `Mark once copied onto ${profile.definiteLabel}`
            }
          >
            {request.synced_at ? `On ${profile.shortLabel}` : `Mark on ${profile.shortLabel}`}
          </Button>
        )}
        {canRecover && request.type !== "audiobook" && (
          <Button
            size="sm"
            variant="ghost"
            loading={busy === "retry"}
            onClick={() => onRetry(request.id, request.title)}
            iconLeft={<RotateCcw className="w-3.5 h-3.5" />}
            className="text-[var(--text-muted)]"
            title="Re-download (use if file is broken)"
          >
            Re-download
          </Button>
        )}
      </div>,
    );
  }

  // Audiobook upload — drag-and-drop or click to attach files
  if (
    isParent &&
    request.type === "audiobook" &&
    ["approved", "completed"].includes(request.status)
  ) {
    lanes.push(
      <AudiobookUploadLane
        key="upload"
        request={request}
        onMarkUploaded={onMarkUploaded}
        onShowUploadGuide={onShowUploadGuide}
      />,
    );
  }

  // Recovery — retry failed downloads
  if (canRecover && request.status === "failed" && request.type !== "audiobook") {
    lanes.push(
      <Button
        key="recovery"
        size="sm"
        variant="warning"
        loading={busy === "retry"}
        onClick={() => onRetry(request.id, request.title)}
        iconLeft={<RotateCcw className="w-4 h-4" />}
      >
        Retry download
      </Button>,
    );
  }

  // Lifecycle — cancel (active) or delete (terminal). Owner-gated.
  if (onDelete && ownsRequest) {
    lanes.push(
      <LifecycleAction
        key="lifecycle"
        request={request}
        onDelete={onDelete}
      />,
    );
  }

  if (lanes.length === 0) return null;
  return <div className="flex flex-wrap items-center gap-2.5 mt-3">{lanes}</div>;
}

/* ─── Reject button with reason dialog ──────────────────────────────────── */
function RejectAction({ loading, onReject }) {
  const [open, setOpen] = useState(false);
  const [reasonId, setReasonId] = useState("age");
  const [custom, setCustom] = useState("");

  const handleConfirm = async () => {
    const label =
      reasonId === "other"
        ? custom.trim() || "Not this time"
        : REJECTION_REASONS.find((r) => r.id === reasonId)?.label || "Not appropriate";
    setOpen(false);
    setCustom("");
    await onReject(label);
  };

  return (
    <>
      <Button
        size="sm"
        variant="secondary"
        loading={loading}
        onClick={() => setOpen(true)}
        iconLeft={<X className="w-4 h-4" />}
      >
        Reject
      </Button>
      <ConfirmDialog
        open={open}
        onClose={() => setOpen(false)}
        onConfirm={handleConfirm}
        title="Why reject this request?"
        description="Your niece will see this note so she knows why it wasn't added."
        confirmLabel="Reject request"
        variant="danger"
      >
        <div className="space-y-1.5">
          {REJECTION_REASONS.map((r) => (
            <button
              key={r.id}
              type="button"
              onClick={() => setReasonId(r.id)}
              className={cx(
                "w-full text-left px-3 py-2 rounded-[var(--r-md)] border text-sm transition-colors",
                reasonId === r.id
                  ? "border-[var(--brand)] bg-[var(--brand-soft)] text-[var(--brand)] font-medium"
                  : "border-[var(--border-subtle)] text-[var(--text-primary)] hover:bg-[var(--surface-2)]",
              )}
            >
              {r.label}
            </button>
          ))}
          {reasonId === "other" && (
            <Input
              autoFocus
              value={custom}
              onChange={(e) => setCustom(e.target.value)}
              placeholder="Write a kind note…"
              className="mt-2"
            />
          )}
        </div>
      </ConfirmDialog>
    </>
  );
}

/* ─── Audiobook upload — supports drag-and-drop + chapter order preview ─── */
function AudiobookUploadLane({ request, onMarkUploaded, onShowUploadGuide }) {
  const uploadAudiobook = useStore((s) => s.uploadAudiobook);
  const showToast = useStore((s) => s.showToast);
  const fileInputRef = useRef(null);
  const [staged, setStaged] = useState([]);
  const [dragging, setDragging] = useState(false);
  const [progress, setProgress] = useState(null);
  const [error, setError] = useState(null);

  const stageFiles = (fileList) => {
    const arr = Array.from(fileList || []).sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" }),
    );
    if (arr.length === 0) return;
    setError(null);
    setStaged(arr);
  };

  const handleUpload = async () => {
    if (staged.length === 0) return;
    setError(null);
    setProgress(0);
    try {
      await uploadAudiobook(request.id, staged, setProgress);
      setStaged([]);
      showToast(`Uploaded ${staged.length} audiobook file${staged.length === 1 ? "" : "s"}!`, "success");
    } catch (err) {
      setError(err.response?.data?.error || "Upload failed — try again");
    } finally {
      setProgress(null);
    }
  };

  const isLibriVox = request.url?.includes("librivox.org");

  return (
    <div className="w-full space-y-2">
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept="audio/*,.mp3,.m4a,.m4b,.aac,.ogg,.oga,.opus,.flac,.wav,.aax,.mp4"
        className="hidden"
        onChange={(e) => {
          stageFiles(e.target.files);
          e.target.value = "";
        }}
      />

      {/* Drag-and-drop zone for pending audiobook uploads */}
      {request.status !== "completed" && (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            stageFiles(e.dataTransfer.files);
          }}
          onClick={() => fileInputRef.current?.click()}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              fileInputRef.current?.click();
            }
          }}
          className={cx(
            "flex items-center justify-center gap-2 px-3 py-3 rounded-[var(--r-md)] border-2 border-dashed text-xs cursor-pointer transition-colors",
            dragging
              ? "border-[var(--brand)] bg-[var(--brand-soft)] text-[var(--brand)]"
              : "border-[var(--border-default)] bg-[var(--surface-2)] text-[var(--text-secondary)] hover:border-[var(--brand)]",
          )}
        >
          <UploadCloud className="w-4 h-4 flex-shrink-0" />
          <span>
            Drop MP3 / M4B chapters here, or <strong className="text-[var(--brand)]">browse files</strong>
          </span>
        </div>
      )}

      {/* Staged files preview (sorted naturally so chapter order is clear) */}
      {staged.length > 0 && (
        <div className="p-2.5 rounded-[var(--r-md)] bg-[var(--surface-2)] border border-[var(--border-subtle)] space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[var(--text-primary)]">
              Ready to upload ({staged.length} {staged.length === 1 ? "file" : "files"} in order)
            </span>
            <button
              type="button"
              onClick={() => setStaged([])}
              className="text-xs text-[var(--text-muted)] hover:text-[var(--danger)]"
            >
              Clear
            </button>
          </div>
          <ol className="text-xs text-[var(--text-secondary)] space-y-0.5 max-h-28 overflow-y-auto">
            {staged.map((f, i) => (
              <li key={`${f.name}-${i}`} className="truncate">
                {String(i + 1).padStart(2, "0")}. {f.name}{" "}
                <span className="text-[var(--text-muted)]">({formatBytes(f.size)})</span>
              </li>
            ))}
          </ol>
          <Button
            size="sm"
            variant="primary"
            loading={progress !== null}
            onClick={handleUpload}
            iconLeft={<UploadCloud className="w-4 h-4" />}
          >
            {progress !== null ? `Uploading ${progress}%` : `Upload ${staged.length} file${staged.length === 1 ? "" : "s"}`}
          </Button>
        </div>
      )}

      <div className="flex items-center gap-2 flex-wrap">
        {request.status === "completed" && (
          <Button
            size="sm"
            variant="secondary"
            loading={progress !== null}
            onClick={() => fileInputRef.current?.click()}
            iconLeft={<UploadCloud className="w-4 h-4" />}
          >
            {progress !== null ? `Uploading ${progress}%` : "Replace files"}
          </Button>
        )}
        {request.status !== "completed" && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => onMarkUploaded(request.id)}
            title="Mark done without attaching files (copied to the device by hand)"
          >
            Mark uploaded
          </Button>
        )}
        {isLibriVox && (
          <a
            href={request.url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-xs font-medium text-[var(--success)] hover:underline px-2 py-1"
          >
            Free on LibriVox <ExternalLink className="w-3 h-3" />
          </a>
        )}
        {onShowUploadGuide && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => onShowUploadGuide(request)}
            iconLeft={<HelpCircle className="w-4 h-4" />}
          >
            How to upload
          </Button>
        )}
        {error && <span className="text-xs text-[var(--danger)]">{error}</span>}
      </div>
    </div>
  );
}

/* ─── Download progress bar — live % from SSE ────────────────────────────── */
function DownloadProgress({ progress }) {
  const pct = progress?.percent;
  const stage = progress?.stage;
  const eta = progress?.eta;
  const label = stage === "converting" ? "Converting audio" : "Downloading";
  const etaText =
    eta == null
      ? ""
      : eta >= 120
        ? ` · ~${Math.round(eta / 60)} min left`
        : eta > 0
          ? ` · ~${eta}s left`
          : "";
  return (
    <div className="mt-3">
      <div className="flex items-center justify-between text-xs text-[var(--text-muted)] mb-1">
        <span>
          {label}
          {pct != null ? ` — ${pct}%` : "…"}
          {etaText}
        </span>
      </div>
      <div className="h-1.5 rounded-full bg-[var(--surface-2)] overflow-hidden">
        {pct != null ? (
          <div
            className="h-full rounded-full bg-[var(--brand)] transition-[width] duration-500"
            style={{ width: `${pct}%` }}
          />
        ) : (
          <div className="h-full w-1/3 rounded-full bg-[var(--brand)] animate-pulse" />
        )}
      </div>
    </div>
  );
}

/* ─── Lifecycle Action — cancel or delete depending on state ─────────────── */
function LifecycleAction({ request, onDelete }) {
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const isActive = ACTIVE_STATUSES.has(request.status);
  const hasFile = request.status === "completed" && !!request.file_path;
  const needsConfirm = hasFile;

  const verb = isActive ? "Cancel" : hasFile ? "Delete" : "Remove";

  const handleClick = async () => {
    if (needsConfirm) {
      setConfirmOpen(true);
      return;
    }
    setBusy(true);
    try {
      await onDelete(request.id);
    } finally {
      setBusy(false);
    }
  };

  const handleConfirm = async () => {
    setBusy(true);
    try {
      await onDelete(request.id);
      setConfirmOpen(false);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Button
        size="sm"
        variant="ghost"
        loading={busy && !confirmOpen}
        onClick={handleClick}
        iconLeft={
          isActive ? (
            <XCircle className="w-3.5 h-3.5" />
          ) : (
            <Trash2 className="w-3.5 h-3.5" />
          )
        }
        className="text-[var(--text-muted)] hover:text-[var(--danger)] ml-auto"
      >
        {verb}
      </Button>

      <ConfirmDialog
        open={confirmOpen}
        onClose={() => !busy && setConfirmOpen(false)}
        onConfirm={handleConfirm}
        loading={busy}
        title={`Delete "${request.title}"?`}
        description="This removes the request from the library and deletes the downloaded file from the server. You can request it again later if you change your mind."
        confirmLabel="Delete permanently"
        variant="danger"
      />
    </>
  );
}

/* ─── Mini Player — signed-URL streaming with multi-part chapter selector ── */
function MiniPlayer({ request, className = "" }) {
  const getAccessToken = useStore((s) => s.getAccessToken);
  const [state, setState] = useState("idle");
  const [error, setError] = useState(null);
  const [partIdx, setPartIdx] = useState(0);
  const mediaRef = useRef(null);
  const loadedUrlRef = useRef(null);

  const isVideo = request.type === "video";
  const MediaTag = isVideo ? "video" : "audio";
  const parts =
    Array.isArray(request.files) && request.files.length > 1
      ? request.files
      : null;

  const currentStreamUrl = parts
    ? `/api/stream/${parts[partIdx]?.profile}/${encodeURIComponent(parts[partIdx]?.name || "")}`
    : request.file_path?.replace("/api/downloads/", "/api/stream/");

  const loadAndPlay = async (targetUrl) => {
    setState("loading");
    setError(null);
    try {
      const token = await getAccessToken();
      if (!token) throw new Error("Session expired — log in again");
      if (mediaRef.current) {
        mediaRef.current.src = targetUrl;
        mediaRef.current.load();
        loadedUrlRef.current = targetUrl;
        await mediaRef.current.play().catch(() => {});
      }
      setState("playing");
    } catch (e) {
      loadedUrlRef.current = null;
      setError(e.message || "Preview unavailable");
      setState("error");
    }
  };

  const handleToggle = async () => {
    if (state === "loading") return;

    if (mediaRef.current && loadedUrlRef.current === currentStreamUrl) {
      if (mediaRef.current.paused) {
        await mediaRef.current.play().catch(() => {});
        setState("playing");
      } else {
        mediaRef.current.pause();
        setState("paused");
      }
      return;
    }

    await loadAndPlay(currentStreamUrl);
  };

  const handlePartChange = async (idx) => {
    setPartIdx(idx);
    if (state === "playing" || state === "paused") {
      const nextPart = parts[idx];
      const nextUrl = `/api/stream/${nextPart.profile}/${encodeURIComponent(nextPart.name)}`;
      await loadAndPlay(nextUrl);
    }
  };

  return (
    <div className={cx("flex items-center gap-2 flex-wrap", className, isVideo && "flex-col items-start")}>
      <div className="flex items-center gap-2">
        <Button
          size="xs"
          variant="secondary"
          onClick={handleToggle}
          loading={state === "loading"}
          iconLeft={
            state === "playing" ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />
          }
        >
          {state === "playing" ? "Pause" : state === "paused" ? "Resume" : "Preview"}
        </Button>
        {parts && (
          <Select
            size="sm"
            value={partIdx}
            onChange={(e) => handlePartChange(Number(e.target.value))}
            aria-label="Choose chapter to preview"
          >
            {parts.map((p, i) => (
              <option key={p.name} value={i}>
                Part {i + 1} of {parts.length}
              </option>
            ))}
          </Select>
        )}
      </div>
      <MediaTag
        ref={mediaRef}
        controls
        preload="none"
        onError={() => {
          if (!loadedUrlRef.current) return;
          loadedUrlRef.current = null;
          setError("Preview unavailable");
          setState("error");
        }}
        onEnded={() => setState("paused")}
        onPause={() => state === "playing" && setState("paused")}
        onPlay={() => setState("playing")}
        className={cx(
          "transition-all",
          isVideo ? "rounded-[var(--r-md)]" : "h-8",
          state === "idle" || state === "loading"
            ? "w-0 h-0 overflow-hidden opacity-0 pointer-events-none"
            : isVideo
              ? "w-full max-w-sm max-h-44 bg-black"
              : "w-full max-w-xs",
        )}
      />
      {error && <span className="text-xs text-[var(--danger)]">{error}</span>}
    </div>
  );
}

/* ─── Download Action — one-tap save, optional rename, and ZIP bundle ──── */
function sanitizeFilename(name) {
  // eslint-disable-next-line no-control-regex -- control chars are illegal in filenames
  return name.replace(/[<>:"/\\|?*\x00-\x1f]/g, "").trim().slice(0, 100);
}

function formatBytes(n) {
  if (!n) return "";
  if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(0)} MB`;
  return `${Math.max(1, Math.round(n / 1024))} KB`;
}

function DownloadAction({ request }) {
  const showToast = useStore((s) => s.showToast);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState(null);
  const defaultName = sanitizeFilename(request.title) || "song";
  const [filename, setFilename] = useState(defaultName);
  const [downloading, setDownloading] = useState(false);

  const parts =
    Array.isArray(request.files) && request.files.length > 1
      ? request.files
      : null;

  const fileExt =
    request.file_path?.match(/\.([a-z0-9]+)$/i)?.[1]?.toLowerCase() || "mp3";

  const triggerSave = async (chosenName) => {
    const safeName = sanitizeFilename(chosenName) || defaultName;
    setDownloading(true);
    setError(null);
    try {
      const res = await fetch(request.file_path, { credentials: "include" });
      if (!res.ok) throw new Error("Download failed");
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${safeName}.${fileExt}`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setOpen(false);
    } catch {
      setError("Download failed — try again");
      showToast("Download failed — try again", "error");
    } finally {
      setDownloading(false);
    }
  };

  if (parts) {
    return (
      <>
        <Button
          as="a"
          href={`/api/requests/${request.id}/bundle`}
          download
          size="sm"
          variant="primary"
          iconLeft={<Archive className="w-3.5 h-3.5" />}
        >
          Download all (.zip)
        </Button>
        <Button
          size="sm"
          variant="secondary"
          onClick={() => setOpen(true)}
          iconLeft={<Download className="w-3.5 h-3.5" />}
        >
          {parts.length} parts
        </Button>

        <ConfirmDialog
          open={open}
          onClose={() => setOpen(false)}
          onConfirm={() => setOpen(false)}
          title={`Download ${parts.length} parts`}
          description="Or grab the single .zip above — it already puts all chapters and cover.jpg in one folder."
          confirmLabel="Done"
          variant="primary"
        >
          <ul className="space-y-1.5 max-h-64 overflow-y-auto">
            {parts.map((f, i) => (
              <li key={f.name}>
                <a
                  href={`/api/downloads/${f.profile}/${encodeURIComponent(f.name)}`}
                  download={f.name}
                  className="flex items-center gap-2 px-3 py-2 rounded-[var(--r-md)] border border-[var(--border-subtle)] hover:border-[var(--border-default)] hover:bg-[var(--surface-2)] text-sm text-[var(--text-primary)]"
                >
                  <Download className="w-3.5 h-3.5 text-[var(--brand)] flex-shrink-0" />
                  <span className="min-w-0 flex-1 truncate">
                    Part {i + 1} — {f.name}
                  </span>
                  <span className="text-xs text-[var(--text-muted)] tabular-nums flex-shrink-0">
                    {formatBytes(f.size)}
                  </span>
                </a>
              </li>
            ))}
          </ul>
        </ConfirmDialog>
      </>
    );
  }

  return (
    <>
      {/* One-tap direct download */}
      <Button
        size="sm"
        variant="primary"
        loading={downloading && !open}
        onClick={() => triggerSave(defaultName)}
        iconLeft={<Download className="w-3.5 h-3.5" />}
      >
        Download
      </Button>
      {/* Optional rename-before-saving modal */}
      <Button
        size="sm"
        variant="ghost"
        onClick={() => {
          setFilename(defaultName);
          setError(null);
          setOpen(true);
        }}
        title="Download with a different filename"
        aria-label={`Download ${request.title} with custom filename`}
        className="text-[var(--text-muted)] px-2"
      >
        <Pencil className="w-3.5 h-3.5" />
      </Button>

      <ConfirmDialog
        open={open}
        onClose={() => !downloading && setOpen(false)}
        onConfirm={() => triggerSave(filename)}
        loading={downloading}
        title="Download as"
        description={
          request.type === "video"
            ? `Pick a filename for your saved video (.${fileExt}). Videos play on a computer (neither player plays video).`
            : `Pick a filename for your saved copy. The file downloads as .${fileExt}.`
        }
        confirmLabel="Save file"
        variant="primary"
      >
        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <Input
              value={filename}
              onChange={(e) => setFilename(e.target.value)}
              autoFocus
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  triggerSave(filename);
                }
              }}
              className="flex-1"
              aria-label="Filename"
            />
            <span className="text-sm text-[var(--text-muted)] tabular-nums select-none">
              .{fileExt}
            </span>
          </div>
          {error && <p className="text-xs text-[var(--danger)]">{error}</p>}
          {filename !== defaultName && (
            <button
              type="button"
              onClick={() => setFilename(defaultName)}
              className="text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            >
              Reset to “{defaultName}”
            </button>
          )}
        </div>
      </ConfirmDialog>
    </>
  );
}
