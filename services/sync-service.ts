import { isKaisouSchemaSupported } from '../utils/kaisou-cost'
import type { SyncIndexMeta, SyncResult } from '../types/domain'

const PAGES_BASE = 'https://aabbcco.github.io/poi-equip-ships-data'
const CONFIG_KEY = 'plugin.poi-plugin-leveling-plan'

interface SyncConfig {
  metaSuffix: string
  dataSuffix: string
  dataFile: string
  metaFields: Array<keyof SyncIndexMeta>
  compareFields: Array<keyof SyncIndexMeta>
}

interface DoSyncResult {
  unchanged: boolean
  meta: SyncIndexMeta
}

let inFlightMetaPromise: Promise<SyncIndexMeta> | null = null

async function fetchJSON<T>(url: string): Promise<T> {
  const resp = await fetch(url, {
    cache: 'no-cache',
    headers: { Accept: 'application/json' },
  })
  if (!resp.ok) throw new Error(`HTTP ${resp.status}`)
  return resp.json() as Promise<T>
}

function fetchMeta(): Promise<SyncIndexMeta> {
  if (!inFlightMetaPromise) {
    inFlightMetaPromise = fetchJSON<SyncIndexMeta>(`${PAGES_BASE}/index.json`).finally(() => {
      inFlightMetaPromise = null
    })
  }
  return inFlightMetaPromise
}

async function doSync({
  metaSuffix,
  dataSuffix,
  dataFile,
  metaFields,
  compareFields,
}: SyncConfig): Promise<DoSyncResult | null> {
  const metaKey = `${CONFIG_KEY}.${metaSuffix}`
  const dataKey = `${CONFIG_KEY}.${dataSuffix}`
  const meta = await fetchMeta()
  if (!meta || !meta.updated_at) return null
  const cachedMeta = window.config.get<SyncIndexMeta | null>(metaKey, {}) || {}
  if (compareFields.every(f => meta[f] === cachedMeta[f])) return { unchanged: true, meta }
  const data = await fetchJSON<Record<string, unknown>>(`${PAGES_BASE}/${dataFile}`)
  if (!data || Object.keys(data).length === 0) return null
  const nextMeta: SyncIndexMeta = { updated_at: meta.updated_at }
  metaFields.forEach(f => {
    if (f === 'equip_count' || f === 'ship_entry_count' || f === 'kaisou_count') {
      nextMeta[f] = meta[f]
    } else if (f === 'kaisou_schema') {
      nextMeta.kaisou_schema = meta.kaisou_schema
    } else if (f === 'updated_at') {
      nextMeta.updated_at = meta.updated_at
    }
  })
  const isSchemaDowngrade = metaFields.includes('kaisou_schema') && !isKaisouSchemaSupported(meta)
  if (isSchemaDowngrade) {
    // Close schema gate before overwriting data so selectors never expose incompatible payload
    window.config.set(metaKey, nextMeta)
    window.config.set(dataKey, data)
  } else {
    window.config.set(dataKey, data)
    window.config.set(metaKey, nextMeta)
  }
  return { unchanged: false, meta }
}

const EQUIP_CFG: SyncConfig = {
  metaSuffix: 'equipSyncMeta',
  dataSuffix: 'equipShipsData',
  dataFile: 'initial_equip_ships.json',
  metaFields: ['equip_count', 'ship_entry_count'],
  compareFields: ['updated_at'],
}

const KAISOU_CFG: SyncConfig = {
  metaSuffix: 'kaisouMeta',
  dataSuffix: 'kaisouMaterials',
  dataFile: 'kaisou_materials.json',
  metaFields: ['kaisou_count', 'kaisou_schema'],
  compareFields: ['updated_at', 'kaisou_count', 'kaisou_schema'],
}

function getErrorMessage(error: unknown): string {
  if (error && typeof error === 'object' && 'message' in error && typeof error.message === 'string' && error.message) {
    return error.message
  }
  return 'Network error'
}

export async function initEquipSync(): Promise<void> {
  try { await doSync(EQUIP_CFG) } catch { /* silent */ }
}

export async function initKaisouSync(): Promise<void> {
  try { await doSync(KAISOU_CFG) } catch { /* silent */ }
}

export async function manualEquipSync(): Promise<SyncResult> {
  try {
    const result = await doSync(EQUIP_CFG)
    if (!result) return { success: false, error: 'Error during sync' }
    return { success: true, meta: result.meta, unchanged: result.unchanged }
  } catch (e) {
    return { success: false, error: getErrorMessage(e) }
  }
}

export async function manualKaisouSync(): Promise<SyncResult> {
  try {
    const result = await doSync(KAISOU_CFG)
    if (!result) return { success: false, error: 'Error during sync' }
    return { success: true, meta: result.meta, unchanged: result.unchanged }
  } catch (e) {
    return { success: false, error: getErrorMessage(e) }
  }
}
