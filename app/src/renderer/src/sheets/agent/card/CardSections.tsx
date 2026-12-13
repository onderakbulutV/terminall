import type { AgentCard } from "@shared/agent";
import { CARD_SECTIONS, promptLabel, sectionText, type SectionKey } from "../cardText";
import { INPUT, LABEL, PRE } from "../ui";
import { InfoTip } from "../../../components/InfoTip";

export type Edits = Partial<Record<SectionKey, string>>;

/** What a card says: its editable sections (your typing is kept until it is saved, whatever a refresh brings), its
 *  assumptions, the answer attached from the step before, and the exact text that is sent or was sent. */
export function CardSections({ card, edits, onEdit, onSave }: {
  card: AgentCard; edits: Edits; onEdit(key: SectionKey, value: string): void; onSave(key: SectionKey): void;
}) {
  const done = !card.editable;              // on its way or delivered: only what was sent matters
  return (
    <div className="flex flex-col gap-2">
      {CARD_SECTIONS.map(([key, label, list]) => {
        const value = card.editable ? edits[key] ?? sectionText(card, key) : sectionText(card, key);
        const common = {
          value, disabled: !card.editable, "aria-label": label, className: `${INPUT} w-full`,
          onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => onEdit(key, e.target.value),
          onBlur: () => onSave(key),
        };
        return (
          <label key={key} className="flex flex-col gap-0.5">
            <span className={`${LABEL} flex items-center gap-1.5`}>{label}{list && <InfoTip text="One per line." label={`About ${label}`} />}</span>
            {list ? <textarea rows={Math.max(2, card[key].length)} {...common} /> : <input type="text" {...common} />}
          </label>
        );
      })}
      {card.assumptions.length > 0 && (
        <div>
          <span className={`${LABEL} flex items-center gap-1.5`}>Assumptions<InfoTip text="Check these before you approve." label="About the assumptions" /></span>
          <ul className="ml-4 list-disc text-body text-text">{card.assumptions.map((a, i) => <li key={i}>{a}</li>)}</ul>
        </div>
      )}
      {card.input && (                          // shown in full: approving it means having seen it
        <div>
          <p className={`${LABEL} flex items-center gap-1.5`}>
            {`Answer from step ${card.step - 1}`}
            <InfoTip label="About this answer" text={`From ${card.inputFrom}, attached in full.`
              + (card.inputCut ? ` Its first ${card.inputCut} characters didn't fit.` : "")} />
          </p>
          <pre className={PRE}>{card.input}</pre>
        </div>
      )}
      {!done && (
        <div>
          <p className={`${LABEL} flex items-center gap-1.5`}>Exact text<InfoTip text={promptLabel(card)} label="About the exact text" /></p>
          <pre className={PRE}>{card.prompt}</pre>
        </div>
      )}
      {card.sent && (
        <div>
          <p className={LABEL}>{done ? "Sent exactly this" : "Typed into the session earlier"}</p>
          <pre className={`${PRE} ${done ? "" : "opacity-70"}`}>{card.sent}</pre>
        </div>
      )}
    </div>
  );
}
