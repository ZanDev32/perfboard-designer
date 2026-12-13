// A jumper's gauge (SavedWire.gauge, AWG) and the current its wire carries. Pure, like the rest of
// project-file: shared by the reader, the editor's Wire section and anything else that reads a
// project file.

// AWG a file may hold: thinner than 40 is wire no board uses, thicker than 10 no hand tool.
export const AWG_MIN = 10;
export const AWG_MAX = 40;
// Insulation names are short ("PVC", "silicone", "PTFE"): anything longer is a note, not a name.
export const MAX_INSULATION_LENGTH = 24;

// The gauge to keep, if `value` is one: a whole AWG inside the range. Undefined otherwise, so a
// bad value is dropped and the wire keeps none.
export function keptGauge(value: unknown): number | undefined {
  const awg = Math.round(Number(value));
  return Number.isInteger(awg) && awg >= AWG_MIN && awg <= AWG_MAX ? awg : undefined;
}

// The insulation to keep, if there is one: trimmed, non-empty and no longer than the limit.
export function keptInsulation(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const name = value.trim();
  return name && name.length <= MAX_INSULATION_LENGTH ? name : undefined;
}

// Chassis-wiring current for a hookup wire of this gauge, in amps: a small conservative table for
// short runs in open air, from the Wire section. Undefined for a gauge the table doesn't list.
const CURRENT_AMPS: Record<number, number> = {
  18: 16, 20: 11, 22: 7, 24: 3.5, 26: 2.2, 28: 1.4, 30: 0.86,
};

// What a wire of this gauge carries (derived, never saved). Undefined for an unknown gauge.
export function wireCurrentRating(awg: number): number | undefined {
  return CURRENT_AMPS[awg];
}

// A stated conductor width in mm, one decimal place, from 0.1 to 10: the widths a hand-cut trace or
// a ribbon conductor has. Undefined otherwise, so a bad value is dropped.
export function keptWidthMm(value: unknown): number | undefined {
  const width = Math.round(Number(value) * 10) / 10;
  return Number.isFinite(width) && width >= 0.1 && width <= 10 ? width : undefined;
}

// Slack to leave in a wire's cut length, in mm: 0 to 1000, whole millimetres. Undefined otherwise.
export const MAX_SLACK_MM = 1000;
export function keptSlackMm(value: unknown): number | undefined {
  const slack = Math.round(Number(value));
  return Number.isInteger(slack) && slack >= 0 && slack <= MAX_SLACK_MM ? slack : undefined;
}
