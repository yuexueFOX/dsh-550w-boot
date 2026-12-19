/* ============================================================================
 * dsh-550w-boot — 浏览器半侧（开机动画）
 * ----------------------------------------------------------------------------
 *   1) 启动即播：apply 时读 Host 注入的开关（window.__DSH550W__.playMode），
 *      「开」就立刻铺满窗口播放 /dsh-550w/v2/boot，「关」摘掉黑幕不播。
 *   2) 设置页（settings.section「550W 开机动画」）：操作员名字、开机音乐
 *      （上传文件 / 恢复内置）、开机动画开关、播放倍数、默认静音、终幕标语、
 *      终幕行星发动机遥测卡参数、保存 / 预览播放 / 恢复默认，
 *      读写 /dsh-550w/v2/config 与 /config/upload。
 *   3) 连接 /dsh-550w/v2/events（SSE）：代理工具 play_550w_boot 可随时重播。
 *
 * 覆盖层为什么直接挂 body 而不用 shell.overlay 槽位：
 * 挂件类插件（如 dsh-whale-widget）把 position:fixed + z-index:9999 的根节点
 * 直接挂在 body 上，槽位渲染被困在应用 React 树的层叠上下文里，内部 z-index
 * 再高也压不过它 —— 实测动画会被小鲸鱼盖住。body 级元素参与根层叠上下文，
 * 2147483000 稳压 9999（dsh-startup-screen 同款做法）。
 *
 * 首屏黑幕（dsh550w-cover）由 Host 的 tapIndex 注入，本模块直接复用它当
 * 播放容器；8 秒 failsafe 见 Host 侧脚本（播放中 __dsh550wPlaying 为真会放行）。
 * 播放结束由动画页 postMessage({type:'dsh-550w-done'}) 通知，Esc 随时关闭。
 * ========================================================================== */

window.__ModuleLoader__.load({
  id: 'dsh-550w-boot',
  factory(require) {
    const React = require('react');
    const h = React.createElement;

    const BOOT_URL = '/dsh-550w/v2/boot';
    const EVENTS_URL = '/dsh-550w/v2/events';
    const CONFIG_URL = '/dsh-550w/v2/config';
    const UPLOAD_URL = '/dsh-550w/v2/config/upload';
    const OVERLAY_BG = '#08090a';
    const DEFAULT_TAGLINE = 'DeepSeek Harness 550W 核心已上线';

    /** 运行时配置：Host 在 index.html 里同步注入 window.__DSH550W__。 */
    function runtime() {
      return Object.assign({ playMode: 'on', muted: false }, window.__DSH550W__ || {});
    }

    /* --------------------------- 全屏播放 --------------------------- */

    /** 当前播放容器（复用 Host 注入的首屏黑幕，没有就自建一个 body 级元素）。 */
    let overlayEl = null;
    let closing = false;

    function isPlaying() {
      return !!overlayEl && !closing;
    }

    function ensureOverlay() {
      let el = document.getElementById('dsh550w-cover');
      if (!el) {
        el = document.createElement('div');
        el.id = 'dsh550w-cover';
        el.style.cssText =
          'position:fixed;inset:0;z-index:2147483000;background:' + OVERLAY_BG;
        (document.body || document.documentElement).appendChild(el);
      }
      return el;
    }

    function onMessage(event) {
      const data = event && event.data;
      if (data && data.type === 'dsh-550w-done') closeOverlay();
    }
    function onKey(event) {
      if (event.key === 'Escape') closeOverlay();
    }

    function openOverlay() {
      if (isPlaying()) return;
      if (closing) return; // 淡出中不叠播，下一次触发再来
      const el = ensureOverlay();
      overlayEl = el;
      window.__dsh550wPlaying = true;
      try { document.documentElement.classList.add('dsh550w-lock'); } catch (err) { /* noop */ }
      el.style.transition = 'none';
      el.style.opacity = '1';

      // 每次开播新建 iframe → 重新下发 /v2/boot，配置改动即刻生效
      const iframe = document.createElement('iframe');
      iframe.src = BOOT_URL + (runtime().muted ? '?muted=1' : '');
      iframe.title = '550W // MOSS 开机动画';
      iframe.setAttribute('allow', 'autoplay; fullscreen');
      iframe.style.cssText =
        'position:absolute;inset:0;width:100%;height:100%;border:0;background:' + OVERLAY_BG;
      el.appendChild(iframe);

      window.addEventListener('message', onMessage);
      window.addEventListener('keydown', onKey);
    }

    function closeOverlay() {
      if (!overlayEl || closing) return;
      closing = true;
      window.removeEventListener('message', onMessage);
      window.removeEventListener('keydown', onKey);
      const el = overlayEl;
      // 淡出收尾：让结尾幕布走完再摘
      el.style.transition = 'opacity 1.2s ease';
      el.style.opacity = '0';
      setTimeout(() => {
        try { if (el.parentNode) el.parentNode.removeChild(el); } catch (err) { /* noop */ }
        try { document.documentElement.classList.remove('dsh550w-lock'); } catch (err) { /* noop */ }
        overlayEl = null;
        closing = false;
        window.__dsh550wPlaying = false;
      }, 1300);
    }

    /** 设置页「预览播放」：先存后播；正在播就先收再开（用新配置重新下发）。 */
    function previewPlay() {
      if (isPlaying()) {
        closeOverlay();
        setTimeout(() => openOverlay(), 1450);
      } else {
        openOverlay();
      }
    }

    /** 插件卸载时的兜底清理。 */
    function teardown() {
      window.removeEventListener('message', onMessage);
      window.removeEventListener('keydown', onKey);
      if (overlayEl) {
        try { if (overlayEl.parentNode) overlayEl.parentNode.removeChild(overlayEl); } catch (err) { /* noop */ }
      }
      try { document.documentElement.classList.remove('dsh550w-lock'); } catch (err) { /* noop */ }
      overlayEl = null;
      closing = false;
      window.__dsh550wPlaying = false;
    }

    /** 摘掉首屏黑幕但不播（本窗口已播过的路径）。 */
    function dismissCover() {
      try {
        const cover = document.getElementById('dsh550w-cover') || window.__dsh550wCover;
        if (cover && cover.parentNode) cover.parentNode.removeChild(cover);
        document.documentElement.classList.remove('dsh550w-lock');
      } catch (err) { /* noop */ }
    }

    /** 是否自动播放（读 Host 注入的运行时配置；开关制：off 不播，其余都播）。 */
    function shouldAutoPlay() {
      if (runtime().playMode === 'off') {
        dismissCover();
        return false;
      }
      return true;
    }

    /* --------------------------- 设置页 --------------------------- */

    const ROW = { display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '14px', flexWrap: 'wrap' };
    const LABEL = { minWidth: '96px', fontSize: '13px', opacity: '0.85' };
    const INPUT = {
      flex: '1 1 220px', minWidth: '180px', padding: '6px 10px', borderRadius: '6px',
      border: '1px solid rgba(128,128,128,0.45)', background: 'transparent',
      color: 'inherit', fontSize: '13px', fontFamily: 'inherit',
    };
    const BTN = {
      padding: '6px 14px', borderRadius: '6px', border: '1px solid rgba(128,128,128,0.45)',
      background: 'transparent', color: 'inherit', fontSize: '13px', cursor: 'pointer',
    };
    const BTN_ACCENT = { ...BTN, borderColor: '#e2500f', color: '#e2500f' };
    const HINT = { fontSize: '12px', opacity: '0.6', marginTop: '-8px', marginBottom: '12px' };
    const AUDIO_RE = /\.(mp3|wav|ogg|oga|m4a|aac|flac|webm)$/i;
    const SPEED_OPTIONS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3];
    const baseName = (p) => (p ? String(p).split(/[\\/]/).pop() : '');

    /** 终幕行星发动机四张遥测卡（数值 + 单位），键与 Host 配置一致。 */
    const ENGINE_DEFAULTS = {
      engOutput: '88.4', engOutputUnit: '%',
      engActive: '1,044', engActiveUnit: '/ 1,200',
      engMaint: '156', engMaintUnit: '台',
      engFuel: '93.4', engFuelUnit: '%',
    };
    const ENGINE_ROWS = [
      ['engOutput', 'engOutputUnit', '发动机出力'],
      ['engActive', 'engActiveUnit', '运行发动机'],
      ['engMaint', 'engMaintUnit', '检修停机'],
      ['engFuel', 'engFuelUnit', '燃料储备'],
    ];

    function SettingsPage() {
      const [operator, setOperator] = React.useState('');
      const [bgmPath, setBgmPath] = React.useState('');
      const [bgmName, setBgmName] = React.useState('');
      const [playMode, setPlayMode] = React.useState('on');
      const [speed, setSpeed] = React.useState(1);
      const [muted, setMuted] = React.useState(false);
      const [tagline, setTagline] = React.useState('');
      const [engine, setEngine] = React.useState(ENGINE_DEFAULTS);
      const [loaded, setLoaded] = React.useState(false);
      const [msg, setMsg] = React.useState('');
      const [busy, setBusy] = React.useState(false);

      React.useEffect(() => {
        let alive = true;
        fetch(CONFIG_URL, { cache: 'no-store' })
          .then((r) => r.json())
          .then((d) => {
            if (!alive) return;
            const c = (d && d.config) || {};
            setOperator(c.operator || '');
            setBgmPath(c.bgmPath || '');
            setBgmName(baseName(c.bgmPath || ''));
            setPlayMode(c.playMode === 'off' ? 'off' : 'on');
            setSpeed(Number(c.speed) || 1);
            setMuted(!!c.muted);
            setTagline(c.tagline || '');
            const eng = { ...ENGINE_DEFAULTS };
            for (const k of Object.keys(ENGINE_DEFAULTS)) {
              if (typeof c[k] === 'string') eng[k] = c[k];
            }
            setEngine(eng);
            setLoaded(true);
          })
          .catch(() => {
            if (!alive) return;
            setMsg('读取配置失败');
            setLoaded(true);
          });
        return () => { alive = false; };
      }, []);

      /** 把刚保存的运行时字段同步进 Host 注入的 window.__DSH550W__，
          预览与后续自播立即按新值走（不用刷新页面）。 */
      function syncRuntime(next) {
        window.__DSH550W__ = Object.assign({}, window.__DSH550W__ || {}, {
          playMode: next.playMode,
          muted: next.muted,
        });
        if (next.playMode === 'off') dismissCover();
      }

      async function post(body) {
        const res = await fetch(CONFIG_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        });
        return res.json().catch(() => ({}));
      }

      function payload() {
        return {
          operator: (operator || '').trim(),
          bgmPath: (bgmPath || '').trim(),
          playMode,
          speed,
          muted,
          tagline: (tagline || '').trim(),
          ...engine,
        };
      }

      /** 选完文件立即上传并写进配置（文件类操作即时生效，文字项仍走保存按钮）。 */
      async function onPickFile(e) {
        const input = e.target;
        const file = input.files && input.files[0];
        input.value = '';
        if (!file) return;
        if (!AUDIO_RE.test(file.name)) {
          setMsg('只支持 mp3 / wav / ogg / m4a / aac / flac / webm 音频文件');
          return;
        }
        setBusy(true);
        setMsg('上传中…');
        try {
          const res = await fetch(UPLOAD_URL + '?name=' + encodeURIComponent(file.name), {
            method: 'POST',
            body: file,
          });
          const d = await res.json().catch(() => ({}));
          if (!d.ok) {
            setMsg(d.error || '上传失败');
            return;
          }
          const saved = await post({ bgmPath: d.path });
          if (!saved.ok) {
            setMsg(saved.error || '保存失败');
            return;
          }
          setBgmPath(d.path);
          setBgmName(d.name || file.name);
          setMsg('已上传并保存：' + (d.name || file.name));
        } catch (err) {
          setMsg('上传失败');
        } finally {
          setBusy(false);
        }
      }

      async function onRestoreBgm() {
        setBusy(true);
        setMsg('');
        try {
          const saved = await post({ bgmPath: '' });
          if (!saved.ok) {
            setMsg(saved.error || '保存失败');
            return;
          }
          setBgmPath('');
          setBgmName('');
          setMsg('已恢复内置配乐');
        } catch (err) {
          setMsg('保存失败');
        } finally {
          setBusy(false);
        }
      }

      async function save() {
        setBusy(true);
        setMsg('');
        try {
          const d = await post(payload());
          if (!d.ok) {
            setMsg(d.error || '保存失败');
            return false;
          }
          syncRuntime(d.config || payload());
          setMsg('已保存');
          return true;
        } catch (err) {
          setMsg('保存失败');
          return false;
        } finally {
          setBusy(false);
        }
      }

      async function onPreview() {
        if (await save()) previewPlay();
      }

      async function onReset() {
        setBusy(true);
        setMsg('');
        try {
          const d = await post({ action: 'reset' });
          if (d.ok) {
            setOperator('');
            setBgmPath('');
            setBgmName('');
            setPlayMode('on');
            setSpeed(1);
            setMuted(false);
            setTagline('');
            setEngine({ ...ENGINE_DEFAULTS });
            syncRuntime(d.config || { playMode: 'on', muted: false });
            setMsg('已恢复默认');
          } else {
            setMsg(d.error || '恢复失败');
          }
        } catch (err) {
          setMsg('恢复失败');
        } finally {
          setBusy(false);
        }
      }

      if (!loaded) {
        return h('div', { style: { fontSize: '13px', opacity: '0.7' } }, '读取配置中…');
      }

      return h('div', { style: { fontSize: '13px', maxWidth: '640px', padding: '4px 2px' } },
        h('div', { style: ROW },
          h('label', { style: LABEL, htmlFor: 'dsh550w-operator' }, '操作员名字'),
          h('input', {
            id: 'dsh550w-operator',
            type: 'text',
            style: INPUT,
            value: operator,
            placeholder: '操作员',
            maxLength: 24,
            onChange: (e) => setOperator(e.target.value),
          })
        ),
        h('div', { style: HINT }, '显示在开机动画的「XX，你好」问候语里；留空即恢复「操作员」。'),

        h('div', { style: ROW },
          h('span', { style: LABEL }, '开机音乐'),
          h('label', {
            style: { ...BTN, display: 'inline-flex', alignItems: 'center', gap: '6px', cursor: 'pointer' },
          },
            h('input', {
              type: 'file',
              accept: 'audio/*,.mp3,.wav,.ogg,.oga,.m4a,.aac,.flac,.webm',
              style: { display: 'none' },
              disabled: busy,
              onChange: onPickFile,
            }),
            '选择音频文件'
          ),
          h('span', { style: { fontSize: '12px', opacity: '0.75' } },
            bgmPath ? '当前：' + (bgmName || baseName(bgmPath)) : '使用内置配乐（原声）'),
          bgmPath && h('button', { type: 'button', style: BTN, disabled: busy, onClick: onRestoreBgm }, '恢复内置')
        ),
        h('div', { style: HINT },
          '请上传15秒的音频文件（mp3 / wav / ogg / m4a / aac / flac / webm）；超过 15 秒的部分会在结尾截断。'),

        h('div', { style: ROW },
          h('span', { style: LABEL }, '开机动画'),
          h('label', { style: { display: 'inline-flex', alignItems: 'center', gap: '8px', cursor: 'pointer' } },
            h('input', {
              type: 'checkbox',
              checked: playMode === 'on',
              onChange: (e) => setPlayMode(e.target.checked ? 'on' : 'off'),
            }),
            h('span', { style: { opacity: '0.85' } }, playMode === 'on' ? '开' : '关')
          )
        ),
        h('div', { style: HINT }, '开 = 每次打开 DSH 页面都播放；关 = 完全不播。'),

        h('div', { style: ROW },
          h('span', { style: LABEL }, '播放倍数'),
          h('select', {
            style: { ...INPUT, flex: '0 0 auto', minWidth: '150px' },
            value: String(speed),
            onChange: (e) => setSpeed(Number(e.target.value)),
          },
            SPEED_OPTIONS.map((v) => h('option', { key: String(v), value: String(v) },
              v === 1 ? '1×（原速）' : v + '×'))
          )
        ),
        h('div', { style: HINT }, '画面与配乐同步变速。'),

        h('div', { style: ROW },
          h('span', { style: LABEL }, '默认静音'),
          h('label', { style: { display: 'inline-flex', alignItems: 'center', gap: '8px', cursor: 'pointer' } },
            h('input', {
              type: 'checkbox',
              checked: muted,
              onChange: (e) => setMuted(e.target.checked),
            }),
            h('span', { style: { opacity: '0.85' } }, '开播即静音（播放中按 M 可恢复声音）')
          )
        ),

        h('div', { style: ROW },
          h('label', { style: LABEL, htmlFor: 'dsh550w-tagline' }, '终幕标语'),
          h('input', {
            id: 'dsh550w-tagline',
            type: 'text',
            style: INPUT,
            value: tagline,
            placeholder: DEFAULT_TAGLINE,
            maxLength: 48,
            onChange: (e) => setTagline(e.target.value),
          })
        ),
        h('div', { style: HINT }, '终幕「XX，你好 · 」后面那句；留空恢复默认。'),

        h('div', { style: { ...ROW, marginTop: '10px', marginBottom: '12px' } },
          h('span', { style: { fontSize: '13px', fontWeight: '600', opacity: '0.9' } }, '行星发动机参数（终幕遥测卡）')
        ),
        ...ENGINE_ROWS.map(([valueKey, unitKey, label]) =>
          h('div', { style: ROW, key: valueKey },
            h('span', { style: LABEL }, label),
            h('input', {
              type: 'text',
              style: { ...INPUT, flex: '0 0 120px' },
              value: engine[valueKey],
              maxLength: 16,
              onChange: (e) => setEngine((s) => ({ ...s, [valueKey]: e.target.value })),
            }),
            h('input', {
              type: 'text',
              style: { ...INPUT, flex: '0 0 120px' },
              value: engine[unitKey],
              maxLength: 10,
              placeholder: '单位',
              onChange: (e) => setEngine((s) => ({ ...s, [unitKey]: e.target.value })),
            })
          )
        ),
        h('div', { style: HINT }, '终幕四张遥测卡的数值与单位（左数值 / 右单位），保存或预览后生效。'),

        h('div', { style: { ...ROW, marginTop: '18px' } },
          h('button', { type: 'button', style: BTN, disabled: busy, onClick: save }, '保存设置'),
          h('button', { type: 'button', style: BTN_ACCENT, disabled: busy, onClick: onPreview }, '▶ 预览播放'),
          h('button', { type: 'button', style: BTN, disabled: busy, onClick: onReset }, '恢复默认')
        ),
        msg && h('div', { style: { fontSize: '12px', opacity: '0.75' } }, msg)
      );
    }

    /* --------------------------- 注册 --------------------------- */

    function apply(ctx) {
      // 设置页：通用设置里新增「550W 开机动画」一页
      ctx.slots.inject('settings.section', () => ctx.slots.register({
        name: 'settings.section',
        id: 'dsh-550w-boot',
        order: 90,
        label: () => '550W 开机动画',
      }, SettingsPage));

      // SSE：代理工具 play_550w_boot 触发重播；EventSource 自带断线重连。
      const connectEvents = () => {
        let source = null;
        try {
          source = new EventSource(EVENTS_URL);
          source.onmessage = (event) => {
            if (event.data === 'play') openOverlay();
          };
          source.onerror = () => { /* EventSource 自动重连 */ };
        } catch (err) { /* 没有 HTTP 载体时仅失去工具重播，启动自播仍可用 */ }
        return () => {
          if (source) {
            try { source.close(); } catch (err) { /* noop */ }
          }
        };
      };
      const cleanupSse = connectEvents();
      const cleanup = () => {
        cleanupSse();
        teardown();
      };
      // cordis 语义：effect 回调立即执行，返回的函数才是 disposer —— 必须包一层。
      if (ctx && typeof ctx.effect === 'function') ctx.effect(() => cleanup, 'dsh-550w-boot');
      else window.addEventListener('beforeunload', cleanup);

      // 启动自播：DSH 界面一起来就铺满播放。
      if (shouldAutoPlay()) openOverlay();
    }

    return { inject: ['slots'], apply };
  },
});
