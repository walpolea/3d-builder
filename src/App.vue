<script setup>
import { ref, computed, toRaw, watch, onMounted, onBeforeUnmount } from "vue";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import WorkerFactory from "./worker.js?worker";
import LayersPanel from "./components/LayersPanel.vue";
import ShapesPanel from "./components/ShapesPanel.vue";
import OperationsPanel from "./components/OperationsPanel.vue";
import SvgPanel from "./components/SvgPanel.vue";
import SpecEditor from "./components/SpecEditor.vue";
import Toolbar from "./components/Toolbar.vue";
import { parseSVGString } from "./svgParser.js";
import { buildShapeLines } from "./shapeLines.js";

// --- State ---
const canvasEl = ref(null);
const parts = ref([]);       // [{ name, visible, mesh3d }]
const svgPaths = ref(null);  // parsed SVG paths [{d, scale}], null if no SVG loaded

// Editable spec state
const projectName = ref('project');
const shapes = ref({});
const operations = ref([]);

const spec = computed(() => ({ shapes: shapes.value, operations: operations.value }));

const shapeIds = computed(() => Object.keys(shapes.value));
const sketchStates = ref({});
const objectStates = ref({});
const derivedShapes = computed(() =>
  operations.value
    .filter((op) => op.type === 'cut' || op.type === 'scale' || op.type === 'duplicate')
    .map((op) => ({ id: op.id }))
);
const loading = ref(false);
const status = ref("Building model…");
const statusError = ref(false);
const tolerance = ref(0.1);
const angularTolerance = ref(12);

// --- Three.js ---
let renderer, scene, camera, controls, animId;

function initThree(canvas) {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(devicePixelRatio);

  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x1a1a1a);

  camera = new THREE.PerspectiveCamera(45, 1, 0.1, 10000);
  camera.position.set(0, -300, 200);
  camera.up.set(0, 0, 1);

  controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;

  scene.add(new THREE.AmbientLight(0xffffff, 0.4));
  const dir = new THREE.DirectionalLight(0xffffff, 1.2);
  dir.position.set(200, -200, 300);
  scene.add(dir);

  const ro = new ResizeObserver(resizeToContainer);
  ro.observe(canvas.parentElement);
  resizeToContainer();

  function loop() {
    animId = requestAnimationFrame(loop);
    controls.update();
    renderer.render(scene, camera);
  }
  loop();
}

function resizeToContainer() {
  if (!canvasEl.value) return;
  const w = canvasEl.value.parentElement.clientWidth;
  const h = canvasEl.value.parentElement.clientHeight;
  renderer.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}

// --- Mesh materials ---
const FACE_MAT = new THREE.MeshPhongMaterial({
  color: 0x5b8dd9,
  side: THREE.DoubleSide,
  polygonOffset: true,
  polygonOffsetFactor: 1,
});
const EDGE_MAT = new THREE.LineBasicMaterial({ color: 0x222222 });

function buildMesh(faces, edges) {
  const group = new THREE.Group();

  const faceGeo = new THREE.BufferGeometry();
  faceGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(faces.vertices), 3));
  faceGeo.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(faces.normals), 3));
  faceGeo.setIndex(new THREE.BufferAttribute(new Uint32Array(faces.triangles), 1));
  group.add(new THREE.Mesh(faceGeo, FACE_MAT));

  const edgeGeo = new THREE.BufferGeometry();
  edgeGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(edges.lines), 3));
  group.add(new THREE.LineSegments(edgeGeo, EDGE_MAT));

  return group;
}

function fitCamera() {
  const box = new THREE.Box3();
  parts.value.forEach((p) => box.expandByObject(p.mesh3d));
  if (box.isEmpty()) return;
  const center = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3()).length();
  controls.target.copy(center);
  camera.position.copy(center).add(new THREE.Vector3(0, -size, size * 0.6));
  camera.updateProjectionMatrix();
  controls.update();
}

// --- Worker ---
let worker = null;
let workerBusy = false;
let workerQueue = null; // at most one pending request (latest wins)
let workerResolve = null;
let workerReject = null;

function getWorker() {
  if (!worker) {
    worker = new WorkerFactory();
    worker.onmessage = ({ data }) => {
      if (data.type === 'progress') return;
      const res = workerResolve;
      const rej = workerReject;
      workerResolve = null;
      workerReject = null;
      workerBusy = false;
      data.ok ? res(data) : rej(new Error(data.error));
      flushWorkerQueue();
    };
    worker.onerror = (e) => {
      const rej = workerReject;
      workerResolve = null;
      workerReject = null;
      workerBusy = false;
      worker.terminate();
      worker = null;
      rej(new Error(e.message || String(e)));
      flushWorkerQueue();
    };
  }
  return worker;
}

function flushWorkerQueue() {
  if (!workerQueue || workerBusy) return;
  const { payload, resolve, reject } = workerQueue;
  workerQueue = null;
  workerResolve = resolve;
  workerReject = reject;
  workerBusy = true;
  getWorker().postMessage(payload);
}

function runWorker(payload) {
  const fullPayload = { ...payload, spec: JSON.parse(JSON.stringify(spec.value)), svgPaths: svgPaths.value ? JSON.parse(JSON.stringify(svgPaths.value)) : null, tolerance: tolerance.value, angularTolerance: angularTolerance.value };
  return new Promise((resolve, reject) => {
    if (!workerBusy) {
      workerResolve = resolve;
      workerReject = reject;
      workerBusy = true;
      getWorker().postMessage(fullPayload);
    } else {
      // Discard any previously queued request — only latest matters for preview
      if (workerQueue) workerQueue.reject(new Error('superseded'));
      workerQueue = { payload: fullPayload, resolve, reject };
    }
  });
}

async function buildPreview(statusMsg = "Building model…") {
  setStatus(statusMsg);
  loading.value = true;
  try {
    const data = await runWorker({ type: "mesh" });

    // Only swap out meshes on success — keeps last good render on error
    parts.value.forEach((p) => {
      const mesh = toRaw(p.mesh3d);
      scene.remove(mesh);
      mesh.traverse((o) => o.geometry?.dispose());
    });

    parts.value = data.meshes.map(({ name, faces, edges }) => {
      const mesh3d = buildMesh(faces, edges);
      scene.add(mesh3d);
      return { name, visible: true, mesh3d };
    });

    applyObjectStates();
    if (parts.value.length > 0) fitCamera();
    setStatus("");
  } catch (e) {
    if (e.message === 'superseded' || e.message === 'cancelled') return;
    setStatus(e.message, true);
  } finally {
    loading.value = false;
  }
}

function toggleVisibility(index) {
  const part = parts.value[index];
  part.visible = !part.visible;
  part.mesh3d.visible = part.visible;
}

function toggleAll(visible) {
  parts.value.forEach((part) => {
    part.visible = visible;
    part.mesh3d.visible = visible;
  });
}

async function downloadPart(index) {
  const name = parts.value[index].name;
  setStatus(`Exporting ${name}.stl…`);
  loading.value = true;
  try {
    const data = await runWorker({ type: "stl-single", index });
    const prefix = projectName.value ? `${projectName.value}-` : '';
    const filename = `${prefix}${data.name}.stl`;
    triggerDownload(data.buffer, filename, "model/stl");
    setStatus(`${filename} downloaded.`);
  } catch (e) {
    setStatus(e.message, true);
  } finally {
    loading.value = false;
  }
}

async function downloadAll(type) {
  setStatus(`Exporting ${type.toUpperCase()}…`);
  loading.value = true;
  try {
    const data = await runWorker({ type });
    const mime = type === "stl" ? "model/stl" : "application/STEP";
    triggerDownload(data.buffer, `output.${type}`, mime);
    setStatus(`output.${type} downloaded.`);
  } catch (e) {
    setStatus(e.message, true);
  } finally {
    loading.value = false;
  }
}

function triggerDownload(buffer, filename, mime) {
  const blob = new Blob([buffer], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement("a"), { href: url, download: filename });
  a.click();
  URL.revokeObjectURL(url);
}

function setStatus(msg, isError = false) {
  status.value = msg;
  statusError.value = isError;
}

function clearCache() {
  runWorker({ type: 'clear-cache' }).catch(() => {});
}

// --- Shape preview lines ---
let shapeLinesGroup = null;

function updateShapeLines() {
  if (shapeLinesGroup) {
    scene.remove(shapeLinesGroup);
    shapeLinesGroup.traverse((o) => o.geometry?.dispose());
  }
  shapeLinesGroup = buildShapeLines(shapes.value, svgPaths.value, operations.value);
  applySketchStates();
  scene.add(shapeLinesGroup);
}

function applySketchStates() {
  if (!shapeLinesGroup) return;
  shapeLinesGroup.children.forEach((obj) => {
    const state = sketchStates.value[obj.name] ?? { visible: true, x: 0, y: 0 };
    obj.visible = state.visible;
    obj.position.set(state.x ?? 0, state.y ?? 0, 0);
  });
}

watch([shapes, svgPaths, operations], updateShapeLines, { deep: true });
watch(sketchStates, applySketchStates, { deep: true });

// --- SVG ---
function onSvgLoaded({ name, content }) {
  const paths = parseSVGString(content);
  svgPaths.value = paths;

  // Remove stale SVG-sourced shapes and inject one per loaded path
  const updated = Object.fromEntries(
    Object.entries(shapes.value).filter(([, def]) => !def._fromSvg)
  );
  paths.forEach((path, i) => {
    const key = path.id ?? `svg${i}`;
    updated[key] = { type: 'svg', pathIndex: i, _fromSvg: true };
  });
  shapes.value = updated;

  clearCache();
  buildPreview(`Building SVG frame: ${name}…`);
}

function onProjectOpened() {
  clearCache();
  buildPreview('Loading project…');
}

// Apply object positions without rebuilding
function applyObjectStates() {
  parts.value.forEach((part) => {
    if (!part.mesh3d) return;
    const state = objectStates.value[part.name] ?? { x: 0, y: 0, z: 0 };
    part.mesh3d.position.set(state.x ?? 0, state.y ?? 0, state.z ?? 0);
  });
}

watch(objectStates, applyObjectStates, { deep: true });

// Rebuild when spec changes (debounced)
let rebuildTimer = null;
watch(spec, () => {
  clearTimeout(rebuildTimer);
  rebuildTimer = setTimeout(() => buildPreview(), 600);
}, { deep: true });

watch([tolerance, angularTolerance], () => buildPreview());

// --- Lifecycle ---
onMounted(() => {
  initThree(canvasEl.value);
  updateShapeLines();
  buildPreview();
});

onBeforeUnmount(() => {
  cancelAnimationFrame(animId);
  renderer.dispose();
  worker?.terminate();
});
</script>

<template>
  <div class="app">
    <header class="app-header">
      <h1>3D Frame Builder</h1>
      <span class="header-sep"></span>
      <input
        v-model="projectName"
        class="project-name-header"
        placeholder="Project name"
        spellcheck="false"
      />
    </header>

    <div class="app-body">
      <div class="sidebar">
        <ShapesPanel
          :shapes="shapes"
          :svg-path-count="svgPaths?.length ?? 0"
          :derived-shapes="derivedShapes"
          :sketch-states="sketchStates"
          @update:shapes="shapes = $event"
          @update:sketchStates="sketchStates = $event"
        />
        <OperationsPanel
          :operations="operations"
          :shape-ids="shapeIds"
          @update:operations="operations = $event"
        />
        <SvgPanel @svg-loaded="onSvgLoaded" />
        <SpecEditor
          :shapes="shapes"
          :operations="operations"
          :svg-paths="svgPaths ?? []"
          :project-name="projectName"
          @update:shapes="shapes = $event"
          @update:operations="operations = $event"
          @update:svgPaths="svgPaths = $event"
          @update:projectName="projectName = $event"
          @project-opened="onProjectOpened"
        />
        <LayersPanel
          :parts="parts"
          :loading="loading"
          :object-states="objectStates"
          @toggle-visibility="toggleVisibility"
          @toggle-all="toggleAll"
          @download-part="downloadPart"
          @update:objectStates="objectStates = $event"
        />
      </div>
      <div class="preview-wrap">
        <canvas ref="canvasEl"></canvas>
      </div>
    </div>

    <Toolbar
      v-model:tolerance="tolerance"
      v-model:angularTolerance="angularTolerance"
      :status="status"
      :status-error="statusError"
      :loading="loading"
      @rebuild="buildPreview()"
      @download-step="downloadAll('step')"
      @download-stl="downloadAll('stl')"
    />
  </div>
</template>

<style scoped>
.app {
  display: grid;
  grid-template-rows: auto 1fr auto;
  height: 100%;
}

.app-header {
  padding: 0.75rem 1.25rem;
  display: flex;
  align-items: center;
  background: #1e1e1e;
  border-bottom: 1px solid #333;
}

.app-header h1 {
  margin: 0;
  font-size: 1rem;
  font-weight: 600;
}

.header-sep {
  width: 1px;
  height: 1rem;
  background: #333;
  margin: 0 0.75rem;
}

.project-name-header {
  background: none;
  border: none;
  border-bottom: 1px solid transparent;
  color: #888;
  font-size: 0.85rem;
  padding: 0.1rem 0.25rem;
  outline: none;
  width: 180px;
}

.project-name-header::placeholder { color: #444; }
.project-name-header:hover { border-bottom-color: #333; }
.project-name-header:focus { border-bottom-color: #555; color: #ccc; }

.app-body {
  display: grid;
  grid-template-columns: 260px 1fr;
  overflow: hidden;
}

.sidebar {
  display: flex;
  flex-direction: column;
  background: #1a1a1a;
  border-right: 1px solid #333;
  overflow-y: auto;
}

.preview-wrap {
  overflow: hidden;
  position: relative;
}

.preview-wrap canvas {
  display: block;
  width: 100%;
  height: 100%;
}
</style>
