(() => {
  'use strict';

  /* =========================================================
     基础常量与工具
     ========================================================= */
  const STORAGE_KEY = 'character-star-map:v1';
  const ONBOARD_KEY = 'character-star-map:onboarded';
  const DATA_FILE_NAME = 'star-map.env';
  const DATA_FILE_DB = 'character-star-map-files';
  const DATA_FILE_STORE = 'handles';
  const DATA_FILE_KEY = 'main-data';
  const DATA_MIRROR_DB = 'character-star-map-data';
  const DATA_MIRROR_STORE = 'state';
  const DATA_MIRROR_KEY = 'current';
  const SNAPSHOT_STORE = 'snapshots';
  const SNAPSHOT_LIMIT = 8;
  const BACKUP_REMIND_MS = 7 * 24 * 60 * 60 * 1000;
  const LAST_BACKUP_KEY = 'character-star-map:last-backup';
  const UNGROUPED_ID = '__ungrouped__';
  const MAP_W = 1400;
  const MAP_H = 900;
  const MIN_ZOOM = 0.65;
  const MAX_ZOOM = 4;
  const DEMO_BANNER_KEY = 'character-star-map:demo-banner';

  const TYPE_DEFS = {
    dorm: { name: '宿舍', glyph: 'i-users', defaultRelation: '室友' },
    class: { name: '班级', glyph: 'i-sparkle', defaultRelation: '同学' },
    club: { name: '社团', glyph: 'i-link', defaultRelation: '伙伴' },
    custom: { name: '自定义', glyph: 'i-sliders', defaultRelation: '成员' },
  };
  const TYPE_ORDER = ['dorm', 'class', 'club', 'custom'];
  const COLORS = ['#f4d58d', '#7fe3dc', '#b7a6ff', '#ff9ebe', '#9ed38c', '#ffab7a', '#89b8ff'];
  const QUICK_LABELS = ['好友', '搭档', '老乡', '邻居', '项目伙伴', '对手'];
  const STAR_PATH = 'M0 -24C2.4 -8.6 8.6 -2.4 24 0C8.6 2.4 2.4 8.6 0 24C-2.4 8.6 -8.6 2.4 -24 0C-8.6 -2.4 -2.4 -8.6 0 -24Z';

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  function esc(value) {
    return String(value ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  }
  function icon(name, className = '') {
    return `<svg class="icon ${className}" aria-hidden="true"><use href="#${name}"></use></svg>`;
  }
  function starGlyphSvg() {
    return `<svg viewBox="0 0 48 48" aria-hidden="true"><path d="${STAR_PATH}" fill="currentColor" transform="translate(24 24)"/><circle cx="24" cy="24" r="2.3" fill="#fff" opacity=".85"/></svg>`;
  }
  function starArtSvg() {
    return `<g class="star-rays" stroke="currentColor" stroke-width="1.15" stroke-linecap="round" fill="none" opacity=".62">` +
      `<path d="M0 -19V-27"/><path d="M0 19V27"/><path d="M-19 0H-27"/><path d="M19 0H27"/>` +
      `<path d="M-11 -11L-15 -15" opacity=".55"/><path d="M11 -11L15 -15" opacity=".55"/><path d="M-11 11L-15 15" opacity=".55"/><path d="M11 11L15 15" opacity=".55"/>` +
      `</g><path d="${STAR_PATH}" fill="currentColor"/><circle cx="0" cy="0" r="4.6" fill="#fff" opacity=".92"/>`;
  }
  function uid(prefix = 'id') {
    let rand;
    try {
      rand = (typeof crypto !== 'undefined' && crypto.randomUUID) ? crypto.randomUUID().slice(0, 8) : Math.random().toString(36).slice(2, 10);
    } catch (err) {
      rand = Math.random().toString(36).slice(2, 10);
    }
    return `${prefix}_${Date.now().toString(36)}_${rand}`;
  }
  function clamp(value, min, max) { return Math.min(max, Math.max(min, value)); }
  function hashStr(str) {
    let h = 2166136261;
    const s = String(str ?? '');
    for (let i = 0; i < s.length; i += 1) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }
  function pad2(n) { return String(n).padStart(2, '0'); }
  function pad3(n) { return String(n).padStart(3, '0'); }
  function typeInfo(type) { return TYPE_DEFS[type] || TYPE_DEFS.custom; }
  function safeColor(color, fallback = COLORS[0]) {
    return (typeof color === 'string' && /^#[0-9a-fA-F]{6}$/.test(color.trim())) ? color.trim() : fallback;
  }
  function safeType(type) { return Object.prototype.hasOwnProperty.call(TYPE_DEFS, type) ? type : 'custom'; }
  function truncate(text, maxLength) {
    const s = String(text ?? '');
    const chars = Array.from(s);
    return chars.length > maxLength ? `${chars.slice(0, Math.max(1, maxLength - 1)).join('')}…` : s;
  }
  function approxTextWidth(text, fontSize) {
    let width = 0;
    for (const ch of String(text ?? '')) width += /[\u2e80-\u9fff\uf900-\ufaff]/.test(ch) ? fontSize : (/[A-Z]/.test(ch) ? fontSize * 0.68 : fontSize * 0.56);
    return width;
  }
  function fitText(text, maxWidth, fontSize) {
    const s = String(text ?? '');
    if (approxTextWidth(s, fontSize) <= maxWidth) return s;
    let out = '';
    for (const ch of s) {
      if (approxTextWidth(`${out}${ch}…`, fontSize) > maxWidth) break;
      out += ch;
    }
    return `${out}…`;
  }
  function generateCode(usedCodes) {
    let i = 1;
    while (usedCodes.has(`p${pad3(i)}`)) i += 1;
    return `P${pad3(i)}`;
  }
  function generateCodeFromData(data, extraUsed = new Set()) {
    const used = new Set(data.people.map((p) => p.code.trim().toLowerCase()));
    for (const c of extraUsed) used.add(String(c).toLowerCase());
    return generateCode(used);
  }

  /* 日期 */
  function parseYMD(value) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || '').trim());
    if (!m) return null;
    const y = Number(m[1]);
    const mo = Number(m[2]);
    const d = Number(m[3]);
    const dt = new Date(Date.UTC(y, mo - 1, d));
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
    return { y, m: mo, d };
  }
  function birthDateText(value) {
    const p = parseYMD(value);
    return p ? `${p.y} 年 ${p.m} 月 ${p.d} 日` : '未填写';
  }
  function ageOf(value, now = new Date()) {
    const p = parseYMD(value);
    if (!p) return null;
    let age = now.getFullYear() - p.y;
    const beforeBirthday = now.getMonth() + 1 < p.m || (now.getMonth() + 1 === p.m && now.getDate() < p.d);
    if (beforeBirthday) age -= 1;
    if (age < 0 || age > 160) return null;
    return age;
  }
  function birthExtraHtml(person) {
    const p = parseYMD(person.birthDate);
    if (!p) return '<span>出生日期尚未填写</span>';
    const age = ageOf(person.birthDate);
    const tags = [];
    if (age !== null) tags.push(`<span class="tag tag-accent">${age} 岁</span>`);
    tags.push(`<span>${p.m} 月 ${p.d} 日</span>`);
    const now = new Date();
    if (now.getMonth() + 1 === p.m && now.getDate() === p.d && age !== null) tags.push('<span class="tag">今天生日</span>');
    return tags.join('');
  }
  function todayText(now = new Date()) {
    return `${now.getFullYear()} 年 ${now.getMonth() + 1} 月 ${now.getDate()} 日`;
  }
  function relationStrengthValue(value) {
    if (value === null || value === undefined || value === '') return 3;
    const n = Number(value);
    if (!Number.isFinite(n)) return 3;
    return clamp(Math.round(n), 1, 5);
  }
  function relationDateValue(value) {
    const text = String(value ?? '').trim();
    return parseYMD(text) ? text : '';
  }
  function relationIsActive(rel, date = dateStamp()) {
    if (!rel) return false;
    if (rel.startDate && date < rel.startDate) return false;
    if (rel.endDate && date > rel.endDate) return false;
    return true;
  }
  function relationPeriodText(rel) {
    if (!rel || (!rel.startDate && !rel.endDate)) return '长期有效';
    if (rel.startDate && rel.endDate) return `${rel.startDate} 至 ${rel.endDate}`;
    if (rel.startDate) return `${rel.startDate} 起`;
    return `截至 ${rel.endDate}`;
  }

  /* =========================================================
     数据模型
     ========================================================= */
  function emptyData() {
    const now = Date.now();
    return {
      version: 1,
      people: [],
      constellations: [],
      relations: [],
      meta: { createdAt: now, updatedAt: now, demo: false },
    };
  }

  function normalizeData(raw) {
    const src = (raw && typeof raw === 'object' && raw.data && typeof raw.data === 'object') ? raw.data : raw;
    const data = emptyData();
    if (!src || typeof src !== 'object') return data;
    if (src.meta && typeof src.meta === 'object') data.meta = { ...data.meta, ...src.meta };
    data.meta.demo = !!src.meta?.demo;

    const peopleSrc = Array.isArray(src.people) ? src.people : [];
    const seenIds = new Set();
    const usedCodes = new Set();
    const nameByCode = new Map();
    for (const rp of peopleSrc) {
      if (!rp || typeof rp !== 'object') continue;
      let id = typeof rp.id === 'string' && rp.id.trim() ? rp.id.trim() : uid('p');
      while (seenIds.has(id)) id = uid('p');
      seenIds.add(id);
      let code = String(rp.code ?? rp['编号'] ?? '').trim();
      let key = code.toLowerCase();
      if (!code || usedCodes.has(key)) {
        code = generateCode(usedCodes);
        key = code.toLowerCase();
      }
      usedCodes.add(key);
      const name = String(rp.name ?? rp['姓名'] ?? '').trim() || '未命名';
      const person = {
        id,
        code,
        name,
        birthDate: String(rp.birthDate ?? rp['出生日期'] ?? '').trim(),
        personality: String(rp.personality ?? rp['性格'] ?? '').trim(),
        role: String(rp.role ?? rp['职务'] ?? '').trim(),
        notes: String(rp.notes ?? rp['备注'] ?? '').trim(),
      };
      data.people.push(person);
      nameByCode.set(key, person.id);
    }
    const personById = new Map(data.people.map((p) => [p.id, p]));
    const codeToId = new Map(data.people.map((p) => [p.code.trim().toLowerCase(), p.id]));
    function resolvePersonRef(ref) {
      if (ref && typeof ref === 'object') ref = ref.id ?? ref.personId ?? ref.code;
      if (ref == null) return null;
      const s = String(ref).trim();
      if (personById.has(s)) return s;
      return codeToId.get(s.toLowerCase()) || null;
    }

    const seenConstellationIds = new Set();
    const usedNames = new Set();
    const constellationIdMap = new Map();
    const constellationsSrc = Array.isArray(src.constellations) ? src.constellations : [];
    let colorIndex = 0;
    for (const rc of constellationsSrc) {
      if (!rc || typeof rc !== 'object') continue;
      let id = typeof rc.id === 'string' && rc.id.trim() ? rc.id.trim() : uid('c');
      while (seenConstellationIds.has(id)) id = uid('c');
      seenConstellationIds.add(id);
      if (rc.id) constellationIdMap.set(String(rc.id), id);
      let name = String(rc.name ?? rc['名称'] ?? '').trim() || '未命名星座';
      let base = name;
      let suffix = 2;
      while (usedNames.has(name.toLowerCase())) {
        name = `${base} ${suffix}`;
        suffix += 1;
      }
      usedNames.add(name.toLowerCase());
      const type = safeType(rc.type ?? rc['类型']);
      const info = typeInfo(type);
      const color = safeColor(rc.color ?? rc['颜色'], COLORS[colorIndex % COLORS.length]);
      colorIndex += 1;
      const membersSrc = Array.isArray(rc.members) ? rc.members : [];
      const seenMembers = new Set();
      const members = [];
      for (const rm of membersSrc) {
        let personId = null;
        let role = '';
        if (rm && typeof rm === 'object') {
          personId = resolvePersonRef(rm.personId ?? rm.id ?? rm.code ?? rm['编号']);
          role = String(rm.role ?? rm['角色'] ?? '').trim();
        } else {
          personId = resolvePersonRef(rm);
        }
        if (!personId || seenMembers.has(personId)) continue;
        seenMembers.add(personId);
        members.push({ personId, role });
      }
      data.constellations.push({
        id,
        name,
        type,
        color,
        defaultRelation: String(rc.defaultRelation ?? rc['默认关系'] ?? '').trim() || info.defaultRelation,
        description: String(rc.description ?? rc['描述'] ?? '').trim(),
        members,
      });
    }
    const constellationById = new Map(data.constellations.map((c) => [c.id, c]));
    function resolveConstellationRef(ref) {
      if (ref && typeof ref === 'object') ref = ref.id ?? ref.constellationId ?? ref.name;
      if (ref == null) return null;
      const s = String(ref).trim();
      if (constellationById.has(s)) return s;
      const lower = s.toLowerCase();
      const found = data.constellations.find((c) => c.name.toLowerCase() === lower);
      return found ? found.id : null;
    }

    const relationsSrc = Array.isArray(src.relations) ? src.relations : [];
    const seenPairs = new Set();
    for (const rr of relationsSrc) {
      if (!rr || typeof rr !== 'object') continue;
      const cid = resolveConstellationRef(rr.constellationId ?? rr.constellation ?? rr['星座']);
      const fromId = resolvePersonRef(rr.fromId ?? rr.fromCode ?? rr.from ?? rr.fromPersonId ?? rr['from']);
      const toId = resolvePersonRef(rr.toId ?? rr.toCode ?? rr.to ?? rr.toPersonId ?? rr['to']);
      if (!cid || !fromId || !toId || fromId === toId) continue;
      const constellation = constellationById.get(cid);
      const memberIds = new Set(constellation.members.map((m) => m.personId));
      if (!memberIds.has(fromId) || !memberIds.has(toId)) continue;
      const pairKey = relationPairKey(cid, fromId, toId);
      if (seenPairs.has(pairKey)) continue;
      seenPairs.add(pairKey);
      const label = String(rr.label ?? rr['关系'] ?? rr['关系名称'] ?? '').trim() || constellation.defaultRelation;
      const startDate = relationDateValue(rr.startDate ?? rr.start ?? rr['生效日期'] ?? rr['生效时间'] ?? rr.effectiveFrom);
      let endDate = relationDateValue(rr.endDate ?? rr.end ?? rr['失效日期'] ?? rr['失效时间'] ?? rr.effectiveTo);
      if (startDate && endDate && endDate < startDate) endDate = '';
      data.relations.push({
        id: typeof rr.id === 'string' && rr.id.trim() ? rr.id.trim() : uid('r'),
        constellationId: cid,
        fromId,
        toId,
        label,
        strength: relationStrengthValue(rr.strength ?? rr.weight ?? rr['强度'] ?? rr['权重']),
        startDate,
        endDate,
      });
    }
    return data;
  }

  function relationPairKey(constellationId, a, b) {
    return `${constellationId}|${[a, b].sort().join('|')}`;
  }
  function findRelation(constellationId, a, b) {
    const key = relationPairKey(constellationId, a, b);
    return state.data.relations.find((r) => relationPairKey(r.constellationId, r.fromId, r.toId) === key) || null;
  }
  function personById(id) { return state.data.people.find((p) => p.id === id) || null; }
  function constellationById(id) { return state.data.constellations.find((c) => c.id === id) || null; }
  function getMemberships(personId) {
    const out = [];
    for (const constellation of state.data.constellations) {
      const membership = constellation.members.find((m) => m.personId === personId);
      if (membership) out.push({ constellation, membership });
    }
    return out;
  }
  function getUngroupedPeople() {
    const grouped = new Set();
    for (const c of state.data.constellations) for (const m of c.members) grouped.add(m.personId);
    return state.data.people.filter((p) => !grouped.has(p.id));
  }
  function getGroupView(groupId) {
    if (groupId === UNGROUPED_ID) {
      return {
        id: UNGROUPED_ID,
        name: '散星',
        type: 'custom',
        color: '#9aa7c7',
        defaultRelation: '',
        description: '尚未加入任何星座的人物，像散落在星图边缘的星。',
        virtual: true,
        members: getUngroupedPeople().map((p) => ({ personId: p.id, role: '' })),
      };
    }
    const c = constellationById(groupId);
    return c ? { ...c, members: c.members, virtual: false } : null;
  }
  function getGroupViews() {
    const groups = state.data.constellations.map((c) => ({ ...c, members: c.members, virtual: false }));
    const ungrouped = getUngroupedPeople();
    if (ungrouped.length > 0) {
      groups.push({
        id: UNGROUPED_ID,
        name: '散星',
        type: 'custom',
        color: '#9aa7c7',
        defaultRelation: '',
        description: '尚未加入任何星座的人物，像散落在星图边缘的星。',
        virtual: true,
        members: ungrouped.map((p) => ({ personId: p.id, role: '' })),
      });
    }
    return groups;
  }
  function memberCount(constellation) { return constellation.members.length; }
  function groupPairCount(count) { return Math.max(0, count * (count - 1) / 2); }
  function totalRelationCount() {
    return state.data.constellations.reduce((sum, c) => sum + groupPairCount(c.members.length), 0);
  }
  function personColor(personId, preferredGroupId = null) {
    if (preferredGroupId === UNGROUPED_ID) {
      const onlyUngrouped = getMemberships(personId).length === 0;
      if (onlyUngrouped) return '#9aa7c7';
    }
    if (preferredGroupId && preferredGroupId !== UNGROUPED_ID) {
      const c = constellationById(preferredGroupId);
      if (c && c.members.some((m) => m.personId === personId)) return c.color;
    }
    const memberships = getMemberships(personId);
    if (memberships.length) return memberships[0].constellation.color;
    return '#9aa7c7';
  }
  function explicitRelationsForGroup(groupId) {
    return state.data.relations.filter((r) => r.constellationId === groupId);
  }
  function explicitRelationsForPerson(personId, groupId) {
    return state.data.relations.filter((r) => r.constellationId === groupId && (r.fromId === personId || r.toId === personId));
  }

  /* =========================================================
     示例数据
     ========================================================= */
  function buildDemoData() {
    const now = Date.now();
    const people = [
      { id: 'p_linzhixia', code: 'P001', name: '林知夏', birthDate: '2004-03-12', personality: '慢热但可靠，喜欢把小事记在心里。', role: '学习委员', notes: '会弹一点吉他。' },
      { id: 'p_chenyu', code: 'P002', name: '陈屿', birthDate: '2003-11-02', personality: '安静、直率，做事有耐心。', role: '寝室长', notes: '咖啡续命中。' },
      { id: 'p_suwan', code: 'P003', name: '苏晚', birthDate: '2004-07-21', personality: '细腻、爱操心，是大家的备忘录。', role: '团支书', notes: '养了一盆多肉。' },
      { id: 'p_zhouye', code: 'P004', name: '周野', birthDate: '2003-05-30', personality: '行动力强，偶尔冲动。', role: '体育委员', notes: '夜跑爱好者。' },
      { id: 'p_qiaomu', code: 'P005', name: '乔木', birthDate: '2004-01-18', personality: '幽默、脑子转得快。', role: '宿舍成员', notes: '游戏高手。' },
      { id: 'p_xuxing', code: 'P006', name: '许星', birthDate: '2004-09-09', personality: '温柔、擅长倾听。', role: '宣传委员', notes: '拍照很好看。' },
      { id: 'p_shenqing', code: 'P007', name: '沈清', birthDate: '2003-08-14', personality: '理性、有主见。', role: '班长', notes: '计划控。' },
      { id: 'p_tangguo', code: 'P008', name: '唐果', birthDate: '2004-04-02', personality: '热闹、点子多。', role: '文艺委员', notes: '社团达人。' },
      { id: 'p_gushen', code: 'P009', name: '顾深', birthDate: '2003-12-25', personality: '沉稳、寡言。', role: '寝室长', notes: '负责熄灯。' },
      { id: 'p_jiangyue', code: 'P010', name: '江月', birthDate: '2004-06-06', personality: '大胆、好奇心强。', role: '普通同学', notes: '周末探店。' },
    ];
    const constellations = [
      {
        id: 'c_dorm301', name: '301 宿舍', type: 'dorm', color: COLORS[0], defaultRelation: '室友',
        description: '301 的四位室友，互相照应的日常。',
        members: [
          { personId: 'p_linzhixia', role: '成员' },
          { personId: 'p_chenyu', role: '舍长' },
          { personId: 'p_suwan', role: '成员' },
          { personId: 'p_qiaomu', role: '成员' },
        ],
      },
      {
        id: 'c_dorm302', name: '302 宿舍', type: 'dorm', color: COLORS[1], defaultRelation: '室友',
        description: '302 的四位室友，安静又各有趣味。',
        members: [
          { personId: 'p_zhouye', role: '成员' },
          { personId: 'p_xuxing', role: '成员' },
          { personId: 'p_shenqing', role: '成员' },
          { personId: 'p_gushen', role: '舍长' },
        ],
      },
      {
        id: 'c_class', name: '2024 级 1 班', type: 'class', color: COLORS[2], defaultRelation: '同学',
        description: '一起上课、办活动、互相帮忙的班级。',
        members: [
          { personId: 'p_linzhixia', role: '学习委员' },
          { personId: 'p_suwan', role: '团支书' },
          { personId: 'p_zhouye', role: '体育委员' },
          { personId: 'p_shenqing', role: '班长' },
          { personId: 'p_tangguo', role: '文艺委员' },
          { personId: 'p_jiangyue', role: '普通同学' },
        ],
      },
    ];
    const relations = [
      { id: 'r_demo1', constellationId: 'c_dorm301', fromId: 'p_linzhixia', toId: 'p_chenyu', label: '一起经营宿舍小厨房' },
      { id: 'r_demo2', constellationId: 'c_dorm301', fromId: 'p_suwan', toId: 'p_qiaomu', label: '互相帮忙带饭' },
      { id: 'r_demo3', constellationId: 'c_dorm302', fromId: 'p_zhouye', toId: 'p_xuxing', label: '夜跑搭子' },
      { id: 'r_demo4', constellationId: 'c_dorm302', fromId: 'p_shenqing', toId: 'p_gushen', label: '高数互助' },
      { id: 'r_demo5', constellationId: 'c_class', fromId: 'p_linzhixia', toId: 'p_shenqing', label: '学习互助小组' },
      { id: 'r_demo6', constellationId: 'c_class', fromId: 'p_suwan', toId: 'p_tangguo', label: '班级活动搭档' },
      { id: 'r_demo7', constellationId: 'c_class', fromId: 'p_jiangyue', toId: 'p_linzhixia', label: '同路回家' },
      { id: 'r_demo8', constellationId: 'c_class', fromId: 'p_zhouye', toId: 'p_tangguo', label: '运动会接力搭档' },
    ];
    return normalizeData({
      version: 1, people, constellations, relations,
      meta: { createdAt: now, updatedAt: now, demo: true },
    });
  }

  /* =========================================================
     状态与持久化
     ========================================================= */
  const state = {
    data: emptyData(),
    mode: 'edit',
    activeId: 'all',
    selectedPersonId: null,
    selectedContextId: null,
    linking: null,
    pulsePersonId: null,
    zoom: { scale: 1, tx: 0, ty: 0 },
    pendingImport: null,
    searchQuery: '',
    searchIndex: 0,
    searchOpen: false,
    lastPositions: [],
    drag: null,
    suppressClick: false,
    modal: null,
    timelineDate: '',
    timelineAll: true,
    timelinePlaying: false,
    hasUnsavedStorageWarning: false,
    demoBannerVisible: false,
    dataFile: {
      supported: false,
      handle: null,
      name: '',
      status: 'none',
      busy: false,
      lastSyncAt: 0,
      warned: false,
    },
    backup: {
      available: true,
      snapshots: [],
      lastBackupAt: 0,
      lastBackupKind: '',
      snapshotAt: 0,
      persistent: null,
      busy: false,
    },
  };

  function persistData() {
    state.data.meta = state.data.meta || {};
    state.data.meta.updatedAt = Date.now();
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state.data));
      state.hasUnsavedStorageWarning = false;
    } catch (err) {
      if (!state.hasUnsavedStorageWarning) {
        state.hasUnsavedStorageWarning = true;
        setTimeout(() => toast('浏览器本地存储不可用或已满。已尝试写入本机自动备份，请尽快在「数据」里导出离线备份。', 'warn', 5200), 0);
      }
    }
    scheduleDataMirror();
    scheduleDataFileSync();
  }
  function readStoredData() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      return normalizeData(JSON.parse(raw));
    } catch (err) {
      return null;
    }
  }
  function getOnboarded() {
    try { return localStorage.getItem(ONBOARD_KEY) === '1'; } catch (err) { return false; }
  }
  function setOnboarded() {
    try { localStorage.setItem(ONBOARD_KEY, '1'); } catch (err) { /* ignore */ }
  }

  /* =========================================================
     本机自动备份：IndexedDB 镜像 + 最近若干份快照
     说明：localStorage 仍是同步主存储；IndexedDB 是第二层保护，
     用于浏览器本地存储被清理、配额不足或换到同一浏览器的另一天时恢复。
     ========================================================= */
  let mirrorWriteTimer = null;
  let snapshotTimer = null;
  let snapshotChain = Promise.resolve();
  let snapshotPending = 0;

  function readBackupMeta() {
    try {
      const raw = localStorage.getItem(LAST_BACKUP_KEY);
      if (!raw) return { lastBackupAt: 0, lastBackupKind: '' };
      const parsed = JSON.parse(raw);
      return {
        lastBackupAt: Number(parsed.lastBackupAt) || 0,
        lastBackupKind: String(parsed.lastBackupKind || ''),
      };
    } catch (err) {
      return { lastBackupAt: 0, lastBackupKind: '' };
    }
  }

  function markBackup(kind = 'export') {
    if (!state.backup) return;
    state.backup.lastBackupAt = Date.now();
    state.backup.lastBackupKind = kind;
    try {
      localStorage.setItem(LAST_BACKUP_KEY, JSON.stringify({
        lastBackupAt: state.backup.lastBackupAt,
        lastBackupKind: kind,
      }));
    } catch (err) { /* 主数据仍在内存/IndexedDB 中 */ }
  }

  function backupTimeText(ts) {
    if (!ts) return '尚无';
    const d = new Date(ts);
    return d.toLocaleString('zh-CN', {
      month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
    });
  }

  function backupStatusInfo() {
    const now = Date.now();
    const last = state.backup.lastBackupAt;
    const age = last ? Math.max(0, now - last) : null;
    const stale = !last || age > BACKUP_REMIND_MS;
    let text;
    if (!last) text = '尚未手动导出离线备份；自动快照只在本浏览器内，清理浏览器数据仍可能丢失。';
    else if (stale) text = `上次离线备份在 ${Math.max(1, Math.floor(age / (24 * 60 * 60 * 1000)))} 天前，建议重新导出一次。`;
    else text = `最近离线备份：${backupTimeText(last)}。自动快照 ${state.backup.snapshots.length} 个。`;
    return {
      stale,
      tone: stale ? 'warn' : 'ok',
      text,
      lastBackupAt: last,
      lastBackupKind: state.backup.lastBackupKind,
      snapshotAt: state.backup.snapshotAt,
      snapshotCount: state.backup.snapshots.length,
    };
  }

  function dataMirrorOpen() {
    return new Promise((resolve, reject) => {
      if (!('indexedDB' in window)) {
        reject(new Error('IndexedDB 不可用'));
        return;
      }
      const req = indexedDB.open(DATA_MIRROR_DB, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(DATA_MIRROR_STORE)) db.createObjectStore(DATA_MIRROR_STORE);
        if (!db.objectStoreNames.contains(SNAPSHOT_STORE)) db.createObjectStore(SNAPSHOT_STORE, { keyPath: 'id' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('IndexedDB 打开失败'));
    });
  }

  async function dataMirrorRead() {
    const db = await dataMirrorOpen();
    try {
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(DATA_MIRROR_STORE, 'readonly');
        const req = tx.objectStore(DATA_MIRROR_STORE).get(DATA_MIRROR_KEY);
        req.onsuccess = () => resolve(req.result ? normalizeData(req.result) : null);
        req.onerror = () => reject(req.error || new Error('IndexedDB 镜像读取失败'));
      });
    } finally {
      db.close();
    }
  }

  async function dataMirrorWrite(data) {
    const db = await dataMirrorOpen();
    try {
      await new Promise((resolve, reject) => {
        const tx = db.transaction(DATA_MIRROR_STORE, 'readwrite');
        tx.objectStore(DATA_MIRROR_STORE).put(data, DATA_MIRROR_KEY);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error || new Error('IndexedDB 镜像保存失败'));
        tx.onabort = () => reject(tx.error || new Error('IndexedDB 镜像保存被中止'));
      });
    } finally {
      db.close();
    }
  }

  async function snapshotsRead() {
    const db = await dataMirrorOpen();
    try {
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(SNAPSHOT_STORE, 'readonly');
        const req = tx.objectStore(SNAPSHOT_STORE).getAll();
        req.onsuccess = () => resolve((req.result || []).sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0)));
        req.onerror = () => reject(req.error || new Error('IndexedDB 快照读取失败'));
      });
    } finally {
      db.close();
    }
  }

  async function snapshotRead(id) {
    const db = await dataMirrorOpen();
    try {
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(SNAPSHOT_STORE, 'readonly');
        const req = tx.objectStore(SNAPSHOT_STORE).get(id);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => reject(req.error || new Error('IndexedDB 快照读取失败'));
      });
    } finally {
      db.close();
    }
  }

  async function snapshotWrite(snapshot) {
    const db = await dataMirrorOpen();
    try {
      await new Promise((resolve, reject) => {
        const tx = db.transaction(SNAPSHOT_STORE, 'readwrite');
        tx.objectStore(SNAPSHOT_STORE).put(snapshot);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error || new Error('IndexedDB 快照保存失败'));
        tx.onabort = () => reject(tx.error || new Error('IndexedDB 快照保存被中止'));
      });
    } finally {
      db.close();
    }
  }

  async function snapshotDelete(id) {
    const db = await dataMirrorOpen();
    try {
      await new Promise((resolve, reject) => {
        const tx = db.transaction(SNAPSHOT_STORE, 'readwrite');
        tx.objectStore(SNAPSHOT_STORE).delete(id);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error || new Error('IndexedDB 快照清理失败'));
        tx.onabort = () => reject(tx.error || new Error('IndexedDB 快照清理被中止'));
      });
    } finally {
      db.close();
    }
  }

  async function refreshBackupState() {
    const meta = readBackupMeta();
    state.backup.lastBackupAt = meta.lastBackupAt;
    state.backup.lastBackupKind = meta.lastBackupKind;
    try {
      const snaps = await snapshotsRead();
      state.backup.available = true;
      state.backup.snapshots = snaps;
      state.backup.snapshotAt = snaps.length ? (snaps[0].timestamp || 0) : 0;
    } catch (err) {
      state.backup.available = false;
      state.backup.snapshots = [];
    }
    try {
      if (navigator.storage && typeof navigator.storage.persisted === 'function') {
        state.backup.persistent = await navigator.storage.persisted();
      }
    } catch (err) { state.backup.persistent = null; }
  }

  async function createSnapshot(reason = 'auto') {
    const data = cloneData(state.data);
    const snapshot = {
      id: `s_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
      timestamp: Date.now(),
      reason,
      peopleCount: data.people.length,
      constellationCount: data.constellations.length,
      relationCount: data.relations.length,
      data,
    };
    snapshotPending += 1;
    const task = snapshotChain.then(async () => {
      state.backup.busy = true;
      try {
        await snapshotWrite(snapshot);
        let snaps = await snapshotsRead();
        const overflow = snaps.slice(SNAPSHOT_LIMIT);
        for (const old of overflow) {
          try { await snapshotDelete(old.id); } catch (err) { /* 下次再清 */ }
        }
        snaps = snaps.slice(0, SNAPSHOT_LIMIT);
        state.backup.snapshots = snaps;
        state.backup.snapshotAt = snaps.length ? snaps[0].timestamp : 0;
        state.backup.available = true;
        return true;
      } catch (err) {
        state.backup.available = false;
        return false;
      } finally {
        state.backup.busy = false;
        snapshotPending = Math.max(0, snapshotPending - 1);
      }
    });
    snapshotChain = task.catch(() => false);
    return task;
  }

  function scheduleDataMirror() {
    if (state.backup.available === false) return;
    if (mirrorWriteTimer) clearTimeout(mirrorWriteTimer);
    mirrorWriteTimer = setTimeout(() => {
      mirrorWriteTimer = null;
      dataMirrorWrite(cloneData(state.data)).then(() => {
        state.backup.available = true;
      }).catch(() => {
        state.backup.available = false;
      });
    }, 250);
    if (snapshotTimer) clearTimeout(snapshotTimer);
    snapshotTimer = setTimeout(() => {
      snapshotTimer = null;
      if (!snapshotPending) createSnapshot('auto').catch(() => {});
    }, 1200);
  }

  async function saveSnapshotNow() {
    if (state.backup.busy) {
      toast('正在保存自动备份，请稍候。', 'info', 2000);
      return;
    }
    const ok = await createSnapshot('manual');
    if (ok) {
      toast('已保存一份本机自动备份快照。', 'success', 2600);
      if (state.modal && state.modal.type === 'data') renderModal();
    } else {
      toast('无法保存本机快照，请改用导出 JSON / .env 备份。', 'warn', 3400);
    }
  }

  async function requestPersistentStorage() {
    if (!navigator.storage || typeof navigator.storage.persist !== 'function') {
      state.backup.persistent = false;
      toast('当前浏览器不支持申请持久存储。请定期导出 JSON / .env 备份。', 'warn', 3200);
      return;
    }
    try {
      if (typeof navigator.storage.persisted === 'function' && await navigator.storage.persisted()) {
        state.backup.persistent = true;
        toast('浏览器已为本应用启用持久存储。', 'success', 2400);
      } else {
        const granted = await navigator.storage.persist();
        state.backup.persistent = !!(granted && (typeof navigator.storage.persisted !== 'function' || await navigator.storage.persisted()));
        toast(granted ? '已请求持久存储，浏览器会尽量保留本应用数据。' : '浏览器没有授予持久存储。请定期导出备份。', granted ? 'success' : 'warn', 3000);
      }
    } catch (err) {
      state.backup.persistent = false;
      toast('申请持久存储失败。请定期导出 JSON / .env 备份。', 'warn', 3200);
    }
    if (state.modal && state.modal.type === 'data') renderModal();
  }

  function snapshotReasonLabel(reason) {
    return ({
      auto: '自动保存',
      manual: '手动快照',
      'before-replace': '替换前',
      'before-import': '导入前',
      'before-restore': '恢复前',
      'before-delete': '删除前',
    })[reason] || '自动快照';
  }

  function restoreSnapshotPrompt(id) {
    if (!ensureEdit()) return;
    const snapshot = state.backup.snapshots.find((s) => s.id === id);
    if (!snapshot) {
      toast('找不到这个快照，可能已被清理。', 'warn');
      return;
    }
    confirmModal({
      eyebrow: '恢复快照',
      title: '恢复这个自动备份？',
      text: `将恢复到 ${backupTimeText(snapshot.timestamp)} 的数据（${snapshot.peopleCount} 人、${snapshot.constellationCount} 个星座）。当前浏览器中的数据会被替换。`,
      detail: '恢复前会先保存一份“恢复前”快照，之后仍可找回来。若已绑定 .env 数据文件，它会随当前数据自动同步。',
      confirmLabel: '恢复快照',
      onConfirm: () => restoreSnapshot(id),
    });
  }

  async function restoreSnapshot(id) {
    try {
      const snapshot = await snapshotRead(id);
      if (!snapshot || !snapshot.data) {
        toast('这个快照已不可用。', 'warn');
        return;
      }
      await createSnapshot('before-restore');
      state.data = normalizeData(snapshot.data);
      state.activeId = 'all';
      state.selectedPersonId = null;
      state.selectedContextId = null;
      state.linking = null;
      state.zoom = { scale: 1, tx: 0, ty: 0 };
      state.demoBannerVisible = !!(state.data.meta && state.data.meta.demo && !getOnboarded());
      persistData();
      renderAll({ animate: true });
      toast('已恢复自动备份快照。', 'success', 3000);
    } catch (err) {
      toast('恢复快照失败，数据没有被替换。', 'warn', 3200);
    }
  }

  /* =========================================================
     本地 .env 数据文件（由主程序生成，已被 .gitignore 排除）
     ========================================================= */
  function envFileText(data = state.data) {
    const payload = JSON.parse(JSON.stringify(data || emptyData()));
    const updatedAt = Number(payload.meta && payload.meta.updatedAt) || Date.now();
    return [
      '# 人物星图本地数据文件 · 由主程序生成',
      '# 请勿上传到 GitHub 或公开分享：文件包含全部人物资料。',
      'STAR_MAP_FORMAT=character-star-map.env',
      'STAR_MAP_VERSION=1',
      `STAR_MAP_UPDATED_AT=${updatedAt}`,
      `STAR_MAP_DATA=${JSON.stringify(payload)}`,
      '',
    ].join('\n');
  }

  function parseEnvFile(text) {
    const lines = String(text ?? '').replace(/^\uFEFF/, '').split(/\r?\n/);
    let payload = '';
    for (const line of lines) {
      const trimmed = line.trim();
      if (trimmed.startsWith('STAR_MAP_DATA=')) payload = trimmed.slice('STAR_MAP_DATA='.length).trim();
    }
    if (!payload) throw new Error('不是有效的人物星图 .env 文件：缺少 STAR_MAP_DATA。');
    let parsed;
    try {
      parsed = JSON.parse(payload);
    } catch (err) {
      throw new Error(`STAR_MAP_DATA 解析失败：${err.message}`);
    }
    const src = parsed && typeof parsed === 'object' && parsed.data && typeof parsed.data === 'object' ? parsed.data : parsed;
    if (!src || !Array.isArray(src.people)) throw new Error('STAR_MAP_DATA 中缺少人物列表。');
    return normalizeData(src);
  }

  function downloadEnvFile() {
    downloadText(DATA_FILE_NAME, envFileText(), 'text/plain;charset=utf-8');
    markBackup('env');
    toast('已导出 star-map.env（含全部人物资料，请勿上传到 GitHub）。', 'success', 3400);
  }

  function dataFileSupported() {
    return typeof window.showSaveFilePicker === 'function';
  }

  function dataFileIdbOpen() {
    return new Promise((resolve, reject) => {
      if (!('indexedDB' in window)) {
        reject(new Error('IndexedDB 不可用'));
        return;
      }
      const req = indexedDB.open(DATA_FILE_DB, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(DATA_FILE_STORE)) req.result.createObjectStore(DATA_FILE_STORE);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('IndexedDB 打开失败'));
    });
  }

  async function dataFileIdbGet() {
    const db = await dataFileIdbOpen();
    try {
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(DATA_FILE_STORE, 'readonly');
        const req = tx.objectStore(DATA_FILE_STORE).get(DATA_FILE_KEY);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => reject(req.error || new Error('IndexedDB 读取失败'));
      });
    } finally {
      db.close();
    }
  }

  async function dataFileIdbPut(handle) {
    const db = await dataFileIdbOpen();
    try {
      await new Promise((resolve, reject) => {
        const tx = db.transaction(DATA_FILE_STORE, 'readwrite');
        tx.objectStore(DATA_FILE_STORE).put(handle, DATA_FILE_KEY);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error || new Error('IndexedDB 保存失败'));
        tx.onabort = () => reject(tx.error || new Error('IndexedDB 保存被中止'));
      });
    } finally {
      db.close();
    }
  }

  async function dataFileIdbDelete() {
    const db = await dataFileIdbOpen();
    try {
      await new Promise((resolve, reject) => {
        const tx = db.transaction(DATA_FILE_STORE, 'readwrite');
        tx.objectStore(DATA_FILE_STORE).delete(DATA_FILE_KEY);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error || new Error('IndexedDB 清理失败'));
      });
    } finally {
      db.close();
    }
  }

  async function dataFilePermission(handle, ask = false) {
    try {
      if (ask && typeof handle.requestPermission === 'function') {
        return (await handle.requestPermission({ mode: 'readwrite' })) === 'granted';
      }
      if (typeof handle.queryPermission === 'function') {
        return (await handle.queryPermission({ mode: 'readwrite' })) === 'granted';
      }
      return true;
    } catch (err) {
      return false;
    }
  }

  let dataFileSyncTimer = null;
  async function syncDataFile(manual = false) {
    const f = state.dataFile;
    if (!f.handle) {
      if (manual) toast('还没有绑定本地 .env 文件。', 'info', 2400);
      return false;
    }
    if (f.busy) {
      if (manual) toast('正在同步，请稍候。', 'info', 2000);
      return false;
    }
    const granted = await dataFilePermission(f.handle, manual);
    if (!granted) {
      f.status = 'needs-permission';
      if (manual || !f.warned) {
        f.warned = true;
        toast('需要允许写入 .env 文件，才能继续自动保存。', 'warn', 3800);
      }
      if (state.modal && state.modal.type === 'data') renderModal();
      return false;
    }
    f.busy = true;
    try {
      const writable = await f.handle.createWritable();
      await writable.write(envFileText());
      await writable.close();
      f.status = 'ready';
      f.lastSyncAt = Date.now();
      f.warned = false;
      if (manual) toast(`已同步到 ${f.name || DATA_FILE_NAME}。`, 'success', 2400);
      return true;
    } catch (err) {
      f.status = 'error';
      if (manual || !f.warned) {
        f.warned = true;
        toast('写入 .env 失败。数据仍在浏览器中，可在「数据」里下载 .env 备份。', 'warn', 4200);
      }
      return false;
    } finally {
      f.busy = false;
      if (state.modal && state.modal.type === 'data') renderModal();
    }
  }

  function scheduleDataFileSync() {
    const f = state.dataFile;
    if (!f || !f.handle || f.status !== 'ready') return;
    if (dataFileSyncTimer) clearTimeout(dataFileSyncTimer);
    dataFileSyncTimer = setTimeout(() => {
      dataFileSyncTimer = null;
      if (f.busy) { scheduleDataFileSync(); return; }
      syncDataFile(false);
    }, 650);
  }

  async function bindDataFile() {
    if (state.mode !== 'edit') {
      toast('请先切换到编辑模式。', 'warn');
      return;
    }
    if (!dataFileSupported()) {
      state.dataFile.supported = false;
      state.dataFile.status = 'unsupported';
      if (state.modal && state.modal.type === 'data') renderModal();
      toast('当前浏览器不支持自动写文件，请使用“下载 .env 数据文件”。', 'warn', 3800);
      return;
    }
    let handle;
    try {
      handle = await window.showSaveFilePicker({
        suggestedName: DATA_FILE_NAME,
        types: [{ description: '人物星图本地数据文件 (*.env)', accept: { 'text/plain': ['.env'] } }],
      });
    } catch (err) {
      if (err && err.name !== 'AbortError') toast('未能打开文件选择器；请改用“下载 .env 数据文件”。', 'warn', 3600);
      return;
    }
    const f = state.dataFile;
    f.handle = handle;
    f.name = handle.name || DATA_FILE_NAME;
    f.status = 'ready';
    f.lastSyncAt = 0;
    f.warned = false;
    try { await dataFileIdbPut(handle); } catch (err) { /* 句柄无法持久化时，本次会话仍可自动同步 */ }
    const ok = await syncDataFile(false);
    if (state.modal && state.modal.type === 'data') renderModal();
    if (ok) toast(`已生成并绑定 ${f.name}，之后的数据修改会自动同步到本地文件。`, 'success', 3800);
  }

  async function reconnectDataFile() {
    const f = state.dataFile;
    if (!f.handle) {
      await bindDataFile();
      return;
    }
    if (f.busy) return;
    const granted = await dataFilePermission(f.handle, true);
    if (!granted) {
      f.status = 'needs-permission';
      toast('没有获得写入权限，请重试或重新绑定文件。', 'warn', 3400);
      if (state.modal && state.modal.type === 'data') renderModal();
      return;
    }
    let fileData = null;
    let invalidFile = false;
    try {
      const file = await f.handle.getFile();
      const text = await file.text();
      if (text.trim()) {
        try { fileData = parseEnvFile(text); } catch (err) { invalidFile = true; }
      }
    } catch (err) {
      f.status = 'error';
      toast('无法读取这个 .env 文件，它可能已被移动或删除。', 'warn', 3800);
      if (state.modal && state.modal.type === 'data') renderModal();
      return;
    }
    f.status = 'ready';
    const fileNewer = fileData && Number(fileData.meta && fileData.meta.updatedAt || 0) > Number(state.data.meta && state.data.meta.updatedAt || 0);
    if (fileNewer) {
      state.data = fileData;
      state.selectedPersonId = null;
      state.selectedContextId = null;
      state.linking = null;
      state.activeId = 'all';
      state.zoom = { scale: 1, tx: 0, ty: 0 };
      state.demoBannerVisible = !!state.data.meta.demo && !getOnboarded();
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state.data)); } catch (err) { /* ignore */ }
      await syncDataFile(false);
      closeModal();
      renderAll({ animate: true });
      toast('已载入 .env 中较新的数据，并恢复了自动保存。', 'success', 3800);
      return;
    }
    const ok = await syncDataFile(true);
    if (invalidFile) toast('原 .env 内容无法识别，已用当前浏览器数据重写。', 'warn', 3800);
    if (ok && state.modal && state.modal.type === 'data') renderModal();
  }

  async function unbindDataFile() {
    if (state.mode !== 'edit') return;
    if (dataFileSyncTimer) { clearTimeout(dataFileSyncTimer); dataFileSyncTimer = null; }
    const f = state.dataFile;
    f.handle = null;
    f.name = '';
    f.status = 'none';
    f.busy = false;
    f.lastSyncAt = 0;
    f.warned = false;
    try { await dataFileIdbDelete(); } catch (err) { /* ignore */ }
    if (state.modal && state.modal.type === 'data') renderModal();
    toast('已断开自动保存；.env 文件本身不会被删除。', 'info', 3200);
  }

  async function restoreDataFile() {
    const f = state.dataFile;
    f.supported = dataFileSupported();
    if (!f.supported) {
      f.status = 'unsupported';
      return null;
    }
    let handle = null;
    try { handle = await dataFileIdbGet(); } catch (err) { return null; }
    if (!handle) return null;
    f.handle = handle;
    f.name = handle.name || DATA_FILE_NAME;
    let permission = 'prompt';
    try {
      permission = typeof handle.queryPermission === 'function'
        ? await handle.queryPermission({ mode: 'readwrite' })
        : 'granted';
    } catch (err) {
      permission = 'denied';
    }
    if (permission !== 'granted') {
      f.status = permission === 'denied' ? 'error' : 'needs-permission';
      return null;
    }
    try {
      const file = await handle.getFile();
      const text = await file.text();
      f.status = 'ready';
      if (!text.trim()) return null;
      return parseEnvFile(text);
    } catch (err) {
      f.status = 'error';
      return null;
    }
  }

  /* =========================================================
     SVG 星图
     ========================================================= */
  let mapAnimateTimer = null;
  let pulseTimer = null;

  const AMBIENT_STARS = (() => {
    let seed = 0x9e3779b9;
    function rand() {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    }
    return Array.from({ length: 110 }, () => ({
      x: rand() * MAP_W,
      y: rand() * MAP_H,
      r: 0.4 + rand() * 1.3,
      o: 0.08 + rand() * 0.48,
    }));
  })();

  function svgUse(name, x, y, size, color) {
    return `<use href="#${name}" x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${size}" height="${size}" style="color:${color}"/>`;
  }

  function mapTransformString() {
    const { scale, tx, ty } = state.zoom;
    return `translate(${tx.toFixed(2)} ${ty.toFixed(2)}) scale(${scale.toFixed(4)})`;
  }
  function applyMapTransform() {
    const scene = $('#mapSvg .scene');
    if (scene) scene.setAttribute('transform', mapTransformString());
  }
  function clientToWorld(clientX, clientY) {
    const svg = $('#mapSvg');
    const rect = svg.getBoundingClientRect();
    const ratio = Math.min(rect.width / MAP_W, rect.height / MAP_H) || 1;
    const offsetX = (rect.width - MAP_W * ratio) / 2;
    const offsetY = (rect.height - MAP_H * ratio) / 2;
    return {
      x: (clientX - rect.left - offsetX) / ratio,
      y: (clientY - rect.top - offsetY) / ratio,
    };
  }
  function clampZoomPan() {
    const margin = 160;
    const { scale } = state.zoom;
    const dx = MAP_W - MAP_W * scale;
    const dy = MAP_H - MAP_H * scale;
    state.zoom.tx = clamp(state.zoom.tx, Math.min(0, dx) - margin, Math.max(0, dx) + margin);
    state.zoom.ty = clamp(state.zoom.ty, Math.min(0, dy) - margin, Math.max(0, dy) + margin);
  }
  function resetZoom() {
    state.zoom = { scale: 1, tx: 0, ty: 0 };
    applyMapTransform();
  }
  function centerOnPerson(personId) {
    const positions = state.lastPositions.filter((p) => p.personId === personId);
    if (!positions.length) return;
    const target = positions.find((p) => p.cid === state.selectedContextId) || positions[0];
    const scale = clamp(Math.max(1.22, state.zoom.scale), MIN_ZOOM, 2.4);
    state.zoom = { scale, tx: MAP_W / 2 - target.x * scale, ty: MAP_H / 2 - target.y * scale };
    clampZoomPan();
    applyMapTransform();
  }

  function computeCardRects(count) {
    if (count <= 0) return [];
    const margin = 42;
    const gap = 28;
    let cols = 4;
    if (count === 1) cols = 1;
    else if (count === 2) cols = 2;
    else if (count === 3) cols = 3;
    else if (count === 4) cols = 2;
    else if (count <= 9) cols = 3;
    const rows = Math.ceil(count / cols);
    const usableW = MAP_W - margin * 2 - gap * (cols - 1);
    const usableH = MAP_H - margin * 2 - gap * (rows - 1);
    const w = usableW / cols;
    const h = usableH / rows;
    return Array.from({ length: count }, (_, i) => ({
      x: margin + (i % cols) * (w + gap),
      y: margin + Math.floor(i / cols) * (h + gap),
      w,
      h,
    }));
  }

  function starEllipse(inner) {
    const cx = inner.x + inner.w / 2;
    const cy = inner.y + inner.h / 2;
    let rx = Math.min(inner.w * 0.4, 380);
    let ry = Math.min(inner.h * 0.34, 300);
    rx = Math.min(rx, ry * 1.7);
    ry = Math.min(ry, rx * 1.25);
    return { cx, cy, rx, ry };
  }

  function layoutStars(members, inner, groupId) {
    const n = members.length;
    if (!n) return [];
    const { cx, cy, rx, ry } = starEllipse(inner);
    if (n === 1) return [{ personId: members[0].personId, x: cx, y: cy }];
    if (n === 2) {
      return [
        { personId: members[0].personId, x: cx - rx, y: cy },
        { personId: members[1].personId, x: cx + rx, y: cy },
      ];
    }
    let ringDefs;
    if (n <= 9) ringDefs = [{ count: n, factor: 1 }];
    else if (n <= 24) {
      const outer = Math.ceil(n * 0.62);
      ringDefs = [{ count: n - outer, factor: 0.56 }, { count: outer, factor: 1 }];
    } else {
      const outer = Math.ceil(n * 0.46);
      const middle = Math.ceil(n * 0.32);
      const innerCount = n - outer - middle;
      ringDefs = [{ count: innerCount, factor: 0.36 }, { count: middle, factor: 0.69 }, { count: outer, factor: 1 }];
    }
    const positions = [];
    let memberIndex = 0;
    ringDefs.forEach((ring, ringIndex) => {
      const count = ring.count;
      if (count <= 0) return;
      const onOuter = ringIndex === ringDefs.length - 1;
      const start = -Math.PI / 2 + (onOuter ? 0 : Math.PI / count);
      for (let i = 0; i < count; i += 1) {
        const member = members[memberIndex];
        memberIndex += 1;
        if (!member) continue;
        const seed = hashStr(`${groupId}|${member.personId}|${i}`);
        const jitterAngle = (((seed % 1000) / 1000) - 0.5) * (Math.PI * 2 / count) * 0.14;
        const jitterRadius = ((((seed >>> 10) % 1000) / 1000) - 0.5) * 0.05;
        const angle = start + (i / count) * Math.PI * 2 + jitterAngle;
        const dist = ring.factor * (1 + jitterRadius);
        positions.push({
          personId: member.personId,
          x: cx + Math.cos(angle) * rx * dist,
          y: cy + Math.sin(angle) * ry * dist,
        });
      }
    });
    return positions;
  }

  function groupPairsForView(group, sparse = false, options = {}) {
    const members = group.members;
    const n = members.length;
    if (group.virtual || n < 2) return [];
    let explicit = explicitRelationsForGroup(group.id);
    if (!options.ignoreTimeline && !state.timelineAll && state.timelineDate) {
      explicit = explicit.filter((r) => relationIsActive(r, state.timelineDate));
    }
    const byKey = new Map(explicit.map((r) => [relationPairKey(group.id, r.fromId, r.toId), r]));
    const out = [];
    const seen = new Set();
    function add(aId, bId) {
      const key = [aId, bId].sort().join('|');
      if (seen.has(key)) return;
      seen.add(key);
      const rel = byKey.get(relationPairKey(group.id, aId, bId));
      out.push({
        fromId: aId,
        toId: bId,
        label: rel ? rel.label : group.defaultRelation,
        explicit: !!rel,
        relationId: rel ? rel.id : null,
        strength: rel ? relationStrengthValue(rel.strength) : null,
        startDate: rel ? rel.startDate : '',
        endDate: rel ? rel.endDate : '',
      });
    }
    if (!sparse && n <= 14) {
      for (let i = 0; i < n; i += 1) {
        for (let j = i + 1; j < n; j += 1) add(members[i].personId, members[j].personId);
      }
    } else {
      for (const r of explicit) add(r.fromId, r.toId);
      for (let i = 0; i < n; i += 1) add(members[i].personId, members[(i + 1) % n].personId);
    }
    return out;
  }

  function pairGeometry(a, b, key) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const dist = Math.hypot(dx, dy) || 1;
    const sign = hashStr(key) % 2 === 0 ? 1 : -1;
    const bend = Math.min(26, Math.max(9, dist * 0.09)) * sign;
    const nx = -dy / dist;
    const ny = dx / dist;
    const cx = (a.x + b.x) / 2 + nx * bend;
    const cy = (a.y + b.y) / 2 + ny * bend;
    return {
      d: `M ${a.x.toFixed(1)} ${a.y.toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${b.x.toFixed(1)} ${b.y.toFixed(1)}`,
      lx: (a.x + b.x) * 0.25 + cx * 0.5,
      ly: (a.y + b.y) * 0.25 + cy * 0.5,
    };
  }

  function buildEdge(pair, geo, color, hot) {
    const cls = `rel-edge${pair.explicit ? '' : ' context-edge'}${hot ? ' is-hot' : ''}`;
    const strength = relationStrengthValue(pair.strength);
    const width = pair.explicit ? (0.95 + (strength - 1) * 0.45).toFixed(2) : '1.15';
    const opacity = pair.explicit ? (0.42 + (strength - 1) * 0.12).toFixed(2) : '0.4';
    return `<path class="${cls}" data-strength="${pair.explicit ? strength : ''}" d="${geo.d}" stroke="${color}" stroke-width="${width}" stroke-opacity="${opacity}" style="--c:${color}"/>`;
  }

  function buildRelationLabel(pair, geo, opts) {
    const fs = opts.fontSize;
    const maxW = opts.maxWidth;
    const label = fitText(pair.label, Math.max(40, maxW - 18), fs);
    if (!label) return '';
    const width = Math.min(maxW, Math.max(32, approxTextWidth(label, fs) + 18));
    const height = 18;
    const x = geo.lx - width / 2;
    const y = geo.ly - height / 2;
    const cls = `rel-label${opts.hot ? ' is-hot' : ''}`;
    const strength = pair.explicit ? relationStrengthValue(pair.strength) : null;
    return `<g class="${cls}" data-action="edit-pair" data-cid="${esc(opts.groupId)}" data-from="${esc(pair.fromId)}" data-to="${esc(pair.toId)}" data-explicit="${pair.explicit ? '1' : '0'}" transform="translate(${x.toFixed(1)} ${y.toFixed(1)})" tabindex="${opts.isPrint ? '-1' : '0'}" role="button" aria-label="${esc(pair.label + (strength ? `，强度 ${strength}` : ''))}" style="--c:${opts.color}">` +
      `<rect class="rel-pill" width="${width.toFixed(1)}" height="${height}" rx="9"/>` +
      `<text class="rel-text" x="${(width / 2).toFixed(1)}" y="12.5" text-anchor="middle" font-size="${fs}">${esc(label)}</text>` +
      `</g>`;
  }

  function buildStarNode(star, opts) {
    const person = personById(star.personId);
    if (!person) return '';
    const selected = opts.selectedId === person.id;
    const co = opts.coSet.has(person.id) && !selected;
    const linking = !!opts.linkSource && opts.linkSource.fromId === person.id && opts.linkSource.constellationId === opts.group.id;
    const pulse = opts.pulseId === person.id;
    const cls = ['star-node'];
    if (selected) cls.push('is-selected');
    if (co) cls.push('is-co');
    if (linking) cls.push('is-link-source');
    const group = opts.group;
    const color = group.color;
    const nodeScale = opts.nodeScale;
    const haloR = 30 * nodeScale;
    const ringR = Math.max(15, 31 * nodeScale + 2);
    const hitR = Math.max(28, 38 * nodeScale);
    const nameY = 31 + (nodeScale - 1) * 22 + (opts.nameSize - 13) * 0.5;
    const codeY = nameY + opts.codeSize + 4.5;
    const name = fitText(person.name || '未命名', opts.labelMaxWidth, opts.nameSize);
    const code = fitText(person.code || '', opts.labelMaxWidth, opts.codeSize);
    const aria = `${person.name}，编号 ${person.code}${group.virtual ? '' : `，位于 ${group.name}`}`;
    return `<g class="${cls.join(' ')}" transform="translate(${star.x.toFixed(1)} ${star.y.toFixed(1)})" data-person-id="${esc(person.id)}" data-cid="${esc(group.id)}" style="--c:${color};--i:${opts.index}" tabindex="${opts.isPrint ? '-1' : '0'}" role="button" aria-label="${esc(aria)}">` +
      (selected && !opts.isPrint ? `<circle class="select-ring" r="${ringR.toFixed(1)}"/>` : '') +
      (pulse && !opts.isPrint ? `<circle class="pulse-ring" r="${(ringR + 5).toFixed(1)}"/>` : '') +
      `<circle class="star-halo" r="${haloR.toFixed(1)}"/>` +
      `<circle class="star-hit" r="${hitR.toFixed(1)}" fill="transparent"/>` +
      `<g class="star-core" transform="scale(${nodeScale})"><g class="star-art">${starArtSvg()}</g></g>` +
      `<text class="star-name" x="0" y="${nameY.toFixed(1)}" text-anchor="middle" font-size="${opts.nameSize}">${esc(name)}</text>` +
      `<text class="star-code" x="0" y="${codeY.toFixed(1)}" text-anchor="middle" font-size="${opts.codeSize}">${esc(code)}</text>` +
      `</g>`;
  }

  function buildGroupParts(group, inner, opts) {
    const color = group.color;
    const stars = layoutStars(group.members, inner, group.id);
    const starById = new Map(stars.map((s) => [s.personId, s]));
    const sparse = !!opts.dense;
    const pairs = groupPairsForView(group, sparse, { ignoreTimeline: !!opts.ignoreTimeline });
    const focusId = opts.focusId || null;
    const showContextLabels = !sparse && !group.virtual && group.members.length <= 3 && !!group.defaultRelation;
    let edges = '';
    let labels = '';
    for (const pair of pairs) {
      const a = starById.get(pair.fromId);
      const b = starById.get(pair.toId);
      if (!a || !b) continue;
      const geo = pairGeometry(a, b, `${group.id}|${pair.fromId}|${pair.toId}`);
      const hot = !!focusId && (pair.fromId === focusId || pair.toId === focusId);
      edges += buildEdge(pair, geo, color, hot);
      if (pair.explicit || showContextLabels) {
        labels += buildRelationLabel(pair, geo, {
          groupId: group.id,
          color,
          hot,
          fontSize: opts.labelFontSize,
          maxWidth: opts.labelMaxWidth,
          isPrint: opts.isPrint,
        });
      }
    }
    let nodes = '';
    stars.forEach((star, index) => {
      nodes += buildStarNode(star, {
        group,
        selectedId: focusId,
        coSet: opts.coSet,
        linkSource: opts.linkSource,
        pulseId: opts.pulseId,
        isPrint: opts.isPrint,
        nodeScale: opts.nodeScale,
        nameSize: opts.nameSize,
        codeSize: opts.codeSize,
        labelMaxWidth: opts.labelMaxWidth,
        index,
      });
    });
    return { stars, edges, labels, nodes };
  }

  function ambientStarsSvg() {
    return AMBIENT_STARS.map((s) => `<circle class="ambient-star" cx="${s.x.toFixed(1)}" cy="${s.y.toFixed(1)}" r="${s.r.toFixed(2)}" opacity="${s.o.toFixed(2)}"/>`).join('');
  }

  function buildClusterCard(group, rect, hasSelected, isPrint = false) {
    const color = group.color;
    const inner = { x: rect.x + 24, y: rect.y + 60, w: rect.w - 48, h: rect.h - 74 };
    const { cx, cy, rx, ry } = starEllipse(inner);
    const typeName = typeInfo(group.type).name;
    const pairCount = group.virtual ? 0 : groupPairCount(group.members.length);
    const meta = group.virtual ? `${group.members.length} 人 · 未分入星座` : `${group.members.length} 人 · ${pairCount} 条关系`;
    const titleMax = Math.max(60, rect.w - 136);
    const title = fitText(group.name, titleMax, 16);
    const enter = isPrint ? '' : (state.mode === 'view' ? '查看 →' : '进入 →');
    const headerY = rect.y + 58;
    const linkAttrs = isPrint
      ? ''
      : ` data-action="enter-cluster" data-view-id="${esc(group.id)}" tabindex="0" role="button" aria-label="进入${esc(group.name)}"`;
    return `<g class="cluster-card${hasSelected ? ' has-selected' : ''}" data-cluster-id="${esc(group.id)}">` +
      `<rect x="${rect.x.toFixed(1)}" y="${rect.y.toFixed(1)}" width="${rect.w.toFixed(1)}" height="${rect.h.toFixed(1)}" rx="24" fill="rgba(10,16,32,0.42)" stroke="rgba(151,174,225,0.14)"/>` +
      `<ellipse class="nebula-soft" cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" rx="${rx.toFixed(1)}" ry="${ry.toFixed(1)}" style="--c:${color}"/>` +
      `<ellipse class="orbit-ring" cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" rx="${(rx * 0.94).toFixed(1)}" ry="${(ry * 0.94).toFixed(1)}" style="--c:${color}"/>` +
      `<g class="cluster-link"${linkAttrs}>` +
      `<rect x="${rect.x.toFixed(1)}" y="${rect.y.toFixed(1)}" width="${rect.w.toFixed(1)}" height="${(headerY - rect.y).toFixed(1)}" fill="transparent" pointer-events="all"/>` +
      svgUse(typeInfo(group.type).glyph, rect.x + 22, rect.y + 20, 17, color) +
      `<text class="cluster-name" x="${(rect.x + 50).toFixed(1)}" y="${(rect.y + 30).toFixed(1)}" font-size="16">${esc(title)}</text>` +
      `<text class="cluster-meta" x="${(rect.x + 50).toFixed(1)}" y="${(rect.y + 49).toFixed(1)}" font-size="11.2">${esc(meta)}</text>` +
      `<text class="cluster-enter" x="${(rect.x + rect.w - 18).toFixed(1)}" y="${(rect.y + 34).toFixed(1)}" text-anchor="end" font-size="11.2" style="--c:${color}">${enter}</text>` +
      `</g>` +
      `</g>`;
  }

  function identityThreadsSvg(positions) {
    if (positions.length < 2) return '';
    let out = '';
    for (let i = 1; i < positions.length; i += 1) {
      const a = positions[i - 1];
      const b = positions[i];
      const mx = (a.x + b.x) / 2;
      const my = (a.y + b.y) / 2;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dist = Math.hypot(dx, dy) || 1;
      const bend = Math.min(70, dist * 0.08);
      const cx = mx - (dy / dist) * bend;
      const cy = my + (dx / dist) * bend;
      out += `<path class="identity-thread" d="M ${a.x.toFixed(1)} ${a.y.toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${b.x.toFixed(1)} ${b.y.toFixed(1)}"/>`;
    }
    return out;
  }

  function isDenseGraph(views = null) {
    const peopleCount = state.data.people.length;
    const groupCount = state.data.constellations.length;
    const relationCount = state.data.relations.length;
    const visibleNodes = (views || []).reduce((sum, g) => sum + g.members.length, 0);
    return peopleCount >= 120 || groupCount >= 24 || relationCount >= 400 || visibleNodes >= 160;
  }

  function renderMap(options = {}) {
    const svg = $('#mapSvg');
    const allView = state.activeId === 'all';
    for (const star of $$('.star-node, .rel-label, .cluster-link', svg)) {
      star.setAttribute('tabindex', '-1');
    }
    const views = allView ? getGroupViews() : [getGroupView(state.activeId)].filter(Boolean);
    const dense = isDenseGraph(views);
    const selectedPerson = state.selectedPersonId ? personById(state.selectedPersonId) : null;
    const selectedId = selectedPerson ? selectedPerson.id : null;
    const coSet = new Set();
    if (selectedId) {
      for (const group of views) {
        if (!group.members.some((m) => m.personId === selectedId)) continue;
        for (const m of group.members) if (m.personId !== selectedId) coSet.add(m.personId);
      }
    }
    const rects = allView ? computeCardRects(views.length) : [];
    let clusters = '';
    let scenery = '';
    let edges = '';
    let labels = '';
    let nodes = '';
    const allPositions = [];
    let selectedInSingle = false;
    views.forEach((group, gi) => {
      const isAll = allView;
      const rect = isAll ? rects[gi] : { x: 0, y: 0, w: MAP_W, h: MAP_H };
      const inner = isAll
        ? { x: rect.x + 24, y: rect.y + 60, w: rect.w - 48, h: rect.h - 74 }
        : { x: 28, y: 16, w: MAP_W - 56, h: MAP_H - 32 };
      const groupHasSelected = !!selectedId && group.members.some((m) => m.personId === selectedId);
      if (!isAll && groupHasSelected) selectedInSingle = true;
      const ellipse = starEllipse(inner);
      const nodeScale = isAll ? (views.length === 1 ? 1.1 : views.length <= 4 ? 0.92 : 0.84) : 1.18;
      const nameSize = isAll ? (views.length === 1 ? 15 : 12.8) : 15.5;
      const codeSize = isAll ? (views.length === 1 ? 10 : 9.4) : 10.4;
      const labelFontSize = isAll ? 10 : 11;
      let labelMaxWidth = isAll ? Math.min(140, Math.max(96, rect.w * 0.32)) : (group.members.length > 30 ? 130 : group.members.length > 16 ? 160 : 190);
      if (isAll && views.length > 9) labelMaxWidth = Math.min(labelMaxWidth, 112);
      if (isAll) {
        clusters += buildClusterCard(group, rect, groupHasSelected);
      } else {
        scenery += `<ellipse class="nebula-soft" cx="${ellipse.cx.toFixed(1)}" cy="${ellipse.cy.toFixed(1)}" rx="${ellipse.rx.toFixed(1)}" ry="${ellipse.ry.toFixed(1)}" style="--c:${group.color}"/>` +
          `<ellipse class="orbit-ring" cx="${ellipse.cx.toFixed(1)}" cy="${ellipse.cy.toFixed(1)}" rx="${(ellipse.rx * 0.94).toFixed(1)}" ry="${(ellipse.ry * 0.94).toFixed(1)}" style="--c:${group.color}"/>`;
      }
      const focusId = groupHasSelected ? selectedId : null;
      const groupCo = groupHasSelected ? coSet : new Set();
      const linking = state.linking && state.linking.constellationId === group.id ? state.linking : null;
      const pulseId = groupHasSelected && state.pulsePersonId === selectedId ? selectedId : null;
      const parts = buildGroupParts(group, inner, {
        focusId,
        coSet: groupCo,
        linkSource: linking,
        pulseId,
        isPrint: false,
        nodeScale,
        nameSize,
        codeSize,
        labelMaxWidth,
        labelFontSize,
        dense,
      });
      edges += parts.edges;
      labels += parts.labels;
      nodes += parts.nodes;
      parts.stars.forEach((star) => {
        allPositions.push({ personId: star.personId, cid: group.id, x: star.x, y: star.y });
      });
    });
    const selectedPositions = selectedId
      ? allPositions.filter((p) => p.personId === selectedId)
      : [];
    const threads = allView ? identityThreadsSvg(selectedPositions) : '';
    const sceneFocused = !!selectedId && (allView || selectedInSingle);
    svg.setAttribute('viewBox', `0 0 ${MAP_W} ${MAP_H}`);
    svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
    svg.setAttribute('aria-label', allView ? '全部人物关系星图' : `${views[0] ? views[0].name : '人物'}星图`);
    svg.innerHTML = `<rect class="map-bg" x="-1000" y="-1000" width="${MAP_W + 2000}" height="${MAP_H + 2000}" fill="transparent"/>` +
      `<g class="scene${sceneFocused ? ' has-focus' : ''}" transform="${mapTransformString()}">` +
      `<g class="ambient">${ambientStarsSvg()}</g>` +
      scenery + clusters + threads +
      `<g class="edges">${edges}</g>` +
      `<g class="labels">${labels}</g>` +
      `<g class="nodes">${nodes}</g>` +
      `</g>`;
    state.lastPositions = allPositions;
    svg.classList.toggle('is-dense', dense);
    if (options.animate) {
      svg.classList.remove('map-animate');
      void svg.getBoundingClientRect();
      svg.classList.add('map-animate');
      clearTimeout(mapAnimateTimer);
      mapAnimateTimer = setTimeout(() => {
        svg.classList.remove('map-animate');
        mapAnimateTimer = null;
      }, 1050);
    } else {
      clearTimeout(mapAnimateTimer);
      mapAnimateTimer = null;
      svg.classList.remove('map-animate');
    }
    const hint = $('#mapHint');
    if (hint) {
      const denseNote = dense ? ' · 数据较多，已精简关系线与标签' : '';
      if (state.linking) hint.textContent = '依次点击两颗星完成连线 · 按 Esc 取消';
      else if (state.mode === 'edit') hint.textContent = `拖拽平移 · 滚轮缩放 · 点击星星编辑资料，或点关系标签修改${denseNote}`;
      else hint.textContent = `拖拽平移 · 滚轮缩放 · 点击星星查看资料${denseNote}`;
    }
    const svgNode = $('#mapSvg');
    if (svgNode) svgNode.classList.toggle('is-linking', !!state.linking);
  }

  /* =========================================================
     回退、提示与工具栏
     ========================================================= */
  function ensureActiveView() {
    if (state.activeId === 'all') return;
    if (state.activeId === UNGROUPED_ID) {
      if (getUngroupedPeople().length === 0) state.activeId = 'all';
      return;
    }
    if (!constellationById(state.activeId)) {
      state.activeId = 'all';
      state.linking = null;
    }
  }

  function goToView(viewId, options = {}) {
    let target = viewId;
    if (target === UNGROUPED_ID && getUngroupedPeople().length === 0) target = 'all';
    if (target !== 'all' && target !== UNGROUPED_ID && !constellationById(target)) target = 'all';
    const changed = state.activeId !== target;
    if (changed) {
      state.activeId = target;
      state.zoom = { scale: 1, tx: 0, ty: 0 };
      resetTimeline();
      if (state.linking && (target === 'all' || state.linking.constellationId !== target)) state.linking = null;
    }
    renderAll({ animate: changed ? false : !!options.animate });
  }

  function renderModeUI() {
    const edit = state.mode === 'edit';
    document.body.classList.toggle('mode-edit', edit);
    document.body.classList.toggle('mode-view', !edit);
    const modeView = $('#modeView');
    const modeEdit = $('#modeEdit');
    if (modeView) {
      modeView.classList.toggle('is-active', !edit);
      modeView.setAttribute('aria-pressed', String(!edit));
    }
    if (modeEdit) {
      modeEdit.classList.toggle('is-active', edit);
      modeEdit.setAttribute('aria-pressed', String(edit));
    }
    const newBtn = $('#btnNewConstellation');
    if (newBtn) newBtn.hidden = !edit;
  }

  function renderDemoBanner() {
    const banner = $('#demoBanner');
    if (!banner) return;
    banner.hidden = !(state.demoBannerVisible && state.data.meta.demo);
  }

  function renderSidebar() {
    const nav = $('#constellationNav');
    if (!nav) return;
    const groups = getGroupViews();
    const allActive = state.activeId === 'all';
    const total = state.data.people.length;
    let html = `<button class="nav-item${allActive ? ' is-active' : ''}" type="button" data-action="go-view" data-view-id="all" style="--c:var(--gold)" ${allActive ? 'aria-current="page"' : ''}>` +
      `<span class="nav-glyph">${icon('i-sparkle')}</span>` +
      `<span class="nav-main"><span class="nav-name">全部星图</span><span class="nav-sub">所有星座与关系</span></span>` +
      `<span class="nav-count">${total}</span>` +
      `</button>`;
    if (!groups.length) {
      html += `<div class="nav-divider"></div><div class="side-empty">还没有星座。<br>${state.mode === 'edit' ? '<button class="btn btn-soft btn-sm" type="button" data-action="new-constellation">' + icon('i-plus') + '新建星座</button>' : '切换到编辑模式后可以创建星座。'}</div>`;
    } else {
      html += `<div class="nav-divider"></div>`;
      for (const group of groups) {
        const glyph = group.virtual ? 'i-sparkle' : typeInfo(group.type).glyph;
        const sub = group.virtual ? '未分入星座' : `${typeInfo(group.type).name} · ${group.members.length} 人`;
        const active = state.activeId === group.id;
        html += `<button class="nav-item${active ? ' is-active' : ''}" type="button" data-action="go-view" data-view-id="${esc(group.id)}" style="--c:${group.color}" ${active ? 'aria-current="page"' : ''}>` +
          `<span class="nav-glyph">${icon(glyph)}</span>` +
          `<span class="nav-main"><span class="nav-name">${esc(group.name)}</span><span class="nav-sub">${esc(sub)}</span></span>` +
          `<span class="nav-count">${group.members.length}</span>` +
          `</button>`;
      }
    }
    nav.innerHTML = html;
  }

  let timelineTimer = null;

  function stopTimelinePlayback() {
    if (timelineTimer) clearInterval(timelineTimer);
    timelineTimer = null;
    state.timelinePlaying = false;
  }

  function resetTimeline() {
    stopTimelinePlayback();
    state.timelineDate = '';
    state.timelineAll = true;
  }

  function timelineBoundaries(groupId) {
    const dates = new Set();
    for (const r of explicitRelationsForGroup(groupId)) {
      if (r.startDate) dates.add(r.startDate);
      if (r.endDate) dates.add(r.endDate);
    }
    if (!dates.size) return [];
    dates.add(dateStamp());
    return [...dates].sort();
  }

  function timelineCurrentDate() {
    return state.timelineDate || dateStamp();
  }

  function renderTimelineBar() {
    const host = $('#timelineBar');
    if (!host) return;
    const group = state.activeId !== 'all' && state.activeId !== UNGROUPED_ID ? getGroupView(state.activeId) : null;
    const dated = group && !group.virtual ? explicitRelationsForGroup(group.id).filter((r) => r.startDate || r.endDate) : [];
    if (!group || !dated.length) {
      host.hidden = true;
      host.innerHTML = '';
      return;
    }
    const allRels = explicitRelationsForGroup(group.id);
    const bounds = timelineBoundaries(group.id);
    const effective = state.timelineAll ? '' : timelineCurrentDate();
    const active = effective ? allRels.filter((r) => relationIsActive(r, effective)) : allRels;
    let idx = 0;
    if (!state.timelineAll) {
      idx = bounds.indexOf(effective);
      if (idx < 0) {
        idx = bounds.findIndex((d) => d > effective);
        if (idx < 0) idx = bounds.length - 1;
      }
    } else {
      idx = bounds.length - 1;
    }
    const countText = state.timelineAll
      ? `全部时间 · ${allRels.length} 条显式关系`
      : `${effective} · 此时生效 ${active.length} / ${allRels.length} 条显式关系`;
    host.hidden = false;
    host.innerHTML = `<div class="timeline-head"><div class="timeline-title"><span class="eyebrow">STAR TIMELINE</span><b>星座时间轴</b></div><span class="timeline-count">${esc(countText)}</span></div>` +
      `<div class="timeline-controls">` +
      `<button class="tiny-btn" type="button" data-action="timeline-step" data-dir="-1" aria-label="上一个时间点">‹</button>` +
      `<input class="timeline-range" id="timelineRange" type="range" min="0" max="${Math.max(0, bounds.length - 1)}" step="1" value="${idx}" aria-label="时间轴节点">` +
      `<button class="tiny-btn" type="button" data-action="timeline-step" data-dir="1" aria-label="下一个时间点">›</button>` +
      `<input class="timeline-date" id="timelineDate" type="date" value="${esc(effective)}" aria-label="时间轴日期">` +
      `<button class="btn btn-soft btn-sm" type="button" data-action="timeline-today">今天</button>` +
      `<button class="btn btn-soft btn-sm" type="button" data-action="timeline-toggle">${state.timelinePlaying ? '❚❚ 暂停' : '▶ 播放'}</button>` +
      `<button class="btn btn-soft btn-sm${state.timelineAll ? ' is-active' : ''}" type="button" data-action="timeline-all">全部时间</button>` +
      `</div>`;
  }

  function setTimelineDate(date) {
    state.timelineAll = false;
    state.timelineDate = relationDateValue(date) || dateStamp();
    stopTimelinePlayback();
    renderAll({ animate: false });
  }

  function stepTimeline(direction) {
    const group = getGroupView(state.activeId);
    const bounds = group ? timelineBoundaries(group.id) : [];
    if (!bounds.length) return;
    stopTimelinePlayback();
    if (state.timelineAll) {
      state.timelineAll = false;
      state.timelineDate = direction > 0 ? bounds[0] : bounds[bounds.length - 1];
    } else {
      const current = timelineCurrentDate();
      let i = bounds.findIndex((d) => d > current);
      if (direction < 0) {
        let prev = -1;
        for (let j = 0; j < bounds.length; j += 1) if (bounds[j] < current) prev = j;
        i = prev;
      } else if (i < 0) {
        i = bounds.length - 1;
      }
      if (i < 0) i = 0;
      state.timelineDate = bounds[Math.min(bounds.length - 1, i)];
    }
    renderAll({ animate: false });
  }

  function toggleTimelinePlayback() {
    if (state.timelinePlaying) {
      stopTimelinePlayback();
      renderAll({ animate: false });
      return;
    }
    const group = state.activeId !== 'all' && state.activeId !== UNGROUPED_ID ? getGroupView(state.activeId) : null;
    const bounds = group ? timelineBoundaries(group.id) : [];
    if (bounds.length < 2) {
      toast('至少需要在关系中填写一个生效或失效日期，时间轴才有可回放的节点。', 'info', 3600);
      return;
    }
    state.timelineAll = false;
    let idx = bounds.findIndex((d) => d >= timelineCurrentDate());
    if (idx < 0 || idx >= bounds.length - 1) idx = 0;
    state.timelineDate = bounds[idx];
    state.timelinePlaying = true;
    renderAll({ animate: false });
    timelineTimer = setInterval(() => {
      const bs = timelineBoundaries(state.activeId);
      const i = bs.indexOf(state.timelineDate);
      if (i < 0 || i >= bs.length - 1) {
        stopTimelinePlayback();
        renderAll({ animate: false });
        return;
      }
      state.timelineDate = bs[i + 1];
      renderAll({ animate: false });
    }, 900);
  }

  function renderStageHead() {
    const head = $('#stageHead');
    if (!head) return;
    const active = state.activeId;
    const isAll = active === 'all';
    const group = isAll ? null : getGroupView(active);
    let crumb = '';
    let title = '全部星图';
    let sub = '';
    let actions = '';
    if (isAll) {
      crumb = `<span class="crumb-type" style="--c:var(--gold)"><span class="crumb-dot"></span>星图总览</span>`;
      const ungrouped = getUngroupedPeople().length;
      sub = `共 <b>${state.data.people.length}</b> 位人物<span class="sub-dot">·</span><b>${state.data.constellations.length}</b> 个星座` +
        (ungrouped ? `<span class="sub-dot">·</span><b>${ungrouped}</b> 位散星` : '') +
        `<span class="sub-dot">·</span><b>${totalRelationCount()}</b> 条星座内关系`;
    } else if (group) {
      const typeName = group.virtual ? '散星' : typeInfo(group.type).name;
      crumb = `<button class="crumb-link" type="button" data-action="go-all">${icon('i-arrow-left')}全部星图</button><span class="crumb-sep">/</span>` +
        `<span class="crumb-type" style="--c:${group.color}"><span class="crumb-dot"></span>${esc(typeName)}</span>`;
      title = group.name;
      if (group.virtual) {
        sub = `<b>${group.members.length}</b> 位人物<span class="sub-dot">·</span>未分入任何星座`;
      } else {
        sub = `<b>${group.members.length}</b> 位成员<span class="sub-dot">·</span><b>${groupPairCount(group.members.length)}</b> 条关系<span class="sub-dot">·</span>默认关系「${esc(group.defaultRelation || '成员')}」`;
      }
    }
    const exportButtons = group && !group.virtual
      ? `<button class="btn btn-soft" type="button" data-action="export-svg" title="导出当前星座为 SVG 星图">${icon('i-download')}SVG</button>` +
        `<button class="btn btn-soft" type="button" data-action="export-png" title="导出当前星座为 PNG 星图">${icon('i-download')}PNG</button>`
      : '';
    if (state.mode === 'view') {
      actions = exportButtons + `<span class="view-badge">${icon('i-eye')}查看模式 · 只读</span>`;
    } else if (isAll) {
      actions = `<button class="btn btn-soft" type="button" data-action="new-constellation">${icon('i-plus')}新建星座</button>` +
        `<button class="btn btn-primary" type="button" data-action="add-person">${icon('i-plus')}添加人物</button>`;
    } else if (group) {
      actions = (group.virtual ? '' : `<button class="btn btn-soft" type="button" data-action="edit-constellation" data-cid="${esc(group.id)}">${icon('i-sliders')}编辑星座</button>`) +
        `<button class="btn btn-primary" type="button" data-action="add-person">${icon('i-plus')}添加人物</button>` +
        exportButtons;
    }
    head.innerHTML = `<div class="stage-head-left">` +
      `<div class="stage-crumb">${crumb}</div>` +
      `<h1 class="stage-title">${esc(title)}</h1>` +
      `<p class="stage-sub">${sub}</p>` +
      `</div>` +
      `<div class="stage-actions">${actions}</div>`;
  }

  function emptyCardHtml(spec) {
    const actions = (spec.actions || []).map((a) => `<button class="btn ${a.style || 'btn-soft'}" type="button" data-action="${a.action}"${a.cid ? ` data-cid="${esc(a.cid)}"` : ''}>${a.icon ? icon(a.icon) : ''}${esc(a.label)}</button>`).join('');
    return `<div class="empty-card">` +
      `<div class="empty-orb">${icon(spec.icon || 'i-sparkle')}</div>` +
      `<h2 class="empty-title">${esc(spec.title)}</h2>` +
      `<p class="empty-text">${esc(spec.text)}</p>` +
      `<div class="empty-actions">${actions}</div>` +
      (spec.note ? `<p class="empty-note">${spec.note}</p>` : '') +
      `</div>`;
  }

  function renderEmptyState() {
    const wrap = $('#emptyState');
    if (!wrap) return;
    let spec = null;
    const isAll = state.activeId === 'all';
    const edit = state.mode === 'edit';
    if (isAll) {
      if (state.data.people.length === 0) {
        spec = {
          icon: 'i-sparkle',
          title: state.data.constellations.length ? '星座已经就位，还没有人物' : '这片星空还空着',
          text: '每个人是一颗星。先创建宿舍、班级或者其他星座，再把人物放进不同的星空里；同一个人也可以同时出现在多个星座。',
          actions: edit
            ? [
                { action: 'add-person', label: '添加人物', style: 'btn-primary', icon: 'i-plus' },
                { action: 'new-constellation', label: '新建星座', style: 'btn-soft', icon: 'i-plus' },
                { action: 'load-demo', label: '载入示例星图', style: 'btn-ghost', icon: 'i-sparkle' },
              ]
            : [{ action: 'switch-edit', label: '切换到编辑模式', style: 'btn-soft', icon: 'i-pen' }],
          note: edit ? '也可以先在「数据」里导入 JSON 或 CSV，一次性把很多人放进星空。' : '当前为只读查看模式。',
        };
      }
    } else {
      const group = getGroupView(state.activeId);
      if (group && group.members.length === 0) {
        spec = {
          icon: group.virtual ? 'i-sparkle' : typeInfo(group.type).glyph,
          title: group.virtual ? '散星里暂时没有人物' : '这个星座还没有成员',
          text: group.virtual ? '所有人物都已经属于至少一个星座。' : '把人物加入这个星座后，星座内的成员会自动形成默认的情境关系，你还可以补充更具体的关系。',
          actions: edit
            ? [
                { action: 'add-person', label: '添加人物', style: 'btn-primary', icon: 'i-plus' },
                { action: 'go-all', label: '返回全部星图', style: 'btn-ghost', icon: 'i-arrow-left' },
              ]
            : [
                { action: 'switch-edit', label: '切换到编辑模式', style: 'btn-soft', icon: 'i-pen' },
                { action: 'go-all', label: '返回全部星图', style: 'btn-ghost', icon: 'i-arrow-left' },
              ],
        };
      }
    }
    wrap.hidden = !spec;
    wrap.innerHTML = spec ? emptyCardHtml(spec) : '';
  }

  function renderLinkBanner() {
    const el = $('#linkBanner');
    if (!el) return;
    if (!state.linking) {
      el.hidden = true;
      el.innerHTML = '';
      return;
    }
    const c = constellationById(state.linking.constellationId);
    const p = personById(state.linking.fromId);
    if (!c || !p) {
      state.linking = null;
      el.hidden = true;
      el.innerHTML = '';
      return;
    }
    el.hidden = false;
    el.innerHTML = `<span class="link-banner-dot"></span><span class="link-banner-text">在 <b>${esc(c.name)}</b> 中：从 <b>${esc(p.name)}</b> 出发，点击另一颗星建立关系</span>` +
      `<button class="link-banner-cancel" type="button" data-action="cancel-link">取消 · Esc</button>`;
  }

  /* =========================================================
     搜索
     ========================================================= */
  function searchMatches(query) {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const scored = [];
    state.data.people.forEach((p, index) => {
      const name = p.name.toLowerCase();
      const code = p.code.toLowerCase();
      let score = 99;
      if (name === q || code === q) score = 0;
      else if (name.startsWith(q) || code.startsWith(q)) score = 1;
      else if (name.includes(q) || code.includes(q)) score = 2;
      if (score < 99) scored.push({ person: p, score, index });
    });
    scored.sort((a, b) => a.score - b.score || a.index - b.index);
    return scored.map((s) => s.person);
  }

  function highlightMatch(text, query) {
    const s = String(text ?? '');
    const q = String(query ?? '').trim();
    if (!q) return esc(s);
    const idx = s.toLowerCase().indexOf(q.toLowerCase());
    if (idx < 0) return esc(s);
    return `${esc(s.slice(0, idx))}<mark>${esc(s.slice(idx, idx + q.length))}</mark>${esc(s.slice(idx + q.length))}`;
  }

  function renderSearchPanel() {
    const input = $('#searchInput');
    const panel = $('#searchPanel');
    const clear = $('#searchClear');
    if (!input || !panel) return;
    const raw = input.value;
    const query = raw.trim();
    state.searchQuery = query;
    if (clear) clear.hidden = !raw;
    input.setAttribute('aria-expanded', String(state.searchOpen && !!query));
    if (!state.searchOpen || !query) {
      panel.hidden = true;
      panel.innerHTML = '';
      return;
    }
    const matches = searchMatches(query);
    if (state.searchIndex >= matches.length) state.searchIndex = 0;
    let html = `<div class="search-panel-head"><span>${matches.length ? `找到 ${matches.length} 颗星` : '搜索结果'}</span><span>↑ ↓ 选择 · Enter 定位</span></div>`;
    if (!matches.length) {
      html += `<div class="search-empty"><b>没有找到匹配的星</b>换一个姓名或编号试试。</div>`;
    } else {
      html += matches.map((p, i) => {
        const mem = getMemberships(p.id);
        const color = personColor(p.id);
        const groupBits = mem.slice(0, 3).map(({ constellation: c }) => `<span class="result-dot" style="--c:${c.color}"></span><span class="result-gname">${esc(c.name)}</span>`).join('');
        const extra = mem.length > 3 ? `<span class="result-gname">+${mem.length - 3}</span>` : '';
        const active = i === state.searchIndex;
        return `<button class="search-result${active ? ' is-active' : ''}" type="button" role="option" aria-selected="${active}" data-action="search-result" data-index="${i}" style="--c:${color}">` +
          `<span class="result-star">${icon('i-sparkle')}</span>` +
          `<span class="result-main">` +
          `<span class="result-name">${highlightMatch(p.name, query)}</span>` +
          `<span class="result-meta">编号 ${highlightMatch(p.code, query)}${p.role ? ` · ${esc(p.role)}` : ''}${p.birthDate ? ` · ${esc(birthDateText(p.birthDate))}` : ''}</span>` +
          `</span>` +
          `<span class="result-groups">${groupBits || '<span class="result-gname">散星</span>'}${extra}</span>` +
          `</button>`;
      }).join('');
    }
    panel.innerHTML = html;
    panel.hidden = false;
  }

  function clearSearch() {
    const input = $('#searchInput');
    if (input) input.value = '';
    state.searchQuery = '';
    state.searchOpen = false;
    state.searchIndex = 0;
    renderSearchPanel();
  }

  function locatePerson(personId) {
    const person = personById(personId);
    if (!person) return;
    const memberships = getMemberships(personId);
    let target = state.activeId;
    if (state.activeId === 'all') {
      state.zoom = { scale: 1, tx: 0, ty: 0 };
    } else if (state.activeId === UNGROUPED_ID) {
      if (memberships.length) {
        target = memberships[0].constellation.id;
        state.zoom = { scale: 1, tx: 0, ty: 0 };
      }
    } else {
      const c = constellationById(state.activeId);
      if (!c || !c.members.some((m) => m.personId === personId)) {
        target = memberships.length ? memberships[0].constellation.id : UNGROUPED_ID;
        state.zoom = { scale: 1, tx: 0, ty: 0 };
      }
    }
    const viewChanged = state.activeId !== target;
    state.activeId = target;
    if (viewChanged) resetTimeline();
    state.selectedPersonId = personId;
    if (target === 'all') state.selectedContextId = memberships.length ? memberships[0].constellation.id : UNGROUPED_ID;
    else state.selectedContextId = target;
    state.pulsePersonId = personId;
    clearTimeout(pulseTimer);
    pulseTimer = setTimeout(() => { state.pulsePersonId = null; }, 1900);
    state.searchOpen = false;
    state.searchIndex = 0;
    const input = $('#searchInput');
    if (input) input.value = '';
    renderAll({ animate: false });
    if (target !== 'all') centerOnPerson(personId);
    const inspector = $('#inspector');
    if (inspector) inspector.scrollTop = 0;
  }

  function selectPerson(personId, contextId = null) {
    const person = personById(personId);
    if (!person) return;
    const memberships = getMemberships(personId);
    let context = contextId;
    if (context === null) {
      if (memberships.some((m) => m.constellation.id === state.activeId)) context = state.activeId;
      else context = memberships.length ? memberships[0].constellation.id : UNGROUPED_ID;
    }
    if (context !== UNGROUPED_ID && !memberships.some((m) => m.constellation.id === context)) {
      context = memberships.length ? memberships[0].constellation.id : UNGROUPED_ID;
    }
    if (context === UNGROUPED_ID && memberships.length) context = memberships[0].constellation.id;
    state.selectedPersonId = personId;
    state.selectedContextId = context;
    state.pulsePersonId = personId;
    clearTimeout(pulseTimer);
    pulseTimer = setTimeout(() => { state.pulsePersonId = null; }, 1800);
    renderAll({ animate: false });
    const inspector = $('#inspector');
    if (inspector) inspector.scrollTop = 0;
  }

  function clearSelection() {
    state.selectedPersonId = null;
    state.selectedContextId = null;
    renderAll({ animate: false });
    const inspector = $('#inspector');
    if (inspector) inspector.scrollTop = 0;
  }

  function cancelLinking() {
    if (!state.linking) return;
    state.linking = null;
    renderAll({ animate: false });
  }

  /* =========================================================
     右侧检查器
     ========================================================= */
  function backupNoticeHtml() {
    const b = backupStatusInfo();
    return `<button class="backup-notice${b.stale ? ' is-warn' : ''}" type="button" data-action="open-data">` +
      icon(b.stale ? 'i-lock' : 'i-check') +
      `<span class="backup-notice-main"><b>${b.stale ? '该做一次离线备份了' : '本机已有备份保护'}</b><small>${esc(b.text)}</small></span>` +
      `<span class="backup-notice-go">数据 →</span>` +
      `</button>`;
  }

  function relationshipInsights() {
    const people = state.data.people;
    const memberCounts = new Map();
    for (const g of getGroupViews()) {
      for (const m of g.members) memberCounts.set(m.personId, (memberCounts.get(m.personId) || 0) + 1);
    }
    const explicitCounts = new Map();
    for (const r of state.data.relations) {
      explicitCounts.set(r.fromId, (explicitCounts.get(r.fromId) || 0) + 1);
      explicitCounts.set(r.toId, (explicitCounts.get(r.toId) || 0) + 1);
    }
    const multi = [];
    const active = [];
    const isolated = [];
    for (const person of people) {
      const memberships = getMemberships(person.id);
      const explicit = explicitCounts.get(person.id) || 0;
      if (memberships.length >= 2) multi.push({ person, memberships, explicit });
      if (explicit > 0) active.push({ person, count: explicit, memberships });
      if (memberships.length <= 1 && explicit === 0) isolated.push({ person, memberships });
    }
    multi.sort((a, b) => b.memberships.length - a.memberships.length || b.explicit - a.explicit || a.person.name.localeCompare(b.person.name));
    active.sort((a, b) => b.count - a.count || a.person.name.localeCompare(b.person.name));
    isolated.sort((a, b) => a.memberships.length - b.memberships.length || a.person.name.localeCompare(b.person.name));
    return { multi, active, isolated };
  }

  function insightRowsHtml(items, metaFn, limit = 4) {
    return items.slice(0, limit).map(({ person }) =>
      `<button class="insight-row" type="button" data-action="select-person" data-person-id="${esc(person.id)}" style="--c:${personColor(person.id)}">` +
      `<span class="insight-dot"></span><span class="insight-name">${esc(person.name)}</span><span class="insight-code">${esc(person.code)}</span>` +
      `<span class="insight-meta">${esc(metaFn(person))}</span>` +
      `</button>`
    ).join('');
  }

  function insightSectionHtml(insights) {
    const multiRows = insightRowsHtml(insights.multi, (p) => {
      const ms = getMemberships(p.id);
      return `${ms.length} 个星座 · ${ms.slice(0, 2).map((x) => x.constellation.name).join('、')}${ms.length > 2 ? '…' : ''}`;
    });
    const activeRows = insightRowsHtml(insights.active.map((x) => ({ person: x.person })), (p) => {
      const count = state.data.relations.filter((r) => r.fromId === p.id || r.toId === p.id).length;
      return `${count} 条显式关系`;
    }, 3);
    const isolatedRows = insightRowsHtml(insights.isolated, (p) => {
      const ms = getMemberships(p.id);
      return ms.length ? `仅在「${ms[0].constellation.name}」` : '尚未加入星座';
    }, 3);
    const more = (list, limit, unit = '位') => list.length > limit ? `<span class="insight-more">另有 ${list.length - limit} ${unit}未列出</span>` : '';
    const groups = [];
    if (insights.multi.length) groups.push(`<div class="insight-group"><div class="insight-group-head"><b>跨星座桥接</b><span>同时出现在多个星座的人</span></div><div class="insight-list">${multiRows}</div>${more(insights.multi, 4)}</div>`);
    if (insights.active.length) groups.push(`<div class="insight-group"><div class="insight-group-head"><b>显式关系最多</b><span>被你单独标注的关系数</span></div><div class="insight-list">${activeRows}</div>${more(insights.active, 3)}</div>`);
    if (insights.isolated.length) groups.push(`<div class="insight-group"><div class="insight-group-head"><b>可能是孤星</b><span>只在 1 个星座且没有显式关系</span></div><div class="insight-list">${isolatedRows}</div>${more(insights.isolated, 3)}</div>`);
    return `<section class="inspector-section insight-section">` +
      `<div class="section-head"><h3 class="section-title">关系洞察</h3><span class="section-note">本机即时计算</span></div>` +
      `<div class="insight-stats">` +
      `<div><b>${insights.multi.length}</b><span>跨星座人物</span></div>` +
      `<div><b>${insights.active.length}</b><span>有显式关系</span></div>` +
      `<div><b>${insights.isolated.length}</b><span>较少连接</span></div>` +
      `</div>` +
      (groups.length ? groups.join('') : `<p class="section-empty">数据还不多，添加几个人和星座后，这里会自动发现跨星座成员和连接关系。</p>`) +
      `<p class="inspector-tip"><b>怎么读：</b>「跨星座桥接」是连接不同圈子的关键人物；「显式关系最多」代表你标注最多的关系；「孤星」只是提示，不代表不重要。</p>` +
      `</section>`;
  }

  function renderOverviewInspector() {
    const groups = getGroupViews();
    const groupRows = groups.map((g) => {
      const glyph = g.virtual ? 'sparkle' : typeInfo(g.type).glyph;
      const typeLabel = g.virtual ? '散星' : typeInfo(g.type).name;
      const count = g.members.length;
      const rels = g.virtual ? '未分入星座' : `${groupPairCount(count)} 条关系`;
      return `<button class="member-row" type="button" data-action="go-view" data-view-id="${esc(g.id)}" style="--c:${g.color}">` +
        `<span class="member-dot"></span>` +
        `<span class="member-main"><span class="member-name">${esc(g.name)}</span><span class="member-sub">${esc(typeLabel)} · ${count} 人 · ${esc(rels)}</span></span>` +
        `<span class="member-role">${count} 人</span>` +
        `</button>`;
    }).join('');
    const people = state.data.people;
    const limit = 80;
    const peopleRows = people.slice(0, limit).map((p) => {
      const n = getMemberships(p.id).length;
      return `<button class="index-row" type="button" data-action="select-person" data-person-id="${esc(p.id)}">` +
        `<span class="index-code">${esc(p.code)}</span>` +
        `<span class="index-name">${esc(p.name)}</span>` +
        `<span class="index-count">${n ? `${n} 星座` : '散星'}</span>` +
        `</button>`;
    }).join('');
    const more = people.length > limit ? `<div class="section-empty">还有 ${people.length - limit} 位人物未列出，请用顶部搜索按姓名或编号查找。</div>` : '';
    const insights = relationshipInsights();
    return `<div class="overview">` +
      `<div class="inspector-head">` +
      `<div><div class="eyebrow">STAR ATLAS</div><h2>关系星图</h2><p>点击一颗星，查看或编辑这个人的资料与关系。</p></div>` +
      `</div>` +
      `<div class="overview-hero">` +
      `<div class="overview-hero-title">${icon('i-sparkle')}让每段关系都有迹可循</div>` +
      `<p class="overview-hero-text">同一位人物可以同时出现在宿舍、班级和更多星座中。星座成员之间会自动形成情境关系；你补充的显式关系，只在对应的星座里生效。</p>` +
      `</div>` +
      `<div class="stat-grid">` +
      `<div class="stat-card"><div class="stat-value">${people.length}</div><div class="stat-label">人物</div></div>` +
      `<div class="stat-card"><div class="stat-value">${state.data.constellations.length}</div><div class="stat-label">星座</div></div>` +
      `<div class="stat-card"><div class="stat-value">${totalRelationCount()}</div><div class="stat-label">星座内关系</div></div>` +
      `</div>` +
      backupNoticeHtml() +
      (people.length ? insightSectionHtml(insights) : '') +
      `<section class="inspector-section">` +
      `<div class="section-head"><h3 class="section-title">星座</h3><span class="section-note">${groups.length} 个</span></div>` +
      (groupRows ? `<div class="member-list">${groupRows}</div>` : `<div class="section-empty">还没有星座。在编辑模式下新建一个星座，就可以把人物放进同一片星空。</div>`) +
      `</section>` +
      `<section class="inspector-section">` +
      `<div class="section-head"><h3 class="section-title">人物索引</h3><span class="section-note">${people.length} 位</span></div>` +
      (peopleRows ? `<div class="index-list">${peopleRows}</div>${more}` : `<div class="section-empty">还没有人物。在编辑模式下点击「添加人物」，或者到「数据」里批量导入。</div>`) +
      `</section>` +
      `<p class="inspector-tip"><b>关系规则：</b>星座内所有成员自动视为「默认关系」，显式关系会覆盖默认关系。同一人物不同星座中的关系互不影响。</p>` +
      `</div>`;
  }

  function memberHeroChips(person) {
    const memberships = getMemberships(person.id);
    if (!memberships.length) return `<span class="group-chip" style="--c:#9aa7c7"><span class="chip-dot"></span>散星</span>`;
    return memberships.map(({ constellation: c, membership: m }) =>
      `<button class="group-chip group-chip-button" type="button" data-action="go-view" data-view-id="${esc(c.id)}" style="--c:${c.color}" title="进入「${esc(c.name)}」">` +
      `<span class="chip-dot"></span>${esc(c.name)}${m.role ? ` · ${esc(m.role)}` : ''}` +
      `</button>`
    ).join('');
  }

  function membershipSectionHtml(person) {
    const memberships = getMemberships(person.id);
    const edit = state.mode === 'edit';
    const note = edit ? `${memberships.length} 个星座 · 可同时属于多个` : `${memberships.length} 个星座 · 只读`;
    let body = '';
    if (memberships.length) body += `<div class="membership-list">`;
    if (memberships.length) {
      body += memberships.map(({ constellation: c, membership: m }) => {
        if (!edit) {
          return `<div class="membership-card" style="--c:${c.color}">` +
            `<div class="membership-card-name"><span class="chip-dot"></span><span>${esc(c.name)}</span>${m.role ? `<span class="membership-card-role">· ${esc(m.role)}</span>` : ''}</div>` +
            `<button class="link-btn" type="button" data-action="go-view" data-view-id="${esc(c.id)}">进入</button>` +
            `</div>`;
        }
        return `<div class="membership-row" style="--c:${c.color}">` +
          `<div class="membership-main">` +
          `<span class="chip-dot"></span>` +
          `<button class="membership-name membership-name-btn" type="button" data-action="go-view" data-view-id="${esc(c.id)}" title="进入「${esc(c.name)}」">${esc(c.name)}</button>` +
          `<input class="membership-role-input" data-membership-role="${esc(c.id)}" data-person-id="${esc(person.id)}" value="${esc(m.role)}" placeholder="在此星座的角色" aria-label="${esc(c.name)} 中的角色" maxlength="30">` +
          `</div>` +
          `<button class="membership-remove" type="button" data-action="remove-membership" data-cid="${esc(c.id)}" data-person-id="${esc(person.id)}" title="从该星座移除" aria-label="从「${esc(c.name)}」移除">${icon('i-x')}</button>` +
          `</div>`;
      }).join('');
    }
    if (memberships.length) body += `</div>`;
    if (!memberships.length) {
      body += `<div class="section-empty">${edit ? '还没有加入任何星座，当前作为「散星」存在。在下方选择一个星座加入。' : '还没有加入任何星座，当前作为「散星」存在。'}</div>`;
    }
    if (edit) {
      const available = state.data.constellations.filter((c) => !c.members.some((m) => m.personId === person.id));
      if (available.length) {
        body += `<div class="add-membership">` +
          `<select class="select-input" id="membershipAddSelect" aria-label="选择要加入的星座">` +
          `<option value="">加入另一个星座…</option>` +
          available.map((c) => `<option value="${esc(c.id)}">${esc(c.name)} · ${esc(typeInfo(c.type).name)}</option>`).join('') +
          `</select>` +
          `<button class="btn btn-soft btn-sm" type="button" data-action="add-membership" data-person-id="${esc(person.id)}">${icon('i-plus')}加入</button>` +
          `</div>`;
      } else if (state.data.constellations.length) {
        body += `<p class="field-hint">已加入全部星座。</p>`;
      } else {
        body += `<div class="add-membership"><button class="btn btn-soft btn-sm" type="button" data-action="new-constellation" data-person-id="${esc(person.id)}">${icon('i-plus')}新建星座</button></div>`;
      }
    }
    return `<section class="inspector-section">` +
      `<div class="section-head"><h3 class="section-title">所在星座</h3><span class="section-note">${note}</span></div>` +
      body +
      `</section>`;
  }

  function relationSectionHtml(person) {
    const memberships = getMemberships(person.id);
    const edit = state.mode === 'edit';
    const note = edit ? '仅在各星座内生效' : '只读';
    const canAdd = memberships.some(({ constellation: c }) => c.members.some((m) => m.personId !== person.id));
    let body = '';
    if (!memberships.length) {
      body = `<div class="section-empty">${edit ? '加入星座后，这里会显示同星座的情境关系和显式关系。' : '这个人目前是「散星」，还没有星座内关系。'}</div>`;
    } else {
      for (const { constellation: c } of memberships) {
        const others = c.members.filter((m) => m.personId !== person.id).map((m) => personById(m.personId)).filter(Boolean);
        const explicit = explicitRelationsForPerson(person.id, c.id);
        const peopleHtml = others.length
          ? `与 <b>${others.map((p) => esc(p.name)).join('、')}</b> 同属此星座，自动形成「${esc(c.defaultRelation || '成员')}」情境关系。`
          : '目前是此星座里唯一的人物，暂时没有同星座情境关系。';
        const explicitHtml = explicit.map((rel) => {
          const otherId = rel.fromId === person.id ? rel.toId : rel.fromId;
          const other = personById(otherId);
          if (!other) return '';
          return `<div class="relation-row" style="--c:${c.color}">` +
            `<div class="relation-main">` +
            `<div class="relation-line"><span class="relation-label">${esc(rel.label)}</span><span class="relation-with">与</span>` +
            `<button class="relation-person" type="button" data-action="select-person" data-person-id="${esc(other.id)}" data-cid="${esc(c.id)}">${esc(other.name)}</button>` +
            `</div>` +
            `<div class="relation-meta">${esc(c.name)} · 显式关系 · 强度 ${relationStrengthValue(rel.strength)} · ${esc(relationPeriodText(rel))}${relationIsActive(rel, timelineCurrentDate()) ? '' : ' · 当前未生效'}</div>` +
            `</div>` +
            (edit
              ? `<div class="relation-actions">` +
                `<button class="tiny-btn" type="button" data-action="edit-relation" data-relation-id="${esc(rel.id)}" title="编辑关系" aria-label="编辑与${esc(other.name)}的关系">${icon('i-pen')}</button>` +
                `<button class="tiny-btn tiny-btn-danger" type="button" data-action="delete-relation" data-relation-id="${esc(rel.id)}" title="删除关系" aria-label="删除与${esc(other.name)}的关系">${icon('i-trash')}</button>` +
                `</div>`
              : '') +
            `</div>`;
        }).join('');
        body += `<div class="relation-context">` +
          `<div class="context-block" style="--c:${c.color}">` +
          `<div class="context-head"><span class="context-group"><span class="chip-dot"></span>${esc(c.name)}</span><span class="context-label">${esc(c.defaultRelation || '成员')}</span></div>` +
          `<div class="context-people">${peopleHtml}</div>` +
          `</div>` +
          (explicitHtml ? `<div class="relation-list">${explicitHtml}</div>` : '') +
          `</div>`;
      }
      if (edit) {
        if (canAdd) {
          body += `<div class="section-foot"><button class="btn btn-soft btn-sm" type="button" data-action="create-relation" data-person-id="${esc(person.id)}">${icon('i-plus')}添加显式关系</button></div>`;
        } else {
          body += `<p class="field-hint" style="margin-top:8px;">关系建立在同一个星座的两个人之间；先让另一个人加入你的星座。</p>`;
        }
      }
    }
    return `<section class="inspector-section">` +
      `<div class="section-head"><h3 class="section-title">关系</h3><span class="section-note">${note}</span></div>` +
      body +
      `</section>`;
  }

  function renderPersonInspector(person) {
    const memberships = getMemberships(person.id);
    let context = state.selectedContextId;
    if (context !== UNGROUPED_ID && !memberships.some((m) => m.constellation.id === context)) {
      context = memberships.length ? memberships[0].constellation.id : UNGROUPED_ID;
    }
    if (context === UNGROUPED_ID && memberships.length) context = memberships[0].constellation.id;
    const color = personColor(person.id, context === UNGROUPED_ID ? null : (context || memberships[0]?.constellation.id || null));
    const edit = state.mode === 'edit';
    const heroChips = memberHeroChips(person);
    let profileHtml;
    if (edit) {
      profileHtml = `<div class="form-stack"><div class="form-grid">` +
        `<div class="field span-2"><label class="field-label" for="person-name">姓名 <em>*</em></label>` +
        `<input id="person-name" class="field-input" data-person-field="name" type="text" value="${esc(person.name)}" maxlength="60" placeholder="输入姓名" autocomplete="off">` +
        `<p class="field-error" data-error-for="name" hidden></p></div>` +
        `<div class="field"><label class="field-label" for="person-code">编号</label>` +
        `<input id="person-code" class="field-input" data-person-field="code" type="text" value="${esc(person.code)}" maxlength="24" placeholder="自动生成" autocomplete="off" spellcheck="false">` +
        `<p class="field-error" data-error-for="code" hidden></p></div>` +
        `<div class="field"><label class="field-label" for="person-birth">出生日期</label>` +
        `<input id="person-birth" class="field-input" data-person-field="birthDate" type="date" value="${esc(person.birthDate)}">` +
        `<div class="birth-extra" data-ref="birth-extra">${birthExtraHtml(person)}</div>` +
        `<p class="field-error" data-error-for="birthDate" hidden></p></div>` +
        `<div class="field span-2"><label class="field-label" for="person-role">职务</label>` +
        `<input id="person-role" class="field-input" data-person-field="role" type="text" value="${esc(person.role)}" maxlength="40" placeholder="比如：班长、寝室长、项目负责人" autocomplete="off">` +
        `<p class="field-error" data-error-for="role" hidden></p></div>` +
        `<div class="field span-2"><label class="field-label" for="person-personality">性格</label>` +
        `<textarea id="person-personality" class="field-textarea" data-person-field="personality" rows="2" maxlength="240" placeholder="比如：慢热、细心、爱操心">${esc(person.personality)}</textarea>` +
        `<p class="field-error" data-error-for="personality" hidden></p></div>` +
        `<div class="field span-2"><label class="field-label" for="person-notes">备注</label>` +
        `<textarea id="person-notes" class="field-textarea" data-person-field="notes" rows="3" maxlength="600" placeholder="其他想记下的事">${esc(person.notes)}</textarea>` +
        `<p class="field-error" data-error-for="notes" hidden></p></div>` +
        `</div></div>`;
    } else {
      const age = ageOf(person.birthDate);
      const birthText = person.birthDate ? `${birthDateText(person.birthDate)}${age !== null ? ` · ${age} 岁` : ''}` : '未填写';
      const kv = (label, value, extraClass = '') => `<div class="kv-row"><div class="kv-label">${label}</div><div class="kv-value${value ? '' : ' is-empty'}${extraClass ? ` ${extraClass}` : ''}">${esc(value || '尚未填写')}</div></div>`;
      profileHtml = `<div class="kv-list">` +
        kv('编号', person.code) +
        kv('出生日期', birthText) +
        kv('职务', person.role) +
        kv('性格', person.personality) +
        kv('备注', person.notes, person.notes ? 'notes-value' : '') +
        `</div>`;
    }
    const actions = [];
    if (edit) actions.push(`<button class="btn btn-primary" type="button" data-action="start-link" data-person-id="${esc(person.id)}">${icon('i-link')}建立关系</button>`);
    actions.push(`<button class="btn btn-soft" type="button" data-action="export-person" data-person-id="${esc(person.id)}">${icon('i-download')}导出此星</button>`);
    if (edit) actions.push(`<button class="btn btn-danger" type="button" data-action="delete-person" data-person-id="${esc(person.id)}">${icon('i-trash')}删除人物</button>`);
    return `<div class="person-view" style="--c:${color}">` +
      `<div class="person-hero">` +
      `<span class="hero-orb">${icon('i-sparkle')}</span>` +
      `<div class="hero-copy">` +
      `<div class="hero-name-row"><h2 class="hero-name" data-ref="hero-name">${esc(person.name)}</h2><span class="code-chip" data-ref="hero-code">${esc(person.code)}</span></div>` +
      `<p class="hero-role" data-ref="hero-role">${esc(person.role || '尚未填写职务')}</p>` +
      `<div class="hero-chips">${heroChips}</div>` +
      `</div>` +
      `<button class="icon-btn person-close" type="button" data-action="close-person" title="关闭人物资料" aria-label="关闭人物资料">${icon('i-x')}</button>` +
      `</div>` +
      `<div class="person-actions">${actions.join('')}${edit ? '<span class="autosave-note"><i></i>改动实时保存</span>' : ''}</div>` +
      `<section class="inspector-section">` +
      `<div class="section-head"><h3 class="section-title">资料</h3><span class="section-note">${edit ? '直接修改，星图实时更新' : '只读查看'}</span></div>` +
      profileHtml +
      `</section>` +
      membershipSectionHtml(person) +
      relationSectionHtml(person) +
      `<p class="inspector-tip"><b>关系规则：</b>同一人物在不同星座中可以拥有不同的关系；在某个星座里建立的关系，不会串到其他星座。</p>` +
      `</div>`;
  }

  function renderInspector() {
    const inspector = $('#inspector');
    if (!inspector) return;
    const person = state.selectedPersonId ? personById(state.selectedPersonId) : null;
    if (state.selectedPersonId && !person) {
      state.selectedPersonId = null;
      state.selectedContextId = null;
    }
    if (person) inspector.innerHTML = renderPersonInspector(person);
    else inspector.innerHTML = renderOverviewInspector();
  }

  /* =========================================================
     实时更新与整体刷新
     ========================================================= */
  function setPersonFieldError(field, message) {
    const el = $(`[data-error-for="${field}"]`, $('#inspector') || document);
    const input = $(`[data-person-field="${field}"]`, $('#inspector') || document);
    if (el) {
      el.textContent = message || '';
      el.hidden = !message;
    }
    if (input) {
      input.classList.toggle('is-invalid', !!message);
      if (message) input.setAttribute('aria-invalid', 'true');
      else input.removeAttribute('aria-invalid');
    }
  }
  function updateHeroRef(ref, value) {
    const el = $(`[data-ref="${ref}"]`, $('#inspector') || document);
    if (el) el.textContent = value;
  }
  function liveUpdatePersonField(input) {
    if (!input) return;
    const field = input.getAttribute('data-person-field');
    const person = state.selectedPersonId ? personById(state.selectedPersonId) : null;
    if (!field || !person) return;
    let value = input.value;
    if (field === 'name' || field === 'code' || field === 'role') value = value.trim();
    if (field === 'name') {
      if (!value) {
        setPersonFieldError('name', '姓名不能为空');
        return;
      }
      setPersonFieldError('name', '');
      person.name = value;
      updateHeroRef('hero-name', value);
    } else if (field === 'code') {
      if (!value) {
        setPersonFieldError('code', '编号不能为空');
        return;
      }
      const duplicate = state.data.people.some((p) => p.id !== person.id && p.code.trim().toLowerCase() === value.toLowerCase());
      if (duplicate) {
        setPersonFieldError('code', '这个编号已经被其他人物使用');
        return;
      }
      setPersonFieldError('code', '');
      person.code = value;
      updateHeroRef('hero-code', value);
    } else if (field === 'role') {
      person.role = value;
      updateHeroRef('hero-role', value || '尚未填写职务');
    } else if (field === 'birthDate') {
      person.birthDate = value;
      setPersonFieldError('birthDate', '');
      const extra = $('[data-ref="birth-extra"]', $('#inspector') || document);
      if (extra) extra.innerHTML = birthExtraHtml(person);
    } else if (field === 'personality') {
      person.personality = value.trim();
    } else if (field === 'notes') {
      person.notes = value.trim();
    } else {
      return;
    }
    markStarted();
    persistData();
    renderMap({ animate: false });
    if (state.searchOpen) renderSearchPanel();
  }
  function finalizePersonField(input) {
    if (!input) return;
    const field = input.getAttribute('data-person-field');
    const person = state.selectedPersonId ? personById(state.selectedPersonId) : null;
    if (!field || !person) return;
    if (field === 'name' || field === 'code') {
      input.value = person[field];
      setPersonFieldError(field, '');
    }
  }

  function renderAll(options = {}) {
    ensureActiveView();
    if (state.mode !== 'edit') state.linking = null;
    renderModeUI();
    renderDemoBanner();
    renderSidebar();
    renderStageHead();
    renderTimelineBar();
    renderMap({ animate: !!options.animate });
    renderEmptyState();
    renderLinkBanner();
    renderInspector();
    renderSearchPanel();
  }

  /* =========================================================
     轻提示与弹窗基础
     ========================================================= */
  let modalReturnFocus = null;

  function toast(message, type = 'info', duration = 3200) {
    const root = $('#toastRoot');
    if (!root) return;
    const iconName = type === 'success' ? 'i-check' : type === 'warn' ? 'i-lock' : type === 'error' ? 'i-x' : 'i-sparkle';
    const el = document.createElement('div');
    el.className = `toast${type === 'info' ? '' : ` toast-${type}`}`;
    el.innerHTML = `${icon(iconName, 'toast-icon')}<span>${esc(message)}</span>`;
    root.appendChild(el);
    while (root.children.length > 4) root.firstElementChild.remove();
    setTimeout(() => el.classList.add('is-leaving'), Math.max(800, duration));
    setTimeout(() => el.remove(), Math.max(800, duration) + 260);
  }

  function openModal(modal) {
    if (!state.modal) modalReturnFocus = document.activeElement;
    state.modal = modal;
    document.body.classList.add('modal-open');
    renderModal();
    setTimeout(() => {
      const target = $('#modalRoot [data-autofocus]') ||
        $('#modalRoot .modal-body input:not([type="hidden"]):not([type="file"]), #modalRoot .modal-body select, #modalRoot .modal-body textarea') ||
        $('#modalRoot .modal-foot button, #modalRoot .modal-head button');
      if (target && document.body.contains(target)) target.focus();
    }, 30);
  }

  function closeModal() {
    const root = $('#modalRoot');
    if (root) root.innerHTML = '';
    document.body.classList.remove('modal-open');
    state.modal = null;
    const back = modalReturnFocus;
    modalReturnFocus = null;
    if (back && document.body.contains(back)) {
      setTimeout(() => {
        try { back.focus(); } catch (err) { /* ignore */ }
      }, 0);
    }
  }

  function modalChrome({ eyebrow = '', title = '', subtitle = '', body = '', foot = '', size = 'modal-md' }) {
    return `<div class="modal-overlay" data-modal-overlay>` +
      `<div class="modal ${size}" role="dialog" aria-modal="true" aria-labelledby="modalTitle">` +
      `<div class="modal-head">` +
      `<div>${eyebrow ? `<div class="eyebrow">${esc(eyebrow)}</div>` : ''}<h2 id="modalTitle">${title}</h2>${subtitle ? `<p>${subtitle}</p>` : ''}</div>` +
      `<button class="icon-btn" type="button" data-action="close-modal" title="关闭" aria-label="关闭">${icon('i-x')}</button>` +
      `</div>` +
      `<div class="modal-body">${body}</div>` +
      (foot ? `<div class="modal-foot">${foot}</div>` : '') +
      `</div>` +
      `</div>`;
  }

  function modalError(message) {
    if (state.modal) state.modal.error = message || '';
    const el = $('#modalRoot [data-modal-error]');
    if (el) {
      el.textContent = message || '';
      el.hidden = !message;
    }
    const body = $('#modalRoot .modal-body');
    if (body) body.scrollTop = 0;
  }

  function confirmModal({ title, text, detail = '', confirmLabel = '确认', cancelLabel = '取消', eyebrow = '请确认', danger = false, onConfirm }) {
    openModal({
      type: 'confirm',
      eyebrow,
      title,
      text,
      detail,
      confirmLabel,
      cancelLabel,
      danger,
      onConfirm,
    });
  }

  function renderConfirmModal() {
    const m = state.modal;
    const body = `<div class="confirm-body">` +
      `<p>${esc(m.text)}</p>` +
      (m.detail ? `<p class="confirm-detail">${m.detail}</p>` : '') +
      `</div>`;
    const foot = `<button class="btn" type="button" data-action="close-modal" data-autofocus>${esc(m.cancelLabel || '取消')}</button>` +
      `<button class="btn ${m.danger ? 'btn-danger' : 'btn-primary'}" type="button" data-action="confirm-ok">${esc(m.confirmLabel || '确认')}</button>`;
    return modalChrome({ eyebrow: m.eyebrow || '请确认', title: esc(m.title || '确认'), body, foot, size: 'modal-sm' });
  }

  function renderModal() {
    const root = $('#modalRoot');
    if (!root) return;
    if (!state.modal) {
      root.innerHTML = '';
      document.body.classList.remove('modal-open');
      return;
    }
    let html = '';
    switch (state.modal.type) {
      case 'confirm': html = renderConfirmModal(); break;
      case 'constellation': html = renderConstellationModal(); break;
      case 'person': html = renderPersonModal(); break;
      case 'relation': html = renderRelationModal(); break;
      case 'data': html = renderDataModal(); break;
      case 'pdf': html = renderPdfModal(); break;
      default: html = '';
    }
    root.innerHTML = html;
  }

  function modalFormFoot(formId, submitLabel, left = '') {
    return `${left}<button class="btn" type="button" data-action="close-modal">取消</button>` +
      `<button class="btn btn-primary" type="submit" form="${formId}">${esc(submitLabel)}</button>`;
  }

  function memberPickerHtml(people, checkedMap, mode = 'edit') {
    const rows = people.map((p) => {
      const checked = checkedMap.has(p.id);
      const role = checkedMap.get(p.id) || '';
      return `<div class="member-pick-row" data-pick-row data-search-text="${esc(`${p.name} ${p.code}`.toLowerCase())}">` +
        `<label class="member-pick-check">` +
        `<input type="checkbox" data-member-check value="${esc(p.id)}" ${checked ? 'checked' : ''}>` +
        `<span class="member-pick-name">${esc(p.name)}</span>` +
        `<span class="member-pick-code">${esc(p.code)}</span>` +
        `</label>` +
        `<input class="member-pick-role" type="text" data-member-role="${esc(p.id)}" value="${esc(role)}" placeholder="角色（可选）" maxlength="30" aria-label="${esc(p.name)} 在此星座的角色" ${checked ? '' : 'disabled'}>` +
        `</div>`;
    }).join('');
    const empty = `<div class="member-picker-empty">还没有人物。先保存星座，再到「添加人物」里创建或批量导入人物。</div>`;
    return `<div class="member-picker-head">` +
      `<input class="field-input" type="search" data-member-filter placeholder="筛选姓名或编号…" aria-label="筛选成员" autocomplete="off">` +
      `</div>` +
      `<div class="member-picker">${rows || empty}</div>` +
      `<p class="field-hint">勾选成员时可以直接填写 TA 在这个星座里的角色。同一人物可以出现在多个星座中。</p>`;
  }

  /* =========================================================
     星座 / 人物 / 关系弹窗
     ========================================================= */
  function openConstellationModal(cid = null, preselectPersonId = null) {
    if (state.mode !== 'edit') { toast('查看模式下为只读，请先切换到编辑模式。', 'warn'); return; }
    if (cid && !constellationById(cid)) return;
    openModal({ type: 'constellation', cid: cid || null, preselectPersonId: preselectPersonId || null, error: '' });
  }

  function renderConstellationModal() {
    const m = state.modal;
    const c = m.cid ? constellationById(m.cid) : null;
    if (m.cid && !c) return modalChrome({ eyebrow: '星座', title: '星座不存在', body: '<p class="modal-text">这个星座可能已经被删除。</p>', foot: '<button class="btn btn-primary" type="button" data-action="close-modal">关闭</button>', size: 'modal-sm' });
    const type = c ? c.type : 'dorm';
    const color = c ? c.color : COLORS[state.data.constellations.length % COLORS.length];
    const checkedMap = new Map(c ? c.members.map((mem) => [mem.personId, mem.role]) : []);
    if (!c && m.preselectPersonId && personById(m.preselectPersonId) && !checkedMap.has(m.preselectPersonId)) {
      checkedMap.set(m.preselectPersonId, '');
    }
    const typeRadios = TYPE_ORDER.map((key) => {
      const info = typeInfo(key);
      return `<label class="type-option"><input type="radio" name="type" value="${key}" ${type === key ? 'checked' : ''}><span>${icon(info.glyph)}${esc(info.name)}</span></label>`;
    }).join('');
    const colorRadios = COLORS.map((value) => `<label class="color-option"><input type="radio" name="color" value="${value}" ${color === value ? 'checked' : ''}><span style="--sw:${value}"></span></label>`).join('');
    const body = `<form class="modal-form" id="constellationForm" data-form="constellation" novalidate>` +
      `<div class="modal-error" data-modal-error ${m.error ? '' : 'hidden'}>${esc(m.error || '')}</div>` +
      `<div class="form-grid">` +
      `<div class="form-field span-2"><label for="constellation-name">星座名称 <em>*</em></label>` +
      `<input id="constellation-name" class="field-input" name="name" type="text" value="${esc(c ? c.name : '')}" maxlength="40" placeholder="比如：301 宿舍、2024 级 1 班、摄影社" autocomplete="off"></div>` +
      `<div class="form-field"><span class="form-label">类型</span><div class="type-picker">${typeRadios}</div></div>` +
      `<div class="form-field"><label for="constellation-default">默认关系</label>` +
      `<input id="constellation-default" class="field-input" name="defaultRelation" type="text" value="${esc(c ? c.defaultRelation : '')}" maxlength="30" placeholder="自动：室友 / 同学 / 伙伴"></div>` +
      `<div class="form-field span-2"><span class="form-label">星团颜色</span><div class="color-picker">${colorRadios}</div></div>` +
      `<div class="form-field span-2"><label for="constellation-desc">描述</label>` +
      `<textarea id="constellation-desc" class="field-textarea" name="description" rows="2" maxlength="240" placeholder="这个星座用来记录哪一段关系？">${esc(c ? c.description : '')}</textarea></div>` +
      `<div class="form-field span-2"><span class="form-label">成员</span>${memberPickerHtml(state.data.people, checkedMap)}</div>` +
      `</div>` +
      `</form>`;
    const left = m.cid ? `<button class="btn btn-danger foot-left" type="button" data-action="delete-constellation" data-cid="${esc(m.cid)}">${icon('i-trash')}删除星座</button>` : '';
    return modalChrome({
      eyebrow: m.cid ? 'EDIT CONSTELLATION' : 'NEW CONSTELLATION',
      title: m.cid ? '编辑星座' : '新建星座',
      subtitle: '把相关的人放进同一个星团；成员之间会自动形成默认情境关系。',
      body,
      foot: modalFormFoot('constellationForm', m.cid ? '保存修改' : '创建星座', left),
      size: 'modal-lg',
    });
  }

  function openPersonModal() {
    if (state.mode !== 'edit') { toast('查看模式下为只读，请先切换到编辑模式。', 'warn'); return; }
    openModal({ type: 'person', error: '' });
  }

  function renderPersonModal() {
    const m = state.modal;
    const activeC = state.activeId !== 'all' && state.activeId !== UNGROUPED_ID ? constellationById(state.activeId) : null;
    const constRows = state.data.constellations.map((c) => {
      const checked = activeC && c.id === activeC.id;
      return `<div class="member-pick-row" data-pick-row data-search-text="${esc(c.name.toLowerCase())}">` +
        `<label class="member-pick-check">` +
        `<input type="checkbox" data-new-member-check value="${esc(c.id)}" ${checked ? 'checked' : ''}>` +
        `<span class="member-pick-name">${esc(c.name)}</span>` +
        `<span class="member-pick-code">${esc(typeInfo(c.type).name)}</span>` +
        `</label>` +
        `<input class="member-pick-role" type="text" data-new-member-role="${esc(c.id)}" placeholder="角色（可选）" maxlength="30" aria-label="${esc(c.name)} 中的角色" ${checked ? '' : 'disabled'}>` +
        `</div>`;
    }).join('');
    const memberBlock = state.data.constellations.length
      ? `<div class="member-picker">${constRows}</div><p class="field-hint">可同时加入多个星座；不勾选则作为「散星」保存。</p>`
      : `<p class="field-hint">还没有星座。保存时会自动创建「我的星图」并把他/她放进去，之后可以继续添加成员。</p>`;
    const body = `<form class="modal-form" id="personForm" data-form="person" novalidate>` +
      `<div class="modal-error" data-modal-error ${m.error ? '' : 'hidden'}>${esc(m.error || '')}</div>` +
      `<div class="form-grid">` +
      `<div class="form-field span-2"><label for="new-person-name">姓名 <em>*</em></label>` +
      `<input id="new-person-name" class="field-input" name="name" type="text" maxlength="60" placeholder="输入姓名" autocomplete="off"></div>` +
      `<div class="form-field"><label for="new-person-code">编号</label>` +
      `<input id="new-person-code" class="field-input" name="code" type="text" maxlength="24" placeholder="留空自动生成" autocomplete="off" spellcheck="false"></div>` +
      `<div class="form-field"><label for="new-person-birth">出生日期</label>` +
      `<input id="new-person-birth" class="field-input" name="birthDate" type="date"></div>` +
      `<div class="form-field span-2"><label for="new-person-role">职务</label>` +
      `<input id="new-person-role" class="field-input" name="role" type="text" maxlength="40" placeholder="比如：班长、寝室长、项目负责人" autocomplete="off"></div>` +
      `<div class="form-field span-2"><label for="new-person-personality">性格</label>` +
      `<textarea id="new-person-personality" class="field-textarea" name="personality" rows="2" maxlength="240" placeholder="比如：慢热、细心、爱操心"></textarea></div>` +
      `<div class="form-field span-2"><label for="new-person-notes">备注</label>` +
      `<textarea id="new-person-notes" class="field-textarea" name="notes" rows="2" maxlength="600" placeholder="其他想记下的事"></textarea></div>` +
      `<div class="form-field span-2"><span class="form-label">加入星座</span>${memberBlock}</div>` +
      `</div>` +
      `</form>`;
    return modalChrome({
      eyebrow: 'NEW STAR',
      title: '添加人物',
      subtitle: '先记录这个人，再把他/她放进一个或多个星座里。',
      body,
      foot: modalFormFoot('personForm', '添加人物'),
      size: 'modal-lg',
    });
  }

  function openRelationModal(opts = {}) {
    if (state.mode !== 'edit') { toast('查看模式下为只读，请先切换到编辑模式。', 'warn'); return; }
    const { cid = null, fromId = null, toId = null, label = '', relationId = null } = opts;
    const rel = relationId ? state.data.relations.find((r) => r.id === relationId) : null;
    if (relationId && !rel) { toast('这条关系已经不存在。', 'warn'); return; }
    const candidates = state.data.constellations.filter((c) => c.members.length >= 2);
    if (!candidates.length) {
      toast('关系建立在同一个星座的两个人之间。请先创建一个至少包含两位成员的星座。', 'warn', 4200);
      return;
    }
    let chosen = (rel ? rel.constellationId : cid);
    if (!candidates.some((c) => c.id === chosen)) {
      const prefFrom = rel ? rel.fromId : fromId;
      chosen = (prefFrom && candidates.find((c) => c.members.some((mem) => mem.personId === prefFrom))?.id) || candidates[0].id;
    }
    openModal({
      type: 'relation',
      relationId: rel ? rel.id : null,
      cid: chosen,
      fromId: rel ? rel.fromId : fromId,
      toId: rel ? rel.toId : toId,
      label: rel ? rel.label : label,
      strength: rel ? relationStrengthValue(rel.strength) : 3,
      startDate: rel ? rel.startDate : '',
      endDate: rel ? rel.endDate : '',
      error: '',
    });
  }

  function renderRelationModal() {
    const m = state.modal;
    const groups = state.data.constellations.filter((c) => c.members.length >= 2);
    const group = groups.find((c) => c.id === m.cid) || groups[0];
    if (!group) return modalChrome({ eyebrow: '关系', title: '无法建立关系', body: '<p class="modal-text">至少需要有一个包含两位成员的星座。</p>', foot: '<button class="btn btn-primary" type="button" data-action="close-modal">关闭</button>', size: 'modal-sm' });
    if (m.cid !== group.id) { m.cid = group.id; m.fromId = null; m.toId = null; }
    const members = group.members.map((mem) => personById(mem.personId)).filter(Boolean);
    const memberIds = new Set(members.map((p) => p.id));
    if (!m.fromId || !memberIds.has(m.fromId)) m.fromId = members[0]?.id || null;
    if (!m.toId || !memberIds.has(m.toId) || m.toId === m.fromId) {
      m.toId = members.find((p) => p.id !== m.fromId)?.id || null;
    }
    const fromPerson = personById(m.fromId);
    const toPerson = personById(m.toId);
    if (!fromPerson || !toPerson) {
      return modalChrome({ eyebrow: '关系', title: '成员不足', body: '<p class="modal-text">这个星座至少需要两位成员才能建立关系。</p>', foot: '<button class="btn btn-primary" type="button" data-action="close-modal">关闭</button>', size: 'modal-sm' });
    }
    const groupOptions = groups.map((c) => `<option value="${esc(c.id)}" ${c.id === group.id ? 'selected' : ''}>${esc(c.name)} · ${esc(typeInfo(c.type).name)} · ${c.members.length} 人</option>`).join('');
    const personOptions = (selected) => members.map((p) => `<option value="${esc(p.id)}" ${p.id === selected ? 'selected' : ''}>${esc(p.name)}（${esc(p.code)}）</option>`).join('');
    const body = `<form class="modal-form" id="relationForm" data-form="relation" novalidate>` +
      `<div class="modal-error" data-modal-error ${m.error ? '' : 'hidden'}>${esc(m.error || '')}</div>` +
      `<div class="relation-pair" style="--c:${group.color}">` +
      `<span class="pair-person"><span class="hero-orb">${icon('i-sparkle')}</span>${esc(fromPerson.name)}</span>` +
      `<span class="pair-via">在</span>` +
      `<span class="pair-group" style="--c:${group.color}"><span class="chip-dot"></span>${esc(group.name)}</span>` +
      `<span class="pair-via">里与</span>` +
      `<span class="pair-person"><span class="hero-orb">${icon('i-sparkle')}</span>${esc(toPerson.name)}</span>` +
      `<span class="pair-via">建立关系</span>` +
      `</div>` +
      `<div class="form-grid">` +
      `<div class="form-field span-2"><label for="relation-cid">所属星座</label>` +
      `<select id="relation-cid" class="select-input" name="cid" data-relation-cid>${groupOptions}</select></div>` +
      `<div class="form-field"><label for="relation-from">人物 A</label>` +
      `<select id="relation-from" class="select-input" name="fromId">${personOptions(m.fromId)}</select></div>` +
      `<div class="form-field"><label for="relation-to">人物 B</label>` +
      `<select id="relation-to" class="select-input" name="toId">${personOptions(m.toId)}</select></div>` +
      `<div class="form-field span-2"><label for="relation-label">关系名称 <em>*</em></label>` +
      `<input id="relation-label" class="field-input" name="label" type="text" value="${esc(m.label || '')}" maxlength="60" placeholder="比如：一起吃饭、项目搭档、互相借笔记" autocomplete="off"></div>` +
      `<div class="form-field span-2"><label for="relation-strength">关系强度 <span class="strength-value" id="relation-strength-out">${relationStrengthValue(m.strength)} / 5</span></label>` +
      `<input id="relation-strength" class="strength-range" name="strength" type="range" min="1" max="5" step="1" value="${relationStrengthValue(m.strength)}" aria-describedby="relation-strength-hint">` +
      `<p class="field-hint" id="relation-strength-hint">强度会体现在星图连线的粗细与透明度上，1 最轻、5 最重。</p></div>` +
      `<div class="form-field"><label for="relation-start">生效日期</label>` +
      `<input id="relation-start" class="field-input" name="startDate" type="date" value="${esc(m.startDate || '')}"></div>` +
      `<div class="form-field"><label for="relation-end">失效日期</label>` +
      `<input id="relation-end" class="field-input" name="endDate" type="date" value="${esc(m.endDate || '')}"></div>` +
      `</div>` +
      `<div class="quick-labels">${QUICK_LABELS.map((value) => `<button class="quick-label" type="button" data-action="quick-label" data-label="${esc(value)}">${esc(value)}</button>`).join('')}</div>` +
      `<p class="field-hint">日期留空表示不限；在单星座星图里可以用时间轴回放某个日期生效的显式关系。关系只在这个星座里生效；同一对人物可以在不同星座里拥有不同关系。</p>` +
      `</form>`;
    const left = m.relationId ? `<button class="btn btn-danger foot-left" type="button" data-action="delete-relation" data-relation-id="${esc(m.relationId)}">${icon('i-trash')}删除关系</button>` : '';
    return modalChrome({
      eyebrow: m.relationId ? 'EDIT RELATION' : 'NEW RELATION',
      title: m.relationId ? '编辑关系' : '建立关系',
      subtitle: '显式关系会显示在星图上，并覆盖该对人物的默认情境关系。',
      body,
      foot: modalFormFoot('relationForm', m.relationId ? '保存关系' : '添加关系', left),
      size: 'modal-md',
    });
  }

  /* =========================================================
     导出 / 导入数据
     ========================================================= */
  function dateStamp(date = new Date()) {
    return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
  }
  function safeFilePart(value) {
    return String(value ?? '').replace(/[\\/:*?"<>|\r\n]+/g, '_').replace(/\s+/g, ' ').trim().slice(0, 42) || '未命名';
  }
  function downloadBlob(filename, blob) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 3000);
  }
  function downloadText(filename, text, mime = 'application/json;charset=utf-8') {
    downloadBlob(filename, new Blob([text], { type: mime }));
  }
  function csvCell(value) {
    const s = String(value ?? '');
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }
  function cloneData(data) {
    return JSON.parse(JSON.stringify(data));
  }
  function buildAllCsv() {
    const lines = [['编号', '姓名', '出生日期', '职务', '性格', '备注', '星座', '关系'].map(csvCell).join(',')];
    for (const p of state.data.people) {
      const memberships = getMemberships(p.id).map(({ constellation: c, membership: mem }) => {
        return `${c.name}:${typeInfo(c.type).name}${mem.role ? `:${mem.role}` : ''}`;
      }).join('|');
      const relations = state.data.relations
        .filter((r) => r.fromId === p.id || r.toId === p.id)
        .map((r) => {
          const otherId = r.fromId === p.id ? r.toId : r.fromId;
          const other = personById(otherId);
          const c = constellationById(r.constellationId);
          if (!c || !other) return '';
          return `${c.name}:${other.code}:${r.label}` +
            (relationStrengthValue(r.strength) !== 3 ? `|强度=${relationStrengthValue(r.strength)}` : '') +
            (r.startDate ? `|生效=${r.startDate}` : '') +
            (r.endDate ? `|失效=${r.endDate}` : '');
        })
        .filter(Boolean)
        .join(';');
      lines.push([p.code, p.name, p.birthDate, p.role, p.personality, p.notes, memberships, relations].map(csvCell).join(','));
    }
    return lines.join('\r\n');
  }
  function exportAllJson() {
    const payload = {
      format: 'character-star-map',
      version: 1,
      exportedAt: new Date().toISOString(),
      data: state.data,
    };
    downloadText(`人物星图-全部数据-${dateStamp()}.json`, JSON.stringify(payload, null, 2));
    markBackup('json');
    toast('已导出全部数据 JSON。', 'success', 2600);
  }
  function exportAllCsv() {
    downloadText(`人物星图-全部人物-${dateStamp()}.csv`, `\uFEFF${buildAllCsv()}`, 'text/csv;charset=utf-8');
    markBackup('csv');
    toast('已导出全部人物 CSV。', 'success', 2600);
  }
  function downloadTemplateCsv() {
    const sample = [
      ['编号', '姓名', '出生日期', '职务', '性格', '备注', '星座', '关系'],
      ['P101', '林知夏', '2004-03-12', '学习委员', '慢热但可靠', '会弹一点吉他', '301 宿舍:宿舍:成员|2024 级 1 班:班级:学习委员', '301 宿舍:P102:一起经营宿舍小厨房;2024 级 1 班:P103:学习互助'],
      ['P102', '陈屿', '2003-11-02', '寝室长', '安静、直率', '咖啡续命中', '301 宿舍:宿舍:舍长', '301 宿舍:P101:一起经营宿舍小厨房'],
      ['P103', '沈清', '2003-08-14', '班长', '理性、有主见', '计划控', '2024 级 1 班:班级:班长', '2024 级 1 班:P101:学习互助'],
    ].map((row) => row.map(csvCell).join(',')).join('\r\n');
    downloadText('人物星图-CSV导入模板.csv', `\uFEFF${sample}`, 'text/csv;charset=utf-8');
    toast('已下载 CSV 模板，可以用表格软件编辑后再导入。', 'success', 3000);
  }
  function exportPersonJson(personId) {
    const p = personById(personId);
    if (!p) return;
    const constellations = getMemberships(personId).map(({ constellation: c, membership: mem }) => ({
      name: c.name,
      type: c.type,
      color: c.color,
      defaultRelation: c.defaultRelation,
      description: c.description,
      role: mem.role,
    }));
    const relations = state.data.relations
      .filter((r) => r.fromId === personId || r.toId === personId)
      .map((r) => {
        const otherId = r.fromId === personId ? r.toId : r.fromId;
        const other = personById(otherId);
        const c = constellationById(r.constellationId);
        if (!other || !c) return null;
        return {
          constellationName: c.name,
          withCode: other.code,
          withName: other.name,
          label: r.label,
          strength: relationStrengthValue(r.strength),
          startDate: r.startDate || '',
          endDate: r.endDate || '',
        };
      })
      .filter(Boolean);
    const payload = {
      format: 'star-map-person',
      version: 1,
      exportedAt: new Date().toISOString(),
      person: {
        code: p.code,
        name: p.name,
        birthDate: p.birthDate,
        personality: p.personality,
        role: p.role,
        notes: p.notes,
      },
      constellations,
      relations,
    };
    downloadText(`人物星图-${safeFilePart(p.name)}-${safeFilePart(p.code)}.json`, JSON.stringify(payload, null, 2));
    toast(`已导出 ${p.name} 的人物 JSON。`, 'success', 2600);
  }

  function standaloneSvgCss() {
    return `
      .scene text { font-family: "MiSans", "HarmonyOS Sans SC", "PingFang SC", "Microsoft YaHei", sans-serif; }
      .ambient-star { fill: #dbe8ff; }
      .orbit-ring { fill: none; stroke: var(--c, #f4d58d); stroke-opacity: 0.16; stroke-width: 1; stroke-dasharray: 1 11; }
      .nebula-soft { fill: var(--c, #f4d58d); fill-opacity: 0.05; filter: blur(18px); }
      .rel-edge { fill: none; stroke-linecap: round; }
      .rel-edge.is-hot { filter: drop-shadow(0 0 4px var(--c, #f4d58d)); }
      .context-edge { fill: none; stroke-linecap: round; stroke-dasharray: 1.5 7; }
      .rel-pill { fill: rgba(8, 13, 27, 0.93); stroke: var(--c, #f4d58d); stroke-opacity: 0.45; stroke-width: 0.9; }
      .rel-text { fill: #e8edff; }
      .star-node { color: var(--c, #f4d58d); }
      .star-halo { fill: var(--c, #f4d58d); fill-opacity: 0.13; }
      .star-art { filter: drop-shadow(0 0 5px var(--c, #f4d58d)); }
      .star-name { fill: #f2f6ff; font-weight: 600; letter-spacing: 0.015em; paint-order: stroke; stroke: rgba(5, 9, 20, 0.93); stroke-width: 4px; stroke-linejoin: round; }
      .star-code { fill: #93a1c5; letter-spacing: 0.07em; paint-order: stroke; stroke: rgba(5, 9, 20, 0.92); stroke-width: 3px; stroke-linejoin: round; }
      .export-eyebrow { fill: #f4d58d; font-size: 11px; letter-spacing: 0.22em; }
      .export-title { fill: #f5f8ff; font-family: "Noto Serif SC", "Source Han Serif SC", "Songti SC", "SimSun", serif; font-size: 36px; font-weight: 700; letter-spacing: 0.05em; }
      .export-sub { fill: #8f9cbd; font-size: 12px; letter-spacing: 0.03em; }
      .export-date { fill: #65718f; font-size: 11px; letter-spacing: 0.04em; }
      .export-foot { fill: #65718f; font-size: 10px; letter-spacing: 0.08em; }
    `;
  }

  function buildStandaloneSvg(group) {
    if (!group || group.virtual) return '';
    const inner = { x: 110, y: 158, w: 1180, h: 640 };
    const { cx, cy, rx, ry } = starEllipse(inner);
    const count = group.members.length;
    const nodeScale = count <= 4 ? 1.3 : count <= 10 ? 1.12 : 1;
    const nameSize = count <= 4 ? 16 : 14;
    const codeSize = count <= 4 ? 11 : 9.5;
    const labelFontSize = count <= 4 ? 11.5 : 10.5;
    const parts = buildGroupParts(group, inner, {
      focusId: null,
      coSet: new Set(),
      linkSource: null,
      pulseId: null,
      isPrint: true,
      nodeScale,
      nameSize,
      codeSize,
      labelFontSize,
      labelMaxWidth: count <= 4 ? 150 : 128,
      dense: false,
      ignoreTimeline: false,
    });
    const color = safeColor(group.color);
    const dated = state.timelineAll ? '' : (state.timelineDate || dateStamp());
    const scopeText = dated ? ` · 时间点 ${dated}` : ' · 全部时间';
    const activeExplicit = groupPairsForView(group).filter((pair) => pair.explicit).length;
    const totalExplicit = explicitRelationsForGroup(group.id).length;
    const typeName = typeInfo(group.type).name;
    const meta = `${typeName} · ${count} 位成员 · 显式关系 ${dated ? `${activeExplicit} / ${totalExplicit}` : totalExplicit} 条${scopeText}`;
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${MAP_W} ${MAP_H}" width="${MAP_W}" height="${MAP_H}" role="img" aria-label="${esc(group.name)} · 人物星图">` +
      `<defs>` +
      `<radialGradient id="exportBg" cx="50%" cy="44%" r="78%"><stop offset="0" stop-color="#0d1631"/><stop offset="0.55" stop-color="#080d1d"/><stop offset="1" stop-color="#040711"/></radialGradient>` +
      `<radialGradient id="exportNebula" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="${color}" stop-opacity="0.2"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></radialGradient>` +
      `</defs>` +
      `<style>${standaloneSvgCss()}</style>` +
      `<rect width="${MAP_W}" height="${MAP_H}" fill="url(#exportBg)"/>` +
      `<g class="scene">` +
      ambientStarsSvg() +
      `<ellipse class="nebula-soft" cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" rx="${(rx * 1.18).toFixed(1)}" ry="${(ry * 1.18).toFixed(1)}" fill="url(#exportNebula)"/>` +
      `<ellipse class="orbit-ring" cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" rx="${(rx * 0.98).toFixed(1)}" ry="${(ry * 0.98).toFixed(1)}" style="--c:${color}"/>` +
      `<text class="export-eyebrow" x="96" y="72">STAR ATLAS · CONSTELLATION</text>` +
      `<text class="export-title" x="96" y="118">${esc(group.name)}</text>` +
      `<text class="export-sub" x="96" y="144">${esc(meta)}</text>` +
      `<text class="export-date" x="1304" y="92" text-anchor="end">${esc(dateStamp())}</text>` +
      `<text class="export-date" x="1304" y="112" text-anchor="end">${esc(group.description || '')}</text>` +
      `<g class="edges">${parts.edges}</g>` +
      `<g class="labels">${parts.labels}</g>` +
      `<g class="nodes">${parts.nodes}</g>` +
      `<text class="export-foot" x="96" y="862">人物星图 · ${esc(group.name)} · 导出于 ${esc(dateStamp())}</text>` +
      `<text class="export-foot" x="1304" y="862" text-anchor="end">${esc(state.timelineAll ? '全部时间' : `时间轴 ${dated}`)}</text>` +
      `</g></svg>`;
  }

  function svgToPngBlob(svgText, scale = 2) {
    return new Promise((resolve, reject) => {
      const svgBlob = new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' });
      const url = URL.createObjectURL(svgBlob);
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => {
        try {
          const canvas = document.createElement('canvas');
          canvas.width = MAP_W * scale;
          canvas.height = MAP_H * scale;
          const ctx = canvas.getContext('2d');
          if (!ctx) throw new Error('Canvas 不可用');
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          URL.revokeObjectURL(url);
          canvas.toBlob((blob) => {
            if (blob) resolve(blob);
            else reject(new Error('PNG 导出失败'));
          }, 'image/png');
        } catch (err) {
          URL.revokeObjectURL(url);
          reject(err);
        }
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error('SVG 渲染失败，无法生成 PNG'));
      };
      img.src = url;
    });
  }

  async function exportConstellationImage(format) {
    const group = state.activeId !== 'all' && state.activeId !== UNGROUPED_ID ? getGroupView(state.activeId) : null;
    if (!group || group.virtual) {
      toast('请先进入一个星座，再导出星图。', 'warn', 3200);
      return;
    }
    const svg = buildStandaloneSvg(group);
    if (!svg) {
      toast('这个星座暂时无法生成星图。', 'warn', 3000);
      return;
    }
    const filename = `人物星图-${safeFilePart(group.name)}-${dateStamp()}.${format === 'svg' ? 'svg' : 'png'}`;
    if (format === 'svg') {
      downloadBlob(filename, new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }));
      toast('已导出当前星座的 SVG 星图。', 'success', 2800);
      return;
    }
    try {
      const blob = await svgToPngBlob(svg);
      if (!blob) throw new Error('PNG 导出失败');
      downloadBlob(filename, blob);
      toast('已导出当前星座的 PNG 星图。', 'success', 2800);
    } catch (err) {
      console.error('PNG export failed', err);
      toast('PNG 生成失败，请改用 SVG 导出。', 'warn', 3600);
    }
  }

  /* CSV / TSV 解析 */
  const IMPORT_HEADER_ALIASES = {
    code: ['编号', '编码', '学号', '工号', 'code', 'id'],
    name: ['姓名', '名字', 'name'],
    birthDate: ['出生日期', '生日', 'birthdate', 'birth'],
    role: ['职务', '职位', '头衔', 'role', 'title'],
    personality: ['性格', '特点', 'personality'],
    notes: ['备注', '说明', 'notes', 'note'],
    constellations: ['星座', '分组', 'constellations', 'constellation', 'groups', 'group'],
    relations: ['关系', 'relations', 'relation'],
  };
  function parseDelimited(text) {
    const source = String(text ?? '').replace(/^\uFEFF/, '');
    const sample = source.split(/\r?\n/).find((line) => line.trim()) || '';
    const tabs = (sample.match(/\t/g) || []).length;
    const commas = (sample.match(/,/g) || []).length;
    const delimiter = tabs > commas ? '\t' : ',';
    const rows = [];
    let row = [];
    let cell = '';
    let inQuotes = false;
    for (let i = 0; i < source.length; i += 1) {
      const ch = source[i];
      if (inQuotes) {
        if (ch === '"') {
          if (source[i + 1] === '"') { cell += '"'; i += 1; } else inQuotes = false;
        } else {
          cell += ch;
        }
      } else if (ch === '"') {
        inQuotes = true;
      } else if (ch === delimiter) {
        row.push(cell);
        cell = '';
      } else if (ch === '\n') {
        row.push(cell);
        rows.push(row);
        row = [];
        cell = '';
      } else if (ch !== '\r') {
        cell += ch;
      }
    }
    row.push(cell);
    rows.push(row);
    return rows.filter((r) => r.some((value) => String(value).trim() !== ''));
  }
  function normalizeHeader(value) {
    return String(value ?? '').trim().toLowerCase().replace(/[\s_\-]/g, '');
  }
  function parseTypeToken(token) {
    const t = String(token ?? '').trim().toLowerCase();
    if (['宿舍', '寝室', 'dorm'].includes(t)) return 'dorm';
    if (['班级', '班', 'class'].includes(t)) return 'class';
    if (['社团', '社', 'club'].includes(t)) return 'club';
    if (['自定义', '其他', 'custom'].includes(t)) return 'custom';
    return null;
  }
  function parseConstellationCell(cell, warnings, lineNo) {
    const out = [];
    String(cell ?? '').split(/[|｜]/).map((s) => s.trim()).filter(Boolean).forEach((item) => {
      const parts = item.split(/[:：]/).map((s) => s.trim());
      const name = parts[0];
      if (!name) return;
      let type = 'custom';
      let typeProvided = false;
      let role = '';
      if (parts.length >= 2) {
        const parsedType = parseTypeToken(parts[1]);
        if (parsedType) {
          type = parsedType;
          typeProvided = true;
          role = parts.slice(2).join(':').trim();
        } else if (parts.length === 2) {
          role = parts[1];
        } else {
          role = parts.slice(1).join(':').trim();
          warnings.push(`第 ${lineNo} 行：星座「${name}」的类型「${parts[1]}」无法识别，已按自定义处理。`);
        }
      }
      out.push({ name, type, typeProvided, role });
    });
    return out;
  }
  function parseRelationCell(cell, warnings, lineNo) {
    const out = [];
    String(cell ?? '').split(/[;；]/).map((s) => s.trim()).filter(Boolean).forEach((raw) => {
      const pieces = raw.replace(/：/g, ':').split(/[|｜]/);
      const item = pieces.shift().trim();
      const first = item.indexOf(':');
      const second = first >= 0 ? item.indexOf(':', first + 1) : -1;
      if (first < 0 || second < 0) {
        warnings.push(`第 ${lineNo} 行：关系「${raw}」格式不完整，应为「星座:对方编号:关系」。`);
        return;
      }
      const group = item.slice(0, first).trim();
      const other = item.slice(first + 1, second).trim();
      const label = item.slice(second + 1).trim();
      if (!group || !other) {
        warnings.push(`第 ${lineNo} 行：关系「${raw}」缺少星座或对方编号，已忽略。`);
        return;
      }
      let strength = null;
      let startDate = '';
      let endDate = '';
      for (const piece of pieces) {
        const eq = piece.search(/[=:]/);
        if (eq < 0) continue;
        const key = piece.slice(0, eq).trim().toLowerCase();
        const value = piece.slice(eq + 1).trim();
        if (!value) continue;
        if (['强度', '权重', 'strength', 'weight'].includes(key)) {
          const n = Number(value);
          if (Number.isFinite(n)) strength = relationStrengthValue(n);
          else warnings.push(`第 ${lineNo} 行：关系「${group}:${other}」的强度「${value}」无法识别，已按默认值处理。`);
        } else if (['生效', '生效日期', 'start', 'startdate'].includes(key)) {
          startDate = relationDateValue(value);
          if (!startDate) warnings.push(`第 ${lineNo} 行：关系「${group}:${other}」的生效日期「${value}」格式应为 YYYY-MM-DD，已忽略。`);
        } else if (['失效', '失效日期', 'end', 'enddate'].includes(key)) {
          endDate = relationDateValue(value);
          if (!endDate) warnings.push(`第 ${lineNo} 行：关系「${group}:${other}」的失效日期「${value}」格式应为 YYYY-MM-DD，已忽略。`);
        }
      }
      if (startDate && endDate && endDate < startDate) {
        warnings.push(`第 ${lineNo} 行：关系「${group}:${other}」的失效日期早于生效日期，已忽略失效日期。`);
        endDate = '';
      }
      out.push({ group, other, label, strength, startDate, endDate });
    });
    return out;
  }
  function parseCsvImport(text) {
    const rows = parseDelimited(text);
    if (!rows.length) throw new Error('CSV / TSV 内容为空。');
    const warnings = [];
    let headerMap = null;
    rows[0].forEach((cell, index) => {
      const key = normalizeHeader(cell);
      for (const [field, aliases] of Object.entries(IMPORT_HEADER_ALIASES)) {
        if (!(field in (headerMap || {})) && aliases.some((alias) => normalizeHeader(alias) === key)) {
          if (!headerMap) headerMap = {};
          headerMap[field] = index;
        }
      }
    });
    let dataRows = rows;
    let startLine = 1;
    if (headerMap) {
      dataRows = rows.slice(1);
      startLine = 2;
    } else {
      headerMap = { code: 0, name: 1, birthDate: 2, role: 3, personality: 4, notes: 5, constellations: 6, relations: 7 };
    }
    if (!dataRows.length) throw new Error('CSV 里没有可导入的人物行。');
    const out = [];
    const seenCodes = new Map();
    dataRows.forEach((cells, index) => {
      const lineNo = index + startLine;
      if (!cells.some((value) => String(value).trim())) return;
      const read = (field) => {
        const at = headerMap[field];
        return at === undefined ? '' : String(cells[at] ?? '').trim();
      };
      const name = read('name');
      const code = read('code');
      if (!name) {
        warnings.push(`第 ${lineNo} 行缺少姓名，已跳过${code ? `（编号 ${code}）` : ''}。`);
        return;
      }
      if (code) {
        const key = code.toLowerCase();
        if (seenCodes.has(key)) warnings.push(`第 ${lineNo} 行编号 ${code} 在文件中重复，将按同一个人物合并。`);
        seenCodes.set(key, lineNo);
      }
      out.push({
        code,
        name,
        birthDate: read('birthDate'),
        role: read('role'),
        personality: read('personality'),
        notes: read('notes'),
        constellations: parseConstellationCell(read('constellations'), warnings, lineNo),
        relations: parseRelationCell(read('relations'), warnings, lineNo),
        line: lineNo,
      });
    });
    if (!out.length) throw new Error('没有解析出任何人物。请检查姓名列和 CSV 表头。');
    return { kind: 'rows', rows: out, warnings };
  }

  function rowFromObject(obj, index, warnings) {
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
      warnings.push(`第 ${index} 项不是有效的人物对象，已跳过。`);
      return null;
    }
    if (obj.person && typeof obj.person === 'object') return rowFromPersonExport(obj, index, warnings);
    const name = String(obj.name ?? obj['姓名'] ?? obj['名字'] ?? '').trim();
    const code = String(obj.code ?? obj['编号'] ?? '').trim();
    if (!name) {
      warnings.push(`第 ${index} 项缺少姓名，已跳过${code ? `（编号 ${code}）` : ''}。`);
      return null;
    }
    let constellations = [];
    if (Array.isArray(obj.constellations)) {
      constellations = obj.constellations.map((c) => {
        if (typeof c === 'string') {
          return parseConstellationCell(c, warnings, index)[0] || null;
        }
        const parsedTypeRaw = c?.type ?? c?.['类型'];
        const parsedType = parseTypeToken(parsedTypeRaw);
        return {
          name: String(c?.name ?? c?.['名称'] ?? '').trim(),
          type: parsedType || 'custom',
          typeProvided: !!parsedType,
          role: String(c?.role ?? c?.['角色'] ?? '').trim(),
        };
      }).filter((c) => c && c.name);
    } else if (typeof obj.constellations === 'string') {
      constellations = parseConstellationCell(obj.constellations, warnings, index);
    } else if (typeof obj['星座'] === 'string') {
      constellations = parseConstellationCell(obj['星座'], warnings, index);
    }
    let relations = [];
    if (Array.isArray(obj.relations)) {
      relations = obj.relations.map((r) => {
        if (typeof r === 'string') return parseRelationCell(r, warnings, index)[0] || null;
        const rawStrength = r?.strength ?? r?.weight ?? r?.['强度'] ?? r?.['权重'];
        return {
          group: String(r?.group ?? r?.constellationName ?? r?.constellation ?? '').trim(),
          other: String(r?.other ?? r?.withCode ?? r?.withName ?? r?.otherCode ?? '').trim(),
          label: String(r?.label ?? r?.relation ?? '').trim(),
          strength: rawStrength === undefined || rawStrength === null || rawStrength === '' ? null : relationStrengthValue(rawStrength),
          startDate: relationDateValue(r?.startDate ?? r?.start ?? r?.['生效日期']),
          endDate: relationDateValue(r?.endDate ?? r?.end ?? r?.['失效日期']),
        };
      }).filter((r) => r && r.group && r.other);
    } else if (typeof obj.relations === 'string') {
      relations = parseRelationCell(obj.relations, warnings, index);
    } else if (typeof obj['关系'] === 'string') {
      relations = parseRelationCell(obj['关系'], warnings, index);
    }
    return {
      code,
      name,
      birthDate: String(obj.birthDate ?? obj['出生日期'] ?? obj['生日'] ?? '').trim(),
      role: String(obj.role ?? obj['职务'] ?? obj['职位'] ?? '').trim(),
      personality: String(obj.personality ?? obj['性格'] ?? '').trim(),
      notes: String(obj.notes ?? obj['备注'] ?? '').trim(),
      constellations,
      relations,
      line: index,
    };
  }

  function rowFromPersonExport(payload, index, warnings) {
    const p = payload.person;
    const name = String(p.name ?? p['姓名'] ?? '').trim();
    if (!name) {
      warnings.push(`第 ${index} 项人物导出文件缺少 person.name，已跳过。`);
      return null;
    }
    const constellations = Array.isArray(payload.constellations) ? payload.constellations.map((c) => {
      const typeRaw = c?.type ?? c?.['类型'];
      const type = parseTypeToken(typeRaw);
      return {
        name: String(c?.name ?? c?.constellation ?? c?.['名称'] ?? '').trim(),
        type: type || 'custom',
        typeProvided: !!type,
        role: String(c?.role ?? c?.memberRole ?? c?.['角色'] ?? '').trim(),
      };
    }).filter((c) => c.name) : [];
    const relations = Array.isArray(payload.relations) ? payload.relations.map((r) => {
      const rawStrength = r?.strength ?? r?.weight ?? r?.['强度'] ?? r?.['权重'];
      return {
        group: String(r?.constellationName ?? r?.constellation ?? r?.group ?? '').trim(),
        other: String(r?.withCode ?? r?.otherCode ?? r?.withName ?? r?.other ?? '').trim(),
        label: String(r?.label ?? r?.relation ?? '').trim(),
        strength: rawStrength === undefined || rawStrength === null || rawStrength === '' ? null : relationStrengthValue(rawStrength),
        startDate: relationDateValue(r?.startDate ?? r?.start ?? r?.['生效日期']),
        endDate: relationDateValue(r?.endDate ?? r?.end ?? r?.['失效日期']),
      };
    }).filter((r) => r.group && r.other) : [];
    return {
      code: String(p.code ?? p['编号'] ?? '').trim(),
      name,
      birthDate: String(p.birthDate ?? p['出生日期'] ?? '').trim(),
      role: String(p.role ?? p['职务'] ?? '').trim(),
      personality: String(p.personality ?? p['性格'] ?? '').trim(),
      notes: String(p.notes ?? p['备注'] ?? '').trim(),
      constellations,
      relations,
      line: index,
    };
  }

  function parseJsonImport(parsed) {
    const warnings = [];
    if (Array.isArray(parsed)) {
      const rows = parsed.map((item, index) => rowFromObject(item, index + 1, warnings)).filter(Boolean);
      if (!rows.length) throw new Error('JSON 数组里没有可导入的人物。');
      return { kind: 'rows', rows, warnings };
    }
    if (!parsed || typeof parsed !== 'object') throw new Error('JSON 结构无法识别。');
    if (parsed.format === 'star-map-person' && parsed.person) {
      const row = rowFromPersonExport(parsed, 1, warnings);
      if (!row) throw new Error('人物导出文件缺少姓名。');
      return { kind: 'rows', rows: [row], warnings };
    }
    const src = parsed.data && typeof parsed.data === 'object' ? parsed.data : parsed;
    if (Array.isArray(src.people)) {
      return { kind: 'data', data: normalizeData(src), warnings };
    }
    if (src.person && typeof src.person === 'object') {
      const row = rowFromPersonExport(src, 1, warnings);
      if (!row) throw new Error('人物导出文件缺少姓名。');
      return { kind: 'rows', rows: [row], warnings };
    }
    throw new Error('JSON 结构无法识别。请导入本应用导出的完整 JSON、人物 JSON，或人物对象数组。');
  }

  function parseImportText(text) {
    const trimmed = String(text ?? '').replace(/^\uFEFF/, '').trim();
    if (!trimmed) throw new Error('导入内容为空。');
    if (/^STAR_MAP_(?:FORMAT|DATA)=/m.test(trimmed)) {
      return { kind: 'data', data: parseEnvFile(trimmed), warnings: [] };
    }
    if (trimmed[0] === '{' || trimmed[0] === '[') {
      let parsed;
      try {
        parsed = JSON.parse(trimmed);
      } catch (err) {
        throw new Error(`JSON 解析失败：${err.message}`);
      }
      return parseJsonImport(parsed);
    }
    return parseCsvImport(trimmed);
  }

  function updatePersonFromRow(person, row) {
    let changed = false;
    const fields = ['name', 'birthDate', 'role', 'personality', 'notes'];
    for (const field of fields) {
      const value = String(row[field] ?? '').trim();
      if (value && person[field] !== value) {
        person[field] = value;
        changed = true;
      }
    }
    return changed;
  }

  function mergeFullData(target, source) {
    const summary = {
      peopleAdded: 0, peopleUpdated: 0, constellationsAdded: 0, constellationsUpdated: 0,
      relationsAdded: 0, relationsUpdated: 0, warnings: [],
    };
    const personIdMap = new Map();
    const targetByCode = new Map(target.people.map((p) => [p.code.trim().toLowerCase(), p]));
    for (const sp of source.people) {
      const key = sp.code.trim().toLowerCase();
      let tp = targetByCode.get(key);
      if (tp) {
        let changed = false;
        for (const field of ['name', 'birthDate', 'personality', 'role', 'notes']) {
          const value = String(sp[field] ?? '').trim();
          if (value && tp[field] !== value) { tp[field] = value; changed = true; }
        }
        if (changed) summary.peopleUpdated += 1;
      } else {
        tp = {
          id: uid('p'),
          code: sp.code,
          name: sp.name,
          birthDate: sp.birthDate || '',
          personality: sp.personality || '',
          role: sp.role || '',
          notes: sp.notes || '',
        };
        target.people.push(tp);
        targetByCode.set(key, tp);
        summary.peopleAdded += 1;
      }
      personIdMap.set(sp.id, tp.id);
    }
    const constellationIdMap = new Map();
    const targetByName = new Map(target.constellations.map((c) => [c.name.trim().toLowerCase(), c]));
    for (const sc of source.constellations) {
      const key = sc.name.trim().toLowerCase();
      let tc = targetByName.get(key);
      if (tc) {
        if (!tc.description && sc.description) { tc.description = sc.description; summary.constellationsUpdated += 1; }
      } else {
        tc = {
          id: uid('c'),
          name: sc.name,
          type: safeType(sc.type),
          color: safeColor(sc.color, COLORS[target.constellations.length % COLORS.length]),
          defaultRelation: sc.defaultRelation || typeInfo(sc.type).defaultRelation,
          description: sc.description || '',
          members: [],
        };
        target.constellations.push(tc);
        targetByName.set(key, tc);
        summary.constellationsAdded += 1;
      }
      constellationIdMap.set(sc.id, tc.id);
      for (const sm of sc.members) {
        const pid = personIdMap.get(sm.personId);
        if (!pid) continue;
        const existing = tc.members.find((mem) => mem.personId === pid);
        if (existing) {
          if (!existing.role && sm.role) existing.role = sm.role;
        } else {
          tc.members.push({ personId: pid, role: sm.role || '' });
        }
      }
    }
    for (const sr of source.relations) {
      const cid = constellationIdMap.get(sr.constellationId);
      const fromId = personIdMap.get(sr.fromId);
      const toId = personIdMap.get(sr.toId);
      if (!cid || !fromId || !toId) continue;
      const tc = target.constellations.find((c) => c.id === cid);
      if (!tc) continue;
      const memberIds = new Set(tc.members.map((m) => m.personId));
      if (!memberIds.has(fromId) || !memberIds.has(toId)) continue;
      const key = relationPairKey(cid, fromId, toId);
      const existing = target.relations.find((r) => relationPairKey(r.constellationId, r.fromId, r.toId) === key);
      if (existing) {
        let changed = false;
        if (sr.label && existing.label !== sr.label) { existing.label = sr.label; changed = true; }
        const sStrength = relationStrengthValue(sr.strength);
        if (relationStrengthValue(existing.strength) !== sStrength) { existing.strength = sStrength; changed = true; }
        if ((existing.startDate || '') !== (sr.startDate || '')) { existing.startDate = sr.startDate || ''; changed = true; }
        if ((existing.endDate || '') !== (sr.endDate || '')) { existing.endDate = sr.endDate || ''; changed = true; }
        if (changed) summary.relationsUpdated += 1;
      } else {
        target.relations.push({
          id: uid('r'), constellationId: cid, fromId, toId, label: sr.label,
          strength: relationStrengthValue(sr.strength), startDate: sr.startDate || '', endDate: sr.endDate || '',
        });
        summary.relationsAdded += 1;
      }
    }
    return summary;
  }

  function applyRowsToData(target, rows) {
    const summary = {
      peopleAdded: 0, peopleUpdated: 0, constellationsAdded: 0, constellationsUpdated: 0,
      relationsAdded: 0, relationsUpdated: 0, warnings: [],
    };
    const usedCodes = new Set(target.people.map((p) => p.code.trim().toLowerCase()));
    const personByCode = new Map(target.people.map((p) => [p.code.trim().toLowerCase(), p]));
    const rowPersonIds = [];
    /* 先建立人物，保证后出现的编号也能在关系列里被引用。 */
    for (const row of rows) {
      let code = String(row.code ?? '').trim();
      if (!code) code = generateCode(usedCodes);
      const key = code.toLowerCase();
      let person = personByCode.get(key);
      if (person) {
        if (updatePersonFromRow(person, row)) summary.peopleUpdated += 1;
      } else {
        person = {
          id: uid('p'),
          code,
          name: row.name,
          birthDate: row.birthDate || '',
          role: row.role || '',
          personality: row.personality || '',
          notes: row.notes || '',
        };
        target.people.push(person);
        personByCode.set(key, person);
        usedCodes.add(key);
        summary.peopleAdded += 1;
      }
      rowPersonIds.push(person.id);
    }
    const constellationByName = new Map(target.constellations.map((c) => [c.name.trim().toLowerCase(), c]));
    rows.forEach((row, index) => {
      const personId = rowPersonIds[index];
      if (!personId) return;
      for (const spec of row.constellations || []) {
        const name = String(spec.name || '').trim();
        if (!name) continue;
        const key = name.toLowerCase();
        let group = constellationByName.get(key);
        if (!group) {
          const type = safeType(spec.type || 'custom');
          group = {
            id: uid('c'),
            name,
            type,
            color: COLORS[target.constellations.length % COLORS.length],
            defaultRelation: typeInfo(type).defaultRelation,
            description: '',
            members: [],
          };
          target.constellations.push(group);
          constellationByName.set(key, group);
          summary.constellationsAdded += 1;
        }
        const existing = group.members.find((m) => m.personId === personId);
        if (existing) {
          if (spec.role && existing.role !== spec.role) existing.role = spec.role;
        } else {
          group.members.push({ personId, role: spec.role || '' });
        }
      }
    });
    rows.forEach((row, index) => {
      const personId = rowPersonIds[index];
      if (!personId) return;
      const person = personByIdFrom(target, personId);
      for (const rel of row.relations || []) {
        const group = constellationByName.get(String(rel.group || '').trim().toLowerCase());
        if (!group) {
          summary.warnings.push(`第 ${row.line ?? '?'} 行：找不到星座「${rel.group}」，关系「${rel.label || '未命名'}」已跳过。`);
          continue;
        }
        const ref = String(rel.other || '').trim();
        const refLower = ref.toLowerCase();
        let other = target.people.find((p) => p.code.trim().toLowerCase() === refLower);
        if (!other) {
          const byName = target.people.filter((p) => p.name === ref);
          if (byName.length === 1) other = byName[0];
          else if (byName.length > 1) {
            summary.warnings.push(`第 ${row.line ?? '?'} 行：姓名「${ref}」对应多位人物，请改用编号，关系已跳过。`);
            continue;
          }
        }
        if (!other) {
          summary.warnings.push(`第 ${row.line ?? '?'} 行：找不到对方人物「${ref}」，关系「${rel.label || '未命名'}」已跳过。`);
          continue;
        }
        if (other.id === personId) {
          summary.warnings.push(`第 ${row.line ?? '?'} 行：不能与自己建立关系，已跳过。`);
          continue;
        }
        const memberIds = new Set(group.members.map((m) => m.personId));
        if (!memberIds.has(personId) || !memberIds.has(other.id)) {
          summary.warnings.push(`第 ${row.line ?? '?'} 行：${person ? person.name : '人物'} 与 ${other.name} 不都在「${group.name}」中，关系「${rel.label || '未命名'}」已跳过。`);
          continue;
        }
        const key = relationPairKey(group.id, personId, other.id);
        const existing = target.relations.find((r) => relationPairKey(r.constellationId, r.fromId, r.toId) === key);
        const label = String(rel.label || '').trim() || group.defaultRelation;
        if (existing) {
          let changed = false;
          if (label && existing.label !== label) { existing.label = label; changed = true; }
          if (rel.strength !== null && rel.strength !== undefined && relationStrengthValue(existing.strength) !== relationStrengthValue(rel.strength)) {
            existing.strength = relationStrengthValue(rel.strength); changed = true;
          }
          if (rel.startDate && (existing.startDate || '') !== rel.startDate) { existing.startDate = rel.startDate; changed = true; }
          if (rel.endDate && (existing.endDate || '') !== rel.endDate) { existing.endDate = rel.endDate; changed = true; }
          if (changed) summary.relationsUpdated += 1;
        } else {
          target.relations.push({
            id: uid('r'), constellationId: group.id, fromId: personId, toId: other.id, label,
            strength: rel.strength === null || rel.strength === undefined ? 3 : relationStrengthValue(rel.strength),
            startDate: rel.startDate || '', endDate: rel.endDate || '',
          });
          summary.relationsAdded += 1;
        }
      }
    });
    return summary;
  }
  function personByIdFrom(data, id) {
    return data.people.find((p) => p.id === id) || null;
  }

  function simulateImport(parsed, mode) {
    const target = mode === 'replace' ? emptyData() : cloneData(state.data);
    let summary;
    if (parsed.kind === 'data') summary = mergeFullData(target, parsed.data);
    else summary = applyRowsToData(target, parsed.rows);
    summary.warnings = [...(parsed.warnings || []), ...(summary.warnings || [])];
    const normalized = normalizeData(target);
    normalized.meta.demo = false;
    normalized.meta.updatedAt = Date.now();
    return { target: normalized, summary };
  }

  function getImportMode() {
    const el = $('#modalRoot input[name="importMode"]:checked');
    return el ? el.value : (state.modal?.mode || 'merge');
  }

  function beginImportText(text, sourceName = '') {
    if (!state.modal || state.modal.type !== 'data') return;
    if (state.mode !== 'edit') { toast('查看模式下为只读，请先切换到编辑模式。', 'warn'); return; }
    const mode = getImportMode();
    try {
      const parsed = parseImportText(text);
      const { summary } = simulateImport(parsed, mode);
      state.modal.stage = 'preview';
      state.modal.mode = mode;
      state.modal.parsed = parsed;
      state.modal.preview = summary;
      state.modal.error = '';
      state.modal.sourceName = sourceName;
      state.modal.paste = '';
      renderModal();
    } catch (err) {
      state.modal.error = err && err.message ? err.message : '无法解析导入内容。';
      renderModal();
    }
  }

  function handleImportFile(file) {
    if (!file) return;
    if (!state.modal || state.modal.type !== 'data') return;
    const ext = String(file.name || '').toLowerCase().split('.').pop();
    if (!['json', 'csv', 'tsv', 'txt', 'env'].includes(ext)) {
      state.modal.error = '仅支持 .json、.csv、.tsv、.txt 或 .env 文件。';
      renderModal();
      return;
    }
    if (file.size > 12 * 1024 * 1024) {
      state.modal.error = '文件超过 12MB，请拆分后再导入。';
      renderModal();
      return;
    }
    const reader = new FileReader();
    reader.onload = () => beginImportText(String(reader.result || ''), file.name || '');
    reader.onerror = () => {
      if (state.modal && state.modal.type === 'data') {
        state.modal.error = '读取文件失败，请重试。';
        renderModal();
      }
    };
    reader.readAsText(file, 'utf-8');
  }

  async function confirmPendingImport() {
    if (!state.modal || state.modal.type !== 'data' || state.modal.stage !== 'preview' || !state.modal.parsed) return;
    const mode = state.modal.mode || 'merge';
    let result;
    try {
      result = simulateImport(state.modal.parsed, mode);
    } catch (err) {
      state.modal.error = err && err.message ? err.message : '导入失败。';
      renderModal();
      return;
    }
    createSnapshot('before-import').catch(() => {});
    state.data = result.target;
    state.data.meta.demo = false;
    setOnboarded();
    state.demoBannerVisible = false;
    if (state.selectedPersonId && !personById(state.selectedPersonId)) {
      state.selectedPersonId = null;
      state.selectedContextId = null;
    }
    if (state.activeId !== 'all' && state.activeId !== UNGROUPED_ID && !constellationById(state.activeId)) {
      state.activeId = 'all';
      state.zoom = { scale: 1, tx: 0, ty: 0 };
    }
    persistData();
    closeModal();
    renderAll({ animate: true });
    const s = result.summary;
    const warnText = s.warnings && s.warnings.length ? `，${s.warnings.length} 条提醒` : '';
    toast(`导入完成：新增 ${s.peopleAdded} 人、${s.constellationsAdded} 个星座、${s.relationsAdded} 条关系${warnText}。`, 'success', 4200);
  }

  function renderImportPreviewModal() {
    const m = state.modal;
    const s = m.preview || {};
    const warnings = s.warnings || [];
    const cards = [
      ['新增人物', s.peopleAdded || 0, 'is-plus'],
      ['更新人物', s.peopleUpdated || 0, 'is-update'],
      ['新增星座', s.constellationsAdded || 0, 'is-plus'],
      ['新增关系', s.relationsAdded || 0, 'is-plus'],
    ].map(([label, value, cls]) => `<div class="summary-card"><div class="summary-value ${value ? cls : ''}">${value}</div><div class="summary-label">${label}</div></div>`).join('');
    const warningHtml = warnings.length
      ? `<div class="summary-warnings"><p class="summary-warnings-title">需要留意（${warnings.length}）</p><ul class="warning-list">${warnings.slice(0, 8).map((w) => `<li>${esc(w)}</li>`).join('')}</ul>${warnings.length > 8 ? `<p class="field-hint">还有 ${warnings.length - 8} 条提醒未显示。</p>` : ''}</div>`
      : '';
    const body = `<div class="import-summary">` +
      `<p class="modal-text">导入方式：<b>${m.mode === 'replace' ? '清空并替换' : '合并到当前数据'}</b>${m.sourceName ? ` · 来源：<b>${esc(m.sourceName)}</b>` : ''}</p>` +
      `<div class="summary-grid">${cards}</div>` +
      `<p class="field-hint">更新了 ${s.peopleUpdated || 0} 位人物、${s.relationsUpdated || 0} 条关系${s.constellationsUpdated ? `、${s.constellationsUpdated} 个星座` : ''}。</p>` +
      warningHtml +
      `<div class="summary-ok">${icon('i-check')}<span>确认后会立即写入当前浏览器，并自动保存。</span></div>` +
      `</div>`;
    return modalChrome({
      eyebrow: 'IMPORT PREVIEW',
      title: '导入预览',
      subtitle: '请先确认将要合并或替换的内容。',
      body,
      foot: `<button class="btn" type="button" data-action="back-import">${icon('i-arrow-left')}返回</button><button class="btn btn-primary" type="button" data-action="confirm-import">${icon('i-check')}确认导入</button>`,
      size: 'modal-lg',
    });
  }

  function openDataModal() {
    openModal({
      type: 'data',
      stage: 'input',
      mode: 'merge',
      parsed: null,
      preview: null,
      error: '',
      paste: '',
      sourceName: '',
    });
  }

  function dataFileStatusInfo() {
    const f = state.dataFile;
    if (!f.supported) {
      return { tone: 'warn', text: '当前浏览器不支持自动写入本地文件。仍可下载 .env 数据文件，并通过导入恢复。' };
    }
    if (!f.handle) {
      return { tone: '', text: '尚未绑定 .env 文件。点击“生成并自动同步 .env”，选择保存位置后即可自动写入。' };
    }
    if (f.status === 'needs-permission') {
      return { tone: 'warn', text: `已绑定 ${f.name || DATA_FILE_NAME}，但浏览器需要重新允许写入才能继续同步。` };
    }
    if (f.status === 'error') {
      return { tone: 'warn', text: `无法读写 ${f.name || DATA_FILE_NAME}，文件可能已被移动或删除。可以重新授权，或断开后重新绑定。` };
    }
    if (f.busy) {
      return { tone: '', text: `正在同步到 ${f.name || DATA_FILE_NAME}…` };
    }
    const when = f.lastSyncAt
      ? `，最近同步 ${new Date(f.lastSyncAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false })}`
      : '';
    return { tone: 'ok', text: `已绑定 ${f.name || DATA_FILE_NAME}${when}。之后的数据修改会自动写入。` };
  }

  function dataBackupSectionHtml(edit) {
    const b = backupStatusInfo();
    const persistent = state.backup.persistent === true
      ? '已启用浏览器持久存储'
      : state.backup.persistent === false
        ? '未启用持久存储，数据仍可能被浏览器回收'
        : '暂未获取持久存储状态';
    const snaps = (state.backup.snapshots || []).slice(0, 5);
    const rows = snaps.map((s) => {
      const actions = edit
        ? `<button class="btn btn-soft btn-sm" type="button" data-action="restore-snapshot" data-snapshot-id="${esc(s.id)}">${icon('i-arrow-left')}恢复</button>`
        : '';
      return `<div class="snapshot-row">` +
        `<span class="snapshot-main"><b>${backupTimeText(s.timestamp)} · ${esc(snapshotReasonLabel(s.reason))}</b><small>${s.peopleCount || 0} 人 · ${s.constellationCount || 0} 个星座 · ${s.relationCount || 0} 条显式关系</small></span>` +
        actions +
        `</div>`;
    }).join('');
    const snapList = rows
      ? `<div class="snapshot-list">${rows}</div>`
      : `<p class="field-hint">${state.backup.available ? '还没有本机快照。编辑并保存后会自动生成，也可以立即保存一份。' : '当前浏览器无法使用本机自动备份（IndexedDB 不可用），请定期导出 JSON / .env。'}</p>`;
    const actions = edit
      ? `<div class="data-actions">` +
        `<button class="btn btn-primary" type="button" data-action="save-snapshot">${icon('i-data')}立即保存快照</button>` +
        `<button class="btn btn-soft" type="button" data-action="request-persistent">${icon('i-lock')}申请持久存储</button>` +
        `</div>`
      : '';
    return `<section class="data-section backup-section">` +
      `<h3>本机自动备份与恢复</h3>` +
      `<p>除了 localStorage 和本地 .env 文件，应用会在本浏览器的 IndexedDB 中自动保存最近 ${SNAPSHOT_LIMIT} 份快照，用于误删、配额不足或本地存储被清理后的恢复。</p>` +
      `<div class="backup-summary">` +
      `<div class="backup-summary-item"><b>最近离线备份</b><span>${b.lastBackupAt ? backupTimeText(b.lastBackupAt) : '尚未导出'}</span></div>` +
      `<div class="backup-summary-item"><b>最近自动快照</b><span>${b.snapshotAt ? backupTimeText(b.snapshotAt) : '尚无'}（${b.snapshotCount} 份）</span></div>` +
      `<div class="backup-summary-item"><b>存储保护</b><span>${esc(persistent)}</span></div>` +
      `</div>` +
      `<p class="data-file-status is-${b.tone}">${icon(b.stale ? 'i-lock' : 'i-check')}<span>${esc(b.text)}</span></p>` +
      snapList +
      actions +
      `<p class="data-note">${icon('i-lock')}<span>自动快照和 localStorage 都只保存在本浏览器中；换浏览器、换设备或清理浏览器数据前，仍请导出 JSON / .env 离线备份。恢复快照前会先保存一份“恢复前”快照。</span></p>` +
      `</section>`;
  }

  function renderDataModal() {
    const m = state.modal;
    if (m.stage === 'preview') return renderImportPreviewModal();
    const edit = state.mode === 'edit';
    const viewNote = edit ? '' : `<div class="view-only-note">${icon('i-eye')}<span>当前为查看模式（只读）。仍然可以导出 JSON / CSV / .env 和生成 PDF；导入、载入示例和清空数据需要切换到编辑模式。</span></div>`;
    const exportSection = `<section class="data-section">` +
      `<h3>导出与备份</h3>` +
      `<p>JSON 是完整离线备份，包含所有人物、星座与显式关系；.env 是本应用的本地数据文件（已被 Git 忽略）；CSV 便于在表格软件里查看和批量编辑。导出 JSON / .env 会更新离线备份时间。</p>` +
      `<div class="data-actions">` +
      `<button class="btn btn-primary" type="button" data-action="export-all-json">${icon('i-download')}导出全部 JSON</button>` +
      `<button class="btn btn-soft" type="button" data-action="export-all-csv">${icon('i-download')}导出全部 CSV</button>` +
      `<button class="btn btn-soft" type="button" data-action="download-env">${icon('i-download')}下载 .env 数据文件</button>` +
      `<button class="btn btn-soft" type="button" data-action="download-template">${icon('i-download')}下载 CSV 模板</button>` +
      `</div>` +
      `<p class="data-note">${icon('i-lock')}<span>数据保存在当前浏览器（含本机自动快照）和（如已绑定的）本地 .env 文件中，不会上传到服务器。换浏览器、清理缓存或换设备前请先导出离线备份。</span></p>` +
      `</section>`;
    const dataFile = state.dataFile;
    const statusInfo = dataFileStatusInfo();
    let fileActions = '';
    if (dataFile.supported) {
      if (!dataFile.handle) {
        fileActions += `<button class="btn btn-primary" type="button" data-action="bind-data-file">${icon('i-link')}生成并自动同步 .env</button>`;
      } else if (dataFile.status === 'ready') {
        fileActions += `<button class="btn btn-soft" type="button" data-action="sync-data-file">${icon('i-check')}立即同步</button>` +
          `<button class="btn btn-soft" type="button" data-action="unbind-data-file">${icon('i-x')}断开</button>`;
      } else {
        fileActions += `<button class="btn btn-primary" type="button" data-action="reconnect-data-file">${icon('i-link')}重新授权并同步</button>` +
          `<button class="btn btn-soft" type="button" data-action="unbind-data-file">${icon('i-x')}断开</button>`;
      }
    }
    const dataFileSection = !edit ? '' : `<section class="data-section">` +
      `<h3>本地 .env 数据文件</h3>` +
      `<p>可以把全部人物资料保存为一个独立的 <code>star-map.env</code> 文件，便于备份和迁移。<code>*.env</code> 已被项目 <code>.gitignore</code> 忽略，不会被 Git / GitHub 上传。</p>` +
      (fileActions ? `<div class="data-actions">${fileActions}</div>` : '') +
      `<p class="data-file-status${statusInfo.tone ? ` is-${statusInfo.tone}` : ''}">${icon(statusInfo.tone === 'ok' ? 'i-check' : statusInfo.tone === 'warn' ? 'i-lock' : 'i-data')}<span>${esc(statusInfo.text)}</span></p>` +
      `<p class="data-note">${icon('i-lock')}<span>自动同步只在本地浏览器与所选文件之间进行，不上传网络。首次需要选择保存位置；之后每次修改会自动写入。若浏览器不支持，下载 .env 后用下方导入恢复。</span></p>` +
      `</section>`;
    const importSection = !edit ? '' : `<section class="data-section">` +
      `<h3>导入人物与星座</h3>` +
      `<p>支持一次导入很多人。可以导入完整 JSON 备份、单人物 JSON、人物对象数组、带表头的 CSV / TSV，或本应用的 .env 数据文件。</p>` +
      `<div class="import-mode">` +
      `<label class="radio-option"><input type="radio" name="importMode" value="merge" ${m.mode !== 'replace' ? 'checked' : ''}><span><b>合并到当前数据</b><small>按编号匹配人物、按名称匹配星座，保留现有内容。</small></span></label>` +
      `<label class="radio-option"><input type="radio" name="importMode" value="replace" ${m.mode === 'replace' ? 'checked' : ''}><span><b>清空并替换</b><small>导入前会清空现有全部数据，请先导出备份。</small></span></label>` +
      `</div>` +
      `<div class="or-line">选择或拖入文件</div>` +
      `<button class="file-drop" type="button" data-action="choose-import-file">${icon('i-upload')}<span><b>选择 JSON / CSV / TSV / .env 文件</b><small>也可以把文件拖到这里</small></span></button>` +
      `<input id="dataFileInput" type="file" accept=".json,.csv,.tsv,.txt,.env,application/json,text/csv,text/tab-separated-values,text/plain" hidden>` +
      `<div class="or-line">或者粘贴内容</div>` +
      `<textarea id="dataPaste" class="paste-area" spellcheck="false" placeholder="在这里粘贴 JSON、CSV 或 .env 文本…" aria-label="粘贴导入内容">${esc(m.paste || '')}</textarea>` +
      `<div class="data-actions">` +
      `<button class="btn btn-soft" type="button" data-action="parse-paste">${icon('i-upload')}解析粘贴内容</button>` +
      `<button class="btn btn-soft" type="button" data-action="download-template">${icon('i-download')}下载 CSV 模板</button>` +
      `</div>` +
      `<div class="template-hint"><b>CSV 列：</b><code>编号,姓名,出生日期,职务,性格,备注,星座,关系</code><br><b>星座：</b><code>星座名:类型:角色</code>，多个用 <code>|</code> 分隔；类型可写 宿舍 / 班级 / 社团 / 自定义。<br><b>关系：</b><code>星座名:对方编号:关系</code>，多个用 <code>;</code> 分隔。</div>` +
      `<p class="modal-error import-error" data-modal-error ${m.error ? '' : 'hidden'}>${esc(m.error || '')}</p>` +
      `</section>`;
    const dangerSection = !edit ? '' : `<section class="data-section danger-zone">` +
      `<h3>数据管理</h3>` +
      `<p>载入示例会替换当前全部数据；清空会删除当前浏览器里的所有人物、星座与关系。</p>` +
      `<div class="data-actions">` +
      `<button class="btn btn-soft" type="button" data-action="load-demo">${icon('i-sparkle')}载入示例星图</button>` +
      `<button class="btn btn-danger" type="button" data-action="clear-all">${icon('i-trash')}清空全部数据</button>` +
      `</div>` +
      `</section>`;
    const backupSection = dataBackupSectionHtml(edit);
    const body = `<div class="data-body">${viewNote}${backupSection}${exportSection}${dataFileSection}${importSection}${dangerSection}</div>`;
    return modalChrome({
      eyebrow: 'DATA',
      title: '数据',
      subtitle: '导入、导出、本地数据文件与备份。数据只保存在你的浏览器和本地文件中。',
      body,
      foot: `<button class="btn" type="button" data-action="close-modal">关闭</button>`,
      size: 'modal-lg',
    });
  }

  /* =========================================================
     PDF / 打印
     ========================================================= */
  let pdfBusy = false;

  function pdfOptionSummaryText(groupCount, personCount, graph) {
    return `已选 ${groupCount} 个星座 · ${personCount} 位人物 · 关系图${graph ? '已开启' : '已关闭'}`;
  }

  function openPdfModal() {
    if (pdfBusy) {
      toast('PDF 正在生成中，请等下载完成后再试。', 'info', 2400);
      return;
    }
    if (state.modal) return;
    const groups = getGroupViews();
    const groupIds = new Set();
    const personIds = new Set();
    if (state.activeId === 'all') {
      for (const group of groups) groupIds.add(group.id);
      for (const person of state.data.people) personIds.add(person.id);
    } else {
      const group = groups.find((item) => item.id === state.activeId);
      if (group) {
        groupIds.add(group.id);
        for (const membership of group.members) personIds.add(membership.personId);
      }
    }
    if (!groups.length && !state.data.people.length) {
      toast('还没有可以导出的人物或星座。', 'warn');
      return;
    }
    openModal({
      type: 'pdf',
      groupIds: Array.from(groupIds),
      peopleIds: Array.from(personIds),
      graph: true,
      error: '',
    });
  }

  function readPdfFormOptions() {
    const form = $('#pdfForm');
    if (!form) return { groups: [], people: [], graph: true };
    return {
      groups: $$('input[name="pdfGroups"]:checked', form).map((input) => input.value),
      people: $$('input[name="pdfPeople"]:checked', form).map((input) => input.value),
      graph: !!(form.querySelector('input[name="pdfGraph"]') || {}).checked,
    };
  }

  function updatePdfSummary() {
    const form = $('#pdfForm');
    if (!form) return;
    const allGroups = $$('input[name="pdfGroups"]', form);
    const allPeople = $$('input[name="pdfPeople"]', form);
    const groupCount = allGroups.filter((input) => input.checked).length;
    const personCount = allPeople.filter((input) => input.checked).length;
    const graph = !!(form.querySelector('input[name="pdfGraph"]') || {}).checked;
    const summary = $('#modalRoot [data-pdf-summary]');
    if (summary) {
      summary.textContent = pdfOptionSummaryText(groupCount, personCount, graph);
      summary.classList.toggle('is-empty', groupCount + personCount === 0);
    }
    const groupLabel = $('#modalRoot [data-pdf-groups-count]');
    if (groupLabel) groupLabel.textContent = `${groupCount} / ${allGroups.length} 个`;
    const peopleLabel = $('#modalRoot [data-pdf-people-count]');
    if (peopleLabel) peopleLabel.textContent = `${personCount} / ${allPeople.length} 位`;
  }

  function setAllPdfOptions(select) {
    const form = $('#pdfForm');
    if (!form) return;
    $$('input[name="pdfGroups"], input[name="pdfPeople"]', form).forEach((input) => {
      input.checked = select;
    });
    const graph = form.querySelector('input[name="pdfGraph"]');
    if (select && graph) graph.checked = true;
    const filter = form.querySelector('[data-pdf-person-filter]');
    if (filter) filter.value = '';
    $$('[data-pdf-person-row]', form).forEach((row) => { row.hidden = false; });
    if (state.modal && state.modal.type === 'pdf') {
      state.modal.groupIds = select ? getGroupViews().map((group) => group.id) : [];
      state.modal.peopleIds = select ? state.data.people.map((person) => person.id) : [];
      state.modal.graph = !!(graph && graph.checked);
      state.modal.error = '';
    }
    modalError('');
    updatePdfSummary();
  }

  function validatePdfOptions(options) {
    if (!options.groups.length && !options.people.length) {
      modalError('至少选择一个星座或一位人物，再生成 PDF。');
      return false;
    }
    const payload = buildPdfHtml(options);
    if (!payload.html) {
      modalError('没有可导出的内容，请检查当前选择。');
      return false;
    }
    return true;
  }

  async function savePdfForm() {
    const options = readPdfFormOptions();
    if (!validatePdfOptions(options)) return;
    if (pdfBusy) {
      modalError('PDF 正在生成中，请稍候…');
      return;
    }
    closeModal();
    await downloadPdf(options);
  }

  function savePdfPrint() {
    const options = readPdfFormOptions();
    if (!validatePdfOptions(options)) return;
    if (pdfBusy) {
      modalError('PDF 正在生成中，请稍候…');
      return;
    }
    closeModal();
    printPdf(options);
  }

  function renderPdfModal() {
    const m = state.modal;
    const groups = getGroupViews();
    const groupSet = new Set(m.groupIds || []);
    const peopleSet = new Set(m.peopleIds || []);
    const selectedGroups = groups.filter((group) => groupSet.has(group.id)).length;
    const selectedPeople = state.data.people.filter((person) => peopleSet.has(person.id)).length;
    const graph = m.graph !== false;
    const groupRows = groups.map((group) => {
      const checked = groupSet.has(group.id);
      return `<label class="pdf-pick-row" data-pdf-group-row>` +
        `<input type="checkbox" name="pdfGroups" value="${esc(group.id)}" data-pdf-group ${checked ? 'checked' : ''}>` +
        `<span class="pdf-pick-main"><span class="pdf-pick-orb" style="--c:${safeColor(group.color)}">${starGlyphSvg()}</span>` +
        `<span class="pdf-pick-name">${esc(group.name)}</span></span>` +
        `<span class="pdf-pick-meta">${group.members.length} 人${group.virtual ? ' · 散星' : ''}</span>` +
        `</label>`;
    }).join('');
    const personRows = state.data.people.map((person) => {
      const checked = peopleSet.has(person.id);
      const search = `${person.name || ''} ${person.code || ''}`.toLowerCase();
      const count = getMemberships(person.id).length;
      return `<label class="pdf-pick-row" data-pdf-person-row data-search-text="${esc(search)}">` +
        `<input type="checkbox" name="pdfPeople" value="${esc(person.id)}" data-pdf-person ${checked ? 'checked' : ''}>` +
        `<span class="pdf-pick-main"><span class="pdf-pick-name">${esc(person.name || '未命名')}</span>` +
        `<span class="pdf-pick-code">${esc(person.code || '—')}</span></span>` +
        `<span class="pdf-pick-meta">${count} 个星座</span>` +
        `</label>`;
    }).join('');
    const emptyGroups = `<div class="pdf-pick-empty">还没有星座。你仍然可以只导出人物档案。</div>`;
    const emptyPeople = `<div class="pdf-pick-empty">还没有人物。你仍然可以只导出星座名册。</div>`;
    const body = `<form id="pdfForm" class="pdf-form" data-form="pdf">` +
      `<div class="modal-error" data-modal-error ${m.error ? '' : 'hidden'}>${esc(m.error || '')}</div>` +
      `<p class="pdf-export-note">${icon('i-pdf')}<span>选择这次要收进 PDF 的星座和人物。星座会带出完整成员名册与关系；人物勾选只控制个人档案页。导出只读取数据，不会改动已保存的内容。</span></p>` +
      `<div class="pdf-options">` +
      `<section class="pdf-options-section">` +
      `<div class="pdf-options-head"><div><h3>星座与关系图</h3><p>勾选要收录的星座；是否绘制星图由下面的开关单独控制。</p></div>` +
      `<div class="pdf-option-actions">` +
      `<button class="btn btn-ghost btn-sm" type="button" data-action="pdf-select-all">全选</button>` +
      `<button class="btn btn-ghost btn-sm" type="button" data-action="pdf-clear-all">清空</button>` +
      `</div></div>` +
      `<label class="pdf-graph-toggle"><input type="checkbox" name="pdfGraph" ${graph ? 'checked' : ''}>` +
      `<span><b>包含关系星图</b><small>开启时加入总览和每个星座的星图页；关闭后只保留名册、关系文字与人物档案。</small></span></label>` +
      `<div class="pdf-pick-list" data-pdf-groups>${groupRows || emptyGroups}</div>` +
      `</section>` +
      `<section class="pdf-options-section">` +
      `<div class="pdf-options-head"><div><h3>人物档案</h3><p>选择要为哪些人物生成个人档案页。</p></div>` +
      `<span class="pdf-count" data-pdf-people-count>${selectedPeople} / ${state.data.people.length} 位</span></div>` +
      `<input class="field-input" type="search" data-pdf-person-filter placeholder="筛选姓名或编号…" aria-label="筛选要导出的人物" autocomplete="off">` +
      `<div class="pdf-pick-list" data-pdf-people>${personRows || emptyPeople}</div>` +
      `</section>` +
      `</div>` +
      `<p class="pdf-save-hint">${icon('i-download')}<span>点击“下载 PDF”会直接保存到本地；也可以选择“系统打印”，在打印窗口里选择“另存为 PDF”。导出只读取数据，不会改动已保存的内容。</span></p>` +
      `</form>`;
    const foot = `<div class="foot-left pdf-export-summary" data-pdf-summary>${esc(pdfOptionSummaryText(selectedGroups, selectedPeople, graph))}</div>` +
      `<button class="btn" type="button" data-action="close-modal">取消</button>` +
      `<button class="btn btn-soft" type="button" data-action="pdf-print">${icon('i-pdf')}系统打印</button>` +
      `<button class="btn btn-primary" type="submit" form="pdfForm">${icon('i-download')}下载 PDF</button>`;
    return modalChrome({
      eyebrow: 'EXPORT PDF',
      title: '导出 PDF',
      subtitle: '选择要收进 PDF 的星座和人物；导出不会修改你的资料。',
      body,
      foot,
      size: 'modal-lg pdf-modal',
    });
  }

  function pdfSafeName(person) {
    return person ? (person.name || '未命名') : '未知人物';
  }
  function pdfScopeData(options) {
    const explicit = options && typeof options === 'object';
    const allGroups = getGroupViews();
    let groups;
    let people;
    let all;
    if (explicit) {
      const groupIds = new Set(Array.isArray(options.groups) ? options.groups : []);
      const personIds = new Set(Array.isArray(options.people) ? options.people : []);
      groups = allGroups.filter((g) => groupIds.has(g.id));
      people = state.data.people.filter((p) => personIds.has(p.id));
      all = groups.length === allGroups.length &&
        allGroups.every((g) => groupIds.has(g.id)) &&
        people.length === state.data.people.length;
    } else {
      all = state.activeId === 'all';
      if (all) {
        groups = allGroups;
        people = state.data.people.slice();
      } else {
        const group = getGroupView(state.activeId);
        groups = group ? [group] : [];
        const ids = new Set(groups.flatMap((g) => g.members.map((m) => m.personId)));
        people = state.data.people.filter((p) => ids.has(p.id));
      }
    }
    const singleGroup = groups.length === 1 ? groups[0] : null;
    let title = '自定义星图';
    if (all) title = '全部星图';
    else if (!groups.length) title = '人物档案';
    else if (singleGroup) title = singleGroup.name;
    const graph = explicit ? options.graph !== false : true;
    return {
      all,
      groups,
      people,
      title,
      graph,
      includeOverview: graph && (all || groups.length > 1),
      singleGroupId: all ? null : (singleGroup ? singleGroup.id : null),
    };
  }
  function pdfChunk(list, size) {
    const out = [];
    for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
    return out;
  }
  function pdfCoverStarsSvg() {
    let seed = hashStr('star-map-pdf-cover');
    const rand = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const dots = [];
    for (let i = 0; i < 160; i += 1) {
      const x = (rand() * 1200).toFixed(1);
      const y = (rand() * 700).toFixed(1);
      const r = (0.45 + rand() * 1.35).toFixed(2);
      const o = (0.14 + rand() * 0.6).toFixed(2);
      const tint = rand() > 0.88 ? '#f4d58d' : '#f4f7ff';
      dots.push(`<circle cx="${x}" cy="${y}" r="${r}" fill="${tint}" fill-opacity="${o}"/>`);
    }
    const points = [[160, 150], [280, 240], [415, 170], [530, 285], [690, 195], [860, 300], [1010, 180], [1090, 360]];
    let lines = '';
    for (let i = 1; i < points.length; i += 1) {
      const a = points[i - 1];
      const b = points[i];
      lines += `<path d="M${a[0]} ${a[1]}L${b[0]} ${b[1]}" stroke="#9fb7ee" stroke-opacity="0.14" stroke-width="1"/>`;
    }
    for (const p of points) dots.push(`<circle cx="${p[0]}" cy="${p[1]}" r="2.4" fill="#ffe3a4" fill-opacity="0.85"/>`);
    return `<svg class="pdf-cover-stars" viewBox="0 0 1200 700" preserveAspectRatio="xMidYMid slice" aria-hidden="true">` +
      `<g>${dots.join('')}</g>${lines}</svg>`;
  }
  function pdfCoverPageHtml(scope) {
    const realGroupCount = scope.groups.filter((g) => !g.virtual).length;
    const relationCount = scope.groups.reduce((sum, g) => sum + (g.virtual ? 0 : groupPairCount(g.members.length)), 0);
    const chips = scope.groups.slice(0, 7).map((g) =>
      `<span class="scope-chip"><span class="scope-dot" style="--c:${g.color}"></span>${esc(g.name)}</span>`
    ).join('');
    const more = scope.groups.length > 7 ? `<span class="scope-chip">+${scope.groups.length - 7}</span>` : '';
    const title = scope.title;
    const titleSize = title.length > 12 ? 28 : (title.length > 8 ? 32 : 38);
    const kicker = scope.all
      ? 'COMPLETE STAR ATLAS'
      : scope.groups.length > 1
        ? 'CUSTOM STAR ATLAS'
        : scope.groups.length === 1
          ? 'CONSTELLATION FILE'
          : 'PERSON FILES';
    const intro = scope.all
      ? `把散落在不同关系里的同一个人，连成一张可以翻阅的星图。本册收录 ${scope.people.length} 位人物的档案与 ${scope.groups.length} 个星座的关系全貌。`
      : scope.groups.length > 1
        ? `这是从星图中选出的一个片段：${scope.groups.length} 个星座的关系与 ${scope.people.length} 位人物的档案。`
        : scope.groups.length === 1
          ? `这是「${title}」的星座档案。星图里的每一颗星都是一位真实存在的人，每一条线都是一段被记住的关系。`
          : `本册收录 ${scope.people.length} 位人物的档案，按你的选择整理成册。`;
    const scopeBlock = scope.groups.length
      ? `<div class="pdf-cover-scope"><small>星座范围</small><div class="scope-chips">${chips}${more}</div></div>`
      : '';
    return `<section class="pdf-page pdf-cover">` +
      pdfCoverStarsSvg() +
      `<div class="pdf-cover-top">` +
      `<div class="pdf-cover-brand"><span class="pdf-cover-mark">${starGlyphSvg()}</span><span><small>STAR ATLAS</small><strong>人物星图</strong></span></div>` +
      `<div class="pdf-cover-date">${esc(todayText())}<br>关系档案</div>` +
      `</div>` +
      `<div class="pdf-cover-main">` +
      `<span class="kicker">${kicker}</span>` +
      `<h1 style="font-size:${titleSize}pt">${esc(title)}</h1>` +
      `<p>${esc(intro)}</p>` +
      `</div>` +
      `<div class="pdf-cover-bottom">` +
      `<div class="pdf-cover-stats">` +
      `<div class="pdf-cover-stat"><b>${scope.people.length}</b><span>人物</span></div>` +
      `<div class="pdf-cover-stat"><b>${realGroupCount}</b><span>星座</span></div>` +
      `<div class="pdf-cover-stat"><b>${relationCount}</b><span>星座内关系对</span></div>` +
      `</div>` +
      scopeBlock +
      `</div>` +
      `</section>`;
  }
  function pdfPageHeadHtml({ eyebrow, title, small = '', meta = '', right = '' }) {
    return `<header class="pdf-page-head">` +
      `<div><span class="eyebrow">${esc(eyebrow)}</span>` +
      `<h2>${esc(title)}${small ? `<small>${esc(small)}</small>` : ''}</h2>` +
      `${meta ? `<p class="head-meta">${esc(meta)}</p>` : ''}</div>` +
      `${right ? `<div class="head-right">${right}</div>` : ''}` +
      `</header>`;
  }
  function pdfFootHtml(label, page, total) {
    return `<footer class="pdf-foot"><span>人物星图 · ${esc(label)}</span><span>${page} / ${total}</span></footer>`;
  }
  function pdfMapSvgHtml(groups, allView, label) {
    if (!groups.length) {
      return `<div class="pdf-table-empty">这个范围内还没有可以绘制的星图。</div>`;
    }
    const rects = allView ? computeCardRects(groups.length) : [];
    let clusters = '';
    let scenery = '';
    let edges = '';
    let labels = '';
    let nodes = '';
    groups.forEach((group, gi) => {
      const rect = allView ? rects[gi] : { x: 0, y: 0, w: MAP_W, h: MAP_H };
      const inner = allView
        ? { x: rect.x + 24, y: rect.y + 60, w: rect.w - 48, h: rect.h - 74 }
        : { x: 28, y: 16, w: MAP_W - 56, h: MAP_H - 32 };
      const ellipse = starEllipse(inner);
      const nodeScale = allView ? (groups.length === 1 ? 1.1 : groups.length <= 4 ? 0.92 : 0.84) : 1.18;
      const nameSize = allView ? (groups.length === 1 ? 15 : 12.8) : 15.5;
      const codeSize = allView ? (groups.length === 1 ? 10 : 9.4) : 10.4;
      const labelFontSize = allView ? 10 : 11;
      let labelMaxWidth = allView ? Math.min(140, Math.max(96, rect.w * 0.32)) : (group.members.length > 30 ? 130 : group.members.length > 16 ? 160 : 190);
      if (allView && groups.length > 9) labelMaxWidth = Math.min(labelMaxWidth, 112);
      if (allView) {
        clusters += buildClusterCard(group, rect, false, true);
      } else {
        scenery += `<ellipse class="nebula-soft" cx="${ellipse.cx.toFixed(1)}" cy="${ellipse.cy.toFixed(1)}" rx="${ellipse.rx.toFixed(1)}" ry="${ellipse.ry.toFixed(1)}" style="--c:${group.color}"/>` +
          `<ellipse class="orbit-ring" cx="${ellipse.cx.toFixed(1)}" cy="${ellipse.cy.toFixed(1)}" rx="${(ellipse.rx * 0.94).toFixed(1)}" ry="${(ellipse.ry * 0.94).toFixed(1)}" style="--c:${group.color}"/>`;
      }
      const parts = buildGroupParts(group, inner, {
        focusId: null,
        coSet: new Set(),
        linkSource: null,
        pulseId: null,
        isPrint: true,
        nodeScale,
        nameSize,
        codeSize,
        labelMaxWidth,
        labelFontSize,
        ignoreTimeline: true,
      });
      edges += parts.edges;
      labels += parts.labels;
      nodes += parts.nodes;
    });
    return `<div class="pdf-map-card"><svg class="pdf-map-svg" viewBox="0 0 ${MAP_W} ${MAP_H}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="${esc(label)}星图">` +
      `<g class="scene">` +
      `<g class="ambient">${ambientStarsSvg()}</g>` +
      scenery + clusters +
      `<g class="edges">${edges}</g>` +
      `<g class="labels">${labels}</g>` +
      `<g class="nodes">${nodes}</g>` +
      `</g></svg></div>`;
  }
  function pdfOverviewPagesHtml(scope) {
    const chunks = pdfChunk(scope.groups, 6);
    if (!chunks.length) return [];
    return chunks.map((chunk, index) => {
      const title = chunks.length > 1 ? `星图总览 ${index + 1} / ${chunks.length}` : '星图总览';
      const head = pdfPageHeadHtml({
        eyebrow: 'CONSTELLATION ATLAS',
        title,
        small: `${chunk.length} 个星座`,
        meta: `人物 ${scope.people.length} 位 · 当前显示第 ${index * 6 + 1}–${index * 6 + chunk.length} 个星座`,
        right: `<b>${esc(scope.title)}</b><br>${esc(todayText())}`,
      });
      return { className: 'pdf-overview-page', html: head + pdfMapSvgHtml(chunk, true, scope.title) };
    });
  }
  function pdfConstellationPagesHtml(group, scope, includeMap = true) {
    const typeName = group.virtual ? '散星' : typeInfo(group.type).name;
    const memberChunks = pdfChunk(group.members, 10);
    const relations = group.virtual ? [] : explicitRelationsForGroup(group.id);
    const relationChunks = pdfChunk(relations, 8);
    const infoCount = Math.max(1, memberChunks.length, relationChunks.length);
    const pageRight = `<b>${esc(scope.title)}</b><br>${esc(todayText())}`;
    const mapHead = pdfPageHeadHtml({
      eyebrow: 'CONSTELLATION MAP',
      title: group.name,
      small: `${typeName} · ${group.members.length} 人`,
      meta: group.description || (group.virtual ? '尚未加入任何星座的人物' : '星座内情境关系会自动生成，显式标注会覆盖默认关系。'),
      right: pageRight,
    });
    const pages = [];
    if (includeMap) {
      pages.push({
        className: 'pdf-map-page',
        html: mapHead + pdfMapSvgHtml([group], false, group.name),
      });
    }
    const pairCount = group.virtual ? 0 : groupPairCount(group.members.length);
    const contextText = group.virtual
      ? '散星尚未加入任何星座，因此没有自动生成的星座内关系。'
      : pairCount
        ? `同星座 ${group.members.length} 位成员之间共有 ${pairCount} 对关系；未单独标注的关系默认是「${group.defaultRelation || '成员'}」。`
        : '星座内成员不足两位，暂时没有关系。';
    for (let pageIndex = 0; pageIndex < infoCount; pageIndex += 1) {
      const memberChunk = memberChunks[pageIndex] || [];
      const relationChunk = relationChunks[pageIndex] || [];
      const rows = memberChunk.map((membership) => {
        const person = personById(membership.personId);
        if (!person) return '';
        return `<tr><td class="code-cell">${esc(person.code)}</td><td class="name-cell">${esc(person.name)}</td>` +
          `<td>${esc(membership.role || '—')}</td><td>${esc(birthDateText(person.birthDate))}</td><td class="muted-cell">${esc(person.role || '—')}</td></tr>`;
      }).filter(Boolean).join('');
      const table = rows
        ? `<table class="pdf-table"><thead><tr><th>编号</th><th>姓名</th><th>角色</th><th>出生日期</th><th>职务</th></tr></thead><tbody>${rows}</tbody></table>`
        : '';
      const relationRows = relationChunk.map((rel) => {
        const a = personById(rel.fromId);
        const b = personById(rel.toId);
        if (!a || !b) return '';
        return `<div class="pdf-rel-row"><b>${esc(a.name)}</b><span>↔</span><b>${esc(b.name)}</b><span class="rel-tagline">${esc(rel.label)} · 强度 ${relationStrengthValue(rel.strength)} · ${esc(relationPeriodText(rel))}</span></div>`;
      }).filter(Boolean).join('');
      const memberPanel = rows
        ? `<div class="pdf-panel"><h3>成员名册${infoCount > 1 ? ` · ${pageIndex + 1} / ${infoCount}` : ''}</h3>${table}</div>`
        : '';
      let relationPanel = '';
      if (pageIndex === 0) {
        relationPanel = `<div class="pdf-panel">` +
          `<h3>显式关系标注</h3>` +
          `<div class="pdf-rel-context"><b>${esc(group.defaultRelation || typeName)}</b><span> · ${esc(contextText)}</span></div>` +
          `${relationRows ? `<div class="pdf-rel-list">${relationRows}</div>` : `<div class="pdf-empty">${group.virtual ? '散星不生成自动关系，也没有需要列出的显式关系。' : '还没有单独修改过的关系。修改关系后，会在这里列出。'}</div>`}` +
          `</div>`;
      } else if (relationRows) {
        relationPanel = `<div class="pdf-panel"><h3>显式关系标注 · 续</h3><div class="pdf-rel-list">${relationRows}</div></div>`;
      }
      const content = memberPanel + relationPanel;
      const single = !(memberPanel && relationPanel);
      const head = pdfPageHeadHtml({
        eyebrow: 'CONSTELLATION RECORD',
        title: group.name,
        small: `${typeName} · ${group.members.length} 人`,
        meta: infoCount > 1 ? `成员名册与关系标注 · 第 ${pageIndex + 1} / ${infoCount} 页` : (group.description || (group.virtual ? '尚未加入任何星座的人物' : '星座内情境关系会自动生成，显式标注会覆盖默认关系。')),
        right: pageRight,
      });
      pages.push({
        className: 'pdf-info-page',
        html: head + `<div class="pdf-info-grid${single ? ' single' : ''}">${content || '<div class="pdf-table-empty">这个星座里还没有成员。</div>'}</div>`,
      });
    }
    return pages;
  }
  function pdfPersonPageHtml(person, scope) {
    const memberships = getMemberships(person.id);
    const preferredGroup = scope.singleGroupId || null;
    const color = personColor(person.id, preferredGroup);
    const age = ageOf(person.birthDate);
    const birth = person.birthDate ? `${birthDateText(person.birthDate)}${age !== null ? `（${age} 岁）` : ''}` : '未填写';
    const chips = memberships.length
      ? memberships.map(({ constellation, membership }) =>
        `<span class="pdf-chip" style="--c:${constellation.color}"><span class="dot"></span>${esc(constellation.name)}${membership.role ? ` · ${esc(membership.role)}` : ''}</span>`
      ).join('')
      : `<span class="pdf-chip" style="--c:#9aa7c7"><span class="dot"></span>散星</span>`;
    const relationBlocks = memberships.map(({ constellation, membership }) => {
      const explicit = explicitRelationsForPerson(person.id, constellation.id);
      const rows = explicit.map((rel) => {
        const otherId = rel.fromId === person.id ? rel.toId : rel.fromId;
        const other = personById(otherId);
        return `<div class="pdf-rel-row"><b>与 ${esc(pdfSafeName(other))}</b><span class="rel-tagline">${esc(rel.label)} · 强度 ${relationStrengthValue(rel.strength)} · ${esc(relationPeriodText(rel))} · ${esc(constellation.name)}</span></div>`;
      }).join('');
      const others = Math.max(0, constellation.members.length - 1);
      const defaultText = others
        ? `与同星座其他 ${others} 位成员默认为「${constellation.defaultRelation || typeInfo(constellation.type).defaultRelation}」${explicit.length ? '；单独标注的关系如下。' : '。'}`
        : '这个星座暂时只有自己一位成员。';
      return `<div class="pdf-rel-block">` +
        `<div class="pdf-rel-context"><b>${esc(constellation.name)}</b><span> · ${esc(typeInfo(constellation.type).name)}${membership.role ? ` · ${esc(membership.role)}` : ''}</span></div>` +
        `<p class="pdf-panel-sub">${esc(defaultText)}</p>` +
        `${rows ? `<div class="pdf-rel-list">${rows}</div>` : ''}` +
        `</div>`;
    }).join('');
    const head = pdfPageHeadHtml({
      eyebrow: 'PERSON PROFILE',
      title: person.name || '未命名',
      small: person.code,
      meta: `${person.role || '未填写职务'} · ${memberships.length} 个星座`,
      right: `<b>${esc(scope.title)}</b><br>${esc(todayText())}`,
    });
    const body = `<div class="pdf-profile-body">` +
      `<div class="pdf-profile-main">` +
      `<div class="pdf-person-card" style="--c:${color}"><span class="pdf-orb">${starGlyphSvg()}</span><div><h3>${esc(person.name || '未命名')}</h3><p class="pdf-role">${esc(person.role || '未填写职务')} · 编号 ${esc(person.code)}</p></div></div>` +
      `<div class="pdf-panel"><h3>基本信息</h3><table class="pdf-facts">` +
      `<tr><th>编号</th><td>${esc(person.code)}</td></tr>` +
      `<tr><th>出生日期</th><td>${esc(birth)}</td></tr>` +
      `<tr><th>职务</th><td>${esc(person.role || '未填写')}</td></tr>` +
      `<tr><th>性格</th><td>${esc(person.personality || '未填写')}</td></tr>` +
      `<tr><th>备注</th><td>${esc(person.notes || '未填写')}</td></tr>` +
      `</table></div>` +
      `</div>` +
      `<div class="pdf-profile-side">` +
      `<div class="pdf-panel"><h3>所在星座</h3><div class="pdf-chips">${chips}</div>` +
      `<p class="pdf-panel-sub">同一个人可以重复出现在多个星座里；每加入一个星座，就会自动形成一套新的情境关系。</p></div>` +
      `<div class="pdf-panel"><h3>星座内关系</h3>${relationBlocks || '<p class="pdf-empty">这位人物还没有加入任何星座，当前显示为散星。</p>'}</div>` +
      `</div>` +
      `</div>`;
    return head + body;
  }
  function buildPdfHtml(options) {
    const scope = pdfScopeData(options);
    if (!scope.people.length && !scope.groups.length) {
      return { title: '人物星图', html: '', pageCount: 0, scopeLabel: '全部星图' };
    }
    const pages = [];
    pages.push({ cover: true, html: pdfCoverPageHtml(scope) });
    if (scope.includeOverview) {
      for (const page of pdfOverviewPagesHtml(scope)) pages.push(page);
    }
    for (const group of scope.groups) {
      for (const page of pdfConstellationPagesHtml(group, scope, scope.graph)) pages.push(page);
    }
    for (const person of scope.people) pages.push({ html: pdfPersonPageHtml(person, scope) });
    const total = pages.length;
    const html = pages.map((page, index) => page.cover
      ? page.html
      : `<section class="pdf-page ${page.className || ''}">${page.html}${pdfFootHtml(scope.title, index + 1, total)}</section>`
    ).join('');
    return {
      title: `人物星图 · ${scope.title}`,
      html,
      pageCount: total,
      scopeLabel: scope.title,
    };
  }
  function printPdf(options) {
    const payload = buildPdfHtml(options);
    if (!payload.html) {
      toast('当前没有可以生成 PDF 的人物或星座。', 'warn');
      return null;
    }
    const root = $('#printRoot');
    if (!root) {
      toast('打印区域不可用，请刷新页面后重试。', 'error');
      return null;
    }
    root.innerHTML = payload.html;
    const previousTitle = document.title;
    document.title = payload.title;
    const restoreTitle = () => { document.title = previousTitle; };
    window.addEventListener('afterprint', restoreTitle, { once: true });
    toast(`已生成 ${payload.pageCount} 页打印版，请在打印窗口选择“另存为 PDF”。`, 'info', 4200);
    window.print();
    setTimeout(restoreTitle, 400);
    return payload;
  }

  function pdfDataUrlBytes(dataUrl) {
    const comma = String(dataUrl || '').indexOf(',');
    if (comma < 0) throw new Error('PDF 图像数据无效。');
    const binary = atob(String(dataUrl).slice(comma + 1));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }

  function pdfJpegInfo(bytes) {
    if (!bytes || bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
    let i = 2;
    while (i + 3 < bytes.length) {
      if (bytes[i] !== 0xff) { i += 1; continue; }
      while (i < bytes.length && bytes[i] === 0xff) i += 1;
      if (i >= bytes.length) break;
      const marker = bytes[i];
      i += 1;
      if (marker === 0xd8 || marker === 0xd9 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
      if (i + 1 >= bytes.length) break;
      const segmentLength = (bytes[i] << 8) | bytes[i + 1];
      if (segmentLength < 2) break;
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        if (i + 7 >= bytes.length) break;
        return {
          height: (bytes[i + 3] << 8) | bytes[i + 4],
          width: (bytes[i + 5] << 8) | bytes[i + 6],
          components: bytes[i + 7],
        };
      }
      i += segmentLength;
    }
    return null;
  }

  function buildImagePdfBytes(pageImages) {
    const ptPerMm = 72 / 25.4;
    const pageW = 297 * ptPerMm;
    const pageH = 210 * ptPerMm;
    const marginX = 11;
    const marginTop = 10;
    const contentW = 275;
    const contentH = 190;
    const encoder = new TextEncoder();
    const chunks = [];
    let length = 0;
    const pushText = (text) => {
      const bytes = encoder.encode(text);
      chunks.push(bytes);
      length += bytes.length;
    };
    const pushBytes = (bytes) => {
      chunks.push(bytes);
      length += bytes.length;
    };
    const offsets = [];
    pushBytes(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a, 0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));
    const objectCount = 2 + pageImages.length * 3;
    offsets[1] = length;
    pushText('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
    const kids = pageImages.map((image, index) => `${3 + index * 3} 0 R`).join(' ');
    offsets[2] = length;
    pushText(`2 0 obj\n<< /Type /Pages /Kids [${kids}] /Count ${pageImages.length} >>\nendobj\n`);
    pageImages.forEach((image, index) => {
      const pageObj = 3 + index * 3;
      const imageObj = pageObj + 1;
      const contentObj = pageObj + 2;
      const scale = Math.min(1, contentH / Math.max(image.heightMm || contentH, 1));
      const drawW = contentW * scale;
      const drawH = Math.min(contentH, image.heightMm || contentH) * scale;
      const x = marginX + (contentW - drawW) / 2;
      const y = pageH - (marginTop + drawH) * ptPerMm;
      const colorSpace = image.components === 1 ? '/DeviceGray' : '/DeviceRGB';
      offsets[pageObj] = length;
      pushText(`${pageObj} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW.toFixed(4)} ${pageH.toFixed(4)}] /Resources << /XObject << /Im0 ${imageObj} 0 R >> >> /Contents ${contentObj} 0 R >>\nendobj\n`);
      offsets[imageObj] = length;
      pushText(`${imageObj} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${image.widthPx} /Height ${image.heightPx} /ColorSpace ${colorSpace} /BitsPerComponent 8 /Filter /DCTDecode /Length ${image.bytes.length} >>\nstream\n`);
      pushBytes(image.bytes);
      pushText('\nendstream\nendobj\n');
      offsets[contentObj] = length;
      const content = `q\n${(drawW * ptPerMm).toFixed(3)} 0 0 ${(drawH * ptPerMm).toFixed(3)} ${(x * ptPerMm).toFixed(3)} ${y.toFixed(3)} cm\n/Im0 Do\nQ\n`;
      const contentBytes = encoder.encode(content);
      pushText(`${contentObj} 0 obj\n<< /Length ${contentBytes.length} >>\nstream\n`);
      pushBytes(contentBytes);
      pushText('endstream\nendobj\n');
    });
    const xrefOffset = length;
    pushText(`xref\n0 ${objectCount + 1}\n0000000000 65535 f \n`);
    for (let obj = 1; obj <= objectCount; obj += 1) {
      pushText(`${String(offsets[obj] || 0).padStart(10, '0')} 00000 n \n`);
    }
    pushText(`trailer\n<< /Size ${objectCount + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`);
    const out = new Uint8Array(length);
    let offset = 0;
    for (const chunk of chunks) {
      out.set(chunk, offset);
      offset += chunk.length;
    }
    return out;
  }

  function showPdfProgress(total) {
    const old = $('#pdfProgress');
    if (old) old.remove();
    const wrap = document.createElement('div');
    wrap.id = 'pdfProgress';
    wrap.className = 'pdf-progress';
    wrap.setAttribute('role', 'status');
    wrap.setAttribute('aria-live', 'polite');
    wrap.innerHTML = `<div class="pdf-progress-card">` +
      `<span class="pdf-progress-mark">${starGlyphSvg()}</span>` +
      `<h3 class="pdf-progress-title">正在生成 PDF</h3>` +
      `<p class="pdf-progress-text" data-pdf-progress-text>正在准备页面…</p>` +
      `<div class="pdf-progress-bar"><div class="pdf-progress-fill" data-pdf-progress-fill></div></div>` +
      `<p class="pdf-progress-hint">正在把每一页排成高清图像并写入 PDF，请不要关闭当前页面。</p>` +
      `</div>`;
    document.body.appendChild(wrap);
    const text = wrap.querySelector('[data-pdf-progress-text]');
    const fill = wrap.querySelector('[data-pdf-progress-fill]');
    return {
      update(done, totalPages, message) {
        const pct = totalPages ? Math.min(100, Math.round((done / totalPages) * 100)) : 0;
        if (fill) fill.style.width = `${pct}%`;
        if (text) text.textContent = message || `正在渲染第 ${Math.min(done, totalPages)} / ${totalPages} 页…`;
      },
      close() { wrap.remove(); },
    };
  }

  async function buildPdfBytes(options, onProgress) {
    const payload = buildPdfHtml(options);
    if (!payload.html) throw new Error('没有可导出的内容。');
    const lib = window.htmlToImage;
    if (!lib || typeof lib.toJpeg !== 'function') throw new Error('PDF 页面渲染组件未加载。');
    const root = document.createElement('div');
    root.id = 'pdfRasterRoot';
    root.className = 'pdf-raster-root';
    root.setAttribute('aria-hidden', 'true');
    root.innerHTML = payload.html;
    document.body.appendChild(root);
    try {
      if (document.fonts && document.fonts.ready) await document.fonts.ready;
      const pageEls = $$('.pdf-page', root);
      if (!pageEls.length) throw new Error('没有可导出的页面。');
      const images = [];
      for (let i = 0; i < pageEls.length; i += 1) {
        if (onProgress) onProgress(i, pageEls.length);
        await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
        const el = pageEls[i];
        const dataUrl = await lib.toJpeg(el, {
          quality: 0.9,
          pixelRatio: 1.5,
          backgroundColor: '#ffffff',
          skipFonts: true,
          cacheBust: false,
        });
        if (!dataUrl || !dataUrl.startsWith('data:image/jpeg')) throw new Error(`第 ${i + 1} 页图像生成失败。`);
        const bytes = pdfDataUrlBytes(dataUrl);
        const info = pdfJpegInfo(bytes);
        if (!info) throw new Error(`第 ${i + 1} 页 JPEG 解析失败。`);
        images.push({
          bytes,
          widthPx: info.width,
          heightPx: info.height,
          components: info.components,
          heightMm: el.getBoundingClientRect().height / (96 / 25.4),
        });
        if (onProgress) onProgress(i + 1, pageEls.length);
      }
      const pdfBytes = buildImagePdfBytes(images);
      return {
        title: payload.title,
        pageCount: payload.pageCount,
        scopeLabel: payload.scopeLabel,
        filename: `人物星图-${safeFilePart(payload.scopeLabel || '导出')}-${dateStamp()}.pdf`,
        bytes: pdfBytes,
      };
    } finally {
      root.remove();
    }
  }

  async function downloadPdf(options) {
    if (pdfBusy) {
      toast('PDF 正在生成中，请稍候…', 'info', 2200);
      return null;
    }
    pdfBusy = true;
    let progress = null;
    try {
      const payload = buildPdfHtml(options);
      if (!payload.html) {
        toast('当前没有可以生成 PDF 的内容。', 'warn');
        return null;
      }
      progress = showPdfProgress(payload.pageCount);
      const output = await buildPdfBytes(options, (done, total) => {
        if (progress) progress.update(done, total);
      });
      const blob = new Blob([output.bytes], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = output.filename;
      link.rel = 'noopener';
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      toast(`PDF 已生成（${output.pageCount} 页），已开始下载。`, 'success', 3800);
      return output;
    } catch (err) {
      console.error('PDF generation failed', err);
      toast('直接生成 PDF 失败，已打开打印窗口，请选择“另存为 PDF”。', 'warn', 5200);
      if (progress) {
        progress.close();
        progress = null;
      }
      printPdf(options);
      return null;
    } finally {
      if (progress) progress.close();
      pdfBusy = false;
    }
  }

  /* =========================================================
     事件、表单、交互与启动
     ========================================================= */
  let mapDrag = null;

  function ensureEdit() {
    if (state.mode === 'edit') return true;
    toast('查看模式下为只读，请先切换到编辑模式。', 'warn');
    return false;
  }

  function markStarted() {
    setOnboarded();
    state.demoBannerVisible = false;
    if (state.data.meta && state.data.meta.demo) state.data.meta.demo = false;
    renderDemoBanner();
  }

  function setMode(mode) {
    if (mode !== 'edit' && mode !== 'view') return;
    if (state.mode === mode) return;
    if (state.modal) closeModal();
    state.mode = mode;
    state.linking = null;
    renderAll({ animate: false });
    toast(mode === 'view' ? '已进入查看模式（只读）。' : '已进入编辑模式，可以修改资料与关系。', 'info', 2400);
  }

  function removeConstellation(cid) {
    const c = constellationById(cid);
    if (!c) return;
    state.data.constellations = state.data.constellations.filter((item) => item.id !== cid);
    state.data.relations = state.data.relations.filter((rel) => rel.constellationId !== cid);
    if (state.activeId === cid) {
      state.activeId = 'all';
      state.zoom = { scale: 1, tx: 0, ty: 0 };
    }
    if (state.linking && state.linking.constellationId === cid) state.linking = null;
    if (state.selectedContextId === cid) {
      const pid = state.selectedPersonId;
      state.selectedContextId = pid ? (getMemberships(pid)[0]?.constellation.id || UNGROUPED_ID) : null;
    }
    markStarted();
    persistData();
    closeModal();
    renderAll({ animate: false });
    toast('星座已删除。', 'success');
  }

  function removePersonById(pid) {
    const person = personById(pid);
    if (!person) return;
    state.data.people = state.data.people.filter((p) => p.id !== pid);
    state.data.constellations.forEach((c) => {
      c.members = c.members.filter((mem) => mem.personId !== pid);
    });
    state.data.relations = state.data.relations.filter((rel) => rel.fromId !== pid && rel.toId !== pid);
    if (state.selectedPersonId === pid) {
      state.selectedPersonId = null;
      state.selectedContextId = null;
    }
    if (state.linking && state.linking.fromId === pid) state.linking = null;
    markStarted();
    persistData();
    closeModal();
    renderAll({ animate: false });
    toast(`已删除人物「${person.name}」。`, 'success');
  }

  function removeMembership(cid, pid) {
    const c = constellationById(cid);
    const p = personById(pid);
    if (!c || !p) return;
    c.members = c.members.filter((mem) => mem.personId !== pid);
    state.data.relations = state.data.relations.filter((rel) =>
      rel.constellationId !== cid || (rel.fromId !== pid && rel.toId !== pid));
    if (state.selectedContextId === cid && state.selectedPersonId === pid) {
      state.selectedContextId = getMemberships(pid)[0]?.constellation.id || UNGROUPED_ID;
    }
    if (state.linking && state.linking.constellationId === cid && state.linking.fromId === pid) state.linking = null;
    markStarted();
    persistData();
    closeModal();
    renderAll({ animate: false });
    toast(`已把「${p.name}」从「${c.name}」移除。`, 'success', 3200);
  }

  function removeRelationById(rid) {
    const rel = state.data.relations.find((r) => r.id === rid);
    if (!rel) return;
    state.data.relations = state.data.relations.filter((r) => r.id !== rid);
    markStarted();
    persistData();
    closeModal();
    renderAll({ animate: false });
    toast('关系已删除。', 'success');
  }

  function deleteConstellationPrompt(cid) {
    const c = constellationById(cid);
    if (!c) return;
    confirmModal({
      eyebrow: '删除星座',
      title: `删除「${c.name}」？`,
      text: `确定删除星座「${c.name}」吗？`,
      detail: `星座里的 ${c.members.length} 位成员不会被删除，但他们在这个星座里的显式关系会一起删除。`,
      confirmLabel: '删除星座',
      danger: true,
      onConfirm: () => {
        createSnapshot('before-delete').catch(() => {});
        removeConstellation(cid);
      },
    });
  }

  function deletePersonPrompt(pid) {
    const p = personById(pid);
    if (!p) return;
    confirmModal({
      eyebrow: '删除人物',
      title: `删除「${p.name}」？`,
      text: `确定删除人物「${p.name}」吗？`,
      detail: 'TA 会从所有星座中移除，所有与 TA 有关的显式关系也会一起删除。',
      confirmLabel: '删除人物',
      danger: true,
      onConfirm: () => {
        createSnapshot('before-delete').catch(() => {});
        removePersonById(pid);
      },
    });
  }

  function deleteRelationPrompt(rid) {
    if (!ensureEdit()) return;
    const rel = state.data.relations.find((r) => r.id === rid);
    if (!rel) return;
    const a = personById(rel.fromId);
    const b = personById(rel.toId);
    confirmModal({
      eyebrow: '删除关系',
      title: '删除这条关系？',
      text: `确定删除「${a ? a.name : '未知'}」与「${b ? b.name : '未知'}」之间的「${rel.label}」吗？`,
      detail: '只删除当前星座里的显式关系，同星座的默认情境关系仍然保留。',
      confirmLabel: '删除关系',
      danger: true,
      onConfirm: () => {
        createSnapshot('before-delete').catch(() => {});
        removeRelationById(rid);
      },
    });
  }

  function removeMembershipPrompt(cid, pid) {
    if (!ensureEdit()) return;
    const c = constellationById(cid);
    const p = personById(pid);
    if (!c || !p) return;
    confirmModal({
      eyebrow: '移除成员',
      title: '从星座中移除？',
      text: `把「${p.name}」从「${c.name}」移除？`,
      detail: 'TA 的人物资料和其他星座不受影响；仅删除 TA 在这个星座里的角色和显式关系。',
      confirmLabel: '移除成员',
      danger: true,
      onConfirm: () => {
        createSnapshot('before-delete').catch(() => {});
        removeMembership(cid, pid);
      },
    });
  }

  function loadDemoPrompt() {
    if (!ensureEdit()) return;
    confirmModal({
      eyebrow: '载入示例',
      title: '载入示例星图？',
      text: '这会替换当前全部人物、星座与关系。',
      detail: '如果当前数据很重要，请先在「数据」里导出 JSON 备份。',
      confirmLabel: '载入示例',
      danger: true,
      onConfirm: () => {
        createSnapshot('before-replace').catch(() => {});
        state.data = buildDemoData();
        state.activeId = 'all';
        state.selectedPersonId = null;
        state.selectedContextId = null;
        state.linking = null;
        resetTimeline();
        state.zoom = { scale: 1, tx: 0, ty: 0 };
        state.demoBannerVisible = !getOnboarded();
        closeModal();
        persistData();
        renderAll({ animate: true });
        toast('已载入示例星图。', 'success');
      },
    });
  }

  function clearAllPrompt() {
    if (!ensureEdit()) return;
    confirmModal({
      eyebrow: '清空数据',
      title: '清空全部数据？',
      text: '这会删除当前浏览器里的所有人物、星座与关系，且无法撤销。',
      detail: '如果当前数据很重要，请先在「数据」里导出 JSON 备份。',
      confirmLabel: '清空全部',
      danger: true,
      onConfirm: () => {
        createSnapshot('before-delete').catch(() => {});
        state.data = emptyData();
        state.activeId = 'all';
        state.selectedPersonId = null;
        state.selectedContextId = null;
        state.linking = null;
        state.zoom = { scale: 1, tx: 0, ty: 0 };
        state.demoBannerVisible = false;
        setOnboarded();
        closeModal();
        persistData();
        renderAll({ animate: true });
        toast('已清空当前浏览器里的全部数据。', 'success');
      },
    });
  }

  function saveConstellationForm() {
    const m = state.modal;
    const form = $('#constellationForm');
    if (!m || m.type !== 'constellation' || !form) return;
    const name = String(form.elements.namedItem('name')?.value || '').trim();
    const type = form.querySelector('input[name="type"]:checked')?.value || 'dorm';
    const color = form.querySelector('input[name="color"]:checked')?.value || COLORS[0];
    const defaultRelation = String(form.elements.namedItem('defaultRelation')?.value || '').trim() || typeInfo(type).defaultRelation;
    const description = String(form.elements.namedItem('description')?.value || '').trim();
    const members = $$('[data-member-check]:checked', form).map((cb) => {
      const id = cb.value;
      const role = String(form.querySelector(`[data-member-role="${id}"]`)?.value || '').trim();
      return { personId: id, role };
    });
    if (!name) { modalError('请填写星座名称。'); const el = $('#constellation-name'); if (el) el.focus(); return; }
    if (state.data.constellations.some((c) => c.id !== m.cid && c.name.trim().toLowerCase() === name.toLowerCase())) {
      modalError('已经有同名星座，请换一个名称。');
      return;
    }
    if (m.cid) {
      const c = constellationById(m.cid);
      if (!c) { modalError('这个星座已经不存在。'); return; }
      c.name = name;
      c.type = safeType(type);
      c.color = safeColor(color);
      c.defaultRelation = defaultRelation;
      c.description = description;
      c.members = members;
      const nextIds = new Set(members.map((mem) => mem.personId));
      state.data.relations = state.data.relations.filter((rel) =>
        rel.constellationId !== c.id || (nextIds.has(rel.fromId) && nextIds.has(rel.toId)));
      markStarted();
      persistData();
      closeModal();
      renderAll({ animate: true });
      toast('星座已更新。', 'success');
    } else {
      const c = {
        id: uid('c'),
        name,
        type: safeType(type),
        color: safeColor(color),
        defaultRelation,
        description,
        members,
      };
      state.data.constellations.push(c);
      state.activeId = c.id;
      state.zoom = { scale: 1, tx: 0, ty: 0 };
      markStarted();
      persistData();
      closeModal();
      renderAll({ animate: true });
      toast('星座已创建。', 'success');
    }
  }

  function savePersonForm() {
    const m = state.modal;
    const form = $('#personForm');
    if (!m || m.type !== 'person' || !form) return;
    const name = String(form.elements.namedItem('name')?.value || '').trim();
    const rawCode = String(form.elements.namedItem('code')?.value || '').trim();
    const birthDate = String(form.elements.namedItem('birthDate')?.value || '').trim();
    if (!name) { modalError('请填写姓名。'); const el = $('#new-person-name'); if (el) el.focus(); return; }
    if (rawCode && state.data.people.some((p) => p.code.trim().toLowerCase() === rawCode.toLowerCase())) {
      modalError('这个编号已经被其他人物使用。');
      return;
    }
    if (birthDate && !parseYMD(birthDate)) { modalError('出生日期格式不正确。'); return; }
    const code = rawCode || generateCodeFromData(state.data);
    const person = {
      id: uid('p'),
      code,
      name,
      birthDate,
      personality: String(form.elements.namedItem('personality')?.value || '').trim(),
      role: String(form.elements.namedItem('role')?.value || '').trim(),
      notes: String(form.elements.namedItem('notes')?.value || '').trim(),
    };
    const selected = $$('[data-new-member-check]:checked', form).map((cb) => {
      const cid = cb.value;
      const role = String(form.querySelector(`[data-new-member-role="${cid}"]`)?.value || '').trim();
      return { cid, role };
    });
    state.data.people.push(person);
    if (!selected.length) {
      if (!state.data.constellations.length) {
        state.data.constellations.push({
          id: uid('c'),
          name: '我的星图',
          type: 'custom',
          color: COLORS[0],
          defaultRelation: '伙伴',
          description: '自动创建的默认星座，可以继续添加成员。',
          members: [{ personId: person.id, role: '' }],
        });
        toast('已自动创建「我的星图」并加入这位人物。', 'info', 3600);
      }
    } else {
      selected.forEach(({ cid, role }) => {
        const c = constellationById(cid);
        if (c && !c.members.some((mem) => mem.personId === person.id)) {
          c.members.push({ personId: person.id, role });
        }
      });
    }
    markStarted();
    persistData();
    closeModal();
    const firstContext = getMemberships(person.id)[0]?.constellation.id || UNGROUPED_ID;
    state.selectedPersonId = person.id;
    state.selectedContextId = firstContext;
    locatePerson(person.id);
    toast(`已添加人物「${name}」。`, 'success', 3000);
  }

  function saveRelationForm() {
    const m = state.modal;
    if (!m || m.type !== 'relation') return;
    const cid = $('#relation-cid')?.value || m.cid;
    const fromId = $('#relation-from')?.value || m.fromId;
    const toId = $('#relation-to')?.value || m.toId;
    const label = String($('#relation-label')?.value || '').trim();
    const strength = relationStrengthValue($('#relation-strength')?.value);
    const startRaw = String($('#relation-start')?.value || '').trim();
    const endRaw = String($('#relation-end')?.value || '').trim();
    const startDate = relationDateValue(startRaw);
    const endDate = relationDateValue(endRaw);
    const c = constellationById(cid);
    if (!c) { modalError('请选择所属星座。'); return; }
    if (!fromId || !toId) { modalError('请选择两位人物。'); return; }
    if (fromId === toId) { modalError('人物 A 和人物 B 不能是同一个人。'); return; }
    const memberIds = new Set(c.members.map((mem) => mem.personId));
    if (!memberIds.has(fromId) || !memberIds.has(toId)) { modalError('两位人物必须都属于这个星座。'); return; }
    if (!label) { modalError('请填写关系名称。'); const el = $('#relation-label'); if (el) el.focus(); return; }
    if (startRaw && !startDate) { modalError('生效日期格式不正确。'); return; }
    if (endRaw && !endDate) { modalError('失效日期格式不正确。'); return; }
    if (startDate && endDate && endDate < startDate) { modalError('失效日期不能早于生效日期。'); return; }
    const existing = findRelation(cid, fromId, toId);
    if (m.relationId) {
      const rel = state.data.relations.find((r) => r.id === m.relationId);
      if (!rel) { modalError('这条关系已经不存在。'); return; }
      if (existing && existing.id !== rel.id) { modalError('这两颗星在这个星座里已经有一条关系了。'); return; }
      rel.constellationId = cid;
      rel.fromId = fromId;
      rel.toId = toId;
      rel.label = label;
      rel.strength = strength;
      rel.startDate = startDate;
      rel.endDate = endDate;
    } else {
      if (existing) { modalError('这两颗星在这个星座里已经有一条关系了，可以直接编辑那条关系。'); return; }
      state.data.relations.push({ id: uid('r'), constellationId: cid, fromId, toId, label, strength, startDate, endDate });
    }
    markStarted();
    persistData();
    closeModal();
    renderAll({ animate: false });
    toast(m.relationId ? '关系已更新。' : '关系已建立。', 'success');
  }

  function startLinking(personId) {
    if (!ensureEdit()) return;
    const person = personById(personId);
    if (!person) return;
    const choices = getMemberships(personId).filter(({ constellation }) => constellation.members.length >= 2);
    if (!choices.length) {
      toast('关系建立在同一个星座的两个人之间。请先让这个人与其他人同属一个星座。', 'warn', 4200);
      return;
    }
    const chosen = choices.find(({ constellation }) => constellation.id === state.selectedContextId) || choices[0];
    state.linking = { constellationId: chosen.constellation.id, fromId: personId };
    state.activeId = chosen.constellation.id;
    state.selectedPersonId = personId;
    state.selectedContextId = chosen.constellation.id;
    state.zoom = { scale: 1, tx: 0, ty: 0 };
    renderAll({ animate: false });
    toast(`从「${chosen.constellation.name}」中的 ${person.name} 出发，点击另一颗星。`, 'info', 3200);
  }

  function handleStarClick(personId, cid) {
    if (state.suppressClick) { state.suppressClick = false; return; }
    if (!personId) return;
    if (!state.linking) {
      selectPerson(personId, cid || null);
      return;
    }
    const link = state.linking;
    if (cid !== link.constellationId) {
      toast('请在同一个星座里选择另一颗星。', 'warn');
      return;
    }
    if (personId === link.fromId) {
      toast('不能和自己建立关系。', 'warn');
      return;
    }
    const c = constellationById(cid);
    if (!c) { state.linking = null; renderAll({ animate: false }); return; }
    const existing = findRelation(cid, link.fromId, personId);
    state.linking = null;
    state.selectedPersonId = personId;
    state.selectedContextId = cid;
    renderAll({ animate: false });
    if (existing) openRelationModal({ relationId: existing.id });
    else openRelationModal({ cid, fromId: link.fromId, toId: personId, label: c.defaultRelation || '成员' });
  }

  function handleAction(action, target) {
    if (!action || !target) return;
    switch (action) {
      case 'close-modal':
        closeModal();
        break;
      case 'confirm-ok': {
        const fn = state.modal && state.modal.onConfirm;
        closeModal();
        if (typeof fn === 'function') fn();
        break;
      }
      case 'switch-edit':
        setMode('edit');
        break;
      case 'go-view':
      case 'enter-cluster': {
        const vid = target.getAttribute('data-view-id');
        if (vid) goToView(vid);
        break;
      }
      case 'go-all':
        goToView('all');
        break;
      case 'close-person':
        clearSelection();
        break;
      case 'cancel-link':
        cancelLinking();
        break;
      case 'export-svg':
        exportConstellationImage('svg');
        break;
      case 'export-png':
        exportConstellationImage('png');
        break;
      case 'timeline-step':
        stepTimeline(Number(target.getAttribute('data-dir')) || 1);
        break;
      case 'timeline-today':
        setTimelineDate(dateStamp());
        break;
      case 'timeline-toggle':
        toggleTimelinePlayback();
        break;
      case 'timeline-all':
        stopTimelinePlayback();
        state.timelineAll = true;
        state.timelineDate = '';
        renderAll({ animate: false });
        break;
      case 'new-constellation':
        if (ensureEdit()) openConstellationModal(null, target.getAttribute('data-person-id'));
        break;
      case 'add-person':
        if (ensureEdit()) openPersonModal();
        break;
      case 'edit-constellation':
        if (ensureEdit()) openConstellationModal(target.getAttribute('data-cid'));
        break;
      case 'delete-constellation':
        if (ensureEdit()) deleteConstellationPrompt(target.getAttribute('data-cid'));
        break;
      case 'select-person': {
        const pid = target.getAttribute('data-person-id');
        const cid = target.getAttribute('data-cid');
        if (pid) selectPerson(pid, cid || null);
        break;
      }
      case 'edit-pair': {
        if (!ensureEdit()) break;
        const cid = target.getAttribute('data-cid');
        const fromId = target.getAttribute('data-from');
        const toId = target.getAttribute('data-to');
        const c = constellationById(cid);
        if (!c || !personById(fromId) || !personById(toId)) { toast('这条关系已经失效。', 'warn'); break; }
        const rel = target.getAttribute('data-explicit') === '1' ? findRelation(cid, fromId, toId) : null;
        if (rel) openRelationModal({ relationId: rel.id });
        else openRelationModal({ cid, fromId, toId, label: c.defaultRelation || '成员' });
        break;
      }
      case 'edit-relation': {
        if (!ensureEdit()) break;
        const rid = target.getAttribute('data-relation-id');
        if (rid && state.data.relations.some((r) => r.id === rid)) openRelationModal({ relationId: rid });
        break;
      }
      case 'delete-relation':
        deleteRelationPrompt(target.getAttribute('data-relation-id'));
        break;
      case 'create-relation': {
        if (!ensureEdit()) break;
        const pid = target.getAttribute('data-person-id') || state.selectedPersonId;
        if (!pid) break;
        const choices = getMemberships(pid).filter(({ constellation }) => constellation.members.length >= 2);
        if (!choices.length) { toast('先让这个人与其他人在同一个星座里。', 'warn'); break; }
        const chosen = choices.find(({ constellation }) => constellation.id === state.selectedContextId) || choices[0];
        const otherId = chosen.constellation.members.find((mem) => mem.personId !== pid)?.personId;
        if (!otherId) break;
        openRelationModal({
          cid: chosen.constellation.id,
          fromId: pid,
          toId: otherId,
          label: chosen.constellation.defaultRelation || '成员',
        });
        break;
      }
      case 'start-link':
        startLinking(target.getAttribute('data-person-id') || state.selectedPersonId);
        break;
      case 'export-person': {
        const pid = target.getAttribute('data-person-id') || state.selectedPersonId;
        if (pid) exportPersonJson(pid);
        break;
      }
      case 'delete-person':
        if (ensureEdit()) deletePersonPrompt(target.getAttribute('data-person-id') || state.selectedPersonId);
        break;
      case 'add-membership': {
        if (!ensureEdit()) break;
        const pid = target.getAttribute('data-person-id');
        const sel = $('#membershipAddSelect');
        const cid = sel ? sel.value : '';
        if (!cid) { toast('先选择一个要加入的星座。', 'info'); break; }
        const c = constellationById(cid);
        const p = personById(pid);
        if (!c || !p) break;
        if (!c.members.some((mem) => mem.personId === pid)) {
          c.members.push({ personId: pid, role: '' });
          markStarted();
          persistData();
          renderAll({ animate: false });
          toast(`已把「${p.name}」加入「${c.name}」。`, 'success', 3000);
        }
        break;
      }
      case 'remove-membership':
        removeMembershipPrompt(target.getAttribute('data-cid'), target.getAttribute('data-person-id'));
        break;
      case 'search-result': {
        const idx = Number(target.getAttribute('data-index'));
        const input = $('#searchInput');
        const matches = searchMatches(input ? input.value : '');
        const person = matches[idx];
        if (person) locatePerson(person.id);
        break;
      }
      case 'quick-label': {
        const input = $('#relation-label');
        const label = target.getAttribute('data-label') || '';
        if (input) {
          input.value = label;
          if (state.modal) state.modal.label = label;
          input.focus();
        }
        break;
      }
      case 'choose-import-file': {
        if (!ensureEdit()) break;
        const input = $('#dataFileInput');
        if (input) input.click();
        break;
      }
      case 'parse-paste': {
        if (!ensureEdit()) break;
        const ta = $('#dataPaste');
        if (ta) beginImportText(ta.value || '', '粘贴内容');
        break;
      }
      case 'back-import':
        if (state.modal && state.modal.type === 'data') {
          state.modal.stage = 'input';
          state.modal.parsed = null;
          state.modal.preview = null;
          state.modal.error = '';
          state.modal.sourceName = '';
          renderModal();
        }
        break;
      case 'confirm-import':
        if (ensureEdit()) confirmPendingImport();
        break;
      case 'export-all-json':
        exportAllJson();
        break;
      case 'export-all-csv':
        exportAllCsv();
        break;
      case 'download-template':
        downloadTemplateCsv();
        break;
      case 'download-env':
        downloadEnvFile();
        break;
      case 'open-data':
        if (!state.modal) openDataModal();
        break;
      case 'save-snapshot':
        if (ensureEdit()) saveSnapshotNow();
        break;
      case 'request-persistent':
        requestPersistentStorage();
        break;
      case 'restore-snapshot':
        if (ensureEdit()) restoreSnapshotPrompt(target.getAttribute('data-snapshot-id'));
        break;
      case 'bind-data-file':
        if (ensureEdit()) bindDataFile();
        break;
      case 'reconnect-data-file':
        if (ensureEdit()) reconnectDataFile();
        break;
      case 'sync-data-file':
        if (ensureEdit()) syncDataFile(true);
        break;
      case 'unbind-data-file':
        if (ensureEdit()) unbindDataFile();
        break;
      case 'pdf-select-all':
        setAllPdfOptions(true);
        break;
      case 'pdf-clear-all':
        setAllPdfOptions(false);
        break;
      case 'pdf-print':
        savePdfPrint();
        break;
      case 'load-demo':
        loadDemoPrompt();
        break;
      case 'clear-all':
        clearAllPrompt();
        break;
      default:
        break;
    }
  }

  function trapModalFocus(e) {
    const modal = $('#modalRoot .modal');
    if (!modal) return;
    const nodes = $$('button:not([disabled]), [href], input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])', modal)
      .filter((el) => el.getClientRects().length > 0);
    if (!nodes.length) { e.preventDefault(); return; }
    const first = nodes[0];
    const last = nodes[nodes.length - 1];
    const active = document.activeElement;
    if (e.shiftKey && (active === first || !modal.contains(active))) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && (active === last || !modal.contains(active))) {
      e.preventDefault();
      first.focus();
    }
  }

  function mapBaseScale() {
    const svg = $('#mapSvg');
    if (!svg) return 1;
    const rect = svg.getBoundingClientRect();
    return Math.min(rect.width / MAP_W, rect.height / MAP_H) || 1;
  }

  function zoomAtBase(baseX, baseY, factor) {
    const old = state.zoom.scale;
    const next = clamp(old * factor, MIN_ZOOM, MAX_ZOOM);
    if (next === old) return;
    const worldX = (baseX - state.zoom.tx) / old;
    const worldY = (baseY - state.zoom.ty) / old;
    state.zoom.scale = next;
    state.zoom.tx = baseX - worldX * next;
    state.zoom.ty = baseY - worldY * next;
    clampZoomPan();
    applyMapTransform();
  }

  function zoomAtClient(clientX, clientY, factor) {
    const pt = clientToWorld(clientX, clientY);
    zoomAtBase(pt.x, pt.y, factor);
  }

  function hideStarTooltip() {
    const tip = $('#starTooltip');
    if (tip) tip.hidden = true;
  }

  function showStarTooltip(star, clientX, clientY) {
    const tip = $('#starTooltip');
    const wrap = $('#mapWrap');
    if (!tip || !wrap) return;
    const person = personById(star.getAttribute('data-person-id'));
    if (!person) { hideStarTooltip(); return; }
    const c = constellationById(star.getAttribute('data-cid'));
    const rect = wrap.getBoundingClientRect();
    tip.innerHTML = `<b>${esc(person.name)}</b><span>编号 ${esc(person.code)}${person.role ? ` · ${esc(person.role)}` : ''}${c ? ` · ${esc(c.name)}` : ''}</span>`;
    tip.style.left = `${clamp(clientX - rect.left + 14, 12, Math.max(12, rect.width - 240))}px`;
    tip.style.top = `${clamp(clientY - rect.top + 14, 12, Math.max(12, rect.height - 74))}px`;
    tip.hidden = false;
  }

  function onMapPointerDown(e) {
    if (e.button !== 0) return;
    const target = e.target instanceof Element ? e.target : null;
    if (!target || target.closest('.star-node, [data-action]')) return;
    mapDrag = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      tx: state.zoom.tx,
      ty: state.zoom.ty,
      moved: false,
    };
    state.drag = mapDrag;
  }

  function onMapPointerMove(e) {
    if (!mapDrag || e.pointerId !== mapDrag.pointerId) return;
    const dx = e.clientX - mapDrag.startX;
    const dy = e.clientY - mapDrag.startY;
    if (!mapDrag.moved && Math.hypot(dx, dy) > 4) mapDrag.moved = true;
    if (!mapDrag.moved) return;
    const ratio = mapBaseScale();
    state.zoom.tx = mapDrag.tx + dx / ratio;
    state.zoom.ty = mapDrag.ty + dy / ratio;
    clampZoomPan();
    applyMapTransform();
    hideStarTooltip();
  }

  function onMapPointerUp(e) {
    if (!mapDrag) return;
    if (e.pointerId !== undefined && e.pointerId !== mapDrag.pointerId) return;
    const moved = mapDrag.moved;
    mapDrag = null;
    state.drag = null;
    if (moved) {
      state.suppressClick = true;
      setTimeout(() => { state.suppressClick = false; }, 90);
    }
  }

  function onMapClick(e) {
    if (!(e.target instanceof Element)) return;
    if (state.suppressClick) { state.suppressClick = false; return; }
    if (e.target.closest('[data-action]')) return;
    const star = e.target.closest('.star-node');
    if (star) {
      handleStarClick(star.getAttribute('data-person-id'), star.getAttribute('data-cid'));
      return;
    }
    if (state.selectedPersonId) clearSelection();
  }

  function bindEvents() {
    const on = (sel, ev, fn, opts) => {
      const el = $(sel);
      if (el) el.addEventListener(ev, fn, opts);
    };

    on('#modeView', 'click', () => setMode('view'));
    on('#modeEdit', 'click', () => setMode('edit'));
    on('#btnPdf', 'click', () => openPdfModal());
    on('#btnData', 'click', () => openDataModal());
    on('#btnNewConstellation', 'click', () => { if (ensureEdit()) openConstellationModal(); });
    on('#demoKeep', 'click', () => {
      setOnboarded();
      state.demoBannerVisible = false;
      renderDemoBanner();
      toast('已保留示例，开始探索吧。', 'success', 2600);
    });
    on('#demoClear', 'click', () => clearAllPrompt());
    on('#searchClear', 'click', () => {
      clearSearch();
      const input = $('#searchInput');
      if (input) input.focus();
    });
    on('#zoomIn', 'click', () => zoomAtBase(MAP_W / 2, MAP_H / 2, 1.2));
    on('#zoomOut', 'click', () => zoomAtBase(MAP_W / 2, MAP_H / 2, 1 / 1.2));
    on('#zoomReset', 'click', () => resetZoom());

    const searchInput = $('#searchInput');
    if (searchInput) {
      searchInput.addEventListener('focus', () => {
        if (searchInput.value.trim()) {
          state.searchOpen = true;
          renderSearchPanel();
        }
      });
      searchInput.addEventListener('keydown', (e) => {
        const matches = searchMatches(searchInput.value);
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          if (!matches.length) return;
          e.preventDefault();
          e.stopPropagation();
          state.searchOpen = true;
          const delta = e.key === 'ArrowDown' ? 1 : -1;
          state.searchIndex = (state.searchIndex + delta + matches.length) % matches.length;
          renderSearchPanel();
        } else if (e.key === 'Enter') {
          e.preventDefault();
          e.stopPropagation();
          const person = matches[state.searchIndex] || matches[0];
          if (person) locatePerson(person.id);
        } else if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          clearSearch();
          searchInput.blur();
        }
      });
    }

    const mapSvg = $('#mapSvg');
    if (mapSvg) {
      mapSvg.addEventListener('pointerdown', onMapPointerDown);
      mapSvg.addEventListener('click', onMapClick);
      mapSvg.addEventListener('wheel', (e) => {
        e.preventDefault();
        zoomAtClient(e.clientX, e.clientY, e.deltaY < 0 ? 1.12 : 1 / 1.12);
      }, { passive: false });
      mapSvg.addEventListener('pointermove', (e) => {
        if (mapDrag) return;
        const star = e.target instanceof Element ? e.target.closest('.star-node') : null;
        if (star) showStarTooltip(star, e.clientX, e.clientY);
        else hideStarTooltip();
      });
      mapSvg.addEventListener('pointerleave', hideStarTooltip);
    }
    window.addEventListener('pointermove', onMapPointerMove);
    window.addEventListener('pointerup', onMapPointerUp);
    window.addEventListener('pointercancel', onMapPointerUp);

    document.addEventListener('click', (e) => {
      const target = e.target instanceof Element ? e.target : null;
      if (!target) return;
      if (state.modal && target.matches('[data-modal-overlay]')) {
        closeModal();
        return;
      }
      const actionEl = target.closest('[data-action]');
      if (actionEl) {
        e.preventDefault();
        handleAction(actionEl.getAttribute('data-action'), actionEl);
        return;
      }
      if (state.searchOpen && !target.closest('#searchBox')) {
        state.searchOpen = false;
        renderSearchPanel();
      }
    });

    document.addEventListener('submit', (e) => {
      const form = e.target instanceof Element ? e.target.closest('form[data-form]') : null;
      if (!form) return;
      e.preventDefault();
      const type = form.getAttribute('data-form');
      if (type === 'pdf') { savePdfForm(); return; }
      if (!ensureEdit()) { closeModal(); return; }
      if (type === 'constellation') saveConstellationForm();
      else if (type === 'person') savePersonForm();
      else if (type === 'relation') saveRelationForm();
    });

    document.addEventListener('input', (e) => {
      const target = e.target instanceof Element ? e.target : null;
      if (!target) return;
      if (target.matches('#searchInput')) {
        state.searchQuery = target.value;
        state.searchOpen = true;
        state.searchIndex = 0;
        renderSearchPanel();
        return;
      }
      if (target.matches('[data-person-field]')) {
        liveUpdatePersonField(target);
        return;
      }
      if (target.matches('[data-membership-role]')) {
        const cid = target.getAttribute('data-membership-role');
        const pid = target.getAttribute('data-person-id');
        const c = constellationById(cid);
        const mem = c ? c.members.find((m) => m.personId === pid) : null;
        if (mem) {
          mem.role = target.value.trim();
          markStarted();
          persistData();
        }
        return;
      }
      if (target.matches('#dataPaste')) {
        if (state.modal && state.modal.type === 'data') state.modal.paste = target.value;
        return;
      }
      if (target.matches('#relation-label')) {
        if (state.modal && state.modal.type === 'relation') state.modal.label = target.value;
        return;
      }
      if (target.matches('#relation-strength')) {
        const value = relationStrengthValue(target.value);
        if (state.modal && state.modal.type === 'relation') state.modal.strength = value;
        const out = $('#relation-strength-out');
        if (out) out.textContent = `${value} / 5`;
        return;
      }
      if (target.matches('[data-member-filter]')) {
        const q = target.value.trim().toLowerCase();
        const modal = $('#modalRoot');
        if (modal) {
          $$('[data-pick-row]', modal).forEach((row) => {
            row.hidden = !!q && !String(row.getAttribute('data-search-text') || '').includes(q);
          });
        }
      }
      if (target.matches('[data-pdf-person-filter]')) {
        const form = $('#pdfForm');
        if (!form) return;
        const q = target.value.trim().toLowerCase();
        $$('[data-pdf-person-row]', form).forEach((row) => {
          row.hidden = !!q && !String(row.getAttribute('data-search-text') || '').includes(q);
        });
        return;
      }
    });

    document.addEventListener('focusout', (e) => {
      const target = e.target instanceof Element ? e.target : null;
      if (target && target.matches('[data-person-field]')) finalizePersonField(target);
    });

    document.addEventListener('change', (e) => {
      const target = e.target instanceof Element ? e.target : null;
      if (!target) return;
      if (target.matches('[data-member-check], [data-new-member-check]')) {
        const row = target.closest('.member-pick-row');
        const role = row ? row.querySelector('.member-pick-role') : null;
        if (role) {
          role.disabled = !target.checked;
          if (!target.checked) role.value = '';
        }
        return;
      }
      if (target.matches('[data-relation-cid]')) {
        if (state.modal && state.modal.type === 'relation') {
          state.modal.cid = target.value;
          state.modal.fromId = null;
          state.modal.toId = null;
          state.modal.label = String($('#relation-label')?.value || state.modal.label || '');
          state.modal.strength = relationStrengthValue($('#relation-strength')?.value);
          state.modal.startDate = String($('#relation-start')?.value || '');
          state.modal.endDate = String($('#relation-end')?.value || '');
          renderModal();
          setTimeout(() => { const el = $('#relation-cid'); if (el) el.focus(); }, 0);
        }
        return;
      }
      if (target.matches('#timelineDate')) {
        setTimelineDate(relationDateValue(target.value) || dateStamp());
        return;
      }
      if (target.matches('#timelineRange')) {
        const group = state.activeId !== 'all' && state.activeId !== UNGROUPED_ID ? getGroupView(state.activeId) : null;
        const bounds = group ? timelineBoundaries(group.id) : [];
        const idx = Math.min(bounds.length - 1, Math.max(0, Number(target.value) || 0));
        if (bounds[idx]) setTimelineDate(bounds[idx]);
        return;
      }
      if (target.matches('input[name="importMode"]')) {
        if (state.modal && state.modal.type === 'data') state.modal.mode = target.value;
        return;
      }
      if (target.matches('#dataFileInput')) {
        const file = target.files && target.files[0];
        if (file) handleImportFile(file);
        target.value = '';
      }
      if (target.matches('input[name="pdfGroups"], input[name="pdfPeople"], input[name="pdfGraph"]')) {
        if (state.modal && state.modal.type === 'pdf') {
          const options = readPdfFormOptions();
          state.modal.groupIds = options.groups;
          state.modal.peopleIds = options.people;
          state.modal.graph = options.graph;
          state.modal.error = '';
        }
        modalError('');
        updatePdfSummary();
        return;
      }
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (state.modal) { e.preventDefault(); closeModal(); return; }
        if (state.linking) { e.preventDefault(); cancelLinking(); return; }
        if (state.searchOpen) { e.preventDefault(); state.searchOpen = false; renderSearchPanel(); return; }
        const active = document.activeElement;
        if (active && /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName)) { active.blur(); return; }
        if (state.selectedPersonId) { e.preventDefault(); clearSelection(); }
        return;
      }
      if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K')) {
        e.preventDefault();
        const input = $('#searchInput');
        if (input) {
          input.focus();
          input.select();
          if (input.value.trim()) { state.searchOpen = true; renderSearchPanel(); }
        }
        return;
      }
      if ((e.ctrlKey || e.metaKey) && (e.key === 'p' || e.key === 'P')) {
        e.preventDefault();
        openPdfModal();
        return;
      }
      if (e.key === 'Tab' && state.modal) { trapModalFocus(e); return; }
      if ((e.key === 'Enter' || e.key === ' ') && !state.modal) {
        const active = document.activeElement;
        if (active && active.closest && active.closest('#mapSvg')) {
          const star = active.closest('.star-node');
          if (star) {
            e.preventDefault();
            handleStarClick(star.getAttribute('data-person-id'), star.getAttribute('data-cid'));
            return;
          }
          if (active.matches('[data-action]')) {
            e.preventDefault();
            active.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
          }
        }
      }
    });

    document.addEventListener('dragover', (e) => {
      const drop = e.target instanceof Element ? e.target.closest('.file-drop') : null;
      if (!drop) return;
      e.preventDefault();
      drop.classList.add('is-drag');
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    });
    document.addEventListener('dragleave', (e) => {
      const drop = e.target instanceof Element ? e.target.closest('.file-drop') : null;
      if (drop && (!e.relatedTarget || !drop.contains(e.relatedTarget))) drop.classList.remove('is-drag');
    });
    document.addEventListener('drop', (e) => {
      const drop = e.target instanceof Element ? e.target.closest('.file-drop') : null;
      if (!drop) return;
      e.preventDefault();
      drop.classList.remove('is-drag');
      const file = e.dataTransfer && e.dataTransfer.files ? e.dataTransfer.files[0] : null;
      if (file) handleImportFile(file);
    });
  }

  async function init() {
    const stored = readStoredData();
    let mirrorData = null;
    try { mirrorData = await dataMirrorRead(); } catch (err) { state.backup.available = false; }
    let fileData = null;
    try {
      fileData = await restoreDataFile();
    } catch (err) {
      fileData = null;
    }
    const candidates = [
      { data: stored, source: 'local' },
      { data: fileData, source: 'env' },
      { data: mirrorData, source: 'mirror' },
    ].filter((c) => !!c.data);
    const real = candidates.filter((c) => !(c.data.meta && c.data.meta.demo));
    const pool = real.length ? real : candidates;
    const chosen = pool.reduce((best, cur) => {
      if (!best) return cur;
      const bestTime = Number(best.data.meta && best.data.meta.updatedAt || 0);
      const curTime = Number(cur.data.meta && cur.data.meta.updatedAt || 0);
      return curTime > bestTime ? cur : best;
    }, null);
    if (chosen) {
      state.data = chosen.data;
      state.demoBannerVisible = !!(state.data.meta && state.data.meta.demo && !getOnboarded());
      if (chosen.source !== 'local') {
        try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state.data)); } catch (err) { /* ignore */ }
      }
    } else {
      state.data = buildDemoData();
      state.demoBannerVisible = true;
    }
    await refreshBackupState();
    bindEvents();
    renderAll({ animate: true });
    if (!chosen) persistData();
    else dataMirrorWrite(cloneData(state.data)).catch(() => {});
    if (state.dataFile.handle && state.dataFile.status === 'ready' && !(chosen && chosen.source === 'env')) scheduleDataFileSync();
  }

  window.__starMap = {
    get state() { return state; },
    getData: () => state.data,
    setMode,
    renderAll,
    selectPerson,
    locatePerson,
    goToView,
    openDataModal,
    openPersonModal,
    openConstellationModal,
    openRelationModal,
    openPdf: printPdf,
    printPdf,
    openPdfModal,
    buildPdfBytes,
    downloadPdf,
    buildPdfHtml,
    buildAllCsv,
    handleAction,
    toast,
    envFileText,
    parseEnvFile,
    downloadEnvFile,
    persistData,
    getInsights: relationshipInsights,
    saveSnapshotNow,
    restoreSnapshot,
    snapshotsRead,
    dataMirrorRead,
    buildStandaloneSvg,
    exportConstellationImage,
    svgToPngBlob,
  };

  init();
})();
