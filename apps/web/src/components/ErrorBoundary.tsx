import { Component, type ReactNode } from "react";
import { useLocation } from "react-router-dom";
import { Button } from "@/components/ui/button";

type Props = { children: ReactNode; resetKey?: string };
type State = { failed: boolean; resetKey?: string };

// Without this, a screen that throws while rendering, or a game screen whose
// code can't be downloaded (an old tab after a new release), leaves a blank
// page. A reload fetches the current code and reconnects; the server then
// sends the full state again (REQ-105, ARCH-021). React logs the error.
// A new `resetKey` (the route) clears the error, so Back or a link leaves the
// crashed screen instead of showing this one on every page until a reload.
export class ErrorBoundary extends Component<Props, State> {
  state: State = { failed: false, resetKey: this.props.resetKey };

  static getDerivedStateFromError(): Partial<State> {
    return { failed: true };
  }

  static getDerivedStateFromProps(props: Props, state: State): State | null {
    return props.resetKey === state.resetKey
      ? null
      : { failed: false, resetKey: props.resetKey };
  }

  render() {
    return this.state.failed ? <ErrorScreen /> : this.props.children;
  }
}

// Mounted above the routes, so it must sit inside the router.
export function RouteErrorBoundary({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  return <ErrorBoundary resetKey={pathname}>{children}</ErrorBoundary>;
}

export function ErrorScreen() {
  return (
    <main className="grid min-h-dvh place-items-center bg-background px-6 text-center">
      <div role="alert" className="max-w-md">
        <h1 className="text-3xl font-semibold tracking-tight">
          Something went wrong on this screen
        </h1>
        <p className="mt-3 text-lg leading-7">
          Games are kept on the server, so nothing is lost. Reload to pick up
          where you left off.
        </p>
        <Button
          size="lg"
          className="mt-5"
          onClick={() => window.location.reload()}
        >
          Reload
        </Button>
      </div>
    </main>
  );
}
