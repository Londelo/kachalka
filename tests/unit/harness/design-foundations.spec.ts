// @vitest-environment node
//
// The design foundations feature (epic/design-system) pruned the palette, moved every shadow
// reader onto one class, and retired the duplicate. None of those changes can fail an existing
// test: a class renamed to a name nothing defines leaves the element flat with no error, no
// console warning and no failing assertion. This spec is what turns "a token drifted" into a red
// run.
//
// THE FILE WALK STOPS AT THE APP SOURCE. The roots below are src/, tests/ and scripts/, plus
// tailwind.config.js by name. .claude/design-docs/ is deliberately NOT a root: it is tracked in
// this repository and still carries the retired small-shadow class and the shadow literals, because
// feature/design-reference owns it and re-copies the theme assets after this epic lands. Adding it
// would make this spec fail on a file this feature is forbidden to edit. Do not widen the walk to
// "everything in the repo" — the exclusion is the point, not an oversight.
import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const CHECKOUT_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  '..',
)

const WALK_ROOTS = ['src', 'tests', 'scripts'] as const
const SKIPPED_DIRECTORIES = new Set(['node_modules', '.next', '.git', 'data', 'coverage'])

const GLOBALS_CSS_PATH = path.join(CHECKOUT_ROOT, 'src', 'app', 'globals.css')
const TAILWIND_CONFIG_PATH = path.join(CHECKOUT_ROOT, 'tailwind.config.js')

// Assembled rather than written out, because this spec walks tests/ and would otherwise find the
// retired name in its own source and fail on itself.
const RETIRED_SMALL_SHADOW = ['neo-shadow', 'sm'].join('-')
const HAND_ROLLED_SHADOW_PREFIX = 'shadow-['

// The utility prefixes a Tailwind color can arrive through. A token is only a palette read when it
// sits behind one of these; everything else the same grep returns — Tailwind's own defaults, the
// fontSize and fontFamily names, `transparent`, `3xl`, `center`, `none` — is not a palette entry.
const COLOR_UTILITY_PREFIXES = [
  'bg',
  'text',
  'border',
  'outline',
  'ring',
  'fill',
  'stroke',
  'divide',
  'placeholder',
  'accent',
  'caret',
] as const

function walkFiles(directory: string): string[] {
  const found: string[] = []

  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    if (SKIPPED_DIRECTORIES.has(entry.name)) continue

    const entryPath = path.join(directory, entry.name)
    if (entry.isDirectory()) {
      found.push(...walkFiles(entryPath))
    } else if (entry.isFile()) {
      found.push(entryPath)
    }
  }

  return found
}

function appSourceFiles(): string[] {
  return WALK_ROOTS.flatMap((root) => walkFiles(path.join(CHECKOUT_ROOT, root)))
}

function read(relativePath: string): string {
  return fs.readFileSync(path.join(CHECKOUT_ROOT, relativePath), 'utf8')
}

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '')
}

function cssComments(source: string): string[] {
  return [...source.matchAll(/\/\*[\s\S]*?\*\//g)].map((match) => match[0])
}

// A Tailwind class token, with any variant prefix (`hover:`, `focus-within:`, `dark:`) removed.
function classTokens(source: string): string[] {
  return source
    .split(/[^A-Za-z0-9_/\[\].-]+/)
    .map((token) => token.slice(token.lastIndexOf(':') + 1))
}

function colorTokensReadUnderSrc(): Set<string> {
  const prefixPattern = new RegExp(
    `^(?:${COLOR_UTILITY_PREFIXES.join('|')})-(.+)$`,
  )

  const readTokens = new Set<string>()
  for (const file of appSourceFiles().filter((file) => file.endsWith('.tsx'))) {
    for (const token of classTokens(fs.readFileSync(file, 'utf8'))) {
      const match = token.match(prefixPattern)
      if (match) readTokens.add(match[1])
    }
  }

  return readTokens
}

function definedColorNames(): string[] {
  const require = createRequire(import.meta.url)
  const config = require(TAILWIND_CONFIG_PATH) as {
    theme?: { extend?: { colors?: Record<string, string> } }
  }

  return Object.keys(config.theme?.extend?.colors ?? {})
}

interface CssRule {
  readonly selector: string
  readonly body: string
}

function cssRules(source: string): CssRule[] {
  return [...stripComments(source).matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((match) => ({
    selector: match[1].trim(),
    body: match[2],
  }))
}

const globalsCss = fs.readFileSync(GLOBALS_CSS_PATH, 'utf8')

describe('design foundations', () => {
  describe('the palette', () => {
    it('defines colors tailwind.config.js actually holds', () => {
      expect(definedColorNames().length).toBeGreaterThan(0)
    })

    // One direction only. This asserts every DEFINED name is READ; it does not assert that every
    // read token is a defined color, and it does not assert any particular color exists or is the
    // right hex. The reverse direction would fail on files this feature may not edit — the two
    // reds at src/components/user-selection.client.tsx belong to feature/commander-shell.
    it('has every defined color name read by something under src/', () => {
      const readTokens = colorTokensReadUnderSrc()
      const unread = definedColorNames().filter((name) => !readTokens.has(name))

      expect(unread, `palette names nothing under src/ reads: ${unread.join(', ')}`).toEqual([])
    })
  })

  describe('the shadow set', () => {
    it(`leaves no ${RETIRED_SMALL_SHADOW} anywhere in the app source`, () => {
      const offenders = [...appSourceFiles(), TAILWIND_CONFIG_PATH]
        .filter((file) => fs.readFileSync(file, 'utf8').includes(RETIRED_SMALL_SHADOW))
        .map((file) => path.relative(CHECKOUT_ROOT, file))

      expect(offenders, `${RETIRED_SMALL_SHADOW} survived in: ${offenders.join(', ')}`).toEqual([])
    })

    it(`leaves no ${HAND_ROLLED_SHADOW_PREFIX} literal under src/`, () => {
      const offenders = appSourceFiles()
        .filter((file) => file.startsWith(path.join(CHECKOUT_ROOT, 'src')))
        .filter((file) => fs.readFileSync(file, 'utf8').includes(HAND_ROLLED_SHADOW_PREFIX))
        .map((file) => path.relative(CHECKOUT_ROOT, file))

      expect(offenders, `hand-rolled shadow literals survived in: ${offenders.join(', ')}`).toEqual([])
    })

    it('defines exactly one press behaviour, and it is the two-pixel travel with the shadow zeroed', () => {
      const pressRules = cssRules(globalsCss).filter((rule) => rule.selector.includes(':active'))

      expect(pressRules, 'globals.css defines more than one press behaviour').toHaveLength(1)

      const [press] = pressRules as [CssRule]
      expect(press.body).toMatch(/transform:\s*translate\(2px,\s*2px\)/)
      expect(press.body).toMatch(/box-shadow:\s*0\s+0\s+0\s+0\b/)
    })

    it('keeps both surviving shadow classes defined', () => {
      const selectors = cssRules(globalsCss).map((rule) => rule.selector)

      expect(selectors).toContain('.neo-shadow')
      expect(selectors).toContain('.neo-shadow-lg')
    })
  })

  describe('the border-weight rule', () => {
    it('is stated in words in a comment in globals.css', () => {
      const stating = cssComments(globalsCss).filter(
        (comment) =>
          comment.includes('border-4') &&
          comment.includes('border-2') &&
          /surface/i.test(comment) &&
          /nested/i.test(comment),
      )

      expect(
        stating,
        'globals.css states no comment giving the border-4 surface / border-2 nested-control rule',
      ).not.toHaveLength(0)
    })

    it('does not claim the markup already obeys it', () => {
      const claims = cssComments(globalsCss).filter(
        (comment) =>
          comment.includes('border-4') &&
          comment.includes('border-2') &&
          /(already|every screen|all screens)\s+(follow|obey|comply)/i.test(comment),
      )

      expect(claims, 'the rule comment overstates what today’s markup does').toEqual([])
    })
  })

  describe('the spec’s own scope', () => {
    it('never walks into .claude/design-docs/', () => {
      const walked = appSourceFiles().map((file) => path.relative(CHECKOUT_ROOT, file))

      expect(walked.filter((file) => file.split(path.sep).includes('.claude'))).toEqual([])
    })

    it('reads the palette from the config file it names', () => {
      expect(read('tailwind.config.js')).toContain('colors')
      expect(fs.existsSync(TAILWIND_CONFIG_PATH)).toBe(true)
      expect(fs.existsSync(GLOBALS_CSS_PATH)).toBe(true)
    })
  })
})