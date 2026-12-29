<template>
  <div class="email-list-box">
    <div ref="splitRef" class="split" :class="viewMode">
      <div class="list-area" :style="viewMode === 'page' ? null : {flex: `0 0 ${ratio * 100}%`}">
    <emailScroll ref="sysEmailScroll"
                 :compact="compact"
                 :active-id="activeId"
                 keyboard-nav
                 :get-emailList="getEmailList"
                 :email-delete="allEmailDelete"
                 :star-add="starAdd"
                 :star-cancel="starCancel"
                 :show-star="false"
                 show-user-info
                 show-status
                 actionLeft="4px"
                 :show-account-icon="false"
                 :time-sort="params.timeSort"
                 :item-height="65"
                 @jump="onRowClick"
                 @refresh-success="onRefreshSuccess"
                 @right-search="rightSearch"
                 :search-params="allEmailStore.searchParams"
                 :type="'all-email'"

    >
      <template #first>
        <ActionTip :label="t('clearEmail')">
          <Icon class="icon" icon="fluent:broom-sparkle-16-regular" width="22" height="22" @click="openBathDelete"/>
        </ActionTip>
        <el-dropdown trigger="click" @command="mode => uiStore.mailViewMode = mode">
          <span class="view-trigger">
            <ActionTip :label="viewLabel">
              <button type="button" class="tool-button view-mode" :aria-label="viewLabel">
                <Icon :icon="VIEW_ICONS[uiStore.mailViewMode]" width="20" height="20"/>
              </button>
            </ActionTip>
          </span>
          <template #dropdown>
            <el-dropdown-menu>
              <el-dropdown-item v-for="mode in VIEW_MODES" :key="mode" :command="mode">
                <div class="view-option" :class="{'is-chosen': mode === uiStore.mailViewMode}">
                  <Icon :icon="VIEW_ICONS[mode]" width="18" height="18"/>
                  <span>{{ t(VIEW_LABELS[mode]) }}</span>
                </div>
              </el-dropdown-item>
            </el-dropdown-menu>
          </template>
        </el-dropdown>
        <ActionTip v-if="canAddMailbox" :label="t('addAccount')">
          <button type="button" class="tool-button add-mailbox" :aria-label="t('addAccount')" @click="uiStore.openAddAccount()">
            <Icon icon="ion:add-outline" width="22" height="22"/>
          </button>
        </ActionTip>
        <span class="key-hint">{{ t(viewMode === 'page' ? 'mailKeyHintPage' : 'mailKeyHintSplit') }}</span>
      </template>
    </emailScroll>
      </div>
      <template v-if="viewMode !== 'page'">
        <SplitHandle :direction="viewMode" :ratio="ratio" :label="t('mailPaneResize')"
                     @update:ratio="setRatio"/>
        <div class="pane-area">
          <MailDetail v-if="openEmail" ref="detailRef" :key="openEmail.emailId" :summary="openEmail" :source="PANE_SOURCE" embedded
                      @close="closeMail" @removed="onRemoved" @open-page="openPage(openEmail)" @frame-key="onFrameKey"/>
          <div v-else class="pane-empty">{{ t('mailPaneEmpty') }}</div>
        </div>
      </template>
    </div>
    <el-dialog :model-value="viewMode === 'page' && !!openEmail" class="mail-preview-dialog" top="5vh"
               width="min(1000px, 92%)" :fullscreen="smallScreen" :show-close="false" :close-on-press-escape="false"
               destroy-on-close @update:model-value="value => value || closeMail()" @opened="previewRef?.focus()">
      <div ref="previewRef" class="preview-body" tabindex="-1">
        <MailDetail v-if="viewMode === 'page' && openEmail" ref="detailRef" :key="openEmail.emailId" :summary="openEmail"
                    :source="PANE_SOURCE" embedded @close="closeMail" @removed="onRemoved"
                    @open-page="openPage(openEmail)" @frame-key="onFrameKey"/>
      </div>
      <template #footer>
        <div class="preview-hint">{{ t('mailPreviewHint') }}</div>
      </template>
    </el-dialog>
    <el-dialog v-model="showBathDelete" :title="$t('clearEmail')" width="335"
               @closed="closedClear">
      <div class="clear-email">
        <el-input v-model="clearParams.sendName" :placeholder="$t('sender')" @keyup.enter="batchDelete"/>
        <el-input v-model="clearParams.subject" :placeholder="$t('subject')" @keyup.enter="batchDelete"/>
        <el-input v-model="clearParams.sendEmail" :placeholder="$t('sendEmailAddress')" @keyup.enter="batchDelete"/>
        <el-input v-model="clearParams.toEmail" :placeholder="$t('toEmail')" @keyup.enter="batchDelete"/>
        <el-date-picker popper-class="my-date-picker"
                        v-model="clearTime"
                        type="daterange"
                        :teleported="false"
                        unlink-panels
                        :range-separator="t('to')"
                        size="default"
        />
        <div class="clear-button">
          <el-select v-model="clearParams.type" style="width: 200px">
            <el-option key="eq" :label="t('equal')" value="eq"/>
            <el-option key="left" :label="t('leading')" value="left"/>
            <el-option key="include" :label="t('include')" value="include"/>
          </el-select>
          <el-button :loading="clearLoading" type="primary" @click="batchDelete">{{ t('clear') }}</el-button>
        </div>
      </div>
    </el-dialog>
  </div>
</template>

<script setup>
import ActionTip from '@/components/email-scroll/action-tip.vue'
import {trimMailSearch} from '@/utils/mail-search.js'
import {starAdd, starCancel} from "@/request/star.js";
import emailScroll from "@/components/email-scroll/index.vue"
import {computed, defineOptions, reactive, ref, shallowRef, watch, onMounted, onBeforeUnmount, onDeactivated} from "vue";
import {useElementSize, useMediaQuery} from "@vueuse/core";
import {useMailKeyboard} from "@/composables/useMailKeyboard.js";
import MailDetail from "@/components/mail-detail/index.vue";
import SplitHandle from "@/components/mail-detail/split-handle.vue";
import {clampRatio, isCompactList, resolveViewMode, VIEW_MODES} from "@/utils/mail-view.js";
import {useUiStore} from "@/store/ui.js";
import {useAccountStore} from "@/store/account.js";
import {hasPerm} from "@/perm/perm.js";
import {useAllEmailStore} from "@/store/all-email.js";
import {useEmailStore} from "@/store/email.js";
import {
  allEmailList,
  allEmailDelete,
  allEmailBatchDelete,
  allEmailLatest
} from "@/request/all-email.js";
import {Icon} from "@iconify/vue";
import router from "@/router/index.js";
import {useI18n} from 'vue-i18n';
import {toUtc} from "@/utils/day.js";
import {sleep} from "@/utils/time-utils.js";
import {useSettingStore} from "@/store/setting.js";
import {allEmailWs, isAutoRefreshEnabled} from "@/websocket/client.js";

defineOptions({
  name: 'all-email'
})

const {t} = useI18n();
const emailStore = useEmailStore();
const allEmailStore = useAllEmailStore();
const settingStore = useSettingStore();
const clearTime = ref('')
const sysEmailScroll = ref({})
const showBathDelete = ref(false)
const clearLoading = ref(false)
let pullTimer = null

onMounted(() => {
  // 全部邮件实时：连共享 hub，含无人收件；重连后补拉
  allEmailWs.start({
    isEnabled: () => isAutoRefreshEnabled(settingStore.settings.autoRefresh),
    onMessage: () => schedulePullLatest(),
    onReconnect: () => schedulePullLatest(),
  });
})

onBeforeUnmount(() => {
  if (pullTimer) {
    window.clearTimeout(pullTimer)
    pullTimer = null
  }
  allEmailWs.stop()
})

watch(() => settingStore.settings.autoRefresh, () => {
  allEmailWs.sync()
})

function onRefreshSuccess() {
  allEmailWs.retryNow()
}

const params = reactive({
  timeSort: 0,
})

const clearParams = reactive({
  subject: '',
  sendEmail: '',
  sendName: '',
  startTime: '',
  toEmail: '',
  endTime: '',
  type: 'eq',
})

function resetClearParams() {
  clearParams.subject = ''
  clearParams.sendEmail = ''
  clearParams.sendName = ''
  clearParams.startTime = ''
  clearParams.toEmail = ''
  clearParams.endTime = ''
}

function closedClear() {
  resetClearParams()
  clearParams.type = 'eq'
  clearParams.endTime = ''
  clearTime.value = null
}

watch(
  () => allEmailStore.searchParams,
  () => {
    sysEmailScroll.value.refreshList?.()
  },
  {deep: true}
)

function openBathDelete() {
  showBathDelete.value = true
}

function batchDelete() {

  if (clearLoading.value) return

  if (clearTime.value) {
    clearParams.startTime = toUtc(clearTime.value[0]).format("YYYY-MM-DD HH:mm:ss")
    clearParams.endTime = toUtc(clearTime.value[1]).add(1, 'day').format("YYYY-MM-DD HH:mm:ss")
  }

  if (!clearParams.sendEmail && !clearParams.sendName && !clearParams.subject && !clearParams.toEmail && !clearTime.value) {
    showBathDelete.value = false
    return
  }

  ElMessageBox.confirm(
      t('delAllConfirm'),
      {
        confirmButtonText: t('confirm'),
        cancelButtonText: t('cancel'),
        type: 'warning',
      }
  ).then(() => {
    clearLoading.value = true

    allEmailBatchDelete(clearParams).then(() => {
      ElMessage({
        message: t('clearSuccess'),
        type: "success",
        plain: true
      })
      resetClearParams()
      sysEmailScroll.value.refreshList();
    }).finally(() => {
      clearLoading.value = false
    })
  })
}

function rightSearch(type, value) {
  const typeMap = {name: 'sender', user: 'user', account: 'account', subject: 'subject'}
  allEmailStore.setSearchParams({
    text: trimMailSearch(value),
    type: typeMap[type] || 'subject',
    startDate: '',
    endDate: '',
  })
}

function jumpContent(email) {
  emailStore.contentData.email = { ...email }
  emailStore.contentData.delType = 'physics'
  emailStore.contentData.showStar = false
  emailStore.contentData.showReply = false
  router.push({name: 'content', params: {mailbox: 'all-mail'}})
}


const uiStore = useUiStore();
const accountStore = useAccountStore();

const canAddMailbox = computed(() => hasPerm('account:add')
    && settingStore.settings.addEmail === 0 && settingStore.settings.manyEmail === 0)

const PANE_SOURCE = {mailbox: 'all-mail', delType: 'physics', showStar: false, showReply: false, showUnread: false}
const VIEW_ICONS = {
  page: 'material-symbols-light:web-asset',
  right: 'material-symbols-light:right-panel-open-outline',
  bottom: 'material-symbols-light:bottom-panel-open-outline'
}
const VIEW_LABELS = {page: 'mailViewPage', right: 'mailViewRight', bottom: 'mailViewBottom'}

const splitRef = ref(null)
const {width, height} = useElementSize(splitRef)
const area = reactive({width: 0, height: 0})
// keep-alive 摘掉 DOM 时会量到 0,那不是“窗口变小”,沿用上一次的尺寸。
watch([width, height], ([w, h]) => {
  if (w > 0 && h > 0) Object.assign(area, {width: w, height: h})
}, {immediate: true})

const viewMode = computed(() => resolveViewMode(uiStore.mailViewMode, area.width, area.height))
const ratio = computed(() => clampRatio(uiStore.mailSplitRatio?.[viewMode.value]))
const compact = computed(() => isCompactList(viewMode.value, area.width, ratio.value))
const viewLabel = computed(() => {
  const label = `${t('mailViewMode')}: ${t(VIEW_LABELS[uiStore.mailViewMode])}`
  return area.width && viewMode.value !== uiStore.mailViewMode ? `${label} · ${t('mailViewNarrow')}` : label
})

function setRatio(value) {
  uiStore.mailSplitRatio = {...uiStore.mailSplitRatio, [viewMode.value]: value}
}

// activeId 是“当前行”;openEmail 是分栏/浮层里正在显示的那一封。
const activeId = ref(0)
const openEmail = shallowRef(null)
const listItems = computed(() => sysEmailScroll.value?.emailList ?? [])

function findItem(emailId) {
  return listItems.value.find(item => item.emailId === emailId)
}

// 连按方向键时高亮立即移动,只给停下来的那一封发详情请求。
const MOVE_DELAY = 120
let moveTimer = null

function cancelMove() {
  clearTimeout(moveTimer)
  moveTimer = null
}

function showMail(email) {
  cancelMove()
  openEmail.value = email
}

function closeMail() {
  cancelMove()
  openEmail.value = null
}

const detailRef = ref(null)

// 空格连读(Outlook「单键阅读」/ Thunderbird):没有打开的邮件时打开当前行;
// 有就翻一页,读到底切到下一封。Shift+空格往上翻,到顶不动。
function readOn(event) {
  const direction = event?.shiftKey ? -1 : 1
  const item = findItem(activeId.value)
  if (!openEmail.value) {
    if (!item || direction < 0) return false
    return showMail(item)
  }
  // 方向键刚换了行、详情还没跟上:空格先把当前行显示出来,这一下不算翻页。
  // Shift+空格只翻正在显示的这封,方向键的换信照旧生效。
  if (moveTimer && direction > 0) return showMail(item ?? openEmail.value)
  const result = detailRef.value?.pageScroll?.(direction)
  if (result === 'end' && direction > 0) readNext()
}

function readNext() {
  const items = listItems.value
  const index = items.findIndex(item => item.emailId === openEmail.value?.emailId)
  if (index < 0) return
  // 读到已加载的最后一封:请列表拿下一页(它自己管请求锁和「没有更多」),到了再按就能往下读。
  if (index + 1 >= items.length) return sysEmailScroll.value.loadMore()
  moveTo(index + 1)
  showMail(items[index + 1])
}

function moveTo(index) {
  const items = listItems.value
  activeId.value = items[index].emailId
  sysEmailScroll.value.scrollToId(activeId.value)
  if (index >= items.length - 5) sysEmailScroll.value.loadMore()
}

function move(step) {
  const items = listItems.value
  if (!items.length) return false
  const index = items.findIndex(item => item.emailId === activeId.value)
  moveTo(index < 0 ? 0 : Math.min(items.length - 1, Math.max(0, index + step)))
  if (!openEmail.value) return
  cancelMove()
  moveTimer = setTimeout(() => {
    moveTimer = null
    openEmail.value = findItem(activeId.value) ?? null
  }, MOVE_DELAY)
}

const previewRef = ref(null)
const smallScreen = useMediaQuery('(max-width: 767px)')
const onFrameKey = useMailKeyboard({
  ' ': readOn,
  ArrowUp: () => move(-1),
  ArrowDown: () => move(1),
  Enter: () => {
    const item = findItem(activeId.value)
    if (!item) return false
    openPage(item)
  },
  Escape: () => {
    if (!openEmail.value) return false
    closeMail()
  }
}, previewRef)

// 浮层不能跟着跨页面;分栏内容保留,回来还在。
onDeactivated(() => {
  cancelMove()
  if (viewMode.value === 'page') closeMail()
})
onBeforeUnmount(cancelMove)

function openPage(email) {
  closeMail()
  jumpContent(email)
}

function onRowClick(email) {
  activeId.value = email.emailId
  if (viewMode.value === 'page') return openPage(email)
  showMail(email)
}

function onRemoved(ids) {
  if (ids.includes(openEmail.value?.emailId)) closeMail()
}

// 退化到独立页模式时收起分栏(当前行保留),不让它突然变成浮层。
watch(viewMode, mode => {
  if (mode === 'page') closeMail()
})

// 删除、刷新、换搜索条件后,按 emailId 重新认领当前邮件。
watch(() => listItems.value.map(item => item.emailId), () => {
  if (activeId.value && !findItem(activeId.value)) activeId.value = 0
  if (!openEmail.value) return
  const item = findItem(openEmail.value.emailId)
  if (item) openEmail.value = item
  else closeMail()
})

// 监听标量:列表来新信或翻页时勾选没变,就不能把当前行抢回勾选的那一行。
const soleCheckedId = computed(() => {
  const checked = listItems.value.filter(item => item.checked)
  return checked.length === 1 ? checked[0].emailId : 0
})
watch(soleCheckedId, id => {
  if (id) activeId.value = id
})

watch(() => accountStore.currentAccountId, () => {
  activeId.value = 0
  closeMail()
})

function getEmailList(emailId, size) {
  const search = allEmailStore.searchParams
  return allEmailList({
    emailId,
    size,
    timeSort: params.timeSort,
    type: search.status || 'all',
    text: search.text,
    searchType: search.type,
    startDate: search.startDate,
    endDate: search.endDate,
  })
}

// 短时间多条推送合并成一次补拉。
function schedulePullLatest() {
  if (pullTimer) {
    window.clearTimeout(pullTimer)
  }
  pullTimer = window.setTimeout(() => {
    pullTimer = null
    void pullLatest()
  }, 150)
}

// 按当前列表最新 id 拉取之后的新邮件并插入。
async function pullLatest() {
  const latestId = sysEmailScroll.value.latestEmail?.emailId

  if (!latestId && latestId !== 0) {
    return
  }

  if (sysEmailScroll.value.firstLoad) {
    return
  }

  const search = allEmailStore.searchParams
  if (search.text || search.startDate || search.endDate || (search.status && search.status !== 'all' && search.status !== 'receive')) {
    return
  }

  try {
    const curTimeSort = params.timeSort
    const curStatus = search.status
    const list = await allEmailLatest(latestId)

    if (list.length === 0) {
      return
    }

    if (params.timeSort !== curTimeSort || allEmailStore.searchParams.status !== curStatus) {
      return
    }

    for (let email of list) {
      sysEmailScroll.value.addItem(email)
      await sleep(50)
    }
  } catch (e) {
    if (e.code === 401 || e.code === 403) {
      settingStore.settings.autoRefresh = 1;
      allEmailWs.sync();
    }
    console.error(e)
  }
}

</script>
<style>

@media (max-width: 767px) {
  .el-date-range-picker .el-picker-panel__body {
    min-width: auto;

  }

  .my-date-picker::after {
    content: "";
    position: absolute; /* 脱离文档流，不会撑开 */
    left: 0;
    right: 0;
    height: 20px;
    background: transparent; /* 方便看效果 */
  }

  .el-date-range-picker__content {
    width: 100%;
  }

  .el-date-range-picker {
    width: 300px;
  }

  .el-tooltip .el-picker_popper {
    padding-bottom: 200px;
  }

  .el-date-range-picker__content.is-left {
    border-right: 0;
  }
}

</style>
<style scoped lang="scss">
.email-list-box {
  height: 100%;
  width: 100%;
  overflow: hidden;
}

.split {
  display: flex;
  height: 100%;
  width: 100%;

  &.bottom {
    flex-direction: column;
  }
}

.list-area,
.pane-area {
  flex: 1;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}

.pane-empty {
  display: flex;
  justify-content: center;
  align-items: center;
  height: 100%;
  color: var(--secondary-text-color);
}

.preview-body {
  height: 75vh;
  outline: none;
}

:deep(.mail-preview-dialog.is-fullscreen) .preview-body {
  height: calc(100vh - 90px);
}

.preview-hint {
  text-align: center;
  font-size: 12px;
  color: var(--secondary-text-color);
}

.view-trigger {
  display: inline-flex;
}

// 键盘提示只给有鼠标的宽屏;触屏和窄窗用不上,还会挤占工具栏。
.key-hint {
  display: none;
  font-size: 12px;
  color: var(--secondary-text-color);
  white-space: nowrap;

  @media (hover: hover) and (min-width: 1280px) {
    display: inline;
  }
}

.tool-button {
  display: flex;
  padding: 0;
  border: 0;
  background: none;
  color: inherit;
  cursor: pointer;
}

.view-option {
  display: flex;
  align-items: center;
  gap: 10px;

  &.is-chosen {
    color: var(--el-color-primary);
    font-weight: bold;
  }
}


.clear-email {
  display: flex;
  flex-direction: column;
  gap: 15px;
}

.clear-button {
  display: flex;
  align-items: center;
  gap: 15px;

  .el-button {
    width: 100%;
  }
}

:deep(.el-date-editor.el-input__wrapper) {
  width: 303px;
}

.icon {
  cursor: pointer;
}
</style>
