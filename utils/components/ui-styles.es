import styled from 'styled-components'
import { Card } from '@blueprintjs/core'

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
  padding: 0 40px 0 14px;
  min-height: 40px;
  border-bottom: 1px solid var(--lp-divider);
  background: var(--lp-surface-subtle);
  flex-shrink: 0;

  .bp6-tabs {
    min-width: 0;
    overflow-x: auto;
  }

  .bp6-tabs > .bp6-tab-list {
    gap: 16px;
  }

  .bp6-tab {
    line-height: 38px;
    font-size: 13px;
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

export const PlanCard = styled(Card)`
  && {
    position: relative;
    padding: 0;
    margin-bottom: 10px;
    overflow: hidden;
    border-left: 3px solid ${props => (props.$completed ? 'var(--lp-success)' : 'var(--lp-primary)')};
    opacity: ${props => (props.$completed ? 0.78 : 1)};
  }
`

export const PlanCardHeader = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-height: 40px;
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
  padding: 9px 14px 10px;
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
  font-size: 15px;
  line-height: 1.25;
`

export const LevelSpan = styled.span`
  font-size: 12px;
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
  font-size: 12px;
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
  font-size: 12px;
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
  font-size: 12px;
  font-variant-numeric: tabular-nums;
`

export const FarmingGrid = styled.div`
  display: grid;
  grid-template-columns: 52px minmax(88px, 1fr) 50px 72px minmax(140px, 210px);
  align-items: center;
  gap: 10px;
  font-size: 12px;
  font-variant-numeric: tabular-nums;

  @media (max-width: 620px) {
    grid-template-columns: 48px 1fr 48px;
  }
`

export const FarmingHideSm = styled.div`
  @media (max-width: 620px) {
    display: none;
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

  @media (max-width: 600px) {
    grid-template-columns: 1fr;
  }
`

export const ResourceGrid = styled.div`
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
  gap: 8px;
`

export const ResourceTile = styled.div`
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
