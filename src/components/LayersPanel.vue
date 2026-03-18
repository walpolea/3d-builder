<script setup>
import { ref, computed } from 'vue';

const props = defineProps({
  parts: {
    type: Array,
    default: () => [],
  },
  loading: Boolean,
  // { [name]: { x, y, z } }
  objectStates: {
    type: Object,
    default: () => ({}),
  },
});

const emit = defineEmits(['toggle-visibility', 'toggle-all', 'download-part', 'update:objectStates']);

const allVisible = computed(() => props.parts.every(p => p.visible));

function getState(name) {
  return props.objectStates[name] ?? { x: 0, y: 0, z: 0 };
}

function patchState(name, patch) {
  emit('update:objectStates', {
    ...props.objectStates,
    [name]: { ...getState(name), ...patch },
  });
}

const expanded = ref(null);
function toggleExpand(name) {
  expanded.value = expanded.value === name ? null : name;
}
</script>

<template>
  <div class="layers-panel">
    <div class="layers-header">
      Objects
      <div class="header-actions">
        <button class="header-btn" title="Show all" @click="$emit('toggle-all', true)">Show all</button>
        <button class="header-btn" title="Hide all" @click="$emit('toggle-all', false)">Hide all</button>
      </div>
    </div>
    <ul class="layers-list">
      <li
        v-for="(part, i) in parts"
        :key="i"
        :class="{ hidden: !part.visible }"
      >
        <div class="layer-row">
          <button
            class="visibility-btn"
            :title="part.visible ? 'Hide' : 'Show'"
            @click="$emit('toggle-visibility', i)"
          >
            <svg v-if="part.visible" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/>
              <circle cx="12" cy="12" r="3"/>
            </svg>
            <svg v-else viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/>
              <line x1="1" y1="1" x2="23" y2="23"/>
            </svg>
          </button>
          <span class="layer-name">{{ part.name }}</span>
          <button class="icon-btn" :class="{ active: expanded === part.name }" title="Position" @click="toggleExpand(part.name)">⌖</button>
          <button
            class="download-btn"
            :disabled="loading"
            title="Download STL"
            @click="$emit('download-part', i)"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
              <polyline points="7 10 12 15 17 10"/>
              <line x1="12" y1="15" x2="12" y2="3"/>
            </svg>
          </button>
        </div>
        <div v-if="expanded === part.name" class="position-row">
          <label class="pos-label">x</label>
          <input class="pos-input" type="number" :value="getState(part.name).x" @change="patchState(part.name, { x: +$event.target.value })" />
          <label class="pos-label">y</label>
          <input class="pos-input" type="number" :value="getState(part.name).y" @change="patchState(part.name, { y: +$event.target.value })" />
          <label class="pos-label">z</label>
          <input class="pos-input" type="number" :value="getState(part.name).z" @change="patchState(part.name, { z: +$event.target.value })" />
        </div>
      </li>
    </ul>
  </div>
</template>

<style scoped>
.layers-panel {
  display: flex;
  flex-direction: column;
}

.layers-header {
  padding: 0.4rem 0.875rem;
  font-size: 0.7rem;
  font-weight: 600;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: #666;
  border-bottom: 1px solid #2a2a2a;
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

.header-actions {
  margin-left: auto;
  display: flex;
  gap: 0.25rem;
}

.header-btn {
  background: none;
  border: 1px solid #333;
  color: #555;
  font-size: 0.65rem;
  padding: 0.15rem 0.4rem;
  border-radius: 3px;
  cursor: pointer;
  letter-spacing: 0;
  text-transform: none;
  font-weight: 400;
}

.header-btn:hover {
  color: #aaa;
  border-color: #555;
}

.layers-list {
  list-style: none;
  margin: 0;
  padding: 0.25rem 0;
}

.layer-row {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  padding: 0.3rem 0.5rem 0.3rem 0.75rem;
}

.layer-row.hidden .layer-name {
  opacity: 0.35;
}

.layer-name {
  flex: 1;
  font-size: 0.8rem;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.visibility-btn,
.download-btn {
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

.visibility-btn:hover,
.download-btn:hover:not(:disabled) {
  color: #eee;
  background: #2a2a2a;
}

.download-btn:disabled {
  opacity: 0.3;
  cursor: not-allowed;
}

.visibility-btn svg,
.download-btn svg {
  width: 14px;
  height: 14px;
}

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

.position-row {
  display: grid;
  grid-template-columns: auto 1fr auto 1fr auto 1fr;
  gap: 0.25rem;
  padding: 0.2rem 0.5rem 0.35rem 2.5rem;
  align-items: center;
}

.pos-label {
  font-size: 0.68rem;
  color: #666;
}

.pos-input {
  background: #252525;
  border: 1px solid #333;
  color: #ccc;
  border-radius: 3px;
  padding: 0.15rem 0.3rem;
  font-size: 0.75rem;
  width: 100%;
}

.pos-input:focus {
  outline: none;
  border-color: #555;
}
</style>
