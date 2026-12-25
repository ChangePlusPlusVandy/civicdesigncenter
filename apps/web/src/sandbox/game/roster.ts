// The teacher's roster changes that need more than a click (REQ-109).

import type { Ack, AdminMessage, RosterEntry } from "@cs/idle";

export type Admin = (message: AdminMessage) => Promise<Ack>;

// What saving a new name came to: done (sent and accepted, or nothing to
// send), or the server's reason to show beside the field.
export type RenameResult = { done: true } | { done: false; error: string };

// Sends a student's new name, trimmed. Keeping the same name sends nothing.
// The server checks the name as it checks one typed to join, and its
// BAD_NAME or NAME_TAKEN message comes back as the error.
export async function saveName(
  admin: Admin,
  player: Pick<RosterEntry, "playerId" | "name">,
  typed: string,
): Promise<RenameResult> {
  const name = typed.trim();
  if (name === player.name) return { done: true };
  const ack = await admin({
    type: "renamePlayer",
    playerId: player.playerId,
    name,
  });
  return ack.ok ? { done: true } : { done: false, error: ack.message };
}
