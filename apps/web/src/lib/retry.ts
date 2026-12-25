// socket.io-client gives up for good when the server refuses the handshake
// (connect_error with socket.active false). For refusals that may pass, like
// INTERNAL, retry by hand so the client still resyncs (REQ-105).

const FIRST_DELAY = 1000;
const MAX_DELAY = 10_000;

// 1 s, 2 s, 4 s, 8 s, then 10 s.
export function retryDelay(attempt: number): number {
  return Math.min(FIRST_DELAY * 2 ** attempt, MAX_DELAY);
}

export type Retry = {
  // Call after a refused handshake: connects again after the next delay.
  refused: () => void;
  // Call on connect: the next refusal starts from 1 s again.
  connected: () => void;
  stop: () => void;
};

export function createRetry(connect: () => void): Retry {
  let attempt = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const stop = () => clearTimeout(timer);
  return {
    refused() {
      stop();
      timer = setTimeout(connect, retryDelay(attempt++));
    },
    connected() {
      stop();
      attempt = 0;
    },
    stop,
  };
}
