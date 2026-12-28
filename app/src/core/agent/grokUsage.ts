// How much of the Grok plan is used, as `grok usage --json` says: Grok's runs don't say it themselves. Asking costs
// nothing, and starts Grok's background service, which a run in its read-only sandbox can't start.
import { isObject, parseLine } from "../json";
import { workDir, type CliTools } from "./cli";
import type { UsageReport } from "./planUsage";

const WAIT = 20;                 // seconds the answer may take
export const EVERY = 10 * 60;    // seconds between two questions while agents work

/** The plan's window in Grok's answer, null when it says none. */
export function grokReport(stdout: string): UsageReport | null {
  const data = parseLine(stdout.trim());
  if (!isObject(data) || typeof data.usedPercent !== "number" || !Number.isFinite(data.usedPercent)) return null;
  const resets = typeof data.resetsAt === "string" ? Date.parse(data.resetsAt) : Number.NaN;
  return { provider: "grok", window: typeof data.period === "string" && data.period ? data.period : "plan",
    usedPercent: Math.min(100, Math.round(data.usedPercent)), resetsAt: Number.isFinite(resets) ? Math.round(resets / 1000) : 0,
    status: data.usedPercent >= 100 ? "rejected" : data.usedPercent >= 80 ? "warning" : "allowed" };
}

/** Asks the Grok at `binary`, in `folder`; an answer that can't be read, or none, says nothing. */
export async function askUsage(tools: Pick<CliTools, "run">, binary: string, folder: string, record?: (report: UsageReport) => void): Promise<void> {
  const report = grokReport((await tools.run([binary, "usage", "--json"], folder, WAIT)).stdout);
  if (report) record?.(report);
}

/** Keeps the usage known while agents work, where Grok is installed. */
export class GrokUsage {
  private last = Number.NEGATIVE_INFINITY;

  constructor(private readonly tools: CliTools, private readonly record: (report: UsageReport) => void, private readonly clock: () => number) {}

  refresh(): void {
    if (this.clock() - this.last < EVERY) return;
    const binary = this.tools.find("grok");
    if (!binary) return;
    this.last = this.clock();
    void askUsage(this.tools, binary, workDir(this.tools.draftsDir), this.record).catch(() => undefined);
  }
}
