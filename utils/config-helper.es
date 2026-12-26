import { findDuplicateActivePlan, isSafePlanId } from './plan-helpers'

const PLUGIN_KEY = 'plugin.poi-plugin-leveling-plan'
const KEY_PLANS = `${PLUGIN_KEY}.plans`
const KEY_SETTINGS = `${PLUGIN_KEY}.settings`
const KEY_STATS = `${PLUGIN_KEY}.stats`
const KEY_DOCK_REMODEL_PREFS = `${PLUGIN_KEY}.dockRemodelPrefs`

const { config } = window

/**
 * 修改计划数据
 * @param {function} modify - 修改函数，接收旧的 plans 对象，返回新的 plans 对象
 */
export const modifyPlans = (modify) => {
  const oldPlans = config.get(KEY_PLANS, {})
  const nextPlans = modify(oldPlans)
  if (nextPlans !== oldPlans) {
    config.set(KEY_PLANS, nextPlans)
  }
}

export const VALID_PLAN_COLUMNS = ['single', 'double']

export const DEFAULT_SETTINGS = {
  defaultRank: 0,
  defaultIsFlagship: true,
  defaultIsMVP: false,
  showShipAvatar: true,
  planColumns: 'double',
}

export const normalizeSettings = (raw) => {
  const result = { ...DEFAULT_SETTINGS }
  if (raw && typeof raw === 'object') {
    Object.keys(DEFAULT_SETTINGS).forEach(key => {
      if (raw[key] !== undefined && raw[key] !== null) {
        result[key] = raw[key]
      }
    })
  }
  if (!VALID_PLAN_COLUMNS.includes(result.planColumns)) {
    result.planColumns = DEFAULT_SETTINGS.planColumns
  }
  return result
}

/**
 * 修改设置数据
 * @param {function} modify - 修改函数，接收旧的 settings 对象，返回新的 settings 对象
 */
export const modifySettings = (modify) => {
  const oldSettings = normalizeSettings(config.get(KEY_SETTINGS, {}))
  config.set(KEY_SETTINGS, modify(oldSettings))
}

/**
 * 修改统计数据
 * @param {function} modify - 修改函数，接收旧的 stats 对象，返回新的 stats 对象
 */
export const modifyStats = (modify) => {
  const oldStats = config.get(KEY_STATS, {})
  config.set(KEY_STATS, modify(oldStats))
}

/**
 * 添加计划（对进行中的普通计划在写闭包内做原子去重）
 * @param {object} plan - 计划对象
 * @param {object|null} options - 可选查重上下文 { ship, shipUniqueMap, $ships }
 * @returns {object} { ok: boolean, duplicatePlanId: string|null }
 */
export const addPlan = (plan, options = null) => {
  let duplicatePlanId = null
  modifyPlans(plans => {
    if (plan && plan.type !== 'farming' && !plan.completed) {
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
 * @param {string} planId - 计划ID
 * @param {object} updates - 更新的字段
 */
export const updatePlan = (planId, updates) => {
  modifyPlans(plans => {
    const existingPlan = plans[planId]
    if (!existingPlan) return plans
    
    return {
      ...plans,
      [planId]: {
        ...existingPlan,
        ...updates,
        updatedAt: Date.now(),
      },
    }
  })
}

/**
 * 删除计划
 * @param {string} planId - 计划ID
 */
export const deletePlan = (planId) => {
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
 * @param {Array} planIds - 计划ID数组
 * @returns {number} 实际删除的计划数量
 */
export const deletePlans = (planIds) => {
  if (!Array.isArray(planIds) || planIds.length === 0) return 0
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
 * @param {Array} planList - 计划数组
 * @param {string} mode - 'merge' | 'replace'
 * @returns {number} 实际写入的唯一计划数量
 */
export const importPlans = (planList, mode = 'merge') => {
  if (!Array.isArray(planList) || planList.length === 0) return 0
  const uniquePlans = new Map()
  planList.forEach(plan => {
    if (plan && typeof plan === 'object' && !Array.isArray(plan) && isSafePlanId(plan.id)) {
      uniquePlans.set(plan.id.trim(), { ...plan, id: plan.id.trim() })
    }
  })
  if (uniquePlans.size === 0) return 0

  modifyPlans(oldPlans => {
    const nextPlans = mode === 'replace' ? {} : { ...oldPlans }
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
 * @param {string} planId - 计划ID
 */
export const completePlan = (planId) => {
  modifyPlans(plans => {
    const existingPlan = plans[planId]
    if (!existingPlan) return plans
    
    return {
      ...plans,
      [planId]: {
        ...existingPlan,
        completed: true,
        completedAt: Date.now(),
        updatedAt: Date.now(),
      },
    }
  })
}

/**
 * 更新设置
 * @param {object} settings - 设置对象
 */
export const updateSettings = (settings) => {
  modifySettings(oldSettings => normalizeSettings({
    ...oldSettings,
    ...settings,
  }))
}

/**
 * 记录海图经验数据
 * @param {string} mapId - 海图ID
 * @param {number} baseExp - 基础经验值
 */
export const recordMapExp = (mapId, baseExp) => {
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

export const DEFAULT_DOCK_REMODEL_PREFS = {
  showConvertible: false,
  locked: [true, true],
  sortBy: 'status',
  summaryScope: 'next',
}

const VALID_DOCK_SORT_BY = ['status', 'levelGap', 'levelDesc', 'rareFirst']
const VALID_SUMMARY_SCOPES = ['next', 'all', 'selected']

export const normalizeDockRemodelPrefs = (raw) => {
  const result = {
    showConvertible: DEFAULT_DOCK_REMODEL_PREFS.showConvertible,
    locked: [...DEFAULT_DOCK_REMODEL_PREFS.locked],
    sortBy: DEFAULT_DOCK_REMODEL_PREFS.sortBy,
    summaryScope: DEFAULT_DOCK_REMODEL_PREFS.summaryScope,
  }
  if (!raw || typeof raw !== 'object') return result

  if (typeof raw.showConvertible === 'boolean') {
    result.showConvertible = raw.showConvertible
  }
  if (
    Array.isArray(raw.locked)
    && raw.locked.length === 2
    && typeof raw.locked[0] === 'boolean'
    && typeof raw.locked[1] === 'boolean'
  ) {
    result.locked = [raw.locked[0], raw.locked[1]]
  }
  if (VALID_DOCK_SORT_BY.includes(raw.sortBy)) {
    result.sortBy = raw.sortBy
  }
  if (VALID_SUMMARY_SCOPES.includes(raw.summaryScope)) {
    result.summaryScope = raw.summaryScope
  }

  return result
}

export const updateDockRemodelPrefs = (updates) => {
  const oldPrefs = normalizeDockRemodelPrefs(config.get(KEY_DOCK_REMODEL_PREFS, {}))
  const patch = updates && typeof updates === 'object' ? updates : {}
  const nextPrefs = {
    showConvertible: typeof patch.showConvertible === 'boolean'
      ? patch.showConvertible
      : oldPrefs.showConvertible,
    locked: (
      Array.isArray(patch.locked)
      && patch.locked.length === 2
      && typeof patch.locked[0] === 'boolean'
      && typeof patch.locked[1] === 'boolean'
    )
      ? [patch.locked[0], patch.locked[1]]
      : oldPrefs.locked,
    sortBy: VALID_DOCK_SORT_BY.includes(patch.sortBy)
      ? patch.sortBy
      : oldPrefs.sortBy,
    summaryScope: VALID_SUMMARY_SCOPES.includes(patch.summaryScope)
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
