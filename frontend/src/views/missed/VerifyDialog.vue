<template>
  <div v-if="open" class="modal-backdrop" data-testid="verify-modal" @click.self="emit('close')">
    <form class="modal" @submit.prevent="onConfirm">
      <h3>核销到场<span v-if="candidates.length > 1">（{{ candidates.length }} 笔凭据）</span></h3>
      <p class="modal-tip">
        以现场签到作为到场凭据，核准后结论回写漏巡清单站次。同一签到重复提交只计一次到场。
      </p>

      <label class="create-field">
        <span>核准操作人</span>
        <input v-model="operator" data-testid="verify-operator" placeholder="如：赵衡（巡检主管）" />
      </label>

      <label v-if="candidates.length === 1 && itemOptions.length" class="create-field">
        <span>核销目标站次（漏巡清单）</span>
        <select v-model="targetItemId" data-testid="verify-target-item">
          <option v-for="it in itemOptions" :key="it.id" :value="it.id">
            {{ it.stationLabel }}（计划 {{ it.plannedAt }} · {{ it.status }}）
          </option>
        </select>
      </label>

      <div class="cred-list">
        <article v-for="c in candidates" :key="String(c.row.id)" class="cred-card" :data-testid="`verify-candidate-${c.row.id}`">
          <div class="cred-head">
            <strong>{{ String(c.row['登记编号'] ?? c.row.id) }}</strong>
            <span class="mono">{{ c.timeText }}</span>
            <span class="badge" :class="c.assessment.usable ? 'badge-ok' : 'badge-danger'">
              {{ c.assessment.usable ? '凭据可用' : '核对未通过' }}
            </span>
          </div>
          <p class="cred-meta">{{ c.row['巡检人员'] }} · 记录点位「{{ c.row['签到位点'] }}」
            <template v-if="c.pointMatchedByAlias && c.point">（历史点名 → 现用名「{{ c.point.currentName }}」）</template>
          </p>
          <ul class="check-list">
            <li v-for="ch in c.assessment.checks" :key="ch.key" :class="ch.ok ? 'check-ok' : 'check-bad'">
              <span class="check-mark">{{ ch.ok ? '✓' : '✗' }}</span>
              <span><b>{{ ch.label }}</b>：{{ ch.detail }}</span>
            </li>
          </ul>
          <p v-if="candidates.length > 1" class="auto-target">
            自动匹配站次：{{ c.autoItem?.stationLabel ?? '未能自动匹配，请在核查单内指定' }}
          </p>
        </article>
      </div>

      <p v-if="formError" class="error-text" data-testid="verify-dialog-error">{{ formError }}</p>

      <div class="page-actions">
        <button class="btn" type="button" data-testid="verify-cancel" @click="emit('close')">取消</button>
        <button class="btn primary" type="submit" data-testid="confirm-verify" :disabled="busy">
          {{ busy ? '核销中…' : '确认核销到场' }}
        </button>
      </div>
    </form>
  </div>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue'
import type { MissedItem, ScoredCheckin } from '@/domain/missed-patrol'

const props = withDefaults(
  defineProps<{
    open: boolean
    candidates: ScoredCheckin[]
    itemOptions?: MissedItem[]
    defaultOperator?: string
    preselectItemId?: string
    busy?: boolean
  }>(),
  { itemOptions: () => [], defaultOperator: '赵衡（巡检主管）', preselectItemId: '', busy: false },
)

const emit = defineEmits<{
  (e: 'close'): void
  (e: 'confirm', payload: { operator: string; targets: { checkinId: number; itemId?: string }[] }): void
}>()

const operator = ref(props.defaultOperator)
const targetItemId = ref('')
const formError = ref('')

watch(
  () => props.open,
  (open) => {
    if (!open) return
    operator.value = props.defaultOperator
    formError.value = ''
    const first = props.candidates[0]
    targetItemId.value =
      props.preselectItemId ||
      first?.autoItem?.id ||
      props.itemOptions[0]?.id ||
      ''
  },
)

function onConfirm() {
  formError.value = ''
  if (!operator.value.trim()) {
    formError.value = '请填写核准操作人'
    return
  }
  const targets = props.candidates.map((c, index) => {
    if (props.candidates.length === 1 && props.itemOptions.length) {
      return { checkinId: Number(c.row.id), itemId: targetItemId.value || undefined }
    }
    if (index === 0 && props.candidates.length === 1) {
      return { checkinId: Number(c.row.id), itemId: targetItemId.value || undefined }
    }
    return { checkinId: Number(c.row.id), itemId: c.autoItem?.id }
  })
  const missing = targets.find((t) => !t.itemId)
  if (missing) {
    formError.value = '有凭据未能匹配到漏巡站次，请先在核查单详情中指定目标站次'
    return
  }
  emit('confirm', { operator: operator.value.trim(), targets })
}
</script>

<style scoped>
.modal-tip { color: var(--muted, #50665e); font-size: 13px; margin: 4px 0 12px; }
.cred-list { display: flex; flex-direction: column; gap: 10px; max-height: 46vh; overflow-y: auto; }
.cred-card { border: 1px solid var(--border, #cfdbd5); border-radius: 8px; padding: 10px 12px; background: #fafcf9; }
.cred-head { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.cred-head strong { font-size: 14px; }
.cred-meta { font-size: 12.5px; color: #344e40; margin: 6px 0; }
.mono { font-family: 'IBM Plex Mono', monospace; font-size: 12.5px; }
.check-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 4px; }
.check-list li { display: flex; gap: 6px; font-size: 12.5px; line-height: 1.5; }
.check-mark { font-weight: 700; flex-shrink: 0; }
.check-ok { color: #166534; }
.check-bad { color: #b42318; }
.auto-target { font-size: 12px; color: #92400e; margin: 8px 0 0; }
.badge { padding: 2px 8px; border-radius: 12px; font-size: 12px; font-weight: 600; }
.badge-ok { background: #bbf7d0; color: #166534; }
.badge-danger { background: #fecaca; color: #991b1b; }
.error-text { color: #b42318; font-size: 13px; }
</style>
