const { describe, it, beforeEach, afterEach } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const path = require('path')
const { resetWindow, mockModule, resetMocks, loadDist, clearDistCache } = require('./test-helper')

const ROOT = path.resolve(__dirname, '..')

function collectFiles(dir, ext) {
  const results = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      results.push(...collectFiles(full, ext))
    } else if (entry.name.endsWith(ext)) {
      results.push(full)
    }
  }
  return results
}

function collectSourceFiles(dir) {
  return [
    ...collectFiles(dir, '.ts'),
    ...collectFiles(dir, '.tsx'),
  ].filter(file => !file.endsWith('.d.ts'))
}

function getAllSourceFiles() {
  return [
    path.join(ROOT, 'index.ts'),
    ...collectSourceFiles(path.join(ROOT, 'views')),
    ...collectSourceFiles(path.join(ROOT, 'utils')),
    ...collectSourceFiles(path.join(ROOT, 'services')),
  ]
}

function stripComments(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1')
}

const ALLOWED_BP6_EXPORTS = new Set([
  'Alert',
  'Button',
  'ButtonGroup',
  'Callout',
  'Card',
  'Checkbox',
  'Collapse',
  'Dialog',
  'DialogBody',
  'DialogFooter',
  'FormGroup',
  'HTMLSelect',
  'HTMLTable',
  'Icon',
  'InputGroup',
  'Menu',
  'MenuItem',
  'NonIdealState',
  'NumericInput',
  'Popover',
  'ProgressBar',
  'Switch',
  'Tab',
  'Tabs',
  'Tag',
  'Tooltip',
  'Intent',
  'Classes',
  '__esModule',
])

function installUiMocks() {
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
    useState: init => [typeof init === 'function' ? init() : init, () => {}],
    useEffect: () => {},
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
      if (!ALLOWED_BP6_EXPORTS.has(prop)) {
        throw new Error(`Unexpected @blueprintjs/core import: ${String(prop)}`)
      }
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

  mockModule('react', ReactMock)
  mockModule('react-redux', { connect: () => comp => comp })
  mockModule('@blueprintjs/core', bpStub)
  mockModule('styled-components', { default: styled, __esModule: true, styled })
  mockModule('views/components/etc/icon', { MaterialIcon: 'MaterialIcon', SlotitemIcon: 'SlotitemIcon' })
  mockModule('views/utils/selectors', { constSelector: s => s.const || {}, shipsSelector: s => s.info?.ships || {} })
  class FuseMock {
    constructor(items, opts = {}) {
      this.items = items || []
      this.keys = opts.keys || []
      this.setCollectionCalls = 0
    }
    setCollection(items) {
      this.items = items || []
      this.setCollectionCalls += 1
    }
    search(query) {
      const q = String(query || '').toLowerCase()
      if (!q) return []
      return this.items
        .map((item, refIndex) => ({ item, refIndex }))
        .filter(({ item }) => this.keys.some(k => {
          const val = item && item[k]
          if (Array.isArray(val)) return val.some(v => String(v).toLowerCase().includes(q))
          return val !== undefined && String(val).toLowerCase().includes(q)
        }))
    }
  }
  mockModule('fuse.js', FuseMock)
  mockModule('classnames', (...args) => args.filter(Boolean).join(' '))
  mockModule('prop-types', propTypesMock)

  return ReactMock
}

describe('poi v12 / Blueprint 6 migration hygiene', () => {
  it('targets @blueprintjs/core ^6.0.0 in package.json and dist/package.json', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'))
    const distPkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'dist/package.json'), 'utf8'))
    assert.equal(pkg.peerDependencies['@blueprintjs/core'], '^6.0.0')
    assert.equal(distPkg.peerDependencies['@blueprintjs/core'], '^6.0.0')
  })

  it('removes react-bootstrap, overlay shim, path-extra, legacy bp classes, and native confirm/alert', () => {
    const files = getAllSourceFiles()
    assert.ok(files.length > 0)

    for (const file of files) {
      const content = stripComments(fs.readFileSync(file, 'utf8'))
      const rel = path.relative(ROOT, file)
      assert.doesNotMatch(content, /['"]react-bootstrap(?:\/[^'"]*)?['"]/, `${rel} still references react-bootstrap`)
      assert.doesNotMatch(content, /views\/components\/etc\/overlay/, `${rel} still imports deprecated overlay shim`)
      assert.doesNotMatch(content, /['"]path-extra(?:\/[^'"]*)?['"]/, `${rel} still references path-extra`)
      assert.doesNotMatch(content, /\.bp[345]-/, `${rel} still references legacy Blueprint class`)
      assert.doesNotMatch(content, /(?:^|[^.\w$])(?:window\.)?(confirm|alert)\s*\(/m, `${rel} still calls native confirm()/alert()`)
    }

    for (const cssRel of ['assets/main.css', 'dist/assets/main.css']) {
      const css = fs.readFileSync(path.join(ROOT, cssRel), 'utf8')
      assert.doesNotMatch(css, /\.bp[345]-/, `${cssRel} still has legacy Blueprint selector`)
      assert.match(css, /\.bp6-dark/)
    }
  })

  it('ensures all literal __() i18n keys exist in en-US.json (parity enforced by assets-integrity)', () => {
    const files = getAllSourceFiles()
    const usedKeys = new Set()
    const pattern = /\b__\(\s*(['"])([^'"\\]+)\1\s*\)/g

    for (const file of files) {
      const content = stripComments(fs.readFileSync(file, 'utf8'))
      let match
      while ((match = pattern.exec(content)) !== null) {
        usedKeys.add(match[2])
      }
    }

    assert.ok(usedKeys.size > 0)
    const dict = JSON.parse(fs.readFileSync(path.join(ROOT, 'i18n/en-US.json'), 'utf8'))
    for (const key of usedKeys) {
      assert.ok(key in dict, `Missing i18n key "${key}" in en-US.json`)
    }
  })
})

describe('settings & showShipAvatar defaults', () => {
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

  it('normalizes legacy/undefined configs and memoizes planSettingsSelector across unrelated config changes', () => {
    const configHelper = loadDist('utils/config-helper', { fresh: true })
    const { planSettingsSelector } = loadDist('utils/selectors', { fresh: true })

    assert.deepEqual(configHelper.DEFAULT_SETTINGS, {
      defaultRank: 0,
      defaultIsFlagship: true,
      defaultIsMVP: false,
      showShipAvatar: true,
      planColumns: 'double',
    })

    // Missing config and explicit undefined keep defaults
    assert.deepEqual(planSettingsSelector({}), configHelper.DEFAULT_SETTINGS)
    assert.deepEqual(
      configHelper.normalizeSettings({ defaultRank: 2, showShipAvatar: undefined, planColumns: 'triple' }),
      { defaultRank: 2, defaultIsFlagship: true, defaultIsMVP: false, showShipAvatar: true, planColumns: 'double' },
    )
    assert.deepEqual(
      configHelper.normalizeSettings({ planColumns: 123 }),
      { ...configHelper.DEFAULT_SETTINGS, planColumns: 'double' },
    )

    // Legacy config without showShipAvatar/planColumns gets backfilled on updateSettings
    window.config.set(configHelper.KEY_SETTINGS, { defaultRank: 1, defaultIsFlagship: false, defaultIsMVP: true })
    const legacyState = { config: window._configStore }
    const s1 = planSettingsSelector(legacyState)
    assert.deepEqual(s1, { defaultRank: 1, defaultIsFlagship: false, defaultIsMVP: true, showShipAvatar: true, planColumns: 'double' })

    // Unrelated config change keeps memoized reference stability
    const s2 = planSettingsSelector({
      config: {
        ...window._configStore,
        otherPlugin: { tick: 1 },
      },
    })
    assert.strictEqual(s2, s1)

    // Explicit showShipAvatar: false and planColumns: 'single' persist across later updates
    configHelper.updateSettings({ defaultIsMVP: false })
    assert.equal(window.config.get(configHelper.KEY_SETTINGS).showShipAvatar, true)
    assert.equal(window.config.get(configHelper.KEY_SETTINGS).planColumns, 'double')
    configHelper.updateSettings({ showShipAvatar: false, planColumns: 'single' })
    configHelper.updateSettings({ defaultRank: 3 })
    assert.equal(window.config.get(configHelper.KEY_SETTINGS).showShipAvatar, false)
    assert.equal(window.config.get(configHelper.KEY_SETTINGS).planColumns, 'single')
    assert.equal(window.config.get(configHelper.KEY_SETTINGS).defaultRank, 3)
    // Invalid planColumns passed to updateSettings falls back to default
    configHelper.updateSettings({ planColumns: 'invalid' })
    assert.equal(window.config.get(configHelper.KEY_SETTINGS).planColumns, 'double')
  })

  it('normalizes and persists dockRemodelPrefs cleanly', () => {
    const configHelper = loadDist('utils/config-helper', { fresh: true })

    assert.deepEqual(configHelper.DEFAULT_DOCK_REMODEL_PREFS, {
      showConvertible: false,
      locked: [true, true],
      sortBy: 'status',
      summaryScope: 'next',
    })

    assert.deepEqual(configHelper.normalizeDockRemodelPrefs(null), configHelper.DEFAULT_DOCK_REMODEL_PREFS)
    assert.deepEqual(configHelper.normalizeDockRemodelPrefs(undefined), configHelper.DEFAULT_DOCK_REMODEL_PREFS)
    assert.deepEqual(
      configHelper.normalizeDockRemodelPrefs({
        showConvertible: 'yes',
        locked: [true],
        sortBy: 'invalid',
        summaryScope: 'invalid',
      }),
      configHelper.DEFAULT_DOCK_REMODEL_PREFS,
    )
    assert.deepEqual(
      configHelper.normalizeDockRemodelPrefs({ locked: [true, 'false'] }).locked,
      [true, true],
    )

    const saved = configHelper.updateDockRemodelPrefs({
      showConvertible: true,
      locked: [true, false],
      sortBy: 'levelGap',
      summaryScope: 'selected',
    })
    assert.deepEqual(saved, {
      showConvertible: true,
      locked: [true, false],
      sortBy: 'levelGap',
      summaryScope: 'selected',
    })
    assert.deepEqual(window.config.get(configHelper.KEY_DOCK_REMODEL_PREFS), saved)

    const partial = configHelper.updateDockRemodelPrefs({ sortBy: 'rareFirst' })
    assert.equal(partial.showConvertible, true)
    assert.deepEqual(partial.locked, [true, false])
    assert.equal(partial.sortBy, 'rareFirst')
    assert.equal(partial.summaryScope, 'selected')

    assert.deepEqual(configHelper.updateDockRemodelPrefs(), partial)
    // Invalid partial update must preserve previously valid field instead of resetting to default
    const invalidPartial = configHelper.updateDockRemodelPrefs({ showConvertible: 'bad', sortBy: 'nope' })
    assert.equal(invalidPartial.showConvertible, true)
    assert.equal(invalidPartial.sortBy, 'rareFirst')
    assert.deepEqual(invalidPartial.locked, [true, false])
    assert.equal(invalidPartial.summaryScope, 'selected')
  })
})

describe('ShipAvatarBanner, UI smoke & key handler behaviors', () => {
  beforeEach(() => {
    resetWindow()
    clearDistCache()
    installUiMocks()
  })

  afterEach(() => {
    resetMocks()
  })

  it('degrades ShipAvatarBanner cleanly and resets ErrorBoundary by key', () => {
    const { ShipAvatarBanner } = loadDist('utils/components/ship-avatar-banner', { fresh: true })
    const render = ShipAvatarBanner._inner

    assert.equal(render({ shipMasterId: 131, enabled: false }), null)
    assert.equal(render({ shipMasterId: 0, enabled: true }), null)
    assert.equal(render({ shipMasterId: 131, enabled: true }), null)
    assert.equal(render({ shipMasterId: 131, enabled: true, AvatarComponent: null }), null)

    const FakeAvatar = () => null
    const tree = render({ shipMasterId: 131, enabled: true, variant: 'card', AvatarComponent: FakeAvatar })
    assert.ok(tree)
    assert.equal(tree.props.key, 131)
    const bannerFrame = tree.children[0]
    const bannerInner = bannerFrame.children[0]
    assert.equal(bannerFrame.props.$variant, 'card')
    assert.equal(bannerFrame.props['aria-hidden'], 'true')
    assert.equal(bannerInner.children[0].type, FakeAvatar)
    assert.equal(bannerInner.children[0].props.mstId, 131)
    assert.equal(bannerInner.children[0].props.height, 46)
    assert.equal(bannerInner.children[0].props.useFixedWidth, false)
    assert.equal(bannerInner.children[0].props.useDefaultBG, false)
    assert.equal(bannerInner.children[0].props.showFullImg, undefined)

    // Verify ErrorBoundary swallows errors and renders null
    const Boundary = tree.type
    const boundary = new Boundary({ children: bannerFrame })
    boundary.state = { hasError: false }
    assert.equal(boundary.render(), bannerFrame)
    boundary.state = Boundary.getDerivedStateFromError()
    assert.equal(boundary.render(), null)

    const miniTree = render({ shipMasterId: 131, enabled: true, variant: 'mini', AvatarComponent: FakeAvatar })
    const miniFrame = miniTree.children[0]
    const miniAvatar = miniFrame.children[0].children[0]
    assert.equal(miniFrame.props.$variant, 'mini')
    assert.equal(miniAvatar.props.mstId, 131)
    assert.equal(miniAvatar.props.height, 26)
    assert.equal(miniAvatar.props.useFixedWidth, false)
    assert.equal(miniAvatar.props.useDefaultBG, false)
    assert.equal(miniAvatar.props.showFullImg, undefined)
  })

  it('loads host Avatar when views/components/etc/avatar exports Avatar and degrades when missing', () => {
    const HostAvatar = () => null
    mockModule('views/components/etc/avatar', { Avatar: HostAvatar })
    const mod1 = loadDist('utils/components/ship-avatar-banner', { fresh: true })
    const tree1 = mod1.ShipAvatarBanner._inner({ shipMasterId: 42, enabled: true })
    assert.equal(tree1.children[0].children[0].children[0].type, HostAvatar)

    mockModule('views/components/etc/avatar', {})
    const mod2 = loadDist('utils/components/ship-avatar-banner', { fresh: true })
    assert.equal(mod2.ShipAvatarBanner._inner({ shipMasterId: 42, enabled: true }), null)
  })

  it('handles LevelingPlanArea delete Alert flow and toast fallback on error', () => {
    const { LevelingPlanArea } = loadDist('views/leveling-plan-area', { fresh: true })
    const area = new LevelingPlanArea({ plans: {}, activePlansCount: 0, farmingPlansCount: 0 })
    area.handleRequestDelete('p1')
    assert.equal(area.state.pendingDeleteId, 'p1')
    area.handleCancelDelete()
    assert.equal(area.state.pendingDeleteId, null)

    const configHelper = loadDist('utils/config-helper')
    configHelper.addPlan({ id: 'pDel', shipId: 1, shipMasterId: 1, targetLevel: 50, maps: ['71'], completed: false })
    area.handleRequestDelete('pDel')
    area.handleConfirmDelete()
    assert.equal(area.state.pendingDeleteId, null)
    assert.equal(window.config.get(configHelper.KEY_PLANS).pDel, undefined)

    const toasts = []
    const origToast = window.toast
    try {
      window.toast = (msg, opts) => toasts.push({ msg, opts })
      configHelper.addPlan({ id: 'pDelFail', shipId: 2, shipMasterId: 1, targetLevel: 50, maps: ['71'], completed: false })
      const origSet = window.config.set
      window.config.set = () => { throw new Error('disk full') }
      try {
        area.handleRequestDelete('pDelFail')
        area.handleConfirmDelete()
      } finally {
        window.config.set = origSet
      }
      assert.equal(area.state.pendingDeleteId, null)
      assert.equal(toasts.length, 1)
      assert.equal(toasts[0].opts.type, 'danger')

      const findChild = (node, pred) => {
        if (!node || typeof node !== 'object') return null
        if (Array.isArray(node)) {
          for (const c of node) {
            const hit = findChild(c, pred)
            if (hit) return hit
          }
          return null
        }
        if (pred(node)) return node
        return findChild(node.children, pred)
      }

      area.handleAddPlan()
      let renderedTree = area.render()
      let formEl = findChild(renderedTree, n => n.props && Object.prototype.hasOwnProperty.call(n.props, 'onSwitchToEdit'))
      assert.equal(formEl.props.key, 'new')
      assert.strictEqual(formEl.props.onSwitchToEdit, area.handleQuickEditPlan)

      area.handleQuickAddPlan({ shipId: 42, startLevel: 18, targetLevel: 20 })
      assert.equal(area.state.showPlanForm, true)
      assert.equal(area.state.editingPlanId, null)
      assert.equal(area.state.planType, 'normal')
      assert.deepEqual(area.state.prefillPlan, { shipId: 42, startLevel: 18, targetLevel: 20 })
      area.handleTabChange('dock-remodel')
      renderedTree = area.render()
      assert.ok(renderedTree)
      formEl = findChild(renderedTree, n => n.props && Object.prototype.hasOwnProperty.call(n.props, 'onSwitchToEdit'))
      assert.equal(formEl.props.key, JSON.stringify(['prefill', 42, 20]))
      const dockEl = findChild(renderedTree, n => n.props && Object.prototype.hasOwnProperty.call(n.props, 'onQuickEditPlan'))
      assert.strictEqual(dockEl.props.onQuickEditPlan, area.handleQuickEditPlan)

      area.handleQuickAddPlan()
      assert.equal(area.state.prefillPlan, null)

      // Missing and completed plans are ignored by handleQuickEditPlan & handleEditPlan
      area.props = {
        ...area.props,
        plans: {
          pEdit: { id: 'pEdit', type: 'normal', shipId: 42, shipMasterId: 11, targetLevel: 50, maps: ['74'], completed: false },
          pDone: { id: 'pDone', type: 'normal', shipId: 43, shipMasterId: 12, targetLevel: 50, maps: ['74'], completed: true },
        },
      }
      area.handleQuickEditPlan('missingPlan', 70)
      assert.equal(area.state.editingPlanId, null)
      area.handleQuickEditPlan('pDone', 70)
      assert.equal(area.state.editingPlanId, null)
      area.handleEditPlan('missingPlan')
      assert.equal(area.state.editingPlanId, null)
      area.handleEditPlan('pDone')
      assert.equal(area.state.editingPlanId, null)

      area.handleQuickEditPlan('pEdit', 70)
      assert.equal(area.state.showPlanForm, true)
      assert.equal(area.state.editingPlanId, 'pEdit')
      assert.equal(area.state.editTargetLevelOverride, 70)
      formEl = findChild(area.render(), n => n.props && Object.prototype.hasOwnProperty.call(n.props, 'onSwitchToEdit'))
      assert.equal(formEl.props.key, JSON.stringify(['edit', 'pEdit', 70]))
      assert.equal(formEl.props.targetLevelOverride, 70)

      area.handleQuickEditPlan('pEdit', 88)
      formEl = findChild(area.render(), n => n.props && Object.prototype.hasOwnProperty.call(n.props, 'onSwitchToEdit'))
      assert.equal(formEl.props.key, JSON.stringify(['edit', 'pEdit', 88]))

      area.handleQuickEditPlan('pEdit')
      formEl = findChild(area.render(), n => n.props && Object.prototype.hasOwnProperty.call(n.props, 'onSwitchToEdit'))
      assert.equal(formEl.props.key, JSON.stringify(['edit', 'pEdit', null]))
      assert.equal(formEl.props.targetLevelOverride, null)

      // External deletion while editing keeps editingPlanSnapshot (does not flip back to Add Plan)
      // and saving warns via toast without discarding the user's open form
      const staleToasts = []
      window.toast = (msg, opts) => staleToasts.push({ msg, opts })
      area.props = { ...area.props, plans: {} }
      const snapFormEl = findChild(area.render(), n => n.props && Object.prototype.hasOwnProperty.call(n.props, 'onSwitchToEdit'))
      assert.equal(snapFormEl.props.editingPlan.id, 'pEdit')
      const delSaveRes = area.handleSavePlan({ type: 'normal', shipId: 42, shipMasterId: 11, startLevel: 10, targetLevel: 90, maps: ['74'] })
      assert.deepEqual(delSaveRes, { ok: false, reason: 'not-editable' })
      assert.equal(area.state.showPlanForm, true)
      assert.equal(staleToasts.length, 1)
      assert.equal(staleToasts[0].msg, 'This plan is no longer editable')
      assert.equal(staleToasts[0].opts.type, 'warning')

      area.handleClosePlanForm()
      assert.equal(area.state.prefillPlan, null)
      assert.equal(area.state.editTargetLevelOverride, null)
      assert.equal(area.state.editingPlanSnapshot, null)

      // Atomic addPlan guard when Redux props lag behind window.config (and double-submit race)
      configHelper.addPlan({ id: 'pConfigOnly', type: 'normal', shipId: 42, shipMasterId: 11, startLevel: 10, targetLevel: 50, maps: ['74'], completed: false })
      area.state.showPlanForm = true
      area.state.editingPlanId = null
      const lagRes = area.handleSavePlan({ id: 'pLagDup', type: 'normal', shipId: 42, shipMasterId: 11, targetLevel: 70, maps: ['74'], completed: false })
      assert.deepEqual(lagRes, { ok: false, duplicatePlanId: 'pConfigOnly' })
      assert.equal(area.state.showPlanForm, true)
      assert.equal(window.config.get(configHelper.KEY_PLANS).pLagDup, undefined)

      // Allow-paths: farming plan, different shipId, and editing existing plan
      assert.equal(area.handleSavePlan({ id: 'pFarmOk', type: 'farming', shipMasterId: 11, targetLevel: 70, maps: ['71'] }).ok, true)
      assert.ok(window.config.get(configHelper.KEY_PLANS).pFarmOk)
      assert.equal(area.state.showPlanForm, false)

      area.state.showPlanForm = true
      area.state.editingPlanId = null
      assert.equal(area.handleSavePlan({ id: 'pOtherShip', type: 'normal', shipId: 99, shipMasterId: 12, targetLevel: 70, maps: ['74'], completed: false }).ok, true)
      assert.ok(window.config.get(configHelper.KEY_PLANS).pOtherShip)
      assert.equal(area.state.showPlanForm, false)

      area.props = { ...area.props, plans: window.config.get(configHelper.KEY_PLANS) }
      area.state.showPlanForm = true
      area.state.editingPlanId = 'pConfigOnly'
      assert.equal(area.handleSavePlan({ type: 'normal', shipId: 42, shipMasterId: 11, startLevel: 10, targetLevel: 80, maps: ['74'] }).ok, true)
      assert.equal(window.config.get(configHelper.KEY_PLANS).pConfigOnly.targetLevel, 80)
      assert.equal(area.state.showPlanForm, false)
    } finally {
      window.toast = origToast
    }
  })

  it('prefills PlanForm for new normal plans, rejects duplicates, and supports targetLevelOverride on edit', () => {
    const planFormMod = loadDist('utils/components/plan-form', { fresh: true })
    const PlanForm = planFormMod.default || planFormMod
    const form = new PlanForm({
      show: true,
      planType: 'normal',
      prefill: { shipId: 42, startLevel: 18, targetLevel: 20 },
      ships: {},
      $ships: {},
      onSave: () => {},
    })
    assert.equal(form.state.shipId, 42)
    assert.equal(form.state.startLevel, '18')
    assert.equal(form.state.targetLevel, '20')

    // Ignored for farming plans
    const farmingForm = new PlanForm({
      show: true,
      planType: 'farming',
      prefill: { shipId: 42, startLevel: 18, targetLevel: 20 },
      ships: {},
      $ships: {},
      onSave: () => {},
    })
    assert.equal(farmingForm.state.shipId, '')

    // Ignored when editing an existing plan
    const editForm = new PlanForm({
      show: true,
      planType: 'normal',
      editingPlan: { id: 'p1', shipId: 9, startLevel: 5, targetLevel: 30, maps: ['15'] },
      prefill: { shipId: 42, startLevel: 18, targetLevel: 20 },
      ships: {},
      $ships: {},
      onSave: () => {},
    })
    assert.equal(editForm.state.shipId, 9)
    assert.equal(editForm.state.targetLevel, '30')

    // Editing with targetLevelOverride updates targetLevel while keeping original ship/startLevel/maps
    const overrideEditForm = new PlanForm({
      show: true,
      planType: 'normal',
      editingPlan: { id: 'p1', shipId: 9, startLevel: 5, targetLevel: 30, maps: ['15'] },
      targetLevelOverride: 70,
      ships: {},
      $ships: {},
      onSave: () => {},
    })
    assert.equal(overrideEditForm.state.shipId, 9)
    assert.equal(overrideEditForm.state.startLevel, '5')
    assert.equal(overrideEditForm.state.targetLevel, '70')
    assert.deepEqual(overrideEditForm.state.maps, ['15'])

    // Submitting a duplicate active plan is rejected, renders translated Callout + Edit existing plan button, and sets duplicatePlanId
    const orig__ = window.i18n['poi-plugin-leveling-plan'].__
    try {
      window.i18n['poi-plugin-leveling-plan'].__ = k => `[i18n]${k}`
      const i18nPlanFormMod = loadDist('utils/components/plan-form', { fresh: true })
      const I18nPlanForm = i18nPlanFormMod.default || i18nPlanFormMod
      const collect = (node, pred, acc = []) => {
        if (!node || typeof node !== 'object') return acc
        if (Array.isArray(node)) {
          node.forEach(c => collect(c, pred, acc))
          return acc
        }
        if (pred(node)) acc.push(node)
        if (Array.isArray(node.children)) node.children.forEach(c => collect(c, pred, acc))
        return acc
      }
      const textOf = (node) => {
        if (node === null || node === undefined || typeof node === 'boolean') return ''
        if (typeof node === 'string' || typeof node === 'number') return String(node)
        if (Array.isArray(node)) return node.map(textOf).join('')
        if (typeof node === 'object') return textOf(node.children)
        return ''
      }

      let dupSaved = false
      let switchedCall = null
      const dupPlans = {
        pExist: { id: 'pExist', type: 'normal', shipId: 42, shipMasterId: 11, startLevel: 1, targetLevel: 50, maps: ['74'], completed: false },
      }
      const dupForm = new I18nPlanForm({
        show: true,
        planType: 'normal',
        ships: { 42: { api_id: 42, api_ship_id: 11, api_lv: 18 } },
        $ships: { 11: { api_id: 11, api_name: '吹雪' } },
        plans: dupPlans,
        shipUniqueMap: { 11: '11' },
        onSave: () => { dupSaved = true },
        onSwitchToEdit: (id, draftTarget) => { switchedCall = { id, draftTarget } },
      })
      dupForm.state.shipId = 42
      dupForm.state.startLevel = '18'
      dupForm.state.targetLevel = '70'
      dupForm.state.maps = []
      dupForm.handleSubmit()
      assert.equal(dupSaved, false)
      // Duplicate conflict is stored separately from field errors array
      assert.deepEqual(dupForm.state.errors, ['maps array cannot be empty'])
      assert.equal(dupForm.state.duplicatePlanId, 'pExist')

      // Renders separate translated Callout and Edit existing plan button passing valid draft targetLevel
      const dupTree = dupForm.render()
      const callouts = collect(dupTree, n => n.type === 'Callout' && n.props && n.props.intent === 'danger')
      assert.equal(callouts.length, 2)
      assert.match(textOf(callouts[0]), /\[i18n\]This ship already has an active plan/)
      const switchBtns = collect(callouts[0], n => n.type === 'Button' && textOf(n).includes('[i18n]Edit existing plan'))
      assert.equal(switchBtns.length, 1)
      switchBtns[0].props.onClick()
      assert.deepEqual(switchedCall, { id: 'pExist', draftTarget: 70 })

      // Invalid draft targetLevel passes null override to onSwitchToEdit
      dupForm.state.targetLevel = '10'
      dupForm.handleSwitchToExistingPlan('pExist')
      assert.deepEqual(switchedCall, { id: 'pExist', draftTarget: null })
      dupForm.state.targetLevel = '70'

      // When target plan completes or is deleted externally, BOTH duplicate text and button disappear together
      dupForm.props = {
        ...dupForm.props,
        plans: { pExist: { ...dupPlans.pExist, completed: true } },
      }
      assert.doesNotMatch(textOf(dupForm.render()), /\[i18n\]This ship already has an active plan/)
      assert.equal(collect(dupForm.render(), n => n.type === 'Button' && textOf(n).includes('[i18n]Edit existing plan')).length, 0)
      dupForm.props = { ...dupForm.props, plans: {} }
      assert.doesNotMatch(textOf(dupForm.render()), /\[i18n\]This ship already has an active plan/)
      assert.equal(collect(dupForm.render(), n => n.type === 'Button' && textOf(n).includes('[i18n]Edit existing plan')).length, 0)

      // Early return error clears stale duplicatePlanId
      dupForm.props = { ...dupForm.props, plans: dupPlans }
      dupForm.state.shipId = 999
      dupForm.handleSubmit()
      assert.deepEqual(dupForm.state.errors, ['Ship not found'])
      assert.equal(dupForm.state.duplicatePlanId, null)

      // Changing ship clears duplicatePlanId while preserving field errors
      dupForm.state.shipId = 42
      dupForm.state.maps = []
      dupForm.handleSubmit()
      assert.equal(dupForm.state.duplicatePlanId, 'pExist')
      dupForm.handleShipChange(43)
      assert.equal(dupForm.state.duplicatePlanId, null)
      assert.deepEqual(dupForm.state.errors, ['maps array cannot be empty'])

      // Stale-props atomic rejection from config-helper still renders translated Callout + Edit button
      const configHelper = loadDist('utils/config-helper')
      configHelper.addPlan({ id: 'pRace', type: 'normal', shipId: 42, shipMasterId: 11, startLevel: 10, targetLevel: 50, maps: ['74'], completed: false })
      const raceForm = new I18nPlanForm({
        show: true,
        planType: 'normal',
        ships: { 42: { api_id: 42, api_ship_id: 11, api_lv: 18 } },
        $ships: { 11: { api_id: 11, api_name: '吹雪' } },
        plans: {},
        shipUniqueMap: { 11: '11' },
        onSave: (plan, ctx) => configHelper.addPlan(plan, ctx),
        onSwitchToEdit: (id, draftTarget) => { switchedCall = { id, draftTarget } },
      })
      raceForm.state.shipId = 42
      raceForm.state.startLevel = '18'
      raceForm.state.targetLevel = '80'
      raceForm.state.maps = ['74']
      raceForm.handleSubmit()
      raceForm.handleSubmit()
      assert.equal(Object.keys(window.config.get(configHelper.KEY_PLANS)).length, 1)
      assert.equal(raceForm.state.duplicatePlanId, 'pRace')
      assert.equal(raceForm.state.duplicateFromConfig, true)
      const raceTree = raceForm.render()
      assert.match(textOf(raceTree), /\[i18n\]This ship already has an active plan/)
      assert.equal(collect(raceTree, n => n.type === 'Button' && textOf(n).includes('[i18n]Edit existing plan')).length, 1)
    } finally {
      window.i18n['poi-plugin-leveling-plan'].__ = orig__
    }

    // Re-initializes when show transitions false -> true
    form.props = { ...form.props, prefill: { shipId: 99, startLevel: 30, targetLevel: 70 }, show: true }
    form.componentDidUpdate({ show: false })
    assert.equal(form.state.shipId, 99)
    assert.equal(form.state.startLevel, '30')
    assert.equal(form.state.targetLevel, '70')
  })

  it('handles DockRemodelFilter pure helpers and renders supertype bar / popover', () => {
    const {
      getAllStypeIds,
      toggleAllStypes,
      toggleSuperType,
      toggleSingleStype,
      soloStypes,
      toggleLockedOption,
      DockRemodelSuperTypeBar,
      DockRemodelFilterPopover,
    } = loadDist('utils/components/dock-remodel-filter', { fresh: true })

    const $shipTypes = {
      1: { api_id: 1, api_name: '海防艦' },
      2: { api_id: 2, api_name: '駆逐艦' },
      3: { api_id: 3, api_name: '軽巡洋艦' },
    }
    const allIds = getAllStypeIds($shipTypes)
    assert.deepEqual(allIds, [1, 2, 3])

    assert.deepEqual(toggleAllStypes(null), [])
    assert.equal(toggleAllStypes([2]), null)

    // Toggle DD off from all, then back on (collapses to null)
    assert.deepEqual(toggleSuperType(null, [2], allIds), [1, 3])
    assert.equal(toggleSuperType([1, 3], [2], allIds), null)

    // Partial $shipTypes: category containing an ID missing from $shipTypes still deselects cleanly
    assert.deepEqual(toggleSuperType(null, [3, 4, 21], allIds), [1, 2])

    // Solo select
    assert.deepEqual(soloStypes([2], allIds), [2])
    assert.equal(soloStypes([1, 2, 3], allIds), null)

    // Single stype toggle
    assert.deepEqual(toggleSingleStype(null, 2, allIds), [1, 3])
    assert.equal(toggleSingleStype([1, 3], 2, allIds), null)

    // Locked toggle does not mutate input array
    const origLocked = [true, true]
    assert.deepEqual(toggleLockedOption(origLocked, 0), [false, true])
    assert.deepEqual(toggleLockedOption(origLocked, 1), [true, false])
    assert.deepEqual(origLocked, [true, true])

    // Render smoke for functional components
    const bar = DockRemodelSuperTypeBar({
      $shipTypes,
      selectedStypes: [2],
      onStypesChange: () => {},
    })
    assert.ok(bar)

    const popover = DockRemodelFilterPopover({
      $shipTypes,
      selectedStypes: [2],
      fleetFilter: '0',
      planFilter: 'all',
      materialFilter: 'all',
      lockedFilter: [true, true],
      showConvertible: false,
      convertibleCount: 2,
      activeAdvancedFilterCount: 2,
      onStypesChange: () => {},
      onFleetFilterChange: () => {},
      onPlanFilterChange: () => {},
      onMaterialFilterChange: () => {},
      onLockedFilterChange: () => {},
      onShowConvertibleChange: () => {},
      onResetAll: () => {},
    })
    assert.equal(popover.type, 'Popover')
    assert.equal(popover.props.popoverClassName, 'lp-popover')
  })

  it('renders DockRemodelList filtering/sorting/budget/grid and RemodelDetailDialog without prev/next buttons', () => {
    const dockListMod = loadDist('utils/components/dock-remodel-list', { fresh: true })
    const DockRemodelList = dockListMod.default || dockListMod
    const dlgMod = loadDist('utils/components/remodel-detail-dialog', { fresh: true })
    const RemodelDetailDialog = dlgMod.default || dlgMod
    const { buildCostSummaryItems } = loadDist('utils/components/plan-item', { fresh: true })

    // Shared cost summary items builder handles ammo, steel, resource-backed materials (1..4), and useitems
    const items = buildCostSummaryItems(
      { ammo: 100, steel: 200, consumable: { 3: 10, 58: 2 }, equipment: [] },
      [0, 50, 300, 0, 0, 0, 5, 0],
      { 58: { api_count: 1 } },
    )
    assert.equal(items.length, 4)
    assert.equal(items.find(i => i.key === 'ammo').gap, 50)
    assert.equal(items.find(i => i.key === 'steel').gap, 0)
    assert.equal(items.find(i => i.key === 'c-3').gap, 5)
    assert.equal(items.find(i => i.key === 'c-58').gap, 1)

    // Empty dock
    const emptyList = new DockRemodelList({
      ships: [],
      $shipTypes: {},
      prefs: { showConvertible: false, locked: [true, true], sortBy: 'status', summaryScope: 'next' },
      resources: [],
      useitems: {},
      showShipAvatar: false,
      onQuickAddPlan: () => {},
    })
    assert.equal(emptyList.render().type, 'NonIdealState')

    const sampleShip = {
      shipId: 10,
      shipMasterId: 11,
      shipName: '吹雪',
      shipYomi: 'ふぶき',
      stype: 2,
      stypeName: '駆逐艦',
      currentLv: 10,
      currentExp: 4500,
      isLocked: true,
      fleetIndex: 0,
      activePlanId: null,
      searchableNames: ['吹雪', 'ふぶき', '吹雪改', '吹雪改二'],
      status: 'upcoming',
      isInCycle: false,
      rootId: 11,
      currentIdx: 0,
      cycleStartIdx: -1,
      nodes: [
        { masterId: 11, name: '吹雪', role: 'current', remodelLvFromPrev: null, stepCostFromPrev: null },
        { masterId: 201, name: '吹雪改', role: 'upcoming', remodelLvFromPrev: 20, stepCostFromPrev: { ammo: 100, steel: 100, consumable: {}, equipment: [] } },
      ],
      nextStep: {
        fromId: 11,
        fromName: '吹雪',
        toId: 201,
        toName: '吹雪改',
        level: 20,
        levelGap: 10,
        isReady: false,
        isReversible: false,
        stepCost: { ammo: 100, steel: 100, consumable: {}, equipment: [] },
        hasRareMaterial: false,
        hasBlueprint: false,
      },
      remainingSteps: [{
        fromId: 11,
        fromName: '吹雪',
        toId: 201,
        toName: '吹雪改',
        level: 20,
        levelGap: 10,
        isReady: false,
        isReversible: false,
        stepCost: { ammo: 100, steel: 100, consumable: {}, equipment: [] },
        hasRareMaterial: false,
        hasBlueprint: false,
      }],
      cycleSteps: [],
      remainingTotalCost: { ammo: 100, steel: 100, consumable: {}, equipment: [] },
      readyStepsCount: 0,
      hasAnyRareMaterial: false,
      hasAnyBlueprint: false,
    }

    const readyShip = {
      ...sampleShip,
      shipId: 12,
      shipMasterId: 228,
      shipName: '雪風改',
      stype: 2,
      currentLv: 75,
      isLocked: false,
      fleetIndex: -1,
      activePlanId: 'p1',
      searchableNames: ['雪風改', 'ゆきかぜ', '丹陽', '雪風改二'],
      status: 'ready',
      hasAnyRareMaterial: true,
      hasAnyBlueprint: true,
      nextStep: {
        fromId: 228,
        fromName: '雪風改',
        toId: 651,
        toName: '丹陽',
        level: 71,
        levelGap: 0,
        isReady: true,
        isReversible: false,
        stepCost: { ammo: 490, steel: 470, consumable: { 58: 1 }, equipment: [] },
        hasRareMaterial: true,
        hasBlueprint: true,
      },
      remainingSteps: [{
        fromId: 228,
        fromName: '雪風改',
        toId: 651,
        toName: '丹陽',
        level: 71,
        levelGap: 0,
        isReady: true,
        isReversible: false,
        stepCost: { ammo: 490, steel: 470, consumable: { 58: 1 }, equipment: [] },
        hasRareMaterial: true,
        hasBlueprint: true,
      }],
      remainingTotalCost: { ammo: 490, steel: 470, consumable: { 58: 1 }, equipment: [] },
    }

    const convCycleStep = {
      fromId: 461,
      fromName: '翔鶴改二',
      toId: 466,
      toName: '翔鶴改二甲',
      level: 88,
      levelGap: 0,
      isReady: true,
      isReversible: true,
      stepCost: { ammo: 1700, steel: 5700, consumable: { 3: 15 }, equipment: [] },
      hasRareMaterial: false,
      hasBlueprint: false,
    }

    const convShip = {
      ...sampleShip,
      shipId: 11,
      shipMasterId: 461,
      shipName: '翔鶴改二',
      stype: 11,
      stypeName: '正規空母',
      currentLv: 92,
      status: 'convertible',
      isInCycle: true,
      cycleStartIdx: 0,
      nodes: [
        { masterId: 461, name: '翔鶴改二', role: 'current', remodelLvFromPrev: null, stepCostFromPrev: null },
        { masterId: 466, name: '翔鶴改二甲', role: 'cycle', remodelLvFromPrev: 88, stepCostFromPrev: convCycleStep.stepCost },
      ],
      nextStep: convCycleStep,
      remainingSteps: [],
      cycleSteps: [convCycleStep],
      remainingTotalCost: { ammo: 0, steel: 0, consumable: {}, equipment: [] },
    }

    const quickEditSpy = () => {}
    const populatedList = new DockRemodelList({
      ships: [sampleShip, readyShip, convShip],
      $shipTypes: { 2: { api_id: 2, api_name: '駆逐艦' }, 11: { api_id: 11, api_name: '正規空母' } },
      prefs: { showConvertible: false, locked: [true, true], sortBy: 'status', summaryScope: 'next' },
      resources: [0, 50, 500, 0, 0, 0, 0, 0],
      useitems: {},
      showShipAvatar: false,
      onQuickAddPlan: () => {},
      onQuickEditPlan: quickEditSpy,
    })

    // Populated render tree works, forwards onQuickEditPlan to RemodelDetailDialog, and memoizes computeFilteredShips
    const populatedTree = populatedList.render()
    assert.ok(populatedTree)
    const detailChild = populatedTree.children.find(c => c && c.props && Object.prototype.hasOwnProperty.call(c.props, 'onQuickEditPlan'))
    assert.ok(detailChild)
    assert.strictEqual(detailChild.props.onQuickEditPlan, quickEditSpy)
    const filteredInfo = populatedList.computeFilteredShips()
    assert.strictEqual(populatedList.computeFilteredShips(), filteredInfo)
    assert.equal(filteredInfo.convertibleCount, 1)
    assert.equal(filteredInfo.allCount, 2)
    assert.equal(filteredInfo.readyCount, 1)
    assert.equal(filteredInfo.upcomingCount, 1)
    assert.equal(filteredInfo.filtered[0].shipId, 12) // ready first

    // Budget summary for 'next'
    const budgetNext = populatedList.computeBudgetSummary(filteredInfo.filtered)
    assert.equal(budgetNext.targetCount, 2)
    assert.equal(budgetNext.shortCount, 3) // ammo, steel, blueprint 58

    // Search matches future remodel name (丹陽 -> 雪風改)
    populatedList.setState({ query: '丹陽' })
    assert.deepEqual(populatedList.computeFilteredShips().filtered.map(s => s.shipId), [12])

    // Filter matrix & activeAdvancedFilterCount
    populatedList.setState({ query: '', selectedStypes: [2], fleetFilter: '0', planFilter: 'notInPlan', materialFilter: 'basic' })
    assert.equal(populatedList.getActiveAdvancedFilterCount(), 4)
    assert.deepEqual(populatedList.computeFilteredShips().filtered.map(s => s.shipId), [10])

    // Filtered empty state renders NonIdealState
    populatedList.setState({ fleetFilter: '3' })
    assert.equal(populatedList.computeFilteredShips().filtered.length, 0)
    assert.ok(populatedList.render())

    // Show convertible + sortBy rareFirst / levelDesc / levelGap
    populatedList.props = {
      ...populatedList.props,
      prefs: { showConvertible: true, locked: [true, true], sortBy: 'rareFirst', summaryScope: 'all' },
    }
    populatedList.setState({ selectedStypes: null, fleetFilter: 'all', planFilter: 'all', materialFilter: 'all' })
    const allWithConv = populatedList.computeFilteredShips().filtered
    assert.equal(allWithConv.length, 3)
    assert.equal(allWithConv[0].shipId, 12) // rare material first
    const budgetAll = populatedList.computeBudgetSummary(allWithConv)
    assert.equal(budgetAll.targetCount, 3)

    populatedList.props = {
      ...populatedList.props,
      prefs: { ...populatedList.props.prefs, sortBy: 'levelDesc', summaryScope: 'selected' },
    }
    assert.equal(populatedList.computeFilteredShips().filtered[0].shipId, 11) // Lv.92
    assert.equal(populatedList.computeBudgetSummary(allWithConv).targetCount, 0)

    // Checkbox selection toggles & clears cleanly
    let stopped = false
    populatedList.handleToggleSelectShip(10)({ stopPropagation: () => { stopped = true } })
    assert.equal(stopped, true)
    assert.equal(populatedList.computeBudgetSummary(allWithConv).totalSelectedCount, 1)
    assert.equal(populatedList.computeBudgetSummary(allWithConv).targetCount, 1)
    populatedList.handleClearSelectedShips()
    assert.equal(populatedList.computeBudgetSummary(allWithConv).totalSelectedCount, 0)

    // Pagination + reset + detail open/close + Fuse setCollection on ships update
    populatedList.handleLoadMore()
    assert.equal(populatedList.state.visibleLimit, 100)
    populatedList.handleOpenDetail(10)
    assert.equal(populatedList.state.detailShipId, 10)
    populatedList.handleCloseDetail()
    assert.equal(populatedList.state.detailShipId, null)
    populatedList.handleLockedPrefChange([true, false])
    assert.equal(populatedList.state.visibleLimit, 50)
    populatedList.handleResetAllFilters()
    assert.equal(populatedList.state.fleetFilter, 'all')
    // Stale Fuse collection syncs before searching on new ships ref without needing componentDidUpdate first
    const addedShip = { ...readyShip, shipId: 99, shipName: '島風', searchableNames: ['島風', 'しまかぜ'] }
    populatedList.props = { ...populatedList.props, ships: [sampleShip, readyShip, convShip, addedShip] }
    populatedList.setState({ query: '島風' })
    assert.deepEqual(populatedList.computeFilteredShips().filtered.map(s => s.shipId), [99])
    assert.equal(populatedList.fuse.setCollectionCalls, 1)
    populatedList.componentDidUpdate({ ships: [sampleShip, readyShip, convShip] })
    assert.equal(populatedList.fuse.setCollectionCalls, 1) // already synced

    // Selection count ignores removed ships
    populatedList.setState({ selectedShipIds: { 10: true, 77777: true }, query: '' })
    assert.equal(populatedList.computeBudgetSummary(allWithConv).totalSelectedCount, 1)

    // Detail dialog: null ship returns null
    const emptyDlg = new RemodelDetailDialog({ ship: null, onClose: () => {} })
    assert.equal(emptyDlg.render(), null)

    // Detail dialog: NO prev/next pagination buttons in footer, node highlight toggle, quick-add works
    let closed = false
    let added = null
    const dlg = new RemodelDetailDialog({
      ship: sampleShip,
      onClose: () => { closed = true },
      onQuickAddPlan: p => { added = p },
      resources: [0, 50, 500, 0, 0, 0, 0, 0],
      useitems: {},
      showShipAvatar: false,
    })
    dlg.handleNodeClick(sampleShip.nodes[0]) // current -> no-op
    assert.equal(dlg.getHighlightedToId(), null)
    dlg.handleNodeClick(sampleShip.nodes[1]) // upcoming -> highlight
    assert.equal(dlg.getHighlightedToId(), 201)
    dlg.handleNodeClick(sampleShip.nodes[1]) // toggle off
    assert.equal(dlg.getHighlightedToId(), null)
    dlg.handleNodeClick(sampleShip.nodes[1])
    dlg.props = { ...dlg.props, ship: convShip } // different shipId yields null highlight without setState
    assert.equal(dlg.getHighlightedToId(), null)
    dlg.props = { ...dlg.props, ship: sampleShip }

    const tree = dlg.render()
    assert.equal(tree.type, 'Dialog')
    assert.equal(tree.props.isOpen, true)
    const footer = tree.children.find(c => c && c.type === 'DialogFooter')
    assert.ok(footer)
    const footerActions = footer.props.actions
    assert.equal(footerActions.type, 'Button')
    assert.equal(footerActions.children[0], 'Close')

    dlg.handleQuickAdd(sampleShip.remainingSteps[0])
    assert.equal(closed, true)
    assert.deepEqual(added, { shipId: 10, startLevel: 10, targetLevel: 20 })

    // Detail dialog for convertible ship renders cleanly with cycle section
    const convDlg = new RemodelDetailDialog({
      ship: convShip,
      onClose: () => {},
      onQuickAddPlan: () => {},
      resources: [],
      useitems: {},
      showShipAvatar: false,
    })
    assert.equal(convDlg.render().type, 'Dialog')

    // Detail dialog deduplicates against existing active plan:
    // - covered step (activePlanTargetLv >= step.level) shows Tag, no Add/Update button
    // - higher step (activePlanTargetLv < step.level) shows Update target button calling onQuickEditPlan
    const collectNodes = (node, pred, acc = []) => {
      if (!node || typeof node !== 'object') return acc
      if (Array.isArray(node)) {
        node.forEach(c => collectNodes(c, pred, acc))
        return acc
      }
      if (pred(node)) acc.push(node)
      if (Array.isArray(node.children)) {
        node.children.forEach(c => collectNodes(c, pred, acc))
      }
      return acc
    }

    const dlgTextOf = (node) => {
      if (node === null || node === undefined || typeof node === 'boolean') return ''
      if (typeof node === 'string' || typeof node === 'number') return String(node)
      if (Array.isArray(node)) return node.map(dlgTextOf).join('')
      if (typeof node === 'object') return dlgTextOf(node.children)
      return ''
    }

    const coveredDlg = new RemodelDetailDialog({
      ship: { ...sampleShip, activePlanId: 'pCov', activePlanTargetLv: 20 },
      onClose: () => {},
      onQuickAddPlan: () => {},
      onQuickEditPlan: () => {},
      resources: [],
      useitems: {},
      showShipAvatar: false,
    })
    const coveredTree = coveredDlg.render()
    const coveredTags = collectNodes(coveredTree, n => n.type === 'Tag')
    assert.ok(coveredTags.some(t => dlgTextOf(t).includes('Covered by plan') && dlgTextOf(t).includes('Lv.20')))
    const addButtons = collectNodes(coveredTree, n => n.type === 'Button' && dlgTextOf(n).includes('Add to Plan'))
    assert.equal(addButtons.length, 0)
    const coveredUpdateButtons = collectNodes(coveredTree, n => n.type === 'Button' && dlgTextOf(n).includes('Update target to'))
    assert.equal(coveredUpdateButtons.length, 0)

    let editCall = null
    let editClosed = false
    const upgradeDlg = new RemodelDetailDialog({
      ship: { ...sampleShip, activePlanId: 'pLow', activePlanTargetLv: 15 },
      onClose: () => { editClosed = true },
      onQuickAddPlan: () => {},
      onQuickEditPlan: (planId, targetLv) => { editCall = { planId, targetLv } },
      resources: [],
      useitems: {},
      showShipAvatar: false,
    })
    const upgradeTree = upgradeDlg.render()
    const updateButtons = collectNodes(upgradeTree, n => n.type === 'Button' && dlgTextOf(n).includes('Update target to') && dlgTextOf(n).includes('Lv.20'))
    assert.equal(updateButtons.length, 1)
    updateButtons[0].props.onClick()
    assert.equal(editClosed, true)
    assert.deepEqual(editCall, { planId: 'pLow', targetLv: 20 })

    // activePlanTargetLv 0 with onQuickEditPlan falls through to Update target to button
    const zeroLvDlg = new RemodelDetailDialog({
      ship: { ...sampleShip, activePlanId: 'pZeroLv', activePlanTargetLv: 0 },
      onClose: () => {},
      onQuickAddPlan: () => {},
      onQuickEditPlan: () => {},
      resources: [],
      useitems: {},
      showShipAvatar: false,
    })
    const zeroLvBtns = collectNodes(zeroLvDlg.render(), n => n.type === 'Button' && dlgTextOf(n).includes('Update target to') && dlgTextOf(n).includes('Lv.20'))
    assert.equal(zeroLvBtns.length, 1)

    // End-to-end flow: RemodelDetailDialog Update target -> LevelingPlanArea.handleQuickEditPlan -> PlanForm submit updates ONLY winner
    const configHelperE2E = loadDist('utils/config-helper')
    const { LevelingPlanArea: AreaE2E } = loadDist('views/leveling-plan-area', { fresh: true })
    const PlanFormE2E = loadDist('utils/components/plan-form', { fresh: true })
    const pLow = { id: 'pLowE2E', type: 'normal', shipId: 10, shipMasterId: 11, startLevel: 5, targetLevel: 12, maps: ['15'], completed: false, createdAt: 100 }
    const pHigh = { id: 'pHighE2E', type: 'normal', shipId: 10, shipMasterId: 11, startLevel: 5, targetLevel: 15, maps: ['74'], completed: false, createdAt: 50 }
    configHelperE2E.importPlans([pLow, pHigh])
    const e2eArea = new AreaE2E({
      plans: window.config.get(configHelperE2E.KEY_PLANS),
      activePlansCount: 2,
      farmingPlansCount: 0,
      dockReadyCount: 0,
    })
    let e2eDlgClosed = false
    const e2eDlg = new RemodelDetailDialog({
      ship: { ...sampleShip, activePlanId: 'pHighE2E', activePlanTargetLv: 15 },
      onClose: () => { e2eDlgClosed = true },
      onQuickAddPlan: () => {},
      onQuickEditPlan: e2eArea.handleQuickEditPlan,
      resources: [],
      useitems: {},
      showShipAvatar: false,
    })
    const e2eUpdateBtn = collectNodes(e2eDlg.render(), n => n.type === 'Button' && dlgTextOf(n).includes('Update target to') && dlgTextOf(n).includes('Lv.20'))[0]
    e2eUpdateBtn.props.onClick()
    assert.equal(e2eDlgClosed, true)
    assert.equal(e2eArea.state.editingPlanId, 'pHighE2E')
    assert.equal(e2eArea.state.editTargetLevelOverride, 20)
    const e2eForm = new PlanFormE2E({
      show: true,
      planType: e2eArea.state.planType,
      editingPlan: e2eArea.props.plans[e2eArea.state.editingPlanId],
      targetLevelOverride: e2eArea.state.editTargetLevelOverride,
      ships: { 10: { api_id: 10, api_ship_id: 11, api_lv: 10 } },
      $ships: { 11: { api_id: 11, api_name: '吹雪' } },
      plans: e2eArea.props.plans,
      shipUniqueMap: { 11: '11' },
      onSave: e2eArea.handleSavePlan,
      onHide: e2eArea.handleClosePlanForm,
    })
    assert.equal(e2eForm.state.targetLevel, '20')
    e2eForm.handleSubmit()
    const afterE2E = window.config.get(configHelperE2E.KEY_PLANS)
    assert.equal(Object.keys(afterE2E).length, 2)
    assert.equal(afterE2E.pHighE2E.targetLevel, 20)
    assert.equal(afterE2E.pLowE2E.targetLevel, 12)
    assert.equal(e2eArea.state.showPlanForm, false)
  })

  it('rejects empty equipment targets and missing $ships master data in PlanForm', () => {
    const PlanForm = loadDist('utils/components/plan-form', { fresh: true })
    let saved = false
    const form = new PlanForm({
      show: true,
      planType: 'farming',
      ships: {},
      $ships: {},
      onSave: () => { saved = true },
    })
    form.state.selectionMode = 'equipment'
    form.state.selectedTargets = []
    form.state.maps = ['71']
    form.handleSubmit()
    assert.equal(saved, false)
    assert.ok(form.state.errors.includes('at least one ship target is required'))

    const normalForm = new PlanForm({
      show: true,
      planType: 'normal',
      ships: { 101: { api_id: 101, api_ship_id: 999, api_lv: 10 } },
      $ships: {},
      onSave: () => { saved = true },
    })
    normalForm.state.shipId = '101'
    normalForm.state.targetLevel = '50'
    normalForm.state.maps = ['71']
    normalForm.handleSubmit()
    assert.equal(saved, false)
    assert.deepEqual(normalForm.state.errors, ['Ship master data not found'])
  })

  it('resets PlanSettings to DEFAULT_SETTINGS and renders NonIdealState for empty RemodelCosts', () => {
    const PlanSettings = loadDist('utils/components/plan-settings', { fresh: true })
    const settingsComp = new PlanSettings({
      settings: { defaultRank: 2, defaultIsFlagship: false, defaultIsMVP: true, showShipAvatar: false, planColumns: 'single' },
      onSave: () => {},
    })
    settingsComp.state.savedNotice = true
    settingsComp.handleReset()
    assert.equal(settingsComp.state.defaultRank, 0)
    assert.equal(settingsComp.state.defaultIsFlagship, true)
    assert.equal(settingsComp.state.defaultIsMVP, false)
    assert.equal(settingsComp.state.showShipAvatar, true)
    assert.equal(settingsComp.state.planColumns, 'double')
    assert.equal(settingsComp.state.savedNotice, false)
    settingsComp.componentWillUnmount()

    const RemodelCosts = loadDist('utils/components/remodel-costs', { fresh: true })
    const rc = new RemodelCosts({ hasActivePlans: false, planCosts: [], totalCost: null, hasAnyCost: false })
    assert.equal(rc.render().type, 'NonIdealState')

    // Verify RemodelCosts mapStateToProps actually executes without missing imports (e.g. lodash _)
    let capturedMapState = null
    mockModule('react-redux', { connect: fn => comp => { capturedMapState = fn; return comp } })
    const rcConnected = loadDist('utils/components/remodel-costs', { fresh: true })
    assert.equal(typeof capturedMapState, 'function')
    const mapped = capturedMapState({ const: { $ships: {} }, info: { ships: {}, resources: [0, 100, 200], useitems: { 58: { api_count: 1 } } }, config: {} })
    assert.deepEqual(mapped.resources, [0, 100, 200])
    assert.deepEqual(mapped.useitems, { 58: { api_count: 1 } })
    const populatedRc = new rcConnected({
      hasActivePlans: true,
      planCosts: [{
        id: 'p1',
        shipName: '吹雪',
        currentLv: 10,
        targetLv: 20,
        totalCost: { ammo: 100, steel: 100, consumable: {}, equipment: [] },
        steps: [{ level: 20, toName: '吹雪改', isDelayed: false }],
      }],
      totalCost: { ammo: 100, steel: 100, consumable: {}, equipment: [] },
      hasAnyCost: true,
      resources: [0, 50, 200],
      useitems: {},
    })
    assert.ok(populatedRc.render())
  })

  it('handles PlanTransferDialog tabs, scope toggles, import execution, and error toast fallback', () => {
    const PlanTransferDialog = loadDist('utils/components/plan-transfer-dialog', { fresh: true })
    const configHelper = loadDist('utils/config-helper')

    let closed = false
    const toasts = []
    window.toast = (msg, opts) => toasts.push({ msg, opts })

    const plans = {
      p1: { id: 'p1', type: 'normal', shipId: 10, shipMasterId: 11, startLevel: 1, targetLevel: 70, maps: ['53'], completed: false, createdAt: 100 },
      p2: { id: 'p2', type: 'normal', shipId: 11, shipMasterId: 15, startLevel: 1, targetLevel: 20, maps: ['15'], completed: true, createdAt: 200 },
      p3: { id: 'p3', type: 'farming', shipMasterId: 11, targetLevel: 50, maps: ['71'], createdAt: 300 },
    }
    const ourShips = {
      10: { api_id: 10, api_ship_id: 11, api_lv: 5, api_locked: 1 },
      11: { api_id: 11, api_ship_id: 15, api_lv: 20, api_locked: 1 },
      12: { api_id: 12, api_ship_id: 10, api_lv: 1, api_locked: 1 },
    }
    const $ships = {
      10: { api_id: 10, api_name: '島風' },
      11: { api_id: 11, api_name: '吹雪' },
      15: { api_id: 15, api_name: '白雪' },
    }

    const dlg = new PlanTransferDialog({
      isOpen: true,
      initialTab: 'export',
      onClose: () => { closed = true },
      plans,
      ourShips,
      $ships,
      shipUniqueMap: { 10: 10, 11: 11, 15: 15 },
    })

    // Export scope toggling
    assert.equal(dlg.render().type, 'Dialog')
    assert.equal(dlg.getExportData().payload.plans.length, 3)
    dlg.handleScopeChange('includeCompleted')({ target: { checked: false } })
    assert.equal(dlg.getExportData().payload.plans.length, 2)
    dlg.handleScopeChange('includeFarming')({ target: { checked: false } })
    assert.equal(dlg.getExportData().payload.plans.length, 1)

    // Switch to import tab and preview + confirm merge
    dlg.props = { ...dlg.props, isOpen: true, initialTab: 'import' }
    dlg.componentDidUpdate({ isOpen: false })
    assert.equal(dlg.state.activeTab, 'import')

    const incomingJson = JSON.stringify({
      format: 'poi-plugin-leveling-plan',
      version: 1,
      plans: [
        { id: 'pNew', type: 'normal', shipId: 12, shipMasterId: 10, targetLevel: 50, maps: ['71'] },
        { id: 'p1', type: 'normal', shipId: 10, shipMasterId: 11, targetLevel: 70, maps: ['53'] },
      ],
    })
    dlg.handleImportTextChange({ target: { value: incomingJson } })
    const preview = dlg.getImportAnalysis()
    assert.equal(preview.valid, true)
    assert.equal(preview.counts.importable, 1)
    assert.equal(preview.counts.duplicates, 1)
    assert.equal(dlg.render().type, 'Dialog')

    // Confirm import succeeds
    configHelper.importPlans(Object.values(plans), 'replace')
    dlg.handleConfirmImport()
    assert.equal(closed, true)
    assert.equal(dlg.state.importText, '')
    assert.ok(window.config.get(configHelper.KEY_PLANS).pNew)
    assert.equal(toasts[0].opts.type, 'success')

    // Error toast fallback on storage failure
    closed = false
    dlg.handleImportModeChange('replace')
    dlg.handleImportTextChange({ target: { value: incomingJson } })
    const origSet = window.config.set
    window.config.set = () => { throw new Error('write failed') }
    try {
      dlg.handleConfirmImport()
    } finally {
      window.config.set = origSet
    }
    assert.equal(closed, false)
    assert.equal(toasts[1].opts.type, 'danger')
    assert.ok(dlg.state.importError)

    dlg.componentWillUnmount()
  })

  it('handles PlanSettings orphan cleanup Alert flow, transfer callbacks, and LevelingPlanArea TopBar placement', () => {
    const PlanSettings = loadDist('utils/components/plan-settings', { fresh: true })
    const { LevelingPlanArea } = loadDist('views/leveling-plan-area', { fresh: true })
    const configHelper = loadDist('utils/config-helper')

    const openedTabs = []
    const toasts = []
    window.toast = (msg, opts) => toasts.push({ msg, opts })

    configHelper.importPlans([
      { id: 'keep1', type: 'normal', shipId: 10, shipMasterId: 11, targetLevel: 70, maps: ['53'] },
      { id: 'orphan1', type: 'normal', shipId: 999, shipMasterId: 15, targetLevel: 50, maps: ['71'] },
    ], 'replace')

    // Unloaded dock: cleanup request is a no-op
    const unloadedSettings = new PlanSettings({
      settings: { defaultRank: 0, defaultIsFlagship: true, defaultIsMVP: false, showShipAvatar: true },
      onSave: () => {},
      onOpenTransfer: tab => openedTabs.push(tab),
      plans: window.config.get(configHelper.KEY_PLANS),
      orphanInfo: { dockLoaded: false, orphanPlans: [{ id: 'orphan1' }] },
    })
    unloadedSettings.handleRequestCleanup()
    assert.equal(unloadedSettings.state.showCleanupAlert, false)
    assert.ok(unloadedSettings.render())

    // Loaded dock with orphan plan
    const settingsComp = new PlanSettings({
      settings: { defaultRank: 0, defaultIsFlagship: true, defaultIsMVP: false, showShipAvatar: true },
      onSave: () => {},
      onOpenTransfer: tab => openedTabs.push(tab),
      plans: window.config.get(configHelper.KEY_PLANS),
      orphanInfo: {
        dockLoaded: true,
        orphanPlans: [{ id: 'orphan1', type: 'normal', shipId: 999, shipMasterId: 15, shipName: '白雪', targetLevel: 50, completed: false, maps: ['71'], reasonKey: 'Ship not found in dock' }],
      },
    })
    settingsComp.handleToggleOrphanDetails()
    assert.equal(settingsComp.state.showOrphanDetails, true)
    assert.ok(settingsComp.render())

    settingsComp.handleRequestCleanup()
    assert.equal(settingsComp.state.showCleanupAlert, true)
    settingsComp.handleCancelCleanup()
    assert.equal(settingsComp.state.showCleanupAlert, false)

    settingsComp.handleRequestCleanup()
    settingsComp.handleConfirmCleanup()
    assert.equal(settingsComp.state.showCleanupAlert, false)
    assert.equal(settingsComp.state.cleanedNotice, 1)
    assert.equal(window.config.get(configHelper.KEY_PLANS).orphan1, undefined)
    assert.ok(window.config.get(configHelper.KEY_PLANS).keep1)
    assert.equal(toasts[0].opts.type, 'success')

    // Error toast fallback
    const origSet = window.config.set
    window.config.set = () => { throw new Error('disk full') }
    try {
      settingsComp.handleRequestCleanup()
      settingsComp.handleConfirmCleanup()
    } finally {
      window.config.set = origSet
    }
    assert.equal(toasts[1].opts.type, 'danger')
    settingsComp.componentWillUnmount()

    // Snapshot cleanup IDs & removed === 0 does not emit success toast
    toasts.length = 0
    configHelper.importPlans([
      { id: 'keep2', type: 'normal', shipId: 10, shipMasterId: 11, targetLevel: 70, maps: ['53'] },
    ], 'replace')
    const snapSettings = new PlanSettings({
      settings: { defaultRank: 0, defaultIsFlagship: true, defaultIsMVP: false, showShipAvatar: true },
      onSave: () => {},
      onOpenTransfer: tab => openedTabs.push(tab),
      plans: window.config.get(configHelper.KEY_PLANS),
      orphanInfo: {
        dockLoaded: true,
        orphanPlans: [{ id: 'staleId', type: 'normal', shipId: 999, shipMasterId: 15, shipName: '白雪', targetLevel: 50, completed: false, maps: ['71'], reasonKey: 'Ship not found in dock' }],
      },
    })
    snapSettings.handleRequestCleanup()
    assert.deepEqual(snapSettings.state.pendingCleanupIds, ['staleId'])
    snapSettings.handleConfirmCleanup()
    assert.equal(snapSettings.state.cleanedNotice, null)
    assert.equal(toasts.length, 0)
    snapSettings.componentWillUnmount()

    // LevelingPlanArea keeps transfer state handlers and keeps TopBar free of Import/Export buttons on plans/farming tabs
    const area = new LevelingPlanArea({ plans: {}, activePlansCount: 0, farmingPlansCount: 0 })
    area.handleOpenTransfer('import')
    assert.equal(area.state.transferDialogTab, 'import')
    area.handleOpenTransfer('export')
    assert.equal(area.state.transferDialogTab, 'export')
    area.handleCloseTransfer()
    assert.equal(area.state.transferDialogTab, null)

    const flatten = (node, acc = []) => {
      if (!node || typeof node !== 'object') return acc
      if (Array.isArray(node)) {
        node.forEach(k => flatten(k, acc))
        return acc
      }
      acc.push(node)
      const kids = node.children && node.children.length ? node.children : (node.props && node.props.children)
      if (Array.isArray(kids)) kids.forEach(k => flatten(k, acc))
      else if (kids) flatten(kids, acc)
      return acc
    }
    const plansViewNodes = flatten(area.render())
    assert.equal(plansViewNodes.some(n => n.type === 'Button' && n.children && n.children[0] === 'Import / Export'), false)
    assert.equal(plansViewNodes.some(n => n.type === 'Button' && n.children && n.children[0] === 'Add Plan'), true)
  })

  it('renders PlanItem shipNotFound state with delete-only action and excludes missing-ship plans from RemodelCosts hasActivePlans', () => {
    const { PlanItem } = loadDist('utils/components/plan-item', { fresh: true })
    const renderPlanItem = PlanItem._inner
    let deletedId = null

    const missingTree = renderPlanItem({
      planDetail: {
        id: 'pMiss',
        shipId: 9999,
        shipMasterId: 11,
        shipName: '吹雪',
        startLv: 5,
        currentLv: null,
        currentExp: 0,
        targetLv: 70,
        targetTotalExp: 265000,
        requiredExp: 0,
        progress: 0,
        mapDetails: [{ mapId: '53', mapName: '5-3' }],
        completed: false,
        shipNotFound: true,
      },
      onEdit: () => {},
      onDelete: id => { deletedId = id },
      onComplete: () => {},
      showShipAvatar: false,
    })

    assert.equal(missingTree.props.$missing, true)
    const flatten = (node, acc = []) => {
      if (!node || typeof node !== 'object') return acc
      if (Array.isArray(node)) {
        node.forEach(k => flatten(k, acc))
        return acc
      }
      acc.push(node)
      const kids = node.children && node.children.length ? node.children : (node.props && node.props.children)
      if (Array.isArray(kids)) kids.forEach(k => flatten(k, acc))
      else if (kids) flatten(kids, acc)
      return acc
    }
    const nodes = flatten(missingTree)
    assert.ok(nodes.some(n => n.type === 'Tag' && n.children && n.children[0] === 'Ship not found'))
    const buttons = nodes.filter(n => n.type === 'Button')
    assert.equal(buttons.length, 1)
    assert.equal(buttons[0].props['aria-label'], 'Delete Plan')
    buttons[0].props.onClick()
    assert.equal(deletedId, 'pMiss')

    // RemodelCosts mapStateToProps reports hasActivePlans: false when only missing-ship plans exist
    let capturedMapState = null
    mockModule('react-redux', { connect: fn => comp => { capturedMapState = fn; return comp } })
    loadDist('utils/components/remodel-costs', { fresh: true })
    const mapped = capturedMapState({
      const: { $ships: { 11: { api_id: 11, api_name: '吹雪' } } },
      info: { ships: {}, resources: [], useitems: {} },
      config: {
        plugin: {
          'poi-plugin-leveling-plan': {
            plans: {
              pOnlyMissing: {
                id: 'pOnlyMissing',
                type: 'normal',
                shipId: 9999,
                shipMasterId: 11,
                targetLevel: 70,
                maps: ['53'],
                completed: false,
                createdAt: 1,
              },
            },
          },
        },
      },
    })
    assert.equal(mapped.hasActivePlans, false)
    assert.equal(mapped.planCosts.length, 0)

    // PlanItem renders Ship does not match dock reason message
    const mismatchTree = renderPlanItem({
      planDetail: {
        id: 'pMismatch',
        shipId: 10,
        shipMasterId: 11,
        shipName: '吹雪',
        startLv: null,
        currentLv: null,
        currentExp: 0,
        targetLv: 70,
        targetTotalExp: 265000,
        requiredExp: 0,
        progress: 0,
        mapDetails: [],
        completed: false,
        shipNotFound: true,
        reasonKey: 'Ship does not match dock',
      },
      onEdit: () => {},
      onDelete: () => {},
      onComplete: () => {},
      showShipAvatar: false,
    })
    const mismatchNodes = flatten(mismatchTree)
    assert.ok(mismatchNodes.some(n => n.children && n.children[0] === 'Ship does not match dock'))
  })

  it('covers PlanTransferDialog clipboard fallback, export file, FileReader race/unmount guard, and importMode reset', async () => {
    const PlanTransferDialog = loadDist('utils/components/plan-transfer-dialog', { fresh: true })
    const origNavigator = Object.getOwnPropertyDescriptor(global, 'navigator')
    const origDocument = Object.getOwnPropertyDescriptor(global, 'document')
    const origBlob = global.Blob
    const origURL = global.URL
    const origFileReader = global.FileReader
    const origSetTimeout = global.setTimeout

    const setGlobalProp = (name, value) => {
      Object.defineProperty(global, name, { value, configurable: true, writable: true })
    }

    try {
      const dlg = new PlanTransferDialog({
        isOpen: true,
        initialTab: 'export',
        onClose: () => {},
        plans: { p1: { id: 'p1', type: 'normal', shipId: 10, shipMasterId: 11, startLevel: 1, targetLevel: 70, maps: ['53'], completed: false } },
        ourShips: { 10: { api_id: 10, api_ship_id: 11, api_lv: 5 } },
        $ships: { 11: { api_id: 11, api_name: '吹雪' } },
        shipUniqueMap: { 11: '11' },
      })

      // importMode resets to merge on reopen
      dlg.handleImportModeChange('replace')
      assert.equal(dlg.state.importMode, 'replace')
      dlg.componentDidUpdate({ isOpen: false })
      assert.equal(dlg.state.importMode, 'merge')

      // clipboard.writeText rejects -> falls back to execCommand('copy')
      let execCopyCalled = 0
      setGlobalProp('navigator', { clipboard: { writeText: async () => { throw new Error('denied') } } })
      setGlobalProp('document', {
        body: { appendChild: () => {}, removeChild: () => {} },
        createElement: () => ({ setAttribute: () => {}, style: {}, select: () => {}, parentNode: null }),
        execCommand: () => { execCopyCalled += 1; return true },
      })
      global.setTimeout = () => 1
      await dlg.handleCopyJson()
      assert.equal(execCopyCalled, 1)
      assert.equal(dlg.state.notice.label, 'Copied')

      // handleExportFile defers URL.revokeObjectURL
      let revoked = false
      let clicked = false
      const timers = []
      global.Blob = class MockBlob { constructor(parts, opts) { this.parts = parts; this.opts = opts } }
      global.URL = { createObjectURL: () => 'blob:mock', revokeObjectURL: () => { revoked = true } }
      setGlobalProp('document', {
        body: { appendChild: () => {}, removeChild: () => {} },
        createElement: () => ({ style: {}, click: () => { clicked = true } }),
      })
      global.setTimeout = fn => { timers.push(fn); return timers.length }
      dlg.handleExportFile()
      assert.equal(clicked, true)
      assert.equal(revoked, false)
      assert.equal(dlg.state.notice.label, 'Exported')
      timers.forEach(fn => fn())
      assert.equal(revoked, true)

      // FileReader race guard: slower first read must not overwrite second read
      const readers = []
      global.FileReader = class MockFileReader {
        constructor() { readers.push(this) }
        readAsText() {}
      }
      dlg.handleFileChange({ target: { files: [{ name: 'a.json' }], value: 'a.json' } })
      dlg.handleFileChange({ target: { files: [{ name: 'b.json' }], value: 'b.json' } })
      readers[1].result = 'second'
      readers[1].onload()
      assert.equal(dlg.state.importText, 'second')
      readers[0].result = 'stale-first'
      readers[0].onload()
      assert.equal(dlg.state.importText, 'second')

      // FileReader unmount guard
      dlg.handleFileChange({ target: { files: [{ name: 'c.json' }], value: 'c.json' } })
      dlg.componentWillUnmount()
      readers[2].result = 'after-unmount'
      readers[2].onload()
      assert.equal(dlg.state.importText, 'second')
    } finally {
      if (origNavigator) Object.defineProperty(global, 'navigator', origNavigator)
      else delete global.navigator
      if (origDocument) Object.defineProperty(global, 'document', origDocument)
      else delete global.document
      global.Blob = origBlob
      global.URL = origURL
      global.FileReader = origFileReader
      global.setTimeout = origSetTimeout
    }
  })

  it('covers PlanTransferDialog status tags, translateMessageKey, callouts, handlers, and mapStateToProps', () => {
    let capturedMapState = null
    mockModule('react-redux', { connect: fn => comp => { capturedMapState = fn; return comp } })
    const PlanTransferDialog = loadDist('utils/components/plan-transfer-dialog', { fresh: true })
    assert.equal(typeof capturedMapState, 'function')

    const flatten = (node, acc = []) => {
      if (!node || typeof node !== 'object') return acc
      if (Array.isArray(node)) {
        node.forEach(k => flatten(k, acc))
        return acc
      }
      acc.push(node)
      const kids = node.children && node.children.length ? node.children : (node.props && node.props.children)
      if (Array.isArray(kids)) kids.forEach(k => flatten(k, acc))
      else if (kids) flatten(kids, acc)
      return acc
    }
    const textOf = node => (node && Array.isArray(node.children) ? node.children.join('') : '')

    const $ships = {
      10: { api_id: 10, api_name: '島風' },
      11: { api_id: 11, api_name: '吹雪' },
      15: { api_id: 15, api_name: '白雪' },
    }
    const ourShips = {
      10: { api_id: 10, api_ship_id: 11, api_lv: 5 },
      11: { api_id: 11, api_ship_id: 15, api_lv: 20 },
    }
    const existingPlans = {
      e1: { id: 'e1', type: 'normal', shipId: 10, shipMasterId: 11, startLevel: 1, targetLevel: 70, maps: ['53'], completed: false, createdAt: 100 },
    }
    const mapped = capturedMapState({
      const: { $ships },
      info: { ships: ourShips },
      config: { plugin: { 'poi-plugin-leveling-plan': { plans: existingPlans } } },
    })
    assert.equal(mapped.plans.e1.shipId, 10)
    assert.equal(mapped.ourShips[10].api_ship_id, 11)
    assert.equal(mapped.$ships[11].api_name, '吹雪')
    assert.ok(mapped.shipUniqueMap)

    let closed = false
    const dlg = new PlanTransferDialog({
      isOpen: true,
      initialTab: 'import',
      onClose: () => { closed = true },
      plans: existingPlans,
      ourShips,
      $ships,
      shipUniqueMap: { 10: 10, 11: 11, 15: 15 },
    })

    // Invalid JSON -> error callout & handleConfirmImport is no-op
    dlg.handleImportTextChange({ target: { value: '{bad json' } })
    const invalidJsonNodes = flatten(dlg.render())
    assert.ok(invalidJsonNodes.some(n => n.type === 'Callout' && textOf(n) === 'Invalid JSON format'))
    dlg.handleConfirmImport()
    assert.equal(closed, false)

    // Replace mode warning callout when existing plans > 0
    dlg.handleImportModeChange('replace')
    const replaceWarnNodes = flatten(dlg.render())
    assert.ok(replaceWarnNodes.some(n => n.type === 'Callout' && textOf(n).includes('Replace mode will remove all existing plans')))
    dlg.handleImportModeChange('merge')

    // All 4 status tags + farming Tag + summary tags + reason keys
    const mixedJson = JSON.stringify({
      format: 'poi-plugin-leveling-plan',
      version: 1,
      plans: [
        { id: 'fReady', type: 'farming', shipMasterId: 10, targetLevel: 50, maps: ['71'] },
        { id: 'e1', type: 'normal', shipId: 10, shipMasterId: 11, targetLevel: 70, maps: ['53'] },
        { id: 'mismatch', type: 'normal', shipId: 11, shipMasterId: 11, targetLevel: 70, maps: ['53'] },
        { id: 'noMaster', type: 'normal', shipId: 99, shipMasterId: 9999, targetLevel: 70, maps: ['53'] },
        { id: 'badEntry', type: 'normal', shipId: 10, shipMasterId: 11, targetLevel: 70, maps: [] },
        null,
      ],
    })
    // Include ship 99 with unknown master id so 'Ship master data not found' triggers
    dlg.props = {
      ...dlg.props,
      ourShips: { ...ourShips, 99: { api_id: 99, api_ship_id: 9999, api_lv: 10 } },
    }
    dlg.handleImportTextChange({ target: { value: mixedJson } })
    const previewNodes = flatten(dlg.render())
    const tags = previewNodes.filter(n => n.type === 'Tag').map(textOf)
    assert.ok(tags.includes('Ready'))
    assert.ok(tags.includes('Duplicate'))
    assert.ok(tags.includes('Match failed'))
    assert.ok(tags.includes('Invalid'))
    assert.ok(tags.includes('Farming'))
    assert.ok(tags.some(t => t.startsWith('Ready to import:')))
    assert.ok(tags.some(t => t.startsWith('Duplicates skipped:')))
    assert.ok(tags.some(t => t.startsWith('Match failed:')))
    assert.ok(tags.some(t => t.startsWith('Invalid:')))
    const spans = previewNodes.filter(n => n.type === 'span').map(textOf)
    assert.ok(spans.includes('Duplicate skipped'))
    assert.ok(spans.includes('Ship does not match dock'))
    assert.ok(spans.includes('Ship master data not found'))
    assert.ok(spans.includes('Missing maps'))
    assert.ok(spans.includes('Invalid plan entry'))

    // Remaining translateMessageKey error banners
    for (const [payload, expected] of [
      [JSON.stringify('str'), 'Invalid import format'],
      [JSON.stringify({ format: 'poi-plugin-leveling-plan', version: 99, plans: [] }), 'Unsupported export format version'],
      [JSON.stringify({}), 'No plans found in import data'],
      [JSON.stringify({ foo: 'bar' }), 'Unrecognized import format'],
    ]) {
      dlg.handleImportTextChange({ target: { value: payload } })
      const errNodes = flatten(dlg.render())
      assert.ok(errNodes.some(n => n.type === 'Callout' && textOf(n) === expected), `expected callout: ${expected}`)
    }

    // Unloaded dock info callout + handleConfirmImport no-op when 0 importable
    dlg.props = { ...dlg.props, ourShips: {} }
    dlg.handleImportTextChange({
      target: { value: JSON.stringify([{ id: 'nUnloaded', type: 'normal', shipId: 50, shipMasterId: 11, targetLevel: 70, maps: ['53'] }]) },
    })
    const unloadedNodes = flatten(dlg.render())
    assert.ok(unloadedNodes.some(n => n.type === 'Callout' && textOf(n).includes('Dock data is not loaded yet')))

    dlg.handleImportTextChange({ target: { value: JSON.stringify([null]) } })
    dlg.handleConfirmImport()
    assert.equal(closed, false)

    // handleClearImport resets text, error, and fileInputRef.value
    const fakeInput = { value: 'backup.json', clicked: false, click() { this.clicked = true } }
    dlg.setFileInputRef(fakeInput)
    dlg.handleChooseFile()
    assert.equal(fakeInput.clicked, true)
    dlg.state.importError = 'boom'
    dlg.handleClearImport()
    assert.equal(dlg.state.importText, '')
    assert.equal(dlg.state.importError, null)
    assert.equal(fakeInput.value, '')

    // handleTabChange switches tab and clears importError
    dlg.state.importError = 'boom'
    dlg.handleTabChange('export')
    assert.equal(dlg.state.activeTab, 'export')
    assert.equal(dlg.state.importError, null)

    dlg.componentWillUnmount()
  })

  it('covers LevelingPlanArea save/edit/add/complete/settings handlers, mapStateToProps, and all 5 tabs', () => {
    let capturedMapState = null
    mockModule('react-redux', { connect: fn => comp => { capturedMapState = fn; return comp } })
    const { LevelingPlanArea } = loadDist('views/leveling-plan-area', { fresh: true })
    const configHelper = loadDist('utils/config-helper')
    assert.equal(typeof capturedMapState, 'function')

    const mapped = capturedMapState({
      const: { $ships: { 11: { api_id: 11, api_name: '吹雪', api_aftershipid: '0', api_afterlv: 0, api_stype: 2 } } },
      info: { ships: { 1: { api_id: 1, api_ship_id: 11, api_lv: 10, api_exp: [100] } } },
      config: {
        plugin: {
          'poi-plugin-leveling-plan': {
            plans: {
              pMap1: { id: 'pMap1', type: 'normal', shipId: 1, shipMasterId: 11, targetLevel: 70, completed: false },
            },
          },
        },
      },
    })
    assert.equal(mapped.activePlansCount, 1)
    assert.equal(mapped.farmingPlansCount, 0)
    assert.equal(mapped.dockReadyCount, 0)
    assert.equal(Object.prototype.hasOwnProperty.call(mapped, 'activePlanByShipId'), false)

    const area = new LevelingPlanArea({
      plans: {
        pNormal: { id: 'pNormal', type: 'normal', shipId: 1, shipMasterId: 11, startLevel: 10, targetLevel: 50, maps: ['53'] },
        pFarm: { id: 'pFarm', type: 'farming', shipMasterId: 11, targetLevel: 70, maps: ['71'] },
      },
      activePlansCount: 1,
      farmingPlansCount: 1,
      dockReadyCount: 0,
    })

    // Add normal / farming plans
    area.handleAddPlan()
    assert.equal(area.state.showPlanForm, true)
    assert.equal(area.state.planType, 'normal')
    assert.equal(area.state.editingPlanId, null)

    area.handleAddFarmingPlan()
    assert.equal(area.state.showPlanForm, true)
    assert.equal(area.state.planType, 'farming')

    // Edit normal, farming, and missing plan fallback
    area.handleEditPlan('pNormal')
    assert.equal(area.state.editingPlanId, 'pNormal')
    assert.equal(area.state.planType, 'normal')

    area.handleEditPlan('pFarm')
    assert.equal(area.state.editingPlanId, 'pFarm')
    assert.equal(area.state.planType, 'farming')

    area.handleEditPlan('nonExistent')
    assert.equal(area.state.editingPlanId, 'pFarm')
    assert.equal(area.state.planType, 'farming')

    // handleSavePlan: new plan
    area.handleAddPlan()
    area.handleSavePlan({ id: 'pNew', type: 'normal', shipId: 1, shipMasterId: 11, startLevel: 10, targetLevel: 50, maps: ['53'], completed: false })
    assert.equal(area.state.showPlanForm, false)
    assert.equal(window.config.get(configHelper.KEY_PLANS).pNew.targetLevel, 50)
    area.props = { ...area.props, plans: window.config.get(configHelper.KEY_PLANS) }

    // handleSavePlan: edit normal
    area.handleEditPlan('pNew')
    area.handleSavePlan({ shipMasterId: 11, startLevel: 15, targetLevel: 70, maps: ['74'] })
    assert.equal(window.config.get(configHelper.KEY_PLANS).pNew.startLevel, 15)
    assert.equal(window.config.get(configHelper.KEY_PLANS).pNew.targetLevel, 70)
    assert.equal(window.config.get(configHelper.KEY_PLANS).pNew.targets, null)

    // handleSavePlan: edit multi-target farming
    area.handleEditPlan('pNew')
    area.handleSavePlan({ targets: [{ shipMasterId: 11, targetLevel: 50 }], maps: ['71'] })
    assert.deepEqual(window.config.get(configHelper.KEY_PLANS).pNew.targets, [{ shipMasterId: 11, targetLevel: 50 }])
    assert.equal(window.config.get(configHelper.KEY_PLANS).pNew.shipMasterId, null)
    assert.equal(window.config.get(configHelper.KEY_PLANS).pNew.targetLevel, null)

    // handleSavePlan: edit single-target farming (no startLevel)
    area.handleEditPlan('pNew')
    area.handleSavePlan({ shipMasterId: 11, targetLevel: 60, maps: ['71'] })
    assert.equal(window.config.get(configHelper.KEY_PLANS).pNew.targets, null)
    assert.equal(window.config.get(configHelper.KEY_PLANS).pNew.shipMasterId, 11)
    assert.equal(window.config.get(configHelper.KEY_PLANS).pNew.targetLevel, 60)

    // handleSavePlan: warns via toast and keeps form open when editingPlanId is missing or completed
    const origToastArea = window.toast
    const areaToasts = []
    try {
      window.toast = (msg, opts) => areaToasts.push({ msg, opts })
      area.props = { ...area.props, plans: {} }
      area.state.showPlanForm = true
      area.state.editingPlanId = 'pNew'
      assert.deepEqual(area.handleSavePlan({ shipMasterId: 11, targetLevel: 99, maps: ['71'] }), { ok: false, reason: 'not-editable' })
      assert.equal(area.state.showPlanForm, true)
      assert.equal(window.config.get(configHelper.KEY_PLANS).pNew.targetLevel, 60)

      area.props = {
        ...area.props,
        plans: { pNew: { ...window.config.get(configHelper.KEY_PLANS).pNew, completed: true } },
      }
      area.state.showPlanForm = true
      area.state.editingPlanId = 'pNew'
      assert.deepEqual(area.handleSavePlan({ shipMasterId: 11, targetLevel: 99, maps: ['71'] }), { ok: false, reason: 'not-editable' })
      assert.equal(area.state.showPlanForm, true)
      assert.equal(window.config.get(configHelper.KEY_PLANS).pNew.targetLevel, 60)
      assert.equal(areaToasts.length, 2)
      assert.equal(areaToasts[0].msg, 'This plan is no longer editable')
    } finally {
      window.toast = origToastArea
    }

    // handleCompletePlan & handleSaveSettings
    area.handleCompletePlan('pNew')
    assert.equal(window.config.get(configHelper.KEY_PLANS).pNew.completed, true)

    area.handleSaveSettings({ defaultRank: 2, defaultIsFlagship: false, defaultIsMVP: true, showShipAvatar: false })
    assert.equal(window.config.get(configHelper.KEY_SETTINGS).defaultRank, 2)
    assert.equal(window.config.get(configHelper.KEY_SETTINGS).showShipAvatar, false)

    // Render all 5 tabs
    for (const tabId of ['plans', 'farming', 'remodel', 'dock-remodel', 'settings']) {
      area.handleTabChange(tabId)
      assert.ok(area.render(), `expected render output for tab ${tabId}`)
    }
  })

  it('covers PlanForm submit happy paths, missing ship error, handleShipChange, shouldComponentUpdate, and mapStateToProps', () => {
    let capturedMapState = null
    mockModule('react-redux', { connect: fn => comp => { capturedMapState = fn; return comp } })
    const PlanForm = loadDist('utils/components/plan-form', { fresh: true })
    assert.equal(typeof capturedMapState, 'function')

    const ships = { 101: { api_id: 101, api_ship_id: 11, api_lv: 20 } }
    const $ships = {
      11: { api_id: 11, api_name: '吹雪', api_aftershipid: '201', api_afterlv: 25 },
      201: { api_id: 201, api_name: '吹雪改', api_aftershipid: '0', api_afterlv: 0 },
    }
    const mapped = capturedMapState({
      const: { $ships },
      info: { ships },
      config: {
        plugin: {
          'poi-plugin-leveling-plan': {
            plans: {
              p1: { id: 'p1', type: 'normal', shipId: 101, shipMasterId: 11, targetLevel: 50, completed: false },
            },
          },
        },
      },
    })
    assert.equal(mapped.ships[101].api_lv, 20)
    assert.equal(mapped.$ships[11].api_name, '吹雪')
    assert.equal(mapped.plans.p1.targetLevel, 50)
    assert.equal(mapped.shipUniqueMap[201], String(mapped.shipUniqueMap[11]))

    const saved = []
    const form = new PlanForm({
      show: true,
      planType: 'normal',
      ships,
      $ships,
      onSave: p => saved.push(p),
      onHide: () => {},
    })

    // shouldComponentUpdate
    assert.equal(form.shouldComponentUpdate({ show: true }), true)
    form.props = { ...form.props, show: false }
    assert.equal(form.shouldComponentUpdate({ show: false }), false)
    assert.equal(form.shouldComponentUpdate({ show: true }), true)
    form.props = { ...form.props, show: true }

    // handleShipChange & handleMapsChange
    form.handleShipChange('101')
    assert.equal(form.state.shipId, '101')
    assert.equal(form.state.startLevel, '20')
    form.handleShipChange('999')
    assert.equal(form.state.startLevel, '1')
    form.handleMapsChange(['74'])
    assert.deepEqual(form.state.maps, ['74'])

    // Missing ship error
    form.handleSubmit()
    assert.deepEqual(form.state.errors, ['Ship not found'])

    // Create normal with empty startLevel fallback to ship.api_lv
    form.handleShipChange('101')
    form.setState({ startLevel: '', targetLevel: '70', errors: [] })
    form.handleSubmit()
    assert.equal(saved.length, 1)
    assert.equal(saved[0].type, 'normal')
    assert.equal(saved[0].startLevel, 20)
    assert.equal(saved[0].targetLevel, 70)
    assert.ok(form.render())

    // Edit normal (including legacy duplicate active pair for the same ship — must NOT deadlock)
    const editNormal = new PlanForm({
      show: true,
      planType: 'normal',
      editingPlan: { id: 'en1', type: 'normal', shipId: 101, shipMasterId: 11, startLevel: 10, targetLevel: 50, maps: ['53'] },
      ships,
      $ships,
      plans: {
        en1: { id: 'en1', type: 'normal', shipId: 101, shipMasterId: 11, startLevel: 10, targetLevel: 50, maps: ['53'], completed: false },
        en2: { id: 'en2', type: 'normal', shipId: 101, shipMasterId: 11, startLevel: 10, targetLevel: 70, maps: ['74'], completed: false },
      },
      shipUniqueMap: { 11: '11', 201: '11' },
      onSave: p => saved.push(p),
      onHide: () => {},
    })
    editNormal.setState({ targetLevel: '75' })
    editNormal.handleSubmit()
    assert.equal(saved[1].targetLevel, 75)
    assert.equal(saved[1].startLevel, 10)
    assert.deepEqual(editNormal.state.errors, [])
    assert.equal(editNormal.state.duplicatePlanId, null)

    // Create & edit single-target farming
    const farmSingle = new PlanForm({
      show: true,
      planType: 'farming',
      ships,
      $ships,
      onSave: p => saved.push(p),
      onHide: () => {},
    })
    farmSingle.handleShipChange('11')
    farmSingle.setState({ targetLevel: '50', maps: ['71'] })
    farmSingle.handleSubmit()
    assert.equal(saved[2].type, 'farming')
    assert.equal(saved[2].shipMasterId, 11)
    assert.equal(saved[2].targetLevel, 50)
    assert.ok(farmSingle.render())

    // Missing master ship error in farming mode
    farmSingle.setState({ shipId: '9999' })
    farmSingle.handleSubmit()
    assert.deepEqual(farmSingle.state.errors, ['Ship master data not found'])

    const editFarmSingle = new PlanForm({
      show: true,
      planType: 'farming',
      editingPlan: { id: 'ef1', type: 'farming', shipMasterId: 11, targetLevel: 50, maps: ['71'] },
      ships,
      $ships,
      onSave: p => saved.push(p),
      onHide: () => {},
    })
    editFarmSingle.setState({ targetLevel: '70' })
    editFarmSingle.handleSubmit()
    assert.equal(saved[3].targets, null)
    assert.equal(saved[3].targetLevel, 70)

    // Create & edit equipment farming
    const farmEquip = new PlanForm({
      show: true,
      planType: 'farming',
      ships,
      $ships,
      onSave: p => saved.push(p),
      onHide: () => {},
    })
    farmEquip.setState({ selectionMode: 'equipment', selectedTargets: [{ shipMasterId: 11, targetLevel: 70 }], maps: ['71'] })
    farmEquip.handleSubmit()
    assert.deepEqual(saved[4].targets, [{ shipMasterId: 11, targetLevel: 70 }])
    assert.ok(farmEquip.render())

    const editFarmEquip = new PlanForm({
      show: true,
      planType: 'farming',
      editingPlan: { id: 'ef2', type: 'farming', targets: [{ shipMasterId: 11, targetLevel: 50 }], maps: ['71'] },
      ships,
      $ships,
      onSave: p => saved.push(p),
      onHide: () => {},
    })
    assert.equal(editFarmEquip.state.selectionMode, 'equipment')
    editFarmEquip.setState({ selectedTargets: [{ shipMasterId: 11, targetLevel: 80 }] })
    editFarmEquip.handleSubmit()
    assert.deepEqual(saved[5].targets, [{ shipMasterId: 11, targetLevel: 80 }])
    assert.equal(saved[5].shipMasterId, null)
  })

  it('renders PlanItem active/completed, FarmingPlanItem, RemodelStatusTag, and CostSummaryGrid', () => {
    const {
      PlanItem,
      FarmingPlanItem,
      RemodelStatusTag,
      CostSummaryGrid,
    } = loadDist('utils/components/plan-item', { fresh: true })
    const renderPlanItem = PlanItem._inner
    const renderFarmingItem = FarmingPlanItem._inner

    const flatten = (node, acc = []) => {
      if (!node || typeof node !== 'object') return acc
      if (Array.isArray(node)) {
        node.forEach(k => flatten(k, acc))
        return acc
      }
      acc.push(node)
      const kids = node.children && node.children.length ? node.children : (node.props && node.props.children)
      if (Array.isArray(kids)) kids.forEach(k => flatten(k, acc))
      else if (kids) flatten(kids, acc)
      return acc
    }

    assert.equal(renderPlanItem({ planDetail: null }), null)
    assert.equal(renderFarmingItem({ planDetail: null }), null)
    assert.equal(renderFarmingItem({ planDetail: { type: 'normal' } }), null)

    const $ships = {
      11: { api_id: 11, api_name: '吹雪', api_aftershipid: '201', api_afterlv: 20 },
      201: { api_id: 201, api_name: '吹雪改', api_aftershipid: '0', api_afterlv: 0 },
    }
    const kaisouMaterials = {
      11: { ammo: 200, steel: 300, consumable: [[3, 10], [58, 2]], equipment: [] },
    }
    const events = []
    const activeDetail = {
      id: 'pAct',
      shipId: 10,
      shipMasterId: 11,
      shipName: '吹雪',
      startLv: 1,
      currentLv: 10,
      currentExp: 4500,
      targetLv: 25,
      targetTotalExp: 30000,
      requiredExp: 25500,
      progress: 15,
      mapDetails: [
        { mapId: '53', mapName: '5-3', sortiesNeeded: 20, expPerSortie: 1275, mapExpSource: 'personal', mapExpCount: 40 },
        { mapId: '74', mapName: '7-4', sortiesNeeded: 50, expPerSortie: 510, mapExpSource: 'poi-db', mapExpCount: 0 },
      ],
      completed: false,
      shipNotFound: false,
    }

    const activeTree = renderPlanItem({
      planDetail: activeDetail,
      onEdit: id => events.push(['edit', id]),
      onComplete: id => events.push(['complete', id]),
      onDelete: id => events.push(['delete', id]),
      $ships,
      resources: [0, 50, 100, 0, 0, 0, 2, 0],
      useitems: { 58: { api_count: 1 } },
      kaisouMaterials,
      showShipAvatar: false,
    })
    const activeNodes = flatten(activeTree)
    assert.ok(activeNodes.some(n => n.type === 'Icon' && n.props.icon === 'star'))
    assert.ok(activeNodes.some(n => n.type === 'Tag' && Array.isArray(n.children) && n.children.join('') === 'From Lv.1'))
    const activeBtns = activeNodes.filter(n => n.type === 'Button')
    assert.equal(activeBtns.length, 3)
    activeBtns.forEach(b => b.props.onClick())
    assert.deepEqual(events, [['edit', 'pAct'], ['complete', 'pAct'], ['delete', 'pAct']])

    // Completed plan
    const doneTree = renderPlanItem({
      planDetail: { ...activeDetail, completed: true, progress: 100 },
      onEdit: () => {},
      onComplete: () => {},
      onDelete: () => {},
      $ships,
      showShipAvatar: false,
    })
    const doneNodes = flatten(doneTree)
    assert.equal(doneNodes.filter(n => n.type === 'Button').length, 1)
    assert.ok(doneNodes.some(n => n.type === 'Tag' && Array.isArray(n.children) && n.children[0] === 'Completed'))

    // FarmingPlanItem with instances & empty/all-reached target
    const farmEvents = []
    const farmTree = renderFarmingItem({
      planDetail: {
        id: 'f1',
        type: 'farming',
        displayTitle: '吹雪+白雪 → Lv.70 / Lv.20',
        targets: [
          {
            shipMasterId: 11,
            shipName: '吹雪',
            targetLv: 70,
            totalInstancesOwned: 2,
            totalInstancesBelowTarget: 1,
            instances: [
              { shipId: 10, currentLv: 30, progress: 42.8, requiredExp: 10000, mapDetails: [{ mapId: '71', mapName: '7-1', sortiesNeeded: 10 }] },
            ],
          },
          {
            shipMasterId: 15,
            shipName: '白雪',
            targetLv: 20,
            totalInstancesOwned: 1,
            totalInstancesBelowTarget: 0,
            instances: [],
          },
        ],
      },
      showShipAvatar: false,
      onEdit: id => farmEvents.push(['edit', id]),
      onDelete: id => farmEvents.push(['delete', id]),
    })
    const farmNodes = flatten(farmTree)
    assert.ok(farmNodes.some(n => n.type === 'div' && Array.isArray(n.children) && n.children[0] === 'All ships have reached the target level'))
    farmNodes.filter(n => n.type === 'Button').forEach(b => b.props.onClick())
    assert.deepEqual(farmEvents, [['edit', 'f1'], ['delete', 'f1']])

    // RemodelStatusTag all 3 statuses + showGap
    assert.equal(RemodelStatusTag({ ship: { status: 'ready' } }).children[0], 'Ready')
    assert.equal(RemodelStatusTag({ ship: { status: 'convertible' } }).children[0], 'Reversible')
    assert.equal(RemodelStatusTag({ ship: { status: 'upcoming', nextStep: { levelGap: 7 } } }).children[0], 'Upcoming')
    assert.equal(RemodelStatusTag({ ship: { status: 'upcoming', nextStep: { levelGap: 7 } }, showGap: true }).children[0], '-7 Lv')
    assert.equal(RemodelStatusTag({ ship: { status: 'upcoming', nextStep: null }, showGap: true }).children[0], '-0 Lv')

    // CostSummaryGrid
    const grid = CostSummaryGrid({
      items: [
        { key: 'ammo', icon: 'icon-ammo', count: 500, gap: 100 },
        { key: 'steel', icon: 'icon-steel', count: 200, gap: 0 },
      ],
    })
    const gridNodes = flatten(grid)
    assert.equal(gridNodes.filter(n => n.type === 'Tag').length, 1)
  })

  it('covers PlanSettings handleSave timer, field handlers, translateOrphanReason, and mapStateToProps', () => {
    let capturedMapState = null
    mockModule('react-redux', { connect: fn => comp => { capturedMapState = fn; return comp } })
    const PlanSettings = loadDist('utils/components/plan-settings', { fresh: true })
    assert.equal(typeof capturedMapState, 'function')

    const mapped = capturedMapState({
      const: { $ships: {} },
      info: { ships: {} },
      config: { plugin: { 'poi-plugin-leveling-plan': { plans: {}, settings: { defaultRank: 1 } } } },
    })
    assert.equal(mapped.settings.defaultRank, 1)
    assert.deepEqual(mapped.orphanInfo, { dockLoaded: false, orphanPlans: [] })

    const savedSettings = []
    const settingsComp = new PlanSettings({
      settings: { defaultRank: 0, defaultIsFlagship: true, defaultIsMVP: false, showShipAvatar: true, planColumns: 'double' },
      onSave: s => savedSettings.push(s),
      plans: {},
      orphanInfo: {
        dockLoaded: true,
        orphanPlans: [
          { id: 'o1', type: 'normal', shipId: 1, shipMasterId: 11, targetLevel: 50, completed: false, maps: ['53'], reasonKey: 'Ship master data not found' },
          { id: 'o2', type: 'normal', shipId: 2, shipMasterId: 12, targetLevel: 60, completed: false, maps: ['71'], reasonKey: 'Custom reason' },
        ],
      },
    })

    settingsComp.handleRankChange({ target: { value: '2' } })
    settingsComp.handleFlagshipChange({ target: { checked: false } })
    settingsComp.handleMVPChange({ target: { checked: true } })
    settingsComp.handleAvatarToggle({ target: { checked: false } })
    settingsComp.handlePlanColumnsChange('single')

    const timers = []
    const origSetTimeout = global.setTimeout
    const origClearTimeout = global.clearTimeout
    const cleared = []
    global.setTimeout = (fn, ms) => { const id = timers.length + 1; timers.push({ id, fn, ms }); return id }
    global.clearTimeout = id => cleared.push(id)
    try {
      settingsComp.handleSave()
      assert.equal(settingsComp.state.savedNotice, true)
      assert.deepEqual(savedSettings[0], {
        defaultRank: 2,
        defaultIsFlagship: false,
        defaultIsMVP: true,
        showShipAvatar: false,
        planColumns: 'single',
      })
      // Re-saving clears previous timer
      settingsComp.handleSave()
      assert.ok(cleared.includes(1))
      // Fire latest timer
      timers[timers.length - 1].fn()
      assert.equal(settingsComp.state.savedNotice, false)

      // Schedule a timer and ensure unmount clears it
      settingsComp.handleSave()
      settingsComp.componentWillUnmount()
      assert.ok(cleared.includes(timers.length))
    } finally {
      global.setTimeout = origSetTimeout
      global.clearTimeout = origClearTimeout
    }

    // translateOrphanReason rendered inside orphan details table
    const flatten = (node, acc = []) => {
      if (!node || typeof node !== 'object') return acc
      if (Array.isArray(node)) {
        node.forEach(k => flatten(k, acc))
        return acc
      }
      acc.push(node)
      const kids = node.children && node.children.length ? node.children : (node.props && node.props.children)
      if (Array.isArray(kids)) kids.forEach(k => flatten(k, acc))
      else if (kids) flatten(kids, acc)
      return acc
    }
    settingsComp.handleToggleOrphanDetails()
    const cells = flatten(settingsComp.render())
      .filter(n => n.type === 'td')
      .map(n => (Array.isArray(n.children) ? n.children.join('') : ''))
    assert.ok(cells.includes('Ship master data not found'))
    assert.ok(cells.includes('Custom reason'))
  })

  it('loads all transpiled view and component modules with allowlisted BP6 exports', () => {
    const distViews = collectFiles(path.join(ROOT, 'dist/views'), '.js')
    const distComponents = collectFiles(path.join(ROOT, 'dist/utils/components'), '.js')
    const allFiles = [...distViews, ...distComponents]
    assert.ok(allFiles.length >= 13)

    for (const fullPath of allFiles) {
      const rel = path.relative(path.join(ROOT, 'dist'), fullPath).replace(/\.js$/, '')
      const mod = loadDist(rel, { fresh: true })
      assert.ok(
        typeof mod === 'function' || (mod && Object.keys(mod).length > 0),
        `Expected exports from ${rel}`,
      )
    }
  })

  it('formats equipment demand tiers, builds aggregate/detail cost items, and renders CostSummaryGrid & RemodelCostDisplay', () => {
    const flatten = (node, acc = []) => {
      if (!node || typeof node !== 'object') return acc
      if (Array.isArray(node)) {
        node.forEach(k => flatten(k, acc))
        return acc
      }
      acc.push(node)
      const kids = node.children && node.children.length ? node.children : (node.props && node.props.children)
      if (Array.isArray(kids)) kids.forEach(k => flatten(k, acc))
      else if (kids) flatten(kids, acc)
      return acc
    }
    const textOf = (node) => {
      if (node == null || typeof node === 'boolean') return ''
      if (typeof node === 'string' || typeof node === 'number') return String(node)
      if (Array.isArray(node)) return node.map(textOf).join('')
      if (typeof node === 'object') {
        const kids = node.children && node.children.length ? node.children : (node.props && node.props.children)
        return textOf(kids)
      }
      return ''
    }

    const $equips = {
      30: { api_id: 30, api_name: '21号対空電探', api_type: [0, 0, 12, 11] },
      87: { api_id: 87, api_name: '新型高温高圧缶', api_type: [0, 0, 17, 19] },
      129: { api_id: 129, api_name: '熟練見張員', api_type: [0, 0, 39, 32] },
    }
    const equipInv = {
      30: { levels: [10], equippedCount: 1, lockedCount: 1 },
      129: { levels: [10], equippedCount: 0, lockedCount: 0 },
    }

    const {
      buildCostSummaryItems,
      CostSummaryGrid,
      RemodelCostDisplay,
      formatEquipDemandList,
      formatEquipStars,
    } = loadDist('utils/components/plan-item', { fresh: true })

    assert.equal(formatEquipStars(0), '')
    assert.equal(formatEquipStars(4), '★+4')
    assert.equal(formatEquipStars(10), '★max')

    // Shares kaisou-cost strict normalization (rejects invalid stars/id/count/coerced types)
    const formattedList = formatEquipDemandList([
      { id: 129, count: 1, stars: 10 },
      { id: 129, count: 2, stars: 10 },
      { id: 30, count: 1, stars: 0 },
      { id: 30, count: 1, stars: 4 },
      { id: 129, count: 1, stars: 12 },
      { id: 129, count: 1, stars: '' },
      { id: 129, count: true, stars: 0 },
      { id: '1e2', count: 1, stars: 0 },
      { id: 0, count: 1, stars: 0 },
      { id: 999, count: 1, stars: 0 },
      null,
    ], $equips)
    assert.deepEqual(formattedList.map(e => e.id), [30, 129, 999])
    assert.deepEqual(formattedList[0].rows, [
      { stars: 4, count: 1 },
      { stars: 0, count: 1 },
    ])
    assert.equal(formattedList[0].tiersText, '★+4 ×1, ×1')
    assert.deepEqual(formattedList[1].rows, [{ stars: 10, count: 3 }])
    assert.equal(formattedList[1].displayText, '熟練見張員 ★max ×3')
    assert.equal(formattedList[2].name, 'Equip#999')
    assert.equal(formattedList[2].iconId, 0)
    assert.deepEqual(formatEquipDemandList(null, $equips), [])

    // Grouped aggregate tile with SlotitemIcon (api_type[3]) and fallback for missing $equips
    const aggItems = buildCostSummaryItems(
      {
        ammo: 0,
        steel: 0,
        consumable: {},
        equipment: [
          { id: 30, count: 1, stars: 10 },
          { id: 30, count: 1, stars: 4 },
          { id: 87, count: 2, stars: 0 },
          { id: 999, count: 1, stars: 0 },
        ],
      },
      [],
      {},
      equipInv,
      $equips,
      'aggregate',
    )
    const radarItem = aggItems.find(i => i.key === 'e-30')
    assert.ok(radarItem)
    assert.equal(radarItem.icon.children[0].type, 'SlotitemIcon')
    assert.equal(radarItem.icon.children[0].props.slotitemId, 11)
    assert.equal(radarItem.gap, 1)
    assert.equal(radarItem.tiersText, '★max ×1, ★+4 ×1')
    assert.match(radarItem.tooltip, /Equipped \(excluded\): 1/)
    assert.match(radarItem.tooltip, /Locked \(excluded\): 1/)
    assert.equal(aggItems.find(i => i.key === 'e-87').tiersText, '×2')
    assert.equal(aggItems.find(i => i.key === 'e-999').icon, null)

    // detail scope suppresses gap ONLY on equipment items while preserving resource/consumable gaps
    const detailItems = buildCostSummaryItems(
      {
        ammo: 500,
        steel: 0,
        consumable: { 58: 2 },
        equipment: [{ id: 129, count: 1, stars: 10 }],
      },
      [0, 100],
      { 58: { api_count: 1 } },
      {},
      $equips,
      'detail',
    )
    assert.equal(detailItems.find(i => i.key === 'ammo').gap, 400)
    assert.equal(detailItems.find(i => i.key === 'c-58').gap, 1)
    assert.equal(detailItems.find(i => i.key === 'e-129').gap, 0)
    assert.match(detailItems.find(i => i.key === 'e-129').tooltip, /Shared inventory across plans/)

    // Legacy equipment: {} returns resource items cleanly without crashing
    const legacyResItems = buildCostSummaryItems({ ammo: 100, steel: 0, consumable: {}, equipment: {} }, [], {})
    assert.equal(legacyResItems.length, 1)
    assert.equal(legacyResItems[0].key, 'ammo')
    assert.equal(legacyResItems[0].count, 100)
    assert.equal(legacyResItems[0].gap, 100)

    // Excluded lines omitted when equippedCount/lockedCount are 0
    const cleanInvItems = buildCostSummaryItems(
      { ammo: 0, steel: 0, consumable: {}, equipment: [{ id: 129, count: 1, stars: 10 }] },
      [],
      {},
      { 129: { levels: [10], equippedCount: 0, lockedCount: 0 } },
      $equips,
      'aggregate',
    )
    assert.doesNotMatch(cleanInvItems[0].tooltip, /Equipped \(excluded\)/)
    assert.doesNotMatch(cleanInvItems[0].tooltip, /Locked \(excluded\)/)

    // CostSummaryGrid keeps ResourceTile as direct grid child with Tooltip inside
    const { ResourceTile } = loadDist('utils/components/ui-styles')
    const gridTree = CostSummaryGrid({ items: aggItems })
    const directGridKids = gridTree.children.flat()
    assert.equal(directGridKids.length, aggItems.length)
    directGridKids.forEach(tile => {
      assert.equal(tile.type, ResourceTile)
      assert.ok(tile.children.some(c => c && c.type === 'Tooltip'))
    })
    assert.ok(textOf(gridTree).includes('21号対空電探'))

    // RemodelCostDisplay: equipment-only renders normally; invalid stars only shows "No remodel required"
    const equipOnlyDisplay = RemodelCostDisplay._inner({
      cost: { ammo: 0, steel: 0, consumable: {}, equipment: [{ id: 87, count: 2, stars: 0 }] },
      resources: [],
      useitems: {},
      $equips,
    })
    assert.doesNotMatch(textOf(equipOnlyDisplay), /No remodel required/)
    assert.match(textOf(equipOnlyDisplay), /新型高温高圧缶/)

    const invalidStarsDisplay = RemodelCostDisplay._inner({
      cost: { ammo: 0, steel: 0, consumable: {}, equipment: [{ id: 129, count: 1, stars: 11 }] },
      resources: [],
      useitems: {},
      $equips,
    })
    assert.match(textOf(invalidStarsDisplay), /No remodel required/)
  })

  it('shows PlanItem equipment warning and PlanForm create/edit pre-check without farming false positives', () => {
    const flatten = (node, acc = []) => {
      if (!node || typeof node !== 'object') return acc
      if (Array.isArray(node)) {
        node.forEach(k => flatten(k, acc))
        return acc
      }
      acc.push(node)
      const kids = node.children && node.children.length ? node.children : (node.props && node.props.children)
      if (Array.isArray(kids)) kids.forEach(k => flatten(k, acc))
      else if (kids) flatten(kids, acc)
      return acc
    }
    const textOf = (node) => {
      if (node == null || typeof node === 'boolean') return ''
      if (typeof node === 'string' || typeof node === 'number') return String(node)
      if (Array.isArray(node)) return node.map(textOf).join('')
      if (typeof node === 'object') {
        const kids = node.children && node.children.length ? node.children : (node.props && node.props.children)
        return textOf(kids)
      }
      return ''
    }

    const $equips = {
      30: { api_id: 30, api_name: '21号対空電探', api_type: [0, 0, 12, 11] },
      129: { api_id: 129, api_name: '熟練見張員', api_type: [0, 0, 39, 32] },
    }
    const equipInv = { 30: { levels: [10], equippedCount: 1, lockedCount: 1 } }
    const yura$Ships = {
      488: { api_id: 488, api_name: '由良改二', api_aftershipid: '1048', api_afterlv: 93 },
      1048: { api_id: 1048, api_name: '由良改二偵', api_aftershipid: '0', api_afterlv: 0 },
    }
    const yuraDetail = {
      id: 'py1',
      shipId: 10,
      shipMasterId: 488,
      shipName: '由良改二',
      startLv: 80,
      currentLv: 85,
      currentExp: 1000,
      targetLv: 93,
      targetTotalExp: 2000,
      requiredExp: 1000,
      progress: 50,
      mapDetails: [],
      completed: false,
      shipNotFound: false,
    }

    const { PlanItem, RemodelCostDisplay } = loadDist('utils/components/plan-item', { fresh: true })
    const yuraTree = PlanItem._inner({
      planDetail: yuraDetail,
      $ships: yura$Ships,
      $equips,
      equips: equipInv,
      kaisouMaterials: null,
      showShipAvatar: false,
    })
    const yuraText = textOf(yuraTree)
    assert.match(yuraText, /Equipment consumed by this plan/)
    assert.match(yuraText, /The plugin will NOT consume equipment automatically/)
    const planItemCostDisp = flatten(yuraTree).find(n => n.type === RemodelCostDisplay)
    assert.equal(planItemCostDisp.props.scope, 'detail')
    assert.strictEqual(planItemCostDisp.props.equips, equipInv)
    assert.strictEqual(planItemCostDisp.props.$equips, $equips)

    const yuraLowText = textOf(PlanItem._inner({
      planDetail: { ...yuraDetail, targetLv: 92 },
      $ships: yura$Ships,
      $equips,
      equips: equipInv,
      kaisouMaterials: null,
      showShipAvatar: false,
    }))
    assert.doesNotMatch(yuraLowText, /Equipment consumed by this plan/)

    const yuraDoneText = textOf(PlanItem._inner({
      planDetail: { ...yuraDetail, completed: true },
      $ships: yura$Ships,
      $equips,
      equips: equipInv,
      kaisouMaterials: null,
      showShipAvatar: false,
    }))
    assert.doesNotMatch(yuraDoneText, /Equipment consumed by this plan/)

    // PlanForm: create & edit paths show persistent equipment Callout
    let capturedFormMap = null
    mockModule('react-redux', { connect: fn => comp => { capturedFormMap = fn; return comp } })
    const PlanForm = loadDist('utils/components/plan-form', { fresh: true })
    const yuraShips = { 10: { api_id: 10, api_ship_id: 488, api_lv: 85 } }
    const mappedForm = capturedFormMap({
      const: { $ships: yura$Ships, $equips },
      info: { ships: yuraShips },
      config: {},
    })
    assert.equal(mappedForm.kaisouMaterials, null)
    assert.ok(mappedForm.$equips[129])

    const createForm = new PlanForm({
      show: true,
      planType: 'normal',
      ships: yuraShips,
      $ships: yura$Ships,
      $equips,
      kaisouMaterials: null,
      onSave: () => {},
      onHide: () => {},
    })
    createForm.state.shipId = '10'
    createForm.state.targetLevel = '93'
    const createCalloutText = textOf(createForm.render())
    assert.match(createCalloutText, /Planned remodel will consume the following equipment/)
    assert.match(createCalloutText, /熟練見張員 ★max ×1/)
    assert.match(createCalloutText, /, /)
    assert.match(createCalloutText, /The plugin will NOT consume equipment automatically/)

    const editForm = new PlanForm({
      show: true,
      planType: 'normal',
      editingPlan: { id: 'e1', type: 'normal', shipId: 10, shipMasterId: 488, startLevel: 80, targetLevel: 93, maps: [] },
      ships: yuraShips,
      $ships: yura$Ships,
      $equips,
      kaisouMaterials: null,
      onSave: () => {},
      onHide: () => {},
    })
    assert.match(textOf(editForm.render()), /Planned remodel will consume the following equipment/)

    createForm.state.targetLevel = '92'
    assert.doesNotMatch(textOf(createForm.render()), /Planned remodel will consume the following equipment/)

    // Farming mode must NOT emit speculative Lv.0 equipment warnings
    const farmingForm = new PlanForm({
      show: true,
      planType: 'farming',
      ships: {},
      $ships: yura$Ships,
      $equips,
      kaisouMaterials: null,
      onSave: () => {},
      onHide: () => {},
    })
    farmingForm.state.selectionMode = 'shipName'
    farmingForm.state.shipId = '488'
    farmingForm.state.targetLevel = '93'
    assert.doesNotMatch(textOf(farmingForm.render()), /Planned remodel will consume the following equipment/)

    // Resource-only ship does NOT show equipment warning Callout
    const fubuki$Ships = {
      11: { api_id: 11, api_name: '吹雪', api_aftershipid: '201', api_afterlv: 20 },
      201: { api_id: 201, api_name: '吹雪改', api_aftershipid: '0', api_afterlv: 0 },
    }
    const resourceOnlyForm = new PlanForm({
      show: true,
      planType: 'normal',
      ships: { 20: { api_id: 20, api_ship_id: 11, api_lv: 10 } },
      $ships: fubuki$Ships,
      $equips,
      kaisouMaterials: null,
      onSave: () => {},
      onHide: () => {},
    })
    resourceOnlyForm.state.shipId = '20'
    resourceOnlyForm.state.targetLevel = '20'
    assert.doesNotMatch(textOf(resourceOnlyForm.render()), /Planned remodel will consume the following equipment/)
  })

  it('computes RemodelCosts shared-inventory equipment shortages and wires mapStateToProps', () => {
    const flatten = (node, acc = []) => {
      if (!node || typeof node !== 'object') return acc
      if (Array.isArray(node)) {
        node.forEach(k => flatten(k, acc))
        return acc
      }
      acc.push(node)
      const kids = node.children && node.children.length ? node.children : (node.props && node.props.children)
      if (Array.isArray(kids)) kids.forEach(k => flatten(k, acc))
      else if (kids) flatten(kids, acc)
      return acc
    }
    const textOf = (node) => {
      if (node == null || typeof node === 'boolean') return ''
      if (typeof node === 'string' || typeof node === 'number') return String(node)
      if (Array.isArray(node)) return node.map(textOf).join('')
      if (typeof node === 'object') {
        const kids = node.children && node.children.length ? node.children : (node.props && node.props.children)
        return textOf(kids)
      }
      return ''
    }

    const $equips = { 129: { api_id: 129, api_name: '熟練見張員', api_type: [0, 0, 39, 32] } }
    const yura$Ships = {
      488: { api_id: 488, api_name: '由良改二', api_aftershipid: '1048', api_afterlv: 93 },
      1048: { api_id: 1048, api_name: '由良改二偵', api_aftershipid: '0', api_afterlv: 0 },
    }
    let capturedRcMap = null
    mockModule('react-redux', { connect: fn => comp => { capturedRcMap = fn; return comp } })
    const RemodelCosts = loadDist('utils/components/remodel-costs', { fresh: true })
    const { CostSummaryGrid, RemodelCostDisplay } = loadDist('utils/components/plan-item')

    const rcMapped = capturedRcMap({
      const: { $ships: yura$Ships, $equips },
      info: {
        ships: { 1: { api_id: 1, api_ship_id: 488, api_lv: 85, api_slot: [5] } },
        equips: {
          5: { api_id: 5, api_slotitem_id: 129, api_level: 10, api_locked: 0 },
          6: { api_id: 6, api_slotitem_id: 129, api_level: 10, api_locked: 0 },
        },
        resources: [],
        useitems: {},
      },
      config: {},
    })
    assert.deepEqual(rcMapped.equips, { 129: { levels: [10], equippedCount: 1, lockedCount: 0 } })
    assert.strictEqual(rcMapped.$equips, $equips)
    assert.equal(rcMapped.planColumns, 'double')

    const rcMappedSingle = capturedRcMap({
      const: { $ships: yura$Ships, $equips },
      info: { ships: {}, equips: {}, resources: [], useitems: {} },
      config: { plugin: { 'poi-plugin-leveling-plan': { settings: { planColumns: 'single' } } } },
    })
    assert.equal(rcMappedSingle.planColumns, 'single')

    const sharedRc = new RemodelCosts({
      hasActivePlans: true,
      planCosts: [
        {
          id: 'p1',
          shipName: '由良改二',
          currentLv: 85,
          targetLv: 93,
          totalCost: { ammo: 0, steel: 0, consumable: {}, equipment: [{ id: 129, count: 1, stars: 10 }] },
          steps: [{ level: 93, toName: '由良改二偵', isDelayed: false }],
        },
        {
          id: 'p2',
          shipName: '青葉改',
          currentLv: 85,
          targetLv: 93,
          totalCost: { ammo: 0, steel: 0, consumable: {}, equipment: [{ id: 129, count: 1, stars: 10 }] },
          steps: [{ level: 93, toName: '青葉改偵', isDelayed: false }],
        },
      ],
      totalCost: { ammo: 0, steel: 0, consumable: {}, equipment: [{ id: 129, count: 2, stars: 10 }] },
      hasAnyCost: true,
      resources: [],
      useitems: {},
      equips: { 129: { levels: [10] } },
      $equips,
    })
    const rcNodes = flatten(sharedRc.render())
    const shortageHeader = rcNodes.find(n => n.type === 'Tag' && textOf(n).includes('Shortage'))
    assert.equal(textOf(shortageHeader), 'Shortage: 1')

    const topGridNode = rcNodes.find(n => n.type === CostSummaryGrid)
    const topDangerTags = flatten(CostSummaryGrid(topGridNode.props))
      .filter(n => n.type === 'Tag' && n.props.intent === 'danger')
    assert.deepEqual(topDangerTags.map(textOf), ['-1'])

    const detailDisplays = rcNodes.filter(n => n.type === RemodelCostDisplay)
    assert.equal(detailDisplays.length, 2)
    detailDisplays.forEach(d => {
      assert.equal(d.props.scope, 'detail')
      assert.equal(flatten(RemodelCostDisplay._inner(d.props)).filter(n => n.type === 'Tag' && n.props.intent === 'danger').length, 0)
    })
  })

  it('handles DockRemodelList Ready equipment warning, rare/basic filters, budget summary, and RemodelDetailDialog scopes', () => {
    const flatten = (node, acc = []) => {
      if (!node || typeof node !== 'object') return acc
      if (Array.isArray(node)) {
        node.forEach(k => flatten(k, acc))
        return acc
      }
      acc.push(node)
      const kids = node.children && node.children.length ? node.children : (node.props && node.props.children)
      if (Array.isArray(kids)) kids.forEach(k => flatten(k, acc))
      else if (kids) flatten(kids, acc)
      return acc
    }
    const textOf = (node) => {
      if (node == null || typeof node === 'boolean') return ''
      if (typeof node === 'string' || typeof node === 'number') return String(node)
      if (Array.isArray(node)) return node.map(textOf).join('')
      if (typeof node === 'object') {
        const kids = node.children && node.children.length ? node.children : (node.props && node.props.children)
        return textOf(kids)
      }
      return ''
    }

    const $equips = {
      30: { api_id: 30, api_name: '21号対空電探', api_type: [0, 0, 12, 11] },
      129: { api_id: 129, api_name: '熟練見張員', api_type: [0, 0, 39, 32] },
    }
    const yura$Ships = {
      488: { api_id: 488, api_name: '由良改二', api_aftershipid: '1048', api_afterlv: 93 },
      1048: { api_id: 1048, api_name: '由良改二偵', api_aftershipid: '0', api_afterlv: 0 },
    }
    const { CostSummaryGrid, RemodelCostDisplay } = loadDist('utils/components/plan-item', { fresh: true })
    const dlgMod = loadDist('utils/components/remodel-detail-dialog', { fresh: true })
    const RemodelDetailDialog = dlgMod.default || dlgMod

    const dlgShip = {
      shipId: 50,
      shipMasterId: 488,
      shipName: '由良改二',
      shipYomi: 'ゆら',
      stype: 3,
      stypeName: '軽巡洋艦',
      currentLv: 90,
      currentExp: 1000,
      isLocked: true,
      fleetIndex: -1,
      activePlanId: null,
      status: 'upcoming',
      isInCycle: true,
      rootId: 488,
      currentIdx: 0,
      cycleStartIdx: 0,
      nodes: [
        { masterId: 488, name: '由良改二', role: 'current', remodelLvFromPrev: null, stepCostFromPrev: null },
        { masterId: 1048, name: '由良改二偵', role: 'upcoming', remodelLvFromPrev: 93, stepCostFromPrev: { ammo: 0, steel: 0, consumable: {}, equipment: [{ id: 129, count: 1, stars: 10 }] } },
      ],
      remainingSteps: [
        {
          fromId: 488,
          fromName: '由良改二',
          toId: 1048,
          toName: '由良改二偵',
          level: 93,
          levelGap: 3,
          isReady: false,
          isReversible: false,
          stepCost: { ammo: 0, steel: 0, consumable: {}, equipment: [{ id: 129, count: 1, stars: 10 }] },
          hasRareMaterial: true,
          hasBlueprint: false,
        },
      ],
      cycleSteps: [
        {
          fromId: 1048,
          fromName: '由良改二偵',
          toId: 488,
          toName: '由良改二',
          level: 93,
          levelGap: 0,
          isReady: true,
          isReversible: true,
          stepCost: { ammo: 0, steel: 0, consumable: {}, equipment: [{ id: 30, count: 1, stars: 4 }] },
          hasRareMaterial: true,
          hasBlueprint: false,
        },
      ],
      remainingTotalCost: { ammo: 0, steel: 0, consumable: {}, equipment: [{ id: 129, count: 2, stars: 10 }] },
      readyStepsCount: 0,
      hasAnyRareMaterial: true,
      hasAnyBlueprint: false,
    }
    const dlgEquips = { 129: { levels: [10] } }
    const detailDlg = new RemodelDetailDialog({
      ship: dlgShip,
      onClose: () => {},
      resources: [],
      useitems: {},
      equips: dlgEquips,
      $equips,
      showShipAvatar: false,
    })
    const dlgNodes = flatten(detailDlg.render())
    const dlgStepDisplays = dlgNodes.filter(n => n.type === RemodelCostDisplay)
    assert.equal(dlgStepDisplays.length, 2)
    dlgStepDisplays.forEach(d => {
      assert.equal(d.props.scope, 'detail')
      assert.strictEqual(d.props.equips, dlgEquips)
      assert.strictEqual(d.props.$equips, $equips)
      assert.equal(flatten(RemodelCostDisplay._inner(d.props)).filter(n => n.type === 'Tag' && n.props.intent === 'danger').length, 0)
    })
    const dlgBottomGridNode = dlgNodes.find(n => n.type === CostSummaryGrid)
    assert.deepEqual(
      flatten(CostSummaryGrid(dlgBottomGridNode.props)).filter(n => n.type === 'Tag' && n.props.intent === 'danger').map(textOf),
      ['-1'],
    )

    const bareDlg = new RemodelDetailDialog({ ship: dlgShip, onClose: () => {}, showShipAvatar: false })
    assert.doesNotThrow(() => bareDlg.render())
    assert.ok(textOf(bareDlg.render()).includes('由良改二偵'))

    // DockRemodelList wiring, Ready warning 3 states, rare/basic filters, rareFirst sort, budget summary
    let capturedDockMap = null
    mockModule('react-redux', { connect: fn => comp => { capturedDockMap = fn; return comp } })
    const DockRemodelList = loadDist('utils/components/dock-remodel-list', { fresh: true })
    const dockMapped = capturedDockMap({
      const: { $ships: yura$Ships, $shipTypes: { 3: { api_id: 3, api_name: '軽巡洋艦' } }, $equips },
      info: {
        ships: { 1: { api_id: 1, api_ship_id: 488, api_lv: 93, api_slot: [11] } },
        equips: {
          11: { api_id: 11, api_slotitem_id: 129, api_level: 10, api_locked: 0 },
          12: { api_id: 12, api_slotitem_id: 129, api_level: 4, api_locked: 0 },
        },
        resources: [],
        useitems: {},
      },
      config: {},
    })
    assert.deepEqual(dockMapped.equips, { 129: { levels: [4], equippedCount: 1, lockedCount: 0 } })
    assert.strictEqual(dockMapped.$equips, $equips)

    const readyEquipShip = {
      shipId: 50,
      shipMasterId: 488,
      shipName: '由良改二',
      shipYomi: 'ゆら',
      stype: 3,
      stypeName: '軽巡洋艦',
      currentLv: 93,
      currentExp: 1000,
      isLocked: true,
      fleetIndex: -1,
      activePlanId: null,
      searchableNames: ['由良改二', '由良改二偵'],
      status: 'ready',
      isInCycle: false,
      rootId: 488,
      currentIdx: 0,
      cycleStartIdx: -1,
      nodes: [{ masterId: 488, name: '由良改二', role: 'current', remodelLvFromPrev: null, stepCostFromPrev: null }],
      nextStep: {
        fromId: 488,
        fromName: '由良改二',
        toId: 1048,
        toName: '由良改二偵',
        level: 93,
        levelGap: 0,
        isReady: true,
        isReversible: false,
        stepCost: { ammo: 0, steel: 0, consumable: {}, equipment: [{ id: 129, count: 1, stars: 10 }] },
        hasRareMaterial: true,
        hasBlueprint: false,
      },
      remainingSteps: [],
      cycleSteps: [],
      remainingTotalCost: { ammo: 0, steel: 0, consumable: {}, equipment: [{ id: 129, count: 1, stars: 10 }] },
      readyStepsCount: 1,
      hasAnyRareMaterial: true,
      hasAnyBlueprint: false,
    }
    const baseDockProps = {
      ships: [readyEquipShip],
      $shipTypes: { 3: { api_id: 3, api_name: '軽巡洋艦' } },
      prefs: { showConvertible: false, locked: [true, true], sortBy: 'rareFirst', summaryScope: 'next' },
      resources: [],
      useitems: {},
      $equips,
      showShipAvatar: false,
      onQuickAddPlan: () => {},
    }
    const hasWarnIcon = (tree) => flatten(tree).some(n => n.type === 'Icon' && n.props.icon === 'warning-sign')
    const dockSufficient = new DockRemodelList({ ...baseDockProps, equips: { 129: { levels: [10] } } })
    assert.equal(dockSufficient.computeFilteredShips().readyCount, 1)
    assert.equal(hasWarnIcon(dockSufficient.render()), false)
    const dockShort = new DockRemodelList({ ...baseDockProps, equips: { 129: { levels: [9] } } })
    assert.equal(dockShort.computeFilteredShips().readyCount, 1)
    assert.equal(hasWarnIcon(dockShort.render()), true)
    const dockUnloaded = new DockRemodelList(baseDockProps)
    assert.equal(dockUnloaded.computeFilteredShips().readyCount, 1)
    assert.equal(hasWarnIcon(dockUnloaded.render()), true)

    const basicOnlyShip = {
      ...readyEquipShip,
      shipId: 51,
      shipMasterId: 11,
      shipName: '吹雪',
      currentLv: 99,
      nextStep: {
        ...readyEquipShip.nextStep,
        stepCost: { ammo: 100, steel: 100, consumable: {}, equipment: [] },
        hasRareMaterial: false,
      },
      remainingSteps: [],
      remainingTotalCost: { ammo: 100, steel: 100, consumable: {}, equipment: [] },
      hasAnyRareMaterial: false,
      hasAnyBlueprint: false,
    }
    const secondEquipShip = {
      ...readyEquipShip,
      shipId: 52,
      shipName: '青葉改',
      currentLv: 85,
      status: 'upcoming',
      nextStep: {
        ...readyEquipShip.nextStep,
        stepCost: { ammo: 0, steel: 0, consumable: {}, equipment: [{ id: 129, count: 1, stars: 10 }] },
      },
      remainingSteps: [{
        ...readyEquipShip.nextStep,
        stepCost: { ammo: 0, steel: 0, consumable: {}, equipment: [{ id: 129, count: 1, stars: 10 }] },
      }],
    }
    const filterDock = new DockRemodelList({
      ...baseDockProps,
      ships: [basicOnlyShip, readyEquipShip, secondEquipShip],
      equips: { 129: { levels: [10] } },
    })
    assert.deepEqual(filterDock.computeFilteredShips().filtered.map(s => s.shipId), [50, 52, 51])
    filterDock.setState({ materialFilter: 'rare' })
    assert.deepEqual(filterDock.computeFilteredShips().filtered.map(s => s.shipId), [50, 52])
    filterDock.setState({ materialFilter: 'basic' })
    assert.deepEqual(filterDock.computeFilteredShips().filtered.map(s => s.shipId), [51])

    filterDock.setState({ materialFilter: 'all' })
    const budgetNext = filterDock.computeBudgetSummary([readyEquipShip, secondEquipShip])
    assert.equal(budgetNext.hasAnyCost, true)
    assert.equal(budgetNext.shortCount, 1)
    assert.equal(budgetNext.items.find(i => i.key === 'e-129').gap, 1)
    filterDock.props = { ...filterDock.props, prefs: { ...filterDock.props.prefs, summaryScope: 'all' } }
    const budgetAll = filterDock.computeBudgetSummary([readyEquipShip, secondEquipShip])
    assert.equal(budgetAll.shortCount, 1)
    assert.equal(budgetAll.items.find(i => i.key === 'e-129').gap, 1)
  })

  it('removes legacy 899 label in UseitemIcon and renders localized zh-CN equipment strings', () => {
    const textOf = (node) => {
      if (node == null || typeof node === 'boolean') return ''
      if (typeof node === 'string' || typeof node === 'number') return String(node)
      if (Array.isArray(node)) return node.map(textOf).join('')
      if (typeof node === 'object') {
        const kids = node.children && node.children.length ? node.children : (node.props && node.props.children)
        return textOf(kids)
      }
      return ''
    }

    const { UseitemIcon } = loadDist('utils/components/useitem-icon', { fresh: true })
    const rendered899 = new UseitemIcon({ useitemId: 899, serverIp: '' }).render()
    assert.equal(rendered899.type, 'img')
    assert.match(rendered899.props.className, /\bsvg\b/)
    assert.doesNotMatch(textOf(rendered899), /缶/)
    assert.equal(textOf(new UseitemIcon({ useitemId: 58, serverIp: '' }).render()), '図')
    assert.equal(textOf(new UseitemIcon({ useitemId: 65, serverIp: '' }).render()), '甲')
    assert.equal(textOf(new UseitemIcon({ useitemId: 100, serverIp: '' }).render()), '技')

    const $equips = { 30: { api_id: 30, api_name: '21号対空電探', api_type: [0, 0, 12, 11] } }
    const zhCN = JSON.parse(fs.readFileSync(path.join(ROOT, 'i18n/zh-CN.json'), 'utf8'))
    const orig__ = window.i18n['poi-plugin-leveling-plan'].__
    try {
      window.i18n['poi-plugin-leveling-plan'].__ = key => zhCN[key] || key
      const { buildCostSummaryItems } = loadDist('utils/components/plan-item', { fresh: true })
      const zhItems = buildCostSummaryItems(
        { ammo: 0, steel: 0, consumable: {}, equipment: [{ id: 30, count: 1, stars: 10 }, { id: 30, count: 1, stars: 4 }] },
        [],
        {},
        { 30: { levels: [10], equippedCount: 2, lockedCount: 1 } },
        $equips,
        'aggregate',
      )
      assert.equal(zhItems[0].tiersText, '★max ×1, ★+4 ×1')
      assert.match(zhItems[0].tooltip, /已装备（未计入）: 2/)
      assert.match(zhItems[0].tooltip, /已锁定（未计入）: 1/)
      assert.match(zhItems[0].tooltip, /改造消耗后，库存可能延迟到下次母港同步/)
      assert.doesNotMatch(zhItems[0].tooltip, /\{[^}]+\}/)
    } finally {
      window.i18n['poi-plugin-leveling-plan'].__ = orig__
    }
  })
})
