import { useEffect, useState } from 'react';
import { ACCESSORIES, COLLECT_TOTAL, OUTFITS, outfitColors } from '../lib/customization';
import { sfx } from '../lib/audio';
import type { AccessoryId, OutfitId, YouView } from '../lib/types';

const ACCESSORY_ICONS: Record<AccessoryId, string> = {
  none: '∅',
  hat: '🎩',
  pack: '🎒',
  lantern: '🏮',
  scarf: '🧣',
  crown: '👑',
};

/**
 * Character customization sheet: pick an unlocked outfit + accessory. Locked items show
 * exactly how to earn them. Changes save to the server and appear live for every player.
 */
export function CustomizeSheet({
  you,
  busy,
  onClose,
  onSave,
}: {
  you: YouView;
  busy: string | null;
  onClose: () => void;
  onSave: (outfit: OutfitId, accessory: AccessoryId) => Promise<boolean>;
}) {
  const [outfit, setOutfit] = useState<OutfitId>(you.character.outfit);
  const [accessory, setAccessory] = useState<AccessoryId>(you.character.accessory);
  const [saved, setSaved] = useState(false);

  // Keep the selection in sync when the saved character changes elsewhere.
  useEffect(() => {
    setOutfit(you.character.outfit);
    setAccessory(you.character.accessory);
  }, [you.character.outfit, you.character.accessory]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const unlockedOutfits = new Set<string>(you.unlocked?.outfits ?? []);
  const unlockedAccessories = new Set<string>(you.unlocked?.accessories ?? []);
  const dirty = outfit !== you.character.outfit || accessory !== you.character.accessory || !saved;
  const colors = outfitColors(outfit);

  async function handleSave() {
    const ok = await onSave(outfit, accessory);
    if (ok) {
      setSaved(true);
      sfx.unlock();
    }
  }

  return (
    <div className="sheet-backdrop" role="presentation" onClick={onClose}>
      <section
        className="sheet customize-sheet"
        role="dialog"
        aria-modal="true"
        aria-label="Customize your explorer"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="sheet-grab" aria-hidden="true" />
        <header className="sheet-head">
          <div>
            <span className="eyebrow">Your explorer</span>
            <h2>Customize</h2>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close customization">
            ✕
          </button>
        </header>

        <div className="sheet-body">
          <div className="look-preview" aria-hidden="true">
            <div
              className="look-figure"
              style={{
                background: `linear-gradient(180deg, ${colors.jacket} 0%, ${colors.jacket} 58%, ${colors.pants} 58%, ${colors.pants} 100%)`,
              }}
            >
              <span className="look-title">Preview</span>
              <span className="look-accessory">{ACCESSORY_ICONS[accessory]}</span>
              <span className="look-pack" style={{ background: colors.pack }} />
            </div>
            <div className="look-stats">
              <span className="pill pill--ok">{you.score} pts</span>
              <span className="pill">🏆 {you.roundsWon} won</span>
              <span className="pill">
                🎁 {you.collectibles.length}/{COLLECT_TOTAL}
              </span>
            </div>
          </div>

          <h3 className="look-group-title">Outfit</h3>
          <div className="look-grid">
            {OUTFITS.map((item) => {
              const unlocked = unlockedOutfits.has(item.id);
              const selected = outfit === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  className={`look-card${selected ? ' is-selected' : ''}${unlocked ? '' : ' is-locked'}`}
                  disabled={!unlocked}
                  aria-pressed={selected}
                  onClick={() => {
                    setOutfit(item.id);
                    setSaved(false);
                    sfx.click();
                  }}
                >
                  <span
                    className="look-swatch"
                    style={{
                      background: `linear-gradient(135deg, ${item.colors.jacket} 0 48%, ${item.colors.pants} 48% 78%, ${item.colors.pack} 78%)`,
                    }}
                    aria-hidden="true"
                  />
                  <span className="look-name">{item.name}</span>
                  <span className="look-hint">{unlocked ? (selected ? 'Selected' : 'Unlocked') : `🔒 ${item.hint}`}</span>
                </button>
              );
            })}
          </div>

          <h3 className="look-group-title">Accessory</h3>
          <div className="look-grid look-grid--acc">
            {ACCESSORIES.map((item) => {
              const unlocked = unlockedAccessories.has(item.id);
              const selected = accessory === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  className={`look-card look-card--acc${selected ? ' is-selected' : ''}${unlocked ? '' : ' is-locked'}`}
                  disabled={!unlocked}
                  aria-pressed={selected}
                  onClick={() => {
                    setAccessory(item.id);
                    setSaved(false);
                    sfx.click();
                  }}
                >
                  <span className="look-icon" aria-hidden="true">
                    {ACCESSORY_ICONS[item.id]}
                  </span>
                  <span className="look-name">{item.name}</span>
                  <span className="look-hint">{unlocked ? (selected ? 'Wearing' : 'Unlocked') : `🔒 ${item.hint}`}</span>
                </button>
              );
            })}
          </div>
        </div>

        <footer className="sheet-foot">
          <button
            type="button"
            className="btn btn-primary btn-lg btn-block"
            onClick={() => void handleSave()}
            disabled={busy === 'character' || !dirty}
          >
            {busy === 'character' ? 'Saving your look…' : saved && !dirty ? 'Look saved ✓' : 'Wear this look'}
          </button>
        </footer>
      </section>
    </div>
  );
}
