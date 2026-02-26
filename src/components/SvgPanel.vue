<script setup>
import { ref } from 'vue';

const emit = defineEmits(['svg-loaded']);

const pasteText = ref('');
const pathCount = ref(0);
const fileName = ref('');
const showPaste = ref(false);

function onFileChange(e) {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = (ev) => {
    const content = ev.target.result;
    fileName.value = file.name;
    pasteText.value = '';
    emitParsed(file.name, content);
  };
  reader.readAsText(file);
  e.target.value = '';
}

function onPasteSubmit() {
  const content = pasteText.value.trim();
  if (!content) return;
  fileName.value = 'pasted SVG';
  emitParsed('pasted SVG', content);
}

function emitParsed(name, content) {
  const cleaned = content.replace(/<\?xml[^?]*\?>\s*/i, '');
  emit('svg-loaded', { name, content: cleaned });
}
</script>

<template>
  <div class="panel-section">
    <div class="section-header">SVG Import</div>

    <div class="import-area">
      <label class="file-btn">
        Choose file
        <input type="file" accept=".svg" @change="onFileChange" />
      </label>
      <span class="file-name">{{ fileName || 'no file loaded' }}</span>
    </div>

    <button class="toggle-paste" @click="showPaste = !showPaste">
      {{ showPaste ? '▴ hide paste' : '▾ paste SVG code' }}
    </button>

    <div v-if="showPaste" class="paste-area">
      <textarea
        v-model="pasteText"
        class="svg-textarea"
        placeholder="Paste SVG code here…"
        rows="6"
        spellcheck="false"
      />
      <button class="apply-btn" :disabled="!pasteText.trim()" @click="onPasteSubmit">Apply</button>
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

.import-area {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.5rem 0.75rem;
}

.file-btn {
  flex-shrink: 0;
  padding: 0.25rem 0.6rem;
  font-size: 0.75rem;
  border: 1px solid #3a3a3a;
  border-radius: 3px;
  background: #2a2a2a;
  color: #ccc;
  cursor: pointer;
  white-space: nowrap;
}

.file-btn:hover { background: #333; color: #eee; }

.file-btn input { display: none; }

.file-name {
  font-size: 0.72rem;
  color: #555;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.toggle-paste {
  display: block;
  width: 100%;
  background: none;
  border: none;
  border-top: 1px solid #222;
  color: #555;
  font-size: 0.7rem;
  padding: 0.3rem 0.75rem;
  text-align: left;
  cursor: pointer;
}

.toggle-paste:hover { color: #888; }

.paste-area {
  padding: 0 0.75rem 0.5rem;
  display: flex;
  flex-direction: column;
  gap: 0.3rem;
}

.svg-textarea {
  width: 100%;
  background: #1a1a1a;
  border: 1px solid #333;
  color: #aaa;
  border-radius: 3px;
  padding: 0.4rem;
  font-size: 0.68rem;
  font-family: monospace;
  resize: vertical;
  box-sizing: border-box;
}

.svg-textarea:focus { outline: none; border-color: #555; }

.apply-btn {
  align-self: flex-end;
  padding: 0.25rem 0.75rem;
  font-size: 0.75rem;
  border: 1px solid #3a3a3a;
  border-radius: 3px;
  background: #2a2a2a;
  color: #ccc;
  cursor: pointer;
}

.apply-btn:hover:not(:disabled) { background: #333; color: #eee; }

.apply-btn:disabled { opacity: 0.35; cursor: not-allowed; }
</style>
