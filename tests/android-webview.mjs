// Run against the .qa package's WebView after adb forward. Use github-live for the real public release.
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

const port = Number(process.argv[2])
const mode = process.argv[3] ?? 'initial'
const screenshots = process.env.DS_QA_SCREENSHOTS
assert(Number.isInteger(port) && port > 0)
const tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()
const page = tabs.find((tab) => tab.url === 'https://appassets.androidplatform.net/index.html')
assert(page?.webSocketDebuggerUrl, 'DS Chat QA WebView is not available')

const socket = new WebSocket(page.webSocketDebuggerUrl)
await new Promise((resolve, reject) => {
  socket.addEventListener('open', resolve, { once: true })
  socket.addEventListener('error', reject, { once: true })
})

const active = new Map()
const stubRequests = []
const networkFailures = []
let nextMessage = 0
let stubError
socket.addEventListener('message', ({ data }) => {
  const message = JSON.parse(data)
  const pending = active.get(message.id)
  if (pending) {
    active.delete(message.id)
    if (message.error) pending.reject(new Error(message.error.message))
    else pending.resolve(message.result)
  }
  if (message.method === 'Fetch.requestPaused') {
    void respond(message.params).catch((error) => {
      stubError = error
    })
  }
  if (mode === 'picker' && message.method === 'Network.loadingFailed') {
    networkFailures.push(message.params.errorText)
  }
})

function send(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = ++nextMessage
    active.set(id, { resolve, reject })
    socket.send(JSON.stringify({ id, method, params }))
  })
}

const fakeKey = 'qa-key-verified-offline'
const chatTitle = '周末读书计划'
const searchKeyword = '预留缓冲'
const reasoningFixture = '这是用于核验折叠的思考内容。'
const answerPreamble = '先说明安排依据。'
const answer = [
  '可以按选书、阅读、整理三步安排。',
  '**周六**上午读 30 分钟，在书里标出一句最有启发的话。',
  '**周日**回顾笔记，用三句话写下感想。每天可以预留缓冲时间。',
  '两天各读 30 分钟，总共 $2 \\times 30 = 60$ 分钟。',
  '```mermaid\nflowchart TD\n  A[选书] --> B[阅读]\n  B --> C[整理]\n```',
].join('\n\n')

const textBlockEvents = (index, text) => [
  { type: 'content_block_start', index, content_block: { type: 'text', text: '' } },
  { type: 'content_block_delta', index, delta: { type: 'text_delta', text } },
  { type: 'content_block_stop', index },
]

function sseBody(m, includeThinking = false) {
  const events = [
    {
      type: 'message_start',
      message: { id: 'qa_reply', type: 'message', role: 'assistant', model: m },
    },
    ...(includeThinking
      ? [
          ...textBlockEvents(0, answerPreamble),
          {
            type: 'content_block_start',
            index: 1,
            content_block: { type: 'thinking', thinking: '' },
          },
          {
            type: 'content_block_delta',
            index: 1,
            delta: { type: 'thinking_delta', thinking: reasoningFixture },
          },
          { type: 'content_block_stop', index: 1 },
        ]
      : []),
    ...textBlockEvents(includeThinking ? 2 : 0, answer),
    {
      type: 'message_delta',
      delta: { stop_reason: 'end_turn', title: chatTitle },
      usage: {
        input_tokens: 24,
        output_tokens: 55,
        cache_creation_input_tokens: 0,
        cache_read_input_tokens: 0,
      },
    },
    { type: 'message_stop' },
  ]
  return events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join('')
}

async function respond({ requestId, request }) {
  const path = new URL(request.url).pathname
  const headers = Object.fromEntries(
    Object.entries(request.headers).map(([key, value]) => [key.toLowerCase(), value])
  )
  let responseCode = 200
  let type = 'application/json'
  let body = ''
  if (request.method === 'OPTIONS') {
    responseCode = 204
  } else if (path === '/models') {
    const authenticated = headers.authorization === `Bearer ${fakeKey}`
    stubRequests.push({ path, authenticated })
    responseCode = authenticated ? 200 : 401
    body = JSON.stringify(
      authenticated
        ? {
            object: 'list',
            data: [
              { id: 'deepseek-flash', object: 'model', input_modalities: ['text', 'image'] },
              { id: 'deepseek-v4-pro', object: 'model', input_modalities: ['text'] },
            ],
          }
        : { error: { type: 'invalid_request_error', message: 'Invalid API key' } }
    )
  } else if (path === '/user/balance') {
    assert.equal(headers.authorization, `Bearer ${fakeKey}`)
    assert.equal(request.method, 'GET')
    stubRequests.push({ path })
    body = JSON.stringify({
      is_available: true,
      balance_infos: [{ currency: 'CNY', total_balance: '12.3400' }],
    })
  } else if (path === '/anthropic/v1/messages') {
    assert.equal(headers['x-api-key'], fakeKey)
    const payload = JSON.parse(request.postData ?? '{}')
    stubRequests.push({ path, payload })
    type = 'text/event-stream'
    if (mode === 'chat-extras') {
      await new Promise((resolve) => setTimeout(resolve, 900))
    }
    body = sseBody(payload.model, mode === 'chat-extras')
    if (mode === 'reader') {
      const index = stubRequests.filter(({ payload }) => payload).length
      body = body.replace(
        '可以按选书、阅读、整理三步安排。',
        ['第一版读书建议', '修订后的读书建议', '断流前已接收的文字'][index - 1]
      )
      if (index === 3) body = body.slice(0, body.indexOf('event: message_delta'))
    }
  } else if (path === '/anthropic/v1/files' && mode === 'picker') {
    assert.equal(headers['x-api-key'], fakeKey)
    assert.match(headers['content-type'] ?? '', /^multipart\/form-data/)
    stubRequests.push({ path })
    body = JSON.stringify({ id: 'file_qa_selected_attachment', object: 'file' })
  } else {
    stubRequests.push({ path })
    responseCode = 404
    body = JSON.stringify({ error: { message: 'Unknown QA route' } })
  }
  await send('Fetch.fulfillRequest', {
    requestId,
    responseCode,
    responseHeaders: [
      { name: 'Content-Type', value: type },
      { name: 'Access-Control-Allow-Origin', value: 'https://appassets.androidplatform.net' },
      {
        name: 'Access-Control-Allow-Headers',
        value: 'authorization,x-api-key,content-type,anthropic-beta',
      },
      { name: 'Access-Control-Allow-Methods', value: 'GET,POST,OPTIONS' },
    ],
    body: Buffer.from(body).toString('base64'),
  })
}

async function evaluate(fn, ...args) {
  const { result, exceptionDetails } = await send('Runtime.evaluate', {
    expression: `(${fn})(...${JSON.stringify(args)})`,
    returnByValue: true,
    awaitPromise: true,
    userGesture: mode === 'picker',
  })
  if (exceptionDetails) throw new Error(exceptionDetails.text)
  return result.value
}

async function until(fn, description, timeout = 18_000) {
  const deadline = Date.now() + timeout
  do {
    if (stubError) throw stubError
    if (await fn()) return
    await new Promise((resolve) => setTimeout(resolve, 160))
  } while (Date.now() < deadline)
  throw new Error(`Timed out waiting for ${description}`)
}

const find = (selector) => evaluate((s) => Boolean(document.querySelector(s)), selector)
const visibleText = (text) => evaluate((value) => document.body.innerText.includes(value), text)
const click = (selector) =>
  evaluate((s) => {
    const el = document.querySelector(s)
    if (!el) return false
    el.click()
    return true
  }, selector)
const clickLabel = (pattern, selector = 'button,[role="menuitem"],[role="option"]') =>
  evaluate(
    (re, s) => {
      const match = new RegExp(re, 'i')
      const element = [...document.querySelectorAll(s)].find(
        (it) => match.test(it.innerText.trim()) || match.test(it.getAttribute('aria-label') ?? '')
      )
      if (!element || element.disabled) return false
      element.click()
      return true
    },
    pattern,
    selector
  )
const type = (selector, value) =>
  evaluate(
    (s, v) => {
      const element = document.querySelector(s)
      if (!element) return false
      const prototype =
        element instanceof HTMLTextAreaElement
          ? HTMLTextAreaElement.prototype
          : HTMLInputElement.prototype
      Object.getOwnPropertyDescriptor(prototype, 'value').set.call(element, v)
      element.dispatchEvent(new Event('input', { bubbles: true }))
      return true
    },
    selector,
    value
  )
const back = () =>
  evaluate(() => window.dispatchEvent(new Event('ds-android-back', { cancelable: true })))

async function snapshot(name) {
  if (!screenshots) return
  mkdirSync(screenshots, { recursive: true })
  await evaluate(async () => {
    await document.fonts.ready
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  })
  const { data } = await send('Page.captureScreenshot', { format: 'png' })
  writeFileSync(path.join(screenshots, name + '.png'), Buffer.from(data, 'base64'))
}

const sidebarText = (text) =>
  evaluate(
    (value) =>
      document
        .querySelector('input[type="search"]')
        ?.parentElement.parentElement.innerText.includes(value) ?? false,
    text
  )
const sidebarMore = () =>
  evaluate(() => {
    const sidebar = document.querySelector('input[type="search"]')?.parentElement.parentElement
    const button = [...(sidebar?.querySelectorAll('button') ?? [])].find((el) =>
      /^(More|更多)$/.test(el.getAttribute('aria-label') ?? '')
    )
    if (!button) return false
    button.click()
    return true
  })

const settingsPanel = '[data-settings-content]'
const settingsButtons = settingsPanel + ' button'
const openSettingsPage = (name) => clickLabel('^(?:' + name + ')(?:\\s|$)', settingsButtons)

async function openUpdates() {
  await until(() => find('textarea'), 'chat restored')
  assert.equal(await evaluate(() => document.documentElement.lang), 'zh-CN')
  assert(await clickLabel('^打开边栏$'))
  assert(await clickLabel('^设置$'))
  assert(await openSettingsPage('GitHub 更新'))
  const version = await evaluate(
    () => document.querySelector('meta[name="application-version"]')?.content
  )
  assert.match(version ?? '', /^\d+\.\d+\.\d+$/)
  await until(
    async () =>
      (await evaluate(
        (selector) => document.querySelector(selector)?.textContent,
        settingsPanel + ' dd'
      )) === version,
    'installed version'
  )
  return version
}

const clickUpdateCheck = () => clickLabel('^检查更新$', settingsButtons)
const updateStatus = () =>
  evaluate(
    (selector) => document.querySelector(selector)?.textContent ?? '',
    settingsPanel + ' [role="status"]'
  )
const updateDownload = () =>
  evaluate(
    (selector) => document.querySelector(selector)?.getAttribute('href') ?? null,
    settingsPanel + ' a'
  )

const fontPreviewSelector = settingsPanel + ' fieldset + p'

const previewTextSize = () =>
  evaluate((selector) => {
    const node = document.querySelector(selector)
    return node ? parseFloat(getComputedStyle(node).fontSize) : 0
  }, fontPreviewSelector)

async function testTypography(restore) {
  await until(() => find('textarea'), 'chat restored')
  assert(await clickLabel('^打开边栏$'))
  assert(await clickLabel('^设置$'))
  assert(await openSettingsPage('外观与字号'))
  await until(() => find(fontPreviewSelector), 'font size preview')
  await evaluate(async () => {
    await document.fonts.ready
    return true
  })

  const pressed = () =>
    evaluate(() => document.querySelector('fieldset button[aria-pressed="true"]')?.textContent)
  if (!restore) {
    assert.equal(await pressed(), '标准')
    await send('DOM.enable')
    await send('CSS.enable')
    const { root } = await send('DOM.getDocument')
    const { nodeId } = await send('DOM.querySelector', {
      nodeId: root.nodeId,
      selector: fontPreviewSelector,
    })
    const { fonts } = await send('CSS.getPlatformFontsForNode', { nodeId })
    assert(
      fonts.some(({ postScriptName }) => postScriptName === 'LXGWWenKaiLite-Regular'),
      JSON.stringify(fonts)
    )
    const { nodeId: latin } = await send('DOM.querySelector', {
      nodeId: root.nodeId,
      selector: fontPreviewSelector + ' span',
    })
    const western = await send('CSS.getPlatformFontsForNode', { nodeId: latin })
    assert(western.fonts.some(({ familyName }) => /Tinos|Times New Roman/.test(familyName)))
    const standard = await previewTextSize()
    assert(await clickLabel('^特大$', 'fieldset button'))
    await until(async () => (await previewTextSize()) > standard, 'larger rendered text')
    assert.equal(await pressed(), '特大')
    assert.equal(await evaluate(() => localStorage.getItem('ds-mobile:font-size')), '130')
    await snapshot('楷书与特大字号')
    console.log('PASS: Kai and Roman-compatible font glyphs loaded and native text size increased')
  } else {
    assert.equal(await pressed(), '特大')
    const large = await previewTextSize()
    assert(await clickLabel('^标准$', 'fieldset button'))
    await until(async () => (await previewTextSize()) < large, 'return to standard text size')
    console.log('PASS: locally saved text size is restored after relaunch')
  }
}

async function testGitHubUpdates() {
  await evaluate(() => {
    const original = MessagePort.prototype.postMessage
    window.qaGitHubRequests = []
    window.qaRestoreGitHubBridge = () => {
      MessagePort.prototype.postMessage = original
      delete window.qaGitHubRequests
      delete window.qaGitHubResult
      delete window.qaRestoreGitHubBridge
    }
    MessagePort.prototype.postMessage = function (data, ...rest) {
      const request = typeof data === 'string' ? JSON.parse(data) : null
      if (typeof request?.method !== 'string' || !request.method.startsWith('github.')) {
        return original.call(this, data, ...rest)
      }
      window.qaGitHubRequests.push({ method: request.method, value: request.value })
      const reply = { id: request.id, ok: true, value: window.qaGitHubResult }
      queueMicrotask(() => {
        this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(reply) }))
      })
    }
  })
  try {
    const installed = await openUpdates()
    assert.deepEqual(await evaluate(() => window.qaGitHubRequests), [])
    assert.deepEqual(
      await evaluate(
        (selector) =>
          [...document.querySelectorAll(selector)].map((button) => button.innerText.trim()),
        settingsButtons
      ),
      ['检查更新']
    )

    const newer = 'v' + (BigInt(installed.split('.')[0]) + 1n) + '.0.0'
    const releaseLink = 'https://github.com/ruoruo43/deepseek-mobile-public/releases/tag/' + newer
    const checks = [
      [{ status: 'notFound' }, '暂未找到公开的正式版本。', null],
      [{ status: 'rateLimited' }, 'GitHub 请求达到限额，请稍后再试。', null],
      [
        { status: 'release', tag: 'v' + installed },
        '没有可用更新，最新发布为 v' + installed + '。',
        null,
      ],
      [{ status: 'release', tag: newer }, '发现新版本 ' + newer + '。', releaseLink],
    ]
    for (const [result, message, url] of checks) {
      await evaluate((value) => {
        window.qaGitHubResult = value
      }, result)
      assert(await clickUpdateCheck())
      await until(async () => (await updateStatus()) === message, message)
      assert.equal(await updateDownload(), url)
    }
    assert.deepEqual(
      await evaluate(() => window.qaGitHubRequests),
      checks.map(() => ({ method: 'github.release.check', value: null }))
    )
    await evaluate((tag) => {
      window.qaGitHubResult = { status: 'release', tag, downloadAvailable: true }
    }, newer)
    assert(await clickUpdateCheck())
    await until(
      () =>
        evaluate(() =>
          [...document.querySelectorAll('button')].some(
            (button) => button.textContent.trim() === '下载更新'
          )
        ),
      'in-app download button'
    )
    await evaluate(() => {
      window.qaGitHubResult = { status: 'ready' }
    })
    assert(await clickLabel('^下载更新$', settingsButtons))
    await until(async () => (await updateStatus()).includes('安装包已校验'), 'verified package')
    await back()
    await until(() => find(settingsPanel + '[aria-label="设置"]'), 'return to settings')
    assert(await openSettingsPage('GitHub 更新'))
    await until(
      async () => (await updateStatus()).includes('安装包已校验'),
      'preserve download after leaving the panel'
    )
    await evaluate(() => {
      window.qaGitHubResult = { status: 'installerOpened' }
    })
    assert(await clickLabel('^安装更新$', settingsButtons))
    await until(async () => (await updateStatus()).includes('安卓安装界面'), 'installer state')
    assert.deepEqual((await evaluate(() => window.qaGitHubRequests)).slice(-3), [
      { method: 'github.release.check', value: null },
      { method: 'github.release.download', value: newer },
      { method: 'github.release.install', value: newer },
    ])
    await snapshot('GitHub更新')
  } finally {
    await evaluate(() => window.qaRestoreGitHubBridge?.())
  }
}

async function testLivePackageDownload() {
  await until(async () => (await find('#connect-key')) || (await find('textarea')), 'app ready')
  const isConnectionScreen = await find('#connect-key')
  let panel = settingsPanel
  let installed
  if (isConnectionScreen) {
    panel = '[role="dialog"]'
    assert(await clickLabel('^检查更新$'))
    await until(() => find(panel + ' dd'), 'connection-screen update panel')
    installed = await evaluate(
      (selector) => document.querySelector(selector + ' dd').textContent,
      panel
    )
  } else {
    installed = await openUpdates()
  }
  const feedback = () =>
    evaluate(
      (selector) => document.querySelector(selector + ' [role="status"]')?.textContent ?? '',
      panel
    )
  const expected = process.env.DS_QA_EXPECTED_RELEASE
  assert.match(expected ?? '', /^v\d+\.\d+\.\d+$/)
  assert.notEqual('v' + installed, expected)
  assert(await clickLabel('^检查更新$', panel + ' button'))
  await until(async () => (await feedback()).includes(expected), 'live release ' + expected)
  assert(await clickLabel('^下载更新$', panel + ' button'))
  await until(async () => (await feedback()).includes('安装包已校验'), 'verified live APK', 60_000)
  await snapshot('已下载并验证安装包')
  assert(await clickLabel('^安装更新$', panel + ' button'))
  console.log('PASS: GitHub APK downloaded and verified by the installed app')
}

async function testSavedAnswer(restore) {
  await until(() => find('textarea'), 'restored chat')
  if (!restore) {
    assert(await clickLabel('^设置$'))
    assert(await openSettingsPage('API 连接'))
    assert.equal(stubRequests.length, 0)
    assert(await clickLabel('^查询余额$'))
    await until(() => visibleText('CNY 12.3400'), 'mock balance response with exact decimal places')
    assert.deepEqual(stubRequests, [{ path: '/user/balance' }])
    await snapshot('余额查询示例')
    await back()
    await back()
    await until(() => find('textarea'), 'new chat')
    assert(await type('textarea', '请整理一份周末读书建议'))
    assert(await clickLabel('^发送$'))
    await until(() => find('button[aria-label="收藏这条回答"]'), 'bookmark action')
    assert(await clickLabel('^收藏这条回答$'))
    assert(await find('button[aria-label="取消收藏"]'))
    assert(await clickLabel('^重新生成$'))
    await until(() => visibleText('修订后的读书建议'), 'new branch')
    await until(() => find('button[aria-label="收藏这条回答"]'), 'new branch without bookmark')
  }
  assert(await clickLabel('^打开边栏$'))
  assert(await clickLabel('^收藏回答$'))
  await until(() => sidebarText('第一版读书建议'), 'saved answer shown in the drawer')
  assert(await type('input[type="search"]', '修订后'))
  await until(() => sidebarText('没有找到匹配的会话'), 'no other branch in saved answers')
  assert(await type('input[type="search"]', '第一版'))
  await until(() => find('button small mark'), 'matched text highlighted')
  await snapshot('收藏回答')
  assert(await click('button small mark'))
  await until(() => visibleText('第一版读书建议'), 'selected original branch')
  await until(() => find('button[aria-label="取消收藏"]'), 'selected answer is bookmarked')
  assert.equal(await find('input[type="search"]'), false)
  assert(
    await evaluate(() => {
      const first = document.querySelector('[data-answer-id]')
      return (
        first?.innerText.includes('第一版读书建议') && !first.innerText.includes('修订后的读书建议')
      )
    })
  )
  await snapshot('定位收藏原文')
  if (!restore) {
    assert(await type('textarea', '请再补充一点'))
    assert(await clickLabel('^发送$'))
    await until(() => visibleText('回答意外中断'), 'interrupted reply notice')
    assert(await visibleText('断流前已接收的文字'))
    assert.equal(await find('button[aria-label="停止生成"]'), false)
    assert(!JSON.stringify(stubRequests).includes('bookmarked'))
  }
  console.log(
    restore
      ? 'PASS: restored saved answer opens the original branch'
      : 'PASS: manual balance request, bookmark, branch selection, local search and interrupted stream'
  )
}

async function testBackupRestore() {
  const file = process.env.DS_QA_BACKUP
  assert(file, 'Expected an exported synthetic QA zip')
  await until(() => find('textarea'), 'chat restored')
  assert(await clickLabel('^打开边栏$'))
  assert(await clickLabel('^收藏回答$'))
  await until(() => click('button small'), 'open a saved answer')
  await until(() => clickLabel('^取消收藏$'), 'remove bookmark before import')
  assert(await clickLabel('^打开边栏$'))
  assert(await clickLabel('^收藏回答$'))
  await until(() => sidebarText('点回答下方的书签'), 'removed bookmark')
  assert(await clickLabel('^全部会话$'))
  await until(() => sidebarText('置顶'), 'chat pinned before import')
  assert(await sidebarMore())
  await until(() => clickLabel('^取消置顶$', '[role="menuitem"]'), 'remove pin before import')
  await until(async () => !(await sidebarText('置顶')), 'pin removed')
  assert(await clickLabel('^设置$'))
  assert(await openSettingsPage('数据管理'))
  const data = readFileSync(file).toString('base64')
  assert(
    await evaluate((encoded) => {
      const input = document.querySelector('input[accept*=".zip"]')
      if (!input) return false
      const file = new File(
        [Uint8Array.from(atob(encoded), (v) => v.charCodeAt(0))],
        'history.zip',
        { type: 'application/zip' }
      )
      const transfer = new DataTransfer()
      transfer.items.add(file)
      input.files = transfer.files
      input.dispatchEvent(new Event('change', { bubbles: true }))
      return true
    }, data)
  )
  await until(() => clickLabel('^确认导入$'), 'confirm import into isolated test store')
  await until(() => visibleText('已导入 '), 'restore completed')
  await snapshot('备份恢复')
  await back()
  await back()
  if (await find('input[type="search"]')) await back()
  assert(await clickLabel('^打开边栏$'))
  await until(() => sidebarText('置顶'), 'restored pinned session from the ZIP')
  await back()
  await testSavedAnswer(true)
  console.log('PASS: real ZIP restored pinned session, bookmark and original answer after removal')
}

async function testPhoneTools(restore) {
  const tray = '[aria-label="快捷提问"]'
  const panel = '[role="dialog"]'
  const panelButton = panel + ' button'
  await until(() => find(tray), 'quick tools')
  if (restore) {
    assert(await clickLabel('^中英互译$', tray + ' button'))
    assert(await evaluate(() => document.querySelector('main textarea').value.includes('译成中文')))
    assert.equal(stubRequests.length, 0)
    console.log('PASS: chosen shortcuts restored after restarting the app')
    return
  }
  assert(await clickLabel('^选择对话模型$'))
  await until(() => find('[role="listbox"]'), 'model sheet')
  await snapshot('模型选择')
  await back()
  assert(await clickLabel('^更多工具$'))
  await until(() => find(panel), 'more tools sheet')
  await snapshot('全部工具')
  assert(await clickLabel('^自定义首页$', panelButton))
  assert(await clickLabel('^解释概念$', panelButton))
  assert.equal(await clickLabel('^完成$', panelButton), false)
  assert(await clickLabel('^中英互译$', panelButton))
  await snapshot('工具排序')
  assert(await clickLabel('^完成$', panelButton))
  assert(await clickLabel('^中英互译$', tray + ' button'))
  await until(() => find('[aria-label="展开输入"]'), 'expand composer')
  assert(await clickLabel('^展开输入$'))
  const body =
    '请帮我检查这份行程，尽量减少绕路。\n\n周六上午去海边，下午参观博物馆。\n周日上午逛老街，下午四点返程。'
  assert(await type(panel + ' textarea', body))
  await snapshot('编辑草稿')
  await back()
  assert.equal(await find(panel), false)
  assert.equal(await evaluate(() => document.querySelector('main textarea').value), body)
  assert.equal(stubRequests.length, 0)
  assert(await clickLabel('^展开输入$'))
  assert(await clickLabel('^完成$', panelButton))
  assert.equal(await evaluate(() => document.querySelector('main textarea').value), body)
  assert(await type('main textarea', ''))
  assert(await clickLabel('^设置$'))
  assert(await clickLabel('^深色$', '[role="radiogroup"] button'))
  await until(() => find('body[data-ds-dark-theme]'), 'dark setting')
  await back()
  await snapshot('深色首页')
  assert(await clickLabel('^设置$'))
  assert(await clickLabel('^跟随系统$', '[role="radiogroup"] button'))
  await back()
  assert.equal(stubRequests.length, 0)
  console.log(
    'PASS: model chooser, customized shortcuts, unsent full-screen draft, theme switching'
  )
}

async function testChatExtras() {
  await until(() => find('textarea'), 'chat restored')
  assert(await clickLabel('^打开边栏$'))
  assert(await clickLabel('^(开启新对话|新建对话|新对话|开始新对话)$'))
  await until(
    () =>
      evaluate(async () => {
        await document.fonts.ready
        return ['深度思考', '智能搜索'].every((label) =>
          document.querySelector(`button[aria-label="${label}"]`)?.innerText.trim()
        )
      }),
    'both composer modes retain readable labels'
  )
  await snapshot('中文首页')
  assert(
    await evaluate(() => {
      const toggle = document.querySelector('button[aria-label="深度思考"]')
      if (toggle?.getAttribute('aria-pressed') === 'false') toggle.click()
      return Boolean(toggle)
    })
  )
  const prompts = ['目录核验第一问', '目录核验第二问']
  for (const [index, prompt] of prompts.entries()) {
    await until(() => find('textarea'), 'active composer')
    assert(await type('textarea', prompt))
    assert(await clickLabel('^发送$'))
    if (index === 0) {
      await until(
        () =>
          evaluate(() =>
            [...document.querySelectorAll('button[aria-expanded="false"]')].some(
              (button) => button.textContent.trim() === '正在思考'
            )
          ),
        'thinking starts collapsed during generation'
      )
    }
    await until(
      async () =>
        await evaluate(
          (count) =>
            document.querySelectorAll('[data-question-id]').length === count &&
            document.body.innerText.split('可以按选书、阅读、整理三步安排。').length > count,
          index + 1
        ),
      'answer ' + (index + 1)
    )
    assert.equal(await visibleText(reasoningFixture), false)
    assert(await visibleText(answerPreamble))
    if (index === 0) {
      const folded = 'button[aria-expanded="false"]'
      const expanded = 'button[aria-expanded="true"]'
      await until(() => find('button[aria-label="引用追问"]'), 'completed answer actions')
      await evaluate((selector) => {
        const header = [...document.querySelectorAll(selector)].find((button) =>
          button.textContent.trim().startsWith('已思考')
        )
        header?.scrollIntoView({ block: 'start' })
      }, folded)
      await snapshot('思考默认收起')
      assert(await clickLabel('^已思考', folded))
      assert(await visibleText(reasoningFixture))
      assert(await clickLabel('^已思考', expanded))
      assert.equal(await visibleText(reasoningFixture), false)
    }
  }
  assert(await clickLabel('^提问目录$'))
  await until(() => find('[role="dialog"]'), 'question outline')
  assert(await visibleText(prompts[0]))
  assert(await visibleText(prompts[1]))
  await snapshot('提问目录')
  const input = '[role="dialog"] input[type="search"]'
  assert(await type(input, reasoningFixture))
  await until(() => visibleText('这段对话里没有匹配的内容'), 'hidden reasoning excluded')
  assert(await type(input, '预留缓冲'))
  await until(
    () => evaluate(() => document.querySelectorAll('[role="dialog"] mark').length === 2),
    'both matching answers'
  )
  await snapshot('对话内搜索')
  assert(await click('[role="dialog"] button small mark'))
  await until(async () => !(await find('[role="dialog"]')), 'search panel dismissed')
  assert(
    await evaluate(() => {
      const box = document.querySelector('[data-answer-id]').getBoundingClientRect()
      return box.top >= 0 && box.top < innerHeight / 2
    })
  )
  assert(await clickLabel('^提问目录$'))
  await back()
  assert.equal(await find('[role="dialog"]'), false)
  assert(await clickLabel('^提问目录$'))
  assert(await clickLabel('^' + prompts[0] + '$', '[role="dialog"] button'))
  await until(
    () =>
      evaluate(() => {
        const first = document.querySelector('[data-question-id]')
        const top = first?.getBoundingClientRect().top
        return top >= 0 && top < innerHeight / 2
      }),
    'scroll to the first question'
  )
  await snapshot('跳转到提问')
  const firstTop = () =>
    evaluate(() => document.querySelector('[data-question-id]').getBoundingClientRect().top)
  const topBefore = await firstTop()
  assert(await type('main textarea', '暂存一条还未发出的提问'))
  assert(await clickLabel('^打开边栏$'))
  await until(() => sidebarText('草稿'), 'unsent draft marker')
  await back()
  assert(await clickLabel('^开启新对话$'))
  await until(() => clickLabel('^继续上次对话$'), 'resume recent chat')
  await until(() => find('[data-question-id]'), 'original conversation')
  assert.equal(
    await evaluate(() => document.querySelector('main textarea').value),
    '暂存一条还未发出的提问'
  )
  assert(Math.abs((await firstTop()) - topBefore) < 12, 'reading position after returning')
  assert(await type('main textarea', ''))

  await until(() => find('button[aria-label="回到最新"]'), 'return to latest button')
  assert(
    await evaluate(() => {
      const button = document.querySelector('button[aria-label="回到最新"]')
      const list = document.querySelector('[data-question-id]')?.parentElement?.parentElement
      return button.getBoundingClientRect().top >= list.getBoundingClientRect().bottom - 1
    }),
    'return to latest stays outside the scrollable answer'
  )
  await snapshot('回到最新入口')
  assert(await clickLabel('^回到最新$'))
  await until(async () => !(await find('button[aria-label="回到最新"]')), 'scrolled to the end')

  const quoteLatest = () =>
    evaluate(() => {
      const button = [...document.querySelectorAll('button[aria-label="引用追问"]')].at(-1)
      button?.click()
      return Boolean(button)
    })
  const quotePreview = '[role="group"][aria-label="引用回复"]'
  assert(await quoteLatest())
  assert(await find(quotePreview))
  assert.equal(await find('button[aria-label="发送"]'), false)
  await snapshot('引用追问草稿')
  const followUp = '能把计划压缩到半天吗？'
  assert(await type('textarea', followUp))
  assert(await clickLabel('^移除引用$'))
  assert.equal(await find(quotePreview), false)
  assert.equal(await evaluate(() => document.querySelector('textarea').value), followUp)
  assert(await quoteLatest())
  assert.equal(await evaluate(() => document.querySelector('textarea').value), followUp)
  assert.equal(stubRequests.filter(({ payload }) => payload).length, 2)
  assert(await clickLabel('^发送$'))
  await until(() => stubRequests.filter(({ payload }) => payload).length === 3, 'quoted follow-up')
  const latestRequest = stubRequests.filter(({ payload }) => payload).at(-1).payload
  const question = latestRequest.messages.filter(({ role }) => role === 'user').at(-1)
  const questionText =
    typeof question.content === 'string'
      ? question.content
      : question.content
          .filter(({ type }) => type === 'text')
          .map(({ text }) => text)
          .join('\n')
  assert(questionText.startsWith('> 可以按选书、阅读、整理三步安排。'))
  assert(questionText.endsWith(followUp))
  assert(!questionText.includes(reasoningFixture))
  assert.equal(await find(quotePreview), false)
  await until(
    () => evaluate(() => document.querySelectorAll('button[aria-label="引用追问"]').length === 3),
    'quoted follow-up answer'
  )

  await evaluate(() => {
    const original = MessagePort.prototype.postMessage
    window.qaExport = { name: null, chunks: [], complete: false }
    window.qaRestoreExportBridge = () => {
      MessagePort.prototype.postMessage = original
      delete window.qaRestoreExportBridge
      delete window.qaExport
    }
    MessagePort.prototype.postMessage = function (data, ...rest) {
      const request = typeof data === 'string' ? JSON.parse(data) : null
      switch (request?.method) {
        case 'export.pick':
          window.qaExport.name = JSON.parse(request.value)
          break
        case 'export.chunk':
          window.qaExport.chunks.push(request.value)
          break
        case 'export.close':
          window.qaExport.complete = true
          break
        default:
          return original.call(this, data, ...rest)
      }
      const reply = { id: request.id, ok: true, value: true }
      queueMicrotask(() =>
        this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(reply) }))
      )
    }
  })
  try {
    assert(await clickLabel('^打开边栏$'))
    assert(await click('[aria-current="page"] button[aria-label="更多"]'))
    await snapshot('会话导出入口')
    assert(await clickLabel('^导出为 Markdown$'))
    await until(() => evaluate(() => window.qaExport.complete), 'Markdown export completed')
    const exported = await evaluate(() => window.qaExport)
    assert.equal(exported.name.type, 'text/markdown')
    assert.match(exported.name.filename, /\.md$/)
    const body = Buffer.concat(
      exported.chunks.map((chunk) => Buffer.from(chunk, 'base64'))
    ).toString('utf8')
    assert(body.startsWith('# '))
    for (const prompt of prompts) assert(body.includes(prompt))
    assert(body.includes('**周六**'))
    assert(!body.includes(fakeKey))
  } finally {
    await evaluate(() => window.qaRestoreExportBridge?.())
  }
  console.log(
    'PASS: collapsed thinking, visible answer text, return to latest, quote and Markdown export'
  )
}

try {
  await send('Fetch.enable', { patterns: [{ urlPattern: 'https://api.deepseek.com/*' }] })
  if (mode === 'reopen') {
    await until(() => find('textarea'), 'chat without a second key prompt')
    assert.equal(await find('#connect-key'), false)
    assert(await clickLabel('^(Open sidebar|打开边栏)$'))
    await until(
      async () => (await sidebarText(chatTitle)) || (await sidebarText('QA first chat')),
      'saved chat'
    )
    assert(await sidebarText('置顶'))
    console.log('PASS: encrypted key, local conversation and pin restored on restart')
  } else if (mode === 'restore-archive') {
    await testBackupRestore()
  } else if (mode === 'export') {
    await until(() => find('textarea'), 'chat restored')
    assert(await clickLabel('^(Open sidebar|打开边栏)$'))
    assert(await clickLabel('^(Settings|设置)$'))
    assert(await openSettingsPage('数据管理|Data Management|Data'))
    assert(await clickLabel('^(Download|下载)$', '[role="dialog"] button'))
    console.log('PASS: requested an Android document destination for history export')
  } else if (mode === 'github-updates') {
    await testGitHubUpdates()
    console.log('PASS: GitHub check, download, installer action, and release fallback UI')
  } else if (mode === 'github-download-live') {
    await testLivePackageDownload()
  } else if (mode === 'reader' || mode === 'reader-restore') {
    await testSavedAnswer(mode === 'reader-restore')
  } else if (mode === 'phone-tools' || mode === 'tools-restore') {
    await testPhoneTools(mode === 'tools-restore')
  } else if (mode === 'chat-extras') {
    await testChatExtras()
  } else if (mode === 'typography' || mode === 'typography-restore') {
    await testTypography(mode === 'typography-restore')
  } else if (mode === 'github-live') {
    await openUpdates()
    assert(await clickUpdateCheck())
    await until(
      async () => {
        const status = await updateStatus()
        return Boolean(status && !status.startsWith('正在检查'))
      },
      'native public release check',
      25_000
    )
    const status = await updateStatus()
    const match = /^(发现新版本 |没有可用更新，最新发布为 )(v\d+\.\d+\.\d+)。$/.exec(status)
    assert(match, status)
    assert.equal(
      await updateDownload(),
      match[1] === '发现新版本 '
        ? 'https://github.com/ruoruo43/deepseek-mobile-public/releases/tag/' + match[2]
        : null
    )
    console.log('PASS: anonymous Android GitHub release check returned ' + match[2])
  } else if (mode === 'picker') {
    const action = process.env.DS_QA_PICKER_ACTION
    assert(['拍照', '相册', '文件'].includes(action))
    await send('Network.enable')
    await until(() => find('textarea'), 'chat restored')
    await until(() => clickLabel('^选择对话模型$'), 'model selector')
    await until(() => clickLabel('^Flash$', '[role="option"]'), 'Flash model')
    await evaluate(() => {
      window.qaPickerFiles = []
      document.addEventListener(
        'change',
        (event) => {
          if (event.target instanceof HTMLInputElement && event.target.type === 'file') {
            window.qaPickerFiles = Array.from(event.target.files ?? []).map(
              ({ name, type, size }) => ({
                name,
                type,
                size,
              })
            )
          }
        },
        true
      )
    })
    assert(await clickLabel('^添加附件$'))
    assert(await clickLabel('^' + action + '$', '[role="dialog"] button'))
    console.log('OPEN: ' + action)
    try {
      await until(
        () => stubRequests.some(({ path }) => path === '/anthropic/v1/files'),
        'upload of the user-selected Android fixture',
        75_000
      )
    } catch (error) {
      console.log('Picker result:', await evaluate(() => window.qaPickerFiles), networkFailures)
      throw error
    }
    await snapshot(action + '返回输入框')
    console.log('PASS: ' + action + ' returned an attachment to the existing upload flow')
  } else {
    await until(() => find('#connect-key'), 'first-run key form')
    assert.equal(await evaluate(() => document.documentElement.lang), 'zh-CN')
    assert(await visibleText('验证并开始'))
    await snapshot('首次连接')
    assert(await clickLabel('^检查更新$'))
    await until(() => find('[role="dialog"] dd'), 'update panel before DeepSeek setup')
    assert.equal(await find('[role="dialog"] input'), false)
    assert(await clickLabel('^关闭$', '[role="dialog"] button'))
    await until(() => find('#connect-key'), 'first-run key form after closing updates')
    assert(await type('#connect-key', 'qa-key-invalid'))
    assert(await clickLabel('^显示密钥$'))
    assert(await find('#connect-key[type="text"]'))
    assert(await clickLabel('^隐藏密钥$'))
    assert(await find('#connect-key[type="password"]'))
    assert(await click('form button[type="submit"]'))
    await until(() => find('[role="alert"]'), 'invalid-credential feedback')
    assert(await type('#connect-key', fakeKey))
    assert(await click('form button[type="submit"]'))
    await until(
      async () => (await find('textarea')) && !(await find('#connect-key')),
      'chat after key validation'
    )
    assert.deepEqual(
      stubRequests
        .filter(({ path }) => path === '/models')
        .map(({ authenticated }) => authenticated),
      [false, true]
    )
    assert.equal(
      await evaluate(() =>
        Object.values(localStorage).some((value) => value.includes('qa-key-verified-offline'))
      ),
      false
    )
    console.log(
      'PASS: invalid key rejected, valid key opens chat without plaintext WebView storage'
    )
    const viewportWidth = await evaluate(() => innerWidth)
    const expectedWidth = Number(process.env.DS_QA_VIEWPORT_WIDTH)
    if (expectedWidth) {
      assert(Math.abs(viewportWidth - expectedWidth) <= 1, 'expected Android viewport width')
    }
    console.log('Android WebView width: ' + viewportWidth + ' CSS px')
    assert.equal(await visibleText('今天想聊点什么？'), false)
    assert(
      await evaluate(async () => {
        await document.fonts.ready
        const labels = ['深度思考', '智能搜索', '添加附件', '语音输入']
        const buttons = labels.map((label) =>
          document.querySelector('button[aria-label="' + label + '"]')
        )
        const boxes = buttons.map((button) => button?.getBoundingClientRect())
        const chip = buttons[0]?.firstElementChild?.getBoundingClientRect()
        return (
          !document.querySelector('button[aria-label="发送"]') &&
          chip &&
          chip.height <= 30.5 &&
          getComputedStyle(buttons[3]).backgroundColor === 'rgba(0, 0, 0, 0)' &&
          boxes.every(
            (box, index) =>
              box &&
              box.width >= 43.5 &&
              box.height >= 43.5 &&
              Math.abs(box.top - boxes[0].top) < 2 &&
              (index === 0 || box.left >= boxes[index - 1].right)
          )
        )
      }),
      'compact control faces retain four full touch targets on a single row'
    )
    await snapshot('首页')
    assert(await clickLabel('^添加附件$'))
    for (const action of ['拍照', '相册', '文件']) {
      assert(await visibleText(action))
    }
    await snapshot('附件面板')
    await back()
    assert.equal(await find('[role="dialog"]'), false)
    assert(await find('[role="group"][aria-label="快捷提问"]'))
    assert(await find('main h1'))
    assert(await clickLabel('^总结要点$'))
    assert(
      await evaluate(() => /Summarize|总结|提炼/.test(document.querySelector('textarea').value))
    )
    assert(await evaluate(() => document.activeElement === document.querySelector('textarea')))
    await send('DOM.enable')
    await send('CSS.enable')
    const { root } = await send('DOM.getDocument')
    const { nodeId } = await send('DOM.querySelector', {
      nodeId: root.nodeId,
      selector: 'textarea',
    })
    await send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: ['focus-visible'] })
    const composerFocus = await evaluate(() => {
      const textarea = document.querySelector('textarea')
      const composer = textarea.parentElement.parentElement
      const composerStyle = getComputedStyle(composer)
      const accent = document.createElement('span').style
      accent.color = composerStyle.getPropertyValue('--ds-app-accent').trim()
      return {
        textareaOutline: getComputedStyle(textarea).outlineStyle,
        composerBorder: composerStyle.borderTopColor,
        accentColor: accent.color,
      }
    })
    await send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: [] })
    assert.equal(composerFocus.textareaOutline, 'none', 'the textarea has no inner focus outline')
    assert.equal(
      composerFocus.composerBorder,
      composerFocus.accentColor,
      'the composer keeps its accent border while the textarea is focused'
    )
    assert(await find('button[aria-label="发送"]'))
    if (viewportWidth >= 258) {
      assert(
        await evaluate(() => {
          const buttons = ['深度思考', '智能搜索', '添加附件', '语音输入', '发送'].map((label) =>
            document.querySelector('button[aria-label="' + label + '"]')?.getBoundingClientRect()
          )
          return buttons.every(
            (box, index) =>
              box &&
              Math.abs(box.top - buttons[0].top) < 2 &&
              (index === 0 || box.left >= buttons[index - 1].right)
          )
        }),
        'adding the send action keeps the tool row on one line'
      )
    }
    assert(
      await evaluate(() =>
        document
          .querySelector('textarea')
          .dispatchEvent(
            new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
          )
      ),
      'Android Enter remains available for a newline'
    )
    assert(!stubRequests.some(({ payload }) => payload))
    console.log('PASS: prompt shortcut and Android Enter leave the draft unsent')

    assert(await clickLabel('^(Open sidebar|打开边栏)$'))
    assert(
      await evaluate(async () => {
        const drawer = document.querySelector('input[type="search"]')?.parentElement?.parentElement
        const mark = drawer?.querySelector('[class^="brand-"]')
        if (!mark) return false
        const asset = /url\(["']?([^"')]+ds-dolphin[^"')]+)["']?\)/.exec(
          getComputedStyle(mark).backgroundImage
        )?.[1]
        if (!asset) return false
        const image = new Image()
        image.src = asset
        await image.decode()
        return image.naturalWidth === 320 && image.naturalHeight === 320
      })
    )
    assert(await clickLabel('^(Settings|设置)$'))
    assert(
      await evaluate((selector) => {
        const panel = document.querySelector(selector)
        return panel?.clientWidth >= Math.min(559, innerWidth - 1)
      }, settingsPanel),
      'the mobile settings index uses the available width'
    )
    await snapshot('设置')
    if (screenshots) {
      assert(await openSettingsPage('外观与字号'))
      assert(await clickLabel('^(Dark|深色)$', '[role="dialog"] button'))
      await until(() => find('body[data-ds-dark-theme]'), 'dark palette')
      assert(await clickLabel('^返回设置$'))
      await snapshot('深色设置')
      assert(await openSettingsPage('外观与字号'))
      assert(await clickLabel('^(System|跟随系统)$', '[role="dialog"] button'))
      assert(await clickLabel('^返回设置$'))
    }
    assert(await openSettingsPage('对话偏好'))
    const instructions = '请先给结论，再按天安排。'
    assert(await type('#instructions', instructions))
    assert(await clickLabel('^(Confirm|OK|确定|确认)$', '[role="dialog"] button'))
    await back()
    await until(() => find(settingsPanel + '[aria-label="设置"]'), 'settings index after Back')
    await back()
    await until(() => find('input[type="search"]'), 'history drawer after settings closes')
    assert.equal(await find('[role="dialog"]'), false)
    await back()
    assert.equal(await find('input[type="search"]'), false)

    assert(await type('textarea', '帮我安排一个周末读书计划。每天只有半小时。'))
    assert(await clickLabel('^(Send|发送)$'))
    await until(() => visibleText(searchKeyword), 'streaming answer')
    await until(() => find('.katex'), 'KaTeX formulas')
    assert(
      await evaluate(() => {
        const operator = document.querySelector('.katex .katex-html .mbin')
        return (
          operator?.textContent === '×' &&
          getComputedStyle(operator).fontFamily.includes('DS Latin')
        )
      })
    )
    await until(() => find('.md-mermaid-diagram svg'), 'Mermaid diagram')
    if (screenshots) {
      await until(
        async () =>
          !(await visibleText('Instructions saved.')) && !(await visibleText('指令已保存。')),
        'instruction feedback to clear'
      )
      await evaluate(() =>
        document
          .querySelector('.ds-assistant-message-main-content')
          ?.parentElement?.scrollIntoView({ block: 'start' })
      )
      await snapshot('会话')
    }
    assert.equal(stubRequests.find(({ payload }) => payload)?.payload.model, 'deepseek-flash')
    assert(stubRequests.find(({ payload }) => payload)?.payload.system.includes(instructions))
    console.log('PASS: custom instructions, Flash SSE, formula and diagram rendering')

    assert(await clickLabel('^(Choose chat model|选择对话模型)$'))
    assert(await clickLabel('^Pro$', '[role="option"]'))
    assert(
      await evaluate(() => {
        const input = document.querySelector('input[type="file"]')
        if (!input) return false
        const files = new DataTransfer()
        files.items.add(new File(['test'], 'fixture.png', { type: 'image/png' }))
        input.files = files.files
        input.dispatchEvent(new Event('change', { bubbles: true }))
        return true
      })
    )
    await until(
      () => evaluate(() => /Switch to Flash|切换到 Flash/.test(document.body.innerText)),
      'Pro image rejection'
    )
    assert(!stubRequests.some(({ path }) => path.endsWith('/files')))
    assert(await type('textarea', '能不能再精简一点？'))
    assert(await clickLabel('^(Send|发送)$'))
    await until(() => stubRequests.filter(({ payload }) => payload).length === 2, 'Pro request')
    const pro = stubRequests.filter(({ payload }) => payload)[1].payload
    assert.equal(pro.model, 'deepseek-v4-pro')
    assert.equal(pro.tools, undefined)
    assert(!pro.messages.some(({ role }) => role === 'latest_reminder'))
    console.log('PASS: model switch, local image rejection before upload and Pro request')

    assert(await clickLabel('^(Open sidebar|打开边栏)$'))
    await until(() => sidebarText(chatTitle), 'saved title')
    assert(await type('input[type="search"]', searchKeyword))
    await until(() => sidebarText(chatTitle), 'match in chat body')
    assert(await sidebarMore())
    await until(() => clickLabel('(Pin chat|置顶会话)$', '[role="menuitem"]'), 'pin action')
    await until(() => evaluate(() => /Pinned|置顶/.test(document.body.innerText)), 'pinned group')
    if (screenshots) {
      await until(
        async () => !(await visibleText('当前对话包含图片')),
        'image warning feedback to clear'
      )
      await snapshot('会话抽屉')
    }
    assert(await type('input[type="search"]', 'allow-only-unmatched-result'))
    await until(
      () => evaluate(() => /No matching chats|没有找到匹配的会话/.test(document.body.innerText)),
      'empty history search'
    )
    assert(await clickLabel('^清除搜索$'))
    assert.equal(await evaluate(() => document.querySelector('input[type="search"]').value), '')
    console.log('PASS: local body search, empty result, clear button and pinned group')

    const egressBlocked = await evaluate(async () => {
      try {
        await fetch('https://example.com/', { signal: AbortSignal.timeout(4000) })
        return false
      } catch (error) {
        return error instanceof TypeError
      }
    })
    assert(egressBlocked)
    await until(() => sidebarText(chatTitle), 'restored list')
    assert(await sidebarMore())
    await until(
      () => clickLabel('(Share current branch|分享当前分支)$', '[role="menuitem"]'),
      'share action'
    )
    console.log('PASS: blocked non-DeepSeek connection and opened native share action')
  }
} finally {
  socket.close()
}
