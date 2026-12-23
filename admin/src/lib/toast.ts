export interface ToastMessage {
  text: string;
  isError: boolean;
}

export const TOAST_EVENT = "standup:toast";

/** Короткое сообщение внизу экрана. Показывает его `Toaster` из общего макета. */
export function showToast(text: string, isError = false): void {
  window.dispatchEvent(new CustomEvent<ToastMessage>(TOAST_EVENT, { detail: { text, isError } }));
}
