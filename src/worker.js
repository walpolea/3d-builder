import opencascadeFactory from "replicad-opencascadejs";
import opencascadeWasm from "replicad-opencascadejs/src/replicad_single.wasm?url";
import * as replicad from "replicad";

const { setOC, exportSTEP } = replicad;

let ready = null;

function init() {
  if (!ready) {
    ready = opencascadeFactory({ locateFile: () => opencascadeWasm }).then((OC) => setOC(OC));
  }
  return ready;
}

// ─── Op-level cache ───────────────────────────────────────────────────────────
// Maps opHash → { solid, hash } so unchanged ops are not re-run.
const opCache = new Map();

// ─── Cancellation ─────────────────────────────────────────────────────────────
let cancelCurrent = false;

function hashString(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = (h * 0x01000193) >>> 0;
  }
  return h.toString(36);
}

function opHash(op, inputHashes) {
  return hashString(JSON.stringify(op) + '|' + inputHashes.join(','));
}

// ─── Result helpers ───────────────────────────────────────────────────────────

function normaliseResult(result) {
  if (!Array.isArray(result)) {
    return [{ shape: result, name: "output" }];
  }
  const items = result.map((item, i) =>
    item && typeof item === "object" && "shape" in item
      ? item
      : { shape: item, name: `part-${i + 1}` }
  );
  // Flatten any entries where shape is itself an array (multi-subpath extrusions)
  return items.flatMap(({ shape, name }) =>
    Array.isArray(shape)
      ? shape.map((s, i) => ({ shape: s, name: `${name}-${i + 1}` }))
      : [{ shape, name }]
  );
}

function saveSTEP(result) {
  return exportSTEP(normaliseResult(result));
}

async function saveSTL(result, qualityOpts) {
  const opts = { ...meshOpts(qualityOpts), binary: true };
  const shapes = normaliseResult(result);

  if (shapes.length === 1) {
    return shapes[0].shape.blobSTL(opts);
  }

  // Tessellate each shape independently then merge the binary STL buffers.
  // Binary STL: 80-byte header + 4-byte triangle count + N * 50-byte triangles.
  const buffers = await Promise.all(
    shapes.map(({ shape }) => shape.blobSTL(opts).then((b) => b.arrayBuffer()))
  );

  let totalTriangles = 0;
  const triBuffers = buffers.map((buf) => {
    const count = new DataView(buf).getUint32(80, true);
    totalTriangles += count;
    return new Uint8Array(buf, 84, count * 50);
  });

  const out = new ArrayBuffer(84 + totalTriangles * 50);
  new DataView(out).setUint32(80, totalTriangles, true);
  let offset = 84;
  for (const tri of triBuffers) {
    new Uint8Array(out, offset, tri.byteLength).set(tri);
    offset += tri.byteLength;
  }
  return new Blob([out], { type: 'model/stl' });
}

function meshOpts({ tolerance = 0.1, angularTolerance = 12 } = {}) {
  return { tolerance: Math.max(tolerance, 0.05), angularTolerance: Math.max(angularTolerance, 6) };
}

function buildMeshes(result, qualityOpts) {
  const meshes = [];
  const opts = meshOpts(qualityOpts);
  for (const { shape, name } of normaliseResult(result)) {
    try {
      meshes.push({ name, faces: shape.mesh(opts), edges: shape.meshEdges(opts) });
    } catch (e) {
      console.warn('[worker] mesh failed for shape:', name, e);
    }
  }
  return meshes;
}

// ─── Message handler ──────────────────────────────────────────────────────────

self.onmessage = async ({ data }) => {
  const { type = "step" } = data;
  // Signal any in-progress build to stop between ops
  cancelCurrent = true;

  if (type === 'clear-cache') {
    opCache.clear();
    self.postMessage({ ok: true, type: 'clear-cache' });
    return;
  }

  cancelCurrent = false;
  try {
    await init();

    const { default: main } = await import("./model.js");
    const result = main(replicad, {
      spec: data.spec ?? null,
      svgPaths: data.svgPaths ?? null,
      opCache,
      opHash,
      shouldCancel: () => cancelCurrent,
      onProgress: ({ step, total, type, id }) => {
        console.log(`[build] step ${step}/${total}: ${type} ${id}`);
        self.postMessage({ ok: true, type: 'progress', msg: `Building model — step ${step}/${total}: ${type} ${id}` });
      },
    });

    const qualityOpts = { tolerance: data.tolerance, angularTolerance: data.angularTolerance };

    if (type === "mesh") {
      const meshes = buildMeshes(result, qualityOpts);
      self.postMessage({ ok: true, type: "mesh", meshes });
      return;
    }

    if (type === "stl-single") {
      const shapes = normaliseResult(result);
      const { index } = data;
      const { shape, name } = shapes[index];
      const opts = { ...meshOpts(qualityOpts), binary: true };
      const blob = shape.blobSTL(opts);
      const buffer = await blob.arrayBuffer();
      self.postMessage({ ok: true, type: "stl-single", buffer, name }, [buffer]);
      return;
    }

    const blob = type === "stl" ? await saveSTL(result, qualityOpts) : saveSTEP(result);
    const buffer = await blob.arrayBuffer();
    self.postMessage({ ok: true, type, buffer }, [buffer]);
  } catch (err) {
    if (err.cancelled) {
      self.postMessage({ ok: false, type: 'cancelled', error: 'cancelled' });
      return;
    }
    console.error('[worker]', err);
    self.postMessage({ ok: false, error: err.message ?? String(err) });
  }
};
