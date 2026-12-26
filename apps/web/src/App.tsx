import { lazy, Suspense } from "react";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import { AppLayout } from "@/components/AppLayout";
import { RouteErrorBoundary } from "@/components/ErrorBoundary";
import { HomePage } from "@/pages/HomePage";
import { NotFoundPage } from "@/pages/NotFoundPage";

// Game screens load on demand so the home page stays small; the socket client
// and game rules come with them.
const JoinPage = lazy(() =>
  import("@/main/JoinPage").then((m) => ({ default: m.JoinPage })),
);
const CityPage = lazy(() =>
  import("@/main/city/CityPage").then((m) => ({ default: m.CityPage })),
);
const ProjectorPage = lazy(() =>
  import("@/main/projector/ProjectorPage").then((m) => ({
    default: m.ProjectorPage,
  })),
);
const TeachPage = lazy(() =>
  import("@/main/teach/TeachPage").then((m) => ({ default: m.TeachPage })),
);
const ConsolePage = lazy(() =>
  import("@/main/teach/ConsolePage").then((m) => ({ default: m.ConsolePage })),
);
const SandboxRoutes = lazy(() => import("@/sandbox/SandboxRoutes"));

function App() {
  return (
    <BrowserRouter>
      <RouteErrorBoundary>
        <Suspense fallback={null}>
          <Routes>
            <Route path="city/:code" element={<CityPage />} />
            <Route path="play/:code" element={<CityPage tradeOnly />} />
            <Route path="teach/:gameId" element={<ConsolePage />} />
            <Route path="projector/:code" element={<ProjectorPage />} />
            {/* The idle-builder prototype (docs/agents/IDLE-PROTOTYPE.md). */}
            <Route path="sandbox/*" element={<SandboxRoutes />} />
            <Route element={<AppLayout />}>
              <Route index element={<HomePage />} />
              <Route path="join" element={<JoinPage />} />
              <Route path="teach" element={<TeachPage />} />
              <Route path="*" element={<NotFoundPage />} />
            </Route>
          </Routes>
        </Suspense>
      </RouteErrorBoundary>
    </BrowserRouter>
  );
}

export default App;
