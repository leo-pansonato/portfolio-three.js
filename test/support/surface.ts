import { SurfaceProbe } from "../../src/world/SurfaceProbe";

/** Mundo sem piso: o carro cai */
export const NO_SURFACE: SurfaceProbe = { sample: () => false };
