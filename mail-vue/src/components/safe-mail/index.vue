<template>
  <div class="safe-mail">
    <div class="safe-mail-bar">
      <div class="safe-mail-toggle">
        <el-button
          size="small"
          :type="mode === 'text' ? 'primary' : 'default'"
          :disabled="!canShowText"
          @click="mode = 'text'"
        >{{ labels.plainText }}</el-button>
        <el-button
          size="small"
          :type="mode === 'html' ? 'primary' : 'default'"
          :disabled="!canShowHtml"
          @click="mode = 'html'"
        >{{ labels.html }}</el-button>
        <button
          v-if="showIframe"
          type="button"
          class="safe-mail-expand"
          data-testid="safe-mail-expand"
          @click="toggleExpanded"
        >{{ expanded ? labels.collapse : labels.expand }}</button>
      </div>
      <el-alert
        v-if="view.notice === 'noPlainText'"
        class="safe-mail-notice"
        type="info"
        :closable="false"
        :title="labels.noPlainText"
        show-icon
      />
      <el-alert
        v-if="injectFailed"
        class="safe-mail-notice"
        type="warning"
        :closable="false"
        :title="labels.renderFailed"
        show-icon
      />
    </div>
    <!-- One line on purpose: every newline inside <pre> would show up in the mail. -->
    <pre v-if="showText" class="safe-mail-text"><template v-for="(part, index) in textParts" :key="index"><a v-if="part.href" :href="part.href" target="_blank" rel="noopener noreferrer" @click="onTextLink($event, part)" @auxclick="onTextLink($event, part)">{{ part.text }}</a><mark v-else-if="part.kind === 'code' || part.kind === 'address'" :data-mail-copy="part.kind" role="button" tabindex="0" :title="titles[part.kind]" @click="emitCopy(part.kind, part.value)" @keydown.enter.prevent="emitCopy(part.kind, part.value)" @keydown.space.prevent="emitCopy(part.kind, part.value)">{{ part.text }}</mark><template v-else>{{ part.text }}</template></template></pre>
    <iframe
      v-else-if="showIframe"
      ref="frameRef"
      :key="code"
      class="safe-mail-frame"
      :style="{ height: frameHeight }"
      :sandbox="IFRAME_SANDBOX"
      :srcdoc="built.srcdoc"
      title="Email HTML"
      @load="onFrameLoad"
      @error="onFrameError"
    />
    <div v-else class="safe-mail-empty">{{ labels.empty }}</div>
    <LinkConfirmDialog
      v-if="pending"
      :url="pending.url"
      :return-focus="pending.returnFocus"
      @close="pending = null"
    />
  </div>
</template>
<script setup>
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import {
  IFRAME_SANDBOX,
  DEFAULT_FRAME_HEIGHT,
  EXPANDED_FRAME_HEIGHT,
  hasMeaningfulText,
  hasMeaningfulHtml,
  resolveView,
  tryBuildSrcdoc,
  supportsSrcdoc,
  safeHref,
  confirmUrl
} from './srcdoc.js'
import { highlightDocument } from './highlight.js'
import { splitPlainText } from '@/utils/mail-marks.js'
import LinkConfirmDialog from '@/components/link-confirm/LinkConfirmDialog.vue'

defineOptions({ name: 'SafeMailRenderer' })

const props = defineProps({
  text: { type: String, default: '' },
  html: { type: String, default: '' },
  content: { type: String, default: '' },
  height: { type: String, default: DEFAULT_FRAME_HEIGHT },
  defaultMode: {
    type: String,
    default: 'text',
    validator: (value) => value === 'text' || value === 'html'
  },
  code: { type: String, default: '' },
  linkConfirm: { type: Boolean, default: true },
  // Off by default: forwarding swallows Space, which would otherwise scroll the mail.
  forwardKeys: { type: Boolean, default: false }
})
const emit = defineEmits(['copy-value', 'frame-key'])
const FORWARDED_KEYS = ['Escape', ' ', 'ArrowUp', 'ArrowDown']
const pending = ref(null)

const { t, te, locale } = useI18n()
const mode = ref('text')
const expanded = ref(false)
const frameError = ref(false)
const frameRef = ref(null)
// 正文框 load 之前它的文档还是空的,宿主翻页会误判「已到底」。记住真正 load 完的那个文档:
// 切到纯文本再切回、keep-alive 重新挂上时框会重建 / 重载,当前文档换了就还没就绪。
let loadedDoc = null
const srcdocSupported = ref(supportsSrcdoc())
const frameHeight = computed(() => (
  expanded.value ? EXPANDED_FRAME_HEIGHT : props.height
))

const COPY = {
  zh: {
    plainText: '纯文本',
    html: 'HTML',
    noPlainText: '该邮件无纯文本版本',
    renderFailed: '无法显示 HTML，已改为纯文本',
    empty: '没有可显示的正文',
    expand: '展开',
    collapse: '收起',
    copyCode: '点击复制验证码',
    copyAddress: '点击复制邮箱地址'
  },
  en: {
    plainText: 'Plain text',
    html: 'HTML',
    noPlainText: 'This message has no plain-text version',
    renderFailed: 'Unable to display HTML. Showing plain text instead.',
    empty: 'No message body',
    expand: 'Expand',
    collapse: 'Collapse',
    copyCode: 'Click to copy the code',
    copyAddress: 'Click to copy the address'
  }
}

const I18N_KEYS = {
  plainText: 'safeMailPlainText',
  html: 'safeMailHtml',
  noPlainText: 'safeMailNoPlainText',
  renderFailed: 'safeMailRenderFailed',
  empty: 'safeMailEmpty',
  expand: 'safeMailExpand',
  collapse: 'safeMailCollapse',
  copyCode: 'copyCodeTip',
  copyAddress: 'copyAddressTip'
}

const htmlSource = computed(() => {
  if (hasMeaningfulHtml(props.html)) return props.html
  return props.content || ''
})

const labels = computed(() => {
  const lang = locale.value === 'zh' ? 'zh' : 'en'
  const pack = COPY[lang]
  const out = {}
  for (const key of Object.keys(pack)) {
    const i18nKey = I18N_KEYS[key]
    out[key] = i18nKey && te(i18nKey) ? t(i18nKey) : pack[key]
  }
  return out
})

watch(
  () => [props.text, htmlSource.value, props.defaultMode],
  () => {
    frameError.value = false
    expanded.value = false
    mode.value = resolveView({
      text: props.text,
      html: htmlSource.value,
      preferredDefault: props.defaultMode
    }).defaultMode
  },
  { immediate: true }
)

const view = computed(() => resolveView({
  text: props.text,
  html: htmlSource.value,
  mode: mode.value
}))

const built = computed(() => {
  if (!hasMeaningfulHtml(htmlSource.value)) return { ok: true, srcdoc: '' }
  return tryBuildSrcdoc(htmlSource.value, { linkConfirm: props.linkConfirm })
})

const injectFailed = computed(() => {
  if (!hasMeaningfulHtml(htmlSource.value)) return false
  return !built.value.ok || !srcdocSupported.value || frameError.value
})

const canShowText = computed(() => hasMeaningfulText(props.text))
const canShowHtml = computed(() => hasMeaningfulHtml(htmlSource.value))

const showIframe = computed(() => {
  return view.value.view === 'html'
    && built.value.ok
    && !!built.value.srcdoc
    && srcdocSupported.value
    && !frameError.value
})

const showText = computed(() => {
  if (showIframe.value) return false
  return canShowText.value
})

const titles = computed(() => ({ code: labels.value.copyCode, address: labels.value.copyAddress }))

const textParts = computed(() => splitPlainText(props.text, props.code).map((part) => {
  const url = part.kind === 'url' ? safeHref(part.value) : ''
  if (!url) return part
  return { ...part, url, href: props.linkConfirm ? confirmUrl(url) : url }
}))

// A popup left open over another mail would offer the previous mail's link.
watch(
  () => [props.text, htmlSource.value, props.linkConfirm],
  () => {
    pending.value = null
  }
)

function emitCopy(kind, value) {
  emit('copy-value', { kind, value })
}

function copyFromMark(mark) {
  const kind = mark.getAttribute('data-mail-copy')
  // The body may spell the code with spaces; what gets pasted is the stored value.
  emitCopy(kind, kind === 'code' ? props.code : mark.textContent)
}

function onTextLink(event, part) {
  if (!props.linkConfirm || (event.type === 'auxclick' && event.button !== 1)) return
  event.preventDefault()
  pending.value = { url: part.url, returnFocus: event.currentTarget }
}

// Frame nodes belong to another realm, so no instanceof checks in the handlers below.
function onFrameClick(event) {
  if (event.type === 'auxclick' && event.button !== 1) return
  const link = event.target.closest?.('[data-safe-link]')
  if (link) {
    event.preventDefault()
    pending.value = { url: link.getAttribute('data-safe-link'), returnFocus: link }
    return
  }
  const mark = event.type === 'click' && event.target.closest?.('mark[data-mail-copy]')
  if (mark) copyFromMark(mark)
}

function onFrameKeydown(event) {
  const { key, shiftKey, repeat, target } = event
  if ((key === 'Enter' || key === ' ') && target.matches?.('mark[data-mail-copy]')) {
    event.preventDefault()
    copyFromMark(target)
    return
  }
  if (!props.forwardKeys || !FORWARDED_KEYS.includes(key)) return
  if (event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return
  if (target.closest?.('input,textarea,select,button,[contenteditable]')) return
  if (key === 'Escape' || key === ' ') event.preventDefault()
  emit('frame-key', { key, shiftKey, repeat })
}

// WebKit (bug 218086) never calls these listeners in a frame without allow-scripts;
// there the rewritten href opens the /link page instead.
function onFrameLoad(event) {
  const doc = event.target.contentDocument
  if (!doc) return
  loadedDoc = doc
  highlightDocument(doc, props.code, titles.value)
  doc.addEventListener('click', onFrameClick)
  doc.addEventListener('auxclick', onFrameClick)
  doc.addEventListener('keydown', onFrameKeydown)
}

// 给宿主的空格连读用:null = 没有正文框(纯文本);'pending' = 正文框还没加载完。
// 框是 allow-same-origin,宿主可以直接读写它的滚动位置(框内仍然不能跑脚本)。
function frameScroller() {
  if (!showIframe.value) return null
  const element = frameRef.value
  const doc = element?.contentDocument
  if (!doc || doc !== loadedDoc) return 'pending'
  const scroller = scrollingNode(doc)
  return { element, scroller, box: () => clientBox(element, scroller) }
}

// 平时滚的是文档根。邮件样式 html,body{height:100%}(Mailchimp 等模板自带)再加上
// 注入的 overflow:auto,正文在 body 里滚,根只剩注入的内边距那点余量 —— 选可滚范围大的那个,
// 只看根会把整封长信当成已读完。
function scrollingNode(doc) {
  const root = doc.scrollingElement || doc.documentElement
  const body = doc.body
  const range = node => node.scrollHeight - node.clientHeight
  // 内容溢出不等于能滚:发件人写了 body{overflow:visible} 时溢出由根接管,选 body 空格会原地不动。
  const style = body && doc.defaultView?.getComputedStyle(body)
  const bodyScrolls = body && body !== root && body.clientHeight > 0
    && /^(auto|scroll|overlay)$/.test(style?.overflowY || style?.overflow || '')
  return bodyScrolls && range(body) > Math.max(2, range(root)) ? body : root
}

// 滚动节点的可见区域(宿主视口坐标)。根就是整个框;body 的盒子是框内坐标,
// 换算后裁到框内 —— 高度受限的 body 比框小,按整个框算步长会跳过内容。
function clientBox(element, scroller) {
  const frame = element.getBoundingClientRect()
  const doc = scroller.ownerDocument
  if (scroller === (doc.scrollingElement || doc.documentElement)) return { top: frame.top, bottom: frame.bottom }
  const top = frame.top + (element.clientTop || 0) + scroller.getBoundingClientRect().top + (scroller.clientTop || 0)
  return { top: Math.max(frame.top, top), bottom: Math.min(frame.bottom, top + scroller.clientHeight) }
}

defineExpose({ frameScroller })

function toggleExpanded() {
  expanded.value = !expanded.value
}

function onFrameError() {
  console.error('[SafeMailRenderer] iframe failed to load')
  frameError.value = true
}
</script>

<style scoped>
.safe-mail {
  width: 100%;
  min-width: 0;
}

.safe-mail-bar {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-bottom: 8px;
}

.safe-mail-toggle {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.safe-mail-expand {
  margin: 0;
  padding: 5px 11px;
  border: 1px solid var(--el-border-color, #dcdfe6);
  border-radius: 4px;
  background: transparent;
  color: var(--el-text-color-regular, #606266);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}

.safe-mail-notice {
  width: fit-content;
  max-width: 100%;
}

.safe-mail-text {
  margin: 0;
  font-family: inherit;
  white-space: pre-wrap;
  word-break: break-word;
  color: var(--el-text-color-primary);
}

.safe-mail-text mark {
  padding: 0;
  color: #1f1f1f;
  background: #ffe58f;
  border-radius: 2px;
  cursor: pointer;
}

.safe-mail-text a {
  color: var(--el-color-primary, #3b5bdb);
}

.safe-mail-frame {
  display: block;
  width: 100%;
  min-height: 560px;
  border: 1px solid var(--el-border-color, #dcdfe6);
  background: #fff;
  overflow: auto;
}

.safe-mail-empty {
  color: var(--el-text-color-secondary);
}
</style>
