import React, { useEffect, useRef, useState } from 'react';
import { METRIC_DEFINITIONS, METRIC_MAP } from '../../shared/scoring/archetypes';
import { useSeedStore } from '../state/useSeedStore';
import type { ScoringGate, ScoringProfile } from '../../shared/types/telemetry';

export const ExchangeModal: React.FC<{ open: boolean; onClose: () => void }> = ({ open, onClose }) => {
  const ref = useRef<HTMLDialogElement>(null);
  const exchangeTemplate = useSeedStore((s) => s.exchangeTemplate);
  const mapGenSettingsJson = useSeedStore((s) => s.mapGenSettingsJson);
  const setPresetData = useSeedStore((s) => s.setPresetData);
  const setSeeds = useSeedStore((s) => s.setSeeds);

  const [input, setInput] = useState(exchangeTemplate);
  const [presetLabel, setPresetLabel] = useState('Custom Exchange Preset');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      setInput(exchangeTemplate);
      d.showModal();
    } else if (!open && d.open) {
      d.close();
    }
  }, [open, exchangeTemplate]);

  const handleApply = async () => {
    setBusy(true);
    setStatus('');
    try {
      const parsed = await window.fsfApi.parseExchangeString(input);
      if (!parsed.valid) {
        setStatus(`Error: ${parsed.error ?? 'Invalid exchange string'}`);
        return;
      }
      const id = `preset_${Date.now()}`;
      setPresetData({
        presetId: id,
        presetName: presetLabel || 'Custom Exchange Preset',
        exchangeTemplate: parsed.canonicalExchangeString,
        mapGenSettingsJson: parsed.mapGenSettingsJson,
        mapSettingsJson: parsed.mapSettingsJson
      });
      setSeeds([]);
      setStatus(`Locked sliders from Factorio ${parsed.mapVersion} (template seed ${parsed.seed}).`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <dialog
      ref={ref}
      className="fsf-dialog"
      aria-labelledby="exchange-modal-title"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <div className="fsf-panel-heading" style={{ margin: 0, padding: '8px 12px' }}>
        <h1 id="exchange-modal-title" className="fsf-panel-title" style={{ margin: 0, fontSize: 14 }}>
          MAP EXCHANGE STRING I/O (FACTORIO 2.1)
        </h1>
        <button type="button" className="fsf-btn" onClick={onClose}>
          Close
        </button>
      </div>
      <div className="fsf-scroll" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 10, overflowY: 'auto' }}>
        <p style={{ margin: 0, fontSize: 12, color: 'var(--ink-soft)' }}>
          Paste any Factorio 2.1 <code>&gt;&gt;&gt;...&lt;&lt;&lt;</code> Map Exchange String to lock its resource,
          water, cliff, and enemy evolution sliders for scanning.
        </p>
        <input
          type="text"
          className="fsf-input"
          value={presetLabel}
          onChange={(e) => setPresetLabel(e.target.value)}
          placeholder="Preset Name"
        />
        <textarea
          className="fsf-textarea"
          rows={5}
          style={{ fontFamily: 'var(--font-plex-mono)', fontSize: 11, resize: 'vertical' }}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder=">>>eNp...<<<"
        />
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <button type="button" className="fsf-btn fsf-btn-accent" disabled={busy || !input.trim()} onClick={handleApply}>
            {busy ? 'Calibrating via Factorio 2.1...' : 'Lock Sliders & Create Preset'}
          </button>
          {status && <span style={{ fontSize: 12, color: status.startsWith('Error') ? 'var(--danger)' : 'var(--ok)' }}>{status}</span>}
        </div>
        <details>
          <summary style={{ cursor: 'pointer', fontSize: 12, color: 'var(--muted)' }}>
            Inspect Active MapGenSettings JSON
          </summary>
          <pre
            className="fsf-inset-box fsf-scroll"
            style={{
              maxHeight: 200,
              overflow: 'auto',
              padding: 8,
              fontSize: 10,
              fontFamily: 'var(--font-plex-mono)'
            }}
          >
            {mapGenSettingsJson}
          </pre>
        </details>
      </div>
    </dialog>
  );
};

export const FormulaModal: React.FC<{ open: boolean; onClose: () => void }> = ({ open, onClose }) => {
  const ref = useRef<HTMLDialogElement>(null);
  const activeProfile = useSeedStore((s) => s.activeProfile);
  const presetId = useSeedStore((s) => s.presetId);
  const setActiveProfile = useSeedStore((s) => s.setActiveProfile);
  const setSeeds = useSeedStore((s) => s.setSeeds);

  const [draft, setDraft] = useState<ScoringProfile>(activeProfile);
  const [recipeJson, setRecipeJson] = useState('');
  const [newGateMetric, setNewGateMetric] = useState(METRIC_DEFINITIONS[0].key);
  const [newGateOp, setNewGateOp] = useState<'gte' | 'lte'>('gte');
  const [newGateVal, setNewGateVal] = useState('50');

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      setDraft(structuredClone(activeProfile));
      setRecipeJson(JSON.stringify(activeProfile, null, 2));
      d.showModal();
    } else if (!open && d.open) {
      d.close();
    }
  }, [open, activeProfile]);

  const applyDraft = async () => {
    setActiveProfile(draft);
    const ranked = await window.fsfApi.rerankSeeds(presetId, draft, 200);
    setSeeds(ranked);
    onClose();
  };

  const addGate = () => {
    const num = Number(newGateVal);
    if (!Number.isFinite(num)) return;
    const gate: ScoringGate = { metric: newGateMetric, op: newGateOp, value: num };
    setDraft({ ...draft, gates: [...draft.gates, gate] });
  };

  const importRecipe = () => {
    try {
      const parsed = JSON.parse(recipeJson) as ScoringProfile;
      if (parsed.planetWeights && parsed.metricWeights) {
        setDraft(parsed);
      }
    } catch {
      // ignore invalid json
    }
  };

  return (
    <dialog
      ref={ref}
      className="fsf-dialog"
      aria-labelledby="formula-modal-title"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <div className="fsf-panel-heading" style={{ margin: 0, padding: '8px 12px' }}>
        <h1 id="formula-modal-title" className="fsf-panel-title" style={{ margin: 0, fontSize: 14 }}>
          CUSTOM FORMULA BUILDER & HARD GATES
        </h1>
        <button type="button" className="fsf-btn" onClick={onClose}>
          Close
        </button>
      </div>
      <div className="fsf-scroll" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 12, overflowY: 'auto' }}>
        <div className="details-section-title">Hard Pass / Fail Gates</div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {draft.gates.map((g, i) => (
            <span
              key={`${g.metric}-${i}`}
              className="fsf-inset-box"
              style={{ padding: '4px 8px', fontSize: 11, display: 'inline-flex', gap: 6, alignItems: 'center' }}
            >
              {METRIC_MAP.get(g.metric)?.label ?? g.metric} {g.op === 'gte' ? '≥' : '≤'} {g.value}
              <button
                type="button"
                className="fsf-btn"
                style={{ minHeight: 18, padding: '0 5px' }}
                onClick={() => setDraft({ ...draft, gates: draft.gates.filter((_, idx) => idx !== i) })}
              >
                ×
              </button>
            </span>
          ))}
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 80px 90px auto', gap: 6 }}>
          <select
            className="fsf-select"
            value={newGateMetric}
            onChange={(e) => setNewGateMetric(e.target.value as typeof newGateMetric)}
          >
            {METRIC_DEFINITIONS.map((m) => (
              <option key={m.key} value={m.key}>
                [{m.planet}] {m.label}
              </option>
            ))}
          </select>
          <select className="fsf-select" value={newGateOp} onChange={(e) => setNewGateOp(e.target.value as 'gte' | 'lte')}>
            <option value="gte">≥</option>
            <option value="lte">≤</option>
          </select>
          <input className="fsf-input" value={newGateVal} onChange={(e) => setNewGateVal(e.target.value)} />
          <button type="button" className="fsf-btn" onClick={addGate}>
            Add Gate
          </button>
        </div>

        <div className="details-section-title">Metric Weights & Ideal Targets</div>
        <div className="fsf-inset-box fsf-scroll" style={{ maxHeight: 220, overflowY: 'auto', padding: 6 }}>
          <table className="fsf-table">
            <thead>
              <tr>
                <th>Metric</th>
                <th>Weight</th>
                <th>Bad</th>
                <th>Ideal</th>
              </tr>
            </thead>
            <tbody>
              {draft.metricWeights.map((mw, idx) => (
                <tr key={mw.metric}>
                  <td style={{ fontFamily: 'var(--font-factorio)' }}>{METRIC_MAP.get(mw.metric)?.label ?? mw.metric}</td>
                  <td>
                    <input
                      type="number"
                      step="0.1"
                      className="fsf-input"
                      style={{ width: 64, padding: '2px 4px' }}
                      value={mw.weight}
                      onChange={(e) => {
                        const next = [...draft.metricWeights];
                        next[idx] = { ...mw, weight: Number(e.target.value) || 0 };
                        setDraft({ ...draft, metricWeights: next });
                      }}
                    />
                  </td>
                  <td>
                    <input
                      type="number"
                      className="fsf-input"
                      style={{ width: 78, padding: '2px 4px' }}
                      value={mw.bad}
                      onChange={(e) => {
                        const next = [...draft.metricWeights];
                        next[idx] = { ...mw, bad: Number(e.target.value) || 0 };
                        setDraft({ ...draft, metricWeights: next });
                      }}
                    />
                  </td>
                  <td>
                    <input
                      type="number"
                      className="fsf-input"
                      style={{ width: 78, padding: '2px 4px' }}
                      value={mw.ideal}
                      onChange={(e) => {
                        const next = [...draft.metricWeights];
                        next[idx] = { ...mw, ideal: Number(e.target.value) || 0 };
                        setDraft({ ...draft, metricWeights: next });
                      }}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <details>
          <summary style={{ cursor: 'pointer', fontSize: 12, color: 'var(--muted)' }}>
            Shareable JSON Filter Recipe (Import / Export)
          </summary>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 6 }}>
            <textarea
              className="fsf-textarea"
              rows={5}
              style={{ fontFamily: 'var(--font-plex-mono)', fontSize: 10, resize: 'vertical' }}
              value={recipeJson}
              onChange={(e) => setRecipeJson(e.target.value)}
            />
            <button type="button" className="fsf-btn" onClick={importRecipe}>
              Apply JSON Recipe to Draft
            </button>
          </div>
        </details>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button type="button" className="fsf-btn" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="fsf-btn fsf-btn-accent" onClick={() => void applyDraft()}>
            Apply & Re-Rank All Stored Seeds
          </button>
        </div>
      </div>
    </dialog>
  );
};

export const SettingsModal: React.FC<{ open: boolean; onClose: () => void }> = ({ open, onClose }) => {
  const ref = useRef<HTMLDialogElement>(null);
  const settings = useSeedStore((s) => s.settings);
  const setSettings = useSeedStore((s) => s.setSettings);
  const setInstall = useSeedStore((s) => s.setInstall);
  const setPlanets = useSeedStore((s) => s.setPlanets);

  const [draft, setDraft] = useState(settings);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      setDraft(settings);
      d.showModal();
    } else if (!open && d.open) {
      d.close();
    }
  }, [open, settings]);

  const handleSave = async () => {
    const saved = await window.fsfApi.saveSettings(draft);
    setSettings(saved);
    const info = await window.fsfApi.detectFactorio();
    setInstall(info);
    if (info.found) {
      const planets = await window.fsfApi.discoverPlanets({
        useCustomMods: saved.useCustomMods,
        customModsPath: saved.customModsPath
      });
      setPlanets(planets);
    }
    onClose();
  };

  return (
    <dialog
      ref={ref}
      className="fsf-dialog"
      aria-labelledby="settings-modal-title"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <div className="fsf-panel-heading" style={{ margin: 0, padding: '8px 12px' }}>
        <h1 id="settings-modal-title" className="fsf-panel-title" style={{ margin: 0, fontSize: 14 }}>
          FACTORIO 2.1 ENGINE & MOD COMPATIBILITY SETTINGS
        </h1>
        <button type="button" className="fsf-btn" onClick={onClose}>
          Close
        </button>
      </div>
      <div className="fsf-scroll" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
        <label style={{ fontSize: 12, display: 'flex', flexDirection: 'column', gap: 4 }}>
          Factorio 2.1 Executable Path
          <input
            className="fsf-input"
            style={{ fontFamily: 'var(--font-plex-mono)' }}
            value={draft.factorioPath}
            onChange={(e) => setDraft({ ...draft, factorioPath: e.target.value })}
          />
        </label>

        <label style={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 8 }}>
          <input
            type="checkbox"
            checked={draft.useCustomMods}
            onChange={(e) => setDraft({ ...draft, useCustomMods: e.target.checked })}
          />
          Enable Custom Mod Directory Mode (Overhauls & PlanetsLib custom surfaces)
        </label>

        <label style={{ fontSize: 12, display: 'flex', flexDirection: 'column', gap: 4 }}>
          Custom Mods Directory (--mod-directory)
          <input
            className="fsf-input"
            style={{ fontFamily: 'var(--font-plex-mono)' }}
            disabled={!draft.useCustomMods}
            value={draft.customModsPath}
            onChange={(e) => setDraft({ ...draft, customModsPath: e.target.value })}
          />
        </label>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <label style={{ fontSize: 12, display: 'flex', flexDirection: 'column', gap: 4 }}>
            Nauvis Scan Radius (chunks, 32 tiles/chunk)
            <input
              type="number"
              min={5}
              max={14}
              className="fsf-input"
              value={draft.nauvisChunkRadius}
              onChange={(e) => setDraft({ ...draft, nauvisChunkRadius: Number(e.target.value) || 8 })}
            />
          </label>
          <label style={{ fontSize: 12, display: 'flex', flexDirection: 'column', gap: 4 }}>
            Off-World Scan Radius (chunks)
            <input
              type="number"
              min={5}
              max={12}
              className="fsf-input"
              value={draft.offworldChunkRadius}
              onChange={(e) => setDraft({ ...draft, offworldChunkRadius: Number(e.target.value) || 7 })}
            />
          </label>
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 6 }}>
          <button type="button" className="fsf-btn" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="fsf-btn fsf-btn-accent" onClick={() => void handleSave()}>
            Save & Re-Initialize Workers
          </button>
        </div>
      </div>
    </dialog>
  );
};
