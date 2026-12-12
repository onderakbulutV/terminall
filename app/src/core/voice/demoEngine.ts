// The demo's voice input: no microphone and no prompts; it "hears" a fixed sentence a word at a time.
import type { Clock, VoiceEngine, VoiceEvent } from "./engine";
import type { VoiceLocale } from "./options";

export const DEMO_SENTENCES: Record<VoiceLocale, string> = {
  "en-US": "Add a test for the empty folder case and run the whole suite",
  "tr-TR": "Boş klasör durumu için bir test ekle ve bütün testleri çalıştır",
};

interface DemoRun {
  id: string;
  words: string[];
  heard: number;
  stopTimer: () => void;
}

export class DemoEngine implements VoiceEngine {
  private listeners: ((event: VoiceEvent) => void)[] = [];
  private run: DemoRun | null = null;

  /** `step`: seconds between two words. */
  constructor(private readonly clock: Clock, private readonly step = 0.35) {}

  onEvent(listener: (event: VoiceEvent) => void): void {
    this.listeners.push(listener);
  }

  start(id: string, locale: VoiceLocale): void {
    this.halt();
    const run: DemoRun = { id, words: DEMO_SENTENCES[locale].split(" "), heard: 0, stopTimer: () => {} };
    this.run = run;
    run.stopTimer = this.clock.after(0, () => {
      this.emit({ id, kind: "listening" });
      this.speak(run);
    });
  }

  stop(id: string): void {
    const run = this.ours(id);
    if (!run) return;
    this.halt();
    this.clock.after(0, () => this.emit({ id, kind: "final", text: run.words.slice(0, run.heard).join(" ") }));
  }

  cancel(id: string): void {
    if (this.ours(id)) this.halt();
  }

  close(): void {
    this.halt();
  }

  /** The next word every `step` seconds, and a level that moves. */
  private speak(run: DemoRun): void {
    run.stopTimer = this.clock.after(this.step, () => {
      if (run.heard < run.words.length) {
        run.heard += 1;
        this.emit({ id: run.id, kind: "partial", text: run.words.slice(0, run.heard).join(" ") });
      }
      this.emit({ id: run.id, kind: "level", level: 0.25 + 0.5 * Math.abs(Math.sin(this.clock.now() * 7)) });
      this.speak(run);
    });
  }

  private ours(id: string): DemoRun | null {
    return this.run && this.run.id === id ? this.run : null;
  }

  private halt(): void {
    this.run?.stopTimer();
    this.run = null;
  }

  private emit(event: VoiceEvent): void {
    for (const listener of this.listeners) listener(event);
  }
}
