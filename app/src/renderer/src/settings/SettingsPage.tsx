import type { SettingsView } from "@shared/settings";
import { AgentPage } from "./AgentPage";
import { AgentsPage } from "./AgentsPage";
import { AppearancePage } from "./AppearancePage";
import { CodingAgentsPage } from "./CodingAgentsPage";
import { ColumnsPage } from "./ColumnsPage";
import { GitHubPage } from "./GitHubPage";
import { OverridesPage } from "./OverridesPage";
import type { PageId } from "./pages";
import { ShortcutsPage } from "./ShortcutsPage";
import { TagsPage } from "./TagsPage";
import { VoicePage } from "./VoicePage";

/** One page of Settings by its id. `spot`: the session Tags brings into view. */
export function SettingsPage({ id, view, spot }: { id: PageId; view: SettingsView; spot: string | null }) {
  switch (id) {
    case "appearance": return <AppearancePage view={view} />;
    case "columns": return <ColumnsPage view={view} />;
    case "tags": return <TagsPage spot={spot} />;
    case "notifications": return <OverridesPage view={view} section="notifications" />;
    case "alerts": return <OverridesPage view={view} section="alerts" />;
    case "agent": return <AgentPage view={view} />;
    case "agents": return <AgentsPage view={view} />;
    case "coding-agents": return <CodingAgentsPage />;
    case "github": return <GitHubPage />;
    case "voice": return <VoicePage view={view} />;
    case "shortcuts": return <ShortcutsPage />;
  }
}
