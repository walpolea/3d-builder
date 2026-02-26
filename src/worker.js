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
  return result.map((item, i) =>
    item && typeof item === "object" && "shape" in item
      ? item
      : { shape: item, name: `part-${i + 1}` }
  );
}

function saveSTEP(result) {
  return exportSTEP(normaliseResult(result));
}

function saveSTL(result, options = {}) {
  const shapes = normaliseResult(result);
  if (shapes.length === 1) {
    return shapes[0].shape.blobSTL(options);
  }
  const compound = replicad.compoundShapes(shapes.map((s) => s.shape));
  return compound.blobSTL(options);
}

function buildMeshes(result) {
  const shapes = normaliseResult(result);
  return shapes.map(({ shape, name }) => ({
    name,
    faces: shape.mesh(),
    edges: shape.meshEdges(),
  }));
}

// ─── Message handler ──────────────────────────────────────────────────────────

self.onmessage = async ({ data }) => {
  const { type = "step" } = data;

  try {
    await init();

    const { default: main } = await import("./model.js");
    const result = main(replicad, {
      spec: data.spec ?? null,
      svgPaths: data.svgPaths ?? null,
      opCache,
      opHash,
    });

    if (type === "mesh") {
      const meshes = buildMeshes(result);
      self.postMessage({ ok: true, type: "mesh", meshes });
      return;
    }

    if (type === "stl-single") {
      const shapes = normaliseResult(result);
      const { index } = data;
      const { shape, name } = shapes[index];
      const blob = shape.blobSTL({ binary: true });
      const buffer = await blob.arrayBuffer();
      self.postMessage({ ok: true, type: "stl-single", buffer, name }, [buffer]);
      return;
    }

    const blob = type === "stl" ? saveSTL(result) : saveSTEP(result);
    const buffer = await blob.arrayBuffer();
    self.postMessage({ ok: true, type, buffer }, [buffer]);
  } catch (err) {
    self.postMessage({ ok: false, error: err.message ?? String(err) });
  }
};
