// Test doubles for voice input: a clock that moves only when told, and an engine that opens no microphone.
import type { Clock, VoiceEngine, VoiceEvent } from "./engine";
import type { VoiceLocale } from "./options";

interface Pending {
  at: number;
  run: () => void;
  off: boolean;
}

/** Time stands still until `advance` moves it; timeouts due by then run in order. */
export class ManualClock implements Clock {
  private time = 0;
  private pending: Pending[] = [];

  now(): number {
    return this.time;
  }

  after(seconds: number, run: () => void): () => void {
    const item = { at: this.time + seconds, run, off: false };
    this.pending.push(item);
    return () => {
      item.off = true;
    };
  }

  advance(seconds: number): void {
    const until = this.time + seconds;
    for (;;) {
      const due = this.pending.filter((p) => !p.off && p.at <= until).sort((a, b) => a.at - b.at)[0];
      if (!due) break;
      due.off = true;
      this.time = due.at;
      due.run();
    }
    this.time = until;
    this.pending = this.pending.filter((p) => !p.off);
  }
}

/** Records every call; the test plays the helper's part with `report`. */
export class FakeEngine implements VoiceEngine {
  calls: string[] = [];
  closed = false;
  failStart = false;
  private listeners: ((event: VoiceEvent) => void)[] = [];

  onEvent(listener: (event: VoiceEvent) => void): void {
    this.listeners.push(listener);
  }

  start(id: string, locale: VoiceLocale): void {
    this.calls.push(`start ${id} ${locale}`);
    if (this.failStart) throw new Error("no helper");
  }

  stop(id: string): void {
    this.calls.push(`stop ${id}`);
  }

  cancel(id: string): void {
    this.calls.push(`cancel ${id}`);
  }

  close(): void {
    this.closed = true;
  }

  report(event: VoiceEvent): void {
    for (const listener of this.listeners) listener(event);
  }
}
