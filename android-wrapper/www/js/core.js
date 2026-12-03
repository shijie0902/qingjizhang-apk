/* 轻记账 Pro - 本地数据层与计算核心 */
(function (global) {
  'use strict';

  var STORAGE_KEY = 'finance_h5_state_v2';
  var GUEST_ID = '__guest__';

  var COLOR = {
    brand: '#FF9F0A',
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

  var PRESET_EXPENSE = [
    { name: '餐饮', icon: '餐', color: '#F59E0B' },
    { name: '交通', icon: '交', color: '#3B82F6' },
    { name: '购物', icon: '购', color: '#EC4899' },
    { name: '居家', icon: '居', color: '#8B5CF6' },
    { name: '娱乐', icon: '娱', color: '#06B6D4' },
    { name: '医疗', icon: '医', color: '#EF4444' },
    { name: '教育', icon: '教', color: '#10B981' },
    { name: '通信', icon: '通', color: '#0EA5E9' },
    { name: '人情', icon: '人', color: '#F97316' },
    { name: '美容', icon: '美', color: '#D946EF' },
    { name: '其他', icon: '其', color: '#64748B' }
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

  var PRESET_ACCOUNTS = [
    { name: '现金', type: 'cash', initialCents: 0, sort: 1, note: '日常现金' },
    { name: '银行卡', type: 'bank', initialCents: 0, sort: 2, note: '工资卡' },
    { name: '电子钱包', type: 'wallet', initialCents: 0, sort: 3, note: '移动支付' },
    { name: '信用卡', type: 'credit', initialCents: 0, sort: 4, note: '信用卡账户' }
  ];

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
    return src.map(function (c, i) {
      return {
        id: 'cat_' + type + '_' + i,
        type: type,
        name: c.name,
        icon: c.icon,
        color: c.color,
        sort: i + 1,
        system: true,
        deleted: false
      };
    });
  }

  function createEmptyData() {
    return {
      accounts: PRESET_ACCOUNTS.map(function (a, i) {
        return {
          id: 'acc_' + i,
          name: a.name,
          type: a.type,
          initialCents: a.initialCents,
          sort: a.sort,
          note: a.note,
          deleted: false,
          createdAt: Date.now(),
          updatedAt: Date.now()
        };
      }),
      categories: presetCategories('expense').concat(presetCategories('income')),
      transactions: [],
      budgets: {},
      recurring: [],
      trash: [],
      settings: {
        currency: 'CNY',
        defaultAccountId: 'acc_1',
        reminderTime: '20:00',
        gestureEnabled: false
      }
    };
  }

  var state = null;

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
    if (!d.trash) d.trash = [];
    if (!d.settings) d.settings = createEmptyData().settings;
    return d;
  }

  function currentUserId() {
    return state.session || GUEST_ID;
  }

  function currentUser() {
    var id = currentUserId();
    if (id === GUEST_ID) return { id: GUEST_ID, username: '本地用户', nickname: '本地用户', guest: true };
    for (var i = 0; i < state.users.length; i++) {
      if (state.users[i].id === id) return state.users[i];
    }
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
    var fallback = presetCategories(type || 'expense').filter(function (x) { return x.name === '其他'; })[0];
    return fallback || { name: '其他', icon: '其', color: '#64748B' };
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
    var income = 0, expense = 0, count = 0;
    var list = activeList(userId, 'transactions');
    for (var i = 0; i < list.length; i++) {
      var t = list[i];
      var ts = t.occurredAt;
      if (ts < start || ts >= end) continue;
      count++;
      if (t.type === 'income') income += t.amountCents;
      else if (t.type === 'expense') expense += t.amountCents;
    }
    return { income: income, expense: expense, balance: income - expense, count: count };
  }

  function categoryStats(userId, start, end, type) {
    var map = {};
    var list = activeList(userId, 'transactions');
    for (var i = 0; i < list.length; i++) {
      var t = list[i];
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
      var d = new Date(year, month - i, 1);
      var s = new Date(d.getFullYear(), d.getMonth(), 1).getTime();
      var e = new Date(d.getFullYear(), d.getMonth() + 1, 1).getTime();
      var st = statsBetween(userId, s, e);
      result.push({ key: d.getFullYear() + '-' + pad(d.getMonth() + 1), label: (d.getMonth() + 1) + '月', income: st.income, expense: st.expense, balance: st.balance });
    }
    return result;
  }

  function budgetForMonth(userId, month) {
    return db(userId).budgets[month] || { totalCents: 0, categories: {}, updatedAt: 0 };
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
    var cats = activeList(userId, 'categories').filter(function (c) { return c.type === 'expense'; });
    for (var j = 0; j < cats.length; j++) {
      var limit = b.categories[cats[j].id] || 0;
      var used = map[cats[j].id] || 0;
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
          id: uid('tx'),
          userId: userId,
          type: r.type,
          amountCents: r.amountCents,
          categoryId: r.categoryId,
          accountId: r.accountId,
          toAccountId: r.toAccountId || null,
          occurredAt: r.nextAt,
          syncedAt: null,
          synced: false,
          note: r.note || '周期记账',
          tags: r.tags || [],
          attachment: null,
          createdAt: now,
          updatedAt: now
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
    var list = activeList(userId, 'transactions').slice().sort(function (a, b) { return a.occurredAt - b.occurredAt; });
    var rows = [['类型', '分类', '账户', '转入账户', '金额(元)', '发生时间', '同步时间', '备注', '标签']];
    for (var i = 0; i < list.length; i++) {
      var t = list[i];
      var typeText = t.type === 'expense' ? '支出' : (t.type === 'income' ? '收入' : '转账');
      var cat = t.type === 'transfer' ? '-' : categoryInfo(userId, t.categoryId, t.type).name;
      var to = t.type === 'transfer' ? accountInfo(userId, t.toAccountId).name : '-';
      rows.push([
        typeText,
        cat,
        accountInfo(userId, t.accountId).name,
        to,
        centsToYuan(t.amountCents),
        new Date(t.occurredAt).toLocaleString('zh-CN'),
        t.syncedAt ? new Date(t.syncedAt).toLocaleString('zh-CN') : '未同步',
        t.note || '',
        (t.tags || []).join(' ')
      ]);
    }
    var csv = rows.map(function (r) {
      return r.map(function (cell) { return '"' + String(cell).replace(/"/g, '""') + '"'; }).join(',');
    }).join('\r\n');
    return '\ufeff' + csv;
  }

  global.Core = {
    STORAGE_KEY: STORAGE_KEY,
    GUEST_ID: GUEST_ID,
    COLOR: COLOR,
    PRESET_EXPENSE: PRESET_EXPENSE,
    PRESET_INCOME: PRESET_INCOME,
    PRESET_ACCOUNTS: PRESET_ACCOUNTS,
    state: null,
    getState: function () { return state; },
    load: load,
    save: save,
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
    accountInfo: accountInfo,
    accountBalance: accountBalance,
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
    createEmptyData: createEmptyData
  };

  Core.load();
})(window);
