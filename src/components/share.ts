import { DIRECTOR_MODES, type DirectorMode } from "@/engine/Director";
import type { SourceKind } from "@/lib/audio/AudioEngine";
import { TITLE_MAX } from "@/brand/brand";
import { LOOKS, ROTATION } from "@/looks";
import { activeWorlds, applyLook, defaultSettings, findLook, type Settings, type WorldRule } from "./settings";

/**
 * A mode of Discome shared by a link: which worlds, whether they take turns, the director, the night's title, the
 * source offered first, the screen mode. Everything a link leaves out is Discome's default, so whoever opens it sees
 * the same thing; only each device's own preferences (quality, sensitivity, tamer flashes) stay theirs.
 *
 *   /?mondes=tanit&enchainer=non&realisateur=club&titre=Tanit+Temple&source=demo&ecran=1
 */
export type ShareSource = Exclude<SourceKind, "file">;

export interface ShareMode {
  /** The worlds, the first one to start in (built-in worlds only: one's own exist only on one's own machine). */
  worlds: string[] | null;
  cycle: { enabled: boolean; rule: WorldRule } | null;
  director: DirectorMode | null;
  title: string | null;
  subtitle: string | null;
  source: ShareSource | null;
  /** Full screen and the interface hidden from the first click. */
  screen: boolean;
}

const KEYS = ["mondes", "enchainer", "realisateur", "titre", "soustitre", "source", "ecran"];

const CYCLE: Record<string, { enabled: boolean; rule: WorldRule }> = {
  non: { enabled: false, rule: "breakdown" },
  oui: { enabled: true, rule: "breakdown" },
  break: { enabled: true, rule: "breakdown" },
  "4": { enabled: true, rule: "phrases4" },
  "8": { enabled: true, rule: "phrases8" },
};
const CYCLE_WORD: Record<WorldRule, string> = { breakdown: "break", phrases4: "4", phrases8: "8" };

const DIRECTOR: Record<string, DirectorMode> = { manuel: "manual", chill: "chill", club: "club", rave: "rave" };
const DIRECTOR_WORD: Record<DirectorMode, string> = { manual: "manuel", chill: "chill", club: "club", rave: "rave" };

const SOURCE: Record<string, ShareSource> = { demo: "demo", micro: "mic", onglet: "tab", youtube: "youtube" };
const SOURCE_WORD: Record<ShareSource, string> = { demo: "demo", mic: "micro", tab: "onglet", youtube: "youtube" };

/** A world's name as a link writes it: no accents, no capitals (« Mycélium » → mycelium). */
export const worldSlug = (name: string) =>
  name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

/** The world a link names, by its name or its id (« olympe » or « porcelaine »). */
function worldOf(word: string): string | null {
  const w = worldSlug(word);
  return LOOKS.find((l) => l.id === w || worldSlug(l.name) === w)?.id ?? null;
}

const text = (v: string | null) => {
  const t = (v ?? "").trim().slice(0, TITLE_MAX);
  return t.length ? t : null;
};

/** The mode a link's query describes, or null when it describes none. Anything unknown or malformed is left out. */
export function parseShare(search: string): ShareMode | null {
  const q = new URLSearchParams(search);
  if (!KEYS.some((k) => q.has(k))) return null;
  let worlds: string[] | null = null;
  const list = q.get("mondes");
  if (list) {
    const ids = [...new Set(list.split(",").map(worldOf).filter((id): id is string => !!id))];
    // a world outside the rotation (the first scenes) can only be on its own
    const inRotation = ids.filter((id) => ROTATION.includes(id));
    worlds = inRotation.length ? inRotation : ids.length ? [ids[0]] : null;
  }
  const title = text(q.get("titre"));
  return {
    worlds,
    cycle: CYCLE[q.get("enchainer") ?? ""] ?? null,
    director: DIRECTOR[q.get("realisateur") ?? ""] ?? null,
    title,
    subtitle: title ? text(q.get("soustitre")) : null,
    source: SOURCE[q.get("source") ?? ""] ?? null,
    screen: q.get("ecran") === "1",
  };
}

/** The link to a mode, from the page's address without its query (origin and path). */
export function shareUrl(base: string, m: ShareMode): string {
  const parts: string[] = [];
  const enc = (v: string) => encodeURIComponent(v).replace(/%20/g, "+");
  if (m.worlds?.length) parts.push(`mondes=${m.worlds.map((id) => worldSlug(findLookById(id).name)).join(",")}`);
  if (m.cycle) parts.push(`enchainer=${m.cycle.enabled ? CYCLE_WORD[m.cycle.rule] : "non"}`);
  if (m.director) parts.push(`realisateur=${DIRECTOR_WORD[m.director]}`);
  if (m.title) parts.push(`titre=${enc(m.title)}`);
  if (m.title && m.subtitle) parts.push(`soustitre=${enc(m.subtitle)}`);
  if (m.source) parts.push(`source=${SOURCE_WORD[m.source]}`);
  if (m.screen) parts.push("ecran=1");
  return parts.length ? `${base}?${parts.join("&")}` : base;
}

const findLookById = (id: string) => LOOKS.find((l) => l.id === id) ?? LOOKS[0];

/** How the mode sounds, for the start screen: « Tanit · sans enchaînement · Club · Tanit Temple ». */
export function describeShare(m: ShareMode): string {
  const parts: string[] = [];
  parts.push(m.worlds ? m.worlds.map((id) => findLookById(id).name).join(", ") : "Tous les mondes");
  const cycle = cycleOf(m);
  if (m.worlds?.length !== 1 || cycle.enabled) {
    parts.push(
      !cycle.enabled ? "sans enchaînement" : cycle.rule === "breakdown" ? "enchaînés à chaque break" : cycle.rule === "phrases4" ? "enchaînés toutes les 4 phrases" : "enchaînés toutes les 8 phrases",
    );
  }
  if (m.director) parts.push(DIRECTOR_MODES.find((d) => d.id === m.director)!.label);
  if (m.title) parts.push(`« ${m.title}${m.subtitle ? ` · ${m.subtitle}` : ""} »`);
  return parts.join(" · ");
}

/** Whether the worlds take turns: as the link says, otherwise only when it names several (or none). */
function cycleOf(m: ShareMode): { enabled: boolean; rule: WorldRule } {
  const worlds = m.worlds ?? ROTATION;
  if (!worlds.some((id) => ROTATION.includes(id))) return { enabled: false, rule: "breakdown" };
  return m.cycle ?? { enabled: worlds.length > 1, rule: "breakdown" };
}

/** The worlds, the turns, the director and the title of a mode, on top of settings s. */
function withMode(s: Settings, m: ShareMode): Settings {
  const worlds = m.worlds ?? ROTATION;
  const inRotation = worlds.filter((id) => ROTATION.includes(id));
  let next: Settings = {
    ...s,
    // one's own worlds stay out of a shared rotation
    offWorlds: [...(inRotation.length ? ROTATION.filter((id) => !inRotation.includes(id)) : []), ...s.customLooks.map((l) => l.id)],
    worldCycle: cycleOf(m),
    directorHold: m.director,
  };
  if (m.title) next.brand = { ...next.brand, mode: "title", title: m.title, subtitle: m.subtitle ?? "" };
  next = applyLook(next, findLook(next, worlds[0]));
  if (m.director) next.director = m.director;
  return next;
}

/**
 * The settings of a visit through a link: Discome's defaults with the link's mode on top, and the visitor's own
 * device preferences. (Nothing of it is saved unless the visitor keeps it.)
 */
export function applyShare(visitor: Settings, m: ShareMode): Settings {
  const base = defaultSettings();
  return withMode(
    { ...base, quality: visitor.quality, sensitivity: visitor.sensitivity, safeFlash: visitor.safeFlash, strobeWarned: visitor.strobeWarned },
    m,
  );
}

/** « Garder ces réglages »: the link's mode taken into the visitor's own settings (their worlds, logo, tweaks kept). */
export function keepShare(visitor: Settings, m: ShareMode): Settings {
  return withMode(visitor, m);
}

/**
 * The mode settings s are in, to share: the worlds in the rotation, the current one first (the link starts in it), the
 * turns; the director, the title and the screen mode if asked.
 */
export function modeOf(s: Settings, opts: { director: boolean; title: boolean; source: ShareSource | null; screen: boolean }): ShareMode {
  let worlds: string[] | null;
  if (!ROTATION.includes(s.lookId) && LOOKS.some((l) => l.id === s.lookId)) worlds = [s.lookId];
  else {
    const on = activeWorlds(s).filter((id) => ROTATION.includes(id));
    worlds = on.length ? [...on.filter((id) => id === s.lookId), ...on.filter((id) => id !== s.lookId)] : null;
  }
  const titled = opts.title && s.brand.mode === "title" && !!s.brand.title.trim();
  return {
    worlds,
    cycle: worlds && !worlds.some((id) => ROTATION.includes(id)) ? null : { enabled: s.worldCycle.enabled, rule: s.worldCycle.rule },
    director: opts.director ? s.director : null,
    title: titled ? s.brand.title.trim().slice(0, TITLE_MAX) : null,
    subtitle: titled && s.brand.subtitle.trim() ? s.brand.subtitle.trim().slice(0, TITLE_MAX) : null,
    source: opts.source,
    screen: opts.screen,
  };
}
