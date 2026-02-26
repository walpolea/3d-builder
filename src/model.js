export default function main(replicad, svgString = null) {
  const { drawRoundedRectangle, drawCircle, draw, Sketch, addHolesInFace, Drawing } = replicad;

  if (svgString) {
    const drawings = svgToDrawings(svgString, draw);
    return drawings.flatMap((d) => generateFrameFromBlueprint(d, {}, Sketch, addHolesInFace));
  }

  return [
    drawCircle(90),
    drawCircle(50),
    drawRoundedRectangle(160, 100, 10),
  ].flatMap((shape) => generateFrame(shape));
}

// ─── SVG → replicad Drawing conversion ───────────────────────────────────────

function svgToDrawings(svgString, draw) {
  const widthMm = parseFloat(svgString.match(/width="([\d.]+)mm"/)?.[1]);
  const viewBoxW = parseFloat(svgString.match(/viewBox="[\d.]+ [\d.]+ ([\d.]+)/)?.[1]);
  const scale = (widthMm && viewBoxW) ? widthMm / viewBoxW : 1;

  const paths = [];
  const re = / d="([^"]+)"/g;
  let m;
  while ((m = re.exec(svgString)) !== null) paths.push(m[1]);

  return paths.map((d) => svgDToDrawing(d, scale, draw)).filter(Boolean);
}

function parseSVGPath(d) {
  if (!d) return [];
  const tokens = [];
  const re = /([MmLlHhVvCcSsQqTtAaZz])|([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)/g;
  let m;
  while ((m = re.exec(d)) !== null) {
    if (m[1]) tokens.push(m[1]);
    else tokens.push(parseFloat(m[2]));
  }

  const ARG_COUNT = {
    M:2, m:2, L:2, l:2, H:1, h:1, V:1, v:1,
    C:6, c:6, S:4, s:4, Q:4, q:4, T:2, t:2,
    A:7, a:7, Z:0, z:0,
  };

  const commands = [];
  let i = 0, cur = null;
  while (i < tokens.length) {
    const tok = tokens[i];
    if (typeof tok === 'string') {
      cur = tok; i++;
      if (cur === 'Z' || cur === 'z') { commands.push({ type: cur, args: [] }); cur = null; continue; }
    }
    if (!cur) { i++; continue; }
    const need = ARG_COUNT[cur];
    if (need === 0) continue;
    const args = [];
    while (args.length < need && i < tokens.length && typeof tokens[i] === 'number') args.push(tokens[i++]);
    if (args.length === need) commands.push({ type: cur, args });
    if (cur === 'M') cur = 'L';
    else if (cur === 'm') cur = 'l';
  }
  return commands;
}

function svgCommandsToBlueprints(commands, scale, draw) {
  let cx = 0, cy = 0, sx = 0, sy = 0;
  let pen = null;
  const blueprints = [];
  let lastType = null, lastCP = null;

  const pt = (x, y) => [x * scale, y * scale];

  function ensurePen() {
    if (!pen) { pen = draw(pt(cx, cy)); sx = cx; sy = cy; }
  }

  for (const { type, args } of commands) {
    switch (type) {
      case 'M':
        if (pen) { blueprints.push(pen.close()); }
        cx = args[0]; cy = args[1];
        sx = cx; sy = cy;
        pen = draw(pt(cx, cy));
        lastCP = null;
        break;
      case 'm':
        if (pen) { blueprints.push(pen.close()); }
        cx += args[0]; cy += args[1];
        sx = cx; sy = cy;
        pen = draw(pt(cx, cy));
        lastCP = null;
        break;

      case 'L': ensurePen(); cx = args[0]; cy = args[1]; pen.lineTo(pt(cx, cy)); lastCP = null; break;
      case 'l': ensurePen(); cx += args[0]; cy += args[1]; pen.lineTo(pt(cx, cy)); lastCP = null; break;
      case 'H': ensurePen(); cx = args[0]; pen.lineTo(pt(cx, cy)); lastCP = null; break;
      case 'h': ensurePen(); cx += args[0]; pen.lineTo(pt(cx, cy)); lastCP = null; break;
      case 'V': ensurePen(); cy = args[0]; pen.lineTo(pt(cx, cy)); lastCP = null; break;
      case 'v': ensurePen(); cy += args[0]; pen.lineTo(pt(cx, cy)); lastCP = null; break;

      case 'C': {
        ensurePen();
        const [x1, y1, x2, y2, x, y] = args;
        pen.cubicBezierCurveTo(pt(x, y), pt(x1, y1), pt(x2, y2));
        lastCP = [x2, y2]; cx = x; cy = y;
        break;
      }
      case 'c': {
        ensurePen();
        const [dx1, dy1, dx2, dy2, dx, dy] = args;
        pen.cubicBezierCurveTo(pt(cx+dx, cy+dy), pt(cx+dx1, cy+dy1), pt(cx+dx2, cy+dy2));
        lastCP = [cx+dx2, cy+dy2]; cx += dx; cy += dy;
        break;
      }

      case 'S': {
        ensurePen();
        let cp1x = cx, cp1y = cy;
        if (lastType && 'CcSs'.includes(lastType) && lastCP) { cp1x = 2*cx - lastCP[0]; cp1y = 2*cy - lastCP[1]; }
        const [x2, y2, x, y] = args;
        pen.cubicBezierCurveTo(pt(x, y), pt(cp1x, cp1y), pt(x2, y2));
        lastCP = [x2, y2]; cx = x; cy = y;
        break;
      }
      case 's': {
        ensurePen();
        let cp1x = cx, cp1y = cy;
        if (lastType && 'CcSs'.includes(lastType) && lastCP) { cp1x = 2*cx - lastCP[0]; cp1y = 2*cy - lastCP[1]; }
        const [dx2, dy2, dx, dy] = args;
        pen.cubicBezierCurveTo(pt(cx+dx, cy+dy), pt(cp1x, cp1y), pt(cx+dx2, cy+dy2));
        lastCP = [cx+dx2, cy+dy2]; cx += dx; cy += dy;
        break;
      }

      case 'Q': {
        ensurePen();
        const [qx, qy, x, y] = args;
        pen.quadraticBezierCurveTo(pt(x, y), pt(qx, qy));
        lastCP = [qx, qy]; cx = x; cy = y;
        break;
      }
      case 'q': {
        ensurePen();
        const [dqx, dqy, dx, dy] = args;
        pen.quadraticBezierCurveTo(pt(cx+dx, cy+dy), pt(cx+dqx, cy+dqy));
        lastCP = [cx+dqx, cy+dqy]; cx += dx; cy += dy;
        break;
      }

      case 'A': {
        ensurePen();
        const [rx, ry, rot, largeArc, sweep, x, y] = args;
        rx === 0 || ry === 0
          ? pen.lineTo(pt(x, y))
          : pen.ellipseTo(pt(x, y), rx * scale, ry * scale, rot, !!largeArc, !!sweep);
        cx = x; cy = y; lastCP = null;
        break;
      }
      case 'a': {
        ensurePen();
        const [rx, ry, rot, largeArc, sweep, dx, dy] = args;
        rx === 0 || ry === 0
          ? pen.lineTo(pt(cx+dx, cy+dy))
          : pen.ellipseTo(pt(cx+dx, cy+dy), rx * scale, ry * scale, rot, !!largeArc, !!sweep);
        cx += dx; cy += dy; lastCP = null;
        break;
      }

      case 'Z':
      case 'z':
        if (pen) { blueprints.push(pen.close()); }
        cx = sx; cy = sy; pen = null; lastCP = null;
        break;
    }
    lastType = type;
  }

  if (pen) { blueprints.push(pen.close()); }
  return blueprints;
}

function svgDToDrawing(d, scale, draw) {
  const commands = parseSVGPath(d);
  if (commands.length === 0) return null;
  const results = svgCommandsToBlueprints(commands, scale, draw);
  if (results.length === 0) return null;
  // pen.close() returns a Drawing wrapping a Blueprint
  const drawing = results[0];
  const inner = drawing?.innerShape;
  if (!inner) return null;
  // Return Blueprint directly so bp.sketchOnPlane() works
  if (inner.curves) return inner;       // Blueprint
  if (inner.blueprints?.length) return inner.blueprints[0]; // Blueprints → first
  return inner;
}

// ─── Frame geometry ───────────────────────────────────────────────────────────

const FRAME_DEFAULTS = {
  edgeThickness: 1.8,
  frontThickness: 7,
  frameHeight: 12,
  frontHeight: 1.8,
  meshOffset: 0.7,
  meshThickness: 1.8,
};

function generateFrameFromBlueprint(bp, options = {}, Sketch, addHolesInFace) {
  const {
    edgeThickness, frontThickness, frameHeight,
    frontHeight, meshOffset, meshThickness,
  } = { ...FRAME_DEFAULTS, ...options };

  const baseFace = bp.sketchOnPlane('XY').face();

  // offset2D deletes its source wire, so clone before each call
  const w0 = baseFace.outerWire();
  const edgeWire  = w0.clone().offset2D(edgeThickness);
  const innerWire = w0.clone().offset2D(-(frontThickness - edgeThickness));
  const meshWire  = w0.clone().offset2D(-meshOffset);

  // Outer frame ring: edge-outset solid minus original-shape solid
  const outerSolid = new Sketch(edgeWire).extrude(frameHeight + frontHeight);
  const holeSolid  = new Sketch(w0.clone()).extrude(frameHeight + frontHeight);
  const frameRing  = outerSolid.cut(holeSolid);

  // Front lip: original solid minus front-inset solid
  const frontBase  = new Sketch(w0.clone()).extrude(frontHeight);
  const frontHole  = new Sketch(innerWire).extrude(frontHeight);
  const frontLip   = frontBase.cut(frontHole);

  // Mesh backing
  const backing = new Sketch(meshWire).extrude(meshThickness);

  return [frameRing.fuse(frontLip), backing];
}

function generateFrame(frameOutline, options = {}) {
  const {
    edgeThickness, frontThickness, frameHeight,
    frontHeight, meshOffset, meshThickness,
  } = { ...FRAME_DEFAULTS, ...options };

  console.log(frameOutline.innerShape);

  const outerOutline = frameOutline.offset(edgeThickness);

  // let innerOutline;
  let innerOffset = frontThickness - edgeThickness;
  // while (innerOffset >= edgeThickness) {
  //   try {
  //     innerOutline = frameOutline.offset(-innerOffset);
  //     break;
  //   } catch {
  //     innerOffset = parseFloat((innerOffset * 0.6).toFixed(4));
  //   }
  // }
  // if (!innerOutline) throw new Error("Could not compute inner offset — shape may be too complex or too small.");

  const innerOutline = frameOutline.offset(-1 * innerOffset);

  //log all of inner outliine props
  for (const prop of Object.keys(innerOutline.innerShape)) {
    console.log(prop, innerOutline.innerShape[prop]);
  }
  // const meshOutline = frameOutline.offset(meshOffset);

  const frameEdge = outerOutline.cut(frameOutline);
  const frameFront = frameOutline.cut(innerOutline);

  const frameEdge3D = frameEdge.sketchOnPlane().extrude(frameHeight + frontHeight);
  const frameFront3D = frameFront.sketchOnPlane().extrude(frontHeight);
  const frame = frameEdge3D.fuse(frameFront3D);
  // const backing = meshOutline.sketchOnPlane().extrude(meshThickness);

  return [frame];
}
