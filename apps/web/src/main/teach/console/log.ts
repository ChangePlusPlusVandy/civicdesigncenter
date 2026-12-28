// The event log as sentences (docs/agents/EVENTS.md §5). The log holds no names; the
// caller joins participant ids with the players in the room for the teacher's
// own view (EVT-008).

import type { GameEventRow, Scenario } from "@cs/shared";
import type { Phase, SkipReason } from "@cs/engine";
import {
  buildingName,
  cityName,
  featureName,
  PHASES,
  resourceName,
  signed,
  SKIP_REASONS,
} from "../../look";

export type LogContext = {
  scenario: Scenario;
  // The player's name, or null once they are gone.
  playerName: (participant: string) => string | null;
  // A building's or lot's type by its id.
  typeOf: (building: string) => string | undefined;
  // Leaves amounts out of bids, for a mirrored screen.
  hideBids: boolean;
};

const REASONS: Record<string, string> = {
  WRONG_PHASE: "not possible in this phase",
  GAME_PAUSED: "the game was paused",
  NOT_PAUSED: "the game wasn't paused",
  GAME_ENDED: "the game was over",
  FORBIDDEN: "not allowed",
  INVALID: "not a valid request",
  INVALID_AMOUNT: "the amount wasn't valid",
  INVALID_TARGET: "not a valid city to give to",
  NOT_ENOUGH_RESOURCES: "not enough resources",
  NOT_ENOUGH_WORKERS: "not enough people to work there",
  NOT_YOUR_BUILDING: "it belongs to another city",
  ALREADY_PLACED: "it was already on the map",
  NOT_PLACED: "it was still in storage",
  INVALID_CELL: "not on the city's land",
  CELL_OCCUPIED: "the tile was taken",
  NEEDS_FEATURE: "not next to the right nature",
  UNKNOWN_LOT: "no longer in the auction",
  UNKNOWN_BUILDING: "the building was gone",
  NAME_TAKEN: "someone already had that name",
  INVALID_NAME: "the name isn't allowed",
  UNKNOWN_PLAYER: "the player had left",
};

export const reasonOf = (code: string | null): string =>
  (code && REASONS[code]) || code || "unknown reason";

const ATTEMPTS: Record<string, string> = {
  "game.started": "start the game",
  "game.paused": "pause",
  "game.resumed": "resume",
  "game.ended": "end the game",
  "phase.advanced": "move to the next phase",
  "auction.lot_added": "add a building to the auction",
  "auction.bid_changed": "bid",
  "auction.ready_set": "change ready",
  "building.placed": "place a building",
  "building.removed": "remove a building",
  "building.toggled": "switch a building",
  "trade.gift_sent": "send a gift",
  "teacher.team_assigned": "move a player",
  "teacher.player_kicked": "remove a player",
  "teacher.player_renamed": "rename a player",
  "teacher.seat_reset": "reset a PIN",
  "teacher.room_locked": "lock or unlock the room",
  "teacher.lot_removed": "take a building out of the auction",
  "teacher.building_granted": "add a building",
  "teacher.city_adjusted": "change a city's numbers",
  "teacher.feature_adjusted": "change nature",
  "teacher.cities_reset": "reset the cities",
  "teacher.features_reset": "reset nature",
  "teacher.buildings_cleared": "remove all buildings",
};

export function describeEvent(row: GameEventRow, ctx: LogContext): string {
  if (row.outcome === "rejected") {
    return `${actor(row, ctx)} tried to ${ATTEMPTS[row.type] ?? "do something"}`;
  }
  // The payload is trusted to match the catalog, but an old or new type must
  // not take the whole log down.
  try {
    return sentence(row, ctx) ?? fallback(row.type);
  } catch {
    return fallback(row.type);
  }
}

const fallback = (type: string) => type.replace(/[._]/g, " ");

function actor(row: GameEventRow, ctx: LogContext): string {
  if (row.actorType === "teacher") return "Teacher";
  if (row.actorType === "system") return "The game";
  const name = row.participant && ctx.playerName(row.participant);
  const city = row.city ? cityName(ctx.scenario, row.city) : null;
  if (name) return city ? `${name} (${city})` : name;
  return city ? `A student in ${city}` : "A student";
}

type City = Record<"population" | "happiness" | "pollution", number>;

function sentence(row: GameEventRow, ctx: LogContext): string | null {
  const { scenario } = ctx;
  // Checked per type by the catalog on the server before it was written.
  // oxlint-disable-next-line typescript/no-explicit-any
  const p = row.payload as any;
  const who = actor(row, ctx);
  const city = (id: string) => cityName(scenario, id);
  const res = (id: string) => resourceName(scenario, id).toLowerCase();
  const building = (id: string, type?: string) => {
    const known = type ?? ctx.typeOf(id);
    return known ? buildingName(scenario, known) : "a building";
  };
  const amounts = (a: Record<string, number>) =>
    Object.entries(a)
      .filter(([, n]) => n !== 0)
      .map(([id, n]) => `${n} ${res(id)}`)
      .join(", ") || "nothing";
  const student = (id: string) => ctx.playerName(id) ?? "a student";

  switch (row.type) {
    case "game.started":
      return "Teacher started the game";
    case "game.paused":
      return "Teacher paused the game";
    case "game.resumed":
      return "Teacher resumed the game";
    case "game.ended":
      return p.reason === "teacher"
        ? "Teacher ended the game"
        : "The game ended: nature has nothing left to harvest";
    case "phase.advanced":
      return `Round ${p.round}: ${PHASES[p.to as Phase].name} began`;
    case "round.ended":
      return `Round ${p.round} ended`;
    case "auction.lot_added":
      return `${building(p.lot, p.buildingType)} went up for auction, paid in ${res(p.resource)}`;
    case "auction.bid_changed":
      if (ctx.hideBids) return `${who} changed a bid`;
      return p.after === 0
        ? `${who} took back a bid on ${building(p.lot)}`
        : `${who} bid ${p.after} ${res(p.resource)} on ${building(p.lot)}`;
    case "auction.ready_set":
      return `${who} ${p.ready ? "is ready" : "is not ready anymore"}`;
    case "auction.lot_won":
      return `${city(p.team)} won ${building(p.lot, p.buildingType)} for ${p.amount} ${res(p.resource)}`;
    case "auction.lot_unsold":
      return p.reason === "tie"
        ? `${building(p.lot, p.buildingType)} stayed unsold: ${p.tiedTeams.map(city).join(" and ")} tied and paid ${p.cost} ${res(p.resource)} each`
        : `${building(p.lot, p.buildingType)} got no bids`;
    case "building.placed":
      return `${who} placed ${building(p.building)}`;
    case "building.removed":
      return `${who} removed ${building(p.building)} from ${city(p.team)}`;
    case "building.toggled":
      return `${who} switched ${building(p.building)} ${p.after ? "on" : "off"}`;
    case "production.building_ran":
      return p.skipReason
        ? `${building(p.building, p.buildingType)} in ${city(p.team)} didn't run: ${SKIP_REASONS[p.skipReason as SkipReason]}`
        : `${building(p.building, p.buildingType)} in ${city(p.team)} used ${amounts(p.inputs)} and made ${amounts(p.outputs)}`;
    case "round.city_stats": {
      const { before, after } = p as { before: City; after: City };
      return `${city(p.team)}: ${after.population} people (${signed(after.population - before.population)}), happiness ${after.happiness} (${signed(after.happiness - before.happiness)}), pollution ${after.pollution} (${signed(after.pollution - before.pollution)})`;
    }
    case "round.feature_regrown":
      return `${featureName(scenario, p.feature)} now holds ${amounts(p.after)}`;
    case "trade.gift_sent":
      return `${who} gave ${p.amount} ${res(p.resource)} to ${city(p.toTeam)}`;
    case "teacher.team_assigned":
      return p.after
        ? `Teacher moved ${student(p.participant)} to ${city(p.after)}`
        : `Teacher took ${student(p.participant)} off ${city(p.before)}`;
    case "teacher.player_kicked":
      return "Teacher removed a player";
    case "teacher.player_renamed":
      return `Teacher renamed ${student(p.participant)}`;
    case "teacher.seat_reset":
      return `Teacher reset the PIN of ${student(p.participant)}`;
    case "teacher.room_locked":
      return `Teacher ${p.after ? "locked" : "unlocked"} the room`;
    case "teacher.lot_removed":
      return `Teacher took ${building(p.lot)} out of the auction`;
    case "teacher.building_granted":
      return `Teacher gave ${city(p.team)} ${building(p.building, p.buildingType)}${p.cell ? "" : " (to storage)"}`;
    case "teacher.city_adjusted":
      return `Teacher changed ${res(p.key)} in ${city(p.team)} from ${p.before} to ${p.after}`;
    case "teacher.feature_adjusted":
      return `Teacher changed ${res(p.stock)} in ${featureName(scenario, p.feature)} from ${p.before} to ${p.after}`;
    case "teacher.cities_reset":
      return "Teacher reset every city's numbers";
    case "teacher.features_reset":
      return "Teacher reset nature";
    case "teacher.buildings_cleared":
      return `Teacher removed all buildings (${p.count})`;
    default:
      return null;
  }
}

// --- Paging. The server returns events after a sequence number, oldest first
// and at most 200, so an older page is asked for by counting back.

export const PAGE = 200;

export const olderThan = (first: number) => Math.max(0, first - 1 - PAGE);

export function mergeEvents(
  a: GameEventRow[],
  b: GameEventRow[],
): GameEventRow[] {
  return [...new Map([...a, ...b].map((e) => [e.seq, e])).values()].sort(
    (x, y) => x.seq - y.seq,
  );
}
