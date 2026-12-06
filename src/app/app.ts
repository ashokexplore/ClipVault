import { CdkVirtualScrollViewport, ScrollingModule } from '@angular/cdk/scrolling';
import { DatePipe, DecimalPipe } from '@angular/common';
import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  ElementRef,
  OnDestroy,
  OnInit,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { CATEGORIES, ClipRow, Counts } from './clip';

const PAGE_SIZE = 300;
const MAX_REFRESH = 2000;
/** The preview pane renders at most this much of a very large item. */
const MAX_SHOWN = 200_000;

const TAGS: Record<string, string> = Object.fromEntries(CATEGORIES.map((c) => [c.id, c.tag]));
const LABELS: Record<string, string> = Object.fromEntries(CATEGORIES.map((c) => [c.id, c.label]));

@Component({
  imports: [ScrollingModule, DatePipe, DecimalPipe, MatButtonModule],
  selector: 'app-root',
  styleUrl: './app.scss',
  templateUrl: './app.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(document:keydown.escape)': 'onEscape()' },
})
export class App implements OnInit, OnDestroy {
  protected readonly categories = CATEGORIES;
  protected readonly connected = !!window.clipvault;

  protected readonly search = signal('');
  protected readonly filter = signal('all');
  protected readonly items = signal<ClipRow[]>([]);
  protected readonly counts = signal<Counts>({ all: 0, pinned: 0, favorites: 0, categories: {} });
  protected readonly paused = signal(false);
  protected readonly selectedId = signal<number | null>(null);
  protected readonly copiedId = signal<number | null>(null);
  protected readonly content = signal<{ id: number; text: string } | null>(null);

  protected readonly selected = computed(
    () => this.items().find((i) => i.id === this.selectedId()) ?? null,
  );
  /** Full text of the selected item, once loaded. */
  protected readonly shown = computed(() => {
    const c = this.content();
    return c && c.id === this.selectedId() ? c.text.slice(0, MAX_SHOWN) : null;
  });

  private readonly searchBox = viewChild<ElementRef<HTMLInputElement>>('searchBox');
  private readonly viewport = viewChild(CdkVirtualScrollViewport);

  private readonly unsubscribe: (() => void)[] = [];
  private seq = 0;
  private exhausted = false;
  private loadingMore = false;
  private copiedTimer?: ReturnType<typeof setTimeout>;

  constructor() {
    effect(() => {
      const id = this.selectedId();
      untracked(() => void this.loadContent(id));
    });
    afterNextRender(() => this.focusSearch());
  }

  async ngOnInit(): Promise<void> {
    const api = window.clipvault;
    if (!api) return;
    this.unsubscribe.push(
      api.onChanged(() => void this.refresh()),
      api.onPaused((paused) => this.paused.set(paused)),
      api.onFocusSearch(() => this.focusSearch()),
    );
    this.paused.set(await api.getPaused());
    await this.refresh();
  }

  ngOnDestroy(): void {
    this.unsubscribe.forEach((off) => off());
    clearTimeout(this.copiedTimer);
  }

  protected tag(category: string): string {
    return TAGS[category] ?? 'TEXT';
  }

  protected label(category: string): string {
    return LABELS[category] ?? 'Text';
  }

  protected preview(item: ClipRow): string {
    return item.preview.replace(/\s+/g, ' ').trim();
  }

  protected trackById(_index: number, item: ClipRow): number {
    return item.id;
  }

  protected onSearch(value: string): void {
    this.search.set(value);
    void this.refresh(true);
  }

  protected setFilter(filter: string): void {
    if (this.filter() === filter) return;
    this.filter.set(filter);
    void this.refresh(true);
  }

  /** Puts the item back on the clipboard: one click, ready to paste. */
  protected async copy(id: number, event?: Event): Promise<void> {
    event?.stopPropagation();
    if (!(await window.clipvault?.copy(id))) return;
    this.copiedId.set(id);
    clearTimeout(this.copiedTimer);
    this.copiedTimer = setTimeout(() => this.copiedId.set(null), 1500);
  }

  protected togglePin(item: ClipRow): void {
    void window.clipvault?.setPinned(item.id, !item.pinned);
  }

  protected toggleFavorite(item: ClipRow): void {
    void window.clipvault?.setFavorite(item.id, !item.favorite);
  }

  protected remove(item: ClipRow): void {
    void window.clipvault?.remove(item.id);
  }

  protected clearAll(): void {
    void window.clipvault?.clearAll();
  }

  protected togglePause(): void {
    void window.clipvault?.setPaused(!this.paused());
  }

  /** Called as the list scrolls; fetches the next page when near the end. */
  protected onScrolled(index: number): void {
    if (!this.exhausted && index + 60 >= this.items().length) void this.loadMore();
  }

  protected onEscape(): void {
    if (this.search()) this.onSearch('');
    else window.clipvault?.hide();
  }

  private focusSearch(): void {
    const input = this.searchBox()?.nativeElement;
    input?.focus();
    input?.select();
  }

  /** Re-runs the current search/filter from the top. `reset` also scrolls back up. */
  private async refresh(reset = false): Promise<void> {
    const api = window.clipvault;
    if (!api) return;
    const seq = ++this.seq;
    const limit = reset ? PAGE_SIZE : Math.min(Math.max(PAGE_SIZE, this.items().length), MAX_REFRESH);
    const [rows, counts] = await Promise.all([
      api.query(this.filter(), this.search(), limit, 0),
      api.counts(),
    ]);
    if (seq !== this.seq) return; // a newer search has already been sent
    this.items.set(rows);
    this.counts.set(counts);
    this.exhausted = rows.length < limit;
    if (!rows.some((r) => r.id === this.selectedId())) this.selectedId.set(rows[0]?.id ?? null);
    if (reset) this.viewport()?.scrollToIndex(0);
  }

  private async loadMore(): Promise<void> {
    const api = window.clipvault;
    if (!api || this.loadingMore) return;
    this.loadingMore = true;
    const seq = this.seq;
    try {
      const rows = await api.query(this.filter(), this.search(), PAGE_SIZE, this.items().length);
      if (seq !== this.seq) return;
      const known = new Set(this.items().map((i) => i.id));
      this.items.update((list) => [...list, ...rows.filter((r) => !known.has(r.id))]);
      this.exhausted = rows.length < PAGE_SIZE;
    } finally {
      this.loadingMore = false;
    }
  }

  private async loadContent(id: number | null): Promise<void> {
    if (id === null || this.content()?.id === id) return;
    const text = await window.clipvault?.content(id);
    if (this.selectedId() === id && typeof text === 'string') this.content.set({ id, text });
  }
}
