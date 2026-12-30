import { findDuplicateActivePlan, isSafePlanId } from './plan-helpers'
import type {
  AddPlanResult,
  DockRemodelPrefs,
  DockSortBy,
  DuplicatePlanContext,
  ImportMode,
  PersonalStatsMap,
  Plan,
  PlanColumns,
  PlanSettings,
  PlansMap,
  PlanUpdatePatch,
  SummaryScope,
} from '../types/domain'

const PLUGIN_KEY = 'plugin.poi-plugin-leveling-plan'
const KEY_PLANS = `${PLUGIN_KEY}.plans`
const KEY_SETTINGS = `${PLUGIN_KEY}.settings`
const KEY_STATS = `${PLUGIN_KEY}.stats`
const KEY_DOCK_REMODEL_PREFS = `${PLUGIN_KEY}.dockRemodelPrefs`

const { config } = window

/**
 * 修改计划数据
 */
export const modifyPlans = (modify: (oldPlans: PlansMap) => PlansMap): void => {
  const oldPlans = config.get<PlansMap>(KEY_PLANS, {})
  const nextPlans = modify(oldPlans)
  if (nextPlans !== oldPlans) {
    config.set(KEY_PLANS, nextPlans)
  }
}

export const VALID_PLAN_COLUMNS: PlanColumns[] = ['single', 'double']

export const DEFAULT_SETTINGS: PlanSettings = {
  defaultRank: 0,
  defaultIsFlagship: true,
  defaultIsMVP: false,
  showShipAvatar: true,
  planColumns: 'double',
}

const isPlanColumns = (val: unknown): val is PlanColumns => (
  typeof val === 'string' && (VALID_PLAN_COLUMNS as readonly string[]).includes(val)
)

export const normalizeSettings = (raw: unknown): PlanSettings => {
  const result: PlanSettings = { ...DEFAULT_SETTINGS }
  if (raw && typeof raw === 'object') {
    const rec = raw as Record<string, unknown>
    if (typeof rec.defaultRank === 'number' && Number.isFinite(rec.defaultRank)) {
      result.defaultRank = rec.defaultRank
    }
    if (typeof rec.defaultIsFlagship === 'boolean') {
      result.defaultIsFlagship = rec.defaultIsFlagship
    }
    if (typeof rec.defaultIsMVP === 'boolean') {
      result.defaultIsMVP = rec.defaultIsMVP
    }
    if (typeof rec.showShipAvatar === 'boolean') {
      result.showShipAvatar = rec.showShipAvatar
    }
    if (isPlanColumns(rec.planColumns)) {
      result.planColumns = rec.planColumns
    }
  }
  return result
}

/**
 * 修改设置数据
 */
export const modifySettings = (modify: (oldSettings: PlanSettings) => PlanSettings): void => {
  const oldSettings = normalizeSettings(config.get<unknown>(KEY_SETTINGS, {}))
  config.set(KEY_SETTINGS, modify(oldSettings))
}

/**
 * 修改统计数据
 */
export const modifyStats = (modify: (oldStats: PersonalStatsMap) => PersonalStatsMap): void => {
  const oldStats = config.get<PersonalStatsMap>(KEY_STATS, {})
  config.set(KEY_STATS, modify(oldStats))
}

/**
 * 添加计划（对进行中的普通计划在写闭包内做原子去重）
 */
export const addPlan = (
  plan: Plan,
  options: DuplicatePlanContext | null = null,
): AddPlanResult => {
  let duplicatePlanId: string | null = null
  modifyPlans(plans => {
    if (plan.type !== 'farming' && !plan.completed) {
      const duplicate = findDuplicateActivePlan(plans, plan.shipId, options || {})
      if (duplicate) {
        duplicatePlanId = duplicate.id
        return plans
      }
    }
    return {
      ...plans,
      [plan.id]: plan,
    }
  })
  return duplicatePlanId !== null
    ? { ok: false, duplicatePlanId }
    : { ok: true, duplicatePlanId: null }
}

/**
 * 更新计划
 */
export const updatePlan = (planId: string, updates: PlanUpdatePatch): void => {
  modifyPlans(plans => {
    const existingPlan = plans[planId]
    if (!existingPlan) return plans

    return {
      ...plans,
      [planId]: {
        ...existingPlan,
        ...updates,
        updatedAt: Date.now(),
      } as Plan,
    }
  })
}

/**
 * 删除计划
 */
export const deletePlan = (planId: string): void => {
  try {
    modifyPlans(plans => {
      if (!plans[planId]) {
        console.warn('[LevelingPlan] Plan not found:', planId)
        return plans
      }

      const newPlans = { ...plans }
      delete newPlans[planId]
      return newPlans
    })
  } catch (error) {
    console.error('[LevelingPlan] Error in deletePlan:', error)
    throw error
  }
}

/**
 * 批量删除计划
 */
export const deletePlans = (planIds: ReadonlyArray<string>): number => {
  if (planIds.length === 0) return 0
  let count = 0
  modifyPlans(plans => {
    const nextPlans = { ...plans }
    planIds.forEach(planId => {
      if (planId && Object.prototype.hasOwnProperty.call(nextPlans, planId)) {
        delete nextPlans[planId]
        count += 1
      }
    })
    return nextPlans
  })
  return count
}

/**
 * 批量导入计划
 */
export const importPlans = (
  planList: ReadonlyArray<Plan>,
  mode: ImportMode = 'merge',
): number => {
  if (!Array.isArray(planList) || planList.length === 0) return 0
  const uniquePlans = new Map<string, Plan>()
  planList.forEach(plan => {
    if (
      plan
      && typeof plan === 'object'
      && !Array.isArray(plan)
      && isSafePlanId(plan.id)
    ) {
      const id = plan.id.trim()
      uniquePlans.set(id, { ...plan, id })
    }
  })
  if (uniquePlans.size === 0) return 0

  modifyPlans(oldPlans => {
    const nextPlans: PlansMap = mode === 'replace' ? {} : { ...oldPlans }
    uniquePlans.forEach((plan, id) => {
      Object.defineProperty(nextPlans, id, {
        value: plan,
        enumerable: true,
        writable: true,
        configurable: true,
      })
    })
    return nextPlans
  })
  return uniquePlans.size
}

/**
 * 完成计划
 */
export const completePlan = (planId: string): void => {
  modifyPlans(plans => {
    const existingPlan = plans[planId]
    if (!existingPlan || existingPlan.type === 'farming') return plans

    const now = Date.now()
    return {
      ...plans,
      [planId]: {
        ...existingPlan,
        completed: true,
        completedAt: now,
        updatedAt: now,
      },
    }
  })
}

/**
 * 更新设置
 */
export const updateSettings = (settings: Partial<PlanSettings>): void => {
  modifySettings(oldSettings => normalizeSettings({
    ...oldSettings,
    ...settings,
  }))
}

/**
 * 记录海图经验数据
 */
export const recordMapExp = (mapId: string, baseExp: number): void => {
  modifyStats(stats => {
    const currentStat = stats[mapId] || { count: 0, average: 0 }
    const newCount = currentStat.count + 1
    const newAverage = (currentStat.average * currentStat.count + baseExp) / newCount

    return {
      ...stats,
      [mapId]: {
        count: newCount,
        average: newAverage,
      },
    }
  })
}

export const DEFAULT_DOCK_REMODEL_PREFS: DockRemodelPrefs = {
  showConvertible: false,
  locked: [true, true],
  sortBy: 'status',
  summaryScope: 'next',
}

const VALID_DOCK_SORT_BY: DockSortBy[] = ['status', 'levelGap', 'levelDesc', 'rareFirst']
const VALID_SUMMARY_SCOPES: SummaryScope[] = ['next', 'all', 'selected']

const isDockSortBy = (val: unknown): val is DockSortBy => (
  typeof val === 'string' && (VALID_DOCK_SORT_BY as readonly string[]).includes(val)
)

const isSummaryScope = (val: unknown): val is SummaryScope => (
  typeof val === 'string' && (VALID_SUMMARY_SCOPES as readonly string[]).includes(val)
)

const isLockedPair = (val: unknown): val is [boolean, boolean] => (
  Array.isArray(val)
  && val.length === 2
  && typeof val[0] === 'boolean'
  && typeof val[1] === 'boolean'
)

export const normalizeDockRemodelPrefs = (raw: unknown): DockRemodelPrefs => {
  const result: DockRemodelPrefs = {
    showConvertible: DEFAULT_DOCK_REMODEL_PREFS.showConvertible,
    locked: [...DEFAULT_DOCK_REMODEL_PREFS.locked],
    sortBy: DEFAULT_DOCK_REMODEL_PREFS.sortBy,
    summaryScope: DEFAULT_DOCK_REMODEL_PREFS.summaryScope,
  }
  if (!raw || typeof raw !== 'object') return result

  const rec = raw as Record<string, unknown>
  if (typeof rec.showConvertible === 'boolean') {
    result.showConvertible = rec.showConvertible
  }
  if (isLockedPair(rec.locked)) {
    result.locked = [rec.locked[0], rec.locked[1]]
  }
  if (isDockSortBy(rec.sortBy)) {
    result.sortBy = rec.sortBy
  }
  if (isSummaryScope(rec.summaryScope)) {
    result.summaryScope = rec.summaryScope
  }

  return result
}

export const updateDockRemodelPrefs = (updates: Partial<DockRemodelPrefs>): DockRemodelPrefs => {
  const oldPrefs = normalizeDockRemodelPrefs(config.get<unknown>(KEY_DOCK_REMODEL_PREFS, {}))
  const patch: Partial<DockRemodelPrefs> = updates && typeof updates === 'object' ? updates : {}
  const nextPrefs: DockRemodelPrefs = {
    showConvertible: typeof patch.showConvertible === 'boolean'
      ? patch.showConvertible
      : oldPrefs.showConvertible,
    locked: isLockedPair(patch.locked)
      ? [patch.locked[0], patch.locked[1]]
      : oldPrefs.locked,
    sortBy: isDockSortBy(patch.sortBy)
      ? patch.sortBy
      : oldPrefs.sortBy,
    summaryScope: isSummaryScope(patch.summaryScope)
      ? patch.summaryScope
      : oldPrefs.summaryScope,
  }
  config.set(KEY_DOCK_REMODEL_PREFS, nextPrefs)
  return nextPrefs
}

export {
  PLUGIN_KEY,
  KEY_PLANS,
  KEY_SETTINGS,
  KEY_STATS,
  KEY_DOCK_REMODEL_PREFS,
}
