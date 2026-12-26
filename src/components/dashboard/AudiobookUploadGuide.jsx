import { Drawer, Button, Badge } from "../ui";
import { getProfileMeta } from "../../config/profiles";
import { ExternalLink, BookOpen, Upload, CheckCircle } from "lucide-react";

const STEPS = {
  yoto: [
    { title: "Find or rip the audiobook", body: "Use your preferred source — Audible, LibriVox (free public domain), library, or CD rip. You'll need MP3 or M4B files." },
    { title: "Drop the files onto the request", body: "Drag all chapter files into the upload box on the request (or click to browse) — JamJar sorts and stores them." },
    { title: "Download the ZIP on a computer", body: "Tap \"Download all (.zip)\" in the library and unzip to get all the numbered chapters." },
    { title: "Open Yoto Studio", body: "Sign in at my.yotoplay.com on a computer (uploading isn't available in the app)." },
    { title: "Create a new card", body: "Click + Create Playlist → upload the audio files in order." },
    { title: "Link to a physical card or QR", body: "Print or attach to a card so your child can find it." },
  ],
  dap: [
    { title: "Source the audiobook", body: "Buy from Audible / iTunes, grab free public-domain books on LibriVox, or rip a CD to MP3/M4A/M4B." },
    { title: "Drop the files onto the request", body: "Drag all chapter files into the upload box on the request — JamJar keeps them in chapter order." },
    { title: "Izzy grabs the ZIP", body: "From My requests on her Windows laptop: tap \"Download all (.zip)\". It already includes the Audiobooks/Title folder and cover.jpg!" },
    { title: "Plug in Izzy's DAP", body: "It runs Rockbox, so it shows up as a normal USB drive in File Explorer. No iTunes or Apple Devices needed." },
    { title: "Extract to the DAP", body: "Unzip and copy the Audiobooks folder straight onto the DAP drive — chapters stay in order and cover.jpg shows in PictureFlow." },
    { title: "Eject, then unplug", body: "Right-click the drive → Eject and wait for the \"safe to remove\" message. Rockbox remembers the listening position automatically." },
  ],
};

export default function AudiobookUploadGuide({ open, onClose, request, onMarkUploaded }) {
  if (!request) {
    return (
      <Drawer open={open} onClose={onClose} title="Upload guide" width="md">
        <p className="text-sm text-[var(--text-muted)]">No request selected.</p>
      </Drawer>
    );
  }
  const steps = STEPS[request.profile] || STEPS.yoto;
  const meta = getProfileMeta(request.profile);

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title="How to upload this audiobook"
      description={`${meta.emoji} ${meta.label} · ${request.title}`}
      width="md"
      footer={
        <div className="flex items-center justify-between gap-2">
          <Button variant="ghost" onClick={onClose}>
            Close
          </Button>
          <Button
            variant="success"
            iconLeft={<CheckCircle className="w-4 h-4" />}
            onClick={() => {
              onMarkUploaded(request.id);
              onClose();
            }}
          >
            Mark uploaded
          </Button>
        </div>
      }
    >
      <div className="flex items-start gap-3 p-3 mb-4 bg-[var(--info-soft)] border border-[var(--info-border)] rounded-[var(--r-md)]">
        <Upload className="w-4 h-4 text-[var(--info)] flex-shrink-0 mt-0.5" />
        <p className="text-sm text-[var(--text-secondary)]">
          Audiobooks can't be auto-downloaded — copyright and length make this a
          manual flow. Upload the files to JamJar and the request completes like
          a normal download, ready for anyone on the profile to grab.
        </p>
      </div>

      <ol className="space-y-3">
        {steps.map((step, idx) => (
          <li key={idx} className="flex gap-3">
            <span className="flex-shrink-0 w-7 h-7 rounded-full bg-[var(--brand-soft)] text-[var(--brand)] flex items-center justify-center text-xs font-semibold">
              {idx + 1}
            </span>
            <div className="min-w-0 flex-1 pt-0.5">
              <p className="text-sm font-medium text-[var(--text-primary)]">
                {step.title}
              </p>
              <p className="text-sm text-[var(--text-muted)] mt-0.5">{step.body}</p>
            </div>
          </li>
        ))}
      </ol>

      <div className="flex flex-wrap items-center gap-4 mt-4">
        {request.url?.includes("librivox.org") && (
          <a
            href={request.url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--success)] hover:underline"
          >
            Download free MP3s from LibriVox <ExternalLink className="w-3.5 h-3.5" />
          </a>
        )}
        {request.profile === "yoto" && (
          <a
            href="https://my.yotoplay.com"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-sm text-[var(--brand)] hover:underline"
          >
            Open Yoto Studio <ExternalLink className="w-3.5 h-3.5" />
          </a>
        )}
      </div>

      <div className="mt-5 pt-4 border-t border-[var(--border-subtle)]">
        <div className="flex items-center gap-2 mb-2">
          <BookOpen className="w-4 h-4 text-[var(--text-muted)]" />
          <p className="text-xs font-semibold text-[var(--text-muted)] uppercase tracking-wide">
            Request details
          </p>
        </div>
        <div className="flex items-center flex-wrap gap-2">
          <Badge tone={meta.tone} size="xs">
            {meta.emoji} {meta.label}
          </Badge>
          <Badge tone="info" size="xs">
            Audiobook
          </Badge>
          {request.duration && (
            <Badge tone="neutral" size="xs">
              {request.duration}
            </Badge>
          )}
        </div>
      </div>
    </Drawer>
  );
}
