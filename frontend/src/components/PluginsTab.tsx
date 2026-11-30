import { useCallback, useEffect, useState, type FormEvent } from "react";
import { api } from "../api";
import type { PluginInfo, PluginOption } from "../types";

function label(name: string): string {
  const text = name.replace(/_/g, " ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function PluginOptionField({ opt, onSave }: { opt: PluginOption; onSave: (value: boolean | number | string) => void }) {
  const [text, setText] = useState(String(opt.value ?? ""));
  useEffect(() => setText(String(opt.value ?? "")), [opt.value]);
  if (opt.type === "other") return null;
  if (opt.type === "bool") {
    return (
      <label className="field check">
        <input type="checkbox" checked={Boolean(opt.value)} onChange={(e) => onSave(e.target.checked)} />
        <span>{label(opt.name)}</span>
      </label>
    );
  }
  const numeric = opt.type === "int" || opt.type === "float";
  const commit = () => {
    if (text === String(opt.value ?? "")) return;
    onSave(numeric ? Number(text) : text);
  };
  return (
    <div className="field">
      <label>{label(opt.name)}</label>
      <input type={numeric ? "number" : "text"} value={text} onChange={(e) => setText(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === "Enter" && commit()} />
    </div>
  );
}

export function PluginsTab({ onError }: { onError: (message: string) => void }) {
  const [plugins, setPlugins] = useState<PluginInfo[] | null>(null);
  const [available, setAvailable] = useState(true);
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState<string | null>(null);

  const reload = useCallback(async () => {
    try {
      const res = await api.plugins();
      setAvailable(res.available);
      setPlugins(res.plugins);
    } catch (e) {
      onError((e as Error).message);
    }
  }, [onError]);

  useEffect(() => {
    reload();
  }, [reload]);

  const act = async (key: string, fn: () => Promise<unknown>) => {
    setBusy(key);
    try {
      await fn();
      await reload();
    } catch (e) {
      onError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const install = (e: FormEvent) => {
    e.preventDefault();
    if (!url.trim()) return;
    act("install", async () => {
      await api.installPlugin(url.trim());
      setUrl("");
    });
  };

  if (!available) return <p className="hint">Plugins need git support (pygit2), which this installation doesn't have.</p>;

  return (
    <div className="plugins">
      <form className="install-row" onSubmit={install}>
        <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://github.com/user/picard-plugin" aria-label="Plugin git repository URL" />
        <button className="btn primary" type="submit" disabled={!url.trim() || busy !== null}>
          {busy === "install" ? "Installing…" : "Install"}
        </button>
      </form>
      <p className="hint">
        Picard 3 plugins, installed from their git repository. Plugins run with full access to Discern and your music folders: install only ones you trust.
      </p>
      {plugins?.length === 0 && <p className="hint">No plugins installed.</p>}
      {plugins?.map((p) => {
        const on = p.state === "enabled";
        return (
          <article key={p.uuid} className={`plugin${on ? " on" : ""}`}>
            <header>
              <div>
                <h3>
                  {p.name} <span className="extra">{p.version}</span>
                </h3>
                <p>{p.description}</p>
                <p className="hint">
                  {p.authors.join(", ")}
                  {p.url && (
                    <>
                      {" · "}
                      <a href={p.url} target="_blank" rel="noreferrer">
                        source
                      </a>
                    </>
                  )}
                </p>
              </div>
              <div className="plugin-actions">
                {on ? (
                  <button className="btn" disabled={busy !== null} onClick={() => act(p.uuid, () => api.disablePlugin(p.uuid))}>
                    Disable
                  </button>
                ) : p.headless ? (
                  <button className="btn primary" disabled={busy !== null} onClick={() => act(p.uuid, () => api.enablePlugin(p.uuid))}>
                    Enable
                  </button>
                ) : (
                  <button className="btn primary" disabled={busy !== null} onClick={() => act(p.uuid, () => api.enablePlugin(p.uuid, true))}>
                    Enable anyway
                  </button>
                )}
                <button className="btn" disabled={busy !== null} onClick={() => act(p.uuid, () => api.updatePlugin(p.uuid))}>
                  Update
                </button>
                <button
                  className="btn"
                  disabled={busy !== null}
                  onClick={() => window.confirm(`Uninstall ${p.name}?`) && act(p.uuid, () => api.uninstallPlugin(p.uuid))}
                >
                  Uninstall
                </button>
              </div>
            </header>
            {!p.headless && (
              <p className="hint warn">
                Made for the Picard desktop app. Its automatic features (such as processing tags or files when they load or save) usually work in Discern; its menu
                actions and dialogs aren't available.
              </p>
            )}
            {on && p.options.some((o) => o.type !== "other") && (
              <div className="plugin-options">
                {p.options.map((o) => (
                  <PluginOptionField key={o.name} opt={o} onSave={(value) => act(p.uuid, () => api.setPluginOptions(p.uuid, { [o.name]: value }))} />
                ))}
              </div>
            )}
          </article>
        );
      })}
    </div>
  );
}
