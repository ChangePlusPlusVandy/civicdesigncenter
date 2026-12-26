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

type Box = Pick<DOMRect, "left" | "right" | "top" | "bottom">;
interface Press {
  target: unknown;
  currentTarget: { getBoundingClientRect: () => Box };
  clientX: number;
  clientY: number;
}

// True when a press landed outside the dialog's box, on its backdrop. A press
// on the dialog's own padding also targets the dialog, so the target alone
// can't tell.
function onBackdrop({ target, currentTarget, clientX, clientY }: Press) {
  if (target !== currentTarget) return false;
  const box = currentTarget.getBoundingClientRect();
  return (
    clientX < box.left ||
    clientX > box.right ||
    clientY < box.top ||
    clientY > box.bottom
  );
}

// Tells a click on the backdrop from a drag that only ends there, such as
// selecting a field's text and letting go outside: the browser reports both
// as a click on the dialog. `click` is true when the press began outside too.
export function backdropPress() {
  let began = false;
  return {
    down(press: Press) {
      began = onBackdrop(press);
    },
    click(press: Press): boolean {
      return began && onBackdrop(press);
    },
  };
}
