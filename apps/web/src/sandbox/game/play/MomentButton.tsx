import { MOMENTS, TICK_MS, type Moment } from "@cs/idle";
import { cn } from "@/lib/utils";
import { bundleIcon, bundleName, panel } from "../format";

// A moment showing on the student's map, as a button anyone can reach with a
// keyboard or screen reader. Tapping the cart on the map does the same.
export function MomentButton(props: {
  moment: Moment | null;
  tick: number;
  speed: number;
  onTap: (moment: Moment) => void;
}) {
  const { moment } = props;
  return (
    <>
      {/* Always mounted, so a screen reader hears each new moment once. It
          leaves out the countdown, which would repeat it every second. */}
      <p role="status" className="sr-only">
        {moment
          ? `${MOMENTS[moment.kind].text} ${MOMENTS[moment.kind].action} for ${rewardText(moment)}.`
          : ""}
      </p>
      {moment ? <MomentCard {...props} moment={moment} /> : null}
    </>
  );
}

function rewardText(moment: Moment): string {
  return Object.entries(MOMENTS[moment.kind].reward)
    .map(([key, amount]) => `+${amount} ${bundleName(key).toLowerCase()}`)
    .join(", ");
}

function MomentCard({
  moment,
  tick,
  speed,
  onTap,
}: {
  moment: Moment;
  tick: number;
  speed: number;
  onTap: (moment: Moment) => void;
}) {
  const def = MOMENTS[moment.kind];
  const seconds = Math.max(
    Math.ceil(((moment.lastTick - tick + 1) * TICK_MS) / speed / 1000),
    0,
  );
  return (
    <div
      className={cn(
        panel,
        "pointer-events-auto flex max-w-sm items-center gap-3 px-3 py-2",
      )}
    >
      <span aria-hidden="true" className="text-2xl">
        {def.icon}
      </span>
      <p className="text-sm">
        {def.text}
        <span className="block text-xs text-muted-foreground">
          About {seconds} s left. Not needed, just a bonus.
        </span>
      </p>
      <button
        type="button"
        onClick={() => onTap(moment)}
        className="ml-auto shrink-0 rounded-lg bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {def.action}{" "}
        <span aria-hidden="true">
          {Object.keys(def.reward).map(bundleIcon).join("")}
        </span>
        <span className="sr-only">: {rewardText(moment)}</span>
      </button>
    </div>
  );
}
