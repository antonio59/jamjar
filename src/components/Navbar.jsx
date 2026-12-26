import { Link, useLocation } from "react-router-dom";
import { useEffect, useState } from "react";
import useStore from "../store/useStore";
import { getProfileMeta, isSelfServeProfile } from "../config/profiles";
import {
  BarChart3,
  LayoutDashboard,
  PlusCircle,
  BookOpen,
  LogOut,
  Settings,
  Menu,
  X,
} from "lucide-react";
import ThemeToggle from "./ThemeToggle";
import { IconButton } from "./ui/Button";
import { cx } from "./ui/cx";

const PARENT_NAV = [
  { to: "/", icon: PlusCircle, label: "Request", shortLabel: "Request", purpose: "Add new" },
  { to: "/dashboard", icon: LayoutDashboard, label: "Dashboard", shortLabel: "Queue", purpose: "Review queue", showPending: true },
  { to: "/analytics", icon: BarChart3, label: "Analytics", shortLabel: "Stats", purpose: "Trends" },
  { to: "/tutorial", icon: BookOpen, label: "Tutorial", shortLabel: "Guide", purpose: "How it works" },
  { to: "/settings", icon: Settings, label: "Settings", shortLabel: "Settings", purpose: "Kids & PINs" },
];

const CHILD_NAV = [
  { to: "/", icon: PlusCircle, label: "Request", shortLabel: "Request", purpose: "Add a song or book" },
  { to: "/dashboard", icon: LayoutDashboard, label: "My requests", shortLabel: "My stuff", purpose: "See status & download" },
  { to: "/tutorial", icon: BookOpen, label: "How it works", shortLabel: "Guide", purpose: "Device guide" },
];

const SELF_SERVE_NAV = [
  { to: "/", icon: PlusCircle, label: "Add music", shortLabel: "Add", purpose: "Search or paste link" },
  { to: "/dashboard", icon: LayoutDashboard, label: "My music", shortLabel: "My music", purpose: "Download for Denon USB" },
  { to: "/tutorial", icon: BookOpen, label: "Denon guide", shortLabel: "Guide", purpose: "USB setup & tips" },
];

export default function Navbar() {
  const { user, logout, pendingCount, refreshPendingCount } = useStore();
  const location = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    if (user?.role !== "parent") return;
    refreshPendingCount();
    const id = setInterval(refreshPendingCount, 30000);
    return () => clearInterval(id);
  }, [user?.role, refreshPendingCount]);

  const links =
    user.role === "parent"
      ? PARENT_NAV
      : isSelfServeProfile(user.profile)
        ? SELF_SERVE_NAV
        : CHILD_NAV;
  const isActive = (path) => location.pathname === path;
  const badge = getProfileMeta(user.profile, user.role);

  return (
    <>
      <nav className="sticky top-0 z-30 bg-[var(--surface)]/95 backdrop-blur border-b border-[var(--border-subtle)]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6">
          <div className="flex items-center justify-between h-14">
            {/* Brand */}
            <Link
              to="/"
              className="flex items-center gap-2 font-bold text-base text-[var(--text-primary)]"
            >
              <span
                aria-hidden
                className="w-7 h-7 rounded-[var(--r-md)] bg-[var(--brand)] text-[var(--brand-on)] flex items-center justify-center text-sm"
              >
                J
              </span>
              <span>JamJar</span>
            </Link>

            {/* Desktop links */}
            <div className="hidden lg:flex items-center gap-1">
              {links.map((l) => {
                const Icon = l.icon;
                const active = isActive(l.to);
                const showBadge = l.showPending && pendingCount > 0;
                return (
                  <Link
                    key={l.to}
                    to={l.to}
                    aria-current={active ? "page" : undefined}
                    className={cx(
                      "inline-flex items-center gap-2 h-9 px-3 rounded-[var(--r-md)] text-sm font-medium transition-colors",
                      active
                        ? "bg-[var(--brand-soft)] text-[var(--brand)]"
                        : "text-[var(--text-secondary)] hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)]",
                    )}
                  >
                    <Icon className="w-4 h-4" />
                    {l.label}
                    {showBadge && (
                      <span className="ml-0.5 inline-flex items-center justify-center min-w-[1.25rem] h-5 px-1.5 rounded-full text-[11px] font-semibold bg-[var(--warning-solid)] text-white tabular-nums">
                        {pendingCount}
                      </span>
                    )}
                  </Link>
                );
              })}
            </div>

            {/* Right side: profile + theme + logout */}
            <div className="hidden lg:flex items-center gap-2">
              <span
                className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-[var(--r-pill)] text-xs font-medium bg-[var(--surface-2)] text-[var(--text-secondary)] border border-[var(--border-subtle)]"
                title={`${user.role === "parent" ? "Parent" : "Child"} · ${badge.label}`}
              >
                <span aria-hidden>{user.avatar_emoji || badge.emoji}</span>
                <span className="truncate max-w-[8rem]">
                  {user.display_name || user.username}
                </span>
              </span>
              <ThemeToggle />
              <IconButton size="sm" label="Log out" onClick={logout}>
                <LogOut className="w-4 h-4" />
              </IconButton>
            </div>

            {/* Mobile right cluster */}
            <div className="flex lg:hidden items-center gap-1.5">
              <span className="inline-flex items-center gap-1 h-7 px-2 rounded-[var(--r-pill)] text-xs font-medium bg-[var(--brand-soft)] text-[var(--brand)]">
                <span aria-hidden>{user.avatar_emoji || badge.emoji}</span>
                <span className="truncate max-w-[6rem]">
                  {user.display_name || user.username}
                </span>
              </span>
              <ThemeToggle />
              <IconButton
                size="sm"
                label={menuOpen ? "Close menu" : "Open menu"}
                onClick={() => setMenuOpen((v) => !v)}
              >
                {menuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
              </IconButton>
            </div>
          </div>

          {/* Mobile expanded menu (account + logout + full descriptions) */}
          {menuOpen && (
            <div className="lg:hidden border-t border-[var(--border-subtle)] py-2">
              <div className="flex items-center gap-2 px-2 py-2 border-b border-[var(--border-subtle)] mb-2">
                <span aria-hidden className="text-lg">
                  {user.avatar_emoji || badge.emoji}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-[var(--text-primary)] truncate">
                    {user.display_name || user.username}
                  </p>
                  <p className="text-xs text-[var(--text-muted)] capitalize">
                    {user.role} · {badge.label}
                  </p>
                </div>
                <button
                  onClick={logout}
                  className="inline-flex items-center gap-1.5 text-xs text-[var(--text-secondary)] hover:text-[var(--danger)] px-2 py-1"
                >
                  <LogOut className="w-3.5 h-3.5" /> Log out
                </button>
              </div>
              {links.map((l) => {
                const Icon = l.icon;
                const active = isActive(l.to);
                const showBadge = l.showPending && pendingCount > 0;
                return (
                  <Link
                    key={l.to}
                    to={l.to}
                    onClick={() => setMenuOpen(false)}
                    className={cx(
                      "flex items-center gap-3 px-3 py-2.5 rounded-[var(--r-md)] transition-colors",
                      active
                        ? "bg-[var(--brand-soft)] text-[var(--brand)]"
                        : "text-[var(--text-secondary)] hover:bg-[var(--surface-2)]",
                    )}
                  >
                    <Icon className="w-4 h-4" />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium">{l.label}</p>
                      <p className="text-[11px] text-[var(--text-muted)]">
                        {l.purpose}
                      </p>
                    </div>
                    {showBadge && (
                      <span className="inline-flex items-center justify-center min-w-[1.25rem] h-5 px-1.5 rounded-full text-[11px] font-semibold bg-[var(--warning-solid)] text-white tabular-nums">
                        {pendingCount}
                      </span>
                    )}
                  </Link>
                );
              })}
            </div>
          )}
        </div>
      </nav>

      {/* Mobile / tablet sticky bottom tab bar */}
      <nav
        aria-label="Primary navigation"
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-[var(--surface)]/95 backdrop-blur border-t border-[var(--border-subtle)] pb-[env(safe-area-inset-bottom)]"
      >
        <div
          className="grid max-w-xl mx-auto"
          style={{ gridTemplateColumns: `repeat(${links.length}, minmax(0, 1fr))` }}
        >
          {links.map((l) => {
            const Icon = l.icon;
            const active = isActive(l.to);
            const showBadge = l.showPending && pendingCount > 0;
            return (
              <Link
                key={l.to}
                to={l.to}
                aria-current={active ? "page" : undefined}
                className={cx(
                  "relative flex flex-col items-center justify-center gap-0.5 py-2 text-[11px] font-medium transition-colors",
                  active
                    ? "text-[var(--brand)]"
                    : "text-[var(--text-muted)] hover:text-[var(--text-primary)]",
                )}
              >
                <span className="relative">
                  <Icon className="w-5 h-5" />
                  {showBadge && (
                    <span className="absolute -top-1.5 -right-2.5 inline-flex items-center justify-center min-w-[1.1rem] h-4 px-1 rounded-full text-[10px] font-bold bg-[var(--warning-solid)] text-white tabular-nums">
                      {pendingCount}
                    </span>
                  )}
                </span>
                <span className="truncate max-w-full px-1">{l.shortLabel}</span>
              </Link>
            );
          })}
        </div>
      </nav>
    </>
  );
}
