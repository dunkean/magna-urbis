/** Shared coast defaults, normalized by terrainSettings and the CPU/GPU/native bridges before passing profiles to Rust. */
export interface CoastProfile {
  width: number;
  variability: number;
  aspect?: number;
  /** How far a traced shore wanders off its trace (1): 0 keeps it, without a bay or islet of its own. */
  roughness?: number;
}
export const DEFAULT_COAST_PROFILE: CoastProfile = { width: 250, variability: 0.5 };
export function coastProfile(settings: { coastProfile?: Partial<CoastProfile> }): CoastProfile {
  const { aspect, roughness } = settings.coastProfile ?? {};
  return {
    width: settings.coastProfile?.width ?? DEFAULT_COAST_PROFILE.width,
    variability: settings.coastProfile?.variability ?? DEFAULT_COAST_PROFILE.variability,
    ...(aspect !== undefined && aspect !== 1 ? { aspect } : {}),
    ...(roughness !== undefined && roughness !== 1 ? { roughness } : {}),
  };
}
