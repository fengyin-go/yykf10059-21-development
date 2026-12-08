/**
 * 漏巡核查本地服务：
 *  - 核查工作流状态（班段 / 点位更名 / 核查单 / 站次 / 核销凭据 / 补巡派工）
 *    持久化在 localStorage `patrol-notes:missed-patrol:v1`
 *  - 签到凭据直接读写共享的 checkin 数据层（src/data/local-store.ts），
 *    核销结论同时回写签到行与漏巡清单站次。
 */
import { listRows, saveRows, resetRows } from '@/data/local-store'
import type { EntryRow } from '@/data/types'
import { MISSED_SEED } from '@/data/missed-seed'
import {
  assignSupplement,
  buildBackfillRow,
  findDuplicateBackfill,
  verifyAttendance,
  type AssignInput,
  type AssignResult,
  type BackfillInput,
  type MissedState,
  type SearchQuery,
  type ScoredCheckin,
  type VerifyResult,
  searchCheckins,
  sheetCredentialCandidates,
  type MissedSheet,
} from '@/domain/missed-patrol'

const STORE_KEY = 'patrol-notes:missed-patrol:v1'

function cloneSeed(): MissedState {
  return JSON.parse(JSON.stringify(MISSED_SEED)) as MissedState
}

let cache: MissedState | null = null

function readPersisted(): MissedState {
  const seed = cloneSeed()
  if (typeof window === 'undefined' || !window.localStorage) return seed
  try {
    const raw = window.localStorage.getItem(STORE_KEY)
    if (!raw) {
      window.localStorage.setItem(STORE_KEY, JSON.stringify(seed))
      return seed
    }
    const parsed = JSON.parse(raw) as Partial<MissedState>
    // 与种子做宽松合并，保证新增集合字段缺失时仍可用
    return {
      ...seed,
      ...parsed,
      segments: parsed.segments?.length ? parsed.segments : seed.segments,
      points: parsed.points?.length ? parsed.points : seed.points,
      corrections: parsed.corrections ?? seed.corrections,
      rounds: parsed.rounds?.length ? parsed.rounds : seed.rounds,
      sheets: parsed.sheets?.length ? parsed.sheets : seed.sheets,
      items: parsed.items?.length ? parsed.items : seed.items,
      verifyRecords: parsed.verifyRecords ?? seed.verifyRecords,
      tasks: parsed.tasks ?? seed.tasks,
      seq: parsed.seq ?? seed.seq,
    }
  } catch {
    window.localStorage.setItem(STORE_KEY, JSON.stringify(seed))
    return seed
  }
}

export async function loadMissedState(): Promise<MissedState> {
  if (!cache) cache = readPersisted()
  return cache
}

function persist(state: MissedState): void {
  cache = state
  if (typeof window !== 'undefined' && window.localStorage) {
    window.localStorage.setItem(STORE_KEY, JSON.stringify(state))
  }
}

export async function resetMissedWorkspace(): Promise<{ state: MissedState; checkins: EntryRow[] }> {
  const fresh = cloneSeed()
  persist(fresh)
  const checkins = await resetRows('checkin')
  return { state: fresh, checkins }
}

export async function loadCheckins(): Promise<EntryRow[]> {
  return listRows('checkin')
}

/** 班段回查 */
export async function runSearch(query: SearchQuery): Promise<{ state: MissedState; results: ScoredCheckin[] }> {
  const [state, checkins] = await Promise.all([loadMissedState(), loadCheckins()])
  return { state, results: searchCheckins(checkins, state, query) }
}

/** 核查单凭据候选 */
export async function loadSheetCandidates(sheet: MissedSheet): Promise<{ state: MissedState; candidates: ScoredCheckin[] }> {
  const [state, checkins] = await Promise.all([loadMissedState(), loadCheckins()])
  return { state, candidates: sheetCredentialCandidates(checkins, state, sheet) }
}

export interface VerifyCommand {
  checkinId: number
  itemId?: string
  operator: string
}

/** 核销到场：领域流转 + 持久化 + 签到行结论回写（幂等） */
export async function verifyCheckin(cmd: VerifyCommand): Promise<VerifyResult> {
  const state = await loadMissedState()
  const checkins = await loadCheckins()
  const result = verifyAttendance(state, checkins, {
    checkinId: cmd.checkinId,
    itemId: cmd.itemId,
    operator: cmd.operator,
  })
  if (!result.ok) return result

  persist(result.state)

  if (result.writeback) {
    const updated = checkins.map((row) =>
      Number(row.id) === result.writeback!.checkinId ? { ...row, ...result.writeback!.patch } : row,
    )
    await saveRows('checkin', updated)
  }
  return result
}

export interface BackfillCommand extends BackfillInput {
  /** 补办成功后是否立即核销到指定站次 */
  verifyAfter?: boolean
  itemId?: string
}

export interface BackfillCommandResult {
  ok: boolean
  message: string
  duplicated?: boolean
  checkinId?: number
  verify?: VerifyResult
}

/** 按原班段补办签到；重复提交同一指纹只保留一条、只算一次到场 */
export async function backfillCheckin(cmd: BackfillCommand): Promise<BackfillCommandResult> {
  const state = await loadMissedState()
  const checkins = await loadCheckins()
  const duplicate = findDuplicateBackfill(checkins, cmd, state.points)

  let checkinId: number
  if (duplicate) {
    checkinId = Number(duplicate.id)
    if (!cmd.verifyAfter) {
      return { ok: true, duplicated: true, checkinId, message: `相同的补办签到已存在（${String(duplicate['登记编号'] ?? duplicate.id)}），只算一次到场` }
    }
  } else {
    const row = buildBackfillRow(checkins, state, cmd)
    const updated = [...checkins, row]
    await saveRows('checkin', updated)
    checkinId = Number(row.id)
  }

  if (cmd.verifyAfter) {
    const verify = await verifyCheckin({ checkinId, itemId: cmd.itemId, operator: cmd.operator })
    if (!verify.ok) {
      return {
        ok: false,
        checkinId,
        verify,
        message: duplicate ? `补办签到已存在，但核销未通过：${verify.message}` : `补办签到已保存，但核销未通过：${verify.message}`,
      }
    }
    return {
      ok: true,
      duplicated: !!duplicate || verify.duplicated,
      checkinId,
      verify,
      message: verify.duplicated
        ? `重复提交已补办的签到，${verify.message}`
        : `已按原班段补办签到并核销：${verify.message}`,
    }
  }

  return {
    ok: true,
    duplicated: !!duplicate,
    checkinId,
    message: duplicate
      ? `相同的补办签到已存在（${String(duplicate['登记编号'] ?? duplicate.id)}），未重复登记`
      : '已按原班段补办签到，可在凭据列表中核销到场',
  }
}

/** 班长从未销项派补巡 */
export async function assignSupplementTask(cmd: AssignInput): Promise<AssignResult> {
  const state = await loadMissedState()
  const result = assignSupplement(state, cmd)
  if (result.ok) persist(result.state)
  return result
}
