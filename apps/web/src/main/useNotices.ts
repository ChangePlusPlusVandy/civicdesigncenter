import { useCallback, useRef, useState } from "react";
import type { ActionReply, ClientIntent } from "@cs/shared";
import { errorText } from "./look";
import type { Send } from "./useRoom";

export type Notice = {
  id: number;
  text: string;
  tone: "good" | "bad" | "info";
};

// Short messages that clear themselves, plus `act`, which sends an intent and
// says why when the server refuses it.
export function useNotices(send: Send) {
  const [notices, setNotices] = useState<Notice[]>([]);
  const nextId = useRef(0);

  const dismiss = useCallback(
    (id: number) => setNotices((list) => list.filter((n) => n.id !== id)),
    [],
  );
  const notify = useCallback(
    (text: string, tone: Notice["tone"] = "info") => {
      const id = nextId.current++;
      setNotices((list) => [...list.slice(-3), { id, text, tone }]);
      setTimeout(() => dismiss(id), 6000);
    },
    [dismiss],
  );
  const act = useCallback(
    async (intent: ClientIntent): Promise<ActionReply> => {
      const reply = await send(intent);
      if (!reply.ok) notify(errorText(reply.code), "bad");
      return reply;
    },
    [send, notify],
  );
  return { notices, notify, dismiss, act };
}

export type Act = ReturnType<typeof useNotices>["act"];
