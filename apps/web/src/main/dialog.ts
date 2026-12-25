// Callers unmount a Modal instead of closing it, so the browser never gets
// the chance to hand focus back. Do it here: close the dialog and return
// focus to the control that opened it (REQ-106, WCAG 2.4.3).

type Dialog = Pick<HTMLDialogElement, "open" | "showModal" | "close">;
type Focusable = { isConnected: boolean; focus?: () => void };

// Opens `dialog` and returns the undo. `opener` is what had focus before.
export function openDialog(
  dialog: Dialog,
  opener: Focusable | null,
): () => void {
  if (!dialog.open) dialog.showModal();
  return () => {
    if (dialog.open) dialog.close();
    if (opener?.isConnected) opener.focus?.();
  };
}
