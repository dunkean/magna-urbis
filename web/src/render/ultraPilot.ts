// City variations are independent of graphics quality and workshop debug panels.
// An explicit villeUltra=0 retains the native control case.
export const ultraTown = typeof location !== 'undefined' && new URLSearchParams(location.search).get('villeUltra') !== '0';

export type TourStop = { id: string; role: string; label: string; center: { x: number; y: number }; angle: number; height: number; size: number; seed: number };
