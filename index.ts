import { LevelingPlanArea } from './views/leveling-plan-area'

const { config } = window

export const windowMode = true
export const reactClass = LevelingPlanArea
export const windowOptions = {
  x: config.get('poi.window.x', 0),
  y: config.get('poi.window.y', 0),
  width: 820,
  height: 650,
}

const schedule = typeof setImmediate === 'function'
  ? (fn: () => void) => setImmediate(fn)
  : (fn: () => void) => setTimeout(fn, 0)

let unsubscribeAutoComplete: (() => void) | null = null

const isRecord = (val: unknown): val is Record<string, unknown> => (
  typeof val === 'object' && val !== null
)

function tryInit(modulePath: string, fnName: string, label: string): unknown {
  try {
    const mod: unknown = require(modulePath)
    if (!isRecord(mod)) {
      throw new TypeError(`Module ${modulePath} did not export an object`)
    }
    const fn = mod[fnName]
    if (typeof fn !== 'function') {
      throw new TypeError(`${fnName} is not a function`)
    }
    return fn.call(mod)
  } catch (error) {
    console.error(`[LevelingPlan] Failed to load ${label}:`, error)
    return null
  }
}

schedule(() => {
  const unsub = tryInit('./services/auto-complete-observer', 'initAutoCompleteObserver', 'auto-complete observer')
  unsubscribeAutoComplete = typeof unsub === 'function' ? () => { unsub() } : null
  tryInit('./services/battle-observer', 'initBattleObserver', 'battle observer')
})

schedule(() => {
  tryInit('./services/sync-service', 'initEquipSync', 'equip sync')
  tryInit('./services/sync-service', 'initKaisouSync', 'kaisou sync')
})

export const pluginWillUnload = (): void => {
  if (unsubscribeAutoComplete) {
    unsubscribeAutoComplete()
    unsubscribeAutoComplete = null
  }
  tryInit('./services/battle-observer', 'stopBattleObserver', 'stop battle observer')
}
