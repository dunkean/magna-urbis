/**
 * Shared roof mesh and height-sampler contracts. Called by the City 3D scene adapter and sibling mesh builders.
 * Reads/writes: Types only; no runtime state.
 */
import type { ArchitectureVolume } from '../../../../rust/bridge/urbanArchitecture';
import type { RoofOutline } from '../roofOutline';

type VolumeRoofMesh = ArchitectureVolume['roof_mesh'];

export type RoofMeshFace = VolumeRoofMesh['faces'][number] & { hiddenEdge?: number; lines?: RoofOutline; entrance?: true; /** Two values per corner: its place on the wall in metres of the house drawings (boundaryWalls.ts). */ chart?: number[] };
export type RoofMesh = VolumeRoofMesh & { faces: RoofMeshFace[] };

/** Ground sampler in metres (physical, before display exaggeration). */
export type City3dHeight = (x: number, y: number) => number;
