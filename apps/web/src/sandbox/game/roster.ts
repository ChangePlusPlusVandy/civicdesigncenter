// The teacher's roster changes that need more than a click (REQ-109).

import type { Ack, AdminMessage, RosterEntry } from "@cs/idle";

export type Admin = (message: AdminMessage) => Promise<Ack>;

// Asks the teacher for a new name and sends it. Nothing is sent when they
// cancel, leave it blank or keep the same name. The server checks the name
// as it checks one typed to join.
export async function renamePlayer(
  admin: Admin,
  player: Pick<RosterEntry, "playerId" | "name">,
  ask: (message: string, current: string) => string | null,
): Promise<Ack | null> {
  const name = ask(`New name for ${player.name}`, player.name)?.trim();
  if (!name || name === player.name) return null;
  return admin({ type: "renamePlayer", playerId: player.playerId, name });
}
