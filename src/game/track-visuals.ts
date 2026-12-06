export interface VisualTrackSample {
  x: number;
  z: number;
  angle: number;
}

export interface TrackVisualWidths {
  radius: number;
  turn: number;
  positiveRoadHalf: number;
  negativeRoadHalf: number;
  positiveCurbWidth: number;
  negativeCurbWidth: number;
}

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

/**
 * Returns render-only edge widths for a sampled track point. Tight inside
 * offsets are pulled in so their road and curb strips cannot fold over the
 * centerline; the simulated track and its racing line are not changed.
 */
export function trackVisualWidths(
  before: VisualTrackSample,
  current: VisualTrackSample,
  after: VisualTrackSample,
  baseHalfWidth = 7.5,
): TrackVisualWidths {
  const angleDelta = Math.atan2(
    Math.sin(after.angle - before.angle),
    Math.cos(after.angle - before.angle),
  );
  const chord = Math.hypot(after.x - before.x, after.z - before.z);
  const radius = Math.abs(angleDelta) > 1e-7 ? chord / Math.abs(angleDelta) : Infinity;
  const turn = Math.sign(angleDelta);

  // At normal bends the original road and curb dimensions remain intact.
  // In the tight south hook both sides taper together, preserving the centerline
  // while keeping the inner offset safely inside the curve's local radius.
  const roadHalf = Math.min(baseHalfWidth, Math.max(1.2, radius - 1.5));
  const curbWidth = Math.max(0.16, Math.min(0.9, radius - roadHalf - 0.45));

  return {
    radius,
    turn,
    positiveRoadHalf: roadHalf,
    negativeRoadHalf: roadHalf,
    positiveCurbWidth: curbWidth,
    negativeCurbWidth: curbWidth,
  };
}
