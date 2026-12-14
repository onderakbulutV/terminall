/** A section's title in the source control view ("Staged changes 2"), with an action on the right. */
export function SectionHeader({ title, count, action }: { title: string; count?: number; action?: { label: string; onClick(): void } }) {
  return (
    <div className="flex items-center justify-between gap-2 px-3 pt-3 pb-1">
      <h3 className="text-body font-semibold text-muted">
        {title}{count !== undefined && <span className="ml-1.5 font-normal text-faint">{count}</span>}
      </h3>
      {action && (
        <button type="button" onClick={action.onClick} className="cursor-pointer text-body text-accent hover:underline">{action.label}</button>
      )}
    </div>
  );
}
