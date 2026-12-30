// Opt-in for this tab only. Never change a saved map or the browser's quality preference.
export const ultraTown = import.meta.env.VITE_ATELIER_PILOT === '1' && typeof location !== 'undefined' && new URLSearchParams(location.search).get('villeUltra') === '1';

export type TourStop = { id: string; role: string; label: string; center: { x: number; y: number }; angle: number; height: number; size: number; seed: number };
