// What a client may ask the server to do. The server validates an intent with
// ActionIntentSchema, adds who sent it and when, and hands it to the engine.

import { z } from "zod";
import { IdSchema as Id } from "./scenario.ts";

// Players

export const GiftResourceIntent = z.strictObject({
  type: z.literal("giftResource"),
  payload: z.strictObject({
    to: Id,
    resource: Id,
    amount: z.int().positive(),
  }),
});

// `amount` 0 passes the schema so the engine rejects and logs it (RULE-051).
export const PlaceBidIntent = z.strictObject({
  type: z.literal("placeBid"),
  payload: z.strictObject({ lot: Id, amount: z.int().min(0) }),
});

export const ClearBidIntent = z.strictObject({
  type: z.literal("clearBid"),
  payload: z.strictObject({ lot: Id }),
});

export const SetReadyIntent = z.strictObject({
  type: z.literal("setReady"),
  payload: z.strictObject({ ready: z.boolean() }),
});

const Cell = z.strictObject({ x: z.int().min(0), y: z.int().min(0) });

export const PlaceBuildingIntent = z.strictObject({
  type: z.literal("placeBuilding"),
  payload: z.strictObject({ building: Id, cell: Cell }),
});

// Players and the teacher: a player for their own city, the teacher for any.

export const RemoveBuildingIntent = z.strictObject({
  type: z.literal("removeBuilding"),
  payload: z.strictObject({ building: Id }),
});

export const ToggleBuildingIntent = z.strictObject({
  type: z.literal("toggleBuilding"),
  payload: z.strictObject({ building: Id }),
});

// Teacher: live adjustments (RULE-130 – RULE-136), LC2's admin panel.

export const AddLotIntent = z.strictObject({
  type: z.literal("addLot"),
  // Whatever is left out is drawn at random.
  payload: z.strictObject({
    buildingType: Id.optional(),
    resource: Id.optional(),
  }),
});

export const RemoveLotIntent = z.strictObject({
  type: z.literal("removeLot"),
  payload: z.strictObject({ lot: Id }),
});

export const GrantBuildingIntent = z.strictObject({
  type: z.literal("grantBuilding"),
  // Without a cell the building goes to the city's storage.
  payload: z.strictObject({
    city: Id,
    buildingType: Id,
    cell: Cell.optional(),
  }),
});

export const AdjustCityIntent = z.strictObject({
  type: z.literal("adjustCity"),
  // `key` is a city resource or a stat; `value` replaces it.
  payload: z.strictObject({
    city: Id,
    key: Id,
    value: z.int().min(0).max(9999),
  }),
});

export const AdjustFeatureIntent = z.strictObject({
  type: z.literal("adjustFeature"),
  payload: z.strictObject({
    feature: Id,
    stock: Id,
    value: z.int().min(0).max(9999),
  }),
});

// Puts cities, features or buildings back to how the scenario starts them.
export const ResetIntent = z.strictObject({
  type: z.literal("reset"),
  payload: z.strictObject({
    what: z.enum(["cities", "features", "buildings"]),
  }),
});

// Shows the class debrief on the projector, or the closing card again
// (RULE-137). The only action an ended game accepts.
export const ShowDebriefIntent = z.strictObject({
  type: z.literal("showDebrief"),
  payload: z.strictObject({ shown: z.boolean() }),
});

// Teacher: moderation (ARCH-043). These change server rows, not engine
// state, so the pipeline handles them and the engine never sees them.

const Participant = z.uuid();

export const PlayerNameSchema = z.string().trim().min(2).max(24); // REQ-011

export const ModerationIntentSchema = z.discriminatedUnion("type", [
  z.strictObject({
    type: z.literal("assignTeam"),
    // null takes the player off their team.
    payload: z.strictObject({ participant: Participant, city: Id.nullable() }),
  }),
  z.strictObject({
    type: z.literal("renamePlayer"),
    payload: z.strictObject({
      participant: Participant,
      name: PlayerNameSchema,
    }),
  }),
  z.strictObject({
    type: z.literal("kickPlayer"),
    payload: z.strictObject({ participant: Participant }),
  }),
  z.strictObject({
    type: z.literal("resetSeat"),
    payload: z.strictObject({ participant: Participant }),
  }),
  z.strictObject({
    type: z.literal("lockRoom"),
    payload: z.strictObject({ locked: z.boolean() }),
  }),
]);
export type ModerationIntent = z.infer<typeof ModerationIntentSchema>;

// Teacher: lifecycle. None of these carry data; who may send them, and in
// which phase, is decided by the engine.

const NoPayload = z.strictObject({});

export const StartGameIntent = z.strictObject({
  type: z.literal("startGame"),
  payload: NoPayload,
});

export const AdvancePhaseIntent = z.strictObject({
  type: z.literal("advancePhase"),
  // The phase the teacher is looking at. When it no longer matches, a second
  // tab or a double click has already advanced, and the engine refuses
  // (RULE-013).
  payload: z.strictObject({
    from: z.enum(["auction", "build", "resolve"]).optional(),
  }),
});

export const PauseGameIntent = z.strictObject({
  type: z.literal("pauseGame"),
  payload: NoPayload,
});

export const ResumeGameIntent = z.strictObject({
  type: z.literal("resumeGame"),
  payload: NoPayload,
});

export const EndGameIntent = z.strictObject({
  type: z.literal("endGame"),
  payload: NoPayload,
});

export const ActionIntentSchema = z.discriminatedUnion("type", [
  GiftResourceIntent,
  StartGameIntent,
  AdvancePhaseIntent,
  PauseGameIntent,
  ResumeGameIntent,
  EndGameIntent,
  PlaceBidIntent,
  ClearBidIntent,
  SetReadyIntent,
  PlaceBuildingIntent,
  RemoveBuildingIntent,
  ToggleBuildingIntent,
  AddLotIntent,
  RemoveLotIntent,
  GrantBuildingIntent,
  AdjustCityIntent,
  AdjustFeatureIntent,
  ResetIntent,
  ShowDebriefIntent,
]);
export type ActionIntent = z.infer<typeof ActionIntentSchema>;
export type ActionType = ActionIntent["type"];

// Everything a client may send: engine actions and moderation.
export const ClientIntentSchema = z.union([
  ActionIntentSchema,
  ModerationIntentSchema,
]);
export type ClientIntent = z.infer<typeof ClientIntentSchema>;

// Identifies one client action so a retry can be recognized (ARCH-012).
export const ClientActionIdSchema = z.string().min(1).max(64);

// What the client emits as `action` (ARCHITECTURE §4): an intent and its
// `clientActionId` side by side.
export type ActionMessage = ClientIntent & { clientActionId: string };

// Splits and validates an `action` message (ARCH-081). Returns null when
// either part is invalid; the server then acks `INVALID`.
export function parseActionMessage(
  raw: unknown,
): { clientActionId: string; intent: ClientIntent } | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return null;
  }
  const { clientActionId, ...rest } = raw as Record<string, unknown>;
  const id = ClientActionIdSchema.safeParse(clientActionId);
  const intent = ClientIntentSchema.safeParse(rest);
  return id.success && intent.success
    ? { clientActionId: id.data, intent: intent.data }
    : null;
}
