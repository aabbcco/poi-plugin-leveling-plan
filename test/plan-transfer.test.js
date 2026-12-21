const { describe, it, beforeEach, afterEach } = require('node:test')
const assert = require('node:assert/strict')
const { resetWindow, mockModule, resetMocks, loadDist, clearDistCache } = require('./test-helper')

describe('plan-transfer utilities', () => {
  beforeEach(() => {
    resetWindow()
    clearDistCache()
    mockModule('views/utils/selectors', {
      constSelector: state => state.const || {},
      shipsSelector: state => state.info?.ships || {},
    })
  })

  afterEach(() => {
    resetMocks()
  })

  const $ships = {
    11: { api_id: 11, api_name: '吹雪', api_aftershipid: '201', api_afterlv: 20 },
    201: { api_id: 201, api_name: '吹雪改', api_aftershipid: '426', api_afterlv: 70 },
    426: { api_id: 426, api_name: '吹雪改二', api_aftershipid: '0', api_afterlv: 0 },
    15: { api_id: 15, api_name: '白雪', api_aftershipid: '0', api_afterlv: 0 },
    10: { api_id: 10, api_name: '島風', api_aftershipid: '0', api_afterlv: 0 },
  }

  const shipUniqueMap = {
    11: 11,
    201: 11,
    426: 11,
    15: 15,
    10: 10,
  }

  it('formats export filename with zero-padded local date', () => {
    const { buildExportFilename } = loadDist('utils/plan-transfer', { fresh: true })
    assert.equal(buildExportFilename(new Date(2026, 0, 5)), 'leveling-plan-2026-01-05.json')
    assert.equal(buildExportFilename(new Date(2026, 11, 21)), 'leveling-plan-2026-12-21.json')
  })

  it('filters export payload by scope, enriches live shipMasterId/shipName, and sorts deterministically', () => {
    const {
      EXPORT_FORMAT,
      EXPORT_VERSION,
      buildExportPayload,
      serializeExportPayload,
    } = loadDist('utils/plan-transfer', { fresh: true })

    const plans = {
      pActive: {
        id: 'pActive',
        type: 'normal',
        shipId: 101,
        shipMasterId: 11,
        startLevel: 10,
        targetLevel: 70,
        maps: ['53', '53', 74],
        completed: false,
        completedAt: null,
        createdAt: 300,
        updatedAt: 310,
      },
      pDone: {
        id: 'pDone',
        type: 'normal',
        shipId: 102,
        shipMasterId: 15,
        startLevel: 1,
        targetLevel: 20,
        maps: ['15'],
        completed: true,
        completedAt: 250,
        createdAt: 200,
        updatedAt: 250,
      },
      pFarmSingle: {
        id: 'pFarmSingle',
        type: 'farming',
        shipMasterId: 11,
        targetLevel: 50,
        maps: ['71'],
        createdAt: 400,
        updatedAt: 400,
      },
      pFarmMulti: {
        id: 'pFarmMulti',
        type: 'farming',
        targets: [
          { shipMasterId: 11, targetLevel: 70 },
          { shipMasterId: 10, targetLevel: 30 },
        ],
        maps: ['52'],
        createdAt: 400,
        updatedAt: 400,
      },
    }

    const ourShips = {
      101: { api_id: 101, api_ship_id: 201, api_lv: 35 }, // remodeled from 11 -> 201
      102: { api_id: 102, api_ship_id: 15, api_lv: 20 },
    }

    const allPayload = buildExportPayload(plans, {
      ourShips,
      $ships,
      shipUniqueMap,
      exportedAt: '2026-12-21T00:00:00.000Z',
    })
    assert.equal(allPayload.format, EXPORT_FORMAT)
    assert.equal(allPayload.version, EXPORT_VERSION)
    assert.equal(allPayload.exportedAt, '2026-12-21T00:00:00.000Z')
    assert.deepEqual(allPayload.plans.map(p => p.id), ['pFarmMulti', 'pFarmSingle', 'pActive', 'pDone'])

    const activeExport = allPayload.plans.find(p => p.id === 'pActive')
    assert.equal(activeExport.shipMasterId, 201)
    assert.equal(activeExport.shipName, '吹雪改')
    assert.deepEqual(activeExport.maps, ['53', '74'])

    const multiExport = allPayload.plans.find(p => p.id === 'pFarmMulti')
    assert.equal(multiExport.targets[0].shipName, '吹雪')
    assert.equal(multiExport.targets[1].shipName, '島風')

    const activeOnly = buildExportPayload(plans, {
      includeActive: true,
      includeCompleted: false,
      includeFarming: false,
      ourShips,
      $ships,
    })
    assert.deepEqual(activeOnly.plans.map(p => p.id), ['pActive'])

    const roundTrip = JSON.parse(serializeExportPayload(activeOnly))
    assert.equal(roundTrip.plans.length, 1)
    assert.equal(roundTrip.format, EXPORT_FORMAT)

    // Array input, non-object entries, and missing master name
    const fromArray = buildExportPayload([
      null,
      'bad',
      { id: 'u1', type: 'normal', shipId: 999, shipMasterId: 9999, startLevel: 1, targetLevel: 50, maps: ['15'], completed: false },
    ], { ourShips, $ships })
    assert.equal(fromArray.plans.length, 1)
    assert.equal('shipName' in fromArray.plans[0], false)
    assert.equal(fromArray.plans[0].completedAt, null)

    assert.deepEqual(buildExportPayload(null, { ourShips, $ships }).plans, [])
  })

  it('covers extractRawPlans shapes and numeric/field coercion matrix', () => {
    const { EXPORT_FORMAT, extractRawPlans, analyzeImportData } = loadDist('utils/plan-transfer', { fresh: true })

    // Empty / invalid JSON / primitive root JSON
    assert.equal(analyzeImportData('   ').empty, true)
    assert.equal(analyzeImportData(null).empty, true)
    assert.equal(analyzeImportData('{not json').errorKey, 'Invalid JSON format')
    for (const primitive of ['"hello"', '123', 'null', 'true']) {
      assert.equal(analyzeImportData(primitive).errorKey, 'Invalid import format', `root ${primitive}`)
      assert.deepEqual(extractRawPlans(JSON.parse(primitive)), { ok: false, errorKey: 'Invalid import format' })
    }

    // Wrapped v1 edge cases
    assert.equal(
      analyzeImportData(JSON.stringify({ format: EXPORT_FORMAT, version: 0, plans: [] })).errorKey,
      'Unsupported export format version',
    )
    assert.equal(
      analyzeImportData(JSON.stringify({ format: EXPORT_FORMAT, version: 99, plans: [] })).errorKey,
      'Unsupported export format version',
    )
    assert.equal(
      analyzeImportData(JSON.stringify({ format: EXPORT_FORMAT, version: '1', plans: [] })).errorKey,
      'Unsupported export format version',
    )
    assert.equal(
      analyzeImportData(JSON.stringify({ format: EXPORT_FORMAT, version: 1, plans: 'bad' })).errorKey,
      'Invalid import format',
    )
    assert.equal(
      analyzeImportData(JSON.stringify({ format: EXPORT_FORMAT, version: 1, plans: [] })).errorKey,
      'No plans found in import data',
    )

    // Unwrapped { plans: ... } shapes and empty / unrecognized dicts
    assert.equal(extractRawPlans({ plans: [{ id: 'a' }] }).ok, true)
    assert.deepEqual(
      extractRawPlans({ plans: { k1: { targetLevel: 50 }, k2: { id: 'inner', targetLevel: 60 } } }),
      {
        ok: true,
        plans: [
          { targetLevel: 50, id: 'k1' },
          { id: 'inner', targetLevel: 60 },
        ],
      },
    )
    assert.equal(analyzeImportData(JSON.stringify({ plans: 123 })).errorKey, 'Invalid import format')
    assert.equal(analyzeImportData(JSON.stringify({})).errorKey, 'No plans found in import data')
    assert.equal(analyzeImportData(JSON.stringify({ foo: 'bar' })).errorKey, 'Unrecognized import format')

    // Non-object array entries -> Invalid plan entry
    const badEntries = analyzeImportData(JSON.stringify([null, 'str', 42]), { $ships, shipUniqueMap })
    assert.equal(badEntries.valid, true)
    assert.equal(badEntries.counts.invalid, 3)
    assert.equal(badEntries.items[0].status, 'invalid')
    assert.equal(badEntries.items[0].reasonKey, 'Invalid plan entry')

    // Raw array with numeric string coercion matrix
    const coercionRes = analyzeImportData(JSON.stringify([
      { id: 'strOk', type: 'normal', shipId: ' 42 ', shipMasterId: ' 11 ', startLevel: ' 10 ', targetLevel: ' 70 ', maps: ['71', 74, ' 74 ', '', null] },
      { id: 'strZero', type: 'normal', shipId: '0', shipMasterId: 11, targetLevel: 70, maps: ['71'] },
      { id: 'strNeg', type: 'normal', shipId: '-5', shipMasterId: 11, targetLevel: 70, maps: ['71'] },
      { id: 'strMix', type: 'normal', shipId: '12abc', shipMasterId: 11, targetLevel: 70, maps: ['71'] },
      { id: 'floatLv', type: 'normal', shipId: 10, shipMasterId: 11, targetLevel: 50.5, maps: ['71'] },
      { id: 'boolId', type: 'normal', shipId: true, shipMasterId: 11, targetLevel: 50, maps: ['71'] },
      { id: 'startBadHigh', type: 'normal', shipId: 10, shipMasterId: 11, startLevel: 999, targetLevel: 70, maps: ['71'] },
      { id: 'startBadStr', type: 'normal', shipId: 10, shipMasterId: 11, startLevel: 'bad', targetLevel: 70, maps: ['71'] },
      { id: 'noStart', type: 'normal', shipId: 101, shipMasterId: 11, targetLevel: 70, maps: ['53'] },
      { id: 'emptyStart', type: 'normal', shipId: 102, shipMasterId: 11, startLevel: '', targetLevel: 70, maps: ['53'], completed: true, completedAt: 12345 },
      { id: 'nullStart', type: 'normal', shipId: 103, shipMasterId: 11, startLevel: null, targetLevel: 70, maps: ['53'], completed: true, completedAt: -1 },
      { id: 'missingMaps', type: 'normal', shipId: 101, shipMasterId: 11, shipName: '吹雪', targetLevel: 70, maps: [] },
    ]), { $ships, shipUniqueMap })

    assert.equal(coercionRes.valid, true)
    assert.equal(coercionRes.dockLoaded, false)
    assert.equal(coercionRes.counts.importable, 4)
    assert.equal(coercionRes.counts.invalid, 8)
    assert.equal('remapped' in coercionRes.counts, false)

    const strOk = coercionRes.toImport.find(p => p.id === 'strOk')
    assert.equal(strOk.shipId, 42)
    assert.equal(strOk.shipMasterId, 11)
    assert.equal(strOk.startLevel, 10)
    assert.equal(strOk.targetLevel, 70)
    assert.deepEqual(strOk.maps, ['71', '74'])

    // Omitted startLevel defaults to 1 when dock is unloaded
    assert.equal(coercionRes.toImport.find(p => p.id === 'noStart').startLevel, 1)
    const emptyStart = coercionRes.toImport.find(p => p.id === 'emptyStart')
    assert.equal(emptyStart.startLevel, 1)
    assert.equal(emptyStart.completed, true)
    assert.equal(emptyStart.completedAt, 12345)
    assert.equal(coercionRes.toImport.find(p => p.id === 'nullStart').completedAt, null)

    const missingMapsItem = coercionRes.items[11]
    assert.equal(missingMapsItem.status, 'invalid')
    assert.equal(missingMapsItem.reasonKey, 'Missing maps')

    for (const badIdx of [1, 2, 3, 4, 5, 6, 7]) {
      assert.equal(coercionRes.items[badIdx].status, 'invalid')
      assert.equal(coercionRes.items[badIdx].reasonKey, 'Invalid plan fields')
    }

    // Raw Poi config dict without inner id field
    const dictRes = analyzeImportData(JSON.stringify({
      dictPlan1: { type: 'normal', shipId: 101, shipMasterId: 11, targetLevel: 70, maps: ['53'] },
      badMaps: { type: 'normal', shipId: 101, shipMasterId: 11, targetLevel: 70, maps: [] },
      badLevel: { type: 'normal', shipId: 101, shipMasterId: 11, targetLevel: 999, maps: ['53'] },
    }), { $ships, shipUniqueMap })
    assert.equal(dictRes.valid, true)
    assert.equal(dictRes.dockLoaded, false)
    assert.equal(dictRes.counts.importable, 1)
    assert.equal(dictRes.counts.invalid, 2)
    assert.equal(dictRes.toImport[0].id, 'dictPlan1')
    assert.equal(dictRes.toImport[0].shipId, 101)
  })

  it('enforces P1/P2 fixes: real string shipUniqueMap, chain consistency across selectors/export, offline master validation, schema hardening, and null guards', () => {
    const { buildExportPayload, analyzeImportData } = loadDist('utils/plan-transfer', { fresh: true })
    const {
      shipUniqueMapSelector,
      allPlanDetailsSelector,
      activePlanShipIdMapSelector,
      orphanPlansSelector,
      farmingPlanDetailsSelector,
      normalPlansArraySelector,
    } = loadDist('utils/selectors', { fresh: true })
    const configHelper = loadDist('utils/config-helper', { fresh: true })

    // Use real shipUniqueMapSelector (produces string values like '11')
    const baseState = {
      const: { $ships },
      info: {
        ships: {
          10: { api_id: 10, api_ship_id: 15, api_lv: 5, api_exp: [1000, 0, 0] }, // Shirayuki (#10 collides with Fubuki plan!)
          20: { api_id: 20, api_ship_id: 201, api_lv: 80, api_exp: [383000, 0, 0] }, // Fubuki Kai Lv.80
        },
      },
      config: { plugin: { 'poi-plugin-leveling-plan': { plans: {} } } },
    }
    const realUniqueMap = shipUniqueMapSelector(baseState)
    assert.equal(typeof realUniqueMap[201], 'string')

    // P2-2: imported farming plan shipMasterId must be numeric even with string shipUniqueMap
    const farmImport = analyzeImportData(JSON.stringify([
      { id: 'fStr', type: 'farming', shipMasterId: 201, targetLevel: 70, maps: ['71'] },
      { id: 'fStrMulti', type: 'farming', targets: [{ shipMasterId: 426, targetLevel: 70 }], maps: ['53'] },
    ]), { $ships, shipUniqueMap: realUniqueMap })
    assert.equal(farmImport.counts.importable, 2)
    assert.strictEqual(farmImport.toImport[0].shipMasterId, 11)
    assert.strictEqual(farmImport.toImport[1].targets[0].shipMasterId, 11)

    // P1-2 (first half): masterLoaded=true & dockLoaded=false rejects unknown masterId while allowing valid backup restore
    const offlineMasterCheck = analyzeImportData(JSON.stringify([
      { id: 'okOffline', type: 'normal', shipId: 10, shipMasterId: 11, targetLevel: 70, maps: ['53'] },
      { id: 'badMasterOffline', type: 'normal', shipId: 10, shipMasterId: 9999, targetLevel: 70, maps: ['53'] },
    ]), { ourShips: {}, $ships, shipUniqueMap: realUniqueMap })
    assert.equal(offlineMasterCheck.counts.importable, 1)
    assert.equal(offlineMasterCheck.counts.unmatched, 1)
    assert.equal(offlineMasterCheck.items[1].reasonKey, 'Ship master data not found')

    // P2-1: invalid maps, non-boolean completed, unknown type, non-array targets, forbidden id;
    // targetLevel <= owned.api_lv IS still allowed for older backup restoration
    const schemaCheck = analyzeImportData(JSON.stringify([
      { id: 'badMap', type: 'normal', shipId: 20, shipMasterId: 11, targetLevel: 70, maps: ['foo'] },
      { id: 'badMapNum', type: 'normal', shipId: 20, shipMasterId: 11, targetLevel: 70, maps: [999] },
      { id: 'badCompleted', type: 'normal', shipId: 20, shipMasterId: 11, targetLevel: 70, maps: ['53'], completed: 'false' },
      { id: 'badType', type: 'weird', shipId: 20, shipMasterId: 11, targetLevel: 70, maps: ['53'] },
      { id: 'badTargets', type: 'farming', targets: { 11: 70 }, shipMasterId: 11, targetLevel: 70, maps: ['71'] },
      { id: '__proto__', type: 'normal', shipId: 20, shipMasterId: 11, targetLevel: 70, maps: ['53'] },
      { id: 'leveledPast', type: 'normal', shipId: 20, shipMasterId: 11, startLevel: 1, targetLevel: 50, maps: ['53'], completed: false },
    ]), { ourShips: baseState.info.ships, $ships, shipUniqueMap: realUniqueMap })
    assert.equal(schemaCheck.counts.importable, 1)
    assert.equal(schemaCheck.toImport[0].id, 'leveledPast')
    assert.equal(schemaCheck.counts.invalid, 6)
    assert.equal(schemaCheck.items[0].reasonKey, 'Invalid maps')
    assert.equal(schemaCheck.items[1].reasonKey, 'Invalid maps')
    assert.equal(schemaCheck.items[2].reasonKey, 'Invalid plan fields')
    assert.equal(schemaCheck.items[3].reasonKey, 'Invalid plan fields')
    assert.equal(schemaCheck.items[4].reasonKey, 'Invalid targets')
    assert.equal(schemaCheck.items[5].reasonKey, 'Invalid plan fields')

    // P1-1 + P2-6 + P2-7 end-to-end: cross-account mismatch, null plans, malformed farming targets, remodeled farming ID
    const mixedState = {
      ...baseState,
      config: {
        plugin: {
          'poi-plugin-leveling-plan': {
            plans: {
              mismatch: { id: 'mismatch', type: 'normal', shipId: 10, shipMasterId: 11, targetLevel: 70, maps: ['53'], completed: false, createdAt: 300 },
              nullPlan: null,
              remodeledFarm: { id: 'remodeledFarm', type: 'farming', shipMasterId: 201, targetLevel: 90, maps: ['71'], createdAt: 200 },
              partialBadFarm: { id: 'partialBadFarm', type: 'farming', targets: [null, { shipMasterId: 11, targetLevel: 70 }, { shipMasterId: 9999, targetLevel: 50 }], maps: ['71'], createdAt: 100 },
            },
          },
        },
      },
    }
    assert.equal(normalPlansArraySelector(mixedState).length, 1)
    const details = allPlanDetailsSelector(mixedState)
    assert.equal(details.length, 1)
    assert.equal(details[0].shipNotFound, true)
    assert.equal(details[0].reasonKey, 'Ship does not match dock')
    assert.equal(activePlanShipIdMapSelector(mixedState)[10], undefined)

    const orphans = orphanPlansSelector(mixedState)
    assert.deepEqual(orphans.orphanPlans.map(p => p.id), ['mismatch', 'partialBadFarm'])
    assert.equal(orphans.orphanPlans[0].reasonKey, 'Ship does not match dock')

    // Remodeled farming ID 201 resolves to chain root 11 and finds owned Fubuki Kai (#20)
    const farmDetails = farmingPlanDetailsSelector(mixedState)
    const remodeledDetail = farmDetails.find(f => f.id === 'remodeledFarm')
    assert.equal(remodeledDetail.targets[0].shipMasterId, 11)
    assert.equal(remodeledDetail.targets[0].totalInstancesOwned, 1)

    // Export preserves original shipMasterId for mismatched plan and skips null target entries
    const exported = buildExportPayload(mixedState.config.plugin['poi-plugin-leveling-plan'].plans, {
      ourShips: mixedState.info.ships,
      $ships,
      shipUniqueMap: realUniqueMap,
    })
    const exportedMismatch = exported.plans.find(p => p.id === 'mismatch')
    assert.equal(exportedMismatch.shipMasterId, 11)
    assert.equal(exportedMismatch.shipName, '吹雪')
    const exportedPartial = exported.plans.find(p => p.id === 'partialBadFarm')
    assert.equal(exportedPartial.targets.length, 2)

    // analyzeImportData does not crash on corrupt existing farming targets
    assert.equal(analyzeImportData(JSON.stringify([
      { id: 'okNew', type: 'farming', shipMasterId: 15, targetLevel: 20, maps: ['71'] },
    ]), {
      existingPlans: mixedState.config.plugin['poi-plugin-leveling-plan'].plans,
      ourShips: mixedState.info.ships,
      $ships,
      shipUniqueMap: realUniqueMap,
    }).counts.importable, 1)

    // P2-3: importPlans rejects empty replace, forbidden IDs, and deduplicates duplicate IDs
    configHelper.importPlans([
      { id: 'keepSafe', type: 'normal', shipId: 20, shipMasterId: 201, targetLevel: 90, maps: ['53'] },
    ], 'replace')
    assert.equal(configHelper.importPlans([], 'replace'), 0)
    assert.equal(configHelper.importPlans([{ id: '__proto__', maps: ['53'] }, { id: 'constructor', maps: ['53'] }], 'replace'), 0)
    assert.ok(window.config.get(configHelper.KEY_PLANS).keepSafe)
    assert.equal(configHelper.importPlans([
      { id: 'dupId', type: 'normal', shipId: 20, shipMasterId: 201, targetLevel: 90, maps: ['53'] },
      { id: 'dupId', type: 'normal', shipId: 20, shipMasterId: 201, targetLevel: 95, maps: ['53'] },
    ], 'merge'), 1)
    assert.equal(window.config.get(configHelper.KEY_PLANS).dupId.targetLevel, 95)
  })

  it('marks abnormal/cross-account ships as unmatched or invalid without remapping', () => {
    const { analyzeImportData } = loadDist('utils/plan-transfer', { fresh: true })

    const ourShips = {
      10: { api_id: 10, api_ship_id: 201, api_lv: 30, api_locked: 1 }, // Fubuki Kai #10 (remodeled from 11)
      20: { api_id: 20, api_ship_id: 11, api_lv: 12, api_locked: 1 },  // Fubuki #20 (same chain!)
      99: { api_id: 99, api_ship_id: 15, api_lv: 5, api_locked: 1 },   // Shirayuki (cross-account collision with Fubuki #99)
      77: { api_id: 77, api_ship_id: 9999, api_lv: 18, api_locked: 0 }, // Unknown master ship ID
    }

    const payload = {
      format: 'poi-plugin-leveling-plan',
      version: 1,
      plans: [
        // In-account exact match with remodel progression (11 -> live 201), omitted startLevel -> api_lv (30)
        { id: 'exact', type: 'normal', shipId: 10, shipMasterId: 11, targetLevel: 70, maps: ['53'] },
        // Missing shipId in dock even though Fubuki #10 and #20 are owned -> unmatched
        { id: 'missingSameChain', type: 'normal', shipId: 500, shipMasterId: 11, targetLevel: 70, maps: ['53'] },
        // Cross-account shipId collision: #99 exists in dock but belongs to Shirayuki (15), not Fubuki (11) -> unmatched
        { id: 'collide', type: 'normal', shipId: 99, shipMasterId: 11, targetLevel: 70, maps: ['71'] },
        // Same shipId + same unknown master ID (9999) when masterLoaded === true -> unmatched ('Ship master data not found')
        { id: 'missingMaster', type: 'normal', shipId: 77, shipMasterId: 9999, targetLevel: 50, maps: ['74'] },
        // Missing/invalid shipId on normal plan when dockLoaded === true -> invalid
        { id: 'invalidShipId', type: 'normal', shipId: null, shipMasterId: 11, targetLevel: 50, maps: ['15'] },
        { id: 'invalidShipIdZero', type: 'normal', shipId: 0, shipMasterId: 11, targetLevel: 50, maps: ['15'] },
        // Single-target farming referencing remodeled form 201 -> normalized to root 11
        { id: 'farm', type: 'farming', shipMasterId: 201, targetLevel: 70, maps: ['71'] },
      ],
    }

    const res = analyzeImportData(JSON.stringify(payload), {
      existingPlans: {},
      ourShips,
      $ships,
      shipUniqueMap,
      mode: 'merge',
    })

    assert.equal(res.valid, true)
    assert.equal(res.dockLoaded, true)
    assert.equal(res.counts.importable, 2)
    assert.equal(res.counts.normal, 1)
    assert.equal(res.counts.farming, 1)
    assert.equal(res.counts.unmatched, 3)
    assert.equal(res.counts.invalid, 2)
    assert.equal('remapped' in res.counts, false)

    const exact = res.toImport.find(p => p.id === 'exact')
    assert.equal(exact.shipId, 10)
    assert.equal(exact.shipMasterId, 201)
    assert.equal(exact.startLevel, 30)
    assert.equal('shipName' in exact, false)
    assert.equal(res.items[0].label, '吹雪改')

    assert.equal(res.items[1].status, 'unmatched')
    assert.equal(res.items[1].reasonKey, 'Ship not found in dock')

    assert.equal(res.items[2].status, 'unmatched')
    assert.equal(res.items[2].reasonKey, 'Ship does not match dock')

    assert.equal(res.items[3].status, 'unmatched')
    assert.equal(res.items[3].reasonKey, 'Ship master data not found')

    assert.equal(res.items[4].status, 'invalid')
    assert.equal(res.items[4].reasonKey, 'Invalid plan fields')
    assert.equal(res.items[5].status, 'invalid')
    assert.equal(res.items[5].reasonKey, 'Invalid plan fields')

    const farm = res.toImport.find(p => p.id === 'farm')
    assert.equal(farm.shipMasterId, 11)

    // Missing/invalid shipId when dockLoaded === false -> invalid
    const unloadedBadShip = analyzeImportData(JSON.stringify([
      { id: 'noShipId', type: 'normal', shipMasterId: 11, targetLevel: 70, maps: ['53'] },
    ]), { ourShips: {}, $ships, shipUniqueMap })
    assert.equal(unloadedBadShip.dockLoaded, false)
    assert.equal(unloadedBadShip.counts.invalid, 1)
    assert.equal(unloadedBadShip.items[0].reasonKey, 'Invalid plan fields')

    // masterLoaded === false: exact api_ship_id === rawShipMasterId succeeds, mismatch fails
    const noMasterRes = analyzeImportData(JSON.stringify([
      { id: 'matchRaw', type: 'normal', shipId: 10, shipMasterId: 201, targetLevel: 70, maps: ['53'] },
      { id: 'mismatchRaw', type: 'normal', shipId: 10, shipMasterId: 11, targetLevel: 70, maps: ['53'] },
    ]), { ourShips, $ships: {}, shipUniqueMap: {} })
    assert.equal(noMasterRes.counts.importable, 1)
    assert.equal(noMasterRes.counts.unmatched, 1)
    assert.equal(noMasterRes.toImport[0].id, 'matchRaw')
    assert.equal(noMasterRes.toImport[0].shipMasterId, 201)
    assert.equal(noMasterRes.items[1].status, 'unmatched')
    assert.equal(noMasterRes.items[1].reasonKey, 'Ship does not match dock')
  })

  it('normalizes multi-target farming imports, rejects invalid targets, and detects order-independent duplicates', () => {
    const { analyzeImportData } = loadDist('utils/plan-transfer', { fresh: true })

    const existingPlans = {
      fExisting: {
        id: 'fExisting',
        type: 'farming',
        targets: [
          { shipMasterId: 10, targetLevel: 30 },
          { shipMasterId: 11, targetLevel: 70 },
        ],
        maps: ['71', '52'],
      },
    }

    const incoming = [
      // Valid multi-target farming normalized via shipUniqueMap (201 -> 11, 426 -> 11)
      {
        id: 'fMultiOk',
        type: 'farming',
        targets: [
          { shipMasterId: 201, targetLevel: 50 },
          { shipMasterId: 15, targetLevel: 20 },
        ],
        maps: ['74'],
      },
      // Semantic duplicate of fExisting with reversed targets & maps
      {
        id: 'fMultiDup',
        type: 'farming',
        targets: [
          { shipMasterId: 426, targetLevel: 70 },
          { shipMasterId: 10, targetLevel: 30 },
        ],
        maps: ['52', '71'],
      },
      // Empty targets
      { id: 'fEmpty', type: 'farming', targets: [], maps: ['71'] },
      // Non-object target item
      { id: 'fNonObj', type: 'farming', targets: [null], maps: ['71'] },
      // Invalid shipMasterId / targetLevel / unknown ship in $ships
      { id: 'fBadId', type: 'farming', targets: [{ shipMasterId: 0, targetLevel: 50 }], maps: ['71'] },
      { id: 'fBadLv', type: 'farming', targets: [{ shipMasterId: 11, targetLevel: 999 }], maps: ['71'] },
      { id: 'fUnknown', type: 'farming', targets: [{ shipMasterId: 9999, shipName: '未知艦', targetLevel: 50 }], maps: ['71'] },
      // Single-target farming invalid
      { id: 'fSingleBad', type: 'farming', shipMasterId: 9999, targetLevel: 50, maps: ['71'] },
    ]

    const res = analyzeImportData(JSON.stringify(incoming), {
      existingPlans,
      ourShips: {},
      $ships,
      shipUniqueMap,
      mode: 'merge',
    })

    assert.equal(res.valid, true)
    assert.equal(res.counts.importable, 1)
    assert.equal(res.counts.farming, 1)
    assert.equal(res.counts.duplicates, 1)
    assert.equal(res.counts.invalid, 6)

    const ok = res.toImport[0]
    assert.equal(ok.id, 'fMultiOk')
    assert.deepEqual(ok.targets, [
      { shipMasterId: 11, targetLevel: 50 },
      { shipMasterId: 15, targetLevel: 20 },
    ])
    assert.equal(res.items[0].label, '吹雪 + 白雪')
    assert.equal(res.items[0].targetLabel, 'Lv.50 / Lv.20')

    assert.equal(res.items[1].status, 'duplicate')
    assert.equal(res.items[1].reasonKey, 'Duplicate skipped')

    assert.equal(res.items[2].reasonKey, 'Invalid targets')
    assert.equal(res.items[3].reasonKey, 'Invalid targets')
    assert.equal(res.items[4].reasonKey, 'Invalid target ship')
    assert.equal(res.items[5].reasonKey, 'Invalid target ship')
    assert.equal(res.items[6].reasonKey, 'Invalid target ship')
    assert.equal(res.items[6].label, '未知艦')
    assert.equal(res.items[7].reasonKey, 'Invalid target ship')
  })

  it('skips merge duplicates, deduplicates intra-batch entries, supports replace mode, and persists atomically', () => {
    const { analyzeImportData } = loadDist('utils/plan-transfer', { fresh: true })
    const configHelper = loadDist('utils/config-helper', { fresh: true })

    const existingPlans = {
      e1: { id: 'e1', type: 'normal', shipId: 10, shipMasterId: 201, startLevel: 10, targetLevel: 70, maps: ['53'], completed: false },
    }
    configHelper.importPlans(Object.values(existingPlans), 'replace')

    const ourShips = {
      10: { api_id: 10, api_ship_id: 201, api_lv: 30, api_locked: 1 },
      20: { api_id: 20, api_ship_id: 15, api_lv: 12, api_locked: 1 },
    }

    const incoming = [
      // Same semantic key as e1 (different id)
      { id: 'dupSemantic', type: 'normal', shipId: 10, shipMasterId: 201, targetLevel: 70, maps: ['53'], completed: false },
      // New plan
      { id: 'new1', type: 'normal', shipId: 20, shipMasterId: 15, targetLevel: 50, maps: ['71'], completed: false },
      // Intra-batch duplicate of new1
      { id: 'new1Dup', type: 'normal', shipId: 20, shipMasterId: 15, targetLevel: 50, maps: ['71'], completed: false },
    ]

    const mergeRes = analyzeImportData(JSON.stringify(incoming), {
      existingPlans,
      ourShips,
      $ships,
      shipUniqueMap,
      mode: 'merge',
    })
    assert.equal(mergeRes.counts.importable, 1)
    assert.equal(mergeRes.counts.duplicates, 2)

    assert.equal(configHelper.importPlans(mergeRes.toImport, 'merge'), 1)
    assert.deepEqual(Object.keys(window.config.get(configHelper.KEY_PLANS)).sort(), ['e1', 'new1'])

    const replaceRes = analyzeImportData(JSON.stringify(incoming), {
      existingPlans,
      ourShips,
      $ships,
      shipUniqueMap,
      mode: 'replace',
    })
    assert.equal(replaceRes.counts.importable, 2)
    assert.equal(replaceRes.counts.duplicates, 1)

    assert.equal(configHelper.importPlans(replaceRes.toImport, 'replace'), 2)
    assert.deepEqual(Object.keys(window.config.get(configHelper.KEY_PLANS)).sort(), ['dupSemantic', 'new1'])
  })

  it('detects orphan plans safely with findOrphanPlans/orphanPlansSelector and deletes atomically via deletePlans', () => {
    const { findOrphanPlans } = loadDist('utils/plan-helpers', { fresh: true })
    const { orphanPlansSelector } = loadDist('utils/selectors', { fresh: true })
    const configHelper = loadDist('utils/config-helper', { fresh: true })

    const plans = {
      okNormal: { id: 'okNormal', type: 'normal', shipId: 10, shipMasterId: 201, targetLevel: 70, maps: ['53'], completed: false, createdAt: 100 },
      missingActive: { id: 'missingActive', type: 'normal', shipId: 999, shipMasterId: 11, targetLevel: 70, maps: ['53'], completed: false, createdAt: 300 },
      missingDone: { id: 'missingDone', type: 'normal', shipId: 888, shipMasterId: 15, targetLevel: 20, maps: ['15'], completed: true, createdAt: 200 },
      missingMaster: { id: 'missingMaster', type: 'normal', shipId: 30, shipMasterId: 9999, targetLevel: 50, maps: ['71'], completed: false, createdAt: 250 },
      validFarmingZeroCopies: { id: 'validFarmingZeroCopies', type: 'farming', shipMasterId: 10, targetLevel: 50, maps: ['71'], createdAt: 150 },
      invalidFarming: { id: 'invalidFarming', type: 'farming', shipMasterId: 9999, targetLevel: 50, maps: ['71'], createdAt: 180 },
    }

    // Empty dock safety guard
    assert.deepEqual(findOrphanPlans(plans, {}, $ships), { dockLoaded: false, orphanPlans: [] })

    const ourShips = {
      10: { api_id: 10, api_ship_id: 201, api_lv: 30 },
      30: { api_id: 30, api_ship_id: 9999, api_lv: 10 },
    }

    const found = findOrphanPlans(plans, ourShips, $ships)
    assert.equal(found.dockLoaded, true)
    assert.deepEqual(
      found.orphanPlans.map(p => p.id),
      ['missingActive', 'missingMaster', 'missingDone', 'invalidFarming'],
    )
    assert.equal(found.orphanPlans[0].reasonKey, 'Ship not found in dock')
    assert.equal(found.orphanPlans[1].reasonKey, 'Ship master data not found')
    assert.equal(found.orphanPlans[2].completed, true)
    assert.equal(found.orphanPlans[3].type, 'farming')

    // Selector integration
    window.config.set(configHelper.KEY_PLANS, plans)
    const state = {
      config: window._configStore,
      const: { $ships },
      info: { ships: ourShips },
    }
    const selRes = orphanPlansSelector(state)
    assert.equal(selRes.dockLoaded, true)
    assert.equal(selRes.orphanPlans.length, 4)

    // Atomic batch delete
    assert.equal(configHelper.deletePlans([]), 0)
    assert.equal(configHelper.deletePlans(['missingActive', 'missingDone', 'nonExistent']), 2)
    const remaining = window.config.get(configHelper.KEY_PLANS)
    assert.equal(remaining.missingActive, undefined)
    assert.equal(remaining.missingDone, undefined)
    assert.ok(remaining.okNormal)
    assert.ok(remaining.validFarmingZeroCopies)
  })
})
