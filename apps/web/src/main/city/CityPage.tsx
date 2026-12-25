import { useMemo, useState } from "react";
import { Link, Navigate, useParams } from "react-router-dom";
import type { TeamProjection } from "@cs/engine";
import { normalizeRoomCode } from "@cs/shared";
import { Button } from "@/components/ui/button";
import { clearSeat, loadSeat, type Seat } from "../session";
import { FullMessage, Notices } from "../ui";
import { useNotices } from "../useNotices";
import { useRoom } from "../useRoom";
import { CityScreen } from "./CityScreen";
import { TradeScreen } from "./TradeScreen";

// The city view (REQ-003), or only its trading (REQ-004).
export function CityPage({ tradeOnly = false }: { tradeOnly?: boolean }) {
  const params = useParams();
  const code = normalizeRoomCode(params.code) ?? "";
  return <SeatGate key={code} {...{ code, tradeOnly }} />;
}

type View = { tradeOnly: boolean };

function SeatGate({ code, tradeOnly }: View & { code: string }) {
  const [seat] = useState(() => loadSeat(code));
  return seat ? (
    <ConnectedCity {...{ seat, tradeOnly }} />
  ) : (
    <Navigate to={`/join?code=${code}`} replace />
  );
}

function ConnectedCity({ seat, tradeOnly }: View & { seat: Seat }) {
  const auth = useMemo(() => ({ token: seat.token }), [seat.token]);
  const { live, connected, error, send } = useRoom<TeamProjection>(auth);
  const { notices, notify, dismiss, act } = useNotices(send);

  if (error === "UNAUTHORIZED" || error === "REPLACED") {
    return (
      <FullMessage
        title={
          error === "REPLACED"
            ? "You're not connected here anymore"
            : "Please join again"
        }
      >
        <p>
          {error === "REPLACED"
            ? "You may have joined on another device, or your teacher reset your spot. "
            : null}
          To come back, use your name, {seat.username}, and your PIN. If the PIN
          doesn&apos;t work, ask your teacher.
        </p>
        <Button asChild size="lg" className="mt-5">
          {/* The old seat no longer works, so Join must not offer it. */}
          <Link
            to={`/join?code=${seat.roomCode}`}
            state={{ username: seat.username }}
            onClick={() => clearSeat(seat.roomCode)}
          >
            Join again
          </Link>
        </Button>
      </FullMessage>
    );
  }
  if (!live) {
    return (
      <FullMessage title="Opening your city…">
        <p role="status">
          {error ? "We can't reach the game yet. Trying again." : null}
        </p>
      </FullMessage>
    );
  }
  if (!live.state.city) {
    return (
      <FullMessage title={`You're in, ${seat.username}!`}>
        <p>Your teacher will put you in a city soon. Stay on this page.</p>
        <p className="mt-3">
          Your PIN is{" "}
          <strong className="text-foreground tabular-nums">{seat.pin}</strong>.
          You need it to come back on another device.
        </p>
        {connected ? null : <p role="status">You&apos;re offline right now.</p>}
      </FullMessage>
    );
  }
  const Screen = tradeOnly ? TradeScreen : CityScreen;
  return (
    <>
      {/* A teacher can move the player to another city mid-game: start
          the screen afresh, so no tile, tab or form of the old city stays. */}
      <Screen
        key={live.state.cityId}
        {...{ live, seat, connected, act, notify }}
      />
      <Notices notices={notices} onDismiss={dismiss} />
    </>
  );
}
