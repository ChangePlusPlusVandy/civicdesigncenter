// Checks on names students type (ARCH-030, REQ-011).

import { PlayerNameSchema } from "@cs/shared";

// The name as it is stored, or null when it cannot be one. NFKC and the
// control and format characters: names that look the same must be the same.
export function cleanName(raw: string): string | null {
  const name = raw.normalize("NFKC").replace(/\s+/g, " ").trim();
  if (/\p{C}/u.test(name)) return null;
  const parsed = PlayerNameSchema.safeParse(name);
  return parsed.success ? parsed.data : null;
}

// Rejected anywhere in a name. Only words that no ordinary name contains.
const ANYWHERE = [
  "asshole",
  "bitch",
  "bollock",
  "bullshit",
  "cunt",
  "dildo",
  "faggot",
  "fuck",
  "hitler",
  "jizz",
  "nigga",
  "nigger",
  "penis",
  "pussy",
  "retard",
  "slut",
  "vagina",
  "whore",
];

// Rejected only as a whole word: "Cassidy", "Harshit" and "Pornthip" stay.
const WHOLE_WORDS = [
  "anal",
  "anus",
  "arse",
  "ass",
  "boob",
  "boobs",
  "cock",
  "coon",
  "cum",
  "dick",
  "fag",
  "nazi",
  "piss",
  "porn",
  "rape",
  "rapist",
  "sex",
  "shit",
  "shithead",
  "shitty",
  "spic",
  "tit",
  "tits",
  "twat",
  "wank",
  "wanker",
];

const LOOKALIKES: Record<string, string> = {
  "0": "o",
  "1": "i",
  "!": "i",
  "3": "e",
  "4": "a",
  "@": "a",
  "5": "s",
  $: "s",
  "7": "t",
};

// A small filter for a classroom, not moderation: the teacher can rename or
// kick (ARCH-042).
export function isProfane(name: string): boolean {
  const plain = name
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[01!34@5$7]/g, (c) => LOOKALIKES[c]!);
  const letters = plain.replace(/[^a-z]/g, "");
  return (
    ANYWHERE.some((word) => letters.includes(word)) ||
    plain.split(/[^a-z]+/).some((word) => WHOLE_WORDS.includes(word))
  );
}
