// Notes on one placed part: what its builder must know that the board can't show ("Lift D5 and
// remove the R17 jumper before it goes in"). Saved on the part's own entry (`notes`), additive and
// ignored by older readers, so it never raises a file's version.

export const MAX_PART_NOTE_LENGTH = 500;

// The note kept from what was typed or read: trimmed, a few words to a short paragraph, or nothing.
export function keptPartNote(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const note = value.trim().slice(0, MAX_PART_NOTE_LENGTH);
  return note ? note : undefined;
}
