/** A history row as shown in the list: content is cut to a short preview. */
export interface ClipRow {
  id: number;
  preview: string;
  length: number;
  category: string;
  pinned: number;
  favorite: number;
  copyCount: number;
  firstCopiedAt: number;
  lastCopiedAt: number;
}

export interface Counts {
  all: number;
  pinned: number;
  favorites: number;
  categories: Record<string, number>;
}

/** API exposed by the Electron preload script. */
export interface ClipVaultApi {
  query(filter: string, search: string, limit: number, offset: number): Promise<ClipRow[]>;
  counts(): Promise<Counts>;
  content(id: number): Promise<string | null>;
  copy(id: number): Promise<boolean>;
  setPinned(id: number, pinned: boolean): Promise<void>;
  setFavorite(id: number, favorite: boolean): Promise<void>;
  remove(id: number): Promise<void>;
  clearAll(): Promise<boolean>;
  getPaused(): Promise<boolean>;
  setPaused(paused: boolean): Promise<boolean>;
  hide(): void;
  onChanged(callback: () => void): () => void;
  onPaused(callback: (paused: boolean) => void): () => void;
  onFocusSearch(callback: () => void): () => void;
}

export interface Category {
  id: string;
  label: string;
  tag: string;
}

export const CATEGORIES: Category[] = [
  { id: 'text', label: 'Text', tag: 'TEXT' },
  { id: 'sql', label: 'SQL', tag: 'SQL' },
  { id: 'url', label: 'URL', tag: 'URL' },
  { id: 'email', label: 'Email', tag: 'EMAIL' },
  { id: 'json', label: 'JSON', tag: 'JSON' },
  { id: 'xml', label: 'XML', tag: 'XML' },
  { id: 'code', label: 'Code', tag: 'CODE' },
  { id: 'command', label: 'Command Line', tag: 'CMD' },
];

declare global {
  interface Window {
    clipvault?: ClipVaultApi;
  }
}
