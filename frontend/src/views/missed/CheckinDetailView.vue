<template>
  <section class="page checkin-detail" data-testid="checkin-detail-page">
    <div class="detail-topbar">
      <button class="btn primary" type="button" data-testid="detail-back" @click="goBack">
        ← 返回本次搜索（保留原班段条件）
      </button>
      <RouterLink class="btn" :to="backTarget" data-testid="detail-back-link">返回搜索结果</RouterLink>
    </div>

    <div v-if="loading" class="empty-state">正在读取签到详情…</div>
    <div v-else-if="!row" class="empty-state" data-testid="checkin-detail-missing">
      没有找到编号为 {{ checkinId }} 的签到记录。
      <RouterLink class="link" to="/missed-patrol">回到漏巡核查</RouterLink>
    </div>

    <template v-else>
      <header class="page-head detail-head">
        <div>
          <h2 data-testid="detail-title">签到详情 · {{ String(row['登记编号'] ?? row.id) }}</h2>
          <p class="page-desc">
            现场时刻 <b class="mono">{{ row['签到时间'] }}</b> · 巡检人员 {{ row['巡检人员'] }} · 点位「{{ row['签到位点'] }}」
          </p>
        </div>
        <span class="badge" :class="row.status === '已确认' ? 'badge-ok' : 'badge-warning'" data-testid="detail-status">
          {{ row.status }}
        </span>
      </header>

      <div class="detail-grid">
        <article class="info-card">
          <h3>签到记录字段</h3>
          <dl class="field-list" data-testid="detail-fields">
            <template v-for="field in baseFields" :key="field">
              <dt>{{ field }}</dt>
              <dd>{{ row[field] ?? '—' }}</dd>
            </template>
          </dl>
        </article>

        <article class="info-card" data-testid="detail-context">
          <h3>班段 / 点位 / 巡次归属</h3>
          <dl class="field-list">
            <dt>原班段</dt>
            <dd data-testid="detail-segment">
              {{ segment ? segmentLabel(segment) : (row['班段编号'] || '未标注') }}
              <span v-if="segment?.crossMidnight" class="tag tag-midnight">跨午夜仍归原班段</span>
            </dd>
            <dt>到场区间（换班时间）</dt>
            <dd class="mono">{{ segment ? segmentIntervalText(segment) : '—' }}</dd>
            <dt>点位目录</dt>
            <dd data-testid="detail-point">
              记录点名「{{ row['签到位点'] }}」
              <template v-if="point">
                ＝ 点位 {{ point.code }} 现用名「{{ point.currentName }}」
                <span v-if="aliasHit" class="tag tag-alias">经历史点名映射</span>
              </template>
            </dd>
            <dt>巡次</dt>
            <dd>{{ round ? round.name : (row['巡次编号'] || '未标注') }}</dd>
            <dt>补办标记</dt>
            <dd>{{ String(row['补办标记'] ?? '否') }}</dd>
            <dt>到场凭据状态</dt>
            <dd>
              <span v-if="verify" class="badge badge-ok" data-testid="detail-verify-badge">已核销 {{ verify.id }}</span>
              <span v-else-if="String(row['凭据状态'] ?? '') === '未核销'" class="badge badge-warning">未核销</span>
              <span v-else>{{ String(row['凭据状态'] ?? '—') }}</span>
            </dd>
          </dl>
        </article>
      </div>

      <!-- 凭据核对 -->
      <article class="info-card checks-card" data-testid="detail-checks">
        <h3>凭据核对</h3>
        <ul class="check-list">
          <li v-for="ch in assessment.checks" :key="ch.key" :class="ch.ok ? 'check-ok' : 'check-bad'">
            <span class="check-mark">{{ ch.ok ? '✓' : '✗' }}</span>
            <span><b>{{ ch.label }}</b>：{{ ch.detail }}</span>
          </li>
        </ul>
      </article>

      <!-- 已核销：回写结论与获准依据 -->
      <article v-if="verify" class="approval-box" data-testid="detail-approval">
        <h3>该签到的核销结论（已回写漏巡清单）</h3>
        <p class="conclusion" data-testid="detail-conclusion">{{ verify.conclusion }}</p>
        <p class="approval-reason"><b>获准理由：</b>{{ verify.approvalReason }}</p>
        <p class="approval-meta">
          核准人 {{ verify.operator }} · 核准时间 {{ verify.verifiedAt }} ·
          核查单
          <RouterLink class="link" :to="sheetLink(verify.sheetId)" :data-testid="`detail-sheet-link-${verify.sheetId}`">
            {{ verify.sheetId }}
          </RouterLink>
          站次 {{ verify.itemId }}
        </p>
      </article>

      <div class="detail-actions">
        <RouterLink class="btn primary" :to="backTarget" data-testid="detail-back-search">
          返回本次搜索（班段条件已保留）
        </RouterLink>
        <RouterLink class="btn" to="/missed-patrol?tab=sheets" data-testid="detail-all-sheets">查看全部漏巡核查单</RouterLink>
      </div>
    </template>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { listRows } from '@/data/local-store'
import type { EntryRow } from '@/data/types'
import {
  evaluateCredential,
  segmentIntervalText,
  segmentLabel,
  pointMatchedByAlias,
  type MissedState,
  type VerifyRecord,
} from '@/domain/missed-patrol'
import { loadMissedState } from '@/api/missed-service'

const route = useRoute()
const router = useRouter()
const checkinId = Number(route.params.id)

const baseFields = ['签到时间', '签到位点', '巡检人员', '设备编号', '登记编号', '负责人', '生效版本', '附注']

const loading = ref(true)
const row = ref<EntryRow | null>(null)
const state = ref<MissedState | null>(null)

const backTarget = computed(() =>
  typeof route.query.from === 'string' && route.query.from ? route.query.from : '/missed-patrol',
)

const segment = computed(() => {
  const id = String(row.value?.['班段编号'] ?? '')
  return state.value?.segments.find((s) => s.id === id)
})
const point = computed(() => {
  if (!row.value || !state.value) return undefined
  const tagged = String(row.value['点位编号'] ?? '')
  return state.value.points.find((p) => p.id === tagged)
    ?? state.value.points.find((p) => p.currentName === String(row.value?.['签到位点'] ?? ''))
})
const aliasHit = computed(() => (row.value ? pointMatchedByAlias(row.value, point.value) : false))
const round = computed(() => {
  const id = String(row.value?.['巡次编号'] ?? '')
  return state.value?.rounds.find((r) => r.id === id)
})
const verify = computed<VerifyRecord | undefined>(() =>
  state.value?.verifyRecords.find((v) => v.checkinId === checkinId && v.status === '已获准'),
)
const assessment = computed(() => {
  if (!row.value || !state.value) return { usable: false, checks: [] }
  return evaluateCredential(row.value, state.value, {
    segment: segment.value,
    expectedPointId: point.value?.id,
    existingVerify: verify.value,
  })
})

function sheetLink(sheetId: string) {
  return { path: `/missed-sheet/${sheetId}`, query: { from: backTarget.value } }
}

function goBack() {
  void router.push(backTarget.value)
}

onMounted(async () => {
  try {
    const [rows, nextState] = await Promise.all([listRows('checkin'), loadMissedState()])
    state.value = nextState
    row.value = rows.find((r) => Number(r.id) === checkinId) ?? null
  } finally {
    loading.value = false
  }
})
</script>

<style scoped>
.checkin-detail { padding: 0; }
.detail-topbar { display: flex; gap: 10px; flex-wrap: wrap; margin-bottom: 14px; }
.detail-head { margin: 6px 0 16px; }
.mono { font-family: 'IBM Plex Mono', monospace; font-size: 13px; }
.badge { padding: 3px 10px; border-radius: 12px; font-size: 12.5px; font-weight: 600; }
.badge-ok { background: #bbf7d0; color: #166534; }
.badge-warning { background: #fed7aa; color: #9a3412; }
.tag { display: inline-block; padding: 2px 8px; border-radius: 999px; font-size: 12px; font-weight: 600; margin-left: 6px; }
.tag-midnight { background: #e0e7ff; color: #3730a3; }
.tag-alias { background: #fef3c7; color: #92400e; }
.detail-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 14px; margin-bottom: 14px; }
.info-card { background: #fff; border: 1px solid var(--border, #cfdbd5); border-radius: 12px; padding: 16px; }
.info-card h3 { margin: 0 0 12px; font-size: 15px; color: #173c32; }
.field-list { display: grid; grid-template-columns: 7em 1fr; gap: 8px 12px; margin: 0; font-size: 13.5px; }
.field-list dt { color: var(--muted, #50665e); }
.field-list dd { margin: 0; line-height: 1.6; word-break: break-word; }
.checks-card { margin-bottom: 14px; }
.check-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.check-list li { display: flex; gap: 8px; font-size: 13px; line-height: 1.6; }
.check-mark { font-weight: 700; flex-shrink: 0; }
.check-ok { color: #166534; }
.check-bad { color: #b42318; }
.approval-box { background: #f6fef8; border: 1px solid #9fd8b4; border-radius: 12px; padding: 16px; margin-bottom: 14px; }
.approval-box h3 { margin: 0 0 10px; font-size: 16px; color: #166534; }
.conclusion { font-size: 13.5px; line-height: 1.8; color: #192e27; background: #fff; border-radius: 8px; padding: 10px 12px; margin: 0 0 10px; }
.approval-reason { font-size: 13px; line-height: 1.8; color: #14532d; margin: 0 0 8px; }
.approval-meta { font-size: 12.5px; color: #50665e; margin: 0; line-height: 1.8; }
.detail-actions { display: flex; gap: 10px; flex-wrap: wrap; margin-top: 6px; }
@media (max-width: 720px) {
  .field-list { grid-template-columns: 1fr; gap: 2px; }
  .field-list dt { margin-top: 8px; }
  .detail-actions .btn { flex: 1 1 auto; }
}
</style>
