// Checks on text a client sends. Control and format characters, and broken
// UTF-16 (lone surrogates), never reach the game: Postgres jsonb refuses NUL
// and lone surrogates, so one would stop a game from saving, and the others
// can hide or reorder what a teacher reads.

const HIDDEN = /[\p{Cc}\p{Cf}\p{Cs}]/u;
// The same, but a reflection may keep its line breaks and tabs, and the
// zero-width joiner that builds emoji such as 👨‍👩‍👧 and 🏳️‍🌈.
const HIDDEN_IN_PROSE = /(?![\n\t\u200d])[\p{Cc}\p{Cf}\p{Cs}]/u;

// True when the text has no control, format or lone surrogate characters.
// With lines, line breaks, tabs and the zero-width joiner are allowed.
export function isPlainText(text: string, lines = false): boolean {
  return !(lines ? HIDDEN_IN_PROSE : HIDDEN).test(text);
}
