<script setup>
defineProps({
  parts: {
    type: Array,
    default: () => [],
  },
  loading: Boolean,
});

defineEmits(["toggle-visibility", "download-part"]);
</script>

<template>
  <div class="layers-panel">
    <div class="layers-header">Layers</div>
    <ul class="layers-list">
      <li
        v-for="(part, i) in parts"
        :key="i"
        class="layer-row"
        :class="{ hidden: !part.visible }"
      >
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
      </li>
    </ul>
  </div>
</template>

<style scoped>
.layers-panel {
  display: flex;
  flex-direction: column;
  background: #1a1a1a;
  border-right: 1px solid #333;
  overflow-y: auto;
}

.layers-header {
  padding: 0.6rem 0.875rem;
  font-size: 0.7rem;
  font-weight: 600;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: #666;
  border-bottom: 1px solid #2a2a2a;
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
</style>
