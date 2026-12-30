import React, { Component } from 'react'
import { Button, InputGroup, Menu, MenuItem, Tag, Tab, Tabs, Popover, Icon, Intent } from '@blueprintjs/core'
import type { TabId } from '@blueprintjs/core'
import { EXP_BY_POI_DB, frequentMaps, WORLD_NAMES } from '../../utils/constants'
import { formatMapName } from '../../utils/plan-helpers'
import { FONT_SIZE } from './ui-styles'

const { __ } = window.i18n['poi-plugin-leveling-plan']

const getWorldGroups = (): Record<string, string[]> => {
  const groups: Record<string, string[]> = {}
  Object.keys(EXP_BY_POI_DB).sort((a, b) => Number(a) - Number(b)).forEach(id => {
    const world = String(Math.floor(Number(id) / 10))
    let bucket = groups[world]
    if (!bucket) {
      bucket = []
      groups[world] = bucket
    }
    bucket.push(id)
  })
  return groups
}

interface MapSelectorProps<T extends string | number = string | number> {
  value?: ReadonlyArray<T>
  onChange: (maps: Array<T | string>) => void
}

interface MapSelectorState {
  isOpen: boolean
  searchQuery: string
  activeWorld: string | null
}

class MapSelector<T extends string | number = string | number> extends Component<MapSelectorProps<T>, MapSelectorState> {
  worldGroups: Record<string, string[]>

  worlds: string[]

  constructor(props: MapSelectorProps<T>) {
    super(props)
    this.worldGroups = getWorldGroups()
    this.worlds = Object.keys(this.worldGroups).sort((a, b) => Number(a) - Number(b))
    this.state = {
      isOpen: false,
      searchQuery: '',
      activeWorld: this.worlds[0] ?? null,
    }
  }

  toggleMap = (mapId: string | number): void => {
    const { value = [], onChange } = this.props
    const mapIdStr = String(mapId)
    if (value.map(String).includes(mapIdStr)) {
      onChange(value.filter(id => String(id) !== mapIdStr))
    } else {
      onChange([...value, mapIdStr])
    }
  }

  handleTagRemove = (mapId: string | number): void => {
    const { value = [], onChange } = this.props
    onChange(value.filter(id => String(id) !== String(mapId)))
  }

  closePopover = (): void => {
    this.setState({ isOpen: false, searchQuery: '' })
  }

  renderPopoverContent = (): React.ReactElement => {
    const { value = [] } = this.props
    const { activeWorld, searchQuery } = this.state
    const valueStrings = value.map(String)

    const trimmedQuery = searchQuery.trim()
    const filteredMaps = trimmedQuery
      ? Object.keys(EXP_BY_POI_DB).filter(id => formatMapName(id).includes(trimmedQuery))
      : null

    return (
      <div style={{ minWidth: 'min(280px, calc(100vw - 32px))', padding: 8 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
          <strong style={{ fontSize: FONT_SIZE.body }}>{__('Select maps')}</strong>
          <Button variant="minimal" icon="cross" aria-label={__('Cancel')} onClick={this.closePopover} />
        </div>
        <div style={{ marginBottom: 8 }}>
          <InputGroup
            leftIcon="search"
            placeholder={__('Search map')}
            value={searchQuery}
            onChange={e => this.setState({ searchQuery: e.target.value })}
          />
        </div>
        {filteredMaps ? (
          <Menu style={{ maxHeight: 240, overflowY: 'auto' }}>
            {filteredMaps.map(mapId => (
              <MenuItem
                key={mapId}
                text={formatMapName(mapId)}
                icon={valueStrings.includes(mapId) ? 'tick' : 'blank'}
                onClick={() => this.toggleMap(mapId)}
                shouldDismissPopover={false}
              />
            ))}
            {filteredMaps.length === 0 && (
              <div style={{ padding: 8, opacity: 0.65 }}>{__('No results')}</div>
            )}
          </Menu>
        ) : (
          <Tabs
            id="map-world-tabs"
            selectedTabId={activeWorld ?? undefined}
            onChange={(id: TabId) => this.setState({ activeWorld: String(id) })}
            renderActiveTabPanelOnly
            vertical
          >
            {this.worlds.map(world => (
              <Tab
                key={world}
                id={world}
                title={`${world} · ${WORLD_NAMES[world] || ''}`}
                panel={(
                  <Menu style={{ maxHeight: 240, overflowY: 'auto', minWidth: 120 }}>
                    {(this.worldGroups[world] || []).map(mapId => (
                      <MenuItem
                        key={mapId}
                        text={formatMapName(mapId)}
                        icon={valueStrings.includes(mapId) ? 'tick' : 'blank'}
                        onClick={() => this.toggleMap(mapId)}
                        shouldDismissPopover={false}
                      />
                    ))}
                  </Menu>
                )}
              />
            ))}
          </Tabs>
        )}
      </div>
    )
  }

  render(): React.ReactNode {
    const { value = [] } = this.props
    const valueStrings = value.map(String)
    const selectedMaps = valueStrings.filter(id => EXP_BY_POI_DB[id] !== undefined)

    return (
      <div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginBottom: 8 }}>
          {frequentMaps.map(mapId => {
            const idStr = String(mapId)
            const isSelected = valueStrings.includes(idStr)
            return (
              <Tag
                key={mapId}
                interactive
                minimal={!isSelected}
                intent={isSelected ? Intent.PRIMARY : Intent.NONE}
                className="lp-tabular"
                onClick={() => this.toggleMap(mapId)}
              >
                {formatMapName(idStr)}
              </Tag>
            )
          })}
        </div>
        <Popover
          isOpen={this.state.isOpen}
          onInteraction={(nextOpenState: boolean) => this.setState(prev => ({
            isOpen: nextOpenState,
            searchQuery: nextOpenState ? prev.searchQuery : '',
          }))}
          minimal
          placement="bottom-start"
          popoverClassName="lp-popover"
          content={this.state.isOpen ? this.renderPopoverContent() : undefined}
          targetTagName="div"
        >
          <div
            role="button"
            tabIndex={0}
            className="bp6-input"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
              minHeight: 32,
              height: 'auto',
              padding: '4px 8px',
              cursor: 'pointer',
            }}
          >
            {selectedMaps.length > 0 ? (
              <span style={{ display: 'inline-flex', flexWrap: 'wrap', gap: 4 }}>
                {selectedMaps.map(mapId => (
                  <Tag
                    key={mapId}
                    minimal
                    intent={Intent.PRIMARY}
                    onRemove={e => {
                      e.stopPropagation()
                      this.handleTagRemove(mapId)
                    }}
                  >
                    {formatMapName(mapId)}
                  </Tag>
                ))}
              </span>
            ) : (
              <span style={{ opacity: 0.65 }}>{__('Click to select maps')}</span>
            )}
            <Icon icon="double-caret-vertical" style={{ flexShrink: 0, opacity: 0.7 }} />
          </div>
        </Popover>
      </div>
    )
  }
}

export default MapSelector
