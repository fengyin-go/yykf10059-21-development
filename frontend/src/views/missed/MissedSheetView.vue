<template>
  <section class="page sheet-detail" data-testid="missed-sheet-detail">
    <div class="detail-topbar">
      <button class="btn" type="button" data-testid="sheet-back" @click="goBack">← 返回搜索 / 核查单列表</button>
      <span v-if="sheet" class="sheet-code">{{ sheet.code }}</span>
    </div>

    <div v-if="loading" class="empty-state">正在打开核查单…</div>
    <div v-else-if="missing || !sheet" class="empty-state" data-testid="sheet-missing">
      没有找到该漏巡核查单。
      <RouterLink class="link" to="/missed-patrol?tab=sheets">回到核查单列表</RouterLink>
    </div>

    <template v-else>
      <header class="page-head detail-head">
        <div>
          <h2 data-testid="sheet-title">{{ sheet.title }}</h2>
          <p class="page-desc">{{ sheet.reason }}</p>
        </div>
        <div class="head-badges">
          <span class="badge" :class="sheet.status === '已办结' ? 'badge-ok' : 'badge-warning'" data-testid="sheet-status">
            {{ sheet.status }}
          </span>
          <span class="badge badge-info">已销 {{ closedItems.length }} / 未销 {{ openItems.length }}</span>
        </div>
      </header>

      <p v-if="notice" class="notice" :class="notice.type === 'ok' ? 'notice-ok' : 'notice-err'" data-testid="sheet-notice">
        {{ notice.text }}
      </p>

      <!-- 归属更正进行中：明确凭据可用性 -->
      <div
        v-for="corr in corrections"
        :key="corr.id"
        class="correction-banner"
        data-testid="attribution-banner"
        :data-status="corr.status"
      >
        <div class="correction-title">
          <span class="warn-dot">●</span>
          点位管理员正在更正原班归属（{{ corr.status }}）：{{ corr.operator }} · {{ corr.submittedAt }}
        </div>
        <p class="correction-body">
          「{{ corr.fromAttribution }}」→「{{ corr.toAttribution }}」。{{ corr.note }}
        </p>
        <p class="correction-assure" data-testid="credential-still-valid">
          现场凭据按<b>点位编号 + 原班段编号 + 巡次编号</b>绑定，归属更正与点位更名均不改变历史班段；
          下列通过核对的签到凭据仍可用于本次派工与核销判定。
        </p>
      </div>

      <div class="info-grid">
        <!-- 班段 -->
        <article class="info-card" data-testid="sheet-segment-card">
          <h3>原班段（按换班时间）</h3>
          <p class="info-main" data-testid="sheet-segment-label">{{ segmentLabel(segment) }}</p>
          <p class="mono interval" data-testid="sheet-interval">{{ segment ? segmentIntervalText(segment) : '—' }}</p>
          <p class="info-sub">{{ segment ? shiftDateLabel(segment.shiftDate) : '' }} · 换班 {{ segment?.startClock }} 接班 / {{ segment?.endClock }} 交班</p>
          <p v-if="segment?.crossMidnight" class="tag tag-midnight">跨午夜巡次仍按原班段 {{ segment.shiftDate }} 回查</p>
          <p v-if="segment?.note" class="info-note">{{ segment.note }}</p>
        </article>

        <!-- 点位更名 -->
        <article class="info-card" data-testid="sheet-point-card">
          <h3>核查点位与更名</h3>
          <p class="info-main">
            核查单沿用原点名：<b data-testid="sheet-old-name">「{{ sheet.pointNameOnSheet }}」</b>
          </p>
          <p class="info-sub">
            点位编号 {{ point?.code ?? sheet.pointId }} · 现用名：
            <b data-testid="sheet-current-name">{{ point?.currentName ?? '—' }}</b>
            <span v-if="point && point.currentName === sheet.pointNameOnSheet">（与原点名一致）</span>
          </p>
          <ul v-if="point?.renames.length" class="rename-list" data-testid="rename-history">
            <li v-for="rn in point.renames" :key="rn.id">
              <div>「{{ rn.fromName }}」→「{{ rn.toName }}」 · 生效 {{ rn.changedAt }}</div>
              <div class="info-note">
                更正登记 {{ rn.registeredAt }}（{{ rn.operator }}）· {{ rn.status }}
                <span v-if="rn.note">：{{ rn.note }}</span>
              </div>
            </li>
          </ul>
          <p v-else class="info-note">该点位暂无更名记录。</p>
          <p class="info-note">领班 {{ sheet.openedBy }} 于 {{ sheet.openedAt }} 按原点名开具本单。</p>
        </article>
      </div>

      <!-- 可用于派工 / 核销的凭据 -->
      <section class="credential-section" data-testid="credential-panel">
        <div class="section-head">
          <h3>可用于本次派工的凭据（历史签到）</h3>
          <span class="section-hint">按原班段换班区间 + 核查点位（含旧点名映射）检出，按现场时刻排序</span>
        </div>
        <div class="table-scroll">
          <table class="data-table">
            <thead>
              <tr>
                <th>现场时刻</th>
                <th>登记编号 / 班员</th>
                <th>记录点位与映射</th>
                <th>巡次</th>
                <th>核对结论</th>
                <th>凭据状态</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="c in candidates" :key="String(c.row.id)" :data-testid="`credential-row-${c.row.id}`">
                <td class="mono">{{ c.timeText }}</td>
                <td>
                  <div class="mono">{{ c.row['登记编号'] }}</div>
                  <div>{{ c.row['巡检人员'] }}</div>
                </td>
                <td>
                  「{{ c.row['签到位点'] }}」
                  <div v-if="c.pointMatchedByAlias && c.point" class="point-resolve">→ 现用名「{{ c.point.currentName }}」</div>
                  <span v-if="c.pointMatchedByAlias" class="tag tag-alias">旧点名映射</span>
                </td>
                <td>{{ c.round?.name ?? c.row['巡次编号'] ?? '—' }}</td>
                <td>
                  <span class="badge" :class="c.assessment.usable ? 'badge-ok' : 'badge-danger'">
                    {{ c.assessment.usable ? '凭据可用' : '核对未通过' }}
                  </span>
                  <details class="check-details">
                    <summary>核对项（{{ c.assessment.checks.length }}）</summary>
                    <ul class="check-list">
                      <li v-for="ch in c.assessment.checks" :key="ch.key" :class="ch.ok ? 'check-ok' : 'check-bad'">
                        {{ ch.ok ? '✓' : '✗' }} {{ ch.label }}
                      </li>
                    </ul>
                  </details>
                </td>
                <td>
                  <span v-if="c.verify" class="badge badge-ok" :data-testid="`cred-link-${c.row.id}`">
                    已获准 {{ c.verify.id }}
                  </span>
                  <span v-else class="badge badge-warning">未核销</span>
                </td>
                <td class="row-actions">
                  <RouterLink class="link" :data-testid="`sheet-detail-checkin-${c.row.id}`" :to="detailLink(Number(c.row.id))">签到详情</RouterLink>
                  <button
                    v-if="!c.verify && c.assessment.usable"
                    class="link"
                    type="button"
                    :data-testid="`sheet-verify-${c.row.id}`"
                    @click="openCredentialVerify(c)"
                  >核销到场</button>
                </td>
              </tr>
              <tr v-if="!candidates.length">
                <td colspan="7" class="empty-state">该核查单的班段区间与点位下没有检出历史签到，可对未销站次按原班段补办。</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <!-- 漏巡清单：站次结论回写 + 派工 -->
      <section class="items-section" data-testid="missed-item-list">
        <div class="section-head">
          <h3>漏巡清单（站次核查结论）</h3>
          <span class="section-hint">已销站次的结论回写于此；班长从未销项中派补巡</span>
        </div>

        <article
          v-for="item in items"
          :key="item.id"
          class="item-card"
          :data-testid="`missed-item-${item.id}`"
          :data-status="item.status"
        >
          <div class="item-head">
            <div>
              <h4>{{ item.stationLabel }}</h4>
              <p class="item-meta">
                计划到场 <span class="mono">{{ item.plannedAt }}</span> · 巡次 {{ roundName(item.roundId) }}
              </p>
            </div>
            <span class="badge" :class="itemStatusClass(item.status)" :data-testid="`item-status-${item.id}`">{{ item.status }}</span>
          </div>

          <!-- 已销：结论 + 上次获准依据 -->
          <div v-if="item.status === '已核销'" class="closed-block">
            <p class="conclusion" data-testid="item-conclusion">
              <span class="conclusion-label">回写结论：</span>{{ item.conclusion }}
            </p>
            <div v-if="approvalOf(item)" class="approval-box" :data-testid="`approval-panel-${item.id}`">
              <h5 data-testid="approval-title">获准依据：这一站为什么获准销项</h5>
              <dl class="approval-grid">
                <dt>核准凭据</dt>
                <dd class="mono">{{ approvalOf(item)!.id }} · 签到 {{ approvalOf(item)!.checkinCode }}（#{{ approvalOf(item)!.checkinId }}）</dd>
                <dt>现场信息</dt>
                <dd>{{ approvalOf(item)!.person }} · 现场时刻 {{ approvalOf(item)!.onsiteTime }} · 记录点位「{{ approvalOf(item)!.siteSnapshot }}」</dd>
                <dt>核准人 / 时间</dt>
                <dd>{{ approvalOf(item)!.operator }} · {{ approvalOf(item)!.verifiedAt }}</dd>
              </dl>
              <ul class="check-list approval-checks">
                <li v-for="ch in approvalOf(item)!.checks" :key="ch.key" :class="ch.ok ? 'check-ok' : 'check-bad'">
                  <span class="check-mark">{{ ch.ok ? '✓' : '✗' }}</span>
                  <span><b>{{ ch.label }}</b>：{{ ch.detail }}</span>
                </li>
              </ul>
              <p class="approval-reason" data-testid="approval-reason">{{ approvalOf(item)!.approvalReason }}</p>
            </div>
            <div class="item-actions">
              <RouterLink class="link" :to="detailLink(approvalOf(item)?.checkinId ?? 0)" data-testid="approved-checkin-link">
               查看获准签到详情
              </RouterLink>
            </div>
          </div>

          <!-- 已派补巡 -->
          <div v-else-if="item.status === '已派补巡'" class="assigned-block">
            <p class="conclusion">
              <span class="conclusion-label">派工结论：</span>{{ item.conclusion }}
            </p>
            <p v-if="taskOf(item)" class="task-line" :data-testid="`task-info-${item.id}`">
              派工单号 <b class="mono">{{ taskOf(item)!.id }}</b> · 补巡班员 <b>{{ taskOf(item)!.assignee }}</b>
              · 派工人 {{ taskOf(item)!.assigner }} · 计划到场 {{ taskOf(item)!.plannedAt }} · 状态 {{ taskOf(item)!.status }}
            </p>
            <div class="item-actions">
              <button class="link" type="button" :data-testid="`reassign-${item.id}`" @click="openAssign(item)">改派 / 追加派人</button>
            </div>
          </div>

          <!-- 待核查：核销 / 补办 / 派工 -->
          <div v-else class="open-block">
            <p v-if="credentialForItem(item)" class="cred-hint" :data-testid="`item-cred-hint-${item.id}`">
              检出可用凭据：{{ credentialForItem(item)!.row['登记编号'] }}（{{ credentialForItem(item)!.row['巡检人员'] }}，
              现场时刻 {{ credentialForItem(item)!.timeText }}），可直接核销。
            </p>
            <p v-else class="cred-hint cred-hint-missing" data-testid="`item-no-cred-${item.id}`">
              该站次暂无匹配的现场签到凭据：可按原班段补办签到后核销，或直接派补巡。
            </p>
            <div class="item-actions">
              <button
                v-if="credentialForItem(item)?.assessment.usable"
                class="btn primary small"
                type="button"
                :data-testid="`item-verify-${item.id}`"
                @click="openItemVerify(item)"
              >核销到场</button>
              <button class="btn" type="button" :data-testid="`item-backfill-${item.id}`" @click="openBackfill(item)">
                按原班段补办签到
              </button>
              <button class="btn" type="button" :data-testid="`item-assign-${item.id}`" @click="openAssign(item)">
                派补巡
              </button>
            </div>
          </div>
        </article>
      </section>
    </template>

    <VerifyDialog
      :open="verify.open"
      :candidates="verify.candidate ? [verify.candidate] : []"
      :item-options="openItems"
      :preselect-item-id="verify.preselect"
      :busy="actionBusy"
      @close="verify.open = false"
      @confirm="onVerifyConfirm"
    />
    <AssignDialog
      :open="assign.open"
      :item="assign.item"
      :crew-options="crewOptions"
      :busy="actionBusy"
      @close="assign.open = false"
      @confirm="onAssignConfirm"
    />
    <BackfillDialog
      :open="backfill.open"
      :item="backfill.item"
      :crew-options="crewOptions"
      :default-person="defaultBackfillPerson"
      :busy="actionBusy"
      @close="backfill.open = false"
      @confirm="onBackfillConfirm"
    />
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  segmentIntervalText,
  segmentLabel,
  shiftDateLabel,
  segmentCrewOptions,
  type MissedItem,
  type MissedSheet,
  type MissedState,
  type ScoredCheckin,
  type VerifyRecord,
  type SupplementTask,
} from '@/domain/missed-patrol'
import {
  assignSupplementTask,
  backfillCheckin,
  loadCheckins,
  loadMissedState,
  loadSheetCandidates,
  verifyCheckin,
} from '@/api/missed-service'
import VerifyDialog from './VerifyDialog.vue'
import AssignDialog from './AssignDialog.vue'
import BackfillDialog from './BackfillDialog.vue'

const route = useRoute()
const router = useRouter()
const sheetId = String(route.params.sheetId ?? '')

const loading = ref(true)
const missing = ref(false)
const state = ref<MissedState | null>(null)
const sheet = ref<MissedSheet | null>(null)
const candidates = ref<ScoredCheckin[]>([])
const checkins = ref<import('@/data/types').EntryRow[]>([])
const notice = ref<{ type: 'ok' | 'err'; text: string } | null>(null)
const actionBusy = ref(false)

const verify = ref<{ open: boolean; candidate: ScoredCheckin | null; preselect: string }>({
  open: false,
  candidate: null,
  preselect: '',
})
const assign = ref<{ open: boolean; item: MissedItem | null }>({ open: false, item: null })
const backfill = ref<{ open: boolean; item: MissedItem | null }>({ open: false, item: null })

const backTarget = computed(() =>
  typeof route.query.from === 'string' && route.query.from ? route.query.from : '/missed-patrol?tab=sheets',
)

const segment = computed(() => state.value?.segments.find((s) => s.id === sheet.value?.segmentId))
const point = computed(() => state.value?.points.find((p) => p.id === sheet.value?.pointId))
const corrections = computed(() =>
  (state.value?.corrections ?? []).filter((c) => c.pointId === sheet.value?.pointId && c.segmentId === sheet.value?.segmentId),
)
const items = computed(() =>
  [...(state.value?.items ?? [])].filter((i) => i.sheetId === sheetId).sort((a, b) => a.plannedAt.localeCompare(b.plannedAt)),
)
const openItems = computed(() => items.value.filter((i) => i.status !== '已核销'))
const closedItems = computed(() => items.value.filter((i) => i.status === '已核销'))
const crewOptions = computed(() =>
  sheet.value ? segmentCrewOptions(checkins.value, state.value!, sheet.value.segmentId) : [],
)
const defaultBackfillPerson = computed(() => crewOptions.value[0] ?? '')

function roundName(id: string): string {
  return state.value?.rounds.find((r) => r.id === id)?.name ?? id
}
function approvalOf(item: MissedItem): VerifyRecord | undefined {
  return state.value?.verifyRecords.find((v) => v.id === item.verifyRecordId)
}
function taskOf(item: MissedItem): SupplementTask | undefined {
  return state.value?.tasks.find((t) => t.id === item.taskId)
}
function itemStatusClass(status: MissedItem['status']): string {
  if (status === '已核销') return 'badge-ok'
  if (status === '已派补巡') return 'badge-info'
  return 'badge-warning'
}

/** 为站次找最合适的未使用凭据：自动匹配优先，其次同巡次可用凭据 */
function credentialForItem(item: MissedItem): ScoredCheckin | undefined {
  const unused = candidates.value.filter((c) => !c.verify)
  const auto = unused.find((c) => c.autoItem?.id === item.id)
  if (auto) return auto
  return unused.find((c) => c.assessment.usable && c.row['巡次编号'] === item.roundId)
}

function detailLink(id: number) {
  return { path: `/checkin-detail/${id}`, query: { from: backTarget.value } }
}

function goBack() {
  void router.push(backTarget.value)
}

async function reload() {
  loading.value = true
  try {
    const nextState = await loadMissedState()
    state.value = nextState
    const found = nextState.sheets.find((s) => s.id === sheetId)
    if (!found) {
      missing.value = true
      sheet.value = null
      return
    }
    sheet.value = found
    const [{ candidates: nextCandidates }, rows] = await Promise.all([
      loadSheetCandidates(found),
      loadCheckins(),
    ])
    candidates.value = nextCandidates
    checkins.value = rows
  } catch (error) {
    notice.value = { type: 'err', text: error instanceof Error ? error.message : '核查单加载失败' }
  } finally {
    loading.value = false
  }
}

function openCredentialVerify(c: ScoredCheckin) {
  verify.value = { open: true, candidate: c, preselect: c.autoItem?.id ?? '' }
}
function openItemVerify(item: MissedItem) {
  const c = credentialForItem(item)
  if (!c) return
  verify.value = { open: true, candidate: c, preselect: item.id }
}
function openAssign(item: MissedItem) {
  assign.value = { open: true, item }
}
function openBackfill(item: MissedItem) {
  backfill.value = { open: true, item }
}

async function onVerifyConfirm(payload: { operator: string; targets: { checkinId: number; itemId?: string }[] }) {
  const target = payload.targets[0]
  if (!target) return
  actionBusy.value = true
  try {
    const result = await verifyCheckin({ checkinId: target.checkinId, itemId: target.itemId, operator: payload.operator })
    verify.value.open = false
    notice.value = { type: result.ok ? 'ok' : 'err', text: result.message }
    await reload()
  } catch (error) {
    notice.value = { type: 'err', text: error instanceof Error ? error.message : '核销失败' }
  } finally {
    actionBusy.value = false
  }
}

async function onAssignConfirm(payload: { assignee: string; assigner: string; plannedAt: string; note: string }) {
  if (!assign.value.item || !sheet.value) return
  actionBusy.value = true
  try {
    const result = await assignSupplementTask({
      sheetId: sheet.value.id,
      itemId: assign.value.item.id,
      assignee: payload.assignee,
      assigner: payload.assigner,
      plannedAt: payload.plannedAt,
      note: payload.note,
    })
    assign.value.open = false
    notice.value = { type: result.ok ? 'ok' : 'err', text: result.message }
    await reload()
  } catch (error) {
    notice.value = { type: 'err', text: error instanceof Error ? error.message : '派工失败' }
  } finally {
    actionBusy.value = false
  }
}

async function onBackfillConfirm(payload: {
  person: string
  onsiteTime: string
  operator: string
  note: string
  verifyAfter: boolean
}) {
  if (!backfill.value.item || !sheet.value) return
  const item = backfill.value.item
  actionBusy.value = true
  try {
    const result = await backfillCheckin({
      segmentId: sheet.value.segmentId,
      pointId: sheet.value.pointId,
      roundId: item.roundId,
      person: payload.person,
      onsiteTime: payload.onsiteTime,
      operator: payload.operator,
      note: payload.note,
      verifyAfter: payload.verifyAfter,
      itemId: item.id,
    })
    backfill.value.open = false
    notice.value = { type: result.ok ? 'ok' : 'err', text: result.message }
    await reload()
  } catch (error) {
    notice.value = { type: 'err', text: error instanceof Error ? error.message : '补办失败' }
  } finally {
    actionBusy.value = false
  }
}

onMounted(async () => {
  await reload()
  // 从回查结果「派补巡」深链进入时，自动打开对应站次的派工弹窗
  const assignItemId = route.query.assignItem
  if (typeof assignItemId === 'string') {
    const item = items.value.find((i) => i.id === assignItemId && i.status !== '已核销')
    if (item) assign.value = { open: true, item }
  }
})
</script>

<style scoped>
.sheet-detail { padding: 0; }
.detail-topbar { display: flex; align-items: center; gap: 14px; margin-bottom: 10px; flex-wrap: wrap; }
.sheet-code { font-family: 'IBM Plex Mono', monospace; font-size: 12.5px; color: #50665e; }
.detail-head { margin: 8px 0 14px; }
.head-badges { display: flex; gap: 8px; flex-wrap: wrap; }
.notice { border-radius: 8px; padding: 10px 14px; font-size: 13.5px; margin-bottom: 12px; line-height: 1.6; }
.notice-ok { background: #e7f6ec; border: 1px solid #9fd8b4; color: #166534; }
.notice-err { background: #fdeceb; border: 1px solid #f3b4ae; color: #991b1b; }
.badge { padding: 3px 10px; border-radius: 12px; font-size: 12.5px; font-weight: 600; white-space: nowrap; }
.badge-ok { background: #bbf7d0; color: #166534; }
.badge-warning { background: #fed7aa; color: #9a3412; }
.badge-info { background: #dbeafe; color: #1e40af; }
.correction-banner {
  background: #fff8ec; border: 1px solid #e8c98a; border-left: 5px solid #b45309;
  border-radius: 10px; padding: 12px 16px; margin-bottom: 16px;
}
.correction-title { font-weight: 700; color: #7c4a03; font-size: 14px; }
.warn-dot { color: #d97706; margin-right: 4px; }
.correction-body { font-size: 13px; color: #6b4e16; margin: 6px 0; line-height: 1.6; }
.correction-assure { font-size: 13px; color: #166534; margin: 6px 0 0; line-height: 1.7; background: #f0fdf4; border-radius: 8px; padding: 8px 10px; }
.info-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 14px; margin-bottom: 22px; }
.info-card { background: #fff; border: 1px solid var(--border, #cfdbd5); border-radius: 12px; padding: 16px; }
.info-card h3 { margin: 0 0 10px; font-size: 15px; color: #173c32; }
.info-main { font-size: 15px; margin: 0 0 6px; color: #192e27; line-height: 1.6; }
.interval { font-size: 13.5px; color: #163e32; margin: 4px 0; }
.info-sub { font-size: 12.5px; color: #50665e; margin: 4px 0; line-height: 1.6; }
.info-note { font-size: 12.5px; color: #50665e; margin: 6px 0 0; line-height: 1.6; }
.rename-list { list-style: none; margin: 8px 0 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.rename-list li { border-left: 3px solid #ab6e29; padding-left: 10px; font-size: 13px; }
.tag { display: inline-block; padding: 2px 8px; border-radius: 999px; font-size: 12px; font-weight: 600; }
.tag-midnight { background: #e0e7ff; color: #3730a3; }
.tag-alias { background: #fef3c7; color: #92400e; }
.section-head { display: flex; align-items: baseline; gap: 12px; flex-wrap: wrap; margin: 18px 0 10px; }
.section-head h3 { margin: 0; font-size: 18px; color: #192e27; }
.section-hint { font-size: 12.5px; color: var(--muted, #50665e); }
.point-resolve { font-size: 12px; color: #50665e; }
.mono { font-family: 'IBM Plex Mono', monospace; font-size: 12.5px; white-space: nowrap; }
.check-details { margin-top: 4px; }
.check-details summary { cursor: pointer; font-size: 12px; color: #1f6feb; }
.check-list { list-style: none; margin: 6px 0 0; padding: 0; display: flex; flex-direction: column; gap: 3px; }
.check-list li { font-size: 12px; line-height: 1.5; }
.check-ok { color: #166534; }
.check-bad { color: #b42318; }
.items-section { margin-top: 22px; display: flex; flex-direction: column; gap: 14px; }
.item-card { background: #fff; border: 1px solid var(--border, #cfdbd5); border-radius: 12px; padding: 16px; }
.item-card[data-status='已核销'] { border-left: 5px solid #16a34a; }
.item-card[data-status='已派补巡'] { border-left: 5px solid #2563eb; }
.item-card[data-status='待核查'] { border-left: 5px solid #d97706; }
.item-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 10px; flex-wrap: wrap; }
.item-head h4 { margin: 0; font-size: 16px; color: #192e27; }
.item-meta { margin: 4px 0 0; font-size: 12.5px; color: #50665e; }
.conclusion { font-size: 13.5px; line-height: 1.7; color: #192e27; background: #f4f9f5; border-radius: 8px; padding: 10px 12px; margin: 12px 0; }
.conclusion-label { font-weight: 700; color: #166534; }
.assigned-block .conclusion { background: #f0f6ff; }
.assigned-block .conclusion-label { color: #1e40af; }
.task-line { font-size: 13px; color: #1e3a8a; margin: 0 0 8px; line-height: 1.7; }
.cred-hint { font-size: 13px; color: #166534; background: #f0fdf4; border-radius: 8px; padding: 8px 12px; margin: 12px 0; line-height: 1.6; }
.cred-hint-missing { color: #92400e; background: #fffbeb; }
.item-actions { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
.btn.small { min-height: 36px; padding: 4px 12px; font-size: 13px; }
.approval-box { border: 1px solid #9fd8b4; background: #f6fef8; border-radius: 10px; padding: 14px 16px; margin: 10px 0; }
.approval-box h5 { margin: 0 0 10px; font-size: 14.5px; color: #166534; }
.approval-grid { display: grid; grid-template-columns: 7em 1fr; gap: 6px 12px; margin: 0 0 10px; font-size: 13px; }
.approval-grid dt { color: #50665e; }
.approval-grid dd { margin: 0; line-height: 1.6; }
.approval-checks { gap: 5px; margin-bottom: 10px; }
.approval-checks li { display: flex; gap: 6px; font-size: 12.5px; line-height: 1.6; }
.check-mark { font-weight: 700; flex-shrink: 0; }
.approval-reason { margin: 8px 0 0; font-size: 13px; line-height: 1.8; color: #14532d; border-top: 1px dashed #9fd8b4; padding-top: 10px; }
@media (max-width: 720px) {
  .approval-grid { grid-template-columns: 1fr; gap: 2px; }
  .approval-grid dt { margin-top: 6px; }
  .item-actions .btn { flex: 1 1 auto; }
}
</style>
