/* 钱途无量 Pro - 界面与交互 v3
 * 对齐 iCost 核心体验：多账本 / 二级分类 / 模板 / 报销 / 退款 / 存钱 / 多币种 /
 * 深色模式 / 隐私锁 / 电子小票 / 全量导入导出 / PWA 双端安装与自动更新
 */
(function () {
  'use strict';

  var C = window.Core;
  var app = document.getElementById('app');
  var modalRoot = document.getElementById('modalRoot');
  var loading = document.getElementById('loading');
  var offlineBanner = document.getElementById('offlineBanner');

  var TAGS = ['必需', '复购', '冲动', '报销', '旅行', '固定'];
  var ACCOUNT_TYPES = [
    { key: 'cash', name: '现金', icon: '现' },
    { key: 'bank', name: '银行卡', icon: '银' },
    { key: 'wallet', name: '电子钱包', icon: '钱' },
    { key: 'credit', name: '信用卡', icon: '信' }
  ];

  var ui = {
    tab: 'list',
    month: C.monthKey(Date.now()),
    statRange: 'month',
    statField: 'expense',
    chartType: 'donut',
    trendType: 'bar',
    search: '',
    filters: { type: 'all', category: 'all', account: 'all', start: '', end: '' },
    filterOpen: false,
    addMode: 'expense',
    expr: '',
    draft: null,
    editingId: null,
    detailId: null,
    swipeOpenId: null,
    sheet: null,
    form: {},
    pendingLogin: null,
    calendarDate: null,
    selectedDay: C.dayKey(Date.now()),
    listMode: 'calendar',
    bookScope: null,
    pickedParent: null,
    locked: false,
    lockInput: '',
    receiptDate: null,
    addHistoryPushed: false,
    keypadOpen: true,
    moreOpen: false,
    prepay: false
  };

  /* ---------- 通用工具 ---------- */
  function isStandalone() {
    return window.navigator.standalone === true ||
      window.matchMedia('(display-mode: standalone)').matches;
  }
  function isIOS() {
    return /iPad|iPhone|iPod/.test(navigator.userAgent) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  }

  function resetDraft(type, template) {
    var d = C.db();
    ui.addMode = type || 'expense';
    ui.expr = '';
    ui.pickedParent = null;
    ui.prepay = false;
    ui.draft = {
      type: ui.addMode,
      amountCents: 0,
      categoryId: defaultCategoryId(ui.addMode),
      accountId: d.settings.defaultAccountId || (d.accounts[0] && d.accounts[0].id) || null,
      toAccountId: d.accounts[1] && d.accounts[1].id || null,
      occurredAt: defaultOccurredAt(),
      note: '',
      tags: [],
      reimburse: 'none',
      currency: 'CNY',
      exchangeRate: 1,
      attachment: null,
      bookId: C.activeBookId(null)
    };
    if (template) {
      ui.expr = C.centsToYuan(template.amountCents).replace(/,/g, '');
      ui.draft.type = template.type;
      ui.draft.categoryId = template.categoryId || ui.draft.categoryId;
      ui.draft.accountId = template.accountId || ui.draft.accountId;
      ui.draft.note = template.note || '';
      ui.draft.tags = (template.tags || []).slice();
      ui.draft.reimburse = template.reimburse || 'none';
      ui.draft.currency = template.currency || 'CNY';
      ui.draft.exchangeRate = template.exchangeRate || 1;
    }
  }

  function defaultCategoryId(type) {
    var cats = C.activeList(null, 'categories').filter(function (c) { return c.type === type; });
    var other = cats.filter(function (c) { return c.name === '其他' && !c.parentId; })[0];
    return other ? other.id : (cats[0] && cats[0].id) || null;
  }

  function toLocalInput(ts) {
    var d = new Date(ts);
    return d.getFullYear() + '-' + C.pad(d.getMonth() + 1) + '-' + C.pad(d.getDate()) + 'T' + C.pad(d.getHours()) + ':' + C.pad(d.getMinutes());
  }

  /* 新增账单默认日期：跟随明细页选中的日期，时间沿用当前时钟 */
  function defaultOccurredAt() {
    var day = ui.selectedDay || C.dayKey(Date.now());
    var p = String(day).split('-');
    if (p.length !== 3) return Date.now();
    var now = new Date();
    var ts = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]),
      now.getHours(), now.getMinutes(), 0, 0).getTime();
    return isFinite(ts) ? ts : Date.now();
  }

  function refreshDateHint() {
    var dh = document.getElementById('dateHint');
    if (!dh) return;
    var ok = ui.selectedDay && ui.selectedDay !== C.dayKey(Date.now()) &&
      C.dayKey(ui.draft.occurredAt) === ui.selectedDay;
    dh.textContent = ok ? ('已按明细页选中的日期 ' + ui.selectedDay.slice(5).replace('-', '/') + ' 自动填入，可手动修改') : '';
  }

  function toast(msg) {
    var old = document.getElementById('toast');
    if (old) old.remove();
    var el = document.createElement('div');
    el.id = 'toast';
    el.className = 'toast';
    el.textContent = msg;
    document.body.appendChild(el);
    setTimeout(function () { if (el.parentNode) el.remove(); }, 2000);
  }

  function confirmDo(msg, fn) {
    ui.form.confirmMessage = msg;
    ui.form.confirmAction = fn;
    openSheet(renderConfirmSheet());
  }

  function openSheet(html, wide) {
    modalRoot.innerHTML = '<div class="overlay" data-action="closeSheet"><div class="sheet ' + (wide ? 'wide' : '') + '" data-action="noop">' + html + '</div></div>';
  }

  function closeSheet() {
    modalRoot.innerHTML = '';
    ui.sheet = null;
  }

  function renderConfirmSheet() {
    return '<div class="sheet-title">' + C.esc(ui.form.confirmMessage || '确定继续吗？') + '</div>' +
      '<button class="sheet-btn danger" data-action="confirmYes">确定</button>' +
      '<button class="sheet-btn cancel" data-action="closeSheet">取消</button>';
  }

  function categoryShort(userId, id, type) {
    var c = C.categoryInfo(userId, id, type);
    if (c.shortName && c.parentId) {
      var p = C.findById(userId, 'categories', c.parentId);
      return p ? p.name + '·' + c.shortName : c.name;
    }
    return c.name;
  }

  /* ---------- 顶栏与概览 ---------- */
  function renderTopbar() {
    if (ui.tab === 'add') {
      var bookAdd = C.bookInfo(null, C.activeBookId(null));
      return '<header class="topbar add-top">' +
        '<button class="add-x" data-action="cancelAdd" aria-label="取消">✕</button>' +
        '<button class="add-book" data-action="openBookSheet">' + C.esc(bookAdd.name) + ' <span class="swap">⇄</span></button>' +
        '<div class="add-top-right">' +
          '<button class="again" data-action="saveAddAnother">再记</button>' +
          '<button class="done" data-action="finishAdd">完成</button>' +
        '</div></header>';
    }
    var title = { list: '明细', stats: '统计', add: '记账', budget: '预算', me: '我的' }[ui.tab];
    var book = C.bookInfo(null, C.activeBookId(null));
    var right = '';
    if (ui.tab === 'list') {
      right = '<button class="icon-btn" data-action="openBookSheet" title="切换账本">' + C.esc(book.icon || '账') + '</button>' +
        '<button class="icon-btn" data-action="openSearch" aria-label="搜索">⌕</button>';
    }
    if (ui.tab === 'budget') right = '<button class="icon-btn" data-action="editTotalBudget" aria-label="设置预算">设</button>';
    return '<header class="topbar ' + (ui.tab === 'list' ? '' : 'solid') + '">' +
      '<div class="brand"><span class="brand-mark">轻</span><span>' + title + '</span>' +
      (ui.tab === 'list' ? '<span class="book-tag">' + C.esc(book.name) + '</span>' : '') + '</div>' +
      '<div class="top-actions">' + right + '</div></header>';
  }

  function monthNavHTML() {
    return '<div class="month-switch">' +
      '<button data-action="prevMonth" aria-label="上个月">‹</button>' +
      '<span>' + ui.month.slice(0, 4) + '年' + Number(ui.month.slice(5, 7)) + '月' + '</span>' +
      '<button data-action="nextMonth" aria-label="下个月">›</button>' +
    '</div>';
  }

  function progressClass(pct) {
    if (pct >= 1) return 'over';
    if (pct >= 0.8) return 'warn';
    return 'normal';
  }

  function renderOverview() {
    var uid = C.currentUserId();
    var s = C.statsBetween(uid, new Date(ui.month + '-01T00:00:00').getTime(),
      new Date(Number(ui.month.slice(0, 4)), Number(ui.month.slice(5, 7)), 1).getTime());
    var b = C.budgetStatus(uid, ui.month);
    var pct = Math.min(b.percent, 1) * 100;
    return '<div class="overview">' +
      '<div class="overview-top">' + monthNavHTML() + '<span>月度账本</span></div>' +
      '<div class="balance-label">本月结余</div>' +
      '<div class="balance-value num">' + C.formatMoney(s.balance) + '</div>' +
      '<div class="in-out">' +
        '<div><span>总收入</span><b class="num income-text">' + C.formatMoney(s.income) + '</b></div>' +
        '<div><span>总支出</span><b class="num expense-text">' + C.formatMoney(s.expense) + '</b></div>' +
      '</div>' +
      (s.reimbursePending > 0 ? '<div class="reimburse-strip">待报销 <b class="num">' + C.formatMoney(s.reimbursePending) + '</b><button data-action="sheetReimburse">去处理 ›</button></div>' : '') +
      '<div class="budget-mini">' +
        '<div class="budget-mini-row"><span>预算剩余</span><span class="num">' + (b.total > 0 ? C.formatMoney(b.remain) : '未设置预算') + '</span></div>' +
        '<div class="progress ' + (b.total > 0 ? progressClass(b.percent) : '') + '"><i style="width:' + pct + '%"></i></div>' +
      '</div>' +
    '</div>';
  }

  /* ---------- 明细页 ---------- */
  function filteredTransactions() {
    var uid = C.currentUserId();
    var f = ui.filters;
    var q = ui.search.trim().toLowerCase();
    return C.activeList(uid, 'transactions').filter(function (t) {
      if (!C.inBookScope(t)) return false;
      if (C.monthKey(t.occurredAt) !== ui.month) return false;
      if (f.type !== 'all' && t.type !== f.type) return false;
      if (f.category !== 'all' && t.categoryId !== f.category) return false;
      if (f.account !== 'all' && t.accountId !== f.account && t.toAccountId !== f.account) return false;
      if (f.start && t.occurredAt < new Date(f.start + 'T00:00:00').getTime()) return false;
      if (f.end && t.occurredAt > new Date(f.end + 'T23:59:59').getTime()) return false;
      if (q) {
        var cat = t.type === 'transfer' ? '转账' : categoryShort(uid, t.categoryId, t.type);
        var acc = C.accountInfo(uid, t.accountId).name;
        var text = (cat + ' ' + acc + ' ' + (t.note || '') + ' ' + (t.tags || []).join(' ')).toLowerCase();
        if (text.indexOf(q) < 0) return false;
      }
      return true;
    }).sort(function (a, b) { return b.occurredAt - a.occurredAt; });
  }

  function renderBillItem(t) {
    var uid = C.currentUserId();
    var isTransfer = t.type === 'transfer';
    var info = isTransfer
      ? { name: '转账', icon: '转', color: '#FF9F0A' }
      : C.categoryInfo(uid, t.categoryId, t.type);
    var acc = C.accountInfo(uid, t.accountId).name;
    var to = isTransfer ? ' → ' + C.accountInfo(uid, t.toAccountId).name : '';
    var sub = C.fmtDateTime(t.occurredAt) + ' · ' + acc + to;
    if (t.note) sub += ' · ' + t.note;
    var amountClass = isTransfer ? 'transfer-text' : (t.type === 'income' ? 'income-text' : 'expense-text');
    var prefix = isTransfer ? '' : (t.type === 'income' ? '+' : '-');
    var tags = '';
    if (t.reimburse === 'pending') tags += '<span class="tag tag-warn">待报销</span>';
    if (t.reimburse === 'done') tags += '<span class="tag tag-ok">已报销</span>';
    if (C.refundsFor(uid, t.id).length) tags += '<span class="tag tag-ok">有退款</span>';
    if ((t.tags || []).length) tags += '<span class="tag">' + C.esc(t.tags[0]) + '</span>';
    var displayName = categoryShort(uid, t.categoryId, t.type);
    return '<div class="bill-item" data-id="' + t.id + '">' +
      '<div class="bill-actions"><button class="edit" data-action="editTx" data-id="' + t.id + '">编辑</button><button class="del" data-action="deleteTx" data-id="' + t.id + '">删除</button></div>' +
      '<div class="bill-content" data-id="' + t.id + '">' +
        '<div class="cat-icon" style="background:' + info.color + '22;color:' + info.color + '">' + C.esc(info.icon || info.name.slice(0, 1)) + '</div>' +
        '<div class="bill-main"><div class="bill-title">' + C.esc(displayName) + tags + '</div><div class="bill-sub">' + C.esc(sub) + '</div></div>' +
        '<div class="bill-amount num ' + amountClass + '">' + prefix + C.formatMoney(t.amountCents) + '</div>' +
      '</div>' +
    '</div>';
  }

  function listCalendarHTML(list) {
    var parts = ui.month.split('-');
    var year = Number(parts[0]), month = Number(parts[1]);
    var first = new Date(year, month - 1, 1).getDay();
    first = first === 0 ? 6 : first - 1;
    var days = new Date(year, month, 0).getDate();
    var daily = {};
    for (var i = 0; i < list.length; i++) {
      var t = list[i], key = C.dayKey(t.occurredAt);
      if (!daily[key]) daily[key] = { expense: 0, income: 0 };
      if (t.type === 'expense') daily[key].expense += t.amountCents;
      if (t.type === 'income') daily[key].income += t.amountCents;
    }
    var html = '<div class="card tight"><div class="section-head"><span>收支日历</span><span><button data-action="toggleListMode">列表模式</button></span></div>' +
      '<div class="calendar list-calendar">' + ['一', '二', '三', '四', '五', '六', '日'].map(function (w) { return '<div class="cal-week">' + w + '</div>'; }).join('');
    for (var b = 0; b < first; b++) html += '<div class="cal-cell other"></div>';
    for (var d = 1; d <= days; d++) {
      var key = year + '-' + C.pad(month) + '-' + C.pad(d);
      var v = daily[key] || { expense: 0, income: 0 };
      /* 底色按净额：净收入绿、净支出红；数字支出与收入各一行，颜色与数字严格对应 */
      var net = v.income - v.expense;
      var cls = net > 0 ? 'income' : (net < 0 ? 'expense' : '');
      var selected = key === ui.selectedDay ? ' selected' : '';
      var today = C.dayKey(Date.now()) === key ? ' today' : '';
      var nums = '';
      if (v.expense > 0) nums += '<span class="cal-num expense-text">' + C.centsToYuan(v.expense) + '</span>';
      if (v.income > 0) nums += '<span class="cal-num income-text">' + C.centsToYuan(v.income) + '</span>';
      html += '<div class="cal-cell ' + cls + selected + today + '" data-action="selectDay" data-date="' + key + '">' +
        '<b>' + d + '</b><span class="cal-nums">' + nums + '</span></div>';
    }
    html += '</div><div class="cal-legend"><span><i class="legend-dot expense"></i>净支出</span><span><i class="legend-dot income"></i>净收入</span><span><i class="legend-dot selected"></i>已选日期</span></div></div>';
    return html;
  }

  function renderList() {
    var list = filteredTransactions();
    var html = renderOverview() +
      '<div class="search-row">' +
        '<div class="search-box"><span>⌕</span><input id="searchInput" placeholder="搜索分类、账户、备注" value="' + C.esc(ui.search) + '"></div>' +
        '<button class="filter-btn" data-action="toggleFilter">筛选' + (hasFilter() ? ' ·' : '') + '</button>' +
      '</div>';

    if (ui.filterOpen) html += renderFilterPanel();

    if (ui.listMode === 'calendar') {
      html += listCalendarHTML(list);
      var dayList = list.filter(function (t) { return C.dayKey(t.occurredAt) === ui.selectedDay; });
      var dayInc = 0, dayExp = 0;
      for (var q = 0; q < dayList.length; q++) {
        if (dayList[q].type === 'income') dayInc += dayList[q].amountCents;
        if (dayList[q].type === 'expense') dayExp += dayList[q].amountCents;
      }
      var daySub = '支 ' + C.centsToYuan(dayExp) + (dayInc ? ' · 收 ' + C.centsToYuan(dayInc) : '');
      html += '<div class="section-head"><span>' + ui.selectedDay + ' 当日明细</span><span>' + daySub + '</span></div>';
      if (!dayList.length) {
        html += '<div class="card"><div class="empty" style="padding:24px"><p>当日暂无账单<br>点日历日期切换或记一笔</p><button class="primary-btn" data-action="goAdd">记一笔</button></div></div>';
      } else {
        html += '<div class="day-group">';
        for (var z = 0; z < dayList.length; z++) html += renderBillItem(dayList[z]);
        html += '</div>';
      }
      return html;
    }

    if (!list.length) {
      html += '<div class="card"><div class="empty"><div class="empty-mark">记</div><p>' +
        (hasFilter() || ui.search ? '没有符合条件的账单' : '本月还没有账单<br>点底部 + 记下第一笔吧') +
        '</p><button class="primary-btn" data-action="goAdd">记一笔</button></div></div>';
      return html;
    }

    var groups = [], map = {};
    for (var i = 0; i < list.length; i++) {
      var key = C.dayKey(list[i].occurredAt);
      if (!map[key]) { map[key] = []; groups.push(key); }
      map[key].push(list[i]);
    }
    for (var g = 0; g < groups.length; g++) {
      var day = groups[g], items = map[day];
      var inc = 0, exp = 0;
      for (var j = 0; j < items.length; j++) {
        if (items[j].type === 'income') inc += items[j].amountCents;
        if (items[j].type === 'expense') exp += items[j].amountCents;
      }
      var sub2 = '支 ' + C.centsToYuan(exp) + (inc ? ' · 收 ' + C.centsToYuan(inc) : '');
      html += '<div class="section-head"><span>' + C.fmtFullDate(items[0].occurredAt) + '</span><span>' + sub2 + '</span></div>' +
        '<div class="day-group">';
      for (var k = 0; k < items.length; k++) html += renderBillItem(items[k]);
      html += '</div>';
    }
    return html;
  }

  function hasFilter() {
    var f = ui.filters;
    return f.type !== 'all' || f.category !== 'all' || f.account !== 'all' || !!f.start || !!f.end;
  }

  function renderFilterPanel() {
    var uid = C.currentUserId();
    var cats = C.activeList(uid, 'categories').filter(function (c) { return !c.parentId; });
    var accounts = C.activeList(uid, 'accounts');
    var f = ui.filters;
    return '<div class="card tight filter-panel">' +
      '<div class="field"><label>收支类型</label><select data-filter-field="type">' +
        opt('all', '全部', f.type) + opt('expense', '支出', f.type) + opt('income', '收入', f.type) + opt('transfer', '转账', f.type) +
      '</select></div>' +
      '<div class="field"><label>分类</label><select data-filter-field="category">' +
        opt('all', '全部', f.category) + cats.map(function (c) { return opt(c.id, c.name, f.category); }).join('') +
      '</select></div>' +
      '<div class="field"><label>账户</label><select data-filter-field="account">' +
        opt('all', '全部', f.account) + accounts.map(function (a) { return opt(a.id, a.name, f.account); }).join('') +
      '</select></div>' +
      '<div class="field"><label>开始日期</label><input type="date" data-filter-field="start" value="' + f.start + '"></div>' +
      '<div class="field"><label>结束日期</label><input type="date" data-filter-field="end" value="' + f.end + '"></div>' +
      '<div style="display:flex;gap:10px;margin-top:12px"><button class="ghost-btn" style="flex:1" data-action="clearFilter">清除筛选</button><button class="primary-btn" style="flex:1" data-action="closeFilter">完成</button></div>' +
    '</div>';
  }

  function opt(value, label, current) {
    return '<option value="' + C.esc(value) + '"' + (String(current) === String(value) ? ' selected' : '') + '>' + C.esc(label) + '</option>';
  }

  /* ---------- 统计页 ---------- */
  function deltaHTML(now, prev) {
    if (!prev) return '<span class="delta">—</span>';
    var d = (now - prev) / prev;
    var arrow = d >= 0 ? '↑' : '↓';
    var cls = d >= 0 ? 'up' : 'down';
    return '<span class="delta ' + cls + '">' + arrow + (Math.abs(d) * 100).toFixed(1) + '%</span>';
  }

  function renderStats() {
    var uid = C.currentUserId();
    var bounds = C.rangeBounds(ui.statRange);
    var cur = C.statsBetween(uid, bounds.start, bounds.end);
    var prev = C.statsBetween(uid, bounds.prevStart, bounds.prevEnd);
    var cats = C.categoryStats(uid, bounds.start, bounds.end, 'expense');
    var totalExpense = cur.expense;

    var html = '<div class="stat-tabs">' +
      '<button data-action="statRange" data-range="week" class="' + (ui.statRange === 'week' ? 'active' : '') + '">周</button>' +
      '<button data-action="statRange" data-range="month" class="' + (ui.statRange === 'month' ? 'active' : '') + '">月</button>' +
      '<button data-action="statRange" data-range="year" class="' + (ui.statRange === 'year' ? 'active' : '') + '">年</button>' +
    '</div>';

    html += '<div class="card"><div class="section-head"><span>' + bounds.label + '概览</span><span>环比上周期</span></div>' +
      '<div style="display:flex;justify-content:space-between;margin-bottom:10px"><span>总收入</span><b class="num income-text">' + C.formatMoney(cur.income) + deltaHTML(cur.income, prev.income) + '</b></div>' +
      '<div style="display:flex;justify-content:space-between;margin-bottom:10px"><span>总支出</span><b class="num expense-text">' + C.formatMoney(cur.expense) + deltaHTML(cur.expense, prev.expense) + '</b></div>' +
      '<div style="display:flex;justify-content:space-between"><span>结余</span><b class="num">' + C.formatMoney(cur.balance) + deltaHTML(cur.balance, prev.balance) + '</b></div>' +
    '</div>';

    html += '<div class="card"><div class="section-head"><span>收支趋势</span><span>' +
      '<button data-action="statField" data-field="expense" class="' + (ui.statField === 'expense' ? 'expense-text' : '') + '">支出</button> ' +
      '<button data-action="statField" data-field="income" class="' + (ui.statField === 'income' ? 'income-text' : '') + '">收入</button> ' +
      '<button data-action="statField" data-field="balance" class="' + (ui.statField === 'balance' ? '' : '') + '">结余</button>' +
      ' · <button data-action="trendType">' + (ui.trendType === 'bar' ? '柱状' : '折线') + '</button></span></div>' +
      '<div class="chart-wrap">' + trendChart(bounds, uid) + '</div></div>';

    html += '<div class="card"><div class="section-head"><span>分类占比</span><span><button data-action="chartType">' + (ui.chartType === 'donut' ? '环形图' : '条形图') + '</button></span></div>' +
      '<div class="chart-wrap">' + (ui.chartType === 'donut' ? donutSvg(cats, totalExpense) : barCatsSvg(cats)) + '</div>';
    if (cats.length) {
      html += '<div style="margin-top:8px">';
      for (var i = 0; i < cats.length && i < 8; i++) {
        var c = cats[i], pct = totalExpense ? c.value / totalExpense * 100 : 0;
        html += '<div class="rank-row" data-action="drillCat" data-id="' + c.id + '">' +
          '<span class="rank-dot" style="background:' + c.info.color + '"></span>' +
          '<span class="rank-name">' + C.esc(c.info.name) + '</span>' +
          '<span class="rank-bar"><i class="rank-fill" style="width:' + pct.toFixed(1) + '%;background:' + c.info.color + '"></i></span>' +
          '<span class="rank-val num">' + C.centsToYuan(c.value) + ' ' + pct.toFixed(0) + '%</span></div>';
      }
      html += '</div>';
    } else {
      html += '<div class="empty" style="padding:14px"><p>本周期暂无支出数据</p></div>';
    }
    html += '</div>';

    html += '<div class="card"><div class="section-head"><span>日历视图</span><span>点日期看流水</span></div>' + calendarHTML(uid) + '</div>';
    return html;
  }

  function trendChart(bounds, uid) {
    var series = [];
    if (ui.statRange === 'year') series = C.monthlyStats(uid, new Date().getFullYear(), 12);
    else {
      var days = Math.round((bounds.end - bounds.start) / 86400000);
      var daily = C.dailyStats(uid, bounds.start, bounds.end);
      var d = new Date(bounds.start);
      for (var i = 0; i < days; i++) {
        var key = C.dayKey(d.getTime());
        var v = daily[key] || { income: 0, expense: 0, balance: 0 };
        series.push({ label: (d.getMonth() + 1) + '/' + d.getDate(), income: v.income, expense: v.expense, balance: v.balance });
        d = new Date(d.getTime() + 86400000);
      }
    }
    var field = ui.statField;
    var values = series.map(function (s) { return s[field]; });
    var max = Math.max.apply(null, values.map(function (v) { return Math.abs(v); }).concat([1]));
    var W = 320, H = 170, base = 90, span = 62;
    var svg = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="收支趋势">' +
      '<line x1="16" y1="' + base + '" x2="306" y2="' + base + '" stroke="var(--line)"></line>';
    var step = series.length > 1 ? 280 / (series.length - 1) : 280;
    var color = field === 'income' ? C.COLOR.income : (field === 'expense' ? C.COLOR.expense : C.COLOR.brand);
    if (ui.trendType === 'bar') {
      var bw = Math.max(4, Math.min(14, step * 0.55));
      for (var i = 0; i < series.length; i++) {
        var v = series[i][field];
        var y = base - (v / max) * span;
        var h = Math.abs(y - base);
        var x = 20 + i * step - bw / 2;
        svg += '<rect x="' + x.toFixed(1) + '" y="' + Math.min(y, base).toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + h.toFixed(1) + '" rx="3" fill="' + color + '" opacity=".88"></rect>';
        if (series.length <= 12) svg += '<text x="' + (x + bw / 2).toFixed(1) + '" y="160" text-anchor="middle" font-size="9" fill="var(--muted)">' + series[i].label + '</text>';
      }
    } else {
      var pts = series.map(function (s, i) {
        return (20 + i * step).toFixed(1) + ',' + (base - (s[field] / max) * span).toFixed(1);
      }).join(' ');
      svg += '<polyline points="' + pts + '" fill="none" stroke="' + color + '" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"></polyline>';
      for (var j = 0; j < series.length; j++) {
        var py = base - (series[j][field] / max) * span;
        svg += '<circle cx="' + (20 + j * step).toFixed(1) + '" cy="' + py.toFixed(1) + '" r="3" fill="' + color + '"></circle>';
        if (series.length <= 12) svg += '<text x="' + (20 + j * step).toFixed(1) + '" y="160" text-anchor="middle" font-size="9" fill="var(--muted)">' + series[j].label + '</text>';
      }
    }
    svg += '</svg>';
    return svg;
  }

  function donutSvg(cats, total) {
    var r = 52, cx = 90, cy = 90, circ = 2 * Math.PI * r;
    var svg = '<svg viewBox="0 0 180 180" role="img" aria-label="支出分类占比">' +
      '<circle cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="none" stroke="var(--line)" stroke-width="20"></circle>';
    var offset = 0;
    for (var i = 0; i < cats.length; i++) {
      var len = total > 0 ? cats[i].value / total * circ : 0;
      if (len <= 0) continue;
      svg += '<circle cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="none" stroke="' + cats[i].info.color + '" stroke-width="20" ' +
        'stroke-dasharray="' + len.toFixed(2) + ' ' + (circ - len).toFixed(2) + '" stroke-dashoffset="' + (-offset).toFixed(2) + '" transform="rotate(-90 ' + cx + ' ' + cy + ')"></circle>';
      offset += len;
    }
    svg += '<text x="' + cx + '" y="84" text-anchor="middle" font-size="10" fill="var(--muted)">总支出</text>' +
      '<text x="' + cx + '" y="104" text-anchor="middle" font-size="15" font-weight="700" fill="var(--text)">' + C.centsToYuan(total) + '</text></svg>';
    return svg;
  }

  function barCatsSvg(cats) {
    var max = cats.length ? cats[0].value : 1;
    var svg = '<svg viewBox="0 0 320 150" role="img" aria-label="支出分类条形图">';
    for (var i = 0; i < cats.length && i < 7; i++) {
      var c = cats[i], w = c.value / max * 210;
      var y = 12 + i * 19;
      svg += '<text x="4" y="' + (y + 8) + '" font-size="10" fill="var(--muted)">' + C.esc(c.info.name.slice(0, 4)) + '</text>' +
        '<rect x="62" y="' + y + '" width="' + w.toFixed(1) + '" height="11" rx="5" fill="' + c.info.color + '" opacity=".9"></rect>' +
        '<text x="278" y="' + (y + 9) + '" font-size="9" fill="var(--muted)">' + C.centsToYuan(c.value) + '</text>';
    }
    svg += '</svg>';
    return svg;
  }

  function calendarHTML(uid) {
    var parts = ui.month.split('-');
    var year = Number(parts[0]), month = Number(parts[1]);
    var first = new Date(year, month - 1, 1).getDay();
    first = first === 0 ? 6 : first - 1;
    var days = new Date(year, month, 0).getDate();
    var start = new Date(year, month - 1, 1).getTime();
    var end = new Date(year, month, 1).getTime();
    var daily = C.dailyStats(uid, start, end);
    var budget = C.budgetStatus(uid, ui.month);
    var dailyLimit = budget.total > 0 ? budget.total / days : 0;
    var html = '<div class="calendar">' + ['一', '二', '三', '四', '五', '六', '日'].map(function (w) { return '<div class="cal-week">' + w + '</div>'; }).join('');
    for (var i = 0; i < first; i++) html += '<div class="cal-cell other"></div>';
    for (var d = 1; d <= days; d++) {
      var key = year + '-' + C.pad(month) + '-' + C.pad(d);
      var v = daily[key] || { expense: 0, income: 0, balance: 0 };
      /* 底色按净额，与数字颜色一致；支出、收入分两行各自着色 */
      var net = v.balance != null ? v.balance : (v.income - v.expense);
      var cls = net > 0 ? 'income' : (net < 0 ? 'expense' : '');
      var nums = '';
      if (v.expense > 0) nums += '<span class="cal-num expense-text">' + C.centsToYuan(v.expense) + '</span>';
      if (v.income > 0) nums += '<span class="cal-num income-text">' + C.centsToYuan(v.income) + '</span>';
      html += '<div class="cal-cell ' + cls + (C.dayKey(Date.now()) === key ? ' today' : '') + '" data-action="dayDetail" data-date="' + key + '">' +
        '<b>' + d + '</b><span class="cal-nums">' + nums + '</span></div>';
    }
    html += '</div><div class="cal-legend"><span><i class="legend-dot expense"></i>净支出</span><span><i class="legend-dot income"></i>净收入</span></div>';
    return html;
  }

  /* ---------- 记账页（截图同款抽拉式预览版） ---------- */
  function renderAdd() {
    var d = ui.draft;
    if (!d) { resetDraft('expense'); d = ui.draft; }
    var uid = C.currentUserId();
    var allCats = C.activeList(uid, 'categories').filter(function (c) { return c.type === d.type && !c.deleted; });
    var parentCats = allCats.filter(function (c) { return !c.parentId; });
    var subCats = ui.pickedParent ? allCats.filter(function (c) { return c.parentId === ui.pickedParent; }) : [];
    var accounts = C.activeList(uid, 'accounts').filter(function (a) { return !a.hidden && !a.archived; });

    var html = '<div class="seg4">' +
      '<button class="' + (d.type === 'expense' && !ui.prepay ? 'active' : '') + '" data-action="addType" data-type="expense">支出</button>' +
      '<button class="' + (d.type === 'income' ? 'active' : '') + '" data-action="addType" data-type="income">收入</button>' +
      '<button class="' + (d.type === 'transfer' ? 'active' : '') + '" data-action="addType" data-type="transfer">转账</button>' +
      '<button class="' + (ui.prepay ? 'active' : '') + '" data-action="togglePrepay">预付款</button>' +
    '</div>';

    if (d.type !== 'transfer') {
      html += '<div class="cat-grid">';
      var list = ui.pickedParent ? subCats : parentCats;
      for (var i = 0; i < list.length; i++) {
        var c = list[i], active = c.id === d.categoryId;
        html += '<button class="cat-cell ' + (active ? 'active' : '') + '" data-action="pickCat" data-id="' + c.id + '">' +
          '<span class="cat-ico" style="background:' + c.color + '1F;color:' + c.color + '">' + C.esc(c.icon || c.name.slice(0, 1)) + '</span>' +
          '<span class="cat-name">' + C.esc(ui.pickedParent && c.shortName ? c.shortName : c.name) + '</span></button>';
      }
      if (!ui.pickedParent) {
        html += '<button class="cat-cell" data-action="manageCats"><span class="cat-ico add-ico">＋</span><span class="cat-name">分类管理</span></button>';
      }
      html += '</div>';
      if (ui.pickedParent) html += '<div class="cat-back"><button data-action="clearParent">‹ 返回一级分类</button></div>';

      html += '<div class="subtag-box"><div class="subtag-chips">';
      var tags = ['上午', '中午', '下午', '晚上', '水费', '电费', '煤气费', '电视费'];
      for (var t = 0; t < tags.length; t++) {
        html += '<button class="subtag ' + (d.tags.indexOf(tags[t]) >= 0 ? 'on' : '') + '" data-action="toggleTag" data-tag="' + tags[t] + '">' + tags[t] + '</button>';
      }
      html += '<button class="subtag mini" data-action="addCustomTag">＋</button>' +
        '<button class="subtag mini" data-action="removeLastTag">－</button>' +
        '</div></div>';
    } else {
      html += '<div class="form-card">' +
        '<div class="form-row"><label>转出账户</label><select data-draft-field="accountId">' + accounts.map(function (a) { return opt(a.id, a.name, d.accountId); }).join('') + '</select></div>' +
        '<div class="form-row"><label>转入账户</label><select data-draft-field="toAccountId">' + accounts.map(function (a) { return opt(a.id, a.name, d.toAccountId); }).join('') + '</select></div>' +
      '</div>';
    }

    html += '<div class="quick-row">' +
      '<button data-action="sheetAccounts"><span>▣</span>选择账户</button>' +
      '<button data-action="pickAttachment"><span>▧</span>图片</button>' +
      '<button data-action="quickItem"><span>▤</span>物品</button>' +
      '<button data-action="sheetRecurring"><span>▦</span>周期账单</button>' +
      '<button data-action="openOcr"><span>▧</span>截图记账</button>' +
    '</div>' +
    '<input type="file" id="ocrFile" accept="image/*" style="display:none">' +
    '<input type="file" id="attachmentInput" accept="image/*" style="display:none">';

    html += '<button class="more-toggle" data-action="toggleMore">' + (ui.moreOpen ? '收起更多设置 ⌃' : '更多设置 ⌄') + '</button>';
    if (ui.moreOpen) {
      html += '<div class="form-card">' +
        '<div class="form-row"><label>账户</label><select data-draft-field="accountId">' + accounts.map(function (a) { return opt(a.id, a.name, d.accountId); }).join('') + '</select></div>' +
        '<div class="form-row"><label>账本</label><select data-draft-field="bookId">' + C.activeList(uid, 'books').filter(function (b) { return !b.archived; }).map(function (b) { return opt(b.id, b.name, d.bookId); }).join('') + '</select></div>' +
        '<div class="form-row"><label>日期时间</label><input type="datetime-local" data-draft-field="occurredAt" value="' + toLocalInput(d.occurredAt) + '"></div>' +
        '<div class="form-row"><label>币种</label><select data-draft-field="currency">' + C.CURRENCIES.map(function (c) { return opt(c.code, c.code + ' ' + c.name, d.currency); }).join('') + '</select></div>' +
        (d.currency !== 'CNY' ? '<div class="form-row"><label>汇率</label><input type="number" step="0.0001" min="0" data-draft-field="exchangeRate" value="' + (d.exchangeRate || 1) + '"></div>' : '') +
        '<div id="smartCatHolder">' + smartCategoryHintHTML(d) + '</div>' +
        (d.type === 'expense' ? '<div class="form-row"><label>报销</label><button data-action="toggleReimburse" class="reimburse-btn ' + (d.reimburse !== 'none' ? 'on' : '') + '">' + (d.reimburse === 'pending' ? '待报销' : (d.reimburse === 'done' ? '已报销' : '不报销 · 点击标记')) + '</button></div>' : '') +
        (d.attachment ? '<img src="' + d.attachment + '" style="width:72px;height:72px;object-fit:cover;border-radius:10px;margin-top:8px">' : '') +
      '</div>';
    }
    return html;
  }

  /* 底部抽拉面板：手柄 + 金额 + 备注 + 可收起键盘 */
  function addDockHTML() {
    var d = ui.draft;
    if (!d) return '';
    var expr = ui.expr || '';
    var cents = C.yuanToCents(expr || '0');
    var display = expr ? expr.replace(/\*/g, '×').replace(/\//g, '÷') : '0';
    var calcHint = /[+\-*/()]/.test(expr) && isFinite(cents)
      ? expr.replace(/\*/g, '×').replace(/\//g, '÷') + ' = ' + C.centsToYuan(Math.max(cents, 0)) : '';
    var dt = new Date(d.occurredAt);
    var today = C.dayKey(Date.now()) === C.dayKey(d.occurredAt);
    var dateLabel = today ? '今天' : (C.pad(dt.getMonth() + 1) + '/' + C.pad(dt.getDate()));
    var timeLabel = C.pad(dt.getHours()) + ':' + C.pad(dt.getMinutes());

    return '<div class="add-dock' + (ui.keypadOpen ? ' open' : '') + '">' +
      '<div class="dock-handle"><span class="grab"></span><span class="chevron">' + (ui.keypadOpen ? '⌄' : '⌃') + '</span></div>' +
      '<div class="dock-amount">' +
        '<button class="dock-cur" data-action="openCurrency">' + C.esc(d.currency) + ' <span>⌄</span></button>' +
        '<span class="dock-divider"></span>' +
        '<button class="dock-value" data-action="toggleKeypad">' + C.esc(display) + '</button>' +
        (calcHint ? '<span class="dock-calc">' + C.esc(calcHint) + '</span>' : '') +
        '<button class="dock-date" data-action="editDockDate">' + dateLabel + ' ' + timeLabel + '</button>' +
        '<input id="dockDateInput" type="datetime-local" data-draft-field="occurredAt" value="' + toLocalInput(d.occurredAt) + '">' +
      '</div>' +
      '<div class="dock-note"><input id="dockNote" type="text" maxlength="50" data-draft-field="note" placeholder="备注" value="' + C.esc(d.note) + '"><button data-action="expandNote" aria-label="展开备注">⤢</button></div>' +
      (ui.keypadOpen ? keypadHTML() : '') +
    '</div>';
  }

  /* 备注输入时的智能分类建议 */
  function smartCategoryHintHTML(d) {
    if (!d || d.type === 'transfer') return '';
    if (C.db().settings.autoCategory === false) return '';
    var text = d.note || '';
    if (!text.trim()) return '';
    var guess = C.autoCategory(text, d.type);
    if (!guess) return '';
    var current = C.categoryInfo(null, d.categoryId, d.type);
    var matched = current && current.name === guess.name;
    if (matched) {
      return '<div class="smart-hint ok"><span class="smart-ico">✓</span>已按「' + C.esc(guess.name) + '」分类 <span class="smart-reason">' + C.esc(guess.reason) + '</span></div>';
    }
    return '<div class="smart-hint"><span class="smart-ico">✦</span>智能识别：' + C.esc(guess.name) +
      ' <span class="smart-reason">' + C.esc(guess.reason) + '</span>' +
      '<button data-action="acceptSmartCat" data-id="' + guess.id + '">采用</button></div>';
  }

  function hasSubs(allCats, id) {
    for (var i = 0; i < allCats.length; i++) if (allCats[i].parentId === id) return true;
    return false;
  }

  function keypadHTML() {
    var b = function (k, label, cls) {
      return '<button class="' + (cls || '') + '" data-action="key" data-key="' + k + '">' + label + '</button>';
    };
    return '<div class="keypad">' +
      b('7', '7') + b('8', '8') + b('9', '9') +
        '<button class="kp-fn kp-span2" data-action="key" data-key="DEL">⌫</button>' +
      b('4', '4') + b('5', '5') + b('6', '6') + b('+', '+', 'kp-op') + b('*', '×', 'kp-op') +
      b('1', '1') + b('2', '2') + b('3', '3') + b('-', '−', 'kp-op') + b('/', '÷', 'kp-op') +
      b('AC', 'AC', 'kp-fn') + b('0', '0') + b('.', '.') +
        '<button class="kp-done kp-span2" data-action="finishAdd">完成</button>' +
    '</div>';
  }

  /* ---------- 预算页 ---------- */
  function renderBudget() {
    var uid = C.currentUserId();
    var b = C.budgetStatus(uid, ui.month);
    var pct = b.percent;
    var ring = ringSvg(Math.min(pct, 1), progressClass(pct));
    var html = '<div class="card">' +
      '<div class="section-head"><span>' + monthNavHTML() + '</span><span>月度预算</span></div>' +
      '<div class="ring-wrap">' + ring +
        '<div class="ring-info"><div class="sub">已花 ' + C.formatMoney(b.spent) + '</div>' +
        '<div class="big num">' + (b.total > 0 ? C.formatMoney(b.remain) : '未设置') + '</div>' +
        '<div class="sub">' + (b.total > 0 ? '剩余 / 总额 ' + C.formatMoney(b.total) + ' · ' + (pct * 100).toFixed(0) + '%' : '点击右上角「设」设置总预算') + '</div>' +
        '</div></div>' +
      (pct >= 0.8 ? '<div class="notice">' + (pct >= 1 ? '已超预算 ' + C.formatMoney(-b.remain) + '，建议控制支出。' : '预算已使用 80% 以上，注意节奏。') + '</div>' : '') +
    '</div>';

    html += '<div class="card"><div class="section-head"><span>分类预算</span><span>行内可修改</span></div>';
    if (!b.rows.length) {
      html += '<div class="empty" style="padding:18px"><p>还没有分类预算<br>在下方选择分类添加</p></div>';
    } else {
      for (var i = 0; i < b.rows.length; i++) {
        var r = b.rows[i], rp = r.limit > 0 ? r.used / r.limit : 0;
        html += '<div class="budget-row">' +
          '<div class="line"><span><span class="rank-dot" style="display:inline-block;background:' + r.cat.color + ';margin-right:6px"></span>' + C.esc(r.cat.name) + '</span>' +
          '<span class="num">' + C.centsToYuan(r.used) + ' / <input class="mini-input num" type="number" min="0" step="0.01" data-budget-cat="' + r.cat.id + '" value="' + C.centsToYuan(r.limit) + '"></span></div>' +
          '<div class="progress ' + (r.limit > 0 ? progressClass(rp) : '') + '"><i style="width:' + Math.min(rp, 1) * 100 + '%"></i></div>' +
          '<div style="font-size:11px;color:var(--muted);margin-top:5px">' + (r.limit > 0 ? (r.used > r.limit ? '超支 ' + C.formatMoney(r.used - r.limit) : '剩余 ' + C.formatMoney(r.limit - r.used)) : '未设预算') + '</div>' +
        '</div>';
      }
    }
    html += '<div class="field-label">添加分类预算</div><div class="field"><label>选择分类</label><select id="newBudgetCat">' +
      C.activeList(uid, 'categories').filter(function (c) { return c.type === 'expense' && !c.parentId; }).map(function (c) { return opt(c.id, c.name, ''); }).join('') +
      '</select></div><button class="ghost-btn" style="width:100%;margin-top:10px" data-action="addCategoryBudget">添加</button></div>';
    return html;
  }

  function ringSvg(pct, cls) {
    var color = cls === 'over' ? C.COLOR.expense : (cls === 'warn' ? C.COLOR.warn : C.COLOR.income);
    var r = 46, circ = 2 * Math.PI * r, len = pct * circ;
    return '<svg viewBox="0 0 120 120" style="width:120px;height:120px;flex:none">' +
      '<circle cx="60" cy="60" r="' + r + '" fill="none" stroke="var(--line)" stroke-width="12"></circle>' +
      '<circle cx="60" cy="60" r="' + r + '" fill="none" stroke="' + color + '" stroke-width="12" stroke-linecap="round" stroke-dasharray="' + len.toFixed(2) + ' ' + (circ - len).toFixed(2) + '" transform="rotate(-90 60 60)"></circle>' +
      '<text x="60" y="65" text-anchor="middle" font-size="22" font-weight="800" fill="var(--text)">' + (pct * 100).toFixed(0) + '%</text></svg>';
  }

  /* ---------- 我的页 ---------- */
  function renderMe() {
    var user = C.currentUser();
    var d = C.db();
    var html = '<div class="card">' +
      '<div class="me-head"><div class="me-avatar">' + C.esc(user.nickname ? user.nickname.slice(0, 1) : user.username.slice(0, 1).toUpperCase()) + '</div>' +
      '<div><div class="me-name">' + C.esc(user.nickname || user.username) + '</div>' +
      '<div class="me-sub">' + (user.guest ? '未登录 · 本地数据' : '账号 ' + C.esc(user.username)) + '</div>' +
      '<div class="sync-pill">本地优先 · 数据存于此设备</div></div></div>';
    if (user.guest) {
      html += '<button class="primary-btn" style="width:100%" data-action="openAuth">注册 / 登录</button>' +
        '<div class="notice">未登录时账单仅保存在本机。登录后可将本地数据合并到账号。</div>';
    } else {
      html += '<div class="save-row"><button class="ghost-btn" data-action="mergeGuest">合并本地游客数据</button><button class="danger-btn" data-action="logout">退出登录</button></div>';
    }
    html += '</div>';

    html += '<div class="card"><div class="section-head"><span>账本与资产</span><span>' + C.activeList(null, 'books').length + ' 个账本</span></div><div class="grid-menu">' +
      menuItem('books', '账本', '本') + menuItem('accounts', '账户', '账') + menuItem('savings', '存钱', '存') +
      menuItem('categories', '分类', '类') + menuItem('templates', '模板', '模') + menuItem('recurring', '周期', '周') +
      menuItem('reimburse', '报销', '报') + menuItem('export', '导出', '导') +
    '</div></div>';

    html += '<div class="card"><div class="section-head"><span>工具与设置</span><span></span></div><div class="grid-menu">' +
      menuItem('import', '账单导入', '入') + menuItem('backup', '备份', '备') + menuItem('search', '搜索', '搜') +
      menuItem('theme', '主题', '主') + menuItem('lock', '锁', '锁') + menuItem('receipt', '小票', '票') +
      menuItem('trash', '回收站', '回') + menuItem('settings', '设置', '设') +
    '</div></div>';

    if (!isStandalone()) html += installHintCard();
    html += '<div class="notice">钱途无量 Pro · 网页版 v3.0。数据默认存于本机浏览器，清除浏览器数据前请先导出备份。</div>';
    return html;
  }

  function menuItem(action, label, icon) {
    return '<button data-action="' + action + '"><span class="mi">' + icon + '</span><span>' + label + '</span></button>';
  }

  function installHintCard() {
    if (isIOS()) {
      return '<div class="card install-card"><div class="section-head"><span>装到手机主屏幕</span></div>' +
        '<p>iPhone 用 Safari 打开本页 → 点底部「分享」→ 选「添加到主屏幕」，之后从图标打开，全屏使用。</p>' +
        '<button class="ghost-btn" style="width:100%" data-action="closeInstallHint">知道了</button></div>';
    }
    return '<div class="card install-card"><div class="section-head"><span>装到手机主屏幕</span></div>' +
      '<p>安卓 Chrome 打开本页 → 菜单「安装应用 / 添加到主屏幕」，之后从图标打开，全屏使用。</p>' +
      '<button class="ghost-btn" style="width:100%" data-action="closeInstallHint">知道了</button></div>';
  }

  function renderTabbar() {
    var items = [
      { key: 'list', label: '明细', icon: '单' },
      { key: 'stats', label: '统计', icon: '图' },
      { key: 'add', label: '', icon: '+' },
      { key: 'budget', label: '预算', icon: '预' },
      { key: 'me', label: '我的', icon: '我' }
    ];
    var html = '';
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      html += '<button class="tab ' + (ui.tab === it.key ? 'active' : '') + (it.key === 'add' ? ' tab-add' : '') + '" data-action="tab" data-tab="' + it.key + '">' +
        '<span class="tab-ico">' + it.icon + '</span><span>' + it.label + '</span></button>';
    }
    return '<nav class="tabbar">' + html + '</nav>';
  }

  function renderLock() {
    return '<div class="lock-screen">' +
      '<div class="lock-logo">轻</div>' +
      '<div class="lock-title">钱途无量</div>' +
      '<div class="lock-sub">请输入数字密码</div>' +
      '<div class="lock-dots">' + [0, 1, 2, 3].map(function (i) {
        return '<i class="' + (ui.lockInput.length > i ? 'on' : '') + '"></i>';
      }).join('') + '</div>' +
      '<div class="lock-error">' + (ui.form.lockError || '') + '</div>' +
      '<div class="lock-keypad">' +
        [1, 2, 3, 4, 5, 6, 7, 8, 9].map(function (n) {
          return '<button data-action="lockKey" data-key="' + n + '">' + n + '</button>';
        }).join('') +
        '<button data-action="lockKey" data-key="del">⌫</button>' +
        '<button data-action="lockKey" data-key="0">0</button>' +
        '<button data-action="lockKey" data-key="ok">✓</button>' +
      '</div>' +
    '</div>';
  }

  function render() {
    if (ui.locked) {
      app.innerHTML = renderLock();
      return;
    }
    var html = '';
    if (ui.tab === 'list') html = renderList();
    else if (ui.tab === 'stats') html = renderStats();
    else if (ui.tab === 'add') html = renderAdd();
    else if (ui.tab === 'budget') html = renderBudget();
    else html = renderMe();
    app.innerHTML = renderTopbar() + '<main class="page' + (ui.tab === 'add' ? ' add-page' : '') + '">' + html + '</main>' +
      (ui.tab === 'add' ? '' : renderTabbar());
    if (ui.tab === 'add') app.insertAdjacentHTML('beforeend', addDockHTML());
    bindSwipe();
    bindDock();
    if (ui.tab === 'add') bindAddBack(); else unbindAddBack();
  }

  var addBackStart = null, addBackEnd = null;
  function unbindAddBack() {
    if (addBackStart) { app.removeEventListener('touchstart', addBackStart); addBackStart = null; }
    if (addBackEnd) { app.removeEventListener('touchend', addBackEnd); addBackEnd = null; }
  }
  function bindAddBack() {
    unbindAddBack();
    var sx = 0, sy = 0, fromLeft = false, fromRight = false, w = 0;
    addBackStart = function (e) {
      sx = e.touches[0].clientX; sy = e.touches[0].clientY;
      w = app.clientWidth || window.innerWidth;
      fromLeft = sx < 44;
      fromRight = sx > w - 44;
    };
    addBackEnd = function (e) {
      var dx = e.changedTouches[0].clientX - sx;
      var dy = e.changedTouches[0].clientY - sy;
      if (Math.abs(dx) <= 60 || Math.abs(dx) <= Math.abs(dy) * 1.5) return;
      if ((fromLeft && dx > 0) || (fromRight && dx < 0)) leaveAddPage(false);
    };
    app.addEventListener('touchstart', addBackStart, { passive: true });
    app.addEventListener('touchend', addBackEnd, { passive: true });
  }

  /* 记账页进出：支持系统返回键 + 左滑退出 */
  function enterAddPage() {
    if (ui.tab !== 'add' && !ui.addHistoryPushed) {
      try { history.pushState({ qtbAdd: true }, ''); ui.addHistoryPushed = true; } catch (e) {}
    }
    ui.tab = 'add';
    ui.swipeOpenId = null;
    render();
  }
  function leaveAddPage(keepDraft) {
    if (!keepDraft) { ui.editingId = null; resetDraft(ui.addMode); }
    ui.tab = 'list';
    if (ui.addHistoryPushed) {
      ui.addHistoryPushed = false;
      try { history.back(); } catch (e) {}
    }
    render();
  }

  function bindDock() {
    var h = document.querySelector('.dock-handle');
    if (!h) return;
    var sy = 0;
    h.addEventListener('touchstart', function (e) { sy = e.touches[0].clientY; h._dragged = false; }, { passive: true });
    h.addEventListener('touchend', function (e) {
      var dy = e.changedTouches[0].clientY - sy;
      if (Math.abs(dy) < 24) return;
      h._dragged = true;
      if (dy > 0) ui.keypadOpen = false;
      else ui.keypadOpen = true;
      render();
    }, { passive: true });
    h.addEventListener('click', function () {
      if (h._dragged) { h._dragged = false; return; }
      ui.keypadOpen = !ui.keypadOpen;
      render();
    });
  }

  function bindSwipe() {
    var contents = app.querySelectorAll('.bill-content');
    for (var i = 0; i < contents.length; i++) {
      (function (el) {
        var startX = 0, startY = 0, moved = false;
        el.addEventListener('touchstart', function (e) {
          startX = e.touches[0].clientX; startY = e.touches[0].clientY; moved = false;
        }, { passive: true });
        el.addEventListener('touchmove', function (e) {
          var dx = e.touches[0].clientX - startX;
          var dy = e.touches[0].clientY - startY;
          if (Math.abs(dx) > Math.abs(dy) && Math.abs(dx) > 30) {
            moved = true;
            var item = el.parentNode;
            var actions = item.querySelector('.bill-actions');
            if (dx < 0) { el.classList.add('open'); actions.classList.add('open'); ui.swipeOpenId = el.getAttribute('data-id'); }
            else { el.classList.remove('open'); actions.classList.remove('open'); ui.swipeOpenId = null; }
          }
        }, { passive: true });
      })(contents[i]);
    }
  }

  /* ---------- 详情 ---------- */
  function openDetail(id) {
    var t = C.findById(null, 'transactions', id);
    if (!t) return;
    ui.detailId = id;
    var uid = C.currentUserId();
    var info = t.type === 'transfer' ? { name: '转账', icon: '转', color: C.COLOR.brand } : C.categoryInfo(uid, t.categoryId, t.type);
    var rows = [
      ['类型', t.type === 'expense' ? '支出' : (t.type === 'income' ? '收入' : '转账')],
      ['分类', categoryShort(uid, t.categoryId, t.type)],
      ['账户', C.accountInfo(uid, t.accountId).name + (t.type === 'transfer' ? ' → ' + C.accountInfo(uid, t.toAccountId).name : '')],
      ['金额', C.formatMoney(t.amountCents) + (t.currency && t.currency !== 'CNY' ? '（' + t.currency + ' ' + C.centsToYuan(t.originalCents) + '）' : '')],
      ['账本', C.bookInfo(uid, t.bookId).name],
      ['发生时间', new Date(t.occurredAt).toLocaleString('zh-CN')],
      ['备注', t.note || '无'],
      ['标签', (t.tags || []).join('、') || '无']
    ];
    if (t.type === 'expense') rows.push(['报销', t.reimburse === 'pending' ? '待报销' : (t.reimburse === 'done' ? '已报销' : '不报销')]);
    var html = '<div class="sheet-title">账单详情</div>';
    for (var i = 0; i < rows.length; i++) html += '<div class="field"><label>' + rows[i][0] + '</label><span>' + C.esc(rows[i][1]) + '</span></div>';
    var refunds = C.refundsFor(uid, id);
    if (refunds.length) {
      html += '<div class="section-head" style="margin-top:12px"><span>关联退款</span><span>' + refunds.length + ' 笔</span></div>';
      for (var r = 0; r < refunds.length; r++) {
        html += '<div class="field"><label>' + new Date(refunds[r].occurredAt).toLocaleDateString('zh-CN') + '</label><span class="num income-text">' + C.formatMoney(refunds[r].amountCents) + '</span></div>';
      }
    }
    if (t.attachment) html += '<img src="' + t.attachment + '" style="width:100%;border-radius:12px;margin-top:12px">';
    html += '<div style="display:flex;gap:10px;margin-top:16px"><button class="ghost-btn" style="flex:1" data-action="editTx" data-id="' + id + '">编辑</button>' +
      '<button class="danger-btn" style="flex:1" data-action="deleteTx" data-id="' + id + '">删除</button></div>';
    if (t.type === 'expense') {
      html += '<div class="save-row"><button class="ghost-btn" style="flex:1" data-action="toggleReimburseById" data-id="' + id + '">' + (t.reimburse === 'pending' ? '标记已报销' : '标记待报销') + '</button>' +
        '<button class="primary-btn" style="flex:1" data-action="sheetRefund" data-id="' + id + '">记退款</button></div>';
    }
    html += '<button class="sheet-btn cancel" style="margin-top:8px" data-action="closeSheet">关闭</button>';
    openSheet(html);
  }

  /* ---------- 保存 / 编辑 / 删除 ---------- */
  function saveTransaction(mode) {
    var d = ui.draft;
    var cents = C.yuanToCents(ui.expr || '0');
    if (!isFinite(cents) || cents <= 0) { toast('请输入有效金额'); return false; }
    if (d.type === 'transfer' && d.accountId === d.toAccountId) { toast('转出与转入账户不能相同'); return false; }
    var occurred = d.occurredAt;
    if (typeof occurred !== 'number' || !isFinite(occurred) || occurred <= 0) {
      occurred = new Date(String(occurred).replace(' ', 'T')).getTime();
    }
    if (!isFinite(occurred) || occurred <= 0) occurred = Date.now();
    var uid = C.currentUserId();
    var now = Date.now();
    var rate = Number(d.exchangeRate) || 1;
    var bookId = d.bookId || C.activeBookId(uid);
    var amountCents = d.currency && d.currency !== 'CNY' ? Math.round(cents * rate) : cents;
    var payload = {
      type: d.type,
      amountCents: amountCents,
      categoryId: d.type === 'transfer' ? null : (d.categoryId || defaultCategoryId(d.type)),
      accountId: d.accountId,
      toAccountId: d.type === 'transfer' ? d.toAccountId : null,
      occurredAt: occurred,
      bookId: bookId,
      syncedAt: null,
      synced: false,
      note: d.note || '',
      tags: d.tags || [],
      reimburse: d.type === 'expense' ? (d.reimburse || 'none') : 'none',
      refundOf: null,
      currency: d.currency || 'CNY',
      originalCents: cents,
      exchangeRate: rate,
      attachment: d.attachment || null,
      updatedAt: now
    };
    if (ui.editingId) {
      var t = C.findById(uid, 'transactions', ui.editingId);
      if (t) for (var k in payload) if (payload.hasOwnProperty(k)) t[k] = payload[k];
      toast('已修改');
    } else {
      payload.id = C.uid('tx');
      payload.userId = uid;
      payload.createdAt = now;
      C.db(uid).transactions.push(payload);
      var cat = d.type === 'transfer' ? '转账' : categoryShort(uid, payload.categoryId, d.type);
      toast('已记录：' + cat + ' ' + C.formatMoney(cents));
    }
    C.save();
    C.setBookScope(bookId);
    ui.bookScope = bookId;
    ui.month = C.monthKey(occurred);
    ui.editingId = null;
    resetDraft(ui.addMode);
    if (mode === 'stay') { ui.tab = 'add'; }
    else {
      ui.tab = 'list';
      if (ui.addHistoryPushed) { ui.addHistoryPushed = false; try { history.back(); } catch (e) {} }
    }
    render();
    return true;
  }

  function deleteTransaction(id) {
    confirmDo('确定删除这笔账单吗？删除后可在回收站恢复。', function () {
      C.softDelete(null, 'transactions', id);
      if (ui.detailId === id) closeSheet();
      if (ui.editingId === id) { ui.editingId = null; resetDraft(ui.addMode); }
      toast('已删除，可在回收站恢复');
      render();
    });
  }

  function startEdit(id) {
    var t = C.findById(null, 'transactions', id);
    if (!t) return;
    ui.editingId = id;
    ui.addMode = t.type;
    ui.expr = C.centsToYuan(t.originalCents != null ? t.originalCents : t.amountCents).replace(/,/g, '');
    ui.draft = {
      type: t.type,
      amountCents: t.amountCents,
      categoryId: t.categoryId,
      accountId: t.accountId,
      toAccountId: t.toAccountId,
      occurredAt: t.occurredAt,
      note: t.note || '',
      tags: (t.tags || []).slice(),
      reimburse: t.reimburse || 'none',
      currency: t.currency || 'CNY',
      exchangeRate: t.exchangeRate || 1,
      attachment: t.attachment || null,
      bookId: t.bookId || C.DEFAULT_BOOK_ID
    };
    ui.pickedParent = null;
    if (t.categoryId) {
      var cat = C.findById(null, 'categories', t.categoryId);
      if (cat && cat.parentId) ui.pickedParent = cat.parentId;
    }
    ui.tab = 'add';
    closeSheet();
    render();
  }

  /* ---------- 弹层：账本 / 模板 / 报销 / 退款 / 存钱 / 分类 / 账户 ---------- */
  function sheetBooks() {
    var books = C.activeList(null, 'books');
    var html = '<div class="sheet-title">账本管理</div>';
    for (var i = 0; i < books.length; i++) {
      var b = books[i], active = b.id === C.activeBookId(null);
      html += '<div class="field"><label><span class="rank-dot" style="display:inline-block;background:' + b.color + ';margin-right:7px"></span>' + C.esc(b.icon || '·') + ' ' + C.esc(b.name) + (active ? ' · 当前' : '') + '</label>' +
        '<span><button data-action="switchBook" data-id="' + b.id + '">' + (active ? '全部账本' : '切换') + '</button> <button data-action="editBook" data-id="' + b.id + '">编辑</button></span></div>';
    }
    html += '<div style="display:flex;gap:10px;margin-top:14px">' +
      '<button class="primary-btn" style="flex:1" data-action="editBook" data-id="">新增账本</button>' +
      '<button class="ghost-btn" style="flex:1" data-action="switchBook" data-id="all">查看全部</button></div>';
    html += '<button class="sheet-btn cancel" style="margin-top:8px" data-action="closeSheet">关闭</button>';
    openSheet(html, true);
  }

  function sheetEditBook(id) {
    var b = id ? C.findById(null, 'books', id) : { name: '', icon: '账', color: '#FFB742', archived: false };
    ui.form.book = { id: id, name: b.name, icon: b.icon, color: b.color, archived: !!b.archived };
    var html = '<div class="sheet-title">' + (id ? '编辑账本' : '新增账本') + '</div>' +
      '<div class="field"><label>名称</label><input data-form-field="bookName" value="' + C.esc(b.name) + '"></div>' +
      '<div class="field"><label>图标文字</label><input maxlength="2" data-form-field="bookIcon" value="' + C.esc(b.icon || '账') + '"></div>' +
      '<div class="field"><label>颜色</label><input type="color" data-form-field="bookColor" value="' + b.color + '"></div>' +
      (id ? '<div class="field"><label>归档</label><button data-action="toggleBookArchive" data-id="' + id + '">' + (b.archived ? '取消归档' : '归档此账本') + '</button></div>' : '') +
      '<button class="primary-btn" style="width:100%;margin-top:14px" data-action="saveBook">保存</button>';
    if (id && id !== C.DEFAULT_BOOK_ID) html += '<button class="danger-btn" style="width:100%;margin-top:8px" data-action="deleteBook" data-id="' + id + '">删除账本（账单保留在全部）</button>';
    html += '<button class="sheet-btn cancel" style="margin-top:8px" data-action="sheetBooks">返回</button>';
    openSheet(html, true);
  }

  function sheetTemplates() {
    var list = C.activeList(null, 'templates');
    var html = '<div class="sheet-title">模板快捷记账</div>';
    if (!list.length) html += '<div class="empty" style="padding:18px"><p>还没有模板<br>在记账页填好一笔后点「存为模板」</p></div>';
    for (var i = 0; i < list.length; i++) {
      var t = list[i];
      html += '<div class="field"><label>' + C.esc(t.name) + ' · ' + C.formatMoney(t.amountCents) + '</label>' +
        '<span><button data-action="useTemplate" data-id="' + t.id + '">使用</button> <button data-action="deleteTemplate" data-id="' + t.id + '" style="color:var(--expense)">删除</button></span></div>';
    }
    html += '<button class="primary-btn" style="width:100%;margin-top:14px" data-action="saveCurrentAsTemplate">把当前这笔存为模板</button>' +
      '<button class="sheet-btn cancel" style="margin-top:8px" data-action="closeSheet">关闭</button>';
    openSheet(html, true);
  }

  function sheetRefund(id) {
    var t = C.findById(null, 'transactions', id);
    if (!t) return;
    ui.form.refund = { id: id, amount: C.centsToYuan(t.amountCents), note: '' };
    var html = '<div class="sheet-title">记录退款</div>' +
      '<div class="field"><label>原账单</label><span>' + C.esc(categoryShort(null, t.categoryId, t.type)) + ' ' + C.formatMoney(t.amountCents) + '</span></div>' +
      '<div class="field"><label>退款金额（元）</label><input data-form-field="refundAmount" value="' + C.centsToYuan(t.amountCents) + '"></div>' +
      '<div class="field"><label>备注</label><input data-form-field="refundNote" placeholder="选填"></div>' +
      '<button class="primary-btn" style="width:100%;margin-top:14px" data-action="confirmRefund">保存退款</button>' +
      '<button class="sheet-btn cancel" style="margin-top:8px" data-action="closeSheet">取消</button>';
    openSheet(html, true);
  }

  function sheetReimburse() {
    var uid = C.currentUserId();
    var bounds = C.rangeBounds(ui.statRange);
    var list = C.activeList(uid, 'transactions').filter(function (t) {
      return t.reimburse === 'pending' && t.occurredAt >= bounds.start && t.occurredAt < bounds.end;
    }).sort(function (a, b) { return b.occurredAt - a.occurredAt; });
    var total = 0;
    for (var i = 0; i < list.length; i++) total += list[i].amountCents;
    var html = '<div class="sheet-title">待报销清单 · ' + bounds.label + '</div>' +
      '<div class="field"><label>合计</label><span class="num warn-text">' + C.formatMoney(total) + '</span></div>';
    if (!list.length) html += '<div class="empty" style="padding:18px"><p>本周期没有待报销账单</p></div>';
    for (var j = 0; j < list.length; j++) {
      var t = list[j];
      html += '<div class="field"><label>' + C.fmtDate(t.occurredAt) + ' ' + C.esc(categoryShort(uid, t.categoryId, t.type)) + '</label>' +
        '<span><b class="num">' + C.formatMoney(t.amountCents) + '</b> <button data-action="markReimbursed" data-id="' + t.id + '">已报销</button></span></div>';
    }
    html += '<button class="sheet-btn cancel" style="margin-top:12px" data-action="closeSheet">关闭</button>';
    openSheet(html, true);
  }

  function sheetSavings() {
    var uid = C.currentUserId();
    var list = C.activeList(uid, 'savings');
    var html = '<div class="sheet-title">存钱计划</div>';
    if (!list.length) html += '<div class="empty" style="padding:18px"><p>还没有存钱计划<br>可以设一个目标，逐笔存入</p></div>';
    for (var i = 0; i < list.length; i++) {
      var s = list[i], bal = C.savingBalance(uid, s.id);
      var pct = s.targetCents > 0 ? Math.min(bal / s.targetCents, 1) : 0;
      html += '<div class="budget-row"><div class="line"><span>' + C.esc(s.icon || '存') + ' ' + C.esc(s.name) + '</span><span class="num">' + C.formatMoney(bal) + ' / ' + C.formatMoney(s.targetCents) + '</span></div>' +
        '<div class="progress"><i style="width:' + (pct * 100).toFixed(1) + '%"></i></div>' +
        '<div style="display:flex;gap:8px;margin-top:8px"><button class="ghost-btn" style="flex:1" data-action="sheetSaveMoney" data-id="' + s.id + '">存入 / 取出</button><button class="danger-btn" style="flex:1" data-action="deleteSaving" data-id="' + s.id + '">删除</button></div></div>';
    }
    html += '<button class="primary-btn" style="width:100%;margin-top:14px" data-action="sheetEditSaving">新增存钱计划</button>' +
      '<button class="sheet-btn cancel" style="margin-top:8px" data-action="closeSheet">关闭</button>';
    openSheet(html, true);
  }

  function sheetEditSaving() {
    ui.form.saving = { name: '', target: '', icon: '存' };
    var html = '<div class="sheet-title">新增存钱计划</div>' +
      '<div class="field"><label>名称</label><input data-form-field="savingName" placeholder="例如：旅游基金"></div>' +
      '<div class="field"><label>目标金额（元）</label><input data-form-field="savingTarget" inputmode="decimal"></div>' +
      '<div class="field"><label>图标文字</label><input maxlength="2" data-form-field="savingIcon" value="存"></div>' +
      '<button class="primary-btn" style="width:100%;margin-top:14px" data-action="saveSaving">保存</button>' +
      '<button class="sheet-btn cancel" style="margin-top:8px" data-action="sheetSavings">返回</button>';
    openSheet(html, true);
  }

  function sheetSaveMoney(id) {
    ui.form.saveMoney = { id: id, type: 'in', amount: '', note: '' };
    var html = '<div class="sheet-title">存入 / 取出</div>' +
      '<div class="field"><label>操作</label><select data-form-field="saveType">' + opt('in', '存入', 'in') + opt('out', '取出', 'out') + '</select></div>' +
      '<div class="field"><label>金额（元）</label><input data-form-field="saveAmount" inputmode="decimal"></div>' +
      '<div class="field"><label>备注</label><input data-form-field="saveNote" placeholder="选填"></div>' +
      '<button class="primary-btn" style="width:100%;margin-top:14px" data-action="confirmSaveMoney">保存</button>' +
      '<button class="sheet-btn cancel" style="margin-top:8px" data-action="sheetSavings">返回</button>';
    openSheet(html, true);
  }

  function sheetCategories() {
    var cats = C.activeList(null, 'categories');
    var html = '<div class="sheet-title">分类管理（支持二级分类）</div>';
    ['expense', 'income'].forEach(function (type) {
      html += '<div class="section-head"><span>' + (type === 'expense' ? '支出分类' : '收入分类') + '</span><span><button data-action="editCategory" data-id="" data-type="' + type + '">新增一级</button></span></div>';
      var parents = cats.filter(function (c) { return c.type === type && !c.parentId; });
      parents.forEach(function (c) {
        html += '<div class="field"><label><span class="rank-dot" style="display:inline-block;background:' + c.color + ';margin-right:7px"></span>' + C.esc(c.name) + (c.system ? ' · 预置' : '') + '</label>' +
          '<span><button data-action="editCategory" data-id="' + c.id + '">编辑</button> <button data-action="addSubCategory" data-id="' + c.id + '">加子分类</button></span></div>';
        var subs = cats.filter(function (x) { return x.parentId === c.id; });
        for (var i = 0; i < subs.length; i++) {
          html += '<div class="field sub-field"><label>　└ ' + C.esc(subs[i].shortName || subs[i].name) + '</label>' +
            '<button data-action="editCategory" data-id="' + subs[i].id + '">编辑</button></div>';
        }
      });
    });
    html += '<button class="sheet-btn cancel" data-action="closeSheet">关闭</button>';
    openSheet(html, true);
  }

  function sheetEditCategory(id, type, parentId) {
    var c = id ? C.findById(null, 'categories', id) : { name: '', icon: '新', color: '#FF9F0A', type: type || 'expense', system: false, sort: 99, parentId: parentId || null };
    ui.form.category = { id: id, name: c.name, icon: c.icon, color: c.color, type: c.type, system: !!c.system, parentId: c.parentId || null };
    var html = '<div class="sheet-title">' + (id ? '编辑分类' : (parentId ? '新增二级分类' : '新增一级分类')) + '</div>' +
      '<div class="field"><label>名称</label><input data-form-field="catName" value="' + C.esc(c.shortName || c.name) + '"></div>' +
      '<div class="field"><label>图标文字</label><input maxlength="2" data-form-field="catIcon" value="' + C.esc(c.icon) + '"></div>' +
      '<div class="field"><label>颜色</label><input type="color" data-form-field="catColor" value="' + c.color + '"></div>' +
      '<button class="primary-btn" style="width:100%;margin-top:14px" data-action="saveCategory">保存</button>';
    if (id && !(c.system && c.name === '其他')) html += '<button class="danger-btn" style="width:100%;margin-top:8px" data-action="deleteCategory" data-id="' + id + '">删除并转移账单到「其他」</button>';
    html += '<button class="sheet-btn cancel" style="margin-top:8px" data-action="sheetCategories">返回</button>';
    openSheet(html, true);
  }

  function sheetAccounts() {
    var accounts = C.activeList(null, 'accounts');
    var html = '<div class="sheet-title">账户管理</div>';
    for (var i = 0; i < accounts.length; i++) {
      var a = accounts[i], bal = C.accountBalance(null, a.id);
      html += '<div class="field"><label>' + C.esc(a.name) + ' · ' + C.esc(a.note || a.type) + (a.hidden ? '（已隐藏）' : '') + '</label><span class="num">' + C.formatMoney(bal) + '</span></div>';
    }
    html += '<div style="display:flex;gap:10px;margin-top:14px"><button class="primary-btn" style="flex:1" data-action="editAccount" data-id="">新增账户</button></div>';
    for (var j = 0; j < accounts.length; j++) {
      html += '<button class="sheet-btn" data-action="editAccount" data-id="' + accounts[j].id + '">编辑 ' + C.esc(accounts[j].name) + '</button>';
    }
    html += '<button class="sheet-btn cancel" data-action="closeSheet">关闭</button>';
    openSheet(html, true);
  }

  function sheetEditAccount(id) {
    var a = id ? C.findById(null, 'accounts', id) : { name: '', type: 'cash', initialCents: 0, sort: 9, note: '', hidden: false };
    ui.form.account = { id: id, name: a.name, type: a.type, initial: C.centsToYuan(a.initialCents), sort: a.sort, note: a.note || '', hidden: !!a.hidden };
    var html = '<div class="sheet-title">' + (id ? '编辑账户' : '新增账户') + '</div>' +
      '<div class="field"><label>名称</label><input data-form-field="accName" value="' + C.esc(a.name) + '"></div>' +
      '<div class="field"><label>类型</label><select data-form-field="accType">' + ACCOUNT_TYPES.map(function (t) { return opt(t.key, t.name, a.type); }).join('') + '</select></div>' +
      '<div class="field"><label>初始余额</label><input data-form-field="accInitial" value="' + C.centsToYuan(a.initialCents) + '"></div>' +
      '<div class="field"><label>排序</label><input type="number" data-form-field="accSort" value="' + a.sort + '"></div>' +
      '<div class="field"><label>备注</label><input data-form-field="accNote" value="' + C.esc(a.note || '') + '"></div>' +
      (id ? '<div class="field"><label>隐藏账户</label><button data-action="toggleAccountHidden" data-id="' + id + '">' + (a.hidden ? '取消隐藏' : '隐藏') + '</button></div>' : '') +
      '<button class="primary-btn" style="width:100%;margin-top:14px" data-action="saveAccount">保存</button>';
    if (id) html += '<button class="danger-btn" style="width:100%;margin-top:8px" data-action="deleteAccount" data-id="' + id + '">删除账户</button>';
    html += '<button class="sheet-btn cancel" style="margin-top:8px" data-action="sheetAccounts">返回</button>';
    openSheet(html, true);
  }

  function sheetRecurring() {
    var list = C.activeList(null, 'recurring');
    var html = '<div class="sheet-title">周期记账</div>';
    if (!list.length) html += '<div class="empty" style="padding:18px"><p>还没有周期记账规则</p></div>';
    for (var i = 0; i < list.length; i++) {
      var r = list[i];
      html += '<div class="field"><label>' + C.esc(r.type === 'transfer' ? '转账' : categoryShort(null, r.categoryId, r.type)) + ' ' + C.formatMoney(r.amountCents) + ' · ' + r.cycle + '</label>' +
        '<button data-action="toggleRecurring" data-id="' + r.id + '">' + (r.enabled ? '停用' : '启用') + '</button></div>';
    }
    html += '<button class="primary-btn" style="width:100%;margin-top:14px" data-action="editRecurring">新增周期记账</button>' +
      '<button class="sheet-btn cancel" style="margin-top:8px" data-action="closeSheet">关闭</button>';
    openSheet(html, true);
  }

  function sheetEditRecurring() {
    var uid = C.currentUserId();
    var cats = C.activeList(uid, 'categories').filter(function (c) { return c.type === 'expense' && !c.parentId; });
    var accounts = C.activeList(uid, 'accounts');
    ui.form.rec = { type: 'expense', amount: '0.00', categoryId: cats[0] && cats[0].id, accountId: accounts[0] && accounts[0].id, cycle: 'month', next: C.dayKey(Date.now()), note: '' };
    var html = '<div class="sheet-title">新增周期记账</div>' +
      '<div class="field"><label>类型</label><select data-form-field="recType">' + opt('expense', '支出', 'expense') + opt('income', '收入', 'income') + '</select></div>' +
      '<div class="field"><label>金额</label><input data-form-field="recAmount" value="0.00"></div>' +
      '<div class="field"><label>分类</label><select data-form-field="recCat">' + cats.map(function (c) { return opt(c.id, c.name, ui.form.rec.categoryId); }).join('') + '</select></div>' +
      '<div class="field"><label>账户</label><select data-form-field="recAccount">' + accounts.map(function (a) { return opt(a.id, a.name, ui.form.rec.accountId); }).join('') + '</select></div>' +
      '<div class="field"><label>周期</label><select data-form-field="recCycle">' + opt('day', '每天', 'month') + opt('week', '每周', 'month') + opt('month', '每月', 'month') + opt('year', '每年', 'month') + '</select></div>' +
      '<div class="field"><label>下次日期</label><input type="date" data-form-field="recNext" value="' + ui.form.rec.next + '"></div>' +
      '<div class="field"><label>备注</label><input data-form-field="recNote" value=""></div>' +
      '<button class="primary-btn" style="width:100%;margin-top:14px" data-action="saveRecurring">保存</button>' +
      '<button class="sheet-btn cancel" style="margin-top:8px" data-action="sheetRecurring">返回</button>';
    openSheet(html, true);
  }

  function sheetTrash() {
    var trash = C.db().trash;
    var html = '<div class="sheet-title">回收站</div>';
    if (!trash.length) html += '<div class="empty" style="padding:18px"><p>回收站是空的</p></div>';
    for (var i = 0; i < trash.length; i++) {
      var e = trash[i];
      html += '<div class="field"><label>' + C.esc(e.collection) + ' · ' + new Date(e.deletedAt).toLocaleString('zh-CN') + '</label>' +
        '<span><button data-action="restoreTrash" data-id="' + e.id + '">恢复</button> <button data-action="purgeTrash" data-id="' + e.id + '" style="color:var(--expense)">彻底删除</button></span></div>';
    }
    html += '<button class="sheet-btn cancel" data-action="closeSheet">关闭</button>';
    openSheet(html, true);
  }

  function sheetSettings() {
    var s = C.db().settings;
    var accounts = C.activeList(null, 'accounts');
    var html = '<div class="sheet-title">设置</div>' +
      '<div class="field"><label>币种</label><span>CNY 人民币（可在记账页切换币种）</span></div>' +
      '<div class="field"><label>默认账户</label><select data-form-field="defAccount">' + accounts.map(function (a) { return opt(a.id, a.name, s.defaultAccountId); }).join('') + '</select></div>' +
      '<div class="field"><label>提醒时间</label><input type="time" data-form-field="reminder" value="' + C.esc(s.reminderTime || '20:00') + '"></div>' +
      '<div class="field"><label>主题</label><select data-form-field="theme">' + opt('light', '浅色', s.theme) + opt('dark', '深色', s.theme) + opt('auto', '跟随系统', s.theme) + '</select></div>' +
      '<div class="field"><label>隐私锁</label><button data-action="sheetLock">' + (s.lockEnabled ? '已开启 · 点击修改' : '未开启 · 点击设置') + '</button></div>' +
      '<div class="field"><label>自动分类</label><button data-action="toggleAutoCategory">' + (s.autoCategory === false ? '已关闭' : '已开启 · 商户名自动匹配') + '</button></div>' +
      '<button class="danger-btn" style="width:100%;margin-top:14px" data-action="clearData">清除本机全部数据</button>' +
      '<button class="sheet-btn cancel" style="margin-top:8px" data-action="closeSheet">关闭</button>' +
      '<div class="notice">关于：钱途无量 Pro 网页版 v3.0。数据存于本机浏览器，清除浏览器数据前请先导出备份。</div>';
    openSheet(html, true);
  }

  function sheetLock() {
    var s = C.db().settings;
    ui.form.lock = { code: '', confirm: '' };
    var html = '<div class="sheet-title">' + (s.lockEnabled ? '修改 / 关闭数字密码' : '设置数字密码') + '</div>' +
      '<div class="field"><label>新密码（4位）</label><input type="password" maxlength="4" inputmode="numeric" data-form-field="lockCode" placeholder="留空表示关闭"></div>' +
      '<div class="field"><label>再输入一次</label><input type="password" maxlength="4" inputmode="numeric" data-form-field="lockConfirm"></div>' +
      '<div class="auth-error">' + C.esc(ui.form.lockError || '') + '</div>' +
      '<button class="primary-btn" style="width:100%" data-action="saveLock">保存</button>' +
      '<button class="sheet-btn cancel" style="margin-top:8px" data-action="sheetSettings">返回</button>';
    openSheet(html, true);
  }

  /* ---------- 截图记账 OCR ---------- */
  var OCR_CDNS = [
    'https://cdn.jsdelivr.net/npm/tesseract.js@6/dist/tesseract.min.js',
    'https://unpkg.com/tesseract.js@6/dist/tesseract.min.js'
  ];

  function loadOcrScript(list, idx, done) {
    if (idx >= list.length) { done(new Error('识别引擎加载失败，请检查网络')); return; }
    var s = document.createElement('script');
    s.src = list[idx];
    s.onload = function () { done(null); };
    s.onerror = function () { loadOcrScript(list, idx + 1, done); };
    document.head.appendChild(s);
  }

  function getOcrWorker(onProgress) {
    if (ui.ocrWorker) return Promise.resolve(ui.ocrWorker);
    return new Promise(function (resolve, reject) {
      function create() {
        try {
          window.Tesseract.createWorker('chi_sim+eng', 1, {
            logger: function (m) { if (onProgress) onProgress(m); }
          }).then(function (w) {
            ui.ocrWorker = w;
            if (w.setParameters) {
              return w.setParameters({
                tessedit_pageseg_mode: '11',
                preserve_interword_spaces: '1',
                user_defined_dpi: '300'
              }).then(function () { return w; }).catch(function () { return w; });
            }
            return w;
          }).then(function (w) { resolve(w); }).catch(reject);
        } catch (e) { reject(e); }
      }
      if (window.Tesseract && window.Tesseract.createWorker) create();
      else loadOcrScript(OCR_CDNS, 0, function (err) { if (err) reject(err); else create(); });
    });
  }

  /* 截图预处理：放大 + 灰度二值化，提升手机截图 OCR 识别率 */
  function preprocessOcrImage(dataUrl, cb) {
    var img = new Image();
    img.onload = function () {
      try {
        var scale = Math.min(3, Math.max(1.6, 1400 / img.width));
        var canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        var ctx = canvas.getContext('2d');
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        var im = ctx.getImageData(0, 0, canvas.width, canvas.height);
        var d = im.data;
        for (var i = 0; i < d.length; i += 4) {
          var g = Math.round(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]);
          var v = g > 190 ? 255 : 0;
          d[i] = d[i + 1] = d[i + 2] = v;
        }
        ctx.putImageData(im, 0, 0);
        cb(canvas.toDataURL('image/png'));
      } catch (e) { cb(dataUrl); }
    };
    img.onerror = function () { cb(dataUrl); };
    img.src = dataUrl;
  }

  function collectOcrWords(blocks) {
    var out = [];
    function walk(list) {
      if (!list || !list.length) return;
      for (var i = 0; i < list.length; i++) {
        var b = list[i];
        if (!b) continue;
        if (b.text && b.bbox) out.push(b);
        walk(b.blocks); walk(b.paragraphs); walk(b.lines); walk(b.words);
      }
    }
    walk(blocks);
    return out;
  }

  function sheetOcr() {
    var st = ui.form.ocrStatus || 'idle';
    var html = '<div class="sheet-title">截图记账</div>' +
      '<div class="notice" style="margin-top:0">图片只在本机浏览器识别，不会上传。首次使用需联网下载中文识别模型，之后会缓存。</div>';
    if (ui.form.ocrImage) html += '<img class="ocr-img" src="' + ui.form.ocrImage + '">';
    if (st === 'idle') {
      html += '<button class="primary-btn" style="width:100%;margin-top:12px" data-action="startOcr">开始识别</button>' +
        '<button class="ghost-btn" style="width:100%;margin-top:8px" data-action="openOcr">重新选择截图</button>';
    } else if (st === 'loading') {
      html += '<div class="notice" id="ocrProgressText">' + C.esc(ui.form.ocrProgress || '正在准备识别…') + '</div>';
    } else if (st === 'error') {
      html += '<div class="notice" style="color:var(--expense)">识别失败：' + C.esc(ui.form.ocrError || '未知错误') + '</div>' +
        '<button class="primary-btn" style="width:100%;margin-top:12px" data-action="startOcr">重试</button>' +
        '<button class="ghost-btn" style="width:100%;margin-top:8px" data-action="openOcr">重新选择截图</button>';
    } else if (st === 'done') {
      var r = ui.form.ocrResult || {};
      html += '<div class="field"><label>识别到的金额（元）</label><input data-form-field="ocrEditAmount" value="' + C.esc(ui.form.ocrEditAmount || '') + '" inputmode="decimal"></div>' +
        '<div class="field"><label>商户 / 备注</label><input data-form-field="ocrEditNote" maxlength="50" value="' + C.esc(ui.form.ocrEditNote || '') + '"></div>' +
        '<div class="field"><label>类型</label><select data-form-field="ocrEditType">' +
          opt('expense', '支出', ui.form.ocrEditType || r.type) + opt('income', '收入', ui.form.ocrEditType || r.type) + '</select></div>' +
        '<div class="field"><label>日期时间</label><input type="datetime-local" data-form-field="ocrEditDate" value="' + toLocalInput(ui.form.ocrEditDate || r.occurredAt || Date.now()) + '"></div>' +
        '<div class="cat-hint">自动分类：' + C.esc(r.categoryName || '未识别，保存时按备注再判断') + '</div>' +
        '<textarea class="ocr-textarea" readonly>' + C.esc(ui.form.ocrText || '') + '</textarea>' +
        '<button class="primary-btn" style="width:100%;margin-top:12px" data-action="applyOcr">采用并填入记账</button>' +
        '<button class="ghost-btn" style="width:100%;margin-top:8px" data-action="openOcr">换一张截图</button>';
    }
    html += '<button class="sheet-btn cancel" style="margin-top:8px" data-action="closeSheet">关闭</button>';
    openSheet(html, true);
  }

  function runOcr() {
    if (!ui.form.ocrImage) return;
    ui.form.ocrStatus = 'loading';
    ui.form.ocrProgress = '正在加载识别引擎…';
    sheetOcr();
    getOcrWorker(function (m) {
      var status = m && m.status ? String(m.status) : '';
      var p = m && typeof m.progress === 'number' ? Math.round(m.progress * 100) : 0;
      var txt = '正在加载识别资源…';
      if (status.indexOf('recognizing') >= 0) txt = '识别文字中 ' + p + '%';
      else if (status.indexOf('language') >= 0) txt = '加载中文字库…';
      else if (status.indexOf('wasm') >= 0 || status.indexOf('core') >= 0) txt = '加载识别核心…';
      ui.form.ocrProgress = txt;
      var el = document.getElementById('ocrProgressText');
      if (el) el.textContent = txt;
    }).then(function (worker) {
      ui.form.ocrProgress = '正在处理截图…';
      var el = document.getElementById('ocrProgressText');
      if (el) el.textContent = ui.form.ocrProgress;
      return new Promise(function (resolve) {
        preprocessOcrImage(ui.form.ocrImage, function (processed) {
          ui.form.ocrProgress = '正在识别截图…';
          var el2 = document.getElementById('ocrProgressText');
          if (el2) el2.textContent = ui.form.ocrProgress;
          resolve(worker.recognize(processed));
        });
      });
    }).then(function (res) {
      var text = res && res.data && res.data.text ? res.data.text : '';
      ui.form.ocrText = text;
      var r = C.parseOcrText(text, { words: collectOcrWords(res && res.data && res.data.blocks) });
      ui.form.ocrResult = r;
      ui.form.ocrEditAmount = r.amountYuan || '';
      ui.form.ocrEditNote = r.merchant || '';
      ui.form.ocrEditType = r.type || 'expense';
      ui.form.ocrEditDate = r.occurredAt || Date.now();
      ui.form.ocrStatus = 'done';
      sheetOcr();
    }).catch(function (err) {
      ui.form.ocrStatus = 'error';
      ui.form.ocrError = err && err.message ? err.message : String(err);
      sheetOcr();
    });
  }

  function applyOcr() {
    var r = ui.form.ocrResult || {};
    var amount = C.yuanToCents(ui.form.ocrEditAmount || '0');
    if (!isFinite(amount) || amount <= 0) { toast('请输入有效金额'); return; }
    var type = ui.form.ocrEditType === 'income' ? 'income' : 'expense';
    var note = String(ui.form.ocrEditNote || '').trim().slice(0, 50);
    var occurred = ui.form.ocrEditDate;
    if (typeof occurred === 'string') occurred = new Date(occurred.replace(' ', 'T')).getTime();
    if (!isFinite(occurred) || occurred <= 0) occurred = Date.now();
    ui.addMode = type;
    ui.expr = C.centsToYuan(amount).replace(/,/g, '');
    ui.draft.type = type;
    ui.draft.amountCents = amount;
    ui.draft.note = note;
    ui.draft.occurredAt = occurred;
    var guess = C.autoCategory(note, type);
    if (guess) ui.draft.categoryId = guess.id;
    closeSheet();
    ui.tab = 'add';
    render();
    toast('已填入记账页，核对后保存');
  }

  function sheetImport() {
    var source = ui.form.importSource || 'auto';
    var autoOn = ui.form.autoClassify !== false;
    var html = '<div class="sheet-title">导入账单（微信 / 支付宝 / 美团 / 抖音 / 京东）</div>' +
      '<div class="notice" style="margin-top:0">支持五个平台导出的账单 CSV。粘贴内容或选择文件，自动识别收支、智能分类、跳过中性交易和重复账单。</div>' +
      '<div class="field"><label>账单来源</label><select data-form-field="importSource">' +
        opt('auto', '自动识别（推荐）', source) + opt('wechat', '微信支付', source) +
        opt('alipay', '支付宝', source) + opt('meituan', '美团', source) +
        opt('douyin', '抖音', source) + opt('jd', '京东', source) +
        opt('generic', '通用/本应用 CSV', source) +
      '</select></div>' +
      '<div class="field"><label>智能分类</label><button data-action="toggleAutoClassify" class="reimburse-btn ' + (autoOn ? 'on' : '') + '">' + (autoOn ? '已开启 · 自动匹配分类' : '已关闭 · 全部归入其他') + '</button></div>' +
      '<textarea data-form-field="importText" placeholder="粘贴账单 CSV 内容。&#10;微信：我 → 服务 → 钱包 → 账单 → 常见问题 → 下载账单&#10;支付宝：账单 → 右上角 → 开具交易流水证明&#10;美团：我的 → 我的钱包 → 账单 → 导出账单&#10;抖音：我 → 我的钱包 → 账单 → 导出明细&#10;京东：我的 → 账单/交易流水 → 导出 CSV" style="width:100%;height:140px;border:1px solid var(--line);border-radius:10px;padding:10px;font-size:12px;background:var(--card);color:var(--text);margin-top:10px">' + C.esc(ui.form.importText || '') + '</textarea>' +
      '<input type="file" id="importFile" accept=".csv,text/csv,.txt" style="display:none">' +
      '<div style="display:flex;gap:10px;margin-top:10px">' +
        '<button class="ghost-btn" style="flex:1" data-action="pickImportFile">选择 CSV 文件</button>' +
        '<button class="primary-btn" style="flex:1" data-action="previewImport">解析预览</button>' +
      '</div>';
    if (ui.form.importPreview) {
      var p = ui.form.importPreview;
      var okRows = p.rows.filter(function (r) { return r.status === 'ok'; });
      var ignored = p.rows.length - okRows.length;
      var fmtName = { wechat: '微信', alipay: '支付宝', meituan: '美团', douyin: '抖音', jd: '京东', generic: '通用' }[p.format] || '通用';
      html += '<div class="section-head"><span>识别结果 · ' + fmtName + '</span><span>' + okRows.length + ' 笔可导入</span></div>';
      html += '<div class="import-preview">';
      for (var i = 0; i < Math.min(okRows.length, 12); i++) {
        var r = okRows[i];
        var guess = autoOn ? C.autoCategory([r.counterparty, r.product, r.note].join(' '), r.type, r.platformCategory) : null;
        var catName = guess ? guess.name : (r.type === 'income' ? '其他' : '其他');
        html += '<div class="field" style="padding:8px 0">' +
          '<label style="max-width:70%">' + C.fmtDate(r.date) + ' ' + C.esc((r.counterparty || r.product || '交易').slice(0, 12)) + '</label>' +
          '<span><b class="num ' + (r.type === 'income' ? 'income-text' : 'expense-text') + '">' + (r.type === 'income' ? '+' : '-') + C.centsToYuan(r.amountCents) + '</b>' +
          '<span class="tag" style="margin-left:6px">' + C.esc(catName) + '</span></span></div>';
      }
      if (okRows.length > 12) html += '<div class="cat-hint">仅显示前 12 笔，共 ' + okRows.length + ' 笔</div>';
      if (ignored) html += '<div class="cat-hint">已忽略 ' + ignored + ' 笔（中性交易或失败交易）</div>';
      html += '</div>' +
        '<button class="primary-btn" style="width:100%;margin-top:12px" data-action="confirmImport">确认导入 ' + okRows.length + ' 笔</button>';
    }
    html += '<button class="sheet-btn cancel" style="margin-top:8px" data-action="closeSheet">取消</button>';
    openSheet(html, true);
  }

  function sheetBackup() {
    var html = '<div class="sheet-title">完整备份与恢复</div>' +
      '<div class="notice" style="margin-top:0">备份包含所有账本、账单、分类、预算、模板、存钱计划。恢复会覆盖当前全部数据，请先导出留存。</div>' +
      '<button class="primary-btn" style="width:100%" data-action="exportBackup">导出完整备份(JSON)</button>' +
      '<button class="ghost-btn" style="width:100%;margin-top:8px" data-action="pickBackupFile">选择备份文件恢复</button>' +
      '<input type="file" id="backupFile" accept=".json,application/json" style="display:none">' +
      '<button class="sheet-btn cancel" style="margin-top:8px" data-action="closeSheet">关闭</button>';
    openSheet(html, true);
  }

  function sheetTotalBudget() {
    var b = C.budgetForMonth(null, ui.month);
    var html = '<div class="sheet-title">' + ui.month + ' 月度总预算</div>' +
      '<div class="field"><label>预算金额（元）</label><input data-form-field="totalBudget" value="' + C.centsToYuan(b.totalCents) + '"></div>' +
      '<button class="primary-btn" style="width:100%;margin-top:14px" data-action="saveTotalBudget">保存</button>' +
      '<button class="sheet-btn cancel" style="margin-top:8px" data-action="closeSheet">取消</button>';
    openSheet(html, true);
  }

  function sheetDayDetail(date) {
    var uid = C.currentUserId();
    var list = C.activeList(uid, 'transactions').filter(function (t) {
      return C.inBookScope(t) && C.dayKey(t.occurredAt) === date;
    }).sort(function (a, b) { return b.occurredAt - a.occurredAt; });
    var html = '<div class="sheet-title">' + date + ' 流水</div>';
    if (!list.length) html += '<div class="empty" style="padding:18px"><p>当日暂无账单</p></div>';
    for (var i = 0; i < list.length; i++) {
      var t = list[i], info = t.type === 'transfer' ? { name: '转账', color: C.COLOR.brand } : C.categoryInfo(uid, t.categoryId, t.type);
      html += '<div class="field"><label><span class="rank-dot" style="display:inline-block;background:' + info.color + ';margin-right:7px"></span>' + C.esc(categoryShort(uid, t.categoryId, t.type)) + '</label><span class="num">' + C.formatMoney(t.amountCents) + '</span></div>';
    }
    html += '<button class="primary-btn" style="width:100%;margin-top:12px" data-action="sheetReceipt" data-date="' + date + '">生成当日电子小票</button>' +
      '<button class="sheet-btn cancel" style="margin-top:8px" data-action="closeSheet">关闭</button>';
    openSheet(html, true);
  }

  /* ---------- 电子小票 ---------- */
  function receiptSVG(date) {
    var uid = C.currentUserId();
    var list = C.activeList(uid, 'transactions').filter(function (t) {
      return C.inBookScope(t) && C.dayKey(t.occurredAt) === date;
    }).sort(function (a, b) { return a.occurredAt - b.occurredAt; });
    var inc = 0, exp = 0;
    for (var i = 0; i < list.length; i++) {
      if (list[i].type === 'income') inc += list[i].amountCents;
      if (list[i].type === 'expense') exp += list[i].amountCents;
    }
    var W = 320, pad = 22, y = 46;
    var rows = '';
    for (var j = 0; j < list.length; j++) {
      var t = list[j];
      var name = t.type === 'transfer' ? '转账' : categoryShort(uid, t.categoryId, t.type);
      var amt = (t.type === 'income' ? '+' : (t.type === 'expense' ? '-' : '')) + C.centsToYuan(t.amountCents);
      rows += '<text x="' + pad + '" y="' + y + '" font-size="11" fill="#4B5563">' + escXml(name.slice(0, 12)) + '</text>' +
        '<text x="' + (W - pad) + '" y="' + y + '" text-anchor="end" font-size="11" fill="' + (t.type === 'income' ? '#2EB872' : '#1D2129') + '">' + amt + '</text>';
      y += 20;
    }
    y += 8;
    var svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + W + '" height="' + (y + 90) + '" viewBox="0 0 ' + W + ' ' + (y + 90) + '">' +
      '<rect width="100%" height="100%" fill="#FFFDF8"/>' +
      '<text x="' + (W / 2) + '" y="30" text-anchor="middle" font-size="18" font-weight="700" fill="#1D2129">轻 记 账</text>' +
      '<text x="' + (W / 2) + '" y="46" text-anchor="middle" font-size="10" fill="#9CA3AF">' + date + ' · ' + C.bookInfo(uid, C.activeBookId(uid)).name + '</text>' +
      '<line x1="' + pad + '" y1="56" x2="' + (W - pad) + '" y2="56" stroke="#E5E7EB" stroke-dasharray="4 3"/>' +
      rows +
      '<line x1="' + pad + '" y1="' + y + '" x2="' + (W - pad) + '" y2="' + y + '" stroke="#E5E7EB" stroke-dasharray="4 3"/>' +
      '<text x="' + pad + '" y="' + (y + 22) + '" font-size="11" fill="#6B7280">收入合计</text>' +
      '<text x="' + (W - pad) + '" y="' + (y + 22) + '" text-anchor="end" font-size="11" fill="#2EB872">+' + C.centsToYuan(inc) + '</text>' +
      '<text x="' + pad + '" y="' + (y + 42) + '" font-size="11" fill="#6B7280">支出合计</text>' +
      '<text x="' + (W - pad) + '" y="' + (y + 42) + '" text-anchor="end" font-size="11" fill="#E5484D">-' + C.centsToYuan(exp) + '</text>' +
      '<text x="' + (W / 2) + '" y="' + (y + 70) + '" text-anchor="middle" font-size="10" fill="#B0B5BD">记录每一笔 · 生活更清晰</text>' +
      '</svg>';
    return svg;
  }

  function escXml(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function sheetReceipt(date) {
    ui.receiptDate = date;
    var svg = receiptSVG(date);
    var html = '<div class="sheet-title">电子小票 · ' + date + '</div>' +
      '<div class="receipt-preview">' + svg + '</div>' +
      '<button class="primary-btn" style="width:100%;margin-top:12px" data-action="downloadReceipt">保存为图片</button>' +
      '<button class="sheet-btn cancel" style="margin-top:8px" data-action="closeSheet">关闭</button>';
    openSheet(html, true);
  }

  function downloadReceipt() {
    var svg = receiptSVG(ui.receiptDate);
    var blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = '钱途无量小票_' + ui.receiptDate + '.svg';
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    toast('小票已保存');
  }

  /* ---------- 认证 ---------- */
  function sheetAuth() {
    var reg = ui.form.authMode === 'register';
    ui.form.authUser = ui.form.authUser || '';
    ui.form.authPass = ui.form.authPass || '';
    var html = '<div class="sheet-title">' + (reg ? '注册本地账号' : '登录') + '</div>' +
      '<div class="auth-tabs"><button class="auth-tab ' + (reg ? '' : 'active') + '" data-action="authMode" data-mode="login">登录</button>' +
      '<button class="auth-tab ' + (reg ? 'active' : '') + '" data-action="authMode" data-mode="register">注册</button></div>' +
      '<input class="auth-input" data-form-field="authUser" placeholder="用户名" value="' + C.esc(ui.form.authUser) + '">' +
      '<input class="auth-input" data-form-field="authPass" type="password" placeholder="密码（至少4位）" value="' + C.esc(ui.form.authPass) + '">' +
      '<div class="auth-error">' + C.esc(ui.form.authError || '') + '</div>' +
      '<button class="primary-btn" style="width:100%" data-action="authSubmit">' + (reg ? '注册并登录' : '登录') + '</button>';
    openSheet(html, true);
  }

  function authSubmit() {
    var name = (ui.form.authUser || '').trim();
    var pass = ui.form.authPass || '';
    ui.form.authError = '';
    if (!name || pass.length < 4) { ui.form.authError = '用户名必填，密码至少 4 位'; sheetAuth(); return; }
    var found = null;
    var store = C.getState();
    for (var i = 0; i < store.users.length; i++) if (store.users[i].username === name) found = store.users[i];
    if (ui.form.authMode === 'register') {
      if (found) { ui.form.authError = '用户名已存在'; sheetAuth(); return; }
      found = { id: C.uid('user'), username: name, nickname: name, pass: C.hash(pass), createdAt: Date.now() };
      store.users.push(found);
    } else {
      if (!found || found.pass !== C.hash(pass)) { ui.form.authError = '用户名或密码不正确'; sheetAuth(); return; }
    }
    store.session = found.id;
    C.ensureData(found.id);
    C.migrate(found.id);
    C.save();
    closeSheet();
    toast('登录成功');
    ui.tab = 'me';
    render();
  }

  function mergeGuest() {
    var guest = C.db(C.GUEST_ID);
    if (!guest.transactions.length) { toast('没有可合并的本地账单'); return; }
    confirmDo('将游客账号下的账单、账户与分类合并到当前账号？', function () {
      var uid = C.currentUserId();
      var target = C.db(uid);
      target.transactions = target.transactions.concat(guest.transactions.map(function (t) {
        var n = JSON.parse(JSON.stringify(t)); n.id = C.uid('tx'); n.userId = uid; return n;
      }));
      C.save();
      toast('已合并 ' + guest.transactions.length + ' 笔账单');
      render();
    });
  }

  /* ---------- 事件 ---------- */
  document.addEventListener('click', function (e) {
    var el = e.target.closest('[data-action]');
    if (!el) {
      var bill = e.target.closest('.bill-content[data-id]');
      if (bill) {
        var id = bill.getAttribute('data-id');
        if (ui.swipeOpenId === id) {
          ui.swipeOpenId = null;
          var item = bill.parentNode;
          bill.classList.remove('open');
          item.querySelector('.bill-actions').classList.remove('open');
        } else openDetail(id);
      }
      return;
    }
    var a = el.getAttribute('data-action');
    var id = el.getAttribute('data-id');

    if (a === 'noop') return;
    if (a === 'closeSheet') { closeSheet(); return; }
    if (a === 'confirmYes') { var fn = ui.form.confirmAction; closeSheet(); if (fn) fn(); return; }
    if (a === 'tab') {
      var tab = el.getAttribute('data-tab');
      if (tab === 'add') {
        if (ui.tab !== 'add' && !ui.editingId) resetDraft(ui.addMode);
        enterAddPage(); return;
      }
      if (ui.tab === 'add' && ui.addHistoryPushed) { ui.addHistoryPushed = false; try { history.back(); } catch (e) {} }
      ui.tab = tab; ui.swipeOpenId = null; render(); return;
    }
    if (a === 'goAdd') { resetDraft('expense'); enterAddPage(); return; }
    if (a === 'openOcr') {
      ui.form.ocrStatus = 'idle'; ui.form.ocrImage = null;
      ui.form.ocrText = ''; ui.form.ocrResult = null;
      ui.form.ocrError = ''; ui.form.ocrProgress = '';
      document.getElementById('ocrFile').click(); return;
    }
    if (a === 'startOcr') { runOcr(); return; }
    if (a === 'applyOcr') { applyOcr(); return; }
    if (a === 'prevMonth') { ui.month = shiftMonth(ui.month, -1); syncSelectedDay(); render(); return; }
    if (a === 'nextMonth') { ui.month = shiftMonth(ui.month, 1); syncSelectedDay(); render(); return; }
    if (a === 'selectDay') { ui.selectedDay = el.getAttribute('data-date'); render(); return; }
    if (a === 'toggleListMode') { ui.listMode = ui.listMode === 'calendar' ? 'list' : 'calendar'; render(); return; }
    if (a === 'openSearch') { var inp = document.getElementById('searchInput'); if (inp) inp.focus(); return; }
    if (a === 'toggleFilter') { ui.filterOpen = !ui.filterOpen; render(); return; }
    if (a === 'closeFilter') { ui.filterOpen = false; render(); return; }
    if (a === 'clearFilter') { ui.filters = { type: 'all', category: 'all', account: 'all', start: '', end: '' }; ui.search = ''; render(); return; }
    if (a === 'editTx') { startEdit(id); return; }
    if (a === 'deleteTx') { deleteTransaction(id); return; }

    if (a === 'statRange') { ui.statRange = el.getAttribute('data-range'); render(); return; }
    if (a === 'statField') { ui.statField = el.getAttribute('data-field'); render(); return; }
    if (a === 'trendType') { ui.trendType = ui.trendType === 'bar' ? 'line' : 'bar'; render(); return; }
    if (a === 'chartType') { ui.chartType = ui.chartType === 'donut' ? 'bar' : 'donut'; render(); return; }
    if (a === 'drillCat') {
      ui.filters.category = id; ui.filters.type = 'expense'; ui.filterOpen = true;
      var bounds = C.rangeBounds(ui.statRange);
      ui.month = C.monthKey(bounds.start);
      ui.tab = 'list'; render(); return;
    }
    if (a === 'dayDetail') { sheetDayDetail(el.getAttribute('data-date')); return; }

    if (a === 'addType') { resetDraft(el.getAttribute('data-type')); render(); return; }
    if (a === 'toggleKeypad') { ui.keypadOpen = !ui.keypadOpen; render(); return; }
    if (a === 'cancelAdd') { leaveAddPage(false); return; }
    if (a === 'finishAdd') { saveTransaction(); return; }
    if (a === 'saveAddAnother') { saveTransaction('stay'); return; }
    if (a === 'toggleMore') { ui.moreOpen = !ui.moreOpen; render(); return; }
    if (a === 'togglePrepay') { ui.prepay = !ui.prepay; ui.draft.type = 'expense'; render(); return; }
    if (a === 'addCustomTag') {
      var pool = ['早餐', '打车', '旅行', '固定', '水费', '电费'];
      for (var pi = 0; pi < pool.length; pi++) {
        if (ui.draft.tags.indexOf(pool[pi]) < 0) { ui.draft.tags.push(pool[pi]); break; }
      }
      render(); return;
    }
    if (a === 'removeLastTag') { ui.draft.tags.pop(); render(); return; }
    if (a === 'quickItem') { var ni = document.getElementById('dockNote'); if (ni) ni.focus(); toast('请在备注中填写物品'); return; }
    if (a === 'expandNote') { var ne = document.getElementById('dockNote'); if (ne) ne.focus(); return; }
    if (a === 'editDockDate') {
      var di = document.getElementById('dockDateInput');
      if (di) { if (di.showPicker) { try { di.showPicker(); } catch (err) { di.focus(); } } else di.focus(); }
      return;
    }
    if (a === 'openCurrency') {
      var ch = '<div class="sheet-title">选择币种</div>';
      for (var ci = 0; ci < C.CURRENCIES.length; ci++) {
        var cc = C.CURRENCIES[ci];
        ch += '<button class="sheet-btn" data-action="pickCurrency" data-code="' + cc.code + '">' + cc.code + ' ' + cc.name + '</button>';
      }
      ch += '<button class="sheet-btn cancel" data-action="closeSheet">取消</button>';
      openSheet(ch); return;
    }
    if (a === 'pickCurrency') { ui.draft.currency = el.getAttribute('data-code'); closeSheet(); render(); return; }
    if (a === 'key') { pressKey(el.getAttribute('data-key')); return; }
    if (a === 'pickCat') {
      var picked = C.findById(null, 'categories', id);
      var allCats = C.activeList(null, 'categories').filter(function (c) { return c.type === ui.draft.type; });
      ui.draft.categoryId = id;
      if (picked && !picked.parentId && hasSubs(allCats, id)) { ui.pickedParent = id; }
      else ui.pickedParent = picked && picked.parentId ? picked.parentId : null;
      render(); return;
    }
    if (a === 'clearParent') { ui.pickedParent = null; render(); return; }
    if (a === 'manageCats') { sheetCategories(); return; }
    if (a === 'toggleTag') {
      var tag = el.getAttribute('data-tag'), arr = ui.draft.tags;
      var idx = arr.indexOf(tag);
      if (idx >= 0) arr.splice(idx, 1); else arr.push(tag);
      render(); return;
    }
    if (a === 'acceptSmartCat') {
      ui.draft.categoryId = id;
      var cat = C.findById(null, 'categories', id);
      ui.pickedParent = cat && cat.parentId ? cat.parentId : null;
      render();
      toast('已采用智能分类');
      return;
    }
    if (a === 'toggleReimburse') {
      var cur = ui.draft.reimburse || 'none';
      ui.draft.reimburse = cur === 'none' ? 'pending' : (cur === 'pending' ? 'done' : 'none');
      render(); return;
    }
    if (a === 'pickAttachment') { document.getElementById('attachmentInput').click(); return; }
    if (a === 'saveTx') { saveTransaction(); return; }
    if (a === 'useTemplate') {
      var tpl = C.findById(null, 'templates', id);
      if (tpl) { ui.editingId = null; resetDraft(tpl.type, tpl); ui.tab = 'add'; render(); toast('模板已载入'); }
      return;
    }
    if (a === 'sheetTemplates') { sheetTemplates(); return; }
    if (a === 'saveCurrentAsTemplate') {
      var cents = C.yuanToCents(ui.expr || '0');
      if (!isFinite(cents) || cents <= 0) { toast('请先填好金额'); return; }
      C.db().templates.push({
        id: C.uid('tpl'), name: (ui.draft.note || categoryShort(null, ui.draft.categoryId, ui.draft.type) || '模板'),
        type: ui.draft.type, amountCents: cents, categoryId: ui.draft.categoryId,
        accountId: ui.draft.accountId, note: ui.draft.note || '', tags: (ui.draft.tags || []).slice(),
        reimburse: ui.draft.reimburse || 'none', currency: ui.draft.currency || 'CNY',
        exchangeRate: ui.draft.exchangeRate || 1, deleted: false, createdAt: Date.now()
      });
      C.save(); toast('已存为模板'); sheetTemplates(); return;
    }
    if (a === 'deleteTemplate') { C.softDelete(null, 'templates', id); toast('模板已删除'); sheetTemplates(); return; }

    if (a === 'editTotalBudget') { sheetTotalBudget(); return; }
    if (a === 'addCategoryBudget') {
      var sel = document.getElementById('newBudgetCat');
      if (!sel || !sel.value) { toast('请选择分类'); return; }
      var b = C.budgetForMonth(null, ui.month);
      b.categories[sel.value] = 0;
      C.setBudget(null, ui.month, b.totalCents, b.categories);
      toast('已添加，可输入额度'); render(); return;
    }

    if (a === 'openAuth') { ui.form.authMode = 'login'; sheetAuth(); return; }
    if (a === 'authMode') { ui.form.authMode = el.getAttribute('data-mode'); ui.form.authError = ''; sheetAuth(); return; }
    if (a === 'authSubmit') { authSubmit(); return; }
    if (a === 'logout') { C.getState().session = null; C.save(); toast('已退出'); ui.tab = 'me'; render(); return; }
    if (a === 'mergeGuest') { mergeGuest(); return; }

    if (a === 'books') { sheetBooks(); return; }
    if (a === 'openBookSheet') { sheetBooks(); return; }
    if (a === 'switchBook') {
      if (id === 'all') { C.setBookScope('all'); ui.bookScope = 'all'; toast('已切换：全部账本'); }
      else { C.setActiveBook(null, id); ui.bookScope = id; toast('已切换账本'); }
      closeSheet(); render(); return;
    }
    if (a === 'editBook') { sheetEditBook(id); return; }
    if (a === 'saveBook') { saveBook(); return; }
    if (a === 'deleteBook') {
      confirmDo('删除账本后，其中账单仍保留在「全部账本」视图，确定吗？', function () {
        C.softDelete(null, 'books', id); toast('账本已删除'); sheetBooks(); render();
      }); return;
    }
    if (a === 'toggleBookArchive') {
      var bk = C.findById(null, 'books', id);
      if (bk) { bk.archived = !bk.archived; C.save(); toast(bk.archived ? '已归档' : '已取消归档'); sheetBooks(); }
      return;
    }

    if (a === 'accounts') { sheetAccounts(); return; }
    if (a === 'categories') { sheetCategories(); return; }
    if (a === 'recurring') { sheetRecurring(); return; }
    if (a === 'savings') { sheetSavings(); return; }
    if (a === 'templates') { sheetTemplates(); return; }
    if (a === 'reimburse') { sheetReimburse(); return; }
    if (a === 'sheetReimburse') { sheetReimburse(); return; }
    if (a === 'search') { ui.tab = 'list'; render(); setTimeout(function () { var i = document.getElementById('searchInput'); if (i) i.focus(); }, 0); return; }
    if (a === 'export') { exportCSV(); return; }
    if (a === 'import') { sheetImport(); return; }
    if (a === 'backup') { sheetBackup(); return; }
    if (a === 'trash') { sheetTrash(); return; }
    if (a === 'settings') { sheetSettings(); return; }
    if (a === 'theme') { cycleTheme(); return; }
    if (a === 'lock') { sheetLock(); return; }
    if (a === 'receipt') { sheetReceipt(C.dayKey(Date.now())); return; }
    if (a === 'sheetReceipt') { sheetReceipt(el.getAttribute('data-date')); return; }
    if (a === 'downloadReceipt') { downloadReceipt(); return; }
    if (a === 'closeInstallHint') { toast('用浏览器菜单「添加到主屏幕」即可安装'); return; }

    if (a === 'editAccount') { sheetEditAccount(id); return; }
    if (a === 'saveAccount') { saveAccount(); return; }
    if (a === 'toggleAccountHidden') {
      var ac = C.findById(null, 'accounts', id);
      if (ac) { ac.hidden = !ac.hidden; C.save(); toast(ac.hidden ? '已隐藏' : '已显示'); sheetAccounts(); }
      return;
    }
    if (a === 'deleteAccount') {
      confirmDo('删除账户后，相关账单将显示为「未指定账户」，确定吗？', function () {
        C.softDelete(null, 'accounts', id); toast('账户已删除'); sheetAccounts(); render();
      }); return;
    }
    if (a === 'editCategory') { sheetEditCategory(id, el.getAttribute('data-type')); return; }
    if (a === 'addSubCategory') { sheetEditCategory('', null, id); return; }
    if (a === 'saveCategory') { saveCategory(); return; }
    if (a === 'deleteCategory') {
      confirmDo('删除该分类？相关账单将转移到「其他」。', function () {
        var other = C.activeList(null, 'categories').filter(function (c) {
          return c.type === C.findById(null, 'categories', id).type && c.name === '其他' && !c.parentId;
        })[0];
        var list = C.activeList(null, 'transactions');
        for (var i = 0; i < list.length; i++) if (list[i].categoryId === id) list[i].categoryId = other ? other.id : defaultCategoryId(list[i].type);
        C.softDelete(null, 'categories', id);
        toast('分类已删除，账单已转移'); sheetCategories(); render();
      }); return;
    }
    if (a === 'editRecurring') { sheetEditRecurring(); return; }
    if (a === 'saveRecurring') { saveRecurring(); return; }
    if (a === 'toggleRecurring') { var r = C.findById(null, 'recurring', id); if (r) { r.enabled = !r.enabled; C.save(); toast(r.enabled ? '已启用' : '已停用'); sheetRecurring(); } return; }

    if (a === 'sheetEditSaving') { sheetEditSaving(); return; }
    if (a === 'saveSaving') { saveSaving(); return; }
    if (a === 'sheetSaveMoney') { sheetSaveMoney(id); return; }
    if (a === 'confirmSaveMoney') { confirmSaveMoney(); return; }
    if (a === 'deleteSaving') {
      confirmDo('删除存钱计划？已存记录会一并清除。', function () {
        var recs = C.db().savingsRecords;
        for (var i = recs.length - 1; i >= 0; i--) if (recs[i].savingId === id) recs.splice(i, 1);
        C.softDelete(null, 'savings', id); toast('已删除'); sheetSavings();
      }); return;
    }

    if (a === 'sheetRefund') { sheetRefund(id); return; }
    if (a === 'confirmRefund') { confirmRefund(); return; }
    if (a === 'toggleReimburseById') {
      var tx = C.findById(null, 'transactions', id);
      if (tx) { tx.reimburse = tx.reimburse === 'pending' ? 'done' : 'pending'; C.save(); toast(tx.reimburse === 'done' ? '已标记已报销' : '已标记待报销'); closeSheet(); render(); }
      return;
    }
    if (a === 'markReimbursed') {
      var tx2 = C.findById(null, 'transactions', id);
      if (tx2) { tx2.reimburse = 'done'; C.save(); toast('已标记已报销'); sheetReimburse(); render(); }
      return;
    }

    if (a === 'restoreTrash') { C.restoreFromTrash(null, id); toast('已恢复'); sheetTrash(); render(); return; }
    if (a === 'purgeTrash') { confirmDo('彻底删除后不可恢复，确定吗？', function () { C.purgeTrash(null, id); toast('已彻底删除'); sheetTrash(); }); return; }
    if (a === 'saveTotalBudget') {
      var val = parseFloat((ui.form.totalBudget || '0').replace(/,/g, ''));
      if (!isFinite(val) || val < 0) { toast('请输入有效金额'); return; }
      C.setBudget(null, ui.month, Math.round(val * 100), C.budgetForMonth(null, ui.month).categories);
      closeSheet(); toast('预算已保存'); render(); return;
    }
    if (a === 'toggleAutoCategory') {
      C.db().settings.autoCategory = C.db().settings.autoCategory === false ? true : false;
      C.save();
      toast(C.db().settings.autoCategory === false ? '自动分类已关闭' : '自动分类已开启');
      sheetSettings();
      return;
    }
    if (a === 'sheetLock') { ui.form.lockError = ''; sheetLock(); return; }
    if (a === 'saveLock') { saveLock(); return; }
    if (a === 'pickImportFile') { document.getElementById('importFile').click(); return; }
    if (a === 'previewImport') { doPreviewImport(); return; }
    if (a === 'toggleAutoClassify') {
      ui.form.autoClassify = ui.form.autoClassify === false ? true : false;
      sheetImport();
      return;
    }
    if (a === 'confirmImport') { confirmImport(); return; }
    if (a === 'pickBackupFile') { document.getElementById('backupFile').click(); return; }
    if (a === 'exportBackup') { exportBackup(); return; }
    if (a === 'lockKey') { lockKey(el.getAttribute('data-key')); return; }
    if (a === 'clearData') {
      confirmDo('将清除本机全部账号与账单，且不可恢复。确定吗？', function () {
        localStorage.removeItem(C.STORAGE_KEY);
        C.load(); ui.selectedDay = C.dayKey(Date.now()); resetDraft('expense'); ui.tab = 'list'; ui.month = C.monthKey(Date.now());
        closeSheet(); toast('本机数据已清除'); render();
      }); return;
    }
    /* 弹层内“返回”按钮 */
    if (a === 'sheetBooks') { sheetBooks(); return; }
    if (a === 'sheetCategories') { sheetCategories(); return; }
    if (a === 'sheetAccounts') { sheetAccounts(); return; }
    if (a === 'sheetRecurring') { sheetRecurring(); return; }
    if (a === 'sheetSavings') { sheetSavings(); return; }
    if (a === 'sheetSettings') { ui.form.lockError = ''; sheetSettings(); return; }
  });

  function shiftMonth(month, delta) {
    var y = Number(month.slice(0, 4)), m = Number(month.slice(5, 7)) - 1 + delta;
    var d = new Date(y, m, 1);
    return d.getFullYear() + '-' + C.pad(d.getMonth() + 1);
  }

  function syncSelectedDay() {
    var todayMonth = C.monthKey(Date.now());
    if (ui.month === todayMonth) ui.selectedDay = C.dayKey(Date.now());
    else ui.selectedDay = ui.month + '-01';
  }

  function pressKey(key) {
    if (key === 'AC' || key === 'C') ui.expr = '';
    else if (key === 'DEL') ui.expr = ui.expr.slice(0, -1);
    else if (key === '=') {
      var v = C.yuanToCents(ui.expr || '0');
      if (isFinite(v)) ui.expr = C.centsToYuan(Math.max(v, 0)).replace(/,/g, '');
    } else ui.expr += key;
    if (ui.expr.length > 40) ui.expr = ui.expr.slice(-40);
    ui.draft.amountCents = C.yuanToCents(ui.expr || '0');
    render();
  }

  function saveBook() {
    var f = ui.form.book;
    if (!f || !f.name) { toast('请输入账本名称'); return; }
    var uid = C.currentUserId();
    if (f.id) {
      var b = C.findById(uid, 'books', f.id);
      if (b) { b.name = f.name; b.icon = f.icon || '账'; b.color = f.color; b.updatedAt = Date.now(); }
    } else {
      C.db(uid).books.push({ id: C.uid('book'), name: f.name, icon: f.icon || '账', color: f.color || '#FFB742', archived: false, sort: 99, createdAt: Date.now(), updatedAt: Date.now() });
    }
    C.save(); toast('账本已保存'); sheetBooks(); render();
  }

  function saveAccount() {
    var f = ui.form.account;
    if (!f || !f.name) { toast('请输入账户名称'); return; }
    var initial = C.yuanToCents(f.initial || '0');
    if (!isFinite(initial)) { toast('初始余额格式不正确'); return; }
    var uid = C.currentUserId();
    if (f.id) {
      var a = C.findById(uid, 'accounts', f.id);
      if (a) { a.name = f.name; a.type = f.type; a.initialCents = initial; a.sort = Number(f.sort) || 1; a.note = f.note; a.updatedAt = Date.now(); }
    } else {
      C.db(uid).accounts.push({ id: C.uid('acc'), name: f.name, type: f.type, initialCents: initial, sort: Number(f.sort) || 9, note: f.note, hidden: false, archived: false, deleted: false, createdAt: Date.now(), updatedAt: Date.now() });
    }
    C.save(); toast('账户已保存'); sheetAccounts(); render();
  }

  function saveCategory() {
    var f = ui.form.category;
    if (!f || !f.name) { toast('请输入分类名称'); return; }
    var uid = C.currentUserId();
    var displayName = f.parentId ? (C.findById(uid, 'categories', f.parentId).name + '·' + f.name) : f.name;
    if (f.id) {
      var c = C.findById(uid, 'categories', f.id);
      if (c) { c.name = displayName; c.shortName = f.parentId ? f.name : null; c.icon = f.icon || f.name.slice(0, 1); c.color = f.color; c.updatedAt = Date.now(); }
    } else {
      C.db(uid).categories.push({
        id: C.uid('cat'), type: f.type, name: displayName, shortName: f.parentId ? f.name : null,
        icon: f.icon || f.name.slice(0, 1), color: f.color, parentId: f.parentId || null,
        sort: 99, system: false, deleted: false, createdAt: Date.now(), updatedAt: Date.now()
      });
    }
    C.save(); toast('分类已保存'); sheetCategories(); render();
  }

  function saveRecurring() {
    var f = ui.form.rec;
    var cents = C.yuanToCents(f.amount || '0');
    if (!isFinite(cents) || cents <= 0) { toast('请输入有效金额'); return; }
    var next = new Date((f.next || C.dayKey(Date.now())) + 'T09:00:00').getTime();
    if (!isFinite(next)) { toast('日期格式不正确'); return; }
    C.db().recurring.push({
      id: C.uid('rec'), type: f.type, amountCents: cents, categoryId: f.categoryId,
      accountId: f.accountId, toAccountId: null, cycle: f.cycle, nextAt: next,
      bookId: C.activeBookId(null), enabled: true, note: f.note || '', tags: [],
      createdAt: Date.now(), updatedAt: Date.now()
    });
    C.save(); toast('周期记账已创建'); sheetRecurring(); render();
  }

  function confirmRefund() {
    var f = ui.form.refund;
    var cents = C.yuanToCents(f.amount || '0');
    if (!isFinite(cents) || cents <= 0) { toast('请输入有效退款金额'); return; }
    var r = C.linkRefund(null, f.id, cents, f.note);
    toast(r.message); closeSheet(); render();
  }

  function saveSaving() {
    var f = ui.form.saving;
    if (!f.name) { toast('请输入计划名称'); return; }
    var target = C.yuanToCents(f.target || '0');
    if (!isFinite(target) || target <= 0) { toast('请输入有效目标金额'); return; }
    C.db().savings.push({
      id: C.uid('sav'), name: f.name, targetCents: target, icon: f.icon || '存',
      color: '#2EB872', archived: false, deleted: false, createdAt: Date.now(), updatedAt: Date.now()
    });
    C.save(); toast('存钱计划已创建'); sheetSavings();
  }

  function confirmSaveMoney() {
    var f = ui.form.saveMoney;
    var cents = C.yuanToCents(f.amount || '0');
    if (!isFinite(cents) || cents <= 0) { toast('请输入有效金额'); return; }
    var r = C.addSavingRecord(null, f.id, f.type, cents, f.note);
    toast(r.message); sheetSavings();
  }

  function cycleTheme() {
    var cur = C.db().settings.theme || 'light';
    var next = cur === 'light' ? 'dark' : (cur === 'dark' ? 'auto' : 'light');
    C.db().settings.theme = next;
    C.save();
    C.applyTheme(next);
    toast('主题：' + (next === 'light' ? '浅色' : (next === 'dark' ? '深色' : '跟随系统')));
    render();
  }

  function saveLock() {
    var code = ui.form.lockCode || '';
    var confirm = ui.form.lockConfirm || '';
    ui.form.lockError = '';
    if (code && !/^\d{4}$/.test(code)) { ui.form.lockError = '密码需为 4 位数字'; sheetLock(); return; }
    if (code && code !== confirm) { ui.form.lockError = '两次输入不一致'; sheetLock(); return; }
    C.setLock(code);
    toast(code ? '密码已设置' : '密码已关闭');
    sheetSettings();
  }

  function lockKey(key) {
    if (key === 'del') { ui.lockInput = ui.lockInput.slice(0, -1); render(); return; }
    if (key === 'ok') { tryUnlock(); return; }
    if (ui.lockInput.length >= 4) return;
    ui.lockInput += key;
    if (ui.lockInput.length === 4) { setTimeout(tryUnlock, 120); }
    render();
  }

  function tryUnlock() {
    if (C.checkLock(ui.lockInput)) {
      ui.locked = false;
      ui.lockInput = '';
      ui.form.lockError = '';
      try { sessionStorage.setItem('qingjizhang_unlocked', '1'); } catch (e) {}
      render();
    } else {
      ui.form.lockError = '密码不正确';
      ui.lockInput = '';
      render();
    }
  }

  function exportCSV() {
    var csv = C.exportCSV(null);
    var blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    downloadBlob(blob, '钱途无量账单_' + C.dayKey(Date.now()) + '.csv');
    toast('CSV 已导出');
  }

  function exportBackup() {
    var json = C.exportBackup();
    var blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    downloadBlob(blob, '钱途无量完整备份_' + C.dayKey(Date.now()) + '.json');
    toast('备份已导出');
  }

  function downloadBlob(blob, filename) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  function doPreviewImport() {
    var text = ui.form.importText || '';
    if (!text.trim()) { toast('请先粘贴账单内容或选择文件'); return; }
    var source = ui.form.importSource || 'auto';
    var result = C.parseBillText(text, source);
    if (!result.rows.length) { toast(result.message || '未识别到账单数据'); return; }
    ui.form.importPreview = result;
    sheetImport();
  }

  function confirmImport() {
    var preview = ui.form.importPreview;
    if (!preview || !preview.rows.length) { toast('请先点「解析预览」'); return; }
    var r = C.importBillRows(null, preview.rows, {
      autoCategory: ui.form.autoClassify !== false,
      bookId: C.activeBookId(null)
    });
    toast(r.message);
    ui.form.importPreview = null;
    ui.form.importText = '';
    closeSheet();
    ui.month = C.monthKey(Date.now());
    render();
  }

  /* ---------- 输入 / 文件 ---------- */
  var searchTimer = null;
  document.addEventListener('input', function (e) {
    var el = e.target;
    var formField = el.getAttribute && el.getAttribute('data-form-field');
    var filterField = el.getAttribute && el.getAttribute('data-filter-field');
    var draftField = el.getAttribute && el.getAttribute('data-draft-field');
    var budgetCat = el.getAttribute && el.getAttribute('data-budget-cat');

    if (el.id === 'searchInput') {
      ui.search = el.value;
      clearTimeout(searchTimer);
      searchTimer = setTimeout(function () {
        render();
        var again = document.getElementById('searchInput');
        if (again) { again.focus(); again.setSelectionRange(again.value.length, again.value.length); }
      }, 280);
      return;
    }
    if (formField) { ui.form[formField] = el.value; return; }
    if (filterField) { ui.filters[filterField] = el.value; return; }
    if (draftField) {
      var v = el.value;
      if (draftField === 'occurredAt') v = new Date(v.replace(' ', 'T')).getTime() || Date.now();
      if (draftField === 'exchangeRate') v = parseFloat(v) || 1;
      ui.draft[draftField] = v;
      if (draftField === 'occurredAt') refreshDateHint();
      /* 备注输入时局部刷新智能分类提示，不整页重渲染以免丢失焦点 */
      if (draftField === 'note') {
        var holder = document.getElementById('smartCatHolder');
        if (holder) holder.innerHTML = smartCategoryHintHTML(ui.draft);
      }
      return;
    }
    if (budgetCat) {
      var cents = C.yuanToCents(el.value || '0');
      if (!isFinite(cents) || cents < 0) return;
      var b = C.budgetForMonth(null, ui.month);
      b.categories[budgetCat] = cents;
      C.setBudget(null, ui.month, b.totalCents, b.categories);
      return;
    }
  });

  document.addEventListener('change', function (e) {
    var el = e.target;
    var formField = el.getAttribute && el.getAttribute('data-form-field');
    var filterField = el.getAttribute && el.getAttribute('data-filter-field');
    var draftField = el.getAttribute && el.getAttribute('data-draft-field');

    if (formField) { ui.form[formField] = el.value; return; }
    if (filterField) { ui.filters[filterField] = el.value; render(); return; }
    if (draftField) {
      var v = el.value;
      if (draftField === 'occurredAt') v = new Date(v.replace(' ', 'T')).getTime() || Date.now();
      if (draftField === 'exchangeRate') v = parseFloat(v) || 1;
      ui.draft[draftField] = v;
      if (draftField === 'occurredAt') refreshDateHint();
      if (draftField === 'currency') render();
      return;
    }
    if (el.id === 'ocrFile') {
      var of = el.files && el.files[0];
      if (!of) return;
      if (of.size > 8 * 1024 * 1024) { toast('截图请小于 8MB'); return; }
      var ord = new FileReader();
      ord.onload = function () {
        ui.form.ocrImage = String(ord.result);
        ui.form.ocrStatus = 'idle';
        ui.form.ocrText = '';
        ui.form.ocrResult = null;
        ui.form.ocrError = '';
        ui.form.ocrProgress = '';
        sheetOcr();
      };
      ord.readAsDataURL(of);
      return;
    }
    if (el.id === 'attachmentInput') {
      var file = el.files && el.files[0];
      if (!file) return;
      if (file.size > 1024 * 1024) { toast('图片请小于 1MB'); return; }
      var reader = new FileReader();
      reader.onload = function () { ui.draft.attachment = String(reader.result); toast('图片已添加'); render(); };
      reader.readAsDataURL(file);
    }
    if (el.id === 'importFile') {
      var f2 = el.files && el.files[0];
      if (!f2) return;
      var rd = new FileReader();
      rd.onload = function () {
        var buf = rd.result;
        var text = '';
        /* 编码探测：UTF-8 解码出现大量替换字符时，改用 GBK（支付宝导出常见） */
        try {
          text = new TextDecoder('utf-8', { fatal: true }).decode(buf);
        } catch (e) {
          try { text = new TextDecoder('gbk').decode(buf); }
          catch (e2) { text = new TextDecoder('utf-8').decode(buf); }
        }
        if (!text) text = new TextDecoder('utf-8').decode(buf);
        ui.form.importText = text;
        ui.form.importPreview = null;
        var guessed = C.detectBillFormat(text);
        ui.form.importSource = guessed;
        sheetImport();
        toast('已读取：' + (guessed === 'wechat' ? '微信账单' : (guessed === 'alipay' ? '支付宝账单' : '通用 CSV')) + '，点解析预览');
      };
      rd.readAsArrayBuffer(f2);
    }
    if (el.id === 'backupFile') {
      var f3 = el.files && el.files[0];
      if (!f3) return;
      var rd3 = new FileReader();
      rd3.onload = function () {
        confirmDo('恢复备份会覆盖当前全部数据，确定继续吗？', function () {
          var r = C.importBackup(String(rd3.result));
          toast(r.message);
          if (r.ok) { C.applyTheme(C.db().settings.theme); ui.tab = 'list'; render(); }
        });
      };
      rd3.readAsText(f3, 'utf-8');
    }
  });

  function updateOnline() {
    var offline = !navigator.onLine;
    offlineBanner.classList.toggle('hidden', !offline);
  }
  window.addEventListener('online', updateOnline);
  window.addEventListener('offline', updateOnline);

  /* ---------- 自动更新 ---------- */
  function swAvailable() {
    return 'serviceWorker' in navigator && !!navigator.serviceWorker;
  }

  function watchUpdates() {
    if (!swAvailable()) return;
    navigator.serviceWorker.ready.then(function (reg) {
      if (reg.update) reg.update().catch(function () {});
      reg.addEventListener('updatefound', function () {
        var nw = reg.installing;
        if (!nw) return;
        nw.addEventListener('statechange', function () {
          if (nw.state === 'installed' && navigator.serviceWorker.controller) {
            toast('发现新版本，正在更新…');
            setTimeout(function () { window.location.reload(); }, 900);
          }
        });
      });
    }).catch(function () {});
    var visibleReload = false;
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState !== 'visible') { visibleReload = false; return; }
      if (visibleReload) return;
      visibleReload = true;
      if (navigator.serviceWorker.controller) {
        navigator.serviceWorker.controller.postMessage({ type: 'CHECK_UPDATE' });
      }
    });
  }

  function init() {
    C.setBookScope(C.activeBookId(null));
    C.applyTheme(C.db().settings.theme);
    resetDraft('expense');
    C.materializeRecurring(null);
    updateOnline();

    if (C.db().settings.lockEnabled) {
      var unlocked = false;
      try { unlocked = sessionStorage.getItem('qingjizhang_unlocked') === '1'; } catch (e) {}
      ui.locked = !unlocked;
    }

    setTimeout(function () {
      loading.classList.add('hidden');
      app.classList.remove('hidden');
      render();
    }, 280);

    if (swAvailable() && location.protocol !== 'file:') {
      navigator.serviceWorker.register('./sw.js').catch(function () {});
      watchUpdates();
    }
  }

  window.addEventListener('popstate', function () {
    if (ui.tab === 'add') {
      ui.addHistoryPushed = false;
      ui.editingId = null;
      resetDraft(ui.addMode);
      ui.tab = 'list';
      render();
    }
  });

  init();
})();
