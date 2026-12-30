import React, { Component } from 'react'
import styled from 'styled-components'

interface HostAvatarProps {
  mstId: number
  height?: number
  useFixedWidth?: boolean
  useDefaultBG?: boolean
  className?: string
}

type HostAvatarComponent = React.ComponentType<HostAvatarProps>

let cachedHostAvatar: HostAvatarComponent | null = null
let loadAttempted = false

const loadHostAvatar = (): HostAvatarComponent | null => {
  if (!loadAttempted) {
    loadAttempted = true
    try {
      /* eslint-disable-next-line global-require */
      const mod = require('views/components/etc/avatar') as { Avatar?: HostAvatarComponent } | undefined
      cachedHostAvatar = mod && mod.Avatar ? mod.Avatar : null
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      console.warn('[LevelingPlan] Host Avatar component unavailable, falling back to text-only cards:', message)
      cachedHostAvatar = null
    }
  }
  return cachedHostAvatar
}

const HEADER_HEIGHT = 46
const HEADER_WIDTH = 160
const MINI_HEIGHT = 26
const MINI_WIDTH = 96

const HeaderBannerFrame = styled.div<{ $variant: 'card' }>`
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

const MiniFrame = styled.div<{ $variant: 'mini' }>`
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

interface AvatarErrorBoundaryProps {
  children: React.ReactNode
}

interface AvatarErrorBoundaryState {
  hasError: boolean
}

class AvatarErrorBoundary extends Component<AvatarErrorBoundaryProps, AvatarErrorBoundaryState> {
  state: AvatarErrorBoundaryState = { hasError: false }

  static getDerivedStateFromError(): AvatarErrorBoundaryState {
    return { hasError: true }
  }

  render(): React.ReactNode {
    const { hasError } = this.state
    const { children } = this.props
    if (hasError) {
      return null
    }
    return children
  }
}

export interface ShipAvatarBannerProps {
  shipMasterId: number
  enabled?: boolean
  variant?: 'card' | 'mini'
  AvatarComponent?: HostAvatarComponent | null
}

export const ShipAvatarBanner = React.memo<ShipAvatarBannerProps>(({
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

export default ShipAvatarBanner
