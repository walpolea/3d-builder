import * as THREE from 'three';

const SEGMENTS = 64;

function circlePoints(radius) {
  const pts = [];
  for (let i = 0; i <= SEGMENTS; i++) {
    const a = (i / SEGMENTS) * Math.PI * 2;
    pts.push(new THREE.Vector3(Math.cos(a) * radius, Math.sin(a) * radius, 0));
  }
  return pts;
}

function rectPoints(width, height, radius = 0) {
  const pts = [];
  const w = width / 2;
  const h = height / 2;
  const r = Math.min(radius, w, h);
  const corners = [
    [w - r,  h - r,  0,        Math.PI / 2],
    [-w + r,  h - r,  Math.PI / 2,  Math.PI],
    [-w + r, -h + r,  Math.PI,      Math.PI * 1.5],
    [w - r, -h + r,  Math.PI * 1.5, Math.PI * 2],
  ];
  const steps = Math.max(8, Math.round(SEGMENTS / 4));
  for (const [cx, cy, aStart, aEnd] of corners) {
    for (let i = 0; i <= steps; i++) {
      const a = aStart + (i / steps) * (aEnd - aStart);
      pts.push(new THREE.Vector3(cx + Math.cos(a) * r, cy + Math.sin(a) * r, 0));
    }
  }
  pts.push(pts[0].clone());
  return pts;
}

function cubicBezierPts(x0, y0, x1, y1, x2, y2, x3, y3, steps = 16) {
  const pts = [];
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const u = 1 - t;
    const x = u*u*u*x0 + 3*u*u*t*x1 + 3*u*t*t*x2 + t*t*t*x3;
    const y = u*u*u*y0 + 3*u*u*t*y1 + 3*u*t*t*y2 + t*t*t*y3;
    pts.push([x, y]);
  }
  return pts;
}

function quadBezierPts(x0, y0, x1, y1, x2, y2, steps = 12) {
  const pts = [];
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const u = 1 - t;
    pts.push([u*u*x0 + 2*u*t*x1 + t*t*x2, u*u*y0 + 2*u*t*y1 + t*t*y2]);
  }
  return pts;
}

function arcPts(x0, y0, rx, ry, xRot, largeArc, sweep, x1, y1, steps = 16) {
  // Convert endpoint arc to center arc, then sample
  if (rx === 0 || ry === 0) return [[x1, y1]];
  const phi = (xRot * Math.PI) / 180;
  const cosPhi = Math.cos(phi), sinPhi = Math.sin(phi);
  const dx = (x0 - x1) / 2, dy = (y0 - y1) / 2;
  const xp = cosPhi * dx + sinPhi * dy;
  const yp = -sinPhi * dx + cosPhi * dy;
  const rxs = rx * rx, rys = ry * ry, xps = xp * xp, yps = yp * yp;
  let sq = Math.max(0, (rxs * rys - rxs * yps - rys * xps) / (rxs * yps + rys * xps));
  sq = Math.sqrt(sq) * (largeArc === sweep ? -1 : 1);
  const cxp = sq * rx * yp / ry;
  const cyp = -sq * ry * xp / rx;
  const cx = cosPhi * cxp - sinPhi * cyp + (x0 + x1) / 2;
  const cy = sinPhi * cxp + cosPhi * cyp + (y0 + y1) / 2;
  const ang = (ux, uy, vx, vy) => {
    const n = Math.sqrt(ux*ux + uy*uy) * Math.sqrt(vx*vx + vy*vy);
    let a = Math.acos(Math.max(-1, Math.min(1, (ux*vx + uy*vy) / n)));
    if (ux * vy - uy * vx < 0) a = -a;
    return a;
  };
  let startAngle = ang(1, 0, (xp - cxp) / rx, (yp - cyp) / ry);
  let dAngle = ang((xp - cxp) / rx, (yp - cyp) / ry, (-xp - cxp) / rx, (-yp - cyp) / ry);
  if (!sweep && dAngle > 0) dAngle -= 2 * Math.PI;
  if (sweep && dAngle < 0) dAngle += 2 * Math.PI;
  const pts = [];
  for (let i = 1; i <= steps; i++) {
    const a = startAngle + (i / steps) * dAngle;
    pts.push([cx + rx * Math.cos(a) * cosPhi - ry * Math.sin(a) * sinPhi,
              cy + rx * Math.cos(a) * sinPhi + ry * Math.sin(a) * cosPhi]);
  }
  return pts;
}

function svgPathPoints(d, scale) {
  const pts = [];
  const tokenRe = /([MmLlHhVvCcSsQqTtAaZz])|([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)/g;
  const tokens = [];
  let m;
  while ((m = tokenRe.exec(d)) !== null) tokens.push(m[1] ?? parseFloat(m[2]));

  const ARGC = { M:2,m:2,L:2,l:2,H:1,h:1,V:1,v:1,C:6,c:6,S:4,s:4,Q:4,q:4,T:2,t:2,A:7,a:7,Z:0,z:0 };
  let cx = 0, cy = 0, sx = 0, sy = 0, lastCmd = null, lastCP = null;
  let i = 0, cur = null;

  const push = (x, y) => pts.push(new THREE.Vector3(x * scale, y * scale, 0));

  while (i < tokens.length) {
    const tok = tokens[i];
    if (typeof tok === 'string') { cur = tok; i++; if (cur==='Z'||cur==='z') { push(sx,sy); cx=sx; cy=sy; lastCmd=cur; continue; } }
    if (!cur) { i++; continue; }
    const need = ARGC[cur] ?? 0;
    const args = [];
    while (args.length < need && i < tokens.length && typeof tokens[i] === 'number') args.push(tokens[i++]);
    if (args.length < need) { cur = null; continue; }

    switch (cur) {
      case 'M': cx=args[0]; cy=args[1]; push(cx,cy); sx=cx; sy=cy; cur='L'; break;
      case 'm': cx+=args[0]; cy+=args[1]; push(cx,cy); sx=cx; sy=cy; cur='l'; break;
      case 'L': cx=args[0]; cy=args[1]; push(cx,cy); break;
      case 'l': cx+=args[0]; cy+=args[1]; push(cx,cy); break;
      case 'H': cx=args[0]; push(cx,cy); break;
      case 'h': cx+=args[0]; push(cx,cy); break;
      case 'V': cy=args[0]; push(cx,cy); break;
      case 'v': cy+=args[0]; push(cx,cy); break;
      case 'C': { const [x1,y1,x2,y2,x,y]=args; cubicBezierPts(cx,cy,x1,y1,x2,y2,x,y).forEach(([px,py])=>push(px,py)); lastCP=[x2,y2]; cx=x; cy=y; break; }
      case 'c': { const [dx1,dy1,dx2,dy2,dx,dy]=args; cubicBezierPts(cx,cy,cx+dx1,cy+dy1,cx+dx2,cy+dy2,cx+dx,cy+dy).forEach(([px,py])=>push(px,py)); lastCP=[cx+dx2,cy+dy2]; cx+=dx; cy+=dy; break; }
      case 'S': { const cp1x=('CcSs'.includes(lastCmd??'')&&lastCP)?2*cx-lastCP[0]:cx; const cp1y=('CcSs'.includes(lastCmd??'')&&lastCP)?2*cy-lastCP[1]:cy; const [x2,y2,x,y]=args; cubicBezierPts(cx,cy,cp1x,cp1y,x2,y2,x,y).forEach(([px,py])=>push(px,py)); lastCP=[x2,y2]; cx=x; cy=y; break; }
      case 's': { const cp1x=('CcSs'.includes(lastCmd??'')&&lastCP)?2*cx-lastCP[0]:cx; const cp1y=('CcSs'.includes(lastCmd??'')&&lastCP)?2*cy-lastCP[1]:cy; const [dx2,dy2,dx,dy]=args; cubicBezierPts(cx,cy,cp1x,cp1y,cx+dx2,cy+dy2,cx+dx,cy+dy).forEach(([px,py])=>push(px,py)); lastCP=[cx+dx2,cy+dy2]; cx+=dx; cy+=dy; break; }
      case 'Q': { const [qx,qy,x,y]=args; quadBezierPts(cx,cy,qx,qy,x,y).forEach(([px,py])=>push(px,py)); lastCP=[qx,qy]; cx=x; cy=y; break; }
      case 'q': { const [dqx,dqy,dx,dy]=args; quadBezierPts(cx,cy,cx+dqx,cy+dqy,cx+dx,cy+dy).forEach(([px,py])=>push(px,py)); lastCP=[cx+dqx,cy+dqy]; cx+=dx; cy+=dy; break; }
      case 'T': { const qx=('QqTt'.includes(lastCmd??'')&&lastCP)?2*cx-lastCP[0]:cx; const qy=('QqTt'.includes(lastCmd??'')&&lastCP)?2*cy-lastCP[1]:cy; const [x,y]=args; quadBezierPts(cx,cy,qx,qy,x,y).forEach(([px,py])=>push(px,py)); lastCP=[qx,qy]; cx=x; cy=y; break; }
      case 't': { const qx=('QqTt'.includes(lastCmd??'')&&lastCP)?2*cx-lastCP[0]:cx; const qy=('QqTt'.includes(lastCmd??'')&&lastCP)?2*cy-lastCP[1]:cy; const [dx,dy]=args; quadBezierPts(cx,cy,qx,qy,cx+dx,cy+dy).forEach(([px,py])=>push(px,py)); lastCP=[qx,qy]; cx+=dx; cy+=dy; break; }
      case 'A': { const [rx,ry,rot,la,sw,x,y]=args; arcPts(cx,cy,rx,ry,rot,la,sw,x,y).forEach(([px,py])=>push(px,py)); cx=x; cy=y; lastCP=null; break; }
      case 'a': { const [rx,ry,rot,la,sw,dx,dy]=args; arcPts(cx,cy,rx,ry,rot,la,sw,cx+dx,cy+dy).forEach(([px,py])=>push(px,py)); cx+=dx; cy+=dy; lastCP=null; break; }
    }
    lastCmd = cur;
  }
  return pts;
}

function ptsForDef(def, svgPaths) {
  if (def.type === 'circle') return circlePoints(def.radius);
  if (def.type === 'rect') return rectPoints(def.width, def.height, def.radius ?? 0);
  if (def.type === 'svg' && svgPaths?.[def.pathIndex]) {
    const { d, scale } = svgPaths[def.pathIndex];
    return svgPathPoints(d, scale);
  }
  return [];
}

export function buildShapeLines(shapes, svgPaths, operations = []) {
  const group = new THREE.Group();
  group.name = 'shape-preview';

  const palette = [0x4a9eff, 0xff7c4a, 0x4aff9e, 0xffda4a, 0xc44aff];
  let colorIdx = 0;

  Object.entries(shapes).forEach(([id, def]) => {
    const pts = ptsForDef(def, svgPaths);
    if (pts.length < 2) return;

    const color = palette[colorIdx++ % palette.length];
    const geo = new THREE.BufferGeometry().setFromPoints(pts);
    const mat = new THREE.LineBasicMaterial({ color, depthTest: false, transparent: true, opacity: 0.6 });
    const line = new THREE.Line(geo, mat);
    line.name = id;
    group.add(line);
  });

  // Scale results: resolve source shape def and scale its points
  operations.filter((op) => op.type === 'scale').forEach((op) => {
    // Find the source def — could be a primitive shape or a previous op's shape
    const srcDef = shapes[op.shape];
    if (!srcDef) return;

    const rawPts = ptsForDef(srcDef, svgPaths);
    if (rawPts.length < 2) return;

    const factor = op.factor ?? 1;
    const pts = rawPts.map((p) => new THREE.Vector3(p.x * factor, p.y * factor, 0));
    const color = palette[colorIdx++ % palette.length];
    const geo = new THREE.BufferGeometry().setFromPoints(pts);
    const mat = new THREE.LineBasicMaterial({ color, depthTest: false, transparent: true, opacity: 0.6 });
    const line = new THREE.Line(geo, mat);
    line.name = op.id;
    group.add(line);
  });

  // Cut results: outer + inner rendered together under the cut's id
  operations.filter((op) => op.type === 'cut').forEach((op) => {
    const outerDef = shapes[op.outer];
    const innerDef = shapes[op.inner];
    if (!outerDef && !innerDef) return;

    const color = palette[colorIdx++ % palette.length];
    const cutGroup = new THREE.Group();
    cutGroup.name = op.id;

    [outerDef, innerDef].forEach((def) => {
      if (!def) return;
      const pts = ptsForDef(def, svgPaths);
      if (pts.length < 2) return;
      const geo = new THREE.BufferGeometry().setFromPoints(pts);
      const mat = new THREE.LineBasicMaterial({ color, depthTest: false, transparent: true, opacity: 0.6 });
      cutGroup.add(new THREE.Line(geo, mat));
    });

    if (cutGroup.children.length) group.add(cutGroup);
  });

  return group;
}
