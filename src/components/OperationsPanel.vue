<script setup>
import { ref, computed } from 'vue';

const props = defineProps({
  operations: {
    type: Array,
    default: () => [],
  },
  shapeIds: {
    type: Array,
    default: () => [],
  },
});

const emit = defineEmits(['update:operations']);

const newOp = ref(buildEmpty('extrude'));

const SOLID_OPS = new Set(['extrude', 'fuse', 'group', 'translate', 'rotate', 'mirror', 'shell', 'fillet', 'chamfer']);

function isSolidOp(op, allOps) {
  if (SOLID_OPS.has(op.type)) return true;
  if (op.type === 'duplicate') {
    const src = allOps.find((o) => o.id === op.shape);
    if (src) return isSolidOp(src, allOps);
    return false; // source is a raw shape (always 2D)
  }
  return false;
}

const sketchIds = computed(() => [...new Set([
  ...props.shapeIds,
  ...props.operations.filter((op) => !isSolidOp(op, props.operations)).map((op) => op.id),
])]);

const objectIds = computed(() => [...new Set(
  props.operations.filter((op) => isSolidOp(op, props.operations)).map((op) => op.id)
)]);

const allIds = computed(() => [...sketchIds.value, ...objectIds.value]);

function buildEmpty(type) {
  if (type === 'cut')       return { id: '', type: 'cut',       outer: '', inner: '' };
  if (type === 'extrude')   return { id: '', type: 'extrude',   shape: '', height: 10, zOffset: 0 };
  if (type === 'fuse')      return { id: '', type: 'fuse',      parts: '' };
  if (type === 'group')     return { id: '', type: 'group',     parts: '' };
  if (type === 'offset')    return { id: '', type: 'offset',    shape: '', distance: -1 };
  if (type === 'scale')     return { id: '', type: 'scale',     shape: '', factor: 1 };
  if (type === 'duplicate') return { id: '', type: 'duplicate', shape: '' };
  if (type === 'translate') return { id: '', type: 'translate', shape: '', x: 0, y: 0, z: 0 };
  if (type === 'rotate')    return { id: '', type: 'rotate',    shape: '', angle: 90, cx: 0, cy: 0, cz: 0, ax: 0, ay: 0, az: 1 };
  if (type === 'mirror')    return { id: '', type: 'mirror',    shape: '', plane: 'XZ' };
  if (type === 'shell')     return { id: '', type: 'shell',     shape: '', thickness: 1 };
  if (type === 'fillet')    return { id: '', type: 'fillet',    shape: '', radius: 1,   filter: 'all', filterZ: 0 };
  if (type === 'chamfer')   return { id: '', type: 'chamfer',   shape: '', distance: 1, filter: 'all', filterZ: 0 };
  return { id: '', type };
}

function onTypeChange() {
  const id = newOp.value.id;
  newOp.value = { ...buildEmpty(newOp.value.type), id };
}

function primaryInput(op) {
  if (op.type === 'cut')              return op.outer;
  if (op.type === 'fuse' || op.type === 'group') return op.parts?.split?.(',')[0]?.trim() ?? normParts(op.parts)[0] ?? '';
  return op.shape ?? '';
}

function addOp() {
  const op = { ...newOp.value };
  if (op.type === 'fuse' || op.type === 'group') {
    op.parts = op.parts.split(',').map((s) => s.trim()).filter(Boolean);
  }
  if (!op.id.trim()) {
    op.id = primaryInput(op);
  }
  if (!op.id) return;
  emit('update:operations', [...props.operations, op]);
  newOp.value = buildEmpty(op.type);
}

function removeOp(index) {
  const updated = props.operations.filter((_, i) => i !== index);
  emit('update:operations', updated);
}

function moveOp(index, dir) {
  const ops = [...props.operations];
  const swap = index + dir;
  if (swap < 0 || swap >= ops.length) return;
  [ops[index], ops[swap]] = [ops[swap], ops[index]];
  emit('update:operations', ops);
}

function filterSelectValue(op) {
  return op.filter?.startsWith('z:') ? 'z:' : (op.filter ?? 'all');
}

function onFilterChange(op, value) {
  if (value === 'z:') {
    op.filter = 'z:' + (op.filterZ ?? 0);
  } else {
    op.filter = value;
  }
}

function onFilterZChange(op, value) {
  op.filterZ = parseFloat(value);
  op.filter = 'z:' + op.filterZ;
}

function normParts(parts) {
  if (Array.isArray(parts)) return parts;
  return (parts ?? '').split(',').map((s) => s.trim()).filter(Boolean);
}

function opSummary(op) {
  if (op.type === 'cut')       return `${op.outer} − ${op.inner}`;
  if (op.type === 'extrude')   return `${op.shape} h=${op.height} z=${op.zOffset ?? 0}`;
  if (op.type === 'fuse')      return normParts(op.parts).join(' + ');
  if (op.type === 'group')     return normParts(op.parts).join(', ');
  if (op.type === 'offset')    return `${op.shape} d=${op.distance}`;
  if (op.type === 'scale')     return `${op.shape} ×${op.factor}`;
  if (op.type === 'duplicate') return `← ${op.shape}`;
  if (op.type === 'translate') return `${op.shape} [${op.x},${op.y},${op.z}]`;
  if (op.type === 'rotate')    return `${op.shape} ${op.angle}° axis=[${op.ax},${op.ay},${op.az}]`;
  if (op.type === 'mirror')    return `${op.shape} ${op.plane}`;
  if (op.type === 'shell')     return `${op.shape} t=${op.thickness}`;
  if (op.type === 'fillet')    return `${op.shape} r=${op.radius} [${op.filter ?? 'all'}]`;
  if (op.type === 'chamfer')   return `${op.shape} d=${op.distance} [${op.filter ?? 'all'}]`;
  return '';
}
</script>

<template>
  <div class="panel-section">
    <div class="section-header">Operations</div>

    <ol class="item-list">
      <li v-for="(op, i) in operations" :key="i" class="item-row">
        <div class="op-order">
          <button class="nudge-btn" :disabled="i === 0" @click="moveOp(i, -1)">▴</button>
          <button class="nudge-btn" :disabled="i === operations.length - 1" @click="moveOp(i, 1)">▾</button>
        </div>
        <div class="op-info">
          <span class="item-id">{{ op.id }}</span>
          <span class="item-detail">{{ op.type }}: {{ opSummary(op) }}</span>
        </div>
        <button class="remove-btn" title="Remove" @click="removeOp(i)">×</button>
      </li>
      <li v-if="operations.length === 0" class="empty-note">No operations defined</li>
    </ol>

    <div class="add-form">
      <input v-model="newOp.id" class="input" placeholder="id" />
      <select v-model="newOp.type" class="input" @change="onTypeChange">
        <optgroup label="2D">
          <option value="cut">cut</option>
          <option value="offset">offset</option>
          <option value="scale">scale</option>
        </optgroup>
        <optgroup label="2D → 3D">
          <option value="extrude">extrude</option>
        </optgroup>
        <optgroup label="any">
          <option value="duplicate">duplicate</option>
          <option value="group">group</option>
        </optgroup>
        <optgroup label="3D">
          <option value="fuse">fuse</option>
          <option value="translate">translate</option>
          <option value="rotate">rotate</option>
          <option value="mirror">mirror</option>
          <option value="shell">shell</option>
          <option value="fillet">fillet</option>
          <option value="chamfer">chamfer</option>
        </optgroup>
      </select>

      <template v-if="newOp.type === 'cut'">
        <label class="param-label">outer</label>
        <select v-model="newOp.outer" class="input">
          <option value="" disabled>select</option>
          <optgroup v-if="sketchIds.length" label="Sketches">
            <option v-for="id in sketchIds" :key="id" :value="id">{{ id }}</option>
          </optgroup>
        </select>
        <label class="param-label">inner</label>
        <select v-model="newOp.inner" class="input">
          <option value="" disabled>select</option>
          <optgroup v-if="sketchIds.length" label="Sketches">
            <option v-for="id in sketchIds" :key="id" :value="id">{{ id }}</option>
          </optgroup>
        </select>
      </template>

      <template v-else-if="newOp.type === 'extrude'">
        <label class="param-label">shape</label>
        <select v-model="newOp.shape" class="input">
          <option value="" disabled>select</option>
          <optgroup v-if="sketchIds.length" label="Sketches">
            <option v-for="id in sketchIds" :key="id" :value="id">{{ id }}</option>
          </optgroup>
        </select>
        <label class="param-label">height</label>
        <input v-model.number="newOp.height" class="input" type="number" />
        <label class="param-label">z offset</label>
        <input v-model.number="newOp.zOffset" class="input" type="number" />
      </template>

      <template v-else-if="newOp.type === 'fuse' || newOp.type === 'group'">
        <label class="param-label">parts</label>
        <input v-model="newOp.parts" class="input full-span" placeholder="id1, id2, …" />
      </template>

      <template v-else-if="newOp.type === 'offset'">
        <label class="param-label">shape</label>
        <select v-model="newOp.shape" class="input">
          <option value="" disabled>select</option>
          <optgroup v-if="sketchIds.length" label="Sketches">
            <option v-for="id in sketchIds" :key="id" :value="id">{{ id }}</option>
          </optgroup>
        </select>
        <label class="param-label">distance</label>
        <input v-model.number="newOp.distance" class="input" type="number" step="0.5" />
      </template>

      <template v-else-if="newOp.type === 'scale'">
        <label class="param-label">shape</label>
        <select v-model="newOp.shape" class="input">
          <option value="" disabled>select</option>
          <optgroup v-if="sketchIds.length" label="Sketches">
            <option v-for="id in sketchIds" :key="id" :value="id">{{ id }}</option>
          </optgroup>
        </select>
        <label class="param-label">factor</label>
        <input v-model.number="newOp.factor" class="input" type="number" step="0.1" />
      </template>

      <template v-else-if="newOp.type === 'duplicate'">
        <label class="param-label">source</label>
        <select v-model="newOp.shape" class="input">
          <option value="" disabled>select</option>
          <optgroup v-if="sketchIds.length" label="Sketches">
            <option v-for="id in sketchIds" :key="id" :value="id">{{ id }}</option>
          </optgroup>
          <optgroup v-if="objectIds.length" label="Objects">
            <option v-for="id in objectIds" :key="id" :value="id">{{ id }}</option>
          </optgroup>
        </select>
      </template>

      <template v-else-if="newOp.type === 'translate'">
        <label class="param-label">shape</label>
        <select v-model="newOp.shape" class="input">
          <option value="" disabled>select</option>
          <optgroup v-if="objectIds.length" label="Objects">
            <option v-for="id in objectIds" :key="id" :value="id">{{ id }}</option>
          </optgroup>
        </select>
        <label class="param-label">x</label>
        <input v-model.number="newOp.x" class="input" type="number" />
        <label class="param-label">y</label>
        <input v-model.number="newOp.y" class="input" type="number" />
        <label class="param-label">z</label>
        <input v-model.number="newOp.z" class="input" type="number" />
      </template>

      <template v-else-if="newOp.type === 'rotate'">
        <label class="param-label">shape</label>
        <select v-model="newOp.shape" class="input">
          <option value="" disabled>select</option>
          <optgroup v-if="objectIds.length" label="Objects">
            <option v-for="id in objectIds" :key="id" :value="id">{{ id }}</option>
          </optgroup>
        </select>
        <label class="param-label">angle °</label>
        <input v-model.number="newOp.angle" class="input" type="number" />
        <label class="param-label">axis</label>
        <div class="triple-input">
          <input v-model.number="newOp.ax" class="input" type="number" placeholder="x" />
          <input v-model.number="newOp.ay" class="input" type="number" placeholder="y" />
          <input v-model.number="newOp.az" class="input" type="number" placeholder="z" />
        </div>
        <label class="param-label">center</label>
        <div class="triple-input">
          <input v-model.number="newOp.cx" class="input" type="number" placeholder="x" />
          <input v-model.number="newOp.cy" class="input" type="number" placeholder="y" />
          <input v-model.number="newOp.cz" class="input" type="number" placeholder="z" />
        </div>
      </template>

      <template v-else-if="newOp.type === 'mirror'">
        <label class="param-label">shape</label>
        <select v-model="newOp.shape" class="input">
          <option value="" disabled>select</option>
          <optgroup v-if="objectIds.length" label="Objects">
            <option v-for="id in objectIds" :key="id" :value="id">{{ id }}</option>
          </optgroup>
        </select>
        <label class="param-label">plane</label>
        <select v-model="newOp.plane" class="input">
          <option value="XY">XY</option>
          <option value="XZ">XZ</option>
          <option value="YZ">YZ</option>
        </select>
      </template>

      <template v-else-if="newOp.type === 'shell'">
        <label class="param-label">shape</label>
        <select v-model="newOp.shape" class="input">
          <option value="" disabled>select</option>
          <optgroup v-if="objectIds.length" label="Objects">
            <option v-for="id in objectIds" :key="id" :value="id">{{ id }}</option>
          </optgroup>
        </select>
        <label class="param-label">thickness</label>
        <input v-model.number="newOp.thickness" class="input" type="number" step="0.5" min="0.1" />
      </template>

      <template v-else-if="newOp.type === 'fillet'">
        <label class="param-label">shape</label>
        <select v-model="newOp.shape" class="input">
          <option value="" disabled>select</option>
          <optgroup v-if="objectIds.length" label="Objects">
            <option v-for="id in objectIds" :key="id" :value="id">{{ id }}</option>
          </optgroup>
        </select>
        <label class="param-label">radius</label>
        <input v-model.number="newOp.radius" class="input" type="number" step="0.5" min="0.1" />
        <label class="param-label">edges</label>
        <select :value="filterSelectValue(newOp)" class="input" @change="onFilterChange(newOp, $event.target.value)">
          <option value="all">all</option>
          <option value="top">top</option>
          <option value="bottom">bottom</option>
          <option value="front">front</option>
          <option value="back">back</option>
          <option value="left">left</option>
          <option value="right">right</option>
          <option value="vertical">vertical</option>
          <option value="horizontal">horizontal</option>
          <option value="z:">at Z…</option>
        </select>
        <template v-if="newOp.filter?.startsWith('z:')">
          <label class="param-label">Z</label>
          <input :value="newOp.filterZ" class="input" type="number" step="1" @change="onFilterZChange(newOp, $event.target.value)" />
        </template>
      </template>

      <template v-else-if="newOp.type === 'chamfer'">
        <label class="param-label">shape</label>
        <select v-model="newOp.shape" class="input">
          <option value="" disabled>select</option>
          <optgroup v-if="objectIds.length" label="Objects">
            <option v-for="id in objectIds" :key="id" :value="id">{{ id }}</option>
          </optgroup>
        </select>
        <label class="param-label">distance</label>
        <input v-model.number="newOp.distance" class="input" type="number" step="0.5" min="0.1" />
        <label class="param-label">edges</label>
        <select :value="filterSelectValue(newOp)" class="input" @change="onFilterChange(newOp, $event.target.value)">
          <option value="all">all</option>
          <option value="top">top</option>
          <option value="bottom">bottom</option>
          <option value="front">front</option>
          <option value="back">back</option>
          <option value="left">left</option>
          <option value="right">right</option>
          <option value="vertical">vertical</option>
          <option value="horizontal">horizontal</option>
          <option value="z:">at Z…</option>
        </select>
        <template v-if="newOp.filter?.startsWith('z:')">
          <label class="param-label">Z</label>
          <input :value="newOp.filterZ" class="input" type="number" step="1" @change="onFilterZChange(newOp, $event.target.value)" />
        </template>
      </template>

      <button class="add-btn" :disabled="!newOp.id.trim() && !primaryInput(newOp)" @click="addOp">+ Add</button>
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
  padding: 0.2rem 0.5rem 0.2rem 0.5rem;
  font-size: 0.78rem;
}

.op-order {
  display: flex;
  flex-direction: column;
  gap: 0;
}

.nudge-btn {
  background: none;
  border: none;
  color: #555;
  cursor: pointer;
  font-size: 0.6rem;
  padding: 0;
  line-height: 1.2;
}

.nudge-btn:hover:not(:disabled) {
  color: #aaa;
}

.nudge-btn:disabled {
  opacity: 0.2;
  cursor: default;
}

.op-info {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 0.1rem;
}

.item-id {
  font-weight: 600;
  color: #ccc;
}

.item-detail {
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

.full-span {
  grid-column: 1 / -1;
}

.triple-input {
  display: grid;
  grid-template-columns: 1fr 1fr 1fr;
  gap: 0.2rem;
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
