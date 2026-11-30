"use client";

import { useRef, useState } from "react";
import { DIRECTOR_MODES } from "@/engine/Director";
import type { SourceKind } from "@/lib/audio/AudioEngine";
import type { Settings } from "./settings";
import { describeShare, modeOf, shareUrl, type ShareSource } from "./share";

const SOURCES: { id: ShareSource; label: string }[] = [
  { id: "demo", label: "Démo" },
  { id: "mic", label: "Micro / entrée" },
  { id: "tab", label: "Son d'un onglet" },
  { id: "youtube", label: "Set YouTube" },
];

interface Props {
  settings: Settings;
  source: SourceKind | null;
  onError: (message: string) => void;
}

/**
 * « Partager ce mode »: the link to the mode on screen (the worlds in the rotation, the one on screen first, whether
 * they take turns), with the director, the night's title, a source and the screen mode if asked.
 */
export default function ShareSettings({ settings, source, onError }: Props) {
  const [director, setDirector] = useState(false);
  const [title, setTitle] = useState(true);
  const [src, setSrc] = useState<ShareSource | "">(source && source !== "file" ? source : "demo");
  const [screen, setScreen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const titled = settings.brand.mode === "title" && settings.brand.title.trim() !== "";
  const mode = modeOf(settings, { director, title: titled && title, source: src || null, screen });
  const url = shareUrl(window.location.origin + window.location.pathname, mode);
  const local = /^(localhost|127\.|\[::1\]|0\.0\.0\.0)/.test(window.location.hostname);
  const custom = settings.customLooks.some((l) => !settings.offWorlds.includes(l.id));
  const directorLabel = DIRECTOR_MODES.find((m) => m.id === settings.director)?.label ?? settings.director;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      onError("Lien copié.");
    } catch {
      inputRef.current?.focus();
      inputRef.current?.select();
      onError("Le navigateur a refusé la copie : le lien est sélectionné, copie-le à la main.");
    }
  };

  return (
    <details className="share-details">
      <summary>Partager ce mode</summary>
      <p className="hint share-what">{describeShare(mode)}</p>
      <label className="field field-toggle">
        <span>Avec le réalisateur ({directorLabel})</span>
        <input type="checkbox" role="switch" checked={director} onChange={(e) => setDirector(e.target.checked)} />
      </label>
      {titled && (
        <label className="field field-toggle">
          <span>Avec le nom de la soirée</span>
          <input type="checkbox" role="switch" checked={title} onChange={(e) => setTitle(e.target.checked)} />
        </label>
      )}
      <label className="field field-toggle">
        <span>Mode écran (plein écran, interface masquée)</span>
        <input type="checkbox" role="switch" checked={screen} onChange={(e) => setScreen(e.target.checked)} />
      </label>
      <label className="field">
        <span className="field-head">
          <span>Source proposée à l&apos;accueil</span>
        </span>
        <select value={src} onChange={(e) => setSrc(e.target.value as ShareSource | "")}>
          <option value="">Aucune en particulier</option>
          {SOURCES.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label}
            </option>
          ))}
        </select>
      </label>
      <div className="share-row">
        <input ref={inputRef} className="text-input text-input-small" readOnly value={url} aria-label="Lien du mode" onFocus={(e) => e.target.select()} />
        <button className="chip chip-center" onClick={() => void copy()}>
          Copier le lien
        </button>
      </div>
      {local && (
        <p className="hint share-warn">
          Ce lien pointe sur cette machine ({window.location.host}) : pour le partager, crée-le depuis la version en ligne de Discome.
        </p>
      )}
      {custom && <p className="hint">Tes mondes personnels ne voyagent pas dans un lien : ils n&apos;existent que dans ce navigateur.</p>}
      <p className="hint">Celui qui ouvre le lien voit ce mode sans perdre ses propres réglages. Un clic lance la musique : les navigateurs l&apos;exigent.</p>
    </details>
  );
}
