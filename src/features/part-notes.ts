import {HistoryState} from "../state/HistoryState";
import type {Part} from "../interfaces/placed-part.interface";
import {keptPartNote} from "../project-file/part-notes";
import {redrawCanvas} from "./draw-canvas";

// A placed part's own note to whoever builds the board ("Lift D5 before the devkit goes in"): saved
// on the part (SavedIc.notes), shown with it in build mode. One undoable step, like a wire's gauge.

export function partNotes(part: Part): string {
  return part.notes ?? "";
}

export function setPartNotes(part: Part, text: string) {
  const to = keptPartNote(text);
  const from = part.notes;
  if (to === from) return;
  applyPartNotes(part, to);
  HistoryState.record({type: "set", kind: "part-notes", part, from, to});
  redrawCanvas();
}

// Gives the part this note, or none; undo and redo set it back the same way.
export function applyPartNotes(part: Part, notes: string | undefined) {
  if (notes) part.notes = notes;
  else delete part.notes;
}
