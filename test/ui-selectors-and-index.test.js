const { describe, it, beforeEach, afterEach } = require('node:test')
const assert = require('node:assert/strict')
const { resetWindow, mockModule, resetMocks, loadDist, clearDistCache } = require('./test-helper')

function flattenTree(node, acc = []) {
  if (!node || typeof node !== 'object') return acc
  if (Array.isArray(node)) {
    node.forEach(item => flattenTree(item, acc))
    return acc
  }
  acc.push(node)
  const children = node.children && node.children.length
    ? node.children
    : (node.props && node.props.children)
  if (Array.isArray(children)) {
    children.forEach(child => flattenTree(child, acc))
  } else if (children) {
    flattenTree(children, acc)
  }
  return acc
}

function getText(node) {
  if (node == null || typeof node === 'boolean') return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(getText).join('')
  if (typeof node === 'object') {
    const children = node.children && node.children.length
      ? node.children
      : (node.props && node.props.children)
    return getText(children)
  }
  return ''
}

function createHooksController() {
  let stateSlots = []
  let stateCursor = 0
  let effects = []
  let effectCursor = 0

  return {
    reset() {
      stateSlots = []
      stateCursor = 0
      effects = []
      effectCursor = 0
    },
    beginRender() {
      stateCursor = 0
      effectCursor = 0
    },
    useState(init) {
      const idx = stateCursor++
      if (!(idx in stateSlots)) {
        stateSlots[idx] = typeof init === 'function' ? init() : init
      }
      const setState = update => {
        stateSlots[idx] = typeof update === 'function' ? update(stateSlots[idx]) : update
      }
      return [stateSlots[idx], setState]
    },
    useEffect(fn, deps) {
      const idx = effectCursor++
      const prev = effects[idx]
      const changed = !prev || !deps || !prev.deps || deps.some((d, i) => !Object.is(d, prev.deps[i]))
      effects[idx] = { fn, deps, changed }
    },
    flushEffects() {
      effects.forEach(e => {
        if (e && e.changed) {
          e.changed = false
          e.fn()
        }
      })
    },
    render(comp, props) {
      this.beginRender()
      return comp(props)
    },
  }
}

function installUiMocks({ connectCapture = null, hooks = null, fuseSpy = null } = {}) {
  const ReactMock = {
    Component: class Component {
      constructor(props) { this.props = props || {} }
      setState(update) {
        const next = typeof update === 'function' ? update(this.state || {}) : update
        this.state = { ...(this.state || {}), ...next }
      }
    },
    memo: comp => {
      const wrapped = props => comp(props)
      wrapped._inner = comp
      return wrapped
    },
    createElement: (type, props, ...children) => ({ type, props: props || {}, children }),
    Fragment: Symbol('Fragment'),
    useState: init => (hooks ? hooks.useState(init) : [typeof init === 'function' ? init() : init, () => {}]),
    useEffect: (fn, deps) => (hooks ? hooks.useEffect(fn, deps) : undefined),
    useMemo: fn => fn(),
    useRef: init => ({ current: init }),
  }

  const styledTag = () => () => 'StyledComponent'
  const styled = new Proxy(styledTag, {
    get: () => () => 'StyledComponent',
  })

  const bpStub = new Proxy({}, {
    get: (_, prop) => {
      if (typeof prop === 'symbol' || prop === 'then') return undefined
      if (prop === '__esModule') return true
      if (prop === 'Intent') return { NONE: 'none', PRIMARY: 'primary', SUCCESS: 'success', WARNING: 'warning', DANGER: 'danger' }
      if (prop === 'Classes') return { POPOVER_DISMISS: 'bp6-popover-dismiss', MENU_ITEM: 'bp6-menu-item', TEXT_MUTED: 'bp6-text-muted' }
      return prop
    },
  })

  const propTypeValidator = Object.assign(() => null, { isRequired: () => null })
  const propTypesMock = new Proxy({}, {
    get: (_, prop) => {
      if (prop === '__esModule') return false
      if (prop === 'oneOf' || prop === 'oneOfType' || prop === 'arrayOf' || prop === 'shape') {
        return () => propTypeValidator
      }
      return propTypeValidator
    },
  })

  class FuseMock {
    constructor(items, opts = {}) {
      this.items = items || []
      this.keys = opts.keys || []
      this.setCollectionCalls = 0
      if (fuseSpy) fuseSpy.instances.push(this)
    }
    setCollection(items) {
      this.items = items || []
      this.setCollectionCalls += 1
    }
    search(query) {
      const q = String(query || '').toLowerCase()
      if (!q) return []
      // Return reversed match order when item has _rank to verify Fuse rank sorting
      const matches = this.items
        .map((item, refIndex) => ({ item, refIndex }))
        .filter(({ item }) => this.keys.some(k => {
          const val = item && item[k]
          return val !== undefined && String(val).toLowerCase().includes(q)
        }))
      if (matches.some(m => m.item._rank !== undefined)) {
        matches.sort((a, b) => (a.item._rank ?? 999) - (b.item._rank ?? 999))
      }
      return matches
    }
  }

  mockModule('react', ReactMock)
  mockModule('react-redux', {
    connect: mapStateToProps => comp => {
      if (connectCapture) connectCapture.push({ comp, mapStateToProps })
      return comp
    },
  })
  mockModule('@blueprintjs/core', bpStub)
  mockModule('styled-components', { default: styled, __esModule: true, styled })
  mockModule('views/components/etc/icon', { MaterialIcon: 'MaterialIcon', SlotitemIcon: 'SlotitemIcon' })
  mockModule('views/utils/selectors', { constSelector: s => s.const || {}, shipsSelector: s => s.info?.ships || {} })
  mockModule('fuse.js', FuseMock)
  mockModule('classnames', (...args) => args.filter(Boolean).join(' '))
  mockModule('prop-types', propTypesMock)

  return ReactMock
}

describe('utils/components/equip-ship-selector', () => {
  const sampleEquipList = [
    {
      id: 101,
      name: 'Type 3 Sonar',
      typeId: 14,
      typeName: 'Sonar',
      iconId: 18,
      ships: [
        { shipId: 11, shipName: 'Fubuki', providerId: 201, providerName: 'Fubuki Kai', level: 20 },
        { shipId: 12, shipName: 'Shirayuki', providerId: 202, providerName: 'Shirayuki Kai', level: 25 },
      ],
    },
    {
      id: 202,
      name: '94th High-Angle',
      typeId: 36,
      typeName: 'AAFD',
      iconId: 30,
      ships: [
        { shipId: 11, shipName: 'Fubuki', providerId: 426, providerName: 'Fubuki Kai Ni', level: 70 },
      ],
    },
    {
      id: 303,
      name: 'Unknown Gear',
      typeId: 0,
      typeName: 'Unknown',
      iconId: 1,
      ships: [
        { shipId: 13, shipName: '', providerId: 203, providerName: 'Hatsuyuki Kai', level: 30 },
      ],
    },
  ]
  const $equipTypes = {
    14: { api_name: 'Sonar' },
    // 36 and 999 intentionally missing to test 'Others' fallback
  }

  beforeEach(() => {
    clearDistCache()
    resetWindow()
  })

  afterEach(() => {
    resetMocks()
  })

  it('builds ship lookup and targets map with fallback and default targetLevel', () => {
    const captured = []
    installUiMocks({ connectCapture: captured })
    const EquipShipSelector = loadDist('utils/components/equip-ship-selector', { fresh: true })

    const inst = new EquipShipSelector({ equipList: [], $equipTypes: {}, selectedTargets: [] })
    assert.deepEqual(inst.buildShipLookup(null), {})

    const lookup = inst.buildShipLookup(sampleEquipList)
    assert.deepEqual(lookup[11], { shipName: 'Fubuki', providerId: 201, providerName: 'Fubuki Kai' })
    assert.deepEqual(lookup[12], { shipName: 'Shirayuki', providerId: 202, providerName: 'Shirayuki Kai' })

    assert.deepEqual(inst.buildTargetsMap(null, sampleEquipList), {})
    assert.deepEqual(inst.buildTargetsMap([], sampleEquipList), {})

    const mapped = inst.buildTargetsMap([
      { shipMasterId: 11, targetLevel: 70 },
      { shipMasterId: 999 },
    ], sampleEquipList)
    assert.deepEqual(mapped[11], {
      shipMasterId: 11,
      shipName: 'Fubuki',
      providerId: 201,
      providerName: 'Fubuki Kai',
      targetLevel: 70,
    })
    assert.deepEqual(mapped[999], {
      shipMasterId: 999,
      shipName: 'Ship#999',
      providerId: 999,
      providerName: '',
      targetLevel: 50,
    })

    // mapStateToProps
    assert.equal(captured.length, 1)
    const stateProps = captured[0].mapStateToProps({
      const: { $ships: {}, $equipments: {}, $equipTypes },
      info: { ships: {} },
    })
    assert.ok(Array.isArray(stateProps.equipList))
    assert.strictEqual(stateProps.$equipTypes, $equipTypes)
  })

  it('updates Fuse collection on mount/update and merges async loaded equipList while preserving edits', () => {
    installUiMocks()
    const EquipShipSelector = loadDist('utils/components/equip-ship-selector', { fresh: true })

    const inst = new EquipShipSelector({
      equipList: [],
      $equipTypes,
      selectedTargets: [
        { shipMasterId: 11, targetLevel: 55 },
        { shipMasterId: 12, targetLevel: 40 },
      ],
    })
    inst.componentDidMount()
    assert.equal(inst.fuse.setCollectionCalls, 1)
    assert.equal(inst.state.targets[11].shipName, 'Ship#11')

    // Simulate user editing target 11 level before async equip load finishes
    inst.handleTargetLevelChange(11, '80')
    delete inst.state.targets[12]

    const prevProps = inst.props
    inst.props = {
      ...prevProps,
      equipList: sampleEquipList,
    }
    inst.componentDidUpdate(prevProps)
    assert.equal(inst.fuse.setCollectionCalls, 2)
    // Preserved user edit (targetLevel 80), updated shipName/providerName
    assert.equal(inst.state.targets[11].targetLevel, 80)
    assert.equal(inst.state.targets[11].shipName, 'Fubuki')
    assert.equal(inst.state.targets[11].providerName, 'Fubuki Kai')
    // Added missing target from selectedTargets
    assert.equal(inst.state.targets[12].shipName, 'Shirayuki')
    assert.equal(inst.state.targets[12].targetLevel, 40)

    // Same equipList ref does not trigger setCollection again
    const prevProps2 = inst.props
    inst.componentDidUpdate(prevProps2)
    assert.equal(inst.fuse.setCollectionCalls, 2)
  })

  it('caches and invalidates getAvailableTypes and getGroupedEquipment', () => {
    installUiMocks()
    const EquipShipSelector = loadDist('utils/components/equip-ship-selector', { fresh: true })

    const inst = new EquipShipSelector({ equipList: sampleEquipList, $equipTypes, selectedTargets: [] })
    inst.componentDidMount()

    const types1 = inst.getAvailableTypes(sampleEquipList, $equipTypes)
    assert.strictEqual(inst.getAvailableTypes(sampleEquipList, $equipTypes), types1)
    assert.deepEqual(types1.map(t => [t.id, t.name]), [
      [14, 'Sonar'],
      [36, 'Others'],
      [999, 'Others'],
    ])

    // Invalidate when $equipTypes reference changes
    const types2 = inst.getAvailableTypes(sampleEquipList, { 14: { api_name: 'Sonar2' } })
    assert.notStrictEqual(types2, types1)
    assert.equal(types2[0].name, 'Sonar2')

    const emptyFilter = new Set()
    const grouped1 = inst.getGroupedEquipment(sampleEquipList, '', emptyFilter)
    assert.strictEqual(inst.getGroupedEquipment(sampleEquipList, '', emptyFilter), grouped1)
    assert.deepEqual(grouped1.sortedTypeIds, ['14', '36', '999'])

    // Fuse search filters correctly
    const searched = inst.getGroupedEquipment(sampleEquipList, 'sonar', emptyFilter)
    assert.deepEqual(searched.sortedTypeIds, ['14'])
    assert.equal(searched.groups['14'][0].id, 101)

    // selectedTypeIds filters correctly including fallback 999
    const filtered = inst.getGroupedEquipment(sampleEquipList, '', new Set([36, 999]))
    assert.deepEqual(filtered.sortedTypeIds, ['36', '999'])
  })

  it('handles search, type/expand toggles, ship check/uncheck, level edits, batch apply, remove, and render states', () => {
    installUiMocks()
    const EquipShipSelector = loadDist('utils/components/equip-ship-selector', { fresh: true })
    const changes = []

    // Empty state
    const emptyInst = new EquipShipSelector({ equipList: [], $equipTypes, selectedTargets: [] })
    assert.match(getText(emptyInst.render()), /No equipment data/)

    const inst = new EquipShipSelector({
      equipList: sampleEquipList,
      $equipTypes,
      selectedTargets: [],
      onChange: val => changes.push(val),
    })
    inst.componentDidMount()

    // Search + type toggle + expand toggle
    inst.handleSearchChange({ target: { value: 'sonar' } })
    assert.equal(inst.state.search, 'sonar')
    inst.handleTypeToggle(14)
    assert.equal(inst.state.selectedTypeIds.has(14), true)
    inst.handleTypeToggle(14)
    assert.equal(inst.state.selectedTypeIds.has(14), false)
    inst.handleExpandToggle(101)
    assert.equal(inst.state.expandedEquipIds.has(101), true)
    inst.handleExpandToggle(101)
    assert.equal(inst.state.expandedEquipIds.has(101), false)

    // No-match render
    inst.handleSearchChange({ target: { value: 'nonexistent-xyz' } })
    assert.match(getText(inst.render()), /No equipment matches filter/)

    // Check/uncheck ship, edit target level, batch level apply (invalid/empty/valid), remove
    inst.handleSearchChange({ target: { value: '' } })
    inst.handleCheckShip(11, 'Fubuki', 201, 'Fubuki Kai')
    assert.equal(inst.state.targets[11].targetLevel, 50)
    assert.deepEqual(changes[changes.length - 1], [{ shipMasterId: 11, targetLevel: 50 }])

    // Unchecking removes target
    inst.handleCheckShip(11, 'Fubuki', 201, 'Fubuki Kai')
    assert.equal(inst.state.targets[11], undefined)

    // Editing or removing missing target is a safe no-op
    const prevChangeLen = changes.length
    inst.handleTargetLevelChange(999, '70')
    inst.handleRemoveTarget(999)
    assert.equal(changes.length, prevChangeLen)

    // Invalid batchLevel resets without notifying
    inst.handleCheckShip(11, 'Fubuki', 201, 'Fubuki Kai')
    inst.setState({ batchLevel: '999' })
    inst.handleApplyBatchLevel()
    assert.equal(inst.state.batchLevel, '')

    inst.setState({ batchLevel: '' })
    inst.handleApplyBatchLevel()
    assert.equal(inst.state.batchLevel, '')

    // Valid batchLevel applies to newly checked ship and all existing targets
    inst.setState({ batchLevel: '65' })
    inst.handleCheckShip(12, 'Shirayuki', 202, 'Shirayuki Kai')
    assert.equal(inst.state.targets[12].targetLevel, 65)
    inst.handleApplyBatchLevel()
    assert.equal(inst.state.targets[11].targetLevel, 65)
    assert.equal(inst.state.targets[12].targetLevel, 65)

    // Empty / non-numeric target level change
    inst.handleTargetLevelChange(11, '')
    assert.equal(inst.state.targets[11].targetLevel, '')
    inst.handleTargetLevelChange(11, 'abc')
    assert.equal(inst.state.targets[11].targetLevel, '')
    inst.handleTargetLevelChange(11, '72')
    assert.equal(inst.state.targets[11].targetLevel, 72)

    // Remove target
    inst.handleRemoveTarget(12)
    assert.equal(inst.state.targets[12], undefined)

    // Populated render exercising inline handlers
    inst.handleExpandToggle(101)
    inst.handleExpandToggle(303)
    const nodes = flattenTree(inst.render())
    const typeTile = nodes.find(n => n.type === 'div' && n.props.title === 'Sonar')
    assert.ok(typeTile)
    typeTile.props.onClick()
    assert.equal(inst.state.selectedTypeIds.has(14), true)
    const typeCheckbox = nodes.find(n => n.type === 'Checkbox' && typeof n.props.onClick === 'function')
    let stopped = false
    typeCheckbox.props.onClick({ stopPropagation: () => { stopped = true } })
    assert.equal(stopped, true)
    typeCheckbox.props.onChange()
    assert.equal(inst.state.selectedTypeIds.has(14), false)

    // Expanded ship checkbox + numeric input + batch numeric input + remove tag
    const shipCb = nodes.find(n => n.type === 'Checkbox' && n.props.label === 'Shirayuki')
    shipCb.props.onChange()
    assert.ok(inst.state.targets[12])
    const fallbackCb = nodes.find(n => n.type === 'Checkbox' && n.props.label === 'Hatsuyuki Kai')
    assert.ok(fallbackCb)
    const numInputs = nodes.filter(n => n.type === 'NumericInput')
    numInputs[0].props.onValueChange(88, '88')
    assert.equal(inst.state.targets[11].targetLevel, 88)
    numInputs[numInputs.length - 1].props.onValueChange(77, '77')
    assert.equal(inst.state.batchLevel, '77')
    const expandDiv = nodes.find(n => n.type === 'div' && n.props.style && n.props.style.cursor === 'pointer' && n.props.style.gap === 8)
    expandDiv.props.onClick()
    const removeTag = nodes.find(n => n.type === 'Tag' && typeof n.props.onRemove === 'function')
    removeTag.props.onRemove()
    assert.equal(inst.state.targets[11], undefined)

    // notifyChange without onChange prop is safe
    const noCbInst = new EquipShipSelector({ equipList: sampleEquipList, $equipTypes, selectedTargets: [] })
    assert.doesNotThrow(() => noCbInst.handleCheckShip(11, 'Fubuki', 201, 'Fubuki Kai'))
  })
})

describe('utils/components/map-selector', () => {
  beforeEach(() => {
    clearDistCache()
    resetWindow()
  })

  afterEach(() => {
    resetMocks()
  })

  it('groups worlds, toggles/removes maps with coercion, and closes popover', () => {
    installUiMocks()
    const MapSelector = loadDist('utils/components/map-selector', { fresh: true })
    const changes = []
    const inst = new MapSelector({ value: [15, '71'], onChange: v => changes.push(v) })

    assert.deepEqual(inst.worlds, ['1', '2', '3', '4', '5', '6', '7'])
    assert.ok(inst.worldGroups['1'].includes('15'))
    assert.ok(inst.worldGroups['7'].includes('71'))
    assert.equal(inst.state.activeWorld, '1')

    // Add (number coerced to string)
    inst.toggleMap(53)
    assert.deepEqual(changes[0], [15, '71', '53'])
    // Remove (string matching number)
    inst.toggleMap('15')
    assert.deepEqual(changes[1], ['71'])
    // handleTagRemove
    inst.handleTagRemove(71)
    assert.deepEqual(changes[2], [15])

    // Default value = []
    const emptyInst = new MapSelector({ onChange: v => changes.push(v) })
    emptyInst.toggleMap(21)
    assert.deepEqual(changes[3], ['21'])
    emptyInst.handleTagRemove('21')
    assert.deepEqual(changes[4], [])

    // closePopover resets isOpen and searchQuery
    inst.setState({ isOpen: true, searchQuery: '7-' })
    inst.closePopover()
    assert.equal(inst.state.isOpen, false)
    assert.equal(inst.state.searchQuery, '')
  })

  it('renders placeholder, selected tags, frequent maps, and popover tabs/search/empty results', () => {
    installUiMocks()
    const MapSelector = loadDist('utils/components/map-selector', { fresh: true })
    const changes = []

    const emptyInst = new MapSelector({ value: [], onChange: v => changes.push(v) })
    const emptyTree = emptyInst.render()
    assert.match(getText(emptyTree), /Click to select maps/)
    const emptyNodes = flattenTree(emptyTree)
    const popover = emptyNodes.find(n => n.type === 'Popover')
    assert.equal(popover.props.content, undefined)
    // Open popover keeps searchQuery; close clears it
    emptyInst.setState({ searchQuery: '1-' })
    popover.props.onInteraction(true)
    assert.equal(emptyInst.state.isOpen, true)
    assert.equal(emptyInst.state.searchQuery, '1-')
    popover.props.onInteraction(false)
    assert.equal(emptyInst.state.isOpen, false)
    assert.equal(emptyInst.state.searchQuery, '')

    const inst = new MapSelector({ value: ['15', 71, '999'], onChange: v => changes.push(v) })
    const nodes = flattenTree(inst.render())
    // Frequent map tag click toggles map
    const freqTags = nodes.filter(n => n.type === 'Tag' && n.props.interactive)
    assert.ok(freqTags.length > 0)
    freqTags[0].props.onClick()
    assert.deepEqual(changes[0], [71, '999'])

    // Selected map tag onRemove (999 excluded because not in EXP_BY_POI_DB)
    const removableTags = nodes.filter(n => n.type === 'Tag' && typeof n.props.onRemove === 'function')
    assert.equal(removableTags.length, 2)
    let stopped = false
    removableTags[0].props.onRemove({ stopPropagation: () => { stopped = true } })
    assert.equal(stopped, true)
    assert.deepEqual(changes[1], [71, '999'])

    // Popover content with empty query -> vertical world tabs
    inst.setState({ isOpen: true, searchQuery: '   ' })
    const popNodes = flattenTree(inst.renderPopoverContent())
    const tabs = popNodes.find(n => n.type === 'Tabs')
    assert.ok(tabs)
    assert.equal(tabs.props.vertical, true)
    tabs.props.onChange('7')
    assert.equal(inst.state.activeWorld, '7')
    const tab7 = flattenTree(inst.renderPopoverContent()).find(n => n.type === 'Tab' && n.props.id === '7')
    const panelItems = flattenTree(tab7.props.panel).filter(n => n.type === 'MenuItem')
    const item71 = panelItems.find(m => m.props.text === '7-1')
    assert.equal(item71.props.icon, 'tick')
    item71.props.onClick()
    assert.deepEqual(changes[2], ['15', '999'])

    // Search input matching formatMapName
    const searchInput = popNodes.find(n => n.type === 'InputGroup')
    searchInput.props.onChange({ target: { value: '7-4' } })
    const searchNodes = flattenTree(inst.renderPopoverContent())
    const searchMenuItems = searchNodes.filter(n => n.type === 'MenuItem')
    assert.equal(searchMenuItems.length, 1)
    assert.equal(searchMenuItems[0].props.text, '7-4')
    assert.equal(searchMenuItems[0].props.icon, 'blank')
    searchMenuItems[0].props.onClick()
    assert.deepEqual(changes[3], ['15', 71, '999', '74'])

    // Empty search result
    inst.setState({ searchQuery: '9-9' })
    assert.match(getText(inst.renderPopoverContent()), /No results/)
  })
})

describe('utils/components/ship-selector', () => {
  beforeEach(() => {
    clearDistCache()
    resetWindow()
  })

  afterEach(() => {
    resetMocks()
  })

  it('tests ShipSelectorImpl labels, placeholder, disabled state, and both mapStateToProps', () => {
    const captured = []
    installUiMocks({ connectCapture: captured })
    const mod = loadDist('utils/components/ship-selector', { fresh: true })
    const ShipSelectorImpl = mod.default
    const MasterShipSelector = mod.MasterShipSelector

    assert.equal(captured.length, 2)
    const state = {
      const: {
        $ships: {
          11: { api_id: 11, api_name: 'Fubuki', api_yomi: 'ふぶき', api_stype: 2 },
        },
      },
      info: {
        ships: {
          101: { api_id: 101, api_ship_id: 11, api_lv: 42, api_exp: [1000] },
        },
      },
      config: {
        plugin: {
          'poi-plugin-leveling-plan': {
            plans: {
              p101: { id: 'p101', type: 'normal', shipId: 101, shipMasterId: 11, targetLevel: 70, completed: false },
            },
          },
        },
      },
    }
    const instProps = captured[0].mapStateToProps(state)
    const masterProps = captured[1].mapStateToProps(state)
    assert.equal(instProps.mode, 'instance')
    assert.equal(instProps.activePlanByShipId[101].id, 'p101')
    assert.equal(masterProps.mode, 'master')
    assert.equal(masterProps.activePlanByShipId, undefined)

    const selected = []
    const activePlanMap = { 101: { id: 'p101', shipId: 101, targetLevel: 70 } }
    const instanceComp = new ShipSelectorImpl({
      value: 101,
      mode: 'instance',
      ships: [{ api_id: 101, api_name: 'Fubuki', api_lv: 42 }],
      activePlanByShipId: activePlanMap,
      onChange: id => selected.push(id),
    })
    const instanceNodes = flattenTree(instanceComp.render())
    const btn1 = instanceNodes.find(n => n.type === 'Button')
    assert.equal(btn1.props.text, 'Fubuki (Lv.42)')
    const instPopover = instanceNodes.find(n => n.type === 'Popover')
    assert.strictEqual(instPopover.props.content.props.activePlanByShipId, activePlanMap)
    instanceComp.handleSelect(101)
    assert.deepEqual(selected, [101])

    const masterComp = new ShipSelectorImpl({
      value: '11',
      mode: 'master',
      ships: [{ api_id: 11, api_name: 'Fubuki', api_lv: 1 }],
      onChange: () => {},
      disabled: true,
    })
    const masterNodes = flattenTree(masterComp.render())
    assert.equal(masterNodes.find(n => n.type === 'Popover').props.disabled, true)
    assert.equal(masterNodes.find(n => n.type === 'Button').props.disabled, true)
    assert.equal(masterNodes.find(n => n.type === 'Button').props.text, 'Fubuki')

    // Placeholder fallback (custom and default)
    const customPh = new ShipSelectorImpl({ value: '', placeholder: 'Pick ship', ships: [], onChange: () => {} })
    assert.equal(flattenTree(customPh.render()).find(n => n.type === 'Button').props.text, 'Pick ship')
    const defaultPh = new ShipSelectorImpl({ value: 999, ships: [], onChange: () => {} })
    assert.equal(flattenTree(defaultPh.render()).find(n => n.type === 'Button').props.text, 'Select a ship')

    assert.strictEqual(MasterShipSelector, ShipSelectorImpl)
  })

  it('tests ShipSelectorMenu Fuse ranking, sorting, category filtering, clear, and componentDidUpdate', () => {
    installUiMocks()
    const ShipSelectorImpl = loadDist('utils/components/ship-selector', { fresh: true }).default

    const instanceShips = [
      { api_id: 1, api_name: 'Kagero', api_yomi: 'かげろう', api_stype: 2, api_lv: 50, api_exp: 100, _rank: 1 },
      { api_id: 2, api_name: 'Fubuki', api_yomi: 'ふぶき', api_stype: 2, api_lv: 50, api_exp: 500, _rank: 0 },
      { api_id: 3, api_name: 'Nagato', api_yomi: 'ながと', api_stype: 8, api_lv: 90, api_exp: 900, _rank: 2 },
    ]
    const picked = []
    const outer = new ShipSelectorImpl({
      value: '',
      mode: 'instance',
      ships: instanceShips,
      onChange: id => picked.push(id),
    })
    const popoverNode = flattenTree(outer.render()).find(n => n.type === 'Popover')
    const ShipSelectorMenu = popoverNode.props.content.type

    const menu = new ShipSelectorMenu({ ships: instanceShips, mode: 'instance', onSelect: id => picked.push(id) })
    const initialNodes = flattenTree(menu.render())
    // No clear button when query empty
    assert.equal(initialNodes.find(n => n.type === 'InputGroup').props.rightElement, undefined)
    const activeTab = initialNodes.find(n => n.type === 'Tab' && n.props.id === 'all')
    const items = flattenTree(activeTab.props.panel).filter(n => n.type === 'StyledComponent' && n.props.onClick)
    // Sorted by -lv, -exp -> Nagato(90), Fubuki(50/500), Kagero(50/100)
    assert.deepEqual(items.map(getText), ['Lv.90Nagato', 'Lv.50Fubuki', 'Lv.50Kagero'])
    items[0].props.onClick()
    assert.deepEqual(picked, [3])

    // Filter by category tab DD (stype 2)
    menu.handleTabChange('DD')
    const ddTab = flattenTree(menu.render()).find(n => n.type === 'Tab' && n.props.id === 'DD')
    const ddItems = flattenTree(ddTab.props.panel).filter(n => n.type === 'StyledComponent' && n.props.onClick)
    assert.deepEqual(ddItems.map(getText), ['Lv.50Fubuki', 'Lv.50Kagero'])

    // Fuse search ranks results before level
    menu.handleTabChange('all')
    menu.handleQueryChange({ target: { value: 'e' } })
    const searchNodes = flattenTree(menu.render())
    assert.ok(searchNodes.find(n => n.type === 'InputGroup').props.rightElement)
    const searchTab = searchNodes.find(n => n.type === 'Tab' && n.props.id === 'all')
    // Only Kagero has 'e' in api_name; test with 'u' or 'a' matching Fubuki(_rank:0) and Kagero(_rank:1) and Nagato(_rank:2)
    menu.handleQueryChange({ target: { value: 'a' } })
    const rankedTab = flattenTree(menu.render()).find(n => n.type === 'Tab' && n.props.id === 'all')
    const rankedItems = flattenTree(rankedTab.props.panel).filter(n => n.type === 'StyledComponent' && n.props.onClick)
    assert.deepEqual(rankedItems.map(getText), ['Lv.50Kagero', 'Lv.90Nagato'])
    assert.ok(searchTab)

    // Clear query
    menu.handleClear()
    assert.equal(menu.state.query, '')

    // componentDidUpdate calls fuse.setCollection only on ships ref change
    const prevProps = menu.props
    menu.componentDidUpdate(prevProps)
    assert.equal(menu.fuse.setCollectionCalls, 0)
    menu.props = { ...prevProps, ships: [...instanceShips] }
    menu.componentDidUpdate(prevProps)
    assert.equal(menu.fuse.setCollectionCalls, 1)

    // Master mode sorts by api_name and omits Lv. and In Plan tag even if activePlanByShipId matches
    const masterShips = [
      { api_id: 2, api_name: 'Zuiho', api_yomi: 'ずいほう', api_stype: 7 },
      { api_id: 1, api_name: 'Akagi', api_yomi: 'あかぎ', api_stype: 11 },
    ]
    const masterMenu = new ShipSelectorMenu({
      ships: masterShips,
      mode: 'master',
      activePlanByShipId: { 2: { id: 'p2', shipId: 2, targetLevel: 70 } },
      onSelect: () => {},
    })
    const masterTab = flattenTree(masterMenu.render()).find(n => n.type === 'Tab' && n.props.id === 'all')
    const masterItems = flattenTree(masterTab.props.panel).filter(n => n.type === 'StyledComponent' && n.props.onClick)
    assert.deepEqual(masterItems.map(getText), ['Akagi', 'Zuiho'])
    assert.equal(flattenTree(masterTab.props.panel).filter(n => n.type === 'Tag').length, 0)

    // Instance mode renders In Plan tag only for matching ship while keeping it clickable
    const inPlanPicked = []
    const taggedMenu = new ShipSelectorMenu({
      ships: instanceShips,
      mode: 'instance',
      activePlanByShipId: { 2: { id: 'p2', shipId: 2, targetLevel: 70 } },
      onSelect: id => inPlanPicked.push(id),
    })
    const taggedTab = flattenTree(taggedMenu.render()).find(n => n.type === 'Tab' && n.props.id === 'all')
    const taggedItems = flattenTree(taggedTab.props.panel).filter(n => n.type === 'StyledComponent' && n.props.onClick)
    assert.equal(taggedItems.length, 3)
    const nagatoTags = flattenTree(taggedItems[0]).filter(n => n.type === 'Tag')
    const fubukiTags = flattenTree(taggedItems[1]).filter(n => n.type === 'Tag')
    const kageroTags = flattenTree(taggedItems[2]).filter(n => n.type === 'Tag')
    assert.equal(nagatoTags.length, 0)
    assert.equal(fubukiTags.length, 1)
    assert.equal(getText(fubukiTags[0]), 'In Plan')
    assert.equal(kageroTags.length, 0)
    taggedItems[1].props.onClick()
    assert.deepEqual(inPlanPicked, [2])
  })
})

describe('utils/components/plan-list & farming-plan-list', () => {
  beforeEach(() => {
    clearDistCache()
    resetWindow()
  })

  afterEach(() => {
    resetMocks()
  })

  it('tests PlanList filter switching, empty/populated rendering, and mapStateToProps', () => {
    const captured = []
    installUiMocks({ connectCapture: captured })
    const PlanList = loadDist('utils/components/plan-list', { fresh: true })

    const entry = captured.find(c => c.comp === PlanList)
    assert.ok(entry)
    const mapped = entry.mapStateToProps({
      const: { $ships: {}, $equips: { 129: { api_id: 129, api_name: '熟練見張員' } } },
      info: { ships: {}, resources: [100, 200, 300, 400], useitems: { 57: { api_count: 1 } } },
    })
    assert.deepEqual(mapped.allPlans, [])
    assert.deepEqual(mapped.activePlans, [])
    assert.deepEqual(mapped.completedPlans, [])
    assert.deepEqual(mapped.resources, [100, 200, 300, 400])
    assert.deepEqual(mapped.equips, {})
    assert.equal(mapped.$equips[129].api_name, '熟練見張員')
    assert.equal(mapped.planColumns, 'double')

    const singleMapped = entry.mapStateToProps({
      const: { $ships: {} },
      info: { ships: {} },
      config: { plugin: { 'poi-plugin-leveling-plan': { settings: { planColumns: 'single' } } } },
    })
    assert.equal(singleMapped.planColumns, 'single')

    const activePlan = { id: 'a1', shipName: 'Fubuki' }
    const donePlan = { id: 'c1', shipName: 'Akagi', completed: true }
    const comp = new PlanList({
      allPlans: [activePlan, donePlan],
      activePlans: [activePlan],
      completedPlans: [donePlan],
      onEdit: () => {},
      onDelete: () => {},
      onComplete: () => {},
      $ships: {},
      resources: [],
      useitems: {},
      kaisouMaterials: {},
      showShipAvatar: true,
    })

    // Default active
    let nodes = flattenTree(comp.render())
    assert.equal(nodes.filter(n => n.props.planDetail).length, 1)
    assert.equal(nodes.find(n => n.props.planDetail).props.planDetail.id, 'a1')

    // Click Completed button
    const btns = nodes.filter(n => n.type === 'Button')
    btns[1].props.onClick()
    assert.equal(comp.state.activeFilter, 'completed')
    nodes = flattenTree(comp.render())
    assert.equal(nodes.find(n => n.props.planDetail).props.planDetail.id, 'c1')

    // Click All button
    btns[2].props.onClick()
    assert.equal(comp.state.activeFilter, 'all')
    nodes = flattenTree(comp.render())
    assert.equal(nodes.filter(n => n.props.planDetail).length, 2)

    // Back to Active
    btns[0].props.onClick()
    assert.equal(comp.state.activeFilter, 'active')

    // Empty state
    const emptyComp = new PlanList({
      allPlans: [],
      activePlans: [],
      completedPlans: [],
      $ships: {},
      resources: [],
      useitems: {},
      kaisouMaterials: {},
      showShipAvatar: false,
    })
    const emptyNodes = flattenTree(emptyComp.render())
    const nis = emptyNodes.find(n => n.type === 'NonIdealState')
    assert.ok(nis)
    assert.equal(nis.props.title, 'No plans yet')
  })

  it('tests FarmingPlanList empty/populated rendering and mapStateToProps', () => {
    const captured = []
    installUiMocks({ connectCapture: captured })
    const FarmingPlanList = loadDist('utils/components/farming-plan-list', { fresh: true })

    const entry = captured.find(c => c.comp === FarmingPlanList)
    assert.ok(entry)
    const mapped = entry.mapStateToProps({
      const: { $ships: {} },
      info: { ships: {} },
    })
    assert.deepEqual(mapped.plans, [])
    assert.equal(mapped.showShipAvatar, true)

    const emptyNodes = flattenTree(FarmingPlanList({ plans: [], showShipAvatar: true }))
    const nis = emptyNodes.find(n => n.type === 'NonIdealState')
    assert.ok(nis)
    assert.equal(nis.props.title, 'No farming plans yet')

    const onEdit = () => {}
    const onDelete = () => {}
    const populatedNodes = flattenTree(FarmingPlanList({
      plans: [{ id: 'f1', type: 'farming' }, { id: 'f2', type: 'farming' }],
      showShipAvatar: false,
      onEdit,
      onDelete,
    }))
    const items = populatedNodes.filter(n => n.props.planDetail)
    assert.equal(items.length, 2)
    assert.equal(items[0].props.showShipAvatar, false)
    assert.strictEqual(items[0].props.onEdit, onEdit)
    assert.strictEqual(items[0].props.onDelete, onDelete)
  })
})

describe('utils/components/plan-item RemodelCostDisplay', () => {
  beforeEach(() => {
    clearDistCache()
    resetWindow()
  })

  afterEach(() => {
    resetMocks()
  })

  it('renders empty message, ammo/steel/material/consumable with and without shortages', () => {
    installUiMocks()
    const { RemodelCostDisplay } = loadDist('utils/components/plan-item', { fresh: true })
    const inner = RemodelCostDisplay._inner

    assert.match(getText(inner({ cost: null })), /No remodel required/)
    assert.match(getText(inner({ cost: { ammo: 0, steel: 0, consumable: {} } })), /No remodel required/)

    // With shortages across ammo, steel, material id 2 (devmat, idx 6), rare consumable id 58 (blueprint)
    const shortTree = inner({
      cost: {
        ammo: 1000,
        steel: 2000,
        consumable: { 2: 50, 58: 2 },
      },
      resources: [0, 600, 1500, 0, 20, 0, 0, 0],
      useitems: { 58: { api_count: 1 } },
    })
    const shortNodes = flattenTree(shortTree)
    const shortTags = shortNodes.filter(n => n.type === 'Tag' && n.props.intent === 'danger').map(getText)
    assert.deepEqual(shortTags, ['-400', '-500', '-30', '-1'])
    assert.ok(shortNodes.some(n => n.type === 'MaterialIcon' && n.props.materialId === 2))
    assert.ok(shortNodes.some(n => n.type === 'MaterialIcon' && n.props.materialId === 3))
    assert.ok(shortNodes.some(n => n.type === 'MaterialIcon' && n.props.materialId === 5))
    assert.ok(shortNodes.some(n => typeof n.type === 'function' && n.props.useitemId === 58))

    // Without shortages (and omitting useitems defaults to {})
    const okTree = inner({
      cost: {
        ammo: 500,
        steel: 600,
        consumable: { 2: 10, 58: 0 },
      },
      resources: [0, 1000, 1000, 0, 50, 0, 0, 0],
      useitems: undefined,
    })
    const okNodes = flattenTree(okTree)
    assert.equal(okNodes.filter(n => n.type === 'Tag' && n.props.intent === 'danger').length, 0)

    // Equipment-only cost does not show "No remodel required" and respects detail vs aggregate scope
    const equipCost = {
      ammo: 0,
      steel: 0,
      consumable: {},
      equipment: [{ id: 129, count: 1, stars: 10 }],
    }
    const $equips = { 129: { api_id: 129, api_name: '熟練見張員', api_type: [0, 0, 39, 32] } }
    const aggEquipTree = inner({ cost: equipCost, resources: [], useitems: {}, equips: {}, $equips })
    assert.doesNotMatch(getText(aggEquipTree), /No remodel required/)
    const aggEquipNodes = flattenTree(aggEquipTree)
    assert.equal(aggEquipNodes.filter(n => n.type === 'Tag' && n.props.intent === 'danger').length, 1)
    const iconWrapper = aggEquipNodes.find(n => n.type === 'span' && n.props.className === 'slotitem-icon-sm')
    assert.ok(iconWrapper)
    assert.ok(iconWrapper.children.some(c => c && c.type === 'SlotitemIcon' && c.props.slotitemId === 32))
    const detailEquipTree = inner({ cost: equipCost, resources: [], useitems: {}, equips: {}, $equips, scope: 'detail' })
    assert.equal(flattenTree(detailEquipTree).filter(n => n.type === 'Tag' && n.props.intent === 'danger').length, 0)

    // Cost containing only invalid equipment ({ id: 0, count: 1 }) shows "No remodel required"
    const invalidEquipTree = inner({
      cost: { ammo: 0, steel: 0, consumable: {}, equipment: [{ id: 0, count: 1 }] },
      resources: [],
      useitems: {},
      equips: {},
      $equips,
    })
    assert.match(getText(invalidEquipTree), /No remodel required/)
  })
})

describe('utils/components/plan-settings nested MapExperienceOverview & SyncCard', () => {
  beforeEach(() => {
    clearDistCache()
    resetWindow()
  })

  afterEach(() => {
    resetMocks()
  })

  function extractNestedComponents(hooks) {
    installUiMocks({ hooks })
    const PlanSettings = loadDist('utils/components/plan-settings', { fresh: true })
    const inst = new PlanSettings({
      settings: { defaultRank: 0, defaultIsFlagship: true, defaultIsMVP: false, showShipAvatar: true },
      personalStats: {},
      equipSyncMeta: null,
      kaisouSyncMeta: null,
      plans: {},
      orphanInfo: { dockLoaded: false, orphanPlans: [] },
      onSave: () => {},
    })
    const nodes = flattenTree(inst.render())
    const mapOverviewNode = nodes.find(n => typeof n.type === 'function' && n.props && 'personalStats' in n.props)
    const syncCardNodes = nodes.filter(n => typeof n.type === 'function' && n.props && 'syncFnName' in n.props)
    return {
      MapExperienceOverview: mapOverviewNode.type,
      SyncCard: syncCardNodes[0].type,
      equipSyncProps: syncCardNodes[0].props,
      kaisouSyncProps: syncCardNodes[1].props,
    }
  }

  it('renders MapExperienceOverview with personalOnly, search by mapName/mapId, samplesInsufficient, and No results', () => {
    const hooks = createHooksController()
    const { MapExperienceOverview } = extractNestedComponents(hooks)

    const personalStats = {
      74: { count: 35, average: 250.9 },
      15: { count: 5, average: 120.4 },
    }

    // Default render shows all maps, insufficient samples warning for 1-5, Personal tag for 7-4
    let tree = hooks.render(MapExperienceOverview, { personalStats })
    let text = getText(tree)
    assert.match(text, /7-4/)
    assert.match(text, /1-5/)
    assert.match(text, /Samples Insufficient/)
    assert.match(text, /Personal/)

    // Toggle personalOnly -> only 7-4 remains
    const sw = flattenTree(tree).find(n => n.type === 'Switch')
    sw.props.onChange({ target: { checked: true } })
    tree = hooks.render(MapExperienceOverview, { personalStats })
    const personalRows = flattenTree(tree).filter(n => n.type === 'tr')
    // header row + 1 data row
    assert.equal(personalRows.length, 2)
    assert.match(getText(personalRows[1]), /7-4/)
    assert.match(getText(personalRows[1]), /250/)

    // Turn off personalOnly, search by mapId '15'
    sw.props.onChange({ target: { checked: false } })
    tree = hooks.render(MapExperienceOverview, { personalStats })
    const input = flattenTree(tree).find(n => n.type === 'InputGroup')
    input.props.onChange({ target: { value: '15' } })
    tree = hooks.render(MapExperienceOverview, { personalStats })
    const idRows = flattenTree(tree).filter(n => n.type === 'tr')
    assert.equal(idRows.length, 2)
    assert.match(getText(idRows[1]), /1-5/)

    // Search by mapName '7-4'
    input.props.onChange({ target: { value: '7-4' } })
    tree = hooks.render(MapExperienceOverview, { personalStats })
    const nameRows = flattenTree(tree).filter(n => n.type === 'tr')
    assert.equal(nameRows.length, 2)
    assert.match(getText(nameRows[1]), /7-4/)

    // No results row
    input.props.onChange({ target: { value: 'no-such-map' } })
    tree = hooks.render(MapExperienceOverview, { personalStats })
    assert.match(getText(tree), /No results/)
  })

  it('renders SyncCard formatTime variants and handleSync success/unchanged/failure/reject', async () => {
    const hooks = createHooksController()
    const syncState = {
      equipFn: async () => ({ success: true, unchanged: false, meta: { updated_at: 1700000000000, equip_count: 50, ship_entry_count: 90 } }),
      kaisouFn: async () => ({ success: true, unchanged: true, meta: { updated_at: 1700000000000, kaisou_count: 30 } }),
    }
    mockModule('../../services/sync-service', {
      manualEquipSync: () => syncState.equipFn(),
      manualKaisouSync: () => syncState.kaisouFn(),
    })

    const { SyncCard, equipSyncProps, kaisouSyncProps } = extractNestedComponents(hooks)

    // Null meta -> 'No data yet'
    let tree = hooks.render(SyncCard, { ...equipSyncProps, meta: null })
    assert.match(getText(tree), /No data yet/)

    // Invalid Date-like object throwing in toLocaleString hits catch branch
    const origDate = global.Date
    const throwingMeta = { updated_at: 'trigger-throw', equip_count: 1, ship_entry_count: 2 }
    global.Date = class MockDate {
      constructor(v) { this.v = v }
      toLocaleString() {
        if (this.v === 'trigger-throw') throw new Error('bad date')
        return '2026-01-01 00:00:00'
      }
    }
    try {
      tree = hooks.render(SyncCard, { ...equipSyncProps, meta: throwingMeta })
      hooks.flushEffects()
      tree = hooks.render(SyncCard, { ...equipSyncProps, meta: throwingMeta })
      assert.match(getText(tree), /trigger-throw/)

      // Valid timestamp
      const validMeta = { updated_at: 1700000000000, equip_count: 10, ship_entry_count: 20 }
      tree = hooks.render(SyncCard, { ...equipSyncProps, meta: validMeta })
      hooks.flushEffects()
      tree = hooks.render(SyncCard, { ...equipSyncProps, meta: validMeta })
      assert.match(getText(tree), /2026-01-01 00:00:00/)

      // handleSync: success with update
      let btn = flattenTree(tree).find(n => n.type === 'Button')
      await btn.props.onClick()
      tree = hooks.render(SyncCard, { ...equipSyncProps, meta: validMeta })
      assert.match(getText(tree), /Sync completed/)
      assert.match(getText(tree), /50/)

      // handleSync: success: false with error message
      syncState.equipFn = async () => ({ success: false, error: 'HTTP 503' })
      btn = flattenTree(tree).find(n => n.type === 'Button')
      await btn.props.onClick()
      tree = hooks.render(SyncCard, { ...equipSyncProps, meta: validMeta })
      assert.match(getText(tree), /Sync failed/)
      assert.match(getText(tree), /HTTP 503/)

      // handleSync: rejected promise catch
      syncState.equipFn = async () => { throw new Error('boom') }
      btn = flattenTree(tree).find(n => n.type === 'Button')
      await btn.props.onClick()
      tree = hooks.render(SyncCard, { ...equipSyncProps, meta: validMeta })
      assert.match(getText(tree), /Sync failed/)
      assert.match(getText(tree), /boom/)
    } finally {
      global.Date = origDate
    }

    // Separate hooks instance for kaisouSyncProps unchanged path
    hooks.reset()
    let kTree = hooks.render(SyncCard, { ...kaisouSyncProps, meta: null })
    const kBtn = flattenTree(kTree).find(n => n.type === 'Button')
    await kBtn.props.onClick()
    kTree = hooks.render(SyncCard, { ...kaisouSyncProps, meta: null })
    assert.match(getText(kTree), /Already up to date/)
  })
})

describe('index.es', () => {
  beforeEach(() => {
    clearDistCache()
    resetWindow()
  })

  afterEach(() => {
    resetMocks()
  })

  it('exports window metadata, runs deferred init, catches init errors, and cleans up once on unload', async () => {
    window.config.set('poi.window.x', 120)
    window.config.set('poi.window.y', 240)

    const calls = []
    let unsubCount = 0
    const FakeArea = () => null

    mockModule('./views/leveling-plan-area', { LevelingPlanArea: FakeArea })
    mockModule('./services/auto-complete-observer', {
      initAutoCompleteObserver: () => {
        calls.push('auto')
        return () => { unsubCount += 1 }
      },
    })
    mockModule('./services/battle-observer', {
      initBattleObserver: () => { calls.push('battle') },
      stopBattleObserver: () => { calls.push('stopBattle') },
    })
    mockModule('./services/sync-service', {
      initEquipSync: () => { calls.push('equipSync') },
      initKaisouSync: () => { calls.push('kaisouSync') },
    })

    const plugin = loadDist('index', { fresh: true })
    assert.equal(plugin.windowMode, true)
    assert.strictEqual(plugin.reactClass, FakeArea)
    assert.deepEqual(plugin.windowOptions, { x: 120, y: 240, width: 820, height: 650 })

    await new Promise(resolve => setImmediate(resolve))
    await new Promise(resolve => setImmediate(resolve))
    assert.deepEqual(calls, ['auto', 'battle', 'equipSync', 'kaisouSync'])

    // Unload twice: unsubscribe only invoked once, stopBattleObserver invoked each time
    plugin.pluginWillUnload()
    plugin.pluginWillUnload()
    assert.equal(unsubCount, 1)
    assert.deepEqual(calls.slice(-2), ['stopBattle', 'stopBattle'])

    // tryInit catches errors thrown by init functions
    const origError = console.error
    const errors = []
    console.error = (...args) => errors.push(args.join(' '))
    try {
      mockModule('./services/auto-complete-observer', {
        initAutoCompleteObserver: () => { throw new Error('observer boom') },
      })
      const plugin2 = loadDist('index', { fresh: true })
      await new Promise(resolve => setImmediate(resolve))
      await new Promise(resolve => setImmediate(resolve))
      assert.ok(errors.some(e => e.includes('auto-complete observer')))
      assert.doesNotThrow(() => plugin2.pluginWillUnload())
    } finally {
      console.error = origError
    }
  })
})
