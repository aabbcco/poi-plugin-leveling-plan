import { MAX_LEVEL, EXP_BY_POI_DB } from './constants'
import {
  generatePlanId,
  formatMapName,
  getCanonicalShipMasterId,
  isPlanShipMatching,
} from './plan-helpers'
import type {
  ExportedPlan,
  ExportOptions,
  ExportPayload,
  ExtractRawPlansResult,
  ImportAnalysisContext,
  ImportAnalysisResult,
  ImportCounts,
  ImportPreviewItem,
  ImportStatus,
  MasterShipMap,
  Plan,
  PlansMap,
  PlanType,
  ShipUniqueMap,
} from '../types/domain'

export const EXPORT_FORMAT = 'poi-plugin-leveling-plan'
export const EXPORT_VERSION = 1

const FORBIDDEN_PLAN_IDS = new Set<string>(['__proto__', 'constructor', 'prototype'])

const isPlainObject = (val: unknown): val is Record<string, unknown> => (
  val !== null && typeof val === 'object' && !Array.isArray(val)
)

const toPositiveInt = (val: unknown): number | null => {
  if (typeof val === 'number') {
    return Number.isInteger(val) && val > 0 ? val : null
  }
  if (typeof val === 'string') {
    const trimmed = val.trim()
    if (!/^\d+$/.test(trimmed)) return null
    const parsed = parseInt(trimmed, 10)
    return parsed > 0 ? parsed : null
  }
  return null
}

const toValidLevel = (val: unknown): number | null => {
  const num = toPositiveInt(val)
  if (num === null || num > MAX_LEVEL) return null
  return num
}

const normalizeMaps = (rawMaps: unknown): string[] => {
  if (!Array.isArray(rawMaps)) return []
  const seen = new Set<string>()
  const result: string[] = []
  rawMaps.forEach(raw => {
    let str = ''
    if (typeof raw === 'string') {
      str = raw.trim()
    } else if (typeof raw === 'number' && Number.isFinite(raw)) {
      str = String(raw)
    }
    if (str && !seen.has(str)) {
      seen.add(str)
      result.push(str)
    }
  })
  return result
}

const toTimestamp = <T>(val: unknown, fallback: T): number | T => (
  typeof val === 'number' && Number.isFinite(val) && val > 0 ? val : fallback
)

const getShipName = (masterId: unknown, $ships: MasterShipMap | undefined): string => {
  if (!$ships || !masterId) return ''
  const entry = $ships[masterId as number | string]
  return (entry && entry.api_name) || ''
}

const getChainId = (masterId: number, shipUniqueMap: ShipUniqueMap | undefined): number => (
  getCanonicalShipMasterId(masterId, shipUniqueMap) || masterId
)

const getSemanticKey = (plan: Plan | Record<string, unknown>): string => {
  const sortedMaps = [...(Array.isArray(plan.maps) ? plan.maps : [])].sort().join(',')
  if (plan.type === 'farming') {
    const rawTargets = Array.isArray(plan.targets)
      ? plan.targets
      : [{ shipMasterId: plan.shipMasterId, targetLevel: plan.targetLevel }]
    const targetKey = [...rawTargets.filter(isPlainObject)]
      .sort((a, b) => (Number(a.shipMasterId) - Number(b.shipMasterId)) || (Number(a.targetLevel) - Number(b.targetLevel)))
      .map(t => `${String(t.shipMasterId)}:${String(t.targetLevel)}`)
      .join('+')
    return `farming|${targetKey}|${sortedMaps}`
  }
  const shipId = 'shipId' in plan ? plan.shipId : undefined
  const completed = 'completed' in plan ? plan.completed : undefined
  return `normal|${String(shipId)}|${String(plan.targetLevel)}|${completed ? 1 : 0}|${sortedMaps}`
}

export const buildExportFilename = (date: Date | string | number = new Date()): string => {
  const d = date instanceof Date ? date : new Date(date)
  const year = d.getFullYear()
  const month = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `leveling-plan-${year}-${month}-${day}.json`
}

export const buildExportPayload = (
  plans: PlansMap | ReadonlyArray<Plan> | null | undefined,
  options: ExportOptions = {},
): ExportPayload => {
  const {
    includeActive = true,
    includeCompleted = true,
    includeFarming = true,
    ourShips = {},
    $ships = {},
    shipUniqueMap = {},
    exportedAt = new Date().toISOString(),
  } = options

  const list: ReadonlyArray<Plan> = Array.isArray(plans)
    ? plans
    : (isPlainObject(plans) ? Object.values(plans) : [])

  const filtered = list
    .filter((plan): plan is Plan => isPlainObject(plan))
    .filter(plan => {
      if (plan.type === 'farming') return Boolean(includeFarming)
      if (plan.completed) return Boolean(includeCompleted)
      return Boolean(includeActive)
    })
    .sort((a, b) => {
      const diff = (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0)
      if (diff !== 0) return diff
      return String(a.id || '').localeCompare(String(b.id || ''))
    })

  const exportedPlans: ExportedPlan[] = filtered.map(plan => {
    const maps = normalizeMaps(plan.maps)
    if (plan.type === 'farming') {
      if (Array.isArray(plan.targets)) {
        return {
          id: plan.id,
          type: 'farming',
          targets: plan.targets.filter(isPlainObject).map(t => {
            const shipName = getShipName(t.shipMasterId, $ships)
            return {
              shipMasterId: t.shipMasterId,
              ...(shipName ? { shipName } : {}),
              targetLevel: t.targetLevel,
            }
          }),
          maps,
          createdAt: plan.createdAt,
          updatedAt: plan.updatedAt,
        }
      }
      const shipName = getShipName(plan.shipMasterId, $ships)
      return {
        id: plan.id,
        type: 'farming',
        shipMasterId: plan.shipMasterId ?? 0,
        ...(shipName ? { shipName } : {}),
        targetLevel: plan.targetLevel ?? 0,
        maps,
        createdAt: plan.createdAt,
        updatedAt: plan.updatedAt,
      }
    }

    const owned = ourShips && plan.shipId != null ? ourShips[plan.shipId] : undefined
    const shipMasterId = owned && isPlanShipMatching(plan, owned, shipUniqueMap, $ships).matched
      ? owned.api_ship_id
      : plan.shipMasterId
    const shipName = getShipName(shipMasterId, $ships)

    return {
      id: plan.id,
      type: 'normal',
      shipId: plan.shipId,
      shipMasterId,
      ...(shipName ? { shipName } : {}),
      startLevel: plan.startLevel,
      targetLevel: plan.targetLevel,
      maps,
      completed: Boolean(plan.completed),
      completedAt: plan.completedAt || null,
      createdAt: plan.createdAt,
      updatedAt: plan.updatedAt,
    }
  })

  return {
    format: EXPORT_FORMAT,
    version: EXPORT_VERSION,
    exportedAt,
    plans: exportedPlans,
  }
}

export const serializeExportPayload = (payload: ExportPayload): string => (
  JSON.stringify(payload, null, 2)
)

const isPlanLike = (val: unknown): boolean => (
  isPlainObject(val)
  && (
    Object.prototype.hasOwnProperty.call(val, 'maps')
    || Object.prototype.hasOwnProperty.call(val, 'targetLevel')
    || Object.prototype.hasOwnProperty.call(val, 'targets')
    || Object.prototype.hasOwnProperty.call(val, 'shipId')
  )
)

const dictToPlanArray = (dict: Record<string, unknown>): unknown[] => Object.keys(dict).map(key => {
  const val = dict[key]
  if (isPlainObject(val) && !val.id) {
    return { ...val, id: key }
  }
  return val
})

export const extractRawPlans = (parsed: unknown): ExtractRawPlansResult => {
  if (Array.isArray(parsed)) {
    return { ok: true, plans: parsed }
  }
  if (!isPlainObject(parsed)) {
    return { ok: false, errorKey: 'Invalid import format' }
  }

  if (Object.prototype.hasOwnProperty.call(parsed, 'format') && parsed.format === EXPORT_FORMAT) {
    const version = parsed.version
    if (typeof version !== 'number' || !Number.isInteger(version) || version < 1 || version > EXPORT_VERSION) {
      return { ok: false, errorKey: 'Unsupported export format version' }
    }
    if (!Array.isArray(parsed.plans)) {
      return { ok: false, errorKey: 'Invalid import format' }
    }
    return { ok: true, plans: parsed.plans }
  }

  if (Object.prototype.hasOwnProperty.call(parsed, 'plans')) {
    if (Array.isArray(parsed.plans)) {
      return { ok: true, plans: parsed.plans }
    }
    if (isPlainObject(parsed.plans)) {
      return { ok: true, plans: dictToPlanArray(parsed.plans) }
    }
    return { ok: false, errorKey: 'Invalid import format' }
  }

  const keys = Object.keys(parsed)
  if (keys.length === 0) {
    return { ok: false, errorKey: 'No plans found in import data' }
  }
  if (keys.every(k => isPlanLike(parsed[k]))) {
    return { ok: true, plans: dictToPlanArray(parsed) }
  }

  return { ok: false, errorKey: 'Unrecognized import format' }
}

const createEmptyCounts = (): ImportCounts => ({
  importable: 0,
  normal: 0,
  farming: 0,
  duplicates: 0,
  unmatched: 0,
  invalid: 0,
})

const formatMapsPreview = (maps: string[]): string => maps.map(formatMapName).join(', ')

export const analyzeImportData = (
  rawText: unknown,
  context: ImportAnalysisContext = {},
): ImportAnalysisResult => {
  const {
    existingPlans = {},
    ourShips = {},
    $ships = {},
    shipUniqueMap = {},
    mode = 'merge',
  } = context

  const dockLoaded = isPlainObject(ourShips) && Object.keys(ourShips).length > 0
  const masterLoaded = isPlainObject($ships) && Object.keys($ships).length > 0

  if (typeof rawText !== 'string' || !rawText.trim()) {
    return {
      valid: false,
      empty: true,
      errorKey: null,
      dockLoaded,
      total: 0,
      toImport: [],
      counts: createEmptyCounts(),
      items: [],
    }
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(rawText)
  } catch {
    return {
      valid: false,
      empty: false,
      errorKey: 'Invalid JSON format',
      dockLoaded,
      total: 0,
      toImport: [],
      counts: createEmptyCounts(),
      items: [],
    }
  }

  const extracted = extractRawPlans(parsed)
  if (!extracted.ok) {
    return {
      valid: false,
      empty: false,
      errorKey: extracted.errorKey,
      dockLoaded,
      total: 0,
      toImport: [],
      counts: createEmptyCounts(),
      items: [],
    }
  }

  const rawPlans = extracted.plans
  if (rawPlans.length === 0) {
    return {
      valid: false,
      empty: false,
      errorKey: 'No plans found in import data',
      dockLoaded,
      total: 0,
      toImport: [],
      counts: createEmptyCounts(),
      items: [],
    }
  }

  const now = Date.now()

  // Existing plan duplicate sets (only used in merge mode)
  const existingIds = new Set<string>()
  const existingSemanticKeys = new Set<string>()
  if (mode === 'merge' && isPlainObject(existingPlans)) {
    Object.values(existingPlans).forEach(plan => {
      if (!isPlainObject(plan)) return
      if (typeof plan.id === 'string' && plan.id) existingIds.add(plan.id)
      if (Array.isArray(plan.maps)) {
        existingSemanticKeys.add(getSemanticKey(plan))
      }
    })
  }

  const batchIds = new Set<string>()
  const batchSemanticKeys = new Set<string>()
  const counts = createEmptyCounts()
  const toImport: Plan[] = []
  const items: ImportPreviewItem[] = []

  const pushFailure = (
    key: string,
    type: PlanType,
    status: Extract<ImportStatus, 'invalid' | 'unmatched'>,
    label: string,
    targetLabel: string,
    mapsLabel: string,
    reasonKey: string,
  ): void => {
    if (status === 'invalid') {
      counts.invalid += 1
    } else {
      counts.unmatched += 1
    }
    items.push({
      key,
      type,
      status,
      label,
      targetLabel,
      mapsLabel,
      reasonKey,
      plan: null,
    })
  }

  rawPlans.forEach((raw, index) => {
    const key = `import-${index}`
    if (!isPlainObject(raw)) {
      pushFailure(key, 'normal', 'invalid', `#${index + 1}`, '-', '-', 'Invalid plan entry')
      return
    }

    if (raw.type !== undefined && raw.type !== 'normal' && raw.type !== 'farming') {
      const label = (typeof raw.shipName === 'string' && raw.shipName) || `#${index + 1}`
      pushFailure(key, 'normal', 'invalid', label, '-', '-', 'Invalid plan fields')
      return
    }

    const type: PlanType = raw.type === 'farming' ? 'farming' : 'normal'
    const hasExplicitId = typeof raw.id === 'string' && raw.id.trim().length > 0
    const trimmedId = hasExplicitId && typeof raw.id === 'string' ? raw.id.trim() : ''
    if (trimmedId && FORBIDDEN_PLAN_IDS.has(trimmedId)) {
      const label = (typeof raw.shipName === 'string' && raw.shipName) || `#${index + 1}`
      pushFailure(key, type, 'invalid', label, '-', '-', 'Invalid plan fields')
      return
    }
    const id = trimmedId || generatePlanId()
    const maps = normalizeMaps(raw.maps)
    const createdAt = toTimestamp(raw.createdAt, now)
    const updatedAt = toTimestamp(raw.updatedAt, createdAt)

    if (maps.length === 0) {
      const label = (typeof raw.shipName === 'string' && raw.shipName) || `#${index + 1}`
      pushFailure(key, type, 'invalid', label, '-', '-', 'Missing maps')
      return
    }

    const mapsLabel = formatMapsPreview(maps)
    if (maps.some(mapId => !Object.prototype.hasOwnProperty.call(EXP_BY_POI_DB, mapId))) {
      const label = (typeof raw.shipName === 'string' && raw.shipName) || `#${index + 1}`
      pushFailure(key, type, 'invalid', label, '-', mapsLabel, 'Invalid maps')
      return
    }

    let plan: Plan | null = null
    let label = ''
    let targetLabel = ''

    if (type === 'farming') {
      if (raw.targets !== undefined && raw.targets !== null && !Array.isArray(raw.targets)) {
        const fLabel = (typeof raw.shipName === 'string' && raw.shipName) || `#${index + 1}`
        pushFailure(key, type, 'invalid', fLabel, '-', mapsLabel, 'Invalid targets')
        return
      }
      if (Array.isArray(raw.targets)) {
        if (raw.targets.length === 0) {
          pushFailure(key, type, 'invalid', `#${index + 1}`, '-', mapsLabel, 'Invalid targets')
          return
        }
        const normalizedTargets: Array<{ shipMasterId: number; targetLevel: number; displayName: string }> = []
        for (let i = 0; i < raw.targets.length; i += 1) {
          const t = raw.targets[i]
          if (!isPlainObject(t)) {
            pushFailure(key, type, 'invalid', `#${index + 1}`, '-', mapsLabel, 'Invalid targets')
            return
          }
          const mId = toPositiveInt(t.shipMasterId)
          const tLv = toValidLevel(t.targetLevel)
          if (!mId || !tLv || (masterLoaded && !$ships[mId])) {
            const tLabel = (typeof t.shipName === 'string' && t.shipName) || `#${index + 1}`
            pushFailure(key, type, 'invalid', tLabel, tLv ? `Lv.${tLv}` : '-', mapsLabel, 'Invalid target ship')
            return
          }
          const chainId = getChainId(mId, shipUniqueMap)
          normalizedTargets.push({
            shipMasterId: chainId,
            targetLevel: tLv,
            displayName: getShipName(chainId, $ships) || (typeof t.shipName === 'string' && t.shipName) || `#${mId}`,
          })
        }
        label = normalizedTargets.map(t => t.displayName).join(' + ')
        targetLabel = normalizedTargets.map(t => `Lv.${t.targetLevel}`).join(' / ')
        plan = {
          id,
          type: 'farming',
          targets: normalizedTargets.map(({ shipMasterId, targetLevel }) => ({ shipMasterId, targetLevel })),
          maps,
          createdAt,
          updatedAt,
        }
      } else {
        const rawMasterId = toPositiveInt(raw.shipMasterId)
        const targetLevel = toValidLevel(raw.targetLevel)
        if (!rawMasterId || !targetLevel || (masterLoaded && !$ships[rawMasterId])) {
          const fLabel = (typeof raw.shipName === 'string' && raw.shipName) || `#${index + 1}`
          pushFailure(key, type, 'invalid', fLabel, targetLevel ? `Lv.${targetLevel}` : '-', mapsLabel, 'Invalid target ship')
          return
        }
        const shipMasterId = getChainId(rawMasterId, shipUniqueMap)
        label = getShipName(shipMasterId, $ships) || (typeof raw.shipName === 'string' && raw.shipName) || `#${shipMasterId}`
        targetLabel = `Lv.${targetLevel}`
        plan = {
          id,
          type: 'farming',
          shipMasterId,
          targetLevel,
          maps,
          createdAt,
          updatedAt,
        }
      }
    } else {
      const rawShipId = toPositiveInt(raw.shipId)
      const rawShipMasterId = toPositiveInt(raw.shipMasterId)
      const targetLevel = toValidLevel(raw.targetLevel)
      const hasStart = raw.startLevel !== undefined && raw.startLevel !== null && raw.startLevel !== ''
      const startLevel = hasStart ? toValidLevel(raw.startLevel) : null
      const hasCompleted = raw.completed !== undefined
      const completed = hasCompleted ? raw.completed : false
      const completedAt = completed ? toTimestamp(raw.completedAt, null) : null
      const fallbackName = (typeof raw.shipName === 'string' && raw.shipName) || ''
      label = getShipName(rawShipMasterId, $ships) || fallbackName || (rawShipMasterId ? `#${rawShipMasterId}` : `#${index + 1}`)
      targetLabel = targetLevel ? `Lv.${targetLevel}` : '-'

      if (
        !rawShipId
        || !rawShipMasterId
        || !targetLevel
        || (hasStart && startLevel === null)
        || (hasCompleted && typeof raw.completed !== 'boolean')
      ) {
        pushFailure(key, type, 'invalid', label, targetLabel, mapsLabel, 'Invalid plan fields')
        return
      }

      let resolvedShipId = rawShipId
      let resolvedShipMasterId = rawShipMasterId
      let resolvedStartLevel = startLevel !== null ? startLevel : 1

      if (dockLoaded) {
        const owned = ourShips[rawShipId]
        const match = isPlanShipMatching(
          { shipMasterId: rawShipMasterId },
          owned,
          shipUniqueMap,
          $ships,
        )
        if (!match.matched || !owned) {
          pushFailure(key, type, 'unmatched', label, targetLabel, mapsLabel, match.reasonKey ?? 'Ship not found in dock')
          return
        }

        resolvedShipId = Number(owned.api_id)
        resolvedShipMasterId = Number(owned.api_ship_id)
        resolvedStartLevel = startLevel !== null ? startLevel : (Number(owned.api_lv) || 1)
        label = getShipName(resolvedShipMasterId, $ships) || fallbackName || `#${resolvedShipMasterId}`
      } else if (masterLoaded && !$ships[rawShipMasterId]) {
        pushFailure(key, type, 'unmatched', label, targetLabel, mapsLabel, 'Ship master data not found')
        return
      }

      plan = {
        id,
        type: 'normal',
        shipId: resolvedShipId,
        shipMasterId: resolvedShipMasterId,
        startLevel: resolvedStartLevel,
        targetLevel,
        maps,
        completed: Boolean(completed),
        completedAt,
        createdAt,
        updatedAt,
      }
    }

    const semKey = getSemanticKey(plan)
    const isDuplicate = (
      (mode === 'merge' && (existingIds.has(plan.id) || existingSemanticKeys.has(semKey)))
      || batchIds.has(plan.id)
      || batchSemanticKeys.has(semKey)
    )

    if (isDuplicate) {
      counts.duplicates += 1
      items.push({
        key,
        type,
        status: 'duplicate',
        label,
        targetLabel,
        mapsLabel,
        reasonKey: 'Duplicate skipped',
        plan,
      })
      return
    }

    batchIds.add(plan.id)
    batchSemanticKeys.add(semKey)
    toImport.push(plan)
    counts.importable += 1
    if (type === 'farming') {
      counts.farming += 1
    } else {
      counts.normal += 1
    }

    items.push({
      key,
      type,
      status: 'ready',
      label,
      targetLabel,
      mapsLabel,
      reasonKey: null,
      plan,
    })
  })

  return {
    valid: true,
    empty: false,
    errorKey: null,
    dockLoaded,
    total: rawPlans.length,
    toImport,
    counts,
    items,
  }
}
