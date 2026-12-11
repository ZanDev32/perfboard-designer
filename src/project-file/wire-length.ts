import {GridPos} from "./grid";

// How long a jumper is, in mm: its route as the file holds it (from, its corners, to), hole to
// hole, at the 2.54 mm (0.1") hole pitch. Derived, never saved: no slack and no bend radius, so
// real wire needs a little more per corner.

export const HOLE_PITCH_MM = 2.54;

// A route as SavedWire holds it.
export interface WireRoute {
  from: GridPos;
  via?: GridPos[];
  to: GridPos;
}

// The route's length in mm: each leg between neighbouring holes, pitch by pitch.
export function wireLengthMm(wire: WireRoute): number {
  const points = [wire.from, ...(wire.via ?? []), wire.to];
  let pitches = 0;
  for (let i = 1; i < points.length; i++) {
    pitches += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
  }
  return pitches * HOLE_PITCH_MM;
}
