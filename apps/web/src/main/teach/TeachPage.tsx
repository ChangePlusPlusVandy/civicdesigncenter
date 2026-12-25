import { useCallback, useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import type { MeResponse, Scenario } from "@cs/shared";
import { Button } from "@/components/ui/button";
import { getMe, getScenarios, signOut } from "../api";
import { AuthForms } from "./AuthForms";
import { Customizer } from "./customize/Customizer";
import { GamesList } from "./GamesList";

export function TeachPage() {
  // undefined while unknown, null when signed out.
  const [me, setMe] = useState<MeResponse | null | undefined>();
  const [error, setError] = useState("");
  // In the URL, so Back and a refresh do what a teacher expects.
  const [search, setSearch] = useSearchParams();

  const load = useCallback(
    () =>
      getMe().then(
        (who) => {
          setMe(who);
          setError("");
          return who;
        },
        (e: Error) => setError(e.message),
      ),
    [],
  );
  useEffect(() => void load(), [load]);

  if (error) return <Message text={error} onRetry={() => void load()} />;
  if (me === undefined) return <Message text="Loading…" />;
  if (me === null) return <AuthForms onSignedIn={load} />;
  if (search.has("new")) {
    return <NewGame onCancel={() => setSearch({})} />;
  }
  return (
    <GamesList
      me={me}
      onNew={() => setSearch({ new: "1" })}
      onSignOut={() => {
        signOut().then(
          () => setMe(null),
          (e: Error) => setError(e.message),
        );
      }}
    />
  );
}

function NewGame({ onCancel }: { onCancel: () => void }) {
  const navigate = useNavigate();
  const [scenarios, setScenarios] = useState<Scenario[] | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(() => {
    getScenarios().then(
      (r) => {
        setScenarios(r.scenarios);
        setError("");
      },
      (e: Error) => setError(e.message),
    );
  }, []);
  useEffect(load, [load]);

  if (error) return <Message text={error} onRetry={load} />;
  if (!scenarios) return <Message text="Loading…" />;
  if (scenarios.length === 0) {
    return <Message text="The server has no scenarios to start from." />;
  }
  return (
    <div className="w-full">
      <Customizer
        scenarios={scenarios}
        onCancel={onCancel}
        onCreated={(game) => navigate(`/teach/${game.gameId}`)}
      />
    </div>
  );
}

function Message({ text, onRetry }: { text: string; onRetry?: () => void }) {
  return (
    <div className="mx-auto max-w-md px-5 py-16 text-center">
      <p role="status" className="leading-7 text-muted-foreground">
        {text}
      </p>
      {onRetry ? (
        <Button variant="outline" className="mt-4" onClick={onRetry}>
          Try again
        </Button>
      ) : null}
    </div>
  );
}
