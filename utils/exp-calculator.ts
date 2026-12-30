import { EXP_BY_POI_DB, expPercent } from './constants'
import type { MapExpResult, PersonalStatsMap } from '../types/domain'

/**
 * 计算单次战斗获得的经验
 */
export const calcBattleExp = (
  mapBaseExp: number,
  rank = 0,
  isFlagship = false,
  isMVP = false,
): number => {
  if (!mapBaseExp || mapBaseExp <= 0) return 0

  // 与 poi-plugin-exp-calc 一致：加成合并后统一向下取整
  let exp = mapBaseExp * (expPercent[rank] || 1.0)

  // 旗舰加成 1.5倍
  if (isFlagship) {
    exp *= 1.5
  }

  // MVP加成 2倍
  if (isMVP) {
    exp *= 2.0
  }

  return Math.floor(exp)
}

/**
 * 计算需要的出击次数
 */
export const calcSortiesNeeded = (
  requiredExp: number,
  mapBaseExp: number,
  rank = 0,
  isFlagship = false,
  isMVP = false,
): number => {
  const expPerSortie = calcBattleExp(mapBaseExp, rank, isFlagship, isMVP)

  if (expPerSortie <= 0) return 0

  return Math.ceil(requiredExp / expPerSortie)
}

/**
 * 获取海图经验值（优先级：个人统计 > Poi DB）
 */
export const getMapExp = (
  mapId: string | number,
  personalStats: PersonalStatsMap = {},
  minSamples = 30,
): MapExpResult => {
  const personalStat = personalStats[mapId]
  const poiDbExp = EXP_BY_POI_DB[mapId] || 0

  // 如果个人统计样本数足够，使用个人统计
  if (personalStat && personalStat.count >= minSamples) {
    return {
      exp: Math.floor(personalStat.average),
      source: 'personal',
      count: personalStat.count,
    }
  }

  // 否则使用 Poi DB 数据
  return {
    exp: poiDbExp,
    source: 'poi-db',
    count: personalStat ? personalStat.count : 0,
  }
}

/**
 * 计算从当前等级到目标等级所需的经验值
 */
export const calcExpToLevel = (
  currentLv: number,
  currentExp: number,
  targetLv: number,
  expTable: Record<number, number>,
): number => {
  if (targetLv <= currentLv) return 0

  const targetLevelTotalExp = expTable[targetLv] || 0

  // 还需要的经验 = 目标等级总经验 - 当前累计经验
  // 舰娘累计经验可能已超出目标等级阈值(如 Lv99 存储溢出经验),避免出现负数
  return Math.max(0, targetLevelTotalExp - currentExp)
}
