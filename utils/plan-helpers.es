import { exp as expTable, MAX_LEVEL } from './constants'
import { calcExpToLevel, calcBattleExp, calcSortiesNeeded, getMapExp } from './exp-calculator'

/**
 * 生成唯一的计划ID
 * @returns {string} 唯一ID
 */
export const generatePlanId = () => {
  return `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`
}

/**
 * 验证计划数据
 * @param {object} plan - 计划对象
 * @param {object} ship - 舰娘数据（可选，用于验证目标等级）
 * @returns {object} { valid: boolean, errors: array }
 */
export const validatePlan = (plan, ship = null) => {
  const errors = []
  const isFarming = plan.type === 'farming'

  if (isFarming && Array.isArray(plan.targets)) {
    if (!plan.targets.length) {
      errors.push('at least one ship target is required')
    }
    plan.targets.forEach((t, i) => {
      if (!t.shipMasterId) {
        errors.push(`targets[${i}]: shipMasterId is required`)
      }
      if (!t.targetLevel || t.targetLevel < 1 || t.targetLevel > MAX_LEVEL) {
        errors.push(`targets[${i}]: targetLevel must be between 1 and ${MAX_LEVEL}`)
      }
    })
  } else {
    if (!isFarming && !plan.shipId) {
      errors.push('shipId is required')
    }

    if (!plan.shipMasterId) {
      errors.push('shipMasterId is required')
    }

    if (!plan.targetLevel || plan.targetLevel < 1 || plan.targetLevel > MAX_LEVEL) {
      errors.push(`targetLevel must be between 1 and ${MAX_LEVEL}`)
    }

    if (!isFarming && plan.startLevel !== undefined && plan.startLevel !== null) {
      if (!Number.isInteger(plan.startLevel) || plan.startLevel < 1 || plan.startLevel > MAX_LEVEL) {
        errors.push(`startLevel must be between 1 and ${MAX_LEVEL}`)
      }
    }

    if (!isFarming && ship && plan.targetLevel <= ship.api_lv) {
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
 * @param {object} plan - 计划对象
 * @param {object} ship - 舰娘数据 (api_id, api_lv, api_exp)
 * @param {object} $ship - 舰娘图鉴数据 (api_name等)
 * @param {object} personalStats - 个人统计数据
 * @param {object} settings - 计算设置 { defaultRank, defaultIsFlagship, defaultIsMVP }
 * @returns {object} 计划详情
 */
export const calcPlanDetail = (plan, ship, $ship, personalStats = {}, settings = {}) => {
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
    const parsedStartLv = Number(plan.startLevel)
    const startLv = (plan.startLevel !== undefined && plan.startLevel !== null && plan.startLevel !== '' && Number.isFinite(parsedStartLv))
      ? parsedStartLv
      : ship.api_lv
    const currentExp = ship.api_exp[0] // 累计经验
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
 * @param {object} plan - 计划对象
 * @param {object|null} $ship - 舰娘图鉴数据（可选）
 * @param {string} reasonKey - 原因 i18n key
 * @returns {object|null} 缺失舰船的计划详情
 */
export const createMissingShipPlanDetail = (plan, $ship = null, reasonKey = 'Ship not found in dock') => {
  if (!plan) return null

  const parsedStartLv = Number(plan.startLevel)
  const startLv = (plan.startLevel !== undefined && plan.startLevel !== null && plan.startLevel !== '' && Number.isFinite(parsedStartLv))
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
    mapExpSource: 'poi-db',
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
 * @param {number|string} masterId - 舰娘图鉴 ID
 * @param {object} shipUniqueMap - 舰娘 ID → 改造链起点映射（值可能为字符串）
 * @returns {number|null} 规范化后的正整数 ID
 */
export const getCanonicalShipMasterId = (masterId, shipUniqueMap = {}) => {
  const num = Number(masterId)
  if (!Number.isInteger(num) || num <= 0) return null
  if (shipUniqueMap && typeof shipUniqueMap === 'object') {
    const mapped = shipUniqueMap[num] !== undefined ? shipUniqueMap[num] : shipUniqueMap[String(num)]
    const mappedNum = Number(mapped)
    if (Number.isInteger(mappedNum) && mappedNum > 0) {
      return mappedNum
    }
  }
  return num
}

/**
 * 校验普通计划与船坞舰船实例是否一致（允许同账号正常改造）
 * @param {object} plan - 普通计划对象
 * @param {object|null} ship - 船坞舰船实例
 * @param {object} shipUniqueMap - 改造链映射
 * @param {object} $ships - 舰娘图鉴字典
 * @returns {object} { matched: boolean, reasonKey: string|null }
 */
export const isPlanShipMatching = (plan, ship, shipUniqueMap = {}, $ships = {}) => {
  if (!ship) {
    return { matched: false, reasonKey: 'Ship not found in dock' }
  }

  const masterLoaded = Boolean($ships && typeof $ships === 'object' && Object.keys($ships).length > 0)
  const hasUniqueMap = Boolean(shipUniqueMap && typeof shipUniqueMap === 'object' && Object.keys(shipUniqueMap).length > 0)
  const planMasterNum = Number(plan && plan.shipMasterId)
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
 * @param {object} plan - 计划对象
 * @param {object} ship - 舰娘数据
 * @returns {boolean} 是否应该完成
 */
export const shouldAutoComplete = (plan, ship) => {
  if (!plan || !ship) return false
  if (plan.completed) return false
  return ship.api_lv >= plan.targetLevel
}

/**
 * 格式化海图名称
 * @param {string} mapId - 海图ID (如 '53')
 * @returns {string} 格式化后的名称 (如 '5-3')
 */
export const formatMapName = (mapId) => {
  if (!mapId || typeof mapId !== 'string') return ''

  if (mapId.length === 2) {
    return `${mapId[0]}-${mapId[1]}`
  }

  return mapId
}

/**
 * 创建新计划对象
 * @param {number} shipId - 舰娘实例ID
 * @param {number} shipMasterId - 舰娘图鉴ID
 * @param {number} startLevel - 起始等级
 * @param {number} targetLevel - 目标等级
 * @param {array} maps - 海图ID数组
 * @param {string} type - 计划类型 ('normal' | 'farming')
 * @param {array|null} targets - 多目标养殖列表
 * @returns {object} 新计划对象
 */
export const createPlan = (shipId, shipMasterId, startLevel, targetLevel, maps, type = 'normal', targets = null) => {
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
      return { ...base, targets }
    }
    return { ...base, shipMasterId, targetLevel }
  }

  return {
    ...base,
    shipId,
    shipMasterId,
    startLevel,
    targetLevel,
    completed: false,
    completedAt: null,
  }
}

/**
 * 更新计划对象
 * @param {object} plan - 原计划对象
 * @param {object} updates - 更新的字段
 * @returns {object} 更新后的计划对象
 */
export const updatePlan = (plan, updates) => {
  return {
    ...plan,
    ...updates,
    updatedAt: Date.now(),
  }
}

/**
 * 查找找不到目标舰船的失效计划
 * @param {object} plans - 计划字典
 * @param {object} ourShips - 船坞舰娘字典
 * @param {object} $ships - 舰娘图鉴字典
 * @returns {object} { dockLoaded: boolean, orphanPlans: Array }
 */
export const findOrphanPlans = (plans, ourShips = {}, $ships = {}, shipUniqueMap = {}) => {
  const dockLoaded = Boolean(ourShips && typeof ourShips === 'object' && Object.keys(ourShips).length > 0)
  const masterLoaded = Boolean($ships && typeof $ships === 'object' && Object.keys($ships).length > 0)

  if (!dockLoaded) {
    return { dockLoaded: false, orphanPlans: [] }
  }

  if (!plans || typeof plans !== 'object') {
    return { dockLoaded: true, orphanPlans: [] }
  }

  const sortedPlans = Object.values(plans)
    .filter(plan => plan && typeof plan === 'object' && !Array.isArray(plan) && plan.id)
    .sort((a, b) => {
      const diff = (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0)
      if (diff !== 0) return diff
      return String(a.id || '').localeCompare(String(b.id || ''))
    })

  const orphanPlans = []

  sortedPlans.forEach(plan => {
    const isFarming = plan.type === 'farming'
    let reasonKey = null
    let shipName = ($ships && plan.shipMasterId && $ships[plan.shipMasterId] && $ships[plan.shipMasterId].api_name) || ''

    if (isFarming) {
      if (masterLoaded) {
        const targets = Array.isArray(plan.targets)
          ? plan.targets
          : [{ shipMasterId: plan.shipMasterId, targetLevel: plan.targetLevel }]
        const hasInvalidTarget = targets.length === 0 || targets.some(t => {
          if (!t || typeof t !== 'object') return true
          const canonicalId = getCanonicalShipMasterId(t.shipMasterId, shipUniqueMap)
          return !canonicalId || (!$ships[canonicalId] && !$ships[t.shipMasterId])
        })
        if (hasInvalidTarget) {
          reasonKey = 'Ship master data not found'
          if (Array.isArray(plan.targets) && plan.targets.length > 0) {
            shipName = plan.targets
              .map(t => {
                if (!t || typeof t !== 'object') return '?'
                const cid = getCanonicalShipMasterId(t.shipMasterId, shipUniqueMap) || t.shipMasterId
                return ($ships[cid] && $ships[cid].api_name) || (cid ? `#${cid}` : '?')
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
        shipId: plan.shipId !== undefined && plan.shipId !== null ? plan.shipId : null,
        shipMasterId: plan.shipMasterId !== undefined && plan.shipMasterId !== null ? plan.shipMasterId : null,
        shipName,
        targetLevel: plan.targetLevel !== undefined && plan.targetLevel !== null ? plan.targetLevel : null,
        completed: Boolean(plan.completed),
        maps: Array.isArray(plan.maps) ? plan.maps : [],
        reasonKey,
      })
    }
  })

  return { dockLoaded: true, orphanPlans }
}
