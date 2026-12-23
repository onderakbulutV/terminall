// How long the coding agents of one eval run worked, and for how much of that at least two did at once.
import type { Runner } from "../runs";

export interface Worked {
  runs: number;
  /** Every run's own time added up, in seconds: what the work took from the plans, whatever the clock said. */
  busy: number;
  /** Seconds in which at least two runs worked. */
  together: number;
}

const tenths = (ms: number): number => Math.round(ms / 100) / 10;

export class RunTimes {
  private readonly spans: { from: number; to: number }[] = [];

  constructor(private readonly now: () => number = Date.now) {}

  /** The same runner, with each run it starts timed. */
  watch(runner: Runner): Runner {
    const create = runner.create.bind(runner);
    runner.create = (agent, root, onEvent, model, effort) => {
      const span = { from: 0, to: 0 };
      const run = create(agent, root, (event) => {
        if (event.type === "finished" && !span.to) span.to = this.now();
        onEvent(event);
      }, model, effort);
      const start = run.start.bind(run);
      run.start = (prompt) => {
        span.from = this.now();
        this.spans.push(span);
        return start(prompt);
      };
      return run;
    };
    return runner;
  }

  worked(): Worked {
    const end = this.now();
    const edges = this.spans.flatMap(({ from, to }) => [[from, 1], [to || end, -1]] as [number, number][])
      .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    let at = 0, last = 0, busy = 0, together = 0;
    for (const [time, step] of edges) {
      busy += at * (time - last);
      if (at > 1) together += time - last;
      at += step;
      last = time;
    }
    return { runs: this.spans.length, busy: tenths(busy), together: tenths(together) };
  }
}
