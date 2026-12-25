import { useMemo, useState, type ReactNode } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import { normalizeRoomCode } from "@cs/shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { joinGame, RequestError } from "./api";
import { loadSeat, saveSeat, type Seat } from "./session";

// REQ-002, REQ-010 – REQ-013.
export function JoinPage() {
  const [search] = useSearchParams();
  // Set when CityPage sends a player back to join again.
  const from = useLocation().state as { username?: string } | null;
  const [code, setCode] = useState((search.get("code") ?? "").toUpperCase());
  const [name, setName] = useState(from?.username ?? "");
  const [pin, setPin] = useState("");
  // The name the server said is taken; the PIN field is for that name only.
  const [takenName, setTakenName] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);
  const [joined, setJoined] = useState<Seat | null>(null);

  const roomCode = normalizeRoomCode(code);
  const stored = useMemo(
    () => (roomCode ? loadSeat(roomCode) : null),
    [roomCode],
  );
  const username = name.trim();
  const askPin = takenName !== null && takenName === username;

  if (joined) return <PinScreen seat={joined} />;

  const submit = async () => {
    setError(null);
    if (!roomCode) {
      setError("A game code has 4 to 8 letters and numbers.");
      return;
    }
    if (username.length < 2) {
      setError("Your name needs at least 2 letters.");
      return;
    }
    if (askPin && !/^\d{4}$/.test(pin)) {
      setError("Your PIN has 4 numbers.");
      return;
    }
    setJoining(true);
    try {
      const seat = await joinGame(
        roomCode,
        askPin ? { username, pin } : { username },
      );
      saveSeat(seat);
      setJoined(seat);
    } catch (e) {
      if (e instanceof RequestError && e.code === "NAME_TAKEN" && !askPin) {
        setTakenName(username);
        setPin("");
      } else {
        setError(
          e instanceof RequestError
            ? e.message
            : "Something went wrong. Try again.",
        );
      }
    } finally {
      setJoining(false);
    }
  };

  return (
    <div className="mx-auto grid w-full max-w-6xl content-start gap-x-16 gap-y-10 px-5 py-10 sm:px-8 sm:py-14 lg:grid-cols-[1fr_26rem] lg:py-20">
      <div className="lg:col-start-1 lg:row-start-1">
        <h1 className="text-4xl font-semibold tracking-[-0.035em] sm:text-5xl">
          Join your game
        </h1>
        <p className="mt-4 max-w-[40ch] text-lg leading-7">
          Type the code from the big screen and the name your class knows you
          by. No account, no email.
        </p>
      </div>
      <div className="rounded-2xl border bg-card p-5 sm:p-6 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:self-start">
        {stored ? (
          <div className="border-b pb-6">
            <p className="text-muted-foreground">
              You already joined this game on this device.
            </p>
            <Button asChild size="lg" className="mt-3 w-full">
              <Link to={`/city/${stored.roomCode}`}>
                Continue as {stored.username}
              </Link>
            </Button>
            <p className="mt-6 text-sm text-muted-foreground">
              Not {stored.username}? Join with your own name.
            </p>
          </div>
        ) : null}
        <form
          noValidate
          className={cn("flex flex-col gap-5", stored && "mt-6")}
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <Field
            label="Game code"
            hint="Your teacher shows it on the big screen."
          >
            <Input
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              maxLength={8}
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              className="h-14 text-2xl font-semibold tracking-[0.2em]"
            />
          </Field>
          <Field label="Your name" hint="Your class will see it.">
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={24}
              autoComplete="off"
              spellCheck={false}
            />
          </Field>
          <div aria-live="polite" className="empty:sr-only">
            {askPin ? (
              <Field
                label="PIN"
                hint={`Someone called ${username} is already in this game. Is this you? Enter your PIN. If not, choose another name.`}
              >
                <Input
                  autoFocus
                  value={pin}
                  onChange={(e) =>
                    setPin(e.target.value.replace(/\D/g, "").slice(0, 4))
                  }
                  inputMode="numeric"
                  autoComplete="off"
                  className="w-32 text-lg font-semibold tracking-widest tabular-nums"
                />
              </Field>
            ) : null}
          </div>
          {error ? (
            <p role="alert" className="text-sm font-medium text-destructive">
              {error}
            </p>
          ) : null}
          <Button
            type="submit"
            size="lg"
            variant={stored ? "outline" : "default"}
            disabled={joining}
          >
            {joining ? "Joining…" : askPin ? "Come back" : "Join"}
          </Button>
        </form>
      </div>
      <section
        aria-labelledby="after-joining"
        className="lg:col-start-1 lg:row-start-2"
      >
        <h2 id="after-joining" className="text-xl font-semibold">
          After you join
        </h2>
        <ul className="mt-3 max-w-[48ch] space-y-3 text-base leading-7">
          <li>
            You get a four-number PIN. Write it down: it brings you back to your
            seat on another device.
          </li>
          <li>
            You are put on a team, one of the cities on the map. Your teacher
            can move you.
          </li>
          <li>The first round starts when your teacher starts the game.</li>
        </ul>
      </section>
    </div>
  );
}

function PinScreen({ seat }: { seat: Seat }) {
  return (
    <Shell title={`You're in, ${seat.username}!`}>
      <p className="mt-6 text-muted-foreground">Your PIN is</p>
      <p
        className="mt-1 text-6xl font-semibold tracking-widest tabular-nums"
        data-testid="pin"
      >
        {seat.pin}
      </p>
      <p className="mt-4 leading-7">
        Write it down: you need it to come back on another device.
      </p>
      <Button asChild size="lg" className="mt-6 w-full">
        <Link to={`/city/${seat.roomCode}`}>Go to my city</Link>
      </Button>
    </Shell>
  );
}

function Shell({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="mx-auto w-full max-w-md px-5 py-10 sm:py-14">
      <h1 className="text-3xl font-semibold tracking-tight">{title}</h1>
      {children}
    </div>
  );
}

function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint: string;
  children: ReactNode;
}) {
  return (
    <label className="block">
      <span className="font-semibold">{label}</span>
      <span className="mt-0.5 mb-2 block text-sm leading-6 text-muted-foreground">
        {hint}
      </span>
      {children}
    </label>
  );
}
