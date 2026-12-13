// Small line icons drawn with SVG, so they render the same size everywhere.
import type { ReactNode } from "react";

function Icon({ children, className = "size-3.5", strokeWidth = 1.5 }: { children: ReactNode; className?: string; strokeWidth?: number }) {
  return (
    <svg viewBox="0 0 16 16" className={className} fill="none" stroke="currentColor" strokeWidth={strokeWidth}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {children}
    </svg>
  );
}

export const CloseIcon = ({ className = "size-3" }: { className?: string }) => (
  <Icon className={className} strokeWidth={1.6}><path d="M4.5 4.5l7 7M11.5 4.5l-7 7" /></Icon>
);
export const PlusIcon = ({ className }: { className?: string }) => <Icon className={className}><path d="M8 3v10M3 8h10" /></Icon>;
export const OverviewIcon = ({ className }: { className?: string }) => (
  <Icon className={className}><rect x="2" y="2.5" width="12" height="11" rx="2" /><path d="M2 6h12M6 6v7.5" /></Icon>
);
export const TerminalIcon = ({ className }: { className?: string }) => (
  <Icon className={className}><rect x="1.5" y="2.5" width="13" height="11" rx="2" /><path d="M4.5 6.5l2 1.5-2 1.5M8.5 10h3" /></Icon>
);
export const ViewIcon = ({ className }: { className?: string }) => (
  <Icon className={className}><rect x="2.5" y="2" width="11" height="12" rx="1.5" /><path d="M5 5.5h6M5 8h6M5 10.5h3.5" /></Icon>
);
export const SidebarIcon = ({ className }: { className?: string }) => (
  <Icon className={className}><rect x="1.5" y="2.5" width="13" height="11" rx="2" /><path d="M6 2.5v11" /></Icon>
);
export const ChevronIcon = ({ open, className = "size-3" }: { open: boolean; className?: string }) => (
  <Icon className={`${className} transition-transform ${open ? "rotate-90" : ""}`}><path d="M6 4l4 4-4 4" /></Icon>
);
export const FolderIcon = ({ className }: { className?: string }) => (
  <Icon className={className}><path d="M1.5 4.5a1 1 0 011-1h3.5l1.5 1.5h6a1 1 0 011 1v6.5a1 1 0 01-1 1h-11a1 1 0 01-1-1z" /></Icon>
);
export const GearIcon = ({ className }: { className?: string }) => (
  <Icon className={className}><circle cx="8" cy="8" r="2.2" /><path d="M8 1.5v2M8 12.5v2M1.5 8h2M12.5 8h2M3.4 3.4l1.4 1.4M11.2 11.2l1.4 1.4M3.4 12.6l1.4-1.4M11.2 4.8l1.4-1.4" /></Icon>
);
export const ChatIcon = ({ className }: { className?: string }) => (
  <Icon className={className}><path d="M2.5 3.5h11v7h-6l-3 2.5v-2.5h-2z" /></Icon>
);
export const BookIcon = ({ className }: { className?: string }) => (
  <Icon className={className}><path d="M3 2.5h7.5a1.5 1.5 0 011.5 1.5v9.5H4.5A1.5 1.5 0 013 12z" /><path d="M3 12a1.5 1.5 0 011.5-1.5H12" /></Icon>
);
