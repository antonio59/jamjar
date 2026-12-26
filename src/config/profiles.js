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
    cardGradient: "from-sky-400 to-blue-600",
    description: "High-quality MP3 with cover art ready to copy to Rockbox",
  },
};

export const PROFILE_LIST = [PROFILES.yoto, PROFILES.dap];

export function getProfileMeta(profile, role = null) {
  if (role === "parent" || !profile) {
    return {
      key: "parent",
      label: "Grown-up",
      shortLabel: "Parent",
      definiteLabel: "JamJar",
      emoji: "👨‍👩‍👧‍👦",
      tone: "brand",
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
      cardGradient: "from-violet-500 to-purple-700",
      description: "",
    }
  );
}

export function getOtherProfile(profile) {
  if (profile === "yoto") return PROFILES.dap;
  if (profile === "dap") return PROFILES.yoto;
  return null;
}
