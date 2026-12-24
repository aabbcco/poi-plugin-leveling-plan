import React, { Component } from 'react'
import PropTypes from 'prop-types'
import styled from 'styled-components'

let cachedHostAvatar
let loadAttempted = false

const loadHostAvatar = () => {
  if (!loadAttempted) {
    loadAttempted = true
    try {
      /* eslint-disable-next-line global-require */
      const mod = require('views/components/etc/avatar')
      cachedHostAvatar = mod && mod.Avatar ? mod.Avatar : null
    } catch (error) {
      console.warn('[LevelingPlan] Host Avatar component unavailable, falling back to text-only cards:', error.message)
      cachedHostAvatar = null
    }
  }
  return cachedHostAvatar
}

const HEADER_HEIGHT = 46
const HEADER_WIDTH = 160
const MINI_HEIGHT = 26
const MINI_WIDTH = 96

const HeaderBannerFrame = styled.div`
  position: relative;
  flex-shrink: 0;
  align-self: flex-start;
  overflow: hidden;
  width: ${HEADER_WIDTH}px;
  height: ${HEADER_HEIGHT}px;
  margin-left: -14px;
  margin-right: -10px;
  pointer-events: none;

  @container lp-card (max-width: 520px) {
    width: 112px;
    margin-right: -6px;
  }
`

const MiniFrame = styled.div`
  position: relative;
  flex-shrink: 0;
  overflow: hidden;
  width: ${MINI_WIDTH}px;
  height: ${MINI_HEIGHT}px;
  border-radius: 3px;
  pointer-events: none;

  @container lp (max-width: 620px) {
    width: 76px;
  }
`

const BannerInner = styled.div`
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;

  .ship-avatar-container {
    width: 100% !important;
    height: 100% !important;
  }
`

class AvatarErrorBoundary extends Component {
  static propTypes = {
    children: PropTypes.node.isRequired,
  }

  state = { hasError: false }

  static getDerivedStateFromError() {
    return { hasError: true }
  }

  render() {
    const { hasError } = this.state
    const { children } = this.props
    if (hasError) {
      return null
    }
    return children
  }
}

export const ShipAvatarBanner = React.memo(({
  shipMasterId,
  enabled = true,
  variant = 'card',
  AvatarComponent,
}) => {
  if (!enabled || !shipMasterId) return null

  const HostAvatar = AvatarComponent !== undefined ? AvatarComponent : loadHostAvatar()
  if (!HostAvatar) return null

  if (variant === 'mini') {
    return (
      <AvatarErrorBoundary key={shipMasterId}>
        <MiniFrame $variant="mini" aria-hidden="true">
          <BannerInner>
            <HostAvatar
              mstId={shipMasterId}
              height={MINI_HEIGHT}
              useFixedWidth={false}
              useDefaultBG={false}
            />
          </BannerInner>
        </MiniFrame>
      </AvatarErrorBoundary>
    )
  }

  return (
    <AvatarErrorBoundary key={shipMasterId}>
      <HeaderBannerFrame $variant="card" aria-hidden="true">
        <BannerInner>
          <HostAvatar
            mstId={shipMasterId}
            height={HEADER_HEIGHT}
            useFixedWidth={false}
            useDefaultBG={false}
          />
        </BannerInner>
      </HeaderBannerFrame>
    </AvatarErrorBoundary>
  )
})

ShipAvatarBanner.propTypes = {
  shipMasterId: PropTypes.number,
  enabled: PropTypes.bool,
  variant: PropTypes.oneOf(['card', 'mini']),
  AvatarComponent: PropTypes.elementType,
}

export default ShipAvatarBanner
