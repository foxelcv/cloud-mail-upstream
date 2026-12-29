<template>
  <MailDetail :summary="emailStore.contentData.email" :source="source"
              @close="router.back()" @removed="router.back()"/>
</template>
<script setup>
import {computed, onUnmounted} from 'vue'
import {useRoute, useRouter} from 'vue-router'
import MailDetail from '@/components/mail-detail/index.vue'
import {useEmailStore} from '@/store/email.js'

const emailStore = useEmailStore()
const router = useRouter()
const route = useRoute()

const source = computed(() => ({
  mailbox: route.params.mailbox,
  delType: emailStore.contentData.delType,
  showStar: emailStore.contentData.showStar,
  showReply: emailStore.contentData.showReply,
  showUnread: emailStore.contentData.showUnread
}))

onUnmounted(() => {
  emailStore.contentData.showUnread = false
})
</script>
