/**
 * 漏巡核查领域逻辑：
 *  - 按「班段」回查历史签到（夜班跨午夜仍归属原班段）
 *  - 点位更名 / 历史点名（旧点名）映射
 *  - 按历史人员、点位、巡次筛选，按现场时刻排序
 *  - 筛选后核销到场（幂等：同一签到重复提交只计一次到场）
 *  - 已销站次结论回写漏巡清单
 *  - 班长从未销项派补巡
 *
 * 本文件不依赖 Vue / 存储，全部为纯函数，便于页面与外部测试直接复用。
 */
import type { EntryRow } from '@/data/types'

// ───────────────────────── 数据模型 ─────────────────────────

export interface ShiftSegment {
  /** 班段编号，跨午夜的夜班也以归属日期 + 班次唯一标识 */
  id: string
  /** 班段归属日期（原班段日期，YYYY-MM-DD），跨午夜不改变 */
  shiftDate: string
  /** 班次类型：夜班 / 早班 / 中班 */
  type: string
  /** 展示名称，如「12月4日东门夜班」 */
  name: string
  /** 换班（接班）时刻 HH:mm */
  startClock: string
  /** 交班时刻 HH:mm；<= startClock 时视为跨午夜 */
  endClock: string
  crossMidnight: boolean
  /** 该班段班员（含历史班员，用于派工候选与凭据核对） */
  crew: string[]
  note?: string
}

export interface PointRename {
  id: string
  fromName: string
  toName: string
  /** 更名生效时刻 */
  changedAt: string
  /** 更正登记（录入）时刻，可能迟到 */
  registeredAt: string
  operator: string
  status: string
  note?: string
}

export interface PointInfo {
  id: string
  code: string
  /** 现用点名 */
  currentName: string
  /** 历史点名（旧点名），沿用旧名仍可筛中 */
  aliases: string[]
  renames: PointRename[]
  routeName?: string
  area?: string
}

export interface AttributionCorrection {
  id: string
  pointId: string
  /** 更正针对的原班段 */
  segmentId: string
  fromAttribution: string
  toAttribution: string
  submittedAt: string
  operator: string
  status: '待确认' | '已确认' | '已驳回'
  note?: string
}

export interface PatrolRound {
  id: string
  name: string
  segmentId: string
  /** 计划开始 / 结束现场时刻（YYYY-MM-DD HH:mm） */
  plannedStart: string
  plannedEnd: string
  pointIds: string[]
  note?: string
}

export type ItemStatus = '待核查' | '已核销' | '已派补巡'

export interface CredentialCheck {
  key: string
  label: string
  ok: boolean
  detail: string
}

export type VerifyStatus = '已获准' | '已驳回'

export interface VerifyRecord {
  id: string
  sheetId: string
  itemId: string
  checkinId: number
  checkinCode: string
  person: string
  siteSnapshot: string
  onsiteTime: string
  segmentId: string
  roundId: string
  pointId: string
  operator: string
  verifiedAt: string
  status: VerifyStatus
  checks: CredentialCheck[]
  conclusion: string
  /** 获准理由：为什么这一站可以销项 */
  approvalReason: string
}

export interface MissedItem {
  id: string
  sheetId: string
  /** 站次名称，如「东门·第一巡 23:00 站次」 */
  stationLabel: string
  pointId: string
  roundId: string
  /** 计划到场时刻 YYYY-MM-DD HH:mm */
  plannedAt: string
  status: ItemStatus
  /** 回写到漏巡清单的核销结论 */
  conclusion?: string
  verifyRecordId?: string
  taskId?: string
  assignee?: string
  closedAt?: string
  approver?: string
}

export type SheetStatus = '核查中' | '已办结'

export interface MissedSheet {
  id: string
  code: string
  title: string
  segmentId: string
  pointId: string
  /** 领班开具核查单时使用的原点名（旧点名快照） */
  pointNameOnSheet: string
  openedBy: string
  openedAt: string
  reason: string
  status: SheetStatus
  note?: string
}

export type TaskStatus = '已派工' | '已完成' | '已取消'

export interface SupplementTask {
  id: string
  sheetId: string
  sheetCode: string
  itemId: string
  stationLabel: string
  segmentId: string
  pointId: string
  pointName: string
  roundId: string
  assignee: string
  assigner: string
  assignedAt: string
  plannedAt: string
  note?: string
  status: TaskStatus
}

export interface MissedState {
  segments: ShiftSegment[]
  points: PointInfo[]
  corrections: AttributionCorrection[]
  rounds: PatrolRound[]
  sheets: MissedSheet[]
  items: MissedItem[]
  verifyRecords: VerifyRecord[]
  tasks: SupplementTask[]
  /** 新记录编号序号（种子记录使用各自固定编号，新记录从 100 起） */
  seq: { verify: number; task: number }
}

export interface SearchQuery {
  segmentId?: string
  person?: string
  /** 点位输入：可填现用名或历史点名 */
  point?: string
  roundId?: string
  sort?: 'asc' | 'desc'
}

export interface CredentialAssessment {
  usable: boolean
  checks: CredentialCheck[]
  reasons: string[]
}

export interface ScoredCheckin {
  row: EntryRow
  timeMs: number
  timeText: string
  segment?: ShiftSegment
  point?: PointInfo
  /** 签到记录上的点位名是通过历史点名映射命中的 */
  pointMatchedByAlias: boolean
  round?: PatrolRound
  /** 该签到已产生的获准核销记录（一份凭据只计一次到场） */
  verify?: VerifyRecord
  assessment: CredentialAssessment
  /** 按时间 / 巡次自动匹配到的漏巡站次 */
  autoItem?: MissedItem
  autoSheet?: MissedSheet
}

export interface ActionOutcome {
  ok: boolean
  message: string
  duplicated?: boolean
  recordId?: string
  taskId?: string
  checkinId?: number
}

// ───────────────────────── 时间与班段 ─────────────────────────

/** 解析「YYYY-MM-DD HH:mm」「YYYY-MM-DDTHH:mm」「YYYY-MM-DD」等本地时间，返回 epoch ms */
export function parseSiteTime(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null
  const text = String(value).trim().replace('T', ' ')
  // 统一成 Date 可解析的本地形式
  const normalized = /^\d{4}-\d{2}-\d{2}$/.test(text) ? `${text} 00:00` : text
  const ms = new Date(normalized.replace(' ', 'T')).getTime()
  return Number.isNaN(ms) ? null : ms
}

export function formatSiteTime(ms: number): string {
  const d = new Date(ms)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

export function nowText(): string {
  return formatSiteTime(Date.now())
}

/** 班段到场区间：以换班时间为界；结束时刻早于/等于开始时刻则跨午夜顺延一天 */
export function segmentRange(seg: ShiftSegment): { start: number; end: number } {
  const start = parseSiteTime(`${seg.shiftDate} ${seg.startClock}`) ?? Date.parse(seg.shiftDate)
  let end = parseSiteTime(`${seg.shiftDate} ${seg.endClock}`) ?? start + 8 * 3600_000
  if (end <= start) end += 24 * 3600_000
  return { start, end }
}

export function segmentIntervalText(seg: ShiftSegment): string {
  const { start, end } = segmentRange(seg)
  return `${formatSiteTime(start)} – ${formatSiteTime(end)}`
}

export function segmentLabel(seg?: ShiftSegment): string {
  if (!seg) return '未指定班段'
  const cross = seg.crossMidnight ? '（跨午夜）' : ''
  return `${seg.shiftDate} ${seg.type}${cross}`
}

/** 班段归属日期的中文展示，如 2026-12-04（周五） */
export function shiftDateLabel(date: string): string {
  const ms = parseSiteTime(`${date} 12:00`)
  if (ms === null) return date
  const weekdays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']
  const d = new Date(ms)
  return `${date}（${weekdays[d.getDay()]}）`
}

export function inSegmentRange(timeMs: number, seg: ShiftSegment): boolean {
  const { start, end } = segmentRange(seg)
  return timeMs >= start && timeMs < end
}

// ───────────────────────── 点位 / 旧点名映射 ─────────────────────────

function normalizeName(name: string): string {
  return name.trim().replace(/\s+/g, '')
}

/** 按现用名或任意历史点名解析点位；先精确，再做包含匹配（长名优先） */
export function resolvePointByName(name: string | undefined | null, points: PointInfo[]): PointInfo | undefined {
  const q = normalizeName(String(name ?? ''))
  if (!q) return undefined
  const exact = points.find((p) => [p.currentName, ...p.aliases].some((n) => normalizeName(n) === q))
  if (exact) return exact
  const candidates = points
    .map((p) => ({ p, names: [p.currentName, ...p.aliases].map(normalizeName) }))
    .filter(({ names }) => names.some((n) => n && (n.includes(q) || q.includes(n))))
    .sort((a, b) => {
      const lenA = Math.max(...a.names.map((n) => n.length))
      const lenB = Math.max(...b.names.map((n) => n.length))
      return lenB - lenA
    })
  return candidates[0]?.p
}

/** 搜索框点位输入 → 点位目录条目（支持旧点名） */
export function resolvePointQuery(query: string | undefined, points: PointInfo[]): PointInfo | undefined {
  return resolvePointByName(query, points)
}

/** 取签到行对应的点位编号：优先扩展字段，其次用记录里的点位名做更名映射 */
export function checkinPointId(row: EntryRow, points: PointInfo[]): string | undefined {
  const tagged = String(row['点位编号'] ?? '').trim()
  if (tagged && points.some((p) => p.id === tagged)) return tagged
  return resolvePointByName(String(row['签到位点'] ?? ''), points)?.id
}

export function checkinRoundId(row: EntryRow): string {
  return String(row['巡次编号'] ?? '').trim()
}

export function checkinSegmentId(row: EntryRow): string {
  return String(row['班段编号'] ?? '').trim()
}

/** 判断签到记录上的点位名是否借助历史点名映射命中（而非直接等于现用名） */
export function pointMatchedByAlias(row: EntryRow, point: PointInfo | undefined): boolean {
  if (!point) return false
  const recorded = normalizeName(String(row['签到位点'] ?? ''))
  if (!recorded) return false
  if (normalizeName(point.currentName) === recorded) return false
  return point.aliases.some((a) => normalizeName(a) === recorded || normalizeName(a).includes(recorded) || recorded.includes(normalizeName(a)))
}

// ───────────────────────── 凭据判定 ─────────────────────────

export interface EvaluateOptions {
  /** 核查单 / 搜索上下文指定的班段 */
  segment?: ShiftSegment
  /** 期望点位编号（核查单点位） */
  expectedPointId?: string
  /** 期望班员（搜索框班员） */
  person?: string
  /** 期望巡次编号 */
  expectedRoundId?: string
  /** 该签到是否已有获准核销 */
  existingVerify?: VerifyRecord
}

/** 逐项核对一份签到凭据是否可用于核销 / 派工判定 */
export function evaluateCredential(
  row: EntryRow,
  state: MissedState,
  opts: EvaluateOptions = {},
): CredentialAssessment {
  const checks: CredentialCheck[] = []
  const timeMs = parseSiteTime(row['签到时间'])
  const person = String(row['巡检人员'] ?? '').trim()
  const point = resolvePointByName(String(row['签到位点'] ?? ''), state.points)
  const pointId = checkinPointId(row, state.points)
  const roundId = checkinRoundId(row)
  const round = state.rounds.find((r) => r.id === roundId)

  // 1) 班段区间（换班时间，跨午夜）
  if (opts.segment) {
    const ok = timeMs !== null && inSegmentRange(timeMs, opts.segment)
    const range = segmentIntervalText(opts.segment)
    checks.push({
      key: 'segment',
      label: '班段区间（按换班时间，跨午夜归原班段）',
      ok,
      detail: ok
        ? `现场时刻 ${formatSiteTime(timeMs as number)} 落在 ${range} 内`
        : `现场时刻 ${row['签到时间'] ?? '—'} 不在班段区间 ${range} 内`,
    })
  }

  // 2) 点位 / 旧点名映射
  {
    const expected = opts.expectedPointId ? state.points.find((p) => p.id === opts.expectedPointId) : point
    const ok = !!pointId && (!opts.expectedPointId || pointId === opts.expectedPointId)
    const aliasHit = point ? pointMatchedByAlias(row, point) : false
    const nameDesc = point
      ? aliasHit
        ? `记录点名「${row['签到位点']}」为历史点名，映射到现用名「${point.currentName}」（${point.id}）`
        : `记录点位「${row['签到位点']}」对应「${point.currentName}」（${point.id}）`
      : `记录点位「${row['签到位点'] ?? '—'}」未在点位清册中映射`
    checks.push({
      key: 'point',
      label: '点位与历史点名映射',
      ok,
      detail: expected && ok ? nameDesc : ok ? nameDesc : `${nameDesc}${opts.expectedPointId ? `；核查单点位为「${expected?.currentName ?? opts.expectedPointId}」` : ''}`,
    })
  }

  // 3) 班员
  if (opts.segment) {
    const inCrew = opts.segment.crew.some((c) => person.includes(c) || c.includes(person))
    const queryMatch = !opts.person || person.includes(opts.person.trim())
    const ok = inCrew && queryMatch
    checks.push({
      key: 'person',
      label: '班员归属',
      ok,
      detail: ok
        ? `「${person}」属于 ${segmentLabel(opts.segment)} 班员${opts.person ? `，且匹配检索班员「${opts.person}」` : ''}`
        : `「${person}」${inCrew ? '不匹配检索班员条件' : `不在该班段班员名单（${opts.segment.crew.join('、')}）`}`,
    })
  } else if (opts.person) {
    const ok = person.includes(opts.person.trim())
    checks.push({ key: 'person', label: '班员', ok, detail: ok ? `「${person}」匹配「${opts.person}」` : `「${person}」不匹配「${opts.person}」` })
  }

  // 4) 巡次
  if (opts.expectedRoundId || roundId) {
    const targetId = opts.expectedRoundId || roundId
    const targetRound = state.rounds.find((r) => r.id === targetId)
    const ok = roundId === targetId && (!opts.segment || !round || round.segmentId === opts.segment.id)
    checks.push({
      key: 'round',
      label: '巡次一致',
      ok,
      detail: ok
        ? `签到归属巡次「${targetRound?.name ?? targetId}」`
        : `签到巡次「${round?.name ?? (roundId || '未标注')}」与目标巡次「${targetRound?.name ?? targetId}」不一致`,
    })
  }

  // 5) 到场去重
  if (opts.existingVerify) {
    checks.push({
      key: 'dedup',
      label: '到场去重',
      ok: true,
      detail: `该签到已作为凭据 ${opts.existingVerify.id} 获准核销，重复提交不再重复计次`,
    })
  } else {
    checks.push({ key: 'dedup', label: '到场去重', ok: true, detail: '该签到首次作为核销凭据，计 1 次到场' })
  }

  const hardKeys = opts.segment ? ['segment', 'point', 'person'] : ['point']
  const reasons = checks.filter((c) => hardKeys.includes(c.key) && !c.ok).map((c) => c.detail)
  const usable = reasons.length === 0 && checks.filter((c) => c.key === 'round').every((c) => c.ok)
  return { usable, checks, reasons }
}

// ───────────────────────── 检索 ─────────────────────────

function findVerifyForCheckin(state: MissedState, checkinId: number): VerifyRecord | undefined {
  return state.verifyRecords.find((v) => v.checkinId === checkinId && v.status === '已获准')
}

/** 为签到自动匹配最贴近的未销站次（同核查单 / 点位 / 巡次，计划时刻最近） */
export function autoMatchItem(
  state: MissedState,
  row: EntryRow,
  timeMs: number | null,
): { item: MissedItem; sheet: MissedSheet } | undefined {
  const pointId = checkinPointId(row, state.points)
  const roundId = checkinRoundId(row)
  const openItems = state.items.filter((it) => it.status !== '已核销')
  const scored = openItems
    .map((item) => {
      const sheet = state.sheets.find((s) => s.id === item.sheetId)
      let score = 0
      if (pointId && item.pointId === pointId) score += 10
      if (roundId && item.roundId === roundId) score += 20
      const planned = parseSiteTime(item.plannedAt)
      if (timeMs !== null && planned !== null) score -= Math.abs(planned - timeMs) / 3600_000 // 越近越好（小时差作为小权重）
      return { item, sheet, score }
    })
    .filter((x) => x.sheet && (x.item.pointId === pointId || !pointId))
    .sort((a, b) => b.score - a.score)
  const best = scored[0]
  return best && best.sheet ? { item: best.item, sheet: best.sheet } : undefined
}

/**
 * 历史签到回查：班段区间 + 班员 + 旧点名/现用名 + 巡次，按现场时刻排序。
 * 跨午夜班段用区间包含自然把次日凌晨的签到带回，同时排除同一日历日的早班记录。
 */
export function searchCheckins(
  checkins: EntryRow[],
  state: MissedState,
  query: SearchQuery,
): ScoredCheckin[] {
  const seg = state.segments.find((s) => s.id === query.segmentId)
  const pointQuery = resolvePointQuery(query.point ?? '', state.points)
  const personQ = (query.person ?? '').trim()
  const roundId = query.roundId || undefined

  const scored: ScoredCheckin[] = []
  for (const row of checkins) {
    const timeMs = parseSiteTime(row['签到时间'])
    if (seg && timeMs !== null && !inSegmentRange(timeMs, seg)) continue
    if (seg && timeMs === null && checkinSegmentId(row) !== seg.id) continue

    if (personQ && !String(row['巡检人员'] ?? '').includes(personQ)) continue

    if (query.point && query.point.trim()) {
      const rowPointId = checkinPointId(row, state.points)
      if (pointQuery) {
        if (rowPointId !== pointQuery.id) continue
      } else if (!String(row['签到位点'] ?? '').includes(query.point.trim())) {
        continue
      }
    }

    if (roundId && checkinRoundId(row) !== roundId) continue

    const point = resolvePointByName(String(row['签到位点'] ?? ''), state.points)
    const round = state.rounds.find((r) => r.id === checkinRoundId(row))
    const verify = findVerifyForCheckin(state, Number(row.id))
    const assessment = evaluateCredential(row, state, {
      segment: seg,
      expectedPointId: pointQuery?.id,
      person: personQ || undefined,
      expectedRoundId: roundId,
      existingVerify: verify,
    })
    const match = verify ? undefined : autoMatchItem(state, row, timeMs)

    scored.push({
      row,
      timeMs: timeMs ?? 0,
      timeText: row['签到时间'] ? String(row['签到时间']) : '—',
      segment: seg ?? state.segments.find((s) => s.id === checkinSegmentId(row)),
      point,
      pointMatchedByAlias: pointMatchedByAlias(row, point),
      round,
      verify,
      assessment,
      autoItem: match?.item,
      autoSheet: match?.sheet,
    })
  }

  const dir = query.sort === 'desc' ? -1 : 1
  return scored.sort((a, b) => (a.timeMs - b.timeMs) * dir)
}

/** 某核查单下的候选凭据：同班段区间 + 同点位的全部签到 */
export function sheetCredentialCandidates(
  checkins: EntryRow[],
  state: MissedState,
  sheet: MissedSheet,
): ScoredCheckin[] {
  const seg = state.segments.find((s) => s.id === sheet.segmentId)
  const rows = checkins.filter((row) => {
    const timeMs = parseSiteTime(row['签到时间'])
    if (seg && timeMs !== null && !inSegmentRange(timeMs, seg)) return false
    const pointId = checkinPointId(row, state.points)
    if (pointId) return pointId === sheet.pointId
    return String(row['签到位点'] ?? '').includes(sheet.pointNameOnSheet)
  })
  return searchCheckins(rows, state, { segmentId: sheet.segmentId, point: sheet.pointNameOnSheet, sort: 'asc' })
}

// ───────────────────────── 核销到场（纯状态流转） ─────────────────────────

export interface VerifyInput {
  checkinId: number
  /** 不传则按时间/巡次自动匹配未销站次 */
  itemId?: string
  operator: string
  at?: string
}

export interface VerifyResult extends ActionOutcome {
  state: MissedState
  writeback?: { checkinId: number; patch: Record<string, string> }
  record?: VerifyRecord
  item?: MissedItem
}

function cloneState(state: MissedState): MissedState {
  return JSON.parse(JSON.stringify(state)) as MissedState
}

/**
 * 核销到场：把一份签到凭据核准到漏巡清单的某个站次。
 * 幂等：同一签到已有获准记录时直接返回原凭据，不新增记录、不重复计次。
 */
export function verifyAttendance(state: MissedState, checkins: EntryRow[], input: VerifyInput): VerifyResult {
  const next = cloneState(state)
  const checkin = checkins.find((r) => Number(r.id) === Number(input.checkinId))
  if (!checkin) {
    return { ok: false, message: `没有找到编号为 ${input.checkinId} 的签到记录`, state }
  }

  const existing = next.verifyRecords.find((v) => v.checkinId === Number(input.checkinId) && v.status === '已获准')
  if (existing) {
    const item = next.items.find((i) => i.id === existing.itemId)
    return {
      ok: true,
      duplicated: true,
      recordId: existing.id,
      message: `该签到已凭 ${existing.id} 核销「${item?.stationLabel ?? existing.itemId}」，重复提交只计一次到场`,
      state,
      record: existing,
      item,
    }
  }

  const initialItem = input.itemId ? next.items.find((i) => i.id === input.itemId) : undefined
  let item: MissedItem | undefined = initialItem
  let sheet: MissedSheet | undefined = initialItem
    ? next.sheets.find((s) => s.id === initialItem.sheetId)
    : undefined
  if (!item) {
    const match = autoMatchItem(next, checkin, parseSiteTime(checkin['签到时间']))
    item = match?.item
    sheet = match?.sheet
  }
  if (!item || !sheet) {
    return { ok: false, message: '未能把该签到匹配到漏巡清单中的站次，请先在核查单中选择要核销的站次', state }
  }
  if (item.status === '已核销') {
    const linked = next.verifyRecords.find((v) => v.id === item.verifyRecordId)
    return {
      ok: false,
      message: `站次「${item.stationLabel}」已由凭据 ${linked?.id ?? item.verifyRecordId ?? ''} 核销获准，无需重复核销`,
      state,
    }
  }

  const seg = next.segments.find((s) => s.id === sheet.segmentId)
  const assessment = evaluateCredential(checkin, next, {
    segment: seg,
    expectedPointId: sheet.pointId,
    expectedRoundId: item.roundId,
  })
  if (!assessment.usable) {
    return {
      ok: false,
      message: `凭据核对未通过，不能核销：${assessment.reasons.join('；') || '存在不满足的核对项'}`,
      state,
    }
  }

  const seq = next.seq.verify + 1
  next.seq.verify = seq
  const at = input.at ?? nowText()
  const dateCompact = at.slice(0, 10).replace(/-/g, '')
  const recordId = `VR-${dateCompact}-${String(100 + seq).padStart(3, '0')}`
  const person = String(checkin['巡检人员'] ?? '')
  const onsiteTime = String(checkin['签到时间'] ?? '')
  const point = next.points.find((p) => p.id === sheet.pointId)
  const round = next.rounds.find((r) => r.id === item.roundId)
  const conclusion =
    `凭据核销获准：签到 ${String(checkin['登记编号'] ?? checkin.id)}（${person}，现场时刻 ${onsiteTime}）` +
    `落在${segmentLabel(seg)}换班区间内，点位「${sheet.pointNameOnSheet}」${point && point.currentName !== sheet.pointNameOnSheet ? `经历史点名映射为现用名「${point.currentName}」` : '核对一致'}，` +
    `巡次「${round?.name ?? item.roundId}」匹配；${input.operator} 核准。`

  const record: VerifyRecord = {
    id: recordId,
    sheetId: sheet.id,
    itemId: item.id,
    checkinId: Number(checkin.id),
    checkinCode: String(checkin['登记编号'] ?? `CHEC-${checkin.id}`),
    person,
    siteSnapshot: String(checkin['签到位点'] ?? sheet.pointNameOnSheet),
    onsiteTime,
    segmentId: sheet.segmentId,
    roundId: item.roundId,
    pointId: sheet.pointId,
    operator: input.operator || '值班主管',
    verifiedAt: at,
    status: '已获准',
    checks: assessment.checks,
    conclusion,
    approvalReason:
      '该凭据为现场签到记录（含登记编号、现场时刻与点位），不是事后口头补报；班段区间、旧点名映射、班员、巡次四项核对全部通过，且该签到此前未计过到场，故准予核销销项。',
  }
  next.verifyRecords.push(record)

  const updatedItem: MissedItem = {
    ...item,
    status: '已核销',
    conclusion,
    verifyRecordId: recordId,
    closedAt: at,
    approver: record.operator,
  }
  next.items = next.items.map((it) => (it.id === item!.id ? updatedItem : it))

  const sheetItems = next.items.filter((it) => it.sheetId === sheet!.id)
  sheet.status = sheetItems.every((it) => it.status === '已核销') ? '已办结' : '核查中'
  next.sheets = next.sheets.map((s) => (s.id === sheet!.id ? sheet : s))

  return {
    ok: true,
    message: `已核销「${item.stationLabel}」，结论已回写漏巡清单（凭据 ${recordId}）`,
    recordId,
    record,
    item: updatedItem,
    state: next,
    writeback: {
      checkinId: Number(checkin.id),
      patch: {
        凭据状态: '已核销',
        核销记录编号: recordId,
        核销结论: conclusion,
      },
    },
  }
}

// ───────────────────────── 补办签到（幂等） ─────────────────────────

export interface BackfillInput {
  segmentId: string
  pointId: string
  roundId: string
  person: string
  /** YYYY-MM-DD HH:mm（按原班段的现场时刻） */
  onsiteTime: string
  operator: string
  note?: string
}

export function backfillFingerprint(input: Pick<BackfillInput, 'person' | 'pointId' | 'roundId' | 'onsiteTime'>): string {
  const minute = input.onsiteTime.trim().replace('T', ' ')
  return [input.person.trim(), input.pointId, input.roundId, minute].join('|')
}

/** 在既有签到中查找同指纹的补办记录（重复提交只算一次） */
export function findDuplicateBackfill(checkins: EntryRow[], input: BackfillInput, points: PointInfo[]): EntryRow | undefined {
  const fp = backfillFingerprint(input)
  return checkins.find((row) => {
    const rowFp = backfillFingerprint({
      person: String(row['巡检人员'] ?? ''),
      pointId: checkinPointId(row, points) ?? '',
      roundId: checkinRoundId(row),
      onsiteTime: String(row['签到时间'] ?? ''),
    })
    return rowFp === fp
  })
}

/** 构造一条按原班段补办的签到行（不落盘；由 service 写入 checkin 存储） */
export function buildBackfillRow(checkins: EntryRow[], state: MissedState, input: BackfillInput): EntryRow {
  const point = state.points.find((p) => p.id === input.pointId)
  const seg = state.segments.find((s) => s.id === input.segmentId)
  const round = state.rounds.find((r) => r.id === input.roundId)
  const id = Math.max(0, ...checkins.map((r) => Number(r.id) || 0)) + 1
  const timeText = input.onsiteTime.replace('T', ' ')
  return {
    id,
    status: '已确认',
    pending: false,
    abnormal: false,
    签到时间: timeText,
    // 补办时沿用核查单上的历史点名快照，保证旧点名回查一致
    签到位点: state.sheets.find((s) => s.pointId === input.pointId && s.segmentId === input.segmentId)?.pointNameOnSheet
      ?? point?.aliases[0]
      ?? point?.currentName
      ?? '',
    巡检人员: input.person.trim(),
    设备编号: `BF-${String(id).padStart(4, '0')}`,
    登记编号: `CHEC-BF-${timeText.slice(0, 10).replace(/-/g, '')}-${String(id).padStart(3, '0')}`,
    负责人: input.operator || '值班员',
    生效版本: 'v1.0-按原班段补办',
    附注: `按${segmentLabel(seg)}原班段补办${round ? `·${round.name}` : ''}${input.note ? `：${input.note}` : ''}`,
    班段编号: input.segmentId,
    巡次编号: input.roundId,
    点位编号: input.pointId,
    补办标记: '是',
    凭据状态: '待核销',
  }
}

// ───────────────────────── 派补巡（从未销项派人） ─────────────────────────

export interface AssignInput {
  sheetId: string
  itemId: string
  assignee: string
  assigner: string
  plannedAt: string
  note?: string
  at?: string
}

export interface AssignResult extends ActionOutcome {
  state: MissedState
  task?: SupplementTask
  item?: MissedItem
}

export function assignSupplement(state: MissedState, input: AssignInput): AssignResult {
  const next = cloneState(state)
  const item = next.items.find((i) => i.id === input.itemId && i.sheetId === input.sheetId)
  if (!item) return { ok: false, message: '漏巡清单中没有找到该站次', state }
  const sheet = next.sheets.find((s) => s.id === input.sheetId)
  if (!sheet) return { ok: false, message: '核查单不存在', state }
  if (item.status === '已核销') {
    return { ok: false, message: `站次「${item.stationLabel}」已销，不能再派补巡`, state }
  }
  const activeTask = next.tasks.find((t) => t.itemId === item.id && t.status === '已派工')
  if (activeTask) {
    return {
      ok: true,
      duplicated: true,
      taskId: activeTask.id,
      message: `该站次已派给「${activeTask.assignee}」（任务 ${activeTask.id}），无需重复派工`,
      state,
      task: activeTask,
      item,
    }
  }
  const assignee = input.assignee.trim()
  if (!assignee) return { ok: false, message: '请选择或填写补巡班员', state }

  const seq = next.seq.task + 1
  next.seq.task = seq
  const at = input.at ?? nowText()
  const dateCompact = at.slice(0, 10).replace(/-/g, '')
  const taskId = `SP-${dateCompact}-${String(100 + seq).padStart(3, '0')}`
  const point = next.points.find((p) => p.id === item.pointId)
  const round = next.rounds.find((r) => r.id === item.roundId)
  const task: SupplementTask = {
    id: taskId,
    sheetId: sheet.id,
    sheetCode: sheet.code,
    itemId: item.id,
    stationLabel: item.stationLabel,
    segmentId: sheet.segmentId,
    pointId: item.pointId,
    pointName: sheet.pointNameOnSheet || point?.currentName || '',
    roundId: item.roundId,
    assignee,
    assigner: input.assigner || '班长',
    assignedAt: at,
    plannedAt: input.plannedAt.replace('T', ' ') || item.plannedAt,
    note: input.note?.trim() || undefined,
    status: '已派工',
  }
  next.tasks.push(task)
  const updated: MissedItem = {
    ...item,
    status: '已派补巡',
    taskId,
    assignee,
    conclusion: `已派补巡：${assignee}（${taskId}），计划 ${task.plannedAt} 到场；补巡到场后再核销销项。`,
  }
  next.items = next.items.map((it) => (it.id === item.id ? updated : it))
  return {
    ok: true,
    message: `已从仍未核销的「${item.stationLabel}」派出补巡：${assignee}（${taskId}）`,
    taskId,
    task,
    item: updated,
    state: next,
  }
}

// ───────────────────────── 选择器 ─────────────────────────

export function itemsOfSheet(state: MissedState, sheetId: string): MissedItem[] {
  return state.items.filter((i) => i.sheetId === sheetId)
}

export function openItemsOfSheet(state: MissedState, sheetId: string): MissedItem[] {
  return itemsOfSheet(state, sheetId).filter((i) => i.status !== '已核销')
}

export function sheetOpenCount(state: MissedState, sheetId: string): number {
  return openItemsOfSheet(state, sheetId).length
}

export function sheetClosedCount(state: MissedState, sheetId: string): number {
  return itemsOfSheet(state, sheetId).filter((i) => i.status === '已核销').length
}

/** 班段候选班员：班段名单 + 该班段区间内签到出现过的人员 */
export function segmentCrewOptions(checkins: EntryRow[], state: MissedState, segmentId: string): string[] {
  const seg = state.segments.find((s) => s.id === segmentId)
  const names = new Set<string>(seg?.crew ?? [])
  for (const row of checkins) {
    const ms = parseSiteTime(row['签到时间'])
    if (seg && ms !== null && inSegmentRange(ms, seg)) {
      const person = String(row['巡检人员'] ?? '').trim()
      if (person) names.add(person)
    }
  }
  return [...names]
}
