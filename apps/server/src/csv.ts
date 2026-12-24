export type Cell = string | number | boolean | null | undefined;

// One CSV row (RFC 4180), line ending included. Text that starts with a
// character a spreadsheet runs as a formula gets a leading apostrophe.
export function csvLine(cells: Cell[]): string {
  return `${cells.map(escape).join(",")}\r\n`;
}

function escape(cell: Cell): string {
  const text = cell === null || cell === undefined ? "" : String(cell);
  const safe =
    typeof cell === "string" && /^[=+\-@\t\r\n]/.test(text) ? `'${text}` : text;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}
