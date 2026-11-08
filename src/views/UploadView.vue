<script setup lang="ts">
import { ref } from 'vue'
import { useUploadWidget } from '@/composables/useUploadWidget'

const uploads = ref<{ name: string; url: string }[]>([])
const uploader = useUploadWidget()

function openUploader() {
  uploader.open({
    onUploaded: (asset) => uploads.value.push({ name: asset.original_filename, url: asset.secure_url }),
  })
}
</script>

<template>
  <main class="upload">
    <h1>Upload</h1>
    <button :disabled="uploader.opening.value" @click="openUploader">
      {{ uploader.opening.value ? 'Preparing…' : 'Upload files' }}
    </button>
    <p v-if="uploader.error.value" class="error">{{ uploader.error.value }}</p>
    <ul>
      <li v-for="u in uploads" :key="u.url">
        <a :href="u.url" target="_blank" rel="noopener">{{ u.name }}</a>
      </li>
    </ul>
  </main>
</template>

<style scoped>
.upload {
  padding: 2rem 0;
}

button {
  padding: 0.6rem 1.2rem;
  font-size: 1rem;
  cursor: pointer;
}

.error {
  color: #c0392b;
  margin-top: 1rem;
}

ul {
  margin-top: 1rem;
}
</style>
