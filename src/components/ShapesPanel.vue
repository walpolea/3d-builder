<script setup>
import { ref, computed } from 'vue';

const props = defineProps({
  shapes: {
    type: Object,
    default: () => ({}),
  },
  svgPathCount: {
    type: Number,
    default: 0,
  },
  derivedShapes: {
    type: Array,
    default: () => [],
  },
  sketchStates: {
    type: Object,
    default: () => ({}),
  },
});

const emit = defineEmits(['update:shapes', 'update:sketchStates']);

function getState(id) {
  return props.sketchStates[id] ?? { visible: true, x: 0, y: 0 };
}

function patchState(id, patch) {
  emit('update:sketchStates', {
    ...props.sketchStates,
    [id]: { ...getState(id), ...patch },
  });
}

const expanded = ref(null);

function toggleExpand(id) {
  expanded.value = expanded.value === id ? null : id;
}

const newId = ref('');
const newType = ref('circle');
const newParams = ref({ radius: 90 });

const shapeTypes = ['circle', 'rect', 'svg'];

const shapeList = computed(() =>
  Object.entries(props.shapes).map(([id, def]) => ({ id, ...def }))
);

function onTypeChange() {
  if (newType.value === 'circle') newParams.value = { radius: 90 };
  else if (newType.value === 'rect') newParams.value = { width: 160, height: 100, radius: 0 };
  else if (newType.value === 'svg') newParams.value = { pathIndex: 0 };
}

function addShape() {
  const id = newId.value.trim();
  if (!id) return;
  const def = { type: newType.value, ...newParams.value };
  emit('update:shapes', { ...props.shapes, [id]: def });
  newId.value = '';
}

function removeShape(id) {
  const updated = { ...props.shapes };
  delete updated[id];
  emit('update:shapes', updated);
}

function paramLabel(def) {
  if (def.type === 'circle') return `r=${def.radius}`;
  if (def.type === 'rect') return `${def.width}×${def.height}`;
  if (def.type === 'svg') return `path[${def.pathIndex}]`;
  return '';
}
</script>

<template>
  <div class="panel-section">
    <div class="section-header">Sketches</div>

    <ul class="item-list">
      <li v-for="shape in shapeList" :key="shape.id">
        <div class="item-row">
          <button class="vis-btn" :title="getState(shape.id).visible ? 'Hide' : 'Show'" @click="patchState(shape.id, { visible: !getState(shape.id).visible })">
            <svg v-if="getState(shape.id).visible" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>
            </svg>
            <svg v-else viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/>
              <line x1="1" y1="1" x2="23" y2="23"/>
            </svg>
          </button>
          <span class="item-id" :class="{ faded: !getState(shape.id).visible }">{{ shape.id }}</span>
          <span class="item-detail">{{ shape.type }} {{ paramLabel(shape) }}</span>
          <button class="icon-btn" :class="{ active: expanded === shape.id }" title="Position" @click="toggleExpand(shape.id)">⌖</button>
          <button class="remove-btn" title="Remove" @click="removeShape(shape.id)">×</button>
        </div>
        <div v-if="expanded === shape.id" class="position-row">
          <label class="pos-label">x</label>
          <input class="input pos-input" type="number" :value="getState(shape.id).x" @change="patchState(shape.id, { x: +$event.target.value })" />
          <label class="pos-label">y</label>
          <input class="input pos-input" type="number" :value="getState(shape.id).y" @change="patchState(shape.id, { y: +$event.target.value })" />
        </div>
      </li>
      <li v-for="d in derivedShapes" :key="d.id">
        <div class="item-row">
          <button class="vis-btn" :title="getState(d.id).visible ? 'Hide' : 'Show'" @click="patchState(d.id, { visible: !getState(d.id).visible })">
            <svg v-if="getState(d.id).visible" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>
            </svg>
            <svg v-else viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/>
              <line x1="1" y1="1" x2="23" y2="23"/>
            </svg>
          </button>
          <span class="item-id" :class="{ faded: !getState(d.id).visible }">{{ d.id }}</span>
          <span class="item-detail derived-tag">cut result</span>
          <button class="icon-btn" :class="{ active: expanded === d.id }" title="Position" @click="toggleExpand(d.id)">⌖</button>
        </div>
        <div v-if="expanded === d.id" class="position-row">
          <label class="pos-label">x</label>
          <input class="input pos-input" type="number" :value="getState(d.id).x" @change="patchState(d.id, { x: +$event.target.value })" />
          <label class="pos-label">y</label>
          <input class="input pos-input" type="number" :value="getState(d.id).y" @change="patchState(d.id, { y: +$event.target.value })" />
        </div>
      </li>
      <li v-if="shapeList.length === 0 && derivedShapes.length === 0" class="empty-note">No sketches defined</li>
    </ul>

    <div class="add-form">
      <input v-model="newId" class="input" placeholder="id" />
      <select v-model="newType" class="input" @change="onTypeChange">
        <option v-for="t in shapeTypes" :key="t" :value="t">{{ t }}</option>
      </select>

      <template v-if="newType === 'circle'">
        <label class="param-label">radius</label>
        <input v-model.number="newParams.radius" class="input" type="number" />
      </template>

      <template v-else-if="newType === 'rect'">
        <label class="param-label">w</label>
        <input v-model.number="newParams.width" class="input" type="number" />
        <label class="param-label">h</label>
        <input v-model.number="newParams.height" class="input" type="number" />
        <label class="param-label">r</label>
        <input v-model.number="newParams.radius" class="input" type="number" />
      </template>

      <template v-else-if="newType === 'svg'">
        <label class="param-label">path #</label>
        <select v-model.number="newParams.pathIndex" class="input">
          <option v-if="svgPathCount === 0" :value="0" disabled>no SVG loaded</option>
          <option v-for="i in svgPathCount" :key="i - 1" :value="i - 1">{{ i - 1 }}</option>
        </select>
      </template>

      <button class="add-btn" :disabled="!newId.trim()" @click="addShape">+ Add</button>
    </div>
  </div>
</template>

<style scoped>
.panel-section {
  border-bottom: 1px solid #2a2a2a;
}

.section-header {
  padding: 0.6rem 0.875rem;
  font-size: 0.7rem;
  font-weight: 600;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: #666;
  border-bottom: 1px solid #2a2a2a;
}

.item-list {
  list-style: none;
  margin: 0;
  padding: 0.25rem 0;
}

.item-row {
  display: flex;
  align-items: center;
  gap: 0.35rem;
  padding: 0.25rem 0.5rem 0.25rem 0.75rem;
  font-size: 0.78rem;
}

.item-id {
  font-weight: 600;
  color: #ccc;
  min-width: 2.5rem;
}

.item-detail {
  flex: 1;
  color: #888;
  font-size: 0.72rem;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.remove-btn {
  background: none;
  border: none;
  color: #555;
  cursor: pointer;
  font-size: 1rem;
  padding: 0 0.2rem;
  line-height: 1;
}

.remove-btn:hover {
  color: #e55;
}

.vis-btn {
  flex-shrink: 0;
  background: none;
  border: none;
  padding: 0.2rem;
  cursor: pointer;
  color: #888;
  border-radius: 4px;
  display: flex;
  align-items: center;
}

.vis-btn:hover { color: #eee; background: #2a2a2a; }
.vis-btn svg { width: 13px; height: 13px; }

.icon-btn {
  background: none;
  border: none;
  color: #555;
  cursor: pointer;
  font-size: 0.85rem;
  padding: 0.1rem 0.25rem;
  border-radius: 3px;
  line-height: 1;
}

.icon-btn:hover,
.icon-btn.active { color: #aaa; background: #2a2a2a; }

.faded { opacity: 0.35; }

.position-row {
  display: grid;
  grid-template-columns: auto 1fr auto 1fr;
  gap: 0.25rem;
  padding: 0.25rem 0.5rem 0.35rem 2.5rem;
  align-items: center;
}

.pos-label {
  font-size: 0.68rem;
  color: #666;
}

.pos-input {
  padding: 0.15rem 0.3rem;
}

.derived {
  opacity: 0.65;
}

.derived-tag {
  font-size: 0.65rem;
  color: #555;
  font-style: italic;
}

.empty-note {
  padding: 0.4rem 0.75rem;
  font-size: 0.72rem;
  color: #444;
  font-style: italic;
}

.add-form {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0.3rem;
  padding: 0.5rem 0.75rem;
  align-items: center;
}

.param-label {
  font-size: 0.68rem;
  color: #666;
  text-align: right;
}

.input {
  background: #252525;
  border: 1px solid #333;
  color: #ccc;
  border-radius: 3px;
  padding: 0.2rem 0.35rem;
  font-size: 0.75rem;
  width: 100%;
}

.input:focus {
  outline: none;
  border-color: #555;
}

.add-btn {
  grid-column: 1 / -1;
  background: #2a2a2a;
  border: 1px solid #3a3a3a;
  color: #ccc;
  border-radius: 3px;
  padding: 0.3rem;
  font-size: 0.75rem;
  cursor: pointer;
  margin-top: 0.15rem;
}

.add-btn:hover:not(:disabled) {
  background: #333;
  color: #eee;
}

.add-btn:disabled {
  opacity: 0.35;
  cursor: not-allowed;
}
</style>
