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

function getAllSourceEsFiles() {
  return [
    path.join(ROOT, 'index.es'),
    ...collectFiles(path.join(ROOT, 'views'), '.es'),
    ...collectFiles(path.join(ROOT, 'utils'), '.es'),
    ...collectFiles(path.join(ROOT, 'services'), '.es'),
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
  mockModule('fuse.js', class Fuse { setCollection() {} search() { return [] } })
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
    const files = getAllSourceEsFiles()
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
    const files = getAllSourceEsFiles()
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
    })

    // Missing config and explicit undefined keep defaults
    assert.deepEqual(planSettingsSelector({}), configHelper.DEFAULT_SETTINGS)
    assert.deepEqual(
      configHelper.normalizeSettings({ defaultRank: 2, showShipAvatar: undefined }),
      { defaultRank: 2, defaultIsFlagship: true, defaultIsMVP: false, showShipAvatar: true },
    )

    // Legacy config without showShipAvatar gets backfilled on updateSettings
    window.config.set(configHelper.KEY_SETTINGS, { defaultRank: 1, defaultIsFlagship: false, defaultIsMVP: true })
    const legacyState = { config: window._configStore }
    const s1 = planSettingsSelector(legacyState)
    assert.deepEqual(s1, { defaultRank: 1, defaultIsFlagship: false, defaultIsMVP: true, showShipAvatar: true })

    // Unrelated config change keeps memoized reference stability
    const s2 = planSettingsSelector({
      config: {
        ...window._configStore,
        otherPlugin: { tick: 1 },
      },
    })
    assert.strictEqual(s2, s1)

    // Explicit showShipAvatar: false persists across later updates
    configHelper.updateSettings({ defaultIsMVP: false })
    assert.equal(window.config.get(configHelper.KEY_SETTINGS).showShipAvatar, true)
    configHelper.updateSettings({ showShipAvatar: false })
    configHelper.updateSettings({ defaultRank: 3 })
    assert.equal(window.config.get(configHelper.KEY_SETTINGS).showShipAvatar, false)
    assert.equal(window.config.get(configHelper.KEY_SETTINGS).defaultRank, 3)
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
    window.toast = (msg, opts) => toasts.push({ msg, opts })
    const origSet = window.config.set
    window.config.set = () => { throw new Error('disk full') }
    area.handleRequestDelete('pDel')
    area.handleConfirmDelete()
    window.config.set = origSet
    assert.equal(toasts.length, 1)
    assert.equal(toasts[0].opts.type, 'danger')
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
      settings: { defaultRank: 2, defaultIsFlagship: false, defaultIsMVP: true, showShipAvatar: false },
      onSave: () => {},
    })
    settingsComp.state.savedNotice = true
    settingsComp.handleReset()
    assert.equal(settingsComp.state.defaultRank, 0)
    assert.equal(settingsComp.state.defaultIsFlagship, true)
    assert.equal(settingsComp.state.defaultIsMVP, false)
    assert.equal(settingsComp.state.showShipAvatar, true)
    assert.equal(settingsComp.state.savedNotice, false)
    settingsComp.componentWillUnmount()

    const RemodelCosts = loadDist('utils/components/remodel-costs', { fresh: true })
    const rc = new RemodelCosts({ hasActivePlans: false, planCosts: [], totalCost: null, hasAnyCost: false })
    assert.equal(rc.render().type, 'NonIdealState')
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
})
