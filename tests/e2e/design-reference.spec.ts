import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

import { test, expect, type Page } from '@playwright/test'

// The composition proof for the design reference: the six static pages exist, link to one another,
// and render with the theme the app ships. Nothing here re-proves a mockup's faithfulness to the
// screen it mocks — that is a reading of the source, and it belongs to the mockup ticket and the
// review. Nor does it repeat the source-side checks (the asset copies, the palette set, the shadow
// section), which are provable by reading files and live above this ticket in the line.
//
// The pages are files, not routes: the app does not serve them, and everything under
// .claude/design-docs/ resolves relative to itself (../assets/, ../index.html), so the suite opens
// them from the filesystem. A served copy would break every one of those links. They do need the
// network for the Tailwind Play CDN, the fonts and the icon font — a property of the reference,
// not of this suite.

const REPO_ROOT = process.cwd()
const DOCS_ROOT = path.join(REPO_ROOT, '.claude/design-docs')

const REFERENCE_PAGES = [
  { file: 'components/index.html', link: 'Component Source of Truth', landmark: { id: 'focus-treatment' } },
  { file: 'pages/select-commander.html', link: 'Select Commander', landmark: { id: 'user-selection-main' } },
  { file: 'pages/today.html', link: "Today's Battle", landmark: { heading: "TODAY'S BATTLE" } },
  { file: 'pages/plan.html', link: 'My Battle Plan', landmark: { id: 'plan-page' } },
  { file: 'pages/history.html', link: 'War Logs', landmark: { id: 'history-page' } },
  { file: 'pages/progress.html', link: 'Force Progression', landmark: { id: 'progress-page' } },
] as const

// The expected theme is read out of the files that ship it rather than pinned as literals here: the
// reference renders copies of both, and a copy that drifts still renders — in a theme the app no
// longer has. Reading the app's own config and stylesheet is what makes the spot-check a check.
const appConfig = createRequire(path.join(REPO_ROOT, 'tsconfig.json'))(
  path.join(REPO_ROOT, 'tailwind.config.js'),
) as { theme: { extend: { colors: Record<string, string> } } }

function toRgb(hex: string): string {
  const channels = [1, 3, 5].map(at => Number.parseInt(hex.slice(at, at + 2), 16))
  return `rgb(${channels.join(', ')})`
}

const BACKGROUND = toRgb(appConfig.theme.extend.colors.background)
const ON_SURFACE = toRgb(appConfig.theme.extend.colors['on-surface'])

function shippedNeoShadow(): string {
  const stylesheet = readFileSync(path.join(REPO_ROOT, 'src/app/globals.css'), 'utf8')
  const rule = /\.neo-shadow\s*\{([^}]*)\}/.exec(stylesheet)?.[1] ?? ''
  const shadow = /box-shadow:\s*(\d+)px\s+(\d+)px\s+(\d+)px\s+(\d+)px\s+rgba\(\s*(\d+),\s*(\d+),\s*(\d+)/.exec(
    rule,
  )

  if (!shadow) {
    throw new Error('src/app/globals.css defines no .neo-shadow box-shadow to compare against')
  }

  const [, x, y, blur, spread, r, g, b] = shadow
  return `rgb(${r}, ${g}, ${b}) ${x}px ${y}px ${blur}px ${spread}px`
}

const NEO_SHADOW = shippedNeoShadow()

function fileUrl(relative: string): string {
  return pathToFileURL(path.join(DOCS_ROOT, relative)).href
}

// The classes are the subject of these assertions, not a way to reach an element: a page that lost
// its theme is unstyled HTML, and the only thing that tells the two apart is the computed value the
// utility class is supposed to produce.
async function expectShippedTheme(page: Page, { header }: { header: boolean }): Promise<void> {
  await expect(page.locator('body')).toHaveCSS('background-color', BACKGROUND)
  await expect(page.locator('body')).toHaveCSS('color', ON_SURFACE)
  await expect(page.locator('body')).toHaveCSS('font-family', /Inter/)

  // Which of the two shipped border weights a piece carries is the structural rule, and it is
  // proved by reading the files. What is proved here is that a border drew at all, in the app's own
  // ink — unstyled HTML has no border, and that is the tell this suite is looking for.
  const framed = page.locator('.neo-shadow').first()
  await expect(framed).toHaveCSS('border-top-style', 'solid')
  await expect(framed).toHaveCSS('border-top-color', ON_SURFACE)
  await expect(framed).not.toHaveCSS('border-top-width', '0px')
  await expect(framed).toHaveCSS('box-shadow', NEO_SHADOW)

  if (header) {
    await expect(page.locator('#app-header')).toHaveCSS('border-bottom-width', '4px')
    await expect(page.locator('#app-header')).toHaveCSS('border-bottom-color', ON_SURFACE)
  }
}

async function expectLandmark(
  page: Page,
  landmark: { id?: string; heading?: string },
): Promise<void> {
  const target = landmark.id
    ? page.locator(`#${landmark.id}`)
    : page.getByRole('heading', { name: landmark.heading! })

  await expect(target).toBeVisible()
}

test('the index renders with the theme the app ships', async ({ page }) => {
  await page.goto(fileUrl('index.html'))

  await expect(page.getByRole('heading', { name: 'KACHALKA DESIGN DOCS' })).toBeVisible()
  await expectShippedTheme(page, { header: false })
})

test('the fonts and the icon font load', async ({ page }) => {
  await page.goto(fileUrl('index.html'))
  await expect(page.getByRole('heading', { name: 'KACHALKA DESIGN DOCS' })).toBeVisible()

  // document.fonts.check() is not the instrument: Google serves these families split by
  // unicode-range, so a face the page never rendered reads "unloaded" and check() answers false for
  // a font that is sitting right there. fonts.load() asks for the face and reports what came back.
  const families = ['Epilogue', 'Space Grotesk', 'Inter', 'Material Symbols Outlined']
  const loaded = await page.evaluate(async names => {
    const report: Record<string, { matched: number; statuses: string[] }> = {}
    for (const name of names) {
      const faces = await document.fonts.load(`16px "${name}"`)
      report[name] = { matched: faces.length, statuses: [...new Set(faces.map(face => face.status))] }
    }
    return report
  }, families)

  for (const family of families) {
    expect(loaded[family].matched, `no @font-face for ${family} on the page`).toBeGreaterThan(0)
    expect(loaded[family].statuses, `${family} did not load`).toEqual(['loaded'])
  }

  // The theme names the families; the page has to actually ask for them.
  await expect(page.locator('body')).toHaveCSS('font-family', /Inter/)
  await expect(page.locator('.font-label-mono').first()).toHaveCSS('font-family', /Space Grotesk/)
  await expect(page.getByRole('heading', { name: 'KACHALKA DESIGN DOCS' })).toHaveCSS(
    'font-family',
    /Epilogue/,
  )

  // A ligature that draws as its own words is the tell for an icon font that did not load: the text
  // comes out at the width of the word instead of the width of one glyph. The probe measures the
  // same string in a font that cannot ligature, so the two are equal exactly when the icon font is
  // absent and the span fell back to ordinary text.
  const icon = page.locator('.material-symbols-outlined').first()
  await expect(icon).toHaveCSS('font-family', /Material Symbols Outlined/)

  const widths = await page.evaluate(() => {
    const glyph = document.querySelector<HTMLElement>('.material-symbols-outlined')
    if (!glyph) {
      throw new Error('the index carries no material-symbols-outlined element')
    }

    const probe = document.createElement('span')
    probe.textContent = glyph.textContent
    probe.style.fontFamily = 'monospace'
    probe.style.fontSize = getComputedStyle(glyph).fontSize
    probe.style.position = 'absolute'
    probe.style.visibility = 'hidden'
    document.body.appendChild(probe)

    const measured = {
      glyph: glyph.getBoundingClientRect().width,
      word: probe.getBoundingClientRect().width,
    }
    probe.remove()
    return measured
  })

  expect(widths.glyph).toBeLessThan(widths.word / 2)
})

test('every link from the index reaches its page and comes back', async ({ page }) => {
  for (const { file, link, landmark } of REFERENCE_PAGES) {
    await test.step(`${link} → ${file}`, async () => {
      await page.goto(fileUrl('index.html'))
      await page.getByRole('link', { name: link }).click()

      expect(new URL(page.url()).pathname).toBe(new URL(fileUrl(file)).pathname)
      await expectLandmark(page, landmark)

      await page.locator('a[href="../index.html"]').first().click()
      await expect(page).toHaveURL(fileUrl('index.html'))
    })
  }
})

test('all six pages render styled', async ({ page }) => {
  for (const { file, landmark } of REFERENCE_PAGES) {
    await test.step(file, async () => {
      await page.goto(fileUrl(file))
      await expectShippedTheme(page, { header: true })
      await expectLandmark(page, landmark)
    })
  }
})

test('no link in the six pages points at a file that is not there', () => {
  const files = ['index.html', ...REFERENCE_PAGES.map(({ file }) => file)]

  for (const file of files) {
    const html = readFileSync(path.join(DOCS_ROOT, file), 'utf8')
    const targets = [...html.matchAll(/(?:href|src)="([^"]+)"/g)].map(match => match[1])

    for (const target of targets) {
      if (/^(https?:|data:|#)/.test(target)) {
        continue
      }

      const resolved = path.resolve(path.dirname(path.join(DOCS_ROOT, file)), target)
      expect(existsSync(resolved), `${file} links to ${target}, which is not on disk`).toBe(true)
    }
  }
})