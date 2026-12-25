// HTTP calls for the main game (ARCHITECTURE §8, packages/shared/src/api.ts).

import type {
  ApiError,
  GameDetails,
  GameEventsResponse,
  GameExportFile,
  GamesResponse,
  JoinGameRequest,
  JoinGameResponse,
  MeResponse,
  Scenario,
  ScenariosResponse,
} from "@cs/shared";
import { apiUrl } from "@/lib/api";

export class RequestError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly issues: NonNullable<ApiError["issues"]> = [],
  ) {
    super(message);
  }
}

async function send(path: string, init?: RequestInit): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(apiUrl(path), {
      ...init,
      // The teacher's session cookie, also when the API is on another origin.
      credentials: "include",
      headers: { "content-type": "application/json", ...init?.headers },
    });
  } catch {
    throw new RequestError(
      0,
      "OFFLINE",
      "Can't reach the game server. Check your internet connection.",
    );
  }
  if (res.ok) return res;
  const body = (await res.json().catch(() => null)) as Partial<
    ApiError & { code: string }
  > | null;
  throw new RequestError(
    res.status,
    body?.error ?? body?.code ?? "SERVER",
    body?.message ?? "Something went wrong on the server.",
    body?.issues,
  );
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  return (await (await send(path, init)).json()) as T;
}

const post = (body: unknown): RequestInit => ({
  method: "POST",
  body: JSON.stringify(body),
});

export const joinGame = (code: string, body: JoinGameRequest) =>
  request<JoinGameResponse>(
    `/api/games/${encodeURIComponent(code)}/join`,
    post(body),
  );

// Null when nobody is signed in.
export async function getMe(): Promise<MeResponse | null> {
  try {
    return await request<MeResponse>("/api/me");
  } catch (error) {
    if (error instanceof RequestError && error.status === 401) return null;
    throw error;
  }
}

export const signIn = (email: string, password: string) =>
  send("/api/auth/sign-in/email", post({ email, password }));

export const signUp = (body: {
  name: string;
  email: string;
  password: string;
  inviteCode: string;
}) => send("/api/auth/sign-up/email", post(body));

// The server refuses an auth request with no JSON body (ARCH-044), so even
// sign-out sends one.
export const signOut = () => send("/api/auth/sign-out", post({}));

export const getScenarios = () => request<ScenariosResponse>("/api/scenarios");
export const getGames = () => request<GamesResponse>("/api/games");
export const getGame = (id: number) => request<GameDetails>(`/api/games/${id}`);
export const createGame = (scenario: Scenario) =>
  request<GameDetails>("/api/games", post({ scenario }));
export const getEvents = (id: number, after?: number) =>
  request<GameEventsResponse>(
    `/api/games/${id}/events${after === undefined ? "" : `?after=${after}`}`,
  );

export async function downloadExport(
  id: number,
  roomCode: string,
  file: GameExportFile,
): Promise<void> {
  const res = await send(`/api/games/${id}/export/${file}`);
  const url = URL.createObjectURL(await res.blob());
  const link = document.createElement("a");
  link.href = url;
  link.download = `citysettlers-${roomCode}-${file}`;
  link.click();
  URL.revokeObjectURL(url);
}
