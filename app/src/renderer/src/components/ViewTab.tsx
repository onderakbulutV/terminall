import { SHEETS } from "../sheets/registry";
import { useTabs, type Tab } from "../store/tabs";

/** A view (Settings, the timeline, General Agent Chat…) in its tab; its own close closes the tab. */
export function ViewTab({ tab }: { tab: Tab }) {
  const remove = useTabs((s) => s.remove);
  const definition = tab.view ? SHEETS[tab.view.kind] : undefined;
  if (!tab.view || !definition) return <p className="p-6 text-sm text-muted">This view isn't in this version.</p>;
  const View = definition.component;
  return (
    <div className="absolute inset-0 overflow-auto bg-bg">
      <View args={tab.view.args} close={() => remove(tab.id)} />
    </div>
  );
}
