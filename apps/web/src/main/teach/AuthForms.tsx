import { useState, type FormEvent, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { signIn, signUp } from "../api";
import { COOKIE_NOT_KEPT, signInProblem } from "./sign-in";

// `onSignedIn` reloads who is signed in; it resolves to null for nobody.
export function AuthForms({
  onSignedIn,
}: {
  onSignedIn: () => Promise<unknown>;
}) {
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const text = (name: string) => String(data.get(name) ?? "").trim();
    const password = String(data.get("password") ?? "");
    setError("");
    setBusy(true);
    const problem = await signInProblem(
      () =>
        creating
          ? signUp({
              name: text("name"),
              email: text("email"),
              password,
              inviteCode: text("inviteCode"),
            })
          : signIn(text("email"), password),
      onSignedIn,
    );
    // On success the page has already moved on.
    if (problem) {
      setError(problem);
      setBusy(false);
      // A new account exists by now; the retry is a sign-in.
      if (problem === COOKIE_NOT_KEPT) setCreating(false);
    }
  }

  return (
    <div className="mx-auto grid w-full max-w-6xl content-start gap-x-16 gap-y-12 px-5 py-10 sm:px-8 sm:py-14 lg:grid-cols-[26rem_1fr] lg:py-20">
      <div>
        <h1 className="text-3xl font-semibold tracking-[-0.03em] sm:text-4xl">
          {creating ? "Create a teacher account" : "Teacher sign-in"}
        </h1>
        <p className="mt-3 text-lg leading-7">
          {creating
            ? "You need the invite code from the Civic Design Center."
            : "Sign in to host a game. Students don't need an account."}
        </p>
        {/* A new form per mode, so nothing typed in one shows up in the other. */}
        <form
          key={String(creating)}
          onSubmit={submit}
          className="mt-6 space-y-4 rounded-2xl border bg-card p-5 sm:p-6"
        >
          {creating ? (
            <Field label="Name" name="name" autoComplete="name" required />
          ) : null}
          <Field
            label="Email"
            name="email"
            type="email"
            autoComplete="email"
            required
          />
          <Field
            label="Password"
            hint={creating ? "At least 8 characters" : undefined}
            name="password"
            type="password"
            autoComplete={creating ? "new-password" : "current-password"}
            minLength={creating ? 8 : undefined}
            required
          />
          {creating ? (
            <Field
              label="Invite code"
              name="inviteCode"
              autoComplete="off"
              required
            />
          ) : null}
          {error ? (
            <p role="alert" className="text-sm font-medium text-destructive">
              {error}
            </p>
          ) : null}
          <Button type="submit" size="lg" className="w-full" disabled={busy}>
            {busy ? "One moment…" : creating ? "Create account" : "Sign in"}
          </Button>
        </form>
        <p className="mt-4 flex flex-wrap items-center gap-1 text-base">
          {creating ? "Already have an account?" : "New here?"}
          <Button
            variant="ghost"
            className="px-2 text-base text-primary underline underline-offset-4"
            onClick={() => {
              setCreating(!creating);
              setError("");
            }}
          >
            {creating ? "Sign in" : "Create an account"}
          </Button>
        </p>
      </div>
      <HostingFacts />
    </div>
  );
}

// What hosting a game involves (REQ-006, REQ-040 – REQ-061, REQ-109), so a
// teacher arriving here knows before they sign up.
function HostingFacts() {
  return (
    <section aria-labelledby="hosting" className="lg:pt-2">
      <h2
        id="hosting"
        className="text-2xl font-semibold tracking-[-0.02em] sm:text-3xl"
      >
        Running a game
      </h2>
      <dl className="mt-6 grid max-w-[60ch] gap-6 text-base leading-7 sm:grid-cols-2 sm:gap-x-10">
        <div>
          <dt className="text-lg font-semibold">Before class</dt>
          <dd className="mt-1">
            Pick a map, Nashville or Classic, and change its starting resources,
            buildings and rules if you want to.
          </dd>
        </div>
        <div>
          <dt className="text-lg font-semibold">Students join</dt>
          <dd className="mt-1">
            They open{" "}
            <strong className="font-semibold break-all">
              {window.location.host}/join
            </strong>{" "}
            and type the room code from your projector and a name. No accounts,
            no email.
          </dd>
        </div>
        <div>
          <dt className="text-lg font-semibold">During the game</dt>
          <dd className="mt-1">
            Students are spread over the teams as they join, and you can move
            them. You take the class through every round: auction, build,
            results. Pause, lock the room, rename or remove a player at any
            time.
          </dd>
        </div>
        <div>
          <dt className="text-lg font-semibold">Afterwards</dt>
          <dd className="mt-1">
            Download the event log and a snapshot of every round as CSV files.
            Players appear only under a code, never by name.
          </dd>
        </div>
      </dl>
    </section>
  );
}

function Field({
  label,
  hint,
  name,
  ...props
}: { label: ReactNode; hint?: string; name: string } & React.ComponentProps<
  typeof Input
>) {
  return (
    <div>
      <label htmlFor={`auth-${name}`} className="text-sm font-semibold">
        {label}
      </label>
      {hint ? (
        <span
          id={`auth-${name}-hint`}
          className="ml-2 text-sm text-muted-foreground"
        >
          {hint}
        </span>
      ) : null}
      <Input
        id={`auth-${name}`}
        name={name}
        aria-describedby={hint ? `auth-${name}-hint` : undefined}
        className="mt-1.5"
        {...props}
      />
    </div>
  );
}
