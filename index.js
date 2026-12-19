/* ============================================================================
 * dsh-550w-boot — Host 半侧
 * ----------------------------------------------------------------------------
 *   1) `/dsh-550w/v2/boot`   —— 下发按配置定制后的 550W // MOSS 开机动画页
 *                               （操作员名字、终幕标语、开机音乐、播放倍数在下发时注入）
 *   2) `/dsh-550w/v2/events` —— SSE 通道：把「开始播放」推给已连接的浏览器半侧
 *   3) `/dsh-550w/v2/config` —— 配置读写（名字 / 音乐 / 开关 / 倍数 / 静音 / 标语），
 *                               存 ~/.dsh/dsh-550w.json；设置页经此读写
 *   4) `/dsh-550w/v2/config/upload` —— 上传开机音乐（原始字节，落盘 dsh-550w-bgm/）
 *   5) `/dsh-550w/v2/bgm`    —— 自定义开机音乐文件（配置了 bgmPath 时下发）
 *   6) `play_550w_boot`      —— 代理工具：随时重播（与启动自播同一入口）
 *   7) tapIndex 注入首屏兜底黑幕（dsh550w-cover）：文档一解析就把窗口盖住，
 *      等浏览器半侧的开机动画接管；8 秒 failsafe 无条件放行，绝不锁死界面。
 *
 * 说明：动画在 DSH 窗口内铺满播放（body 级覆盖层），不新开窗口、不启动任何
 * 外部程序；原 Antigravity 预热 / 切换 / 快捷方式逻辑已全部移除。
 * ========================================================================== */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const PACKAGE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const NS = 'dsh-550w-boot'
const ROUTE_BASE = '/dsh-550w'
/* v2：本进程里可能残留一次失败激活泄漏的 /dsh-550w/boot·events 旧路由
   （它们的清理函数从未注册）。换新路径让本次激活拿到属于自己的路由与
   SSE 连接集；进程重启后旧残留消失，v2 路径照常工作。 */
const BOOT_PATH = ROUTE_BASE + '/v2/boot'
const EVENTS_PATH = ROUTE_BASE + '/v2/events'
const CONFIG_PATH = ROUTE_BASE + '/v2/config'
const BGM_PATH = ROUTE_BASE + '/v2/bgm'
const BOOT_FILE = path.join(PACKAGE_ROOT, 'assets', 'boot.html')

/* ------------------------------ 配置 ------------------------------ */

/** 终幕「行星发动机」四张遥测卡：数值 + 单位（对应 assets/boot.html 的 fm-val 块）。 */
const ENGINE_DEFAULTS = {
  engOutput: '88.4', engOutputUnit: '%',
  engActive: '1,044', engActiveUnit: '/ 1,200',
  engMaint: '156', engMaintUnit: '台',
  engFuel: '93.4', engFuelUnit: '%',
}
/** [默认 HTML 锚点, 数值键, 单位键] —— 锚点必须与 boot.html 里的原始块逐字一致。 */
const ENGINE_CARDS = [
  ['<div class="fm-val">88.4 <span class="fm-unit">%</span></div>', 'engOutput', 'engOutputUnit'],
  ['<div class="fm-val">1,044 <span class="fm-unit">/ 1,200</span></div>', 'engActive', 'engActiveUnit'],
  ['<div class="fm-val">156 <span class="fm-unit">台</span></div>', 'engMaint', 'engMaintUnit'],
  ['<div class="fm-val">93.4 <span class="fm-unit">%</span></div>', 'engFuel', 'engFuelUnit'],
]

const DEFAULTS = {
  operator: '操作员',
  bgmPath: '',
  playMode: 'on',    // on=开（每次打开页面都播）| off=关（旧值 once/always 迁移为 on）
  speed: 1,          // 播放倍数 0.25–4，1 为原速
  muted: false,      // 开播即静音（动画里按 M 可恢复）
  tagline: 'DeepSeek Harness 550W 核心已上线', // 终幕问候语后半句
  ...ENGINE_DEFAULTS,
}
const PLAY_MODES = ['on', 'off']
const SPEED_RANGE = [0.25, 4]
const CONFIG_FILE = path.join(process.env.DSH_HOME || path.join(os.homedir(), '.dsh'), 'dsh-550w.json')
/** 上传的自定义音乐落盘目录（与配置同级）。 */
const BGM_DIR = path.join(path.dirname(CONFIG_FILE), 'dsh-550w-bgm')

/** 允许的开机音乐扩展名（同时是 bgm 路由的白名单）。 */
const AUDIO_EXT = /\.(mp3|wav|ogg|oga|m4a|aac|flac|webm)$/i
const AUDIO_TYPES = {
  '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.oga': 'audio/ogg',
  '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.flac': 'audio/flac', '.webm': 'audio/webm',
}

function normalizeConfig(input) {
  const src = input && typeof input === 'object' ? input : {}
  const out = { ...DEFAULTS }
  if (typeof src.operator === 'string') {
    const name = src.operator.trim().slice(0, 24)
    out.operator = name || DEFAULTS.operator
  }
  if (typeof src.bgmPath === 'string') {
    out.bgmPath = src.bgmPath.trim().slice(0, 300)
  }
  if (typeof src.playMode === 'string') {
    if (PLAY_MODES.includes(src.playMode)) out.playMode = src.playMode
    else if (src.playMode === 'once' || src.playMode === 'always') out.playMode = 'on' // 旧配置迁移
  }
  if (typeof src.speed === 'number' || (typeof src.speed === 'string' && src.speed !== '')) {
    const n = Number(src.speed)
    if (Number.isFinite(n)) out.speed = Math.min(SPEED_RANGE[1], Math.max(SPEED_RANGE[0], n))
  }
  if (typeof src.muted === 'boolean') {
    out.muted = src.muted
  } else if (src.muted === 'true' || src.muted === 1) {
    out.muted = true
  } else if (src.muted === 'false' || src.muted === 0) {
    out.muted = false
  }
  if (typeof src.tagline === 'string') {
    const text = src.tagline.trim().slice(0, 48)
    out.tagline = text || DEFAULTS.tagline
  }
  for (const [key, def] of Object.entries(ENGINE_DEFAULTS)) {
    if (typeof src[key] === 'string') {
      const limit = key.endsWith('Unit') ? 10 : 16
      const text = src[key].trim().slice(0, limit)
      out[key] = text || def
    }
  }
  return out
}

function readConfig() {
  try {
    return normalizeConfig(JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8')))
  } catch (err) {
    return { ...DEFAULTS }
  }
}

function writeConfig(next) {
  const cfg = normalizeConfig(next)
  fs.mkdirSync(path.dirname(CONFIG_FILE), { recursive: true })
  const tmp = CONFIG_FILE + '.tmp'
  fs.writeFileSync(tmp, JSON.stringify(cfg, null, 2), 'utf8')
  fs.renameSync(tmp, CONFIG_FILE)
  return cfg
}

/** HTML 文本上下文转义。 */
function escapeHtml(text) {
  return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

/** JS 字符串字面量转义（防注入到 <script> 内的字面量）。 */
function escapeJsString(text) {
  return String(text)
    .replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/'/g, "\\'")
    .replace(/</g, '\\x3c').replace(/>/g, '\\x3e')
    .replace(/\r/g, '\\r').replace(/\n/g, '\\n')
}

/** 内置 BGM 的 data URI（下发时若配置了自定义音乐则整体替换掉）。 */
const BGM_DATA_URI_RE = /data:audio\/mpeg;base64,[A-Za-z0-9+/=]+/

export const inject = ['connection']

/** 静态页按 mtime 缓存：改完插件刷新页面即生效。 */
let bootCache = null
function readBootHtml() {
  try {
    const st = fs.statSync(BOOT_FILE)
    if (!bootCache || bootCache.mtimeMs !== st.mtimeMs) {
      bootCache = { mtimeMs: st.mtimeMs, buffer: fs.readFileSync(BOOT_FILE) }
    }
    return bootCache.buffer
  } catch (err) {
    return null
  }
}

export function apply(ctx) {
  const disposers = []
  /** 已连接的 SSE 响应：工具触发时向每个连接推送一次 play。 */
  const sseClients = new Set()

  /* 清理必须最先注册：后面任何一步抛错（例如路由冲突、工具注册失败）
     都要能随 fiber 卸载把已注册的资源还回去，否则就是一次路由泄漏。 */
  ctx.effect(() => () => {
    for (const res of sseClients) {
      try { res.end() } catch (err) { /* noop */ }
    }
    sseClients.clear()
    for (const dispose of disposers) {
      try { dispose() } catch (err) { /* noop */ }
    }
  })

  const webServer = (typeof ctx.get === 'function' ? ctx.get('webServer') : undefined) || ctx.webServer
  const connection = (typeof ctx.get === 'function' ? ctx.get('connection') : undefined) || ctx.connection
  const hasRoutes = !!webServer && typeof webServer.register === 'function'

  /** 浏览器信任栅栏：自定义路由必须过一遍，否则可被任意网页读写。 */
  function rejected(req, res) {
    try {
      if (!connection || typeof connection.requestRejection !== 'function') return false
      const code = connection.requestRejection(req)
      if (code === undefined || code === null || code === false) return false
      res.statusCode = typeof code === 'number' ? code : 403
      res.end()
      return true
    } catch (err) {
      return false
    }
  }

  function registerRoute(route) {
    const inner = route && route.handler
    const wrapped = Object.assign({}, route, {
      handler: (req, res) => {
        if (rejected(req, res)) return
        return inner(req, res)
      },
    })
    try {
      return webServer.register(wrapped)
    } catch (err) {
      try {
        ctx.logger?.warn?.(`[${NS}] 路由 ${route.path} 注册失败（可能已被占用）：${err && err.message}`)
      } catch (err2) { /* noop */ }
      return null
    }
  }

  function sendBuffer(res, type, buffer) {
    res.writeHead(200, {
      'Content-Type': type,
      'Cache-Control': 'public, max-age=300',
      'Content-Length': String(buffer.length),
    })
    res.end(buffer)
  }

  function sendJson(res, code, payload) {
    const body = Buffer.from(JSON.stringify(payload), 'utf8')
    res.writeHead(code, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'Content-Length': String(body.length),
    })
    res.end(body)
  }

  function readBodyBuffer(req, limit = 16 * 1024 * 1024) {
    return new Promise((resolve) => {
      let size = 0
      const chunks = []
      req.on('data', (chunk) => {
        size += chunk.length
        if (size > limit) {
          req.destroy()
          resolve(null)
          return
        }
        chunks.push(chunk)
      })
      req.on('end', () => resolve(Buffer.concat(chunks)))
      req.on('error', () => resolve(null))
    })
  }

  async function readBody(req, limit = 16 * 1024 * 1024) {
    const buf = await readBodyBuffer(req, limit)
    return buf ? buf.toString('utf8') : ''
  }

  /** 向所有已连接界面推送一次播放信号，返回连接数。 */
  function broadcastPlay() {
    let delivered = 0
    for (const res of sseClients) {
      try {
        res.write('data: play\n\n')
        delivered += 1
      } catch (err) {
        sseClients.delete(res)
        try { res.end() } catch (err2) { /* noop */ }
      }
    }
    return delivered
  }

  if (hasRoutes) {
    disposers.push(registerRoute({
      kind: 'exact',
      path: BOOT_PATH,
      handler: (req, res) => {
        const raw = readBootHtml()
        if (!raw) {
          res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' })
          res.end('dsh-550w-boot: assets/boot.html missing')
          return
        }
        /* 下发时按配置定制：
           - 操作员名字有三种写法要全覆盖：HTML 明文「操作员」（2 处问候语）、
             JS 转义 你好，操作员（\u64CD\u4F5C\u5458，1 处）、英文 HELLO, OPERATOR.；
           - 终幕标语后半句；
           - 自定义开机音乐（整体替换内置 BGM 的 data URI）。 */
        const cfg = readConfig()
        let html = raw.toString('utf8')
        if (cfg.operator !== DEFAULTS.operator) {
          const opHtml = escapeHtml(cfg.operator)
          const opJs = escapeJsString(cfg.operator)
          html = html.split('操作员').join(opHtml)                        // 明文问候语 ×2
          html = html.split('\\u64CD\\u4F5C\\u5458').join(opJs)           // JS 转义问候语 ×1
          html = html.replace('HELLO, OPERATOR.', 'HELLO, ' + opJs + '.') // 英文 ×1
        }
        if (cfg.tagline !== DEFAULTS.tagline) {
          html = html.split(DEFAULTS.tagline).join(escapeHtml(cfg.tagline))
        }
        if (cfg.bgmPath) html = html.replace(BGM_DATA_URI_RE, BGM_PATH)
        /* 播放倍数（非 1× 才动刀）：
           - 时间基准 t=(performance.now()-sc)/1e3 乘上倍数（无音频时钟路径）；
           - 音频走 playbackRate 同步变速（ue.el.currentTime 本身已是倍速时钟，
             两条路径在切换瞬间数值连续，不会跳变），启动/重播时随 startFromZero 一起设置。 */
        if (cfg.speed !== 1) {
          const s = String(cfg.speed)
          const timeAnchor = 'let t=(performance.now()-sc)/1e3'
          const startAnchor = 'await ue.startFromZero()'
          if (html.includes(timeAnchor) && html.includes(startAnchor)) {
            html = html.replace(timeAnchor, timeAnchor + '*' + s)
            html = html.replace(startAnchor, startAnchor + ',ue.el&&(ue.el.playbackRate=' + s + ')')
          } else {
            try {
              ctx.logger?.warn?.(`[${NS}] 播放倍数锚点缺失，本次按 1× 下发。`)
            } catch (err) { /* noop */ }
          }
        }
        /* 终幕行星发动机四张遥测卡：按配置重建 fm-val 块（数值与单位分别转义）；
           终端 THRUST 行里的「发动机出力 88.4%」同步出力数值 —— 卡片先换，
           剩下的 88.4% 只在终端行里。 */
        for (const [anchor, valueKey, unitKey] of ENGINE_CARDS) {
          if (!html.includes(anchor)) continue
          const block = '<div class="fm-val">' + escapeHtml(cfg[valueKey]) +
            ' <span class="fm-unit">' + escapeHtml(cfg[unitKey]) + '</span></div>'
          html = html.replace(anchor, block)
        }
        if (cfg.engOutput !== DEFAULTS.engOutput && html.includes('88.4%')) {
          html = html.replace('88.4%', escapeJsString(cfg.engOutput) + '%')
        }
        const body = Buffer.from(html, 'utf8')
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store', // 内容随配置变化，不缓存
          'Content-Length': String(body.length),
        })
        res.end(body)
      },
    }))

    disposers.push(registerRoute({
      kind: 'exact',
      path: EVENTS_PATH,
      handler: (req, res) => {
        res.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          Connection: 'keep-alive',
          'X-Accel-Buffering': 'no',
        })
        res.write(': connected\n\n')
        sseClients.add(res)
        const heartbeat = setInterval(() => {
          try { res.write(': hb\n\n') } catch (err) { /* closed by peer */ }
        }, 15000)
        const drop = () => {
          clearInterval(heartbeat)
          sseClients.delete(res)
          try { res.end() } catch (err) { /* noop */ }
        }
        req.on('close', drop)
        res.on('close', drop)
      },
    }))

    /* 配置读写：设置页 GET 读取、POST 保存（action:'reset' 恢复默认）。 */
    disposers.push(registerRoute({
      kind: 'exact',
      path: CONFIG_PATH,
      handler: async (req, res) => {
        const method = (req.method || 'GET').toUpperCase()
        if (method === 'GET') {
          sendJson(res, 200, { ok: true, config: readConfig(), defaults: DEFAULTS, file: CONFIG_FILE })
          return
        }
        if (method !== 'POST') {
          sendJson(res, 405, { ok: false, error: 'method not allowed' })
          return
        }
        const text = await readBody(req)
        let payload = {}
        try {
          payload = text ? JSON.parse(text) : {}
        } catch (err) {
          sendJson(res, 400, { ok: false, error: 'invalid json' })
          return
        }
        try {
          if (payload && payload.action === 'reset') {
            sendJson(res, 200, { ok: true, config: writeConfig({ ...DEFAULTS }) })
            return
          }
          const current = readConfig()
          const patch = {}
          for (const key of ['operator', 'bgmPath', 'playMode', 'speed', 'muted', 'tagline', ...Object.keys(ENGINE_DEFAULTS)]) {
            if (typeof payload[key] !== 'undefined') patch[key] = payload[key]
          }
          const next = normalizeConfig({ ...current, ...patch })
          // 自定义音乐必须是存在且扩展名受支持的音频文件
          if (next.bgmPath) {
            if (!AUDIO_EXT.test(next.bgmPath)) {
              sendJson(res, 400, {
                ok: false,
                error: '只支持 mp3 / wav / ogg / m4a / aac / flac / webm 音频文件。',
              })
              return
            }
            if (!fs.existsSync(next.bgmPath)) {
              sendJson(res, 400, { ok: false, error: '音乐文件不存在：' + next.bgmPath })
              return
            }
          }
          sendJson(res, 200, { ok: true, config: writeConfig(next) })
        } catch (err) {
          sendJson(res, 500, { ok: false, error: String((err && err.message) || err) })
        }
      },
    }))

    /* 开机音乐上传：POST 原始字节 + ?name=原文件名，落盘到 ~/.dsh/dsh-550w-bgm/，
       同时清掉上一份自定义音乐（只保留一份），返回落盘路径供设置页保存进配置。 */
    disposers.push(registerRoute({
      kind: 'exact',
      path: CONFIG_PATH + '/upload',
      handler: async (req, res) => {
        const method = (req.method || 'GET').toUpperCase()
        if (method !== 'POST') {
          sendJson(res, 405, { ok: false, error: 'method not allowed' })
          return
        }
        let rawName = ''
        try {
          const url = new URL(req.url || '/', 'http://127.0.0.1')
          rawName = decodeURIComponent(url.searchParams.get('name') || '')
        } catch (err) { /* noop */ }
        const base = path.basename(rawName)
        if (!base || !AUDIO_EXT.test(base)) {
          sendJson(res, 400, { ok: false, error: '只支持 mp3 / wav / ogg / m4a / aac / flac / webm 音频文件。' })
          return
        }
        const bytes = await readBodyBuffer(req, 64 * 1024 * 1024)
        if (!bytes || bytes.length === 0) {
          sendJson(res, 400, { ok: false, error: '上传内容为空或超过 64 MB。' })
          return
        }
        try {
          fs.mkdirSync(BGM_DIR, { recursive: true })
          for (const old of fs.readdirSync(BGM_DIR)) {
            if (/^custom-/.test(old)) {
              try { fs.rmSync(path.join(BGM_DIR, old), { force: true }) } catch (err) { /* noop */ }
            }
          }
          const target = path.join(BGM_DIR, 'custom-' + Date.now() + path.extname(base).toLowerCase())
          fs.writeFileSync(target, bytes)
          sendJson(res, 200, { ok: true, path: target, name: base, size: bytes.length })
        } catch (err) {
          sendJson(res, 500, { ok: false, error: String((err && err.message) || err) })
        }
      },
    }))

    /* 自定义开机音乐下发：只服务配置里指到的那一个文件（扩展名白名单）。 */
    disposers.push(registerRoute({
      kind: 'exact',
      path: BGM_PATH,
      handler: (req, res) => {
        const file = readConfig().bgmPath
        if (!file || !AUDIO_EXT.test(file)) {
          res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
          res.end('dsh-550w-boot: no custom bgm')
          return
        }
        let bytes
        try {
          bytes = fs.readFileSync(file)
        } catch (err) {
          res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
          res.end('dsh-550w-boot: bgm unreadable')
          return
        }
        const type = AUDIO_TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream'
        res.writeHead(200, {
          'Content-Type': type,
          'Cache-Control': 'no-store',
          'Content-Length': String(bytes.length),
        })
        res.end(bytes)
      },
    }))
  } else {
    try {
      ctx.logger?.warn?.(
        `[${NS}] 当前 profile 没有可用的 webServer（桌面端可能用 file:// + IPC 下发前端），` +
        '动画页与播放通道不可用。'
      )
    } catch (err) { /* 日志失败不影响加载 */ }
  }

  /* 首屏兜底黑幕：cover 直接作为 <body> 的第一个孩子写进 index.html，
     文档一解析就把窗口盖住，浏览器半侧开播时复用它当播放容器（body 级
     元素参与根层叠上下文，2147483000 稳压挂件类插件的 z-index:9999）。
     运行时配置 window.__DSH550W__（playMode / muted）在黑幕之前同步注入，
     浏览器半侧据此决定是否自播、是否默认静音，无需先发一次请求。
     只有「该播且没播过」才留下黑幕；8 秒 failsafe 在未播放时无条件放行。 */
  if (hasRoutes && typeof webServer.tapIndex === 'function') {
    const COVER_MARK = 'dsh550w-cover'
    const HEAD_INJECT =
      '<style id="dsh550w-style">html.dsh550w-lock,html.dsh550w-lock body{overflow:hidden!important}</style>'
    disposers.push(webServer.tapIndex((html) => {
      if (!html || html.includes(COVER_MARK)) return html
      const cfg = readConfig()
      const runtime = JSON.stringify({ playMode: cfg.playMode, muted: cfg.muted })
      const BODY_INJECT =
        '<script>window.__DSH550W__=' + runtime + ';</script>' +
        '<div id="dsh550w-cover" style="position:fixed;inset:0;z-index:2147483000;background:#08090a"></div>' +
        '<script>(function(){try{var cfg=window.__DSH550W__||{};var c=document.getElementById("dsh550w-cover");' +
        'if(cfg.playMode==="off"){if(c&&c.parentNode)c.parentNode.removeChild(c);return;}' +
        'window.__dsh550wCover=c;document.documentElement.classList.add("dsh550w-lock");' +
        'setTimeout(function(){try{if(window.__dsh550wPlaying)return;' +
        'if(c&&c.parentNode)c.parentNode.removeChild(c);' +
        'document.documentElement.classList.remove("dsh550w-lock");}catch(e){}},8000);' +
        '}catch(e){}})();</script>'
      let out = html
      if (out.includes('</head>')) out = out.replace('</head>', HEAD_INJECT + '</head>')
      else out = HEAD_INJECT + out
      if (/<body[^>]*>/i.test(out)) out = out.replace(/<body[^>]*>/i, (m) => m + BODY_INJECT)
      return out
    }))
  }

  /** 代理工具：触发一次窗口内播放。与侧栏按钮共用 broadcastPlay 入口。 */
  const tools = typeof ctx.get === 'function' ? ctx.get('tools') : undefined
  if (tools && typeof tools.register === 'function') {
    const disposeTool = tools.register({
      name: 'play_550w_boot',
      description:
        '在 DeepSeek Harness 窗口内全屏重播 15 秒 550W // MOSS 开机动画（含原声配乐；启动 DSH 时已自动播过一次）。' +
        '动画铺满当前窗口，Esc 跳过、R 重播、M 静音，播完自动收起；不会启动或切换任何其他程序。',
      parameters: { type: 'object', properties: {}, additionalProperties: false },
      output: {
        schema: {
          type: 'object',
          properties: {
            played: { type: 'boolean', description: '是否已向连接的界面推送播放信号' },
            clients: { type: 'integer', description: '收到信号的界面连接数' },
            reason: { type: 'string', description: '未播放时的原因' },
          },
          required: ['played'],
          additionalProperties: false,
        },
        render: (_args, value) => (value.played
          ? [{ type: 'text', text: `已触发 550W // MOSS 开机动画播放（${value.clients} 个界面已连接）。` }]
          : [{ type: 'text', text: `未能播放：${value.reason || '未知原因'}` }]),
      },
      async execute() {
        if (!hasRoutes) {
          return { played: false, reason: '当前环境没有可用的 HTTP 服务，无法播放动画。' }
        }
        const clients = broadcastPlay()
        if (clients === 0) {
          return { played: false, reason: '没有已连接的 DeepSeek Harness 界面（页面未打开）。' }
        }
        return { played: true, clients }
      },
    })
    if (typeof disposeTool === 'function') disposers.push(disposeTool)
  }
}
