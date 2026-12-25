import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { createGame, project, reduce, type Projection } from "@cs/idle";
import { MeetingModal, SeasonReportModal } from "./CityPanels";

// The root Vitest config has no "@" alias.
vi.mock("@/lib/utils", () => import("../../../lib/utils"));
vi.mock(
  "@/components/ui/button",
  () => import("../../../components/ui/button"),
);

// A game in a Town Meeting, then after it closes, as the green city sees it.
function views(): { meeting: Projection; after: Projection } {
  let state = createGame(2);
  const step = (intent: Parameters<typeof reduce>[2]) => {
    const result = reduce(state, { kind: "teacher" }, intent);
    if (!result.ok) throw new Error(result.error.message);
    state = result.state;
  };
  const see = () =>
    project(
      state,
      { kind: "player", cityId: "green", playerId: "p1", name: "Ana" },
      1,
      [],
    );
  step({ type: "start" });
  step({ type: "startMeeting", payload: { policyIds: ["park-fund"] } });
  const meeting = see();
  step({ type: "closeMeeting" });
  return { meeting, after: see() };
}

const run = async () => true;

describe("play modals", () => {
  it("announce themselves as modal dialogs with a name", () => {
    const { meeting, after } = views();
    const city = meeting.myCity;
    const report = after.myCity?.lastReport;
    if (!city || !report) throw new Error("no city");
    for (const html of [
      renderToStaticMarkup(
        <MeetingModal game={meeting} city={city} run={run} />,
      ),
      renderToStaticMarkup(
        <SeasonReportModal
          report={report}
          game={after}
          run={run}
          onClose={() => {}}
        />,
      ),
    ]) {
      expect(html).toMatch(/role="dialog"/);
      expect(html).toMatch(/aria-modal="true"/);
      expect(html).toMatch(/aria-labelledby="(meeting|report)-title"/);
    }
  });
});
