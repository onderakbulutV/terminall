import { useState } from "react";
import { ChevronIcon } from "../components/icons";
import type { ModelProvider, ProviderModels } from "@shared/agentModels";
import { tierOf, TIER_LABELS } from "@shared/modelTiers";
import { Field, Group, Select, Toggle, Wide } from "./controls";
import { canSwitchOff, defaultLabel, draftChoices, listStatus, NOT_LISTED, OLDER_MODELS, splitOlder, stepRows, switchStepModel,
  type ModelChoice, type StepRow } from "./modelChoices";

const WORKER_NAMES: Record<ModelProvider, string> = { claude: "Claude Code", codex: "Codex", grok: "Grok" };

/** How far a CLI's list can be trusted (nothing when it is fresh). */
export function ModelStatus({ list, loading }: { list: ProviderModels | undefined; loading: boolean }) {
  const text = listStatus(list, loading);
  if (!text) return null;
  const warn = list?.status === "stale" || list?.status === "unavailable";
  return <Wide><p className={`text-body ${warn ? "text-warn" : "text-muted"}`}>{text}</p></Wide>;
}

/** A drafting agent's model: its CLI's default or one it lists; a saved one it doesn't list now stays, marked. */
export function DraftModelField({ list, loading, value, onChange }:
  { list: ProviderModels | undefined; loading: boolean; value: string; onChange(id: string): void }) {
  const { current, older } = splitOlder(draftChoices(list, value), value);
  const option = (c: ModelChoice) => <option key={c.id || "default"} value={c.id}>{c.label}</option>;
  return (
    <>
      <Field name="Model" help="Supervises agents and reads each step's answer. Each run counts toward your plan.">
        <Select aria-label="Model" value={value} onChange={(e) => onChange(e.target.value)}>
          {current.map(option)}
          {older.length > 0 && <optgroup label={OLDER_MODELS}>{older.map(option)}</optgroup>}
        </Select>
      </Field>
      <ModelStatus list={list} loading={loading} />
    </>
  );
}

/** One kind of worker's models a step may run with: every listed one is allowed until you switch some off. */
export function StepModelsGroup({ provider, list, loading, saved, onChange }:
  { provider: ModelProvider; list: ProviderModels | undefined; loading: boolean; saved: string[]; onChange(ids: string[]): void }) {
  const rows = stepRows(list, saved);
  const { current, older } = splitOlder(rows);
  const [open, setOpen] = useState(false);
  const worker = WORKER_NAMES[provider];
  const row = (r: StepRow) => (
    <Field key={r.id} name={<span>{r.label} <span className="text-muted">· {TIER_LABELS[tierOf(provider, r.id)]}</span>
      {!r.listed && <span className="text-muted"> ({NOT_LISTED})</span>}</span>}
      help={r.listed ? (r.isDefault ? `${worker}'s own default.` : undefined) : `Saved, but ${worker} doesn't list it now: a step can't run with it until it does.`}>
      <Toggle label={`Allow ${r.label}`} on={r.allowed} disabled={r.allowed && !canSwitchOff(rows, r.id)}
        onChange={(on) => onChange(switchStepModel(saved, rows, r.id, on))} />
    </Field>
  );
  return (
    <Group title={`${worker} steps`} about={`A step may always run with the ${defaultLabel(list?.models)}. Planning, reviewing and `
      + "building steps use only the strongest models; any model may help with read-only work."}>
      {current.map(row)}
      {older.length > 0 && (
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}
          className="flex min-h-12 w-full cursor-pointer items-center gap-2 px-4 py-3 text-left text-title text-bright hover:bg-row-hover">
          <ChevronIcon open={open} className="size-3.5 text-muted" />
          <span>{OLDER_MODELS} <span className="text-muted">· {older.filter((r) => r.allowed).length} of {older.length} allowed</span></span>
        </button>
      )}
      {open && older.map(row)}
      <ModelStatus list={list} loading={loading} />
    </Group>
  );
}
