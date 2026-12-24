import { useRef, useState } from "react";
import type { Phase, TeamProjection } from "@cs/engine";
import { PHASES } from "../look";
import type { Seat } from "../session";
import type { Act } from "../useNotices";
import type { Live } from "../useRoom";
import { AuctionPanel } from "./AuctionPanel";
import { BuildPanel } from "./BuildPanel";
import { CityMap } from "./CityMap";
import { Tabs, Warning } from "./controls";
import { GiftNotice, GiftPanel } from "./GiftPanel";
import { LotResults } from "./LotResults";
import { PhaseBar } from "./PhaseBar";
import { FinalSummary, RoundReport } from "./RoundReport";
import { blocked, type Situation } from "./rules";
import { StatusStrip } from "./StatusStrip";
import { useBids } from "./useBids";

type Tab = "auction" | "build" | "report" | "gifts";

// The part that leads in each phase.
const LEADS: Record<Phase, Tab> = {
  lobby: "auction",
  auction: "auction",
  build: "build",
  resolve: "report",
  ended: "report",
};

// The team's view of the game (REQ-003). Takes everything as props; CityPage
// owns the connection.
export function CityScreen({
  live,
  seat,
  connected,
  act,
  notify,
}: {
  live: Live<TeamProjection>;
  seat: Seat;
  connected: boolean;
  act: Act;
  notify: (text: string, tone: "good") => void;
}) {
  const { scenario, state } = live;
  const now: Situation = {
    phase: state.phase,
    paused: state.paused,
    connected,
  };
  const bids = useBids(live, act);
  const map = useRef<HTMLElement>(null);

  // A picked tab lasts until the phase changes; then the new phase leads.
  const moment = `${state.round}-${state.phase}`;
  const [picked, setPicked] = useState<{ moment: string; tab: Tab } | null>(
    null,
  );
  const tab = picked?.moment === moment ? picked.tab : LEADS[state.phase];

  const [placingId, setPlacingId] = useState<string | null>(null);
  const placing =
    blocked("placeBuilding", now) === null
      ? state.buildings.find((b) => b.id === placingId && !b.cell)
      : undefined;

  if (!state.city || !state.cityId) return null;
  const stored = state.buildings.filter(
    (b) => b.city === state.cityId && !b.cell,
  ).length;

  // On narrow screens the map leads only while building.
  const mapFirst = state.phase === "build" || state.phase === "lobby";
  const mapColumn = (
    <CityMap
      key="map"
      className="lg:col-start-1 lg:row-start-1"
      ref={map}
      placing={placing}
      onPlaced={() => setPlacingId(null)}
      {...{ live, now, act }}
    />
  );
  const panelColumn =
    state.phase === "lobby" ? (
      <section
        key="panel"
        className="self-start rounded-2xl border bg-card p-5 lg:col-start-2 lg:row-start-1"
      >
        <h2 className="text-lg font-semibold tracking-tight">
          {PHASES.lobby.student}
        </h2>
        <p className="mt-3 text-sm text-muted-foreground">
          Each round has three parts:
        </p>
        <ol className="mt-1 list-decimal space-y-1 pl-5 text-sm leading-6">
          {(["auction", "build", "resolve"] as const).map((p) => (
            <li key={p}>
              <strong>{PHASES[p].name}.</strong> {PHASES[p].student}
            </li>
          ))}
        </ol>
      </section>
    ) : (
      <Tabs<Tab>
        key="panel"
        top={
          <GiftNotice
            key={state.cityId}
            scenario={scenario}
            gifts={state.gifts}
            city={state.cityId}
          />
        }
        className="lg:col-start-2 lg:row-start-1"
        current={tab}
        onSelect={(id) => setPicked({ moment, tab: id })}
        items={[
          { id: "auction", label: "Auction" },
          {
            id: "build",
            label: "Buildings",
            badge:
              stored > 0
                ? { text: String(stored), label: `${stored} in storage` }
                : undefined,
          },
          { id: "report", label: "Report" },
          { id: "gifts", label: "Gifts" },
        ]}
      >
        {tab === "auction" ? <AuctionPanel {...{ live, now, bids }} /> : null}
        {tab === "build" ? (
          <div className="flex flex-col gap-3">
            <BuildPanel
              {...{ live, now, act }}
              placing={placing?.id ?? null}
              onPlace={(id) => {
                setPlacingId(id);
                if (id) map.current?.scrollIntoView({ block: "nearest" });
              }}
            />
            {state.phase === "build" ? <LotResults live={live} /> : null}
          </div>
        ) : null}
        {tab === "report" ? (
          <div className="flex flex-col gap-3">
            {state.phase === "ended" ? <FinalSummary live={live} /> : null}
            {state.phase !== "ended" || state.change ? (
              <RoundReport live={live} />
            ) : null}
          </div>
        ) : null}
        {tab === "gifts" ? <GiftPanel {...{ live, now, act, notify }} /> : null}
      </Tabs>
    );

  return (
    <main className="flex min-h-dvh flex-col gap-3 bg-background p-3 lg:h-dvh lg:min-h-[36rem]">
      <PhaseBar {...{ live, seat, now, act }} />
      {connected ? null : (
        <div role="status">
          <Warning>
            You&apos;re offline. You can look around, but nothing you do counts
            until you&apos;re connected again.
          </Warning>
        </div>
      )}
      <StatusStrip live={live} city={state.city} />
      <div className="flex flex-1 flex-col gap-3 lg:grid lg:min-h-0 lg:grid-cols-[2fr_3fr] lg:grid-rows-1">
        {mapFirst ? [mapColumn, panelColumn] : [panelColumn, mapColumn]}
      </div>
    </main>
  );
}
