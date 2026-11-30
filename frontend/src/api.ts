import type { ColumnInfo, PluginInfo, ReleaseResult, VersionInfo, FsListing, MetadataView, NamingView, OptionInfo, OptionsView, OptionValue, PreviewRow, State } from "./types";

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method,
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) {
    let detail = `${res.status} ${res.statusText}`;
    try {
      const data = await res.json();
      if (typeof data.detail === "string") detail = data.detail;
    } catch {
      /* not JSON */
    }
    throw new Error(detail);
  }
  return res.json() as Promise<T>;
}

export type Action = "add" | "load" | "move" | "cluster" | "lookup" | "scan" | "save" | "remove" | "refresh";

export const api = {
  info: () => request<{ version: string; music_dirs: string[]; columns: ColumnInfo[] }>("GET", "/api/info"),
  state: (cols: string[] = []) => request<State>("GET", `/api/state?cols=${encodeURIComponent(cols.join(","))}`),
  action: (action: Action, opts: { ids?: string[]; target?: string; text?: string; paths?: string[] } = {}) =>
    request<Record<string, unknown>>("POST", "/api/action", { action, ...opts }),
  metadata: (ids: string[]) => request<MetadataView>("POST", "/api/metadata", { ids }),
  editTag: (ids: string[], tag: string, values: string[] | null, revert = false) =>
    request<{ edited: number }>("POST", "/api/metadata/edit", { ids, tag, values, revert }),
  fs: (path: string | null) => request<FsListing>("GET", path ? `/api/fs?path=${encodeURIComponent(path)}` : "/api/fs"),
  options: () => request<OptionsView>("GET", "/api/options"),
  allOptions: (q: string) => request<OptionInfo[]>("GET", `/api/options/all?q=${encodeURIComponent(q)}`),
  setOptions: (values: Record<string, OptionValue>) => request<{ saved: string[] }>("PUT", "/api/options", values),
  setNaming: (body: { id?: string | null; title?: string; script?: string }) => request<NamingView>("PUT", "/api/naming", body),
  searchReleases: (ids: string[], query?: string) =>
    request<{ releases: ReleaseResult[]; query: string; files: number }>("POST", "/api/releases/search", { ids, query }),
  useRelease: (ids: string[], mbid: string) => request<{ files: number }>("POST", "/api/releases/use", { ids, mbid }),
  albumVersions: (albumId: string) => request<{ versions: VersionInfo[]; total: number | null }>("GET", `/api/albums/${albumId}/versions`),
  switchVersion: (albumId: string, mbid: string) => request<{ switched: string }>("POST", `/api/albums/${albumId}/switch`, { mbid }),
  plugins: () => request<{ available: boolean; plugins: PluginInfo[] }>("GET", "/api/plugins"),
  installPlugin: (url: string) => request<PluginInfo>("POST", "/api/plugins/install", { url }),
  enablePlugin: (uuid: string, allowDesktop = false) => request<PluginInfo>("POST", `/api/plugins/${uuid}/enable`, { allow_desktop: allowDesktop }),
  disablePlugin: (uuid: string) => request<PluginInfo>("POST", `/api/plugins/${uuid}/disable`),
  updatePlugin: (uuid: string) => request<PluginInfo>("POST", `/api/plugins/${uuid}/update`),
  uninstallPlugin: (uuid: string) => request<{ uninstalled: string }>("DELETE", `/api/plugins/${uuid}`),
  setPluginOptions: (uuid: string, values: Record<string, boolean | number | string>) => request<PluginInfo>("PUT", `/api/plugins/${uuid}/options`, values),
  previewNaming: (ids: string[], script?: string) => request<PreviewRow[]>("POST", "/api/naming/preview", { ids, script }),
};

/** Calls `onChange` with each new revision the server announces; reconnects on its own. */
export function watchRevisions(onChange: (revision: number, busy: boolean) => void): () => void {
  let ws: WebSocket | null = null;
  let stopped = false;
  let retry = 500;
  let timer: number | undefined;

  const connect = () => {
    const proto = location.protocol === "https:" ? "wss:" : "ws:";
    ws = new WebSocket(`${proto}//${location.host}/api/events`);
    ws.onopen = () => (retry = 500);
    ws.onmessage = (ev) => {
      const data = JSON.parse(ev.data);
      onChange(data.revision, data.busy);
    };
    ws.onclose = () => {
      if (stopped) return;
      timer = window.setTimeout(connect, retry);
      retry = Math.min(retry * 2, 10000);
    };
  };
  connect();
  return () => {
    stopped = true;
    window.clearTimeout(timer);
    ws?.close();
  };
}
