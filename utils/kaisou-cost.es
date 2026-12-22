import _ from 'lodash'
import { MAX_LEVEL } from './constants'
import kaisouMaterials from '../assets/kaisou_materials.json'

const KAISOU_ITEM_ID = {
  devkit: 3,
  buildkit: 2,
}

export const BLUEPRINT_ITEM_ID = 58
export const RARE_CONSUMABLE_IDS = [58, 65, 75, 77, 78, 94, 100, 104]
export const LEGACY_CONSUMABLE_ALIASES = { 899: 87 }
export const MAX_EQUIP_STARS = 10
export const KAISOU_SCHEMA_VERSION = 2
const RARE_CONSUMABLE_ID_SET = new Set(RARE_CONSUMABLE_IDS)

export const isKaisouSchemaSupported = (meta) => {
  const schema = Number(meta && meta.kaisou_schema)
  return Number.isFinite(schema) && schema >= KAISOU_SCHEMA_VERSION
}

const parseStrictInt = (val) => {
  if (typeof val === 'number') {
    return Number.isInteger(val) ? val : null
  }
  if (typeof val === 'string' && /^-?\d+$/.test(val.trim())) {
    const n = Number(val.trim())
    return Number.isInteger(n) ? n : null
  }
  return null
}

export const normalizeEquipLevel = (val) => {
  const n = parseStrictInt(val)
  return n !== null && n >= 0 && n <= MAX_EQUIP_STARS ? n : 0
}

export const normalizeEquipEntry = (row) => {
  if (!row || typeof row !== 'object') return null
  const src = Array.isArray(row)
    ? { id: row[0], count: row[1], stars: row.length >= 3 ? row[2] : undefined }
    : row
  const id = parseStrictInt(src.id)
  const count = parseStrictInt(src.count)
  if (id === null || id <= 0 || count === null || count <= 0) return null
  let stars = 0
  if (src.stars !== undefined && src.stars !== null) {
    const parsedStars = parseStrictInt(src.stars)
    if (parsedStars === null || parsedStars < 0 || parsedStars > MAX_EQUIP_STARS) return null
    stars = parsedStars
  }
  return { id, count, stars }
}

export const groupEquipmentById = (equipment) => {
  if (!Array.isArray(equipment) || equipment.length === 0) return []
  const grouped = new Map()
  equipment.forEach(raw => {
    const entry = normalizeEquipEntry(raw)
    if (!entry) return
    if (!grouped.has(entry.id)) grouped.set(entry.id, new Map())
    const byStars = grouped.get(entry.id)
    byStars.set(entry.stars, (byStars.get(entry.stars) || 0) + entry.count)
  })
  return Array.from(grouped.keys())
    .sort((a, b) => a - b)
    .map(id => ({
      id,
      rows: Array.from(grouped.get(id).entries())
        .map(([stars, count]) => ({ stars, count }))
        .sort((a, b) => b.stars - a.stars),
    }))
}

export const hasEquipmentInCost = (cost) => {
  if (!cost || !Array.isArray(cost.equipment)) return false
  return cost.equipment.some(e => normalizeEquipEntry(e) !== null)
}

export const hasAnyCost = (cost) => Boolean(
  cost && (
    cost.ammo > 0
    || cost.steel > 0
    || Object.keys(cost.consumable || {}).length > 0
    || hasEquipmentInCost(cost)
  )
)

export const hasRareMaterialInCost = (cost) => {
  if (!cost) return false
  if (hasEquipmentInCost(cost)) return true
  if (!cost.consumable) return false
  return Object.keys(cost.consumable).some(
    id => RARE_CONSUMABLE_ID_SET.has(Number(id)) && Number(cost.consumable[id]) > 0
  )
}

export const hasBlueprintInCost = (cost) => {
  if (!cost || !cost.consumable) return false
  return Number(cost.consumable[String(BLUEPRINT_ITEM_ID)] || 0) > 0
}

export const RESOURCE_INDEX = {
  fuel: 0,
  ammo: 1,
  steel: 2,
  bauxite: 3,
  buildkit: 4,
  bucket: 5,
  devmat: 6,
  screw: 7,
}

export const emptyCost = () => ({
  ammo: 0,
  steel: 0,
  consumable: {},
  equipment: [],
})

const mergeEquipmentEntries = (listA, listB) => {
  const merged = new Map()
  const append = (list) => {
    if (!Array.isArray(list)) return
    list.forEach(raw => {
      const entry = normalizeEquipEntry(raw)
      if (!entry) return
      const key = `${entry.id}:${entry.stars}`
      const prev = merged.get(key)
      if (prev) {
        prev.count += entry.count
      } else {
        merged.set(key, { ...entry })
      }
    })
  }
  append(listA)
  append(listB)
  return Array.from(merged.values()).sort((x, y) => x.id - y.id || y.stars - x.stars)
}

export const addCost = (a, b) => {
  const costA = a || {}
  const costB = b || {}
  const addMap = (mapA, mapB) => {
    const result = { ...mapA }
    Object.keys(mapB).forEach(key => {
      result[key] = (result[key] || 0) + mapB[key]
    })
    return result
  }

  return {
    ammo: (costA.ammo || 0) + (costB.ammo || 0),
    steel: (costA.steel || 0) + (costB.steel || 0),
    consumable: addMap(costA.consumable || {}, costB.consumable || {}),
    equipment: mergeEquipmentEntries(costA.equipment, costB.equipment),
  }
}

export const getShipMaterials = (shipMasterId, remoteMaterials = null) => {
  if (remoteMaterials && remoteMaterials[String(shipMasterId)]) {
    return remoteMaterials[String(shipMasterId)]
  }
  return kaisouMaterials[String(shipMasterId)] || null
}

export const parseShipMaterials = materialsData => {
  if (!materialsData) return emptyCost()

  const result = emptyCost()
  result.ammo = Number(materialsData.ammo || 0)
  result.steel = Number(materialsData.steel || 0)

  const equipEntries = []
  const realEquipIds = new Set()

  if (Array.isArray(materialsData.equipment)) {
    materialsData.equipment.forEach(row => {
      const normalized = normalizeEquipEntry(row)
      if (!normalized) return
      equipEntries.push(normalized)
      realEquipIds.add(normalized.id)
    })
  }

  if (Array.isArray(materialsData.consumable)) {
    materialsData.consumable.forEach(entry => {
      if (!Array.isArray(entry)) return
      const [itemId, count] = entry
      const numId = parseStrictInt(itemId)
      if (numId !== null && LEGACY_CONSUMABLE_ALIASES[numId] !== undefined) {
        const targetEquipId = LEGACY_CONSUMABLE_ALIASES[numId]
        const parsedCount = parseStrictInt(count)
        if (!realEquipIds.has(targetEquipId) && parsedCount !== null && parsedCount > 0) {
          equipEntries.push({ id: targetEquipId, count: parsedCount, stars: 0 })
        }
        return
      }
      result.consumable[String(itemId)] = (result.consumable[String(itemId)] || 0) + count
    })
  }

  result.equipment = mergeEquipmentEntries(equipEntries, [])
  return result
}

// 直接从当前舰船往后遍历，不需要往前找起点
export const getRemodelChainForShip = (shipMasterId, $ships) => {
  const startId = +shipMasterId
  if (!$ships || !$ships[startId]) return [startId]

  const chain = [startId]
  const visited = new Set([startId])
  let current = startId
  let iterations = 0
  const MAX_ITERATIONS = 20 // 防止无限循环

  while (iterations < MAX_ITERATIONS) {
    iterations++

    const next = +($ships[current]?.api_aftershipid || 0)
    if (next <= 0 || visited.has(next)) break
    visited.add(next)
    chain.push(next)
    current = next
  }

  return chain
}

// 直接往后遍历获取改造等级
export const getRemodelLevelsForShip = (shipMasterId, $ships) => {
  const startId = +shipMasterId
  if (!$ships || !$ships[startId]) return []

  const levelSet = new Set()
  const visited = new Set([startId])
  let current = startId
  let iterations = 0
  const MAX_ITERATIONS = 20 // 防止无限循环

  while (iterations < MAX_ITERATIONS) {
    iterations++

    const nextId = +($ships[current]?.api_aftershipid || 0)
    const nextLv = +($ships[current]?.api_afterlv || 0)
    if (nextId <= 0 || visited.has(nextId)) {
      if (nextId <= 0 && nextLv > 0 && nextLv < 200) {
        levelSet.add(nextLv)
      }
      break
    }

    if (nextLv > 0 && nextLv < 200) {
      levelSet.add(nextLv)
    }

    visited.add(nextId)
    current = nextId
  }

  if (levelSet.size === 0) return []

  const levels = Array.from(levelSet).sort((a, b) => a - b)
  const lastLv = levels[levels.length - 1]

  // 确保 MAX_LEVEL 是有效值
  const maxLvl = typeof MAX_LEVEL === 'number' && MAX_LEVEL > 0 ? MAX_LEVEL : 100

  if (lastLv < 100 && !levelSet.has(99)) {
    levels.push(99)
  }
  if (!levelSet.has(maxLvl)) {
    levels.push(maxLvl)
  }
  return levels
}

/**
 * 一次性构建全量改造链索引,供 selectors 与各消费方共享
 * @param {object} $ships - 舰船图鉴数据 { api_id: ship }
 * @returns {object} { parentMap, chains, uniqueIds }
 *  - parentMap: 改造后舰ID → 改造前舰ID(前驱映射)
 *  - chains:    舰ID → 从该舰向后的完整改造链
 *  - uniqueIds: 链头(基础形态)ID 列表,即没有其他舰船改造成它的舰船
 */
export const buildRemodelIndex = ($ships) => {
  const parentMap = {}
  const chains = {}
  const uniqueIds = []

  if (!$ships || typeof $ships !== 'object') {
    return { parentMap, chains, uniqueIds }
  }

  Object.values($ships).forEach(ship => {
    const afterId = +(ship?.api_aftershipid || 0)
    if (afterId > 0 && parentMap[afterId] === undefined) {
      parentMap[afterId] = ship.api_id
    }
  })

  Object.keys($ships).forEach(id => {
    chains[id] = getRemodelChainForShip(id, $ships)
  })

  const covered = new Set()

  Object.keys($ships).forEach(id => {
    if (parentMap[id] === undefined) {
      uniqueIds.push(id)
      chains[id].forEach(memberId => covered.add(String(memberId)))
    }
  })

  // 处理无入口的纯循环改造链（如宗谷：699 → 645 → 650 → 699）
  Object.keys($ships).forEach(id => {
    if (covered.has(String(id))) return
    const chain = chains[id] || [Number(id)]
    const canonicalId = String(Math.min(...chain))
    uniqueIds.push(canonicalId)
    chain.forEach(memberId => covered.add(String(memberId)))
  })

  return { parentMap, chains, uniqueIds }
}

const getCycleStartIdx = (chain, $ships) => {
  if (!Array.isArray(chain) || chain.length < 2) return -1
  const lastNext = +($ships[chain[chain.length - 1]]?.api_aftershipid || 0)
  return lastNext > 0 ? chain.indexOf(lastNext) : -1
}

export const getShipRemodelDetail = (shipMasterId, currentLv, targetLv, $ships, remoteMaterials = undefined) => {
  if (!shipMasterId || currentLv >= targetLv) {
    return { steps: [], totalCost: emptyCost() }
  }

  const chain = getRemodelChainForShip(shipMasterId, $ships)
  if (chain.length < 2) {
    return { steps: [], totalCost: emptyCost() }
  }

  // 检测链尾是否存在可逆/循环改造（如甲↔乙或三形态循环切换）
  const cycleStartIdx = getCycleStartIdx(chain, $ships)

  const steps = []
  let totalCost = emptyCost()

  // 沿当前形态向后遍历改造链 [chain[i] → chain[i+1]]
  // 改造等级取改造前形态的 api_afterlv,消耗材料也按改造前形态计
  for (let i = 0; i < chain.length - 1; i++) {
    const fromId = chain[i]
    const toId = chain[i + 1]
    const level = +($ships[fromId]?.api_afterlv || 0)
    if (level <= 0 || level >= 200 || level > targetLv) continue

    const isPassedLevel = level <= currentLv
    const isReversibleStep = cycleStartIdx !== -1 && i >= cycleStartIdx
    if (isPassedLevel && isReversibleStep) continue

    steps.push({
      level,
      fromId,
      toId,
      toName: $ships[toId]?.api_name || `Ship#${toId}`,
      isDelayed: isPassedLevel,
    })

    const materials = getShipMaterials(fromId, remoteMaterials)
    if (materials) {
      totalCost = addCost(totalCost, parseShipMaterials(materials))
    }
  }

  return { steps, totalCost }
}

export const getShipRemodelCost = (shipMasterId, fromLevel, toLevel, $ships, remoteMaterials = undefined) => {
  return getShipRemodelDetail(shipMasterId, fromLevel, toLevel, $ships, remoteMaterials).totalCost
}

export const getShipFullRemodelTree = (
  shipMasterId,
  currentLv,
  $ships,
  remodelContext = null,
  remoteMaterials = undefined
) => {
  const startId = +shipMasterId
  const lv = Number(currentLv || 0)

  if (!startId || !$ships || !$ships[startId]) {
    return {
      status: 'maxed',
      rootId: startId || 0,
      currentIdx: -1,
      cycleStartIdx: -1,
      isInCycle: false,
      nodes: [],
      nextStep: null,
      remainingSteps: [],
      cycleSteps: [],
      remainingTotalCost: emptyCost(),
      readyStepsCount: 0,
      hasAnyRareMaterial: false,
      hasAnyBlueprint: false,
    }
  }

  let chains = remodelContext && remodelContext.chains
  let uniqueMap = remodelContext && remodelContext.uniqueMap

  if (!chains || !uniqueMap) {
    const index = buildRemodelIndex($ships)
    chains = index.chains
    uniqueMap = {}
    index.uniqueIds.forEach(uid => {
      const ch = chains[uid] || []
      ch.forEach(memberId => {
        uniqueMap[memberId] = uid
      })
    })
  }

  const rootId = uniqueMap[startId] !== undefined ? +uniqueMap[startId] : startId
  const rawFullChain = chains[rootId] || chains[String(rootId)] || getRemodelChainForShip(startId, $ships)
  const fullChain = rawFullChain.includes(startId)
    ? rawFullChain
    : getRemodelChainForShip(startId, $ships)
  const currentIdx = fullChain.indexOf(startId)

  const cycleStartIdx = getCycleStartIdx(fullChain, $ships)
  const isInCycle = cycleStartIdx !== -1 && currentIdx >= cycleStartIdx

  const immediateNextId = +($ships[startId]?.api_aftershipid || 0)

  const parsedCostCache = {}
  const getParsedCost = (shipId) => {
    if (parsedCostCache[shipId] === undefined) {
      const materials = getShipMaterials(shipId, remoteMaterials)
      parsedCostCache[shipId] = materials ? parseShipMaterials(materials) : emptyCost()
    }
    return parsedCostCache[shipId]
  }

  const makeStep = (fromId, toId, level, isReversible) => {
    const stepCost = getParsedCost(fromId)
    const safeLevel = level > 0 && level < 200 ? level : 0
    return {
      fromId,
      fromName: $ships[fromId]?.api_name || `Ship#${fromId}`,
      toId,
      toName: $ships[toId]?.api_name || `Ship#${toId}`,
      level: safeLevel,
      levelGap: Math.max(0, safeLevel - lv),
      isReady: safeLevel > 0 ? lv >= safeLevel : true,
      isReversible,
      stepCost,
      hasRareMaterial: hasRareMaterialInCost(stepCost),
      hasBlueprint: hasBlueprintInCost(stepCost),
    }
  }

  // Forward remaining steps from current ship
  const forwardChain = chains[startId] || chains[String(startId)] || getRemodelChainForShip(startId, $ships)
  const fwdCycleStart = getCycleStartIdx(forwardChain, $ships)

  const remainingSteps = []
  for (let k = 0; k < forwardChain.length - 1; k++) {
    const fromId = forwardChain[k]
    const toId = forwardChain[k + 1]
    const level = +($ships[fromId]?.api_afterlv || 0)
    if (level <= 0 || level >= 200) continue

    const isPassedLevel = level <= lv
    const isReversible = fwdCycleStart !== -1 && k >= fwdCycleStart
    if (isPassedLevel && isReversible) continue

    remainingSteps.push(makeStep(fromId, toId, level, isReversible))
  }

  // Cycle edges when chain ends in (or is entirely) a reversible cycle
  const cycleSteps = []
  if (cycleStartIdx !== -1) {
    const cycleIds = fullChain.slice(cycleStartIdx)
    for (let m = 0; m < cycleIds.length; m++) {
      const fromId = cycleIds[m]
      const toId = cycleIds[(m + 1) % cycleIds.length]
      const level = +($ships[fromId]?.api_afterlv || 0)
      if (level <= 0 || level >= 200) continue
      cycleSteps.push(makeStep(fromId, toId, level, true))
    }
  }

  const readyStepsCount = remainingSteps.filter(s => s.isReady).length

  let status = 'maxed'
  if (immediateNextId > 0) {
    if (readyStepsCount > 0) {
      status = 'ready'
    } else if (remainingSteps.length > 0) {
      status = 'upcoming'
    } else if (isInCycle && cycleSteps.length > 0) {
      status = 'convertible'
    }
  }

  const nodes = fullChain.map((id, i) => {
    const prevId = i > 0 ? fullChain[i - 1] : null
    const remodelLvFromPrev = prevId !== null ? +($ships[prevId]?.api_afterlv || 0) : null
    const stepCostFromPrev = prevId !== null ? getParsedCost(prevId) : null

    let role = 'past'
    if (i === currentIdx) {
      role = 'current'
    } else if (cycleStartIdx !== -1 && i >= cycleStartIdx) {
      if (isInCycle && status === 'convertible') {
        role = 'cycle'
      } else if (remodelLvFromPrev > 0 && remodelLvFromPrev <= lv && !isInCycle) {
        role = 'ready'
      } else {
        role = 'upcoming'
      }
    } else if (i < currentIdx) {
      role = 'past'
    } else if (remodelLvFromPrev > 0 && remodelLvFromPrev <= lv) {
      role = 'ready'
    } else {
      role = 'upcoming'
    }

    return {
      masterId: id,
      name: $ships[id]?.api_name || `Ship#${id}`,
      role,
      remodelLvFromPrev: remodelLvFromPrev && remodelLvFromPrev > 0 && remodelLvFromPrev < 200
        ? remodelLvFromPrev
        : null,
      stepCostFromPrev,
      hasRareMaterial: stepCostFromPrev ? hasRareMaterialInCost(stepCostFromPrev) : false,
      hasBlueprint: stepCostFromPrev ? hasBlueprintInCost(stepCostFromPrev) : false,
    }
  })

  const nextStep = remainingSteps.find(s => s.fromId === startId)
    || (isInCycle ? (cycleSteps.find(s => s.fromId === startId) || null) : null)
    || remainingSteps[0]
    || (status === 'convertible' ? (cycleSteps[0] || null) : null)

  const remainingTotalCost = remainingSteps.reduce(
    (acc, step) => addCost(acc, step.stepCost),
    emptyCost()
  )

  const materialCheckSteps = remainingSteps.length > 0 ? remainingSteps : cycleSteps
  const hasAnyRareMaterial = materialCheckSteps.some(s => s.hasRareMaterial)
  const hasAnyBlueprint = materialCheckSteps.some(s => s.hasBlueprint)

  return {
    status,
    rootId,
    currentIdx,
    cycleStartIdx,
    isInCycle,
    nodes,
    nextStep,
    remainingSteps,
    cycleSteps,
    remainingTotalCost,
    readyStepsCount,
    hasAnyRareMaterial,
    hasAnyBlueprint,
  }
}

export const calcShortage = (required, available) => {
  const req = Number(required || 0)
  const avail = Number(available || 0)
  return {
    required: req,
    available: avail,
    gap: Math.max(0, req - avail),
  }
}

/**
 * Pooled greedy shortage calculation for a single equipment master ID.
 * Highest star requirements claim the highest-level eligible instances first.
 * @param {Array<{stars: number, count?: number, required?: number}>} demandRows
 * @param {{levels?: number[]}|null|undefined} inventory
 * @returns {{requiredTotal: number, gapTotal: number, rows: Array<{stars: number, required: number, matched: number, gap: number}>}}
 */
export const calcEquipShortageGroup = (demandRows, inventory) => {
  const byStars = new Map()
  if (Array.isArray(demandRows)) {
    demandRows.forEach(row => {
      if (!row || typeof row !== 'object') return
      const rawCount = row.count !== undefined && row.count !== null ? row.count : row.required
      const req = parseStrictInt(rawCount)
      if (req === null || req <= 0) return
      let stars = 0
      if (row.stars !== undefined && row.stars !== null) {
        const parsedStars = parseStrictInt(row.stars)
        if (parsedStars === null || parsedStars < 0 || parsedStars > MAX_EQUIP_STARS) return
        stars = parsedStars
      }
      byStars.set(stars, (byStars.get(stars) || 0) + req)
    })
  }

  const sortedDemand = Array.from(byStars.entries())
    .map(([stars, required]) => ({ stars, required }))
    .sort((a, b) => b.stars - a.stars)

  const levels = Array.isArray(inventory && inventory.levels)
    ? inventory.levels.map(normalizeEquipLevel).sort((a, b) => b - a)
    : []

  let requiredTotal = 0
  let gapTotal = 0
  const rows = sortedDemand.map(({ stars, required }) => {
    requiredTotal += required
    let eligibleCount = 0
    while (eligibleCount < levels.length && levels[eligibleCount] >= stars) {
      eligibleCount += 1
    }
    const matched = Math.min(required, eligibleCount)
    const gap = required - matched
    if (matched > 0) {
      levels.splice(0, matched)
    }
    gapTotal += gap
    return { stars, required, matched, gap }
  })

  return { requiredTotal, gapTotal, rows }
}

/**
 * Compute shortages across resources, consumables, and equipment.
 * @param {object} totalCost - Parsed cost object ({ ammo, steel, consumable, equipment })
 * @param {number[]} resources - Player resources array
 * @param {object} useitems - Player useitems map
 * @param {object} equipInventory - Pre-projected inventory map:
 *   `{ [masterId]: { levels: number[], equippedCount?: number, lockedCount?: number } }`
 *   (NOT raw `state.info.equips`)
 * @returns {object}
 */
export const calcAllShortages = (totalCost, resources, useitems, equipInventory) => {
  const safeCost = totalCost || {}
  const consumableCost = safeCost.consumable || {}
  const resourcesArr = Array.isArray(resources) ? resources : []

  const shortages = {
    ammo: calcShortage(safeCost.ammo, resourcesArr[RESOURCE_INDEX.ammo]),
    steel: calcShortage(safeCost.steel, resourcesArr[RESOURCE_INDEX.steel]),
    devmat: calcShortage(
      consumableCost[KAISOU_ITEM_ID.devkit] || 0,
      resourcesArr[RESOURCE_INDEX.devmat]
    ),
    buildkit: calcShortage(
      consumableCost[KAISOU_ITEM_ID.buildkit] || 0,
      resourcesArr[RESOURCE_INDEX.buildkit]
    ),
    consumable: {},
    equipment: {},
  }

  Object.entries(consumableCost).forEach(([itemId, required]) => {
    const isMaterialItem = itemId === '1' || itemId === '2' || itemId === '3' || itemId === '4'
    const available = isMaterialItem
      ? (resourcesArr[RESOURCE_INDEX[{
          '1': 'bucket',
          '2': 'buildkit',
          '3': 'devmat',
          '4': 'screw',
        }[itemId]]] || 0)
      : _.get(useitems, [itemId, 'api_count'], 0)
    shortages.consumable[itemId] = calcShortage(required, available)
  })

  const inv = equipInventory && typeof equipInventory === 'object' ? equipInventory : {}
  groupEquipmentById(safeCost.equipment).forEach(group => {
    shortages.equipment[String(group.id)] = calcEquipShortageGroup(group.rows, inv[group.id])
  })

  return shortages
}
