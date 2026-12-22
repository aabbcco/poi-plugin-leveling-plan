const { describe, it, beforeEach } = require('node:test')
const assert = require('node:assert/strict')
const { resetWindow, loadDist } = require('./test-helper')

resetWindow()

const {
  RESOURCE_INDEX,
  BLUEPRINT_ITEM_ID,
  RARE_CONSUMABLE_IDS,
  LEGACY_CONSUMABLE_ALIASES,
  MAX_EQUIP_STARS,
  KAISOU_SCHEMA_VERSION,
  isKaisouSchemaSupported,
  normalizeEquipLevel,
  normalizeEquipEntry,
  hasEquipmentInCost,
  hasAnyCost,
  hasRareMaterialInCost,
  hasBlueprintInCost,
  emptyCost,
  addCost,
  getShipMaterials,
  parseShipMaterials,
  getRemodelChainForShip,
  getRemodelLevelsForShip,
  buildRemodelIndex,
  getShipRemodelDetail,
  getShipRemodelCost,
  getShipFullRemodelTree,
  calcShortage,
  calcEquipShortageGroup,
  calcAllShortages,
} = loadDist('utils/kaisou-cost')
const { MAX_LEVEL } = loadDist('utils/constants')

const sample$Ships = {
  // 普通单线三阶段：吹雪(11) -> 吹雪改(201, Lv20) -> 吹雪改二(426, Lv70)
  11: { api_id: 11, api_name: '吹雪', api_aftershipid: '201', api_afterlv: 20 },
  201: { api_id: 201, api_name: '吹雪改', api_aftershipid: '426', api_afterlv: 70 },
  426: { api_id: 426, api_name: '吹雪改二', api_aftershipid: '0', api_afterlv: 0 },

  // 二元可逆循环改造：翔鶴(110) -> 翔鶴改(288) -> 翔鶴改二(461) <-> 翔鶴改二甲(466)
  110: { api_id: 110, api_name: '翔鶴', api_aftershipid: '288', api_afterlv: 30 },
  288: { api_id: 288, api_name: '翔鶴改', api_aftershipid: '461', api_afterlv: 80 },
  461: { api_id: 461, api_name: '翔鶴改二', api_aftershipid: '466', api_afterlv: 88 },
  466: { api_id: 466, api_name: '翔鶴改二甲', api_aftershipid: '461', api_afterlv: 88 },

  // 三元可逆循环改造：加賀(83) -> 加賀改(278) -> 加賀改二(698) -> 加賀改二戊(646) -> 加賀改二護(610) -> 加賀改二(698)
  83: { api_id: 83, api_name: '加賀', api_aftershipid: '278', api_afterlv: 30 },
  278: { api_id: 278, api_name: '加賀改', api_aftershipid: '698', api_afterlv: 82 },
  698: { api_id: 698, api_name: '加賀改二', api_aftershipid: '646', api_afterlv: 84 },
  646: { api_id: 646, api_name: '加賀改二戊', api_aftershipid: '610', api_afterlv: 84 },
  610: { api_id: 610, api_name: '加賀改二護', api_aftershipid: '698', api_afterlv: 82 },

  // 无入口纯三元循环改造：宗谷 特務艦(699) -> 灯台補給船(645) -> 南極観測船(650) -> 特務艦(699)
  699: { api_id: 699, api_name: '宗谷', api_aftershipid: '645', api_afterlv: 60 },
  645: { api_id: 645, api_name: '宗谷', api_aftershipid: '650', api_afterlv: 60 },
  650: { api_id: 650, api_name: '宗谷', api_aftershipid: '699', api_afterlv: 60 },

  // 跨舰种改名 + 不等等级二元可逆循环：大鯨(184) -> 龍鳳(185) -> 龍鳳改(318) -> 龍鳳改二戊(883, Lv88) <-> 龍鳳改二(888, Lv80)
  184: { api_id: 184, api_name: '大鯨', api_aftershipid: '185', api_afterlv: 25 },
  185: { api_id: 185, api_name: '龍鳳', api_aftershipid: '318', api_afterlv: 50 },
  318: { api_id: 318, api_name: '龍鳳改', api_aftershipid: '883', api_afterlv: 80 },
  883: { api_id: 883, api_name: '龍鳳改二戊', api_aftershipid: '888', api_afterlv: 88 },
  888: { api_id: 888, api_name: '龍鳳改二', api_aftershipid: '883', api_afterlv: 80 },

  // 6 形态 5 次改造超长单向链：千歳(102) -> 改(104) -> 甲(106) -> 航(108) -> 航改(291) -> 航改二(296)
  102: { api_id: 102, api_name: '千歳', api_aftershipid: '104', api_afterlv: 10 },
  104: { api_id: 104, api_name: '千歳改', api_aftershipid: '106', api_afterlv: 12 },
  106: { api_id: 106, api_name: '千歳甲', api_aftershipid: '108', api_afterlv: 15 },
  108: { api_id: 108, api_name: '千歳航', api_aftershipid: '291', api_afterlv: 35 },
  291: { api_id: 291, api_name: '千歳航改', api_aftershipid: '296', api_afterlv: 50 },
  296: { api_id: 296, api_name: '千歳航改二', api_aftershipid: '0', api_afterlv: 0 },

  // 改名再改回四阶段单向链：雪風(20) -> 雪風改(228) -> 丹陽(651) -> 雪風改二(656)
  20: { api_id: 20, api_name: '雪風', api_aftershipid: '228', api_afterlv: 20 },
  228: { api_id: 228, api_name: '雪風改', api_aftershipid: '651', api_afterlv: 71 },
  651: { api_id: 651, api_name: '丹陽', api_aftershipid: '656', api_afterlv: 88 },
  656: { api_id: 656, api_name: '雪風改二', api_aftershipid: '0', api_afterlv: 0 },

  // 循环入口双前驱（循环节点 ID 900/901 小于尾巴节点 ID 9500，确保 JS 遍历先访问循环节点）
  900: { api_id: 900, api_name: 'LoopEntryA', api_aftershipid: '901', api_afterlv: 80 },
  901: { api_id: 901, api_name: 'LoopEntryB', api_aftershipid: '900', api_afterlv: 80 },
  9500: { api_id: 9500, api_name: 'TailBase', api_aftershipid: '900', api_afterlv: 50 },

  // 超过 Lv99 才改造的特殊情况（验证不会额外塞入重复 99）
  9001: { api_id: 9001, api_name: 'TestA', api_aftershipid: '9002', api_afterlv: 99 },
  9002: { api_id: 9002, api_name: 'TestB', api_aftershipid: '9003', api_afterlv: 105 },
  9003: { api_id: 9003, api_name: 'TestC', api_aftershipid: '0', api_afterlv: 0 },

  // 无改造舰船
  9999: { api_id: 9999, api_name: 'SingleForm', api_aftershipid: '0', api_afterlv: 0 },
}

const sampleRemoteMaterials = {
  11: { ammo: 100, steel: 100, consumable: [], equipment: [] },
  201: { ammo: 380, steel: 270, consumable: [[58, 1], [3, 20], [2, 5]], equipment: [] },
  110: { ammo: 350, steel: 750, consumable: [], equipment: [] },
  288: { ammo: 1200, steel: 3700, consumable: [[58, 1], [65, 1]], equipment: [] },
  461: { ammo: 1700, steel: 5700, consumable: [[3, 15]], equipment: [] },
  466: { ammo: 1700, steel: 5750, consumable: [[3, 15]], equipment: [] },
  698: { ammo: 1900, steel: 2900, consumable: [[3, 88], [2, 30]], equipment: [] },
  646: { ammo: 2000, steel: 2900, consumable: [[3, 60], [2, 30]], equipment: [] },
  610: { ammo: 1840, steel: 5700, consumable: [[3, 84], [2, 84]], equipment: [] },
  699: { ammo: 0, steel: 380, consumable: [[3, 5], [2, 5]], equipment: [] },
  645: { ammo: 0, steel: 700, consumable: [[3, 20], [2, 10]], equipment: [] },
  650: { ammo: 130, steel: 280, consumable: [[2, 5]], equipment: [] },
}

describe('kaisou-cost: remodel chains & levels', () => {
  beforeEach(() => {
    resetWindow()
  })

  it('traverses linear remodel chains from base or intermediate forms', () => {
    assert.deepEqual(getRemodelChainForShip(11, sample$Ships), [11, 201, 426])
    assert.deepEqual(getRemodelChainForShip('201', sample$Ships), [201, 426])
    assert.deepEqual(getRemodelChainForShip(426, sample$Ships), [426])
    assert.deepEqual(getRemodelChainForShip(9999, sample$Ships), [9999])
  })

  it('handles 2-way and 3-way reversible cycles without repeating nodes', () => {
    assert.deepEqual(getRemodelChainForShip(110, sample$Ships), [110, 288, 461, 466])
    assert.deepEqual(getRemodelChainForShip(461, sample$Ships), [461, 466])
    assert.deepEqual(getRemodelChainForShip('466', sample$Ships), [466, 461])
    assert.deepEqual(getRemodelChainForShip(83, sample$Ships), [83, 278, 698, 646, 610])
    assert.deepEqual(getRemodelChainForShip('610', sample$Ships), [610, 698, 646])
    // 宗谷：无入口纯三元循环，从任一形态出发均覆盖全部三形态且不重复
    assert.deepEqual(getRemodelChainForShip(699, sample$Ships), [699, 645, 650])
    assert.deepEqual(getRemodelChainForShip('645', sample$Ships), [645, 650, 699])
    assert.deepEqual(getRemodelChainForShip(650, sample$Ships), [650, 699, 645])
  })

  it('deduplicates remodel levels for cyclic and high-level chains', () => {
    assert.deepEqual(getRemodelLevelsForShip(11, sample$Ships), [20, 70, 99, MAX_LEVEL])
    assert.deepEqual(getRemodelLevelsForShip(461, sample$Ships), [88, 99, MAX_LEVEL])
    assert.deepEqual(getRemodelLevelsForShip(698, sample$Ships), [84, 99, MAX_LEVEL])
    assert.deepEqual(getRemodelLevelsForShip(699, sample$Ships), [60, 99, MAX_LEVEL])
    assert.deepEqual(getRemodelLevelsForShip(645, sample$Ships), [60, 99, MAX_LEVEL])
    assert.deepEqual(getRemodelLevelsForShip(9001, sample$Ships), [99, 105, MAX_LEVEL])
    assert.deepEqual(getRemodelLevelsForShip(426, sample$Ships), [])
    assert.deepEqual(getRemodelLevelsForShip(123456, sample$Ships), [])
  })

  it('builds complete remodel index (parentMap, chains, uniqueIds) including pure cycles like Soya', () => {
    const index = buildRemodelIndex(sample$Ships)
    assert.equal(index.parentMap[201], 11)
    assert.equal(index.parentMap[426], 201)
    assert.equal(index.parentMap[11], undefined)
    assert.deepEqual(index.chains['461'], [461, 466])
    assert.deepEqual(index.chains['699'], [699, 645, 650])
    assert.ok(index.uniqueIds.includes('11'))
    assert.ok(index.uniqueIds.includes('110'))
    assert.ok(index.uniqueIds.includes('83'))
    assert.ok(index.uniqueIds.includes('9999'))
    assert.ok(!index.uniqueIds.includes('201'))
    assert.ok(!index.uniqueIds.includes('426'))
    // 宗谷纯循环只收录一个规范代表 ID ('645')，不会丢失也不会重复收录
    const soyaUniqueIds = index.uniqueIds.filter(id => ['645', '650', '699'].includes(id))
    assert.deepEqual(soyaUniqueIds, ['645'])
    // 循环入口双前驱（900 先被回边 901 占掉 parentMap）：仍应只收录尾巴起点 '9500'，不误收循环节点
    const dualPredIds = index.uniqueIds.filter(id => ['900', '901', '9500'].includes(id))
    assert.deepEqual(dualPredIds, ['9500'])
    assert.deepEqual(index.chains['9500'], [9500, 900, 901])
    assert.deepEqual(buildRemodelIndex(null), { parentMap: {}, chains: {}, uniqueIds: [] })
  })

  it('handles 6-stage Chitose, rename-and-back Yukikaze/DanYang, and asymmetric-level Ryuuhou chains', () => {
    // 千歳 6 形态 5 改
    assert.deepEqual(getRemodelChainForShip(102, sample$Ships), [102, 104, 106, 108, 291, 296])
    assert.deepEqual(getRemodelLevelsForShip(102, sample$Ships), [10, 12, 15, 35, 50, 99, MAX_LEVEL])
    const chitoseFull = getShipRemodelDetail(102, 1, 50, sample$Ships, null)
    assert.equal(chitoseFull.steps.length, 5)
    assert.equal(chitoseFull.totalCost.ammo, 800)
    assert.equal(chitoseFull.totalCost.steel, 1220)

    // 雪風 -> 雪風改 -> 丹陽 -> 雪風改二（使用内置 kaisou_materials.json 验证）
    assert.deepEqual(getRemodelChainForShip(20, sample$Ships), [20, 228, 651, 656])
    assert.deepEqual(getRemodelLevelsForShip(20, sample$Ships), [20, 71, 88, 99, MAX_LEVEL])
    const yukikazeFull = getShipRemodelDetail(20, 1, 88, sample$Ships, null)
    assert.deepEqual(yukikazeFull.steps.map(s => s.toName), ['雪風改', '丹陽', '雪風改二'])
    assert.equal(yukikazeFull.totalCost.consumable['58'], 3) // 改→丹陽 1张 + 丹陽→改二 2张

    // 大鯨 -> 龍鳳 -> 龍鳳改 -> 龍鳳改二戊(88) <-> 龍鳳改二(80)（不等等级二元循环）
    assert.deepEqual(getRemodelChainForShip(184, sample$Ships), [184, 185, 318, 883, 888])
    assert.deepEqual(getRemodelLevelsForShip(184, sample$Ships), [25, 50, 80, 88, 99, MAX_LEVEL])
    // 龍鳳改二戊(883) Lv.85 -> Lv.90：尚未达到改二等级 88，应计入 883 -> 888
    const ryuuhouToKai2 = getShipRemodelDetail(883, 85, 90, sample$Ships, null)
    assert.equal(ryuuhouToKai2.steps.length, 1)
    assert.equal(ryuuhouToKai2.steps[0].toId, 888)
    assert.equal(ryuuhouToKai2.totalCost.ammo, 980)
    // 龍鳳改二(888) Lv.88 -> Lv.99：已高于回转等级 80，应跳过回转改二戊
    assert.equal(getShipRemodelDetail(888, 88, 99, sample$Ships, null).steps.length, 0)
  })
})

describe('kaisou-cost: remodel cost calculation & shortages', () => {
  beforeEach(() => {
    resetWindow()
  })

  it('calculates remaining remodel steps accurately before and after mid-plan remodel', () => {
    const fromBase = getShipRemodelDetail(11, 1, 70, sample$Ships, sampleRemoteMaterials)
    assert.equal(fromBase.steps.length, 2)
    assert.equal(fromBase.steps[0].level, 20)
    assert.equal(fromBase.steps[1].level, 70)
    assert.equal(fromBase.totalCost.ammo, 480)
    assert.equal(fromBase.totalCost.steel, 370)
    assert.equal(fromBase.totalCost.consumable['58'], 1)
    assert.equal(fromBase.totalCost.consumable['3'], 20)

    // Already remodeled to 吹雪改 (201) at Lv.25 -> should NOT re-count Lv.20 cost
    const afterKai = getShipRemodelDetail(201, 25, 70, sample$Ships, sampleRemoteMaterials)
    assert.equal(afterKai.steps.length, 1)
    assert.equal(afterKai.steps[0].fromId, 201)
    assert.equal(afterKai.totalCost.ammo, 380)
    assert.equal(afterKai.totalCost.steel, 270)
  })

  it('marks delayed remodels (single and multi-stage) as isDelayed and matches getShipRemodelCost', () => {
    // Lv.25 but still base 吹雪 (11)
    const delayedOne = getShipRemodelDetail(11, 25, 70, sample$Ships, sampleRemoteMaterials)
    assert.equal(delayedOne.steps.length, 2)
    assert.equal(delayedOne.steps[0].isDelayed, true)
    assert.equal(delayedOne.steps[1].isDelayed, false)
    assert.deepEqual(
      getShipRemodelCost(11, 25, 70, sample$Ships, sampleRemoteMaterials),
      delayedOne.totalCost
    )

    // Lv.75 but still base 吹雪 (11), leveling to 80 -> both Lv.20 and Lv.70 are delayed
    const delayedTwo = getShipRemodelDetail(11, 75, 80, sample$Ships, sampleRemoteMaterials)
    assert.equal(delayedTwo.steps.length, 2)
    assert.equal(delayedTwo.steps[0].isDelayed, true)
    assert.equal(delayedTwo.steps[1].isDelayed, true)
  })

  it('skips reversible cycle conversions once past remodel level, but includes them when leveling up', () => {
    // 翔鶴改二 (461) Lv.90 -> Lv.99: skip reversible swap to 改二甲
    assert.equal(getShipRemodelDetail(461, 90, 99, sample$Ships, sampleRemoteMaterials).steps.length, 0)
    // 加賀改二護 (610) Lv.90 -> Lv.99: skip 3-way reversible swaps
    assert.equal(getShipRemodelDetail(610, 90, 99, sample$Ships, sampleRemoteMaterials).steps.length, 0)
    // 宗谷 特務艦 (699) Lv.60 -> Lv.99: 已达转换等级，跳过纯循环相互切换消耗
    assert.equal(getShipRemodelDetail(699, 60, 99, sample$Ships, sampleRemoteMaterials).steps.length, 0)
    // 宗谷 特務艦 (699) Lv.1 -> Lv.60: 练级至 60 级解锁灯台/南极形态时计入正向转换消耗
    const soyaTo60 = getShipRemodelDetail(699, 1, 60, sample$Ships, sampleRemoteMaterials)
    assert.deepEqual(soyaTo60.steps.map(s => [s.fromId, s.toId]), [[699, 645], [645, 650]])
    assert.equal(soyaTo60.totalCost.steel, 1080)
    assert.equal(soyaTo60.totalCost.consumable['3'], 25)
    assert.equal(soyaTo60.totalCost.consumable['2'], 15)
    // 翔鶴 (110) Lv.1 -> Lv.88: include all 3 forward remodels up to 改二甲
    const fromBase = getShipRemodelDetail(110, 1, 88, sample$Ships, sampleRemoteMaterials)
    assert.deepEqual(fromBase.steps.map(s => s.level), [30, 80, 88])
  })

  it('returns empty cost when targetLevel <= currentLevel or no further remodels exist', () => {
    assert.deepEqual(getShipRemodelDetail(11, 70, 70, sample$Ships, sampleRemoteMaterials), {
      steps: [],
      totalCost: emptyCost(),
    })
    assert.deepEqual(getShipRemodelDetail(426, 70, 99, sample$Ships, sampleRemoteMaterials), {
      steps: [],
      totalCost: emptyCost(),
    })
  })

  it('prefers passed remoteMaterials over bundled data without direct window.config reads', () => {
    const { mockModule, resetMocks } = require('./test-helper')
    mockModule('views/utils/selectors', {
      constSelector: state => state.const || {},
      shipsSelector: state => state.info?.ships || {},
    })
    const { kaisouMaterialsSelector } = loadDist('utils/selectors', { fresh: true })
    try {
      const override = { 11: { ammo: 777, steel: 888, consumable: [[58, 3]], equipment: [] } }
      assert.equal(getShipMaterials(11, override).ammo, 777)
      // Falls back to bundled kaisou_materials.json when key missing in remote
      assert.ok(getShipMaterials(1, override) !== null)
      // No longer reads window.config directly when remoteMaterials omitted
      window.config.set('plugin.poi-plugin-leveling-plan.kaisouMaterials', override)
      assert.equal(getShipMaterials(11).ammo, 100)
      // Selector blocks remote data without kaisou_schema >= 2
      const gatedOut = kaisouMaterialsSelector({
        config: {
          plugin: {
            'poi-plugin-leveling-plan': {
              kaisouMeta: { updated_at: '2026-12-21T00:00:00Z', kaisou_count: 1 },
              kaisouMaterials: override,
            },
          },
        },
      })
      assert.equal(gatedOut, null)
      assert.equal(getShipMaterials(11, gatedOut).ammo, 100)
      // Passing selector result with kaisou_schema: 2 enables remote override
      const gatedIn = kaisouMaterialsSelector({
        config: {
          plugin: {
            'poi-plugin-leveling-plan': {
              kaisouMeta: { updated_at: '2026-12-21T00:00:00Z', kaisou_count: 1, kaisou_schema: 2 },
              kaisouMaterials: override,
            },
          },
        },
      })
      assert.equal(getShipMaterials(11, gatedIn).ammo, 777)
      // Passing null explicitly uses bundled data
      assert.equal(getShipMaterials(11, null).ammo, 100)
    } finally {
      resetMocks()
    }
  })

  it('parses materials, sums costs, and computes resource/useitem/equipment shortages', () => {
    assert.deepEqual(parseShipMaterials(null), emptyCost())
    assert.deepEqual(emptyCost().equipment, [])
    const c1 = parseShipMaterials({
      ammo: 500,
      steel: 1000,
      consumable: [[58, 1], [3, 20], [1, 3], [4, 2]],
      equipment: [[129, 1, 10], [30, 1, 4], [42, 1]],
    })
    const c2 = parseShipMaterials({
      ammo: 200,
      steel: 300,
      consumable: [[58, 2], [2, 10]],
      equipment: [[42, 2], [30, 1, 4]],
    })
    const total = addCost(c1, c2)
    assert.equal(total.ammo, 700)
    assert.equal(total.steel, 1300)
    assert.equal(total.consumable['58'], 3)
    assert.equal(total.consumable['3'], 20)
    assert.equal(total.consumable['2'], 10)
    assert.equal(total.consumable['1'], 3)
    assert.equal(total.consumable['4'], 2)
    assert.deepEqual(total.equipment, [
      { id: 30, count: 2, stars: 4 },
      { id: 42, count: 3, stars: 0 },
      { id: 129, count: 1, stars: 10 },
    ])

    const resources = []
    resources[RESOURCE_INDEX.ammo] = 600
    resources[RESOURCE_INDEX.steel] = 2000
    resources[RESOURCE_INDEX.buildkit] = 4
    resources[RESOURCE_INDEX.bucket] = 1
    resources[RESOURCE_INDEX.devmat] = 15
    resources[RESOURCE_INDEX.screw] = 5

    const shortages = calcAllShortages(
      total,
      resources,
      { 58: { api_count: 1 } },
      {
        42: { levels: [0, 0] },
        30: { levels: [10, 4] },
        129: { levels: [9] },
      }
    )
    assert.deepEqual(shortages.ammo, calcShortage(700, 600))
    assert.equal(shortages.ammo.gap, 100)
    assert.equal(shortages.steel.gap, 0)
    assert.equal(shortages.devmat.gap, 5)
    assert.equal(shortages.buildkit.gap, 6)
    assert.equal(shortages.consumable['1'].gap, 2)
    assert.equal(shortages.consumable['4'].gap, 0)
    assert.equal(shortages.consumable['58'].gap, 2)
    assert.equal(shortages.consumable['3'].gap, 5)
    assert.equal(shortages.equipment['42'].gapTotal, 1)
    assert.equal(shortages.equipment['30'].gapTotal, 0)
    assert.equal(shortages.equipment['129'].gapTotal, 1)

    // Non-array resources degrades safely
    const noResShortages = calcAllShortages(total, null, {}, {})
    assert.equal(noResShortages.ammo.available, 0)
    assert.equal(noResShortages.ammo.gap, 700)
    assert.equal(noResShortages.equipment['42'].gapTotal, 3)

    // Legacy object equipment field ({}) does not crash
    assert.deepEqual(calcAllShortages({ ammo: 10, steel: 0, consumable: {}, equipment: {} }, [], {}, {}).equipment, {})
  })

  it('computes pooled greedy equipment shortages matching counterexamples and invariant', () => {
    // Counterexample table from §4.1
    const c1 = calcEquipShortageGroup([{ stars: 10, count: 1 }, { stars: 4, count: 1 }], { levels: [10] })
    assert.equal(c1.gapTotal, 1)
    assert.deepEqual(c1.rows, [
      { stars: 10, required: 1, matched: 1, gap: 0 },
      { stars: 4, required: 1, matched: 0, gap: 1 },
    ])

    const c2 = calcEquipShortageGroup([{ stars: 10, count: 2 }, { stars: 4, count: 2 }], { levels: [10, 10, 4] })
    assert.equal(c2.gapTotal, 1)

    const c3 = calcEquipShortageGroup([{ stars: 10, count: 1 }, { stars: 4, count: 2 }], { levels: [9, 9] })
    assert.equal(c3.gapTotal, 1)
    assert.deepEqual(c3.rows, [
      { stars: 10, required: 1, matched: 0, gap: 1 },
      { stars: 4, required: 2, matched: 2, gap: 0 },
    ])

    const c4 = calcEquipShortageGroup([{ stars: 10, count: 1 }, { stars: 4, count: 2 }], { levels: [10, 9] })
    assert.equal(c4.gapTotal, 1)

    const c5 = calcEquipShortageGroup([{ stars: 10, count: 1 }, { stars: 4, count: 2 }], null)
    assert.equal(c5.gapTotal, 3)
    assert.equal(c5.requiredTotal, 3)

    const c6 = calcEquipShortageGroup([{ stars: 4, count: 1 }, { stars: 0, count: 1 }], { levels: [5, 0] })
    assert.equal(c6.gapTotal, 0)

    // Normalization: invalid/string/out-of-range api_level values
    assert.equal(normalizeEquipLevel(undefined), 0)
    assert.equal(normalizeEquipLevel('10'), 10)
    assert.equal(normalizeEquipLevel('4'), 4)
    assert.equal(normalizeEquipLevel(-1), 0)
    assert.equal(normalizeEquipLevel(11), 0)
    assert.equal(normalizeEquipLevel(NaN), 0)
    assert.equal(normalizeEquipLevel(true), 0)
    assert.equal(normalizeEquipLevel(''), 0)
    assert.equal(normalizeEquipLevel('10px'), 0)

    const normCheck = calcEquipShortageGroup([{ stars: 10, count: 1 }], { levels: [undefined, 'bad', 11, -2, NaN] })
    assert.equal(normCheck.gapTotal, 1)
    const strCheck = calcEquipShortageGroup([{ stars: 10, count: 1 }], { levels: ['10'] })
    assert.equal(strCheck.gapTotal, 0)

    // Immutability check
    const rawDemand = [{ stars: 4, count: 1 }, { stars: 10, count: 1 }]
    const rawLevels = [4, 10]
    const rawInv = { levels: rawLevels }
    calcEquipShortageGroup(rawDemand, rawInv)
    assert.deepEqual(rawDemand, [{ stars: 4, count: 1 }, { stars: 10, count: 1 }])
    assert.deepEqual(rawLevels, [4, 10])

    // Isolated pools across different equipment IDs
    const multiPool = calcAllShortages(
      { ammo: 0, steel: 0, consumable: {}, equipment: [{ id: 30, count: 1, stars: 4 }, { id: 28, count: 1, stars: 4 }] },
      [],
      {},
      { 30: { levels: [10, 10] } }
    )
    assert.equal(multiPool.equipment['30'].gapTotal, 0)
    assert.equal(multiPool.equipment['28'].gapTotal, 1)

    // Deterministic property test: sum(row.gap) === gapTotal === max_t max(0, R(>=t) - A(>=t))
    let seed = 42
    const nextRand = (max) => {
      seed = (seed * 1664525 + 1013904223) >>> 0
      return seed % max
    }
    for (let trial = 0; trial < 200; trial++) {
      const demandLen = nextRand(6)
      const invLen = nextRand(7)
      const demand = []
      for (let i = 0; i < demandLen; i++) {
        demand.push({ stars: nextRand(11), count: 1 + nextRand(3) })
      }
      const levels = []
      for (let i = 0; i < invLen; i++) {
        levels.push(nextRand(11))
      }
      const res = calcEquipShortageGroup(demand, { levels })
      const sumGaps = res.rows.reduce((s, r) => s + r.gap, 0)
      assert.equal(sumGaps, res.gapTotal)

      const thresholds = new Set([0, ...demand.map(d => d.stars)])
      let theoreticalMax = 0
      for (const t of thresholds) {
        const reqAtLeast = demand.filter(d => d.stars >= t).reduce((s, d) => s + d.count, 0)
        const availAtLeast = levels.filter(lv => lv >= t).length
        theoreticalMax = Math.max(theoreticalMax, reqAtLeast - availAtLeast)
      }
      assert.equal(res.gapTotal, theoreticalMax, `trial ${trial} mismatch`)
    }
  })

  it('handles legacy 899 alias deduplication and mixed/invalid equipment row parsing', () => {
    assert.deepEqual(LEGACY_CONSUMABLE_ALIASES, { 899: 87 })

    // Dual-emit (both equipment 87 and legacy consumable 899): real equipment wins, count NOT doubled
    const dual = parseShipMaterials({
      ammo: 100,
      steel: 100,
      consumable: [[58, 3], [899, 2]],
      equipment: [[87, 2]],
    })
    assert.equal(dual.consumable['899'], undefined)
    assert.equal(dual.consumable['58'], 3)
    assert.deepEqual(dual.equipment, [{ id: 87, count: 2, stars: 0 }])

    // Count conflict: real equipment row wins
    const conflict = parseShipMaterials({
      ammo: 100,
      steel: 100,
      consumable: [[899, 2]],
      equipment: [[87, 3]],
    })
    assert.equal(conflict.consumable['899'], undefined)
    assert.deepEqual(conflict.equipment, [{ id: 87, count: 3, stars: 0 }])

    // Legacy-only (no equipment 87): converted to equipment 87 stars 0
    const legacyOnly = parseShipMaterials({
      ammo: 100,
      steel: 100,
      consumable: [[899, 2]],
      equipment: [],
    })
    assert.equal(legacyOnly.consumable['899'], undefined)
    assert.deepEqual(legacyOnly.equipment, [{ id: 87, count: 2, stars: 0 }])

    // Mixed tuple, triple, object, duplicate (id, stars), and invalid rows
    const input = {
      ammo: 0,
      steel: 0,
      consumable: [[104, 3]],
      equipment: [
        [129, 1, 10],
        { id: 129, count: 2, stars: 10 },
        [30, 1],
        [30, 1, 4],
        [99, 0], // invalid count
        [-1, 1], // invalid id
        [87, 1, 11], // invalid stars
        [87, 1, -1], // invalid stars
        'bad',
        null,
      ],
    }
    const parsed = parseShipMaterials(input)
    assert.deepEqual(parsed.equipment, [
      { id: 30, count: 1, stars: 4 },
      { id: 30, count: 1, stars: 0 },
      { id: 129, count: 3, stars: 10 },
    ])
    // Input must not be mutated
    assert.equal(input.consumable.length, 1)
    assert.equal(input.equipment.length, 10)

    // String numeric tuple/object fields are parsed; float/malformed rows skipped; bare 899 with invalid count ignored
    const edgeParsed = parseShipMaterials({
      ammo: 0,
      steel: 0,
      consumable: [[899, 0], [899, 'abc'], 'malformed', [58, 1]],
      equipment: [
        ['30', '2', '4'],
        { id: '30', count: '1', stars: '10' },
        [1.5, 1, 0],
        [30, 1.5, 0],
        [30, 1, 4.5],
        [30, '1a', 0],
        { id: 0, count: 1 },
        { id: 30, count: 1, stars: 'abc' },
      ],
    })
    assert.equal(edgeParsed.consumable['899'], undefined)
    assert.equal(edgeParsed.consumable['58'], 1)
    assert.deepEqual(edgeParsed.equipment, [
      { id: 30, count: 1, stars: 10 },
      { id: 30, count: 2, stars: 4 },
    ])
    assert.deepEqual(parseShipMaterials({}), emptyCost())
    assert.deepEqual(parseShipMaterials({ consumable: 'bad', equipment: {} }), emptyCost())

    // addCost handles null/undefined/legacy object equipment, sorts (id asc, stars desc), and never mutates inputs
    const a = { ammo: 10, steel: 0, consumable: { 58: 1 }, equipment: [{ id: 129, count: 1, stars: 4 }, { id: 30, count: 1, stars: 0 }] }
    const b = { ammo: 5, steel: 20, consumable: { 58: 2 }, equipment: [{ id: 30, count: 1, stars: 4 }, { id: 129, count: 2, stars: 4 }] }
    const aSnap = JSON.parse(JSON.stringify(a))
    const bSnap = JSON.parse(JSON.stringify(b))
    const merged = addCost(a, b)
    assert.deepEqual(merged.equipment, [
      { id: 30, count: 1, stars: 4 },
      { id: 30, count: 1, stars: 0 },
      { id: 129, count: 3, stars: 4 },
    ])
    assert.deepEqual(a, aSnap)
    assert.deepEqual(b, bSnap)
    assert.deepEqual(addCost(null, undefined), emptyCost())
    assert.deepEqual(addCost({ equipment: {} }, { equipment: [{ id: 87, count: 2 }] }).equipment, [
      { id: 87, count: 2, stars: 0 },
    ])
  })

  it('skips invalid demand stars while normalizing invalid inventory levels to 0', () => {
    const groupRes = calcEquipShortageGroup(
      [
        { stars: 12, count: 1 },
        { stars: -1, count: 1 },
        { stars: 'abc', count: 1 },
        { stars: 4.5, count: 1 },
        { stars: NaN, count: 1 },
        { stars: 4, count: 1 },
        { stars: 0, count: 1 },
        { stars: 0, required: 1 },
      ],
      { levels: [12, -1, 'abc', 4.5, NaN, null, undefined, '10px'] }
    )
    // All 8 invalid inventory levels normalize to 0 -> satisfy both stars=0 demands (2 total), NOT stars=4
    assert.equal(groupRes.requiredTotal, 3)
    assert.equal(groupRes.gapTotal, 1)
    assert.deepEqual(groupRes.rows, [
      { stars: 4, required: 1, matched: 0, gap: 1 },
      { stars: 0, required: 2, matched: 2, gap: 0 },
    ])

    assert.deepEqual(calcEquipShortageGroup(null, { levels: [10] }), {
      requiredTotal: 0,
      gapTotal: 0,
      rows: [],
    })

    const allRes = calcAllShortages(
      {
        ammo: 0,
        steel: 0,
        consumable: {},
        equipment: [
          { id: 129, count: 1, stars: 12 },
          { id: 129, count: 1, stars: -1 },
          { id: 129, count: 1, stars: 'abc' },
          { id: 129, count: 1, stars: 4.5 },
          { id: 30, count: 1, stars: 4 },
          { id: 30, count: 1, stars: 0 },
        ],
      },
      [],
      {},
      { 30: { levels: ['bad', 11, -3, NaN] } }
    )
    // Invalid-only equipment id 129 is omitted completely
    assert.equal(allRes.equipment['129'], undefined)
    assert.equal(allRes.equipment['30'].requiredTotal, 2)
    assert.equal(allRes.equipment['30'].gapTotal, 1)
    assert.deepEqual(allRes.equipment['30'].rows, [
      { stars: 4, required: 1, matched: 0, gap: 1 },
      { stars: 0, required: 1, matched: 1, gap: 0 },
    ])
  })
})

describe('kaisou-cost: getShipFullRemodelTree & rare material helpers', () => {
  beforeEach(() => {
    resetWindow()
  })

  it('detects blueprint and rare consumable IDs in parsed costs', () => {
    assert.equal(BLUEPRINT_ITEM_ID, 58)
    assert.deepEqual(RARE_CONSUMABLE_IDS, [58, 65, 75, 77, 78, 94, 100, 104])

    const basic = parseShipMaterials({ ammo: 100, steel: 100, consumable: [[3, 20], [2, 10]], equipment: [] })
    assert.equal(hasRareMaterialInCost(basic), false)
    assert.equal(hasBlueprintInCost(basic), false)
    assert.equal(hasEquipmentInCost(basic), false)

    const arsenalRes = parseShipMaterials({ ammo: 100, steel: 100, consumable: [[104, 2]], equipment: [] })
    assert.equal(hasRareMaterialInCost(arsenalRes), true)
    assert.equal(hasBlueprintInCost(arsenalRes), false)

    const equipOnly = parseShipMaterials({ ammo: 0, steel: 0, consumable: [], equipment: [[129, 1, 10]] })
    assert.equal(hasEquipmentInCost(equipOnly), true)
    assert.equal(hasRareMaterialInCost(equipOnly), true)
    assert.equal(hasBlueprintInCost(equipOnly), false)

    assert.equal(MAX_EQUIP_STARS, 10)
    assert.equal(KAISOU_SCHEMA_VERSION, 2)
    assert.equal(isKaisouSchemaSupported({ kaisou_schema: 2 }), true)
    assert.equal(isKaisouSchemaSupported({ kaisou_schema: '2' }), true)
    assert.equal(isKaisouSchemaSupported({ kaisou_schema: 1 }), false)
    assert.equal(isKaisouSchemaSupported({ kaisou_schema: Infinity }), false)
    assert.equal(isKaisouSchemaSupported(null), false)

    assert.deepEqual(normalizeEquipEntry([129, 1, 10]), { id: 129, count: 1, stars: 10 })
    assert.deepEqual(normalizeEquipEntry({ id: '30', count: '2', stars: '4' }), { id: 30, count: 2, stars: 4 })
    assert.equal(normalizeEquipEntry({ id: 129, count: 1, stars: 11 }), null)
    assert.equal(normalizeEquipEntry({ id: 129, count: 1, stars: '' }), null)
    assert.equal(normalizeEquipEntry({ id: 129, count: true, stars: 0 }), null)

    assert.equal(hasAnyCost(null), false)
    assert.equal(hasAnyCost(emptyCost()), false)
    assert.equal(hasAnyCost({ ammo: 0, steel: 0, consumable: {}, equipment: [{ id: 129, count: 1, stars: 10 }] }), true)
    assert.equal(hasAnyCost({ ammo: 0, steel: 0, consumable: {}, equipment: [{ id: 129, count: 1, stars: 11 }] }), false)

    // hasEquipmentInCost uses normalizeEquipEntry so invalid id/count/stars all return false
    const invalidEquipEntries = [
      { id: 129, count: 0, stars: 10 },
      { id: 0, count: 1, stars: 0 },
      { id: 129, count: 1, stars: 11 },
      { id: 129, count: 1, stars: -1 },
      { id: 129, count: 1, stars: 'abc' },
      { id: 129, count: 1, stars: 4.5 },
      { id: 129, count: 1, stars: '' },
      { id: 129, count: 1, stars: false },
      { id: '1e2', count: 1, stars: 0 },
      null,
    ]
    invalidEquipEntries.forEach(entry => {
      assert.equal(hasEquipmentInCost({ equipment: [entry] }), false)
    })
    assert.equal(hasEquipmentInCost({ equipment: {} }), false)
    assert.equal(hasEquipmentInCost(null), false)

    const blueprint = parseShipMaterials({ ammo: 380, steel: 270, consumable: [[58, 1], [3, 20]], equipment: [] })
    assert.equal(hasRareMaterialInCost(blueprint), true)
    assert.equal(hasBlueprintInCost(blueprint), true)

    const catapult = parseShipMaterials({ ammo: 1200, steel: 3700, consumable: [[65, 1]], equipment: [] })
    assert.equal(hasRareMaterialInCost(catapult), true)
    assert.equal(hasBlueprintInCost(catapult), false)

    assert.equal(hasRareMaterialInCost({ consumable: { 58: 0 } }), false)
    assert.equal(hasBlueprintInCost({ consumable: { 58: 0 } }), false)
    assert.equal(hasRareMaterialInCost(null), false)
    assert.equal(hasBlueprintInCost(null), false)
  })

  it('handles missing/invalid ships, invalid afterlv, and maxed ships cleanly', () => {
    const missing = getShipFullRemodelTree(999999, 10, sample$Ships, null, sampleRemoteMaterials)
    assert.equal(missing.status, 'maxed')
    assert.equal(missing.isInCycle, false)
    assert.deepEqual(missing.nodes, [])
    assert.equal(missing.nextStep, null)

    const maxed = getShipFullRemodelTree(426, 80, sample$Ships, null, sampleRemoteMaterials)
    assert.equal(maxed.status, 'maxed')
    assert.equal(maxed.nodes.length, 3)
    assert.equal(maxed.nodes[2].role, 'current')
    assert.equal(maxed.nextStep, null)

    // Non-cyclic ship with invalid api_afterlv (0 or >= 200) must NOT be classified as convertible
    const badLvShips = {
      1: { api_id: 1, api_name: 'SpecialA', api_aftershipid: '2', api_afterlv: 0 },
      2: { api_id: 2, api_name: 'SpecialB', api_aftershipid: '0', api_afterlv: 0 },
      3: { api_id: 3, api_name: 'HighLvA', api_aftershipid: '4', api_afterlv: 200 },
      4: { api_id: 4, api_name: 'HighLvB', api_aftershipid: '0', api_afterlv: 0 },
    }
    assert.equal(getShipFullRemodelTree(1, 50, badLvShips, null, {}).status, 'maxed')
    assert.equal(getShipFullRemodelTree(3, 50, badLvShips, null, {}).status, 'maxed')
  })

  it('supports precomputed remodelContext and falls back cleanly on stale context', () => {
    const idx = buildRemodelIndex(sample$Ships)
    const uniqueMap = {}
    idx.uniqueIds.forEach(uid => {
      idx.chains[uid].forEach(id => { uniqueMap[id] = uid })
    })
    const tree = getShipFullRemodelTree(201, 25, sample$Ships, { chains: idx.chains, uniqueMap }, sampleRemoteMaterials)
    assert.equal(tree.status, 'upcoming')
    assert.equal(tree.rootId, 11)
    assert.deepEqual(tree.nodes.map(n => n.role), ['past', 'current', 'upcoming'])

    // Stale context where rawFullChain does not include startId
    const staleTree = getShipFullRemodelTree(201, 25, sample$Ships, { chains: { 11: [11] }, uniqueMap: { 201: '11' } }, sampleRemoteMaterials)
    assert.equal(staleTree.status, 'upcoming')
    assert.equal(staleTree.nextStep.toId, 426)
  })

  it('classifies linear upcoming, ready (single and delayed multi-stage), and computes costs', () => {
    const upcoming = getShipFullRemodelTree(11, 1, sample$Ships, null, sampleRemoteMaterials)
    assert.equal(upcoming.status, 'upcoming')
    assert.equal(upcoming.readyStepsCount, 0)
    assert.equal(upcoming.remainingSteps.length, 2)
    assert.equal(upcoming.nextStep.toId, 201)
    assert.equal(upcoming.nextStep.levelGap, 19)
    assert.equal(upcoming.remainingTotalCost.ammo, 480)
    assert.equal(upcoming.hasAnyBlueprint, true)
    assert.equal(upcoming.hasAnyRareMaterial, true)
    assert.deepEqual(upcoming.nodes.map(n => n.role), ['current', 'upcoming', 'upcoming'])

    const readyOne = getShipFullRemodelTree(11, 25, sample$Ships, null, sampleRemoteMaterials)
    assert.equal(readyOne.status, 'ready')
    assert.equal(readyOne.readyStepsCount, 1)
    assert.equal(readyOne.nextStep.isReady, true)
    assert.equal(readyOne.nextStep.levelGap, 0)
    assert.deepEqual(readyOne.nodes.map(n => n.role), ['current', 'ready', 'upcoming'])

    const delayedTwo = getShipFullRemodelTree(11, 75, sample$Ships, null, sampleRemoteMaterials)
    assert.equal(delayedTwo.status, 'ready')
    assert.equal(delayedTwo.readyStepsCount, 2)
    assert.deepEqual(delayedTwo.nodes.map(n => n.role), ['current', 'ready', 'ready'])
  })

  it('handles 6-stage Chitose and rename-and-back Yukikaze chains', () => {
    const chitose = getShipFullRemodelTree(102, 1, sample$Ships, null, null)
    assert.equal(chitose.status, 'upcoming')
    assert.equal(chitose.nodes.length, 6)
    assert.equal(chitose.remainingSteps.length, 5)
    assert.equal(chitose.remainingTotalCost.ammo, 800)

    const yukikaze = getShipFullRemodelTree(228, 72, sample$Ships, null, null)
    assert.equal(yukikaze.status, 'ready')
    assert.equal(yukikaze.nodes[0].role, 'past')
    assert.equal(yukikaze.nodes[1].role, 'current')
    assert.equal(yukikaze.nodes[2].name, '丹陽')
    assert.equal(yukikaze.nodes[2].role, 'ready')
    assert.equal(yukikaze.nodes[3].name, '雪風改二')
    assert.equal(yukikaze.nodes[3].role, 'upcoming')
    assert.equal(yukikaze.remainingTotalCost.consumable['58'], 3)
  })

  it('handles 2-way, 3-way, pure (Soya), and asymmetric (Ryuuhou) reversible cycles', () => {
    // 翔鶴 2-way cycle
    const shoukakuBase = getShipFullRemodelTree(110, 1, sample$Ships, null, sampleRemoteMaterials)
    assert.equal(shoukakuBase.status, 'upcoming')
    assert.equal(shoukakuBase.isInCycle, false)
    assert.equal(shoukakuBase.cycleStartIdx, 2)
    assert.equal(shoukakuBase.remainingSteps.length, 3)

    const shoukakuKaiReady = getShipFullRemodelTree(288, 82, sample$Ships, null, sampleRemoteMaterials)
    assert.equal(shoukakuKaiReady.status, 'ready')
    assert.deepEqual(shoukakuKaiReady.nodes.map(n => n.role), ['past', 'current', 'ready', 'upcoming'])

    const shoukakuConv = getShipFullRemodelTree(461, 92, sample$Ships, null, sampleRemoteMaterials)
    assert.equal(shoukakuConv.status, 'convertible')
    assert.equal(shoukakuConv.isInCycle, true)
    assert.equal(shoukakuConv.remainingSteps.length, 0)
    assert.equal(shoukakuConv.cycleSteps.length, 2)
    assert.equal(shoukakuConv.nextStep.fromId, 461)
    assert.equal(shoukakuConv.nextStep.toId, 466)
    assert.deepEqual(shoukakuConv.remainingTotalCost, emptyCost())
    assert.deepEqual(shoukakuConv.nodes.map(n => n.role), ['past', 'past', 'current', 'cycle'])

    // 加賀 3-way cycle: Lv.83 exposes isInCycle and keeps nextStep originating from current form 610
    const kagaLv83 = getShipFullRemodelTree(610, 83, sample$Ships, null, sampleRemoteMaterials)
    assert.equal(kagaLv83.isInCycle, true)
    assert.equal(kagaLv83.cycleSteps.length, 3)
    assert.equal(kagaLv83.nextStep.fromId, 610)
    assert.equal(kagaLv83.nextStep.toId, 698)
    assert.equal(kagaLv83.status, 'upcoming')

    // Invalid api_afterlv inside cycle edges is filtered out (no fake Lv.0 Ready step)
    const badCycleShips = {
      1: { api_id: 1, api_name: 'CycA', api_aftershipid: '2', api_afterlv: 0 },
      2: { api_id: 2, api_name: 'CycB', api_aftershipid: '1', api_afterlv: 80 },
    }
    const badCycleTree = getShipFullRemodelTree(1, 50, badCycleShips, null, {})
    assert.equal(badCycleTree.cycleSteps.length, 1)
    assert.equal(badCycleTree.cycleSteps[0].fromId, 2)

    const kagaConv = getShipFullRemodelTree(610, 95, sample$Ships, null, sampleRemoteMaterials)
    assert.equal(kagaConv.status, 'convertible')
    assert.equal(kagaConv.isInCycle, true)
    assert.equal(kagaConv.cycleSteps.length, 3)
    assert.equal(kagaConv.nextStep.fromId, 610)
    assert.equal(kagaConv.nextStep.toId, 698)
    assert.deepEqual(kagaConv.nodes.map(n => n.role), ['past', 'past', 'cycle', 'cycle', 'current'])

    // 宗谷 pure 3-way cycle: Lv.30 upcoming vs Lv.60 convertible, no node marked 'past'
    const soyaLv30 = getShipFullRemodelTree(699, 30, sample$Ships, null, sampleRemoteMaterials)
    assert.equal(soyaLv30.status, 'upcoming')
    assert.equal(soyaLv30.isInCycle, true)
    assert.equal(soyaLv30.cycleStartIdx, 0)
    assert.ok(soyaLv30.nodes.every(n => n.role !== 'past'))
    assert.equal(soyaLv30.nodes.filter(n => n.role === 'upcoming').length, 2)

    const soyaLv60 = getShipFullRemodelTree(699, 60, sample$Ships, null, sampleRemoteMaterials)
    assert.equal(soyaLv60.status, 'convertible')
    assert.equal(soyaLv60.isInCycle, true)
    assert.equal(soyaLv60.cycleStartIdx, 0)
    assert.equal(soyaLv60.cycleSteps.length, 3)
    assert.equal(soyaLv60.nextStep.toId, 645)
    assert.ok(soyaLv60.nodes.every(n => n.role !== 'past'))
    assert.equal(soyaLv60.nodes.filter(n => n.role === 'cycle').length, 2)

    // 龍鳳 asymmetric 2-way cycle: 883 (to 888 @ Lv.88) <-> 888 (to 883 @ Lv.80)
    const ryuuhouUpcoming = getShipFullRemodelTree(883, 85, sample$Ships, null, null)
    assert.equal(ryuuhouUpcoming.status, 'upcoming')
    assert.equal(ryuuhouUpcoming.nextStep.toId, 888)
    assert.equal(ryuuhouUpcoming.nextStep.levelGap, 3)
    assert.deepEqual(ryuuhouUpcoming.nodes.map(n => n.role), ['past', 'past', 'past', 'current', 'upcoming'])

    const ryuuhouConv = getShipFullRemodelTree(888, 88, sample$Ships, null, null)
    assert.equal(ryuuhouConv.status, 'convertible')
    assert.equal(ryuuhouConv.nextStep.toId, 883)
    assert.deepEqual(ryuuhouConv.nodes.map(n => n.role), ['past', 'past', 'past', 'cycle', 'current'])

    const ryuuhou888Lv79 = getShipFullRemodelTree(888, 79, sample$Ships, null, null)
    assert.equal(ryuuhou888Lv79.status, 'upcoming')
    assert.equal(ryuuhou888Lv79.nextStep.toId, 883)
    assert.equal(ryuuhou888Lv79.nextStep.levelGap, 1)
  })
})
