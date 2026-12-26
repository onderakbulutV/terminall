import { useDashboard } from "../store/dashboard";
import { insertOffered } from "./deliver";
import { useVoice } from "./store";
import { offerView, stillListed } from "./wording";

const BUTTON = "cursor-pointer rounded-md border px-2.5 py-1 text-body";

/** Dictated words whose field is gone (or now writes to another session): shown to copy, or to put back in their
 *  own field. They never go anywhere else. */
export function VoiceOffer() {
  const offer = useVoice((s) => s.offer);
  const rows = useDashboard((s) => s.state?.sessions);
  if (!offer) return null;
  const view = offerView(offer.target, stillListed(offer.target, rows ?? []));
  const close = () => useVoice.setState({ offer: null });
  return (
    <section aria-label="Dictated text"
      className="fixed top-[46px] right-3 z-40 w-[min(420px,calc(100vw-24px))] rounded-md border border-l-[3px] border-border border-l-accent bg-bar px-3 py-2.5 text-body shadow-lg">
      <div className="mb-1 font-semibold text-bright">{view.title}</div>
      <p className="mb-2 leading-relaxed [overflow-wrap:anywhere] text-text">{view.about}</p>
      <blockquote className="mb-2.5 max-h-40 overflow-auto border-l-2 border-border-focus px-2.5 py-1.5 whitespace-pre-wrap [overflow-wrap:anywhere] text-bright select-text">
        {offer.text}
      </blockquote>
      <div className="flex flex-wrap justify-end gap-1.5">
        {view.insert && (
          <button type="button" onClick={() => insertOffered(offer.text, offer.target)}
            className={`${BUTTON} border-accent/50 bg-accent/15 text-bright hover:border-accent`}>{view.insert}</button>
        )}
        <button type="button" onClick={close}
          className={`${BUTTON} border-border text-text hover:border-border-focus hover:text-bright`}>Discard</button>
      </div>
    </section>
  );
}
