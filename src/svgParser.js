export function parseSVGString(svgString) {
  const parser = new DOMParser();
  const doc = parser.parseFromString(svgString, 'image/svg+xml');
  const svg = doc.querySelector('svg');

  // Compute scale from width (mm) + viewBox
  let scale = 1;
  if (svg) {
    const widthAttr = svg.getAttribute('width') ?? '';
    const widthMm = parseFloat(widthAttr.replace('mm', ''));
    const vb = svg.getAttribute('viewBox');
    const vbParts = vb ? vb.trim().split(/[\s,]+/).map(Number) : null;
    const viewBoxW = vbParts?.[2] ?? null;
    if (widthMm && viewBoxW) scale = widthMm / viewBoxW;
  }

  const paths = [];

  walkChildren(svg?.children ?? [], paths, scale);

  // Fallback: if structured walk found nothing, grab all shapes flat
  if (paths.length === 0) {
    doc.querySelectorAll('path, ellipse, circle, rect, polygon').forEach((el) => {
      const d = elementToD(el);
      if (!d) return;
      const id = el.id || el.getAttribute('inkscape:label') || null;
      paths.push({ d, scale, id });
    });
  }

  return paths;
}

// Recursively walk element children. Layer groups (inkscape:groupmode="layer")
// are transparent containers — we descend into them without treating them as a
// named group. All other <g> elements are treated as a single compound shape.
function walkChildren(children, paths, scale) {
  for (const child of children) {
    if (child.tagName === 'g') {
      if (child.getAttribute('inkscape:groupmode') === 'layer') {
        // Transparent layer — recurse into its children
        walkChildren(child.children, paths, scale);
      } else {
        // Named group → one compound shape (all descendant shapes joined)
        const groupPaths = [...child.querySelectorAll('path, ellipse, circle, rect, polygon')]
          .map(elementToD)
          .filter(Boolean);
        if (groupPaths.length === 0) continue;
        paths.push({ d: groupPaths.join(' '), scale, id: groupLabel(child) });
      }
    } else {
      const d = elementToD(child);
      if (!d) continue;
      const id = child.id || child.getAttribute('inkscape:label') || null;
      paths.push({ d, scale, id });
    }
  }
}

// Convert a shape element to a path d string, or return null for unsupported types.
function elementToD(el) {
  const xf = parseTransform(el.getAttribute('transform'));

  switch (el.tagName) {
    case 'path': {
      const d = el.getAttribute('d') || null;
      // Path transforms are complex (arbitrary matrix) — skip applying for now
      return d;
    }
    case 'ellipse': {
      const cx = parseFloat(el.getAttribute('cx') ?? 0);
      const cy = parseFloat(el.getAttribute('cy') ?? 0);
      const rx = parseFloat(el.getAttribute('rx') ?? 0);
      const ry = parseFloat(el.getAttribute('ry') ?? 0);
      if (!rx || !ry) return null;
      const rot = xf.rotation;
      // Left and right points of the ellipse after transform
      const [lx, ly] = xf.applyToPoint(cx - rx, cy);
      const [rx2, ry2] = xf.applyToPoint(cx + rx, cy);
      return `M ${lx},${ly} A ${rx},${ry} ${rot} 1 0 ${rx2},${ry2} A ${rx},${ry} ${rot} 1 0 ${lx},${ly} Z`;
    }
    case 'circle': {
      const cx = parseFloat(el.getAttribute('cx') ?? 0);
      const cy = parseFloat(el.getAttribute('cy') ?? 0);
      const r  = parseFloat(el.getAttribute('r')  ?? 0);
      if (!r) return null;
      const [lx, ly] = xf.applyToPoint(cx - r, cy);
      const [rx2, ry2] = xf.applyToPoint(cx + r, cy);
      return `M ${lx},${ly} A ${r},${r} 0 1 0 ${rx2},${ry2} A ${r},${r} 0 1 0 ${lx},${ly} Z`;
    }
    case 'polygon': {
      const pts = (el.getAttribute('points') ?? '').trim().split(/[\s,]+/).map(Number);
      if (pts.length < 4) return null;
      const pairs = [];
      for (let i = 0; i + 1 < pts.length; i += 2) {
        const [px, py] = xf.applyToPoint(pts[i], pts[i + 1]);
        pairs.push(`${px},${py}`);
      }
      return `M ${pairs[0]} L ${pairs.slice(1).join(' L ')} Z`;
    }
    case 'rect': {
      const x  = parseFloat(el.getAttribute('x')  ?? 0);
      const y  = parseFloat(el.getAttribute('y')  ?? 0);
      const w  = parseFloat(el.getAttribute('width')  ?? 0);
      const h  = parseFloat(el.getAttribute('height') ?? 0);
      if (!w || !h) return null;
      const [x0, y0] = xf.applyToPoint(x,     y);
      const [x1, y1] = xf.applyToPoint(x + w, y);
      const [x2, y2] = xf.applyToPoint(x + w, y + h);
      const [x3, y3] = xf.applyToPoint(x,     y + h);
      return `M ${x0},${y0} L ${x1},${y1} L ${x2},${y2} L ${x3},${y3} Z`;
    }
    default:
      return null;
  }
}

// Parse a transform attribute string into an object with applyToPoint and rotation.
// SVG transforms are applied right-to-left (last listed = applied first to point).
// Handles translate(tx [ty]) and rotate(angle [cx cy]) in any order and combination.
function parseTransform(attr) {
  // Identity — no-op transform
  const identity = {
    rotation: 0,
    applyToPoint: (x, y) => [x, y],
  };
  if (!attr) return identity;

  // Extract all transform functions in document order
  const re = /(\w+)\(([^)]*)\)/g;
  const ops = [];
  let m;
  while ((m = re.exec(attr)) !== null) {
    const name = m[1];
    const args = m[2].trim().split(/[\s,]+/).map(Number);
    ops.push({ name, args });
  }
  if (ops.length === 0) return identity;

  // Build a composed applyToPoint by applying ops right-to-left
  let totalAngle = 0;
  const applyOp = (op, x, y) => {
    if (op.name === 'translate') {
      return [x + (op.args[0] ?? 0), y + (op.args[1] ?? 0)];
    }
    if (op.name === 'rotate') {
      const angle = op.args[0] ?? 0;
      const rcx   = op.args[1] ?? 0;
      const rcy   = op.args[2] ?? 0;
      const rad = (angle * Math.PI) / 180;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      const dx = x - rcx;
      const dy = y - rcy;
      return [dx * cos - dy * sin + rcx, dx * sin + dy * cos + rcy];
    }
    return [x, y];
  };

  // Sum up rotation angles for the arc x-rotation parameter
  for (const op of ops) {
    if (op.name === 'rotate') totalAngle += op.args[0] ?? 0;
  }

  return {
    rotation: totalAngle,
    applyToPoint(x, y) {
      // Apply right-to-left
      let px = x, py = y;
      for (let i = ops.length - 1; i >= 0; i--) {
        [px, py] = applyOp(ops[i], px, py);
      }
      return [px, py];
    },
  };
}

function groupLabel(el) {
  return (
    el.getAttribute('inkscape:label') ||
    el.id ||
    null
  );
}
