/* 轻记账 Pro - 界面与交互 */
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
    listMode: 'calendar'
  };

  function resetDraft(type) {
    var d = C.db();
    ui.addMode = type || 'expense';
    ui.expr = '';
    ui.draft = {
      type: ui.addMode,
      amountCents: 0,
      categoryId: defaultCategoryId(ui.addMode),
      accountId: d.settings.defaultAccountId || (d.accounts[0] && d.accounts[0].id) || null,
      toAccountId: d.accounts[1] && d.accounts[1].id || null,
      occurredAt: Date.now(),
      note: '',
      tags: [],
      attachment: null
    };
  }

  function defaultCategoryId(type) {
    var cats = C.activeList(null, 'categories').filter(function (c) { return c.type === type; });
    var other = cats.filter(function (c) { return c.name === '其他'; })[0];
    return other ? other.id : (cats[0] && cats[0].id) || null;
  }

  function toLocalInput(ts) {
    var d = new Date(ts);
    return d.getFullYear() + '-' + C.pad(d.getMonth() + 1) + '-' + C.pad(d.getDate()) + 'T' + C.pad(d.getHours()) + ':' + C.pad(d.getMinutes());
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

  function renderTopbar() {
    var title = { list: '明细', stats: '统计', add: '记账', budget: '预算', me: '我的' }[ui.tab];
    var right = '';
    if (ui.tab === 'list') right = '<button class="icon-btn" data-action="openSearch" aria-label="搜索">⌕</button>';
    if (ui.tab === 'budget') right = '<button class="icon-btn" data-action="editTotalBudget" aria-label="设置预算">设</button>';
    return '<header class="topbar ' + (ui.tab === 'list' ? '' : 'solid') + '">' +
      '<div class="brand"><span class="brand-mark">轻</span><span>' + title + '</span></div>' +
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
        '<div><span>总收入</span><b class="num">' + C.formatMoney(s.income) + '</b></div>' +
        '<div><span>总支出</span><b class="num">' + C.formatMoney(s.expense) + '</b></div>' +
      '</div>' +
      '<div class="budget-mini">' +
        '<div class="budget-mini-row"><span>预算剩余</span><span class="num">' + (b.total > 0 ? C.formatMoney(b.remain) : '未设置预算') + '</span></div>' +
        '<div class="progress ' + (b.total > 0 ? progressClass(b.percent) : '') + '"><i style="width:' + pct + '%"></i></div>' +
      '</div>' +
    '</div>';
  }

  function filteredTransactions() {
    var uid = C.currentUserId();
    var f = ui.filters;
    var q = ui.search.trim().toLowerCase();
    return C.activeList(uid, 'transactions').filter(function (t) {
      if (C.monthKey(t.occurredAt) !== ui.month) return false;
      if (f.type !== 'all' && t.type !== f.type) return false;
      if (f.category !== 'all' && t.categoryId !== f.category) return false;
      if (f.account !== 'all' && t.accountId !== f.account && t.toAccountId !== f.account) return false;
      if (f.start && t.occurredAt < new Date(f.start + 'T00:00:00').getTime()) return false;
      if (f.end && t.occurredAt > new Date(f.end + 'T23:59:59').getTime()) return false;
      if (q) {
        var cat = t.type === 'transfer' ? '转账' : C.categoryInfo(uid, t.categoryId, t.type).name;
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
    var tags = (t.tags || []).length ? '<span class="tag">' + C.esc(t.tags[0]) + '</span>' : '';
    return '<div class="bill-item" data-id="' + t.id + '">' +
      '<div class="bill-actions"><button class="edit" data-action="editTx" data-id="' + t.id + '">编辑</button><button class="del" data-action="deleteTx" data-id="' + t.id + '">删除</button></div>' +
      '<div class="bill-content" data-id="' + t.id + '">' +
        '<div class="cat-icon" style="background:' + info.color + '22;color:' + info.color + '">' + C.esc(info.icon || info.name.slice(0, 1)) + '</div>' +
        '<div class="bill-main"><div class="bill-title">' + C.esc(info.name) + tags + '</div><div class="bill-sub">' + C.esc(sub) + '</div></div>' +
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
    var html = '<div class="card tight"><div class="section-head"><span>日历账单</span><span><button data-action="toggleListMode">列表模式</button></span></div>' +
      '<div class="calendar list-calendar">' + ['一', '二', '三', '四', '五', '六', '日'].map(function (w) { return '<div class="cal-week">' + w + '</div>'; }).join('');
    for (var b = 0; b < first; b++) html += '<div class="cal-cell other"></div>';
    for (var d = 1; d <= days; d++) {
      var key = year + '-' + C.pad(month) + '-' + C.pad(d);
      var v = daily[key] || { expense: 0, income: 0 };
      var cls = v.expense > 0 ? 'expense' : (v.income > 0 ? 'income' : '');
      var selected = key === ui.selectedDay ? ' selected' : '';
      var today = C.dayKey(Date.now()) === key ? ' today' : '';
      var text = v.expense ? '-' + C.centsToYuan(v.expense) : (v.income ? '+' + C.centsToYuan(v.income) : '');
      html += '<div class="cal-cell ' + cls + selected + today + '" data-action="selectDay" data-date="' + key + '">' +
        '<b>' + d + '</b><span>' + text + '</span></div>';
    }
    html += '</div><div class="cal-legend"><span><i class="legend-dot expense"></i>有支出</span><span><i class="legend-dot income"></i>有收入</span><span><i class="legend-dot selected"></i>已选日期</span></div></div>';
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
    var cats = C.activeList(uid, 'categories');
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
      '<line x1="16" y1="' + base + '" x2="306" y2="' + base + '" stroke="#EDF0F5"></line>';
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
        if (series.length <= 12) svg += '<text x="' + (x + bw / 2).toFixed(1) + '" y="160" text-anchor="middle" font-size="9" fill="#86909C">' + series[i].label + '</text>';
      }
    } else {
      var pts = series.map(function (s, i) {
        return (20 + i * step).toFixed(1) + ',' + (base - (s[field] / max) * span).toFixed(1);
      }).join(' ');
      svg += '<polyline points="' + pts + '" fill="none" stroke="' + color + '" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"></polyline>';
      for (var j = 0; j < series.length; j++) {
        var py = base - (series[j][field] / max) * span;
        svg += '<circle cx="' + (20 + j * step).toFixed(1) + '" cy="' + py.toFixed(1) + '" r="3" fill="' + color + '"></circle>';
        if (series.length <= 12) svg += '<text x="' + (20 + j * step).toFixed(1) + '" y="160" text-anchor="middle" font-size="9" fill="#86909C">' + series[j].label + '</text>';
      }
    }
    svg += '</svg>';
    return svg;
  }

  function donutSvg(cats, total) {
    var r = 52, cx = 90, cy = 90, circ = 2 * Math.PI * r;
    var svg = '<svg viewBox="0 0 180 180" role="img" aria-label="支出分类占比">' +
      '<circle cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="none" stroke="#F1F3F8" stroke-width="20"></circle>';
    var offset = 0;
    for (var i = 0; i < cats.length; i++) {
      var len = total > 0 ? cats[i].value / total * circ : 0;
      if (len <= 0) continue;
      svg += '<circle cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="none" stroke="' + cats[i].info.color + '" stroke-width="20" ' +
        'stroke-dasharray="' + len.toFixed(2) + ' ' + (circ - len).toFixed(2) + '" stroke-dashoffset="' + (-offset).toFixed(2) + '" transform="rotate(-90 ' + cx + ' ' + cy + ')"></circle>';
      offset += len;
    }
    svg += '<text x="' + cx + '" y="84" text-anchor="middle" font-size="10" fill="#86909C">总支出</text>' +
      '<text x="' + cx + '" y="104" text-anchor="middle" font-size="15" font-weight="700" fill="#1D2129">' + C.centsToYuan(total) + '</text></svg>';
    return svg;
  }

  function barCatsSvg(cats) {
    var max = cats.length ? cats[0].value : 1;
    var svg = '<svg viewBox="0 0 320 150" role="img" aria-label="支出分类条形图">';
    for (var i = 0; i < cats.length && i < 7; i++) {
      var c = cats[i], w = c.value / max * 210;
      var y = 12 + i * 19;
      svg += '<text x="4" y="' + (y + 8) + '" font-size="10" fill="#86909C">' + C.esc(c.info.name.slice(0, 4)) + '</text>' +
        '<rect x="62" y="' + y + '" width="' + w.toFixed(1) + '" height="11" rx="5" fill="' + c.info.color + '" opacity=".9"></rect>' +
        '<text x="278" y="' + (y + 9) + '" font-size="9" fill="#86909C">' + C.centsToYuan(c.value) + '</text>';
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
      var v = daily[key] || { expense: 0, income: 0 };
      var cls = '';
      if (dailyLimit > 0 && v.expense > dailyLimit) cls = 'expense';
      else if (v.income > 0) cls = 'income';
      else if (v.expense > 0) cls = 'expense';
      html += '<div class="cal-cell ' + cls + (C.dayKey(Date.now()) === key ? ' today' : '') + '" data-action="dayDetail" data-date="' + key + '">' +
        '<b>' + d + '</b><span>' + (v.expense ? '-' + C.centsToYuan(v.expense) : (v.income ? '+' + C.centsToYuan(v.income) : '')) + '</span></div>';
    }
    html += '</div>';
    return html;
  }

  function renderAdd() {
    var d = ui.draft;
    if (!d) { resetDraft('expense'); d = ui.draft; }
    var uid = C.currentUserId();
    var cats = C.activeList(uid, 'categories').filter(function (c) { return c.type === d.type; });
    var accounts = C.activeList(uid, 'accounts');
    var cents = C.yuanToCents(ui.expr || '0');
    var display = isFinite(cents) && cents >= 0 ? C.centsToYuan(cents) : '0.00';
    var placeholder = !ui.expr ? ' placeholder' : '';

    var html = '<div class="segment">' +
      '<button class="' + (d.type === 'expense' ? 'active expense' : '') + '" data-action="addType" data-type="expense">支出</button>' +
      '<button class="' + (d.type === 'income' ? 'active income' : '') + '" data-action="addType" data-type="income">收入</button>' +
      '<button class="' + (d.type === 'transfer' ? 'active transfer' : '') + '" data-action="addType" data-type="transfer">转账</button>' +
    '</div>';

    html += '<div class="card">' +
      '<div class="amount-display"><span class="sign">¥</span><span class="value num ' + placeholder + '">' + display + '</span></div>' +
      '<div class="calc-hint">' + (ui.expr ? C.esc(ui.expr) + ' = ' + display : '支持 + - × ÷ 实时计算') + '</div>' +
      keypadHTML() +
    '</div>';

    if (d.type !== 'transfer') {
      html += '<div class="card"><div class="section-head"><span>选择分类</span><span><button data-action="manageCats">管理 ›</button></span></div><div class="cat-grid">';
      for (var i = 0; i < cats.length; i++) {
        var c = cats[i], active = c.id === d.categoryId;
        html += '<button class="cat-cell ' + (active ? 'active' : '') + '" data-action="pickCat" data-id="' + c.id + '">' +
          '<span class="cat-dot" style="background:' + (active ? c.color : '#F5F7FB') + ';color:' + (active ? '#fff' : c.color) + '">' + C.esc(c.icon || c.name.slice(0, 1)) + '</span>' + C.esc(c.name) + '</button>';
      }
      html += '</div></div>';
    } else {
      html += '<div class="card">' +
        '<div class="form-row"><label>转出账户</label><select data-draft-field="accountId">' + accounts.map(function (a) { return opt(a.id, a.name, d.accountId); }).join('') + '</select></div>' +
        '<div class="form-row"><label>转入账户</label><select data-draft-field="toAccountId">' + accounts.map(function (a) { return opt(a.id, a.name, d.toAccountId); }).join('') + '</select></div>' +
      '</div>';
    }

    html += '<div class="card">' +
      (d.type !== 'transfer' ? '<div class="form-row"><label>账户</label><select data-draft-field="accountId">' + accounts.map(function (a) { return opt(a.id, a.name, d.accountId); }).join('') + '</select></div>' : '') +
      '<div class="form-row"><label>日期时间</label><input type="datetime-local" data-draft-field="occurredAt" value="' + toLocalInput(d.occurredAt) + '"></div>' +
      '<div class="form-row"><label>备注</label><input type="text" maxlength="50" data-draft-field="note" placeholder="选填，最多50字" value="' + C.esc(d.note) + '"></div>' +
      '<div class="field-label" style="margin-top:14px">标签（可多选）</div><div class="tag-pills">' +
        TAGS.map(function (tag) { return '<button class="tag-pill ' + (d.tags.indexOf(tag) >= 0 ? 'active' : '') + '" data-action="toggleTag" data-tag="' + tag + '">' + tag + '</button>'; }).join('') +
      '</div>' +
      '<div class="form-row" style="margin-top:6px"><label>图片附件</label><button data-action="pickAttachment" style="font-size:12px;color:var(--brand)">' + (d.attachment ? '已添加，点击更换' : '添加图片') + '</button><input type="file" id="attachmentInput" accept="image/*" style="display:none"></div>' +
      (d.attachment ? '<img src="' + d.attachment + '" style="width:72px;height:72px;object-fit:cover;border-radius:10px;margin-top:8px">' : '') +
    '</div>';

    html += '<div class="save-row">' +
      '<button class="primary-btn" data-action="saveTx" ' + (cents > 0 ? '' : 'disabled') + '>' + (ui.editingId ? '保存修改' : '保存记账') + '</button>' +
      (ui.editingId ? '<button class="danger-btn" data-action="deleteTx" data-id="' + ui.editingId + '">删除</button>' : '') +
    '</div>';
    return html;
  }

  function keypadHTML() {
    var keys = [['C', 'C'], ['(', '('], [')', ')'], ['DEL', '⌫'],
      ['7', '7'], ['8', '8'], ['9', '9'], ['/', '÷'],
      ['4', '4'], ['5', '5'], ['6', '6'], ['*', '×'],
      ['1', '1'], ['2', '2'], ['3', '3'], ['-', '-'],
      ['0', '0'], ['.', '.'], ['=', '='], ['+', '+']];
    var html = '<div class="keypad">';
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i][0], label = keys[i][1];
      var cls = k === 'C' || k === 'DEL' || k === '=' ? 'fn' : (/[+\-*/()]/.test(k) ? 'op' : '');
      html += '<button class="' + cls + '" data-action="key" data-key="' + k + '">' + label + '</button>';
    }
    html += '</div>';
    return html;
  }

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
      C.activeList(uid, 'categories').filter(function (c) { return c.type === 'expense'; }).map(function (c) { return opt(c.id, c.name, ''); }).join('') +
      '</select></div><button class="ghost-btn" style="width:100%;margin-top:10px" data-action="addCategoryBudget">添加</button></div>';
    return html;
  }

  function ringSvg(pct, cls) {
    var color = cls === 'over' ? C.COLOR.expense : (cls === 'warn' ? C.COLOR.warn : C.COLOR.income);
    var r = 46, circ = 2 * Math.PI * r, len = pct * circ;
    return '<svg viewBox="0 0 120 120" style="width:120px;height:120px;flex:none">' +
      '<circle cx="60" cy="60" r="' + r + '" fill="none" stroke="#F1F3F8" stroke-width="12"></circle>' +
      '<circle cx="60" cy="60" r="' + r + '" fill="none" stroke="' + color + '" stroke-width="12" stroke-linecap="round" stroke-dasharray="' + len.toFixed(2) + ' ' + (circ - len).toFixed(2) + '" transform="rotate(-90 60 60)"></circle>' +
      '<text x="60" y="65" text-anchor="middle" font-size="22" font-weight="800" fill="#1D2129">' + (pct * 100).toFixed(0) + '%</text></svg>';
  }

  function renderMe() {
    var user = C.currentUser();
    var uid = C.currentUserId();
    var d = C.db();
    var html = '<div class="card">' +
      '<div class="me-head"><div class="me-avatar">' + C.esc(user.nickname ? user.nickname.slice(0, 1) : user.username.slice(0, 1).toUpperCase()) + '</div>' +
      '<div><div class="me-name">' + C.esc(user.nickname || user.username) + '</div>' +
      '<div class="me-sub">' + (user.guest ? '未登录 · 本地数据' : '账号 ' + C.esc(user.username)) + '</div>' +
      '<div class="sync-pill">本地模式 · 云端同步未启用</div></div></div>';
    if (user.guest) {
      html += '<button class="primary-btn" style="width:100%" data-action="openAuth">注册 / 登录</button>' +
        '<div class="notice">未登录时账单仅保存在本机浏览器。登录后可将数据合并到账号，并在云端工具可用时启用同步。</div>';
    } else {
      html += '<div class="save-row"><button class="ghost-btn" data-action="mergeGuest">合并本地游客数据</button><button class="danger-btn" data-action="logout">退出登录</button></div>';
    }
    html += '</div>';

    html += '<div class="card"><div class="section-head"><span>常用功能</span><span>本地版</span></div><div class="grid-menu">' +
      menuItem('accounts', '账户', '账') + menuItem('categories', '分类', '类') + menuItem('recurring', '周期', '周') + menuItem('search', '搜索', '搜') +
      menuItem('export', '导出', '导') + menuItem('sync', '同步', '云') + menuItem('trash', '回收站', '回') + menuItem('settings', '设置', '设') +
    '</div></div>';
    return html;
  }

  function menuItem(action, label, icon) {
    return '<button data-action="' + action + '"><span class="mi">' + icon + '</span><span>' + label + '</span></button>';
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

  function render() {
    var html = '';
    if (ui.tab === 'list') html = renderList();
    else if (ui.tab === 'stats') html = renderStats();
    else if (ui.tab === 'add') html = renderAdd();
    else if (ui.tab === 'budget') html = renderBudget();
    else html = renderMe();
    app.innerHTML = renderTopbar() + '<main class="page">' + html + '</main>' + renderTabbar();
    bindSwipe();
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
        el.addEventListener('touchend', function () { if (!moved) { /* click 处理详情 */ } }, { passive: true });
      })(contents[i]);
    }
  }

  function openDetail(id) {
    var t = C.findById(null, 'transactions', id);
    if (!t) return;
    ui.detailId = id;
    var uid = C.currentUserId();
    var info = t.type === 'transfer' ? { name: '转账', icon: '转', color: C.COLOR.brand } : C.categoryInfo(uid, t.categoryId, t.type);
    var rows = [
      ['类型', t.type === 'expense' ? '支出' : (t.type === 'income' ? '收入' : '转账')],
      ['分类', info.name],
      ['账户', C.accountInfo(uid, t.accountId).name + (t.type === 'transfer' ? ' → ' + C.accountInfo(uid, t.toAccountId).name : '')],
      ['金额', C.formatMoney(t.amountCents)],
      ['发生时间', new Date(t.occurredAt).toLocaleString('zh-CN')],
      ['同步时间', t.syncedAt ? new Date(t.syncedAt).toLocaleString('zh-CN') : '未同步（本地）'],
      ['备注', t.note || '无'],
      ['标签', (t.tags || []).join('、') || '无']
    ];
    var html = '<div class="sheet-title">账单详情</div>';
    for (var i = 0; i < rows.length; i++) html += '<div class="field"><label>' + rows[i][0] + '</label><span>' + C.esc(rows[i][1]) + '</span></div>';
    if (t.attachment) html += '<img src="' + t.attachment + '" style="width:100%;border-radius:12px;margin-top:12px">';
    html += '<div style="display:flex;gap:10px;margin-top:16px"><button class="ghost-btn" style="flex:1" data-action="editTx" data-id="' + id + '">编辑</button>' +
      '<button class="danger-btn" style="flex:1" data-action="deleteTx" data-id="' + id + '">删除</button></div>' +
      '<button class="sheet-btn cancel" style="margin-top:8px" data-action="closeSheet">关闭</button>';
    openSheet(html);
  }

  function saveTransaction() {
    var d = ui.draft;
    var cents = C.yuanToCents(ui.expr || '0');
    if (!isFinite(cents) || cents <= 0) { toast('请输入有效金额'); return; }
    if (d.type === 'transfer' && d.accountId === d.toAccountId) { toast('转出与转入账户不能相同'); return; }
    var occurred = d.occurredAt;
    if (typeof occurred !== 'number' || !isFinite(occurred) || occurred <= 0) {
      occurred = new Date(String(occurred).replace(' ', 'T')).getTime();
    }
    if (!isFinite(occurred) || occurred <= 0) occurred = Date.now();
    var uid = C.currentUserId();
    var now = Date.now();
    var payload = {
      type: d.type,
      amountCents: cents,
      categoryId: d.type === 'transfer' ? null : (d.categoryId || defaultCategoryId(d.type)),
      accountId: d.accountId,
      toAccountId: d.type === 'transfer' ? d.toAccountId : null,
      occurredAt: occurred,
      syncedAt: null,
      synced: false,
      note: d.note || '',
      tags: d.tags || [],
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
      var cat = d.type === 'transfer' ? '转账' : C.categoryInfo(uid, payload.categoryId, d.type).name;
      toast('已记录：' + cat + ' ' + C.formatMoney(cents));
    }
    C.save();
    ui.month = C.monthKey(occurred);
    ui.editingId = null;
    resetDraft(ui.addMode);
    ui.tab = 'list';
    render();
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
    ui.expr = C.centsToYuan(t.amountCents).replace(/,/g, '');
    ui.draft = {
      type: t.type,
      amountCents: t.amountCents,
      categoryId: t.categoryId,
      accountId: t.accountId,
      toAccountId: t.toAccountId,
      occurredAt: t.occurredAt,
      note: t.note || '',
      tags: (t.tags || []).slice(),
      attachment: t.attachment || null
    };
    ui.tab = 'add';
    closeSheet();
    render();
  }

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

  function sheetAccounts() {
    var accounts = C.activeList(null, 'accounts');
    var html = '<div class="sheet-title">账户管理</div>';
    for (var i = 0; i < accounts.length; i++) {
      var a = accounts[i], bal = C.accountBalance(null, a.id);
      html += '<div class="field"><label>' + C.esc(a.name) + ' · ' + C.esc(a.note || a.type) + '</label><span class="num">' + C.formatMoney(bal) + '</span></div>';
    }
    html += '<div style="display:flex;gap:10px;margin-top:14px"><button class="primary-btn" style="flex:1" data-action="editAccount" data-id="">新增账户</button></div>';
    html += '<div class="sheet-title" style="text-align:left;margin-top:18px">点击账户可编辑</div>';
    for (var j = 0; j < accounts.length; j++) {
      html += '<button class="sheet-btn" data-action="editAccount" data-id="' + accounts[j].id + '">编辑 ' + C.esc(accounts[j].name) + '</button>';
    }
    html += '<button class="sheet-btn cancel" data-action="closeSheet">关闭</button>';
    openSheet(html, true);
  }

  function sheetEditAccount(id) {
    var a = id ? C.findById(null, 'accounts', id) : { name: '', type: 'cash', initialCents: 0, sort: 9, note: '' };
    ui.form.account = { id: id, name: a.name, type: a.type, initial: C.centsToYuan(a.initialCents), sort: a.sort, note: a.note || '' };
    var html = '<div class="sheet-title">' + (id ? '编辑账户' : '新增账户') + '</div>' +
      '<div class="field"><label>名称</label><input data-form-field="accName" value="' + C.esc(ui.form.account.name) + '"></div>' +
      '<div class="field"><label>类型</label><select data-form-field="accType">' + ACCOUNT_TYPES.map(function (t) { return opt(t.key, t.name, ui.form.account.type); }).join('') + '</select></div>' +
      '<div class="field"><label>初始余额</label><input data-form-field="accInitial" value="' + C.esc(ui.form.account.initial) + '"></div>' +
      '<div class="field"><label>排序</label><input type="number" data-form-field="accSort" value="' + ui.form.account.sort + '"></div>' +
      '<div class="field"><label>备注</label><input data-form-field="accNote" value="' + C.esc(ui.form.account.note) + '"></div>' +
      '<button class="primary-btn" style="width:100%;margin-top:14px" data-action="saveAccount">保存</button>';
    if (id) html += '<button class="danger-btn" style="width:100%;margin-top:8px" data-action="deleteAccount" data-id="' + id + '">删除账户</button>';
    html += '<button class="sheet-btn cancel" style="margin-top:8px" data-action="sheetAccounts">返回</button>';
    openSheet(html, true);
  }

  function sheetCategories() {
    var cats = C.activeList(null, 'categories');
    var html = '<div class="sheet-title">分类管理</div>';
    ['expense', 'income'].forEach(function (type) {
      html += '<div class="section-head"><span>' + (type === 'expense' ? '支出分类' : '收入分类') + '</span><span><button data-action="editCategory" data-id="" data-type="' + type + '">新增</button></span></div>';
      cats.filter(function (c) { return c.type === type; }).forEach(function (c) {
        html += '<div class="field"><label><span class="rank-dot" style="display:inline-block;background:' + c.color + ';margin-right:7px"></span>' + C.esc(c.name) + (c.system ? ' · 预置' : '') + '</label>' +
          '<button data-action="editCategory" data-id="' + c.id + '">编辑</button></div>';
      });
    });
    html += '<button class="sheet-btn cancel" data-action="closeSheet">关闭</button>';
    openSheet(html, true);
  }

  function sheetEditCategory(id, type) {
    var c = id ? C.findById(null, 'categories', id) : { name: '', icon: '新', color: '#FF9F0A', type: type || 'expense', system: false, sort: 99 };
    ui.form.category = { id: id, name: c.name, icon: c.icon, color: c.color, type: c.type, system: !!c.system };
    var html = '<div class="sheet-title">' + (id ? '编辑分类' : '新增分类') + '</div>' +
      '<div class="field"><label>名称</label><input data-form-field="catName" value="' + C.esc(c.name) + '"></div>' +
      '<div class="field"><label>图标文字</label><input maxlength="2" data-form-field="catIcon" value="' + C.esc(c.icon) + '"></div>' +
      '<div class="field"><label>颜色</label><input type="color" data-form-field="catColor" value="' + c.color + '"></div>' +
      '<button class="primary-btn" style="width:100%;margin-top:14px" data-action="saveCategory">保存</button>';
    if (id && !(c.system && c.name === '其他')) html += '<button class="danger-btn" style="width:100%;margin-top:8px" data-action="deleteCategory" data-id="' + id + '">删除并转移账单到「其他」</button>';
    html += '<button class="sheet-btn cancel" style="margin-top:8px" data-action="sheetCategories">返回</button>';
    openSheet(html, true);
  }

  function sheetRecurring() {
    var list = C.activeList(null, 'recurring');
    var html = '<div class="sheet-title">周期记账</div>';
    if (!list.length) html += '<div class="empty" style="padding:18px"><p>还没有周期记账规则</p></div>';
    for (var i = 0; i < list.length; i++) {
      var r = list[i];
      html += '<div class="field"><label>' + C.esc(r.type === 'transfer' ? '转账' : C.categoryInfo(null, r.categoryId, r.type).name) + ' ' + C.formatMoney(r.amountCents) + ' · ' + r.cycle + '</label>' +
        '<button data-action="toggleRecurring" data-id="' + r.id + '">' + (r.enabled ? '停用' : '启用') + '</button></div>';
    }
    html += '<button class="primary-btn" style="width:100%;margin-top:14px" data-action="editRecurring">新增周期记账</button>' +
      '<button class="sheet-btn cancel" style="margin-top:8px" data-action="closeSheet">关闭</button>';
    openSheet(html, true);
  }

  function sheetEditRecurring() {
    var uid = C.currentUserId();
    var cats = C.activeList(uid, 'categories').filter(function (c) { return c.type === 'expense'; });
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
      '<div class="field"><label>币种</label><span>CNY 人民币（固定）</span></div>' +
      '<div class="field"><label>默认账户</label><select data-form-field="defAccount">' + accounts.map(function (a) { return opt(a.id, a.name, s.defaultAccountId); }).join('') + '</select></div>' +
      '<div class="field"><label>提醒时间</label><input type="time" data-form-field="reminder" value="' + C.esc(s.reminderTime || '20:00') + '"></div>' +
      '<div class="field"><label>手势密码</label><span>P1 暂未实现</span></div>' +
      '<button class="danger-btn" style="width:100%;margin-top:14px" data-action="clearData">清除本机全部数据</button>' +
      '<button class="sheet-btn cancel" style="margin-top:8px" data-action="closeSheet">关闭</button>' +
      '<div class="notice">关于：轻记账 Pro 本地版 v2.0。数据仅存于本机浏览器，清除浏览器数据将不可恢复。</div>';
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
    var list = C.activeList(uid, 'transactions').filter(function (t) { return C.dayKey(t.occurredAt) === date; }).sort(function (a, b) { return b.occurredAt - a.occurredAt; });
    var html = '<div class="sheet-title">' + date + ' 流水</div>';
    if (!list.length) html += '<div class="empty" style="padding:18px"><p>当日暂无账单</p></div>';
    for (var i = 0; i < list.length; i++) {
      var t = list[i], info = t.type === 'transfer' ? { name: '转账', color: C.COLOR.brand } : C.categoryInfo(uid, t.categoryId, t.type);
      html += '<div class="field"><label><span class="rank-dot" style="display:inline-block;background:' + info.color + ';margin-right:7px"></span>' + C.esc(info.name) + '</label><span class="num">' + C.formatMoney(t.amountCents) + '</span></div>';
    }
    html += '<button class="sheet-btn cancel" data-action="closeSheet">关闭</button>';
    openSheet(html, true);
  }

  /* 事件处理 */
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
      if (tab === 'add' && ui.tab !== 'add' && !ui.editingId) resetDraft(ui.addMode);
      ui.tab = tab; ui.swipeOpenId = null; render(); return;
    }
    if (a === 'goAdd') { resetDraft('expense'); ui.tab = 'add'; render(); return; }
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
    if (a === 'key') { pressKey(el.getAttribute('data-key')); return; }
    if (a === 'pickCat') { ui.draft.categoryId = id; render(); return; }
    if (a === 'manageCats') { sheetCategories(); return; }
    if (a === 'toggleTag') {
      var tag = el.getAttribute('data-tag'), arr = ui.draft.tags;
      var idx = arr.indexOf(tag);
      if (idx >= 0) arr.splice(idx, 1); else arr.push(tag);
      render(); return;
    }
    if (a === 'pickAttachment') { document.getElementById('attachmentInput').click(); return; }
    if (a === 'saveTx') { saveTransaction(); return; }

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

    if (a === 'accounts') { sheetAccounts(); return; }
    if (a === 'categories') { sheetCategories(); return; }
    if (a === 'recurring') { sheetRecurring(); return; }
    if (a === 'search') { ui.tab = 'list'; render(); setTimeout(function () { var i = document.getElementById('searchInput'); if (i) i.focus(); }, 0); return; }
    if (a === 'export') { exportCSV(); return; }
    if (a === 'sync') { toast('本地版本未启用云端同步'); return; }
    if (a === 'trash') { sheetTrash(); return; }
    if (a === 'settings') { sheetSettings(); return; }

    if (a === 'editAccount') { sheetEditAccount(id); return; }
    if (a === 'saveAccount') { saveAccount(); return; }
    if (a === 'deleteAccount') {
      confirmDo('删除账户后，相关账单将显示为「未指定账户」，确定吗？', function () {
        C.softDelete(null, 'accounts', id); toast('账户已删除'); sheetAccounts(); render();
      }); return;
    }
    if (a === 'editCategory') { sheetEditCategory(id, el.getAttribute('data-type')); return; }
    if (a === 'saveCategory') { saveCategory(); return; }
    if (a === 'deleteCategory') {
      confirmDo('删除该分类？相关账单将转移到「其他」。', function () {
        var other = C.activeList(null, 'categories').filter(function (c) { return c.type === C.findById(null, 'categories', id).type && c.name === '其他'; })[0];
        var list = C.activeList(null, 'transactions');
        for (var i = 0; i < list.length; i++) if (list[i].categoryId === id) list[i].categoryId = other ? other.id : defaultCategoryId(list[i].type);
        C.softDelete(null, 'categories', id);
        toast('分类已删除，账单已转移'); sheetCategories(); render();
      }); return;
    }
    if (a === 'editRecurring') { sheetEditRecurring(); return; }
    if (a === 'saveRecurring') { saveRecurring(); return; }
    if (a === 'toggleRecurring') { var r = C.findById(null, 'recurring', id); if (r) { r.enabled = !r.enabled; C.save(); toast(r.enabled ? '已启用' : '已停用'); sheetRecurring(); } return; }
    if (a === 'restoreTrash') { C.restoreFromTrash(null, id); toast('已恢复'); sheetTrash(); render(); return; }
    if (a === 'purgeTrash') { confirmDo('彻底删除后不可恢复，确定吗？', function () { C.purgeTrash(null, id); toast('已彻底删除'); sheetTrash(); }); return; }
    if (a === 'saveTotalBudget') {
      var val = parseFloat((ui.form.totalBudget || '0').replace(/,/g, ''));
      if (!isFinite(val) || val < 0) { toast('请输入有效金额'); return; }
      C.setBudget(null, ui.month, Math.round(val * 100), C.budgetForMonth(null, ui.month).categories);
      closeSheet(); toast('预算已保存'); render(); return;
    }
    if (a === 'saveAccount') { saveAccount(); return; }
    if (a === 'saveCategory') { saveCategory(); return; }
    if (a === 'saveRecurring') { saveRecurring(); return; }
    if (a === 'sheetAccounts') { sheetAccounts(); return; }
    if (a === 'sheetCategories') { sheetCategories(); return; }
    if (a === 'sheetRecurring') { sheetRecurring(); return; }
    if (a === 'clearData') {
      confirmDo('将清除本机全部账号与账单，且不可恢复。确定吗？', function () {
        localStorage.removeItem(C.STORAGE_KEY);
        C.load(); resetDraft('expense'); ui.tab = 'list'; ui.month = C.monthKey(Date.now());
        closeSheet(); toast('本机数据已清除'); render();
      }); return;
    }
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
    if (key === 'C') ui.expr = '';
    else if (key === 'DEL') ui.expr = ui.expr.slice(0, -1);
    else if (key === '=') {
      var v = C.yuanToCents(ui.expr || '0');
      if (isFinite(v)) ui.expr = C.centsToYuan(Math.max(v, 0)).replace(/,/g, '');
    } else {
      var map = { '*': '*', '/': '/' };
      ui.expr += map[key] || key;
    }
    if (ui.expr.length > 40) ui.expr = ui.expr.slice(-40);
    ui.draft.amountCents = C.yuanToCents(ui.expr || '0');
    render();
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
      C.db(uid).accounts.push({ id: C.uid('acc'), name: f.name, type: f.type, initialCents: initial, sort: Number(f.sort) || 9, note: f.note, deleted: false, createdAt: Date.now(), updatedAt: Date.now() });
    }
    C.save(); toast('账户已保存'); sheetAccounts(); render();
  }

  function saveCategory() {
    var f = ui.form.category;
    if (!f || !f.name) { toast('请输入分类名称'); return; }
    var uid = C.currentUserId();
    if (f.id) {
      var c = C.findById(uid, 'categories', f.id);
      if (c) { c.name = f.name; c.icon = f.icon || f.name.slice(0, 1); c.color = f.color; c.updatedAt = Date.now(); }
    } else {
      C.db(uid).categories.push({ id: C.uid('cat'), type: f.type, name: f.name, icon: f.icon || f.name.slice(0, 1), color: f.color, sort: 99, system: false, deleted: false, createdAt: Date.now(), updatedAt: Date.now() });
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
      enabled: true, note: f.note || '', tags: [], createdAt: Date.now(), updatedAt: Date.now()
    });
    C.save(); toast('周期记账已创建'); sheetRecurring(); render();
  }

  function exportCSV() {
    var csv = C.exportCSV(null);
    var blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = '轻记账账单_' + C.dayKey(Date.now()) + '.csv';
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    URL.revokeObjectURL(url);
    toast('CSV 已导出');
  }

  var searchTimer = null;
  document.addEventListener('input', function (e) {
    var el = e.target;
    var field = el.getAttribute && el.getAttribute('data-field');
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
      ui.draft[draftField] = v;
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
      ui.draft[draftField] = v;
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
  });

  function updateOnline() {
    var offline = !navigator.onLine;
    offlineBanner.classList.toggle('hidden', !offline);
  }
  window.addEventListener('online', updateOnline);
  window.addEventListener('offline', updateOnline);

  function init() {
    resetDraft('expense');
    C.materializeRecurring(null);
    updateOnline();
    setTimeout(function () {
      loading.classList.add('hidden');
      app.classList.remove('hidden');
      render();
    }, 320);
    if ('serviceWorker' in navigator && location.protocol !== 'file:') {
      navigator.serviceWorker.register('./sw.js').catch(function () {});
    }
  }

  init();
})();
