import styled from 'styled-components'
import { Card } from '@blueprintjs/core'
import type { PlanColumns, RemodelNodeRole, RemodelStatus } from '../../types/domain'

export const FONT_SIZE = {
  title: 15,
  body: 14,
  meta: 13,
  caption: 12,
} as const

export const PluginRoot = styled.div`
  height: 100%;
  width: 100%;
  display: flex;
  flex-direction: column;
`

export const TopBar = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 4px 8px;
  padding: 0 14px;
  min-height: 44px;
  border-bottom: 1px solid var(--lp-divider);
  background: var(--lp-surface-subtle);
  flex-shrink: 0;

  .bp6-tabs {
    flex: 1 1 0;
    min-width: 0;
    overflow-x: auto;
    overflow-y: hidden;
  }

  .bp6-tabs::-webkit-scrollbar {
    height: 6px;
    width: 6px;
  }

  .bp6-tabs::-webkit-scrollbar-track {
    background: transparent;
  }

  .bp6-tabs::-webkit-scrollbar-thumb {
    background: var(--lp-border);
    border-radius: 3px;
  }

  .bp6-tabs::-webkit-scrollbar-thumb:hover {
    background: var(--lp-text-subtle);
  }

  .bp6-tabs > .bp6-tab-list {
    gap: 12px;
    padding-bottom: 4px;
  }

  .bp6-tab {
    line-height: 40px;
    font-size: ${FONT_SIZE.body}px;
    font-weight: 500;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    white-space: nowrap;
  }
`

export const ContentScroll = styled.div`
  flex: 1;
  overflow-y: auto;
  padding: 12px 14px;
  min-height: 0;
`

export const PlanCardGrid = styled.div<{ $columns?: PlanColumns }>`
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 10px;
  align-items: start;

  > * {
    margin-bottom: 0 !important;
  }

  ${props => (props.$columns !== 'single' ? `
    @container lp (min-width: 1040px) {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  ` : '')}
`

export const PlanCard = styled(Card)<{ $completed?: boolean; $missing?: boolean }>`
  && {
    position: relative;
    padding: 0;
    margin-bottom: 10px;
    overflow: hidden;
    container-type: inline-size;
    container-name: lp-card;
    border-left: 3px solid ${props => (props.$missing ? 'var(--lp-warning)' : (props.$completed ? 'var(--lp-success)' : 'var(--lp-primary)'))};
    opacity: ${props => (props.$completed ? 0.78 : 1)};
  }
`

export const PlanCardHeader = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-height: 46px;
  padding: 0 12px 0 14px;
  border-bottom: 1px solid var(--lp-divider);
  overflow: hidden;
`

export const PlanCardHeaderLeft = styled.div`
  display: flex;
  align-items: center;
  min-width: 0;
  flex: 1;
`

export const PlanCardMain = styled.div`
  position: relative;
  z-index: 1;
  min-width: 0;
  padding: 12px 14px 14px;
`

export const CardTitleGroup = styled.div`
  position: relative;
  z-index: 1;
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px 8px;
  min-width: 0;
  padding: 6px 0;
`

export const ShipTitle = styled.span`
  font-weight: 600;
  font-size: ${FONT_SIZE.title}px;
  line-height: 1.25;
  overflow-wrap: anywhere;
`

export const LevelSpan = styled.span`
  font-size: ${FONT_SIZE.meta}px;
  color: var(--lp-text-muted);
  font-variant-numeric: tabular-nums;
`

export const ActionGroup = styled.div`
  display: flex;
  align-items: center;
  gap: 2px;
  flex-shrink: 0;
`

export const ProgressMeta = styled.div`
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: baseline;
  gap: 2px 10px;
  font-size: ${FONT_SIZE.meta}px;
  color: var(--lp-text-muted);
  margin-bottom: 4px;
  font-variant-numeric: tabular-nums;
`

export const MapChipsRow = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 8px;
`

export const MapChip = styled.div`
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 3px 8px;
  border-radius: 3px;
  font-size: ${FONT_SIZE.meta}px;
  background: var(--lp-surface-subtle);
  border: 1px solid var(--lp-border);
  font-variant-numeric: tabular-nums;
`

export const CostStrip = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 12px;
  margin-top: 8px;
  padding-top: 8px;
  border-top: 1px solid var(--lp-divider);
  font-size: ${FONT_SIZE.meta}px;
  font-variant-numeric: tabular-nums;
`

export const FarmingGrid = styled.div`
  display: grid;
  grid-template-columns: 58px minmax(110px, 1fr) 54px minmax(86px, 110px) minmax(160px, 220px);
  align-items: center;
  gap: 8px 10px;
  font-size: ${FONT_SIZE.body}px;
  font-variant-numeric: tabular-nums;

  @container lp (max-width: 600px) {
    grid-template-columns: 56px minmax(0, 1fr) 54px;
  }
`

export const FarmingHeaderGrid = styled(FarmingGrid)`
  @container lp (max-width: 600px) {
    display: none;
  }
`

export const FarmingDetailGroup = styled.div`
  display: contents;

  @container lp (max-width: 600px) {
    grid-column: 1 / -1;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 10px;
  }
`

export const FarmingMobileLabel = styled.span`
  display: none;

  @container lp (max-width: 600px) {
    display: inline;
  }
`

export const TableWrap = styled.div`
  width: 100%;
  max-width: 100%;
  overflow: auto;

  & table.bp6-html-table {
    table-layout: auto;
  }

  &::-webkit-scrollbar {
    height: 8px;
    width: 8px;
  }

  &::-webkit-scrollbar-track {
    background: transparent;
  }

  &::-webkit-scrollbar-thumb {
    background: var(--lp-border);
    border-radius: 4px;
  }

  &::-webkit-scrollbar-thumb:hover {
    background: var(--lp-text-subtle);
  }
`

export const SectionCard = styled(Card)`
  && {
    padding: 12px 14px;
    margin-bottom: 12px;
  }
`

export const SyncGrid = styled.div`
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
  margin-bottom: 12px;

  @container lp (max-width: 600px) {
    grid-template-columns: 1fr;
  }
`

export const ResourceGrid = styled.div`
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 150px), 1fr));
  gap: 8px;
`

export const ResourceTile = styled.div<{ $short?: boolean }>`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 10px;
  border-radius: 3px;
  font-variant-numeric: tabular-nums;
  background: ${props => (props.$short ? 'var(--lp-danger-soft)' : 'var(--lp-surface-subtle)')};
  border: 1px solid ${props => (props.$short ? 'var(--lp-danger-border)' : 'var(--lp-border)')};
`

export const FilterBar = styled.div`
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-bottom: 10px;
`

export const FilterRow = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 8px;
`

export const FilterCardButton = styled.button<{ $checked?: boolean }>`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 4px 10px;
  min-height: 30px;
  border-radius: 3px;
  font-size: ${FONT_SIZE.meta}px;
  line-height: 1.3;
  cursor: pointer;
  user-select: none;
  border: 1px solid ${props => (props.$checked ? 'var(--lp-primary)' : 'var(--lp-border)')};
  background: ${props => (props.$checked ? 'var(--lp-primary)' : 'var(--lp-surface-subtle)')};
  color: ${props => (props.$checked ? '#fff' : 'inherit')};
  transition: background 0.12s ease, border-color 0.12s ease;

  &:hover {
    border-color: var(--lp-primary);
    background: ${props => (props.$checked ? 'var(--lp-primary)' : 'var(--lp-primary-soft)')};
  }
`

export const FilterPopoverBody = styled.div`
  padding: 12px 14px;
  width: 520px;
  max-width: calc(100vw - 32px);
  max-height: 75vh;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 12px;
`

export const FilterSectionTitle = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: ${FONT_SIZE.meta}px;
  font-weight: 600;
  color: var(--lp-text-muted);
  margin-bottom: 6px;
`

export const FilterCardGrid = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
`

export const DockShipGrid = styled.div`
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 300px), 1fr));
  gap: 10px;
`

const dockCardAccent = (status?: RemodelStatus): string => {
  if (status === 'ready') return 'var(--lp-success)'
  if (status === 'convertible') return 'var(--lp-warning)'
  return 'var(--lp-primary)'
}

export const DockShipCard = styled(Card)<{ $status?: RemodelStatus }>`
  && {
    padding: 10px 12px;
    display: flex;
    align-items: flex-start;
    gap: 8px;
    cursor: pointer;
    border-left: 3px solid ${props => dockCardAccent(props.$status)};
    transition: background 0.12s ease, border-color 0.12s ease;
    min-width: 0;

    &:hover {
      background: var(--lp-primary-soft);
    }
  }
`

export const RemodelChainRow = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 4px;
  padding: 8px 10px;
  border-radius: 3px;
  background: var(--lp-surface-subtle);
  border: 1px solid var(--lp-border);
`

const chainNodeStyle = (role?: RemodelNodeRole): string => {
  switch (role) {
    case 'current':
      return `
        border-color: var(--lp-primary);
        background: var(--lp-primary-soft);
        font-weight: 600;
      `
    case 'ready':
      return `
        border-color: var(--lp-success-border);
        background: var(--lp-success-soft);
      `
    case 'cycle':
      return `
        border-color: var(--lp-warning-border);
        background: var(--lp-warning-soft);
      `
    case 'past':
      return `
        border-color: var(--lp-divider);
        opacity: 0.65;
      `
    default:
      return `
        border-color: var(--lp-border);
      `
  }
}

export const ChainNodeBox = styled.div<{
  $role?: RemodelNodeRole
  $clickable?: boolean
  $highlighted?: boolean
}>`
  display: inline-flex;
  flex-direction: column;
  align-items: center;
  padding: 5px 9px;
  border-radius: 3px;
  border: 1px solid var(--lp-border);
  font-size: ${FONT_SIZE.caption}px;
  line-height: 1.3;
  cursor: ${props => (props.$clickable ? 'pointer' : 'default')};
  outline: ${props => (props.$highlighted ? '2px solid var(--lp-primary)' : 'none')};
  ${props => chainNodeStyle(props.$role)}
`

export const ChainEdge = styled.div<{ $ready?: boolean }>`
  display: inline-flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 0 3px;
  font-size: ${FONT_SIZE.caption}px;
  color: ${props => (props.$ready ? 'var(--lp-success)' : 'var(--lp-text-subtle)')};
  font-variant-numeric: tabular-nums;
`

export const StepDetailRow = styled.div<{ $highlighted?: boolean }>`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 12px;
  padding: 8px 10px;
  border-radius: 3px;
  border: 1px solid ${props => (props.$highlighted ? 'var(--lp-primary)' : 'var(--lp-divider)')};
  background: ${props => (props.$highlighted ? 'var(--lp-primary-soft)' : 'transparent')};
  margin-bottom: 6px;
`
