<template>
  <div v-if="open && item" class="modal-backdrop" data-testid="assign-modal" @click.self="emit('close')">
    <form class="modal" @submit.prevent="onConfirm">
      <h3>派补巡</h3>
      <p class="modal-tip">
        从仍未核销的站次「<b>{{ item.stationLabel }}</b>」派人；派工后该站次转入「已派补巡」，
        补巡到场并核销后才销项。
      </p>

      <label class="create-field">
        <span>派工班长 / 值班员</span>
        <input v-model="assigner" data-testid="assign-assigner" placeholder="如：周德胜（班长）" />
      </label>

      <label class="create-field">
        <span>补巡班员（可从班段名单选择或直接填写历史班员）</span>
        <input
          v-model="assignee"
          list="crew-options"
          data-testid="assign-assignee"
          placeholder="如：陈守夜"
          required
        />
        <datalist id="crew-options">
          <option v-for="name in crewOptions" :key="name" :value="name" />
        </datalist>
      </label>

      <label class="create-field">
        <span>计划补巡到场时刻</span>
        <input v-model="plannedAt" type="datetime-local" data-testid="assign-planned-at" />
      </label>

      <label class="create-field">
        <span>派工备注</span>
        <input v-model="note" data-testid="assign-note" placeholder="补巡路线 / 注意事项（可选）" />
      </label>

      <p v-if="formError" class="error-text" data-testid="assign-dialog-error">{{ formError }}</p>

      <div class="page-actions">
        <button class="btn" type="button" data-testid="assign-cancel" @click="emit('close')">取消</button>
        <button class="btn primary" type="submit" data-testid="confirm-assign" :disabled="busy">
          {{ busy ? '派工中…' : '确认派补巡' }}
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
    defaultAssigner?: string
    busy?: boolean
  }>(),
  { defaultAssigner: '周德胜（班长）', busy: false },
)

const emit = defineEmits<{
  (e: 'close'): void
  (e: 'confirm', payload: { assignee: string; assigner: string; plannedAt: string; note: string }): void
}>()

const assignee = ref('')
const assigner = ref(props.defaultAssigner)
const plannedAt = ref('')
const note = ref('')
const formError = ref('')

function todayAt20(): string {
  const d = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T20:00`
}

watch(
  () => props.open,
  (open) => {
    if (!open) return
    assignee.value = props.item?.assignee ?? ''
    assigner.value = props.defaultAssigner
    plannedAt.value = todayAt20()
    note.value = ''
    formError.value = ''
  },
)

function onConfirm() {
  formError.value = ''
  if (!assignee.value.trim()) {
    formError.value = '请选择或填写补巡班员'
    return
  }
  emit('confirm', {
    assignee: assignee.value.trim(),
    assigner: assigner.value.trim() || '班长',
    plannedAt: plannedAt.value,
    note: note.value.trim(),
  })
}
</script>

<style scoped>
.modal-tip { color: var(--muted, #50665e); font-size: 13px; margin: 4px 0 12px; line-height: 1.6; }
.error-text { color: #b42318; font-size: 13px; }
</style>
