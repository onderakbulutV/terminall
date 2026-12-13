import type { EntryParam, ParamValues } from "@shared/library";
import { Field, INPUT, Label } from "./ui";

/** One field per {{parameter}}; an empty one uses its default (or is required). */
export function ParamFields({ params, values, onChange }: {
  params: EntryParam[]; values: ParamValues; onChange(values: ParamValues): void;
}) {
  if (!params.length) return null;
  return (
    <>
      <Label>Parameters</Label>
      <div className="flex flex-col gap-1.5">
        {params.map((p) => (
          <Field key={p.name} label={p.name}>
            <input type="text" value={values[p.name] ?? ""} data-param spellCheck={false}
              placeholder={p.default ? `default: ${p.default}` : "required"}
              onChange={(e) => onChange({ ...values, [p.name]: e.target.value })} className={INPUT} />
          </Field>
        ))}
      </div>
    </>
  );
}
