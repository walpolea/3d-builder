export default function main(replicad, { spec = null, svgPaths = null, opCache = null, opHash = null, onProgress = null, shouldCancel = null } = {}) {
  const { drawRoundedRectangle, drawCircle, draw, Sketch, organiseBlueprints, compoundShapes: replicadCompoundShapes } = replicad;

  const resolvedSpec = spec ?? { shapes: {}, operations: [] };

  // Build the shape registry: id → Blueprint
  const shapeRegistry = buildShapeRegistry(resolvedSpec.shapes, { drawCircle, drawRoundedRectangle, draw, organiseBlueprints }, svgPaths);

  // Execute operations, collect output solids
  return executeOperations(resolvedSpec.operations, shapeRegistry, Sketch, opCache, opHash, { organiseBlueprints, replicadCompoundShapes, onProgress, shouldCancel });
}

// ─── Shape registry ───────────────────────────────────────────────────────────

function buildShapeRegistry(shapeDefs, { drawCircle, drawRoundedRectangle, draw, organiseBlueprints }, svgPaths) {
  const registry = {};
  for (const [id, def] of Object.entries(shapeDefs)) {
    const shape = resolveShape(def, { drawCircle, drawRoundedRectangle, draw, organiseBlueprints }, svgPaths);
    // Attach a stable hash derived from the shape definition so ops can detect input changes.
    shape._specHash = JSON.stringify(def) + (def.type === 'svg' && svgPaths?.[def.pathIndex]
      ? '|' + svgPaths[def.pathIndex].d
      : '');
    registry[id] = shape;
  }
  return registry;
}

function resolveShape(def, { drawCircle, drawRoundedRectangle, draw, organiseBlueprints }, svgPaths) {
  switch (def.type) {
    case 'circle':
      return drawCircle(def.radius);
    case 'rect':
      return drawRoundedRectangle(def.width, def.height, def.radius ?? 0);
    case 'svg': {
      if (!svgPaths || svgPaths[def.pathIndex] == null)
        throw new Error(`SVG path index ${def.pathIndex} not available`);
      return svgDToBlueprint(svgPaths[def.pathIndex].d, svgPaths[def.pathIndex].scale, draw, organiseBlueprints);
    }
    default:
      throw new Error(`Unknown shape type: "${def.type}"`);
  }
}

function drawingToBlueprint(drawing) {
  if (!drawing) throw new Error('Shape produced no geometry');
  // Drawing has a .blueprint getter; Blueprint/Blueprints are already usable directly
  return typeof drawing.blueprint !== 'undefined' ? drawing.blueprint : drawing;
}

// ─── Operation executor ───────────────────────────────────────────────────────

function executeOperations(operations, shapeRegistry, Sketch, opCache, computeHash, { organiseBlueprints, replicadCompoundShapes, onProgress, shouldCancel } = {}) {
  // registry holds both Blueprints (shapes) and Solids (op results)
  const reg = { ...shapeRegistry };
  // group id → constituent part ids, so fuse can expand them
  const groupMembers = {};
  // per-run hash for each id (shapes use _specHash, ops use computed hash)
  const hashes = {};
  for (const [id, shape] of Object.entries(shapeRegistry)) {
    hashes[id] = shape._specHash ?? id;
  }

  // track which ids are consumed as inputs — unconsumed outputs become the return value
  const consumed = new Set();

  const totalOps = operations.length;
  let stepNum = 0;
  for (const op of operations) {
    stepNum++;
    if (shouldCancel?.()) throw Object.assign(new Error('cancelled'), { cancelled: true });
    onProgress?.({ step: stepNum, total: totalOps, type: op.type, id: op.id });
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
        // Expand any group ids into their constituent parts
        const expandParts = (ids) => ids.flatMap((pid) =>
          groupMembers[pid] ? expandParts(groupMembers[pid]) : [pid]
        );
        // Also flatten any array-valued entries (multi-subpath extrusions)
        const namedSolids = expandParts(normParts(op.parts)).flatMap((pid) => {
          if (!reg[pid]) throw new Error(`fuse "${op.id}": missing part "${pid}"`);
          const v = reg[pid];
          return Array.isArray(v)
            ? v.map((s, i) => ({ name: `${pid}[${i}]`, solid: s.clone() }))
            : [{ name: pid, solid: v.clone() }];
        });
        console.log(`[fuse "${op.id}"] ${namedSolids.length} parts: ${namedSolids.map(n => n.name).join(', ')}`);
        result = namedSolids.reduce((acc, { name, solid }, i) => {
          if (i === 0) return solid;
          console.log(`[fuse "${op.id}"] step ${i}/${namedSolids.length - 1}: + ${name}`);
          try {
            return acc.fuse(solid);
          } catch (e) {
            console.warn(`[fuse "${op.id}"] step ${i}: FAILED fusing "${name}" — skipped`, e);
            return acc;
          }
        }, null);
        break;
      }
      case 'group': {
        // Flatten array-valued entries (multi-subpath extrusions)
        const parts = normParts(op.parts).flatMap((pid) => {
          if (!reg[pid]) throw new Error(`group "${op.id}": missing part "${pid}"`);
          const v = reg[pid];
          return Array.isArray(v) ? v : [v];
        });
        const allSolids = parts.every(isSolid);
        const allBlueprints = parts.every((p) => !isSolid(p));
        if (allSolids) {
          result = replicadCompoundShapes(parts.map((p) => p.clone()));
          groupMembers[op.id] = normParts(op.parts);
        } else if (allBlueprints) {
          result = organiseBlueprints(parts.map((p) => p.clone ? p.clone() : p));
        } else {
          throw new Error(`group "${op.id}": cannot mix blueprints and solids`);
        }
        break;
      }
      case 'offset': {
        const src = reg[op.shape];
        if (!src) throw new Error(`offset "${op.id}": missing shape "${op.shape}"`);
        if (isSolid(src)) throw new Error(`offset "${op.id}": only works on 2D blueprints, not solids`);
        result = offsetBlueprint(src, op.distance ?? 1);
        break;
      }
      case 'scale': {
        const src = reg[op.shape];
        if (!src) throw new Error(`scale "${op.id}": missing shape "${op.shape}"`);
        result = scaleBlueprint(src, op.factor ?? 1);
        break;
      }
      case 'duplicate': {
        const src = reg[op.shape];
        if (!src) throw new Error(`duplicate "${op.id}": missing shape "${op.shape}"`);
        result = applyToEach(src, (s) => s.clone());
        break;
      }
      case 'translate': {
        const src = reg[op.shape];
        if (!src) throw new Error(`translate "${op.id}": missing shape "${op.shape}"`);
        result = applyToEach(src, (s) => { assertSolid(s, 'translate', op.id); return s.clone().translate([op.x ?? 0, op.y ?? 0, op.z ?? 0]); });
        break;
      }
      case 'rotate': {
        const src = reg[op.shape];
        if (!src) throw new Error(`rotate "${op.id}": missing shape "${op.shape}"`);
        const center = [op.cx ?? 0, op.cy ?? 0, op.cz ?? 0];
        const axis   = [op.ax ?? 0, op.ay ?? 0, op.az ?? 1];
        result = applyToEach(src, (s) => { assertSolid(s, 'rotate', op.id); return s.clone().rotate(op.angle ?? 0, center, axis); });
        break;
      }
      case 'mirror': {
        const src = reg[op.shape];
        if (!src) throw new Error(`mirror "${op.id}": missing shape "${op.shape}"`);
        result = applyToEach(src, (s) => { assertSolid(s, 'mirror', op.id); return s.clone().mirror(op.plane ?? 'XZ'); });
        break;
      }
      case 'shell': {
        const src = reg[op.shape];
        if (!src) throw new Error(`shell "${op.id}": missing shape "${op.shape}"`);
        result = applyToEach(src, (s) => { assertSolid(s, 'shell', op.id); return s.clone().shell(op.thickness ?? 1); });
        break;
      }
      case 'fillet': {
        const src = reg[op.shape];
        if (!src) throw new Error(`fillet "${op.id}": missing shape "${op.shape}"`);
        result = applyToEach(src, (s) => {
          assertSolid(s, 'fillet', op.id);
          const edgeFilter = buildEdgeFilter(s, op.filter);
          return edgeFilter ? s.clone().fillet(op.radius ?? 1, edgeFilter) : s.clone().fillet(op.radius ?? 1);
        });
        break;
      }
      case 'chamfer': {
        const src = reg[op.shape];
        if (!src) throw new Error(`chamfer "${op.id}": missing shape "${op.shape}"`);
        result = applyToEach(src, (s) => {
          assertSolid(s, 'chamfer', op.id);
          const edgeFilter = buildEdgeFilter(s, op.filter);
          return edgeFilter ? s.clone().chamfer(op.distance ?? 1, edgeFilter) : s.clone().chamfer(op.distance ?? 1);
        });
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

  // Build final output: last op to write each id wins, exclude ids consumed by a *different* op
  const lastWriterForId = new Map();
  for (const op of operations) {
    lastWriterForId.set(op.id, op);
  }

  const seen = new Set();
  const results = [];
  for (let i = operations.length - 1; i >= 0; i--) {
    const op = operations[i];
    if (seen.has(op.id)) continue;
    seen.add(op.id);
    // Skip if consumed by a *different* op (not by itself)
    if (consumed.has(op.id) && !inputsForOp(op).includes(op.id)) continue;
    // Only include if this op is the last writer for this id
    if (lastWriterForId.get(op.id) !== op) continue;
    results.unshift({ shape: reg[op.id], name: op.id });
  }
  return results;
}

function inputsForOp(op) {
  switch (op.type) {
    case 'cut':       return [op.outer, op.inner];
    case 'extrude':   return [op.shape];
    case 'fuse':      return normParts(op.parts);
    case 'group':     return normParts(op.parts);
    case 'offset':    return [op.shape];
    case 'scale':     return [op.shape];
    case 'duplicate': return [op.shape];
    case 'translate': return [op.shape];
    case 'rotate':    return [op.shape];
    case 'mirror':    return [op.shape];
    case 'shell':     return [op.shape];
    case 'fillet':    return [op.shape];
    case 'chamfer':   return [op.shape];
    default:          return [];
  }
}

function markConsumed(op, consumed) {
  if (op.type === 'duplicate') return; // source is intentionally kept alive
  for (const id of inputsForOp(op)) consumed.add(id);
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function buildEdgeFilter(solid, filter) {
  if (!filter || filter === 'all') return null;
  if (filter === 'vertical')   return (e) => e.inDirection([0, 0, 1]);
  if (filter === 'horizontal') return (e) => e.inDirection([1, 0, 0]);

  // Compute real extreme coordinates from face bounding box centers
  // (avoids the small padding OCC adds to Bnd_Box which shifts zMax/zMin)
  const faceCenters = solid.faces.map((f) => f.boundingBox.center);
  const zVals = faceCenters.map(([,, z]) => z);
  const xVals = faceCenters.map(([x]) => x);
  const yVals = faceCenters.map(([, y]) => y);
  const realZMax = Math.max(...zVals);
  const realZMin = Math.min(...zVals);
  const realXMin = Math.min(...xVals);
  const realXMax = Math.max(...xVals);
  const realYMin = Math.min(...yVals);
  const realYMax = Math.max(...yVals);

  const filters = {
    top:    (e) => e.inPlane('XY', realZMax),
    bottom: (e) => e.inPlane('XY', realZMin),
    front:  (e) => e.inPlane('XZ', realYMin),
    back:   (e) => e.inPlane('XZ', realYMax),
    left:   (e) => e.inPlane('YZ', realXMin),
    right:  (e) => e.inPlane('YZ', realXMax),
  };
  if (filter in filters) return filters[filter];

  // z:15 — edges in the XY plane at a specific Z value
  const zMatch = filter.match(/^z:([+-]?\d*\.?\d+)$/);
  if (zMatch) {
    const z = parseFloat(zMatch[1]);
    return (e) => e.inPlane('XY', z);
  }

  return null;
}

// Reduces an array with a binary function using a balanced tree strategy,
// cutting the serial operation depth from O(N) to O(log N).
function treeReduce(items, fn) {
  if (items.length === 0) throw new Error('treeReduce: empty array');
  let arr = items;
  while (arr.length > 1) {
    const next = [];
    for (let i = 0; i < arr.length; i += 2) {
      next.push(i + 1 < arr.length ? fn(arr[i], arr[i + 1]) : arr[i]);
    }
    arr = next;
  }
  return arr[0];
}

function normParts(parts) {
  if (Array.isArray(parts)) return parts;
  return (parts ?? '').split(',').map((s) => s.trim()).filter(Boolean);
}

function applyToEach(src, fn) {
  return Array.isArray(src) ? src.map(fn) : fn(src);
}

// ─── Type guards ──────────────────────────────────────────────────────────────

function isSolid(shape) {
  // Drawing and Blueprint/Blueprints all have .translate(); solids don't have .blueprint
  if (!shape || typeof shape.translate !== 'function') return false;
  if ('blueprint' in shape || 'blueprints' in shape || 'curves' in shape) return false;
  return true;
}

function assertSolid(shape, opType, opId) {
  if (!isSolid(shape)) throw new Error(`"${opId}": ${opType} requires a 3D solid — extrude the shape first`);
}

// ─── Core geometric operations ────────────────────────────────────────────────

function cutBlueprints(outerBp, innerBp) {
  // Defer the actual boolean until extrude, so height is known
  return { _cut: true, outerBp, innerBp };
}

function offsetBlueprint(drawing, distance) {
  if (typeof drawing.offset !== 'function') {
    throw new Error('offset: shape does not support .offset() — only primitive shapes (circle, rect) and SVG paths support this');
  }
  return drawing.offset(distance);
}

function scaleBlueprint(shape, factor) {
  if (shape._cut) {
    return { _cut: true, outerBp: shape.outerBp.scale(factor), innerBp: shape.innerBp.scale(factor) };
  }
  if (typeof shape.scale !== 'function') throw new Error('scale: shape does not support .scale()');
  return shape.scale(factor);
}

function extrudeShape(shape, height, zOffset, Sketch) {
  const translation = zOffset ? [0, 0, zOffset] : null;
  const applyTranslation = (s) => translation ? s.translate(translation) : s;

  if (shape._cut) {
    if (!shape.outerBp) throw new Error(`extrude: cut shape has no outer blueprint`);
    if (!shape.innerBp) throw new Error(`extrude: cut shape has no inner blueprint`);
    const outerSolid = blueprintToSolid(shape.outerBp, height, Sketch);
    const innerSolid = blueprintToSolid(shape.innerBp, height, Sketch);
    if (!outerSolid) throw new Error(`extrude: outer blueprint failed to extrude`);
    if (!innerSolid) throw new Error(`extrude: inner blueprint failed to extrude`);
    // innerSolid may be an array if the inner shape is a multi-subpath SVG
    const innerSolids = Array.isArray(innerSolid) ? innerSolid : [innerSolid];
    const result = innerSolids.reduce((acc, s) => acc.cut(s), Array.isArray(outerSolid) ? outerSolid[0] : outerSolid);
    return applyTranslation(result);
  }

  const solid = blueprintToSolid(shape, height, Sketch);
  if (Array.isArray(solid)) {
    return solid.map(applyTranslation);
  }
  return applyTranslation(solid);
}

function extrudeSingleBlueprint(bp, height, Sketch) {
  // CompoundBlueprint (hole-bearing) → CompoundSketch → extrude
  // plain Blueprint → wire → Sketch → extrude
  if (bp.blueprints) return bp.sketchOnPlane('XY').extrude(height);
  return new Sketch(bp.sketchOnPlane('XY').wire).extrude(height);
}

function blueprintToSolid(shape, height, Sketch) {
  // Plain array of Blueprints from svgDToBlueprint multi-subpath
  if (Array.isArray(shape)) {
    return shape.map((sub, i) => {
      try { return extrudeSingleBlueprint(sub, height, Sketch); }
      catch (e) { console.warn(`[blueprintToSolid] sub ${i}: FAILED`, e); return null; }
    }).filter(Boolean);
  }
  // Normalise: Drawing → Blueprint/Blueprints
  const bp = typeof shape.blueprint !== 'undefined' ? shape.blueprint : shape;
  // Blueprints wrapper (from organiseBlueprints) — each entry may be Blueprint or CompoundBlueprint
  if (bp.blueprints) {
    return bp.blueprints.map((sub, i) => {
      try { return extrudeSingleBlueprint(sub, height, Sketch); }
      catch (e) { console.warn(`[blueprintToSolid] sub ${i}: FAILED`, e); return null; }
    }).filter(Boolean);
  }
  try {
    return extrudeSingleBlueprint(bp, height, Sketch);
  } catch (e) {
    console.warn(`[blueprintToSolid] FAILED`, e);
    return undefined;
  }
}

// ─── SVG → Blueprint ─────────────────────────────────────────────────────────

function svgDToBlueprint(d, scale, draw, organiseBlueprints) {
  const commands = parseSVGPath(d);
  if (commands.length === 0) return null;
  const results = svgCommandsToDrawings(commands, scale, draw);
  if (results.length === 0) return null;
  if (results.length === 1) return drawingToBlueprint(results[0]);
  // Multiple closed sub-paths — return as array so each extrudes independently.
  // organiseBlueprints is intentionally avoided here: it misclassifies spatially
  // overlapping sub-paths (e.g. ellipses near each other) as holes of each other.
  return results.map(drawingToBlueprint).filter(Boolean);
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
      case 'A': { ensurePen(); const [rx,ry,rot,largeArc,sweep,x,y]=args; if(rx===0||ry===0){pen.lineTo(pt(x,y));}else{ const [hrx,hry,hrot]=rx>ry?[ry*scale,rx*scale,(rot+90)%180]:[rx*scale,ry*scale,rot]; pen.ellipseTo(pt(x,y),hrx,hry,hrot,!!largeArc,!!sweep);} cx=x; cy=y; lastCP=null; break; }
      case 'a': { ensurePen(); const [rx,ry,rot,largeArc,sweep,dx,dy]=args; if(rx===0||ry===0){pen.lineTo(pt(cx+dx,cy+dy));}else{ const [hrx,hry,hrot]=rx>ry?[ry*scale,rx*scale,(rot+90)%180]:[rx*scale,ry*scale,rot]; pen.ellipseTo(pt(cx+dx,cy+dy),hrx,hry,hrot,!!largeArc,!!sweep);} cx+=dx; cy+=dy; lastCP=null; break; }
      case 'Z': case 'z': if (pen) drawings.push(pen.close()); cx=sx; cy=sy; pen=null; lastCP=null; break;
    }
    lastType = type;
  }
  if (pen) drawings.push(pen.close());
  return drawings;
}
