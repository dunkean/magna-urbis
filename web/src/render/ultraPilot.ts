// Local workshop pilot. An explicit villeUltra=0 retains the native control case.
export const ultraTown = import.meta.env.VITE_ATELIER_PILOT === '1' && typeof location !== 'undefined' && new URLSearchParams(location.search).get('villeUltra') !== '0';

export type TourStop = { id: string; role: string; label: string; center: { x: number; y: number }; angle: number; height: number; size: number; seed: number };
