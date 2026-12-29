<template>
  <main class="link-page">
    <div class="link-page-card">
      <LinkConfirmPanel v-if="url" :url="url" @cancel="leave" />
      <p v-else class="link-page-invalid" data-link-invalid role="alert">{{ invalidText }}</p>
    </div>
  </main>
</template>

<script setup>
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import LinkConfirmPanel from '@/components/link-confirm/LinkConfirmPanel.vue'
import { isWebUrl, safeHref } from '@/components/safe-mail/srcdoc.js'

defineOptions({ name: 'link' })

const { t, te } = useI18n()
const url = ref('')
const invalidText = computed(() => (
  te('linkConfirmInvalid') ? t('linkConfirmInvalid') : 'This link is invalid or not supported'
))

// The raw fragment, not route.hash: the router has already decoded that one.
function readTarget() {
  let value
  try {
    value = decodeURIComponent(window.location.hash.slice(1))
  } catch (err) {
    if (!(err instanceof URIError)) throw err
    return ''
  }
  const href = safeHref(value)
  return isWebUrl(href) ? href : ''
}

function update() {
  url.value = readTarget()
}

// The page is normally a tab of its own, which has nothing to go back to.
function leave() {
  if (window.history.length > 1) {
    window.history.back()
    return
  }
  window.close()
}

update()
onMounted(() => window.addEventListener('hashchange', update))
onUnmounted(() => window.removeEventListener('hashchange', update))
</script>

<style scoped>
.link-page {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 100%;
  padding: 16px;
  box-sizing: border-box;
  overflow: auto;
  font-family: system-ui, -apple-system, "Segoe UI", sans-serif;
  background: var(--el-bg-color-page, #f4f5f7);
}

.link-page-card {
  width: min(480px, 100%);
  padding: 24px 20px;
  box-sizing: border-box;
  background: var(--el-bg-color, #fff);
  border-radius: 12px;
  box-shadow: 0 12px 32px rgba(27, 31, 59, 0.12);
}

.link-page-invalid {
  margin: 0;
  text-align: center;
  color: var(--el-text-color-primary, #1f2329);
}
</style>
