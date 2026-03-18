<script setup>
defineProps({
  status: { type: String, default: "" },
  statusError: { type: Boolean, default: false },
  loading: { type: Boolean, default: false },
  tolerance: { type: Number, default: 0.1 },
  angularTolerance: { type: Number, default: 12 },
});

defineEmits(["rebuild", "download-step", "download-stl", "update:tolerance", "update:angularTolerance"]);
</script>

<template>
  <footer class="toolbar">
    <button :disabled="loading" @click="$emit('rebuild')">Rebuild</button>
    <div class="divider"></div>
    <button :disabled="loading" @click="$emit('download-step')">Download STEP</button>
    <button :disabled="loading" @click="$emit('download-stl')">Download STL</button>

    <div class="divider"></div>

    <label class="quality-label">
      Tolerance
      <input
        type="range" min="0.05" max="1" step="0.01"
        :value="tolerance" :disabled="loading"
        @change="$emit('update:tolerance', parseFloat($event.target.value))"
      />
      <span class="quality-val">{{ tolerance }}mm</span>
    </label>

    <label class="quality-label">
      Angle
      <input
        type="range" min="6" max="30" step="1"
        :value="angularTolerance" :disabled="loading"
        @change="$emit('update:angularTolerance', parseFloat($event.target.value))"
      />
      <span class="quality-val">{{ angularTolerance }}°</span>
    </label>

    <div class="divider"></div>

    <div class="spacer"></div>

    <span class="status" :class="{ error: statusError }">{{ status }}</span>
  </footer>
</template>

<style scoped>
.toolbar {
  padding: 0.6rem 1.25rem;
  display: flex;
  align-items: center;
  gap: 0.75rem;
  background: #1e1e1e;
  border-top: 1px solid #333;
}

button {
  padding: 0.45rem 1.1rem;
  font-size: 0.875rem;
  border: none;
  border-radius: 6px;
  background: #2563eb;
  color: #fff;
  cursor: pointer;
}

button:disabled {
  background: #1e3a6e;
  color: #6b8fc7;
  cursor: not-allowed;
}

.divider {
  width: 1px;
  height: 1.5rem;
  background: #444;
  flex-shrink: 0;
}

.btn-upload {
  padding: 0.45rem 1.1rem;
  font-size: 0.875rem;
  border: 1px solid #444;
  border-radius: 6px;
  background: #2d2d2d;
  color: #eee;
  cursor: pointer;
}

.btn-upload:hover {
  background: #3a3a3a;
}

.btn-upload input {
  display: none;
}

.spacer {
  flex: 1;
}

.status {
  font-size: 0.8rem;
  color: #888;
}

.status.error {
  color: #f87171;
}

.quality-label {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  font-size: 0.8rem;
  color: #888;
}

.quality-label input[type="range"] {
  width: 80px;
  cursor: pointer;
  accent-color: #2563eb;
}

.quality-label input[type="range"]:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.quality-val {
  min-width: 3rem;
  font-variant-numeric: tabular-nums;
}
</style>
