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
    <div className="mx-auto w-full max-w-md px-5 py-10 sm:py-14">
      <h1 className="text-2xl font-semibold tracking-tight">
        {creating ? "Create a teacher account" : "Teacher sign-in"}
      </h1>
      <p className="mt-2 leading-6 text-muted-foreground">
        {creating
          ? "You need the invite code from the Civic Design Center."
          : "Sign in to host a game. Students don't need an account."}
      </p>
      {/* A new form per mode, so nothing typed in one shows up in the other. */}
      <form
        key={String(creating)}
        onSubmit={submit}
        className="mt-6 space-y-4 rounded-2xl border bg-card p-5"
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
        <Button type="submit" className="h-11 w-full" disabled={busy}>
          {busy ? "One moment…" : creating ? "Create account" : "Sign in"}
        </Button>
      </form>
      <p className="mt-4 flex items-center justify-center gap-1 text-sm">
        {creating ? "Already have an account?" : "New here?"}
        <Button
          variant="ghost"
          className="px-2 text-primary underline underline-offset-4"
          onClick={() => {
            setCreating(!creating);
            setError("");
          }}
        >
          {creating ? "Sign in" : "Create an account"}
        </Button>
      </p>
    </div>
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
