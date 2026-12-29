<template>
  <div class="link-panel">
    <h2 :id="titleId" class="link-panel-title">{{ tx('linkConfirmTitle', 'Opening an external link') }}</h2>
    <p class="link-panel-tip">{{ tx('linkConfirmTip', 'This link came from an email. Check that you trust the address before continuing.') }}</p>
    <p class="link-panel-label">{{ tx('linkConfirmHost', 'Destination') }}</p>
    <p class="link-panel-url" data-link-url>{{ parts.before }}<strong>{{ parts.host }}</strong>{{ parts.after }}</p>
    <p v-if="punycode" class="link-panel-warn" data-link-punycode>
      {{ tx('linkConfirmPunycode', 'This domain uses special characters. Its actual name is') }} <strong>{{ punycode }}</strong>
    </p>

    <textarea
      class="link-panel-select"
      :class="{ 'is-visible': copyResult === 'manual' }"
      :ref="bindSelectable"
      readonly
      rows="3"
      :value="url"
      :tabindex="copyResult === 'manual' ? 0 : -1"
      :aria-label="tx('linkConfirmCopy', 'Copy link')"
    ></textarea>
    <p v-if="copyResult" :key="copyAttempt" class="link-panel-status" role="status">{{
      copyResult === 'copied'
        ? tx('linkConfirmCopied', 'Link copied')
        : tx('linkConfirmCopyManual', 'Select the link and copy it yourself')
    }}</p>

    <div class="link-panel-actions">
      <button type="button" class="is-primary" data-link-go @click="go">{{ tx('linkConfirmGo', 'Open link') }}</button>
      <button type="button" data-link-copy @click="copyUrl">{{ tx('linkConfirmCopy', 'Copy link') }}</button>
      <button type="button" data-link-cancel @click="emit('cancel')">{{ tx('cancel', 'Cancel') }}</button>
    </div>
  </div>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useCopyWithFallback } from '@/composables/useCopyWithFallback.js'

// Shared by the in-page dialog and the /link page. The share page uses it too, so no
// Element Plus and no logged-in store.
const props = defineProps({
  url: { type: String, required: true },
  titleId: { type: String, default: 'link-confirm-title' }
})
const emit = defineEmits(['cancel', 'opened'])

const { t, te } = useI18n()
const { copy, selectableRef } = useCopyWithFallback()
const copyResult = ref('')
const copyAttempt = ref(0)

function tx(key, fallback) {
  return te(key) ? t(key) : fallback
}

const parsed = computed(() => new URL(props.url))

const parts = computed(() => {
  const { href, protocol, hostname, username, password } = parsed.value
  let start = protocol.length + 2
  if (username || password) start = href.indexOf('@', start) + 1
  return {
    before: href.slice(0, start),
    host: hostname,
    after: href.slice(start + hostname.length)
  }
})

const punycode = computed(() => (
  parsed.value.hostname.split('.').some((label) => label.startsWith('xn--'))
    ? parsed.value.hostname
    : ''
))

watch(() => props.url, () => {
  copyResult.value = ''
})

function bindSelectable(el) {
  selectableRef.value = el
}

function go() {
  window.open(parsed.value.href, '_blank', 'noopener,noreferrer')
  emit('opened')
}

async function copyUrl() {
  const result = await copy(props.url)
  copyAttempt.value += 1
  copyResult.value = result.copied ? 'copied' : 'manual'
}
</script>

<style scoped>
.link-panel {
  color: var(--el-text-color-primary, #1f2329);
  font-size: 14px;
  line-height: 1.5;
  text-align: left;
}

.link-panel-title {
  margin: 0 0 8px;
  font-size: 17px;
}

.link-panel-tip,
.link-panel-label,
.link-panel-status {
  margin: 0 0 8px;
  color: var(--el-text-color-secondary, #606266);
  font-size: 13px;
}

.link-panel-url {
  max-height: 30vh;
  margin: 0 0 12px;
  padding: 10px 12px;
  overflow: auto;
  overflow-wrap: anywhere;
  word-break: break-all;
  color: var(--el-text-color-regular, #606266);
  background: var(--el-fill-color-light, #f5f7fa);
  border-radius: 8px;
}

.link-panel-url strong {
  color: var(--el-text-color-primary, #1f2329);
  font-size: 16px;
}

.link-panel-warn {
  margin: 0 0 12px;
  padding: 8px 12px;
  overflow-wrap: anywhere;
  background: rgba(240, 140, 0, 0.14);
  border: 1px solid #f08c00;
  border-radius: 8px;
}

.link-panel-select {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  border: 0;
}

.link-panel-select.is-visible {
  position: static;
  display: block;
  width: 100%;
  height: auto;
  margin: 0 0 8px;
  padding: 8px;
  clip: auto;
  overflow: auto;
  box-sizing: border-box;
  font: inherit;
  color: inherit;
  background: transparent;
  border: 1px solid var(--el-border-color, #dcdfe6);
  border-radius: 8px;
}

.link-panel-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.link-panel-actions button {
  flex: 1 1 96px;
  min-height: 44px;
  padding: 8px 12px;
  font: inherit;
  color: var(--el-text-color-primary, #1f2329);
  background: transparent;
  border: 1px solid var(--el-border-color, #dcdfe6);
  border-radius: 8px;
  cursor: pointer;
}

.link-panel-actions button.is-primary {
  color: #fff;
  background: var(--el-color-primary, #3b5bdb);
  border-color: var(--el-color-primary, #3b5bdb);
}

.link-panel-actions button:focus-visible {
  outline: 2px solid var(--el-color-primary, #3b5bdb);
  outline-offset: 2px;
}
</style>
