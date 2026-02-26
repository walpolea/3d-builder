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

const allIds = computed(() => [
  ...props.shapeIds,
  ...props.operations.map((op) => op.id),
]);

function buildEmpty(type) {
  if (type === 'cut')     return { id: '', type: 'cut',    outer: '', inner: '' };
  if (type === 'extrude') return { id: '', type: 'extrude', shape: '', height: 10, zOffset: 0 };
  if (type === 'fuse')    return { id: '', type: 'fuse',   parts: '' };
  if (type === 'scale')   return { id: '', type: 'scale',  shape: '', factor: 1 };
  return { id: '', type };
}

function onTypeChange() {
  const id = newOp.value.id;
  newOp.value = { ...buildEmpty(newOp.value.type), id };
}

function addOp() {
  const op = { ...newOp.value };
  if (!op.id.trim()) return;
  if (op.type === 'fuse') {
    op.parts = op.parts.split(',').map((s) => s.trim()).filter(Boolean);
  }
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

function opSummary(op) {
  if (op.type === 'cut')     return `${op.outer} − ${op.inner}`;
  if (op.type === 'extrude') return `${op.shape} h=${op.height} z=${op.zOffset ?? 0}`;
  if (op.type === 'fuse')    return (op.parts ?? []).join(' + ');
  if (op.type === 'scale')   return `${op.shape} ×${op.factor}`;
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
        <option value="cut">cut</option>
        <option value="extrude">extrude</option>
        <option value="fuse">fuse</option>
        <option value="scale">scale</option>
      </select>

      <template v-if="newOp.type === 'cut'">
        <label class="param-label">outer</label>
        <select v-model="newOp.outer" class="input">
          <option value="" disabled>select</option>
          <option v-for="id in allIds" :key="id" :value="id">{{ id }}</option>
        </select>
        <label class="param-label">inner</label>
        <select v-model="newOp.inner" class="input">
          <option value="" disabled>select</option>
          <option v-for="id in allIds" :key="id" :value="id">{{ id }}</option>
        </select>
      </template>

      <template v-else-if="newOp.type === 'extrude'">
        <label class="param-label">shape</label>
        <select v-model="newOp.shape" class="input">
          <option value="" disabled>select</option>
          <option v-for="id in allIds" :key="id" :value="id">{{ id }}</option>
        </select>
        <label class="param-label">height</label>
        <input v-model.number="newOp.height" class="input" type="number" />
        <label class="param-label">z offset</label>
        <input v-model.number="newOp.zOffset" class="input" type="number" />
      </template>

      <template v-else-if="newOp.type === 'fuse'">
        <label class="param-label">parts</label>
        <input v-model="newOp.parts" class="input full-span" placeholder="id1, id2, …" />
      </template>

      <template v-else-if="newOp.type === 'scale'">
        <label class="param-label">shape</label>
        <select v-model="newOp.shape" class="input">
          <option value="" disabled>select</option>
          <option v-for="id in allIds" :key="id" :value="id">{{ id }}</option>
        </select>
        <label class="param-label">factor</label>
        <input v-model.number="newOp.factor" class="input" type="number" step="0.1" />
      </template>

      <button class="add-btn" :disabled="!newOp.id.trim()" @click="addOp">+ Add</button>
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
