<template>
  <div v-if="open && item" class="modal-backdrop" data-testid="backfill-modal" @click.self="emit('close')">
    <form class="modal" @submit.prevent="onSubmit">
      <h3>按原班段补办签到</h3>
      <p class="modal-tip">
        为「<b>{{ item.stationLabel }}</b>」补登历史到场签到。班段、点位、巡次沿用核查单原值，
        即使点位已更名、归属正在更正，仍归回原班段。重复提交同一补办只算一次到场。
      </p>

      <label class="create-field">
        <span>巡检班员</span>
        <input v-model="person" list="backfill-crew-options" data-testid="backfill-person" required />
        <datalist id="backfill-crew-options">
          <option v-for="name in crewOptions" :key="name" :value="name" />
        </datalist>
      </label>

      <label class="create-field">
        <span>现场时刻（须落在原班段换班区间内）</span>
        <input v-model="onsiteTime" type="datetime-local" data-testid="backfill-time" required />
      </label>

      <label class="create-field">
        <span>补办人</span>
        <input v-model="operator" data-testid="backfill-operator" placeholder="如：孙畅（值班员）" />
      </label>

      <label class="create-field">
        <span>备注</span>
        <input v-model="note" data-testid="backfill-note" placeholder="补办依据（可选）" />
      </label>

      <label class="check-field">
        <input v-model="verifyAfter" type="checkbox" data-testid="backfill-verify" />
        <span>补办成功后立即作为凭据核销该站次</span>
      </label>

      <p v-if="formError" class="error-text" data-testid="backfill-dialog-error">{{ formError }}</p>

      <div class="page-actions">
        <button class="btn" type="button" data-testid="backfill-cancel" @click="emit('close')">取消</button>
        <button class="btn" type="button" data-testid="confirm-backfill-only" :disabled="busy" @click="onConfirm(false)">
          仅保存补办签到
        </button>
        <button class="btn primary" type="button" data-testid="confirm-backfill-verify" :disabled="busy" @click="onConfirm(true)">
          {{ busy ? '提交中…' : '补办并核销到场' }}
        </button>
      </div>
    </form>
  </div>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue'
import type { MissedItem } from '@/domain/missed-patrol'

const props = withDefaults(
  defineProps<{
    open: boolean
    item: MissedItem | null
    crewOptions: string[]
    defaultPerson?: string
    defaultOperator?: string
    busy?: boolean
  }>(),
  { defaultPerson: '', defaultOperator: '孙畅（值班员）', busy: false },
)

const emit = defineEmits<{
  (e: 'close'): void
  (
    e: 'confirm',
    payload: {
      person: string
      onsiteTime: string
      operator: string
      note: string
      verifyAfter: boolean
    },
  ): void
}>()

const person = ref('')
const onsiteTime = ref('')
const operator = ref(props.defaultOperator)
const note = ref('')
const verifyAfter = ref(true)
const formError = ref('')

function toLocalInput(text: string): string {
  return text.trim().replace(' ', 'T').slice(0, 16)
}

watch(
  () => props.open,
  (open) => {
    if (!open || !props.item) return
    person.value = props.defaultPerson || props.crewOptions[0] || ''
    onsiteTime.value = toLocalInput(props.item.plannedAt)
    operator.value = props.defaultOperator
    note.value = ''
    verifyAfter.value = true
    formError.value = ''
  },
)

function onSubmit() {
  onConfirm(true)
}

function onConfirm(andVerify: boolean) {
  formError.value = ''
  if (!person.value.trim()) {
    formError.value = '请填写巡检班员'
    return
  }
  if (!onsiteTime.value) {
    formError.value = '请填写现场时刻'
    return
  }
  emit('confirm', {
    person: person.value.trim(),
    onsiteTime: onsiteTime.value.replace('T', ' '),
    operator: operator.value.trim() || '值班员',
    note: note.value.trim(),
    verifyAfter: andVerify,
  })
}
</script>

<style scoped>
.modal-tip { color: var(--muted, #50665e); font-size: 13px; margin: 4px 0 12px; line-height: 1.6; }
.check-field { display: flex; align-items: center; gap: 8px; font-size: 13px; margin: 6px 0 12px; }
.error-text { color: #b42318; font-size: 13px; }
.page-actions { flex-wrap: wrap; }
</style>
