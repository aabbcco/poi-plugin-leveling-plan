import classnames from 'classnames'
import React, { Component } from 'react'
import { resolve } from 'path'
import { connect } from 'react-redux'
import { MaterialIcon } from 'views/components/etc/icon'
import { getUseitemIcon, initUseitemIcons } from '../../services/useitem-icons'
import type { PoiRootState } from '../../types/domain'

const fallback = resolve(__dirname, '../../assets/icon/useitem.svg')

const MATERIAL_MAP: Record<number, number> = {
  1: 6,
  2: 5,
  3: 7,
  4: 8,
}

const LABEL_MAP: Record<number, string> = {
  58: '図',
  65: '甲',
  100: '技',
}

export interface UseitemIconOwnProps {
  useitemId: number
  className?: string
}

interface UseitemIconStateProps {
  serverIp: string
}

type UseitemIconProps = UseitemIconOwnProps & UseitemIconStateProps

interface UseitemIconState {
  spritesheetLoaded: boolean
}

class StaticUseitemIcon extends Component<UseitemIconProps, UseitemIconState> {
  static defaultProps = {
    className: '',
  }

  state: UseitemIconState = {
    spritesheetLoaded: false,
  }

  unmounted = false

  loadKey: string | null = null

  componentDidMount(): void {
    this.loadSpritesheet()
  }

  componentDidUpdate(prevProps: UseitemIconProps): void {
    if (
      prevProps.serverIp !== this.props.serverIp ||
      prevProps.useitemId !== this.props.useitemId
    ) {
      this.loadSpritesheet()
    }
  }

  componentWillUnmount(): void {
    this.unmounted = true
  }

  loadSpritesheet = (): void => {
    const { serverIp, useitemId } = this.props
    if (!serverIp || MATERIAL_MAP[useitemId] !== undefined) return

    const loadKey = `${serverIp}:${useitemId}`
    if (this.loadKey === loadKey) return
    this.loadKey = loadKey

    initUseitemIcons(serverIp).then(() => {
      if (!this.unmounted && this.loadKey === loadKey) {
        this.setState({ spritesheetLoaded: true })
      }
    })
  }

  getSpritesheetSrc = (): string | null => {
    return getUseitemIcon(this.props.useitemId)
  }

  render(): React.ReactElement {
    const { useitemId, className } = this.props
    const spritesheetSrc = this.getSpritesheetSrc()
    if (spritesheetSrc) {
      return (
        <img
          src={spritesheetSrc}
          alt={`useitem #${useitemId}`}
          className={classnames('png', className, 'useitem-icon')}
        />
      )
    }

    const materialId = MATERIAL_MAP[useitemId]
    if (materialId !== undefined) {
      return (
        <MaterialIcon
          materialId={materialId}
          className={className}
        />
      )
    }

    const label = LABEL_MAP[useitemId]
    if (label) {
      return (
        <span
          className={classnames('png', className, 'useitem-icon', 'useitem-label')}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            width: 18,
            height: 18,
            fontSize: 10,
            fontWeight: 'bold',
            color: '#888',
            border: '1px solid #888',
            borderRadius: 3,
            opacity: 0.7,
          }}
        >
          {label}
        </span>
      )
    }

    return (
      <img
        src={fallback}
        alt={`useitem #${useitemId}`}
        className={classnames('svg', className, 'useitem-icon')}
      />
    )
  }
}

const mapStateToProps = (state: PoiRootState): UseitemIconStateProps => ({
  serverIp: state.info?.server?.ip ?? '',
})

const UseitemIcon = connect(mapStateToProps)(StaticUseitemIcon)

export { UseitemIcon }
