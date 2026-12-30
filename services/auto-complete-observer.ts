/**
 * Auto-complete observer for leveling plans
 * Monitors ship level changes and automatically completes plans when target level is reached
 */

import type { Dispatch, Store, Unsubscribe } from 'redux'
import { observer, observe } from 'redux-observers'
import { createSelector } from 'reselect'
import { completePlan } from '../utils/config-helper'
import { shouldAutoComplete } from '../utils/plan-helpers'
import type {
  MasterShip,
  NormalPlan,
  PlansMap,
  PoiRootState,
  ShipInstance,
  ShipLevelChange,
  ShipMap,
} from '../types/domain'

const { __ } = window.i18n['poi-plugin-leveling-plan']

type ShipLevelMap = Record<string, number>

/**
 * Create a map of ship levels for efficient comparison
 */
export function createShipLevelMap(
  ships: ShipMap | ShipInstance[] | null | undefined,
): ShipLevelMap {
  if (!ships || typeof ships !== 'object') return {}

  const levelMap: ShipLevelMap = {}
  if (Array.isArray(ships)) {
    ships.forEach(ship => {
      if (ship && typeof ship.api_id === 'number' && typeof ship.api_lv === 'number') {
        levelMap[String(ship.api_id)] = ship.api_lv
      }
    })
    return levelMap
  }

  Object.keys(ships).forEach(shipId => {
    const ship = ships[shipId]
    if (ship && typeof ship.api_lv === 'number') {
      levelMap[shipId] = ship.api_lv
    }
  })

  return levelMap
}

/**
 * Check and auto-complete plans for ships that reached target level
 */
export function checkAndCompletePlans(changedShips: ShipLevelChange[] | null | undefined): void {
  if (!changedShips || changedShips.length === 0) return

  // Get all plans from config
  const plans = window.getStore<PlansMap>('config.plugin.poi-plugin-leveling-plan.plans') || {}

  // Get current ships data for validation
  const ships = window.getStore<ShipMap>('info.ships') || {}

  changedShips.forEach(({ shipId }) => {
    // Find active plans for this ship
    const activePlans = Object.values(plans).filter((plan): plan is NormalPlan =>
      Boolean(plan && plan.type !== 'farming' && plan.shipId === shipId && !plan.completed),
    )

    activePlans.forEach(plan => {
      const ship = ships[shipId]

      if (!ship) {
        console.warn(`[LevelingPlan] Ship not found for plan ${plan.id}, shipId: ${shipId}`)
        return
      }

      // Check if plan should be auto-completed
      if (shouldAutoComplete(plan, ship)) {
        // Complete the plan
        try {
          completePlan(plan.id)

          // Show notification if available
          if (window.notify && typeof window.notify === 'function') {
            const $ship = window.getStore<MasterShip>(`const.$ships.${ship.api_ship_id}`)
            const shipName = $ship ? $ship.api_name : `Ship ${shipId}`

            window.notify(
              __('Plan Completed'),
              `${shipName} ${__('has reached')} Lv.${plan.targetLevel}`,
            )
          }
        } catch (error) {
          console.error(`[LevelingPlan] Error auto-completing plan ${plan.id}:`, error)
        }
      }
    })
  })
}

/**
 * Observer callback - called when ship level map changes
 */
export function handleShipLevelChange(
  _dispatch: Dispatch,
  currentLevelMap: ShipLevelMap,
  previousLevelMap?: ShipLevelMap,
): void {
  // Skip initial load (no previous state)
  if (!previousLevelMap || Object.keys(previousLevelMap).length === 0) {
    return
  }

  // Find ships with level changes (only level increases)
  const changedShips: ShipLevelChange[] = []

  Object.keys(currentLevelMap).forEach(shipId => {
    const oldLv = previousLevelMap[shipId]
    const newLv = currentLevelMap[shipId]

    // Only process level increases (not decreases or new ships)
    if (oldLv !== undefined && newLv !== undefined && newLv > oldLv) {
      changedShips.push({
        shipId: parseInt(shipId, 10),
        oldLv,
        newLv,
      })
    }
  })

  if (changedShips.length > 0) checkAndCompletePlans(changedShips)
}

const shipLevelMapSelector = createSelector(
  [(state: PoiRootState) => state.info?.ships],
  createShipLevelMap,
)

/**
 * Create the ship level observer
 */
export const shipLevelObserver = observer(
  shipLevelMapSelector,
  handleShipLevelChange,
)

/**
 * Initialize the auto-complete observer
 * Should be called once when plugin loads
 */
export function initAutoCompleteObserver(
  store: Pick<Store<PoiRootState>, 'getState' | 'subscribe'> | null = null,
): Unsubscribe | null {
  try {
    let reduxStore: Pick<Store<PoiRootState>, 'getState' | 'subscribe'> | null | undefined = store

    if (!reduxStore) {
      try {
        /* eslint-disable-next-line global-require */
        const createStoreModule = require('views/create-store') as { store?: Store<PoiRootState> } | undefined
        if (createStoreModule && createStoreModule.store) {
          reduxStore = createStoreModule.store
        }
      } catch (requireError) {
        const message = requireError instanceof Error ? requireError.message : String(requireError)
        console.warn('[LevelingPlan] Cannot require views/create-store:', message)
      }
    }

    if (!reduxStore) {
      console.error('[LevelingPlan] Cannot initialize observer: Redux store not available')
      return null
    }

    // Verify store has required methods
    if (typeof reduxStore.getState !== 'function' || typeof reduxStore.subscribe !== 'function') {
      console.error('[LevelingPlan] Invalid store object:', reduxStore)
      return null
    }

    // Register the observer
    return observe(reduxStore as Store<PoiRootState>, [shipLevelObserver])
  } catch (error) {
    console.error('[LevelingPlan] Failed to initialize auto-complete observer:', error)
    return null
  }
}
