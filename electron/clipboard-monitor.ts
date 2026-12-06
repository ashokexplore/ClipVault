import { clipboard } from 'electron';

const POLL_MS = 500;
const MAX_CHARS = 1_000_000; // ignore absurdly large copies

/**
 * Watches the system clipboard for new text. Electron has no change event,
 * so this polls; reading a short string twice a second is negligible work.
 */
export class ClipboardMonitor {
  private timer: NodeJS.Timeout | null = null;
  private last = '';
  private busy = false;
  private running = false;

  constructor(private readonly onText: (text: string) => void) {}

  get active(): boolean {
    return this.running;
  }

  async start(): Promise<void> {
    if (this.running) return;
    this.running = true;
    // Whatever is on the clipboard now was copied while we were not watching
    // (before launch, or while paused), so it is deliberately not stored.
    const current = await this.read();
    if (!this.running) return; // stopped while reading
    this.last = current;
    this.timer ??= setInterval(() => void this.tick(), POLL_MS);
  }

  stop(): void {
    this.running = false;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  private async read(): Promise<string> {
    try {
      return await clipboard.readText();
    } catch {
      return this.last; // clipboard briefly locked by another app
    }
  }

  private async tick(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    const text = await this.read();
    this.busy = false;
    if (!this.running || text === this.last) return;
    this.last = text;
    if (!text.trim() || text.length > MAX_CHARS) return;
    try {
      this.onText(text);
    } catch (err) {
      console.error('ClipVault: failed to store clipboard text', err);
    }
  }
}
