import { lazy } from "react";
import { Route, Routes } from "react-router-dom";
import { DeviceGate } from "@/components/DeviceGate";
import { AppLayout } from "@/components/AppLayout";
import { NotFoundPage } from "@/pages/NotFoundPage";

const PlayPage = lazy(() =>
  import("./PlayPage").then((m) => ({ default: m.PlayPage })),
);
const TeacherConsolePage = lazy(() =>
  import("./TeachPages").then((m) => ({ default: m.TeacherConsolePage })),
);
const TeachHomePage = lazy(() =>
  import("./TeachPages").then((m) => ({ default: m.TeachHomePage })),
);
const ProjectorPage = lazy(() =>
  import("./ProjectorPage").then((m) => ({ default: m.ProjectorPage })),
);
const DebugPage = lazy(() =>
  import("./DebugPage").then((m) => ({ default: m.DebugPage })),
);
const JoinPage = lazy(() =>
  import("./JoinPage").then((m) => ({ default: m.JoinPage })),
);
const LabPage = lazy(() =>
  import("./LabPage").then((m) => ({ default: m.LabPage })),
);

// Every screen of the idle-builder prototype, under /sandbox. Its 3D map needs
// more than a phone screen; the main game runs on phones too (REQ-100).
export default function SandboxRoutes() {
  return (
    <DeviceGate>
      {/* Bigger controls on touch screens (index.css). */}
      <div className="touch-ui contents">
        <Routes>
          <Route path="play/:code" element={<PlayPage />} />
          <Route path="city/:code" element={<PlayPage />} />
          <Route path="teach/:code" element={<TeacherConsolePage />} />
          <Route path="projector/:code" element={<ProjectorPage />} />
          <Route path="debug/:code" element={<DebugPage />} />
          {import.meta.env.DEV ? (
            <Route path="lab" element={<LabPage />} />
          ) : null}
          <Route element={<AppLayout base="/sandbox" />}>
            <Route index element={<TeachHomePage />} />
            <Route path="join" element={<JoinPage />} />
            <Route path="teach" element={<TeachHomePage />} />
            <Route path="*" element={<NotFoundPage />} />
          </Route>
        </Routes>
      </div>
    </DeviceGate>
  );
}
