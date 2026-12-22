import { isKaisouSchemaSupported } from '../utils/kaisou-cost'

const PAGES_BASE = 'https://aabbcco.github.io/poi-equip-ships-data'
const CONFIG_KEY = 'plugin.poi-plugin-leveling-plan'

let inFlightMetaPromise = null

async function fetchJSON(url) {
  const resp = await fetch(url, {
    cache: 'no-cache',
    headers: { Accept: 'application/json' },
  })
  if (!resp.ok) throw new Error(`HTTP ${resp.status}`)
  return resp.json()
}

function fetchMeta() {
  if (!inFlightMetaPromise) {
    inFlightMetaPromise = fetchJSON(`${PAGES_BASE}/index.json`).finally(() => {
      inFlightMetaPromise = null
    })
  }
  return inFlightMetaPromise
}

async function doSync({ metaSuffix, dataSuffix, dataFile, metaFields, compareFields }) {
  const metaKey = `${CONFIG_KEY}.${metaSuffix}`
  const dataKey = `${CONFIG_KEY}.${dataSuffix}`
  const meta = await fetchMeta()
  if (!meta || !meta.updated_at) return null
  const cachedMeta = window.config.get(metaKey, {}) || {}
  if (compareFields.every(f => meta[f] === cachedMeta[f])) return { unchanged: true, meta }
  const data = await fetchJSON(`${PAGES_BASE}/${dataFile}`)
  if (!data || Object.keys(data).length === 0) return null
  const nextMeta = metaFields.reduce((o, f) => { o[f] = meta[f]; return o }, { updated_at: meta.updated_at })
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

const EQUIP_CFG = {
  metaSuffix: 'equipSyncMeta',
  dataSuffix: 'equipShipsData',
  dataFile: 'initial_equip_ships.json',
  metaFields: ['equip_count', 'ship_entry_count'],
  compareFields: ['updated_at'],
}

const KAISOU_CFG = {
  metaSuffix: 'kaisouMeta',
  dataSuffix: 'kaisouMaterials',
  dataFile: 'kaisou_materials.json',
  metaFields: ['kaisou_count', 'kaisou_schema'],
  compareFields: ['updated_at', 'kaisou_count', 'kaisou_schema'],
}

export async function initEquipSync() {
  try { await doSync(EQUIP_CFG) } catch (e) { /* silent */ }
}

export async function initKaisouSync() {
  try { await doSync(KAISOU_CFG) } catch (e) { /* silent */ }
}

export async function manualEquipSync() {
  try {
    const result = await doSync(EQUIP_CFG)
    if (!result) return { success: false, error: 'Error during sync' }
    return { success: true, meta: result.meta, unchanged: result.unchanged }
  } catch (e) {
    return { success: false, error: e.message || 'Network error' }
  }
}

export async function manualKaisouSync() {
  try {
    const result = await doSync(KAISOU_CFG)
    if (!result) return { success: false, error: 'Error during sync' }
    return { success: true, meta: result.meta, unchanged: result.unchanged }
  } catch (e) {
    return { success: false, error: e.message || 'Network error' }
  }
}
