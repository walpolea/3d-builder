<script setup>
defineProps({
  status: { type: String, default: "" },
  statusError: { type: Boolean, default: false },
  loading: { type: Boolean, default: false },
});

const emit = defineEmits(["download-step", "download-stl", "svg-loaded"]);

function onSvgChange(e) {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = (ev) => {
    emit("svg-loaded", { name: file.name, content: ev.target.result });
  };
  reader.readAsText(file);
  e.target.value = "";
}
</script>

<template>
  <footer class="toolbar">
    <button :disabled="loading" @click="$emit('download-step')">Download STEP</button>
    <button :disabled="loading" @click="$emit('download-stl')">Download STL</button>

    <div class="divider"></div>

    <label class="btn-upload" title="Load SVG file">
      Load SVG
      <input type="file" accept=".svg" @change="onSvgChange" />
    </label>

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
</style>
