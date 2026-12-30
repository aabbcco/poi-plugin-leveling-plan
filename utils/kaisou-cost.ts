import _ from 'lodash'
import { MAX_LEVEL } from './constants'
import kaisouMaterials from '../assets/kaisou_materials.json'
import type {
  AllShortages,
  EquipDemandRowInput,
  EquipEntry,
  EquipInventoryEntry,
  EquipInventoryMap,
  EquipShortageGroup,
  EquipStarRow,
  GroupedEquipDemand,
  KaisouMaterialsMap,
  KaisouMeta,
  MasterShipMap,
  PartialRemodelCost,
  RawShipMaterialsData,
  RemodelContext,
  RemodelCost,
  RemodelDetailStep,
  RemodelIndex,
  RemodelNodeRole,
  RemodelStatus,
  RemodelTreeNode,
  RemodelTreeStep,
  ShipFullRemodelTree,
  ShipRemodelDetail,
  ShortageItem,
  UseItemMap,
} from '../types/domain'

const bundledKaisouMaterials = kaisouMaterials as unknown as KaisouMaterialsMap

const KAISOU_ITEM_ID = {
  devkit: 3,
  buildkit: 2,
} as const

export const BLUEPRINT_ITEM_ID = 58
export const RARE_CONSUMABLE_IDS: number[] = [58, 65, 75, 77, 78, 94, 100, 104]
export const LEGACY_CONSUMABLE_ALIASES: Record<number, number> = { 899: 87 }
export const MAX_EQUIP_STARS = 10
export const KAISOU_SCHEMA_VERSION = 2
const RARE_CONSUMABLE_ID_SET = new Set<number>(RARE_CONSUMABLE_IDS)

export const isKaisouSchemaSupported = (meta: KaisouMeta | null | undefined): boolean => {
  const schema = Number(meta && meta.kaisou_schema)
  return Number.isFinite(schema) && schema >= KAISOU_SCHEMA_VERSION
}

const parseStrictInt = (val: unknown): number | null => {
  if (typeof val === 'number') {
    return Number.isInteger(val) ? val : null
  }
  if (typeof val === 'string' && /^-?\d+$/.test(val.trim())) {
    const n = Number(val.trim())
    return Number.isInteger(n) ? n : null
  }
  return null
}

export const normalizeEquipLevel = (val: unknown): number => {
  const n = parseStrictInt(val)
  return n !== null && n >= 0 && n <= MAX_EQUIP_STARS ? n : 0
}

export const normalizeEquipEntry = (row: unknown): EquipEntry | null => {
  if (!row || typeof row !== 'object') return null
  const src: { id?: unknown; count?: unknown; stars?: unknown } = Array.isArray(row)
    ? { id: row[0], count: row[1], stars: row.length >= 3 ? row[2] : undefined }
    : (row as { id?: unknown; count?: unknown; stars?: unknown })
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

export const groupEquipmentById = (
  equipment: ReadonlyArray<unknown> | null | undefined,
): GroupedEquipDemand[] => {
  if (!Array.isArray(equipment) || equipment.length === 0) return []
  const grouped = new Map<number, Map<number, number>>()
  equipment.forEach(raw => {
    const entry = normalizeEquipEntry(raw)
    if (!entry) return
    let byStars = grouped.get(entry.id)
    if (!byStars) {
      byStars = new Map<number, number>()
      grouped.set(entry.id, byStars)
    }
    byStars.set(entry.stars, (byStars.get(entry.stars) || 0) + entry.count)
  })
  return Array.from(grouped.entries())
    .sort(([a], [b]) => a - b)
    .map(([id, byStars]) => ({
      id,
      rows: Array.from(byStars.entries())
        .map(([stars, count]) => ({ stars, count }))
        .sort((a, b) => b.stars - a.stars),
    }))
}

export const hasEquipmentInCost = (cost: PartialRemodelCost | null | undefined): boolean => {
  if (!cost || !Array.isArray(cost.equipment)) return false
  return cost.equipment.some(e => normalizeEquipEntry(e) !== null)
}

export const hasAnyCost = (cost: PartialRemodelCost | null | undefined): boolean => Boolean(
  cost && (
    (cost.ammo || 0) > 0
    || (cost.steel || 0) > 0
    || Object.keys(cost.consumable || {}).length > 0
    || hasEquipmentInCost(cost)
  ),
)

export const hasRareMaterialInCost = (cost: PartialRemodelCost | null | undefined): boolean => {
  if (!cost) return false
  if (hasEquipmentInCost(cost)) return true
  const { consumable } = cost
  if (!consumable) return false
  return Object.keys(consumable).some(
    id => RARE_CONSUMABLE_ID_SET.has(Number(id)) && Number(consumable[id]) > 0,
  )
}

export const hasBlueprintInCost = (cost: PartialRemodelCost | null | undefined): boolean => {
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
} as const

type MaterialItemId = '1' | '2' | '3' | '4'
const MATERIAL_RESOURCE_KEY: Record<MaterialItemId, 'bucket' | 'buildkit' | 'devmat' | 'screw'> = {
  '1': 'bucket',
  '2': 'buildkit',
  '3': 'devmat',
  '4': 'screw',
}

export const emptyCost = (): RemodelCost => ({
  ammo: 0,
  steel: 0,
  consumable: {},
  equipment: [],
})

const mergeEquipmentEntries = (
  listA: ReadonlyArray<unknown> | null | undefined,
  listB: ReadonlyArray<unknown> | null | undefined,
): EquipEntry[] => {
  const merged = new Map<string, EquipEntry>()
  const append = (list: ReadonlyArray<unknown> | null | undefined): void => {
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

export const addCost = (
  a: PartialRemodelCost | null | undefined,
  b: PartialRemodelCost | null | undefined,
): RemodelCost => {
  const costA = a || {}
  const costB = b || {}
  const addMap = (
    mapA: Record<string, number>,
    mapB: Record<string, number>,
  ): Record<string, number> => {
    const result: Record<string, number> = { ...mapA }
    Object.keys(mapB).forEach(key => {
      result[key] = (result[key] ?? 0) + (mapB[key] ?? 0)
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

export const getShipMaterials = (
  shipMasterId: number | string,
  remoteMaterials: KaisouMaterialsMap | null = null,
): RawShipMaterialsData | null => {
  if (remoteMaterials) {
    const remote = remoteMaterials[String(shipMasterId)]
    if (remote) return remote
  }
  return bundledKaisouMaterials[String(shipMasterId)] || null
}

export const parseShipMaterials = (
  materialsData: RawShipMaterialsData | null | undefined,
): RemodelCost => {
  if (!materialsData) return emptyCost()

  const result = emptyCost()
  result.ammo = Number(materialsData.ammo || 0)
  result.steel = Number(materialsData.steel || 0)

  const equipEntries: EquipEntry[] = []
  const realEquipIds = new Set<number>()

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
      if (numId !== null) {
        const targetEquipId = LEGACY_CONSUMABLE_ALIASES[numId]
        if (targetEquipId !== undefined) {
          const parsedCount = parseStrictInt(count)
          if (!realEquipIds.has(targetEquipId) && parsedCount !== null && parsedCount > 0) {
            equipEntries.push({ id: targetEquipId, count: parsedCount, stars: 0 })
          }
          return
        }
      }
      result.consumable[String(itemId)] = (result.consumable[String(itemId)] || 0) + count
    })
  }

  result.equipment = mergeEquipmentEntries(equipEntries, [])
  return result
}

// 直接从当前舰船往后遍历，不需要往前找起点
export const getRemodelChainForShip = (
  shipMasterId: number | string,
  $ships: MasterShipMap | null | undefined,
): number[] => {
  const startId = +shipMasterId
  if (!$ships || !$ships[startId]) return [startId]

  const chain: number[] = [startId]
  const visited = new Set<number>([startId])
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
export const getRemodelLevelsForShip = (
  shipMasterId: number | string | null | undefined,
  $ships: MasterShipMap | null | undefined,
): number[] => {
  const startId = +(shipMasterId ?? 0)
  if (!$ships || !$ships[startId]) return []

  const levelSet = new Set<number>()
  const visited = new Set<number>([startId])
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
  if (lastLv === undefined) return []

  if (lastLv < 100 && !levelSet.has(99)) {
    levels.push(99)
  }
  if (!levelSet.has(MAX_LEVEL)) {
    levels.push(MAX_LEVEL)
  }
  return levels
}

/**
 * 一次性构建全量改造链索引,供 selectors 与各消费方共享
 */
export const buildRemodelIndex = ($ships: MasterShipMap | null | undefined): RemodelIndex => {
  const parentMap: Record<number, number> = {}
  const chains: Record<string, number[]> = {}
  const uniqueIds: string[] = []

  if (!$ships || typeof $ships !== 'object') {
    return { parentMap, chains, uniqueIds }
  }

  Object.values($ships).forEach(ship => {
    if (!ship) return
    const afterId = +(ship.api_aftershipid || 0)
    if (afterId > 0 && parentMap[afterId] === undefined) {
      parentMap[afterId] = ship.api_id
    }
  })

  Object.keys($ships).forEach(id => {
    chains[id] = getRemodelChainForShip(id, $ships)
  })

  const covered = new Set<string>()

  Object.keys($ships).forEach(id => {
    if (parentMap[Number(id)] === undefined) {
      uniqueIds.push(id)
      const chain = chains[id]
      if (chain) {
        chain.forEach(memberId => covered.add(String(memberId)))
      }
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

const getCycleStartIdx = (chain: number[], $ships: MasterShipMap): number => {
  if (chain.length < 2) return -1
  const lastId = chain[chain.length - 1]
  if (lastId === undefined) return -1
  const lastNext = +($ships[lastId]?.api_aftershipid || 0)
  return lastNext > 0 ? chain.indexOf(lastNext) : -1
}

export const getShipRemodelDetail = (
  shipMasterId: number | string,
  currentLv: number,
  targetLv: number,
  $ships: MasterShipMap,
  remoteMaterials: KaisouMaterialsMap | null | undefined = undefined,
): ShipRemodelDetail => {
  if (!shipMasterId || currentLv >= targetLv) {
    return { steps: [], totalCost: emptyCost() }
  }

  const chain = getRemodelChainForShip(shipMasterId, $ships)
  if (chain.length < 2) {
    return { steps: [], totalCost: emptyCost() }
  }

  // 检测链尾是否存在可逆/循环改造（如甲↔乙或三形态循环切换）
  const cycleStartIdx = getCycleStartIdx(chain, $ships)

  const steps: RemodelDetailStep[] = []
  let totalCost = emptyCost()

  // 沿当前形态向后遍历改造链 [chain[i] → chain[i+1]]
  // 改造等级取改造前形态的 api_afterlv,消耗材料也按改造前形态计
  for (let i = 0; i < chain.length - 1; i++) {
    const fromId = chain[i]
    const toId = chain[i + 1]
    if (fromId === undefined || toId === undefined) continue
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

export const getShipRemodelCost = (
  shipMasterId: number | string,
  fromLevel: number,
  toLevel: number,
  $ships: MasterShipMap,
  remoteMaterials: KaisouMaterialsMap | null | undefined = undefined,
): RemodelCost => {
  return getShipRemodelDetail(shipMasterId, fromLevel, toLevel, $ships, remoteMaterials).totalCost
}

export const getShipFullRemodelTree = (
  shipMasterId: number | string,
  currentLv: number,
  $ships: MasterShipMap | null | undefined,
  remodelContext: RemodelContext | null = null,
  remoteMaterials: KaisouMaterialsMap | null | undefined = undefined,
): ShipFullRemodelTree => {
  const startId = +shipMasterId
  const lv = currentLv || 0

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
    const builtUniqueMap: Record<string | number, number | string> = {}
    index.uniqueIds.forEach(uid => {
      const ch = index.chains[uid] || []
      ch.forEach(memberId => {
        builtUniqueMap[memberId] = uid
      })
    })
    uniqueMap = builtUniqueMap
  }

  const mappedRoot = uniqueMap[startId]
  const rootId = mappedRoot !== undefined ? +mappedRoot : startId
  const rawFullChain = chains[rootId] || getRemodelChainForShip(startId, $ships)
  const fullChain = rawFullChain.includes(startId)
    ? rawFullChain
    : getRemodelChainForShip(startId, $ships)
  const currentIdx = fullChain.indexOf(startId)

  const cycleStartIdx = getCycleStartIdx(fullChain, $ships)
  const isInCycle = cycleStartIdx !== -1 && currentIdx >= cycleStartIdx

  const immediateNextId = +($ships[startId]?.api_aftershipid || 0)

  const parsedCostCache: Record<number, RemodelCost> = {}
  const getParsedCost = (shipId: number): RemodelCost => {
    const cached = parsedCostCache[shipId]
    if (cached !== undefined) return cached
    const materials = getShipMaterials(shipId, remoteMaterials)
    const parsed = materials ? parseShipMaterials(materials) : emptyCost()
    parsedCostCache[shipId] = parsed
    return parsed
  }

  const makeStep = (
    fromId: number,
    toId: number,
    level: number,
    isReversible: boolean,
  ): RemodelTreeStep => {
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
  const forwardChain = chains[startId] || getRemodelChainForShip(startId, $ships)
  const fwdCycleStart = getCycleStartIdx(forwardChain, $ships)

  const remainingSteps: RemodelTreeStep[] = []
  for (let k = 0; k < forwardChain.length - 1; k++) {
    const fromId = forwardChain[k]
    const toId = forwardChain[k + 1]
    if (fromId === undefined || toId === undefined) continue
    const level = +($ships[fromId]?.api_afterlv || 0)
    if (level <= 0 || level >= 200) continue

    const isPassedLevel = level <= lv
    const isReversible = fwdCycleStart !== -1 && k >= fwdCycleStart
    if (isPassedLevel && isReversible) continue

    remainingSteps.push(makeStep(fromId, toId, level, isReversible))
  }

  // Cycle edges when chain ends in (or is entirely) a reversible cycle
  const cycleSteps: RemodelTreeStep[] = []
  if (cycleStartIdx !== -1) {
    const cycleIds = fullChain.slice(cycleStartIdx)
    for (let m = 0; m < cycleIds.length; m++) {
      const fromId = cycleIds[m]
      const toId = cycleIds[(m + 1) % cycleIds.length]
      if (fromId === undefined || toId === undefined) continue
      const level = +($ships[fromId]?.api_afterlv || 0)
      if (level <= 0 || level >= 200) continue
      cycleSteps.push(makeStep(fromId, toId, level, true))
    }
  }

  const readyStepsCount = remainingSteps.filter(s => s.isReady).length

  let status: RemodelStatus = 'maxed'
  if (immediateNextId > 0) {
    if (readyStepsCount > 0) {
      status = 'ready'
    } else if (remainingSteps.length > 0) {
      status = 'upcoming'
    } else if (isInCycle && cycleSteps.length > 0) {
      status = 'convertible'
    }
  }

  const nodes: RemodelTreeNode[] = fullChain.map((id, i) => {
    const prevId = i > 0 ? (fullChain[i - 1] ?? null) : null
    const remodelLvFromPrev = prevId !== null ? +($ships[prevId]?.api_afterlv || 0) : null
    const stepCostFromPrev = prevId !== null ? getParsedCost(prevId) : null

    let role: RemodelNodeRole = 'past'
    if (i === currentIdx) {
      role = 'current'
    } else if (cycleStartIdx !== -1 && i >= cycleStartIdx) {
      if (isInCycle && status === 'convertible') {
        role = 'cycle'
      } else if (remodelLvFromPrev !== null && remodelLvFromPrev > 0 && remodelLvFromPrev <= lv && !isInCycle) {
        role = 'ready'
      } else {
        role = 'upcoming'
      }
    } else if (i < currentIdx) {
      role = 'past'
    } else if (remodelLvFromPrev !== null && remodelLvFromPrev > 0 && remodelLvFromPrev <= lv) {
      role = 'ready'
    } else {
      role = 'upcoming'
    }

    return {
      masterId: id,
      name: $ships[id]?.api_name || `Ship#${id}`,
      role,
      remodelLvFromPrev: remodelLvFromPrev !== null && remodelLvFromPrev > 0 && remodelLvFromPrev < 200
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
    emptyCost(),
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

export const calcShortage = (
  required: number | null | undefined,
  available: number | null | undefined,
): ShortageItem => {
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
 */
export const calcEquipShortageGroup = (
  demandRows: ReadonlyArray<EquipDemandRowInput | EquipStarRow> | null | undefined,
  inventory: EquipInventoryEntry | null | undefined,
): EquipShortageGroup => {
  const byStars = new Map<number, number>()
  if (Array.isArray(demandRows)) {
    demandRows.forEach(row => {
      if (!row || typeof row !== 'object') return
      const rec = row as { count?: unknown; required?: unknown; stars?: unknown }
      const rawCount = rec.count !== undefined && rec.count !== null ? rec.count : rec.required
      const req = parseStrictInt(rawCount)
      if (req === null || req <= 0) return
      let stars = 0
      if (rec.stars !== undefined && rec.stars !== null) {
        const parsedStars = parseStrictInt(rec.stars)
        if (parsedStars === null || parsedStars < 0 || parsedStars > MAX_EQUIP_STARS) return
        stars = parsedStars
      }
      byStars.set(stars, (byStars.get(stars) || 0) + req)
    })
  }

  const sortedDemand = Array.from(byStars.entries())
    .map(([stars, required]) => ({ stars, required }))
    .sort((a, b) => b.stars - a.stars)

  const rawLevels = inventory?.levels
  const levels = Array.isArray(rawLevels)
    ? rawLevels.map(normalizeEquipLevel).sort((a, b) => b - a)
    : []

  let requiredTotal = 0
  let gapTotal = 0
  const rows = sortedDemand.map(({ stars, required }) => {
    requiredTotal += required
    let eligibleCount = 0
    while (eligibleCount < levels.length) {
      const lv = levels[eligibleCount]
      if (lv === undefined || lv < stars) break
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
 * `equipInventory` MUST be the pre-projected inventory map
 * `{ [masterId]: { levels: number[], equippedCount?: number, lockedCount?: number } }`
 * (NOT raw `state.info.equips`).
 */
export const calcAllShortages = (
  totalCost: PartialRemodelCost | null | undefined,
  resources: ReadonlyArray<number> | null | undefined,
  useitems: UseItemMap | null | undefined,
  equipInventory: EquipInventoryMap | null | undefined,
): AllShortages => {
  const safeCost = totalCost || {}
  const consumableCost = safeCost.consumable || {}
  const resourcesArr = Array.isArray(resources) ? resources : []

  const shortages: AllShortages = {
    ammo: calcShortage(safeCost.ammo, resourcesArr[RESOURCE_INDEX.ammo]),
    steel: calcShortage(safeCost.steel, resourcesArr[RESOURCE_INDEX.steel]),
    devmat: calcShortage(
      consumableCost[KAISOU_ITEM_ID.devkit] || 0,
      resourcesArr[RESOURCE_INDEX.devmat],
    ),
    buildkit: calcShortage(
      consumableCost[KAISOU_ITEM_ID.buildkit] || 0,
      resourcesArr[RESOURCE_INDEX.buildkit],
    ),
    consumable: {},
    equipment: {},
  }

  Object.entries(consumableCost).forEach(([itemId, required]) => {
    const isMaterialItem = itemId === '1' || itemId === '2' || itemId === '3' || itemId === '4'
    const available: number = isMaterialItem
      ? (resourcesArr[RESOURCE_INDEX[MATERIAL_RESOURCE_KEY[itemId]]] || 0)
      : Number(_.get(useitems, [itemId, 'api_count'], 0) || 0)
    shortages.consumable[itemId] = calcShortage(required, available)
  })

  const inv = equipInventory && typeof equipInventory === 'object' ? equipInventory : {}
  groupEquipmentById(safeCost.equipment).forEach(group => {
    shortages.equipment[String(group.id)] = calcEquipShortageGroup(group.rows, inv[group.id])
  })

  return shortages
}
