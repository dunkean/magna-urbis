/** V1 Canvas town entry point. */
export type { Box, CityBlock, CityBuilding, CityBuildings, CityLayers, CityLod, CityPalette, CityParcel, CityPick, CityRoofs, CityScene, CityView } from './city/model/contract';
export { SpatialBins, shapeBox } from './city/model/geometry';
export { DISTRICT_ROLES, districtRoleLabel } from './city/model/roles';
export { buildCityScene, cityGroundSubjects } from './city/model/scene';
export { buildCityBuildings, cityBuildingBins, cityBuildingCulture, cityBuildingLink, citySnowAltitudes } from './city/model/buildings';
export { pickCity } from './city/model/pick';
export { CITY_LOD_LIMITS, districtRoleKey, roleFamily, selectCityLod } from './city/look';
export type { CityDrawOptions, CityFrameStats } from './city/canvas/contract';
export { drawCity, drawCitySteps } from './city/canvas/town';
export { drawRoofedBuildings } from './roofPlanInk';
