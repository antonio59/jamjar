// Single source of truth for device/profile metadata across the UI.
// Keeping names, emojis, tones, and descriptions here prevents drift across pages.

export const PROFILES = {
  yoto: {
    key: "yoto",
    label: "Cristina's Yoto",
    shortLabel: "Yoto",
    definiteLabel: "the Yoto",
    emoji: "📻",
    tone: "yoto",
    autoApprove: false,
    cardGradient: "from-amber-400 to-orange-500",
    description: "Downloaded as 128k MP3 ready to upload in Yoto Studio or app",
  },
  dap: {
    key: "dap",
    label: "Izzy's DAP",
    shortLabel: "DAP",
    definiteLabel: "the DAP",
    emoji: "🎧",
    tone: "dap",
    autoApprove: false,
    cardGradient: "from-sky-400 to-blue-600",
    description: "High-quality MP3 with cover art ready to copy to Rockbox",
  },
  sebastiano: {
    key: "sebastiano",
    label: "Sebastiano's Denon",
    shortLabel: "Denon USB",
    definiteLabel: "the Denon USB",
    emoji: "🔊",
    tone: "sebastiano",
    autoApprove: true,
    cardGradient: "from-emerald-500 to-teal-700",
    description: "320k CBR MP3 for Denon RCD-M39DAB USB — auto-approved, no kid filter",
  },
};

export const PROFILE_LIST = [PROFILES.yoto, PROFILES.dap, PROFILES.sebastiano];

export function isSelfServeProfile(profile) {
  return Boolean(PROFILES[profile]?.autoApprove);
}

export function getProfileMeta(profile, role = null) {
  if (role === "parent" || !profile) {
    return {
      key: "parent",
      label: "Grown-up",
      shortLabel: "Parent",
      definiteLabel: "JamJar",
      emoji: "👨‍👩‍👧‍👦",
      tone: "brand",
      autoApprove: true,
      cardGradient: "from-violet-500 to-purple-700",
      description: "",
    };
  }
  return (
    PROFILES[profile] || {
      key: profile,
      label: profile,
      shortLabel: profile,
      definiteLabel: profile,
      emoji: "👤",
      tone: "neutral",
      autoApprove: false,
      cardGradient: "from-violet-500 to-purple-700",
      description: "",
    }
  );
}

// Kids only cross-browse each other's libraries — never adult profiles
export function getOtherProfile(profile) {
  if (profile === "yoto") return PROFILES.dap;
  if (profile === "dap") return PROFILES.yoto;
  return null;
}
