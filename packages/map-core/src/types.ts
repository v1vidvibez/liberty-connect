import { z } from 'zod';

export const WorldCoordSchema = z.object({
  x: z.number().finite(),
  z: z.number().finite(),
});
export type WorldCoord = z.infer<typeof WorldCoordSchema>;

export const MapPixelSchema = z.object({
  u: z.number().finite(),
  v: z.number().finite(),
});
export type MapPixel = z.infer<typeof MapPixelSchema>;

export const HandednessSchema = z.union([z.literal(1), z.literal(-1)]);
export type Handedness = z.infer<typeof HandednessSchema>;

export const GuideLandmarkSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  category: z.string().min(1),
  map: MapPixelSchema,
  postal: z.string().optional(),
  street: z.string().optional(),
});
export type GuideLandmark = z.infer<typeof GuideLandmarkSchema>;

export const GuideAnchorEntrySchema = z.object({
  street: z.string().min(1),
  postal: z.string().min(1),
  map: MapPixelSchema,
});
export type GuideAnchorEntry = z.infer<typeof GuideAnchorEntrySchema>;

export const RoadNodeSchema = z.object({
  id: z.string().min(1),
  map: MapPixelSchema,
  label: z.string().optional(),
});
export type RoadNode = z.infer<typeof RoadNodeSchema>;

export const RoadEdgeSchema = z.object({
  from: z.string().min(1),
  to: z.string().min(1),
  roadName: z.string().min(1),
  bidirectional: z.boolean().default(true),
  speedWeight: z.number().positive().default(1),
});
export type RoadEdge = z.infer<typeof RoadEdgeSchema>;

export const MapGuideSchema = z.object({
  version: z.number().int().positive(),
  name: z.string().min(1),
  width: z.number().positive(),
  height: z.number().positive(),
  expectedHandedness: HandednessSchema,
  plausibleScaleRange: z.object({
    min: z.number().positive(),
    max: z.number().positive(),
  }),
  landmarks: z.array(GuideLandmarkSchema),
  streets: z.array(z.string().min(1)),
  postals: z.array(z.string().min(1)),
  anchorEntries: z.array(GuideAnchorEntrySchema),
  roadGraph: z.object({
    nodes: z.array(RoadNodeSchema),
    edges: z.array(RoadEdgeSchema),
  }),
});
export type MapGuide = z.infer<typeof MapGuideSchema>;

export const CalibrationAnchorSchema = z.object({
  street: z.string().min(1),
  postal: z.string().min(1),
  world: WorldCoordSchema,
  map: MapPixelSchema,
  observedAt: z.number().int().positive(),
});
export type CalibrationAnchor = z.infer<typeof CalibrationAnchorSchema>;

export const VerifiedCalibrationSchema = z.object({
  version: z.literal(1),
  source: z.literal('auto-anchor'),
  handedness: HandednessSchema,
  params: z.object({
    a: z.number().finite(),
    b: z.number().finite(),
    tu: z.number().finite(),
    tv: z.number().finite(),
  }),
  sampleCount: z.number().int().min(3),
  rmsResidualPx: z.number().finite().nonnegative(),
  maxResidualPx: z.number().finite().nonnegative(),
  scalePxPerWorld: z.number().finite().positive(),
  verifiedAt: z.number().int().positive(),
});
export type VerifiedCalibration = z.infer<typeof VerifiedCalibrationSchema>;
