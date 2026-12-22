import { expect, test } from '@playwright/test'

const policy = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self'",
  "style-src-attr 'none'",
  "require-trusted-types-for 'script'",
  'trusted-types test',
  "connect-src 'self' ws://127.0.0.1:4178"
].join('; ')

test('mounts real TrustedHTML under strict CSP, including math and highlighting', async ({
  page
}) => {
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))

  await page.route('**/fixtures/strict.html', async route => {
    const response = await route.fetch()
    await route.fulfill({
      response,
      headers: { ...response.headers(), 'content-security-policy': policy }
    })
  })

  await page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', event => {
      const entry = document.createElement('output')
      entry.className = 'violation'
      entry.textContent = event.effectiveDirective + ': ' + event.blockedURI
      document.body.append(entry)
    })
  })

  await page.goto('/tests/browser/fixtures/strict.html')
  await expect
    .poll(async () => errors[0] ?? page.locator('#status').textContent())
    .toBe('Ready')

  for (const selector of ['#standard', '#copy']) {
    const root = page.locator(selector)
    await expect(root.locator('.katex')).toHaveCount(2)
    await expect(root.locator('.mfrac')).toBeVisible()
    await expect(root.locator('.katex-block .sqrt')).toBeVisible()
    await expect(root.locator('.hljs-keyword')).toHaveText('const')
    await expect(root.locator('td').last()).toHaveCSS('text-align', 'right')
    await expect(root.locator('.emoji rect')).toHaveCSS(
      'fill',
      'rgb(170, 187, 204)'
    )
    await expect(root.locator('img')).toHaveCount(0)
    await expect(root.getByText('Mounted')).toHaveCount(1)
  }

  await expect(page.locator('#invalid .katex-error')).toHaveText(
    '\\notDefined{<x>}'
  )
  await expect(page.locator('#invalid x')).toHaveCount(0)
  await expect(page.locator('#condensed .katex')).toBeVisible()
  await expect(page.locator('#filtered')).toHaveText('x^2')
  await expect(page.locator('#wrapped .katex')).toHaveCount(2)
  await expect(page.locator('#wrapped')).not.toContainText('omit')

  await page.locator('#reset').click()
  await expect(page.locator('#standard .katex')).toHaveCount(1)
  await expect(page.locator('#standard button')).toHaveCount(1)
  await expect(page.locator('#copy .katex')).toHaveCount(2)
  expect(errors).toEqual([])
  await expect(page.locator('.violation')).toHaveCount(0)

  // Positive controls ensure that a missing CSP header cannot make this test pass.
  const rejected = await page.evaluate(() => {
    const element = document.createElement('div')
    document.body.append(element)
    element.setAttribute('style', 'display:none')

    try {
      element.innerHTML = '<em>untrusted</em>'
      return false
    } catch (error) {
      return error instanceof TypeError
    }
  })
  expect(rejected).toBe(true)
  await expect(page.locator('.violation')).toHaveText([
    /style-src-attr/,
    /require-trusted-types-for/
  ])
})
