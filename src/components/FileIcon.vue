<script setup lang="ts">
import { computed } from 'vue'

const props = defineProps<{ type: 'pdf' | 'word' | 'excel' }>()

/** A page in the type's colour with its label. */
const ICONS = {
  pdf: { color: '#d93025', fold: '#f6aea9', label: 'PDF', fontSize: 6.5 },
  word: { color: '#185abd', fold: '#a3bdf0', label: 'W', fontSize: 9 },
  excel: { color: '#107c41', fold: '#9fd5b5', label: 'X', fontSize: 9 },
}

const icon = computed(() => ICONS[props.type])
</script>

<template>
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path :fill="icon.color" d="M6 2h8l6 6v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2z" />
    <path :fill="icon.fold" d="M14 2v6h6z" />
    <text
      x="12"
      y="18.5"
      text-anchor="middle"
      :font-size="icon.fontSize"
      font-weight="700"
      fill="#fff"
      font-family="Arial, sans-serif"
    >{{ icon.label }}</text>
  </svg>
</template>
