export default function main(replicad, { spec = null, svgPaths = null, opCache = null, opHash = null } = {}) {
  const { drawRoundedRectangle, drawCircle, draw, Sketch } = replicad;

  const resolvedSpec = spec ?? { shapes: {}, operations: [] };

  // Build the shape registry: id → Blueprint
  const shapeRegistry = buildShapeRegistry(resolvedSpec.shapes, { drawCircle, drawRoundedRectangle, draw }, svgPaths);

  // Execute operations, collect output solids
  return executeOperations(resolvedSpec.operations, shapeRegistry, Sketch, opCache, opHash);
}

// ─── Shape registry ───────────────────────────────────────────────────────────

function buildShapeRegistry(shapeDefs, { drawCircle, drawRoundedRectangle, draw }, svgPaths) {
  const registry = {};
  for (const [id, def] of Object.entries(shapeDefs)) {
    const shape = resolveShape(def, { drawCircle, drawRoundedRectangle, draw }, svgPaths);
    // Attach a stable hash derived from the shape definition so ops can detect input changes.
    shape._specHash = JSON.stringify(def) + (def.type === 'svg' && svgPaths?.[def.pathIndex]
      ? '|' + svgPaths[def.pathIndex].d
      : '');
    registry[id] = shape;
  }
  return registry;
}

function resolveShape(def, { drawCircle, drawRoundedRectangle, draw }, svgPaths) {
  switch (def.type) {
    case 'circle':
      return drawingToBlueprint(drawCircle(def.radius));
    case 'rect':
      return drawingToBlueprint(drawRoundedRectangle(def.width, def.height, def.radius ?? 0));
    case 'svg': {
      if (!svgPaths || svgPaths[def.pathIndex] == null)
        throw new Error(`SVG path index ${def.pathIndex} not available`);
      return svgDToBlueprint(svgPaths[def.pathIndex].d, svgPaths[def.pathIndex].scale, draw);
    }
    default:
      throw new Error(`Unknown shape type: "${def.type}"`);
  }
}

function drawingToBlueprint(drawing) {
  const inner = drawing?.innerShape;
  if (!inner) throw new Error('Shape produced no geometry');
  if (inner.curves) return inner;
  if (inner.blueprints?.length) return inner.blueprints[0];
  return inner;
}

// ─── Operation executor ───────────────────────────────────────────────────────

function executeOperations(operations, shapeRegistry, Sketch, opCache, computeHash) {
  // registry holds both Blueprints (shapes) and Solids (op results)
  const reg = { ...shapeRegistry };
  // per-run hash for each id (shapes use _specHash, ops use computed hash)
  const hashes = {};
  for (const [id, shape] of Object.entries(shapeRegistry)) {
    hashes[id] = shape._specHash ?? id;
  }

  // track which ids are consumed as inputs — unconsumed outputs become the return value
  const consumed = new Set();

  for (const op of operations) {
    // Collect the hashes of all inputs this op depends on
    const inputIds = inputsForOp(op);
    const inputHashes = inputIds.map((id) => hashes[id] ?? id);
    const hash = computeHash ? computeHash(op, inputHashes) : null;

    if (hash && opCache && opCache.has(hash)) {
      // Cache hit — reuse the previously computed solid
      reg[op.id] = opCache.get(hash);
      hashes[op.id] = hash;
      markConsumed(op, consumed);
      continue;
    }

    let result;
    switch (op.type) {
      case 'cut': {
        const outer = reg[op.outer];
        const inner = reg[op.inner];
        if (!outer || !inner) throw new Error(`cut "${op.id}": missing shape "${op.outer}" or "${op.inner}"`);
        result = cutBlueprints(outer, inner);
        break;
      }
      case 'extrude': {
        const shape = reg[op.shape];
        if (!shape) throw new Error(`extrude "${op.id}": missing shape "${op.shape}"`);
        result = extrudeShape(shape, op.height, op.zOffset ?? 0, Sketch);
        break;
      }
      case 'fuse': {
        const solids = op.parts.map((pid) => {
          if (!reg[pid]) throw new Error(`fuse "${op.id}": missing part "${pid}"`);
          return reg[pid];
        });
        result = solids.reduce((acc, s) => acc.fuse(s));
        break;
      }
      case 'scale': {
        const src = reg[op.shape];
        if (!src) throw new Error(`scale "${op.id}": missing shape "${op.shape}"`);
        result = scaleBlueprint(src, op.factor ?? 1);
        break;
      }
      default:
        throw new Error(`Unknown operation type: "${op.type}"`);
    }

    reg[op.id] = result;
    hashes[op.id] = hash;
    if (hash && opCache) opCache.set(hash, result);
    markConsumed(op, consumed);
  }

  // Return all operation outputs that were never consumed by another op
  return operations
    .filter((op) => !consumed.has(op.id))
    .map((op) => ({ shape: reg[op.id], name: op.id }));
}

function inputsForOp(op) {
  switch (op.type) {
    case 'cut':    return [op.outer, op.inner];
    case 'extrude': return [op.shape];
    case 'fuse':   return [...op.parts];
    case 'scale':  return [op.shape];
    default:       return [];
  }
}

function markConsumed(op, consumed) {
  for (const id of inputsForOp(op)) consumed.add(id);
}

// ─── Core geometric operations ────────────────────────────────────────────────

function cutBlueprints(outerBp, innerBp) {
  // Defer the actual boolean until extrude, so height is known
  return { _cut: true, outerBp, innerBp };
}

function scaleBlueprint(shape, factor) {
  if (shape._cut) {
    return { _cut: true, outerBp: shape.outerBp.scale(factor), innerBp: shape.innerBp.scale(factor) };
  }
  return shape.scale(factor);
}

function extrudeShape(shape, height, zOffset, Sketch) {
  const translation = zOffset ? [0, 0, zOffset] : null;

  let solid;
  if (shape._cut) {
    // Annular extrusion: outer minus inner
    const outerSolid = blueprintToSolid(shape.outerBp, height, Sketch);
    const innerSolid = blueprintToSolid(shape.innerBp, height, Sketch);
    solid = outerSolid.cut(innerSolid);
  } else {
    solid = blueprintToSolid(shape, height, Sketch);
  }

  return translation ? solid.translate(translation) : solid;
}

function blueprintToSolid(bp, height, Sketch) {
  const wire = bp.sketchOnPlane('XY').wire;
  return new Sketch(wire).extrude(height);
}

// ─── SVG → Blueprint ─────────────────────────────────────────────────────────

function svgDToBlueprint(d, scale, draw) {
  const commands = parseSVGPath(d);
  if (commands.length === 0) return null;
  const results = svgCommandsToDrawings(commands, scale, draw);
  if (results.length === 0) return null;
  return drawingToBlueprint(results[0]);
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

  const ARG_COUNT = { M:2,m:2,L:2,l:2,H:1,h:1,V:1,v:1,C:6,c:6,S:4,s:4,Q:4,q:4,T:2,t:2,A:7,a:7,Z:0,z:0 };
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

function svgCommandsToDrawings(commands, scale, draw) {
  let cx = 0, cy = 0, sx = 0, sy = 0;
  let pen = null;
  const drawings = [];
  let lastType = null, lastCP = null;

  const pt = (x, y) => [x * scale, y * scale];
  function ensurePen() {
    if (!pen) { pen = draw(pt(cx, cy)); sx = cx; sy = cy; }
  }

  for (const { type, args } of commands) {
    switch (type) {
      case 'M': if (pen) drawings.push(pen.close()); cx=args[0]; cy=args[1]; sx=cx; sy=cy; pen=draw(pt(cx,cy)); lastCP=null; break;
      case 'm': if (pen) drawings.push(pen.close()); cx+=args[0]; cy+=args[1]; sx=cx; sy=cy; pen=draw(pt(cx,cy)); lastCP=null; break;
      case 'L': { const nx=args[0],ny=args[1]; if(Math.abs(nx-cx)>1e-6||Math.abs(ny-cy)>1e-6){ensurePen();pen.lineTo(pt(nx,ny));} cx=nx; cy=ny; lastCP=null; break; }
      case 'l': { const nx=cx+args[0],ny=cy+args[1]; if(Math.abs(args[0])>1e-6||Math.abs(args[1])>1e-6){ensurePen();pen.lineTo(pt(nx,ny));} cx=nx; cy=ny; lastCP=null; break; }
      case 'H': { const nx=args[0]; if(Math.abs(nx-cx)>1e-6){ensurePen();pen.lineTo(pt(nx,cy));} cx=nx; lastCP=null; break; }
      case 'h': { if(Math.abs(args[0])>1e-6){ensurePen();pen.lineTo(pt(cx+args[0],cy));} cx+=args[0]; lastCP=null; break; }
      case 'V': { const ny=args[0]; if(Math.abs(ny-cy)>1e-6){ensurePen();pen.lineTo(pt(cx,ny));} cy=ny; lastCP=null; break; }
      case 'v': { if(Math.abs(args[0])>1e-6){ensurePen();pen.lineTo(pt(cx,cy+args[0]));} cy+=args[0]; lastCP=null; break; }
      case 'C': { ensurePen(); const [x1,y1,x2,y2,x,y]=args; pen.cubicBezierCurveTo(pt(x,y),pt(x1,y1),pt(x2,y2)); lastCP=[x2,y2]; cx=x; cy=y; break; }
      case 'c': { ensurePen(); const [dx1,dy1,dx2,dy2,dx,dy]=args; pen.cubicBezierCurveTo(pt(cx+dx,cy+dy),pt(cx+dx1,cy+dy1),pt(cx+dx2,cy+dy2)); lastCP=[cx+dx2,cy+dy2]; cx+=dx; cy+=dy; break; }
      case 'S': { ensurePen(); let cp1x=cx,cp1y=cy; if(lastType&&'CcSs'.includes(lastType)&&lastCP){cp1x=2*cx-lastCP[0];cp1y=2*cy-lastCP[1];} const [x2,y2,x,y]=args; pen.cubicBezierCurveTo(pt(x,y),pt(cp1x,cp1y),pt(x2,y2)); lastCP=[x2,y2]; cx=x; cy=y; break; }
      case 's': { ensurePen(); let cp1x=cx,cp1y=cy; if(lastType&&'CcSs'.includes(lastType)&&lastCP){cp1x=2*cx-lastCP[0];cp1y=2*cy-lastCP[1];} const [dx2,dy2,dx,dy]=args; pen.cubicBezierCurveTo(pt(cx+dx,cy+dy),pt(cp1x,cp1y),pt(cx+dx2,cy+dy2)); lastCP=[cx+dx2,cy+dy2]; cx+=dx; cy+=dy; break; }
      case 'Q': { ensurePen(); const [qx,qy,x,y]=args; pen.quadraticBezierCurveTo(pt(x,y),pt(qx,qy)); lastCP=[qx,qy]; cx=x; cy=y; break; }
      case 'q': { ensurePen(); const [dqx,dqy,dx,dy]=args; pen.quadraticBezierCurveTo(pt(cx+dx,cy+dy),pt(cx+dqx,cy+dqy)); lastCP=[cx+dqx,cy+dqy]; cx+=dx; cy+=dy; break; }
      case 'A': { ensurePen(); const [rx,ry,rot,largeArc,sweep,x,y]=args; rx===0||ry===0?pen.lineTo(pt(x,y)):pen.ellipseTo(pt(x,y),rx*scale,ry*scale,rot,!!largeArc,!!sweep); cx=x; cy=y; lastCP=null; break; }
      case 'a': { ensurePen(); const [rx,ry,rot,largeArc,sweep,dx,dy]=args; rx===0||ry===0?pen.lineTo(pt(cx+dx,cy+dy)):pen.ellipseTo(pt(cx+dx,cy+dy),rx*scale,ry*scale,rot,!!largeArc,!!sweep); cx+=dx; cy+=dy; lastCP=null; break; }
      case 'Z': case 'z': if (pen) drawings.push(pen.close()); cx=sx; cy=sy; pen=null; lastCP=null; break;
    }
    lastType = type;
  }
  if (pen) drawings.push(pen.close());
  return drawings;
}
