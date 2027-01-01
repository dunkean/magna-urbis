/** Remarks of the planner about one level. The panel names the level in its own words and groups equal remarks. */
const mark = /^#(-?\d+) ([^]+)$/;
/** `level` counts from the ground floor; cellars are negative. */
export const levelNote = (level: number, message: string): string => `#${level} ${message}`;

export function readLevelNote(note: string): { level?: number; message: string } {
  const match = mark.exec(note);
  return match ? { level: Number(match[1]), message: match[2] } : { message: note };
}
