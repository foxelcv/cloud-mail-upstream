<template>
  <div class="split-handle" :class="direction" role="separator" tabindex="0"
       :aria-orientation="direction === 'right' ? 'vertical' : 'horizontal'"
       :aria-label="label"
       :aria-valuenow="Math.round(ratio * 100)"
       :aria-valuemin="RATIO_MIN * 100"
       :aria-valuemax="RATIO_MAX * 100"
       @pointerdown="start" @pointermove="move" @pointerup="stop" @pointercancel="stop"
       @lostpointercapture="stop" @keydown="onKeydown"/>
</template>

<script setup>
import {clampRatio, RATIO_MAX, RATIO_MIN} from '@/utils/mail-view.js'

const props = defineProps({
  direction: {type: String, required: true},
  ratio: {type: Number, required: true},
  label: {type: String, required: true}
})
const emit = defineEmits(['update:ratio'])

const STEP = 0.02
let dragging = false

function start(event) {
  if (event.button !== 0) return
  event.preventDefault()
  dragging = true
  // 捕获指针:否则指针进入正文 iframe 后,移动事件会被 iframe 吃掉。
  event.currentTarget.setPointerCapture?.(event.pointerId)
}

function move(event) {
  if (!dragging) return
  const rect = event.currentTarget.parentElement.getBoundingClientRect()
  const ratio = props.direction === 'right'
      ? (event.clientX - rect.left) / rect.width
      : (event.clientY - rect.top) / rect.height
  if (Number.isFinite(ratio)) emit('update:ratio', clampRatio(ratio))
}

function stop() {
  dragging = false
}

function onKeydown(event) {
  const [less, more] = props.direction === 'right' ? ['ArrowLeft', 'ArrowRight'] : ['ArrowUp', 'ArrowDown']
  const next = {
    [less]: props.ratio - STEP,
    [more]: props.ratio + STEP,
    Home: RATIO_MIN,
    End: RATIO_MAX
  }[event.key]
  if (next === undefined) return
  event.preventDefault()
  emit('update:ratio', clampRatio(next))
}
</script>

<style scoped>
.split-handle {
  flex: 0 0 6px;
  background: var(--el-border-color-lighter);
  touch-action: none;
}

.split-handle.right {
  cursor: col-resize;
}

.split-handle.bottom {
  cursor: row-resize;
}

.split-handle:hover,
.split-handle:focus-visible {
  background: var(--el-color-primary-light-5);
  outline: none;
}
</style>
