import { createContext, useContext } from "react";
import type { Scenario } from "@cs/shared";
import type { Draft } from "./draft";

export type Editor = {
  draft: Draft;
  // Everything the draft holds, buildings and cities not in use included.
  scenario: Scenario;
  set: (key: string, value: unknown) => void;
  update: (draft: Draft) => void;
  problems: Map<string, string>;
};

export const EditorContext = createContext<Editor | null>(null);

export function useEditor(): Editor {
  const editor = useContext(EditorContext);
  if (!editor) throw new Error("useEditor outside the customizer");
  return editor;
}

export const fieldId = (key: string) => `field-${key.replaceAll(".", "-")}`;
