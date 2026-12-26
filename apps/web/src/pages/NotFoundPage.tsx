import { Link, useLocation } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { NashvilleBoard } from "@/components/NashvilleBoard";

export function NotFoundPage() {
  // The sandbox shows this page too; its links stay inside /sandbox.
  const base = useLocation().pathname.startsWith("/sandbox") ? "/sandbox" : "";
  return (
    <div className="mx-auto grid w-full max-w-6xl content-center items-center gap-10 px-5 py-16 sm:px-8 lg:grid-cols-[1fr_22rem]">
      <div>
        <h1 className="text-4xl font-semibold tracking-[-0.035em] sm:text-5xl">
          That page isn’t on the map
        </h1>
        <p className="mt-4 max-w-[44ch] text-lg leading-7">
          The address may be mistyped, or the link is from an old game. Students
          join with the code on the big screen; teachers find their games after
          signing in.
        </p>
        <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-3">
          <Button asChild size="lg">
            <Link to={`${base}/join`}>Join a game</Link>
          </Button>
          <Link
            to={`${base}/teach`}
            className="inline-flex items-center rounded-md text-base font-semibold text-primary underline pointer-coarse:min-h-11 underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            I’m the teacher
          </Link>
        </div>
      </div>
      <NashvilleBoard
        rows={[9, 16]}
        className="hidden w-full lg:block"
        // No plot is called "none", so every neighborhood stays pale.
        highlight="none"
      />
    </div>
  );
}
