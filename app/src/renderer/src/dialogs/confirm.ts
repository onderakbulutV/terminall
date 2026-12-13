import { create } from "zustand";

export interface ConfirmRequest {
  title: string;
  body: string;
  /** The button that goes ahead. */
  confirm: string;
  /** Going ahead stops or removes something: the button says so in red. */
  danger?: boolean;
}

interface ConfirmStore {
  request: (ConfirmRequest & { answer(yes: boolean): void }) | null;
}

/** The question shown in the window's confirmation dialog, if one is. */
export const useConfirm = create<ConfirmStore>()(() => ({ request: null }));

/** Shows a confirmation dialog; resolves true when the user goes ahead. A newer question answers the older "no". */
export function askToConfirm(request: ConfirmRequest): Promise<boolean> {
  useConfirm.getState().request?.answer(false);
  return new Promise((resolve) => {
    useConfirm.setState({
      request: {
        ...request,
        answer: (yes) => {
          useConfirm.setState({ request: null });
          resolve(yes);
        },
      },
    });
  });
}
