import type { ComponentProps } from "react";
import type { CityScreen } from "./CityScreen";
import { Offline } from "./controls";
import { GiftNotice, GiftPanel } from "./GiftPanel";
import { PhaseBar } from "./PhaseBar";
import { StatusStrip } from "./StatusStrip";

// REQ-004: LC2's player screen. Any player can open it on their own device
// and trade for the city; nobody has to approve (RULE-102).
export function TradeScreen({
  live,
  seat,
  connected,
  act,
  notify,
}: ComponentProps<typeof CityScreen>) {
  const { scenario, state } = live;
  if (!state.city || !state.cityId) return null;
  const now = { phase: state.phase, paused: state.paused, connected };
  return (
    <main className="mx-auto flex min-h-dvh max-w-4xl flex-col gap-3 bg-background p-3">
      <PhaseBar {...{ live, seat, now, act }} tradeOnly />
      {connected ? null : <Offline />}
      <StatusStrip live={live} city={state.city} />
      <GiftNotice
        key={state.cityId}
        scenario={scenario}
        gifts={state.gifts}
        city={state.cityId}
      />
      <GiftPanel {...{ live, now, act, notify }} />
    </main>
  );
}
