// Rotating a placed part changes more than its angle: an IC swaps its pin counts, and a
// grid-sizable header transposes its rows/cols and renumbers its pin names. A history entry
// therefore snapshots all of that, so undo/redo put the part back exactly as it was.
import type {RotatablePart} from "../interfaces/placed-part.interface";
import type {PinNames} from "../parts/pin-names";
import type {Rotation} from "../state/ToolState";
import {HistoryState} from "../state/HistoryState";

export interface RotationSnapshot {
  rotationAngle: Rotation;
  widthPin?: number;
  heightPin?: number;
  rows?: number;
  cols?: number;
  pinDescription?: PinNames;
  lean?: [number, number];
}

export function captureRotation(part: RotatablePart): RotationSnapshot {
  const snapshot: RotationSnapshot = {rotationAngle: part.rotationAngle as Rotation};
  if (part.lean) snapshot.lean = [...part.lean];
  if (part.kind === "ic") {
    snapshot.widthPin = part.widthPin;
    snapshot.heightPin = part.heightPin;
  } else {
    snapshot.rows = part.rows;
    snapshot.cols = part.cols;
    snapshot.pinDescription = part.pinDescription;
  }
  return snapshot;
}

// Restores a snapshot without recording history: for the rotate change's apply and revert.
export function applyRotation(part: RotatablePart, snapshot: RotationSnapshot) {
  part.rotationAngle = snapshot.rotationAngle;
  if (snapshot.lean) part.lean = [...snapshot.lean];
  else delete part.lean;
  if (part.kind === "ic") {
    if (snapshot.widthPin !== undefined) part.widthPin = snapshot.widthPin;
    if (snapshot.heightPin !== undefined) part.heightPin = snapshot.heightPin;
  } else {
    if (snapshot.rows !== undefined) part.rows = snapshot.rows;
    if (snapshot.cols !== undefined) part.cols = snapshot.cols;
    if (snapshot.pinDescription) part.pinDescription = snapshot.pinDescription;
    else delete part.pinDescription;
  }
}

// Tilts a part in the 3D view, or flattens it again (undefined), as one undoable `rotate`: its tilt
// belongs with the rest of its orientation, so undo restores it exactly.
export function setPartLean(part: RotatablePart, lean: [number, number] | undefined) {
  const from = captureRotation(part);
  const to: RotationSnapshot = {...from};
  if (lean) to.lean = lean;
  else delete to.lean;
  HistoryState.record({type: "rotate", kind: "part", part, from, to});
  applyRotation(part, to);
}

