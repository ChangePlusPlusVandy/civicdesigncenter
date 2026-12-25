import { Component, type ReactNode } from "react";
import { Button } from "@/components/ui/button";

type State = { failed: boolean };

// Without this, a screen that throws while rendering, or a game screen whose
// code can't be downloaded (an old tab after a new release), leaves a blank
// page. A reload fetches the current code and reconnects; the server then
// sends the full state again (REQ-105, ARCH-021). React logs the error.
export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { failed: false };

  static getDerivedStateFromError(): State {
    return { failed: true };
  }

  render() {
    return this.state.failed ? <ErrorScreen /> : this.props.children;
  }
}

export function ErrorScreen() {
  return (
    <main className="grid min-h-dvh place-items-center bg-background px-6 text-center">
      <div role="alert" className="max-w-md">
        <h1 className="text-2xl font-semibold tracking-tight">
          Something went wrong
        </h1>
        <p className="mt-3 leading-7 text-muted-foreground">
          Reload the page to try again.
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
