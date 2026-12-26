import type { ActionType } from "@cs/shared";
import type { Action, Actor, GameState, Phase, RuleError } from "./types.ts";

type Rule = {
  phases: readonly Phase[];
  // Whether the action may, must or must not happen while the game is paused.
  paused: "never" | "only" | "either";
};

const RUNNING: readonly Phase[] = ["auction", "build", "resolve"];

const player = (...phases: Phase[]) => ({
  player: { phases, paused: "never" } as Rule,
});
const teacher = (phases: readonly Phase[], paused: Rule["paused"]) => ({
  teacher: { phases, paused } as Rule,
});
// Live adjustments work at any point of a running game, paused or not.
const adjust = teacher(RUNNING, "either");

// Who may do what, and when (GAME-RULES §12). This is the engine's view (actor
// kind, phase, paused); the server checks a player's role before the engine.
// Typed over every action type, so adding one without a rule does not compile.
export const RULES: Record<ActionType, Partial<Record<Actor["kind"], Rule>>> = {
  startGame: teacher(["lobby"], "never"),
  advancePhase: teacher(RUNNING, "never"),
  pauseGame: teacher(RUNNING, "never"),
  resumeGame: teacher(RUNNING, "only"),
  endGame: teacher(["lobby", ...RUNNING], "either"),
  giftResource: player(...RUNNING),
  placeBid: player("auction"),
  clearBid: player("auction"),
  setReady: player("auction", "build"),
  placeBuilding: player("build"),
  removeBuilding: { ...player("build"), ...adjust },
  toggleBuilding: { ...player("build"), ...adjust },
  addLot: adjust,
  removeLot: adjust,
  grantBuilding: adjust,
  adjustCity: adjust,
  adjustFeature: adjust,
  reset: adjust,
  showDebrief: teacher(["ended"], "either"),
};

// null when the action is allowed now, otherwise why not. The checks run from
// the most final reason to the least: an ended game rejects everything.
export function authorize(state: GameState, action: Action): RuleError | null {
  if (!Object.hasOwn(RULES, action.type)) {
    return {
      code: "UNKNOWN_ACTION",
      message: `unknown action type "${String(action.type)}"`,
    };
  }
  const rules = RULES[action.type];
  const rule = rules[action.actor.kind];
  // RULE-110: an action whose rule names `ended` (RULE-137) is the one
  // exception.
  const afterEnd = Object.values(rules).some((r) => r.phases.includes("ended"));
  if (state.phase === "ended" && !afterEnd) {
    return { code: "GAME_ENDED", message: "the game has ended" };
  }
  if (!rule) {
    return {
      code: "FORBIDDEN",
      message: `${action.type} is for ${Object.keys(rules).join(" or ")}s`,
    };
  }
  if (state.paused && rule.paused === "never") {
    return { code: "GAME_PAUSED", message: "the game is paused" };
  }
  if (!state.paused && rule.paused === "only") {
    return { code: "NOT_PAUSED", message: "the game is not paused" };
  }
  if (!rule.phases.includes(state.phase)) {
    return {
      code: "WRONG_PHASE",
      message: `${action.type} is not allowed in the ${state.phase} phase`,
    };
  }
  return null;
}
