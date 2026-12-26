import React, { Component } from 'react'
import PropTypes from 'prop-types'
import { connect } from 'react-redux'
import { createSelector } from 'reselect'
import { Button, InputGroup, Tab, Tabs, Tag, Classes, Intent, Icon, Popover } from '@blueprintjs/core'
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

const { __ } = window.i18n['poi-plugin-leveling-plan']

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

class ShipSelectorMenu extends Component {
  static propTypes = {
    ships: PropTypes.array.isRequired,
    onSelect: PropTypes.func.isRequired,
    mode: PropTypes.string,
    activePlanByShipId: PropTypes.object,
  }

  constructor(props) {
    super(props)

    this.state = {
      query: '',
      selectedTab: 'all',
    }

    this.fuse = new Fuse(props.ships, {
      keys: ['api_name', 'api_yomi'],
      shouldSort: true,
      threshold: 0.3,
      ignoreLocation: true,
    })
  }

  componentDidUpdate(prevProps) {
    if (this.props.ships !== prevProps.ships) {
      this.fuse.setCollection(this.props.ships)
    }
  }

  handleQueryChange = (e) => {
    this.setState({ query: e.target.value })
  }

  handleClear = () => {
    this.setState({ query: '' })
  }

  handleTabChange = (selectedTab) => {
    this.setState({ selectedTab })
  }

  handleSelect = (shipId) => () => {
    this.props.onSelect(shipId)
  }

  renderShipList(type, rankMap) {
    const { ships, mode, activePlanByShipId } = this.props
    const isMaster = mode === 'master'
    const allowedStypes = type === 'all' ? null : (catMap[type] || [])

    const sortOrders = isMaster
      ? [
        ship => (rankMap ? rankMap.get(ship.api_id) : 0),
        ship => ship.api_name,
      ]
      : [
        ship => (rankMap ? rankMap.get(ship.api_id) : 0),
        ship => -ship.api_lv,
        ship => -ship.api_exp,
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
                Classes.MENU_ITEM
              )}
            >
              {!isMaster && <ShipLv>Lv.{ship.api_lv}</ShipLv>}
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

  render() {
    const { query, selectedTab } = this.state

    let rankMap = null
    if (query) {
      rankMap = new Map()
      this.fuse.search(query).forEach((result, idx) => {
        rankMap.set(result.item.api_id, idx)
      })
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
              panel={type === selectedTab ? this.renderShipList(type, rankMap) : null}
            />
          ))}
        </Tabs>
      </Wrapper>
    )
  }
}

class ShipSelectorImpl extends Component {
  static propTypes = {
    value: PropTypes.oneOfType([PropTypes.string, PropTypes.number]),
    onChange: PropTypes.func.isRequired,
    disabled: PropTypes.bool,
    placeholder: PropTypes.string,
    ships: PropTypes.array.isRequired,
    mode: PropTypes.string,
    activePlanByShipId: PropTypes.object,
  }

  handleSelect = (shipId) => {
    this.props.onChange(shipId)
  }

  render() {
    const { value, disabled, placeholder, ships, mode, activePlanByShipId } = this.props
    const isMaster = mode === 'master'

    const selectedShip = value
      ? _.find(ships, s => s.api_id === parseInt(value, 10))
      : null

    const buttonText = selectedShip
      ? (isMaster ? selectedShip.api_name : `${selectedShip.api_name} (Lv.${selectedShip.api_lv})`)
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
  (ships, activePlanByShipId) => ({
    ships,
    activePlanByShipId,
    mode: 'instance',
  })
)

const mapStateToPropsMaster = createSelector(
  [masterShipMenuDataSelector],
  (ships) => ({
    ships,
    mode: 'master',
  })
)

const ShipSelector = connect(mapStateToProps)(ShipSelectorImpl)
const MasterShipSelector = connect(mapStateToPropsMaster)(ShipSelectorImpl)

export { ShipSelector as default, MasterShipSelector }
