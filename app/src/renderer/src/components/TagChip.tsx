import type { TagChip as Chip } from "@shared/tags";

/** A tag as a coloured chip (its colour comes from its id, so it stays the same after a rename). */
export function TagChip({ tag }: { tag: Pick<Chip, "name" | "tone"> }) {
  return <span className={`tag-chip tag-tone-${tag.tone}`} title={tag.name}>{tag.name}</span>;
}
