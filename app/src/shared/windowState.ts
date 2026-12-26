// The window's own state the page lays itself out by: whether it is full screen (macOS hides the window buttons
// then, so the top-left corner needs no room for them), and whether it shows the demo's made-up world.

export const WindowChannel = {
  fullScreen: "window:full-screen",
  isFullScreen: "window:is-full-screen",
  isDemo: "window:is-demo",
} as const;

export interface WindowApi {
  isFullScreen(): Promise<boolean>;
  isDemo(): Promise<boolean>;
  /** Called each time the window enters or leaves full screen; returns a function that stops listening. */
  onFullScreen(listener: (fullScreen: boolean) => void): () => void;
}
