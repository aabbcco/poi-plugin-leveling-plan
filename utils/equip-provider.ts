import initialEquipData from '../assets/initial_equip_ships.json'
import { buildRemodelIndex } from './kaisou-cost'
import type {
  ComposedEquipmentItem,
  EquipShipsDataMap,
  FarmingMap,
  MasterEquipmentMap,
  MasterEquipTypeMap,
  MasterShipMap,
} from '../types/domain'

const bundledEquipData = initialEquipData as unknown as EquipShipsDataMap

let cachedFarmingMap: FarmingMap | null = null
let cached$Ships: MasterShipMap | null = null
let cachedActiveData: EquipShipsDataMap | null = null

export function loadSyncedData(): EquipShipsDataMap | null {
  try {
    const data = window.config.get<EquipShipsDataMap | null>('plugin.poi-plugin-leveling-plan.equipShipsData', null)
    if (data && typeof data === 'object' && Object.keys(data).length > 0) {
      return data
    }
  } catch {
    // ignore
  }
  return null
}

export function getFarmingMap(
  $ships: MasterShipMap | null | undefined,
  syncedData: EquipShipsDataMap | null | undefined = undefined,
): FarmingMap {
  if (!$ships || Object.keys($ships).length === 0) return {}

  const resolvedSynced = syncedData !== undefined
    ? (syncedData && typeof syncedData === 'object' && Object.keys(syncedData).length > 0 ? syncedData : null)
    : loadSyncedData()
  const activeData = resolvedSynced || bundledEquipData

  if (cachedFarmingMap && cached$Ships === $ships && cachedActiveData === activeData) {
    return cachedFarmingMap
  }

  const { chains, uniqueIds } = buildRemodelIndex($ships)
  const rootMap: Record<number, number> = {}
  uniqueIds.forEach(uid => {
    const rootNum = Number(uid)
    ;(chains[uid] || [rootNum]).forEach(memberId => {
      rootMap[memberId] = rootNum
    })
  })

  const nameToId: Record<string, number> = {}
  Object.values($ships).forEach(s => {
    if (s && s.api_name) {
      nameToId[s.api_name] = s.api_id
    }
  })

  const map: FarmingMap = {}

  Object.entries(activeData).forEach(([eqIdStr, providers]) => {
    const equipId = parseInt(eqIdStr, 10)
    if (!Array.isArray(providers)) return

    providers.forEach(({ name, level }) => {
      const shipId = nameToId[name]
      if (!shipId) return

      const rootId = rootMap[shipId] !== undefined ? rootMap[shipId] : shipId

      let shipInfo = map[rootId]
      if (!shipInfo) {
        shipInfo = { baseId: rootId, provides: [] }
        map[rootId] = shipInfo
      }

      const exists = shipInfo.provides.some(
        p => p.equipId === equipId && p.providerId === shipId && p.level === level,
      )
      if (!exists) {
        shipInfo.provides.push({
          equipId,
          providerId: shipId,
          level,
        })
      }
    })
  })

  cachedFarmingMap = map
  cached$Ships = $ships
  cachedActiveData = activeData
  return map
}

export function composeEquipmentList(
  farmingMap: FarmingMap,
  $ships: MasterShipMap,
  $equipments: MasterEquipmentMap,
  $equipTypes: MasterEquipTypeMap,
): ComposedEquipmentItem[] {
  const equipmentMap: Record<number, ComposedEquipmentItem> = {}

  Object.entries(farmingMap).forEach(([baseShipIdStr, info]) => {
    const baseShipId = parseInt(baseShipIdStr, 10)
    const baseShipMaster = $ships[baseShipId]
    const baseShipName = baseShipMaster?.api_name || `Ship#${baseShipId}`

    info.provides.forEach(p => {
      const equipId = p.equipId

      let equipItem = equipmentMap[equipId]
      if (!equipItem) {
        const masterEquip = $equipments[equipId]
        const typeId = (masterEquip?.api_type && masterEquip.api_type[2]) || 0

        equipItem = {
          id: equipId,
          name: masterEquip?.api_name || `Equip#${equipId}`,
          iconId: (masterEquip?.api_type && masterEquip.api_type[3]) || 0,
          typeName: $equipTypes[typeId]?.api_name || 'Unknown',
          typeId,
          ships: [],
        }
        equipmentMap[equipId] = equipItem
      }

      const providerMaster = $ships[p.providerId]
      const providerName = providerMaster?.api_name || `Form#${p.providerId}`

      equipItem.ships.push({
        shipId: baseShipId,
        shipName: baseShipName,
        providerId: p.providerId,
        providerName,
        level: p.level,
      })
    })
  })

  const equipmentList = Object.values(equipmentMap)
  equipmentList.forEach(eq => {
    eq.ships.sort((a, b) => a.level - b.level)
  })

  return equipmentList.sort((a, b) => {
    if (a.typeId !== b.typeId) return a.typeId - b.typeId
    return a.id - b.id
  })
}
