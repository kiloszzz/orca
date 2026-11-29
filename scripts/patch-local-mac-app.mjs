#!/usr/bin/env node
// Incrementally refresh app.asar, app.asar.unpacked, orcad-template, and build metadata inside an
// existing macOS Orca.app without re-extracting Electron Framework or re-signing unchanged helpers.
import { execFileSync } from 'node:child_process'
import {
  cpSync,
  createReadStream,
  existsSync,
  lstatSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { Readable } from 'node:stream'

const require = createRequire(import.meta.url)
const asar = require('@electron/asar')
const { Minimatch } = require('minimatch')
const builderConfig = require('../config/electron-builder.config.cjs')
const {
  writeMacBuildCompatibility
} = require('../config/scripts/desktop-distribution/macos/mac-build-compatibility.cjs')
const { verifyPackagedMainRuntimeDeps } = require('../config/packaged-runtime-node-modules.cjs')
const {
  verifyPackagedDaemonEntryBoots
} = require('../config/scripts/desktop-distribution/runtime-verification/verify-packaged-daemon-entry.cjs')
const {
  assertPackagedServeSelectionEntry,
  assertPackagedWebClient
} = require('../config/scripts/desktop-distribution/runtime-verification/verify-packaged-serve-payload.cjs')
const {
  finalizePackagedOrcadTemplate,
  ORCAD_TEMPLATE_RESOURCE_DIR
} = require('../config/scripts/orcad-distribution/template/packaged-orcad-template.cjs')
const {
  verifySkillsCliRuntime
} = require('../config/scripts/runtime-verification/skills-cli/verify-skills-cli-runtime.cjs')

const ROOT = resolve(import.meta.dirname, '..')
const FALLBACK_EXIT_CODE = 2
const RUNTIME_TOP_DIRS = ['out', 'resources']
const RUNTIME_TOP_FILES = ['LICENSE']

function parseArgs(argv) {
  const args = { app: '', arch: '', version: '', commit: '', sign: '-', withOrcad: true }
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i]
    if (flag === '--no-orcad') {
      args.withOrcad = false
    } else if (flag === '--app' && i + 1 < argv.length) {
      i += 1
      args.app = argv[i]
    } else if (flag === '--arch' && i + 1 < argv.length) {
      i += 1
      args.arch = argv[i]
    } else if (flag === '--version' && i + 1 < argv.length) {
      i += 1
      args.version = argv[i]
    } else if (flag === '--commit' && i + 1 < argv.length) {
      i += 1
      args.commit = argv[i]
    } else if (flag === '--sign' && i + 1 < argv.length) {
      i += 1
      args.sign = argv[i]
    } else {
      throw new Error(`Unknown option: ${flag}`)
    }
  }
  if (!args.app || !args.arch || !args.version || !args.commit) {
    throw new Error('Required: --app <path> --arch <x64|arm64> --version <ver> --commit <sha>')
  }
  return args
}

function readElectronFrameworkVersion(appPath) {
  const plistPath = join(
    appPath,
    'Contents',
    'Frameworks',
    'Electron Framework.framework',
    'Resources',
    'Info.plist'
  )
  if (!existsSync(plistPath)) {
    return null
  }
  const plist = readFileSync(plistPath, 'utf8')
  const match = /<key>CFBundleVersion<\/key>\s*<string>([^<]+)<\/string>/.exec(plist)
  return match ? match[1].trim() : null
}

function checkBaselineApp(appPath, expectedArch, expectedVersion) {
  const resourcesDir = join(appPath, 'Contents', 'Resources')
  const asarPath = join(resourcesDir, 'app.asar')
  const unpackedDir = join(resourcesDir, 'app.asar.unpacked')
  const compatPath = join(resourcesDir, 'orca-local-build.json')
  if (!existsSync(asarPath) || !existsSync(unpackedDir) || !existsSync(compatPath)) {
    return 'baseline Orca.app does not exist yet'
  }
  if (!existsSync(join(resourcesDir, 'node_modules'))) {
    return 'baseline Orca.app is missing packaged runtime node_modules'
  }
  const compat = JSON.parse(readFileSync(compatPath, 'utf8'))
  if (compat.architecture !== expectedArch) {
    return `baseline arch is ${compat.architecture}, expected ${expectedArch}`
  }
  if (compat.version !== expectedVersion) {
    return `baseline version is ${compat.version}, expected ${expectedVersion}`
  }
  const rootPkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'))
  const expectedElectron = String(rootPkg.devDependencies?.electron ?? '').replace(/^[^0-9]*/, '')
  const bundledElectron = readElectronFrameworkVersion(appPath)
  if (expectedElectron && bundledElectron && expectedElectron !== bundledElectron) {
    return `baseline Electron is ${bundledElectron}, package.json expects ${expectedElectron}`
  }
  return null
}

function compileMatchers(patterns) {
  return patterns.map((pattern) => new Minimatch(pattern, { dot: true }))
}

function matchesAny(relPath, matchers) {
  return matchers.some((matcher) => matcher.match(relPath))
}

function collectRuntimeFiles(exclusionMatchers) {
  const files = []
  for (const topFile of RUNTIME_TOP_FILES) {
    const absPath = join(ROOT, topFile)
    if (existsSync(absPath) && !matchesAny(topFile, exclusionMatchers)) {
      files.push({ relPath: topFile, absPath, stat: lstatSync(absPath) })
    }
  }
  const walk = (absDir) => {
    const entries = readdirSync(absDir, { withFileTypes: true }).sort((a, b) =>
      a.name < b.name ? -1 : a.name > b.name ? 1 : 0
    )
    for (const entry of entries) {
      const absPath = join(absDir, entry.name)
      const relPath = relative(ROOT, absPath).split(sep).join('/')
      if (matchesAny(relPath, exclusionMatchers)) {
        continue
      }
      if (entry.isDirectory()) {
        walk(absPath)
      } else if (entry.isFile()) {
        files.push({ relPath, absPath, stat: lstatSync(absPath) })
      }
    }
  }
  for (const topDir of RUNTIME_TOP_DIRS) {
    const absDir = join(ROOT, topDir)
    if (existsSync(absDir)) {
      walk(absDir)
    }
  }
  return files
}

function buildAsarStreams(baselineAsarPath, version, exclusionMatchers, unpackMatchers) {
  const baselinePkg = JSON.parse(
    asar.extractFile(baselineAsarPath, 'package.json').toString('utf8')
  )
  const pkgBuffer = Buffer.from(`${JSON.stringify({ ...baselinePkg, version }, null, 2)}\n`, 'utf8')
  const runtimeFiles = collectRuntimeFiles(exclusionMatchers)
  const directories = new Set()
  const fileEntries = [
    {
      path: 'package.json',
      type: 'file',
      stat: { mode: 0o644, size: pkgBuffer.length },
      unpacked: false,
      streamGenerator: () => Readable.from([pkgBuffer])
    }
  ]

  for (const { relPath, absPath, stat } of runtimeFiles) {
    const unpacked = matchesAny(relPath, unpackMatchers)
    let parent = dirname(relPath)
    while (parent && parent !== '.') {
      directories.add(parent)
      parent = dirname(parent)
    }
    fileEntries.push({
      path: relPath,
      type: 'file',
      stat,
      unpacked,
      streamGenerator: () => createReadStream(absPath)
    })
  }

  // Keep directory entries packed so mixed directories (e.g. out/main) never force packed files to mark unpacked.
  const dirEntries = [...directories]
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
    .map((dirPath) => ({
      path: dirPath,
      type: 'directory',
      unpacked: false
    }))

  return [...dirEntries, ...fileEntries]
}

function stampPackagedCliVersion(resourcesDir, version) {
  const packageJsonPath = join(resourcesDir, 'app.asar.unpacked', 'out', 'package.json')
  if (!existsSync(packageJsonPath)) {
    throw new Error(`Missing unpacked CLI package boundary: ${packageJsonPath}`)
  }
  const packageJson = JSON.parse(readFileSync(packageJsonPath, 'utf8'))
  writeFileSync(packageJsonPath, `${JSON.stringify({ ...packageJson, version }, null, 2)}\n`)
}

async function patchApp(args) {
  const appPath = resolve(args.app)
  const fallbackReason = checkBaselineApp(appPath, args.arch, args.version)
  if (fallbackReason) {
    console.log(`[patch-local-mac-app] falling back to full electron-builder: ${fallbackReason}`)
    process.exit(FALLBACK_EXIT_CODE)
  }

  const resourcesDir = join(appPath, 'Contents', 'Resources')
  const asarPath = join(resourcesDir, 'app.asar')
  const unpackedDir = join(resourcesDir, 'app.asar.unpacked')
  const tmpAsarPath = join(resourcesDir, `.app.asar.patch-${process.pid}`)
  const tmpUnpackedDir = `${tmpAsarPath}.unpacked`

  const exclusionMatchers = compileMatchers(
    (builderConfig.files ?? [])
      .filter((entry) => typeof entry === 'string' && entry.startsWith('!'))
      .map((entry) => entry.slice(1))
  )
  const unpackMatchers = compileMatchers(builderConfig.asarUnpack ?? [])

  rmSync(tmpAsarPath, { force: true })
  rmSync(tmpUnpackedDir, { force: true, recursive: true })
  try {
    const streams = buildAsarStreams(asarPath, args.version, exclusionMatchers, unpackMatchers)
    await asar.createPackageFromStreams(tmpAsarPath, streams)
    rmSync(unpackedDir, { force: true, recursive: true })
    rmSync(asarPath, { force: true })
    renameSync(tmpAsarPath, asarPath)
    if (existsSync(tmpUnpackedDir)) {
      renameSync(tmpUnpackedDir, unpackedDir)
    }
    asar.uncacheAll()
  } finally {
    rmSync(tmpAsarPath, { force: true })
    rmSync(tmpUnpackedDir, { force: true, recursive: true })
  }

  stampPackagedCliVersion(resourcesDir, args.version)
  writeMacBuildCompatibility(resourcesDir, {
    version: args.version,
    commit: args.commit,
    architecture: args.arch
  })

  const packagedTemplateDir = join(resourcesDir, ORCAD_TEMPLATE_RESOURCE_DIR)
  const builtTemplateDir = join(ROOT, 'out', 'orcad-template')
  rmSync(packagedTemplateDir, { force: true, recursive: true })
  if (args.withOrcad && existsSync(builtTemplateDir)) {
    cpSync(builtTemplateDir, packagedTemplateDir, { recursive: true })
    await finalizePackagedOrcadTemplate(resourcesDir, {
      platform: 'darwin',
      signMacBinary: (binaryPath) => {
        execFileSync('codesign', ['--force', '--sign', args.sign, binaryPath], { stdio: 'inherit' })
      }
    })
  }

  verifyPackagedMainRuntimeDeps(resourcesDir)
  verifySkillsCliRuntime(join(resourcesDir, 'app.asar.unpacked', 'out'), resourcesDir, {
    executeCommands: true
  })
  verifyPackagedDaemonEntryBoots(resourcesDir)
  assertPackagedWebClient(resourcesDir)
  assertPackagedServeSelectionEntry(resourcesDir)
  console.log(`[patch-local-mac-app] patched ${appPath} cleanly`)
}

await patchApp(parseArgs(process.argv.slice(2)))
