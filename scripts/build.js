#!/usr/bin/env node

/**
 * Build script for poi-plugin-leveling-plan
 * Creates dist/ directory with production-ready files
 */

const fs = require('fs-extra')
const path = require('path')

const ROOT_DIR = path.join(__dirname, '..')
const DIST_DIR = path.join(ROOT_DIR, 'dist')

// Static files and directories to copy (JS modules are emitted from .ts-build/)
const COPY_ITEMS = [
  { src: 'i18n', type: 'dir', required: true },
  { src: 'assets', type: 'dir', required: true },
  { src: 'README.md', required: false },
  { src: 'LICENSE', required: false },
  { src: 'package.json', required: true },
]

// Files to exclude (glob patterns)
const EXCLUDE_PATTERNS = [
  '.ts',              // TypeScript source & declaration files (*.ts, *.d.ts)
  '.tsx',             // TypeScript JSX source files (*.tsx)
  '.DS_Store',        // macOS files
  'node_modules',     // Dependencies
]

const TS_BUILD_DIR = path.join(ROOT_DIR, '.ts-build')
const TS_COPY_ITEMS = ['index.js', 'views', 'utils', 'services']

/**
 * Check if a file should be excluded
 */
function shouldExclude(filePath) {
  const fileName = path.basename(filePath)
  if (fileName === '.DS_Store') return true
  if (filePath.split(path.sep).includes('node_modules')) return true

  return EXCLUDE_PATTERNS.some(pattern => (
    pattern.startsWith('.') && pattern !== '.DS_Store' && fileName.endsWith(pattern)
  ))
}

/**
 * Append `module.exports = exports.default;` for pure default-export TS modules
 * to match babel-plugin-add-module-exports behavior previously used by poi-util-transpile.
 */
function addDefaultExportShimIfNeeded(code) {
  if (!code.includes('Object.defineProperty(exports, "__esModule", { value: true });')) {
    return code
  }
  if (/^module\.exports\s*=/m.test(code)) {
    return code
  }
  if (!/^exports\.default\s*=/m.test(code)) {
    return code
  }
  if (/__exportStar\(/.test(code) || /\bObject\.assign\(\s*exports\b/.test(code) || /^exports\[/m.test(code)) {
    return code
  }
  const propMatches = [...code.matchAll(/Object\.defineProperty\(exports,\s*["']([^"']+)["']/g)]
  if (propMatches.some(m => m[1] !== '__esModule')) {
    return code
  }
  const exportMatches = [...code.matchAll(/^exports\.([A-Za-z_$][A-Za-z0-9_$]*)\s*=/gm)]
  if (exportMatches.some(m => m[1] !== 'default' && m[1] !== '__esModule')) {
    return code
  }
  return `${code.trimEnd()}\nmodule.exports = exports.default;\n`
}

async function copyTsFile(srcPath, destPath) {
  await fs.ensureDir(path.dirname(destPath))
  const code = await fs.readFile(srcPath, 'utf8')
  const output = addDefaultExportShimIfNeeded(code)
  await fs.writeFile(destPath, output, 'utf8')
}

async function copyTsDirectory(srcDir, destDir) {
  const entries = await fs.readdir(srcDir)
  for (const name of entries) {
    const srcPath = path.join(srcDir, name)
    const destPath = path.join(destDir, name)
    const stats = await fs.stat(srcPath)
    if (stats.isDirectory()) {
      await copyTsDirectory(srcPath, destPath)
    } else if (name.endsWith('.js')) {
      await copyTsFile(srcPath, destPath)
    }
  }
}

/**
 * Overlay compiled TypeScript .js files from .ts-build/ into a target root directory
 */
async function overlayTsBuild(targetDir, label) {
  if (!await fs.pathExists(TS_BUILD_DIR)) return
  console.log(`📦 Overlaying TypeScript build artifacts into ${label}...`)
  for (const rel of TS_COPY_ITEMS) {
    const srcPath = path.join(TS_BUILD_DIR, rel)
    if (!await fs.pathExists(srcPath)) continue
    const destPath = path.join(targetDir, rel)
    const stats = await fs.stat(srcPath)
    if (stats.isDirectory()) {
      await copyTsDirectory(srcPath, destPath)
      console.log(`  ✓ Overlaid directory: .ts-build/${rel}/`)
    } else if (rel.endsWith('.js')) {
      await copyTsFile(srcPath, destPath)
      console.log(`  ✓ Overlaid file: .ts-build/${rel}`)
    }
  }
}

/**
 * Copy a file or directory with filtering
 */
async function copyWithFilter(src, dest) {
  const srcPath = path.join(ROOT_DIR, src)
  const destPath = path.join(DIST_DIR, src)

  const stats = await fs.stat(srcPath)
  
  if (stats.isDirectory()) {
    // Copy directory with filtering
    await fs.copy(srcPath, destPath, {
      filter: (src) => {
        const relativePath = path.relative(ROOT_DIR, src)
        return !shouldExclude(relativePath)
      }
    })
    console.log(`  ✓ Copied directory: ${src}/`)
  } else {
    // Copy single file
    await fs.copy(srcPath, destPath)
    console.log(`  ✓ Copied file: ${src}`)
  }
}

async function ensureTsBuildExists() {
  const tsIndexJsPath = path.join(TS_BUILD_DIR, 'index.js')
  if (!await fs.pathExists(tsIndexJsPath)) {
    console.error('❌ Error: .ts-build/index.js not found!')
    console.error('   Please run "npm run build:transpile" first to compile TypeScript source files')
    process.exit(1)
  }
}

/**
 * Main build function
 */
async function build() {
  console.log('🔨 Building poi-plugin-leveling-plan...\n')

  try {
    // Step 1: Clean dist directory
    console.log('📁 Cleaning dist directory...')
    await fs.remove(DIST_DIR)
    await fs.ensureDir(DIST_DIR)
    console.log('  ✓ Cleaned\n')

    // Step 2: Check if compiled TypeScript output exists
    await ensureTsBuildExists()

    // Step 3: Copy static files to dist
    console.log('📦 Copying static files to dist/...')
    for (const item of COPY_ITEMS) {
      const srcPath = path.join(ROOT_DIR, item.src)
      const exists = await fs.pathExists(srcPath)

      if (!exists) {
        if (item.required) {
          console.error(`❌ Error: Required ${item.type || 'file'} not found: ${item.src}`)
          process.exit(1)
        } else {
          console.log(`  ⚠ Skipped (not found): ${item.src}`)
          continue
        }
      }

      await copyWithFilter(item.src, item.src)
    }

    // Step 3b: Copy TypeScript compiled JS files from .ts-build/
    await overlayTsBuild(DIST_DIR, 'dist/')
    console.log()

    // Step 4: Create a minimal package.json for dist
    console.log('📝 Creating dist package.json...')
    const pkgPath = path.join(ROOT_DIR, 'package.json')
    const pkg = await fs.readJSON(pkgPath)
    
    // Remove dev-only fields
    const distPkg = {
      name: pkg.name,
      version: pkg.version,
      description: pkg.description,
      main: pkg.main,
      keywords: pkg.keywords,
      homepage: pkg.homepage,
      bugs: pkg.bugs,
      author: pkg.author,
      license: pkg.license,
      repository: pkg.repository,
      publishConfig: pkg.publishConfig,
      peerDependencies: pkg.peerDependencies,
      poiPlugin: pkg.poiPlugin,
    }

    await fs.writeJSON(path.join(DIST_DIR, 'package.json'), distPkg, { spaces: 2 })
    console.log('  ✓ Created\n')

    // Step 5: Show summary
    console.log('✅ Build completed successfully!\n')
    console.log('📊 Build summary:')
    
    const distStats = await getDirectorySize(DIST_DIR)
    console.log(`   Size: ${formatBytes(distStats.size)}`)
    console.log(`   Files: ${distStats.files}`)
    console.log(`   Location: ${DIST_DIR}`)
    console.log()
    console.log('💡 Next steps:')
    console.log('   - Run "npm run build:npm" to create .tgz package')
    console.log('   - Run "npm run build:zip" to create .zip package')
    console.log('   - Or run "npm run build:all" to create both')
    
  } catch (error) {
    console.error('❌ Build failed:', error.message)
    console.error(error.stack)
    process.exit(1)
  }
}

/**
 * Get directory size and file count
 */
async function getDirectorySize(dir) {
  let size = 0
  let files = 0

  async function walk(directory) {
    const items = await fs.readdir(directory)
    
    for (const item of items) {
      const itemPath = path.join(directory, item)
      const stats = await fs.stat(itemPath)
      
      if (stats.isDirectory()) {
        await walk(itemPath)
      } else {
        size += stats.size
        files++
      }
    }
  }

  await walk(dir)
  return { size, files }
}

/**
 * Format bytes to human readable
 */
function formatBytes(bytes) {
  if (bytes === 0) return '0 B'
  const k = 1024
  const sizes = ['B', 'KB', 'MB']
  const i = Math.floor(Math.log(bytes) / Math.log(k))
  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i]
}

// Run build
if (require.main === module) {
  if (process.argv.includes('--sync-root')) {
    ensureTsBuildExists()
      .then(() => overlayTsBuild(ROOT_DIR, 'repo root'))
      .catch(error => {
        console.error('❌ Failed to sync .ts-build/ to root:', error.message)
        process.exit(1)
      })
  } else {
    build()
  }
}

module.exports = build
