import React, { Component } from 'react'
import {
  Dialog,
  DialogBody,
  DialogFooter,
  Tabs,
  Tab,
  Button,
  ButtonGroup,
  Checkbox,
  Callout,
  Tag,
  FormGroup,
  HTMLTable,
  Icon,
  Intent,
} from '@blueprintjs/core'
import type { TabId } from '@blueprintjs/core'
import { connect } from 'react-redux'
import {
  plansSelector,
  ourShipsSelector,
  $shipsSelector,
  shipUniqueMapSelector,
} from '../selectors'
import { importPlans } from '../config-helper'
import {
  buildExportFilename,
  buildExportPayload,
  serializeExportPayload,
  analyzeImportData,
} from '../plan-transfer'
import { TableWrap, FONT_SIZE } from './ui-styles'
import type {
  ExportPayload,
  ImportAnalysisResult,
  ImportMode,
  ImportStatus,
  MasterShipMap,
  PlansMap,
  PoiRootState,
  ShipMap,
  ShipUniqueMap,
} from '../../types/domain'

const { __ } = window.i18n['poi-plugin-leveling-plan']

type TransferTab = 'export' | 'import'
type ScopeField = 'includeActive' | 'includeCompleted' | 'includeFarming'

interface NoticeState {
  intent: Intent
  label: string
}

interface PlanCounts {
  active: number
  completed: number
  farming: number
  total: number
}

interface ExportData {
  payload: ExportPayload
  json: string
}

interface PlanTransferDialogOwnProps {
  isOpen?: boolean
  initialTab?: TransferTab
  onClose: () => void
}

interface PlanTransferDialogStateProps {
  plans: PlansMap
  ourShips: ShipMap
  $ships: MasterShipMap
  shipUniqueMap: ShipUniqueMap
}

type PlanTransferDialogProps = PlanTransferDialogOwnProps & PlanTransferDialogStateProps

interface PlanTransferDialogState {
  activeTab: TransferTab
  includeActive: boolean
  includeCompleted: boolean
  includeFarming: boolean
  notice: NoticeState | null
  importText: string
  importMode: ImportMode
  importError: string | null
}

const translateMessageKey = (key?: string | null): string => {
  switch (key) {
    case 'Invalid JSON format':
      return __('Invalid JSON format')
    case 'Invalid import format':
      return __('Invalid import format')
    case 'Unsupported export format version':
      return __('Unsupported export format version')
    case 'No plans found in import data':
      return __('No plans found in import data')
    case 'Unrecognized import format':
      return __('Unrecognized import format')
    case 'Invalid plan entry':
      return __('Invalid plan entry')
    case 'Missing maps':
      return __('Missing maps')
    case 'Invalid maps':
      return __('Invalid maps')
    case 'Invalid targets':
      return __('Invalid targets')
    case 'Invalid target ship':
      return __('Invalid target ship')
    case 'Invalid plan fields':
      return __('Invalid plan fields')
    case 'Ship not found in dock':
      return __('Ship not found in dock')
    case 'Ship does not match dock':
      return __('Ship does not match dock')
    case 'Ship master data not found':
      return __('Ship master data not found')
    case 'Duplicate skipped':
      return __('Duplicate skipped')
    default:
      return key || ''
  }
}

const getStatusTagProps = (status: ImportStatus): { intent: Intent; label: string } => {
  switch (status) {
    case 'ready':
      return { intent: Intent.SUCCESS, label: __('Ready') }
    case 'duplicate':
      return { intent: Intent.NONE, label: __('Duplicate') }
    case 'unmatched':
      return { intent: Intent.WARNING, label: __('Match failed') }
    case 'invalid':
      return { intent: Intent.DANGER, label: __('Invalid') }
    default:
      return { intent: Intent.NONE, label: status }
  }
}

class PlanTransferDialog extends Component<PlanTransferDialogProps, PlanTransferDialogState> {
  fileInputRef: HTMLInputElement | null

  noticeTimer: ReturnType<typeof setTimeout> | null

  _unmounted: boolean

  _fileReadSeq: number

  constructor(props: PlanTransferDialogProps) {
    super(props)
    this.state = {
      activeTab: props.initialTab ?? 'export',
      includeActive: true,
      includeCompleted: true,
      includeFarming: true,
      notice: null,
      importText: '',
      importMode: 'merge',
      importError: null,
    }
    this.fileInputRef = null
    this.noticeTimer = null
    this._unmounted = false
    this._fileReadSeq = 0
  }

  componentDidUpdate(prevProps: PlanTransferDialogProps): void {
    if (!prevProps.isOpen && this.props.isOpen) {
      this.clearNoticeTimer()
      this._fileReadSeq += 1
      this.setState({
        activeTab: this.props.initialTab ?? 'export',
        importMode: 'merge',
        notice: null,
        importError: null,
      })
    }
  }

  componentWillUnmount(): void {
    this._unmounted = true
    this._fileReadSeq += 1
    this.clearNoticeTimer()
  }

  clearNoticeTimer = (): void => {
    if (this.noticeTimer) {
      clearTimeout(this.noticeTimer)
      this.noticeTimer = null
    }
  }

  showNotice = (notice: NoticeState): void => {
    this.clearNoticeTimer()
    this.setState({ notice })
    if (typeof setTimeout === 'function') {
      this.noticeTimer = setTimeout(() => {
        this.noticeTimer = null
        this.setState({ notice: null })
      }, 2000)
    }
  }

  setFileInputRef = (el: HTMLInputElement | null): void => {
    this.fileInputRef = el
  }

  handleTabChange = (activeTab: TabId): void => {
    this.setState({
      activeTab: activeTab === 'import' ? 'import' : 'export',
      importError: null,
    })
  }

  handleScopeChange = (field: ScopeField) => (e: React.FormEvent<HTMLInputElement>): void => {
    const checked = e.target && 'checked' in e.target && typeof e.target.checked === 'boolean'
      ? e.target.checked
      : e.currentTarget.checked
    if (field === 'includeActive') {
      this.setState({ includeActive: checked })
    } else if (field === 'includeCompleted') {
      this.setState({ includeCompleted: checked })
    } else {
      this.setState({ includeFarming: checked })
    }
  }

  handleImportTextChange = (e: React.ChangeEvent<HTMLTextAreaElement>): void => {
    this.setState({ importText: e.target.value, importError: null })
  }

  handleImportModeChange = (importMode: ImportMode): void => {
    this.setState({ importMode, importError: null })
  }

  handleClearImport = (): void => {
    this._fileReadSeq += 1
    this.setState({ importText: '', importError: null })
    if (this.fileInputRef) {
      this.fileInputRef.value = ''
    }
  }

  handleChooseFile = (): void => {
    if (this.fileInputRef && typeof this.fileInputRef.click === 'function') {
      this.fileInputRef.click()
    }
  }

  handleFileChange = (e: React.ChangeEvent<HTMLInputElement>): void => {
    const input = e && e.target
    const file = input && input.files && input.files[0]
    if (!file || typeof FileReader === 'undefined') return
    this._fileReadSeq += 1
    const seq = this._fileReadSeq
    const reader = new FileReader()
    reader.onload = () => {
      if (this._unmounted || seq !== this._fileReadSeq) return
      const content = typeof reader.result === 'string' ? reader.result : ''
      this.setState({ importText: content, importError: null })
    }
    reader.onerror = () => {
      if (this._unmounted || seq !== this._fileReadSeq) return
      this.setState({ importError: __('Failed to read file') })
    }
    reader.onabort = () => {
      if (this._unmounted || seq !== this._fileReadSeq) return
      this.setState({ importError: null })
    }
    reader.readAsText(file, 'utf-8')
    if (input) {
      input.value = ''
    }
  }

  getPlanCounts = (): PlanCounts => {
    const { plans = {} } = this.props
    let active = 0
    let completed = 0
    let farming = 0
    Object.values(plans).forEach(plan => {
      if (!plan) return
      if (plan.type === 'farming') {
        farming += 1
      } else if (plan.completed) {
        completed += 1
      } else {
        active += 1
      }
    })
    return { active, completed, farming, total: active + completed + farming }
  }

  getExportData = (): ExportData => {
    const { plans = {}, ourShips = {}, $ships = {}, shipUniqueMap = {} } = this.props
    const { includeActive, includeCompleted, includeFarming } = this.state
    const payload = buildExportPayload(plans, {
      includeActive,
      includeCompleted,
      includeFarming,
      ourShips,
      $ships,
      shipUniqueMap,
    })
    return {
      payload,
      json: serializeExportPayload(payload),
    }
  }

  getImportAnalysis = (): ImportAnalysisResult => {
    const { plans = {}, ourShips = {}, $ships = {}, shipUniqueMap = {} } = this.props
    const { importText, importMode } = this.state
    return analyzeImportData(importText, {
      existingPlans: plans,
      ourShips,
      $ships,
      shipUniqueMap,
      mode: importMode,
    })
  }

  handleCopyJson = async (): Promise<void> => {
    const { json } = this.getExportData()
    let copied = false
    if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      try {
        await navigator.clipboard.writeText(json)
        copied = true
      } catch (error) {
        console.warn('[LevelingPlan] navigator.clipboard.writeText failed, falling back to execCommand:', error)
      }
    }
    if (!copied && typeof document !== 'undefined' && document.body) {
      let temp: HTMLTextAreaElement | null = null
      try {
        temp = document.createElement('textarea')
        temp.value = json
        temp.setAttribute('readonly', '')
        temp.style.position = 'fixed'
        temp.style.left = '-9999px'
        document.body.appendChild(temp)
        temp.select()
        copied = typeof document.execCommand === 'function' && Boolean(document.execCommand('copy'))
      } catch (error) {
        console.error('[LevelingPlan] Fallback copy failed:', error)
      } finally {
        if (temp && temp.parentNode) {
          temp.parentNode.removeChild(temp)
        } else if (temp && typeof document.body.removeChild === 'function') {
          try { document.body.removeChild(temp) } catch { /* ignore */ }
        }
      }
    }
    if (this._unmounted) return
    this.showNotice(
      copied
        ? { intent: Intent.SUCCESS, label: __('Copied') }
        : { intent: Intent.DANGER, label: __('Copy failed') },
    )
  }

  handleExportFile = (): void => {
    const { json } = this.getExportData()
    try {
      if (typeof Blob === 'undefined' || typeof URL === 'undefined' || typeof document === 'undefined' || !document.body) {
        throw new Error('File export APIs unavailable')
      }
      const filename = buildExportFilename()
      const blob = new Blob([json], { type: 'application/json;charset=utf-8' })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = filename
      link.style.display = 'none'
      document.body.appendChild(link)
      link.click()
      document.body.removeChild(link)
      if (typeof setTimeout === 'function') {
        setTimeout(() => {
          try { URL.revokeObjectURL(url) } catch { /* ignore */ }
        }, 1000)
      } else {
        URL.revokeObjectURL(url)
      }
      this.showNotice({ intent: Intent.SUCCESS, label: __('Exported') })
    } catch (error) {
      console.error('[LevelingPlan] Failed to export plans:', error)
      this.showNotice({ intent: Intent.DANGER, label: __('Export failed') })
    }
  }

  handleConfirmImport = (): void => {
    const { importMode } = this.state
    const { onClose } = this.props
    const analysis = this.getImportAnalysis()
    if (!analysis.valid || analysis.counts.importable === 0) return

    try {
      const count = importPlans(analysis.toImport, importMode)
      this.setState({ importText: '', importError: null })
      if (typeof window.toast === 'function') {
        window.toast(`${__('Plans imported')}: ${count}`, { type: 'success' })
      }
      onClose()
    } catch (error) {
      console.error('[LevelingPlan] Failed to import plans:', error)
      this.setState({ importError: __('Failed to import plans. Please try again.') })
      if (typeof window.toast === 'function') {
        window.toast(__('Failed to import plans. Please try again.'), { type: 'danger' })
      }
    }
  }

  renderExportTab = (planCounts: PlanCounts, exportData: ExportData): React.ReactElement => {
    const { includeActive, includeCompleted, includeFarming, notice } = this.state
    const selectedCount = exportData.payload.plans.length

    return (
      <div>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 10 }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
            <Checkbox
              checked={includeActive}
              onChange={this.handleScopeChange('includeActive')}
              label={`${__('Active Plans')} (${planCounts.active})`}
              style={{ marginBottom: 0 }}
            />
            <Checkbox
              checked={includeCompleted}
              onChange={this.handleScopeChange('includeCompleted')}
              label={`${__('Completed Plans')} (${planCounts.completed})`}
              style={{ marginBottom: 0 }}
            />
            <Checkbox
              checked={includeFarming}
              onChange={this.handleScopeChange('includeFarming')}
              label={`${__('Farming Plans')} (${planCounts.farming})`}
              style={{ marginBottom: 0 }}
            />
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            {notice && (
              <Tag minimal intent={notice.intent} icon={notice.intent === Intent.SUCCESS ? 'tick' : 'error'}>
                {notice.label}
              </Tag>
            )}
            <Tag minimal intent={selectedCount > 0 ? Intent.PRIMARY : Intent.NONE} className="lp-tabular">
              {__('Selected')}: {selectedCount}
            </Tag>
          </div>
        </div>

        <FormGroup label={__('JSON Preview')} style={{ marginBottom: 0 }}>
          <textarea
            className="bp6-input bp6-fill lp-transfer-textarea lp-tabular"
            readOnly
            value={exportData.json}
            aria-label={__('JSON Preview')}
          />
        </FormGroup>
      </div>
    )
  }

  renderImportTab = (planCounts: PlanCounts, analysis: ImportAnalysisResult): React.ReactElement => {
    const { importText, importMode, importError } = this.state
    const { counts } = analysis

    return (
      <div>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 10 }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
            <input
              ref={this.setFileInputRef}
              type="file"
              accept=".json,application/json"
              onChange={this.handleFileChange}
              style={{ display: 'none' }}
            />
            <Button icon="folder-open" onClick={this.handleChooseFile}>
              {__('Choose File')}
            </Button>
            {importText && (
              <Button icon="cross" onClick={this.handleClearImport}>
                {__('Clear')}
              </Button>
            )}
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, maxWidth: '100%' }}>
            <span style={{ fontSize: FONT_SIZE.meta, color: 'var(--lp-text-muted)' }}>{__('Import Mode')}</span>
            <div style={{ maxWidth: '100%', overflowX: 'auto' }}>
              <ButtonGroup>
                <Button
                  active={importMode === 'merge'}
                  intent={importMode === 'merge' ? Intent.PRIMARY : Intent.NONE}
                  onClick={() => this.handleImportModeChange('merge')}
                >
                  {__('Merge')}
                </Button>
                <Button
                  active={importMode === 'replace'}
                  intent={importMode === 'replace' ? Intent.DANGER : Intent.NONE}
                  onClick={() => this.handleImportModeChange('replace')}
                >
                  {__('Replace All')}
                </Button>
              </ButtonGroup>
            </div>
          </div>
        </div>

        <FormGroup label={__('Paste JSON or choose a backup file')} style={{ marginBottom: 10 }}>
          <textarea
            className="bp6-input bp6-fill lp-transfer-textarea lp-tabular"
            value={importText}
            onChange={this.handleImportTextChange}
            placeholder={__('Paste exported plan JSON here...')}
          />
        </FormGroup>

        {importMode === 'replace' && planCounts.total > 0 && (
          <Callout intent={Intent.WARNING} style={{ marginBottom: 10 }}>
            {__('Replace mode will remove all existing plans before importing.')}
          </Callout>
        )}

        {importError && (
          <Callout intent={Intent.DANGER} style={{ marginBottom: 10 }}>
            {importError}
          </Callout>
        )}

        {!analysis.empty && !analysis.valid && analysis.errorKey && (
          <Callout intent={Intent.DANGER} style={{ marginBottom: 10 }}>
            {translateMessageKey(analysis.errorKey)}
          </Callout>
        )}

        {analysis.valid && !analysis.dockLoaded && counts.normal > 0 && (
          <Callout intent={Intent.PRIMARY} style={{ marginBottom: 10 }}>
            {__('Dock data is not loaded yet. Normal plans will be imported using their saved ship IDs.')}
          </Callout>
        )}

        {analysis.valid && (
          <div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>
              <Tag minimal intent={counts.importable > 0 ? Intent.SUCCESS : Intent.NONE} className="lp-tabular">
                {__('Ready to import')}: {counts.importable}
              </Tag>
              {counts.duplicates > 0 && (
                <Tag minimal className="lp-tabular">
                  {__('Duplicates skipped')}: {counts.duplicates}
                </Tag>
              )}
              {counts.unmatched > 0 && (
                <Tag minimal intent={Intent.WARNING} className="lp-tabular">
                  {__('Match failed')}: {counts.unmatched}
                </Tag>
              )}
              {counts.invalid > 0 && (
                <Tag minimal intent={Intent.DANGER} className="lp-tabular">
                  {__('Invalid')}: {counts.invalid}
                </Tag>
              )}
            </div>

            <TableWrap
              style={{ maxHeight: 200, border: '1px solid var(--lp-border)', borderRadius: 3 }}
              tabIndex={0}
              role="region"
              aria-label={__('Import Preview')}
            >
              <HTMLTable compact striped style={{ width: '100%' }} className="lp-tabular">
                <thead>
                  <tr>
                    <th>{__('Ship')}</th>
                    <th>{__('Target Level')}</th>
                    <th>{__('Maps')}</th>
                    <th>{__('Import Preview')}</th>
                  </tr>
                </thead>
                <tbody>
                  {analysis.items.map(item => {
                    const tagProps = getStatusTagProps(item.status)
                    return (
                      <tr key={item.key}>
                        <td>
                          <span style={{ fontWeight: 500 }}>{item.label}</span>
                          {item.type === 'farming' && (
                            <Tag minimal style={{ marginLeft: 6 }}>{__('Farming')}</Tag>
                          )}
                        </td>
                        <td>
                          {item.targetLabel.includes(' / ')
                            ? item.targetLabel
                            : <span className="lp-nowrap">{item.targetLabel}</span>}
                        </td>
                        <td style={{ color: 'var(--lp-text-muted)' }}>{item.mapsLabel}</td>
                        <td>
                          <Tag minimal intent={tagProps.intent}>{tagProps.label}</Tag>
                          {item.reasonKey && (
                            <span style={{ fontSize: FONT_SIZE.caption, color: 'var(--lp-text-subtle)', marginLeft: 6 }}>
                              {translateMessageKey(item.reasonKey)}
                            </span>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </HTMLTable>
            </TableWrap>
          </div>
        )}
      </div>
    )
  }

  render(): React.ReactNode {
    const { isOpen, onClose } = this.props
    const { activeTab, importMode } = this.state

    const planCounts = this.getPlanCounts()
    const exportData = activeTab === 'export' ? this.getExportData() : null
    const analysis = activeTab === 'import' ? this.getImportAnalysis() : null

    const exportEmpty = !exportData || exportData.payload.plans.length === 0
    const importDisabled = !analysis || !analysis.valid || analysis.counts.importable === 0

    return (
      <Dialog
        isOpen={Boolean(isOpen)}
        onClose={onClose}
        title={__('Import / Export Plans')}
        className="lp-dialog"
        style={{ width: '94vw', maxWidth: 640 }}
      >
        <DialogBody>
          <Tabs
            id="leveling-plan-transfer-tabs"
            selectedTabId={activeTab}
            onChange={this.handleTabChange}
            renderActiveTabPanelOnly
          >
            <Tab id="export" title={<span><Icon icon="export" size={13} style={{ marginRight: 6 }} />{__('Export Plans')}</span>} />
            <Tab id="import" title={<span><Icon icon="import" size={13} style={{ marginRight: 6 }} />{__('Import Plans')}</span>} />
          </Tabs>

          <div style={{ marginTop: 12 }}>
            {activeTab === 'export' && exportData
              ? this.renderExportTab(planCounts, exportData)
              : (analysis ? this.renderImportTab(planCounts, analysis) : null)}
          </div>
        </DialogBody>

        <DialogFooter
          actions={(
            <>
              <Button onClick={onClose}>{__('Close')}</Button>
              {activeTab === 'export' ? (
                <>
                  <Button
                    icon="clipboard"
                    disabled={exportEmpty}
                    onClick={this.handleCopyJson}
                  >
                    {__('Copy JSON')}
                  </Button>
                  <Button
                    intent={Intent.PRIMARY}
                    icon="download"
                    disabled={exportEmpty}
                    onClick={this.handleExportFile}
                  >
                    {__('Export File')}
                  </Button>
                </>
              ) : (
                <Button
                  intent={importMode === 'replace' ? Intent.DANGER : Intent.PRIMARY}
                  icon="import"
                  disabled={importDisabled}
                  onClick={this.handleConfirmImport}
                >
                  {importMode === 'replace' ? __('Replace All') : __('Import')}
                </Button>
              )}
            </>
          )}
        />
      </Dialog>
    )
  }
}

const mapStateToProps = (state: PoiRootState): PlanTransferDialogStateProps => ({
  plans: plansSelector(state),
  ourShips: ourShipsSelector(state),
  $ships: $shipsSelector(state),
  shipUniqueMap: shipUniqueMapSelector(state),
})

export default connect(mapStateToProps)(PlanTransferDialog)
