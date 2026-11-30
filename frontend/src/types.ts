export type FileState = "pending" | "normal" | "changed" | "error" | "removed" | "undefined";

export interface FileInfo {
  id: string;
  name: string;
  path: string;
  state: FileState;
  similarity: number;
  title: string;
  artist: string;
  length: number;
  errors: string[];
  cols: Record<string, string>;
}

export interface TrackInfo {
  id: string;
  number: string;
  disc: string;
  title: string;
  artist: string;
  length: number;
  files: string[];
  cols: Record<string, string>;
}

export interface AlbumInfo {
  id: string;
  mbid: string;
  title: string;
  artist: string;
  date: string;
  loaded: boolean;
  errors: string[];
  has_cover: boolean;
  tracks: TrackInfo[];
  unmatched: string[];
  matched: number;
  cols: Record<string, string>;
}

export interface ClusterInfo {
  id: string;
  title: string;
  artist: string;
  files: string[];
  cols: Record<string, string>;
}

export interface Status {
  files: number;
  pending_files: number;
  pending_requests: number;
  busy: boolean;
}

export interface StatusMessage {
  seq: number;
  text: string;
  level: "info" | "warning" | "error";
  time: number;
}

export interface State {
  revision: number;
  messages: StatusMessage[];
  status: Status;
  unclustered: string[];
  clusters: ClusterInfo[];
  albums: AlbumInfo[];
  files: Record<string, FileInfo>;
}

export type TagKind = "unchanged" | "added" | "changed" | "removed";

export interface TagRow {
  tag: string;
  name: string;
  old: string;
  new: string;
  grouped: boolean;
  values: string[] | null;
  kind: TagKind;
  readonly: boolean;
  removable: boolean;
}

export interface ImageInfo {
  url: string;
  which: "new" | "orig";
  types: string;
  width: number;
  height: number;
  mime: string;
}

export interface MetadataView {
  rows: TagRow[];
  objects: number;
  images: ImageInfo[];
}

export interface FsEntry {
  name: string;
  path: string;
  dir: boolean;
  audio: boolean;
}

export interface FsListing {
  path: string | null;
  parent: string | null;
  entries: FsEntry[];
}

export type OptionValue = boolean | number | string | string[] | null;

export interface OptionInfo {
  name: string;
  title: string;
  type: string;
  value: OptionValue;
  default: OptionValue;
  editable: boolean;
  locked: string | null;
  choices?: { value: string; label: string }[];
}

export interface NamingScript {
  id: string;
  title: string;
  script: string;
  preset: boolean;
}

export interface NamingView {
  active: string | null;
  scripts: NamingScript[];
}

export interface OptionsView {
  groups: { title: string; options: OptionInfo[] }[];
  naming: NamingView;
  picard_version: string;
}

export interface PreviewRow {
  old: string;
  new: string | null;
  applies: boolean;
  error?: string;
}

export interface ReleaseResult {
  mbid: string;
  title: string;
  artist: string;
  date: string;
  country: string;
  format: string;
  tracks: string;
  label: string;
  catnum: string;
  barcode: string;
  type: string;
  status: string;
  disambiguation: string;
  score: number | null;
  similarity: number | null;
  loaded: boolean;
}

export interface VersionInfo {
  mbid: string;
  name: string;
  extra: string;
  year: string;
  country: string;
  format: string;
  tracks: string;
  label: string;
  catnum: string;
  barcode: string;
  packaging: string;
  disambiguation: string;
  same_tracks: boolean;
  preferred: boolean;
  current: boolean;
}

export interface PluginOption {
  name: string;
  type: "bool" | "int" | "float" | "str" | "other";
  value: boolean | number | string | null;
  default: boolean | number | string | null;
}

export interface PluginInfo {
  uuid: string;
  id: string;
  name: string;
  version: string;
  description: string;
  authors: string[];
  homepage: string;
  url: string;
  headless: boolean;
  allowed_desktop: boolean;
  enabled: boolean;
  state: string;
  options: PluginOption[];
}

export interface ColumnInfo {
  key: string;
  title: string;
  align: "left" | "right";
  group: string;
}
