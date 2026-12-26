const { describe, it, beforeEach } = require('node:test')
const assert = require('node:assert/strict')
const { resetWindow, mockModule, loadDist } = require('./test-helper')

resetWindow()

// Mock poi host selectors before loading utils/selectors
mockModule('views/utils/selectors', {
  constSelector: state => state.const || {},
  shipsSelector: state => state.info?.ships || {},
})

const { getFarmingMap, composeEquipmentList } = loadDist('utils/equip-provider')
const {
  ourShipsSelector,
  shipMenuDataSelector,
  masterShipMenuDataSelector,
  remodelIndexSelector,
  uniqueShipIdsSelector,
  shipUniqueMapSelector,
  allPlanDetailsSelector,
  activePlanDetailsSelector,
  completedPlanDetailsSelector,
  remodelCostsSummarySelector,
  farmingPlanDetailsSelector,
  equipFarmingMapSelector,
  equipSyncMetaSelector,
  kaisouSyncMetaSelector,
  kaisouMaterialsSelector,
  equippedSignatureSelector,
  equipInventorySelector,
  IS_CONSUMABLE_EQUIP,
  $shipTypesSelector,
  fleetIdByShipSelector,
  activePlanByShipIdSelector,
  activePlanShipIdMapSelector,
  dockRemodelPrefsSelector,
  dockRemodelableShipsSelector,
  dockReadyRemodelCountSelector,
} = loadDist('utils/selectors')
const { exp } = loadDist('utils/constants')

const $ships = {
  11: { api_id: 11, api_name: '吹雪', api_aftershipid: '201', api_afterlv: 20, api_stype: 2 },
  201: { api_id: 201, api_name: '吹雪改', api_aftershipid: '426', api_afterlv: 70, api_stype: 2 },
  426: { api_id: 426, api_name: '吹雪改二', api_aftershipid: '0', api_afterlv: 0, api_stype: 2 },
  12: { api_id: 12, api_name: '白雪', api_aftershipid: '202', api_afterlv: 20, api_stype: 2 },
  202: { api_id: 202, api_name: '白雪改', api_aftershipid: '0', api_afterlv: 0, api_stype: 2 },
  // 宗谷纯三元循环改造链
  699: { api_id: 699, api_name: '宗谷', api_aftershipid: '645', api_afterlv: 60, api_stype: 22 },
  645: { api_id: 645, api_name: '宗谷', api_aftershipid: '650', api_afterlv: 60, api_stype: 22 },
  650: { api_id: 650, api_name: '宗谷', api_aftershipid: '699', api_afterlv: 60, api_stype: 22 },
  // 改名再改回：雪風(20) -> 雪風改(228) -> 丹陽(651) -> 雪風改二(656)
  20: { api_id: 20, api_name: '雪風', api_aftershipid: '228', api_afterlv: 20, api_stype: 2 },
  228: { api_id: 228, api_name: '雪風改', api_aftershipid: '651', api_afterlv: 71, api_stype: 2 },
  651: { api_id: 651, api_name: '丹陽', api_aftershipid: '656', api_afterlv: 88, api_stype: 2 },
  656: { api_id: 656, api_name: '雪風改二', api_aftershipid: '0', api_afterlv: 0, api_stype: 2 },
  // 双前驱乱序循环入口：900/901 先于尾巴 9500 被遍历
  900: { api_id: 900, api_name: 'LoopEntryA', api_aftershipid: '901', api_afterlv: 80, api_stype: 11 },
  901: { api_id: 901, api_name: 'LoopEntryB', api_aftershipid: '900', api_afterlv: 80, api_stype: 18 },
  9500: { api_id: 9500, api_name: 'TailBase', api_aftershipid: '900', api_afterlv: 50, api_stype: 11 },
}

const $equipments = {
  101: { api_id: 101, api_name: '12.7cm連装砲', api_type: [0, 0, 1, 1] },
  202: { api_id: 202, api_name: '94式高射装置', api_type: [0, 0, 36, 30] },
}

const $equipTypes = {
  1: { api_id: 1, api_name: '小口径主砲' },
  36: { api_id: 36, api_name: '高射装置' },
}

describe('equip-provider', () => {
  beforeEach(() => {
    resetWindow()
  })

  it('maps remodeled equipment providers back to root ship and invalidates cache on syncedData change', () => {
    const dataV1 = {
      202: [{ name: '吹雪改二', level: 70 }],
    }
    const map1 = getFarmingMap($ships, dataV1)
    assert.strictEqual(getFarmingMap($ships, dataV1), map1)
    assert.equal(map1[11].baseId, 11)
    assert.deepEqual(map1[11].provides, [{ equipId: 202, providerId: 426, level: 70 }])

    const dataV2 = {
      101: [
        { name: '吹雪改', level: 20 },
        { name: '白雪改', level: 20 },
      ],
      202: [{ name: '吹雪改二', level: 70 }],
      49: [{ name: '宗谷', level: 1 }],
      301: [{ name: '丹陽', level: 71 }, { name: '雪風改二', level: 88 }],
      302: [{ name: 'LoopEntryB', level: 80 }],
    }
    const map2 = getFarmingMap($ships, dataV2)
    assert.equal(map2[11].provides.length, 2)
    assert.equal(map2[12].provides.length, 1)
    // 宗谷纯循环也映射到唯一规范根 645
    assert.equal(map2[645].baseId, 645)
    assert.equal(map2[645].provides[0].equipId, 49)
    // 丹陽与雪風改二均正确归并到基础舰 雪風(20)
    assert.equal(map2[20].baseId, 20)
    assert.deepEqual(map2[20].provides.map(p => p.providerId), [651, 656])
    // 双前驱乱序循环中的 LoopEntryB(901) 正确追溯回尾巴起点 TailBase(9500)
    assert.equal(map2[9500].baseId, 9500)
    assert.equal(map2[9500].provides[0].providerId, 901)

    const list = composeEquipmentList(map2, $ships, $equipments, $equipTypes)
    assert.equal(list.length, 5)
    const eq101 = list.find(e => e.id === 101)
    const eq202 = list.find(e => e.id === 202)
    assert.equal(eq101.ships.length, 2)
    assert.equal(eq202.ships[0].shipName, '吹雪')
    assert.equal(eq202.ships[0].providerName, '吹雪改二')
  })

  it('loads synced data from config when syncedData arg is omitted and falls back when missing/invalid', () => {
    const { loadSyncedData } = loadDist('utils/equip-provider')

    // Missing in config
    assert.equal(loadSyncedData(), null)
    const fallbackMap = getFarmingMap($ships)
    assert.ok(Object.keys(fallbackMap).length > 0)

    // Present in config
    const synced = { 202: [{ name: '吹雪改二', level: 70 }] }
    window.config.set('plugin.poi-plugin-leveling-plan.equipShipsData', synced)
    assert.deepEqual(loadSyncedData(), synced)
    const syncedMap = getFarmingMap($ships)
    assert.deepEqual(Object.keys(syncedMap), ['11'])

    // Empty object invalid -> null
    window.config.set('plugin.poi-plugin-leveling-plan.equipShipsData', {})
    assert.equal(loadSyncedData(), null)

    // Non-object invalid -> null
    window.config.set('plugin.poi-plugin-leveling-plan.equipShipsData', 'bad')
    assert.equal(loadSyncedData(), null)

    // Throwing config.get -> null
    const origGet = window.config.get
    window.config.get = () => { throw new Error('config read error') }
    try {
      assert.equal(loadSyncedData(), null)
    } finally {
      window.config.get = origGet
    }
  })
})

describe('selectors', () => {
  beforeEach(() => {
    resetWindow()
  })

  function makeState(overrides = {}) {
    return {
      const: {
        $ships,
        $equips: $equipments,
        $equipTypes,
      },
      info: {
        ships: {
          1001: { api_id: 1001, api_ship_id: 201, api_lv: 30, api_exp: [exp[30], 0, 0] },
          1002: { api_id: 1002, api_ship_id: 11, api_lv: 10, api_exp: [exp[10], 0, 0] },
          1003: { api_id: 1003, api_ship_id: 426, api_lv: 80, api_exp: [exp[80], 0, 0] },
          1004: { api_id: 1004, api_ship_id: 12, api_lv: 5, api_exp: [exp[5], 0, 0] },
        },
      },
      config: {
        plugin: {
          'poi-plugin-leveling-plan': {
            plans: {
              pActive: {
                id: 'pActive',
                type: 'normal',
                shipId: 1001,
                shipMasterId: 11, // stale pre-remodel ID
                startLevel: 1,
                targetLevel: 70,
                maps: ['74'],
                completed: false,
                createdAt: 200,
              },
              pDone: {
                id: 'pDone',
                type: 'normal',
                shipId: 1003,
                shipMasterId: 426,
                startLevel: 70,
                targetLevel: 80,
                maps: ['71'],
                completed: true,
                createdAt: 100,
              },
              pFarm: {
                id: 'pFarm',
                type: 'farming',
                targets: [
                  { shipMasterId: 11, targetLevel: 70 },
                  { shipMasterId: 12, targetLevel: 20 },
                ],
                maps: ['71', '74'],
                createdAt: 300,
              },
            },
            settings: { defaultRank: 0, defaultIsFlagship: true, defaultIsMVP: false },
            stats: {},
            equipSyncMeta: { updated_at: '2026-01-01T00:00:00Z', equip_count: 1 },
            equipShipsData: { 202: [{ name: '吹雪改二', level: 70 }] },
            kaisouMeta: { updated_at: '2026-01-01T00:00:00Z', kaisou_count: 1, kaisou_schema: 2 },
            kaisouMaterials: { 201: { ammo: 555, steel: 666, consumable: [], equipment: [] } },
          },
        },
      },
      ...overrides,
    }
  }

  it('computes remodel index, unique IDs, and unique-ID mapping including pure cycle Soya', () => {
    const state = makeState()
    const index = remodelIndexSelector(state)
    assert.deepEqual(index.chains['11'], [11, 201, 426])
    assert.deepEqual(uniqueShipIdsSelector(state).sort(), ['11', '12', '20', '645', '9500'])
    const uniqueMap = shipUniqueMapSelector(state)
    assert.equal(uniqueMap[11], '11')
    assert.equal(uniqueMap[201], '11')
    assert.equal(uniqueMap[426], '11')
    assert.equal(uniqueMap[202], '12')
    // 宗谷三种形态全部归入同一个规范起点 '645'
    assert.equal(uniqueMap[699], '645')
    assert.equal(uniqueMap[645], '645')
    assert.equal(uniqueMap[650], '645')
    // 丹陽/雪風改二归入雪風('20')，双前驱循环 900/901 归入尾巴起点('9500')
    assert.equal(uniqueMap[651], '20')
    assert.equal(uniqueMap[656], '20')
    assert.equal(uniqueMap[900], '9500')
    assert.equal(uniqueMap[901], '9500')
  })

  it('resolves live ship form for active plans and separates active/completed', () => {
    const state = makeState()
    const all = allPlanDetailsSelector(state)
    assert.equal(all.length, 2)
    const active = activePlanDetailsSelector(state)
    const completed = completedPlanDetailsSelector(state)
    assert.equal(active.length, 1)
    assert.equal(completed.length, 1)
    // Live form 201 (吹雪改) instead of stale 11 (吹雪)
    assert.equal(active[0].shipMasterId, 201)
    assert.equal(active[0].shipName, '吹雪改')
    assert.equal(active[0].shipNotFound, false)
  })

  it('represents missing-ship and missing-master plans as shipNotFound in plan detail selectors while excluding them from remodel costs and activePlanShipIdMap', () => {
    const state = makeState()
    state.config.plugin['poi-plugin-leveling-plan'].plans.pMissingActive = {
      id: 'pMissingActive',
      type: 'normal',
      shipId: 999991,
      shipMasterId: 11,
      startLevel: 5,
      targetLevel: 70,
      maps: ['53'],
      completed: false,
      createdAt: 400,
    }
    state.config.plugin['poi-plugin-leveling-plan'].plans.pMissingCompleted = {
      id: 'pMissingCompleted',
      type: 'normal',
      shipId: 999992,
      shipMasterId: 8888, // absent from $ships
      startLevel: 1,
      targetLevel: 20,
      maps: ['15'],
      completed: true,
      createdAt: 350,
    }

    const all = allPlanDetailsSelector(state)
    assert.equal(all.length, 4)

    const missingActive = activePlanDetailsSelector(state).find(p => p.id === 'pMissingActive')
    assert.ok(missingActive)
    assert.equal(missingActive.shipNotFound, true)
    assert.equal(missingActive.shipName, '吹雪')
    assert.equal(missingActive.currentLv, null)
    assert.equal(missingActive.requiredExp, 0)
    assert.deepEqual(missingActive.mapDetails.map(m => m.mapName), ['5-3'])

    const missingCompleted = completedPlanDetailsSelector(state).find(p => p.id === 'pMissingCompleted')
    assert.ok(missingCompleted)
    assert.equal(missingCompleted.shipNotFound, true)
    assert.equal(missingCompleted.shipName, '#8888')
    assert.equal(missingCompleted.completed, true)

    // Missing ships must not appear in activePlanShipIdMap or remodelCostsSummarySelector
    const shipMap = activePlanShipIdMapSelector(state)
    assert.equal(shipMap[999991], undefined)
    assert.equal(shipMap[1001], 'pActive')

    const summary = remodelCostsSummarySelector(state)
    assert.equal(summary.planCosts.length, 1)
    assert.equal(summary.planCosts[0].id, 'pActive')
  })

  it('aggregates farming plan instances across remodel stages and excludes ships >= targetLv', () => {
    const state = makeState()
    const farming = farmingPlanDetailsSelector(state)
    assert.equal(farming.length, 1)
    assert.equal(farming[0].displayTitle, '吹雪+白雪 → Lv.70 / Lv.20')

    // Fubuki family: 3 owned (Lv10 base, Lv30 kai, Lv80 kai2), 2 below Lv70 ordered desc
    const fubukiTarget = farming[0].targets[0]
    assert.equal(fubukiTarget.totalInstancesOwned, 3)
    assert.equal(fubukiTarget.totalInstancesBelowTarget, 2)
    assert.deepEqual(fubukiTarget.instances.map(i => i.currentLv), [30, 10])
  })

  it('reacts immediately when synced equip or kaisou config changes in Redux state', () => {
    const state1 = makeState()
    assert.equal(equipSyncMetaSelector(state1).equip_count, 1)
    assert.equal(kaisouSyncMetaSelector(state1).kaisou_count, 1)
    assert.equal(kaisouMaterialsSelector(state1)[201].ammo, 555)
    assert.equal(equipFarmingMapSelector(state1)[11].provides[0].equipId, 202)

    const state2 = makeState()
    state2.config.plugin['poi-plugin-leveling-plan'].equipShipsData = {
      101: [{ name: '吹雪', level: 1 }],
    }
    assert.equal(equipFarmingMapSelector(state2)[11].provides[0].equipId, 101)
  })

  it('memoizes remodelCostsSummarySelector across resource ticks and skips orphaned plans', () => {
    const state1 = makeState()
    // Add an orphaned plan pointing to a scrapped ship ID
    state1.config.plugin['poi-plugin-leveling-plan'].plans.pOrphan = {
      id: 'pOrphan',
      type: 'normal',
      shipId: 999999,
      shipMasterId: 11,
      startLevel: 1,
      targetLevel: 70,
      maps: ['74'],
      completed: false,
      createdAt: 50,
    }

    const summary1 = remodelCostsSummarySelector(state1)
    assert.equal(summary1.planCosts.length, 1)
    assert.equal(summary1.hasAnyCost, true)
    // Uses live form 201 (吹雪改) with synced kaisouMaterials[201].ammo === 555
    assert.equal(summary1.totalCost.ammo, 555)
    assert.equal(summary1.totalCost.steel, 666)

    // Unrelated resource tick (new info.resources array) must keep exact memoized reference
    const state2 = {
      ...state1,
      info: {
        ...state1.info,
        resources: [1000, 2000, 3000, 4000, 10, 20, 30, 40],
      },
    }
    const summary2 = remodelCostsSummarySelector(state2)
    assert.strictEqual(summary2, summary1)

    // Updating kaisouMaterials invalidates memoization immediately
    const state3 = {
      ...state1,
      config: {
        plugin: {
          'poi-plugin-leveling-plan': {
            ...state1.config.plugin['poi-plugin-leveling-plan'],
            kaisouMaterials: {
              201: { ammo: 888, steel: 999, consumable: [], equipment: [] },
            },
          },
        },
      },
    }
    const summary3 = remodelCostsSummarySelector(state3)
    assert.notStrictEqual(summary3, summary1)
    assert.equal(summary3.totalCost.ammo, 888)
  })

  it('computes $shipTypesSelector, fleetIdByShipSelector, and dockRemodelPrefsSelector with memoization', () => {
    const state1 = makeState({
      const: {
        $ships,
        $shipTypes: { 2: { api_id: 2, api_name: '駆逐艦' }, 22: { api_id: 22, api_name: '補給艦' } },
      },
      info: {
        ships: {},
        fleets: [
          { api_id: 1, api_ship: [1, 2, -1, -1, -1, -1] },
          { api_id: 2, api_ship: [3, -1, -1, -1, -1, -1] },
        ],
      },
    })
    assert.equal($shipTypesSelector(state1)[2].api_name, '駆逐艦')
    assert.deepEqual(fleetIdByShipSelector(state1), { 1: 0, 2: 0, 3: 1 })

    // Object-form fleets and missing api_id fallback to index
    const objFleetsState = makeState({
      info: {
        ships: {},
        fleets: {
          a: { api_ship: [10, 0, -1] },
          b: { api_id: 3, api_ship: [20] },
          c: null,
        },
      },
    })
    assert.deepEqual(fleetIdByShipSelector(objFleetsState), { 10: 0, 20: 2 })
    assert.deepEqual(fleetIdByShipSelector(makeState({ info: { ships: {}, fleets: null } })), {})

    const p1 = dockRemodelPrefsSelector(state1)
    assert.deepEqual(p1, {
      showConvertible: false,
      locked: [true, true],
      sortBy: 'status',
      summaryScope: 'next',
    })
    const stateUnrelated = {
      ...state1,
      config: {
        ...state1.config,
        unrelated: { ts: 123 },
      },
    }
    assert.strictEqual(dockRemodelPrefsSelector(stateUnrelated), p1)

    const statePrefChanged = {
      ...state1,
      config: {
        plugin: {
          'poi-plugin-leveling-plan': {
            ...state1.config.plugin['poi-plugin-leveling-plan'],
            dockRemodelPrefs: { showConvertible: true, locked: [true, false], sortBy: 'levelGap', summaryScope: 'all' },
          },
        },
      },
    }
    assert.notStrictEqual(dockRemodelPrefsSelector(statePrefChanged), p1)
    assert.equal(dockRemodelPrefsSelector(statePrefChanged).showConvertible, true)
  })

  it('builds dockRemodelableShipsSelector excluding maxed ships and memoizes across resource ticks', () => {
    const state1 = makeState({
      const: {
        $ships,
        $shipTypes: { 2: { api_id: 2, api_name: '駆逐艦' }, 22: { api_id: 22, api_name: '補給艦' } },
      },
    })
    state1.info.ships = {
      1: { api_id: 1, api_ship_id: 11, api_lv: 10, api_exp: [4500], api_locked: 1 },
      2: { api_id: 2, api_ship_id: 201, api_lv: 72, api_exp: [285400], api_locked: 0 },
      3: { api_id: 3, api_ship_id: 426, api_lv: 80, api_exp: [383000], api_locked: 1 },
      4: { api_id: 4, api_ship_id: 20, api_lv: 18, api_exp: [15300], api_locked: 1 },
      5: { api_id: 5, api_ship_id: 699, api_lv: 60, api_exp: [181500], api_locked: 1 },
      6: { api_id: 6, api_ship_id: 999999, api_lv: 1, api_exp: [0], api_locked: 0 },
      7: null,
    }
    state1.info.fleets = [
      { api_id: 1, api_ship: [2, -1, -1, -1, -1, -1] },
    ]
    state1.config.plugin['poi-plugin-leveling-plan'].plans = {
      pActLow: {
        id: 'pActLow',
        type: 'normal',
        shipId: 1,
        shipMasterId: 11,
        startLevel: 1,
        targetLevel: 50,
        maps: ['74'],
        completed: false,
        createdAt: 2,
      },
      pAct: {
        id: 'pAct',
        type: 'normal',
        shipId: 1,
        shipMasterId: 11,
        startLevel: 1,
        targetLevel: 70,
        maps: ['74'],
        completed: false,
        createdAt: 1,
      },
    }

    // activePlanByShipIdSelector picks highest targetLevel when legacy duplicates exist
    assert.equal(activePlanByShipIdSelector(state1)[1].id, 'pAct')
    assert.equal(activePlanByShipIdSelector(state1)[1].targetLevel, 70)
    assert.equal(activePlanShipIdMapSelector(state1)[1], 'pAct')

    const list1 = dockRemodelableShipsSelector(state1)
    // Ship 3 (吹雪改二) is maxed, ship 6 has missing $ship, entry 7 is null
    assert.equal(list1.length, 4)
    assert.ok(!list1.some(s => s.shipId === 3))

    const fubuki = list1.find(s => s.shipId === 1)
    assert.equal(fubuki.status, 'upcoming')
    assert.equal(fubuki.isLocked, true)
    assert.equal(fubuki.fleetIndex, -1)
    assert.equal(fubuki.activePlanId, 'pAct')
    assert.equal(fubuki.activePlanTargetLv, 70)
    assert.equal(fubuki.stypeName, '駆逐艦')

    const fubukiKai = list1.find(s => s.shipId === 2)
    assert.equal(fubukiKai.status, 'ready')
    assert.equal(fubukiKai.isLocked, false)
    assert.equal(fubukiKai.fleetIndex, 0)
    assert.equal(fubukiKai.activePlanId, null)
    assert.equal(fubukiKai.activePlanTargetLv, null)
    // Past form 吹雪 should NOT be indexed in searchableNames
    assert.ok(!fubukiKai.searchableNames.includes('吹雪'))
    assert.ok(fubukiKai.searchableNames.includes('吹雪改'))
    assert.ok(fubukiKai.searchableNames.includes('吹雪改二'))

    const yukikaze = list1.find(s => s.shipId === 4)
    assert.ok(Array.isArray(yukikaze.searchableNames))
    assert.ok(yukikaze.searchableNames.includes('丹陽'))
    assert.ok(yukikaze.searchableNames.includes('雪風改二'))

    const soya = list1.find(s => s.shipId === 5)
    assert.equal(soya.status, 'convertible')
    assert.equal(soya.isInCycle, true)

    assert.equal(dockReadyRemodelCountSelector(state1), 1)

    // Resource tick must keep exact memoized reference
    const state2 = {
      ...state1,
      info: {
        ...state1.info,
        resources: [100, 200, 300, 400, 5, 6, 7, 8],
        useitems: { 58: { api_count: 9 } },
      },
    }
    assert.strictEqual(dockRemodelableShipsSelector(state2), list1)

    // Unrelated stats/settings change must NOT recompute dockRemodelableShipsSelector
    const stateStats = {
      ...state1,
      config: {
        plugin: {
          'poi-plugin-leveling-plan': {
            ...state1.config.plugin['poi-plugin-leveling-plan'],
            stats: { 74: { count: 10, average: 350 } },
            settings: { defaultRank: 2, defaultIsFlagship: false, defaultIsMVP: true },
          },
        },
      },
    }
    assert.strictEqual(dockRemodelableShipsSelector(stateStats), list1)

    // Updating fleets invalidates memoization
    const state3 = {
      ...state1,
      info: {
        ...state1.info,
        fleets: [{ api_id: 2, api_ship: [1, 2, -1, -1, -1, -1] }],
      },
    }
    const list3 = dockRemodelableShipsSelector(state3)
    assert.notStrictEqual(list3, list1)
    assert.equal(list3.find(s => s.shipId === 1).fleetIndex, 1)
  })

  it('converts array ourShipsSelector, builds ship menu selectors, and handles missing $ship / legacy farming details', () => {
    // ourShipsSelector array -> object and null -> {}
    const arrState = makeState({
      info: {
        ships: [
          { api_id: 1, api_ship_id: 11, api_lv: 10, api_exp: [100] },
          { api_id: 2, api_ship_id: 12, api_lv: 20 },
        ],
      },
    })
    assert.equal(ourShipsSelector(arrState)[1].api_ship_id, 11)
    assert.equal(ourShipsSelector(arrState)[2].api_lv, 20)
    assert.deepEqual(ourShipsSelector(makeState({ info: { ships: null } })), {})

    // shipMenuDataSelector skips missing $ship and falls back api_yomi -> api_name, api_exp -> 0
    const menuState = makeState({
      const: {
        $ships: {
          11: { api_id: 11, api_name: '吹雪', api_stype: 2, api_aftershipid: '0', api_afterlv: 0 },
          12: { api_id: 12, api_name: '白雪', api_yomi: 'しらゆき', api_stype: 2, api_aftershipid: '0', api_afterlv: 0 },
          99: { api_id: 99, api_name: 'Enemy', api_stype: 23, api_aftershipid: '0', api_afterlv: 0 },
          98: { api_id: 98, api_name: 'NoStype', api_aftershipid: '0', api_afterlv: 0 },
        },
      },
      info: {
        ships: {
          1: { api_id: 1, api_ship_id: 11, api_lv: 10 },
          2: { api_id: 2, api_ship_id: 12, api_lv: 20, api_exp: [500] },
          3: { api_id: 3, api_ship_id: 9999, api_lv: 5 },
        },
      },
    })
    const shipMenu = shipMenuDataSelector(menuState)
    assert.equal(shipMenu.length, 2)
    assert.equal(shipMenu[0].api_yomi, '吹雪')
    assert.equal(shipMenu[0].api_exp, 0)
    assert.equal(shipMenu[1].api_yomi, 'しらゆき')
    assert.equal(shipMenu[1].api_exp, 500)

    // masterShipMenuDataSelector filters stype > 22 and missing stype, falls back api_yomi -> api_name
    const masterMenu = masterShipMenuDataSelector(menuState)
    assert.equal(masterMenu.length, 2)
    assert.deepEqual(masterMenu.map(m => m.api_id).sort((a, b) => a - b), [11, 12])
    assert.equal(masterMenu.find(m => m.api_id === 11).api_yomi, '吹雪')
    assert.equal(masterMenu.find(m => m.api_id === 12).api_yomi, 'しらゆき')

    // allPlanDetailsSelector: ship exists in dock but $ship missing from $ships
    const missingMasterState = makeState()
    missingMasterState.info.ships[2000] = { api_id: 2000, api_ship_id: 8888, api_lv: 15, api_exp: [1000] }
    missingMasterState.config.plugin['poi-plugin-leveling-plan'].plans.pMissingMaster = {
      id: 'pMissingMaster',
      type: 'normal',
      shipId: 2000,
      shipMasterId: 8889,
      startLevel: 1,
      targetLevel: 50,
      maps: ['53'],
      completed: false,
      createdAt: 500,
    }
    const missingMasterDetail = allPlanDetailsSelector(missingMasterState).find(d => d.id === 'pMissingMaster')
    assert.ok(missingMasterDetail)
    assert.equal(missingMasterDetail.shipNotFound, true)
    assert.equal(missingMasterDetail.shipName, '#8889')

    // farmingPlanDetailsSelector: legacy single-target format & targetDetails.length === 0
    const farmState = makeState()
    farmState.config.plugin['poi-plugin-leveling-plan'].plans = {
      pLegacyFarm: {
        id: 'pLegacyFarm',
        type: 'farming',
        shipMasterId: 11,
        targetLevel: 70,
        maps: ['71'],
        createdAt: 200,
      },
      pEmptyFarm: {
        id: 'pEmptyFarm',
        type: 'farming',
        targets: [{ shipMasterId: 99999, targetLevel: 50 }],
        maps: ['71'],
        createdAt: 100,
      },
    }
    const farmDetails = farmingPlanDetailsSelector(farmState)
    assert.equal(farmDetails.length, 1)
    assert.equal(farmDetails[0].id, 'pLegacyFarm')
    assert.equal(farmDetails[0].displayTitle, '吹雪 → Lv.70')
    assert.equal(farmDetails[0].targets.length, 1)
  })

  it('gates kaisouMaterialsSelector on kaisou_schema >= 2', () => {
    const base = makeState()
    assert.ok(kaisouMaterialsSelector(base) !== null)

    const cases = [
      undefined,
      {},
      { updated_at: '2026-01-01T00:00:00Z', kaisou_count: 1 },
      { updated_at: '2026-01-01T00:00:00Z', kaisou_count: 1, kaisou_schema: 0 },
      { updated_at: '2026-01-01T00:00:00Z', kaisou_count: 1, kaisou_schema: 1 },
      { updated_at: '2026-01-01T00:00:00Z', kaisou_count: 1, kaisou_schema: 1.9 },
      { updated_at: '2026-01-01T00:00:00Z', kaisou_count: 1, kaisou_schema: 'bad' },
      { updated_at: '2026-01-01T00:00:00Z', kaisou_count: 1, kaisou_schema: '' },
      { updated_at: '2026-01-01T00:00:00Z', kaisou_count: 1, kaisou_schema: null },
      { updated_at: '2026-01-01T00:00:00Z', kaisou_count: 1, kaisou_schema: NaN },
      { updated_at: '2026-01-01T00:00:00Z', kaisou_count: 1, kaisou_schema: Infinity },
      { updated_at: '2026-01-01T00:00:00Z', kaisou_count: 1, kaisou_schema: 'Infinity' },
      { updated_at: '2026-01-01T00:00:00Z', kaisou_count: 1, kaisou_schema: -Infinity },
    ]
    cases.forEach(meta => {
      const s = makeState()
      if (meta === undefined) {
        delete s.config.plugin['poi-plugin-leveling-plan'].kaisouMeta
      } else {
        s.config.plugin['poi-plugin-leveling-plan'].kaisouMeta = meta
      }
      assert.equal(kaisouMaterialsSelector(s), null)
    })

    // Numeric string '2' passes gate
    const strSchemaState = makeState()
    strSchemaState.config.plugin['poi-plugin-leveling-plan'].kaisouMeta.kaisou_schema = '2'
    assert.ok(kaisouMaterialsSelector(strSchemaState) !== null)

    // Missing config entirely
    assert.equal(kaisouMaterialsSelector({}), null)
  })

  it('projects equipInventorySelector with two-level memoization and conservative consumable predicate', () => {
    const state1 = makeState({
      info: {
        ships: {
          2: { api_id: 2, api_ship_id: 11, api_lv: 10, api_hp: [10, 15], api_slot: [20, 5, -1, 0], api_slot_ex: 100 },
          1: { api_id: 1, api_ship_id: 12, api_lv: 10, api_slot: [5, 3], api_slot_ex: -1 },
        },
        equips: {
          3: { api_id: 3, api_slotitem_id: 129, api_level: 10, api_locked: 1 }, // equipped + locked
          5: { api_id: 5, api_slotitem_id: 129, api_level: 4, api_locked: 0 }, // equipped only
          20: { api_id: 20, api_slotitem_id: 129, api_level: '10', api_locked: 0 }, // equipped (string level)
          100: { api_id: 100, api_slotitem_id: 129, api_level: 8, api_locked: 0 }, // ex-slot equipped
          201: { api_id: 201, api_slotitem_id: 129, api_level: 10, api_locked: 1 }, // locked only
          202: { api_id: 202, api_slotitem_id: 129, api_level: '10', api_locked: 0 }, // consumable!
          203: { api_id: 203, api_slotitem_id: 129, api_level: undefined, api_locked: 0 }, // consumable -> level 0
          204: { api_id: 204, api_slotitem_id: 0, api_level: 5, api_locked: 0 }, // invalid masterId
          205: null,
        },
      },
    })

    assert.equal(IS_CONSUMABLE_EQUIP({ api_locked: 0 }, false), true)
    assert.equal(IS_CONSUMABLE_EQUIP({ api_locked: 1 }, false), false)
    assert.equal(IS_CONSUMABLE_EQUIP({ api_locked: '1' }, false), false)
    assert.equal(IS_CONSUMABLE_EQUIP({ api_locked: 0 }, true), false)
    assert.equal(equippedSignatureSelector(state1), '3,5,20,100')

    const inv1 = equipInventorySelector(state1)
    assert.deepEqual(inv1, {
      129: {
        levels: [10, 0],
        equippedCount: 4,
        lockedCount: 2,
      },
    })

    // Deterministic signature sorting even when ship object key order changes
    const reorderedShipsState = {
      ...state1,
      info: {
        ...state1.info,
        ships: {
          1: { api_id: 1, api_ship_id: 12, api_lv: 10, api_slot: [5, 3], api_slot_ex: -1 },
          2: { api_id: 2, api_ship_id: 11, api_lv: 10, api_hp: [15, 15], api_slot: [20, 5, -1, 0], api_slot_ex: 100 },
        },
      },
    }
    assert.equal(equippedSignatureSelector(reorderedShipsState), '3,5,20,100')
    assert.strictEqual(equipInventorySelector(reorderedShipsState), inv1)

    // Changing ship equipped slots invalidates inventory immediately
    const movedEquipState = {
      ...state1,
      info: {
        ...state1.info,
        ships: {
          ...state1.info.ships,
          1: { api_id: 1, api_ship_id: 12, api_lv: 10, api_slot: [5], api_slot_ex: -1 },
        },
      },
    }
    const inv2 = equipInventorySelector(movedEquipState)
    assert.notStrictEqual(inv2, inv1)
    assert.equal(inv2[129].equippedCount, 3)

    // Missing info.ships / info.equips degrades safely and keeps stable EMPTY_OBJECT ref even when sig changes
    const missingRefA = equipInventorySelector({ info: { ships: { 1: { api_id: 1, api_slot: [5] } } } })
    const missingRefB = equipInventorySelector({ info: { ships: { 1: { api_id: 1, api_slot: [5, 10] } } } })
    assert.deepEqual(missingRefA, {})
    assert.strictEqual(missingRefA, missingRefB)
    assert.strictEqual(equipInventorySelector({}), missingRefA)

    // api_id fallback to object key & explicit equipped + locked overlap counting
    const keyFallbackInv = equipInventorySelector({
      info: {
        ships: {
          1: { api_id: 1, api_slot: [77], api_slot_ex: 88 },
        },
        equips: {
          77: { api_slotitem_id: 30, api_level: 6, api_locked: 1 }, // missing api_id -> key '77', equipped + locked
          88: { api_id: null, api_slotitem_id: 30, api_level: 4, api_locked: 0 }, // null api_id -> key '88', ex-slot equipped
          89: { api_slotitem_id: 30, api_level: 2, api_locked: 0 }, // consumable
        },
      },
    })
    assert.deepEqual(keyFallbackInv, {
      30: {
        levels: [2],
        equippedCount: 2,
        lockedCount: 1,
      },
    })
  })

  it('tracks equipment-only edges in remodelCostsSummarySelector and dockRemodelableShipsSelector without adding info.equips dependency', () => {
    const state1 = makeState()
    state1.config.plugin['poi-plugin-leveling-plan'].plans = {
      pEquip1: {
        id: 'pEquip1',
        type: 'normal',
        shipId: 1001,
        shipMasterId: 201,
        startLevel: 30,
        targetLevel: 70,
        maps: ['74'],
        completed: false,
        createdAt: 10,
      },
      pEquip2: {
        id: 'pEquip2',
        type: 'normal',
        shipId: 1002,
        shipMasterId: 11,
        startLevel: 10,
        targetLevel: 20,
        maps: ['74'],
        completed: false,
        createdAt: 20,
      },
    }
    state1.config.plugin['poi-plugin-leveling-plan'].kaisouMaterials = {
      11: { ammo: 0, steel: 0, consumable: [], equipment: [[129, 1, 10]] },
      201: { ammo: 0, steel: 0, consumable: [], equipment: [[129, 1, 4]] },
    }

    const summary1 = remodelCostsSummarySelector(state1)
    assert.equal(summary1.hasAnyCost, true)
    assert.deepEqual(summary1.totalCost.equipment, [
      { id: 129, count: 1, stars: 10 },
      { id: 129, count: 1, stars: 4 },
    ])

    const dock1 = dockRemodelableShipsSelector(state1)
    const fubuki = dock1.find(s => s.shipId === 1002)
    assert.equal(fubuki.hasAnyRareMaterial, true)
    assert.equal(fubuki.status, 'upcoming')

    // Changing info.equips must NOT invalidate either memoized selector
    const stateWithEquips = {
      ...state1,
      info: {
        ...state1.info,
        equips: {
          1: { api_id: 1, api_slotitem_id: 129, api_level: 10, api_locked: 0 },
        },
      },
    }
    assert.strictEqual(remodelCostsSummarySelector(stateWithEquips), summary1)
    assert.strictEqual(dockRemodelableShipsSelector(stateWithEquips), dock1)
  })

  it('filters activePlanByShipIdSelector edge cases, normalizes shipId, and prevents prototype pollution', () => {
    const baseState = {
      const: {
        $ships: {
          11: { api_id: 11, api_name: '吹雪', api_aftershipid: '201', api_afterlv: 20, api_stype: 2 },
          201: { api_id: 201, api_name: '吹雪改', api_aftershipid: '0', api_afterlv: 0, api_stype: 2 },
          99: { api_id: 99, api_name: 'Other', api_aftershipid: '0', api_afterlv: 0, api_stype: 2 },
        },
        $shipTypes: { 2: { api_name: '駆逐艦' } },
      },
      info: {
        ships: {
          1: { api_id: 1, api_ship_id: 201, api_lv: 25, api_exp: [30000] },
          2: { api_id: 2, api_ship_id: 11, api_lv: 10, api_exp: [4500] },
          42: { api_id: 42, api_ship_id: 11, api_lv: 12, api_exp: [5500] },
        },
      },
      config: {
        plugin: {
          'poi-plugin-leveling-plan': {
            plans: {
              badNull: null,
              badArr: [],
              noId: { type: 'normal', shipId: 42, shipMasterId: 11, targetLevel: 99, completed: false },
              noShipId: { id: 'noShipId', type: 'normal', shipId: null, shipMasterId: 11, targetLevel: 50, completed: false },
              pCompletedHigh: { id: 'pCompletedHigh', type: 'normal', shipId: 1, shipMasterId: 11, targetLevel: 99, completed: true, createdAt: 10 },
              pFarmingWithShipId: { id: 'pFarmingWithShipId', type: 'farming', shipId: 1, shipMasterId: 11, targetLevel: 99, completed: false, createdAt: 11 },
              pMismatch: { id: 'pMismatch', type: 'normal', shipId: 2, shipMasterId: 99, targetLevel: 80, completed: false, createdAt: 12 },
              // Leading-zero string shipId normalized to numeric key 42
              pLeadingZero: { id: 'pLeadingZero', type: 'normal', shipId: '042', shipMasterId: 11, targetLevel: 60, completed: false, createdAt: 1 },
              // High target inserted first (reverse order) + remodeled chain match (plan 11 vs dock 201)
              pHighFirst: { id: 'pHighFirst', type: 'normal', shipId: 1, shipMasterId: 11, targetLevel: 70, completed: false, createdAt: 10, updatedAt: 200 },
              pLowAfter: { id: 'pLowAfter', type: 'normal', shipId: 1, shipMasterId: 11, targetLevel: 50, completed: false, createdAt: 999 },
              pSameTargetOlder: { id: 'pSameTargetOlder', type: 'normal', shipId: 1, shipMasterId: 11, targetLevel: 70, completed: false, createdAt: 500 },
              pSameTargetNewest: { id: 'pSameTargetNewest', type: 'normal', shipId: 1, shipMasterId: 11, targetLevel: 70, completed: false, createdAt: 50, updatedAt: 600 },
              pSameTsB: { id: 'b-tie', type: 'normal', shipId: 42, shipMasterId: 11, targetLevel: 60, completed: false, createdAt: 50, updatedAt: 50 },
              pSameTsA: { id: 'a-tie', type: 'normal', shipId: 42, shipMasterId: 11, targetLevel: 60, completed: false, createdAt: 50, updatedAt: 50 },
            },
          },
        },
      },
    }

    const map1 = activePlanByShipIdSelector(baseState)
    assert.deepEqual(Object.keys(map1).sort(), ['1', '42'])
    assert.equal(map1[1].id, 'pSameTargetNewest')
    assert.equal(map1[2], undefined)
    assert.equal(map1[42].id, 'a-tie')

    // Mutating only api_lv / api_exp yields equivalent contents
    const expChangedState = {
      ...baseState,
      info: {
        ...baseState.info,
        ships: {
          ...baseState.info.ships,
          1: { api_id: 1, api_ship_id: 201, api_lv: 26, api_exp: [33000], api_nowhp: 10 },
        },
      },
    }
    const map2 = activePlanByShipIdSelector(expChangedState)
    assert.deepEqual(map2, map1)

    // Unloaded $ships with __proto__ / constructor shipId must not pollute returned map
    const protoState = {
      const: { $ships: {}, $shipTypes: {} },
      info: { ships: {} },
      config: {
        plugin: {
          'poi-plugin-leveling-plan': {
            plans: {
              pProto: { id: 'pProto', type: 'normal', shipId: '__proto__', shipMasterId: null, targetLevel: 70, completed: false },
              pCtor: { id: 'pCtor', type: 'normal', shipId: 'constructor', shipMasterId: null, targetLevel: 70, completed: false },
            },
          },
        },
      },
    }
    const protoMap = activePlanByShipIdSelector(protoState)
    assert.strictEqual(Object.getPrototypeOf(protoMap), Object.prototype)
    assert.deepEqual(Object.keys(protoMap), [])

    // Changing api_ship_id (remodel) recomputes selector
    const masterChangedState = {
      ...baseState,
      info: {
        ...baseState.info,
        ships: {
          ...baseState.info.ships,
          1: { api_id: 1, api_ship_id: 99, api_lv: 26, api_exp: [33000] },
        },
      },
    }
    const map3 = activePlanByShipIdSelector(masterChangedState)
    assert.notStrictEqual(map3, map1)
    assert.equal(map3[1], undefined)

    // Removing a ship also recomputes selector
    const removedShipState = {
      ...baseState,
      info: {
        ...baseState.info,
        ships: {
          2: baseState.info.ships[2],
        },
      },
    }
    const map4 = activePlanByShipIdSelector(removedShipState)
    assert.notStrictEqual(map4, map1)
    assert.equal(map4[1], undefined)
  })
})
