<template>
  <!-- display: contents:本组件挂在 layout/main 的网格里,不能占格子。 -->
  <div class="account-add">
    <el-dialog v-model="uiStore.addAccountOpen" :title="$t('addAccount')">
      <div class="container">
        <div class="prefix-row">
          <el-input v-model="addForm.email" ref="addRef" class="prefix-input" type="text" :placeholder="$t('emailAccount')"
                    autocomplete="off" @keyup.enter="submit"/>
          <el-button class="random-prefix" @click="fillRandom">{{ $t('randomPrefix') }}</el-button>
        </div>
        <el-select v-model="addForm.suffix" class="domain-select" filterable :placeholder="$t('searchDomain')"
                   :aria-label="$t('searchDomain')">
          <el-option v-for="item in settingStore.domainList" :key="item" :label="item" :value="item"/>
        </el-select>
        <div v-if="addForm.email" class="address-preview">
          <span>{{ $t('addressPreview') }}</span>
          <strong>{{ addForm.email + (addForm.suffix || '') }}</strong>
        </div>
        <el-button class="btn add-submit" type="primary" @click="submit" :loading="addLoading">{{ $t('add') }}</el-button>
      </div>
      <div
          ref="turnstileContainer"
          :key="turnstileContainerKey"
          class="add-email-turnstile"
          :class="verifyShow ? 'turnstile-show' : 'turnstile-hide'"
          :data-sitekey="settingStore.settings.siteKey"
          data-callback="onTurnstileSuccess"
          data-error-callback="onTurnstileError"
      >
        <span style="font-size: 12px;color: #F56C6C" v-if="botJsError">{{ $t('verifyModuleFailed', {action: $t('add')}) }}</span>
      </div>
    </el-dialog>
  </div>
</template>

<script setup>
// 全站只允许一个实例(挂在 layout/main):人机验证依赖 window 全局回调和固定选择器。
import {h, nextTick, onUnmounted, reactive, ref, watch} from 'vue'
import {ElMessage} from 'element-plus'
import {useI18n} from 'vue-i18n'
import {accountAdd} from '@/request/account.js'
import {useAccountStore} from '@/store/account.js'
import {useSettingStore} from '@/store/setting.js'
import {useUiStore} from '@/store/ui.js'
import {useUserStore} from '@/store/user.js'
import {useCopyToast} from '@/composables/useCopyToast.js'
import {isEmail} from '@/utils/verify-utils.js'
import {randomPrefix} from '@/utils/random-prefix.js'
import {reloadTurnstileScript} from '@/utils/turnstile-script.js'

const {t} = useI18n()
const copyToast = useCopyToast()
const uiStore = useUiStore()
const userStore = useUserStore()
const accountStore = useAccountStore()
const settingStore = useSettingStore()
const addLoading = ref(false)
const addRef = ref(null)
const verifyShow = ref(false)
const botJsError = ref(false)
const turnstileContainer = ref(null)
const turnstileContainerKey = ref(0)
let turnstileId = null
let verifyToken = ''
let verifyErrorCount = 0
let turnstileRecoveryAttempted = false
const addForm = reactive({
  email: '',
  suffix: settingStore.domainList[0]
})

watch(() => settingStore.domainList, (list) => {
  if (!addForm.suffix && list?.length > 0) {
    addForm.suffix = list[0]
  }
}, {immediate: true})

watch(() => uiStore.addAccountOpen, open => {
  if (!open) return
  addForm.suffix = addForm.suffix || settingStore.domainList[0]
  setTimeout(() => addRef.value?.focus(), 100)
})

onUnmounted(() => {
  uiStore.addAccountOpen = false
})

async function recoverTurnstile() {
  if (turnstileRecoveryAttempted) return
  turnstileRecoveryAttempted = true
  botJsError.value = false
  verifyToken = ''
  turnstileId = null
  turnstileContainerKey.value++
  try {
    const api = await reloadTurnstileScript()
    await nextTick()
    if (!uiStore.addAccountOpen || !turnstileContainer.value) return
    turnstileId = api.render(turnstileContainer.value)
  } catch (error) {
    botJsError.value = true
    console.warn('Turnstile recovery failed', error)
  } finally {
    turnstileRecoveryAttempted = false
  }
}

window.onTurnstileError = (e) => {
  if (verifyErrorCount >= 4) {
    return
  }
  verifyErrorCount++
  console.warn('人机验加载失败', e)
  setTimeout(() => {
    nextTick(() => {
      if (!turnstileId) {
        turnstileId = window.turnstile.render('.add-email-turnstile')
      } else {
        window.turnstile.reset(turnstileId);
      }
    })
  }, 1500)
};

window.onTurnstileSuccess = (token) => {
  verifyToken = token;
};

function fillRandom() {
  addForm.email = randomPrefix(settingStore.settings.minEmailPrefix)
}

function showError(message) {
  ElMessage({message, type: 'error', plain: true})
}

function showAdded(address) {
  ElMessage({
    message: h('span', {class: 'add-success'}, [
      h('span', t('addSuccessCopy', {email: address})),
      h('button', {type: 'button', class: 'add-success-copy', onClick: () => copyToast(address, 'addressCopied')}, t('copyAddress'))
    ]),
    type: 'success',
    plain: true,
    duration: 6000,
    showClose: true
  })
}

function submit() {

  if (addLoading.value) return

  if (!addForm.email) {
    showError(t('emptyEmailMsg'))
    return
  }

  if (addForm.email.length < settingStore.settings.minEmailPrefix) {
    showError(t('minEmailPrefix', {msg: settingStore.settings.minEmailPrefix}))
    return
  }

  const address = addForm.email + addForm.suffix

  if (!isEmail(address)) {
    showError(t('notEmailMsg'))
    return
  }

  if (!verifyToken && (settingStore.settings.addEmailVerify === 0 || (settingStore.settings.addEmailVerify === 2 && settingStore.settings.addVerifyOpen))) {
    if (turnstileRecoveryAttempted) return
    if (!verifyShow.value) {
      verifyShow.value = true
      nextTick(() => {
        if (!turnstileId) {
          try {
            turnstileId = window.turnstile.render('.add-email-turnstile')
          } catch (e) {
            botJsError.value = true
            console.log('人机验证js加载失败', e)
            recoverTurnstile()
          }
        } else {
          window.turnstile.reset('.add-email-turnstile')
        }
      })
    } else if (botJsError.value) {
      recoverTurnstile()
    } else {
      showError(t('botVerifyMsg'))
    }
    return;
  }

  addLoading.value = true
  accountAdd(address, verifyToken).then(account => {
    addLoading.value = false
    addForm.email = ''
    accountStore.addedAccount = account
    verifyToken = ''
    settingStore.settings.addVerifyOpen = account.addVerifyOpen
    showAdded(address)
    verifyShow.value = false
    uiStore.addAccountOpen = false
    userStore.refreshUserInfo()
  }).catch(res => {
    // 错误提示由请求拦截器统一弹出,这里只复位人机验证。
    if (res.code === 400) {
      verifyToken = ''
      if (turnstileId) {
        window.turnstile.reset(turnstileId)
      } else {
        nextTick(() => {
          turnstileId = window.turnstile.render('.add-email-turnstile')
        })
      }
      verifyShow.value = true
    }
    addLoading.value = false
  })
}
</script>

<style>
.add-success-copy {
  margin-left: 10px;
  padding: 0;
  border: 0;
  background: none;
  color: var(--el-color-primary);
  font: inherit;
  text-decoration: underline;
  cursor: pointer;
}
</style>

<style scoped lang="scss">
.account-add {
  display: contents;
}

.container {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.prefix-row {
  display: flex;
  gap: 8px;

  .prefix-input {
    flex: 1;
    min-width: 0;
  }
}

.address-preview {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  color: var(--secondary-text-color);

  strong {
    color: var(--el-text-color-primary);
    overflow-wrap: anywhere;
  }
}

.btn {
  width: 100%;
  margin: 0;
}

:deep(.el-dialog) {
  width: 400px !important;
  @media (max-width: 440px) {
    width: calc(100% - 40px) !important;
    margin-right: 20px !important;
    margin-left: 20px !important;
  }
}

.add-email-turnstile {
  margin-top: 15px;
}

.turnstile-show {
  opacity: 1;
}

.turnstile-hide {
  opacity: 0;
  pointer-events: none;
  position: fixed;
}
</style>
