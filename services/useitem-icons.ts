const SPRITESHEET_PATH = '/kcs2/img/common/common_itemicons'

interface SpritesheetFrame {
  frame: {
    x: number
    y: number
    w: number
    h: number
  }
}

interface SpritesheetConfig {
  frames: Record<string, SpritesheetFrame>
}

type UseitemIconMap = Record<string, string>

let icons: UseitemIconMap | null = null
let loadedServerIp: string | null = null
let loadingPromise: Promise<UseitemIconMap | null> | null = null
let loadingServerIp: string | null = null

async function fetchAndUnpack(serverIp: string): Promise<UseitemIconMap> {
  const pngUrl = `http://${serverIp}${SPRITESHEET_PATH}.png`
  const jsonUrl = `http://${serverIp}${SPRITESHEET_PATH}.json`

  const [pngBlob, configJSON] = await Promise.all([
    fetch(pngUrl).then(r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.blob() }),
    fetch(jsonUrl).then(r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json() as Promise<SpritesheetConfig> }),
  ])

  const textureBlobURL = URL.createObjectURL(pngBlob)
  return new Promise<UseitemIconMap>((resolve, reject) => {
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d')
    if (!ctx) {
      URL.revokeObjectURL(textureBlobURL)
      reject(new Error('Failed to get 2D canvas context'))
      return
    }
    const img = new Image()

    img.onload = () => {
      if (!configJSON || !configJSON.frames || typeof configJSON.frames !== 'object') {
        URL.revokeObjectURL(textureBlobURL)
        reject(new Error('Invalid spritesheet config'))
        return
      }
      const nextIcons: UseitemIconMap = {}
      for (const [key, item] of Object.entries(configJSON.frames)) {
        const { x, y, w, h } = item.frame
        canvas.width = w
        canvas.height = h
        ctx.clearRect(0, 0, w, h)
        ctx.drawImage(img, x, y, w, h, 0, 0, w, h)
        nextIcons[key] = canvas.toDataURL('image/webp')
      }
      URL.revokeObjectURL(textureBlobURL)
      resolve(nextIcons)
    }

    img.onerror = () => {
      URL.revokeObjectURL(textureBlobURL)
      reject(new Error('Failed to load spritesheet image'))
    }

    img.src = textureBlobURL
  })
}

export function initUseitemIcons(serverIp: string): Promise<UseitemIconMap | null> {
  if (!serverIp) return Promise.resolve(null)

  if (icons && loadedServerIp === serverIp) return Promise.resolve(icons)
  if (loadingPromise && loadingServerIp === serverIp) return loadingPromise

  loadingServerIp = serverIp
  loadingPromise = fetchAndUnpack(serverIp)
    .then(nextIcons => {
      if (loadingServerIp === serverIp) {
        icons = nextIcons
        loadedServerIp = serverIp
      }
      return nextIcons
    })
    .catch(e => {
      console.error('[LevelingPlan] Failed to init useitem icons:', e)
      return null
    })
    .finally(() => {
      if (loadingServerIp === serverIp) {
        loadingPromise = null
        loadingServerIp = null
      }
    })

  return loadingPromise
}

export function getUseitemIcon(itemId: number): string | null {
  if (!icons) return null
  return icons[`common_itemicons_id_${itemId}`] || null
}
