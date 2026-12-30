// ============ Game Master & Instance Data ============

export interface MasterShip {
  api_id: number
  api_name?: string
  api_yomi?: string
  api_stype?: number
  api_aftershipid?: number | string
  api_afterlv?: number | string
  [key: string]: unknown
}

export interface ShipInstance {
  api_id: number
  api_ship_id: number
  api_lv: number
  api_exp?: number[]
  api_locked?: number
  api_slot?: number[]
  api_slot_ex?: number
  [key: string]: unknown
}

export interface MasterEquipment {
  api_id?: number
  api_name?: string
  api_type?: number[]
  [key: string]: unknown
}

export interface MasterEquipType {
  api_id?: number
  api_name?: string
  [key: string]: unknown
}

export interface MasterShipType {
  api_id?: number
  api_name?: string
  [key: string]: unknown
}

export interface EquipInstance {
  api_id?: number
  api_slotitem_id: number
  api_level?: number
  api_locked?: number
  [key: string]: unknown
}

export interface UseItemInstance {
  api_count?: number
  [key: string]: unknown
}

export type ShipMap = Record<string | number, ShipInstance | undefined>
export type MasterShipMap = Record<string | number, MasterShip | undefined>
export type MasterEquipmentMap = Record<string | number, MasterEquipment | undefined>
export type MasterEquipTypeMap = Record<string | number, MasterEquipType | undefined>
export type UseItemMap = Record<string | number, UseItemInstance | undefined>

// ============ Constants & Experience Calculation ============

export interface ShipCategory {
  name: string
  id: number[]
}

export interface SearchOption {
  name: string
  value: string
}

export interface MapPersonalStat {
  count: number
  average: number
}

export type PersonalStatsMap = Record<string, MapPersonalStat | undefined>

export type MapExpSource = 'personal' | 'poi-db'

export interface MapExpResult {
  exp: number
  source: MapExpSource
  count: number
}

// ============ Kaisou Cost & Remodel Tree ============

export type RawEquipTuple = [number, number] | [number, number, number]

export interface RawEquipObject {
  id: unknown
  count: unknown
  stars?: unknown
}

export type RawEquipInput = RawEquipTuple | RawEquipObject

export interface EquipEntry {
  id: number
  count: number
  stars: number
}

export interface EquipStarRow {
  stars: number
  count: number
}

export interface GroupedEquipDemand {
  id: number
  rows: EquipStarRow[]
}

export interface RawShipMaterialsData {
  ammo?: number
  steel?: number
  consumable?: Array<[number | string, number]>
  equipment?: RawEquipInput[]
}

export type KaisouMaterialsMap = Record<string, RawShipMaterialsData>

export interface RemodelCost {
  ammo: number
  steel: number
  consumable: Record<string, number>
  equipment: EquipEntry[]
}

export interface PartialRemodelCost {
  ammo?: number
  steel?: number
  consumable?: Record<string, number>
  equipment?: ReadonlyArray<EquipEntry | RawEquipInput>
}

export interface RemodelIndex {
  parentMap: Record<number, number>
  chains: Record<string, number[]>
  uniqueIds: string[]
}

export interface RemodelDetailStep {
  level: number
  fromId: number
  toId: number
  toName: string
  isDelayed: boolean
}

export interface ShipRemodelDetail {
  steps: RemodelDetailStep[]
  totalCost: RemodelCost
}

export type RemodelStatus = 'ready' | 'upcoming' | 'convertible' | 'maxed'
export type RemodelNodeRole = 'past' | 'current' | 'ready' | 'upcoming' | 'cycle'

export interface RemodelTreeStep {
  fromId: number
  fromName: string
  toId: number
  toName: string
  level: number
  levelGap: number
  isReady: boolean
  isReversible: boolean
  stepCost: RemodelCost
  hasRareMaterial: boolean
  hasBlueprint: boolean
}

export interface RemodelTreeNode {
  masterId: number
  name: string
  role: RemodelNodeRole
  remodelLvFromPrev: number | null
  stepCostFromPrev: RemodelCost | null
  hasRareMaterial: boolean
  hasBlueprint: boolean
}

export interface ShipFullRemodelTree {
  status: RemodelStatus
  rootId: number
  currentIdx: number
  cycleStartIdx: number
  isInCycle: boolean
  nodes: RemodelTreeNode[]
  nextStep: RemodelTreeStep | null
  remainingSteps: RemodelTreeStep[]
  cycleSteps: RemodelTreeStep[]
  remainingTotalCost: RemodelCost
  readyStepsCount: number
  hasAnyRareMaterial: boolean
  hasAnyBlueprint: boolean
}

export interface RemodelContext {
  chains?: Record<string | number, number[]> | null
  uniqueMap?: Record<string | number, number | string> | null
}

export interface ShortageItem {
  required: number
  available: number
  gap: number
}

export interface EquipInventoryEntry {
  levels: number[]
  equippedCount?: number
  lockedCount?: number
}

export type EquipInventoryMap = Record<string | number, EquipInventoryEntry | undefined>

export type ProjectedEquipInventoryEntry = Required<EquipInventoryEntry>
export type ProjectedEquipInventoryMap = Record<string | number, ProjectedEquipInventoryEntry | undefined>

export interface EquipShortageRow {
  stars: number
  required: number
  matched: number
  gap: number
}

export interface EquipShortageGroup {
  requiredTotal: number
  gapTotal: number
  rows: EquipShortageRow[]
}

export interface AllShortages {
  ammo: ShortageItem
  steel: ShortageItem
  devmat: ShortageItem
  buildkit: ShortageItem
  consumable: Record<string, ShortageItem>
  equipment: Record<string, EquipShortageGroup>
}

export interface KaisouMeta {
  updated_at?: string
  kaisou_count?: number
  kaisou_schema?: number | string
}

export interface EquipDemandRowInput {
  stars?: number
  count?: number
  required?: number
}

// ============ Settings & Dock Remodel Prefs ============

export type PlanColumns = 'single' | 'double'

export interface PlanSettings {
  defaultRank: number
  defaultIsFlagship: boolean
  defaultIsMVP: boolean
  showShipAvatar: boolean
  planColumns: PlanColumns
}

export type DockSortBy = 'status' | 'levelGap' | 'levelDesc' | 'rareFirst'
export type SummaryScope = 'next' | 'all' | 'selected'

export interface DockRemodelPrefs {
  showConvertible: boolean
  locked: [boolean, boolean]
  sortBy: DockSortBy
  summaryScope: SummaryScope
}

// ============ Plans & Plan Helpers ============

export type PlanType = 'normal' | 'farming'

export interface FarmingTarget {
  shipMasterId: number
  targetLevel: number
}

export interface FarmingTargetDraft {
  shipMasterId: number
  targetLevel: number | ''
}

export interface PlanBase {
  id: string
  maps: string[]
  type: PlanType
  createdAt: number
  updatedAt: number
}

export interface NormalPlan extends PlanBase {
  type: 'normal'
  shipId: number
  shipMasterId: number
  startLevel: number | null | undefined
  targetLevel: number
  completed: boolean
  completedAt: number | null
}

export interface FarmingSinglePlan extends PlanBase {
  type: 'farming'
  shipMasterId: number
  targetLevel: number
  targets?: null
}

export interface FarmingMultiPlan extends PlanBase {
  type: 'farming'
  targets: FarmingTarget[]
  shipMasterId?: null
  targetLevel?: null
}

export type FarmingPlan = FarmingSinglePlan | FarmingMultiPlan
export type Plan = NormalPlan | FarmingPlan
export type PlansMap = Record<string, Plan>

export type ShipUniqueMap = Record<string | number, number | string>

export type PlanMatchResult =
  | { matched: true; reasonKey: null }
  | { matched: false; reasonKey: string }

export interface DuplicatePlanContext {
  ship?: ShipInstance | null
  shipUniqueMap?: ShipUniqueMap | null
  $ships?: MasterShipMap | null
}

export type AddPlanResult =
  | { ok: true; duplicatePlanId: null }
  | { ok: false; duplicatePlanId: string }

export interface PlanUpdatePatch {
  maps?: string[]
  targets?: FarmingTarget[] | null
  shipMasterId?: number | null
  targetLevel?: number | null
  startLevel?: number | null
  completed?: boolean
  completedAt?: number | null
}

export interface PlanDraft {
  type?: PlanType
  shipId?: number | null
  shipMasterId?: number | null
  startLevel?: number | null
  targetLevel?: number | null
  maps?: string[]
  targets?: FarmingTarget[] | null
}

export interface PlanValidationResult {
  valid: boolean
  errors: string[]
}

export interface PlanMapDetail {
  mapId: string
  mapName: string
  mapExp: number
  mapExpSource: MapExpSource
  mapExpCount: number
  expPerSortie: number
  sortiesNeeded: number
}

export interface ActivePlanDetail {
  id: string
  shipId: number
  shipMasterId: number
  shipName: string
  startLv: number
  currentLv: number
  currentExp: number
  targetLv: number
  targetTotalExp: number
  requiredExp: number
  progress: number
  mapDetails: PlanMapDetail[]
  completed: boolean
  completedAt: number | null
  createdAt: number
  updatedAt: number
  shipNotFound: false
}

export interface MissingShipPlanDetail {
  id: string
  shipId: number
  shipMasterId: number
  shipName: string
  startLv: number | null
  currentLv: null
  currentExp: number
  targetLv: number
  targetTotalExp: number
  requiredExp: number
  progress: number
  mapDetails: PlanMapDetail[]
  completed: boolean
  completedAt: number | null
  createdAt: number
  updatedAt: number
  shipNotFound: true
  reasonKey: string
}

export type PlanDetail = ActivePlanDetail | MissingShipPlanDetail

export interface OrphanPlanItem {
  id: string
  type: PlanType
  shipId: number | null
  shipMasterId: number | null
  shipName: string
  targetLevel: number | null
  completed: boolean
  maps: string[]
  reasonKey: string
}

export interface OrphanPlansResult {
  dockLoaded: boolean
  orphanPlans: OrphanPlanItem[]
}

// ============ Equipment Provider ============

export interface EquipShipProviderRaw {
  name: string
  level: number
}

export type EquipShipsDataMap = Record<string, EquipShipProviderRaw[]>

export interface ShipEquipProvision {
  equipId: number
  providerId: number
  level: number
}

export interface ShipFarmingInfo {
  baseId: number
  provides: ShipEquipProvision[]
}

export type FarmingMap = Record<number, ShipFarmingInfo>

export interface ComposedEquipmentShip {
  shipId: number
  shipName: string
  providerId: number
  providerName: string
  level: number
}

export interface ComposedEquipmentItem {
  id: number
  name: string
  iconId: number
  typeName: string
  typeId: number
  ships: ComposedEquipmentShip[]
}

// ============ Plan Transfer (Export / Import) ============

export interface ExportedFarmingTarget {
  shipMasterId: number
  shipName?: string
  targetLevel: number
}

export interface ExportedNormalPlan {
  id: string
  type: 'normal'
  shipId: number
  shipMasterId: number
  shipName?: string
  startLevel: number | null | undefined
  targetLevel: number
  maps: string[]
  completed: boolean
  completedAt: number | null
  createdAt: number
  updatedAt: number
}

export interface ExportedFarmingMultiPlan {
  id: string
  type: 'farming'
  targets: ExportedFarmingTarget[]
  maps: string[]
  createdAt: number
  updatedAt: number
}

export interface ExportedFarmingSinglePlan {
  id: string
  type: 'farming'
  shipMasterId: number
  shipName?: string
  targetLevel: number
  maps: string[]
  createdAt: number
  updatedAt: number
}

export type ExportedPlan = ExportedNormalPlan | ExportedFarmingMultiPlan | ExportedFarmingSinglePlan

export interface ExportPayload {
  format: 'poi-plugin-leveling-plan'
  version: 1
  exportedAt: string
  plans: ExportedPlan[]
}

export interface ExportOptions {
  includeActive?: boolean
  includeCompleted?: boolean
  includeFarming?: boolean
  ourShips?: ShipMap
  $ships?: MasterShipMap
  shipUniqueMap?: ShipUniqueMap
  exportedAt?: string
}

export type ImportMode = 'merge' | 'replace'
export type ImportStatus = 'ready' | 'duplicate' | 'unmatched' | 'invalid'

export interface ImportCounts {
  importable: number
  normal: number
  farming: number
  duplicates: number
  unmatched: number
  invalid: number
}

export type ImportPreviewItem =
  | {
    key: string
    type: PlanType
    status: 'ready'
    label: string
    targetLabel: string
    mapsLabel: string
    reasonKey: null
    plan: Plan
  }
  | {
    key: string
    type: PlanType
    status: 'duplicate'
    label: string
    targetLabel: string
    mapsLabel: string
    reasonKey: string
    plan: Plan
  }
  | {
    key: string
    type: PlanType
    status: 'unmatched' | 'invalid'
    label: string
    targetLabel: string
    mapsLabel: string
    reasonKey: string
    plan: null
  }

export interface ImportAnalysisContext {
  existingPlans?: PlansMap | Record<string, unknown>
  ourShips?: ShipMap
  $ships?: MasterShipMap
  shipUniqueMap?: ShipUniqueMap
  mode?: ImportMode
}

export type ImportAnalysisResult =
  | {
    valid: true
    empty: false
    errorKey: null
    dockLoaded: boolean
    total: number
    toImport: Plan[]
    counts: ImportCounts
    items: ImportPreviewItem[]
  }
  | {
    valid: false
    empty: boolean
    errorKey: string | null
    dockLoaded: boolean
    total: number
    toImport: Plan[]
    counts: ImportCounts
    items: ImportPreviewItem[]
  }

export type ExtractRawPlansResult =
  | { ok: true; plans: unknown[] }
  | { ok: false; errorKey: string }

// ============ Poi Redux State & Selectors ============

export type MasterShipTypeMap = Record<string | number, MasterShipType | undefined>
export type EquipMap = Record<string | number, EquipInstance | undefined>

export interface PoiFleet {
  api_id?: number
  api_ship?: number[]
  [key: string]: unknown
}

export interface PoiConstState {
  $ships?: MasterShipMap
  $equips?: MasterEquipmentMap
  $equipments?: MasterEquipmentMap
  $slotitems?: MasterEquipmentMap
  $equipTypes?: MasterEquipTypeMap
  $shipTypes?: MasterShipTypeMap
  [key: string]: unknown
}

export interface PoiInfoState {
  ships?: ShipMap | ShipInstance[]
  fleets?: PoiFleet[] | Record<string, PoiFleet | undefined>
  equips?: EquipMap | null
  resources?: number[]
  useitems?: UseItemMap
  server?: { ip?: string }
  [key: string]: unknown
}

export interface PoiRootState {
  const?: PoiConstState
  info?: PoiInfoState
  config?: Record<string, unknown>
  [key: string]: unknown
}

export interface ShipMenuItem {
  api_id: number
  api_ship_id: number
  api_lv: number
  api_exp: number
  api_name: string
  api_yomi: string
  api_stype: number
}

export interface MasterShipMenuItem {
  api_id: number
  api_name: string
  api_yomi: string
  api_stype: number
}

export interface PlanRemodelCostEntry extends ShipRemodelDetail {
  id: string
  shipName: string
  currentLv: number
  targetLv: number
}

export interface RemodelCostsSummary {
  planCosts: PlanRemodelCostEntry[]
  totalCost: RemodelCost
  hasAnyCost: boolean
}

export interface EquipSyncMeta {
  updated_at?: string
  equip_count?: number
  ship_entry_count?: number
}

export interface DockRemodelableShip extends ShipFullRemodelTree {
  shipId: number
  shipMasterId: number
  shipName: string
  shipYomi: string
  stype: number
  stypeName: string
  currentLv: number
  currentExp: number
  isLocked: boolean
  fleetIndex: number
  activePlanId: string | null
  activePlanTargetLv: number | null
  searchableNames: string[]
}

export interface FarmingInstanceDetail {
  shipId: number
  currentLv: number
  currentExp: number
  requiredExp: number
  progress: number
  mapDetails: PlanMapDetail[]
}

export interface FarmingTargetDetail {
  shipMasterId: number
  shipName: string
  $baseShip: MasterShip
  targetLv: number
  instances: FarmingInstanceDetail[]
  totalInstancesOwned: number
  totalInstancesBelowTarget: number
}

export interface FarmingPlanDetail {
  id: string
  type: 'farming'
  displayTitle: string
  targets: FarmingTargetDetail[]
  maps: string[]
  createdAt: number
  updatedAt: number
}

// ============ Services ============

export interface ShipLevelChange {
  shipId: number
  oldLv: number
  newLv: number
}

export interface SyncIndexMeta {
  updated_at?: string
  equip_count?: number
  ship_entry_count?: number
  kaisou_count?: number
  kaisou_schema?: number | string
}

export type SyncResult =
  | { success: true; meta: SyncIndexMeta; unchanged: boolean }
  | { success: false; error: string }

export interface GameResponseDetail {
  path: string
  body?: {
    api_get_base_exp?: number
    api_maparea_id?: number | string
    api_mapinfo_no?: number | string
    [key: string]: unknown
  }
}
