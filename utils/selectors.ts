import { createSelector } from 'reselect'
import _ from 'lodash'
import {
  constSelector,
  shipsSelector,
} from 'views/utils/selectors'
import { exp } from './constants'
import { getMapExp, calcBattleExp } from './exp-calculator'
import {
  calcPlanDetail,
  createMissingShipPlanDetail,
  formatMapName,
  findOrphanPlans,
  getCanonicalShipMasterId,
  hasValidPlanId,
  isPlanShipMatching,
  isHigherPriorityPlan,
  toPositiveInt,
} from './plan-helpers'
import {
  PLUGIN_KEY,
  KEY_PLANS,
  KEY_SETTINGS,
  KEY_STATS,
  KEY_DOCK_REMODEL_PREFS,
  normalizeSettings,
  normalizeDockRemodelPrefs,
} from './config-helper'
import { getFarmingMap, composeEquipmentList } from './equip-provider'
import {
  buildRemodelIndex,
  getShipRemodelDetail,
  getShipFullRemodelTree,
  addCost,
  emptyCost,
  hasAnyCost as hasAnyRemodelCost,
  isKaisouSchemaSupported,
  normalizeEquipLevel,
} from './kaisou-cost'
import type {
  DockRemodelableShip,
  EquipInstance,
  EquipShipsDataMap,
  EquipSyncMeta,
  FarmingInstanceDetail,
  FarmingPlan,
  FarmingPlanDetail,
  FarmingTargetDetail,
  KaisouMaterialsMap,
  KaisouMeta,
  MasterEquipmentMap,
  MasterEquipTypeMap,
  MasterShipMap,
  MasterShipMenuItem,
  MasterShipTypeMap,
  NormalPlan,
  PersonalStatsMap,
  Plan,
  PlanDetail,
  PlansMap,
  PoiFleet,
  PoiRootState,
  ProjectedEquipInventoryMap,
  RemodelCostsSummary,
  ShipInstance,
  ShipMap,
  ShipMenuItem,
} from '../types/domain'

const EMPTY_FLEETS: PoiFleet[] = []
const EMPTY_OBJECT: Record<string, never> = {}

function getConfigValue<T>(
  config: Record<string, unknown> | undefined,
  path: string,
  fallback: T,
): T {
  return _.get(config, path, fallback) as T
}

// ============ 1. 基础数据 Selectors ============

// 舰船图鉴数据（静态）
export const $shipsSelector = createSelector(
  [constSelector],
  ($const): MasterShipMap => $const?.$ships ?? {},
)

// 装备数据
export const $equipmentsSelector = createSelector(
  [constSelector],
  ($const): MasterEquipmentMap => $const.$equips || $const.$equipments || $const.$slotitems || {},
)

// 装备类型数据
export const $equipTypesSelector = createSelector(
  [constSelector],
  ($const): MasterEquipTypeMap => $const.$equipTypes || {},
)

// 舰种图鉴数据（静态）
export const $shipTypesSelector = createSelector(
  [constSelector],
  ($const): MasterShipTypeMap => $const?.$shipTypes ?? {},
)

// 舰队数据（用于构建船只→舰队映射）
const fleetsSelector = (state: PoiRootState): PoiFleet[] | Record<string, PoiFleet | undefined> => (
  state.info?.fleets ?? EMPTY_FLEETS
)

// 船只实例 ID → 所在舰队索引 (0..3)
export const fleetIdByShipSelector = createSelector(
  [fleetsSelector],
  (fleets): Record<number, number> => {
    const map: Record<number, number> = {}
    const fleetList = Array.isArray(fleets) ? fleets : _.values(fleets)
    fleetList.forEach((fleet, idx) => {
      if (!fleet || !Array.isArray(fleet.api_ship)) return
      const fleetIdx = fleet.api_id ? fleet.api_id - 1 : idx
      fleet.api_ship.forEach(shipId => {
        if (shipId > 0) {
          map[shipId] = fleetIdx
        }
      })
    })
    return map
  },
)

// 玩家拥有的舰船（动态）
export const ourShipsSelector = createSelector(
  [shipsSelector],
  (ships): ShipMap => {
    // shipsSelector 可能返回数组或对象，统一转换为对象
    if (!ships) return {}
    if (Array.isArray(ships)) {
      // 如果是数组，转换为以 api_id 为 key 的对象
      return _.keyBy(ships, 'api_id')
    }
    return ships
  },
)

// ============ 2. 改造链 Selectors ============

// 全量改造链索引($ships 是稳定引用,索引只构建一次)
export const remodelIndexSelector = createSelector(
  [$shipsSelector],
  $ships => buildRemodelIndex($ships),
)

// 每艘舰船的改造链（从当前舰船开始）
const remodelChainsSelector = createSelector(
  [remodelIndexSelector],
  index => index.chains,
)

// 改造链起点舰船ID列表（没有其他舰船改造成它的舰船）
export const uniqueShipIdsSelector = createSelector(
  [remodelIndexSelector],
  index => index.uniqueIds,
)

// 舰船ID到改造链起点的映射
export const shipUniqueMapSelector = createSelector(
  [uniqueShipIdsSelector, remodelChainsSelector],
  (uniqueIds, chains): Record<string, string> => _(uniqueIds)
    .flatMap(uniqueId =>
      _(chains[uniqueId])
        .map(id => [id, uniqueId] as [number, string])
        .value(),
    )
    .fromPairs()
    .value(),
)

// ============ 3. 个人统计数据 Selectors ============

// 个人统计数据 selector
export const personalStatsSelector = createSelector(
  [(state: PoiRootState) => state.config],
  (config): PersonalStatsMap => getConfigValue<PersonalStatsMap>(config, KEY_STATS, {}),
)

// ============ 6. 练级计划 Selectors ============

// 所有计划（字典）
export const plansSelector = createSelector(
  [(state: PoiRootState) => state.config],
  (config): PlansMap => getConfigValue<PlansMap>(config, KEY_PLANS, {}),
)

// 找不到目标舰船的失效计划
export const orphanPlansSelector = createSelector(
  [plansSelector, ourShipsSelector, $shipsSelector, shipUniqueMapSelector],
  (plans, ourShips, $ships, shipUniqueMap) => findOrphanPlans(plans, ourShips, $ships, shipUniqueMap),
)

// 计划设置
export const planSettingsSelector = createSelector(
  [(state: PoiRootState) => _.get(state.config, KEY_SETTINGS)],
  rawSettings => normalizeSettings(rawSettings),
)

// 所有计划（数组，按创建时间倒序）
export const plansArraySelector = createSelector(
  [plansSelector],
  (plans): Plan[] => _(plans)
    .values()
    .filter((plan): plan is Plan => Boolean(plan && typeof plan === 'object' && !Array.isArray(plan)))
    .orderBy(['createdAt'], ['desc'])
    .value(),
)

// 所有正常计划（非养殖）
export const normalPlansArraySelector = createSelector(
  [plansArraySelector],
  (plans): NormalPlan[] => plans.filter((plan): plan is NormalPlan => plan.type !== 'farming'),
)

// 所有计划的详情（数组）
export const allPlanDetailsSelector = createSelector(
  [normalPlansArraySelector, ourShipsSelector, $shipsSelector, personalStatsSelector, planSettingsSelector, shipUniqueMapSelector],
  (plans, ships, $ships, personalStats, settings, shipUniqueMap): PlanDetail[] => {
    return plans
      .map((plan): PlanDetail | null => {
        try {
          const ship = ships[plan.shipId]
          const match = isPlanShipMatching(plan, ship, shipUniqueMap, $ships)
          if (!match.matched || !ship) {
            console.warn('[LevelingPlan] Ship mismatch or not found for plan:', plan.id, 'shipId:', plan.shipId, match.reasonKey)
            return createMissingShipPlanDetail(plan, $ships[plan.shipMasterId] || null, match.reasonKey ?? 'Ship not found in dock')
          }

          const currentMasterId = ship.api_ship_id || plan.shipMasterId
          const $ship = $ships[currentMasterId] || $ships[plan.shipMasterId]
          if (!$ship) {
            console.warn('[LevelingPlan] Ship master data not found for plan:', plan.id, 'shipMasterId:', currentMasterId)
            return createMissingShipPlanDetail(plan, null, 'Ship master data not found')
          }

          return calcPlanDetail(plan, ship, $ship, personalStats, settings)
        } catch (error) {
          console.error('[LevelingPlan] Error calculating plan detail for plan:', plan.id, error)
          return null
        }
      })
      .filter((detail): detail is PlanDetail => detail !== null)
  },
)

// 未完成计划的详情
export const activePlanDetailsSelector = createSelector(
  [allPlanDetailsSelector],
  details => details.filter(detail => !detail.completed),
)

// 已完成计划的详情
export const completedPlanDetailsSelector = createSelector(
  [allPlanDetailsSelector],
  details => details.filter(detail => detail.completed),
)

// ============ 6. 舰船选择器数据 Selectors ============

// 舰船菜单数据选择器（用于舰船选择器组件）
export const shipMenuDataSelector = createSelector(
  [ourShipsSelector, $shipsSelector],
  (ourShips, $ships): ShipMenuItem[] => {
    return _.chain(ourShips)
      .map((ship): ShipMenuItem | null => {
        if (!ship) return null
        const $ship = $ships[ship.api_ship_id]
        if (!$ship) return null

        return {
          api_id: ship.api_id,
          api_ship_id: ship.api_ship_id,
          api_lv: ship.api_lv,
          api_exp: ship.api_exp?.[0] || 0,
          api_name: $ship.api_name || '',
          api_yomi: $ship.api_yomi || $ship.api_name || '',
          api_stype: $ship.api_stype || 0,
        }
      })
      .filter((item): item is ShipMenuItem => Boolean(item))
      .value()
  },
)

// ============ 8. 养殖计划 Selectors ============

// 船型选择器数据（用于养殖模式的舰船选择器）
export const masterShipMenuDataSelector = createSelector(
  [uniqueShipIdsSelector, $shipsSelector],
  (uniqueIds, $ships): MasterShipMenuItem[] => {
    return _(uniqueIds)
      .map((id): MasterShipMenuItem | null => {
        const $ship = $ships[id]
        if (!$ship) return null
        const stype = Number($ship.api_stype)
        if (!stype || stype > 22) return null
        return {
          api_id: Number(id),
          api_name: $ship.api_name || '',
          api_yomi: $ship.api_yomi || $ship.api_name || '',
          api_stype: stype,
        }
      })
      .filter((item): item is MasterShipMenuItem => Boolean(item))
      .sortBy(['api_name'])
      .value()
  },
)

// ============ 4. 装备→舰娘映射 Selectors ============

export const equipShipsDataSelector = createSelector(
  [(state: PoiRootState) => state.config],
  (config): EquipShipsDataMap | null => getConfigValue<EquipShipsDataMap | null>(config, `${PLUGIN_KEY}.equipShipsData`, null),
)

export const IS_CONSUMABLE_EQUIP = (
  equip: EquipInstance | null | undefined,
  isEquipped: boolean,
): boolean => (
  Boolean(equip && !isEquipped && Number(equip.api_locked) !== 1)
)

// 第一级：所有已装备在舰娘身上的装备实例 ID 签名（数值升序，确定性稳定）
export const equippedSignatureSelector = createSelector(
  [ourShipsSelector],
  (ships): string => {
    const ids = new Set<number>()
    Object.values(ships).forEach(ship => {
      if (!ship) return
      if (Array.isArray(ship.api_slot)) {
        ship.api_slot.forEach(rawId => {
          const id = Number(rawId)
          if (Number.isInteger(id) && id > 0) ids.add(id)
        })
      }
      const exId = Number(ship.api_slot_ex)
      if (Number.isInteger(exId) && exId > 0) ids.add(exId)
    })
    return Array.from(ids).sort((a, b) => a - b).join(',')
  },
)

// 第二级：装备库存投影（依赖 info.equips 引用与装备槽签名，避免 HP/EXP 变化触发重算）
// 切勿加入 remodelCostsSummarySelector / dockRemodelableShipsSelector 的依赖数组
export const equipInventorySelector = createSelector(
  [(state: PoiRootState) => state.info?.equips ?? null, equippedSignatureSelector],
  (equips, sig): ProjectedEquipInventoryMap => {
    if (!equips || typeof equips !== 'object') return EMPTY_OBJECT

    const equippedSet = new Set<number>()
    if (sig) {
      sig.split(',').forEach(part => {
        const id = Number(part)
        if (Number.isInteger(id) && id > 0) equippedSet.add(id)
      })
    }

    const inventory: ProjectedEquipInventoryMap = {}
    Object.entries(equips).forEach(([key, equip]) => {
      if (!equip || typeof equip !== 'object') return
      const masterId = Number(equip.api_slotitem_id)
      if (!Number.isInteger(masterId) || masterId <= 0) return

      const rawInstanceId = equip.api_id !== undefined && equip.api_id !== null ? equip.api_id : key
      const instanceId = Number(rawInstanceId)
      const isEquipped = Number.isInteger(instanceId) && instanceId > 0 && equippedSet.has(instanceId)
      const isLocked = Number(equip.api_locked) === 1

      let bucket = inventory[masterId]
      if (!bucket) {
        bucket = { levels: [], equippedCount: 0, lockedCount: 0 }
        inventory[masterId] = bucket
      }
      if (isEquipped) bucket.equippedCount += 1
      if (isLocked) bucket.lockedCount += 1
      if (IS_CONSUMABLE_EQUIP(equip, isEquipped)) {
        bucket.levels.push(normalizeEquipLevel(equip.api_level))
      }
    })

    return inventory
  },
)

export const kaisouMaterialsSelector = createSelector(
  [(state: PoiRootState) => state.config],
  (config): KaisouMaterialsMap | null => {
    const meta = getConfigValue<KaisouMeta>(config, `${PLUGIN_KEY}.kaisouMeta`, {})
    if (!isKaisouSchemaSupported(meta)) return null
    return getConfigValue<KaisouMaterialsMap | null>(config, `${PLUGIN_KEY}.kaisouMaterials`, null)
  },
)

// 进行中计划的改造消耗汇总（资源变动时不重算改造链）
export const remodelCostsSummarySelector = createSelector(
  [activePlanDetailsSelector, $shipsSelector, kaisouMaterialsSelector],
  (plans, $ships, kaisouMaterials): RemodelCostsSummary => {
    const planCosts = plans.filter(plan => !plan.shipNotFound).map(plan => {
      const costData = getShipRemodelDetail(
        plan.shipMasterId,
        plan.currentLv,
        plan.targetLv,
        $ships,
        kaisouMaterials,
      )
      return {
        id: plan.id,
        shipName: plan.shipName,
        currentLv: plan.currentLv,
        targetLv: plan.targetLv,
        ...costData,
      }
    }).filter(pc => pc.steps.length > 0)

    const totalCost = planCosts.reduce((acc, pc) => addCost(acc, pc.totalCost), emptyCost())
    const hasAnyCost = hasAnyRemodelCost(totalCost)

    return { planCosts, totalCost, hasAnyCost }
  },
)

export const equipFarmingMapSelector = createSelector(
  [$shipsSelector, equipShipsDataSelector],
  ($ships, syncedData) => getFarmingMap($ships, syncedData),
)

export const equipListSelector = createSelector(
  [equipFarmingMapSelector, $shipsSelector, $equipmentsSelector, $equipTypesSelector],
  (farmingMap, $ships, $equipments, $equipTypes) =>
    composeEquipmentList(farmingMap, $ships, $equipments, $equipTypes),
)

export const equipSyncMetaSelector = createSelector(
  [(state: PoiRootState) => state.config],
  (config): EquipSyncMeta => getConfigValue<EquipSyncMeta>(config, `${PLUGIN_KEY}.equipSyncMeta`, {}),
)

export const kaisouSyncMetaSelector = createSelector(
  [(state: PoiRootState) => state.config],
  (config): KaisouMeta => getConfigValue<KaisouMeta>(config, `${PLUGIN_KEY}.kaisouMeta`, {}),
)

// ============ 4b. 船坞可改造船只 Selectors ============

// 长期筛选偏好（持久化至 config）
export const dockRemodelPrefsSelector = createSelector(
  [(state: PoiRootState) => _.get(state.config, KEY_DOCK_REMODEL_PREFS)],
  rawPrefs => normalizeDockRemodelPrefs(rawPrefs),
)

// 进行中普通计划的船只实例映射: shipId → plan（多条历史重复时取目标等级最高者）
export const activePlanByShipIdSelector = createSelector(
  [plansSelector, ourShipsSelector, shipUniqueMapSelector, $shipsSelector],
  (plans, ourShips, shipUniqueMap, $ships): Record<number, NormalPlan> => {
    const map: Record<number, NormalPlan> = {}
    Object.values(plans || {}).forEach(plan => {
      if (
        !plan
        || typeof plan !== 'object'
        || Array.isArray(plan)
        || !hasValidPlanId(plan)
        || plan.type === 'farming'
        || plan.completed
      ) {
        return
      }
      const sid = toPositiveInt(plan.shipId)
      if (!sid) return
      const ship = Object.prototype.hasOwnProperty.call(ourShips, sid) ? ourShips[sid] : null
      if (!isPlanShipMatching(plan, ship, shipUniqueMap, $ships).matched) {
        return
      }

      if (isHigherPriorityPlan(plan, map[sid])) {
        map[sid] = plan
      }
    })
    return map
  },
)

// 兼容导出：进行中计划的船只实例映射: shipId → planId
export const activePlanShipIdMapSelector = createSelector(
  [activePlanByShipIdSelector],
  (activePlanByShipId): Record<string, string> => _.mapValues(activePlanByShipId, plan => plan.id),
)

// 仓库中全部可改造船只（不依赖 info.resources / info.useitems，避免资源跳动重算）
export const dockRemodelableShipsSelector = createSelector(
  [
    ourShipsSelector,
    $shipsSelector,
    $shipTypesSelector,
    remodelIndexSelector,
    shipUniqueMapSelector,
    kaisouMaterialsSelector,
    activePlanByShipIdSelector,
    fleetIdByShipSelector,
  ],
  (
    ourShips,
    $ships,
    $shipTypes,
    remodelIndex,
    uniqueMap,
    kaisouMaterials,
    activePlanByShipId,
    fleetIdByShip,
  ): DockRemodelableShip[] => {
    const remodelContext = {
      chains: remodelIndex.chains,
      uniqueMap,
    }

    return Object.values(ourShips)
      .map((ship): DockRemodelableShip | null => {
        if (!ship) return null
        const masterId = ship.api_ship_id
        const $ship = $ships[masterId]
        if (!$ship) return null

        const currentLv = Number(ship.api_lv || 0)
        const tree = getShipFullRemodelTree(
          masterId,
          currentLv,
          $ships,
          remodelContext,
          kaisouMaterials,
        )
        if (tree.status === 'maxed') return null

        const stype = Number($ship.api_stype || 0)
        const stypeName = $shipTypes[stype]?.api_name || ''
        const shipName = $ship.api_name || ''
        const shipYomi = $ship.api_yomi || shipName
        const fleetIndex = fleetIdByShip[ship.api_id] !== undefined
          ? fleetIdByShip[ship.api_id] ?? -1
          : -1

        const searchableNames = _.uniq([
          shipName,
          shipYomi,
          ...tree.nodes.filter(n => n.role !== 'past').map(n => n.name),
        ]).filter(Boolean)

        const activePlan = activePlanByShipId[ship.api_id] || null
        return {
          shipId: ship.api_id,
          shipMasterId: masterId,
          shipName,
          shipYomi,
          stype,
          stypeName,
          currentLv,
          currentExp: ship.api_exp?.[0] || 0,
          isLocked: ship.api_locked === 1,
          fleetIndex,
          activePlanId: activePlan ? activePlan.id : null,
          activePlanTargetLv: activePlan ? Number(activePlan.targetLevel || 0) : null,
          searchableNames,
          ...tree,
        }
      })
      .filter((ship): ship is DockRemodelableShip => ship !== null)
  },
)

export const dockReadyRemodelCountSelector = createSelector(
  [dockRemodelableShipsSelector],
  ships => ships.filter(s => s.status === 'ready').length,
)

// ============ 5. 养殖计划 Selectors ============

// 养殖计划（type === 'farming'）
export const farmingPlansSelector = createSelector(
  [plansSelector],
  (plans): FarmingPlan[] => _(plans)
    .values()
    .filter((plan): plan is FarmingPlan => Boolean(plan && typeof plan === 'object' && !Array.isArray(plan) && plan.type === 'farming'))
    .orderBy(['createdAt'], ['desc'])
    .value(),
)

// 改造链起点 → 实例列表（倒排索引）
export const instancesByUniqueIdSelector = createSelector(
  [ourShipsSelector, shipUniqueMapSelector],
  (ourShips, shipUniqueMap): Record<string, ShipInstance[]> => {
    const index: Record<string, ShipInstance[]> = {}
    Object.values(ourShips).forEach(ship => {
      if (!ship) return
      const uniqueId = shipUniqueMap[ship.api_ship_id]
      if (uniqueId === undefined) return
      let bucket = index[uniqueId]
      if (!bucket) {
        bucket = []
        index[uniqueId] = bucket
      }
      bucket.push(ship)
    })
    return index
  },
)

interface CachedMapExp {
  exp: number
  source: 'personal' | 'poi-db'
  count: number
  expPerSortie: number
}

// 养殖计划详情
export const farmingPlanDetailsSelector = createSelector(
  [
    farmingPlansSelector,
    $shipsSelector,
    personalStatsSelector,
    planSettingsSelector,
    instancesByUniqueIdSelector,
    shipUniqueMapSelector,
  ],
  (plans, $ships, personalStats, settings, instancesByUniqueId, shipUniqueMap): FarmingPlanDetail[] => {
    const {
      defaultRank = 0,
      defaultIsFlagship = true,
      defaultIsMVP = false,
    } = settings

    // 单次执行内缓存海图经验，避免每个实例重复计算
    const mapExpCache: Record<string, CachedMapExp> = {}
    const getCachedMapExp = (mapId: string): CachedMapExp => {
      let cached = mapExpCache[mapId]
      if (!cached) {
        const mapExpData = getMapExp(mapId, personalStats, 30)
        cached = {
          ...mapExpData,
          expPerSortie: calcBattleExp(mapExpData.exp, defaultRank, defaultIsFlagship, defaultIsMVP),
        }
        mapExpCache[mapId] = cached
      }
      return cached
    }

    return plans.map((plan): FarmingPlanDetail | null => {
      try {
        const targets = plan.targets
          || [{ shipMasterId: plan.shipMasterId, targetLevel: plan.targetLevel }]

        const targetDetails = targets.map((target): FarmingTargetDetail | null => {
          if (!target || typeof target !== 'object') return null
          const { shipMasterId, targetLevel } = target
          const shipUniqueId = getCanonicalShipMasterId(shipMasterId, shipUniqueMap) || shipMasterId
          const $baseShip = $ships[shipUniqueId]
          if (!$baseShip) return null

          const targetLv = targetLevel

          const instances: FarmingInstanceDetail[] = _(instancesByUniqueId[shipUniqueId] || [])
            .filter(ship => ship.api_lv < targetLv)
            .map(ship => {
              const currentLv = ship.api_lv
              const currentExp = ship.api_exp?.[0] || 0
              const targetTotalExp = exp[targetLv] || 0
              const requiredExp = Math.max(0, targetTotalExp - currentExp)
              const progress = targetTotalExp > 0
                ? Math.min(100.0, 100.0 * (currentExp / targetTotalExp))
                : 0

              const mapDetails = (plan.maps || []).map(mapId => {
                const cached = getCachedMapExp(mapId)
                const sortiesNeeded = cached.expPerSortie > 0
                  ? Math.ceil(requiredExp / cached.expPerSortie)
                  : 0
                return {
                  mapId,
                  mapName: formatMapName(mapId),
                  mapExp: cached.exp,
                  mapExpSource: cached.source,
                  mapExpCount: cached.count,
                  expPerSortie: cached.expPerSortie,
                  sortiesNeeded,
                }
              })

              return {
                shipId: ship.api_id,
                currentLv,
                currentExp,
                requiredExp,
                progress,
                mapDetails,
              }
            })
            .orderBy(['currentLv'], ['desc'])
            .value()

          const totalInstancesOwned = (instancesByUniqueId[shipUniqueId] || []).length

          return {
            shipMasterId: shipUniqueId,
            shipName: $baseShip.api_name || '',
            $baseShip,
            targetLv,
            instances,
            totalInstancesOwned,
            totalInstancesBelowTarget: instances.length,
          }
        }).filter((td): td is FarmingTargetDetail => td !== null)

        const firstTarget = targetDetails[0]
        if (!firstTarget) return null

        const displayTitle = targetDetails.length === 1
          ? `${firstTarget.shipName} → Lv.${firstTarget.targetLv}`
          : targetDetails.map(t => t.shipName).join('+')
            + ' → '
            + targetDetails.map(t => `Lv.${t.targetLv}`).join(' / ')

        return {
          id: plan.id,
          type: 'farming',
          displayTitle,
          targets: targetDetails,
          maps: plan.maps,
          createdAt: plan.createdAt,
          updatedAt: plan.updatedAt,
        }
      } catch (error) {
        console.error('[LevelingPlan] Error calculating farming plan detail:', plan.id, error)
        return null
      }
    }).filter((detail): detail is FarmingPlanDetail => detail !== null)
  },
)
