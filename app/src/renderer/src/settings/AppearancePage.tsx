import { useState } from "react";
import type { Appearance, SettingsView, Theme } from "@shared/settings";
import { useSettings } from "../store/settings";
import { ACCENTS, appearanceStyle, FONT_STACKS, isColor, tint } from "../theme/appearance";
import { Actions, Button, Field, Group, inputClass, Segmented, Select } from "./controls";
import { UpdateSettings } from "./UpdateSettings";
import { warn } from "../feedback/feedback";

const title = (theme: string) => theme[0].toUpperCase() + theme.slice(1);

/** Settings › General: theme, accent colour, text size and data font, and terminALL's updates. */
export function AppearancePage({ view }: { view: SettingsView }) {
  const change = useSettings((s) => s.change);
  const a = view.settings.appearance;
  const set = (part: Partial<Appearance>) => void change({ appearance: { ...a, ...part } });
  return (
    <>
      <Group>
        <Field name="Theme">
          <Segmented<Theme> label="Theme" items={view.themes.map((t) => [t, title(t)])} value={a.theme} onChange={(theme) => set({ theme })} />
        </Field>
        <Field name="Accent" help="Used for titles, focus and the selected row.">
          <Accents accent={a.accent} theme={a.theme} onChange={(accent) => set({ accent })} />
        </Field>
        <Field name="Text size">
          <TextSize value={a.font_size} limits={view.fontSizes} onChange={(font_size) => set({ font_size })} />
        </Field>
        <Field name="Data font" help="For tables, paths and code.">
          <Select aria-label="Data font" value={a.data_font} onChange={(e) => set({ data_font: e.target.value })}>
            {view.dataFonts.map((f) => <option key={f} value={f}>{f}</option>)}
          </Select>
          <span className="font-mono text-body text-muted" style={{ fontFamily: FONT_STACKS[a.data_font] }}>api-server  42.1k  $3.18</span>
        </Field>
      </Group>
      <Actions>
        <Button onClick={() => void change({ appearance: view.defaults.appearance })}>Reset appearance</Button>
      </Actions>
      <UpdateSettings automatic={view.settings.check_updates} />
    </>
  );
}

function Accents({ accent, theme, onChange }: { accent: string; theme: Theme; onChange(accent: string): void }) {
  const [typed, setTyped] = useState<string | null>(null);
  const swatch = "size-6 shrink-0 cursor-pointer rounded-full border-2";
  const ring = (on: boolean) => (on ? "border-bright" : "border-transparent");
  const commit = () => {
    if (typed === null) return;
    const v = typed.trim();
    setTyped(null);
    if (v === "" || isColor(v)) onChange(v.toLowerCase());
    else warn("Use a colour like #d2a8ff");
  };
  return (
    <span className="flex items-center gap-1.5">
      <button type="button" title="The theme's own colour" aria-pressed={!accent} onClick={() => onChange("")}
        className={`${swatch} ${ring(!accent)} bg-bar text-body text-muted`}>A</button>
      {ACCENTS.map((c) => (
        <button key={c} type="button" title={c} aria-label={`Accent ${c}`} aria-pressed={accent === c} onClick={() => onChange(c)}
          className={`${swatch} ${ring(accent === c)}`} style={{ background: tint(c, theme) }} />
      ))}
      <input type="text" spellCheck={false} placeholder="#rrggbb" aria-label="Accent colour" value={typed ?? accent}
        onChange={(e) => setTyped(e.target.value)} onBlur={commit}
        onKeyDown={(e) => e.key === "Enter" && commit()} className={`${inputClass} w-20 font-mono`} />
    </span>
  );
}

/** A slider that previews the size while it is dragged and saves when it is let go. */
function TextSize({ value, limits, onChange }: { value: number; limits: [number, number]; onChange(size: number): void }) {
  const [dragging, setDragging] = useState<number | null>(null);
  const shown = dragging ?? value;
  const preview = (size: number) => {
    setDragging(size);
    document.documentElement.style.fontSize = appearanceStyle({ theme: "dark", accent: "", data_font: "", font_size: size }, limits).rootFontSize;
  };
  const save = () => {
    if (dragging !== null && dragging !== value) onChange(dragging);
    setDragging(null);
  };
  return (
    <span className="flex items-center gap-2">
      <input type="range" aria-label="Text size" min={limits[0]} max={limits[1]} step={0.5} value={shown}
        onChange={(e) => preview(Number(e.target.value))} onPointerUp={save} onKeyUp={save} onBlur={save}
        className="w-36 cursor-pointer accent-accent" />
      <span className="w-12 text-right text-body text-muted">{shown} px</span>
    </span>
  );
}
