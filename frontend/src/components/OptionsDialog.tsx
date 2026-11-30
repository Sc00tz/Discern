import { useEffect, useMemo, useState } from "react";
import { api } from "../api";
import type { NamingView, OptionInfo, OptionsView, OptionValue, PreviewRow } from "../types";
import { Icon } from "./Icons";
import { PluginsTab } from "./PluginsTab";

interface Props {
  selection: string[];
  onClose: () => void;
  onError: (message: string) => void;
}

type Tab = "general" | "naming" | "plugins" | "advanced";

function listText(v: OptionValue): string {
  return Array.isArray(v) ? v.join("\n") : String(v ?? "");
}

function OptionField({ opt, value, onChange }: { opt: OptionInfo; value: OptionValue; onChange: (v: OptionValue) => void }) {
  const id = `opt-${opt.name}`;
  if (!opt.editable) {
    return (
      <div className="field">
        <span className="label">{opt.title}</span>
        <span className="hint">{opt.locked ?? "Not editable here yet."}</span>
      </div>
    );
  }
  if (opt.type === "choice" && opt.choices) {
    return (
      <div className="field">
        <label htmlFor={id}>{opt.title}</label>
        <select id={id} value={String(value)} onChange={(e) => onChange(e.target.value)}>
          {opt.choices.map((c) => (
            <option key={c.value} value={c.value}>
              {c.label}
            </option>
          ))}
        </select>
        {opt.name === "cover_source" && <span className="hint">Applies to albums loaded from now on; use Refresh on an album to fetch its cover again.</span>}
      </div>
    );
  }
  if (opt.type === "bool") {
    return (
      <label className="field check" htmlFor={id}>
        <input id={id} type="checkbox" checked={Boolean(value)} onChange={(e) => onChange(e.target.checked)} />
        <span>{opt.title}</span>
      </label>
    );
  }
  if (opt.type === "list") {
    return (
      <div className="field">
        <label htmlFor={id}>{opt.title}</label>
        <textarea id={id} rows={3} value={listText(value)} onChange={(e) => onChange(e.target.value.split("\n").filter((s) => s !== ""))} />
        <span className="hint">One value per line.</span>
      </div>
    );
  }
  const numeric = opt.type === "int" || opt.type === "float";
  return (
    <div className="field">
      <label htmlFor={id}>{opt.title}</label>
      <input
        id={id}
        type={numeric ? "number" : "text"}
        step={opt.type === "float" ? "any" : undefined}
        value={value === null ? "" : String(value)}
        onChange={(e) => onChange(numeric ? (e.target.value === "" ? null : Number(e.target.value)) : e.target.value)}
      />
    </div>
  );
}

function NamingTab({ naming, setNaming, selection, onError }: { naming: NamingView; setNaming: (n: NamingView) => void; selection: string[]; onError: (m: string) => void }) {
  const [activeId, setActiveId] = useState(naming.active ?? naming.scripts[0]?.id ?? "");
  const active = naming.scripts.find((s) => s.id === activeId) ?? naming.scripts[0];
  const [text, setText] = useState(active?.script ?? "");
  const [title, setTitle] = useState(active?.preset ? "" : active?.title ?? "");
  const [preview, setPreview] = useState<PreviewRow[]>([]);

  useEffect(() => {
    setText(active?.script ?? "");
    setTitle(active?.preset ? "" : active?.title ?? "");
  }, [activeId]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      api.previewNaming(selection, text).then(setPreview).catch(() => setPreview([]));
    }, 300);
    return () => window.clearTimeout(t);
  }, [text, selection]);

  const dirty = text !== (active?.script ?? "");

  const use = async () => {
    try {
      const body = dirty || !active?.preset ? { id: active?.preset ? null : activeId, title: title || "My script", script: text } : { id: activeId };
      const next = await api.setNaming(body);
      setNaming(next);
      if (next.active) setActiveId(next.active);
    } catch (e) {
      onError((e as Error).message);
    }
  };

  return (
    <div className="naming">
      <div className="field">
        <label htmlFor="naming-select">Script</label>
        <select id="naming-select" value={activeId} onChange={(e) => setActiveId(e.target.value)}>
          {naming.scripts.map((s) => (
            <option key={s.id} value={s.id}>
              {s.title}
              {s.id === naming.active ? "  (in use)" : ""}
            </option>
          ))}
        </select>
      </div>
      {(dirty || !active?.preset) && (
        <div className="field">
          <label htmlFor="naming-title">Name of your script</label>
          <input id="naming-title" value={title} placeholder="My script" onChange={(e) => setTitle(e.target.value)} />
        </div>
      )}
      <div className="field">
        <label htmlFor="naming-text">Picard file naming script</label>
        <textarea id="naming-text" className="code" rows={8} spellCheck={false} value={text} onChange={(e) => setText(e.target.value)} />
        <span className="hint">
          Same language as Picard (<a href="https://picard-docs.musicbrainz.org/en/extending/scripting.html" target="_blank" rel="noreferrer">scripting reference</a>). Editing a preset saves a copy as your own script.
        </span>
      </div>
      <div className="preview">
        <h3>Preview {selection.length ? "(selected files)" : "(first files loaded)"}</h3>
        {preview.length === 0 && <p className="hint">Add some files to see where they would be saved.</p>}
        {preview.length > 0 && !preview[0].applies && <p className="hint warn">Renaming and moving are both off, so saving won't use this script. Turn one on under General.</p>}
        <ul>
          {preview.map((p) => (
            <li key={p.old}>
              <span className="old" title={p.old}>{p.old.split("/").pop()}</span>
              <span className="arrow">→</span>
              {p.error ? <span className="error-text">{p.error}</span> : <span className="new" title={p.new ?? ""}>{p.new}</span>}
            </li>
          ))}
        </ul>
      </div>
      <div className="actions">
        <button className="btn primary" onClick={use} disabled={!dirty && activeId === naming.active}>
          {dirty ? "Save and use this script" : "Use this script"}
        </button>
      </div>
    </div>
  );
}

function AdvancedTab({ onError }: { onError: (m: string) => void }) {
  const [q, setQ] = useState("");
  const [opts, setOpts] = useState<OptionInfo[]>([]);
  const [edits, setEdits] = useState<Record<string, OptionValue>>({});

  useEffect(() => {
    const t = window.setTimeout(() => api.allOptions(q).then(setOpts).catch((e: Error) => onError(e.message)), 200);
    return () => window.clearTimeout(t);
  }, [q, onError]);

  const save = async (name: string) => {
    try {
      await api.setOptions({ [name]: edits[name] });
      setOpts(await api.allOptions(q));
      const next = { ...edits };
      delete next[name];
      setEdits(next);
    } catch (e) {
      onError((e as Error).message);
    }
  };

  return (
    <div className="advanced">
      <input className="search" placeholder="Search all Picard options by name or title…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search options" />
      <table>
        <thead>
          <tr>
            <th>Option</th>
            <th>Value</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {opts.map((o) => (
            <tr key={o.name}>
              <td>
                <code>{o.name}</code>
                {o.title && o.title !== o.name && <div className="hint">{o.title}</div>}
              </td>
              <td>
                {o.editable ? (
                  <OptionField opt={{ ...o, title: "" }} value={o.name in edits ? edits[o.name] : o.value} onChange={(v) => setEdits({ ...edits, [o.name]: v })} />
                ) : (
                  <span className="hint">{o.locked ?? `${o.type} (not editable here)`}</span>
                )}
              </td>
              <td>
                {o.name in edits && (
                  <button className="btn small" onClick={() => save(o.name)}>
                    Save
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function OptionsDialog({ selection, onClose, onError }: Props) {
  const [tab, setTab] = useState<Tab>("general");
  const [view, setView] = useState<OptionsView | null>(null);
  const [edits, setEdits] = useState<Record<string, OptionValue>>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api.options().then(setView).catch((e: Error) => onError(e.message));
  }, [onError]);

  const dirty = useMemo(() => Object.keys(edits).length > 0, [edits]);

  const save = async () => {
    setSaving(true);
    try {
      await api.setOptions(edits);
      setView(await api.options());
      setEdits({});
    } catch (e) {
      onError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal wide" role="dialog" aria-modal="true" aria-labelledby="options-title">
        <header>
          <h2 id="options-title">Options</h2>
          <nav className="tabs" role="tablist">
            {(["general", "naming", "plugins", "advanced"] as Tab[]).map((t) => (
              <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? "active" : ""} onClick={() => setTab(t)}>
                {{ general: "General", naming: "File naming script", plugins: "Plugins", advanced: "All options" }[t]}
              </button>
            ))}
          </nav>
          <button className="icon-btn" aria-label="Close" onClick={onClose}>
            <Icon name="remove" />
          </button>
        </header>
        <div className="modal-body">
          {!view && <p className="hint">Loading…</p>}
          {view && tab === "general" && (
            <div className="option-groups">
              {view.groups.map((g) => (
                <fieldset key={g.title}>
                  <legend>{g.title}</legend>
                  {g.options.map((o) => (
                    <OptionField key={o.name} opt={o} value={o.name in edits ? edits[o.name] : o.value} onChange={(v) => setEdits({ ...edits, [o.name]: v })} />
                  ))}
                </fieldset>
              ))}
            </div>
          )}
          {view && tab === "naming" && <NamingTab naming={view.naming} setNaming={(n) => setView({ ...view, naming: n })} selection={selection} onError={onError} />}
          {tab === "plugins" && <PluginsTab onError={onError} />}
          {tab === "advanced" && <AdvancedTab onError={onError} />}
        </div>
        {tab === "general" && (
          <footer>
            <span className="hint">Picard engine {view?.picard_version}. Settings are stored in Picard's own format.</span>
            <button className="btn" onClick={() => setEdits({})} disabled={!dirty}>
              Discard changes
            </button>
            <button className="btn primary" onClick={save} disabled={!dirty || saving}>
              Save
            </button>
          </footer>
        )}
      </div>
    </div>
  );
}
