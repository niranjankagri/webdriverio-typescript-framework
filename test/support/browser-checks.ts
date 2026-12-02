import { browser, expect } from '@wdio/globals'

/**
 * Checks on what happened inside the browser, read from the network events and console
 * logs that FailureDiagnostics captures for every test (see wdio.conf.ts).
 */

/** Waits until the page's own POST /api/orders request has completed with the given status. */
export async function waitForOrderResponse(status: number): Promise<void> {
  await browser.waitUntil(async () => {
    const events = await browser.getCapturedNetworkEvents()
    return events.some((event) => (
      event.event === 'network.responseCompleted'
      && event.method === 'POST'
      && event.url?.includes('/api/orders')
      && event.status === status
    ))
  }, {
    timeout: 5_000,
    timeoutMsg: `Expected the checkout order request to complete with HTTP ${status}`,
  })
}

/** True when the page sent any POST /api/orders request at all. */
export async function orderRequestWasSent(): Promise<boolean> {
  const events = await browser.getCapturedNetworkEvents()
  return events.some((event) => event.method === 'POST' && event.url?.includes('/api/orders'))
}

/** Fails the test if the page logged a JavaScript error. */
export async function expectNoJavaScriptErrors(): Promise<void> {
  const errors = (await browser.getCapturedBrowserLogs()).filter((entry) => entry.type === 'javascript' && entry.level === 'error')
  await expect(errors).toEqual([])
}

/** Something a test switched on in the browser and must switch off again afterwards. */
export interface BrowserFault {
  restore(): Promise<void>
}

/**
 * Makes the shop's GET /api/products request fail with HTTP 500, before the page loads.
 * The failure is made inside the browser, so the demo server itself stays untouched.
 * Call restore() on the result after the test.
 *
 * Firefox: browser.mock intercepts the request (WebDriver BiDi network interception).
 * Chrome: Chrome 158 pauses the page's fetch() under BiDi interception but never sends
 * network.beforeRequestSent for it, so no mock can answer and the page waits forever
 * (checked on the raw BiDi messages, Chrome 158.0.8127.107, WebdriverIO 10.1 and 10.2).
 * Until Chrome fixes that, a preload script (BiDi script.addPreloadScript) answers the
 * page's own fetch('/api/products') with the same 500 response before app.js runs.
 */
export async function failProductsRequest(): Promise<BrowserFault> {
  const status = 500
  const body = { error: 'Service unavailable' }

  if (browser.capabilities.browserName !== 'chrome') {
    const mock = await browser.mock('**/api/products', { method: 'get' })
    mock.respond(body, { statusCode: status })
    return { restore: async () => { await mock.restore() } }
  }

  const script = await browser.addInitScript((responseStatus: number, responseBody: string) => {
    const originalFetch = window.fetch.bind(window)
    window.fetch = (input, init) => {
      const url = new URL(input instanceof Request ? input.url : String(input), window.location.href)
      const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase()
      if (url.pathname === '/api/products' && method === 'GET') {
        return Promise.resolve(new Response(responseBody, {
          status: responseStatus,
          headers: { 'content-type': 'application/json' },
        }))
      }
      return originalFetch(input, init)
    }
  }, status, JSON.stringify(body))
  return { restore: () => script.remove() }
}
