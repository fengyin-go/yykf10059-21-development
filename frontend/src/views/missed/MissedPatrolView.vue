<template>
  <section class="page missed-workspace" data-testid="missed-workspace">
    <header class="page-head">
      <div>
        <h2>漏巡核查 · 班段回查</h2>
        <p class="page-desc">
          按当时班段（夜班跨午夜仍归原班段）、历史人员、旧点名与巡次回查签到；筛选后核销到场，
          已销站次结论回写漏巡清单，班长从未销项中派人补巡。
        </p>
      </div>
      <div class="page-actions">
        <button
          class="btn"
          :class="{ 'tab-active': tab === 'sheets' }"
          data-testid="tab-sheets"
          type="button"
          @click="switchTab('sheets')"
        >
          漏巡核查单（{{ state?.sheets.length ?? 0 }}）
        </button>
        <button
          class="btn"
          :class="{ 'tab-active': tab === 'tasks' }"
          data-testid="tab-tasks"
          type="button"
          @click="switchTab('tasks')"
        >
          补巡派工（{{ state?.tasks.length ?? 0 }}）
        </button>
        <button
          class="btn ghost"
          data-testid="reset-scenario"
          type="button"
          @click="armReset"
        >
          {{ resetArmed ? '再点一次确认重置示例' : '重置示例数据' }}
        </button>
      </div>
    </header>

    <p v-if="notice" class="notice" :class="notice.type === 'ok' ? 'notice-ok' : 'notice-err'" data-testid="action-notice">
      {{ notice.text }}
    </p>

    <!-- ───────── 班段回查 ───────── -->
    <div v-show="tab === 'search'" data-testid="tab-search-panel">
      <form class="filter-bar missed-filter" data-testid="search-form" @submit.prevent="runSearch">
        <label class="filter-item">
          <span>班段（按换班时间定到场区间）</span>
          <select v-model="filters.segmentId" data-testid="filter-segment" @change="onSegmentChange">
            <option v-for="seg in state?.segments ?? []" :key="seg.id" :value="seg.id">
              {{ segmentLabel(seg) }}
            </option>
          </select>
        </label>
        <label class="filter-item">
          <span>班员（历史人员）</span>
          <input v-model="filters.person" list="crew-name-list" data-testid="filter-person" placeholder="如：陈守夜" />
          <datalist id="crew-name-list">
            <option v-for="name in allCrewNames" :key="name" :value="name" />
          </datalist>
        </label>
        <label class="filter-item">
          <span>点位 / 旧点名（更名仍可筛中）</span>
          <input v-model="filters.point" list="point-name-list" data-testid="filter-point" placeholder="旧点名或现用名，如：东门" />
          <datalist id="point-name-list">
            <template v-for="p in state?.points ?? []" :key="p.id">
              <option :value="p.currentName">{{ p.code }} 现用名</option>
              <option v-for="alias in p.aliases" :key="alias" :value="alias">{{ p.currentName }} 历史点名</option>
            </template>
          </datalist>
        </label>
        <label class="filter-item">
          <span>巡次</span>
          <select v-model="filters.roundId" data-testid="filter-round">
            <option value="">全部巡次</option>
            <option v-for="r in roundOptions" :key="r.id" :value="r.id">{{ r.name }}</option>
          </select>
        </label>
        <label class="filter-item">
          <span>现场时刻排序</span>
          <select v-model="filters.sort" data-testid="filter-sort">
            <option value="asc">按现场时刻 从早到晚</option>
            <option value="desc">按现场时刻 从晚到早</option>
          </select>
        </label>
        <div class="filter-actions">
          <button class="btn primary" data-testid="search-submit" type="submit" :disabled="loading">
            {{ loading ? '回查中…' : '回查签到' }}
          </button>
          <button class="btn ghost" data-testid="search-reset" type="button" @click="resetFilters">重置条件</button>
        </div>
      </form>

      <div class="interval-bar" data-testid="interval-bar">
        <span class="interval-title">到场区间（按班段换班时间）</span>
        <strong class="interval-range" data-testid="interval-range">{{ intervalText }}</strong>
        <span v-if="currentSegment?.crossMidnight" class="tag tag-midnight" data-testid="cross-midnight-tag">
          跨午夜：两笔签到同归原班段 {{ currentSegment.shiftDate }}
        </span>
        <span class="interval-clock">换班 {{ currentSegment?.startClock }} 接班 / {{ currentSegment?.endClock }} 交班</span>
      </div>

      <div class="result-bar">
        <span class="result-count">
          查回 <b data-testid="result-count">{{ results.length }}</b> 笔签到，已按现场时刻{{ filters.sort === 'asc' ? '升序' : '降序' }}
        </span>
        <button
          class="btn primary"
          data-testid="verify-selected"
          type="button"
          :disabled="selected.size === 0"
          @click="openBulkVerify"
        >
          核销选中到场（{{ selected.size }}）
        </button>
      </div>

      <div class="table-scroll">
        <table class="data-table missed-table">
          <thead>
            <tr>
              <th class="col-check">
                <input type="checkbox" data-testid="pick-all" :checked="allChecked" @change="toggleAll" aria-label="全选" />
              </th>
              <th>现场时刻</th>
              <th>班员</th>
              <th>签到点位 / 历史点名映射</th>
              <th>巡次</th>
              <th>到场凭据</th>
              <th>判定</th>
              <th>操作</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="r in results"
              :key="String(r.row.id)"
              :data-testid="`checkin-row-${r.row.id}`"
              :data-verify="r.verify?.id ?? ''"
            >
              <td class="col-check">
                <input
                  type="checkbox"
                  :data-testid="`pick-checkin-${r.row.id}`"
                  :checked="selected.has(Number(r.row.id))"
                  @change="togglePick(Number(r.row.id))"
                  :aria-label="`选择签到 ${r.row['登记编号'] ?? r.row.id}`"
                />
              </td>
              <td class="mono">{{ r.timeText }}</td>
              <td>{{ r.row['巡检人员'] }}</td>
              <td class="point-cell">
                <div>「{{ r.row['签到位点'] }}」</div>
                <div v-if="r.point && r.point.currentName !== String(r.row['签到位点'])" class="point-resolve">
                  点位目录现用名：{{ r.point.currentName }}
                </div>
                <span v-if="r.pointMatchedByAlias" class="tag tag-alias">沿用历史点名命中</span>
              </td>
              <td>{{ r.round?.name ?? r.row['巡次编号'] ?? '—' }}</td>
              <td>
                <span v-if="r.verify" class="badge badge-ok" :data-testid="`credential-used-${r.row.id}`">
                  已核销 {{ r.verify.id }}
                </span>
                <span v-else class="badge badge-warning" :data-testid="`credential-open-${r.row.id}`">未核销</span>
              </td>
              <td>
                <span class="badge" :class="r.assessment.usable ? 'badge-ok' : 'badge-danger'">
                  {{ r.assessment.usable ? '凭据可用' : '待核对' }}
                </span>
              </td>
              <td class="row-actions">
                <RouterLink
                  class="link"
                  :data-testid="`detail-checkin-${r.row.id}`"
                  :to="detailLink(Number(r.row.id))"
                >签到详情</RouterLink>
                <button
                  class="link"
                  type="button"
                  :data-testid="`verify-checkin-${r.row.id}`"
                  :disabled="!!r.verify"
                  @click="openRowVerify(r)"
                >核销到场</button>
                <button
                  class="link"
                  type="button"
                  :data-testid="`assign-checkin-${r.row.id}`"
                  @click="goAssignFromRow(r)"
                >派补巡</button>
              </td>
            </tr>
            <tr v-if="!loading && !results.length">
              <td colspan="8" class="empty-state">
                当前班段 / 人员 / 点位 / 巡次条件下没有查回签到，可放宽条件或在核查单中按原班段补办。
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <!-- ───────── 漏巡核查单 ───────── -->
    <div v-show="tab === 'sheets'" data-testid="tab-sheets-panel">
      <div class="sheet-grid">
        <article
          v-for="sheet in state?.sheets ?? []"
          :key="sheet.id"
          class="sheet-card"
          :data-testid="`sheet-card-${sheet.id}`"
        >
          <div class="sheet-card-head">
            <h3>{{ sheet.title }}</h3>
            <span class="badge" :class="sheet.status === '已办结' ? 'badge-ok' : 'badge-warning'">{{ sheet.status }}</span>
          </div>
          <p class="sheet-code">{{ sheet.code }}</p>
          <dl class="sheet-meta">
            <dt>原班段</dt>
            <dd>{{ segmentLabel(segById(sheet.segmentId)) }}<span v-if="segById(sheet.segmentId)?.crossMidnight" class="tag tag-midnight">跨午夜</span></dd>
            <dt>核查点位</dt>
            <dd>
              原点名「{{ sheet.pointNameOnSheet }}」
              <span v-if="pointById(sheet.pointId) && pointById(sheet.pointId)!.currentName !== sheet.pointNameOnSheet">
                （现用名「{{ pointById(sheet.pointId)!.currentName }}」）
              </span>
            </dd>
            <dt>领班开具</dt>
            <dd>{{ sheet.openedBy }} · {{ sheet.openedAt }}</dd>
            <dt>站次进度</dt>
            <dd>
              共 {{ itemsOf(sheet.id).length }} 站：已销 {{ closedCount(sheet.id) }} · 未销 {{ openCount(sheet.id) }}
            </dd>
          </dl>
          <div class="card-actions">
            <RouterLink class="btn primary" :data-testid="`open-sheet-${sheet.id}`" :to="sheetLink(sheet.id)">
              打开核查单 / 派补巡
            </RouterLink>
          </div>
        </article>
      </div>
    </div>

    <!-- ───────── 补巡派工 ───────── -->
    <div v-show="tab === 'tasks'" data-testid="tab-tasks-panel">
      <div class="table-scroll">
        <table class="data-table">
          <thead>
            <tr>
              <th>派工编号</th>
              <th>核查单 / 站次</th>
              <th>原班段</th>
              <th>点位 / 巡次</th>
              <th>补巡班员</th>
              <th>派工人</th>
              <th>派工时间</th>
              <th>计划到场</th>
              <th>状态</th>
              <th>操作</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="task in sortedTasks" :key="task.id" :data-testid="`task-row-${task.id}`">
              <td class="mono">{{ task.id }}</td>
              <td>
                <div>{{ task.stationLabel }}</div>
                <small>{{ task.sheetCode }}</small>
              </td>
              <td>{{ segmentLabel(segById(task.segmentId)) }}</td>
              <td>{{ task.pointName }}<br /><small>{{ roundName(task.roundId) }}</small></td>
              <td><strong>{{ task.assignee }}</strong></td>
              <td>{{ task.assigner }}</td>
              <td class="mono">{{ task.assignedAt }}</td>
              <td class="mono">{{ task.plannedAt }}</td>
              <td><span class="badge badge-info">{{ task.status }}</span></td>
              <td>
                <RouterLink class="link" :data-testid="`open-task-sheet-${task.id}`" :to="sheetLink(task.sheetId)">
                  打开核查单
                </RouterLink>
              </td>
            </tr>
            <tr v-if="!sortedTasks.length">
              <td colspan="10" class="empty-state">还没有补巡派工；在核查单的未销站次上点击「派补巡」即可派人。</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <VerifyDialog
      :open="verifyDlg.open"
      :candidates="verifyDlg.candidates"
      :item-options="verifyDlg.itemOptions"
      :preselect-item-id="verifyDlg.preselect"
      :busy="verifyDlg.busy"
      @close="verifyDlg.open = false"
      @confirm="onVerifyConfirm"
    />
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  segmentIntervalText,
  segmentLabel,
  type MissedItem,
  type MissedState,
  type ScoredCheckin,
} from '@/domain/missed-patrol'
import { loadMissedState, resetMissedWorkspace, runSearch as fetchSearch, verifyCheckin } from '@/api/missed-service'
import VerifyDialog from './VerifyDialog.vue'

type TabKey = 'search' | 'sheets' | 'tasks'

interface Filters {
  segmentId: string
  person: string
  point: string
  roundId: string
  sort: 'asc' | 'desc'
}

const SEARCH_DRAFT_KEY = 'patrol-notes:missed-search-draft'
const DEFAULT_FILTERS: Filters = {
  segmentId: 'SEG-20261204-NIGHT',
  person: '陈守夜',
  point: '东门',
  roundId: 'RND-EM-N1',
  sort: 'asc',
}

const route = useRoute()
const router = useRouter()

const tab = ref<TabKey>('search')
const state = ref<MissedState | null>(null)
const results = ref<ScoredCheckin[]>([])
const loading = ref(false)
const notice = ref<{ type: 'ok' | 'err'; text: string } | null>(null)
const selected = ref<Set<number>>(new Set())
const resetArmed = ref(false)
let resetTimer: ReturnType<typeof setTimeout> | null = null

const filters = reactive<Filters>({ ...DEFAULT_FILTERS })

const verifyDlg = reactive<{
  open: boolean
  candidates: ScoredCheckin[]
  itemOptions: MissedItem[]
  preselect: string
  busy: boolean
}>({ open: false, candidates: [], itemOptions: [], preselect: '', busy: false })

// ── 初始化：路由 query（签到详情返回时保留原班段等条件）→ sessionStorage → 默认 ──
function initFromLocation() {
  const q = route.query
  const qTab = String(q.tab ?? '') as TabKey
  if (['search', 'sheets', 'tasks'].includes(qTab)) tab.value = qTab

  let draft: Partial<Filters> = {}
  try {
    draft = JSON.parse(sessionStorage.getItem(SEARCH_DRAFT_KEY) ?? '{}') as Partial<Filters>
  } catch {
    draft = {}
  }
  const fromQuery: Partial<Filters> = {
    segmentId: typeof q.segment === 'string' ? q.segment : undefined,
    person: typeof q.person === 'string' ? q.person : undefined,
    point: typeof q.point === 'string' ? q.point : undefined,
    roundId: typeof q.round === 'string' ? q.round : undefined,
    sort: q.sort === 'desc' ? 'desc' : q.sort === 'asc' ? 'asc' : undefined,
  }
  Object.assign(filters, { ...DEFAULT_FILTERS, ...draft, ...stripEmpty(fromQuery) })
}

function stripEmpty(obj: Partial<Filters>): Partial<Filters> {
  return Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined && v !== '')) as Partial<Filters>
}

function persistDraft() {
  try {
    sessionStorage.setItem(SEARCH_DRAFT_KEY, JSON.stringify({ ...filters }))
  } catch {
    // 忽略存储异常
  }
}

// ── 派生数据 ──
const currentSegment = computed(() => state.value?.segments.find((s) => s.id === filters.segmentId))
const intervalText = computed(() => {
  const seg = currentSegment.value
  return seg ? segmentIntervalText(seg) : '—'
})

const roundOptions = computed(() =>
  (state.value?.rounds ?? []).filter((r) => r.segmentId === filters.segmentId),
)
const allCrewNames = computed(() => {
  const set = new Set<string>()
  for (const seg of state.value?.segments ?? []) seg.crew.forEach((n) => set.add(n))
  return [...set]
})
const allChecked = computed(
  () => results.value.length > 0 && results.value.every((r) => selected.value.has(Number(r.row.id))),
)
const sortedTasks = computed(() =>
  [...(state.value?.tasks ?? [])].sort((a, b) => b.assignedAt.localeCompare(a.assignedAt)),
)

function segById(id: string) {
  return state.value?.segments.find((s) => s.id === id)
}
function pointById(id: string) {
  return state.value?.points.find((p) => p.id === id)
}
function roundName(id: string) {
  return state.value?.rounds.find((r) => r.id === id)?.name ?? id
}
function itemsOf(sheetId: string) {
  return state.value?.items.filter((i) => i.sheetId === sheetId) ?? []
}
function closedCount(sheetId: string) {
  return itemsOf(sheetId).filter((i) => i.status === '已核销').length
}
function openCount(sheetId: string) {
  return itemsOf(sheetId).filter((i) => i.status !== '已核销').length
}

function currentQueryString(): string {
  const params = new URLSearchParams()
  if (filters.segmentId) params.set('segment', filters.segmentId)
  if (filters.person) params.set('person', filters.person)
  if (filters.point) params.set('point', filters.point)
  if (filters.roundId) params.set('round', filters.roundId)
  params.set('sort', filters.sort)
  return params.toString()
}

const backPath = computed(() => `/missed-patrol?${currentQueryString()}`)

function detailLink(id: number) {
  return { path: `/checkin-detail/${id}`, query: { from: backPath.value } }
}
function sheetLink(sheetId: string) {
  return { path: `/missed-sheet/${sheetId}`, query: { from: `/missed-patrol?tab=sheets` } }
}

// ── 行为 ──
async function reloadSearch(showNotice = false) {
  loading.value = true
  try {
    const { state: nextState, results: nextResults } = await fetchSearch({
      segmentId: filters.segmentId,
      person: filters.person,
      point: filters.point,
      roundId: filters.roundId,
      sort: filters.sort,
    })
    state.value = nextState
    results.value = nextResults
    persistDraft()
    if (showNotice) notice.value = { type: 'ok', text: `回查完成，共 ${nextResults.length} 笔签到` }
  } catch (error) {
    notice.value = { type: 'err', text: error instanceof Error ? error.message : '回查失败' }
  } finally {
    loading.value = false
  }
}

async function runSearch() {
  selected.value = new Set()
  await reloadSearch(true)
}

function resetFilters() {
  Object.assign(filters, DEFAULT_FILTERS)
  selected.value = new Set()
  void reloadSearch()
}

function onSegmentChange() {
  if (filters.roundId && !roundOptions.value.some((r) => r.id === filters.roundId)) {
    filters.roundId = ''
  }
}

function switchTab(next: TabKey) {
  tab.value = next
  if (next !== 'search') {
    router.replace({ query: { ...route.query, tab: next } })
  } else {
    router.replace({ query: { ...currentQueryParams() } })
  }
}

function currentQueryParams() {
  const q: Record<string, string> = {}
  const s = currentQueryString()
  for (const [k, v] of new URLSearchParams(s)) q[k] = v
  return q
}

function togglePick(id: number) {
  const next = new Set(selected.value)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  selected.value = next
}

function toggleAll(event: Event) {
  const checked = (event.target as HTMLInputElement).checked
  selected.value = checked ? new Set(results.value.map((r) => Number(r.row.id))) : new Set()
}

function openRowVerify(sc: ScoredCheckin) {
  if (sc.verify) return
  const options = sc.autoSheet
    ? (state.value?.items.filter((i) => i.sheetId === sc.autoSheet!.id && i.status !== '已核销') ?? [])
    : (state.value?.items.filter((i) => i.status !== '已核销') ?? [])
  verifyDlg.candidates = [sc]
  verifyDlg.itemOptions = options
  verifyDlg.preselect = sc.autoItem?.id ?? ''
  verifyDlg.busy = false
  verifyDlg.open = true
}

function openBulkVerify() {
  const picked = results.value.filter((r) => selected.value.has(Number(r.row.id)) && !r.verify)
  if (!picked.length) {
    notice.value = { type: 'err', text: '选中的签到均已核销或没有可选凭据' }
    return
  }
  verifyDlg.candidates = picked
  verifyDlg.itemOptions = []
  verifyDlg.preselect = ''
  verifyDlg.busy = false
  verifyDlg.open = true
}

async function onVerifyConfirm(payload: {
  operator: string
  targets: { checkinId: number; itemId?: string }[]
}) {
  verifyDlg.busy = true
  const messages: string[] = []
  let failed = false
  for (const target of payload.targets) {
    try {
      const result = await verifyCheckin({
        checkinId: target.checkinId,
        itemId: target.itemId,
        operator: payload.operator,
      })
      messages.push(result.message)
      if (!result.ok) failed = true
    } catch (error) {
      failed = true
      messages.push(error instanceof Error ? error.message : '核销失败')
    }
  }
  verifyDlg.busy = false
  verifyDlg.open = false
  selected.value = new Set()
  notice.value = { type: failed ? 'err' : 'ok', text: messages.join('；') }
  await reloadSearch()
}

function goAssignFromRow(sc: ScoredCheckin) {
  if (sc.autoItem && sc.autoSheet) {
    void router.push({
      path: `/missed-sheet/${sc.autoSheet.id}`,
      query: { assignItem: sc.autoItem.id, from: backPath.value },
    })
  } else {
    switchTab('sheets')
    notice.value = { type: 'ok', text: '请打开对应核查单，在未销站次上点击「派补巡」' }
  }
}

function armReset() {
  if (!resetArmed.value) {
    resetArmed.value = true
    resetTimer = setTimeout(() => (resetArmed.value = false), 4000)
    return
  }
  if (resetTimer) clearTimeout(resetTimer)
  resetArmed.value = false
  void (async () => {
    const { state: fresh } = await resetMissedWorkspace()
    state.value = fresh
    notice.value = { type: 'ok', text: '已恢复东门夜班跨午夜核查示例数据' }
    Object.assign(filters, DEFAULT_FILTERS)
    await reloadSearch()
  })()
}

onMounted(async () => {
  initFromLocation()
  try {
    state.value = await loadMissedState()
  } catch {
    // 忽略，reloadSearch 会再试
  }
  await reloadSearch()
})
</script>

<style scoped>
.missed-workspace { padding: 0; }
.tab-active { background: #175849; border-color: #175849; color: #fff; }
.notice { border-radius: 8px; padding: 10px 14px; font-size: 13.5px; margin: 0 0 12px; line-height: 1.6; }
.notice-ok { background: #e7f6ec; border: 1px solid #9fd8b4; color: #166534; }
.notice-err { background: #fdeceb; border: 1px solid #f3b4ae; color: #991b1b; }
.missed-filter { align-items: flex-end; }
.filter-actions { display: flex; gap: 8px; align-items: flex-end; }
.filter-item select { min-height: 40px; font: inherit; border: 1px solid #9eafa4; border-radius: 6px; padding: 8px; background: #fff; width: 100%; }
.interval-bar {
  display: flex; flex-wrap: wrap; align-items: center; gap: 10px;
  background: #fff; border: 1px solid var(--border, #cfdbd5); border-left: 4px solid #175849;
  border-radius: 10px; padding: 10px 14px; margin: 0 0 12px; font-size: 13px;
}
.interval-title { color: var(--muted, #50665e); }
.interval-range { font-family: 'IBM Plex Mono', monospace; font-size: 13.5px; color: #163e32; }
.interval-clock { color: var(--muted, #50665e); font-size: 12.5px; }
.tag { display: inline-block; padding: 2px 8px; border-radius: 999px; font-size: 12px; font-weight: 600; }
.tag-midnight { background: #e0e7ff; color: #3730a3; }
.tag-alias { background: #fef3c7; color: #92400e; margin-left: 6px; }
.result-bar { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; margin: 4px 0 10px; }
.result-count { font-size: 13.5px; color: #344e40; }
.result-count b { font-size: 16px; color: #175849; }
.col-check { width: 36px; text-align: center; }
.row-actions { display: flex; gap: 10px; flex-wrap: wrap; align-items: center; }
.row-actions .link:disabled { color: #9aa5a0; cursor: not-allowed; text-decoration: none; }
.mono { font-family: 'IBM Plex Mono', monospace; font-size: 12.5px; white-space: nowrap; }
.point-cell { min-width: 15em; }
.point-resolve { font-size: 12px; color: #50665e; margin-top: 2px; }
.badge { padding: 2px 8px; border-radius: 12px; font-size: 12px; font-weight: 600; white-space: nowrap; }
.badge-ok { background: #bbf7d0; color: #166534; }
.badge-warning { background: #fed7aa; color: #9a3412; }
.badge-info { background: #dbeafe; color: #1e40af; }
.sheet-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(320px, 1fr)); gap: 14px; }
.sheet-card { background: #fff; border: 1px solid var(--border, #cfdbd5); border-radius: 12px; padding: 16px; display: flex; flex-direction: column; gap: 8px; }
.sheet-card-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 8px; }
.sheet-card-head h3 { margin: 0; font-size: 17px; color: #192e27; }
.sheet-code { margin: 0; font-family: 'IBM Plex Mono', monospace; font-size: 12px; color: #50665e; }
.sheet-meta { display: grid; grid-template-columns: 4.5em 1fr; gap: 6px 10px; margin: 6px 0; font-size: 13px; }
.sheet-meta dt { color: var(--muted, #50665e); }
.sheet-meta dd { margin: 0; }
.card-actions { margin-top: auto; padding-top: 8px; }
@media (max-width: 720px) {
  .filter-actions { width: 100%; }
  .filter-actions .btn { flex: 1; }
  .interval-bar { font-size: 12.5px; }
  .sheet-grid { grid-template-columns: 1fr; }
}
</style>
