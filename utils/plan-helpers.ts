import { exp as expTable, MAX_LEVEL } from './constants'
import { calcExpToLevel, calcBattleExp, calcSortiesNeeded, getMapExp } from './exp-calculator'
import type {
  ActivePlanDetail,
  DuplicatePlanContext,
  FarmingMultiPlan,
  FarmingPlan,
  FarmingSinglePlan,
  FarmingTarget,
  MasterShip,
  MasterShipMap,
  MissingShipPlanDetail,
  NormalPlan,
  OrphanPlanItem,
  OrphanPlansResult,
  PersonalStatsMap,
  Plan,
  PlanDraft,
  PlanMatchResult,
  PlanSettings,
  PlansMap,
  PlanType,
  PlanUpdatePatch,
  PlanValidationResult,
  ShipInstance,
  ShipMap,
  ShipUniqueMap,
} from '../types/domain'

/**
 * 生成唯一的计划ID
 */
export const generatePlanId = (): string => {
  return `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`
}

/**
 * 将值归一化为安全正整数（接受正整数 number 或纯数字字符串），否则返回 null
 * 统一处理 '042' / ' 42 ' -> 42，拦截 '__proto__' / 'constructor' / 0 / 负数 / 小数 / 布尔值
 */
export const toPositiveInt = (val: unknown): number | null => {
  if (typeof val === 'number') {
    return Number.isSafeInteger(val) && val > 0 ? val : null
  }
  if (typeof val === 'string') {
    const trimmed = val.trim()
    if (!/^\d+$/.test(trimmed)) return null
    const num = Number(trimmed)
    return Number.isSafeInteger(num) && num > 0 ? num : null
  }
  return null
}

const FORBIDDEN_PLAN_KEYS = new Set<string>(['__proto__', 'constructor', 'prototype'])

/**
 * 判断计划 ID 是否为安全的非空字符串（排除原型危险键）
 */
export const isSafePlanId = (id: unknown): id is string => (
  typeof id === 'string' && id.trim().length > 0 && !FORBIDDEN_PLAN_KEYS.has(id.trim())
)

/**
 * 判断计划对象是否具备可用于编辑/删除句柄的有效非空安全字符串 ID
 */
export const hasValidPlanId = (plan: unknown): plan is { id: string } => Boolean(
  plan && typeof plan === 'object' && isSafePlanId((plan as { id?: unknown }).id),
)

const parsePositiveTimestamp = (val: unknown): number => {
  if (typeof val === 'number') {
    return Number.isFinite(val) && val > 0 ? val : 0
  }
  if (typeof val === 'string') {
    const trimmed = val.trim()
    if (!trimmed) return 0
    if (/^\d+$/.test(trimmed)) {
      const num = Number(trimmed)
      return Number.isFinite(num) && num > 0 ? num : 0
    }
    const parsed = Date.parse(trimmed)
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0
  }
  return 0
}

/**
 * 比较两条进行中普通计划的展示/去重优先级（目标等级高者优先，同级取时间戳最新者，同分按 id 字典序稳定决胜）
 * 注：编辑已有计划会刷新 updatedAt，因此同目标重复计划在被编辑后会自然成为新代表。
 */
export const isHigherPriorityPlan = (
  candidate: NormalPlan | null | undefined,
  current: NormalPlan | null | undefined,
): boolean => {
  if (!current) return true
  const rawCurr = Number(candidate && candidate.targetLevel)
  const rawBest = Number(current && current.targetLevel)
  const currTarget = Number.isFinite(rawCurr) ? rawCurr : 0
  const bestTarget = Number.isFinite(rawBest) ? rawBest : 0
  if (currTarget !== bestTarget) return currTarget > bestTarget
  const currTs = parsePositiveTimestamp(candidate && candidate.updatedAt)
    || parsePositiveTimestamp(candidate && candidate.createdAt)
  const bestTs = parsePositiveTimestamp(current && current.updatedAt)
    || parsePositiveTimestamp(current && current.createdAt)
  if (currTs !== bestTs) return currTs > bestTs
  return String((candidate && candidate.id) || '').localeCompare(String((current && current.id) || '')) < 0
}

/**
 * 查找指定舰娘实例已存在的进行中普通计划
 * 注：当提供 ship 时会通过 isPlanShipMatching 过滤图鉴链错配的孤儿/跨账号失效计划，此类计划不占用实例名额。
 */
export const findDuplicateActivePlan = (
  plans: PlansMap | null | undefined,
  shipId: number | string | null | undefined,
  options: DuplicatePlanContext = {},
): NormalPlan | null => {
  const targetShipId = toPositiveInt(shipId)
  if (!targetShipId) return null
  if (!plans || typeof plans !== 'object') return null

  const {
    ship = null,
    shipUniqueMap = null,
    $ships = null,
  } = options

  let best: NormalPlan | null = null
  Object.values(plans).forEach(plan => {
    if (!plan || typeof plan !== 'object' || Array.isArray(plan)) return
    if (!hasValidPlanId(plan)) return
    if (plan.type === 'farming' || plan.completed) return
    if (toPositiveInt(plan.shipId) !== targetShipId) return
    if (ship && !isPlanShipMatching(plan, ship, shipUniqueMap || {}, $ships || {}).matched) {
      return
    }

    if (isHigherPriorityPlan(plan, best)) {
      best = plan
    }
  })

  return best
}

/**
 * 验证计划数据
 */
export const validatePlan = (
  plan: Plan | PlanDraft,
  ship: ShipInstance | null = null,
): PlanValidationResult => {
  const errors: string[] = []
  const isFarming = plan.type === 'farming'

  if (isFarming && Array.isArray(plan.targets)) {
    if (!plan.targets.length) {
      errors.push('at least one ship target is required')
    }
    plan.targets.forEach((t, i) => {
      if (!t.shipMasterId) {
        errors.push(`targets[${i}]: shipMasterId is required`)
      }
      if (typeof t.targetLevel !== 'number' || !Number.isFinite(t.targetLevel) || t.targetLevel < 1 || t.targetLevel > MAX_LEVEL) {
        errors.push(`targets[${i}]: targetLevel must be between 1 and ${MAX_LEVEL}`)
      }
    })
  } else {
    const singlePlan = plan as {
      shipId?: number | null
      shipMasterId?: number | null
      startLevel?: number | null
      targetLevel?: number | null
    }
    if (!isFarming && !singlePlan.shipId) {
      errors.push('shipId is required')
    }

    if (!singlePlan.shipMasterId) {
      errors.push('shipMasterId is required')
    }

    const { targetLevel } = singlePlan
    if (typeof targetLevel !== 'number' || !Number.isFinite(targetLevel) || targetLevel < 1 || targetLevel > MAX_LEVEL) {
      errors.push(`targetLevel must be between 1 and ${MAX_LEVEL}`)
    }

    if (!isFarming && singlePlan.startLevel !== undefined && singlePlan.startLevel !== null) {
      const { startLevel } = singlePlan
      if (typeof startLevel !== 'number' || !Number.isInteger(startLevel) || startLevel < 1 || startLevel > MAX_LEVEL) {
        errors.push(`startLevel must be between 1 and ${MAX_LEVEL}`)
      }
    }

    if (!isFarming && ship && typeof targetLevel === 'number' && targetLevel <= ship.api_lv) {
      errors.push('targetLevel must be greater than current level')
    }
  }

  if (!plan.maps || !Array.isArray(plan.maps) || plan.maps.length === 0) {
    errors.push('maps array cannot be empty')
  }

  return {
    valid: errors.length === 0,
    errors,
  }
}

/**
 * 计算计划详情（包括每个海图的出击次数）
 */
export const calcPlanDetail = (
  plan: NormalPlan | null | undefined,
  ship: ShipInstance | null | undefined,
  $ship: MasterShip | null | undefined,
  personalStats: PersonalStatsMap = {},
  settings: Partial<PlanSettings> = {},
): ActivePlanDetail | null => {
  // 严格的空值检查
  if (!plan || !ship || !$ship) {
    console.warn('[LevelingPlan] calcPlanDetail: Missing required data', { plan: !!plan, ship: !!ship, $ship: !!$ship })
    return null
  }

  // 检查必要的数据字段
  if (!ship.api_lv || !ship.api_exp || !Array.isArray(ship.api_exp)) {
    console.warn('[LevelingPlan] calcPlanDetail: Invalid ship data', ship)
    return null
  }

  const {
    defaultRank = 0,
    defaultIsFlagship = true,
    defaultIsMVP = false,
  } = settings

  try {
    // 基础信息
    const currentLv = ship.api_lv
    const rawStart = plan.startLevel
    const parsedStartLv = Number(rawStart)
    const startLv = (
      rawStart !== undefined
      && rawStart !== null
      && String(rawStart) !== ''
      && Number.isFinite(parsedStartLv)
    )
      ? parsedStartLv
      : ship.api_lv
    const currentExp = ship.api_exp[0] ?? 0 // 累计经验
    const targetLv = plan.targetLevel

    // 计算需要的经验
    const requiredExp = calcExpToLevel(currentLv, currentExp, targetLv, expTable)

    // 计算进度百分比
    const targetTotalExp = expTable[targetLv] || 0
    const startExp = expTable[startLv] || 0
    const progress = targetTotalExp > startExp
      ? Math.max(0, Math.min(100.0, 100.0 * ((currentExp - startExp) / (targetTotalExp - startExp))))
      : 100.0

    // 计算每个海图的详情
    const mapDetails = (plan.maps || []).map(mapId => {
      const mapExpData = getMapExp(mapId, personalStats, 30)
      const expPerSortie = calcBattleExp(mapExpData.exp, defaultRank, defaultIsFlagship, defaultIsMVP)
      const sortiesNeeded = calcSortiesNeeded(requiredExp, mapExpData.exp, defaultRank, defaultIsFlagship, defaultIsMVP)

      return {
        mapId,
        mapName: formatMapName(mapId),
        mapExp: mapExpData.exp,
        mapExpSource: mapExpData.source,
        mapExpCount: mapExpData.count,
        expPerSortie,
        sortiesNeeded,
      }
    })

    return {
      id: plan.id,
      shipId: plan.shipId,
      shipMasterId: ship.api_ship_id || plan.shipMasterId,
      shipName: $ship.api_name || '',
      startLv,
      currentLv,
      currentExp,
      targetLv,
      targetTotalExp,
      requiredExp,
      progress,
      mapDetails,
      completed: plan.completed || false,
      completedAt: plan.completedAt || null,
      createdAt: plan.createdAt,
      updatedAt: plan.updatedAt,
      shipNotFound: false,
    }
  } catch (error) {
    console.error('[LevelingPlan] calcPlanDetail: Error calculating plan detail', error, { plan, ship, $ship })
    return null
  }
}

/**
 * 为找不到对应舰船或舰船不匹配的计划构建展示用详情对象
 */
export const createMissingShipPlanDetail = (
  plan: NormalPlan | null | undefined,
  $ship: MasterShip | null = null,
  reasonKey = 'Ship not found in dock',
): MissingShipPlanDetail | null => {
  if (!plan) return null

  const rawStart = plan.startLevel
  const parsedStartLv = Number(rawStart)
  const startLv = (
    rawStart !== undefined
    && rawStart !== null
    && String(rawStart) !== ''
    && Number.isFinite(parsedStartLv)
  )
    ? parsedStartLv
    : null
  const targetLv = plan.targetLevel || 0
  const targetTotalExp = expTable[targetLv] || 0
  const shipName = ($ship && $ship.api_name)
    || (plan.shipMasterId ? `#${plan.shipMasterId}` : `#${plan.shipId || ''}`)

  const mapDetails = (plan.maps || []).map(mapId => ({
    mapId,
    mapName: formatMapName(mapId),
    mapExp: 0,
    mapExpSource: 'poi-db' as const,
    mapExpCount: 0,
    expPerSortie: 0,
    sortiesNeeded: 0,
  }))

  return {
    id: plan.id,
    shipId: plan.shipId,
    shipMasterId: plan.shipMasterId,
    shipName,
    startLv,
    currentLv: null,
    currentExp: 0,
    targetLv,
    targetTotalExp,
    requiredExp: 0,
    progress: 0,
    mapDetails,
    completed: Boolean(plan.completed),
    completedAt: plan.completedAt || null,
    createdAt: plan.createdAt,
    updatedAt: plan.updatedAt,
    shipNotFound: true,
    reasonKey,
  }
}

/**
 * 将舰娘图鉴 ID 规范化为改造链起点数字 ID
 */
export const getCanonicalShipMasterId = (
  masterId: unknown,
  shipUniqueMap: ShipUniqueMap = {},
): number | null => {
  const num = Number(masterId)
  if (!Number.isInteger(num) || num <= 0) return null
  const mapped = shipUniqueMap[num]
  const mappedNum = Number(mapped)
  if (Number.isInteger(mappedNum) && mappedNum > 0) {
    return mappedNum
  }
  return num
}

/**
 * 校验普通计划与船坞舰船实例是否一致（允许同账号正常改造）
 */
export const isPlanShipMatching = (
  plan: { shipMasterId?: unknown },
  ship: ShipInstance | null | undefined,
  shipUniqueMap: ShipUniqueMap = {},
  $ships: MasterShipMap = {},
): PlanMatchResult => {
  if (!ship) {
    return { matched: false, reasonKey: 'Ship not found in dock' }
  }

  const masterLoaded = Object.keys($ships).length > 0
  const hasUniqueMap = Object.keys(shipUniqueMap).length > 0
  const planMasterNum = Number(plan.shipMasterId)
  const shipMasterNum = Number(ship.api_ship_id)

  if (Number.isInteger(planMasterNum) && planMasterNum > 0) {
    const matchesChain = (masterLoaded && hasUniqueMap)
      ? getCanonicalShipMasterId(shipMasterNum, shipUniqueMap) === getCanonicalShipMasterId(planMasterNum, shipUniqueMap)
      : shipMasterNum === planMasterNum
    if (!matchesChain) {
      return { matched: false, reasonKey: 'Ship does not match dock' }
    }
  }

  if (masterLoaded) {
    const currentMasterId = (Number.isInteger(shipMasterNum) && shipMasterNum > 0) ? shipMasterNum : planMasterNum
    if (!$ships[currentMasterId] && !$ships[planMasterNum]) {
      return { matched: false, reasonKey: 'Ship master data not found' }
    }
  }

  return { matched: true, reasonKey: null }
}

/**
 * 检查计划是否应该自动完成
 */
export const shouldAutoComplete = (
  plan: { completed?: boolean; targetLevel?: number } | null | undefined,
  ship: { api_lv?: number } | null | undefined,
): boolean => {
  if (!plan || !ship || plan.completed) return false
  if (typeof ship.api_lv !== 'number' || typeof plan.targetLevel !== 'number') return false
  return ship.api_lv >= plan.targetLevel
}

/**
 * 格式化海图名称
 */
export const formatMapName = (mapId: string): string => {
  if (!mapId) return ''

  if (mapId.length === 2) {
    return `${mapId[0]}-${mapId[1]}`
  }

  return mapId
}

/**
 * 创建新计划对象
 */
export function createPlan(
  shipId: number | null,
  shipMasterId: number | null,
  startLevel: number | null,
  targetLevel: number | null,
  maps: string[],
  type: 'farming',
  targets: FarmingTarget[],
): FarmingMultiPlan
export function createPlan(
  shipId: number | null,
  shipMasterId: number,
  startLevel: number | null,
  targetLevel: number,
  maps: string[],
  type: 'farming',
  targets?: null,
): FarmingSinglePlan
export function createPlan(
  shipId: number,
  shipMasterId: number,
  startLevel: number | null | undefined,
  targetLevel: number,
  maps: string[],
  type?: 'normal',
  targets?: null,
): NormalPlan
export function createPlan(
  shipId: number | null,
  shipMasterId: number | null,
  startLevel: number | null | undefined,
  targetLevel: number | null,
  maps: string[],
  type: PlanType = 'normal',
  targets: FarmingTarget[] | null = null,
): Plan {
  const now = Date.now()

  const base = {
    id: generatePlanId(),
    maps,
    type,
    createdAt: now,
    updatedAt: now,
  }

  if (type === 'farming') {
    if (Array.isArray(targets)) {
      return { ...base, type: 'farming', targets }
    }
    return {
      ...base,
      type: 'farming',
      shipMasterId: shipMasterId as number,
      targetLevel: targetLevel as number,
    }
  }

  return {
    ...base,
    type: 'normal',
    shipId: shipId as number,
    shipMasterId: shipMasterId as number,
    startLevel,
    targetLevel: targetLevel as number,
    completed: false,
    completedAt: null,
  }
}

/**
 * 更新计划对象
 */
export function updatePlan(
  plan: NormalPlan,
  updates: Partial<Omit<NormalPlan, 'id' | 'type' | 'createdAt'>>,
): NormalPlan
export function updatePlan(
  plan: FarmingPlan,
  updates: PlanUpdatePatch,
): FarmingPlan
export function updatePlan(
  plan: Plan,
  updates: PlanUpdatePatch,
): Plan
export function updatePlan(
  plan: Plan,
  updates: PlanUpdatePatch,
): Plan {
  return {
    ...plan,
    ...updates,
    updatedAt: Date.now(),
  } as Plan
}

/**
 * 查找找不到目标舰船的失效计划
 */
export const findOrphanPlans = (
  plans: PlansMap | null | undefined,
  ourShips: ShipMap = {},
  $ships: MasterShipMap = {},
  shipUniqueMap: ShipUniqueMap = {},
): OrphanPlansResult => {
  const dockLoaded = Object.keys(ourShips).length > 0
  const masterLoaded = Object.keys($ships).length > 0

  if (!dockLoaded) {
    return { dockLoaded: false, orphanPlans: [] }
  }

  if (!plans || typeof plans !== 'object') {
    return { dockLoaded: true, orphanPlans: [] }
  }

  const sortedPlans = Object.values(plans)
    .filter((plan): plan is Plan => Boolean(plan && typeof plan === 'object' && !Array.isArray(plan) && plan.id))
    .sort((a, b) => {
      const diff = (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0)
      if (diff !== 0) return diff
      return String(a.id || '').localeCompare(String(b.id || ''))
    })

  const orphanPlans: OrphanPlanItem[] = []

  sortedPlans.forEach(plan => {
    const isFarming = plan.type === 'farming'
    let reasonKey: string | null = null
    let shipName = (plan.shipMasterId && $ships[plan.shipMasterId]?.api_name) || ''

    if (isFarming) {
      if (masterLoaded) {
        const targets: ReadonlyArray<{ shipMasterId?: unknown }> = Array.isArray(plan.targets)
          ? plan.targets
          : [{ shipMasterId: plan.shipMasterId }]
        const hasInvalidTarget = targets.length === 0 || targets.some(t => {
          if (!t || typeof t !== 'object') return true
          const canonicalId = getCanonicalShipMasterId(t.shipMasterId, shipUniqueMap)
          const rawIdKey = t.shipMasterId as number | string
          return !canonicalId || (!$ships[canonicalId] && !$ships[rawIdKey])
        })
        if (hasInvalidTarget) {
          reasonKey = 'Ship master data not found'
          if (Array.isArray(plan.targets) && plan.targets.length > 0) {
            shipName = plan.targets
              .map(t => {
                if (!t || typeof t !== 'object') return '?'
                const cid = getCanonicalShipMasterId(t.shipMasterId, shipUniqueMap) || t.shipMasterId
                return (cid ? $ships[cid]?.api_name : undefined) || (cid ? `#${String(cid)}` : '?')
              })
              .join(' + ')
          }
        }
      }
    } else {
      const match = isPlanShipMatching(plan, ourShips[plan.shipId], shipUniqueMap, $ships)
      if (!match.matched) {
        reasonKey = match.reasonKey
      }
    }

    if (reasonKey) {
      orphanPlans.push({
        id: plan.id,
        type: isFarming ? 'farming' : 'normal',
        shipId: isFarming ? null : plan.shipId,
        shipMasterId: plan.shipMasterId ?? null,
        shipName,
        targetLevel: plan.targetLevel ?? null,
        completed: isFarming ? false : Boolean(plan.completed),
        maps: Array.isArray(plan.maps) ? plan.maps : [],
        reasonKey,
      })
    }
  })

  return { dockLoaded: true, orphanPlans }
}
