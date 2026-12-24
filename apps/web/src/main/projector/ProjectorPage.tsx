import { useMemo } from "react";
import { useParams } from "react-router-dom";
import type { ProjectorProjection } from "@cs/engine";
import { normalizeRoomCode } from "@cs/shared";
import { FullMessage } from "../ui";
import { useRoom } from "../useRoom";
import { ProjectorScreen } from "./ProjectorScreen";
import { useProjectorKey } from "./useProjectorKey";

export function ProjectorPage() {
  const params = useParams();
  const code = normalizeRoomCode(params.code) ?? "";
  return <Projector key={code} code={code} />;
}

function Projector({ code }: { code: string }) {
  const projectorKey = useProjectorKey(code);
  const auth = useMemo(
    () => (projectorKey ? { roomCode: code, projectorKey } : null),
    [code, projectorKey],
  );
  const { live, connected, error } = useRoom<ProjectorProjection>(auth);

  if (!auth || error === "UNAUTHORIZED" || error === "REPLACED") {
    return (
      <FullMessage title="This screen isn't connected to a game">
        <p>Open the projector again from the teacher console.</p>
      </FullMessage>
    );
  }
  if (!live) {
    return (
      <FullMessage title="Opening the game…">
        <p role="status">
          {error ? "We can't reach the game yet. Trying again." : null}
        </p>
      </FullMessage>
    );
  }
  return <ProjectorScreen live={live} connected={connected} />;
}
