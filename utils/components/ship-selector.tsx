import React, { Component } from 'react'
import { connect } from 'react-redux'
import { createSelector } from 'reselect'
import { Button, InputGroup, Tab, Tabs, Tag, Classes, Intent, Icon, Popover } from '@blueprintjs/core'
import type { TabId } from '@blueprintjs/core'
import classnames from 'classnames'
import _ from 'lodash'
import Fuse from 'fuse.js'
import styled from 'styled-components'
import {
  shipMenuDataSelector,
  masterShipMenuDataSelector,
  activePlanByShipIdSelector,
} from '../../utils/selectors'
import { catMap, searchOptions } from '../../utils/constants'
import type { MasterShipMenuItem, NormalPlan, ShipMenuItem } from '../../types/domain'

const { __ } = window.i18n['poi-plugin-leveling-plan']

type ShipSelectorMode = 'instance' | 'master'
type ShipSelectorOption = ShipMenuItem | MasterShipMenuItem

const Wrapper = styled.div`
  padding: 6px;

  .bp6-tab-panel {
    margin-top: 0;
  }
`

const ShipList = styled.ul`
  padding: 0;
  margin: 0;
  height: 24em;
  max-height: calc(100vh - 14em);
  overflow-y: auto;
  width: min(20em, calc(100vw - 140px));

  span {
    cursor: pointer;
  }
`

const ShipItem = styled.li`
  display: flex;
  align-items: center;
  padding: 0.45em 0.9em;
`

const ShipLv = styled.span`
  width: 4.2em;
  flex-shrink: 0;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
  opacity: 0.8;
`

const ShipName = styled.span`
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`

interface ShipSelectorMenuProps {
  ships: ShipSelectorOption[]
  onSelect: (shipId: number) => void
  mode?: ShipSelectorMode
  activePlanByShipId?: Record<number, NormalPlan>
}

interface ShipSelectorMenuState {
  query: string
  selectedTab: string
}

class ShipSelectorMenu extends Component<ShipSelectorMenuProps, ShipSelectorMenuState> {
  fuse: Fuse<ShipSelectorOption>

  constructor(props: ShipSelectorMenuProps) {
    super(props)

    this.state = {
      query: '',
      selectedTab: 'all',
    }

    this.fuse = new Fuse<ShipSelectorOption>(props.ships, {
      keys: ['api_name', 'api_yomi'],
      shouldSort: true,
      threshold: 0.3,
      ignoreLocation: true,
    })
  }

  componentDidUpdate(prevProps: ShipSelectorMenuProps): void {
    if (this.props.ships !== prevProps.ships) {
      this.fuse.setCollection(this.props.ships)
    }
  }

  handleQueryChange = (e: React.ChangeEvent<HTMLInputElement>): void => {
    this.setState({ query: e.target.value })
  }

  handleClear = (): void => {
    this.setState({ query: '' })
  }

  handleTabChange = (selectedTab: TabId): void => {
    this.setState({ selectedTab: String(selectedTab) })
  }

  handleSelect = (shipId: number) => (): void => {
    this.props.onSelect(shipId)
  }

  renderShipList(type: string, rankMap: Map<number, number> | null): React.ReactElement {
    const { ships, mode, activePlanByShipId } = this.props
    const isMaster = mode === 'master'
    const allowedStypes = type === 'all' ? null : (catMap[type] || [])

    const sortOrders: Array<(ship: ShipSelectorOption) => number | string> = isMaster
      ? [
        ship => (rankMap ? (rankMap.get(ship.api_id) ?? 0) : 0),
        ship => ship.api_name,
      ]
      : [
        ship => (rankMap ? (rankMap.get(ship.api_id) ?? 0) : 0),
        ship => ('api_lv' in ship ? -ship.api_lv : 0),
        ship => ('api_exp' in ship ? -ship.api_exp : 0),
      ]

    return (
      <ShipList>
        {_(ships)
          .filter(ship => !allowedStypes || allowedStypes.includes(ship.api_stype))
          .filter(ship => !rankMap || rankMap.has(ship.api_id))
          .sortBy(sortOrders)
          .map(ship => (
            <ShipItem
              key={ship.api_id}
              onClick={this.handleSelect(ship.api_id)}
              className={classnames(
                Classes.POPOVER_DISMISS,
                Classes.MENU_ITEM,
              )}
            >
              {!isMaster && 'api_lv' in ship && <ShipLv>Lv.{ship.api_lv}</ShipLv>}
              <ShipName className={Classes.FILL}>{ship.api_name}</ShipName>
              {!isMaster && activePlanByShipId && activePlanByShipId[ship.api_id] && (
                <Tag minimal intent={Intent.PRIMARY} style={{ flexShrink: 0 }}>
                  {__('In Plan')}
                </Tag>
              )}
            </ShipItem>
          ))
          .value()}
      </ShipList>
    )
  }

  render(): React.ReactNode {
    const { query, selectedTab } = this.state

    let rankMap: Map<number, number> | null = null
    if (query) {
      const map = new Map<number, number>()
      this.fuse.search(query).forEach((result, idx) => {
        map.set(result.item.api_id, idx)
      })
      rankMap = map
    }

    return (
      <Wrapper>
        <InputGroup
          leftIcon="search"
          value={query}
          placeholder={__('Search')}
          onChange={this.handleQueryChange}
          style={{ marginBottom: 6 }}
          rightElement={query ? (
            <Button
              variant="minimal"
              onClick={this.handleClear}
              intent={Intent.WARNING}
              icon={<Icon icon="cross" />}
            />
          ) : undefined}
        />

        <Tabs
          vertical
          id="ship-selection"
          selectedTabId={selectedTab}
          onChange={this.handleTabChange}
          renderActiveTabPanelOnly
        >
          {searchOptions.map(({ name, value: type }) => (
            <Tab
              key={type}
              id={type}
              title={__(name)}
              panel={type === selectedTab ? this.renderShipList(type, rankMap) : undefined}
            />
          ))}
        </Tabs>
      </Wrapper>
    )
  }
}

interface ShipSelectorOwnProps {
  value?: string | number
  onChange: (shipId: number) => void
  disabled?: boolean
  placeholder?: string
}

interface ShipSelectorStateProps {
  ships: ShipSelectorOption[]
  mode?: ShipSelectorMode
  activePlanByShipId?: Record<number, NormalPlan>
}

type ShipSelectorImplProps = ShipSelectorOwnProps & ShipSelectorStateProps

class ShipSelectorImpl extends Component<ShipSelectorImplProps> {
  handleSelect = (shipId: number): void => {
    this.props.onChange(shipId)
  }

  render(): React.ReactNode {
    const { value, disabled, placeholder, ships, mode, activePlanByShipId } = this.props
    const isMaster = mode === 'master'

    const selectedShip = value
      ? _.find(ships, s => s.api_id === parseInt(String(value), 10))
      : null

    const buttonText = selectedShip
      ? (isMaster || !('api_lv' in selectedShip)
        ? selectedShip.api_name
        : `${selectedShip.api_name} (Lv.${selectedShip.api_lv})`)
      : (placeholder || __('Select a ship'))

    return (
      <Popover
        content={
          <ShipSelectorMenu
            ships={ships}
            onSelect={this.handleSelect}
            mode={mode}
            activePlanByShipId={activePlanByShipId}
          />
        }
        disabled={disabled}
        placement="bottom-start"
        popoverClassName="lp-popover"
        targetTagName="div"
      >
        <Button
          disabled={disabled}
          text={buttonText}
          endIcon="caret-down"
          alignText="start"
          fill
        />
      </Popover>
    )
  }
}

const mapStateToProps = createSelector(
  [shipMenuDataSelector, activePlanByShipIdSelector],
  (ships, activePlanByShipId): ShipSelectorStateProps => ({
    ships,
    activePlanByShipId,
    mode: 'instance',
  }),
)

const mapStateToPropsMaster = createSelector(
  [masterShipMenuDataSelector],
  (ships): ShipSelectorStateProps => ({
    ships,
    mode: 'master',
  }),
)

const ShipSelector = connect(mapStateToProps)(ShipSelectorImpl)
const MasterShipSelector = connect(mapStateToPropsMaster)(ShipSelectorImpl)

export { ShipSelector as default, MasterShipSelector }
