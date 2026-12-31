import { create } from "zustand";

export interface ConfirmRequest {
  title: string;
  body: string;
  /** Shown as it is written, under the body (commands). */
  code?: string;
  /** The button that goes ahead. */
  confirm: string;
  /** Going ahead stops or removes something: the button says so in red. */
  danger?: boolean;
  /** A third choice, on the left ("Don't Save"). */
  other?: string;
}

export type Choice = "confirm" | "other" | "cancel";

interface ConfirmStore {
  request: (ConfirmRequest & { answer(choice: Choice): void }) | null;
}

/** The question shown in the window's confirmation dialog, if one is. */
export const useConfirm = create<ConfirmStore>()(() => ({ request: null }));

/** Shows the confirmation dialog; resolves with the choice made. A newer question cancels the older one. */
export function askToChoose(request: ConfirmRequest): Promise<Choice> {
  useConfirm.getState().request?.answer("cancel");
  return new Promise((resolve) => {
    useConfirm.setState({
      request: {
        ...request,
        answer: (choice) => {
          useConfirm.setState({ request: null });
          resolve(choice);
        },
      },
    });
  });
}

/** Shows a confirmation dialog; resolves true when the user goes ahead. */
export const askToConfirm = async (request: ConfirmRequest): Promise<boolean> => (await askToChoose(request)) === "confirm";
