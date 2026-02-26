import { Helper } from "dxf";
import { interpolateBSpline } from "dxf/src/entityToPolyline.js";

/**
 * Returns all entity types found in the DXF for inspection/debugging.
 */
export function inspectDxf(text) {
  const helper = new Helper(text);
  const byType = {};
  const entities = helper.parsed?.entities ?? [];
  for (const e of entities) {
    const t = e.type ?? "UNKNOWN";
    if (!byType[t]) byType[t] = { count: 0, sample: e };
    byType[t].count++;
  }
  return byType;
}

/**
 * Parses a DXF string and returns an array of shape descriptors using the
 * dxf package's toPolylines() — handles spline interpolation properly.
 *
 * Returns: [{ type: "polyline", points: [[x,y], ...], closed: bool }]
 */
const INTERPOLATIONS_PER_SEGMENT = 10;

export function parseDxf(text) {
  const helper = new Helper(text);
  const entities = helper.parsed?.entities ?? [];

  const shapes = entities.flatMap((e) => {
    if (e.type === "SPLINE") {
      return splineToDescriptor(e);
    }
    if (e.type === "CIRCLE") {
      return [{ type: "circle", r: e.r, cx: e.x ?? 0, cy: e.y ?? 0 }];
    }
    if (e.type === "LWPOLYLINE" || e.type === "POLYLINE") {
      return lwPolylineToDescriptor(e);
    }
    return [];
  }).filter(Boolean);

  return JSON.parse(JSON.stringify(shapes));
}

function splineToDescriptor(e) {
  const raw = interpolateBSpline(
    e.controlPoints,
    e.degree,
    e.knots,
    INTERPOLATIONS_PER_SEGMENT,
    e.weights,
  );
  let points = raw.filter(([x, y]) => isFinite(x) && isFinite(y));
  if (points.length < 2) return [];

  const [x0, y0] = points[0];
  const [xl, yl] = points[points.length - 1];
  const selfClosed = Math.hypot(xl - x0, yl - y0) < 0.001;
  if (selfClosed) points = points.slice(0, -1);

  const closed = !!(e.closed || selfClosed);
  return [{ type: "polyline", points, closed }];
}

function lwPolylineToDescriptor(e) {
  if (!e.vertices?.length) return [];
  let points = e.vertices
    .map((v) => [v.x, v.y])
    .filter(([x, y]) => isFinite(x) && isFinite(y));
  if (points.length < 2) return [];

  const [x0, y0] = points[0];
  const [xl, yl] = points[points.length - 1];
  const selfClosed = Math.hypot(xl - x0, yl - y0) < 0.001;
  if (selfClosed) points = points.slice(0, -1);

  return [{ type: "polyline", points, closed: !!(e.closed || selfClosed) }];
}
