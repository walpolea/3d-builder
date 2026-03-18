<script setup>
import { ref, watch } from 'vue';

const props = defineProps({
  shapes: { type: Object, default: () => ({}) },
  operations: { type: Array, default: () => [] },
  svgPaths: { type: Array, default: () => [] },
  projectName: { type: String, default: 'project' },
});

const emit = defineEmits(['update:shapes', 'update:operations', 'update:svgPaths', 'update:projectName', 'project-opened']);

const open = ref(false);
const text = ref('');
const parseError = ref('');

function projectToText(name, shapes, operations, svgPaths) {
  return JSON.stringify({ name, shapes, operations, svgPaths: svgPaths ?? [] }, null, 2);
}

watch(
  () => [props.projectName, props.shapes, props.operations, props.svgPaths],
  ([name, shapes, operations, svgPaths]) => {
    const next = projectToText(name, shapes, operations, svgPaths);
    if (next !== text.value) {
      text.value = next;
      parseError.value = '';
    }
  },
  { immediate: true, deep: true }
);

function onInput() {
  try {
    const parsed = JSON.parse(text.value);
    if (typeof parsed.shapes !== 'object' || !Array.isArray(parsed.operations)) {
      parseError.value = 'Must have "shapes" object and "operations" array.';
      return;
    }
    parseError.value = '';
    if (parsed.name && parsed.name !== props.projectName) emit('update:projectName', parsed.name);
    emit('update:shapes', parsed.shapes);
    emit('update:operations', parsed.operations);
    if (Array.isArray(parsed.svgPaths)) emit('update:svgPaths', parsed.svgPaths);
  } catch (e) {
    parseError.value = e.message;
  }
}

function slug(name) {
  return name.trim().replace(/\s+/g, '-').replace(/[^a-z0-9-_]/gi, '') || 'project';
}

function saveProject() {
  const blob = new Blob([text.value], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: url, download: `${slug(props.projectName)}.3dfb.json` });
  a.click();
  URL.revokeObjectURL(url);
}

function openProject(e) {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = (ev) => {
    text.value = ev.target.result;
    onInput();
    emit('project-opened');
  };
  reader.readAsText(file);
  e.target.value = '';
}

function saveOps() {
  const ops = JSON.parse(text.value).operations ?? [];
  const blob = new Blob([JSON.stringify(ops, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: url, download: `${slug(props.projectName)}.3dfb-ops.json` });
  a.click();
  URL.revokeObjectURL(url);
}

function importOps(e) {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = (ev) => {
    try {
      const incoming = JSON.parse(ev.target.result);
      const ops = Array.isArray(incoming) ? incoming : incoming.operations;
      if (!Array.isArray(ops)) {
        parseError.value = 'File must contain an operations array.';
        return;
      }
      parseError.value = '';
      emit('update:operations', [...props.operations, ...ops]);
    } catch (err) {
      parseError.value = err.message;
    }
  };
  reader.readAsText(file);
  e.target.value = '';
}
</script>

<template>
  <div>
    <button class="trigger-btn" @click="open = true">{ } {{ projectName || 'Project' }}</button>

    <Teleport to="body">
      <div v-if="open" class="overlay" @mousedown.self="open = false">
        <div class="popover">
          <div class="popover-header">
            <input
              class="project-name-input"
              :value="projectName"
              placeholder="Project name"
              spellcheck="false"
              @input="emit('update:projectName', $event.target.value)"
            />
            <div class="popover-actions">
              <span class="action-group-label">Project</span>
              <label class="action-btn">
                Open
                <input type="file" accept=".json" @change="openProject" />
              </label>
              <button class="action-btn" @click="saveProject">Save</button>
              <span class="action-divider"></span>
              <span class="action-group-label">Operations</span>
              <label class="action-btn">
                Import
                <input type="file" accept=".json" @change="importOps" />
              </label>
              <button class="action-btn" @click="saveOps">Save</button>
              <button class="close-btn" @click="open = false">✕</button>
            </div>
          </div>
          <textarea
            v-model="text"
            class="spec-textarea"
            spellcheck="false"
            autocomplete="off"
            @input="onInput"
          />
          <p v-if="parseError" class="parse-error">{{ parseError }}</p>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
.trigger-btn {
  display: block;
  width: 100%;
  background: none;
  border: none;
  border-bottom: 1px solid #2a2a2a;
  color: #555;
  font-size: 0.7rem;
  font-weight: 600;
  letter-spacing: 0.06em;
  padding: 0.55rem 0.875rem;
  text-align: left;
  cursor: pointer;
}

.trigger-btn:hover { color: #888; background: #1f1f1f; }

.project-name-input {
  background: none;
  border: none;
  border-bottom: 1px solid #333;
  color: #ccc;
  font-size: 0.85rem;
  font-weight: 600;
  padding: 0.1rem 0.25rem;
  width: 220px;
  outline: none;
}

.project-name-input::placeholder { color: #444; }
.project-name-input:focus { border-bottom-color: #666; color: #eee; }

.overlay {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.5);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 1000;
}

.popover {
  display: flex;
  flex-direction: column;
  width: clamp(680px, 92vw, 1280px);
  height: max(540px, 88vh);
  background: #1a1a1a;
  border: 1px solid #333;
  border-radius: 6px;
  overflow: hidden;
}

.popover-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0.6rem 0.875rem;
  background: #1e1e1e;
  border-bottom: 1px solid #2a2a2a;
  flex-shrink: 0;
}

.popover-title {
  font-size: 0.7rem;
  font-weight: 600;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: #666;
}

.popover-actions {
  display: flex;
  align-items: center;
  gap: 0.4rem;
}

.action-btn {
  padding: 0.2rem 0.6rem;
  font-size: 0.72rem;
  border: 1px solid #3a3a3a;
  border-radius: 3px;
  background: #2a2a2a;
  color: #ccc;
  cursor: pointer;
}

.action-btn:hover { background: #333; color: #eee; }

.action-btn input { display: none; }

.action-group-label {
  font-size: 0.62rem;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: #444;
}

.action-divider {
  display: block;
  width: 1px;
  height: 1rem;
  background: #333;
  margin: 0 0.2rem;
}

.close-btn {
  padding: 0.2rem 0.5rem;
  font-size: 0.8rem;
  border: none;
  background: none;
  color: #555;
  cursor: pointer;
}

.close-btn:hover { color: #ccc; }

.spec-textarea {
  flex: 1;
  width: 100%;
  background: #141414;
  border: none;
  color: #aaa;
  padding: 0.75rem 1rem;
  font-size: 0.72rem;
  font-family: monospace;
  line-height: 1.6;
  resize: none;
  box-sizing: border-box;
}

.spec-textarea:focus { outline: none; }

.parse-error {
  margin: 0;
  padding: 0.3rem 0.875rem;
  font-size: 0.68rem;
  font-family: monospace;
  color: #e07070;
  background: #1a1a1a;
  border-top: 1px solid #2a2a2a;
  flex-shrink: 0;
}
</style>
