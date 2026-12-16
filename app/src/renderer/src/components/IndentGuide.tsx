import type { ReactNode } from "react";

/** The rows inside an open folder or group, with a thin line down their left at `x` (the centre of the parent's
 *  arrow), so it shows at a glance which rows are inside which. */
export function IndentGuide({ x, className = "", children }: { x: number; className?: string; children: ReactNode }) {
  return (
    <div className={`relative ${className}`}>
      {children}
      <span aria-hidden className="pointer-events-none absolute top-0 bottom-0 w-px bg-border" style={{ left: x }} />
    </div>
  );
}
