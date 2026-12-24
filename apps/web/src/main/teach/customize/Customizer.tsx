// REQ-040, REQ-050, REQ-051: pick a scenario, change what you like, create.

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentType,
  type ReactNode,
} from "react";
import { ChevronRight, Download, RotateCcw, Upload } from "lucide-react";
import type { GameDetails, Scenario } from "@cs/shared";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { createGame, RequestError } from "../../api";
import { CityDot, Confirm } from "../../ui";
import { BasicsSection } from "./BasicsSection";
import { BuildingsSection } from "./BuildingsSection";
import {
  changes,
  edit,
  keyOfPath,
  labelOf,
  loadDraft,
  openScenario,
  problemsOf,
  readScenarioFile,
  resetSection,
  saveDraft,
  sectionOf,
  startDraft,
  toScenario,
  type Draft,
  type Problem,
  type SectionId,
} from "./draft";
import { EditorContext, fieldId } from "./editor";
import { NameField } from "./fields";
import { NatureSection } from "./NatureSection";
import { RulesSection } from "./RulesSection";

const SECTION_LIST: {
  id: SectionId;
  title: string;
  about: string;
  body: ComponentType;
}[] = [
  {
    id: "basics",
    title: "Cities and auction",
    about: "How many cities, what they start with, how bidding works",
    body: BasicsSection,
  },
  {
    id: "buildings",
    title: "Buildings",
    about: "Which ones are for sale, what they use and make",
    body: BuildingsSection,
  },
  {
    id: "nature",
    title: "Nature",
    about: "What the woods and water hold, how fast they grow back",
    body: NatureSection,
  },
  {
    id: "rules",
    title: "City rules",
    about: "When happiness, people and pollution go up or down",
    body: RulesSection,
  },
];

const plural = (n: number, one: string, many = `${one}s`) =>
  `${n} ${n === 1 ? one : many}`;

type Ask = { title: string; body: string; action: string; next: Draft };

export function Customizer({
  scenarios,
  onCreated,
  onCancel,
}: {
  scenarios: Scenario[];
  onCreated: (game: GameDetails) => void;
  onCancel: () => void;
}) {
  const [draft, setDraft] = useState<Draft>(
    () => loadDraft() ?? startDraft(scenarios[0]!),
  );
  // What the server refused, valid until the draft changes.
  const [refused, setRefused] = useState<{
    draft: Draft;
    message: string;
    problems: Problem[];
  } | null>(null);
  const [fileProblems, setFileProblems] = useState<string[]>([]);
  const [ask, setAsk] = useState<Ask | null>(null);
  const [creating, setCreating] = useState(false);
  const file = useRef<HTMLInputElement>(null);

  useEffect(() => saveDraft(draft), [draft]);

  const scenario = useMemo(() => toScenario(draft), [draft]);
  const changed = useMemo(() => changes(draft), [draft]);
  const server = refused?.draft === draft ? refused : null;
  const problems = [...problemsOf(scenario), ...(server?.problems ?? [])];

  function replace(next: Draft, title: string, action: string) {
    if (changed.length === 0) setDraft(next);
    else {
      setAsk({
        title,
        action,
        next,
        body: `This undoes your ${plural(changed.length, "change")} to ${draft.edited.name}.`,
      });
    }
  }

  async function upload(chosen: File | undefined) {
    if (!chosen) return;
    const read = readScenarioFile(await chosen.text());
    setFileProblems(read.ok ? [] : read.problems);
    if (read.ok) {
      replace(
        openScenario(read.scenario, scenarios),
        "Open this file?",
        "Open",
      );
    }
  }

  function download() {
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(scenario, null, 2)], {
        type: "application/json",
      }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = `${scenario.name.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "scenario"}.json`;
    link.click();
    URL.revokeObjectURL(url);
  }

  async function create() {
    setCreating(true);
    try {
      const game = await createGame({
        ...scenario,
        name: scenario.name.trim(),
      });
      saveDraft(null);
      onCreated(game);
    } catch (error) {
      const known = error instanceof RequestError ? error : null;
      setRefused({
        draft,
        message: known?.message ?? "Couldn't create the game. Try again.",
        problems: (known?.issues ?? []).map((i) => ({
          key: keyOfPath(scenario, i.path),
          message: i.message,
        })),
      });
      setCreating(false);
    }
  }

  return (
    <EditorContext
      value={{
        draft,
        scenario: draft.edited,
        set: (key, value) => setDraft((d) => edit(d, key, value)),
        update: setDraft,
        problems: new Map(problems.map((p) => [p.key, p.message])),
      }}
    >
      <div className="mx-auto w-full max-w-5xl px-5 pt-6 sm:px-8">
        <h1 className="text-2xl font-semibold tracking-tight">New game</h1>

        <fieldset className="mt-4">
          <legend className="text-sm font-semibold">Start from</legend>
          <div className="mt-2 grid gap-3 sm:grid-cols-2">
            {[
              ...scenarios,
              // An uploaded scenario that isn't built in.
              ...(scenarios.some((s) => s.id === draft.base.id)
                ? []
                : [draft.base]),
            ].map((s) => (
              <label
                key={s.id}
                className={cn(
                  "flex cursor-pointer gap-3 rounded-2xl border bg-card p-4 has-focus-visible:ring-2 has-focus-visible:ring-ring",
                  s.id === draft.base.id
                    ? "border-primary ring-1 ring-primary"
                    : "hover:bg-secondary",
                )}
              >
                <input
                  type="radio"
                  name="start-from"
                  checked={s.id === draft.base.id}
                  onChange={() =>
                    replace(startDraft(s), `Switch to ${s.name}?`, "Switch")
                  }
                  className="mt-0.5 size-5 shrink-0 accent-primary outline-none"
                />
                <span className="min-w-0">
                  <span className="font-semibold">{s.name}</span>
                  {s.description ? (
                    <span className="block text-sm leading-5 text-muted-foreground">
                      {s.description.replace(/\s*See \S+\.md\.?$/, "")}
                    </span>
                  ) : null}
                  <span className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-sm">
                    {s.cities.map((c) => (
                      <span key={c.id} className="flex items-center gap-1.5">
                        <CityDot color={c.color} />
                        {c.name}
                      </span>
                    ))}
                  </span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        <div className="mt-5 flex flex-wrap items-end justify-between gap-3">
          <NameField
            k="name"
            label="Scenario name"
            className="w-full max-w-sm"
          />
          <div className="flex flex-wrap gap-2">
            <input
              ref={file}
              type="file"
              accept="application/json,.json"
              className="hidden"
              aria-hidden="true"
              tabIndex={-1}
              onChange={(e) => {
                void upload(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
            <Button variant="outline" onClick={() => file.current?.click()}>
              <Upload className="size-4" aria-hidden="true" />
              Upload scenario
            </Button>
            <Button
              variant="outline"
              onClick={download}
              disabled={problems.length > 0}
            >
              <Download className="size-4" aria-hidden="true" />
              Download scenario
            </Button>
          </div>
        </div>
        {fileProblems.length > 0 ? (
          <div role="alert" className="mt-3 text-sm text-destructive">
            <p className="font-semibold">That file can't be used.</p>
            <ul className="mt-1 list-disc pl-5">
              {fileProblems.slice(0, 5).map((p, i) => (
                <li key={i}>{p}</li>
              ))}
            </ul>
          </div>
        ) : null}

        <div className="mt-5 flex min-h-10 flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-muted-foreground">
            Everything below is optional. Your draft is kept in this browser.
          </p>
          {changed.length > 0 ? (
            <Button
              variant="ghost"
              onClick={() =>
                replace(
                  startDraft(draft.base),
                  "Reset everything?",
                  "Reset everything",
                )
              }
            >
              <RotateCcw className="size-4" aria-hidden="true" />
              Reset all to original
            </Button>
          ) : null}
        </div>

        <div className="mt-1 space-y-3 pb-6">
          {SECTION_LIST.map(({ id, title, about, body: Body }) => (
            <Section
              key={id}
              title={title}
              about={about}
              open={id === "basics"}
              changes={changed.filter((k) => sectionOf(k) === id).length}
              problems={problems.filter((p) => sectionOf(p.key) === id).length}
              onReset={() => {
                const n = changed.filter((k) => sectionOf(k) === id).length;
                setAsk({
                  title: `Reset ${title.toLowerCase()}?`,
                  body: `This undoes ${plural(n, "change")} in this section.`,
                  action: "Reset",
                  next: resetSection(draft, id),
                });
              }}
            >
              <Body />
            </Section>
          ))}
        </div>
      </div>

      <div className="sticky bottom-0 z-10 border-t bg-card">
        <div className="mx-auto flex w-full max-w-5xl items-center gap-4 px-5 py-3 sm:px-8">
          <div className="min-w-0 flex-1 text-sm" aria-live="polite">
            {server ? (
              <p className="font-semibold text-destructive">{server.message}</p>
            ) : null}
            {problems.length > 0 ? (
              <ProblemList scenario={draft.edited} problems={problems} />
            ) : server ? null : (
              <p className="text-muted-foreground">
                {plural(scenario.cities.length, "city", "cities")},{" "}
                {plural(scenario.buildings.length, "building")}.{" "}
                {changed.length
                  ? `${plural(changed.length, "change")} from the original.`
                  : "Nothing changed from the original."}
              </p>
            )}
          </div>
          <Button variant="outline" onClick={onCancel}>
            Cancel
          </Button>
          <Button
            onClick={() => void create()}
            disabled={creating || problems.length > 0}
          >
            {creating ? "Creating…" : "Create game"}
          </Button>
        </div>
      </div>

      {ask ? (
        <Confirm
          title={ask.title}
          body={ask.body}
          action={ask.action}
          onClose={() => setAsk(null)}
          onConfirm={() => setDraft(ask.next)}
        />
      ) : null}
    </EditorContext>
  );
}

function Section({
  title,
  about,
  open,
  changes: changed,
  problems,
  onReset,
  children,
}: {
  title: string;
  about: string;
  open: boolean;
  changes: number;
  problems: number;
  onReset: () => void;
  children: ReactNode;
}) {
  return (
    <details open={open} className="group/section rounded-2xl border bg-card">
      <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 rounded-2xl px-4 py-2 outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <ChevronRight
          className="size-5 shrink-0 text-muted-foreground transition-transform group-open/section:rotate-90"
          aria-hidden="true"
        />
        <span className="min-w-0 flex-1">
          <h2 className="font-semibold">{title}</h2>
          <span className="block text-sm leading-5 text-muted-foreground">
            {about}
          </span>
        </span>
        {problems > 0 ? (
          <span className="shrink-0 text-sm font-semibold text-destructive">
            {plural(problems, "problem")}
          </span>
        ) : null}
        {changed > 0 ? (
          <span className="shrink-0 rounded-lg bg-warn-soft px-2 py-1 text-sm font-semibold text-accent-foreground">
            {plural(changed, "change")}
          </span>
        ) : null}
      </summary>
      <div className="px-4 pt-1 pb-4">
        {children}
        {changed > 0 ? (
          <div className="mt-4 flex justify-end">
            <Button variant="ghost" onClick={onReset}>
              <RotateCcw className="size-4" aria-hidden="true" />
              Reset to original
            </Button>
          </div>
        ) : null}
      </div>
    </details>
  );
}

// Opens the sections around a field, then goes to it.
function goTo(key: string) {
  const field = document.getElementById(fieldId(key));
  if (!field) return;
  for (
    let el = field.closest("details");
    el;
    el = el.parentElement?.closest("details") ?? null
  ) {
    el.open = true;
  }
  field.scrollIntoView({ block: "center" });
  field.focus({ preventScroll: true });
}

function ProblemList({
  scenario,
  problems,
}: {
  scenario: Scenario;
  problems: Problem[];
}) {
  return (
    <>
      <p className="font-semibold text-destructive">
        Fix {plural(problems.length, "problem")} to create the game:
      </p>
      <ul className="max-h-24 overflow-y-auto">
        {problems.map((p) => (
          <li key={p.key + p.message}>
            <button
              type="button"
              onClick={() => goTo(p.key)}
              className="rounded-md py-0.5 text-left underline decoration-input underline-offset-4 outline-none hover:decoration-foreground focus-visible:ring-2 focus-visible:ring-ring"
            >
              {labelOf(scenario, p.key)}: {p.message}
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}
