const { describe, it, beforeEach, afterEach } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const path = require('path')
const { resetWindow, mockModule, resetMocks, loadDist, clearDistCache } = require('./test-helper')

const ROOT = path.resolve(__dirname, '..')
const DIST_DIR = path.join(ROOT, 'dist')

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

// ---------------------------------------------------------------------------
// File & CSS helpers
// ---------------------------------------------------------------------------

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

function getAllDistJsFiles() {
  return collectFiles(DIST_DIR, '.js')
}

function normalizeWs(str) {
  return String(str || '').replace(/\s+/g, ' ').trim()
}

function stripCssComments(css) {
  return String(css || '').replace(/\/\*[\s\S]*?\*\//g, '')
}

function extractCssBlocks(css, selectorSubstring) {
  const clean = stripCssComments(css)
  const blocks = []
  let i = 0
  while (i < clean.length) {
    const open = clean.indexOf('{', i)
    if (open === -1) break
    const header = normalizeWs(clean.slice(i, open))
    let depth = 1
    let j = open + 1
    while (j < clean.length && depth > 0) {
      if (clean[j] === '{') depth += 1
      else if (clean[j] === '}') depth -= 1
      j += 1
    }
    const body = clean.slice(open + 1, j - 1)
    if (header.includes(selectorSubstring)) {
      blocks.push({ header, body })
    }
    if (header.startsWith('@') || body.includes('{')) {
      blocks.push(...extractCssBlocks(body, selectorSubstring))
    }
    i = j
  }
  return blocks
}

// P2-1: Remove nested {...} blocks so top-level declarations cannot false-positive on nested rules / @container blocks
function extractOwnDeclarations(css) {
  const clean = stripCssComments(css)
  let out = ''
  let depth = 0
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i]
    if (ch === '{') {
      // Drop the selector preamble leading up to this '{' from the current statement
      const lastSemi = out.lastIndexOf(';')
      out = lastSemi >= 0 ? out.slice(0, lastSemi + 1) : ''
      depth += 1
    } else if (ch === '}') {
      if (depth > 0) depth -= 1
    } else if (depth === 0) {
      out += ch
    }
  }
  return out
}

function findRuleBody(css, exactSelector) {
  const target = normalizeWs(exactSelector)
  const blocks = extractCssBlocks(css, target)
  const found = blocks.find(b => b.header === target)
  return found ? found.body : null
}

function findAtRuleBody(css, headerMatch) {
  const clean = stripCssComments(css)
  const needle = normalizeWs(headerMatch)
  let i = 0
  while (i < clean.length) {
    const open = clean.indexOf('{', i)
    if (open === -1) break
    const header = normalizeWs(clean.slice(i, open))
    let depth = 1
    let j = open + 1
    while (j < clean.length && depth > 0) {
      if (clean[j] === '{') depth += 1
      else if (clean[j] === '}') depth -= 1
      j += 1
    }
    const body = clean.slice(open + 1, j - 1)
    if (header.includes(needle)) return { header, body }
    i = j
  }
  return null
}

function extractCustomProps(body) {
  const props = new Set()
  const re = /(--lp-[a-z0-9-]+)\s*:/gi
  let m
  while ((m = re.exec(body)) !== null) {
    props.add(m[1])
  }
  return props
}

function hasDeclaration(cssText, prop, valuePattern) {
  const clean = stripCssComments(cssText)
  const re = new RegExp(`(?:^|[;{\\s])${prop}\\s*:\\s*([^;!}]+(?:\\s*!important)?)`, 'gi')
  let m
  while ((m = re.exec(clean)) !== null) {
    const val = normalizeWs(m[1])
    if (valuePattern instanceof RegExp) {
      if (valuePattern.test(val)) return true
    } else if (val === normalizeWs(valuePattern)) {
      return true
    }
  }
  return false
}

function getDeclarationValue(cssText, prop) {
  const clean = stripCssComments(cssText)
  const re = new RegExp(`(?:^|[;{\\s])${prop}\\s*:\\s*([^;!}]+(?:\\s*!important)?)`, 'i')
  const m = clean.match(re)
  return m ? normalizeWs(m[1]) : null
}

function assertPositivePxSize(cssBody, prop, context) {
  const val = getDeclarationValue(cssBody, prop)
  assert.ok(val, `${context}: missing ${prop} declaration`)
  const m = val.match(/^(\d+(?:\.\d+)?)px$/i)
  assert.ok(m && Number(m[1]) > 0, `${context}: ${prop} must be positive px, got "${val}"`)
}

function assertVisibleScrollbar(css, scopeLabel, selectorPrefix = '') {
  const blocks = extractCssBlocks(css, '::-webkit-scrollbar')
  const barBlock = blocks.find(b =>
    b.header.includes(`${selectorPrefix}::-webkit-scrollbar`) &&
    !b.header.includes('::-webkit-scrollbar-thumb') &&
    !b.header.includes('::-webkit-scrollbar-track')
  )
  assert.ok(barBlock, `${scopeLabel}: missing ::-webkit-scrollbar block`)
  const barOwn = extractOwnDeclarations(barBlock.body)
  assertPositivePxSize(barOwn, 'width', `${scopeLabel} ::-webkit-scrollbar`)
  assertPositivePxSize(barOwn, 'height', `${scopeLabel} ::-webkit-scrollbar`)

  const thumbBlock = blocks.find(b => b.header.includes(`${selectorPrefix}::-webkit-scrollbar-thumb`))
  assert.ok(thumbBlock, `${scopeLabel}: missing ::-webkit-scrollbar-thumb block`)
  const thumbOwn = extractOwnDeclarations(thumbBlock.body)
  const bg = getDeclarationValue(thumbOwn, 'background') || getDeclarationValue(thumbOwn, 'background-color')
  assert.ok(bg && !/^transparent$/i.test(bg) && !/^none$/i.test(bg), `${scopeLabel} ::-webkit-scrollbar-thumb must have visible non-transparent background, got "${bg}"`)
  assert.equal(/scrollbar-width|scrollbar-color/i.test(css), false, `${scopeLabel}: must NOT use scrollbar-width or scrollbar-color`)
}

// ---------------------------------------------------------------------------
// CSS-capturing styled-components mock (P2-8: lazy css/keyframes + chained .attrs)
// ---------------------------------------------------------------------------

const styledRegistry = new Set()

function evalTemplate(strings, exprs, props = {}) {
  let out = ''
  for (let i = 0; i < strings.length; i++) {
    out += strings[i]
    if (i < exprs.length) {
      let expr = exprs[i]
      let guard = 0
      while (typeof expr === 'function' && guard < 4) {
        expr = expr(props)
        guard += 1
      }
      if (expr != null && expr !== false) {
        out += Array.isArray(expr) ? expr.map(item => (typeof item === 'function' ? item(props) : item)).join('') : String(expr)
      }
    }
  }
  return out
}

function createStyledComponent(target, strings, exprs, attrsChain = []) {
  const comp = props => {
    let resolvedAttrs = {}
    for (const attrsEntry of attrsChain) {
      const next = typeof attrsEntry === 'function' ? attrsEntry({ ...resolvedAttrs, ...(props || {}) }) : (attrsEntry || {})
      resolvedAttrs = { ...resolvedAttrs, ...next }
    }
    return {
      type: target,
      props: { ...resolvedAttrs, ...(props || {}) },
      children: (props && props.children) || [],
    }
  }
  comp._isStyled = true
  comp._target = target
  comp._base = target && target._isStyled ? target : null
  comp._rawStrings = strings
  comp._rawExprs = exprs
  comp._css = evalTemplate(strings, exprs, {})
  comp._getCss = (props = {}) => {
    const baseCss = comp._base ? comp._base._getCss(props) : ''
    const ownCss = evalTemplate(strings, exprs, props)
    return baseCss ? `${baseCss}\n${ownCss}` : ownCss
  }
  comp.displayName = typeof target === 'string'
    ? `styled.${target}`
    : `styled(${target?.displayName || target?.name || 'Component'})`
  styledRegistry.add(comp)
  return comp
}

function makeStyledBuilder(target, attrsChain = []) {
  const builder = (strings, ...exprs) => createStyledComponent(target, strings, exprs, attrsChain)
  builder.attrs = nextAttrs => makeStyledBuilder(target, [...attrsChain, nextAttrs])
  builder.withConfig = () => builder
  return builder
}

function getStyledCss(comp, props = {}) {
  assert.ok(comp && typeof comp._getCss === 'function', `Expected a styled component, got ${typeof comp}`)
  return comp._getCss(props)
}

function makeLazyCssHelper() {
  return (strings, ...exprs) => {
    const thunk = (props = {}) => evalTemplate(strings, exprs, props)
    thunk.toString = () => evalTemplate(strings, exprs, {})
    return thunk
  }
}

function createStyledMock() {
  const lazyCss = makeLazyCssHelper()
  const styledFn = target => makeStyledBuilder(target)
  const styled = new Proxy(styledFn, {
    get(_, prop) {
      if (prop === '__esModule') return true
      if (prop === 'default') return styled
      if (prop === 'css' || prop === 'keyframes') return lazyCss
      if (typeof prop === 'symbol') return undefined
      return makeStyledBuilder(prop)
    },
  })
  return styled
}

// ---------------------------------------------------------------------------
// React & dependency mocks (mirrors test/ui-and-migration.test.js)
// ---------------------------------------------------------------------------

function createReactMock() {
  return {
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
    forwardRef: fn => {
      const wrapped = props => fn(props, null)
      wrapped._inner = fn
      return wrapped
    },
    createElement: (type, props, ...children) => ({ type, props: props || {}, children }),
    Fragment: Symbol('Fragment'),
    useState: init => [typeof init === 'function' ? init() : init, () => {}],
    useEffect: () => {},
    useMemo: fn => fn(),
    useCallback: fn => fn,
    useRef: init => ({ current: init }),
  }
}

function installMocks({ stateOverrides = {} } = {}) {
  styledRegistry.clear()
  const ReactMock = createReactMock()
  const styled = createStyledMock()
  const lazyCss = makeLazyCssHelper()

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

  class FuseMock {
    constructor(items, opts = {}) {
      this.items = items || []
      this.keys = opts.keys || []
    }
    setCollection(items) { this.items = items || [] }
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

  mockModule('react', ReactMock)
  mockModule('react-redux', {
    connect: () => comp => comp,
    useSelector: fn => fn(stateOverrides),
  })
  mockModule('@blueprintjs/core', bpStub)
  mockModule('styled-components', {
    default: styled,
    __esModule: true,
    styled,
    css: lazyCss,
    keyframes: lazyCss,
  })
  mockModule('views/components/etc/icon', { MaterialIcon: 'MaterialIcon', SlotitemIcon: 'SlotitemIcon' })
  mockModule('views/components/etc/avatar', { Avatar: 'Avatar' })
  mockModule('views/utils/selectors', {
    constSelector: s => s.const || {},
    shipsSelector: s => s.info?.ships || {},
  })
  mockModule('fuse.js', FuseMock)
  mockModule('classnames', (...args) => args.filter(Boolean).join(' '))
  mockModule('prop-types', propTypesMock)
  mockModule('electron', { ipcRenderer: { on: () => {}, removeListener: () => {} } })
  mockModule('reselect', {
    createSelector: (...args) => {
      const resultFn = args.pop()
      const selectors = args.flat()
      return (...inputArgs) => resultFn(...selectors.map(sel => sel(...inputArgs)))
    },
  })
  mockModule('react-i18next', {
    withTranslation: () => comp => comp,
    useTranslation: () => ({ t: k => k }),
  })
  mockModule('views/utils/game-utils', {
    getShipName: s => (s && s.api_name) || '',
  })
  mockModule('views/env-parts/theme', {})
  mockModule('poi-plugin-translator', { Translator: class {} })
}

// ---------------------------------------------------------------------------
// Tree traversal & rendering helpers
// ---------------------------------------------------------------------------

function unwrapComponent(mod, namedKey) {
  let target = namedKey ? mod[namedKey] : (mod && mod.default ? mod.default : mod)
  if (target && target._inner) target = target._inner
  return target
}

function renderComponent(comp, props = {}, state = undefined) {
  const fn = comp && comp._inner ? comp._inner : comp
  if (typeof fn !== 'function') return { tree: fn, instance: null }
  if (fn.prototype && typeof fn.prototype.render === 'function') {
    const instance = new fn(props)
    if (state !== undefined) instance.state = { ...(instance.state || {}), ...state }
    return { tree: instance.render(), instance }
  }
  return { tree: fn(props), instance: null }
}

function isElement(node) {
  return node && typeof node === 'object' && !Array.isArray(node) && 'type' in node
}

function getChildren(node) {
  if (!isElement(node)) return []
  const raw = Array.isArray(node.children) && node.children.length > 0
    ? node.children
    : (node.props && node.props.children != null ? [node.props.children] : [])
  return raw.flat(Infinity).filter(c => c !== null && c !== undefined && c !== false && c !== true)
}

function expandTree(node, depth = 0) {
  if (depth > 8 || node == null || typeof node === 'boolean') return node
  if (Array.isArray(node)) return node.map(n => expandTree(n, depth + 1))
  if (!isElement(node)) return node
  if (typeof node.type === 'function' && !node.type._isStyled) {
    const inner = node.type._inner || node.type
    const mergedProps = node.children && node.children.length > 0
      ? { ...node.props, children: node.children.length === 1 ? node.children[0] : node.children }
      : node.props
    try {
      const rendered = inner.prototype?.render
        ? new inner(mergedProps).render()
        : inner(mergedProps)
      return expandTree(rendered, depth + 1)
    } catch {
      return node
    }
  }
  const expandedProps = { ...node.props }
  for (const key of ['content', 'title', 'panel', 'action', 'rightElement', 'leftElement']) {
    if (expandedProps[key] != null && (isElement(expandedProps[key]) || Array.isArray(expandedProps[key]))) {
      expandedProps[key] = expandTree(expandedProps[key], depth + 1)
    }
  }
  return { ...node, props: expandedProps, children: getChildren(node).map(c => expandTree(c, depth + 1)) }
}

function walkTree(node, visitor, parent = null) {
  if (node == null || typeof node === 'boolean') return
  if (Array.isArray(node)) {
    for (const item of node) walkTree(item, visitor, parent)
    return
  }
  if (isElement(node)) {
    visitor(node, parent)
    for (const child of getChildren(node)) {
      walkTree(child, visitor, node)
    }
    for (const key of ['content', 'title', 'panel', 'action', 'rightElement', 'leftElement']) {
      if (node.props && node.props[key] != null && (isElement(node.props[key]) || Array.isArray(node.props[key]))) {
        walkTree(node.props[key], visitor, node)
      }
    }
  }
}

function findAll(tree, predicate) {
  const hits = []
  walkTree(tree, (node, parent) => {
    if (predicate(node, parent)) hits.push({ node, parent })
  })
  return hits
}

function collectText(node) {
  if (node == null || typeof node === 'boolean') return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(collectText).join('')
  if (isElement(node)) return getChildren(node).map(collectText).join('')
  return ''
}

function findSubFontSizes(tree) {
  const violations = []
  walkTree(tree, node => {
    const fsVal = node.props && node.props.style && node.props.style.fontSize
    if (typeof fsVal === 'number' && fsVal < 12) {
      violations.push({ type: node.type, fontSize: fsVal, className: node.props.className, text: collectText(node).slice(0, 60) })
    } else if (typeof fsVal === 'string') {
      const m = fsVal.match(/^(\d+(?:\.\d+)?)px$/i)
      if (m && Number(m[1]) < 12) {
        violations.push({ type: node.type, fontSize: fsVal, className: node.props.className, text: collectText(node).slice(0, 60) })
      }
    }
  })
  return violations
}

function findSmallControlSizes(tree) {
  const controls = new Set(['Button', 'InputGroup', 'NumericInput'])
  const hits = []
  walkTree(tree, node => {
    if (controls.has(node.type) && node.props && node.props.size === 'small') {
      hits.push({ type: node.type, props: node.props })
    }
  })
  return hits
}

function buildRealImportPayload(fixtures) {
  const planTransfer = loadDist('utils/plan-transfer.js')
  const payload = planTransfer.buildExportPayload(
    {
      p1: {
        id: 'p1',
        type: 'normal',
        shipId: 1001,
        shipMasterId: 1,
        startLevel: 15,
        targetLevel: 70,
        maps: ['11'],
        completed: false,
        createdAt: 1700000000000,
      },
      p2: {
        id: 'p2',
        type: 'farming',
        targets: [
          { shipMasterId: 10, targetLevel: 30 },
          { shipMasterId: 20, targetLevel: 30 },
        ],
        maps: ['11'],
        completed: false,
        createdAt: 1700000001000,
      },
      p3: {
        id: 'p3',
        type: 'normal',
        shipId: 9999,
        shipMasterId: 999,
        startLevel: 1,
        targetLevel: 50,
        maps: ['11'],
        completed: false,
        createdAt: 1700000002000,
      },
    },
    {
      scope: 'all',
      $ships: fixtures.$ships,
      ourShips: fixtures.shipsById,
    }
  )
  return planTransfer.serializeExportPayload(payload)
}

function createBaseFixtures() {
  const $ships = {
    1: { api_id: 1, api_name: 'Fubuki', api_stype: 2, api_afterlv: 20, api_aftershipid: '2' },
    2: { api_id: 2, api_name: 'Fubuki Kai', api_stype: 2, api_afterlv: 70, api_aftershipid: '3' },
    3: { api_id: 3, api_name: 'Fubuki Kai Ni', api_stype: 2, api_afterlv: 0, api_aftershipid: '0' },
    10: { api_id: 10, api_name: 'Mikuma', api_stype: 5, api_afterlv: 30, api_aftershipid: '11' },
    11: { api_id: 11, api_name: 'Mikuma Kai', api_stype: 6, api_afterlv: 0, api_aftershipid: '0' },
    20: { api_id: 20, api_name: 'Kaga', api_stype: 11, api_afterlv: 30, api_aftershipid: '21' },
    21: { api_id: 21, api_name: 'Kaga Kai', api_stype: 11, api_afterlv: 84, api_aftershipid: '22' },
    22: { api_id: 22, api_name: 'Kaga Kai Ni', api_stype: 11, api_afterlv: 0, api_aftershipid: '0' },
  }
  const $shipTypes = {
    2: { api_id: 2, api_name: 'DD' },
    5: { api_id: 5, api_name: 'CA' },
    6: { api_id: 6, api_name: 'CAV' },
    11: { api_id: 11, api_name: 'CV' },
  }
  const $equips = {
    101: { api_id: 101, api_name: '20.3cm No.3', api_type: [0, 0, 2, 2, 0] },
    102: { api_id: 102, api_name: 'Type 0 Fighter', api_type: [0, 0, 6, 6, 0] },
  }
  const resources = [10000, 10000, 10000, 10000, 50, 50, 100, 10]
  const useitems = { 58: { api_count: 1 }, 65: { api_count: 0 }, 78: { api_count: 2 } }
  const equips = {}

  const singlePlanDetail = {
    id: 'plan-1',
    type: 'single',
    shipId: 1001,
    shipMasterId: 1,
    shipName: 'Fubuki',
    displayTitle: 'Fubuki',
    startLv: 15,
    currentLv: 15,
    targetLv: 70,
    targetLevel: 70,
    currentLevel: 15,
    currentExp: 10500,
    targetTotalExp: 256500,
    requiredExp: 246000,
    remainingExp: 246000,
    progress: 4.1,
    completed: false,
    shipNotFound: false,
    mapDetails: [{ mapId: '7-1', mapName: '7-1', sortiesNeeded: 45, expPerSortie: 5500, mapExpSource: 'personal', mapExpCount: 20 }],
    remodelCost: {
      ammo: 300,
      steel: 400,
      devmat: 5,
      screw: 0,
      blueprint: 1,
      catapult: 0,
      actionReport: 1,
      newModelArtillery: 0,
      newModelAviation: 0,
      equipment: [{ id: 101, count: 1 }],
      steps: [
        { fromId: 1, toId: 2, lv: 20, ammo: 100, steel: 100 },
        { fromId: 2, toId: 3, lv: 70, ammo: 200, steel: 300, blueprint: 1, actionReport: 1, equipment: [{ id: 101, count: 1 }] },
      ],
    },
    remodelStatus: { missing: ['blueprint'], affordable: false },
    createdAt: 1700000000000,
  }

  const missingPlanDetail = {
    ...singlePlanDetail,
    id: 'plan-missing',
    shipId: 9999,
    shipNotFound: true,
    reasonKey: 'Ship not found in dock',
  }

  const completedPlanDetail = {
    ...singlePlanDetail,
    id: 'plan-done',
    currentLv: 70,
    currentLevel: 70,
    requiredExp: 0,
    remainingExp: 0,
    progress: 100,
    completed: true,
  }

  const farmingPlanDetail = {
    id: 'plan-farm-1',
    type: 'farming',
    displayTitle: '20.3cm No.3',
    targets: [
      {
        shipMasterId: 10,
        shipName: 'Mikuma',
        targetLv: 30,
        totalInstancesOwned: 1,
        totalInstancesBelowTarget: 1,
        equipNames: ['20.3cm No.3'],
        instances: [
          {
            shipId: 1002,
            currentLv: 20,
            targetLv: 30,
            currentExp: 19000,
            targetTotalExp: 43500,
            requiredExp: 24500,
            progress: 43.7,
            completed: false,
            mapDetails: [
              { mapId: '3-2', mapName: '3-2', sortiesNeeded: 8, expPerSortie: 3200, mapExpSource: 'preset', mapExpCount: 0 },
              { mapId: '7-1', mapName: '7-1', sortiesNeeded: 5, expPerSortie: 5500, mapExpSource: 'personal', mapExpCount: 20 },
            ],
          },
        ],
      },
    ],
    createdAt: 1700000001000,
  }

  const dockShips = [
    {
      shipId: 1001,
      id: 1001,
      mstId: 1,
      shipMasterId: 1,
      name: 'Fubuki',
      shipName: 'Fubuki',
      stype: 2,
      stypeName: 'DD',
      lv: 15,
      currentLevel: 15,
      targetLv: 70,
      targetLevel: 70,
      afterLv: 20,
      remainingExp: 246000,
      locked: true,
      isLocked: true,
      fleetIndex: 0,
      status: 'ready',
      planStatus: 'active',
      hasPlan: true,
      convertible: false,
      chain: [
        { fromId: 1, toId: 2, name: 'Fubuki Kai', lv: 20, ammo: 100, steel: 100 },
        { fromId: 2, toId: 3, name: 'Fubuki Kai Ni', lv: 70, ammo: 200, steel: 300, blueprint: 1, actionReport: 1 },
      ],
      nextStep: {
        toId: 2,
        lv: 20,
        stepCost: {
          ammo: 100,
          steel: 100,
          equipment: [{ id: 101, count: 1 }],
        },
      },
      totalCost: {
        ammo: 300,
        steel: 400,
        devmat: 5,
        screw: 0,
        blueprint: 1,
        catapult: 0,
        actionReport: 1,
        newModelArtillery: 0,
        newModelAviation: 0,
        consumable: { 58: 1 },
        equipment: [{ id: 101, count: 1 }],
      },
      missingMaterials: ['blueprint'],
      nextRemodel: { toId: 2, lv: 20, ammo: 100, steel: 100 },
      allSteps: [
        { fromId: 1, toId: 2, level: 20, toName: 'Fubuki Kai', isCurrent: true, isDelayed: false, stepCost: { ammo: 100, steel: 100, consumable: {} } },
        { fromId: 2, toId: 3, level: 70, toName: 'Fubuki Kai Ni', isCurrent: false, isDelayed: true, stepCost: { ammo: 200, steel: 300, consumable: { 58: 1 }, equipment: [{ id: 101, count: 1 }] } },
      ],
    },
  ]

  const remodelPlanCosts = [
    {
      id: 'plan-1',
      shipId: 1001,
      shipName: 'Fubuki',
      currentLv: 15,
      targetLv: 70,
      totalCost: {
        ammo: 300,
        steel: 400,
        devmat: 5,
        buildkit: 0,
        consumable: { 58: 1 },
        equipment: [{ id: 101, count: 1 }],
      },
      steps: [
        { level: 20, toName: 'Fubuki Kai', isDelayed: false },
        { level: 70, toName: 'Fubuki Kai Ni', isDelayed: true },
      ],
    },
  ]

  const kaisouMaterials = {
    2: {
      ammo: 100,
      steel: 100,
      devmat: 5,
      screw: 0,
      blueprint: 1,
      catapult: 0,
      actionReport: 0,
      equipment: [{ id: 101, count: 1 }],
    },
  }

  const mapExp = { '7-1': 5500, '3-2': 3200, '1-5': 1200 }
  const customMaps = [
    { id: '7-1', name: '7-1', exp: 5500, preset: true },
    { id: '3-2', name: '3-2', exp: 3200, preset: true },
    { id: '1-5', name: '1-5', exp: 1200, preset: true },
  ]
  const battleStats = {
    '7-1': { samples: 20, totalExp: 112000, avgExp: 5600 },
    '3-2': { samples: 2, totalExp: 6000, avgExp: 3000 },
  }

  return {
    $ships,
    $shipTypes,
    $equips,
    resources,
    useitems,
    equips,
    kaisouMaterials,
    singlePlanDetail,
    missingPlanDetail,
    completedPlanDetail,
    farmingPlanDetail,
    dockShips,
    remodelPlanCosts,
    mapExp,
    customMaps,
    battleStats,
    shipsById: {
      1001: { api_id: 1001, api_ship_id: 1, api_lv: 15, api_exp: [10500, 1500, 50], api_locked: 1 },
      1002: { api_id: 1002, api_ship_id: 10, api_lv: 20, api_exp: [19000, 2000, 20], api_locked: 1 },
    },
    prefs: { showConvertible: true, locked: [true, true], sortBy: 'level_desc', budgetScope: 'total' },
  }
}

// ===========================================================================
// Tests
// ===========================================================================

describe('Layout & Responsive Contracts (Plan A)', () => {
  let assetsCss
  let distCss

  beforeEach(() => {
    resetWindow()
    clearDistCache()
    installMocks()
    assetsCss = fs.readFileSync(path.join(ROOT, 'assets/main.css'), 'utf8')
    distCss = fs.readFileSync(path.join(DIST_DIR, 'assets/main.css'), 'utf8')
  })

  afterEach(() => {
    styledRegistry.clear()
    clearDistCache()
    resetMocks()
  })

  // -------------------------------------------------------------------------
  // Section 1: Root font base, theme vars, icons, progress bar, FONT_SIZE
  // -------------------------------------------------------------------------

  describe('C1.1–C1.5 Root typography, theme variables, icons & contrast', () => {
    it('C1.1: #leveling-plan container containment, 14px base font, 16 light/dark vars, no legacy bp[345]', () => {
      assert.equal(assetsCss, distCss, 'assets/main.css and dist/assets/main.css must match')

      for (const [label, css] of [['assets/main.css', assetsCss], ['dist/assets/main.css', distCss]]) {
        const rootBlock = findRuleBody(css, '#leveling-plan')
        assert.ok(rootBlock, `${label}: missing #leveling-plan rule`)
        const rootOwn = extractOwnDeclarations(rootBlock)
        assert.ok(hasDeclaration(rootOwn, 'container-type', 'inline-size'), `${label}: #leveling-plan must declare container-type: inline-size`)
        assert.ok(hasDeclaration(rootOwn, 'container-name', 'lp'), `${label}: #leveling-plan must declare container-name: lp`)

        const baseBlock = findRuleBody(css, '#leveling-plan, .lp-dialog, .lp-popover')
        assert.ok(baseBlock, `${label}: missing shared base rule for #leveling-plan, .lp-dialog, .lp-popover`)
        const baseOwn = extractOwnDeclarations(baseBlock)
        assert.ok(hasDeclaration(baseOwn, 'font-size', '14px'), `${label}: base font-size must be 14px`)
        assert.ok(hasDeclaration(baseOwn, 'line-height', '1.4286'), `${label}: base line-height must be 1.4286`)

        const lightVars = extractCustomProps(baseOwn)
        assert.equal(lightVars.size, 16, `${label}: expected exactly 16 light --lp-* vars, got ${lightVars.size}`)

        const darkBlock = findRuleBody(css, '.bp6-dark #leveling-plan, .bp6-dark .lp-dialog, .bp6-dark .lp-popover')
        assert.ok(darkBlock, `${label}: missing .bp6-dark block`)
        const darkVars = extractCustomProps(extractOwnDeclarations(darkBlock))
        assert.equal(darkVars.size, 16, `${label}: expected exactly 16 dark --lp-* vars, got ${darkVars.size}`)
        assert.deepEqual([...darkVars].sort(), [...lightVars].sort(), `${label}: dark and light --lp-* variable sets must match`)

        assert.equal(/\.bp[345]-/.test(css), false, `${label}: must not contain .bp3-/.bp4-/.bp5- anywhere (including comments)`)
      }
    })

    it('C1.2: progress bar 9px height and 18px icon sizes across all three scopes', () => {
      for (const [label, css] of [['assets/main.css', assetsCss], ['dist/assets/main.css', distCss]]) {
        const pb = findRuleBody(css, '#leveling-plan .bp6-progress-bar')
        assert.ok(pb, `${label}: missing #leveling-plan .bp6-progress-bar`)
        assert.ok(hasDeclaration(extractOwnDeclarations(pb), 'height', '9px'), `${label}: progress bar height must be 9px`)

        const scopes = ['#leveling-plan', '.lp-dialog', '.lp-popover']
        const icons = ['.useitem-icon', '.useitem-icon-sm', '.material-icon-sm', '.slotitem-icon-sm']
        const iconBlocks = extractCssBlocks(css, '.useitem-icon')
        const sizedBlock = iconBlocks.find(b =>
          scopes.every(s => icons.every(ic => b.header.includes(`${s} ${ic}`)))
        )
        assert.ok(sizedBlock, `${label}: missing combined 18px icon rule for all 3 scopes and 4 icon classes`)
        const sizedOwn = extractOwnDeclarations(sizedBlock.body)
        for (const prop of ['width', 'height', 'max-width', 'max-height']) {
          assert.ok(hasDeclaration(sizedOwn, prop, '18px'), `${label}: icon rule must declare ${prop}: 18px`)
        }

        const rawBlocks = extractCssBlocks(css, 'useitem-icon')
        for (const b of rawBlocks) {
          for (const part of b.header.split(',').map(s => normalizeWs(s))) {
            if (part.includes('useitem-icon') || part.includes('material-icon-sm') || part.includes('slotitem-icon-sm')) {
              assert.ok(
                scopes.some(s => part.startsWith(s)),
                `${label}: icon selector "${part}" must stay scoped to #leveling-plan / .lp-dialog / .lp-popover`
              )
            }
          }
        }
      }
    })

    it('C1.3: ui-styles exports FONT_SIZE with exact 4-tier scale >= 12px', () => {
      const uiStyles = loadDist('utils/components/ui-styles.js')
      assert.deepEqual(uiStyles.FONT_SIZE, {
        title: 15,
        body: 14,
        meta: 13,
        caption: 12,
      })
      for (const [key, val] of Object.entries(uiStyles.FONT_SIZE)) {
        assert.ok(val >= 12, `FONT_SIZE.${key} must be >= 12, got ${val}`)
      }
    })

    it('C1.4: no <12px body font sizes remain in dist, styled components, or rendered trees (only useitem-icon badge 10px)', () => {
      // 1) Verify useitem-icon exception explicitly (only 10px allowed)
      const { UseitemIcon } = loadDist('utils/components/useitem-icon.js')
      const { tree: iconTree } = renderComponent(UseitemIcon, { useitemId: 58 })
      const badgeSizes = findSubFontSizes(iconTree)
      assert.ok(
        badgeSizes.length === 0 || badgeSizes.every(v => v.fontSize === 10),
        `useitem-icon badge exception should be fontSize: 10 only, got ${JSON.stringify(badgeSizes)}`
      )

      // 2) P1-7: Verify dist/ JS contains no stray <12 fontSize (incl. decimals & 'px' strings) or font-size < 12px outside useitem-icon.js
      const strayHits = []
      for (const file of getAllDistJsFiles()) {
        const rel = path.relative(DIST_DIR, file)
        const src = fs.readFileSync(file, 'utf8')
        if (rel === 'utils/components/useitem-icon.js') continue
        const inlineNumRe = /fontSize\s*:\s*(\d+(?:\.\d+)?)\b/g
        let m
        while ((m = inlineNumRe.exec(src)) !== null) {
          if (Number(m[1]) < 12) strayHits.push(`${rel}: ${m[0]}`)
        }
        const inlineStrRe = /fontSize\s*:\s*['"](\d+(?:\.\d+)?)px['"]/gi
        while ((m = inlineStrRe.exec(src)) !== null) {
          if (Number(m[1]) < 12) strayHits.push(`${rel}: ${m[0]}`)
        }
        const cssRe = /font-size\s*:\s*(\d+(?:\.\d+)?)px\b/gi
        while ((m = cssRe.exec(src)) !== null) {
          if (Number(m[1]) < 12) strayHits.push(`${rel}: ${m[0]}`)
        }
      }
      assert.deepEqual(strayHits, [], `Found forbidden <12px font sizes outside useitem-icon badge:\n${strayHits.join('\n')}`)

      // 3) CSS files have no <12px font-size
      for (const [label, css] of [['assets/main.css', assetsCss], ['dist/assets/main.css', distCss]]) {
        const bad = [...css.matchAll(/font-size\s*:\s*(\d+(?:\.\d+)?)px/gi)].filter(m => Number(m[1]) < 12)
        assert.deepEqual(bad.map(m => m[0]), [], `${label}: found <12px font-size`)
      }

      // 4) All styled components in ui-styles & ship-avatar-banner have no <12px font-size
      styledRegistry.clear()
      loadDist('utils/components/ui-styles.js')
      loadDist('utils/components/ship-avatar-banner.js')
      assert.ok(styledRegistry.size >= 10, 'Expected styledRegistry to capture ui-styles and ship-avatar-banner components')
      for (const comp of styledRegistry) {
        const css = getStyledCss(comp)
        const bad = [...css.matchAll(/font-size\s*:\s*(\d+(?:\.\d+)?)px/gi)].filter(m => Number(m[1]) < 12)
        assert.deepEqual(bad.map(m => m[0]), [], `${comp.displayName} has <12px font-size: ${bad.map(m => m[0]).join(', ')}`)
      }

      // 5) Rendered trees check (excluding UseitemIcon 18x18 badge)
      const fixtures = createBaseFixtures()
      const PlanItem = unwrapComponent(loadDist('utils/components/plan-item.js'), 'PlanItem')
      const RemodelDetailDialog = unwrapComponent(loadDist('utils/components/remodel-detail-dialog.js'))
      const PlanSettings = unwrapComponent(loadDist('utils/components/plan-settings.js'))
      const PlanTransferDialog = unwrapComponent(loadDist('utils/components/plan-transfer-dialog.js'))
      const PlanForm = unwrapComponent(loadDist('utils/components/plan-form.js'))
      const rawImport = buildRealImportPayload(fixtures)

      const treeChecks = [
        ['PlanItem (with equip warning)', renderComponent(PlanItem, {
          planDetail: fixtures.singlePlanDetail,
          $ships: fixtures.$ships,
          resources: fixtures.resources,
          useitems: fixtures.useitems,
          equips: fixtures.equips,
          $equips: fixtures.$equips,
        }).tree],
        ['RemodelDetailDialog', renderComponent(RemodelDetailDialog, {
          ship: fixtures.dockShips[0],
          resources: fixtures.resources,
          useitems: fixtures.useitems,
          equips: fixtures.equips,
          $equips: fixtures.$equips,
          showShipAvatar: true,
          onClose: () => {},
        }).tree],
        ['PlanSettings (samplesInsufficient & orphan ID)', renderComponent(PlanSettings, {
          settings: { defaultMap: '7-1', battleStats: fixtures.battleStats },
          personalStats: { '3-2': { count: 2, average: 3000 }, '7-1': { count: 40, average: 5600 } },
          orphanInfo: { dockLoaded: true, orphanPlans: [{ id: 'orphan-1', shipId: 9999, targetLv: 50, reasonKey: 'Ship not found in dock' }] },
          mapExp: fixtures.mapExp,
          customMaps: fixtures.customMaps,
        }).tree],
        ['PlanTransferDialog (reasonKey)', renderComponent(PlanTransferDialog, {
          isOpen: true,
          initialTab: 'import',
          plans: {},
          ourShips: fixtures.shipsById,
          $ships: fixtures.$ships,
          onClose: () => {},
        }, { activeTab: 'import', importText: rawImport }).tree],
        ['PlanForm (with equip preview)', renderComponent(PlanForm, {
          show: true,
          planType: 'normal',
          ships: fixtures.shipsById,
          $ships: fixtures.$ships,
          $shipTypes: fixtures.$shipTypes,
          $equips: fixtures.$equips,
          kaisouMaterials: fixtures.kaisouMaterials,
          onClose: () => {},
          onSave: () => {},
        }, { shipId: 1001, startLevel: 15, targetLevel: 70 }).tree],
      ]
      for (const [label, tree] of treeChecks) {
        const expanded = expandTree(tree)
        const bad = findSubFontSizes(expanded).filter(v => !String(v.className || '').includes('useitem-icon'))
        assert.deepEqual(bad, [], `${label} rendered <12px font sizes: ${JSON.stringify(bad)}`)
      }
    })

    it('C1.5: contrast tokens, padding, CostSummaryGrid & hierarchy sizes', () => {
      const uiStyles = loadDist('utils/components/ui-styles.js')
      const planItemMod = loadDist('utils/components/plan-item.js')
      const fixtures = createBaseFixtures()

      assert.ok(hasDeclaration(extractOwnDeclarations(getStyledCss(uiStyles.PlanCardMain)), 'padding', '12px 14px 14px'))
      const dockCardBlock = findRuleBody(getStyledCss(uiStyles.DockShipCard), '&&')
      assert.ok(dockCardBlock, 'DockShipCard must declare && { ... } specificity wrapper')
      assert.ok(hasDeclaration(extractOwnDeclarations(dockCardBlock), 'padding', '10px 12px'))

      const shipTitleOwn = extractOwnDeclarations(getStyledCss(uiStyles.ShipTitle))
      assert.ok(hasDeclaration(shipTitleOwn, 'font-size', '15px'), `ShipTitle font-size should be 15px, got: ${shipTitleOwn}`)
      assert.ok(hasDeclaration(shipTitleOwn, 'overflow-wrap', 'anywhere'), 'ShipTitle must declare overflow-wrap: anywhere')

      // CostSummaryGrid (exported from plan-item.js) uses 12/13 (no < 12) and Tooltip is direct child of ResourceTile (P1-4)
      const { tree: costTree } = renderComponent(planItemMod.CostSummaryGrid, {
        items: [
          { key: 'ammo', icon: null, label: 'Ammo', count: 300, owned: 1000, lacking: false },
          { key: 'equip-101', icon: null, label: '20.3cm No.3', displayText: '20.3cm No.3 ×1', gap: 1, tooltip: 'Shared inventory across plans' },
        ],
      })
      const badCostSizes = findSubFontSizes(costTree)
      assert.deepEqual(badCostSizes, [], `CostSummaryGrid must not use <12px fontSize: ${JSON.stringify(badCostSizes)}`)
      const costFont12or13 = findAll(costTree, n => n.props?.style?.fontSize === 12 || n.props?.style?.fontSize === 13)
      assert.ok(costFont12or13.length >= 1, 'CostSummaryGrid should use 12px/13px font sizes')

      const resourceTiles = findAll(costTree, n => n.type === uiStyles.ResourceTile)
      const tooltipTile = resourceTiles.find(({ node }) => findAll(node, c => c.type === 'Tooltip').length > 0)
      assert.ok(tooltipTile, 'Expected at least 1 ResourceTile with a Tooltip item')
      assert.ok(getChildren(tooltipTile.node).some(c => c.type === 'Tooltip'), 'ResourceTile Tooltip must be its direct child')

      // PlanItem incomplete card Required EXP text uses var(--lp-text-muted)
      const PlanItem = unwrapComponent(planItemMod, 'PlanItem')
      const { tree: piTree } = renderComponent(PlanItem, {
        planDetail: fixtures.singlePlanDetail,
        $ships: fixtures.$ships,
        resources: fixtures.resources,
        useitems: fixtures.useitems,
        equips: fixtures.equips,
        $equips: fixtures.$equips,
      })
      const reqExpMuted = findAll(piTree, n => {
        const txt = collectText(n)
        return n.props?.style?.color === 'var(--lp-text-muted)' && /EXP/i.test(txt)
      })
      assert.ok(reqExpMuted.length > 0, 'PlanItem incomplete card Required EXP text must use color: var(--lp-text-muted)')

      // DockShipCard ship name 14px (FONT_SIZE.body) & level 13px (FONT_SIZE.meta)
      const DockRemodelList = unwrapComponent(loadDist('utils/components/dock-remodel-list.js'))
      const { tree: dockTree } = renderComponent(DockRemodelList, {
        ships: fixtures.dockShips,
        $shipTypes: fixtures.$shipTypes,
        prefs: fixtures.prefs,
        resources: fixtures.resources,
        useitems: fixtures.useitems,
        equips: fixtures.equips,
        $equips: fixtures.$equips,
        showShipAvatar: true,
      })
      const dockCards = findAll(dockTree, n => n.type === uiStyles.DockShipCard)
      assert.ok(dockCards.length >= 1, 'DockRemodelList must render at least 1 DockShipCard')
      const nameNode = findAll(dockCards[0].node, n => n.props?.style?.fontSize === 14 && collectText(n).includes('Fubuki'))
      const lvNode = findAll(dockCards[0].node, n => n.props?.style?.fontSize === 13 && /Lv\./.test(collectText(n)))
      assert.ok(nameNode.length >= 1, 'DockShipCard ship name must use fontSize: 14 (FONT_SIZE.body)')
      assert.ok(lvNode.length >= 1, 'DockShipCard level must use fontSize: 13 (FONT_SIZE.meta)')
    })
  })

  // -------------------------------------------------------------------------
  // Section 2: Control sizing (30px / 14px)
  // -------------------------------------------------------------------------

  describe('C2.1–C2.4 Control sizes restored', () => {
    it('C2.1: zero size="small" anywhere in dist/**/*.js', () => {
      const hits = []
      for (const file of getAllDistJsFiles()) {
        const rel = path.relative(DIST_DIR, file)
        const src = fs.readFileSync(file, 'utf8')
        const re = /\bsize\s*:\s*['"]small['"]/g
        let m
        while ((m = re.exec(src)) !== null) {
          hits.push(`${rel}: ${m[0]}`)
        }
      }
      assert.deepEqual(hits, [], `Found forbidden size="small" in dist/:\n${hits.join('\n')}`)
    })

    it('C2.1: expanded rendered trees across views & components never pass size="small"', () => {
      const fixtures = createBaseFixtures()
      const renders = [
        ['LevelingPlanArea', unwrapComponent(loadDist('views/leveling-plan-area.js'), 'LevelingPlanArea'), {
          plans: [],
          activePlansCount: 1,
          farmingPlansCount: 1,
          dockReadyCount: 1,
        }],
        ['PlanList', unwrapComponent(loadDist('utils/components/plan-list.js')), {
          allPlans: [fixtures.singlePlanDetail, fixtures.completedPlanDetail],
          activePlans: [fixtures.singlePlanDetail],
          completedPlans: [fixtures.completedPlanDetail],
          $ships: fixtures.$ships,
          resources: fixtures.resources,
          useitems: fixtures.useitems,
          equips: fixtures.equips,
          $equips: fixtures.$equips,
        }],
        ['PlanItem', unwrapComponent(loadDist('utils/components/plan-item.js'), 'PlanItem'), {
          planDetail: fixtures.singlePlanDetail,
          $ships: fixtures.$ships,
          resources: fixtures.resources,
          useitems: fixtures.useitems,
          equips: fixtures.equips,
          $equips: fixtures.$equips,
        }],
        ['DockRemodelList', unwrapComponent(loadDist('utils/components/dock-remodel-list.js')), {
          ships: fixtures.dockShips,
          $shipTypes: fixtures.$shipTypes,
          prefs: fixtures.prefs,
          resources: fixtures.resources,
          useitems: fixtures.useitems,
          equips: fixtures.equips,
          $equips: fixtures.$equips,
          showShipAvatar: true,
        }],
        ['DockRemodelFilterPopover', unwrapComponent(loadDist('utils/components/dock-remodel-filter.js'), 'DockRemodelFilterPopover'), {
          $shipTypes: fixtures.$shipTypes,
          selectedStypes: [],
          fleetFilter: 'all',
          planFilter: 'all',
          materialFilter: 'all',
          lockedFilter: 'all',
          showConvertible: true,
          convertibleCount: 0,
          activeAdvancedFilterCount: 0,
          onStypesChange: () => {},
          onFleetFilterChange: () => {},
          onPlanFilterChange: () => {},
          onMaterialFilterChange: () => {},
          onLockedFilterChange: () => {},
          onShowConvertibleChange: () => {},
          onResetAll: () => {},
        }],
        ['PlanSettings', unwrapComponent(loadDist('utils/components/plan-settings.js')), {
          settings: { defaultMap: '7-1', battleStats: fixtures.battleStats },
          personalStats: { '7-1': { count: 40, average: 5600 }, '3-2': { count: 2, average: 3000 } },
          mapExp: fixtures.mapExp,
          customMaps: fixtures.customMaps,
        }],
        ['PlanForm', unwrapComponent(loadDist('utils/components/plan-form.js')), {
          show: true,
          planType: 'farming',
          ships: fixtures.shipsById,
          $ships: fixtures.$ships,
          $shipTypes: fixtures.$shipTypes,
          $equips: fixtures.$equips,
          onClose: () => {},
          onSave: () => {},
        }],
        ['EquipShipSelector', unwrapComponent(loadDist('utils/components/equip-ship-selector.js')), {
          equipList: [{ id: 101, name: '20.3cm No.3', iconId: 2, typeId: 2, typeName: 'Main Gun', ships: [{ shipId: 1, name: 'Fubuki', level: 20, remodelLevel: 20, count: 1 }] }],
          $equipTypes: { 2: { api_id: 2, api_name: 'Main Gun' } },
          onChange: () => {},
        }],
        ['MapSelector', unwrapComponent(loadDist('utils/components/map-selector.js')), {
          value: ['7-1'],
          mapExp: fixtures.mapExp,
          customMaps: fixtures.customMaps,
          onChange: () => {},
        }],
        ['ShipSelector', unwrapComponent(loadDist('utils/components/ship-selector.js')), {
          ships: fixtures.shipsById,
          value: 1001,
          onChange: () => {},
        }],
        ['PlanTransferDialog', unwrapComponent(loadDist('utils/components/plan-transfer-dialog.js')), {
          isOpen: true,
          initialTab: 'import',
          plans: {},
          ourShips: fixtures.shipsById,
          $ships: fixtures.$ships,
          onClose: () => {},
        }],
        ['RemodelDetailDialog', unwrapComponent(loadDist('utils/components/remodel-detail-dialog.js')), {
          ship: fixtures.dockShips[0],
          resources: fixtures.resources,
          useitems: fixtures.useitems,
          equips: fixtures.equips,
          $equips: fixtures.$equips,
          showShipAvatar: true,
          onClose: () => {},
        }],
      ]
      for (const [name, comp, props] of renders) {
        const { tree } = renderComponent(comp, props)
        const expanded = expandTree(tree)
        const smalls = findSmallControlSizes(expanded)
        assert.deepEqual(smalls, [], `${name} rendered size="small" controls: ${JSON.stringify(smalls)}`)
      }
    })

    it('C2.2: DockRemodelList HTMLSelect elements do not set inline fontSize: 12', () => {
      const fixtures = createBaseFixtures()
      const DockRemodelList = unwrapComponent(loadDist('utils/components/dock-remodel-list.js'))
      const { tree } = renderComponent(DockRemodelList, {
        ships: fixtures.dockShips,
        $shipTypes: fixtures.$shipTypes,
        prefs: fixtures.prefs,
        resources: fixtures.resources,
        useitems: fixtures.useitems,
        equips: fixtures.equips,
        $equips: fixtures.$equips,
        showShipAvatar: true,
      })
      const selects = findAll(tree, n => n.type === 'HTMLSelect')
      assert.ok(selects.length >= 2, `Expected at least 2 HTMLSelect controls in DockRemodelList, got ${selects.length}`)
      for (const { node } of selects) {
        const fsVal = node.props?.style?.fontSize
        assert.notEqual(fsVal, 12, 'HTMLSelect must not set inline fontSize: 12')
        assert.notEqual(fsVal, '12px', 'HTMLSelect must not set inline fontSize: 12px')
      }
    })

    it('C2.3: FilterCardButton unified to 30px / 4px 10px / 13px with no compact branch', () => {
      const uiStyles = loadDist('utils/components/ui-styles.js')
      const baseCss = getStyledCss(uiStyles.FilterCardButton, {})
      const compactCss = getStyledCss(uiStyles.FilterCardButton, { $compact: true })
      assert.equal(baseCss, compactCss, 'FilterCardButton must not have a $compact style branch')
      const own = extractOwnDeclarations(baseCss)
      assert.ok(hasDeclaration(own, 'min-height', '30px'))
      assert.ok(hasDeclaration(own, 'padding', '4px 10px'))
      assert.ok(hasDeclaration(own, 'font-size', '13px'))

      const fixtures = createBaseFixtures()
      const { DockRemodelSuperTypeBar } = loadDist('utils/components/dock-remodel-filter.js')
      const { tree } = renderComponent(DockRemodelSuperTypeBar, {
        $shipTypes: fixtures.$shipTypes,
        selectedStypes: [2],
        onStypesChange: () => {},
      })
      const buttons = findAll(tree, n => n.type === uiStyles.FilterCardButton)
      assert.ok(buttons.length >= 1, 'Expected FilterCardButton elements in DockRemodelSuperTypeBar')
      for (const { node } of buttons) {
        assert.equal(node.props.compact, undefined, 'DockRemodelSuperTypeBar must not pass compact')
        assert.equal(node.props.$compact, undefined, 'DockRemodelSuperTypeBar must not pass $compact')
      }
    })

    it('C2.4: PlanCardHeader min-height 46px, TopBar min-height 44px & .bp6-tab 14px/40px', () => {
      const uiStyles = loadDist('utils/components/ui-styles.js')
      assert.ok(hasDeclaration(extractOwnDeclarations(getStyledCss(uiStyles.PlanCardHeader)), 'min-height', '46px'))

      const topBarCss = getStyledCss(uiStyles.TopBar)
      assert.ok(hasDeclaration(extractOwnDeclarations(topBarCss), 'min-height', '44px'))
      const tabBlocks = extractCssBlocks(topBarCss, '.bp6-tab')
      const tabRule = tabBlocks.find(b => b.header === '.bp6-tab' || b.header.endsWith(' .bp6-tab'))
      assert.ok(tabRule, `TopBar CSS must style .bp6-tab, got:\n${topBarCss}`)
      const tabOwn = extractOwnDeclarations(tabRule.body)
      assert.ok(hasDeclaration(tabOwn, 'font-size', '14px'))
      assert.ok(hasDeclaration(tabOwn, 'line-height', '40px'))
    })
  })

  // -------------------------------------------------------------------------
  // Section 3: Bidirectional @container layout & zero @media
  // -------------------------------------------------------------------------

  describe('C3.1–C3.5 Container queries and zero @media', () => {
    it('C3.1: zero @media rules in CSS files, ui-styles, ship-avatar-banner, and dist/**/*.js', () => {
      assert.equal(/@media\b/i.test(assetsCss), false, 'assets/main.css must not contain @media')
      assert.equal(/@media\b/i.test(distCss), false, 'dist/assets/main.css must not contain @media')

      styledRegistry.clear()
      loadDist('utils/components/ui-styles.js')
      loadDist('utils/components/ship-avatar-banner.js')
      for (const comp of styledRegistry) {
        assert.equal(/@media\b/i.test(getStyledCss(comp)), false, `${comp.displayName} must not contain @media`)
      }
      for (const file of getAllDistJsFiles()) {
        const rel = path.relative(DIST_DIR, file)
        const src = fs.readFileSync(file, 'utf8')
        assert.equal(/@media\b/i.test(src), false, `${rel} must not contain @media`)
      }
    })

    it('C3.2: .lp-dialog:not(.lp-alert) has inline-size containment while every .lp-alert selector is excluded', () => {
      for (const [label, css] of [['assets/main.css', assetsCss], ['dist/assets/main.css', distCss]]) {
        const dialogBlock = findRuleBody(css, '.lp-dialog:not(.lp-alert)')
        assert.ok(dialogBlock, `${label}: missing .lp-dialog:not(.lp-alert) rule`)
        const dialogOwn = extractOwnDeclarations(dialogBlock)
        assert.ok(hasDeclaration(dialogOwn, 'container-type', 'inline-size'))
        assert.ok(hasDeclaration(dialogOwn, 'container-name', 'lp'))

        // P2-4: Split comma-separated selectors so ".lp-dialog.lp-alert, .lp-dialog:not(.lp-alert)" cannot slip past
        const allDialogBlocks = extractCssBlocks(css, '.lp-dialog')
        for (const b of allDialogBlocks) {
          if (hasDeclaration(extractOwnDeclarations(b.body), 'container-type', /inline-size/i)) {
            for (const sel of b.header.split(',').map(s => normalizeWs(s))) {
              if (sel.includes('.lp-dialog')) {
                assert.ok(
                  sel.includes(':not(.lp-alert)'),
                  `${label}: individual selector "${sel}" with inline-size containment must exclude .lp-alert`
                )
              }
            }
          }
        }
        const alertBlocks = extractCssBlocks(css, '.lp-alert')
        for (const b of alertBlocks) {
          for (const sel of b.header.split(',').map(s => normalizeWs(s))) {
            if (sel.includes('.lp-alert') && !sel.includes(':not(.lp-alert)')) {
              assert.equal(
                hasDeclaration(extractOwnDeclarations(b.body), 'container-type', /inline-size/i),
                false,
                `${label}: .lp-alert selector "${sel}" must NOT have inline-size containment`
              )
            }
          }
        }
      }
    })

    it('C3.3: PlanCard & PlanCardGrid container rules and usage across PlanList / RemodelCosts / FarmingPlanList', () => {
      const uiStyles = loadDist('utils/components/ui-styles.js')
      const fixtures = createBaseFixtures()

      const planCardBlock = findRuleBody(getStyledCss(uiStyles.PlanCard), '&&')
      assert.ok(planCardBlock, 'PlanCard must declare && { ... } specificity wrapper')
      const planCardOwn = extractOwnDeclarations(planCardBlock)
      assert.ok(hasDeclaration(planCardOwn, 'container-type', 'inline-size'))
      assert.ok(hasDeclaration(planCardOwn, 'container-name', 'lp-card'))

      const gridCss = getStyledCss(uiStyles.PlanCardGrid)
      const gridOwn = extractOwnDeclarations(gridCss)
      assert.ok(/minmax\(\s*0\s*,\s*1fr\s*\)/.test(gridOwn), 'PlanCardGrid default track must be minmax(0, 1fr)')
      assert.ok(hasDeclaration(gridOwn, 'gap', '10px'))
      assert.ok(hasDeclaration(gridOwn, 'align-items', 'start'))

      // P2-2: Assert margin-bottom: 0 !important specifically inside the nested > * block
      const directChildBlock = extractCssBlocks(gridCss, '> *').find(b => b.header.endsWith('> *') || b.header === '> *')
      assert.ok(directChildBlock, `PlanCardGrid must declare nested "> *" rule, got:\n${gridCss}`)
      assert.ok(
        hasDeclaration(extractOwnDeclarations(directChildBlock.body), 'margin-bottom', /^0\s*!important$/i),
        `PlanCardGrid "> *" block must set margin-bottom: 0 !important, got: ${directChildBlock.body}`
      )

      const twoCol = findAtRuleBody(gridCss, '@container lp (min-width: 1040px)')
      assert.ok(twoCol, `PlanCardGrid must have @container lp (min-width: 1040px), got:\n${gridCss}`)
      assert.ok(/repeat\(\s*2\s*,\s*minmax\(\s*0\s*,\s*1fr\s*\)\s*\)/.test(twoCol.body), 'PlanCardGrid >=1040px must be repeat(2, minmax(0, 1fr))')

      const doubleGridCss = getStyledCss(uiStyles.PlanCardGrid, { $columns: 'double' })
      assert.ok(findAtRuleBody(doubleGridCss, '@container lp (min-width: 1040px)'), 'PlanCardGrid $columns="double" must include 2-column @container rule')

      const singleGridCss = getStyledCss(uiStyles.PlanCardGrid, { $columns: 'single' })
      assert.ok(/minmax\(\s*0\s*,\s*1fr\s*\)/.test(extractOwnDeclarations(singleGridCss)), 'PlanCardGrid $columns="single" must keep single-column track')
      assert.ok(extractCssBlocks(singleGridCss, '> *').length >= 1, 'PlanCardGrid $columns="single" must keep > * rule')
      assert.equal(findAtRuleBody(singleGridCss, '@container lp (min-width: 1040px)'), null, 'PlanCardGrid $columns="single" must omit 2-column @container rule')

      // P2-10: PlanList non-empty renders cards INSIDE PlanCardGrid
      const PlanList = unwrapComponent(loadDist('utils/components/plan-list.js'))
      const PlanItem = unwrapComponent(loadDist('utils/components/plan-item.js'), 'PlanItem')
      const { tree: nonEmptyTree } = renderComponent(PlanList, {
        allPlans: [fixtures.singlePlanDetail],
        activePlans: [fixtures.singlePlanDetail],
        completedPlans: [],
        $ships: fixtures.$ships,
        resources: fixtures.resources,
        useitems: fixtures.useitems,
        equips: fixtures.equips,
        $equips: fixtures.$equips,
      })
      const plGrids = findAll(nonEmptyTree, n => n.type === uiStyles.PlanCardGrid)
      assert.equal(plGrids.length, 1, 'PlanList non-empty branch must render 1 PlanCardGrid')
      assert.equal(plGrids[0].node.props.$columns, 'double', 'PlanList must default PlanCardGrid $columns to "double"')

      const { tree: singlePlanListTree } = renderComponent(PlanList, {
        allPlans: [fixtures.singlePlanDetail],
        activePlans: [fixtures.singlePlanDetail],
        completedPlans: [],
        $ships: fixtures.$ships,
        resources: fixtures.resources,
        useitems: fixtures.useitems,
        equips: fixtures.equips,
        $equips: fixtures.$equips,
        planColumns: 'single',
      })
      const singlePlGrids = findAll(singlePlanListTree, n => n.type === uiStyles.PlanCardGrid)
      assert.equal(singlePlGrids[0].node.props.$columns, 'single', 'PlanList must forward planColumns="single" to PlanCardGrid')
      const cardsInsideGrid = findAll(plGrids[0].node, n => (n.type?._inner || n.type) === PlanItem)
      assert.ok(cardsInsideGrid.length >= 1, 'PlanList plan cards must be descendants inside PlanCardGrid')

      // PlanList empty branch renders NonIdealState outside PlanCardGrid
      const { tree: emptyTree } = renderComponent(PlanList, {
        allPlans: [],
        activePlans: [],
        completedPlans: [],
        $ships: fixtures.$ships,
        resources: fixtures.resources,
        useitems: fixtures.useitems,
        equips: fixtures.equips,
        $equips: fixtures.$equips,
      })
      assert.equal(findAll(emptyTree, n => n.type === uiStyles.PlanCardGrid).length, 0, 'PlanList empty state must not wrap NonIdealState in PlanCardGrid')
      assert.ok(findAll(emptyTree, n => n.type === 'NonIdealState').length >= 1, 'PlanList empty state must render NonIdealState')

      // P1-3: RemodelCosts top total SectionCard outside PlanCardGrid; per-ship cards inside without marginBottom: 8
      const RemodelCosts = unwrapComponent(loadDist('utils/components/remodel-costs.js'))
      const { tree: rcTree } = renderComponent(RemodelCosts, {
        hasActivePlans: true,
        planCosts: fixtures.remodelPlanCosts,
        totalCost: fixtures.remodelPlanCosts[0].totalCost,
        hasAnyCost: true,
        resources: fixtures.resources,
        useitems: fixtures.useitems,
        equips: fixtures.equips,
        $equips: fixtures.$equips,
      })
      const rcGrids = findAll(rcTree, n => n.type === uiStyles.PlanCardGrid)
      assert.equal(rcGrids.length, 1, 'RemodelCosts must wrap per-ship cards in exactly 1 PlanCardGrid')
      assert.equal(rcGrids[0].node.props.$columns, 'double', 'RemodelCosts must default PlanCardGrid $columns to "double"')

      const { tree: singleRcTree } = renderComponent(RemodelCosts, {
        hasActivePlans: true,
        planCosts: fixtures.remodelPlanCosts,
        totalCost: fixtures.remodelPlanCosts[0].totalCost,
        hasAnyCost: true,
        resources: fixtures.resources,
        useitems: fixtures.useitems,
        equips: fixtures.equips,
        $equips: fixtures.$equips,
        planColumns: 'single',
      })
      assert.equal(findAll(singleRcTree, n => n.type === uiStyles.PlanCardGrid)[0].node.props.$columns, 'single', 'RemodelCosts must forward planColumns="single" to PlanCardGrid')
      const allRcSections = findAll(rcTree, n => n.type === uiStyles.SectionCard)
      const gridRcSections = findAll(rcGrids[0].node, n => n.type === uiStyles.SectionCard)
      assert.ok(allRcSections.length > gridRcSections.length, 'RemodelCosts top summary SectionCard must remain outside PlanCardGrid')
      assert.ok(gridRcSections.length >= 1, 'RemodelCosts per-ship SectionCards must be inside PlanCardGrid')
      for (const { node: card } of gridRcSections) {
        assert.notEqual(card.props?.style?.marginBottom, 8, 'RemodelCosts cards inside PlanCardGrid must not keep inline marginBottom: 8')
      }

      // FarmingPlanList stays single-column (no PlanCardGrid)
      const FarmingPlanList = unwrapComponent(loadDist('utils/components/farming-plan-list.js'))
      const { tree: fpTree } = renderComponent(FarmingPlanList, {
        plans: [fixtures.farmingPlanDetail],
        showShipAvatar: true,
        onEdit: () => {},
        onDelete: () => {},
      })
      assert.equal(findAll(fpTree, n => n.type === uiStyles.PlanCardGrid).length, 0, 'FarmingPlanList must stay single-column without PlanCardGrid')
    })

    it('C3.3: PlanSettings renders Single/Two Columns toggle without size="small", saves, and resets', () => {
      const saved = []
      const PlanSettings = unwrapComponent(loadDist('utils/components/plan-settings.js'))
      const { instance, tree } = renderComponent(PlanSettings, {
        settings: {
          defaultRank: 0,
          defaultIsFlagship: true,
          defaultIsMVP: false,
          showShipAvatar: true,
          planColumns: 'double',
        },
        onSave: s => saved.push(s),
        plans: {},
        personalStats: {},
        orphanInfo: { dockLoaded: false, orphanPlans: [] },
      })

      const getButtonText = (btn) => getChildren(btn).filter(c => typeof c === 'string').join('')
      const buttons = findAll(expandTree(tree), n => n.type === 'Button').map(x => x.node)
      const singleBtn = buttons.find(b => getButtonText(b) === 'Single Column')
      const doubleBtn = buttons.find(b => getButtonText(b) === 'Two Columns')
      assert.ok(singleBtn, 'PlanSettings must render Single Column button')
      assert.ok(doubleBtn, 'PlanSettings must render Two Columns button')
      assert.equal(singleBtn.props.size, undefined, 'Single Column button must not use size="small"')
      assert.equal(doubleBtn.props.size, undefined, 'Two Columns button must not use size="small"')
      assert.equal(doubleBtn.props.active, true)
      assert.equal(singleBtn.props.active, false)

      // Toggle to single and save
      singleBtn.props.onClick()
      assert.equal(instance.state.planColumns, 'single')
      instance.handleSave()
      assert.equal(saved[saved.length - 1].planColumns, 'single')

      // Reset returns to double
      instance.handleReset()
      assert.equal(instance.state.planColumns, 'double')
      instance.componentWillUnmount()
    })

    it('C3.4: DockShipGrid, ResourceGrid, SyncGrid & inline grids use min(100%, ...)', () => {
      const uiStyles = loadDist('utils/components/ui-styles.js')
      const fixtures = createBaseFixtures()

      const dockOwn = extractOwnDeclarations(getStyledCss(uiStyles.DockShipGrid))
      assert.ok(/repeat\(\s*auto-fill\s*,\s*minmax\(\s*min\(\s*100%\s*,\s*300px\s*\)\s*,\s*1fr\s*\)\s*\)/.test(dockOwn), `DockShipGrid track mismatch:\n${dockOwn}`)
      assert.ok(hasDeclaration(dockOwn, 'gap', '10px'))

      const resOwn = extractOwnDeclarations(getStyledCss(uiStyles.ResourceGrid))
      assert.ok(/minmax\(\s*min\(\s*100%\s*,\s*150px\s*\)\s*,\s*1fr\s*\)/.test(resOwn), `ResourceGrid track mismatch:\n${resOwn}`)

      // P1-1: SyncGrid must strictly declare grid-template-columns: 1fr (NOT substring /1fr/)
      const syncCss = getStyledCss(uiStyles.SyncGrid)
      const syncRule = findAtRuleBody(syncCss, '@container lp (max-width: 600px)')
      assert.ok(syncRule, `SyncGrid must declare @container lp (max-width: 600px), got:\n${syncCss}`)
      assert.ok(
        hasDeclaration(extractOwnDeclarations(syncRule.body), 'grid-template-columns', '1fr'),
        `SyncGrid <=600px must declare grid-template-columns: 1fr, got:\n${syncRule.body}`
      )

      for (const gridName of ['DockShipGrid', 'ResourceGrid', 'SyncGrid', 'PlanCardGrid']) {
        const css = getStyledCss(uiStyles[gridName])
        for (const bad of [/minmax\(\s*260px\s*,\s*1fr\s*\)/, /minmax\(\s*150px\s*,\s*1fr\s*\)/, /minmax\(\s*170px\s*,\s*1fr\s*\)/, /minmax\(\s*200px\s*,\s*1fr\s*\)/]) {
          assert.equal(bad.test(css), false, `${gridName} must not contain fixed track ${bad}`)
        }
      }

      // P2-7: Expand trees and assert non-empty gridNodes for each target
      const inlineTargets = [
        ['PlanForm', unwrapComponent(loadDist('utils/components/plan-form.js')), {
          show: true,
          planType: 'normal',
          ships: fixtures.shipsById,
          $ships: fixtures.$ships,
          $shipTypes: fixtures.$shipTypes,
          $equips: fixtures.$equips,
          onClose: () => {},
          onSave: () => {},
        }, { shipId: 1001, startLevel: 15, targetLevel: 70 }],
        ['PlanSettings', unwrapComponent(loadDist('utils/components/plan-settings.js')), {
          settings: { defaultMap: '7-1', battleStats: fixtures.battleStats },
          personalStats: { '7-1': { count: 40, average: 5600 } },
          mapExp: fixtures.mapExp,
          customMaps: fixtures.customMaps,
        }, undefined],
        ['DockRemodelFilterPopover', unwrapComponent(loadDist('utils/components/dock-remodel-filter.js'), 'DockRemodelFilterPopover'), {
          $shipTypes: fixtures.$shipTypes,
          selectedStypes: [],
          fleetFilter: 'all',
          planFilter: 'all',
          materialFilter: 'all',
          lockedFilter: 'all',
          showConvertible: true,
          convertibleCount: 0,
          activeAdvancedFilterCount: 0,
          onStypesChange: () => {},
          onFleetFilterChange: () => {},
          onPlanFilterChange: () => {},
          onMaterialFilterChange: () => {},
          onLockedFilterChange: () => {},
          onShowConvertibleChange: () => {},
          onResetAll: () => {},
        }, undefined],
      ]
      for (const [name, comp, props, state] of inlineTargets) {
        const { tree } = renderComponent(comp, props, state)
        const expanded = expandTree(tree)
        const gridNodes = findAll(expanded, n => typeof n.props?.style?.gridTemplateColumns === 'string')
        assert.ok(gridNodes.length >= 1, `${name} should contain at least 1 inline gridTemplateColumns for non-vacuous check`)
        for (const { node } of gridNodes) {
          const gtc = node.props.style.gridTemplateColumns
          if (gtc.includes('minmax(')) {
            assert.ok(
              gtc.includes('min(100%,'),
              `${name} inline gridTemplateColumns must guard minmax with min(100%, ...), got: ${gtc}`
            )
          }
          for (const bad of ['minmax(260px, 1fr)', 'minmax(150px, 1fr)', 'minmax(170px, 1fr)', 'minmax(200px, 1fr)']) {
            assert.equal(gtc.includes(bad), false, `${name} must not contain "${bad}"`)
          }
        }
      }
    })

    it('C3.5: ShipAvatarBanner HeaderBannerFrame & MiniFrame container queries, align-self, Avatar heights', () => {
      const { ShipAvatarBanner } = loadDist('utils/components/ship-avatar-banner.js')

      const { tree: cardRaw } = renderComponent(ShipAvatarBanner, {
        shipMasterId: 1,
        enabled: true,
        variant: 'card',
        AvatarComponent: 'Avatar',
      })
      const cardTree = expandTree(cardRaw)
      assert.ok(cardTree && cardTree.type && cardTree.type._isStyled, 'card variant frame should be a styled component')
      const cardCss = getStyledCss(cardTree.type, cardTree.props)
      assert.ok(hasDeclaration(extractOwnDeclarations(cardCss), 'align-self', 'flex-start'), `HeaderBannerFrame must declare align-self: flex-start, got:\n${cardCss}`)
      assert.ok(findAtRuleBody(cardCss, '@container lp-card (max-width: 520px)'), `HeaderBannerFrame must use @container lp-card (max-width: 520px), got:\n${cardCss}`)
      assert.equal(cardTree.props['aria-hidden'], 'true', 'card frame must preserve aria-hidden="true"')
      assert.equal(cardTree.props.$variant, 'card', 'card frame must preserve $variant="card"')
      const cardAvatars = findAll(cardTree, n => n.type === 'Avatar')
      assert.ok(cardAvatars.length === 1 && cardAvatars[0].node.props.height === 46, 'card variant must pass height: 46 to Avatar')

      const { tree: miniRaw } = renderComponent(ShipAvatarBanner, {
        shipMasterId: 1,
        enabled: true,
        variant: 'mini',
        AvatarComponent: 'Avatar',
      })
      const miniTree = expandTree(miniRaw)
      assert.ok(miniTree && miniTree.type && miniTree.type._isStyled, 'mini variant frame should be a styled component')
      const miniCss = getStyledCss(miniTree.type, miniTree.props)
      assert.ok(findAtRuleBody(miniCss, '@container lp (max-width: 620px)'), `MiniFrame must use @container lp (max-width: 620px), got:\n${miniCss}`)
      assert.equal(miniTree.props['aria-hidden'], 'true', 'mini frame must preserve aria-hidden="true"')
      assert.equal(miniTree.props.$variant, 'mini', 'mini frame must preserve $variant="mini"')
      const miniAvatars = findAll(miniTree, n => n.type === 'Avatar')
      assert.ok(miniAvatars.length === 1 && miniAvatars[0].node.props.height === 26, 'mini variant must pass height: 26 to Avatar')
    })
  })

  // -------------------------------------------------------------------------
  // Section 4: Farming compact reading chain & 2-line wrap
  // -------------------------------------------------------------------------

  describe('C4.1–C4.4 Farming grid primitives & row/header structure', () => {
    it('C4.1: FarmingHideSm removed, new Farming* primitives exported', () => {
      const uiStyles = loadDist('utils/components/ui-styles.js')
      assert.equal('FarmingHideSm' in uiStyles, false, 'ui-styles must no longer export FarmingHideSm')
      assert.ok(uiStyles.FarmingGrid, 'must export FarmingGrid')
      assert.ok(uiStyles.FarmingHeaderGrid, 'must export FarmingHeaderGrid')
      assert.ok(uiStyles.FarmingDetailGroup, 'must export FarmingDetailGroup')
      assert.ok(uiStyles.FarmingMobileLabel, 'must export FarmingMobileLabel')

      for (const file of getAllDistJsFiles()) {
        const src = fs.readFileSync(file, 'utf8')
        assert.equal(src.includes('FarmingHideSm'), false, `${path.relative(DIST_DIR, file)} must not reference FarmingHideSm`)
      }
    })

    it('C4.2: FarmingGrid / FarmingHeaderGrid / FarmingDetailGroup / FarmingMobileLabel CSS contracts', () => {
      const uiStyles = loadDist('utils/components/ui-styles.js')

      const fgCss = getStyledCss(uiStyles.FarmingGrid)
      const fgOwn = extractOwnDeclarations(fgCss)
      assert.ok(
        /58px\s+minmax\(\s*110px\s*,\s*1fr\s*\)\s+54px\s+minmax\(\s*86px\s*,\s*110px\s*\)\s+minmax\(\s*160px\s*,\s*220px\s*\)/.test(fgOwn),
        `FarmingGrid wide 5-col template mismatch:\n${fgOwn}`
      )
      assert.ok(hasDeclaration(fgOwn, 'gap', '8px 10px'))
      assert.ok(hasDeclaration(fgOwn, 'font-size', '14px'))
      const fgNarrow = findAtRuleBody(fgCss, '@container lp (max-width: 600px)')
      assert.ok(fgNarrow, 'FarmingGrid must declare @container lp (max-width: 600px)')
      assert.ok(/56px\s+minmax\(\s*0\s*,\s*1fr\s*\)\s+54px/.test(extractOwnDeclarations(fgNarrow.body)), `FarmingGrid narrow 3-col template mismatch:\n${fgNarrow.body}`)

      // P2-5: Strictly assert display: none on FarmingHeaderGrid's OWN rule (no fallback to inherited fgCss)
      const fhgCss = getStyledCss(uiStyles.FarmingHeaderGrid)
      const fhgOwn = fhgCss.slice(fgCss.length)
      const fhgNarrow = findAtRuleBody(fhgOwn, '@container lp (max-width: 600px)')
      assert.ok(
        fhgNarrow && hasDeclaration(extractOwnDeclarations(fhgNarrow.body), 'display', 'none'),
        `FarmingHeaderGrid own CSS must hide at max-width: 600px, got:\n${fhgOwn}`
      )

      const fdgCss = getStyledCss(uiStyles.FarmingDetailGroup)
      assert.ok(hasDeclaration(extractOwnDeclarations(fdgCss), 'display', 'contents'), 'FarmingDetailGroup default must be display: contents')
      const fdgNarrow = findAtRuleBody(fdgCss, '@container lp (max-width: 600px)')
      assert.ok(fdgNarrow, 'FarmingDetailGroup must declare @container lp (max-width: 600px)')
      const fdgNarrowOwn = extractOwnDeclarations(fdgNarrow.body)
      assert.ok(hasDeclaration(fdgNarrowOwn, 'grid-column', '1 / -1'))
      assert.ok(hasDeclaration(fdgNarrowOwn, 'display', 'flex'))
      assert.ok(hasDeclaration(fdgNarrowOwn, 'flex-wrap', 'wrap'))
      assert.ok(hasDeclaration(fdgNarrowOwn, 'align-items', 'center'))
      assert.ok(hasDeclaration(fdgNarrowOwn, 'gap', '6px 10px'))

      const fmlCss = getStyledCss(uiStyles.FarmingMobileLabel)
      assert.ok(hasDeclaration(extractOwnDeclarations(fmlCss), 'display', 'none'), 'FarmingMobileLabel default must be display: none')
      const fmlNarrow = findAtRuleBody(fmlCss, '@container lp (max-width: 600px)')
      assert.ok(fmlNarrow && hasDeclaration(extractOwnDeclarations(fmlNarrow.body), 'display', 'inline'), 'FarmingMobileLabel must be display: inline at max-width: 600px')
    })

    it('C4.3 & C4.4: FarmingPlanItem / FarmingHeaderRow / FarmingInstanceRow structure & C1.5 muted/500', () => {
      const uiStyles = loadDist('utils/components/ui-styles.js')
      const planItemMod = loadDist('utils/components/plan-item.js')
      const fixtures = createBaseFixtures()
      const FarmingPlanItem = unwrapComponent(planItemMod, 'FarmingPlanItem')

      const { tree } = renderComponent(FarmingPlanItem, {
        planDetail: fixtures.farmingPlanDetail,
        showShipAvatar: true,
        onEdit: () => {},
        onDelete: () => {},
      })
      const expanded = expandTree(tree)

      // C4.4: FarmingHeaderRow root is FarmingHeaderGrid with 5 direct <span> children
      const headers = findAll(expanded, n => n.type === uiStyles.FarmingHeaderGrid)
      assert.ok(headers.length >= 1, 'Expected at least 1 FarmingHeaderGrid in FarmingPlanItem')
      for (const { node: header } of headers) {
        const directChildren = getChildren(header)
        assert.equal(directChildren.length, 5, `FarmingHeaderGrid must have 5 direct span children, got ${directChildren.length}`)
        assert.ok(directChildren.every(c => c.type === 'span'), 'All 5 FarmingHeaderGrid children must be <span>')
        assert.equal(findAll(header, n => n.type === uiStyles.FarmingDetailGroup).length, 0, 'Header must not use FarmingDetailGroup')
      }

      // C4.3: Each FarmingInstanceRow (FarmingGrid) has EXACTLY 1 FarmingDetailGroup wrapping 2 children
      const instanceRows = findAll(expanded, n => n.type === uiStyles.FarmingGrid)
      assert.ok(instanceRows.length >= 1, 'Expected at least 1 FarmingInstanceRow (FarmingGrid) in FarmingPlanItem')
      for (const { node: row } of instanceRows) {
        const groups = findAll(row, n => n.type === uiStyles.FarmingDetailGroup)
        assert.equal(groups.length, 1, `Each FarmingInstanceRow must contain EXACTLY 1 FarmingDetailGroup, got ${groups.length}`)
        const group = groups[0].node
        assert.equal(group.props.role, undefined, 'FarmingDetailGroup must not set role')
        assert.equal(group.props.tabIndex, undefined, 'FarmingDetailGroup must not set tabIndex')
        assert.equal(group.props['aria-label'], undefined, 'FarmingDetailGroup must not set aria-label')

        const groupKids = getChildren(group)
        assert.equal(groupKids.length, 2, `FarmingDetailGroup must wrap exactly 2 children (EXP span + Maps container), got ${groupKids.length}`)

        const [expSpan, mapsWrap] = groupKids
        assert.equal(expSpan.type, 'span', 'First child of FarmingDetailGroup must be a <span>')
        assert.equal(expSpan.props?.style?.whiteSpace, 'nowrap', 'EXP span must have whiteSpace: "nowrap"')
        const labelsInsideExp = findAll(expSpan, n => n.type === uiStyles.FarmingMobileLabel)
        assert.equal(labelsInsideExp.length, 1, 'FarmingMobileLabel must live inside the nowrap EXP span, not as a sibling flex item')
        assert.ok(/EXP/i.test(collectText(expSpan)) && /[\d,]/.test(collectText(expSpan)), 'EXP label and value must share the same nowrap span')

        assert.equal(mapsWrap.props?.style?.flexWrap, 'wrap', 'Maps container must have flexWrap: "wrap"')
        assert.equal(mapsWrap.props?.style?.minWidth, 0, 'Maps container must have minWidth: 0')
        assert.equal(mapsWrap.props?.style?.maxWidth, '100%', 'Maps container must have maxWidth: "100%"')

        // P2-6: Assert BOTH the % node AND the EXP node separately have color: var(--lp-text-muted) and fontWeight: 500
        const pctNode = findAll(row, n => n.type === 'span' && collectText(n).includes('%'))
        assert.equal(pctNode.length, 1, 'FarmingInstanceRow must have 1 percentage <span>')
        assert.equal(pctNode[0].node.props?.style?.color, 'var(--lp-text-muted)', 'Percentage span must use var(--lp-text-muted)')
        assert.equal(pctNode[0].node.props?.style?.fontWeight, 500, 'Percentage span must use fontWeight: 500')
        assert.equal(expSpan.props?.style?.color, 'var(--lp-text-muted)', 'EXP span must use var(--lp-text-muted)')
        assert.equal(expSpan.props?.style?.fontWeight, 500, 'EXP span must use fontWeight: 500')
      }
    })
  })

  // -------------------------------------------------------------------------
  // Section 5: TopBar, TableWrap, Portal classes & overflow guards
  // -------------------------------------------------------------------------

  describe('C5.1–C5.7 TopBar, TableWrap, Portal classes & overflow guards', () => {
    it('C5.1 & C5.2: TopBar className, titlebar avoidance, Tabs horizontal scroll & visible WebKit scrollbar', () => {
      const uiStyles = loadDist('utils/components/ui-styles.js')

      const topBarCss = getStyledCss(uiStyles.TopBar)
      assert.ok(hasDeclaration(extractOwnDeclarations(topBarCss), 'padding', '0 14px'))

      const tabsRule = extractCssBlocks(topBarCss, '.bp6-tabs').find(b => b.header === '.bp6-tabs' || b.header.endsWith(' .bp6-tabs'))
      assert.ok(tabsRule, `Missing .bp6-tabs rule in TopBar:\n${topBarCss}`)
      const tabsOwn = extractOwnDeclarations(tabsRule.body)
      assert.ok(hasDeclaration(tabsOwn, 'flex', '1 1 0'))
      assert.ok(hasDeclaration(tabsOwn, 'min-width', '0'))
      assert.ok(hasDeclaration(tabsOwn, 'overflow-x', 'auto'))
      assert.ok(hasDeclaration(tabsOwn, 'overflow-y', 'hidden'))

      const tabListRule = extractCssBlocks(topBarCss, '.bp6-tab-list').find(b => b.header.includes('.bp6-tabs > .bp6-tab-list'))
      assert.ok(tabListRule, `Missing .bp6-tabs > .bp6-tab-list rule in TopBar:\n${topBarCss}`)
      const tabListOwn = extractOwnDeclarations(tabListRule.body)
      assert.ok(hasDeclaration(tabListOwn, 'gap', '12px'))
      assert.ok(hasDeclaration(tabListOwn, 'padding-bottom', '4px'))

      // P2-3: Visible WebKit scrollbar checks (non-zero px width/height & non-transparent thumb)
      assertVisibleScrollbar(topBarCss, 'TopBar .bp6-tabs', '.bp6-tabs')

      for (const [label, css] of [['assets/main.css', assetsCss], ['dist/assets/main.css', distCss]]) {
        const winRule = findRuleBody(css, '#plugin-mountpoint:not(:has(#electron-app-title-bar)) #leveling-plan .lp-topbar')
        assert.ok(winRule && hasDeclaration(extractOwnDeclarations(winRule), 'padding-right', '40px'), `${label}: missing padding-right: 40px topbar avoidance`)
        const macRule = findRuleBody(css, 'body.darwin #plugin-mountpoint:not(:has(#electron-app-title-bar)) #leveling-plan:not(.lp-fullscreen) .lp-topbar')
        assert.ok(macRule && hasDeclaration(extractOwnDeclarations(macRule), 'padding-left', '78px'), `${label}: missing darwin non-fullscreen padding-left: 78px topbar avoidance`)
        assert.equal(/scrollbar-width|scrollbar-color/i.test(css), false, `${label}: must NOT use scrollbar-width or scrollbar-color`)
      }

      const LevelingPlanArea = unwrapComponent(loadDist('views/leveling-plan-area.js'), 'LevelingPlanArea')
      const { tree } = renderComponent(LevelingPlanArea, {
        plans: [],
        activePlansCount: 1,
        farmingPlansCount: 1,
        dockReadyCount: 1,
      })
      const topBars = findAll(tree, n => n.type === uiStyles.TopBar)
      assert.equal(topBars.length, 1, 'LevelingPlanArea must render 1 TopBar')
      assert.ok(String(topBars[0].node.props.className || '').split(/\s+/).includes('lp-topbar'), 'TopBar must have className="lp-topbar"')
    })

    it('C5.1: LevelingPlanArea toggles .lp-fullscreen on detached macOS BrowserWindow fullscreen events and cleans up listeners', () => {
      const originalPlatformDesc = Object.getOwnPropertyDescriptor(process, 'platform')
      const setPlatform = (value) => Object.defineProperty(process, 'platform', { value, configurable: true })

      const createMockWin = ({ url = 'file:///index-plugin.html?poi-plugin-leveling-plan', initialFs = false, destroyed = false } = {}) => {
        const listeners = new Map()
        return {
          listeners,
          isDestroyed: () => destroyed,
          isFullScreen: () => initialFs,
          isSimpleFullScreen: () => false,
          webContents: { getURL: () => url },
          on(evt, fn) {
            if (!listeners.has(evt)) listeners.set(evt, new Set())
            listeners.get(evt).add(fn)
          },
          removeListener(evt, fn) {
            if (listeners.has(evt)) listeners.get(evt).delete(fn)
          },
          emit(evt) {
            if (!listeners.has(evt)) return
            for (const fn of [...listeners.get(evt)]) fn()
          },
        }
      }

      try {
        setPlatform('darwin')
        const mockWin = createMockWin({ initialFs: true })
        mockModule('@electron/remote', { BrowserWindow: { getAllWindows: () => [mockWin] } })

        const LevelingPlanArea = unwrapComponent(loadDist('views/leveling-plan-area.js', { fresh: true }), 'LevelingPlanArea')
        const baseProps = { plans: {}, activePlansCount: 0, farmingPlansCount: 0, dockReadyCount: 0 }

        // Detached macOS window starting in fullscreen
        const inst = new LevelingPlanArea(baseProps)
        inst.setRootRef({ ownerDocument: { defaultView: { isWindowMode: true } } })
        inst.componentDidMount()
        assert.equal(inst.state.isFullScreen, true, 'should sync initial fullscreen state')
        let rootTree = inst.render()
        assert.equal(rootTree.props.id, 'leveling-plan')
        assert.equal(rootTree.props.className, 'lp-fullscreen')
        assert.equal(mockWin.listeners.get('enter-full-screen').size, 1)
        assert.equal(mockWin.listeners.get('leave-full-screen').size, 1)

        // Transition out and back into fullscreen
        mockWin.emit('leave-full-screen')
        assert.equal(inst.state.isFullScreen, false)
        rootTree = inst.render()
        assert.equal(rootTree.props.className, undefined)

        mockWin.emit('enter-full-screen')
        assert.equal(inst.state.isFullScreen, true)
        rootTree = inst.render()
        assert.equal(rootTree.props.className, 'lp-fullscreen')

        // Cleanup on unmount removes both listeners
        inst.componentWillUnmount()
        assert.equal(mockWin.listeners.get('enter-full-screen').size, 0)
        assert.equal(mockWin.listeners.get('leave-full-screen').size, 0)

        // Tabbed mode (isWindowMode: false) must NOT attach listeners
        const tabbedWin = createMockWin({ initialFs: true })
        mockModule('@electron/remote', { BrowserWindow: { getAllWindows: () => [tabbedWin] } })
        const tabbedInst = new LevelingPlanArea(baseProps)
        tabbedInst.setRootRef({ ownerDocument: { defaultView: { isWindowMode: false } } })
        tabbedInst.componentDidMount()
        assert.equal(tabbedInst.state.isFullScreen, false)
        assert.equal(tabbedWin.listeners.size, 0, 'tabbed mode must not attach BrowserWindow listeners')
        tabbedInst.componentWillUnmount()
      } finally {
        if (originalPlatformDesc) Object.defineProperty(process, 'platform', originalPlatformDesc)
      }
    })

    it('C5.3: TableWrap dual-axis scroll container, visible scrollbar, i18n aria-labels & real Import Preview', () => {
      const uiStyles = loadDist('utils/components/ui-styles.js')
      const fixtures = createBaseFixtures()
      const enUS = JSON.parse(fs.readFileSync(path.join(ROOT, 'i18n/en-US.json'), 'utf8'))

      const twCss = getStyledCss(uiStyles.TableWrap)
      const twOwn = extractOwnDeclarations(twCss)
      assert.ok(hasDeclaration(twOwn, 'width', '100%'))
      assert.ok(hasDeclaration(twOwn, 'max-width', '100%'))
      assert.ok(hasDeclaration(twOwn, 'overflow', 'auto'))
      assert.equal(/overflow-y\s*:\s*hidden/i.test(twCss), false, 'TableWrap must NOT set overflow-y: hidden')
      assert.ok(/table\.bp6-html-table[\s\S]*table-layout\s*:\s*auto/i.test(twCss), 'TableWrap must set table-layout: auto on table.bp6-html-table')
      assertVisibleScrollbar(twCss, 'TableWrap', '')

      // P2-9: Verify all 3 aria-label keys exist in i18n/en-US.json
      for (const key of ['Map Experience Overview', 'Clean Up Missing-Ship Plans', 'Import Preview']) {
        assert.ok(Object.prototype.hasOwnProperty.call(enUS, key), `i18n/en-US.json must contain TableWrap aria-label key "${key}"`)
      }

      // Check PlanSettings (contains Map Experience Overview @ 360 and Clean Up Missing-Ship Plans @ 220)
      const PlanSettings = unwrapComponent(loadDist('utils/components/plan-settings.js'))
      const { tree: psRaw } = renderComponent(PlanSettings, {
        settings: { defaultMap: '7-1', battleStats: fixtures.battleStats },
        personalStats: {
          '7-1': { count: 40, average: 5600 },
          '3-2': { count: 2, average: 3000 },
        },
        mapExp: fixtures.mapExp,
        customMaps: fixtures.customMaps,
      })
      const psTree = expandTree(psRaw)
      const psWraps = findAll(psTree, n => n.type === uiStyles.TableWrap)
      const byLabel = new Map(psWraps.map(({ node, parent }) => [node.props['aria-label'], { node, parent }]))
      for (const [label, maxH] of [['Map Experience Overview', 360], ['Clean Up Missing-Ship Plans', 220]]) {
        assert.ok(byLabel.has(label), `PlanSettings: missing TableWrap with aria-label="${label}" (found: ${[...byLabel.keys()].join(', ')})`)
        const { node: wrap, parent } = byLabel.get(label)
        assert.equal(wrap.props.role, 'region', `${label}: TableWrap must have role="region"`)
        assert.equal(wrap.props.tabIndex, 0, `${label}: TableWrap must have tabIndex={0}`)
        assert.equal(wrap.props?.style?.maxHeight, maxH, `${label}: TableWrap maxHeight must be ${maxH}`)
        assert.notEqual(parent?.props?.style?.overflowY, 'auto', `${label}: TableWrap parent must not duplicate overflowY: "auto"`)
        assert.ok(getChildren(wrap).some(c => c.type === 'HTMLTable'), `${label}: TableWrap must directly wrap <HTMLTable>`)
      }

      // P1-2: Real analyzeImportData path (NO stub fallback!) for PlanTransferDialog Import Preview @ 200
      const PlanTransferDialog = unwrapComponent(loadDist('utils/components/plan-transfer-dialog.js'))
      const realImportText = buildRealImportPayload(fixtures)
      const { tree: ptTree } = renderComponent(PlanTransferDialog, {
        isOpen: true,
        initialTab: 'import',
        plans: {},
        ourShips: fixtures.shipsById,
        $ships: fixtures.$ships,
        onClose: () => {},
      }, {
        activeTab: 'import',
        importText: realImportText,
      })
      const ptWraps = findAll(ptTree, n => n.type === uiStyles.TableWrap)
      assert.ok(ptWraps.length >= 1, 'PlanTransferDialog: expected real analyzeImportData path to render TableWrap')
      const importWrap = ptWraps.find(({ node }) => node.props['aria-label'] === 'Import Preview')
      assert.ok(importWrap, 'PlanTransferDialog: TableWrap must have aria-label="Import Preview"')
      assert.equal(importWrap.node.props.role, 'region')
      assert.equal(importWrap.node.props.tabIndex, 0)
      assert.equal(importWrap.node.props?.style?.maxHeight, 200)
      assert.notEqual(importWrap.parent?.props?.style?.overflowY, 'auto')
      assert.ok(getChildren(importWrap.node).some(c => c.type === 'HTMLTable'))
    })

    it('C5.4: .lp-nowrap rule exists and is not forced on mixed-text cells or multi-target targetLabel (real analyzeImportData)', () => {
      for (const [label, css] of [['assets/main.css', assetsCss], ['dist/assets/main.css', distCss]]) {
        const nw = findRuleBody(css, '#leveling-plan .lp-nowrap, .lp-dialog .lp-nowrap, .lp-popover .lp-nowrap')
        assert.ok(nw && hasDeclaration(extractOwnDeclarations(nw), 'white-space', 'nowrap'), `${label}: missing scoped .lp-nowrap rule`)
      }

      const fixtures = createBaseFixtures()
      const PlanSettings = unwrapComponent(loadDist('utils/components/plan-settings.js'))
      const { tree: settingsRaw } = renderComponent(PlanSettings, {
        settings: { defaultMap: '7-1', battleStats: fixtures.battleStats },
        personalStats: {
          '7-1': { count: 40, average: 5600 },
          '3-2': { count: 2, average: 3000 },
        },
        mapExp: fixtures.mapExp,
        customMaps: fixtures.customMaps,
      })
      const settingsTree = expandTree(settingsRaw)
      const badTdNowrap = findAll(settingsTree, n => {
        if (n.type !== 'td') return false
        const txt = collectText(n)
        const cls = String(n.props?.className || '')
        return (txt.includes('No personal data') || txt.includes('Samples Insufficient')) && cls.includes('lp-nowrap')
      })
      assert.deepEqual(badTdNowrap, [], 'Mixed-text <td> cells must NOT carry lp-nowrap')
      const mixedCells = findAll(settingsTree, n => n.type === 'td' && (collectText(n).includes('No personal data') || collectText(n).includes('Samples Insufficient')))
      assert.ok(mixedCells.length >= 1, 'Expected at least 1 mixed-text <td> cell to verify .lp-nowrap exclusion')

      // P1-2: Real analyzeImportData path (NO stub!) produces "Lv.70" (single -> lp-nowrap) and "Lv.30 / Lv.30" (multi -> NO lp-nowrap)
      const PlanTransferDialog = unwrapComponent(loadDist('utils/components/plan-transfer-dialog.js'))
      const realImportText = buildRealImportPayload(fixtures)
      const { tree: ptTree } = renderComponent(PlanTransferDialog, {
        isOpen: true,
        initialTab: 'import',
        plans: {},
        ourShips: fixtures.shipsById,
        $ships: fixtures.$ships,
        onClose: () => {},
      }, { activeTab: 'import', importText: realImportText })
      const singleSpan = findAll(ptTree, n => n.type === 'span' && collectText(n) === 'Lv.70' && String(n.props?.className || '').includes('lp-nowrap'))
      assert.equal(singleSpan.length, 1, 'Single-target targetLabel "Lv.70" without " / " must be wrapped in .lp-nowrap')
      const multiNowrap = findAll(ptTree, n => collectText(n).includes('Lv.30 / Lv.30') && String(n.props?.className || '').includes('lp-nowrap'))
      assert.deepEqual(multiNowrap, [], 'Multi-target targetLabel containing " / " must NOT carry .lp-nowrap')
      const multiCell = findAll(ptTree, n => n.type === 'td' && collectText(n).includes('Lv.30 / Lv.30'))
      assert.equal(multiCell.length, 1, 'Multi-target targetLabel cell must be rendered for non-vacuous negative check')
    })

    it('C5.5: Portal classNames, Alert exclusion from 640px, Tooltip inner override & all Tooltip branches', () => {
      for (const [label, css] of [['assets/main.css', assetsCss], ['dist/assets/main.css', distCss]]) {
        const menuRule = findRuleBody(css, '.lp-popover .bp6-menu')
        assert.ok(menuRule && hasDeclaration(extractOwnDeclarations(menuRule), 'min-width', '0'), `${label}: .lp-popover .bp6-menu must set min-width: 0`)

        const ttOuter = findRuleBody(css, '.lp-popover.lp-tooltip')
        assert.ok(ttOuter && hasDeclaration(extractOwnDeclarations(ttOuter), 'max-width', 'min(320px, calc(100vw - 24px))'), `${label}: .lp-popover.lp-tooltip must set max-width`)

        const ttInner = findRuleBody(css, '.lp-popover.lp-tooltip .bp6-popover-content')
        assert.ok(ttInner, `${label}: missing .lp-popover.lp-tooltip .bp6-popover-content rule`)
        const ttInnerOwn = extractOwnDeclarations(ttInner)
        assert.ok(hasDeclaration(ttInnerOwn, 'max-width', 'min(320px, calc(100vw - 24px))'))
        assert.ok(hasDeclaration(ttInnerOwn, 'white-space', 'normal'))
        assert.ok(hasDeclaration(ttInnerOwn, 'overflow-wrap', 'break-word'))
        assert.ok(hasDeclaration(ttInnerOwn, 'overflow', 'visible'))
      }

      const fixtures = createBaseFixtures()
      const dialogs = [
        ['PlanForm', unwrapComponent(loadDist('utils/components/plan-form.js')), {
          show: true,
          planType: 'farming',
          ships: fixtures.shipsById,
          $ships: fixtures.$ships,
          $shipTypes: fixtures.$shipTypes,
          $equips: fixtures.$equips,
          onClose: () => {},
          onSave: () => {},
        }],
        ['PlanTransferDialog', unwrapComponent(loadDist('utils/components/plan-transfer-dialog.js')), {
          isOpen: true,
          initialTab: 'export',
          plans: {},
          ourShips: fixtures.shipsById,
          $ships: fixtures.$ships,
          onClose: () => {},
        }],
        ['RemodelDetailDialog', unwrapComponent(loadDist('utils/components/remodel-detail-dialog.js')), {
          ship: fixtures.dockShips[0],
          resources: fixtures.resources,
          useitems: fixtures.useitems,
          equips: fixtures.equips,
          $equips: fixtures.$equips,
          showShipAvatar: true,
          onClose: () => {},
        }],
      ]
      for (const [name, comp, props] of dialogs) {
        const { tree } = renderComponent(comp, props)
        const hits = findAll(tree, n => n.type === 'Dialog')
        assert.ok(hits.length >= 1, `${name}: expected Dialog`)
        for (const { node } of hits) {
          assert.equal(node.props.className, 'lp-dialog', `${name}: Dialog must have className="lp-dialog"`)
          assert.equal(node.props.style?.width, '94vw', `${name}: Dialog style.width must be "94vw"`)
          assert.equal(node.props.style?.maxWidth, 640, `${name}: Dialog style.maxWidth must be 640`)
        }
      }

      // Alerts must have className="lp-dialog lp-alert" and NO 640px width
      const alertOwners = [
        ['LevelingPlanArea', unwrapComponent(loadDist('views/leveling-plan-area.js'), 'LevelingPlanArea'), {
          plans: [],
          activePlansCount: 1,
          farmingPlansCount: 1,
          dockReadyCount: 1,
        }],
        ['PlanSettings', unwrapComponent(loadDist('utils/components/plan-settings.js')), {
          settings: { defaultMap: '7-1', battleStats: fixtures.battleStats },
          personalStats: {},
          mapExp: fixtures.mapExp,
          customMaps: fixtures.customMaps,
        }],
      ]
      let totalAlerts = 0
      for (const [name, comp, props] of alertOwners) {
        const { tree } = renderComponent(comp, props)
        const alerts = findAll(tree, n => n.type === 'Alert')
        totalAlerts += alerts.length
        for (const { node } of alerts) {
          const classes = String(node.props.className || '').split(/\s+/)
          assert.ok(classes.includes('lp-dialog') && classes.includes('lp-alert'), `${name}: Alert must have className="lp-dialog lp-alert", got "${node.props.className}"`)
          assert.notEqual(node.props.style?.maxWidth, 640, `${name}: Alert must NOT have maxWidth: 640`)
          assert.notEqual(node.props.style?.width, 640, `${name}: Alert must NOT have width: 640`)
          assert.notEqual(node.props.style?.width, '640px', `${name}: Alert must NOT have width: 640px`)
        }
      }
      assert.equal(totalAlerts, 2, `Expected exactly 2 Alerts across LevelingPlanArea/PlanSettings, found ${totalAlerts}`)

      // Popovers (including DockRemodelFilterPopover)
      const { DockRemodelFilterPopover } = loadDist('utils/components/dock-remodel-filter.js')
      const { tree: filterTree } = renderComponent(DockRemodelFilterPopover, {
        $shipTypes: fixtures.$shipTypes,
        selectedStypes: [],
        fleetFilter: 'all',
        planFilter: 'all',
        materialFilter: 'all',
        lockedFilter: 'all',
        showConvertible: true,
        convertibleCount: 0,
        activeAdvancedFilterCount: 0,
        onStypesChange: () => {},
        onFleetFilterChange: () => {},
        onPlanFilterChange: () => {},
        onMaterialFilterChange: () => {},
        onLockedFilterChange: () => {},
        onShowConvertibleChange: () => {},
        onResetAll: () => {},
      })
      const filterPopovers = findAll(filterTree, n => n.type === 'Popover')
      assert.ok(filterPopovers.length >= 1, 'DockRemodelFilterPopover must render a Popover')
      for (const { node } of filterPopovers) {
        assert.equal(node.props.popoverClassName, 'lp-popover', 'DockRemodelFilterPopover must preserve popoverClassName="lp-popover"')
      }

      const MapSelector = unwrapComponent(loadDist('utils/components/map-selector.js'))
      const { tree: mapTree } = renderComponent(MapSelector, { value: ['7-1'], mapExp: fixtures.mapExp, customMaps: fixtures.customMaps, onChange: () => {} })
      for (const { node } of findAll(mapTree, n => n.type === 'Popover')) {
        assert.equal(node.props.popoverClassName, 'lp-popover', 'MapSelector Popover must have popoverClassName="lp-popover"')
      }

      const ShipSelector = unwrapComponent(loadDist('utils/components/ship-selector.js'))
      const { tree: shipTree } = renderComponent(ShipSelector, { ships: fixtures.shipsById, value: 1001, onChange: () => {} })
      for (const { node } of findAll(shipTree, n => n.type === 'Popover')) {
        assert.equal(node.props.popoverClassName, 'lp-popover', 'ShipSelector Popover must have popoverClassName="lp-popover"')
      }

      // P1-3 & P1-5: Tooltips across ALL branches (PlanItem active, PlanItem shipNotFound, FarmingPlanItem edit/delete, RemodelCosts delayed, DockRemodelList)
      const planItemMod = loadDist('utils/components/plan-item.js')
      const tooltipChecks = [
        ['PlanItem (active)', unwrapComponent(planItemMod, 'PlanItem'), {
          planDetail: fixtures.singlePlanDetail,
          $ships: fixtures.$ships,
          resources: fixtures.resources,
          useitems: fixtures.useitems,
          equips: fixtures.equips,
          $equips: fixtures.$equips,
        }, 1],
        ['PlanItem (shipNotFound)', unwrapComponent(planItemMod, 'PlanItem'), {
          planDetail: fixtures.missingPlanDetail,
          $ships: fixtures.$ships,
          resources: fixtures.resources,
          useitems: fixtures.useitems,
          equips: fixtures.equips,
          $equips: fixtures.$equips,
        }, 1],
        ['FarmingPlanItem (Edit/Delete)', unwrapComponent(planItemMod, 'FarmingPlanItem'), {
          planDetail: fixtures.farmingPlanDetail,
          showShipAvatar: true,
          onEdit: () => {},
          onDelete: () => {},
        }, 2],
        ['RemodelCosts (delayed remodel)', unwrapComponent(loadDist('utils/components/remodel-costs.js')), {
          hasActivePlans: true,
          planCosts: fixtures.remodelPlanCosts,
          totalCost: fixtures.remodelPlanCosts[0].totalCost,
          hasAnyCost: true,
          resources: fixtures.resources,
          useitems: fixtures.useitems,
          equips: fixtures.equips,
          $equips: fixtures.$equips,
        }, 1],
        ['DockRemodelList (Ready equip warning)', unwrapComponent(loadDist('utils/components/dock-remodel-list.js')), {
          ships: fixtures.dockShips,
          $shipTypes: fixtures.$shipTypes,
          prefs: fixtures.prefs,
          resources: fixtures.resources,
          useitems: fixtures.useitems,
          equips: fixtures.equips,
          $equips: fixtures.$equips,
          showShipAvatar: true,
        }, 1],
      ]
      for (const [name, comp, props, minCount] of tooltipChecks) {
        const { tree } = renderComponent(comp, props)
        const expanded = expandTree(tree)
        const tts = findAll(expanded, n => n.type === 'Tooltip')
        assert.ok(tts.length >= minCount, `${name}: expected >= ${minCount} Tooltip elements, got ${tts.length}`)
        for (const { node } of tts) {
          assert.equal(node.props.popoverClassName, 'lp-popover lp-tooltip', `${name}: Tooltip must have popoverClassName="lp-popover lp-tooltip"`)
        }
      }
    })

    it('C5.6: EquipShipSelector and PlanForm height/wrap overflow guards (incl. batch action row flexWrap)', () => {
      const fixtures = createBaseFixtures()
      const PlanForm = unwrapComponent(loadDist('utils/components/plan-form.js'))
      const { tree: pfTree } = renderComponent(PlanForm, {
        show: true,
        planType: 'farming',
        ships: fixtures.shipsById,
        $ships: fixtures.$ships,
        $shipTypes: fixtures.$shipTypes,
        $equips: fixtures.$equips,
        onClose: () => {},
        onSave: () => {},
      }, { selectionMode: 'equipment' })
      const clampBox = findAll(pfTree, n => n.props?.style?.height === 'clamp(340px, 50vh, 380px)' && n.props?.style?.overflowY === 'auto')
      assert.ok(clampBox.length >= 1, 'PlanForm EquipShipSelector wrapper must have height: clamp(340px, 50vh, 380px) and overflowY: auto')

      const EquipShipSelector = unwrapComponent(loadDist('utils/components/equip-ship-selector.js'))
      const { tree: essTree } = renderComponent(EquipShipSelector, {
        equipList: [
          {
            id: 101,
            name: '20.3cm No.3',
            iconId: 2,
            typeId: 2,
            typeName: 'Main Gun',
            ships: [
              { shipId: 1, name: 'Fubuki', level: 20, remodelLevel: 20, count: 1 },
            ],
          },
        ],
        $equipTypes: { 2: { api_id: 2, api_name: 'Main Gun' } },
        onChange: () => {},
      }, {
        search: '',
        selectedTypeIds: new Set(),
        expandedEquipIds: new Set([101]),
        targets: { 1: { shipId: 1, name: 'Fubuki', targetLevel: 20, sourceEquipName: '20.3cm No.3' } },
        batchLevel: 20,
      })
      assert.ok(findAll(essTree, n => n.props?.style?.maxHeight === 64).length >= 1, 'EquipShipSelector type grid must have maxHeight: 64')
      assert.ok(findAll(essTree, n => n.props?.style?.minHeight === 80).length >= 1, 'EquipShipSelector middle list must have minHeight: 80')
      assert.ok(findAll(essTree, n => n.props?.style?.minHeight === 36 && n.props?.style?.flexWrap === 'wrap').length >= 1, 'EquipShipSelector ship row must have minHeight: 36 and flexWrap: wrap')
      assert.ok(findAll(essTree, n => n.type === 'Checkbox' && n.props?.style?.flex === '1 1 120px' && n.props?.style?.minWidth === 0).length >= 1, 'EquipShipSelector ship Checkbox must have flex: "1 1 120px", minWidth: 0')
      assert.ok(findAll(essTree, n => n.props?.style?.width === 68).length >= 1, 'EquipShipSelector row level input must have width: 68')
      const batchInputWraps = findAll(essTree, n => n.props?.style?.width === 104)
      assert.ok(batchInputWraps.length >= 1, 'EquipShipSelector batch input must have width: 104')
      // P1-6: Batch action row containing the width: 104 wrapper must declare flexWrap: 'wrap'
      assert.equal(batchInputWraps[0].parent?.props?.style?.flexWrap, 'wrap', 'EquipShipSelector batch action row must declare flexWrap: "wrap"')
      assert.ok(findAll(essTree, n => n.props?.style?.maxHeight === 56 && n.props?.style?.overflowY === 'auto').length >= 1, 'EquipShipSelector selected tags area must have maxHeight: 56 and overflowY: auto')
    })

    it('C5.7: FilterPopoverBody, MapSelector, ShipSelector, ButtonGroup wrappers & flexWrap rows', () => {
      const uiStyles = loadDist('utils/components/ui-styles.js')
      const fixtures = createBaseFixtures()

      assert.ok(
        hasDeclaration(extractOwnDeclarations(getStyledCss(uiStyles.FilterPopoverBody)), 'max-width', 'calc(100vw - 32px)'),
        'FilterPopoverBody must declare max-width: calc(100vw - 32px)'
      )

      const MapSelector = unwrapComponent(loadDist('utils/components/map-selector.js'))
      const { tree: mapTree, instance: mapInst } = renderComponent(MapSelector, {
        value: ['7-1'],
        mapExp: fixtures.mapExp,
        customMaps: fixtures.customMaps,
        onChange: () => {},
      })
      const mapPopoverTree = mapInst && typeof mapInst.renderPopoverContent === 'function'
        ? mapInst.renderPopoverContent()
        : expandTree(mapTree)
      assert.ok(
        findAll(mapPopoverTree, n => n.props?.style?.minWidth === 'min(280px, calc(100vw - 32px))').length >= 1,
        'MapSelector popover must use minWidth: "min(280px, calc(100vw - 32px))"'
      )

      styledRegistry.clear()
      loadDist('utils/components/ship-selector.js')
      const shipListStyled = [...styledRegistry].find(c => /min\(\s*20em\s*,\s*calc\(\s*100vw\s*-\s*140px\s*\)\s*\)/.test(getStyledCss(c)))
      assert.ok(shipListStyled, 'ShipSelector ShipList must set width: min(20em, calc(100vw - 140px))')

      const dockTree = renderComponent(unwrapComponent(loadDist('utils/components/dock-remodel-list.js')), {
        ships: fixtures.dockShips,
        $shipTypes: fixtures.$shipTypes,
        prefs: fixtures.prefs,
        resources: fixtures.resources,
        useitems: fixtures.useitems,
        equips: fixtures.equips,
        $equips: fixtures.$equips,
        showShipAvatar: true,
      }).tree

      const transferExportTree = renderComponent(unwrapComponent(loadDist('utils/components/plan-transfer-dialog.js')), {
        isOpen: true,
        initialTab: 'export',
        plans: {},
        ourShips: fixtures.shipsById,
        $ships: fixtures.$ships,
        onClose: () => {},
      }, { activeTab: 'export' }).tree

      const transferImportTree = renderComponent(unwrapComponent(loadDist('utils/components/plan-transfer-dialog.js')), {
        isOpen: true,
        initialTab: 'import',
        plans: {},
        ourShips: fixtures.shipsById,
        $ships: fixtures.$ships,
        onClose: () => {},
      }, { activeTab: 'import', importText: buildRealImportPayload(fixtures) }).tree

      const planFormTree = renderComponent(unwrapComponent(loadDist('utils/components/plan-form.js')), {
        show: true,
        planType: 'farming',
        ships: fixtures.shipsById,
        $ships: fixtures.$ships,
        $shipTypes: fixtures.$shipTypes,
        $equips: fixtures.$equips,
        onClose: () => {},
        onSave: () => {},
      }).tree

      const planListTree = renderComponent(unwrapComponent(loadDist('utils/components/plan-list.js')), {
        allPlans: [fixtures.singlePlanDetail],
        activePlans: [fixtures.singlePlanDetail],
        completedPlans: [],
        $ships: fixtures.$ships,
        resources: fixtures.resources,
        useitems: fixtures.useitems,
        equips: fixtures.equips,
        $equips: fixtures.$equips,
      }).tree

      for (const [name, tree] of [
        ['PlanList', planListTree],
        ['DockRemodelList', dockTree],
        ['PlanForm', planFormTree],
        ['PlanTransferDialog (import)', transferImportTree],
      ]) {
        const bgs = findAll(tree, n => n.type === 'ButtonGroup')
        assert.ok(bgs.length >= 1, `${name}: expected ButtonGroup`)
        const wrapped = bgs.some(({ parent }) => parent?.props?.style?.maxWidth === '100%' && parent?.props?.style?.overflowX === 'auto')
        assert.ok(wrapped, `${name}: ButtonGroup must be wrapped with maxWidth: "100%" and overflowX: "auto"`)
      }

      // P1-6: DockRemodelList search + filter row flexWrap: 'wrap'
      const searchHits = findAll(dockTree, n => n.type === 'InputGroup' && n.props?.leftIcon === 'search')
      assert.ok(searchHits.length >= 1, 'DockRemodelList must render search InputGroup')
      assert.equal(searchHits[0].parent?.props?.style?.flexWrap, 'wrap', 'DockRemodelList search + filter row must declare flexWrap: "wrap"')

      // P1-6: PlanSettings three button rows flexWrap: 'wrap' + map search InputGroup maxWidth: '100%'
      const PlanSettings = unwrapComponent(loadDist('utils/components/plan-settings.js'))
      const psTree = expandTree(renderComponent(PlanSettings, {
        settings: { defaultMap: '7-1', battleStats: fixtures.battleStats },
        personalStats: { '7-1': { count: 40, average: 5600 } },
        mapExp: fixtures.mapExp,
        customMaps: fixtures.customMaps,
      }).tree)
      const searchWithMaxW = findAll(psTree, n => n.type === 'InputGroup' && n.props?.style?.maxWidth === '100%')
      assert.ok(searchWithMaxW.length >= 1, 'PlanSettings map search InputGroup must set maxWidth: "100%"')

      const psWrappedButtonRows = findAll(psTree, n =>
        n.props?.style?.flexWrap === 'wrap' && getChildren(n).some(c => c.type === 'Button')
      )
      assert.ok(psWrappedButtonRows.length >= 3, `PlanSettings must have at least 3 button rows with flexWrap: "wrap", got ${psWrappedButtonRows.length}`)

      // P1-6: PlanTransferDialog export & import inner rows flexWrap: 'wrap'
      const exportWrapRows = findAll(transferExportTree, n => n.props?.style?.display === 'flex' && n.props?.style?.flexWrap === 'wrap')
      assert.ok(exportWrapRows.length >= 2, `PlanTransferDialog export inner rows must have flexWrap: "wrap" (found ${exportWrapRows.length})`)
      const importWrapRows = findAll(transferImportTree, n => n.props?.style?.display === 'flex' && n.props?.style?.flexWrap === 'wrap')
      assert.ok(importWrapRows.length >= 2, `PlanTransferDialog import inner rows must have flexWrap: "wrap" (found ${importWrapRows.length})`)
    })
  })

  // -------------------------------------------------------------------------
  // Section 6: Preserved invariants
  // -------------------------------------------------------------------------

  describe('Section 6: Preserved invariants', () => {
    it('DEFAULT_SETTINGS and windowOptions remain unchanged', () => {
      const configHelper = loadDist('utils/config-helper.js')
      assert.deepEqual(configHelper.DEFAULT_SETTINGS, {
        defaultRank: 0,
        defaultIsFlagship: true,
        defaultIsMVP: false,
        showShipAvatar: true,
        planColumns: 'double',
      })

      const entry = loadDist('index.js')
      assert.deepEqual(entry.windowOptions, {
        x: 0,
        y: 0,
        width: 820,
        height: 650,
      })
    })

    it('i18n JSON files match between src/dist and share identical key sets', () => {
      const locales = ['en-US.json', 'ja-JP.json', 'zh-CN.json', 'zh-TW.json']
      let baselineKeys = null
      for (const locale of locales) {
        const src = JSON.parse(fs.readFileSync(path.join(ROOT, 'i18n', locale), 'utf8'))
        const dst = JSON.parse(fs.readFileSync(path.join(DIST_DIR, 'i18n', locale), 'utf8'))
        assert.deepEqual(dst, src, `dist/i18n/${locale} must match i18n/${locale}`)
        const keys = Object.keys(src).sort()
        if (!baselineKeys) baselineKeys = keys
        else assert.deepEqual(keys, baselineKeys, `${locale} key set must match ${locales[0]}`)
      }
    })

    it('assets/main.css and dist/assets/main.css preserve .bp6-dark and contain no .bp[345]-', () => {
      for (const [label, css] of [['assets/main.css', assetsCss], ['dist/assets/main.css', distCss]]) {
        assert.ok(css.includes('.bp6-dark'), `${label} must retain .bp6-dark`)
        assert.equal(/\.bp[345]-/.test(css), false, `${label} must not contain .bp[345]-`)
      }
    })
  })
})
