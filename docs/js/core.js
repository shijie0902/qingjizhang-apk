/* 钱途无量 Pro - 本地数据层与计算核心
 * v3：在 v2 数据结构上增量升级，兼容旧账单、旧分类、旧账户。
 * 新增：多账本 / 二级分类 / 报销 / 退款关联 / 模板 / 存钱 / 多币种 / 主题 / 隐私锁 / CSV 导入 / 完整备份
 */
(function (global) {
  'use strict';

  var STORAGE_KEY = 'finance_h5_state_v2';
  var GUEST_ID = '__guest__';
  var DEFAULT_BOOK_ID = 'book_default';
  var DATA_VERSION = 4;

  var COLOR = {
    brand: '#FFB742',
    brandDeep: '#FF9F0A',
    brandSoft: '#FFF6E6',
    expense: '#E5484D',
    income: '#2EB872',
    warn: '#F5A623',
    bg: '#F7F8FA',
    card: '#FFFFFF',
    text: '#1D2129',
    muted: '#86909C',
    line: '#EDF0F5'
  };

  /* 一级分类：id 与 v2 完全一致，保证旧账单引用不失效 */
  var PRESET_EXPENSE = [
    { name: '日常', icon: '★', color: '#8B5CF6' },
    { name: '餐饮', icon: '🍴', color: '#F87171' },
    { name: '交通', icon: '🚌', color: '#3B82F6' },
    { name: '住宿', icon: '🏨', color: '#FB7185' },
    { name: '门票', icon: '🎟', color: '#10B981' },
    { name: '通讯', icon: '📞', color: '#22C55E' },
    { name: '购物', icon: '🛍', color: '#F59E0B' },
    { name: '酒水', icon: '🍾', color: '#60A5FA' },
    { name: '娱乐', icon: '🎮', color: '#14B8A6' },
    { name: '医疗', icon: '💊', color: '#FBBF24' },
    { name: '招待', icon: '🍻', color: '#38BDF8' },
    { name: '礼品', icon: '🎁', color: '#FB923C' },
    { name: '教育', icon: '📚', color: '#34D399' },
    { name: '投资', icon: '📈', color: '#F59E0B' },
    { name: '其他', icon: '其', color: '#94A3B8' }
  ];

  var PRESET_INCOME = [
    { name: '工资', icon: '工', color: '#2EB872' },
    { name: '奖金', icon: '奖', color: '#0EA5E9' },
    { name: '兼职', icon: '兼', color: '#8B5CF6' },
    { name: '理财收益', icon: '理', color: '#F59E0B' },
    { name: '红包', icon: '红', color: '#EF4444' },
    { name: '报销', icon: '报', color: '#06B6D4' },
    { name: '其他', icon: '其', color: '#64748B' }
  ];

  /* 二级分类：按一级分类名映射 */
  var SUBCATEGORIES = {
    '餐饮': ['早餐', '午餐', '晚餐', '外卖', '零食', '聚餐'],
    '交通': ['公交', '地铁', '打车', '加油', '停车', '火车'],
    '购物': ['服饰', '数码', '日用', '美妆', '母婴'],
    '居家': ['房租', '水电', '物业', '家具', '家政'],
    '娱乐': ['电影', '游戏', '旅游', 'KTV', '会员'],
    '医疗': ['挂号', '药品', '检查', '健身'],
    '教育': ['书籍', '课程', '培训', '考试'],
    '通信': ['话费', '宽带', '流量'],
    '人情': ['送礼', '红包', '请客'],
    '美容': ['护肤', '美发', '化妆', '美甲'],
    '工资': ['月薪', '补贴', '加班费'],
    '奖金': ['年终奖', '项目奖', '绩效'],
    '兼职': ['副业', '零工', '稿费'],
    '理财收益': ['利息', '基金', '股票', '分红'],
    '红包': ['微信红包', '支付宝红包'],
    '报销': ['差旅', '办公', '招待']
  };

  var PRESET_ACCOUNTS = [
    { name: '现金', type: 'cash', initialCents: 0, sort: 1, note: '日常现金' },
    { name: '银行卡', type: 'bank', initialCents: 0, sort: 2, note: '工资卡' },
    { name: '电子钱包', type: 'wallet', initialCents: 0, sort: 3, note: '移动支付' },
    { name: '信用卡', type: 'credit', initialCents: 0, sort: 4, note: '信用卡账户' }
  ];

  /* 币种仅列名称与符号；汇率一律由用户手填，不内置假数据 */
  var CURRENCIES = [
    { code: 'CNY', name: '人民币', symbol: '¥' },
    { code: 'USD', name: '美元', symbol: '$' },
    { code: 'EUR', name: '欧元', symbol: '€' },
    { code: 'HKD', name: '港币', symbol: 'HK$' },
    { code: 'JPY', name: '日元', symbol: '¥' },
    { code: 'KRW', name: '韩元', symbol: '₩' },
    { code: 'GBP', name: '英镑', symbol: '£' },
    { code: 'AUD', name: '澳元', symbol: 'A$' },
    { code: 'SGD', name: '新加坡元', symbol: 'S$' }
  ];

  /* 智能分类规则：商户/商品关键词 -> 一级分类名。
     顺序即优先级，靠前的先匹配；命中多个时取第一个。 */
  var AUTO_RULES = {
    expense: [
      { name: '餐饮', words: ['餐饮', '餐厅', '饭店', '美食', '外卖', '美团', '美团外卖', '大众点评', '抖音团购', '团购', '到店', '饿了么', '肯德基', '麦当劳', '星巴克', '瑞幸', '奶茶', '咖啡', '茶', '火锅', '烧烤', '小吃', '早餐', '午餐', '晚餐', '食品', '生鲜', '盒马', '永辉', ' restaurant', 'food'] },
      { name: '交通', words: ['交通', '出行', '滴滴', '出租', '打车', '高德', '曹操', '地铁', '公交', '骑行', '共享单车', '加油', '中石化', '中石油', '停车', '高速', 'ETC', '高铁', '火车', '12306', '机票', '航空', '携程', '去哪儿', '油费'] },
      { name: '购物', words: ['购物', '淘宝', '天猫', '京东', '京东商城', '拼多多', '唯品会', '苏宁', '抖店', '抖音商城', '抖音电商', '商场', '超市', '便利店', '服饰', '服装', '优衣库', '耐克', '阿迪', '数码', '手机', '家电', '拼购'] },
      { name: '居家', words: ['居家', '房租', '租金', '物业', '水费', '电费', '燃气', '水电', '家居', '宜家', '家具', '装修', '建材', '家政'] },
      { name: '娱乐', words: ['娱乐', '电影', '影院', '电影演出', '演出', '游戏', 'KTV', '旅游', '酒店', '民宿', '爱奇艺', '腾讯视频', '优酷', '网易云', '音乐', '演唱会', '门票', '抖音', '快手', '直播', 'Steam', '健身', '运动'] },
      { name: '医疗', words: ['医疗', '医院', '药店', '药房', '诊所', '体检', '挂号', '健康', '口腔', '眼科', '疫苗', '看病'] },
      { name: '教育', words: ['教育', '学费', '培训', '书店', '图书', '课程', '考试', '学校', '学习', '网课', '知识付费'] },
      { name: '通信', words: ['通信', '中国移动', '中国联通', '中国电信', '话费', '宽带', '流量', '充值中心', '手机费'] },
      { name: '人情', words: ['人情', '红包', '礼金', '请客', '送礼', '份子', '亲属卡', '转账'] },
      { name: '美容', words: ['美容', '理发', '美发', '美甲', '护肤', '化妆', '美妆', 'SPA', '造型'] }
    ],
    income: [
      { name: '工资', words: ['工资', '薪资', '月薪', '劳务', '薪酬'] },
      { name: '奖金', words: ['奖金', '年终奖', '绩效', '提成', '创作者激励', '激励计划'] },
      { name: '兼职', words: ['兼职', '稿费', '副业', '外快', '创作者分成', '星图', '广告结算', '带货佣金', '销售收入', '货款'] },
      { name: '理财收益', words: ['理财', '收益', '利息', '基金', '股票', '分红', '余额宝', '零钱通'] },
      { name: '红包', words: ['红包', '领取红包', '红包收入'] },
      { name: '报销', words: ['报销', '退款', '退回', '返还'] }
    ]
  };

  /* 平台原始分类 -> 本应用一级分类名 */
  var PLATFORM_CATEGORY_MAP = {
    '餐饮美食': '餐饮', '美食': '餐饮', '餐饮': '餐饮',
    '交通出行': '交通', '出行': '交通', '交通': '交通',
    '购物消费': '购物', '服饰装扮': '购物', '数码电器': '购物', '购物': '购物',
    '居家生活': '居家', '生活缴费': '居家', '房租': '居家', '家居': '居家',
    '休闲娱乐': '娱乐', '娱乐': '娱乐', '旅游': '娱乐', '运动健身': '娱乐',
    '医疗健康': '医疗', '医疗': '医疗',
    '教育培训': '教育', '教育': '教育', '文化教育': '教育',
    '通讯物流': '通信', '通信': '通信', '话费': '通信',
    '人情往来': '人情', '人情': '人情', '社交': '人情',
    '美容美发': '美容', '美容': '美容',
    '投资理财': '理财收益', '理财': '理财收益',
    '工资劳务': '工资', '工资': '工资',
    '奖金': '奖金', '兼职收入': '兼职', '报销': '报销', '红包': '红包',
    /* 美团 / 抖音 / 京东 */
    '美团': '餐饮', '美团外卖': '餐饮', '美团外卖订单': '餐饮', '外卖': '餐饮',
    '大众点评': '餐饮', '到店餐饮': '餐饮', '团购': '餐饮', '本地生活服务': '餐饮',
    '酒店住宿': '娱乐', '电影演出': '娱乐', '共享单车': '交通', '骑行': '交通', '打车': '交通',
    '抖音': '娱乐', '直播消费': '娱乐', '虚拟礼物': '娱乐', '知识付费': '教育',
    '电商购物': '购物', '抖音商城': '购物', '抖音电商': '购物',
    '创作者分成': '兼职', '星图广告结算': '兼职', '带货佣金': '兼职', '创作者激励': '奖金',
    '网购': '购物', '电脑办公': '购物', '京东平台商户': '购物', '京东物流': '购物', '先享后付': '购物',
    '交易': '', '退款': '报销', '充值/提现': '', '扣除交易手续费': '', '退还交易手续费': '',
    '其他': '', '其它': '', '未分类': '', '不分收支': ''
  };

  function uid(prefix) {
    return (prefix || 'id') + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }

  function hash(s) {
    var h = 5381;
    for (var i = 0; i < s.length; i++) h = ((h << 5) + h) + s.charCodeAt(i);
    return (h >>> 0).toString(16);
  }

  function pad(n) { return String(n).padStart(2, '0'); }

  function dayKey(ts) {
    var d = new Date(ts);
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }

  function monthKey(ts) {
    var d = new Date(ts);
    return d.getFullYear() + '-' + pad(d.getMonth() + 1);
  }

  function fmtDate(ts) {
    var d = new Date(ts);
    return pad(d.getMonth() + 1) + '/' + pad(d.getDate());
  }

  function fmtDateTime(ts) {
    var d = new Date(ts);
    return pad(d.getMonth() + 1) + '/' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }

  function fmtFullDate(ts) {
    var d = new Date(ts);
    var week = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][d.getDay()];
    var today = dayKey(Date.now());
    var yesterday = dayKey(Date.now() - 86400000);
    var key = dayKey(ts);
    if (key === today) return '今天 ' + week;
    if (key === yesterday) return '昨天 ' + week;
    return (d.getMonth() + 1) + '月' + d.getDate() + '日 ' + week;
  }

  function centsToYuan(cents) {
    var sign = cents < 0 ? '-' : '';
    var abs = Math.abs(Math.round(cents));
    var yuan = Math.floor(abs / 100);
    var frac = pad(abs % 100);
    return sign + yuan.toLocaleString('zh-CN') + '.' + frac;
  }

  function formatMoney(cents, withSymbol) {
    return (withSymbol === false ? '' : '¥') + centsToYuan(cents);
  }

  /* 安全四则运算解析，结果按“分”取整 */
  function yuanToCents(input) {
    var s = String(input == null ? '' : input).replace(/[¥,\s]/g, '');
    if (!s) return NaN;
    if (!/^[0-9+\-*/().]+$/.test(s)) return NaN;
    var pos = 0;
    function factor() {
      if (s[pos] === '-') { pos++; return -factor(); }
      if (s[pos] === '+') { pos++; return factor(); }
      if (s[pos] === '(') {
        pos++;
        var v = expr();
        if (s[pos] !== ')') return NaN;
        pos++;
        return v;
      }
      var start = pos;
      while (pos < s.length && /[0-9.]/.test(s[pos])) pos++;
      if (start === pos) return NaN;
      var n = parseFloat(s.slice(start, pos));
      return isFinite(n) ? n : NaN;
    }
    function term() {
      var v = factor();
      while (pos < s.length && (s[pos] === '*' || s[pos] === '/')) {
        var op = s[pos++];
        var r = factor();
        if (!isFinite(v) || !isFinite(r)) return NaN;
        v = op === '*' ? v * r : (r === 0 ? NaN : v / r);
      }
      return v;
    }
    function expr() {
      var v = term();
      while (pos < s.length && (s[pos] === '+' || s[pos] === '-')) {
        var op = s[pos++];
        var r = term();
        if (!isFinite(v) || !isFinite(r)) return NaN;
        v = op === '+' ? v + r : v - r;
      }
      return v;
    }
    var result = expr();
    if (pos !== s.length || !isFinite(result)) return NaN;
    return Math.round(result * 100);
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function presetCategories(type) {
    var src = type === 'income' ? PRESET_INCOME : PRESET_EXPENSE;
    var out = [];
    for (var i = 0; i < src.length; i++) {
      var c = src[i];
      var baseId = 'cat_' + type + '_' + i;
      out.push({
        id: baseId, type: type, name: c.name, icon: c.icon, color: c.color,
        sort: i + 1, system: true, deleted: false, parentId: null
      });
      var subs = SUBCATEGORIES[c.name] || [];
      for (var j = 0; j < subs.length; j++) {
        out.push({
          id: baseId + '_s' + j, type: type, name: c.name + '·' + subs[j],
          shortName: subs[j], icon: c.icon, color: c.color,
          sort: (i + 1) * 100 + j + 1, system: true, deleted: false,
          parentId: baseId
        });
      }
    }
    return out;
  }

  function createEmptyData() {
    return {
      version: DATA_VERSION,
      books: [{
        id: DEFAULT_BOOK_ID, name: '日常账本', icon: '日', color: '#FFB742',
        archived: false, sort: 1, createdAt: Date.now(), updatedAt: Date.now()
      }],
      activeBookId: DEFAULT_BOOK_ID,
      accounts: PRESET_ACCOUNTS.map(function (a, i) {
        return {
          id: 'acc_' + i, name: a.name, type: a.type, initialCents: a.initialCents,
          sort: a.sort, note: a.note, hidden: false, archived: false,
          deleted: false, createdAt: Date.now(), updatedAt: Date.now()
        };
      }),
      categories: presetCategories('expense').concat(presetCategories('income')),
      transactions: [],
      budgets: {},
      recurring: [],
      templates: [],
      savings: [],
      savingsRecords: [],
      trash: [],
      settings: {
        currency: 'CNY',
        defaultAccountId: 'acc_1',
        reminderTime: '20:00',
        gestureEnabled: false,
        theme: 'light',
        lockEnabled: false,
        lockCode: ''
      }
    };
  }

  var state = null;
  var bookScope = null; /* null / 'all' = 全部账本；否则为指定账本 id */

  /* v2 -> v3 增量迁移：只补字段，绝不改动已有值 */
  function findOtherId(d, type) {
    for (var i = 0; i < d.categories.length; i++) {
      if (d.categories[i].name === '其他' && d.categories[i].type === type && !d.categories[i].parentId && !d.categories[i].deleted) return d.categories[i].id;
    }
    var list = presetCategories(type);
    for (var j = 0; j < list.length; j++) if (list[j].name === '其他' && !list[j].parentId) return list[j].id;
    return type === 'income' ? 'cat_income_6' : 'cat_expense_14';
  }

  function migrate(userId) {
    var d = ensureData(userId);
    var now = Date.now();
    if (!d.books || !d.books.length) {
      d.books = [{ id: DEFAULT_BOOK_ID, name: '日常账本', icon: '日', color: '#FFB742', archived: false, sort: 1, createdAt: now, updatedAt: now }];
    }
    if (!d.activeBookId) d.activeBookId = DEFAULT_BOOK_ID;
    if (!d.templates) d.templates = [];
    if (!d.savings) d.savings = [];
    if (!d.savingsRecords) d.savingsRecords = [];

    var fresh = presetCategories('expense').concat(presetCategories('income'));
    var idMap = {};
    for (var i = 0; i < fresh.length; i++) idMap[fresh[i].id] = fresh[i];

    /* 首次从 v2 升级：补齐缺失的预置分类（含二级分类），但不覆盖用户已有的同名 id 分类。
       用 version 标记确保只补一次——用户之后主动删除的预置分类不会被重新加回。 */
    var firstUpgrade = !d.version || d.version < 4;
    if (firstUpgrade) {
      var existingIds = {};
      for (var e = 0; e < d.categories.length; e++) existingIds[d.categories[e].id] = true;
      for (var f = 0; f < fresh.length; f++) {
        if (!existingIds[fresh[f].id]) d.categories.push(JSON.parse(JSON.stringify(fresh[f])));
      }
    }

    /* 所有分类补 parentId / deleted 字段 */
    for (var c = 0; c < d.categories.length; c++) {
      if (typeof d.categories[c].parentId === 'undefined') d.categories[c].parentId = null;
      if (typeof d.categories[c].deleted === 'undefined') d.categories[c].deleted = false;
    }
    /* 兜底：确保“其他”存在，供分类删除时转移账单 */
    var hasOtherExpense = false, hasOtherIncome = false;
    for (var c2 = 0; c2 < d.categories.length; c2++) {
      if (d.categories[c2].name === '其他' && d.categories[c2].type === 'expense' && !d.categories[c2].parentId) hasOtherExpense = true;
      if (d.categories[c2].name === '其他' && d.categories[c2].type === 'income' && !d.categories[c2].parentId) hasOtherIncome = true;
    }
    if (!hasOtherExpense) { for (var oi = 0; oi < fresh.length; oi++) { if (fresh[oi].name === '其他' && fresh[oi].type === 'expense' && !fresh[oi].parentId) { d.categories.push(JSON.parse(JSON.stringify(fresh[oi]))); break; } } }
    if (!hasOtherIncome && idMap['cat_income_6']) d.categories.push(JSON.parse(JSON.stringify(idMap['cat_income_6'])));

    for (var t = 0; t < d.transactions.length; t++) {
      var tx = d.transactions[t];
      if (!tx.bookId) tx.bookId = DEFAULT_BOOK_ID;
      if (!tx.reimburse) tx.reimburse = 'none';
      if (typeof tx.refundOf === 'undefined') tx.refundOf = null;
      if (!tx.currency) tx.currency = 'CNY';
      if (typeof tx.originalCents !== 'number') tx.originalCents = tx.amountCents;
      if (typeof tx.exchangeRate !== 'number') tx.exchangeRate = 1;
      if (typeof tx.deleted === 'undefined') tx.deleted = false;
    }
    for (var a = 0; a < d.accounts.length; a++) {
      if (typeof d.accounts[a].hidden === 'undefined') d.accounts[a].hidden = false;
      if (typeof d.accounts[a].archived === 'undefined') d.accounts[a].archived = false;
    }
    for (var r = 0; r < d.recurring.length; r++) {
      if (!d.recurring[r].bookId) d.recurring[r].bookId = DEFAULT_BOOK_ID;
    }
    var def = createEmptyData().settings;
    for (var k in def) if (typeof d.settings[k] === 'undefined') d.settings[k] = def[k];
    d.version = DATA_VERSION;
  }

  function load() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      state = raw ? JSON.parse(raw) : null;
    } catch (e) { state = null; }
    if (!state || typeof state !== 'object') {
      state = { version: 2, users: [], session: null, data: {} };
    }
    if (!state.users) state.users = [];
    if (!state.data) state.data = {};
    ensureData(GUEST_ID);
    if (state.session) ensureData(state.session);
    migrate(GUEST_ID);
    if (state.session) migrate(state.session);
    save();
    if (global.Core) global.Core.state = state;
    return state;
  }

  function save() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); return true; }
    catch (e) { return false; }
  }

  function ensureData(userId) {
    if (!state.data[userId]) state.data[userId] = createEmptyData();
    var d = state.data[userId];
    if (!d.accounts) d.accounts = [];
    if (!d.categories) d.categories = [];
    if (!d.transactions) d.transactions = [];
    if (!d.budgets) d.budgets = {};
    if (!d.recurring) d.recurring = [];
    if (!d.templates) d.templates = [];
    if (!d.savings) d.savings = [];
    if (!d.savingsRecords) d.savingsRecords = [];
    if (!d.trash) d.trash = [];
    if (!d.books || !d.books.length) d.books = createEmptyData().books;
    if (!d.settings) d.settings = createEmptyData().settings;
    return d;
  }

  function currentUserId() { return state.session || GUEST_ID; }
  function currentUser() {
    var id = currentUserId();
    if (id === GUEST_ID) return { id: GUEST_ID, username: '本地用户', nickname: '本地用户', guest: true };
    for (var i = 0; i < state.users.length; i++) if (state.users[i].id === id) return state.users[i];
    return { id: GUEST_ID, username: '本地用户', nickname: '本地用户', guest: true };
  }
  function db(userId) { return ensureData(userId || currentUserId()); }

  function activeList(userId, collection) {
    return db(userId)[collection].filter(function (x) { return !x.deleted; });
  }

  function findById(userId, collection, id) {
    var list = db(userId)[collection];
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }

  function softDelete(userId, collection, id) {
    var list = db(userId)[collection];
    for (var i = 0; i < list.length; i++) {
      if (list[i].id === id) {
        var item = list.splice(i, 1)[0];
        item.deleted = true;
        item.deletedAt = Date.now();
        db(userId).trash.unshift({ id: uid('trash'), collection: collection, item: item, deletedAt: item.deletedAt });
        save();
        return true;
      }
    }
    return false;
  }

  function restoreFromTrash(userId, trashId) {
    var trash = db(userId).trash;
    for (var i = 0; i < trash.length; i++) {
      if (trash[i].id === trashId) {
        var entry = trash.splice(i, 1)[0];
        var item = entry.item;
        item.deleted = false;
        delete item.deletedAt;
        db(userId)[entry.collection].push(item);
        save();
        return true;
      }
    }
    return false;
  }

  function purgeTrash(userId, trashId) {
    var trash = db(userId).trash;
    for (var i = 0; i < trash.length; i++) {
      if (trash[i].id === trashId) { trash.splice(i, 1); save(); return true; }
    }
    return false;
  }

  function categoryInfo(userId, id, type) {
    var c = findById(userId, 'categories', id);
    if (c && !c.deleted) return c;
    var fallback = presetCategories(type || 'expense').filter(function (x) { return x.name === '其他' && !x.parentId; })[0];
    return fallback || { name: '其他', icon: '其', color: '#64748B', parentId: null };
  }

  function categoryPath(userId, id, type) {
    var c = categoryInfo(userId, id, type);
    if (c.parentId) {
      var p = findById(userId, 'categories', c.parentId);
      if (p) return p.name + ' · ' + c.shortName;
    }
    return c.name;
  }

  function accountInfo(userId, id) {
    var a = findById(userId, 'accounts', id);
    return a && !a.deleted ? a : { name: '未指定账户', type: 'cash', icon: '账', color: '#86909C' };
  }

  function accountBalance(userId, accountId) {
    var acc = findById(userId, 'accounts', accountId);
    var balance = acc ? acc.initialCents : 0;
    var list = activeList(userId, 'transactions');
    for (var i = 0; i < list.length; i++) {
      var t = list[i];
      if (t.type === 'income' && t.accountId === accountId) balance += t.amountCents;
      else if (t.type === 'expense' && t.accountId === accountId) balance -= t.amountCents;
      else if (t.type === 'transfer') {
        if (t.accountId === accountId) balance -= t.amountCents;
        if (t.toAccountId === accountId) balance += t.amountCents;
      }
    }
    return balance;
  }

  /* 账本作用域：统计、预算、导出统一走这里 */
  function inBookScope(t) {
    if (!bookScope || bookScope === 'all') return true;
    return (t.bookId || DEFAULT_BOOK_ID) === bookScope;
  }
  function setBookScope(id) { bookScope = id || null; }
  function getBookScope() { return bookScope; }

  function activeBookId(userId) {
    var d = db(userId);
    for (var i = 0; i < d.books.length; i++) if (d.books[i].id === d.activeBookId && !d.books[i].archived) return d.books[i].id;
    return d.books.length ? d.books[0].id : DEFAULT_BOOK_ID;
  }
  function setActiveBook(userId, id) {
    db(userId).activeBookId = id;
    bookScope = id;
    save();
  }
  function bookInfo(userId, id) {
    var d = db(userId);
    for (var i = 0; i < d.books.length; i++) if (d.books[i].id === id) return d.books[i];
    return { id: DEFAULT_BOOK_ID, name: '日常账本', icon: '日', color: '#FFB742' };
  }

  function rangeBounds(range, anchorTs) {
    var d = new Date(anchorTs || Date.now());
    var start, end, prevStart, prevEnd, label;
    if (range === 'week') {
      var day = d.getDay() || 7;
      start = new Date(d.getFullYear(), d.getMonth(), d.getDate() - day + 1).getTime();
      end = start + 7 * 86400000;
      prevStart = start - 7 * 86400000;
      prevEnd = start;
      label = '本周';
    } else if (range === 'year') {
      start = new Date(d.getFullYear(), 0, 1).getTime();
      end = new Date(d.getFullYear() + 1, 0, 1).getTime();
      prevStart = new Date(d.getFullYear() - 1, 0, 1).getTime();
      prevEnd = start;
      label = d.getFullYear() + '年';
    } else {
      start = new Date(d.getFullYear(), d.getMonth(), 1).getTime();
      end = new Date(d.getFullYear(), d.getMonth() + 1, 1).getTime();
      prevStart = new Date(d.getFullYear(), d.getMonth() - 1, 1).getTime();
      prevEnd = start;
      label = d.getFullYear() + '年' + (d.getMonth() + 1) + '月';
    }
    return { start: start, end: end, prevStart: prevStart, prevEnd: prevEnd, label: label };
  }

  function statsBetween(userId, start, end) {
    var income = 0, expense = 0, count = 0, reimbursePending = 0;
    var list = activeList(userId, 'transactions');
    for (var i = 0; i < list.length; i++) {
      var t = list[i];
      if (!inBookScope(t)) continue;
      var ts = t.occurredAt;
      if (ts < start || ts >= end) continue;
      count++;
      if (t.type === 'income') income += t.amountCents;
      else if (t.type === 'expense') {
        expense += t.amountCents;
        if (t.reimburse === 'pending') reimbursePending += t.amountCents;
      }
    }
    return { income: income, expense: expense, balance: income - expense, count: count, reimbursePending: reimbursePending };
  }

  function categoryStats(userId, start, end, type) {
    var map = {};
    var list = activeList(userId, 'transactions');
    for (var i = 0; i < list.length; i++) {
      var t = list[i];
      if (!inBookScope(t)) continue;
      if (t.type !== (type || 'expense')) continue;
      if (t.occurredAt < start || t.occurredAt >= end) continue;
      map[t.categoryId || 'none'] = (map[t.categoryId || 'none'] || 0) + t.amountCents;
    }
    var arr = [];
    for (var k in map) if (map.hasOwnProperty(k)) arr.push({ id: k, value: map[k], info: categoryInfo(userId, k, type || 'expense') });
    arr.sort(function (a, b) { return b.value - a.value; });
    return arr;
  }

  function dailyStats(userId, start, end, field) {
    var map = {};
    var list = activeList(userId, 'transactions');
    for (var i = 0; i < list.length; i++) {
      var t = list[i];
      if (!inBookScope(t)) continue;
      if (t.type === 'transfer') continue;
      if (t.occurredAt < start || t.occurredAt >= end) continue;
      var key = dayKey(t.occurredAt);
      if (!map[key]) map[key] = { income: 0, expense: 0, balance: 0 };
      if (t.type === 'income') map[key].income += t.amountCents;
      else map[key].expense += t.amountCents;
    }
    var keys = Object.keys(map).sort();
    for (var j = 0; j < keys.length; j++) map[keys[j]].balance = map[keys[j]].income - map[keys[j]].expense;
    return map;
  }

  function monthlyStats(userId, year, monthCount) {
    var result = [];
    for (var i = monthCount - 1; i >= 0; i--) {
      var d = new Date(year, monthCount - 1 - i, 1);
      var s = new Date(d.getFullYear(), d.getMonth(), 1).getTime();
      var e = new Date(d.getFullYear(), d.getMonth() + 1, 1).getTime();
      var st = statsBetween(userId, s, e);
      result.push({ key: d.getFullYear() + '-' + pad(d.getMonth() + 1), label: (d.getMonth() + 1) + '月', income: st.income, expense: st.expense, balance: st.balance });
    }
    return result;
  }

  function budgetForMonth(userId, month) {
    var b = db(userId).budgets[month] || { totalCents: 0, categories: {}, updatedAt: 0 };
    if (!b.categories) b.categories = {};
    return b;
  }

  function setBudget(userId, month, totalCents, categories) {
    db(userId).budgets[month] = {
      totalCents: Math.max(0, Math.round(totalCents)),
      categories: categories || {},
      updatedAt: Date.now()
    };
    save();
  }

  function budgetStatus(userId, month) {
    var b = budgetForMonth(userId, month);
    var s = new Date(month + '-01T00:00:00').getTime();
    var e = new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 1).getTime();
    var spent = statsBetween(userId, s, e).expense;
    var catSpent = categoryStats(userId, s, e, 'expense');
    var map = {};
    for (var i = 0; i < catSpent.length; i++) map[catSpent[i].id] = catSpent[i].value;
    var rows = [];
    var cats = activeList(userId, 'categories').filter(function (c) { return c.type === 'expense' && !c.parentId; });
    for (var j = 0; j < cats.length; j++) {
      var limit = b.categories[cats[j].id] || 0;
      var used = map[cats[j].id] || 0;
      var children = activeList(userId, 'categories').filter(function (c) { return c.parentId === cats[j].id; });
      for (var k = 0; k < children.length; k++) {
        used += map[children[k].id] || 0;
        limit += b.categories[children[k].id] || 0;
      }
      if (limit > 0 || used > 0) rows.push({ cat: cats[j], limit: limit, used: used });
    }
    var pct = b.totalCents > 0 ? spent / b.totalCents : 0;
    return { total: b.totalCents, spent: spent, remain: b.totalCents - spent, percent: pct, rows: rows, categories: b.categories };
  }

  function advanceNext(ts, cycle) {
    var d = new Date(ts);
    if (cycle === 'day') return d.getTime() + 86400000;
    if (cycle === 'week') return d.getTime() + 7 * 86400000;
    if (cycle === 'month') return new Date(d.getFullYear(), d.getMonth() + 1, d.getDate(), d.getHours(), d.getMinutes()).getTime();
    if (cycle === 'year') return new Date(d.getFullYear() + 1, d.getMonth(), d.getDate(), d.getHours(), d.getMinutes()).getTime();
    return ts;
  }

  function materializeRecurring(userId) {
    var data = db(userId);
    var now = Date.now();
    var changed = false;
    for (var i = 0; i < data.recurring.length; i++) {
      var r = data.recurring[i];
      if (r.deleted || !r.enabled) continue;
      var guard = 0;
      while (r.nextAt <= now && guard < 50) {
        data.transactions.push({
          id: uid('tx'), userId: userId, type: r.type, amountCents: r.amountCents,
          categoryId: r.categoryId, accountId: r.accountId,
          toAccountId: r.toAccountId || null, bookId: r.bookId || DEFAULT_BOOK_ID,
          occurredAt: r.nextAt, syncedAt: null, synced: false,
          note: r.note || '周期记账', tags: r.tags || [], reimburse: 'none', refundOf: null,
          currency: 'CNY', originalCents: r.amountCents, exchangeRate: 1,
          attachment: null, createdAt: now, updatedAt: now
        });
        r.nextAt = advanceNext(r.nextAt, r.cycle);
        r.lastGeneratedAt = now;
        changed = true;
        guard++;
      }
    }
    if (changed) save();
    return changed;
  }

  function exportCSV(userId) {
    var list = activeList(userId, 'transactions').filter(inBookScope).slice().sort(function (a, b) { return a.occurredAt - b.occurredAt; });
    var rows = [['类型', '分类', '账户', '转入账户', '金额(元)', '原币金额', '币种', '汇率', '发生时间', '同步时间', '备注', '标签', '报销状态', '账本']];
    for (var i = 0; i < list.length; i++) {
      var t = list[i];
      var typeText = t.type === 'expense' ? '支出' : (t.type === 'income' ? '收入' : '转账');
      var cat = t.type === 'transfer' ? '-' : categoryPath(userId, t.categoryId, t.type);
      var to = t.type === 'transfer' ? accountInfo(userId, t.toAccountId).name : '-';
      var reimburseText = t.reimburse === 'pending' ? '待报销' : (t.reimburse === 'done' ? '已报销' : '');
      rows.push([
        typeText, cat, accountInfo(userId, t.accountId).name, to,
        centsToYuan(t.amountCents), centsToYuan(t.originalCents == null ? t.amountCents : t.originalCents),
        t.currency || 'CNY', String(t.exchangeRate || 1),
        new Date(t.occurredAt).toLocaleString('zh-CN'),
        t.syncedAt ? new Date(t.syncedAt).toLocaleString('zh-CN') : '未同步',
        t.note || '', (t.tags || []).join(' '), reimburseText, bookInfo(userId, t.bookId).name
      ]);
    }
    var csv = rows.map(function (r) {
      return r.map(function (cell) { return '"' + String(cell).replace(/"/g, '""') + '"'; }).join(',');
    }).join('\r\n');
    return '\ufeff' + csv;
  }

  /* CSV 解析：支持本应用导出格式与常见手工 CSV */
  function parseCSV(text) {
    var s = String(text || '').replace(/^\ufeff/, '');
    var rows = [], row = [], cell = '', quoted = false;
    for (var i = 0; i < s.length; i++) {
      var ch = s[i];
      if (quoted) {
        if (ch === '"' && s[i + 1] === '"') { cell += '"'; i++; }
        else if (ch === '"') quoted = false;
        else cell += ch;
      } else {
        if (ch === '"') quoted = true;
        else if (ch === ',') { row.push(cell); cell = ''; }
        else if (ch === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
        else if (ch === '\r') { /* skip */ }
        else cell += ch;
      }
    }
    if (cell || row.length) { row.push(cell); rows.push(row); }
    return rows.filter(function (r) { return r.some(function (c) { return String(c).trim(); }); });
  }

  function importCSV(userId, text) {
    var rows = parseCSV(text);
    if (!rows.length) return { ok: 0, skipped: 0, message: '文件为空' };
    var header = rows[0].map(function (x) { return String(x).trim(); });
    var idx = {};
    var alias = {
      '类型': ['类型', '收支', '收支类型'], '分类': ['分类', '类别'], '账户': ['账户', '账号'],
      '金额(元)': ['金额(元)', '金额', '金额元'], '发生时间': ['发生时间', '日期', '时间', '交易时间'],
      '备注': ['备注', '说明', '摘要'], '标签': ['标签'], '报销状态': ['报销状态', '报销']
    };
    for (var k in alias) {
      for (var a = 0; a < alias[k].length; a++) {
        var p = header.indexOf(alias[k][a]);
        if (p >= 0) { idx[k] = p; break; }
      }
    }
    if (typeof idx['金额(元)'] !== 'number') return { ok: 0, skipped: rows.length - 1, message: '未找到“金额”列' };
    var startRow = 1;
    var d = db(userId);
    var ok = 0, skipped = 0;
    var now = Date.now();
    for (var i = startRow; i < rows.length; i++) {
      var r = rows[i];
      var rawAmount = String(r[idx['金额(元)']] || '').replace(/[¥￥,\s-]/g, '');
      var cents = yuanToCents(rawAmount);
      if (!isFinite(cents) || cents <= 0) { skipped++; continue; }
      var typeText = idx['类型'] != null ? String(r[idx['类型']] || '').trim() : '支出';
      var type = typeText.indexOf('收') >= 0 ? 'income' : (typeText.indexOf('转') >= 0 ? 'transfer' : 'expense');
      var catName = idx['分类'] != null ? String(r[idx['分类']] || '').trim() : '';
      var catId = null;
      if (catName && type !== 'transfer') {
        var found = null;
        for (var c = 0; c < d.categories.length && !found; c++) {
          if (d.categories[c].deleted || d.categories[c].type !== type) continue;
          if (d.categories[c].name === catName || d.categories[c].shortName === catName) found = d.categories[c];
        }
        if (!found) {
          var parts = catName.split('·');
          for (var c2 = 0; c2 < d.categories.length && !found; c2++) {
            if (d.categories[c2].deleted) continue;
            if (d.categories[c2].name === parts[0] || d.categories[c2].shortName === parts[0]) found = d.categories[c2];
          }
        }
        catId = found ? found.id : (type === 'income' ? 'cat_income_6' : findOtherId(d, 'expense'));
      } else {
        catId = type === 'income' ? 'cat_income_6' : 'cat_expense_10';
      }
      var accName = idx['账户'] != null ? String(r[idx['账户']] || '').trim() : '';
      var accId = d.settings.defaultAccountId || (d.accounts[0] && d.accounts[0].id) || null;
      if (accName) {
        for (var a = 0; a < d.accounts.length; a++) if (d.accounts[a].name === accName) { accId = d.accounts[a].id; break; }
      }
      var occurred = now;
      if (idx['发生时间'] != null && r[idx['发生时间']]) {
        var raw = String(r[idx['发生时间']]).trim().replace(/\//g, '-');
        var parsed = new Date(raw).getTime();
        if (isFinite(parsed) && parsed > 0) occurred = parsed;
      }
      var reimburse = 'none';
      if (idx['报销状态'] != null) {
        var rt = String(r[idx['报销状态']] || '');
        if (rt.indexOf('待') >= 0) reimburse = 'pending';
        else if (rt.indexOf('已') >= 0) reimburse = 'done';
      }
      var currency = idx['币种'] != null ? String(r[idx['币种']] || 'CNY').trim() : 'CNY';
      var rate = idx['汇率'] != null ? parseFloat(String(r[idx['汇率']] || '1')) : 1;
      if (!isFinite(rate) || rate <= 0) rate = 1;
      d.transactions.push({
        id: uid('tx'), userId: userId, type: type, amountCents: cents,
        categoryId: type === 'transfer' ? null : catId, accountId: accId,
        toAccountId: null, bookId: activeBookId(userId), occurredAt: occurred,
        syncedAt: null, synced: false,
        note: idx['备注'] != null ? String(r[idx['备注']] || '').trim().slice(0, 50) : '',
        tags: idx['标签'] != null ? String(r[idx['标签']] || '').split(/\s+/).filter(Boolean) : [],
        reimburse: reimburse, refundOf: null, currency: currency,
        originalCents: cents, exchangeRate: rate,
        attachment: null, createdAt: now, updatedAt: now, importSource: 'csv'
      });
      ok++;
    }
    if (ok) save();
    return { ok: ok, skipped: skipped, message: '导入完成' };
  }

  /* ============ 智能分类 ============ */
  /* 根据文本（商户名+商品名+备注+平台分类）推断一级分类名。
     返回 { name, reason } 或 null。 */
  function autoCategory(text, type, platformCategory) {
    var s = String(text == null ? '' : text).toLowerCase();
    var t = type === 'income' ? 'income' : 'expense';

    /* 平台原始分类优先：精确映射，最可靠 */
    if (platformCategory) {
      var mapped = PLATFORM_CATEGORY_MAP[String(platformCategory).trim()];
      if (mapped) {
        var found = findCategoryByName(t, mapped);
        if (found) return { id: found.id, name: found.name, reason: '平台分类「' + platformCategory + '」' };
      }
    }

    /* 关键词匹配：取命中词最长的规则，避免"中国银行"误判为通信 */
    var rules = AUTO_RULES[t] || [];
    var best = null, bestLen = 0;
    for (var i = 0; i < rules.length; i++) {
      for (var j = 0; j < rules[i].words.length; j++) {
        var w = String(rules[i].words[j]).toLowerCase();
        if (w && s.indexOf(w) >= 0 && w.length > bestLen) {
          best = rules[i]; bestLen = w.length;
        }
      }
    }
    if (best) {
      var c = findCategoryByName(t, best.name);
      if (c) return { id: c.id, name: c.name, reason: '关键词匹配' };
    }
    return null;
  }

  function findCategoryByName(type, name) {
    var list = db().categories;
    for (var i = 0; i < list.length; i++) {
      if (list[i].deleted) continue;
      if (list[i].type === type && !list[i].parentId && list[i].name === name) return list[i];
    }
    return null;
  }

  /* ============ 截图 OCR 文字 -> 记账字段 ============ */
  function parseOcrText(text, meta) {
    var s = String(text || '').replace(/\r/g, '').replace(/[−–—－]/g, '-');
    var lines = s.split('\n').map(function (x) { return x.trim(); }).filter(function (x) { return !!x; });
    var joined = lines.join(' ').replace(/(\d)\s+(?=\d)/g, '$1');

    function pickAmount() {
      /* 优先用 OCR 词框：大号金额的字高明显大于条码/小字，避免抓错金额 */
      var words = meta && meta.words ? meta.words : [];
      var cands = [];
      for (var w = 0; w < words.length; w++) {
        var raw = String(words[w] && words[w].text || '').replace(/[−–—－]/g, '-').replace(/\s/g, '');
        var m0 = raw.match(/[¥￥]?(-?\d[\d,]*\.\d{2})/);
        if (!m0) continue;
        var v0 = Math.abs(Number(m0[1].replace(/,/g, '')));
        if (!isFinite(v0) || v0 <= 0) continue;
        var b = words[w].bbox || {};
        var h = Math.max(0, (b.y1 || 0) - (b.y0 || 0));
        var conf = typeof words[w].confidence === 'number' ? words[w].confidence : 0;
        var bonus = /-/.test(raw) ? 5 : 0;
        cands.push({ v: v0, score: h + conf / 20 + bonus });
      }
      if (cands.length) {
        cands.sort(function (a, b) { return b.score - a.score; });
        return cands[0].v;
      }
      var pats = [
        /(?:实付金额|实付|支付金额|付款金额|交易金额|金额合计|合计|金额|支付)[^0-9\-]{0,10}(-?\d[\d,]*\.\d{2})/,
        /[¥￥]\s*(-?\d[\d,]*\.\d{2})/,
        /(-?\d[\d,]*\.\d{2})/
      ];
      for (var i = 0; i < pats.length; i++) {
        var m = joined.match(pats[i]);
        if (m && m[1]) {
          var v = Math.abs(Number(m[1].replace(/,/g, '')));
          if (isFinite(v) && v > 0) return v;
        }
      }
      return 0;
    }

    function pickMerchant() {
      var pats = [
        /(?:商户全称|商家全称|商户名称|商家名称|收款方|交易对方|商户|商家)[:：\s]*([\u4e00-\u9fa5A-Za-z0-9·（）()]{2,24})/,
        /(?:支付给|付款给|消费于)[:：\s]*([\u4e00-\u9fa5A-Za-z0-9·（）()]{2,24})/
      ];
      for (var i = 0; i < pats.length; i++) {
        var m = s.match(pats[i]);
        if (m && m[1]) return m[1].trim();
      }
      for (var j = 0; j < lines.length; j++) {
        var line = lines[j];
        if (/^[\u4e00-\u9fa5A-Za-z][\u4e00-\u9fa5A-Za-z0-9· ]{1,20}$/.test(line) &&
            !/金额|时间|订单|支付|成功|状态|日期|交易/.test(line)) return line.trim();
      }
      return '';
    }

    function pickDate() {
      var now = new Date();
      var h = now.getHours(), mi = now.getMinutes();
      var tm = joined.match(/(\d{1,2}):(\d{2})/);
      if (tm) { h = Number(tm[1]); mi = Number(tm[2]); }
      var m = joined.match(/(20\d{2})\s*[-/年.]\s*(\d{1,2})\s*[-/月.]\s*(\d{1,2})/);
      if (m) {
        var ts = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), h, mi, 0, 0).getTime();
        if (isFinite(ts)) return ts;
      }
      var m2 = joined.match(/(?:^|\s)(\d{1,2})\s*月\s*(\d{1,2})\s*日/);
      if (m2) {
        var ts2 = new Date(now.getFullYear(), Number(m2[1]) - 1, Number(m2[2]), h, mi, 0, 0).getTime();
        if (isFinite(ts2)) return ts2;
      }
      if (/昨天/.test(joined)) {
        var y = new Date(Date.now() - 86400000);
        return new Date(y.getFullYear(), y.getMonth(), y.getDate(), h, mi, 0, 0).getTime();
      }
      if (/今天/.test(joined)) {
        return new Date(now.getFullYear(), now.getMonth(), now.getDate(), h, mi, 0, 0).getTime();
      }
      return 0;
    }

    var amountYuan = pickAmount();
    var amountCents = amountYuan ? Math.round(amountYuan * 100) : 0;
    var type = 'expense';
    if (/退款成功|已收款|收款成功|收入|转入|红包收入/.test(joined)) type = 'income';
    else if (/支出|付款|支付成功|消费|转账|已支付/.test(joined)) type = 'expense';
    var merchant = pickMerchant();
    var occurredAt = pickDate();
    var guess = autoCategory((merchant ? merchant + ' ' : '') + joined, type);
    return {
      amountYuan: amountYuan ? amountYuan.toFixed(2) : '',
      amountCents: amountCents,
      type: type,
      merchant: merchant,
      occurredAt: occurredAt,
      categoryId: guess ? guess.id : null,
      categoryName: guess ? guess.name : ''
    };
  }

  /* ============ 微信 / 支付宝 / 美团 / 抖音 / 京东账单解析 ============ */
  /* 自动识别来源：wechat / alipay / meituan / douyin / jd / generic */
  function detectBillFormat(text) {
    var s = String(text || '');
    if (s.indexOf('微信支付账单明细') >= 0 || s.indexOf('微信支付') >= 0 && s.indexOf('交易单号') >= 0) return 'wechat';
    if (s.indexOf('支付宝') >= 0 && (s.indexOf('交易订单号') >= 0 || s.indexOf('商家订单号') >= 0 || s.indexOf('电子客户回单') >= 0)) return 'alipay';
    if (s.indexOf('京东') >= 0 && (s.indexOf('交易时间') >= 0 || s.indexOf('账户流水') >= 0 || s.indexOf('商户订单号') >= 0)) return 'jd';
    if (s.indexOf('抖音') >= 0 && (s.indexOf('记账时间') >= 0 || s.indexOf('资金流水单号') >= 0 || s.indexOf('收支金额') >= 0)) return 'douyin';
    if (s.indexOf('记账时间') >= 0 && s.indexOf('收支类型') >= 0 && s.indexOf('收支金额') >= 0) return 'douyin';
    if (s.indexOf('美团') >= 0 && (s.indexOf('交易时间') >= 0 || s.indexOf('订单号') >= 0 || s.indexOf('账单') >= 0)) return 'meituan';
    if (s.indexOf('交易时间') >= 0 && s.indexOf('收/支') >= 0) return 'wechat';
    if (s.indexOf('交易创建时间') >= 0 && s.indexOf('收/支') >= 0) return 'alipay';
    return 'generic';
  }

  /* 清洗金额：去 ¥ ￥ 逗号 空格 */
  function cleanAmount(s) {
    return String(s == null ? '' : s).replace(/[¥￥,\s]/g, '');
  }

  /* 解析账单文本，返回预览行（不落库）。
     每行：{ date, type, amountCents, counterparty, product, note, platformCategory, status, billNo, fingerprint }
     status: 'ok' | 'ignored'；ignored 表示中性交易/失败交易，不计入。 */
  function parseBillText(text, formatHint) {
    var fmt = formatHint && formatHint !== 'auto' ? formatHint : detectBillFormat(text);
    var rows = parseCSV(text);
    if (!rows.length) return { format: fmt, rows: [], message: '文件为空' };

    /* 找到真正的表头行：兼容微信/支付宝/美团/抖音/京东多种表头 */
    function looksLikeHeader(cells) {
      if (!cells || cells.length < 3) return false;
      var joined = cells.join(' ');
      if (joined.indexOf('---') >= 0) return false;
      var hasTime = /交易时间|交易创建时间|记账时间|订单创建时间|付款时间|时间/.test(joined);
      var hasAmount = /金额|发生额|收支金额|收入金额|支出金额/.test(joined);
      var hasType = /收\s*\/\s*支|收支类型|收支方向|收支/.test(joined);
      return hasTime && (hasAmount || hasType);
    }
    var headerIdx = -1;
    for (var i = 0; i < Math.min(rows.length, 60); i++) {
      if (looksLikeHeader(rows[i])) { headerIdx = i; break; }
    }
    if (headerIdx < 0) return { format: fmt, rows: [], message: '未找到账单表头（需含时间列和金额/收支列）' };

    var header = rows[headerIdx].map(function (x) { return String(x).trim(); });
    function col(names) {
      for (var n = 0; n < names.length; n++) {
        for (var k = 0; k < header.length; k++) {
          if (header[k] === names[n]) return k;
        }
      }
      return -1;
    }
    var ciTime = col(['交易时间', '交易创建时间', '记账时间', '订单创建时间', '付款时间', '时间', '账单日期']);
    var ciType = col(['收/支', '收 / 支', '收支', '收支类型', '收支方向']);
    var ciAmount = col(['金额(元)', '金额（元）', '金额', '收支金额(元)', '收支金额（元）', '收支金额', '发生额', '实付金额', '订单金额']);
    var ciIncome = col(['收入金额(元)', '收入金额（元）', '收入金额']);
    var ciExpense = col(['支出金额(元)', '支出金额（元）', '支出金额']);
    var ciParty = col(['交易对方', '对方', '商户', '商户名称', '商家名称', '收款方']);
    var ciProduct = col(['商品', '商品说明', '商品名称', '商品名', '业务名称', '交易类型']);
    var ciCategory = col(['交易分类', '业务名称', '业务类型', '交易类型', '平台分类']);
    var ciStatus = col(['当前状态', '交易状态', '订单状态', '状态']);
    var ciBillNo = col(['交易单号', '交易订单号', '交易号', '订单号', '资金流水单号', '抖音支付订单号', '商户订单号']);
    var ciNote = col(['备注', '交易备注']);
    var ciPayType = col(['支付方式', '收/付款方式', '账户类型', '余额类型']);

    if (ciTime < 0 || (ciAmount < 0 && ciIncome < 0 && ciExpense < 0)) {
      return { format: fmt, rows: [], message: '表头缺少时间列或金额列' };
    }

    var out = [];
    for (var r = headerIdx + 1; r < rows.length; r++) {
      var row = rows[r];
      if (!row || row.length < 2) continue;
      var timeStr = String(row[ciTime] || '').trim();
      if (!timeStr || timeStr.indexOf('---') >= 0) continue;
      var typeRaw = ciType >= 0 ? String(row[ciType] || '').trim() : '';
      var statusRaw = ciStatus >= 0 ? String(row[ciStatus] || '').trim() : '';
      var cents = 0;
      var typeFromAmount = '';
      if (ciIncome >= 0 || ciExpense >= 0) {
        /* 京东商家流水：收入金额 / 支出金额 分列 */
        var inCents = ciIncome >= 0 ? Math.abs(yuanToCents(cleanAmount(row[ciIncome]))) : 0;
        var outCents = ciExpense >= 0 ? Math.abs(yuanToCents(cleanAmount(row[ciExpense]))) : 0;
        if (!isFinite(inCents)) inCents = 0;
        if (!isFinite(outCents)) outCents = 0;
        if (inCents > 0) { cents = inCents; typeFromAmount = 'income'; }
        else if (outCents > 0) { cents = outCents; typeFromAmount = 'expense'; }
      } else {
        var amountRaw = cleanAmount(ciAmount >= 0 ? row[ciAmount] : '');
        cents = yuanToCents(amountRaw);
        if (!isFinite(cents)) cents = 0;
        cents = Math.abs(cents);
      }

      /* 中性交易 / 失败交易不计入 */
      var isIncome = typeRaw.indexOf('收入') >= 0 || typeFromAmount === 'income';
      var isExpense = typeRaw.indexOf('支出') >= 0 || typeFromAmount === 'expense';
      var neutral = /不计收支|中性|不涉及|充值\/提现|充值提现/.test(typeRaw) || typeRaw === '/';
      if (!typeRaw && !typeFromAmount) neutral = true;
      var failed = /失败|已关闭|已撤销|退款成功|全额退款|已退回|关闭/.test(statusRaw);
      var status = 'ok';
      if (neutral || failed || (!isIncome && !isExpense)) status = 'ignored';

      var occurred = new Date(timeStr.replace(/\//g, '-')).getTime();
      if (!isFinite(occurred) || occurred <= 0) occurred = Date.now();

      var party = ciParty >= 0 ? String(row[ciParty] || '').trim() : '';
      var product = ciProduct >= 0 ? String(row[ciProduct] || '').trim() : '';
      var note = ciNote >= 0 ? String(row[ciNote] || '').trim() : '';
      var platformCategory = ciCategory >= 0 ? String(row[ciCategory] || '').trim() : '';
      var billNo = ciBillNo >= 0 ? String(row[ciBillNo] || '').trim() : '';
      var payType = ciPayType >= 0 ? String(row[ciPayType] || '').trim() : '';

      /* 指纹：优先交易单号；否则 时间+金额+对方+商品 */
      var fingerprint = billNo
        ? 'no_' + billNo
        : 'fp_' + occurred + '_' + cents + '_' + party + '_' + product;
      if (failed) fingerprint += '_failed';

      out.push({
        format: fmt,
        date: occurred,
        type: isIncome ? 'income' : 'expense',
        amountCents: cents,
        counterparty: party,
        product: product,
        note: note,
        platformCategory: platformCategory,
        payType: payType,
        status: status,
        statusText: statusRaw,
        billNo: billNo,
        fingerprint: fingerprint,
        accountName: payType
      });
    }
    return { format: fmt, rows: out, message: '解析完成' };
  }

  /* 批量导入解析后的行。options: { accountId, bookId, autoCategory, onlyOk }
     返回 { ok, skipped, duplicate, categorized, message } */
  function importBillRows(userId, rows, options) {
    options = options || {};
    var d = db(userId);
    var now = Date.now();
    var ok = 0, skipped = 0, duplicate = 0, categorized = 0;

    /* 已有指纹集合，用于去重 */
    var existing = {};
    var list = d.transactions;
    for (var i = 0; i < list.length; i++) {
      if (list[i].importFingerprint) existing[list[i].importFingerprint] = true;
    }

    var accountId = options.accountId || d.settings.defaultAccountId || (d.accounts[0] && d.accounts[0].id) || null;
    /* 按支付方式匹配账户 */
    var accounts = activeList(userId, 'accounts');
    function resolveAccount(payType) {
      if (!payType) return accountId;
      for (var a = 0; a < accounts.length; a++) {
        if (accounts[a].name === payType || payType.indexOf(accounts[a].name) >= 0) return accounts[a].id;
      }
      return accountId;
    }

    for (var j = 0; j < rows.length; j++) {
      var r = rows[j];
      if (r.status !== 'ok') { skipped++; continue; }
      if (r.fingerprint && existing[r.fingerprint]) { duplicate++; continue; }
      if (!(r.amountCents > 0)) { skipped++; continue; }

      var catId = null;
      var autoOn = options.autoCategory !== false;
      if (autoOn) {
        var guess = autoCategory(
          [r.counterparty, r.product, r.note].join(' '),
          r.type,
          r.platformCategory
        );
        if (guess) { catId = guess.id; categorized++; }
      }
      if (!catId) catId = r.type === 'income' ? 'cat_income_6' : findOtherId(d, 'expense');

      var noteParts = [];
      if (r.counterparty) noteParts.push(r.counterparty);
      if (r.product) noteParts.push(r.product);
      if (r.note) noteParts.push(r.note);
      var note = noteParts.join(' · ').slice(0, 50);

      d.transactions.push({
        id: uid('tx'), userId: userId, type: r.type, amountCents: r.amountCents,
        categoryId: catId, accountId: resolveAccount(r.payType), toAccountId: null,
        bookId: options.bookId || activeBookId(userId), occurredAt: r.date,
        syncedAt: null, synced: false, note: note, tags: [],
        reimburse: 'none', refundOf: null, currency: 'CNY',
        originalCents: r.amountCents, exchangeRate: 1, attachment: null,
        createdAt: now, updatedAt: now, importSource: r.format || 'bill',
        importFingerprint: r.fingerprint, platformBillNo: r.billNo
      });
      if (r.fingerprint) existing[r.fingerprint] = true;
      ok++;
    }
    if (ok) save();
    return {
      ok: ok, skipped: skipped, duplicate: duplicate, categorized: categorized,
      message: '导入 ' + ok + ' 笔' + (categorized ? '，自动分类 ' + categorized + ' 笔' : '') +
        (duplicate ? '，跳过重复 ' + duplicate + ' 笔' : '') + (skipped ? '，忽略 ' + skipped + ' 笔' : '')
    };
  }

  function exportBackup() {
    return JSON.stringify({ app: '钱途无量', version: DATA_VERSION, exportedAt: Date.now(), state: state }, null, 2);
  }

  function importBackup(json) {
    var obj = JSON.parse(json);
    var s = obj && obj.state ? obj.state : obj;
    if (!s || !s.data || typeof s.data !== 'object') return { ok: false, message: '备份文件格式不正确' };
    state = s;
    if (!state.users) state.users = [];
    if (!state.session) state.session = null;
    for (var u in state.data) if (state.data.hasOwnProperty(u)) migrate(u);
    save();
    if (global.Core) global.Core.state = state;
    return { ok: true, message: '备份已恢复' };
  }

  /* 退款关联 */
  function linkRefund(userId, originalId, amountCents, note) {
    var orig = findById(userId, 'transactions', originalId);
    if (!orig || orig.type !== 'expense') return { ok: false, message: '原账单不存在' };
    var cents = Math.round(amountCents);
    if (!(cents > 0)) return { ok: false, message: '退款金额需大于 0' };
    var now = Date.now();
    db(userId).transactions.push({
      id: uid('tx'), userId: userId, type: 'income', amountCents: cents,
      categoryId: 'cat_income_6', accountId: orig.accountId, toAccountId: null,
      bookId: orig.bookId || DEFAULT_BOOK_ID, occurredAt: now,
      syncedAt: null, synced: false, note: note || ('退款 · ' + categoryInfo(userId, orig.categoryId, 'expense').name),
      tags: [], reimburse: 'none', refundOf: originalId,
      currency: orig.currency || 'CNY', originalCents: cents, exchangeRate: 1,
      attachment: null, createdAt: now, updatedAt: now
    });
    save();
    return { ok: true, message: '已记录退款' };
  }
  function refundsFor(userId, txId) {
    return activeList(userId, 'transactions').filter(function (t) { return t.refundOf === txId; });
  }

  /* 存钱计划 */
  function savingBalance(userId, savingId) {
    var recs = db(userId).savingsRecords.filter(function (r) { return r.savingId === savingId && !r.deleted; });
    var total = 0;
    for (var i = 0; i < recs.length; i++) total += recs[i].type === 'in' ? recs[i].amountCents : -recs[i].amountCents;
    return total;
  }
  function addSavingRecord(userId, savingId, type, amountCents, note) {
    var cents = Math.round(amountCents);
    if (!(cents > 0)) return { ok: false, message: '金额需大于 0' };
    db(userId).savingsRecords.push({
      id: uid('svr'), savingId: savingId, type: type, amountCents: cents,
      note: note || '', occurredAt: Date.now(), createdAt: Date.now()
    });
    save();
    return { ok: true, message: type === 'in' ? '已存入' : '已取出' };
  }

  /* 隐私锁 */
  function applyTheme(theme) {
    var t = theme || db().settings.theme || 'light';
    if (t === 'auto') {
      t = (global.matchMedia && global.matchMedia('(prefers-color-scheme: dark)').matches) ? 'dark' : 'light';
    }
    if (global.document && global.document.documentElement) global.document.documentElement.setAttribute('data-theme', t);
    return t;
  }
  function checkLock(code) { return String(code || '') === String(db().settings.lockCode || ''); }
  function setLock(code) {
    db().settings.lockCode = code ? String(code) : '';
    db().settings.lockEnabled = !!code;
    save();
  }

  global.Core = {
    STORAGE_KEY: STORAGE_KEY,
    GUEST_ID: GUEST_ID,
    DEFAULT_BOOK_ID: DEFAULT_BOOK_ID,
    DATA_VERSION: DATA_VERSION,
    COLOR: COLOR,
    PRESET_EXPENSE: PRESET_EXPENSE,
    PRESET_INCOME: PRESET_INCOME,
    PRESET_ACCOUNTS: PRESET_ACCOUNTS,
    SUBCATEGORIES: SUBCATEGORIES,
    CURRENCIES: CURRENCIES,
    state: null,
    getState: function () { return state; },
    load: load,
    save: save,
    migrate: migrate,
    db: db,
    ensureData: ensureData,
    currentUserId: currentUserId,
    currentUser: currentUser,
    uid: uid,
    hash: hash,
    pad: pad,
    dayKey: dayKey,
    monthKey: monthKey,
    fmtDate: fmtDate,
    fmtDateTime: fmtDateTime,
    fmtFullDate: fmtFullDate,
    centsToYuan: centsToYuan,
    formatMoney: formatMoney,
    yuanToCents: yuanToCents,
    esc: esc,
    presetCategories: presetCategories,
    activeList: activeList,
    findById: findById,
    softDelete: softDelete,
    restoreFromTrash: restoreFromTrash,
    purgeTrash: purgeTrash,
    categoryInfo: categoryInfo,
    categoryPath: categoryPath,
    accountInfo: accountInfo,
    accountBalance: accountBalance,
    inBookScope: inBookScope,
    setBookScope: setBookScope,
    getBookScope: getBookScope,
    activeBookId: activeBookId,
    setActiveBook: setActiveBook,
    bookInfo: bookInfo,
    rangeBounds: rangeBounds,
    statsBetween: statsBetween,
    categoryStats: categoryStats,
    dailyStats: dailyStats,
    monthlyStats: monthlyStats,
    budgetForMonth: budgetForMonth,
    setBudget: setBudget,
    budgetStatus: budgetStatus,
    advanceNext: advanceNext,
    materializeRecurring: materializeRecurring,
    exportCSV: exportCSV,
    parseCSV: parseCSV,
    importCSV: importCSV,
    AUTO_RULES: AUTO_RULES,
    PLATFORM_CATEGORY_MAP: PLATFORM_CATEGORY_MAP,
    autoCategory: autoCategory,
    parseOcrText: parseOcrText,
    findCategoryByName: findCategoryByName,
    detectBillFormat: detectBillFormat,
    parseBillText: parseBillText,
    importBillRows: importBillRows,
    exportBackup: exportBackup,
    importBackup: importBackup,
    linkRefund: linkRefund,
    refundsFor: refundsFor,
    savingBalance: savingBalance,
    addSavingRecord: addSavingRecord,
    applyTheme: applyTheme,
    checkLock: checkLock,
    setLock: setLock,
    createEmptyData: createEmptyData
  };

  Core.load();
})(window);
