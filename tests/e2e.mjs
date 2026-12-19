#!/usr/bin/env node
/* 人物星图真实浏览器 E2E：Node 静态服务 + Chrome CDP（无第三方依赖）。
   覆盖：加载、搜索、双模式、添加人物、实时字段校验、星座与关系 CRUD、关系强度与星座时间轴、
   单星座 SVG/PNG 导出、导出、粘贴/文件导入、JSON 合并、地图缩放拖拽、PDF、.env 数据文件、刷新持久化、file:// 打开、
   IndexedDB 自动备份/快照恢复、关系洞察与大数据量精简星图。 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(__dirname, 'out');
fs.mkdirSync(OUT, { recursive: true });

const CHROME_CANDIDATES = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
];
const CHROME = process.env.STAR_MAP_CHROME || CHROME_CANDIDATES.find((p) => fs.existsSync(p));
const STORAGE_KEY = 'character-star-map:v1';
const T = { personCode: 'T9001', personName: '测试成员E2E', renamed: '测试成员E2E改', constellation: '测试星座E2E', renamedConstellation: '测试星座E2E改', importGroup: '导入星座E2E' };
const results = { steps: [], artifacts: {}, errors: {} };
const stateDump = {};
let logStart = Date.now();
const log = (m) => console.log(`[${((Date.now() - logStart) / 1000).toFixed(1)}s] ${m}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

if (!CHROME) throw new Error('未找到 Chrome/Edge，可用 STAR_MAP_CHROME 指定浏览器路径。');

function assert(cond, message) {
  if (!cond) throw new Error(`ASSERT: ${message}`);
}
function httpGet(url) {
  return new Promise((resolve, reject) => {
    const req = http.get(url, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (d) => (body += d));
      res.on('end', () => resolve({ status: res.statusCode, body, headers: res.headers }));
    });
    req.on('error', reject);
    req.setTimeout(15000, () => req.destroy(new Error('http timeout')));
  });
}
async function waitFor(fn, label, timeout = 12000, interval = 100) {
  const start = Date.now();
  let lastErr;
  while (Date.now() - start < timeout) {
    try {
      const value = await fn();
      if (value) return value;
    } catch (err) {
      lastErr = err;
    }
    await sleep(interval);
  }
  throw new Error(`等待超时：${label}${lastErr ? `（最后错误：${lastErr.message}）` : ''}`);
}
async function getFreePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });
}

const PRELOAD = `
window.__pageErrors = [];
window.addEventListener('error', function (e) {
  window.__pageErrors.push('error: ' + (e.message || (e.error && e.error.stack) || e.error));
});
window.addEventListener('unhandledrejection', function (e) {
  window.__pageErrors.push('unhandledrejection: ' + ((e.reason && e.reason.stack) || e.reason));
});
window.__t = {
  q: function (sel, root) { return (root || document).querySelector(sel); },
  qa: function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); },
  click: function (sel, root) {
    var el = this.q(sel, root);
    if (!el) return false;
    el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
    return true;
  },
  act: function (action, root) { return this.click('[data-action="' + action + '"]', root); },
  set: function (sel, value) {
    var el = this.q(sel);
    if (!el) return false;
    el.focus();
    el.value = value;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  }
};
`;

const server = http.createServer((req, res) => {
  try {
    const u = new URL(req.url, 'http://127.0.0.1');
    if (u.pathname === '/favicon.ico') { res.writeHead(204); res.end(); return; }
    if (u.pathname === '/' || u.pathname === '/index.html') {
      const body = fs.readFileSync(path.join(ROOT, 'index.html'));
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(body);
      return;
    }
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('not found');
  } catch (err) {
    res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(String(err && err.stack || err));
  }
});

let chromeProc;
let profileDir;
let ws;
let baseUrl;
let debugPort;
let seq = 0;
const pending = new Map();
const consoleErrors = [];
const consoleWarnings = [];
const cdpExceptions = [];

function send(method, params = {}) {
  if (!ws || ws.readyState !== WebSocket.OPEN) return Promise.reject(new Error('CDP WebSocket 未连接'));
  const id = ++seq;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject, method });
    ws.send(JSON.stringify({ id, method, params }));
  });
}
async function evaluate(expression) {
  const res = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, userGesture: true });
  if (res.exceptionDetails) {
    const ex = res.exceptionDetails.exception;
    throw new Error(`页面表达式异常：${ex && (ex.description || ex.value) || res.exceptionDetails.text}`);
  }
  return res.result ? res.result.value : undefined;
}
async function screenshot(name) {
  const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  const file = path.join(OUT, name);
  fs.writeFileSync(file, Buffer.from(shot.data, 'base64'));
  results.artifacts[name] = file;
}
async function step(name, fn) {
  log(`开始：${name}`);
  await fn();
  results.steps.push(name);
  log(`通过：${name}`);
}

async function run() {
  if (!fs.existsSync(path.join(ROOT, 'index.html'))) throw new Error('缺少 index.html，请先运行 node build.mjs');
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}/index.html`;
  debugPort = await getFreePort();
  profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'star-map-e2e-'));
  log(`Chrome: ${CHROME}`);
  log(`页面: ${baseUrl}`);
  chromeProc = spawn(CHROME, [
    '--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars',
    '--window-size=1500,1000', '--force-device-scale-factor=1',
    `--remote-debugging-port=${debugPort}`, `--user-data-dir=${profileDir}`,
    '--no-first-run', '--no-default-browser-check', '--disable-background-networking',
    '--disable-component-update', '--disable-sync', '--metrics-recording-only',
    '--allow-file-access-from-files', '--disable-features=Translate,MediaRouter',
    'about:blank',
  ], { stdio: 'ignore', windowsHide: true });

  const target = await waitFor(async () => {
    const r = await httpGet(`http://127.0.0.1:${debugPort}/json/list`);
    if (r.status !== 200) return null;
    const list = JSON.parse(r.body);
    return list.find((t) => t.type === 'page');
  }, 'Chrome DevTools 端口');
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', () => reject(new Error('WebSocket 连接失败')), { once: true });
  });
  ws.addEventListener('message', (ev) => {
    let msg;
    try { msg = JSON.parse(ev.data); } catch { return; }
    if (msg.id) {
      const p = pending.get(msg.id);
      if (!p) return;
      pending.delete(msg.id);
      if (msg.error) p.reject(new Error(`CDP ${p.method}: ${msg.error.message || JSON.stringify(msg.error)}`));
      else p.resolve(msg.result);
      return;
    }
    if (msg.method === 'Runtime.exceptionThrown') {
      const d = msg.params.exceptionDetails;
      cdpExceptions.push(d.exception && (d.exception.description || d.exception.value) || d.text || 'unknown exception');
    } else if (msg.method === 'Runtime.consoleAPICalled') {
      const text = (msg.params.args || []).map((a) => a.value !== undefined ? String(a.value) : (a.description || '')).join(' ');
      if (msg.params.type === 'error') consoleErrors.push(text);
      else if (msg.params.type === 'warning') consoleWarnings.push(text);
    }
  });
  ws.addEventListener('close', () => {
    for (const p of pending.values()) p.reject(new Error('CDP 连接已关闭'));
    pending.clear();
  });
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setFocusEmulationEnabled', { enabled: true });
  await send('Page.bringToFront');
  await send('Page.addScriptToEvaluateOnNewDocument', { source: PRELOAD });

  const boot = async (url) => {
    await send('Page.navigate', { url });
    return waitFor(async () => {
      const ok = await evaluate(`!!(window.__starMap && window.__starMap.state && document.querySelectorAll('#mapSvg .star-node').length)`);
      return ok ? true : null;
    }, '应用启动');
  };

  await boot(baseUrl);

  /* ---------- 1. 初始加载 ---------- */
  await step('初始加载与示例数据', async () => {
    const b = await evaluate(`(() => {
      const s = window.__starMap.state;
      return {
        title: document.title, mode: s.mode, people: s.data.people.length,
        constellations: s.data.constellations.length, relations: s.data.relations.length,
        nav: document.querySelectorAll('#constellationNav [data-view-id]').length,
        stars: document.querySelectorAll('#mapSvg .star-node').length,
        bannerVisible: !document.querySelector('#demoBanner').hidden && getComputedStyle(document.querySelector('#demoBanner')).display !== 'none',
        peopleCodes: s.data.people.map(p => p.code),
        errors: window.__pageErrors.slice(),
      };
    })()`);
    stateDump.boot = b;
    assert(b.title.includes('人物星图'), '标题应包含“人物星图”');
    assert(b.mode === 'edit', '初始应为编辑模式');
    assert(b.people >= 10, '示例应至少有 10 人');
    assert(b.constellations >= 3, '示例应至少有 3 个星座');
    assert(b.nav >= 4, '侧栏应有“全部”与多个星座');
    assert(b.stars >= 10, '地图应渲染星星节点');
    assert(b.bannerVisible, '首次打开应显示示例提示条');
    assert(b.peopleCodes.includes('P001') && b.peopleCodes.includes('P010'), '示例数据编号应为 P001…P010');
    assert(b.errors.length === 0, `页面错误：${b.errors.join(' | ')}`);
    await sleep(800);
    await screenshot('01-boot.png');
    log(`初始：${b.people} 人，${b.constellations} 星座，${b.stars} 颗星`);
  });

  /* ---------- 2. 搜索 ---------- */
  await step('按姓名/编号搜索并定位', async () => {
    const s = await evaluate(`(() => {
      const s = window.__starMap.state;
      const p1 = s.data.people.find(p => p.code === 'P001');
      const p2 = s.data.people.find(p => p.code === 'P002');
      const inp = document.querySelector('#searchInput');
      inp.value = p1.name.slice(0, 1);
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      const panel = document.querySelector('#searchPanel');
      const byName = {
        visible: !panel.hidden, count: panel.querySelectorAll('[data-action="search-result"]').length,
        panelText: panel.innerText.slice(0, 160),
      };
      inp.value = p1.name;
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      const nameHit = { selected: s.selectedPersonId, expected: p1.id, searchValue: inp.value, panelHidden: panel.hidden };
      inp.value = p2.code;
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      const codeCount = panel.querySelectorAll('[data-action="search-result"]').length;
      inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      const codeHit = { selected: s.selectedPersonId, expected: p2.id, searchValue: inp.value, panelHidden: panel.hidden };
      return { p1: { id: p1.id, name: p1.name }, p2: { id: p2.id, name: p2.name }, byName, codeCount, nameHit, codeHit, inspector: document.querySelector('#inspector').innerText.includes(p2.name) };
    })()`);
    assert(s.byName.visible && s.byName.count >= 1, '按姓名输入应显示搜索结果');
    assert(s.codeCount >= 1, '按编号输入应显示搜索结果');
    assert(s.nameHit.selected === s.p1.id, '按姓名回车应选中 P001');
    assert(s.nameHit.searchValue === '' && s.nameHit.panelHidden, '定位后应清空搜索框并收起面板');
    assert(s.codeHit.selected === s.p2.id, '按编号回车应选中 P002');
    assert(s.codeHit.searchValue === '' && s.codeHit.panelHidden, '按编号定位后应清空搜索框');
    assert(s.inspector, '右侧应显示选中人物的资料');
    stateDump.search = { p1: s.p1, p2: s.p2 };
    await screenshot('02-search.png');
  });

  /* ---------- 3. 查看模式只读 ---------- */
  await step('查看模式只读', async () => {
    await evaluate(`__t.click('#modeView')`);
    const v = await evaluate(`(() => {
      const s = window.__starMap.state;
      const label = document.querySelector('#mapSvg .rel-label');
      const info = {
        mode: s.mode, bodyView: document.body.classList.contains('mode-view'),
        editableFields: document.querySelectorAll('#inspector [data-person-field]').length,
        addButton: !!document.querySelector('#stageHead [data-action="add-person"]'),
        newButton: !!document.querySelector('#stageHead [data-action="new-constellation"]'),
        startLink: !!document.querySelector('#inspector [data-action="start-link"]'),
        editPair: document.querySelectorAll('#inspector [data-action="edit-relation"]').length,
        readonlyText: document.querySelector('#inspector').innerText.includes('只读'),
        labelPointerEvents: label ? getComputedStyle(label).pointerEvents : 'no-label',
      };
      window.__starMap.openPersonModal();
      info.modalAfterGuard = !!document.querySelector('#modalRoot .modal');
      return info;
    })()`);
    stateDump.view = v;
    assert(v.mode === 'view' && v.bodyView, '应切换到查看模式');
    assert(v.editableFields === 0, '查看模式不应有可编辑字段');
    assert(!v.addButton && !v.newButton, '查看模式不应有新增入口');
    assert(!v.startLink && v.editPair === 0, '查看模式不应有关系编辑入口');
    assert(v.readonlyText, '查看模式应显示只读提示');
    assert(v.labelPointerEvents === 'none' || v.labelPointerEvents === 'no-label', '查看模式关系标签应禁用点击');
    assert(!v.modalAfterGuard, '查看模式调用编辑弹窗应被拦截');
    await screenshot('03-view-mode.png');
    await evaluate(`__t.click('#modeEdit')`);
    const back = await evaluate(`({ mode: window.__starMap.state.mode, add: !!document.querySelector('#stageHead [data-action="add-person"]') })`);
    assert(back.mode === 'edit' && back.add, '应切回编辑模式并恢复新增入口');
  });

  /* ---------- 4. 添加人物（含星座成员） ---------- */
  await step('添加人物并自动保存', async () => {
    const added = await evaluate(`(() => {
      const s = window.__starMap.state;
      __t.click('#stageHead [data-action="add-person"]');
      const form = document.querySelector('#personForm');
      if (!form) return { error: 'no person form' };
      const put = (name, value) => { const el = form.elements.namedItem(name); el.value = value; el.dispatchEvent(new Event('input', { bubbles: true })); };
      put('name', ${JSON.stringify(T.personName)});
      put('code', ${JSON.stringify(T.personCode)});
      put('birthDate', '2004-03-05');
      put('role', '生活委员');
      put('personality', '靠谱');
      put('notes', 'E2E 添加');
      const cb = form.querySelector('[data-new-member-check]');
      let cid = '';
      if (cb) {
        cid = cb.value;
        cb.checked = true;
        cb.dispatchEvent(new Event('change', { bubbles: true }));
        const role = form.querySelector('[data-new-member-role="' + cid + '"]');
        if (role) role.value = 'E2E成员';
      }
      form.requestSubmit();
      const p = s.data.people.find(x => x.code === ${JSON.stringify(T.personCode)});
      const c = cid ? s.data.constellations.find(x => x.id === cid) : null;
      return {
        cid, exists: !!p, id: p ? p.id : null,
        inGroup: c && p ? c.members.some(m => m.personId === p.id) : false,
        modalClosed: !document.querySelector('#modalRoot .modal'),
        selected: s.selectedPersonId, demo: s.data.meta.demo,
        bannerHidden: document.querySelector('#demoBanner').hidden,
        stored: (localStorage.getItem(${JSON.stringify(STORAGE_KEY)}) || '').includes(${JSON.stringify(T.personName)}),
        people: s.data.people.length,
      };
    })()`);
    stateDump.added = added;
    assert(!added.error, '添加人物弹窗应能打开');
    assert(added.exists && added.id, '新人物应保存');
    assert(added.inGroup, '新人物应加入所选星座');
    assert(added.modalClosed, '提交后弹窗应关闭');
    assert(added.selected === added.id, '添加后应自动选中新人物');
    assert(added.demo === false, '编辑后示例标记应清除');
    assert(added.bannerHidden, '开始编辑后提示条应隐藏');
    assert(added.stored, '新人物应写入 localStorage');
    await screenshot('04-person-added.png');
  });

  /* ---------- 5. 检查器实时字段与校验 ---------- */
  await step('检查器实时编辑与校验', async () => {
    const live = await evaluate(`(() => {
      const s = window.__starMap.state;
      const p = s.data.people.find(x => x.code === ${JSON.stringify(T.personCode)});
      const field = (name) => document.querySelector('#inspector [data-person-field="' + name + '"]');
      const personality = field('personality');
      personality.value = '细心靠谱';
      personality.dispatchEvent(new Event('input', { bubbles: true }));
      const afterPersonality = p.personality;
      const stored = (localStorage.getItem(${JSON.stringify(STORAGE_KEY)}) || '').includes('细心靠谱');
      const name = field('name');
      name.focus(); name.value = '';
      name.dispatchEvent(new Event('input', { bubbles: true }));
      const nameErr = document.querySelector('[data-error-for="name"]')?.textContent || '';
      const nameStateAfterBad = p.name;
      name.blur();
      const nameRestored = name.value;
      const other = s.data.people.find(x => x.id !== p.id);
      const code = field('code');
      code.focus(); code.value = other.code;
      code.dispatchEvent(new Event('input', { bubbles: true }));
      const codeErr = document.querySelector('[data-error-for="code"]')?.textContent || '';
      const codeStateAfterBad = p.code;
      code.blur();
      const codeRestored = code.value;
      name.focus(); name.value = ${JSON.stringify(T.renamed)};
      name.dispatchEvent(new Event('input', { bubbles: true }));
      name.blur();
      return {
        afterPersonality, stored, nameErr, nameStateAfterBad, nameRestored, codeErr, codeStateAfterBad, codeRestored,
        name: p.name, hero: document.querySelector('#inspector [data-ref="hero-name"]')?.textContent,
      };
    })()`);
    stateDump.live = live;
    assert(live.afterPersonality === '细心靠谱', '性格应实时写入');
    assert(live.stored, '实时字段应写入 localStorage');
    assert(live.nameErr.includes('姓名不能为空'), '空姓名应提示');
    assert(live.nameStateAfterBad === T.personName, '空姓名不应写入数据');
    assert(live.nameRestored === T.personName, '失焦后应恢复原姓名');
    assert(live.codeErr.includes('编号'), '重复编号应提示');
    assert(live.codeStateAfterBad === T.personCode, '重复编号不应写入数据');
    assert(live.codeRestored === T.personCode, '失焦后应恢复原编号');
    assert(live.name === T.renamed, '合法姓名应实时写入');
    assert(live.hero === T.renamed, '资料标题应实时更新');
  });

  /* ---------- 6. 新建星座 / 成员 / 关系 CRUD ---------- */
  await step('新建星座、自动情境关系与关系 CRUD', async () => {
    const nc = await evaluate(`(() => {
      const s = window.__starMap.state;
      const pNew = s.data.people.find(x => x.code === ${JSON.stringify(T.personCode)});
      const pRef = s.data.people.find(x => x.code === 'P001');
      __t.click('#stageHead [data-action="new-constellation"]');
      const form = document.querySelector('#constellationForm');
      if (!form) return { error: 'no constellation form' };
      form.elements.namedItem('name').value = ${JSON.stringify(T.constellation)};
      const type = form.querySelector('input[name="type"][value="class"]');
      if (type) type.checked = true;
      form.elements.namedItem('defaultRelation').value = '同班同学';
      form.elements.namedItem('description').value = 'E2E 测试星座';
      const check = (id) => {
        const cb = form.querySelector('[data-member-check][value="' + id + '"]');
        if (!cb) return false;
        cb.checked = true;
        cb.dispatchEvent(new Event('change', { bubbles: true }));
        const role = form.querySelector('[data-member-role="' + id + '"]');
        if (role) role.value = '成员';
        return true;
      };
      const ok1 = check(pNew.id), ok2 = check(pRef.id);
      form.requestSubmit();
      const c = s.data.constellations.find(x => x.name === ${JSON.stringify(T.constellation)});
      return {
        ok1, ok2, cid: c ? c.id : null, members: c ? c.members.length : 0,
        active: s.activeId, modalClosed: !document.querySelector('#modalRoot .modal'),
        defaultRelation: c ? c.defaultRelation : null,
      };
    })()`);
    stateDump.newConstellation = nc;
    assert(!nc.error, '新建星座弹窗应能打开');
    assert(nc.ok1 && nc.ok2, '应能勾选两位成员');
    assert(nc.cid && nc.members === 2, '新星座应保存两位成员');
    assert(nc.modalClosed && nc.active === nc.cid, '创建后应定位到新星座');
    assert(nc.defaultRelation === '同班同学', '默认关系应保存');
    const cid = nc.cid;

    const auto = await evaluate(`(() => {
      const s = window.__starMap.state;
      const pNew = s.data.people.find(x => x.code === ${JSON.stringify(T.personCode)});
      window.__starMap.selectPerson(pNew.id, ${JSON.stringify(cid)});
      return { inspector: document.querySelector('#inspector').innerText, hasBtn: !!document.querySelector('#inspector [data-action="start-link"]') };
    })()`);
    assert(auto.inspector.includes('同班同学'), '同一星座成员应自动显示默认情境关系');
    assert(auto.hasBtn, '检查器应有建立关系入口');

    const link = await evaluate(`(() => {
      const s = window.__starMap.state;
      const pNew = s.data.people.find(x => x.code === ${JSON.stringify(T.personCode)});
      const pRef = s.data.people.find(x => x.code === 'P001');
      __t.click('#inspector [data-action="start-link"]');
      const linking = !!s.linking;
      const zoomScale = s.zoom.scale;
      const star = document.querySelector('#mapSvg .star-node[data-cid="${cid}"][data-person-id="' + pRef.id + '"]');
      const found = !!star;
      if (star) star.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
      return {
        linking, found, zoomScale, modal: !!document.querySelector('#modalRoot .modal'),
        label: document.querySelector('#relation-label')?.value || '',
      };
    })()`);
    stateDump.link = link;
    assert(link.linking, '点击建立关系后应进入连线状态');
    assert(link.found, '新星座中应有目标星星');
    assert(link.zoomScale === 1, '连线模式应保持全图可见');
    assert(link.modal, '点击同星座另一颗星应弹出关系弹窗');
    assert(link.label === '同班同学', '关系弹窗应带默认关系作为建议标签');

    const rel = await evaluate(`(() => {
      const input = document.querySelector('#relation-label');
      input.value = '一起做项目';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      document.querySelector('#relationForm').requestSubmit();
      const s = window.__starMap.state;
      const pNew = s.data.people.find(x => x.code === ${JSON.stringify(T.personCode)});
      const pRef = s.data.people.find(x => x.code === 'P001');
      const r = s.data.relations.find(x => x.constellationId === ${JSON.stringify(cid)} && ((x.fromId === pNew.id && x.toId === pRef.id) || (x.fromId === pRef.id && x.toId === pNew.id)));
      return { exists: !!r, id: r?.id, label: r?.label, modalClosed: !document.querySelector('#modalRoot .modal') };
    })()`);
    stateDump.relation = rel;
    assert(rel.exists && rel.id, '显式关系应保存');
    assert(rel.label === '一起做项目', '显式关系标签应正确');
    assert(rel.modalClosed, '关系保存后弹窗应关闭');
    await screenshot('05-constellation.png');

    const edited = await evaluate(`(() => {
      const s = window.__starMap.state;
      const pNew = s.data.people.find(x => x.code === ${JSON.stringify(T.personCode)});
      window.__starMap.selectPerson(pNew.id, ${JSON.stringify(cid)});
      const btn = document.querySelector('#inspector [data-action="edit-relation"][data-relation-id="${rel.id}"]');
      if (!btn) return { error: 'no edit-relation button', inspector: document.querySelector('#inspector').innerText.slice(0, 300) };
      btn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
      const input = document.querySelector('#relation-label');
      input.value = '项目搭档';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      document.querySelector('#relationForm').requestSubmit();
      const r = s.data.relations.find(x => x.id === ${JSON.stringify(rel.id)});
      return { label: r?.label, modalClosed: !document.querySelector('#modalRoot .modal') };
    })()`);
    assert(!edited.error, `关系编辑入口应存在 ${edited.error || ''}`);
    assert(edited.label === '项目搭档', '关系标签应可编辑');
    assert(edited.modalClosed, '关系编辑后弹窗应关闭');

    const deleted = await evaluate(`(() => {
      const s = window.__starMap.state;
      const pNew = s.data.people.find(x => x.code === ${JSON.stringify(T.personCode)});
      window.__starMap.selectPerson(pNew.id, ${JSON.stringify(cid)});
      const btn = document.querySelector('#inspector [data-action="edit-relation"][data-relation-id="${rel.id}"]');
      if (!btn) return { error: 'no edit-relation button for delete' };
      btn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
      __t.click('#modalRoot [data-action="delete-relation"]');
      const confirmExists = !!document.querySelector('#modalRoot [data-action="confirm-ok"]');
      __t.click('#modalRoot [data-action="confirm-ok"]');
      return {
        confirmExists, removed: !s.data.relations.some(x => x.id === ${JSON.stringify(rel.id)}),
        modalClosed: !document.querySelector('#modalRoot .modal'),
      };
    })()`);
    assert(!deleted.error, `关系删除入口应存在 ${deleted.error || ''}`);
    assert(deleted.confirmExists, '删除关系应弹确认');
    assert(deleted.removed, '确认后关系应删除');
    assert(deleted.modalClosed, '删除确认后弹窗应关闭');

    const ren = await evaluate(`(() => {
      const s = window.__starMap.state;
      __t.click('#stageHead [data-action="edit-constellation"]');
      const form = document.querySelector('#constellationForm');
      if (!form) return { error: 'no edit constellation form' };
      form.elements.namedItem('name').value = ${JSON.stringify(T.renamedConstellation)};
      form.elements.namedItem('description').value = 'E2E 测试星座已改名';
      form.requestSubmit();
      const c = s.data.constellations.find(x => x.id === ${JSON.stringify(cid)});
      return { name: c?.name, modalClosed: !document.querySelector('#modalRoot .modal') };
    })()`);
    assert(!ren.error, '编辑星座弹窗应能打开');
    assert(ren.name === T.renamedConstellation, '星座名称应可编辑');
    assert(ren.modalClosed, '星座编辑后弹窗应关闭');
    await screenshot('06-constellation-renamed.png');
    stateDump.constellationId = cid;
  });

  /* ---------- 6.5. 关系强度与星座时间轴 ---------- */
  await step('关系强度与星座时间轴', async () => {
    const cid = stateDump.constellationId;
    const initialBar = await evaluate(`(() => {
      const bar = document.querySelector('#timelineBar');
      return { hidden: !bar || bar.hidden };
    })()`);
    assert(initialBar.hidden, '没有带日期的关系时时间轴应隐藏');

    const made = await evaluate(`(() => {
      const s = window.__starMap.state;
      const cid = ${JSON.stringify(cid)};
      const pNew = s.data.people.find(x => x.code === ${JSON.stringify(T.personCode)});
      const pRef = s.data.people.find(x => x.code === 'P001');
      window.__starMap.selectPerson(pNew.id, cid);
      const link = document.querySelector('#inspector [data-action="start-link"]');
      if (!link) return { error: 'no start-link button' };
      link.click();
      const star = document.querySelector('#mapSvg .star-node[data-cid="' + cid + '"][data-person-id="' + pRef.id + '"]');
      if (!star) return { error: 'target star missing' };
      star.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
      const form = document.querySelector('#relationForm');
      if (!form) return { error: 'relation modal missing' };
      document.querySelector('#relation-label').value = '项目搭档';
      const strength = document.querySelector('#relation-strength');
      strength.value = '1';
      strength.dispatchEvent(new Event('input', { bubbles: true }));
      const out = document.querySelector('#relation-strength-out')?.textContent || '';
      document.querySelector('#relation-start').value = '2024-01-01';
      document.querySelector('#relation-end').value = '2024-12-31';
      form.requestSubmit();
      const rel = s.data.relations.find(x => x.constellationId === cid && ((x.fromId === pNew.id && x.toId === pRef.id) || (x.fromId === pRef.id && x.toId === pNew.id)));
      const edge = document.querySelector('#mapSvg .rel-edge[data-strength="1"]');
      const bar = document.querySelector('#timelineBar');
      return {
        error: '', id: rel?.id, label: rel?.label, strength: rel?.strength,
        startDate: rel?.startDate, endDate: rel?.endDate, out,
        width: edge?.getAttribute('stroke-width'), opacity: edge?.getAttribute('stroke-opacity'),
        barHidden: !bar || bar.hidden, barText: bar?.innerText || '',
        modalClosed: !document.querySelector('#modalRoot .modal'),
      };
    })()`);
    assert(!made.error, `关系强度/日期的创建入口应可用 ${made.error || ''}`);
    assert(made.id && made.label === '项目搭档', '新关系应保存标签');
    assert(made.strength === 1, '关系应保存强度 1');
    assert(made.startDate === '2024-01-01' && made.endDate === '2024-12-31', '关系应保存生效/失效日期');
    assert(made.out === '1 / 5', '强度滑条应实时显示 1 / 5');
    assert(made.width === '0.95' && made.opacity === '0.42', '强度 1 的显式线应为最细最淡');
    assert(!made.barHidden, '存在带日期的关系后应出现时间轴');
    assert(made.modalClosed, '关系保存后弹窗应关闭');
    stateDump.strengthRelationId = made.id;

    const edited = await evaluate(`(() => {
      const s = window.__starMap.state;
      const pNew = s.data.people.find(x => x.code === ${JSON.stringify(T.personCode)});
      window.__starMap.selectPerson(pNew.id, ${JSON.stringify(cid)});
      const btn = document.querySelector('#inspector [data-action="edit-relation"][data-relation-id="${made.id}"]');
      if (!btn) return { error: 'no edit-relation button' };
      btn.click();
      const range = document.querySelector('#relation-strength');
      if (!range) return { error: 'no strength range' };
      range.value = '5';
      range.dispatchEvent(new Event('input', { bubbles: true }));
      const out = document.querySelector('#relation-strength-out')?.textContent || '';
      document.querySelector('#relationForm').requestSubmit();
      const rel = s.data.relations.find(x => x.id === ${JSON.stringify(made.id)});
      const edge = document.querySelector('#mapSvg .rel-edge[data-strength="5"]');
      return {
        error: '', strength: rel?.strength, startDate: rel?.startDate, endDate: rel?.endDate, out,
        width: edge?.getAttribute('stroke-width'), opacity: edge?.getAttribute('stroke-opacity'),
        inspector: document.querySelector('#inspector').innerText,
        modalClosed: !document.querySelector('#modalRoot .modal'),
      };
    })()`);
    assert(!edited.error, `关系强度应可编辑 ${edited.error || ''}`);
    assert(edited.strength === 5 && edited.out === '5 / 5', '关系强度应更新为 5');
    assert(edited.startDate === '2024-01-01' && edited.endDate === '2024-12-31', '编辑强度不应丢失日期');
    assert(edited.width === '2.75' && edited.opacity === '0.90', '强度 5 的显式线应为最粗最实');
    assert(edited.inspector.includes('强度 5') && edited.inspector.includes('2024-01-01') && edited.inspector.includes('2024-12-31'), '检查器应显示强度与生效/失效日期');
    assert(edited.modalClosed, '关系编辑后弹窗应关闭');

    const timeline = await evaluate(`(() => {
      const s = window.__starMap.state;
      const read = () => ({
        date: s.timelineDate,
        all: s.timelineAll,
        red: document.querySelectorAll('#mapSvg .rel-edge:not(.context-edge)').length,
        total: document.querySelectorAll('#mapSvg .rel-edge').length,
      });
      const set = (value) => {
        const input = document.querySelector('#timelineDate');
        if (!input) return { error: 'no timeline date input' };
        input.value = value;
        input.dispatchEvent(new Event('change', { bubbles: true }));
        return read();
      };
      return { before: set('2023-12-31'), atStart: set('2024-01-01'), during: set('2024-06-01'), atEnd: set('2024-12-31'), after: set('2025-01-01') };
    })()`);
    assert(!timeline.before.error, '时间轴日期输入应存在');
    assert(timeline.before.red === 0 && timeline.before.total === 1, '生效日期之前显式关系应被过滤，仍保留情境关系');
    assert(timeline.atStart.red === 1 && timeline.during.red === 1 && timeline.atEnd.red === 1, '生效/失效边界（含）之内显式关系应显示');
    assert(timeline.after.red === 0, '失效日期之后显式关系应被过滤');

    const stepped = await evaluate(`(() => {
      const s = window.__starMap.state;
      const input = document.querySelector('#timelineDate');
      input.value = '2023-12-31';
      input.dispatchEvent(new Event('change', { bubbles: true }));
      const btn = document.querySelector('#timelineBar [data-action="timeline-step"][data-dir="1"]');
      if (!btn) return { error: 'no timeline step button' };
      btn.click();
      return { date: s.timelineDate, red: document.querySelectorAll('#mapSvg .rel-edge[data-strength="5"]').length };
    })()`);
    assert(stepped.date === '2024-01-01' && stepped.red === 1, '时间轴前进按钮应跳到下一个时间点并恢复显示');

    const pdf = await evaluate(`(() => {
      const s = window.__starMap.state;
      const input = document.querySelector('#timelineDate');
      input.value = '2025-01-01';
      input.dispatchEvent(new Event('change', { bubbles: true }));
      const pNew = s.data.people.find(x => x.code === ${JSON.stringify(T.personCode)});
      const pRef = s.data.people.find(x => x.code === 'P001');
      const payload = window.__starMap.buildPdfHtml({ groups: [${JSON.stringify(cid)}], people: [pNew.id, pRef.id], graph: true });
      return { html: payload.html, pageCount: payload.pageCount };
    })()`);
    assert(pdf.html.includes('项目搭档') && pdf.html.includes('强度 5'), 'PDF 应忽略时间轴并包含被过滤的显式关系');
    assert(pdf.html.includes('data-strength="5"') && pdf.html.includes('stroke-width="2.75"'), 'PDF 星图应使用关系强度样式');

    await evaluate(`(() => {
      const input = document.querySelector('#timelineDate');
      if (input) {
        input.value = '2024-06-01';
        input.dispatchEvent(new Event('change', { bubbles: true }));
      }
      return true;
    })()`);
    await screenshot('13-timeline-strength.png');

    const reset = await evaluate(`(() => {
      const s = window.__starMap.state;
      const btn = document.querySelector('#timelineBar [data-action="timeline-all"]');
      if (!btn) return { error: 'no all-time button' };
      btn.click();
      return { all: s.timelineAll, date: s.timelineDate, red: document.querySelectorAll('#mapSvg .rel-edge[data-strength="5"]').length };
    })()`);
    assert(!reset.error && reset.all && reset.date === '' && reset.red === 1, '全部时间按钮应清除时间轴过滤');
  });

  /* ---------- 7. 导出 ---------- */
  await step('全部/单人/模板导出', async () => {
    await evaluate(`(() => {
      window.__origAnchorClick = HTMLAnchorElement.prototype.click;
      window.__downloads = [];
      HTMLAnchorElement.prototype.click = function () {
        if (this.download) { window.__downloads.push({ href: this.href, name: this.download }); return; }
        return window.__origAnchorClick.call(this);
      };
      return true;
    })()`);
    await evaluate(`__t.click('#btnData')`);
    await evaluate(`__t.act('export-all-json')`);
    const jsonDl = await evaluate(`(async () => {
      const d = window.__downloads[window.__downloads.length - 1];
      return { name: d.name, text: await (await fetch(d.href)).text() };
    })()`);
    const allJson = JSON.parse(jsonDl.text);
    assert(jsonDl.name.endsWith('.json'), '全部 JSON 文件名应以 .json 结尾');
    assert(allJson.format === 'character-star-map' && allJson.data && allJson.data.people.length >= 10, '全部 JSON 结构应正确');
    assert(allJson.data.people.some(p => p.code === T.personCode), '全部 JSON 应包含新增人物');
    const savedStrength = allJson.data.relations.find(r => r.id === stateDump.strengthRelationId);
    assert(savedStrength && savedStrength.strength === 5 && savedStrength.startDate === '2024-01-01' && savedStrength.endDate === '2024-12-31', '全部 JSON 应保留关系强度与生效/失效日期');
    results.artifacts.allJson = path.join(OUT, 'export-all.json');
    fs.writeFileSync(results.artifacts.allJson, jsonDl.text);

    await evaluate(`__t.act('export-all-csv')`);
    const csvDl = await evaluate(`(async () => {
      const d = window.__downloads[window.__downloads.length - 1];
      return { name: d.name, text: await (await fetch(d.href)).text() };
    })()`);
    assert(csvDl.name.endsWith('.csv'), '全部 CSV 文件名应以 .csv 结尾');
    assert(csvDl.text.replace(/^\uFEFF/, '').startsWith('编号,姓名,出生日期,职务,性格,备注,星座,关系'), 'CSV 表头应正确');
    assert(csvDl.text.includes(T.renamed), '全部 CSV 应包含新人物');
    assert(csvDl.text.includes('|强度=5|生效=2024-01-01|失效=2024-12-31'), '全部 CSV 应保留关系强度与生效/失效日期');
    results.artifacts.allCsv = path.join(OUT, 'export-all.csv');
    fs.writeFileSync(results.artifacts.allCsv, csvDl.text);

    await evaluate(`__t.act('download-template')`);
    const tplDl = await evaluate(`(async () => {
      const d = window.__downloads[window.__downloads.length - 1];
      return { name: d.name, text: await (await fetch(d.href)).text() };
    })()`);
    assert(tplDl.name.includes('CSV导入模板'), '应下载 CSV 导入模板');
    assert(tplDl.text.includes('P101') && tplDl.text.includes('星座'), '模板应包含示例行与说明列');

    await evaluate(`__t.act('close-modal')`);
    const personDl = await evaluate(`(async () => {
      const s = window.__starMap.state;
      const p = s.data.people.find(x => x.code === ${JSON.stringify(T.personCode)});
      window.__starMap.selectPerson(p.id, ${JSON.stringify(stateDump.constellationId)});
      __t.click('#inspector [data-action="export-person"]');
      const d = window.__downloads[window.__downloads.length - 1];
      return { name: d.name, text: await (await fetch(d.href)).text() };
    })()`);
    const personJson = JSON.parse(personDl.text);
    assert(personDl.name.endsWith('.json'), '单人 JSON 文件名应以 .json 结尾');
    assert(personJson.format === 'star-map-person' && personJson.person?.code === T.personCode, '单人 JSON 应包含人物');
    assert(Array.isArray(personJson.constellations), '单人 JSON 应包含星座归属');
    const personStrength = personJson.relations.find(r => r.label === '项目搭档' && r.withCode === 'P001');
    assert(personStrength && personStrength.strength === 5 && personStrength.startDate === '2024-01-01' && personStrength.endDate === '2024-12-31', '单人 JSON 应保留关系强度与日期');
    results.artifacts.personJson = path.join(OUT, 'export-person.json');
    fs.writeFileSync(results.artifacts.personJson, personDl.text);

    const svgDl = await evaluate(`(async () => {
      const before = JSON.stringify(window.__starMap.state.data);
      const storage = localStorage.getItem('character-star-map:v1');
      const btn = document.querySelector('#stageHead [data-action="export-svg"]');
      if (!btn) return { error: 'no svg export button' };
      btn.click();
      await new Promise(r => setTimeout(r, 50));
      const d = window.__downloads.find(x => x.name.endsWith('.svg'));
      if (!d) return { error: 'no svg download', names: window.__downloads.map(x => x.name) };
      return {
        error: '', name: d.name, text: await (await fetch(d.href)).text(),
        dataSame: before === JSON.stringify(window.__starMap.state.data),
        storageSame: storage === localStorage.getItem('character-star-map:v1'),
      };
    })()`);
    assert(!svgDl.error, `应能导出单星座 SVG ${svgDl.error || ''}`);
    assert(svgDl.name.endsWith('.svg') && svgDl.text.startsWith('<svg'), '应下载独立 SVG 文件');
    assert(svgDl.text.includes('项目搭档') && svgDl.text.includes('data-strength="5"') && svgDl.text.includes('stroke-width="2.75"'), 'SVG 应保留关系强度样式与标签');
    assert(svgDl.text.includes('.orbit-ring') && !svgDl.text.includes('</script>'), 'SVG 应内联独立样式且无脚本');
    assert(svgDl.dataSame && svgDl.storageSame, '导出 SVG 不应修改用户数据');
    fs.writeFileSync(path.join(OUT, 'constellation.svg'), svgDl.text);
    results.artifacts.svg = path.join(OUT, 'constellation.svg');

    const pngDl = await evaluate(`(async () => {
      const before = JSON.stringify(window.__starMap.state.data);
      const storage = localStorage.getItem('character-star-map:v1');
      const btn = document.querySelector('#stageHead [data-action="export-png"]');
      if (!btn) return { error: 'no png export button' };
      btn.click();
      const deadline = Date.now() + 20000;
      let d = null;
      while (Date.now() < deadline) {
        d = window.__downloads.find(x => x.name.endsWith('.png'));
        if (d) break;
        await new Promise(r => setTimeout(r, 100));
      }
      if (!d) return { error: 'no png download', names: window.__downloads.map(x => x.name) };
      const bytes = new Uint8Array(await (await fetch(d.href)).arrayBuffer());
      let binary = '';
      for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      return {
        error: '', name: d.name, size: bytes.length, base64: btoa(binary),
        png: bytes[0] === 137 && bytes[1] === 80 && bytes[2] === 78 && bytes[3] === 71,
        dataSame: before === JSON.stringify(window.__starMap.state.data),
        storageSame: storage === localStorage.getItem('character-star-map:v1'),
      };
    })()`);
    assert(!pngDl.error, `应能导出单星座 PNG ${pngDl.error || ''}`);
    assert(pngDl.name.endsWith('.png') && pngDl.size > 5000 && pngDl.png, 'PNG 应有效且非空');
    assert(pngDl.dataSame && pngDl.storageSame, '导出 PNG 不应修改用户数据');
    fs.writeFileSync(path.join(OUT, 'constellation.png'), Buffer.from(pngDl.base64, 'base64'));
    results.artifacts.png = path.join(OUT, 'constellation.png');
    results.artifacts.exports = { json: jsonDl.name, csv: csvDl.name, template: tplDl.name, person: personDl.name, svg: svgDl.name, png: pngDl.name };
    await evaluate(`window.__exportedAllJson = ${JSON.stringify(jsonDl.text)}`);
  });

  /* ---------- 8. 粘贴导入、文件导入、JSON 合并 ---------- */
  await step('批量粘贴导入与文件导入', async () => {
    const csv = [
      '编号,姓名,出生日期,职务,性格,备注,星座,关系',
      'P777,导入甲,2002-02-02,组员,开朗,导入测试,301 宿舍:宿舍:成员|导入星座E2E:社团:成员,301 宿舍:P001:老乡|强度=4|生效=2023-09-01|失效=2026-07-01',
      'P778,导入乙,2001-01-01,组长,沉稳,,导入星座E2E:社团:组长,',
    ].join('\n');
    const before = await evaluate(`({ people: window.__starMap.state.data.people.length, constellations: window.__starMap.state.data.constellations.length, relations: window.__starMap.state.data.relations.length })`);
    await evaluate(`__t.click('#btnData')`);
    const pasted = await evaluate(`(() => {
      const ta = document.querySelector('#dataPaste');
      ta.value = ${JSON.stringify(csv)};
      ta.dispatchEvent(new Event('input', { bubbles: true }));
      __t.act('parse-paste');
      return { stage: window.__starMap.state.modal?.stage, modal: !!document.querySelector('#modalRoot .modal'), text: document.querySelector('#modalRoot').innerText.slice(0, 200) };
    })()`);
    assert(pasted.modal && pasted.stage === 'preview', '粘贴后应进入导入预览');
    await evaluate(`__t.act('confirm-import')`);
    const afterPaste = await evaluate(`(() => {
      const s = window.__starMap.state;
      return {
        people: s.data.people.length, constellations: s.data.constellations.length, relations: s.data.relations.length,
        p777: !!s.data.people.find(x => x.code === 'P777'), p778: !!s.data.people.find(x => x.code === 'P778'),
        group: !!s.data.constellations.find(x => x.name === ${JSON.stringify(T.importGroup)}),
        rel: !!s.data.relations.find(x => x.label === '老乡'),
        relMeta: (() => { const r = s.data.relations.find(x => x.label === '老乡'); return r ? { strength: r.strength, startDate: r.startDate, endDate: r.endDate } : null; })(),
        p777In301: s.data.constellations.find(x => x.name === '301 宿舍')?.members.some(m => m.personId === s.data.people.find(p => p.code === 'P777')?.id),
        modalClosed: !document.querySelector('#modalRoot .modal'),
      };
    })()`);
    assert(afterPaste.p777 && afterPaste.p778, '粘贴导入应创建两位人物');
    assert(afterPaste.group, '粘贴导入应创建新星座');
    assert(afterPaste.rel, '粘贴导入应创建显式关系');
    assert(afterPaste.relMeta && afterPaste.relMeta.strength === 4 && afterPaste.relMeta.startDate === '2023-09-01' && afterPaste.relMeta.endDate === '2026-07-01', 'CSV 导入应保留关系强度与生效/失效日期');
    assert(afterPaste.p777In301, '粘贴导入应保留多星座成员');
    assert(afterPaste.modalClosed, '导入确认后弹窗应关闭');
    assert(afterPaste.constellations === before.constellations + 1, '应只新增一个星座');
    results.artifacts.importPaste = { before, after: afterPaste };

    const fileCsv = ['编号,姓名,出生日期,职务,性格,备注,星座,关系', 'P779,文件导入,,,开朗,,,'].join('\n');
    await evaluate(`__t.click('#btnData')`);
    await evaluate(`(() => {
      const input = document.querySelector('#dataFileInput');
      const file = new File([${JSON.stringify(fileCsv)}], 'e2e-import.csv', { type: 'text/csv' });
      const dt = new DataTransfer();
      dt.items.add(file);
      input.files = dt.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    })()`);
    await waitFor(() => evaluate(`window.__starMap.state.modal && window.__starMap.state.modal.stage === 'preview'`), '文件解析导入预览');
    await evaluate(`__t.act('confirm-import')`);
    const afterFile = await evaluate(`({ p779: !!window.__starMap.state.data.people.find(x => x.code === 'P779'), modalClosed: !document.querySelector('#modalRoot .modal') })`);
    assert(afterFile.p779, '文件导入应创建 P779');
    assert(afterFile.modalClosed, '文件导入确认后弹窗应关闭');
    results.artifacts.importFile = afterFile;

    const beforeJsonMerge = await evaluate(`({ people: window.__starMap.state.data.people.length, constellations: window.__starMap.state.data.constellations.length, relations: window.__starMap.state.data.relations.length })`);
    await evaluate(`__t.click('#btnData')`);
    await evaluate(`(() => {
      const ta = document.querySelector('#dataPaste');
      ta.value = window.__exportedAllJson;
      ta.dispatchEvent(new Event('input', { bubbles: true }));
      __t.act('parse-paste');
      return true;
    })()`);
    assert(await evaluate(`window.__starMap.state.modal?.stage === 'preview'`), 'JSON 粘贴应进入预览');
    await evaluate(`__t.act('confirm-import')`);
    const afterJsonMerge = await evaluate(`({ people: window.__starMap.state.data.people.length, constellations: window.__starMap.state.data.constellations.length, relations: window.__starMap.state.data.relations.length, modalClosed: !document.querySelector('#modalRoot .modal') })`);
    assert(afterJsonMerge.people === beforeJsonMerge.people, 'JSON 合并同一批编号不应重复添加人物');
    assert(afterJsonMerge.constellations === beforeJsonMerge.constellations, 'JSON 合并不应重复创建星座');
    assert(afterJsonMerge.relations === beforeJsonMerge.relations, 'JSON 合并不应重复添加关系');
    assert(afterJsonMerge.modalClosed, 'JSON 合并后弹窗应关闭');
    results.artifacts.importJsonMerge = { before: beforeJsonMerge, after: afterJsonMerge };
  });

  /* ---------- 9. 地图缩放与拖拽 ---------- */
  await step('地图滚轮缩放、重置与拖拽', async () => {
    await evaluate(`window.__starMap.goToView('all')`);
    const before = await evaluate(`({ zoom: { ...window.__starMap.state.zoom }, stars: document.querySelectorAll('#mapSvg .star-node').length })`);
    assert(before.stars >= 10, '全部视图应显示全部星星');
    const center = await evaluate(`(() => { const r = document.querySelector('#mapSvg').getBoundingClientRect(); return { x: r.left + r.width * 0.5, y: r.top + r.height * 0.5 }; })()`);
    await send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: center.x, y: center.y, deltaX: 0, deltaY: -240 });
    await sleep(120);
    const afterWheel = await evaluate(`({ zoom: { ...window.__starMap.state.zoom }, transform: document.querySelector('#mapSvg .scene')?.getAttribute('transform') || '' })`);
    assert(afterWheel.zoom.scale > before.zoom.scale * 1.05, '滚轮应放大星图');
    await screenshot('07-map-zoomed.png');
    await evaluate(`__t.click('#zoomReset')`);
    const reset = await evaluate(`({ zoom: { ...window.__starMap.state.zoom } })`);
    assert(Math.abs(reset.zoom.scale - 1) < 0.001 && Math.abs(reset.zoom.tx) < 0.001 && Math.abs(reset.zoom.ty) < 0.001, '重置应恢复 1x 居中');

    const blank = await evaluate(`(() => {
      const svg = document.querySelector('#mapSvg'); const r = svg.getBoundingClientRect();
      const pts = [[0.08, 0.25], [0.08, 0.5], [0.08, 0.75], [0.92, 0.25], [0.92, 0.5], [0.92, 0.75], [0.5, 0.1], [0.5, 0.9]];
      for (const p of pts) {
        const x = r.left + r.width * p[0], y = r.top + r.height * p[1];
        const el = document.elementFromPoint(x, y);
        if (el && el.closest('#mapSvg') && !el.closest('.star-node') && !el.closest('.rel-label') && !el.closest('.map-hint') && !el.closest('.map-controls')) return { x, y, hit: el.tagName + '.' + (el.getAttribute('class') || '') };
      }
      return { x: r.left + r.width * 0.08, y: r.top + r.height * 0.5, fallback: true };
    })()`);
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: blank.x, y: blank.y });
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: blank.x, y: blank.y, button: 'left', buttons: 1, clickCount: 1 });
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: blank.x + 90, y: blank.y + 45, button: 'left', buttons: 1 });
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: blank.x + 90, y: blank.y + 45, button: 'left', buttons: 0, clickCount: 1 });
    await sleep(150);
    const afterDrag = await evaluate(`({ zoom: { ...window.__starMap.state.zoom }, blank: ${JSON.stringify(blank)} })`);
    assert(Math.abs(afterDrag.zoom.tx - before.zoom.tx) > 1 || Math.abs(afterDrag.zoom.ty - before.zoom.ty) > 1, `拖拽应平移星图（before=${before.zoom.tx},${before.zoom.ty} after=${afterDrag.zoom.tx},${afterDrag.zoom.ty}）`);
    await evaluate(`__t.click('#zoomReset')`);
    results.artifacts.map = { before, afterWheel, afterDrag };
  });

  /* ---------- 10. 删除人物与确认弹窗 ---------- */
  await step('删除人物并从星座/关系中清理', async () => {
    const deleted = await evaluate(`(() => {
      const s = window.__starMap.state;
      const p = s.data.people.find(x => x.code === 'P778');
      if (!p) return { error: 'P778 missing' };
      window.__starMap.locatePerson(p.id);
      const btn = document.querySelector('#inspector [data-action="delete-person"]');
      if (!btn) return { error: 'no delete-person button' };
      btn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
      const confirm = !!document.querySelector('#modalRoot [data-action="confirm-ok"]');
      __t.click('#modalRoot [data-action="confirm-ok"]');
      return {
        confirm, gone: !s.data.people.some(x => x.id === p.id),
        memberLeft: s.data.constellations.every(c => c.members.every(m => m.personId !== p.id)),
        relLeft: s.data.relations.every(r => r.fromId !== p.id && r.toId !== p.id),
        selectedGone: s.selectedPersonId !== p.id,
        modalClosed: !document.querySelector('#modalRoot .modal'),
      };
    })()`);
    assert(!deleted.error, `应能定位并删除 P778（${deleted.error || ''}）`);
    assert(deleted.confirm, '删除人物应弹确认');
    assert(deleted.gone, '确认后人物应删除');
    assert(deleted.memberLeft, '删除人物应清理所有星座成员关系');
    assert(deleted.relLeft, '删除人物应清理关系引用');
    assert(deleted.selectedGone, '删除后不应继续选中该人物');
    assert(deleted.modalClosed, '删除确认后弹窗应关闭');
    stateDump.delete = deleted;
  });

  /* ---------- 11. PDF ---------- */
  await step('生成打印 DOM 与 PDF', async () => {
    await evaluate(`window.__starMap.goToView('all')`);
    const info = await evaluate(`(() => {
      window.print = () => {};
      const payload = window.__starMap.printPdf();
      const root = document.querySelector('#printRoot');
      return {
        pageCount: payload && payload.pageCount, title: payload && payload.title,
        pages: root.querySelectorAll('.pdf-page').length,
        maps: root.querySelectorAll('.pdf-map-svg').length,
        cover: root.querySelectorAll('.pdf-cover').length,
        tables: root.querySelectorAll('.pdf-table').length,
        htmlLength: root.innerHTML.length,
      };
    })()`);
    stateDump.pdf = info;
    assert(info.pageCount >= 5, 'PDF 应包含封面、星图和人物页（至少 5 页）');
    assert(info.pages === info.pageCount, '打印 DOM 的逻辑页数应与页脚总页数一致');
    assert(info.cover === 1, '应生成封面');
    assert(info.maps >= 1, '应生成星图 SVG');
    assert(info.tables >= 1, '应生成人物/关系表格');
    const pdf = await send('Page.printToPDF', { printBackground: true, preferCSSPageSize: true });
    const pdfFile = path.join(OUT, 'star-map.pdf');
    fs.writeFileSync(pdfFile, Buffer.from(pdf.data, 'base64'));
    results.artifacts.pdf = pdfFile;
    const size = fs.statSync(pdfFile).size;
    assert(size > 20000, `PDF 文件应非空（${size} bytes）`);
    log(`PDF：${info.pageCount} 个逻辑页面，${size} bytes`);
    await sleep(500);
  });

  /* ---------- 12. PDF 选项与直接下载 ---------- */
  await step('PDF 选项、全选与直接下载', async () => {
    await evaluate(`window.__starMap.goToView('all')`);
    const before = await evaluate(`(() => {
      const s = window.__starMap.state;
      window.__pdfPrintCalls = 0;
      window.print = () => { window.__pdfPrintCalls += 1; };
      window.__pdfDlBefore = window.__downloads.length;
      return {
        data: JSON.stringify(s.data),
        stored: localStorage.getItem(${JSON.stringify(STORAGE_KEY)}),
        people: s.data.people.length,
        groups: s.data.constellations.length,
      };
    })()`);
    const modal = await evaluate(`(() => {
      __t.click('#btnPdf');
      const form = document.querySelector('#pdfForm');
      if (!form) return { error: 'PDF 选项弹窗未打开' };
      const allGroups = __t.qa('input[name="pdfGroups"]', form);
      const allPeople = __t.qa('input[name="pdfPeople"]', form);
      const inputs = __t.qa('input[name="pdfGroups"], input[name="pdfPeople"]', form);
      const allChecked = inputs.every(i => i.checked);
      const hasDownload = !!document.querySelector('#modalRoot button[type="submit"][form="pdfForm"]');
      const hasPrint = !!document.querySelector('#modalRoot [data-action="pdf-print"]');
      __t.act('pdf-clear-all');
      const afterClear = inputs.every(i => !i.checked);
      const labelEmpty = document.querySelector('#modalRoot [data-pdf-summary]').classList.contains('is-empty');
      __t.act('pdf-select-all');
      const afterSelectAll = inputs.every(i => i.checked);
      __t.act('pdf-clear-all');
      const group = allGroups.find(i => i.closest('label').textContent.includes('301 宿舍'));
      const person = allPeople.find(i => i.closest('label').textContent.includes('林知夏'));
      if (!group || !person) return { error: 'PDF 选项缺少目标星座或人物' };
      group.click();
      person.click();
      const graph = form.querySelector('input[name="pdfGraph"]');
      if (graph.checked) graph.click();
      const summary = document.querySelector('#modalRoot [data-pdf-summary]').textContent;
      window.__pdfGraph = graph.checked;
      return {
        countGroups: allGroups.length,
        countPeople: allPeople.length,
        allChecked,
        afterClear,
        afterSelectAll,
        labelEmpty,
        hasDownload,
        hasPrint,
        summary,
      };
    })()`);
    assert(!modal.error, modal.error || '');
    assert(modal.countGroups >= 5 && modal.countPeople >= 13, 'PDF 选项应列出全部星座和人物');
    assert(modal.allChecked, 'PDF 选项默认应全选');
    assert(modal.hasDownload && modal.hasPrint, 'PDF 弹窗应提供直接下载与系统打印');
    assert(modal.afterClear && modal.labelEmpty, '清空后选项应全部取消并显示空摘要');
    assert(modal.afterSelectAll, '一键全选应重新勾选所有星座和人物');
    assert(modal.summary.includes('1 个星座') && modal.summary.includes('1 位人物') && modal.summary.includes('已关闭'), '摘要应反映当前选择');
    const pdfModalMetrics = await evaluate(`(() => {
      const m = document.querySelector('#modalRoot .modal');
      const b = m.querySelector('.modal-body');
      const f = m.querySelector('.modal-foot');
      const rect = (el) => el ? { top: Math.round(el.getBoundingClientRect().top), bottom: Math.round(el.getBoundingClientRect().bottom), height: Math.round(el.getBoundingClientRect().height), scrollHeight: el.scrollHeight } : null;
      return { innerHeight, className: m.className, modal: rect(m), body: rect(b), foot: rect(f), maxHeight: getComputedStyle(m).maxHeight, bodyOverflow: getComputedStyle(b).overflowY };
    })()`);
    assert(pdfModalMetrics.className.includes('pdf-modal') && pdfModalMetrics.modal.bottom <= pdfModalMetrics.innerHeight, 'PDF 选项弹窗应完整位于视口内');
    await sleep(100);
    await evaluate(`document.querySelectorAll('#toastRoot .toast').forEach((el) => el.remove())`);
    await screenshot('12-pdf-options.png');
    const submitted = await evaluate(`(() => {
      const form = document.querySelector('#pdfForm');
      form.requestSubmit();
      return { modalClosed: !document.querySelector('#modalRoot .modal') };
    })()`);
    assert(submitted.modalClosed, '提交后 PDF 选项弹窗应关闭');

    const download = await waitFor(async () => evaluate(`(() => {
      const d = window.__downloads.slice(window.__pdfDlBefore).reverse().find(x => /\\.pdf$/i.test(x.name));
      return d ? { name: d.name } : null;
    })()`), '直接下载 PDF', 90000);
    const pdfInfo = await evaluate(`(async () => {
      const d = window.__downloads.slice(window.__pdfDlBefore).reverse().find(x => /\\.pdf$/i.test(x.name));
      const buf = new Uint8Array(await (await fetch(d.href)).arrayBuffer());
      let binary = '';
      for (let i = 0; i < buf.length; i += 1) binary += String.fromCharCode(buf[i]);
      const latin = new TextDecoder('latin1').decode(buf);
      return {
        name: d.name,
        size: buf.length,
        head: new TextDecoder().decode(buf.slice(0, 8)),
        images: (latin.match(/\\/Subtype \\/Image/g) || []).length,
        pages: (latin.match(/\\/Type \\/Page\\b/g) || []).length,
        bytesBase64: btoa(binary),
      };
    })()`);
    assert(download.name.includes('301 宿舍'), '直接下载文件名应包含所选星座名');
    assert(pdfInfo.head === '%PDF-1.4', '直接下载应以 PDF-1.4 文件头开始');
    assert(pdfInfo.size > 10000, '直接下载的 PDF 应非空');
    assert(pdfInfo.images >= 2 && pdfInfo.pages === pdfInfo.images, '直接下载的 PDF 页数应与图像页一致');
    const directPdf = path.join(OUT, 'star-map-direct.pdf');
    fs.writeFileSync(directPdf, Buffer.from(pdfInfo.bytesBase64, 'base64'));
    results.artifacts.directPdf = directPdf;

    const after = await evaluate(`(() => {
      const s = window.__starMap.state;
      return {
        data: JSON.stringify(s.data),
        stored: localStorage.getItem(${JSON.stringify(STORAGE_KEY)}),
        printCalls: window.__pdfPrintCalls,
        progressGone: !document.querySelector('#pdfProgress'),
        graph: window.__pdfGraph,
      };
    })()`);
    assert(after.data === before.data, 'PDF 导出不应修改人物、星座或关系数据');
    assert(after.stored === before.stored, 'PDF 导出不应改写 localStorage');
    assert(after.printCalls === 0, '直接下载不应打开系统打印窗口');
    assert(after.progressGone && after.graph === false, '直接下载结束后应清理进度遮罩并保留关系图关闭选项');
    stateDump.pdfOptions = {
      ...modal,
      download: { name: pdfInfo.name, size: pdfInfo.size, images: pdfInfo.images },
      dataUnchanged: true,
    };
    log(`PDF 选项：已选 1 星座 + 1 人物、关系图关闭；直接下载 ${pdfInfo.images} 页，${pdfInfo.size} bytes；数据未变`);
  });

  /* ---------- 13. .env 数据文件 ---------- */
  await step('.env 数据文件导出、导入与自动同步', async () => {
    await evaluate(`window.__starMap.goToView('all')`);
    await evaluate(`__t.click('#btnData')`);
    const envDl = await evaluate(`(async () => {
      const before = window.__downloads.length;
      __t.act('download-env');
      await new Promise((resolve) => setTimeout(resolve, 30));
      const d = window.__downloads.slice(before).reverse().find((x) => /\\.env$/i.test(x.name));
      if (!d) return { error: '没有生成 .env 下载' };
      const text = await (await fetch(d.href)).text();
      let parsed;
      try { parsed = window.__starMap.parseEnvFile(text); } catch (err) { return { error: err.message }; }
      const s = window.__starMap.state;
      return {
        name: d.name,
        text,
        hasFormat: text.includes('STAR_MAP_FORMAT=character-star-map.env'),
        hasVersion: text.includes('STAR_MAP_VERSION=1'),
        hasData: text.includes('STAR_MAP_DATA='),
        people: parsed.people.length,
        constellations: parsed.constellations.length,
        relations: parsed.relations.length,
        dataPeople: s.data.people.length,
        dataConstellations: s.data.constellations.length,
        dataRelations: s.data.relations.length,
      };
    })()`);
    assert(!envDl.error, envDl.error || '');
    assert(envDl.name === 'star-map.env', '.env 数据文件应命名为 star-map.env');
    assert(envDl.hasFormat && envDl.hasVersion && envDl.hasData, '.env 文件应包含格式标识与数据行');
    assert(envDl.people === envDl.dataPeople && envDl.constellations === envDl.dataConstellations && envDl.relations === envDl.dataRelations, '.env 应包含完整数据');
    results.artifacts.envFile = path.join(OUT, 'export-data.env');
    fs.writeFileSync(results.artifacts.envFile, envDl.text);

    await evaluate(`__t.act('close-modal')`);
    await evaluate(`__t.click('#btnData')`);
    await evaluate(`(() => {
      const input = document.querySelector('#dataFileInput');
      const file = new File([${JSON.stringify(envDl.text)}], 'star-map.env', { type: 'text/plain' });
      const dt = new DataTransfer();
      dt.items.add(file);
      input.files = dt.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    })()`);
    await waitFor(() => evaluate(`window.__starMap.state.modal && window.__starMap.state.modal.stage === 'preview'`), '.env 文件导入预览');
    const envPreview = await evaluate(`(() => {
      const s = window.__starMap.state;
      return { stage: s.modal.stage, source: s.modal.sourceName, error: s.modal.error || '' };
    })()`);
    assert(envPreview.stage === 'preview' && envPreview.source === 'star-map.env', '.env 文件应进入导入预览');
    await evaluate(`__t.act('confirm-import')`);
    const envImported = await evaluate(`(() => {
      const s = window.__starMap.state;
      return {
        people: s.data.people.length,
        constellations: s.data.constellations.length,
        relations: s.data.relations.length,
        modalClosed: !document.querySelector('#modalRoot .modal'),
      };
    })()`);
    assert(envImported.people === envDl.dataPeople && envImported.constellations === envDl.dataConstellations && envImported.relations === envDl.dataRelations, '.env 合并导入应以相同数据结束');
    assert(envImported.modalClosed, '.env 导入后弹窗应关闭');

    await evaluate(`(() => {
      window.__origShowSaveFilePicker = window.showSaveFilePicker;
      window.__envWrites = [];
      window.__envContent = '';
      const fakeHandle = {
        name: 'star-map.env',
        async queryPermission() { return 'granted'; },
        async requestPermission() { return 'granted'; },
        async getFile() { return new File([window.__envContent], 'star-map.env', { type: 'text/plain' }); },
        async createWritable() {
          let chunk = '';
          return {
            async write(data) { chunk += String(data); },
            async close() { window.__envContent = chunk; window.__envWrites.push(chunk); },
          };
        },
      };
      Object.defineProperty(window, 'showSaveFilePicker', { configurable: true, writable: true, value: async () => fakeHandle });
      window.__starMap.state.dataFile.supported = true;
      return true;
    })()`);
    await evaluate(`__t.click('#btnData')`);
    const envUi = await evaluate(`({
      hasBind: !!document.querySelector('#modalRoot [data-action="bind-data-file"]'),
      hasDownload: !!document.querySelector('#modalRoot [data-action="download-env"]'),
      hasStatus: !!document.querySelector('#modalRoot .data-file-status'),
    })`);
    assert(envUi.hasBind && envUi.hasDownload && envUi.hasStatus, '数据面板应显示 .env 下载、绑定按钮与状态');
    await evaluate(`__t.act('bind-data-file')`);
    await waitFor(async () => evaluate(`window.__envWrites.length >= 1 && window.__starMap.state.dataFile.status === 'ready'`), '.env 自动同步初始化', 8000);

    await evaluate(`(() => {
      const s = window.__starMap.state;
      const p = s.data.people.find((x) => x.code === 'P001');
      p.notes = 'ENV_SYNC_' + Date.now();
      window.__envNote = p.notes;
      window.__starMap.persistData();
      return true;
    })()`);
    await waitFor(async () => evaluate(`window.__envWrites.length >= 2`), '.env 修改后自动同步', 8000);
    const envSynced = await evaluate(`(() => {
      const last = window.__envWrites[window.__envWrites.length - 1];
      const parsed = window.__starMap.parseEnvFile(last);
      return {
        writes: window.__envWrites.length,
        hasNote: last.includes(window.__envNote),
        note: parsed.people.find((p) => p.code === 'P001')?.notes,
        people: window.__starMap.state.data.people.length,
        status: window.__starMap.state.dataFile.status,
      };
    })()`);
    assert(envSynced.hasNote && envSynced.note === await evaluate(`window.__envNote`), '修改后应自动写入 .env 文件');
    assert(envSynced.people === envDl.dataPeople, '.env 同步不应删除人物数据');

    await evaluate(`__t.act('unbind-data-file')`);
    await waitFor(async () => evaluate(`!window.__starMap.state.dataFile.handle && window.__starMap.state.dataFile.status === 'none'`), '.env 断开绑定');
    await evaluate(`__t.act('close-modal')`);
    await evaluate(`(() => {
      if (window.__origShowSaveFilePicker) {
        Object.defineProperty(window, 'showSaveFilePicker', { configurable: true, writable: true, value: window.__origShowSaveFilePicker });
      }
      return true;
    })()`);
    results.artifacts.env = { file: envDl.name, people: envDl.dataPeople, writes: envSynced.writes, note: envSynced.note };
    log(`.env：导出 ${envDl.dataPeople} 人、${envDl.dataConstellations} 星座；导入往返一致；自动同步写入 ${envSynced.writes} 次`);
  });

  /* ---------- 14. 刷新持久化 ---------- */
  await step('刷新后 localStorage 持久化', async () => {
    const before = await evaluate(`(() => { const s = window.__starMap.state; return { people: s.data.people.length, constellations: s.data.constellations.length, relations: s.data.relations.length, p779: !!s.data.people.find(x => x.code === 'P779'), p778: !!s.data.people.find(x => x.code === 'P778'), banner: document.querySelector('#demoBanner').hidden, metaDemo: s.data.meta.demo }; })()`);
    await send('Page.reload', { ignoreCache: true });
    await waitFor(async () => evaluate(`!!(window.__starMap && window.__starMap.state && document.querySelectorAll('#mapSvg .star-node').length)`), '刷新后启动');
    const after = await evaluate(`(() => { const s = window.__starMap.state; return { people: s.data.people.length, constellations: s.data.constellations.length, relations: s.data.relations.length, p779: !!s.data.people.find(x => x.code === 'P779'), p778: !!s.data.people.find(x => x.code === 'P778'), bannerHidden: document.querySelector('#demoBanner').hidden, bannerDisplay: getComputedStyle(document.querySelector('#demoBanner')).display, metaDemo: s.data.meta.demo, mode: s.mode, title: document.title }; })()`);
    stateDump.reload = { before, after };
    assert(after.people === before.people, '刷新后人物数量应保持');
    assert(after.constellations === before.constellations, '刷新后星座数量应保持');
    assert(after.relations === before.relations, '刷新后关系数量应保持');
    assert(after.p779 === true && after.p778 === false, '刷新后应保留 P779、不复活已删除的 P778');
    assert(after.bannerHidden || after.bannerDisplay === 'none', '刷新后示例提示条应保持关闭');
    assert(after.mode === 'edit', '刷新后应回到编辑模式');
    assert(after.title.includes('人物星图'), '刷新后标题应恢复');
    await sleep(800);
    await screenshot('08-reloaded.png');
  });

  /* ---------- 15. file:// 直接打开 ---------- */
  await step('file:// 离线打开', async () => {
    const fileUrl = pathToFileURL(path.join(ROOT, 'index.html')).href;
    await send('Page.navigate', { url: fileUrl });
    await waitFor(async () => evaluate(`!!(window.__starMap && window.__starMap.state && document.querySelectorAll('#mapSvg .star-node').length)`), 'file:// 页面启动');
    const off = await evaluate(`({ title: document.title, people: window.__starMap.state.data.people.length, stars: document.querySelectorAll('#mapSvg .star-node').length, banner: !document.querySelector('#demoBanner').hidden, errors: window.__pageErrors.slice() })`);
    stateDump.file = off;
    assert(off.title.includes('人物星图'), '离线打开应有标题');
    assert(off.people >= 10 && off.stars >= 10, '离线打开示例应可渲染');
    assert(off.errors.length === 0, `离线打开无页面错误：${off.errors.join(' | ')}`);
    await sleep(800);
    await screenshot('09-file-open.png');
  });

  /* ---------- 16. 数据可靠性、备份、洞察与规模模式 ---------- */
  await step('本机自动备份、快照恢复与关系洞察', async () => {
    await boot(baseUrl);
    await sleep(500);
    const overview = await evaluate(`(() => ({
      notice: !!document.querySelector('#inspector .backup-notice'),
      insights: !!document.querySelector('#inspector .insight-section'),
      insightText: document.querySelector('#inspector .insight-section') ? document.querySelector('#inspector .insight-section').innerText : '',
      snapshots: window.__starMap.state.backup.snapshots.length,
    }))()`);
    assert(overview.notice, '概览应显示备份提示入口');
    assert(overview.insights, '概览应显示关系洞察');
    assert(overview.insightText.includes('跨星座桥接'), '洞察应包含跨星座桥接信息');
    await screenshot('10-backup-insights.png');

    await waitFor(async () => evaluate(`!window.__starMap.state.backup.busy`), '自动快照空闲', 8000);
    const snap = await evaluate(`(async () => {
      const s = window.__starMap.state;
      await window.__starMap.saveSnapshotNow();
      const snapshot = s.backup.snapshots.find((x) => x.reason === 'manual');
      const p = s.data.people.find((x) => x.code === 'P001');
      if (!snapshot || !p) return { error: 'no snapshot or person' };
      window.__snapId = snapshot.id;
      window.__snapNote = p.notes;
      window.__snapCounts = { people: s.data.people.length, constellations: s.data.constellations.length, relations: s.data.relations.length };
      window.__starMap.selectPerson(p.id);
      const inp = document.querySelector('#inspector [data-person-field="notes"]');
      if (!inp) return { error: 'no notes input' };
      inp.value = 'SNAPSHOT_CHANGED';
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      return { snap: snapshot.id, changed: p.notes === 'SNAPSHOT_CHANGED' };
    })()`);
    assert(!snap.error && snap.changed, `应能保存手动快照并修改备注 ${snap.error || ''}`);

    await evaluate(`__t.click('#btnData')`);
    await sleep(250);
    await evaluate(`(() => {
      const body = document.querySelector('#modalRoot .modal-body');
      const overlay = document.querySelector('#modalRoot .modal-overlay');
      if (body) body.scrollTop = 0;
      if (overlay) overlay.scrollTop = 0;
      return true;
    })()`);
    await screenshot('11-data-backup.png');
    const confirmOpen = await evaluate(`(() => {
      const btn = document.querySelector('#modalRoot [data-action="restore-snapshot"][data-snapshot-id="' + window.__snapId + '"]');
      if (!btn) return false;
      btn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
      return !!document.querySelector('#modalRoot [data-action="confirm-ok"]');
    })()`);
    assert(confirmOpen, '数据面板应能打开快照恢复确认');
    await evaluate(`__t.click('#modalRoot [data-action="confirm-ok"]')`);
    await waitFor(async () => evaluate(`(() => {
      const s = window.__starMap.state;
      const p = s.data.people.find((x) => x.code === 'P001');
      return !s.backup.busy && p && p.notes === window.__snapNote;
    })()`), '快照恢复完成', 10000);
    const restored = await evaluate(`(() => {
      const s = window.__starMap.state;
      const p = s.data.people.find((x) => x.code === 'P001');
      return {
        note: p.notes, modalOpen: !!document.querySelector('#modalRoot .modal'),
        counts: { people: s.data.people.length, constellations: s.data.constellations.length, relations: s.data.relations.length },
        snapshots: s.backup.snapshots.length,
      };
    })()`);
    assert(restored.note === await evaluate(`window.__snapNote`), '恢复快照后资料应回到保存时');
    assert(!restored.modalOpen, '快照恢复确认后弹窗应关闭');
    assert(JSON.stringify(restored.counts) === await evaluate(`JSON.stringify(window.__snapCounts)`), '恢复快照不应丢失人物/星座/关系');

    await waitFor(async () => evaluate(`(async () => {
      const s = window.__starMap.state;
      const mirror = await window.__starMap.dataMirrorRead();
      return !!mirror && mirror.people.length === s.data.people.length && mirror.meta.updatedAt === s.data.meta.updatedAt;
    })()`), 'IndexedDB 镜像同步', 8000);
    const before = await evaluate(`(() => {
      const s = window.__starMap.state;
      const p = s.data.people.find((x) => x.code === 'P001');
      return { people: s.data.people.length, constellations: s.data.constellations.length, relations: s.data.relations.length, note: p.notes };
    })()`);
    await evaluate(`localStorage.removeItem(${JSON.stringify(STORAGE_KEY)})`);
    await send('Page.reload', { ignoreCache: true });
    await waitFor(async () => evaluate(`!!(window.__starMap && window.__starMap.state && document.querySelectorAll('#mapSvg .star-node').length)`), '清空 localStorage 后从 IndexedDB 恢复');
    const recovered = await evaluate(`(() => {
      const s = window.__starMap.state;
      const p = s.data.people.find((x) => x.code === 'P001');
      return {
        people: s.data.people.length, constellations: s.data.constellations.length, relations: s.data.relations.length,
        note: p ? p.notes : '', stored: !!localStorage.getItem(${JSON.stringify(STORAGE_KEY)}),
        mirror: !!window.__starMap.dataMirrorRead,
      };
    })()`);
    assert(recovered.people === before.people && recovered.constellations === before.constellations && recovered.relations === before.relations, 'localStorage 被清空后应从 IndexedDB 镜像恢复数据');
    assert(recovered.note === before.note, '恢复后的资料内容应与镜像一致');
    assert(recovered.stored, '恢复后应重新写回 localStorage');
    results.artifacts.backup = { snapshotRestored: restored.snapshots, localStorageRecovered: true, people: recovered.people };
    log(`自动备份：快照恢复通过；清空 localStorage 后从 IndexedDB 恢复 ${recovered.people} 人`);

    await waitFor(async () => evaluate(`!window.__starMap.state.backup.busy`), '快照空闲（密集模式测试前）', 8000);
    const dense = await evaluate(`(() => {
      const s = window.__starMap.state;
      window.__savedE2EData = s.data;
      const ppl = [];
      for (let i = 1; i <= 125; i += 1) {
        ppl.push({ id: 'dense_' + i, name: '密集成员' + i, code: 'D' + String(i).padStart(3, '0'), birthDate: '', personality: '', role: '成员', notes: '' });
      }
      const members = ppl.map((p, i) => ({ personId: p.id, role: i === 0 ? '核心' : '成员' }));
      s.data = {
        people: ppl,
        constellations: [{ id: 'dense_constellation', name: '密集星座E2E', type: 'class', color: '#7fe3dc', defaultRelation: '同学', description: 'dense', members }],
        relations: [],
        meta: Object.assign({}, s.data.meta, { demo: false }),
      };
      s.activeId = 'all'; s.selectedPersonId = null; s.selectedContextId = null; s.linking = null; s.zoom = { scale: 1, tx: 0, ty: 0 };
      window.__starMap.renderAll({ animate: false });
      const out = {
        dense: document.querySelector('#mapSvg').classList.contains('is-dense'),
        nodes: document.querySelectorAll('#mapSvg .star-node').length,
        codeDisplay: getComputedStyle(document.querySelector('#mapSvg .star-code')).display,
        hint: document.querySelector('#mapHint') ? document.querySelector('#mapHint').innerText : '',
      };
      s.data = window.__savedE2EData;
      window.__savedE2EData = null;
      window.__starMap.renderAll({ animate: false });
      out.restoredPeople = s.data.people.length;
      return out;
    })()`);
    assert(dense.dense, '125 人数据应自动切换精简星图模式');
    assert(dense.nodes === 125, '精简星图仍应渲染全部人物');
    assert(dense.codeDisplay === 'none', '精简星图应隐藏编号小字减少拥挤');
    assert(dense.hint.includes('精简'), '精简星图应显示提示');
    assert(dense.restoredPeople === recovered.people, '精简模式测试后应恢复原数据');
    results.artifacts.dense = dense;
    log(`规模模式：125 人精简星图通过（编号隐藏，节点 ${dense.nodes}）`);
  });

  const finalErrors = await evaluate(`window.__pageErrors.slice()`);
  assert(cdpExceptions.length === 0, `CDP 未捕获异常：${cdpExceptions.join(' | ')}`);
  assert(finalErrors.length === 0, `最终页面错误：${finalErrors.join(' | ')}`);
  assert(consoleErrors.length === 0, `控制台错误：${consoleErrors.join(' | ')}`);
  results.errors = { consoleErrors, consoleWarnings, cdpExceptions, pageErrors: finalErrors };
}

const cleanup = async () => {
  try { if (ws && ws.readyState === WebSocket.OPEN) ws.close(); } catch {}
  try { if (chromeProc && !chromeProc.killed) chromeProc.kill(); } catch {}
  try { server.close(); } catch {}
  if (profileDir) {
    for (let i = 0; i < 6; i++) {
      try { fs.rmSync(profileDir, { recursive: true, force: true }); break; } catch { await sleep(250); }
    }
  }
};

try {
  logStart = Date.now();
  await run();
  results.ok = true;
  results.state = stateDump;
  log(`全部通过：${results.steps.length} 个场景。`);
} catch (err) {
  results.ok = false;
  results.failure = { message: err && err.message, stack: err && err.stack };
  console.error('E2E 失败：', err && (err.stack || err.message || err));
  try {
    if (ws && ws.readyState === WebSocket.OPEN) {
      const shot = await send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(OUT, 'failure.png'), Buffer.from(shot.data, 'base64'));
      try {
        const html = await evaluate(`document.documentElement.outerHTML`);
        fs.writeFileSync(path.join(OUT, 'failure.html'), html || '');
      } catch {}
    }
  } catch {}
} finally {
  results.console = { consoleErrors, consoleWarnings, cdpExceptions };
  fs.writeFileSync(path.join(OUT, 'e2e-result.json'), JSON.stringify(results, null, 2));
  await cleanup();
  process.exit(results.ok ? 0 : 1);
}
