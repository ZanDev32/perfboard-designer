import {Vector3} from "three";

// Where a point goes when a part leans about the board's Z axis (SavedAdvancedComponent.lean): the
// same transform the model gets (Euler order "YXZ", x = -pitch and z = -roll), about the part's
// anchor hole. Shared by the model and the wires, so a lead soldered to a pin follows the pin.
export function leanAbout(point: Vector3, pivot: Vector3, lean: [number, number]): Vector3 {
  const ax = -lean[0] * Math.PI / 180, az = -lean[1] * Math.PI / 180;
  const x = point.x - pivot.x, y = point.y - pivot.y, z = point.z - pivot.z;
  // Rz, then Rx (three.js' YXZ with no y turn).
  const cz = Math.cos(az), sz = Math.sin(az);
  const x1 = x * cz - y * sz, y1 = x * sz + y * cz;
  const cx = Math.cos(ax), sx = Math.sin(ax);
  return new Vector3(pivot.x + x1, pivot.y + y1 * cx - z * sx, pivot.z + y1 * sx + z * cx);
}
