import { isAgentId, type AgentId } from "@shared/agents";
import type { ReactNode } from "react";
import { BookIcon, BranchIcon, ChatIcon, FileIcon, FilesIcon, GearIcon, OverviewIcon, RobotIcon, TerminalIcon, ViewIcon } from "../components/icons";
import { AgentMark } from "../components/ProviderMark";
import type { PaletteIconName } from "./item";

const SIZE = "size-4";
const ICONS: Record<Exclude<PaletteIconName, AgentId>, ReactNode> = {
  agent: <RobotIcon className={SIZE} />,
  branch: <BranchIcon className={SIZE} />, file: <FileIcon className={SIZE} />, files: <FilesIcon className={SIZE} />,
  chat: <ChatIcon className={SIZE} />, library: <BookIcon className={SIZE} />, overview: <OverviewIcon className={SIZE} />,
  settings: <GearIcon className={SIZE} />, terminal: <TerminalIcon className={SIZE} />, view: <ViewIcon className={SIZE} />,
};

export const PaletteIcon = ({ name }: { name: PaletteIconName }) => <span className="shrink-0 text-muted">{isAgentId(name) ? <AgentMark agent={name} className={SIZE} /> : ICONS[name]}</span>;
