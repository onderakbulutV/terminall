import { useEffect, type RefObject } from "react";
import { useComposer } from "../store/composer";

let handled = 0;

/** Focuses the field when the message field was asked to take the focus (a mode switch, Library text, "/"),
 *  once per request: coming back to the dashboard later doesn't take the focus again. */
export function useFocusRequest(field: RefObject<HTMLInputElement | null>): void {
  const request = useComposer((s) => s.focusRequest);
  useEffect(() => {
    if (request <= handled || !field.current) return;
    handled = request;
    field.current.focus();
  }, [request, field]);
}
