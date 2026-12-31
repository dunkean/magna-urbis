import type { World } from '../gen/types';
import type { RoadOverrides } from './roadOverrides';

type RoadMap = Pick<World, 'seed' | 'mapSize'>;

/** Match the displayed map, even while the next seed is pending. Town rerolls keep the same world seed. */
export const roadMap = (world: RoadMap): string => `${world.seed}:${Math.round(world.mapSize)}`;

/** A hand-drawn road, the roads it splits, its urban sections and boundary entries are one transaction. */
export const localRoadEdits = (world: RoadMap, edits?: RoadOverrides): RoadOverrides | undefined => (edits?.on === undefined || edits.on === roadMap(world) ? edits : undefined);
