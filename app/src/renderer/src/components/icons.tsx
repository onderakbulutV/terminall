// Every icon in the window comes from one library (Tabler Icons, MIT), at one stroke width, so they look alike.
// Components ask for an icon by what it means here; the size comes from the className (Tailwind size-*).
import {
  IconAdjustmentsHorizontal, IconNotes, IconAlertTriangle, IconRobot, IconArrowBackUp, IconPlayerPlayFilled, IconPlayerStopFilled, IconSearch, IconArrowDown, IconArrowUp, IconBolt, IconArrowUpRight, IconBook2, IconCheck, IconChevronRight, IconCircle,
  IconLoader2, IconCornerDownRight, IconHelpCircleFilled, IconDots, IconFolder, IconFolderPlus, IconEye, IconPencil, IconMinus, IconFiles, IconFile, IconInfoCircle, IconLayoutDashboard,
  IconLayoutSidebar, IconList, IconMessageChatbot, IconMicrophone, IconPlayerTrackNext, IconPlus, IconPoint,
  IconSettings, IconTerminal2, IconFileText, IconX, IconLayoutSidebarRight, IconLayoutSidebarRightCollapse, IconMessagePlus,
  IconGitBranch, IconRefresh,
  type Icon as TablerIcon,
} from "@tabler/icons-react";

const STROKE = 1.75;

/** One library icon with the app's stroke and a default size. */
function make(Base: TablerIcon, size = "size-3.5") {
  return function AppIcon({ className = size, title }: { className?: string; title?: string }) {
    return <Base className={className} stroke={STROKE} aria-hidden={title ? undefined : true} aria-label={title} />;
  };
}

export const CloseIcon = make(IconX, "size-3");
export const BranchIcon = make(IconGitBranch);
export const RefreshIcon = make(IconRefresh);
export const PlusIcon = make(IconPlus);
export const EyeIcon = make(IconEye);
export const EditIcon = make(IconPencil);
export const MinusIcon = make(IconMinus);
export const OverviewIcon = make(IconLayoutDashboard);
export const TerminalIcon = make(IconTerminal2);
export const ViewIcon = make(IconFileText);
export const SidebarIcon = make(IconLayoutSidebar);
export const SideIcon = make(IconLayoutSidebarRight);
export const ToMiddleIcon = make(IconLayoutSidebarRightCollapse);
export const NewChatIcon = make(IconMessagePlus);
export const FolderIcon = make(IconFolder);
export const FilesIcon = make(IconFiles);
export const FileIcon = make(IconFile);
export const AddFolderIcon = make(IconFolderPlus, "size-4");
export const GearIcon = make(IconSettings);
export const ChatIcon = make(IconMessageChatbot);
export const BookIcon = make(IconBook2);
export const DotsIcon = make(IconDots);
export const AdjustIcon = make(IconAdjustmentsHorizontal, "size-4");
export const CheckIcon = make(IconCheck);
export const WarningIcon = make(IconAlertTriangle);
export const OpenIcon = make(IconArrowUpRight, "size-3");
export const SubagentIcon = make(IconCornerDownRight, "size-3");
export const MicIcon = make(IconMicrophone);
export const InfoIcon = make(IconInfoCircle);
export const ListIcon = make(IconList);
export const DownIcon = make(IconArrowDown);
export const ForwardIcon = make(IconPlayerTrackNext);
export const UndoIcon = make(IconArrowBackUp);
export const PlayIcon = make(IconPlayerPlayFilled);
export const StopIcon = make(IconPlayerStopFilled);
export const RobotIcon = make(IconRobot);
export const NoteIcon = make(IconNotes);
/** Something under way: a turning spinner. */
export function SpinnerIcon({ className = "size-4" }: { className?: string }) {
  return <IconLoader2 className={`${className} animate-spin motion-reduce:animate-none`} stroke={2.25} aria-hidden />;
}
export const SearchIcon = make(IconSearch, "size-4");
export const BoltIcon = make(IconBolt, "size-3");
export const ArrowUpIcon = make(IconArrowUp, "size-3");

/** A chevron that turns down when its section is open. */
export function ChevronIcon({ open, className = "size-3" }: { open: boolean; className?: string }) {
  return <IconChevronRight className={`${className} transition-transform ${open ? "rotate-90" : ""}`} stroke={STROKE} aria-hidden />;
}

/** A session's status as a mark: working (a turning spinner) and waiting for your answer (a question mark in a filled
 *  circle) at full size so they stand out; idle (ring) and closed (point) smaller. */
export function StatusIcon({ status, className }: { status: "working" | "input?" | "idle" | "closed"; className?: string }) {
  if (status === "working") {
    return <IconLoader2 className={`${className ?? "size-3.5"} animate-spin motion-reduce:animate-none`} stroke={2.25} aria-label="working" />;
  }
  if (status === "input?") return <IconHelpCircleFilled className={className ?? "size-3.5"} aria-label="waiting for your answer" />;
  const Mark = status === "idle" ? IconCircle : IconPoint;
  return <Mark className={className ?? "size-2.5"} stroke={2} aria-label={status} />;
}
