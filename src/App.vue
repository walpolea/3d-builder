<script setup>
import { ref, toRaw, watch, onMounted, onBeforeUnmount } from "vue";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import WorkerFactory from "./worker.js?worker";
import LayersPanel from "./components/LayersPanel.vue";
import Toolbar from "./components/Toolbar.vue";

// --- State ---
const canvasEl = ref(null);
const parts = ref([]);       // [{ name, visible, mesh3d }]
const svgString = ref(null); // raw SVG text, null = use model defaults
const loading = ref(false);
const status = ref("Building model…");
const statusError = ref(false);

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
function runWorker(payload) {
  return new Promise((resolve, reject) => {
    const w = new WorkerFactory();
    w.onmessage = ({ data }) => { w.terminate(); data.ok ? resolve(data) : reject(new Error(data.error)); };
    w.onerror = (e) => { w.terminate(); reject(new Error(e.message || String(e))); };
    w.postMessage({ ...payload, svgString: svgString.value ?? null });
  });
}

async function buildPreview(statusMsg = "Building model…") {
  setStatus(statusMsg);
  loading.value = true;
  try {
    const data = await runWorker({ type: "mesh" });

    // Remove old meshes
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

    fitCamera();
    setStatus("");
  } catch (e) {
    console.error("[buildPreview] error:", e.message);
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

async function downloadPart(index) {
  const name = parts.value[index].name;
  setStatus(`Exporting ${name}.stl…`);
  loading.value = true;
  try {
    const data = await runWorker({ type: "stl-single", index });
    triggerDownload(data.buffer, `${data.name}.stl`, "model/stl");
    setStatus(`${data.name}.stl downloaded.`);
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

// --- SVG ---
function onSvgLoaded({ name, content }) {
  svgString.value = content.replace(/<\?xml[^?]*\?>\s*/i, "");
  buildPreview(`Building SVG frame: ${name}…`);
}

// --- Lifecycle ---
onMounted(() => {
  initThree(canvasEl.value);
  buildPreview();
});

onBeforeUnmount(() => {
  cancelAnimationFrame(animId);
  renderer.dispose();
});
</script>

<template>
  <div class="app">
    <header class="app-header">
      <h1>3D Frame Builder</h1>
    </header>

    <div class="app-body">
      <LayersPanel
        :parts="parts"
        :loading="loading"
        @toggle-visibility="toggleVisibility"
        @download-part="downloadPart"
      />
      <div class="preview-wrap">
        <canvas ref="canvasEl"></canvas>
      </div>
    </div>

    <Toolbar
      :status="status"
      :status-error="statusError"
      :loading="loading"
      @download-step="downloadAll('step')"
      @download-stl="downloadAll('stl')"
      @svg-loaded="onSvgLoaded"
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

.app-body {
  display: grid;
  grid-template-columns: 220px 1fr;
  overflow: hidden;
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
