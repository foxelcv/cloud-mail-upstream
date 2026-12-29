<template>
  <div v-if="email" class="box" :class="{ embedded }">
    <div class="header-actions">
      <ActionTip v-if="!embedded" :label="t('back')">
        <Icon class="icon" icon="material-symbols-light:arrow-back-ios-new" width="20" height="20" @click="handleBack"/>
      </ActionTip>
      <template v-else>
        <ActionTip :label="t('mailPaneClose')">
          <button type="button" class="icon-button pane-close" :aria-label="t('mailPaneClose')" @click="handleBack">
            <Icon icon="material-symbols-light:close" width="22" height="22"/>
          </button>
        </ActionTip>
        <ActionTip :label="t('mailPaneOpenPage')">
          <button type="button" class="icon-button pane-open-page" :aria-label="t('mailPaneOpenPage')" @click="emit('open-page')">
            <Icon icon="material-symbols-light:open-in-full" width="20" height="20"/>
          </button>
        </ActionTip>
      </template>
      <ActionTip v-if="canDelete" :label="t(source.delType === 'trash' ? 'deletePermanently' : 'delete')">
        <Icon class="icon delete-mail" icon="uiw:delete" width="16" height="16" @click="handleDelete"/>
      </ActionTip>
      <ActionTip v-if="summary && source.showStar" :label="t(summary.isStar ? 'unstar' : 'star')">
        <span class="star">
          <Icon class="icon" @click="changeStar" v-if="summary.isStar" icon="fluent-color:star-16" width="20" height="20"/>
          <Icon class="icon" @click="changeStar" v-else icon="solar:star-line-duotone" width="18.5" height="18.5"/>
        </span>
      </ActionTip>
      <ActionTip v-if="source.showReply" :label="t('reply')">
        <Icon class="icon" @click="openReply" icon="fluent-mdl2:reply" width="19" height="19" />
      </ActionTip>
      <ActionTip v-if="source.showReply" :label="t('forward')">
        <Icon class="icon" @click="openForward" icon="iconoir:arrow-up-right" width="20" height="20" />
      </ActionTip>
      <folder-menu v-if="canMove" :folders="emailStore.folders" :current-id="email.folderId"
                   :moving="moving" @move="handleMove" />
      <ActionTip v-if="source.delType === 'trash'" :label="t('restore')">
        <el-button link class="restore-button"
                   :aria-label="t('restore')" @click="handleRestore">
          <Icon icon="carbon:reset-alt" width="18" height="18" />
        </el-button>
      </ActionTip>
    </div>
    <div></div>
    <el-scrollbar ref="scrollbarRef" class="scrollbar">
      <div class="container">
        <div class="email-title">
          {{ email.subject }}
        </div>
        <div ref="contentRef" class="content">
          <div class="email-info">
            <div class="address-meta">
              <div class="send"><span class="send-source">{{$t('from')}}</span>
                <div class="send-name" ref="sendNameRef" :class="{ 'is-wrapped': senderWrapped }">
                  <span class="send-name-title">{{ email.name }}</span>
                  <span class="send-email"><<button type="button" class="address-copy" :title="t('copyAddressTip')" @click="copyToast(email.sendEmail, 'addressCopied')">{{ email.sendEmail }}</button>></span>
                  <span class="sent-via" v-if="sentViaEmail">
                    <el-tooltip effect="dark" :content="$t('sentVia', { email: sentViaEmail })">
                      <span>
                        <el-tag size="small" disable-transitions>{{ $t('sentViaTag') }}</el-tag>
                      </span>
                    </el-tooltip>
                  </span>
                </div>
              </div>
              <div class="receive" v-for="row in addressRows" :key="row.label"><span class="source">{{ $t(row.label) }}</span><span class="receive-email"><template v-for="(address, index) in row.addresses" :key="index"><template v-if="index">, </template><button type="button" class="address-copy" :title="t('copyAddressTip')" @click="copyToast(address, 'addressCopied')">{{ address }}</button></template></span></div>
              <div class="date">
                <div>{{ formatDetailDate(email.createTime) }}</div>
              </div>
            </div>
            <el-alert v-if="email.status === 3" :closable="false" :title="toMessage(email.message)" class="email-msg" type="error" show-icon />
            <el-alert v-if="email.status === 4" :closable="false" :title="$t('complained')" class="email-msg" type="warning" show-icon />
            <el-alert v-if="email.status === 5" :closable="false" :title="$t('delayed')" class="email-msg" type="warning" show-icon />
          </div>
          <div v-if="email.code" class="code-bar">
            <span>{{ t('mailCodeBar') }}</span>
            <strong class="code-value">{{ email.code }}</strong>
            <button type="button" class="code-copy" :title="t('copyCodeTip')" @click="copyToast(email.code, 'codeCopied')">{{ t('copy') }}</button>
          </div>
          <el-scrollbar v-if="detail" class="htm-scrollbar" :class="!email.attList?.length ? 'bottom-distance' : ''">
            <SafeMailRenderer
              ref="rendererRef"
              class="safe-mail-body"
              default-mode="html"
              :html="formatImage(email.content)"
              :text="email.text || ''"
              :code="email.code || ''"
              :link-confirm="settingStore.settings.linkConfirm !== 1"
              :forward-keys="embedded"
              @copy-value="onCopyValue"
              @frame-key="emit('frame-key', $event)"
            />
          </el-scrollbar>
          <div v-else-if="embedded && loadFailed" class="load-failed" role="alert">
            <span>{{ t('mailPaneLoadFailed') }}</span>
            <button type="button" class="load-retry" @click="load">{{ t('mailPaneRetry') }}</button>
          </div>
          <div v-else-if="embedded" class="load-pending" aria-busy="true"><Icon icon="eos-icons:loading" width="28" height="28"/></div>
          <div class="att" v-if="email.attList?.length > 0">
            <div class="att-title">
              <span>{{$t('attachments')}}</span>
              <span>{{$t('attCount',{total: email.attList.length})}}</span>
            </div>
            <div class="att-box">

              <div class="att-item" v-for="att in email.attList" :key="att.attId">
                <div class="att-icon" @click="showImage(att.key)">
                  <Icon v-bind="getIconByName(att.filename)" />
                </div>
                <div class="att-name" @click="showImage(att.key)">
                  {{ att.filename }}
                </div>
                <div class="att-size">{{ formatBytes(att.size) }}</div>
                <div class="opt-icon att-icon">
                  <Icon v-if="isImage(att.filename)" icon="hugeicons:view" width="22" height="22" @click="showImage(att.key)"/>
                  <a :href="cvtR2Url(att.key)" download>
                    <Icon icon="system-uicons:push-down" width="22" height="22"/>
                  </a>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </el-scrollbar>
    <el-image-viewer
        v-if="showPreview"
        :url-list="srcList"
        show-progress
        @close="showPreview = false"
    />
  </div>
</template>
<script setup>
import ActionTip from '@/components/email-scroll/action-tip.vue'
import {hasPerm} from '@/perm/perm.js'
import SafeMailRenderer from '@/components/safe-mail/index.vue'
import {computed, reactive, ref, watch, onMounted, onUnmounted, nextTick} from "vue";
import {useCopyToast} from '@/composables/useCopyToast.js'
import {useRoute, useRouter} from 'vue-router'
import FolderMenu from '@/components/email-scroll/folder-menu.vue'
import {useMailDetail} from '@/composables/useMailDetail.js'
import {useMailActions} from '@/composables/useMailActions.js'
import {emailDelete, emailRead, trashDelete} from "@/request/email.js";
import {Icon} from "@iconify/vue";
import {useEmailStore} from "@/store/email.js";
import {useUserStore} from '@/store/user.js'
import {useAccountStore} from "@/store/account.js";
import {formatDetailDate} from "@/utils/day.js";
import {starAdd, starCancel} from "@/request/star.js";
import {getExtName, formatBytes} from "@/utils/file-utils.js";
import {cvtR2Url,toOssDomain} from "@/utils/convert.js";
import {getIconByName} from "@/utils/icon-utils.js";
import {useSettingStore} from "@/store/setting.js";
import {allEmailDelete} from "@/request/all-email.js";
import {useUiStore} from "@/store/ui.js";
import {useI18n} from "vue-i18n";
import {EmailUnreadEnum} from "@/enums/email-enum.js";
import {planPageStep} from "@/utils/mail-page-scroll.js";
const props = defineProps({
  summary: {type: Object, default: null},
  // {mailbox, delType, showStar, showReply, showUnread}
  source: {type: Object, required: true},
  embedded: {type: Boolean, default: false}
})
const emit = defineEmits(['close', 'removed', 'open-page', 'frame-key'])

const { t } = useI18n()

const uiStore = useUiStore();
const settingStore = useSettingStore();
const accountStore = useAccountStore();
const emailStore = useEmailStore();
const router = useRouter()
const route = useRoute()
const copyToast = useCopyToast()
const sendNameRef = ref(null)
const senderWrapped = ref(false)
let senderResizeObserver = null

const showPreview = ref(false)
const srcList = reactive([])


const admin = computed(() => props.source.mailbox === 'all-mail')
const userId = useUserStore().user.userId
const readDetail = useMailDetail()
const emailId = computed(() => props.summary?.emailId)
const loadFailed = ref(false)
let loadVersion = 0
let disposed = false

// 路由页要把打开的邮件写进持久化(刷新可恢复);分栏只读内存缓存。
function peekDetail(id) {
  if (!id) return null
  return props.embedded
      ? emailStore.cachedDetail(id, admin.value)
      : emailStore.openDetail(id, admin.value, userId)
}

function wrapDetail(id, value) {
  return value ? {id, value} : null
}

const loaded = ref(wrapDetail(emailId.value, peekDetail(emailId.value)))
const detail = computed(() => loaded.value && loaded.value.id === emailId.value ? loaded.value.value : null)
// 列表提供当前邮件状态，缓存的详情只补充正文和附件。
const email = computed(() => {
  if (!detail.value) return props.summary
  const { content, text, attList } = detail.value
  return { ...detail.value, ...props.summary, content, text, attList }
})

async function load() {
  const version = ++loadVersion
  const id = emailId.value
  loadFailed.value = false
  if (!id) {
    loaded.value = null
    if (!props.embedded) router.replace({name: 'email'})
    return
  }
  // 先显示列表中的邮件头，正文与附件就绪后再替换。
  loaded.value = wrapDetail(id, peekDetail(id))
  if (!loaded.value) {
    const from = router.currentRoute.value
    let result = null
    if (props.embedded) {
      // 不用 readDetail:它在页面失活时作废请求,分栏会永远停在加载中。
      result = await emailStore.loadDetail(id, admin.value).catch(error => {
        console.error(error)
        return null
      })
    } else {
      await readDetail(id, admin.value)
      if (from !== router.currentRoute.value) return
    }
    if (disposed || version !== loadVersion || id !== emailId.value) return
    loaded.value = wrapDetail(id, props.embedded ? result : peekDetail(id))
    if (!loaded.value) {
      if (props.embedded) {
        loadFailed.value = true
      } else if (window.history.state?.back) {
        router.back()
      } else {
        router.replace({name: 'email'})
      }
      return
    }
  }
  markRead()
}

function markRead() {
  const {emailId: id, unread} = email.value
  if (props.source.showUnread && !admin.value && unread === EmailUnreadEnum.UNREAD) {
    emailRead([id]).then(() => {
      emailStore.updateCachedEmail(id, {unread: EmailUnreadEnum.READ})
    }).catch(console.error)
  }
}

onMounted(load)
watch(emailId, load)

watch(sendNameRef, el => {
  senderResizeObserver?.disconnect()
  if (!el) return
  senderResizeObserver ??= new ResizeObserver(updateSenderWrap)
  senderResizeObserver.observe(el)
  nextTick(updateSenderWrap)
})

const addressRows = computed(() => [
  {label: 'recipient', addresses: addressList(email.value?.recipient)},
  {label: 'cc', addresses: addressList(email.value?.cc)}
].filter(row => row.label === 'recipient' || row.addresses.length))

const canDelete = computed(() => hasPerm(props.source.delType === 'physics' ? 'all-email:delete' : 'email:delete'))

const scrollbarRef = ref(null)
const rendererRef = ref(null)
const contentRef = ref(null)

// 最后一块内容(正文或附件)的底边:它下面只剩边距,翻到这里就算读完。元素盒子不含外边距。
function contentBottom() {
  const blocks = [...(contentRef.value?.children ?? [])]
  return blocks.length ? Math.max(...blocks.map(el => el.getBoundingClientRect().bottom)) : undefined
}

function scrollState(element, scroller = element) {
  const {top, bottom} = element.getBoundingClientRect()
  return {top, bottom, clientHeight: scroller.clientHeight, scrollTop: scroller.scrollTop, scrollHeight: scroller.scrollHeight}
}

// 正文框内实际内容的高度。宁可偏大:偏小会把没看到的内容当空白,直接跳到下一封。
// scrollHeight 含溢出的浮动/定位子元素;邮件把 body 设成 100% 高时量不出空白,按没有空白处理。
function contentHeight(scroller) {
  const body = scroller.ownerDocument?.body
  if (!body) return undefined
  const rect = body.getBoundingClientRect()
  return Math.ceil(Math.max(body.scrollHeight, rect.height) + Math.max(0, rect.top + scroller.scrollTop))
}

// 空格连读的一步:'scrolled' 翻了一页;'end' 这个方向读完了;
// 'busy' 正文还没加载完 —— 宿主吃掉这一下,不能当成「已到底」跳到下一封。
function pageScroll(direction) {
  const wrap = scrollbarRef.value?.wrapRef
  if (!detail.value || !wrap) return 'busy'
  const found = rendererRef.value?.frameScroller?.() ?? null
  if (found === 'pending') return 'busy'
  const frame = found && {...scrollState(found.element, found.scroller), ...found.box(), contentHeight: contentHeight(found.scroller)}
  const plan = planPageStep({...scrollState(wrap), contentBottom: contentBottom()}, frame, direction)
  if (!plan) return 'end'
  const target = plan.target === 'frame' ? found.scroller : wrap
  target.scrollTop += plan.by
  return 'scrolled'
}

defineExpose({pageScroll})

function onCopyValue({kind, value}) {
  copyToast(value, kind === 'code' ? 'codeCopied' : 'addressCopied')
}

const sentViaEmail = computed(() => {
  const raw = String(email.value?.senderEmail || '').trim()
  if (!raw) return ''
  const matched = raw.match(/<([^>]+)>/)
  const address = (matched ? matched[1] : raw).trim()
  if (!address || address.toLowerCase() === String(email.value.sendEmail || '').trim().toLowerCase()) return ''
  return address
})

watch(() => accountStore.currentAccountId, () => {
  handleBack()
})


function contentWidth(el) {
  const range = document.createRange()
  range.selectNodeContents(el)
  const width = range.getBoundingClientRect().width
  range.detach()
  return width
}

function updateSenderWrap() {
  const root = sendNameRef.value
  if (!root) return
  const name = root.querySelector('.send-name-title')
  const mail = root.querySelector('.send-email')
  const tag = root.querySelector('.sent-via')
  if (!name || !mail) {
    senderWrapped.value = false
    return
  }
  const gap = 6
  let need = contentWidth(name) + gap + contentWidth(mail)
  if (tag) need += gap + contentWidth(tag)
  senderWrapped.value = need > root.clientWidth + 0.5
}


watch(
  () => [email.value?.name, email.value?.sendEmail, sentViaEmail.value],
  () => nextTick(updateSenderWrap)
)

// 嵌入分栏时 Esc 由宿主处理,避免一次按键关两层。
onMounted(() => {
  if (!props.embedded) window.addEventListener('keydown', handleKeyDown);
})

onUnmounted(() => {
  disposed = true
  window.removeEventListener('keydown', handleKeyDown);
  senderResizeObserver?.disconnect()
})

function handleKeyDown(event) {
  if (event.key !== 'Escape') return;
  if (showPreview.value) return;
  if (document.querySelector('.el-message-box')) return;
  const writeBox = document.querySelector('.write-box');
  if (writeBox && writeBox.offsetParent !== null) return;
  handleBack();
}

function openReply() {
  if (!detail.value) return
  uiStore.writerRef.openReply(email.value)
}

function openForward() {
  if (!detail.value) return
  uiStore.writerRef.openForward(email.value)
}

function toMessage(message) {
  return  message ? JSON.parse(message).message : '';
}

function formatImage(content) {
  content = content || '';
  const domain = settingStore.settings.r2Domain;
  return content.replace(/{{domain}}/g, toOssDomain(domain) + '/');
}

function showImage(key) {
  if (!isImage(key)) return;
  const url = cvtR2Url(key)
  srcList.length = 0
  srcList.push(url)
  showPreview.value = true
}

function isImage(filename) {
  return ['png', 'jpg', 'jpeg', 'bmp', 'gif','jfif'].includes(getExtName(filename))
}

function addressList(recipient) {
  if (!recipient) return []
  return JSON.parse(recipient).map(item => item.address).filter(Boolean)
}

async function changeStar() {
  const item = props.summary
  const id = item.emailId
  const inTrash = props.source.delType === 'trash'
  const next = item.isStar ? 0 : 1
  item.isStar = next
  try {
    await (next ? starAdd(id) : starCancel(id))
  } catch (error) {
    item.isStar = 1 - next
    console.error(error)
    return
  }
  emailStore.updateCachedEmail(id, {isStar: next})
  // 回收站的邮件在恢复后才进入星标列表。
  if (inTrash) return
  if (next) emailStore.starScroll?.addItem(item)
  else emailStore.starScroll?.deleteEmail([id])
}

function handleBack() {
  emit('close')
}

const {changeMail, restoreMail, moveMessages, moving} = useMailActions()
const canMove = computed(() => email.value?.emailId
    && ['inbox', 'sent', 'folder', 'starred'].includes(props.source.mailbox))

async function handleMove(folderId) {
  const id = email.value.emailId
  const source = route.fullPath
  if (await moveMessages(folderId, [id]) && route.fullPath === source && email.value.emailId === id) {
    emit('removed', [id])
  }
}

// 恢复成功后返回回收站列表，列表通过 mailChange 移除已恢复的邮件。
async function handleRestore() {
  const ids = [email.value.emailId]
  if (await restoreMail(ids)) emit('removed', ids)
}

// 同一封邮件可以从不同列表打开。根据来源选择删除接口和确认流程。
async function handleDelete() {
  const ids = [email.value.emailId]
  const type = props.source.delType
  let success
  if (type === 'physics') {
    success = await changeMail('physics', ids, allEmailDelete, 'delEmailConfirm')
  } else if (type === 'trash') {
    success = await changeMail('trashDelete', ids, trashDelete, 'trashDeleteConfirm')
  } else {
    success = await changeMail('move', ids, emailDelete)
  }
  if (success) emit('removed', ids)
}
</script>
<style scoped lang="scss">
.box {
  height: 100%;
  overflow: hidden;
}

.header-actions {
  padding: 9px 15px 9px;
  display: flex;
  align-items: center;
  gap: 22px;
  box-shadow: var(--header-actions-border);
  font-size: 18px;
  .restore-button {
    padding: 0;
    border: none;
    height: 20px;
  }
  .star {
    display: flex;
    align-items: center;
    justify-content: center;
    min-width: 21px;
  }
  .icon {
    cursor: pointer;
  }
}


.scrollbar {
  height: calc(100% - 38px);
  width: 100%;
}

.container {
  font-size: 14px;
  padding-left: 20px;
  padding-right: 20px;
  padding-top: 10px;
  @media (max-width: 1023px) {
    padding-left: 15px;
    padding-right: 15px;
  }

  .email-title {
    font-size: 20px;
    font-weight: bold;
    margin-bottom: 10px;
  }

  .htm-scrollbar {
  }

  .content {
    display: flex;
    flex-direction: column;

    .att {
      margin-top: 30px;
      margin-bottom: 30px;
      border: 1px solid var(--light-border-color);
      padding: 14px;
      border-radius: 6px;
      width: fit-content;
      .att-box {
        min-width: min(410px,calc(100vw - 60px));
        max-width: 600px;
        display: grid;
        gap: 12px;
        grid-template-rows: 1fr;
      }

      .att-title {
        margin-bottom: 8px;
        display: flex;
        justify-content: space-between;
        span:first-child {
          font-weight: bold;
        }
      }

      .att-item {
        cursor: pointer;
        div {
          align-self: center;
        }
        background: var(--light-ill);
        padding: 5px 7px;
        border-radius: 4px;
        align-self: start;
        display: grid;
        grid-template-columns: auto 1fr auto auto;
        .att-icon {
          display: grid;
        }

        .att-size {
          color: var(--secondary-text-color);
        }

        .att-name {
          margin-left: 8px;
          margin-right: 8px;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
          word-break: break-all;
        }

        .att-image {
          width: 60px;
          height: 60px;
          object-fit: contain;
        }

        .opt-icon {
          padding-left: 10px;
          color: var(--secondary-text-color);
          align-items: center;
          display: flex;
          gap: 8px;
          cursor: pointer;
          a {
            color: var(--secondary-text-color);
            align-items: center;
            display: flex;
          }
        }
      }
    }

    .email-info {

      border-bottom: 1px solid var(--light-border-color);
      margin-bottom: 20px;
      padding-bottom: 8px;
      @media (max-width: 1024px) {
        margin-bottom: 15px;
      }
      .date {
        color: var(--regular-text-color);
        margin-bottom: 6px;
      }

      .email-msg {
        max-width: 400px;
        width: fit-content;
        margin-bottom: 15px;
      }

      .address-meta {
        display: grid;
        grid-template-columns: max-content minmax(0, 1fr);
        column-gap: 10px;
        row-gap: 6px;
        align-items: baseline;
      }

      .send,
      .receive {
        display: contents;
      }

      .send {
        .send-name {
          color: var(--regular-text-color);
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          column-gap: 6px;

          .send-email {
            max-width: 100%;
            overflow-wrap: anywhere;
          }

          &.is-wrapped {
            .send-name-title {
              order: 1;
            }

            .sent-via {
              order: 2;
            }

            .send-email {
              order: 3;
              flex-basis: 100%;
            }
          }
        }
      }

      .receive {
        .receive-email {
          max-width: 700px;
          word-break: break-word;
        }
        span:nth-child(2) {
          color: var(--regular-text-color);
        }
      }

      .date {
        grid-column: 1 / -1;
      }

      .send-source,
      .source {
        white-space: nowrap;
        font-weight: bold;
        text-align: left;
      }
    }
  }
}

.address-copy {
  display: inline;
  margin: 0;
  padding: 0;
  border: 0;
  background: none;
  color: inherit;
  font: inherit;
  text-align: left;
  overflow-wrap: anywhere;
  user-select: text;
  cursor: pointer;

  &:hover, &:focus-visible {
    color: var(--el-color-primary);
    text-decoration: underline;
  }
}

.icon-button {
  display: flex;
  padding: 0;
  border: 0;
  background: none;
  color: inherit;
  cursor: pointer;
}

.code-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  width: fit-content;
  max-width: 100%;
  margin-bottom: 15px;
  padding: 8px 12px;
  border: 1px solid var(--light-border-color);
  border-radius: 6px;
  background: var(--light-ill);

  .code-value {
    font-size: 18px;
    font-family: ui-monospace, Consolas, monospace;
    letter-spacing: 1px;
    overflow-wrap: anywhere;
  }
}

.code-copy,
.load-retry {
  padding: 3px 12px;
  border: 1px solid var(--el-border-color);
  border-radius: 4px;
  background: var(--el-bg-color);
  color: var(--el-color-primary);
  font: inherit;
  cursor: pointer;
}

.load-pending {
  display: flex;
  justify-content: center;
  padding: 30px 0;
  color: var(--secondary-text-color);
}

.load-failed {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 20px 0;
  color: var(--secondary-text-color);
}

.box.embedded .container .content .att .att-box {
  min-width: 0;
}

.safe-mail-body {
  width: 100%;
  min-width: 0;
}

.bottom-distance {
  margin-bottom: 30px;
}


</style>
