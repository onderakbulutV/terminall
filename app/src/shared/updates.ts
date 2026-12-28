// Updating terminALL from inside: what the main process knows of a newer version, and what the page may ask of it.

export const REPO_URL = "https://github.com/onderakbulutV/terminall";

/** off: this copy doesn't update itself (development, the demo); ready: downloaded, installed at the next start. */
export type UpdatePhase = "off" | "idle" | "checking" | "available" | "downloading" | "ready";

export interface UpdateState {
  phase: UpdatePhase;
  current: string;
  /** The newer version ("" when none is known). */
  version: string;
  /** Bytes it downloads. */
  size: number;
  /** This copy can't replace itself where it is (opened from the disk image, a folder you can't write to): it is
   *  downloaded from its page instead. */
  byHand: boolean;
}

export const releasePage = (version: string): string => `${REPO_URL}/releases/tag/v${version}`;

export const UpdateChannel = { state: "updates:state", check: "updates:check", download: "updates:download", restart: "updates:restart" } as const;

export interface UpdateApi {
  state(): Promise<UpdateState>;
  /** Looks for a newer version now; a text when it couldn't. */
  check(): Promise<string>;
  /** Downloads the newer version; a text when it couldn't. */
  download(): Promise<string>;
  /** Quits, installs and opens again. */
  restart(): void;
  onState(listener: (state: UpdateState) => void): () => void;
}
