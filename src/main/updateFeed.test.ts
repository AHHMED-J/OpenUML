import { describe, expect, it } from 'vitest'
import {
  bundleMatches,
  bundlePathOf,
  hashMatches,
  isAllowedDownloadUrl,
  isReplaceableBundlePath,
  MAX_UPDATE_BYTES,
  parseUpdateFeed,
  pickMacZip,
  releaseFileUrl,
  sha512Base64,
  SWAP_SCRIPT
} from './updateFeed'

const YML = `version: 0.3.0
files:
  - url: OpenUML-0.3.0-mac-arm64.zip
    sha512: abc+/=
    size: 1000
  - url: OpenUML-0.3.0-mac-arm64.dmg
    sha512: def
    size: 2000
  - url: OpenUML-0.3.0-mac-x64.zip
    sha512: ghi
    size: 3000
path: OpenUML-0.3.0-mac-arm64.zip
sha512: abc+/=
releaseDate: '2026-12-01T00:00:00.000Z'
`

describe('update feed', () => {
  it('reads the version and the files', () => {
    const feed = parseUpdateFeed(YML)
    expect(feed?.version).toBe('0.3.0')
    expect(feed?.files).toHaveLength(3)
    expect(feed?.files[0]).toEqual({ url: 'OpenUML-0.3.0-mac-arm64.zip', sha512: 'abc+/=', size: 1000 })
  })

  it('rejects text that is not a feed', () => {
    expect(parseUpdateFeed('nonsense')).toBeNull()
    expect(parseUpdateFeed('version: 1.2\nfiles:\n  - url: a\n    sha512: b\n    size: 1\n')).toBeNull()
    expect(parseUpdateFeed('version: 1.2.3\nfiles:\n')).toBeNull()
    expect(parseUpdateFeed('x'.repeat(300_000))).toBeNull()
  })

  it('picks the zip of the CPU', () => {
    const feed = parseUpdateFeed(YML)!
    expect(pickMacZip(feed, 'arm64')?.url).toBe('OpenUML-0.3.0-mac-arm64.zip')
    expect(pickMacZip(feed, 'x64')?.url).toBe('OpenUML-0.3.0-mac-x64.zip')
    expect(pickMacZip(feed, 'ia32')).toBeNull()
  })

  it('refuses names that leave the release or sizes that are absurd', () => {
    const evil = { version: '0.3.0', files: [{ url: '../OpenUML-0.3.0-mac-arm64.zip', sha512: 'a', size: 1 }] }
    expect(pickMacZip(evil, 'arm64')).toBeNull()
    const huge = { version: '0.3.0', files: [{ url: 'OpenUML-0.3.0-mac-arm64.zip', sha512: 'a', size: MAX_UPDATE_BYTES + 1 }] }
    expect(pickMacZip(huge, 'arm64')).toBeNull()
  })

  it('builds release addresses only for plain names', () => {
    expect(releaseFileUrl('0.3.0', 'latest-mac.yml')).toBe('https://github.com/AHHMED-J/OpenUML/releases/download/v0.3.0/latest-mac.yml')
    expect(releaseFileUrl('0.3.0', '../x')).toBeNull()
    expect(releaseFileUrl('0.3', 'a.zip')).toBeNull()
  })

  it('only downloads over https from GitHub', () => {
    expect(isAllowedDownloadUrl('https://github.com/AHHMED-J/OpenUML/releases/download/v1.0.0/a.zip')).toBe(true)
    expect(isAllowedDownloadUrl('https://objects.githubusercontent.com/x')).toBe(true)
    expect(isAllowedDownloadUrl('http://github.com/a')).toBe(false)
    expect(isAllowedDownloadUrl('https://github.com.evil.test/a')).toBe(false)
    expect(isAllowedDownloadUrl('https://user@github.com/a')).toBe(false)
    expect(isAllowedDownloadUrl('not a url')).toBe(false)
  })

  it('checks the digest', () => {
    const digest = sha512Base64(new TextEncoder().encode('hello'))
    expect(hashMatches(digest, sha512Base64(new TextEncoder().encode('hello')))).toBe(true)
    expect(hashMatches(digest, sha512Base64(new TextEncoder().encode('hellp')))).toBe(false)
    expect(hashMatches('', '')).toBe(false)
  })

  it('finds the installed bundle and refuses places it cannot replace', () => {
    expect(bundlePathOf('/Applications/OpenUML.app/Contents/MacOS/OpenUML')).toBe('/Applications/OpenUML.app')
    expect(bundlePathOf('/usr/bin/node')).toBeNull()
    expect(isReplaceableBundlePath('/Applications/OpenUML.app')).toBe(true)
    expect(isReplaceableBundlePath('/Volumes/OpenUML/OpenUML.app')).toBe(false)
    expect(isReplaceableBundlePath('/private/var/folders/x/AppTranslocation/ABC/d/OpenUML.app')).toBe(false)
    expect(isReplaceableBundlePath(null)).toBe(false)
  })

  it('accepts only this app at the expected version', () => {
    expect(bundleMatches({ id: 'io.github.ahhmed-j.openuml', version: '0.3.0' }, '0.3.0')).toBe(true)
    expect(bundleMatches({ id: 'com.other.app', version: '0.3.0' }, '0.3.0')).toBe(false)
    expect(bundleMatches({ id: 'io.github.ahhmed-j.openuml', version: '0.2.9' }, '0.3.0')).toBe(false)
  })

  it('has a swap script that restores the old app on failure', () => {
    expect(SWAP_SCRIPT).toContain('restoring')
    expect(SWAP_SCRIPT.startsWith('#!/bin/bash')).toBe(true)
  })
})
