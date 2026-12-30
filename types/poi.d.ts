interface PoiConfig {
  get<T>(path: string, defaultValue: T): T
  get<T = unknown>(path: string): T | undefined
  set(path: string, value: unknown): void
}

interface PoiI18nNamespace {
  __(key: string, ...args: unknown[]): string
}

interface Window {
  config: PoiConfig
  getStore: <T = unknown>(path?: string) => T | undefined
  i18n: { 'poi-plugin-leveling-plan': PoiI18nNamespace } & Record<string, PoiI18nNamespace | undefined>
  toast?: (message: string, options?: { type?: string }) => void
  notify?: (title: string, message?: string) => void
  isWindowMode?: boolean
}

declare module 'views/utils/selectors' {
  export const constSelector: (
    state: import('./domain').PoiRootState,
  ) => import('./domain').PoiConstState
  export const shipsSelector: (
    state: import('./domain').PoiRootState,
  ) => import('./domain').ShipMap | import('./domain').ShipInstance[] | undefined
}

declare module 'views/create-store' {
  export const store: import('redux').Store<import('./domain').PoiRootState> | undefined
}

declare module 'views/components/etc/icon' {
  export const MaterialIcon: import('react').ComponentType<{
    materialId: number
    className?: string
  }>
  export const SlotitemIcon: import('react').ComponentType<{
    slotitemId: number
    className?: string
  }>
}

declare module 'views/components/etc/avatar' {
  export const Avatar: import('react').ComponentType<{
    mstId: number
    height?: number
    useFixedWidth?: boolean
    useDefaultBG?: boolean
    className?: string
  }>
}
