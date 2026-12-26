import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  Bell,
  KeyRound,
  Mail,
  Pencil,
  Send,
  Trash2,
  UserPlus,
} from "lucide-react";
import useStore from "../store/useStore";
import { PROFILE_LIST, getProfileMeta } from "../config/profiles";
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  Input,
  Label,
  SectionHeader,
  Select,
  SkeletonRow,
} from "../components/ui";

const AVATARS = ["🎵", "🔊", "🎸", "🦊", "🐰", "🐻", "🦖", "🚀", "🦄", "⚽", "🐙", "🌈", "👑"];

function errorMessage(error, fallback) {
  return error?.response?.data?.error || fallback;
}

function AddChildForm({ onCreated }) {
  const createChild = useStore((s) => s.createChild);
  const showToast = useStore((s) => s.showToast);
  const [form, setForm] = useState({
    username: "",
    pin: "",
    profile: "yoto",
    displayName: "",
    avatarEmoji: AVATARS[0],
  });
  const [saving, setSaving] = useState(false);

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await createChild(form);
      setForm({
        username: "",
        pin: "",
        profile: "yoto",
        displayName: "",
        avatarEmoji: AVATARS[0],
      });
      showToast("Child account created", "success");
      onCreated();
    } catch (error) {
      showToast(errorMessage(error, "Could not create the account"), "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card as="form" onSubmit={submit}>
      <SectionHeader
        title="Add a family member"
        description="They sign in with this username and a 4–8 digit PIN. Sebastiano's Denon auto-approves downloads without kid filters."
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <Label htmlFor="username">Username</Label>
          <Input
            id="username"
            value={form.username}
            onChange={set("username")}
            placeholder="rosie"
            autoComplete="off"
            required
          />
        </div>
        <div>
          <Label htmlFor="displayName">Display name</Label>
          <Input
            id="displayName"
            value={form.displayName}
            onChange={set("displayName")}
            placeholder="Rosie"
            autoComplete="off"
          />
        </div>
        <div>
          <Label htmlFor="pin">PIN</Label>
          <Input
            id="pin"
            value={form.pin}
            onChange={set("pin")}
            inputMode="numeric"
            pattern="\d{4,8}"
            maxLength={8}
            placeholder="4–8 digits"
            required
          />
        </div>
        <div>
          <Label htmlFor="profile">Device</Label>
          <div>
            <Select id="profile" value={form.profile} onChange={set("profile")}>
              {PROFILE_LIST.map((p) => (
                <option key={p.key} value={p.key}>
                  {p.emoji} {p.label}
                </option>
              ))}
            </Select>
          </div>
        </div>
        <div className="sm:col-span-2">
          <Label>Avatar</Label>
          <div className="flex flex-wrap gap-2">
            {AVATARS.map((emoji) => (
              <button
                key={emoji}
                type="button"
                aria-pressed={form.avatarEmoji === emoji}
                onClick={() => setForm((f) => ({ ...f, avatarEmoji: emoji }))}
                className={
                  form.avatarEmoji === emoji
                    ? "w-10 h-10 rounded-[var(--r-md)] text-lg bg-[var(--brand-soft)] border border-[var(--brand)]"
                    : "w-10 h-10 rounded-[var(--r-md)] text-lg border border-[var(--border-default)] hover:bg-[var(--surface-2)]"
                }
              >
                {emoji}
              </button>
            ))}
          </div>
        </div>
      </div>
      <div className="mt-4">
        <Button
          type="submit"
          variant="primary"
          loading={saving}
          iconLeft={<UserPlus className="w-4 h-4" />}
        >
          Create account
        </Button>
      </div>
    </Card>
  );
}

function PinField({ user, onDone, onCancel }) {
  const setUserPin = useStore((s) => s.setUserPin);
  const showToast = useStore((s) => s.showToast);
  const logout = useStore((s) => s.logout);
  const isSelf = useStore((s) => s.user?.id === user.id);
  const [pin, setPin] = useState("");
  const [saving, setSaving] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await setUserPin(user.id, pin);
      setPin("");
      // Rotating your own PIN kills the session this page is using
      if (isSelf) {
        showToast("PIN changed — sign in again", "success");
        await logout();
        return;
      }
      showToast(`New PIN saved for ${user.display_name || user.username}`, "success");
      onDone();
    } catch (error) {
      showToast(errorMessage(error, "Could not change the PIN"), "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} className="flex items-center gap-2">
      <Input
        size="sm"
        className="w-24"
        value={pin}
        onChange={(e) => setPin(e.target.value)}
        inputMode="numeric"
        pattern="\d{4,8}"
        maxLength={8}
        placeholder="New PIN"
        aria-label={`New PIN for ${user.username}`}
        required
      />
      <Button type="submit" size="sm" loading={saving}>
        Save
      </Button>
      <Button type="button" size="sm" variant="ghost" onClick={onCancel}>
        Cancel
      </Button>
    </form>
  );
}

function EditProfileForm({ user, onDone, onCancel }) {
  const updateChild = useStore((s) => s.updateChild);
  const showToast = useStore((s) => s.showToast);
  const [displayName, setDisplayName] = useState(user.display_name || user.username);
  const [avatarEmoji, setAvatarEmoji] = useState(user.avatar_emoji || "🎵");
  const [saving, setSaving] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await updateChild(user.id, { displayName, avatarEmoji });
      showToast(`Updated ${displayName || user.username}`, "success");
      onDone();
    } catch (error) {
      showToast(errorMessage(error, "Could not update account"), "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <form
      onSubmit={submit}
      className="w-full mt-2 p-3 rounded-[var(--r-md)] bg-[var(--surface-2)] border border-[var(--border-subtle)] space-y-3"
    >
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex-1 min-w-[12rem]">
          <Label htmlFor={`edit-name-${user.id}`}>Display name</Label>
          <Input
            id={`edit-name-${user.id}`}
            size="sm"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            maxLength={40}
            required
          />
        </div>
        <div className="flex items-center gap-2">
          <Button type="submit" size="sm" variant="primary" loading={saving}>
            Save changes
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
        </div>
      </div>
      <div>
        <span className="block text-xs font-medium text-[var(--text-muted)] mb-1.5">
          Avatar
        </span>
        <div className="flex flex-wrap gap-1.5">
          {AVATARS.map((emoji) => (
            <button
              key={emoji}
              type="button"
              aria-pressed={avatarEmoji === emoji}
              onClick={() => setAvatarEmoji(emoji)}
              className={
                avatarEmoji === emoji
                  ? "w-9 h-9 rounded-[var(--r-md)] text-base bg-[var(--brand-soft)] border border-[var(--brand)]"
                  : "w-9 h-9 rounded-[var(--r-md)] text-base bg-[var(--surface)] border border-[var(--border-default)] hover:bg-[var(--surface-2)]"
              }
            >
              {emoji}
            </button>
          ))}
        </div>
      </div>
    </form>
  );
}

function UserRow({ user, onChanged }) {
  const deleteChild = useStore((s) => s.deleteChild);
  const showToast = useStore((s) => s.showToast);
  const [rotating, setRotating] = useState(false);
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const meta = getProfileMeta(user.profile, user.role);

  const remove = async () => {
    setDeleting(true);
    try {
      await deleteChild(user.id);
      showToast("Account removed", "success");
      setConfirming(false);
      onChanged();
    } catch (error) {
      showToast(errorMessage(error, "Could not remove the account"), "error");
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="py-3 border-b border-[var(--border-subtle)] last:border-0">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className="flex items-center gap-3 min-w-0 flex-1 basis-48">
          <span aria-hidden className="text-xl flex-shrink-0">
            {user.avatar_emoji || "👤"}
          </span>
          <div className="min-w-0 flex-1">
            <div className="text-sm font-medium text-[var(--text-primary)] truncate">
              {user.display_name || user.username}
            </div>
            <div className="text-xs text-[var(--text-muted)] truncate">
              @{user.username} · {user.request_count} request
              {user.request_count === 1 ? "" : "s"}
            </div>
          </div>
        </div>
        <Badge tone={meta.tone}>
          {user.role === "parent" ? "Parent" : `${meta.emoji} ${meta.label}`}
        </Badge>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            setEditing((v) => !v);
            setRotating(false);
          }}
          iconLeft={<Pencil className="w-3.5 h-3.5" />}
          aria-label={`Edit ${user.username}`}
        >
          Edit
        </Button>
        {rotating ? (
          <PinField
            user={user}
            onCancel={() => setRotating(false)}
            onDone={() => {
              setRotating(false);
              onChanged();
            }}
          />
        ) : (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              setRotating(true);
              setEditing(false);
            }}
            iconLeft={<KeyRound className="w-4 h-4" />}
          >
            Change PIN
          </Button>
        )}
        {user.role !== "parent" && (
          <Button
            size="sm"
            variant="ghost"
            aria-label={`Remove ${user.username}`}
            onClick={() => setConfirming(true)}
          >
            <Trash2 className="w-4 h-4 text-[var(--danger)]" />
          </Button>
        )}
        <ConfirmDialog
          open={confirming}
          onClose={() => setConfirming(false)}
          onConfirm={remove}
          loading={deleting}
          title={`Remove ${user.display_name || user.username}?`}
          description="They won't be able to sign in again. Accounts with existing requests can't be removed."
          confirmLabel="Remove"
        />
      </div>

      {editing && (
        <EditProfileForm
          user={user}
          onCancel={() => setEditing(false)}
          onDone={() => {
            setEditing(false);
            onChanged();
          }}
        />
      )}
    </div>
  );
}

function NotificationSettings() {
  const getSettings = useStore((s) => s.getSettings);
  const updateSettings = useStore((s) => s.updateSettings);
  const testWebhook = useStore((s) => s.testWebhook);
  const testEmail = useStore((s) => s.testEmail);
  const showToast = useStore((s) => s.showToast);

  const [webhookUrl, setWebhookUrl] = useState("");
  const [envConfigured, setEnvConfigured] = useState(false);
  const [resendConfigured, setResendConfigured] = useState(false);
  const [resendApiKeyConfigured, setResendApiKeyConfigured] = useState(false);
  const [notifyEmail, setNotifyEmail] = useState("");
  const [resendFrom, setResendFrom] = useState("");
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testingEmail, setTestingEmail] = useState(false);

  useEffect(() => {
    if (!getSettings) return;
    getSettings()
      .then((res) => {
        if (!res) return;
        setWebhookUrl(res.webhookUrl || "");
        setEnvConfigured(Boolean(res.envWebhookConfigured));
        setResendConfigured(Boolean(res.resendConfigured));
        setResendApiKeyConfigured(Boolean(res.resendApiKeyConfigured));
        setNotifyEmail(res.notifyEmail || "");
        setResendFrom(res.resendFrom || "");
      })
      .catch(() => {});
  }, [getSettings]);

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await updateSettings({ webhookUrl });
      showToast(
        webhookUrl.trim() ? "Notification webhook saved" : "Notifications disabled",
        "success",
      );
    } catch (error) {
      showToast(errorMessage(error, "Could not save webhook URL"), "error");
    } finally {
      setSaving(false);
    }
  };

  const handleTest = async () => {
    setTesting(true);
    try {
      await testWebhook(webhookUrl);
      showToast("Test notification sent!", "success");
    } catch (error) {
      showToast(errorMessage(error, "Test notification failed"), "error");
    } finally {
      setTesting(false);
    }
  };

  const handleTestEmail = async () => {
    setTestingEmail(true);
    try {
      await testEmail();
      showToast("Test email sent!", "success");
    } catch (error) {
      showToast(errorMessage(error, "Test email failed"), "error");
    } finally {
      setTestingEmail(false);
    }
  };

  const webhookActive = Boolean(webhookUrl.trim() || envConfigured);
  const notificationsActive = webhookActive || resendConfigured;

  return (
    <Card as="form" onSubmit={handleSave}>
      <SectionHeader
        title="Request notifications"
        description="Get a ping when a niece asks for a new song or audiobook. Use a webhook (ntfy.sh, Discord, Slack, or JSON), Resend email, or both."
        action={
          notificationsActive ? (
            <Badge tone="success" size="xs" icon={<Bell className="w-3 h-3" />}>
              Active
            </Badge>
          ) : null
        }
      />
      <div className="space-y-3">
        <div>
          <Label
            htmlFor="webhookUrl"
            hint="Leave blank to turn off. Example: https://ntfy.sh/my-jamjar-alerts"
          >
            Webhook URL
          </Label>
          <Input
            id="webhookUrl"
            type="url"
            value={webhookUrl}
            onChange={(e) => setWebhookUrl(e.target.value)}
            placeholder="https://ntfy.sh/your-private-topic"
          />
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <Button type="submit" variant="primary" size="sm" loading={saving}>
            Save webhook
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            loading={testing}
            disabled={!webhookActive}
            onClick={handleTest}
            iconLeft={<Send className="w-3.5 h-3.5" />}
          >
            Send test
          </Button>
        </div>
      </div>

      <div className="mt-5 pt-4 border-t border-[var(--border-subtle)] space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="text-sm font-medium text-[var(--text-primary)]">
              Email (Resend)
            </div>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              Optional. Set RESEND_API_KEY, NOTIFY_EMAIL, and RESEND_FROM on the
              server, then restart JamJar. The API key never leaves the server.
            </p>
          </div>
          {resendConfigured ? (
            <Badge tone="success" size="xs" icon={<Mail className="w-3 h-3" />}>
              Ready
            </Badge>
          ) : (
            <Badge tone="neutral" size="xs">
              Not configured
            </Badge>
          )}
        </div>
        <dl className="grid gap-2 sm:grid-cols-2 text-sm">
          <div>
            <dt className="text-xs text-[var(--text-muted)]">Send to</dt>
            <dd className="text-[var(--text-primary)] truncate">
              {notifyEmail || "NOTIFY_EMAIL not set"}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-[var(--text-muted)]">From</dt>
            <dd className="text-[var(--text-primary)] truncate">
              {resendFrom || "RESEND_FROM not set"}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-[var(--text-muted)]">API key</dt>
            <dd className="text-[var(--text-primary)]">
              {resendApiKeyConfigured ? "Configured" : "RESEND_API_KEY not set"}
            </dd>
          </div>
        </dl>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          loading={testingEmail}
          disabled={!resendConfigured}
          onClick={handleTestEmail}
          iconLeft={<Mail className="w-3.5 h-3.5" />}
        >
          Send test email
        </Button>
      </div>
    </Card>
  );
}

export default function Settings() {
  const getUsers = useStore((s) => s.getUsers);
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);

  const load = useCallback(
    () =>
      getUsers()
        .then((list) => {
          setUsers(list);
          setLoadError(null);
        })
        .catch((error) => {
          setUsers([]);
          setLoadError(errorMessage(error, "Could not load accounts"));
        })
        .finally(() => setLoading(false)),
    [getUsers],
  );

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="space-y-6 max-w-3xl">
      <Card>
        <SectionHeader
          title="Accounts"
          description="Edit names and avatars, or rotate a PIN (rotating a PIN signs that person out of every device)."
        />
        {loading ? (
          <SkeletonRow />
        ) : loadError ? (
          <EmptyState
            icon={<AlertTriangle className="w-5 h-5" />}
            title="Accounts didn't load"
            description={loadError}
            action={
              <Button
                onClick={() => {
                  setLoading(true);
                  load();
                }}
              >
                Try again
              </Button>
            }
          />
        ) : (
          users.map((user) => (
            <UserRow key={user.id} user={user} onChanged={load} />
          ))
        )}
      </Card>
      <AddChildForm onCreated={load} />
      <NotificationSettings />
    </div>
  );
}
