<template>
  <Teleport to="body">
    <div class="link-dialog-backdrop" @click.self="emit('close')">
      <div
        ref="box"
        class="link-dialog"
        role="dialog"
        aria-modal="true"
        :aria-labelledby="titleId"
        tabindex="-1"
        @keydown="onKeydown"
      >
        <LinkConfirmPanel :url="url" :title-id="titleId" @cancel="emit('close')" @opened="emit('close')" />
      </div>
    </div>
  </Teleport>
</template>

<script setup>
import { onMounted, onUnmounted, ref } from 'vue'
import LinkConfirmPanel from './LinkConfirmPanel.vue'

const props = defineProps({
  url: { type: String, required: true },
  // The clicked link may live inside the mail frame, where document.activeElement
  // only names the frame itself.
  returnFocus: { type: Object, default: null }
})
const emit = defineEmits(['close'])

const titleId = `link-confirm-title-${Math.random().toString(36).slice(2, 8)}`
const box = ref(null)
const opener = props.returnFocus || document.activeElement

// Focus starts on cancel, so a stray Enter does not leave the page.
onMounted(() => box.value.querySelector('[data-link-cancel]').focus())

onUnmounted(() => {
  if (opener && opener.isConnected) opener.focus()
})

function onKeydown(event) {
  // Keys handled here must not also drive the list or pane behind the dialog.
  event.stopPropagation()
  if (event.key === 'Escape') {
    event.preventDefault()
    emit('close')
    return
  }
  if (event.key !== 'Tab') return
  const items = [...box.value.querySelectorAll('button, textarea.is-visible')]
  const first = items[0]
  const last = items[items.length - 1]
  const edge = event.shiftKey ? first : last
  if (document.activeElement === edge || document.activeElement === box.value) {
    event.preventDefault()
    ;(event.shiftKey ? last : first).focus()
  }
}
</script>

<style scoped>
.link-dialog-backdrop {
  position: fixed;
  inset: 0;
  z-index: 9999;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
  box-sizing: border-box;
  background: rgba(0, 0, 0, 0.5);
}

.link-dialog {
  width: min(480px, 100%);
  max-height: 100%;
  overflow: auto;
  padding: 20px;
  box-sizing: border-box;
  background: var(--el-bg-color-overlay, #fff);
  border-radius: 12px;
  box-shadow: 0 16px 48px rgba(0, 0, 0, 0.3);
}
</style>
