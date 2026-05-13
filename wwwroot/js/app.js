// ============================================================
// Screw Dashboard V8 - Frontend Logic
// Features: Dark Mode, AI History, Compare, Quick Stats, Multi-Eqpid
// ============================================================

var stationsByPn = {};
var currentPN = '';
var currentEqpid = '';
var currentPage = 1;
var mainChart = null;
var currentChartType = 'ngRate';
var dailyNgCache = null;

// ============================================================
// HISTORY STORAGE (localStorage)
// ============================================================
var HISTORY_KEY = 'screwDashboard_aiHistory';
var MAX_HISTORY = 100;

function getHistory() {
    try {
        var data = localStorage.getItem(HISTORY_KEY);
        return data ? JSON.parse(data) : [];
    } catch (e) { return []; }
}

function saveHistory(history) {
    try {
        localStorage.setItem(HISTORY_KEY, JSON.stringify(history));
    } catch (e) { console.error('Failed to save history:', e); }
}

function addToHistory(entry) {
    var history = getHistory();
    entry.id = 'ai_' + Date.now() + '_' + Math.random().toString(36).substr(2, 6);
    entry.timestamp = new Date().toISOString();
    history.unshift(entry);
    if (history.length > MAX_HISTORY) history = history.slice(0, MAX_HISTORY);
    saveHistory(history);
    updateHistoryBadge();
    showToast('✅ Analysis saved to history', 'success');
    return entry.id;
}

function deleteHistoryItem(id) {
    var history = getHistory();
    history = history.filter(function (h) { return h.id !== id; });
    saveHistory(history);
    updateHistoryBadge();
}

function clearAllHistory() {
    saveHistory([]);
    updateHistoryBadge();
}

function updateHistoryBadge() {
    var count = getHistory().length;
    $('#historyCount').text(count);
}

// ============================================================
// TOAST NOTIFICATIONS
// ============================================================
function showToast(message, type) {
    type = type || 'info';
    var icons = { success: 'check-circle-fill', error: 'exclamation-triangle-fill', info: 'info-circle-fill', warning: 'exclamation-circle-fill' };
    var colors = { success: '#238636', error: '#da3633', info: '#1f6feb', warning: '#d29922' };

    var toastId = 'toast_' + Date.now();
    var html = '<div id="' + toastId + '" class="toast toast-custom show" role="alert" style="border-left: 4px solid ' + colors[type] + ';">' +
        '<div class="toast-body d-flex align-items-center gap-2 py-2 px-3">' +
        '<i class="bi bi-' + icons[type] + '" style="color:' + colors[type] + ';font-size:1.1rem;"></i>' +
        '<span>' + message + '</span>' +
        '</div></div>';

    $('#toastContainer').append(html);
    setTimeout(function () { $('#' + toastId).fadeOut(300, function () { $(this).remove(); }); }, 3000);
}

// ============================================================
// THEME SUPPORT
// ============================================================
function getChartColors() {
    var isDark = document.documentElement.getAttribute('data-bs-theme') === 'dark';
    return {
        gridColor: isDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.1)',
        textColor: isDark ? '#8b949e' : '#666',
        titleColor: isDark ? '#e6edf3' : '#333',
        legendColor: isDark ? '#8b949e' : '#666',
        tooltipBg: isDark ? '#21262d' : 'rgba(0,0,0,0.8)',
        tooltipText: isDark ? '#e6edf3' : '#fff',
        borderColor: isDark ? '#161b22' : '#fff'
    };
}

function updateChartTheme(theme) {
    var colors = getChartColors();
    Chart.defaults.color = colors.textColor;
    Chart.defaults.borderColor = colors.gridColor;
    if (mainChart && currentPN && currentEqpid) {
        loadChart();
    }
}

// ============================================================
// HELPERS
// ============================================================
function getDateFrom() { return $('#dateFrom').val() || ''; }
function getDateTo() { return $('#dateTo').val() || ''; }
function getKeyword() { return $('#keyword').val() || ''; }

function getFilterParams() {
    var params = { pn: currentPN, station: currentEqpid };
    var df = getDateFrom(); if (df) params.dateFrom = df;
    var dt = getDateTo(); if (dt) params.dateTo = dt;
    var kw = getKeyword(); if (kw) params.keyword = kw;
    return params;
}

function getChartFilterParams() {
    var params = { pn: currentPN, station: currentEqpid };
    var df = getDateFrom(); if (df) params.dateFrom = df;
    var dt = getDateTo(); if (dt) params.dateTo = dt;
    return params;
}

// ============================================================
// INITIALIZATION
// ============================================================
$(document).ready(function () {
    var initTheme = document.documentElement.getAttribute('data-bs-theme') || 'dark';
    updateChartTheme(initTheme);

    initSelect2();
    initDatePickers();
    loadFilters();
    bindEvents();
    updateHistoryBadge();
});

function initSelect2() {
    $('#selectPN').select2({ theme: 'bootstrap-5', placeholder: '-- Select PN --', allowClear: true, width: '100%' });
    $('#selectStation').select2({ theme: 'bootstrap-5', placeholder: '-- Select Eqpid --', allowClear: true, width: '100%' });
}

function initDatePickers() {
   
   //flatpickr('#dateFrom', { dateFormat: 'Y-m-d', allowInput: true, clickOpens: true });
    // flatpickr('#dateTo', { dateFormat: 'Y-m-d', allowInput: true, clickOpens: true });
    const now = dayjs();
    flatpickr('#dateFrom', {
        enableTime: true,
        time_24hr: true,
        dateFormat: 'Y-m-d H:i',
        defaultDate: new Date(new Date().setHours(8, 0, 0, 0)),
        allowInput: true,
        clickOpens: true
    });
    flatpickr('#dateTo', {
        enableTime: true,
        time_24hr: true,
        dateFormat: 'Y-m-d H:i',
        defaultDate: new Date(new Date().setHours(20, 0, 0, 0)),
        allowInput: true,
        clickOpens: true
    });
}

function bindEvents() {
    // PN changed
    $('#selectPN').on('change', function () { updateStationDropdown($(this).val()); });
    // Eqpid changed
    $('#selectStation').on('change', function () { $('#btnSearch').prop('disabled', !$(this).val()); });
    // Search
    $('#btnSearch').on('click', function () {
        currentPN = $('#selectPN').val();
        $('#aiReport').addClass('d-none'); $('#aiSection').addClass('d-none');
        currentEqpid = $('#selectStation').val();
        if (!currentPN || !currentEqpid) return;
        currentPage = 1;
        dailyNgCache = null;
        loadData();
    });
    // Enter key
    $('#keyword').on('keypress', function (e) { if (e.which === 13) { e.preventDefault(); $('#btnSearch').click(); } });
    // Clear
    $('#btnClear').on('click', function () {
        $('#selectPN').val('').trigger('change');
        $('#selectStation').val('').trigger('change').prop('disabled', true);
        $('#dateFrom').val(''); $('#dateTo').val(''); $('#keyword').val('');
        $('#btnSearch').prop('disabled', true);
        $('#resultsSection').addClass('d-none');
        $('#initialState').removeClass('d-none');
        $('#exportRow').addClass('d-none');
        $('#quickStatsSection').addClass('d-none');
        $('#multiStationSection').addClass('d-none');
        destroyChart(); dailyNgCache = null;
    });
    // Chart tabs
    $('#chartTabs').on('click', '.btn', function () {
        $('#chartTabs .btn').removeClass('active');
        $(this).addClass('active');
        currentChartType = $(this).data('chart');
        loadChart();
    });
    // Chart date filter
    $('#chartDateSelect').on('change', function () { loadChart(); });
    // Export
    $('#btnExportCsv').on('click', function () { exportData('csv'); });
    $('#btnExportExcel').on('click', function () { exportData('excel'); });
    // AI
    $('#btnAiCurrent').on('click', function () { runAiAnalysis('current'); });
    $('#btnAiAll').on('click', function () { runAiAnalysis('all'); });
    $('#btnAiClose').on('click', function () { $('#aiReport').addClass('d-none'); $('#aiSection').addClass('d-none'); });
    // Copy Report
    $('#btnCopyReport').on('click', function () {
        var text = $('#aiReportContent').text();
        navigator.clipboard.writeText(text).then(function () {
            showToast('📋 Report copied to clipboard!', 'success');
        }).catch(function () {
            showToast('❌ Failed to copy', 'error');
        });
    });
    // History
    $('#btnHistory').on('click', function () {
        renderHistoryModal();
        var modal = new bootstrap.Modal(document.getElementById('historyModal'));
        modal.show();
    });
    $('#historySearch').on('input', function () { filterHistoryList(); });
    $('#historyFilter').on('change', function () { filterHistoryList(); });
    $('#btnHistoryClearAll').on('click', function () {
        if (confirm('⚠️ Delete ALL analysis history?\nThis cannot be undone.')) {
            clearAllHistory();
            renderHistoryModal();
            showToast('🗑️ All history cleared', 'info');
        }
    });
    $('#btnHistoryExport').on('click', function () { exportHistory(); });
    // Compare
    $('#btnCompare').on('click', function () {
        populateCompareSelectors();
        var modal = new bootstrap.Modal(document.getElementById('compareModal'));
        modal.show();
    });
    $('#compareSelectA').on('change', function () { loadCompareReport('A'); });
    $('#compareSelectB').on('change', function () { loadCompareReport('B'); });
    // Quick Stats
    $('#btnQuickStats').on('click', function () { loadQuickStats(); });
    $('#btnCloseQuickStats').on('click', function () { $('#quickStatsSection').addClass('d-none'); });
    // Multi-Eqpid
    $('#btnMultiStation').on('click', function () { loadMultiStation(); });
    $('#btnCloseMultiStation').on('click', function () { $('#multiStationSection').addClass('d-none'); });

    // Row click → SN Detail
    $('#tableBody').on('click', '.row-clickable', function () {
        var sn = $(this).data('sn');
        var startTime = $(this).data('start-time');
        if (sn) loadSnDetail(sn, startTime);
    });
}

// ============================================================
// EXPORT
// ============================================================
function exportData(type) {
    var params = getFilterParams();
    var queryString = $.param(params);
    var url = '/api/export/csv?' + queryString;
    var link = document.createElement('a');
    link.href = url;
    var ext = (type === 'excel') ? 'xls' : 'csv';
    link.download = currentPN + '_' + currentEqpid + '_result.' + ext;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    showToast('📥 Downloading ' + ext.toUpperCase() + '...', 'success');
}

// ============================================================
// LOAD FILTERS
// ============================================================
function loadFilters() {
    $.getJSON('/api/filters')
        .done(function (data) {
            stationsByPn = data.stationsByPn || {};
            var pns = data.pns || [];
            var $pn = $('#selectPN');
            $pn.empty().append('<option value="">-- Select PN --</option>');
            pns.forEach(function (pn) { $pn.append($('<option>').val(pn).text(pn)); });
            $pn.trigger('change.select2');
        })
        .fail(function (xhr) {
            console.error('Failed to load filters:', xhr);
            showToast('❌ Failed to load filters. Check server connection.', 'error');
        });
}

function updateStationDropdown(pn) {
    var $station = $('#selectStation');
    $station.empty().append('<option value="">-- Select Eqpid --</option>');
    if (pn && stationsByPn[pn]) {
        stationsByPn[pn].forEach(function (s) { $station.append($('<option>').val(s).text(s)); });
        $station.prop('disabled', false);
    } else {
        $station.prop('disabled', true);
    }
    $station.trigger('change.select2');
    $('#btnSearch').prop('disabled', true);
}

// ============================================================
// LOAD DATA
// ============================================================
function loadData() {
    showLoading(true);
    $('#initialState').addClass('d-none');

    var queryParams = getFilterParams();
    queryParams.page = currentPage;
    queryParams.pageSize = 50;
    var chartParams = getChartFilterParams();

    $.when(
        $.getJSON('/api/query', queryParams),
        $.getJSON('/api/charts/summary', getFilterParams()),
        $.getJSON('/api/charts/daily-ng', chartParams)
    ).done(function (queryRes, summaryRes, dailyRes) {
        var queryData = queryRes[0];
        var summaryData = summaryRes[0];
        dailyNgCache = dailyRes[0];

        renderTable(queryData);
        renderSummary(summaryData);
        populateChartDateFilter(dailyNgCache);
        loadChart();

        $('#resultsSection').removeClass('d-none');
       // $('#exportRow').removeClass('d-none');
        showLoading(false);
    }).fail(function (xhr) {
        showLoading(false);
        var msg = 'Connection error';
        if (xhr && xhr.responseJSON) msg = xhr.responseJSON.error || msg;
        else if (xhr && xhr.statusText) msg = xhr.statusText;
        showToast('❌ ' + msg, 'error');
    });
}

// ============================================================
// RENDER TABLE
// ============================================================
function renderTable(data) {
    var $head = $('#tableHead');
    var $body = $('#tableBody');

    $('#tableName').text(data.tableName || '');
    $('#recordCount').text((data.totalCount || 0).toLocaleString() + ' records');

    var cols = data.columns || [];
    var headerHtml = '<tr><th class="text-center">#</th>';
    cols.forEach(function (col) { headerHtml += '<th>' + escapeHtml(col) + '</th>'; });
    headerHtml += '</tr>';
    $head.html(headerHtml);

    var rows = data.rows || [];
    var startIdx = ((data.currentPage || 1) - 1) * (data.pageSize || 50);
    var bodyHtml = '';
    rows.forEach(function (row, i) {
        var ptState = (row['Status'] || row['status'] || '').toString().toUpperCase();
        var rowClass = (ptState === 'NG') ? 'row-ng' : '';
        var sn = row['SN'] || row['sn'] || '';
        var startTime = row['Start_Time'] || row['start_time'] || '';
        bodyHtml += '<tr class="' + rowClass + ' row-clickable" style="cursor:pointer;" data-sn="' + escapeHtml(String(sn)) + '" data-start-time="' + escapeHtml(String(startTime)) + '">';
        bodyHtml += '<td class="text-center text-muted">' + (startIdx + i + 1) + '</td>';
        cols.forEach(function (col) {
            var val = row[col];
            if (val === null || val === undefined) {
                bodyHtml += '<td class="text-muted">-</td>';
            } else if (col.toLowerCase() === 'status') {
                var badge = val.toString().toUpperCase() === 'OK' ? 'badge-ok' : 'badge-ng';
                bodyHtml += '<td><span class="' + badge + '">' + escapeHtml(String(val)) + '</span></td>';
            } else {
                bodyHtml += '<td>' + escapeHtml(formatCellValue(val)) + '</td>';
            }
        });
        bodyHtml += '</tr>';
    });
    $body.html(bodyHtml || '<tr><td colspan="' + (cols.length + 1) + '" class="text-center text-muted py-4">No data found</td></tr>');

    renderPagination(data.currentPage || 1, data.totalPages || 1, data.totalCount || 0, data.pageSize || 50);
}

function renderPagination(current, total, totalCount, pageSize) {
    var start = totalCount > 0 ? (current - 1) * pageSize + 1 : 0;
    var end = Math.min(current * pageSize, totalCount);
    $('#pageInfo').text('Showing ' + start + ' - ' + end + ' of ' + totalCount.toLocaleString());

    var $pag = $('#pagination');
    $pag.empty();
    if (total <= 1) return;

    $pag.append('<li class="page-item ' + (current === 1 ? 'disabled' : '') + '"><a class="page-link" href="#" data-page="' + (current - 1) + '">&laquo;</a></li>');
    var pages = getPageNumbers(current, total);
    pages.forEach(function (p) {
        if (p === '...') {
            $pag.append('<li class="page-item disabled"><span class="page-link">…</span></li>');
        } else {
            $pag.append('<li class="page-item ' + (p === current ? 'active' : '') + '"><a class="page-link" href="#" data-page="' + p + '">' + p + '</a></li>');
        }
    });
    $pag.append('<li class="page-item ' + (current === total ? 'disabled' : '') + '"><a class="page-link" href="#" data-page="' + (current + 1) + '">&raquo;</a></li>');

    $pag.find('a.page-link').on('click', function (e) {
        e.preventDefault();
        var page = parseInt($(this).data('page'));
        if (page >= 1 && page <= total && page !== current) {
            currentPage = page;
            var qp = getFilterParams();
            qp.page = currentPage; qp.pageSize = 50;
            $.getJSON('/api/query', qp).done(function (d) { renderTable(d); }).fail(function () { showToast('❌ Failed to load page.', 'error'); });
        }
    });
}

function getPageNumbers(current, total) {
    var pages = [];
    if (total <= 7) {
        for (var i = 1; i <= total; i++) pages.push(i);
    } else {
        pages.push(1);
        if (current > 3) pages.push('...');
        for (var i = Math.max(2, current - 1); i <= Math.min(total - 1, current + 1); i++) pages.push(i);
        if (current < total - 2) pages.push('...');
        pages.push(total);
    }
    return pages;
}

// ============================================================
// RENDER SUMMARY
// ============================================================
function renderSummary(data) {
    $('#statTotal').text((data.total_count || 0).toLocaleString());
    $('#statOK').text((data.ok_count || 0).toLocaleString());
    $('#statNG').text((data.ng_count || 0).toLocaleString());
    var rate = data.ng_rate || 0;
    $('#statNGRate').text(rate + '%');
}

// ============================================================
// CHART DATE FILTER
// ============================================================
function populateChartDateFilter(dailyData) {
    var $sel = $('#chartDateSelect');
    $sel.empty().append('<option value="">All Dates</option>');
    if (dailyData && dailyData.length > 0) {
        dailyData.forEach(function (d) {
            var dateStr = formatDate(d.test_date);
            if (dateStr) $sel.append($('<option>').val(dateStr).text(dateStr));
        });
    }
}

// ============================================================
// CHARTS
// ============================================================
function loadChart() {
    destroyChart();
    $('#noChartData').addClass('d-none');
    $('#mainChart').show();

    var needDateFilter = (currentChartType === 'topErrors' || currentChartType === 'ngDuration' || currentChartType === 'hourlyTrend');
    if (needDateFilter) { $('#chartDateFilterRow').removeClass('d-none'); } else { $('#chartDateFilterRow').addClass('d-none'); }

    switch (currentChartType) {
        case 'ngRate': renderNgRatePieChart(); break;
        case 'dailyNg': renderDailyNgChart(); break;
        case 'topErrors': loadTopErrors(); break;
        case 'ngDuration': loadNgDuration(); break;
        case 'hourlyTrend': loadHourlyTrend(); break;
    }
}

function renderNgRatePieChart() {
    var okCount = parseInt(($('#statOK').text() || '0').replace(/,/g, '')) || 0;
    var ngCount = parseInt(($('#statNG').text() || '0').replace(/,/g, '')) || 0;
    if (okCount === 0 && ngCount === 0) { showNoChartData(); return; }

    var ctx = document.getElementById('mainChart').getContext('2d');
    mainChart = new Chart(ctx, {
        type: 'doughnut',
        data: {
            labels: ['OK', 'NG'],
            datasets: [{ data: [okCount, ngCount], backgroundColor: ['#238636', '#da3633'], borderWidth: 3, borderColor: getChartColors().borderColor, hoverOffset: 8 }]
        },
        options: {
            responsive: true, maintainAspectRatio: false,
            plugins: {
                title: { display: true, text: 'Overall OK / NG Distribution', font: { size: 16, weight: 'bold' }, color: getChartColors().titleColor },
                legend: { position: 'bottom', labels: { font: { size: 13 }, padding: 20, color: getChartColors().legendColor } },
                datalabels: {
                    color: '#fff', font: { weight: 'bold', size: 14 },
                    formatter: function (value, context) {
                        var total = context.dataset.data.reduce(function (a, b) { return a + b; }, 0);
                        return value.toLocaleString() + '\n(' + ((value / total) * 100).toFixed(1) + '%)';
                    }
                }
            }
        },
        plugins: [ChartDataLabels]
    });
}

function renderDailyNgChart() {
    if (!dailyNgCache || dailyNgCache.length === 0) { showNoChartData(); return; }
    var labels = dailyNgCache.map(function (d) { return formatDate(d.test_date); });
    var okCounts = dailyNgCache.map(function (d) { return d.ok_count || 0; });
    var ngCounts = dailyNgCache.map(function (d) { return d.ng_count || 0; });
    var ngRates = dailyNgCache.map(function (d) { return d.ng_rate || 0; });

    var ctx = document.getElementById('mainChart').getContext('2d');
    mainChart = new Chart(ctx, {
        type: 'bar',
        data: {
            labels: labels,
            datasets: [
                { label: 'OK Count', data: okCounts, backgroundColor: 'rgba(35, 134, 54, 0.7)', borderColor: '#238636', borderWidth: 1, order: 2, yAxisID: 'y', stack: 'stack1' },
                { label: 'NG Count', data: ngCounts, backgroundColor: 'rgba(218, 54, 51, 0.7)', borderColor: '#da3633', borderWidth: 1, order: 2, yAxisID: 'y', stack: 'stack1' },
                { label: 'NG Rate (%)', data: ngRates, type: 'line', borderColor: '#f0883e', backgroundColor: 'rgba(240, 136, 62, 0.1)', borderWidth: 3, pointRadius: 5, pointBackgroundColor: '#f0883e', fill: false, tension: 0.3, order: 1, yAxisID: 'y1' }
            ]
        },
        options: {
            responsive: true, maintainAspectRatio: false,
            interaction: { mode: 'index', intersect: false },
            plugins: {
                title: { display: true, text: 'Daily OK/NG Count & NG Rate Trend', font: { size: 16, weight: 'bold' } },
                legend: { position: 'bottom', labels: { padding: 15 } },
                datalabels: { display: false }
            },
            scales: {
                x: { grid: { display: false }, ticks: { maxRotation: 45 } },
                y: { type: 'linear', position: 'left', title: { display: true, text: 'Count' }, beginAtZero: true, stacked: true },
                y1: { type: 'linear', position: 'right', title: { display: true, text: 'NG Rate (%)' }, beginAtZero: true, max: 100, grid: { drawOnChartArea: false }, ticks: { callback: function (v) { return v + '%'; } } }
            }
        }
    });
}

function loadTopErrors() {
    var params = getChartFilterParams();
    var date = $('#chartDateSelect').val() || '';
    if (date) params.date = date;
    $.getJSON('/api/charts/top-errors', params).done(function (data) { renderTopErrorsChart(data); }).fail(function () { showNoChartData(); });
}

function renderTopErrorsChart(data) {
    if (!data || data.length === 0) { showNoChartData(); return; }
    var labels = data.map(function (d) { return d.ERROR_CODE || d.error_code || 'Unknown'; });
    var counts = data.map(function (d) { return d.ng_count || 0; });
    var colors = ['#da3633', '#f0883e', '#d29922', '#0dcaf0', '#8957e5'];

    var ctx = document.getElementById('mainChart').getContext('2d');
    mainChart = new Chart(ctx, {
        type: 'bar',
        data: { labels: labels, datasets: [{ label: 'NG Count', data: counts, backgroundColor: colors.slice(0, data.length), borderColor: colors.slice(0, data.length), borderWidth: 1, borderRadius: 6 }] },
        options: {
            responsive: true, maintainAspectRatio: false, indexAxis: 'y',
            plugins: {
                title: { display: true, text: 'Top 5 NG Error Codes' + getChartDateSuffix(), font: { size: 16, weight: 'bold' } },
                legend: { display: false },
                datalabels: { anchor: 'end', align: 'end', color: getChartColors().textColor, font: { weight: 'bold', size: 13 }, formatter: function (v) { return v.toLocaleString(); } }
            },
            scales: { x: { beginAtZero: true, title: { display: true, text: 'NG Count' } }, y: { ticks: { font: { size: 12, weight: 'bold' } } } }
        },
        plugins: [ChartDataLabels]
    });
}

function loadNgDuration() {
    var params = getChartFilterParams();
    var date = $('#chartDateSelect').val() || '';
    if (date) params.date = date;
    $.getJSON('/api/charts/top-errors', params).done(function (data) { renderNgDurationChart(data); }).fail(function () { showNoChartData(); });
}

function renderNgDurationChart(data) {
    if (!data || data.length === 0) { showNoChartData(); return; }
    var labels = data.map(function (d) { return d.ERROR_CODE || d.error_code || 'Unknown'; });
    var avgDur = data.map(function (d) { return d.avg_test_duration_sec || 0; });
    var minDur = data.map(function (d) { return d.min_test_duration_sec || 0; });
    var maxDur = data.map(function (d) { return d.max_test_duration_sec || 0; });

    var ctx = document.getElementById('mainChart').getContext('2d');
    mainChart = new Chart(ctx, {
        type: 'bar',
        data: {
            labels: labels,
            datasets: [
                { label: 'Min (s)', data: minDur, backgroundColor: 'rgba(35, 134, 54, 0.6)', borderColor: '#238636', borderWidth: 1, borderRadius: 4 },
                { label: 'Avg (s)', data: avgDur, backgroundColor: 'rgba(31, 111, 235, 0.6)', borderColor: '#1f6feb', borderWidth: 1, borderRadius: 4 },
                { label: 'Max (s)', data: maxDur, backgroundColor: 'rgba(218, 54, 51, 0.6)', borderColor: '#da3633', borderWidth: 1, borderRadius: 4 }
            ]
        },
        options: {
            responsive: true, maintainAspectRatio: false,
            plugins: {
                title: { display: true, text: 'NG Test Duration by Error Code' + getChartDateSuffix(), font: { size: 16, weight: 'bold' } },
                legend: { position: 'bottom', labels: { padding: 15 } },
                datalabels: {
                    display: function (ctx) { return ctx.datasetIndex === 1; },
                    anchor: 'end', align: 'top', color: '#1f6feb', font: { weight: 'bold', size: 11 },
                    formatter: function (v) { return v.toFixed(1) + 's'; }
                },
                tooltip: { callbacks: { label: function (ctx) { return ctx.dataset.label + ': ' + ctx.parsed.y.toFixed(2) + 's'; } } }
            },
            scales: { x: { grid: { display: false } }, y: { beginAtZero: true, title: { display: true, text: 'Duration (seconds)' } } }
        },
        plugins: [ChartDataLabels]
    });
}

function loadHourlyTrend() {
    var params = getChartFilterParams();
    var date = $('#chartDateSelect').val() || '';
    if (date) params.date = date;
    $.getJSON('/api/charts/hourly-trend', params).done(function (data) { renderHourlyTrendChart(data); }).fail(function () { showNoChartData(); });
}

function renderHourlyTrendChart(data) {
    if (!data || data.length === 0) { showNoChartData(); return; }
    var hourMap = {};
    data.forEach(function (d) { hourMap[d.test_hour] = d; });
    var labels = [], totals = [], ngs = [], rates = [];
    for (var h = 0; h < 24; h++) {
        labels.push(h.toString().padStart(2, '0') + ':00');
        var d = hourMap[h];
        totals.push(d ? (d.total_count || 0) : 0);
        ngs.push(d ? (d.ng_count || 0) : 0);
        rates.push(d ? (d.ng_rate || 0) : 0);
    }

    var ctx = document.getElementById('mainChart').getContext('2d');
    mainChart = new Chart(ctx, {
        type: 'bar',
        data: {
            labels: labels,
            datasets: [
                { label: 'Total Count', data: totals, backgroundColor: 'rgba(31, 111, 235, 0.5)', borderColor: '#1f6feb', borderWidth: 1, order: 2, yAxisID: 'y' },
                { label: 'NG Count', data: ngs, backgroundColor: 'rgba(218, 54, 51, 0.7)', borderColor: '#da3633', borderWidth: 1, order: 2, yAxisID: 'y' },
                { label: 'NG Rate (%)', data: rates, type: 'line', borderColor: '#f0883e', borderWidth: 3, pointRadius: 4, pointBackgroundColor: '#f0883e', fill: false, tension: 0.3, order: 1, yAxisID: 'y1' }
            ]
        },
        options: {
            responsive: true, maintainAspectRatio: false,
            interaction: { mode: 'index', intersect: false },
            plugins: {
                title: { display: true, text: 'Hourly Test Count & NG Rate' + getChartDateSuffix(), font: { size: 16, weight: 'bold' } },
                legend: { position: 'bottom', labels: { padding: 15 } },
                datalabels: { display: false }
            },
            scales: {
                x: { grid: { display: false } },
                y: { type: 'linear', position: 'left', title: { display: true, text: 'Count' }, beginAtZero: true },
                y1: { type: 'linear', position: 'right', title: { display: true, text: 'NG Rate (%)' }, beginAtZero: true, max: 100, grid: { drawOnChartArea: false }, ticks: { callback: function (v) { return v + '%'; } } }
            }
        }
    });
}

// ============================================================
// UTILITY FUNCTIONS
// ============================================================
function destroyChart() { if (mainChart) { mainChart.destroy(); mainChart = null; } }
function showNoChartData() { $('#mainChart').hide(); $('#noChartData').removeClass('d-none'); }
function showLoading(show) {
    if (show) { $('#loadingSpinner').removeClass('d-none'); $('#resultsSection').addClass('d-none'); }
    else { $('#loadingSpinner').addClass('d-none'); }
}

function escapeHtml(str) {
    if (!str) return '';
    var div = document.createElement('div');
    div.appendChild(document.createTextNode(str));
    return div.innerHTML;
}

function formatCellValue(val) {
    if (val === null || val === undefined) return null;
    var str = String(val);
    // Detect ISO datetime: 2026-03-28T14:11:04 or 2026-03-28T14:11:04.000Z
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(str)) {
        var d = new Date(str);
        if (!isNaN(d.getTime())) {
            return d.getFullYear() + '-' +
                String(d.getMonth() + 1).padStart(2, '0') + '-' +
                String(d.getDate()).padStart(2, '0') + ' ' +
                String(d.getHours()).padStart(2, '0') + ':' +
                String(d.getMinutes()).padStart(2, '0') + ':' +
                String(d.getSeconds()).padStart(2, '0');
        }
    }
    return str;
}

function formatDate(dateStr) {
    if (!dateStr) return '';
    var d = new Date(dateStr);
    if (isNaN(d.getTime())) return String(dateStr);
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

function formatDateTime(isoStr) {
    if (!isoStr) return '';
    var d = new Date(isoStr);
    if (isNaN(d.getTime())) return String(isoStr);
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0') + ' ' +
        String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0') + ':' + String(d.getSeconds()).padStart(2, '0');
}

function timeAgo(isoStr) {
    if (!isoStr) return '';
    var now = new Date();
    var then = new Date(isoStr);
    var diff = Math.floor((now - then) / 1000);
    if (diff < 60) return diff + 's ago';
    if (diff < 3600) return Math.floor(diff / 60) + 'm ago';
    if (diff < 86400) return Math.floor(diff / 3600) + 'h ago';
    return Math.floor(diff / 86400) + 'd ago';
}

function getChartDateSuffix() {
    var d = $('#chartDateSelect').val();
    return d ? ' (' + d + ')' : ' (All Dates)';
}

function truncateText(text, maxLen) {
    if (!text) return '';
    var clean = text.replace(/[#*_`~\[\]()>|]/g, '').replace(/<[^>]*>/g, '');
    return clean.length > maxLen ? clean.substring(0, maxLen) + '...' : clean;
}

// ============================================================
// AI ANALYSIS
// ============================================================
var aiAnalysisInProgress = false;

function runAiAnalysis(mode) {
    if (aiAnalysisInProgress) {
        showToast('⏳ AI analysis already in progress', 'warning');
        return;
    }

    var url, payload, scopeLabel;
    if (mode === 'current') {
        if (!currentPN || !currentEqpid) { showToast('⚠️ Select PN and Eqpid first', 'warning'); return; }
        url = '/api/ai/analyze-current';
        payload = { Pn: currentPN, Eqpid: currentEqpid, DateFrom: getDateFrom() || null, DateTo: getDateTo() || null };
        scopeLabel = currentPN + ' / ' + currentEqpid;
    } else {
        url = '/api/ai/analyze-all';
        payload = { DateFrom: getDateFrom() || null, DateTo: getDateTo() || null };
        scopeLabel = 'All Tables';
    }

    if (mode === 'all') {
        if (!confirm('⚠️ Analyze ALL result tables?\nThis may take several minutes.\n\nContinue?')) return;
    }

    aiAnalysisInProgress = true;
    $('#aiSection').removeClass('d-none');
    $('#aiLoading').removeClass('d-none');
    $('#aiReport').addClass('d-none');
    $('#btnAiCurrent').prop('disabled', true);
    $('#btnAiAll').prop('disabled', true);

    $('#aiLoadingTitle').text(mode === 'current' ? '🤖 AI is analyzing your data...' : '🤖 AI is analyzing ALL tables...');
    $('#aiLoadingSubtitle').text(mode === 'current'
        ? 'Analyzing ' + currentPN + '_' + currentEqpid + '_result...'
        : 'Scanning all result tables...');

    var startTime = Date.now();
    var timerInterval = setInterval(function () {
        var elapsed = Math.floor((Date.now() - startTime) / 1000);
        var min = Math.floor(elapsed / 60);
        var sec = elapsed % 60;
        $('#aiElapsed').text(min > 0 ? min + 'm ' + sec + 's' : sec + 's');
    }, 1000);

    $('html, body').animate({ scrollTop: $('#aiSection').offset().top - 80 }, 400);

    $.ajax({ url: url, method: 'POST', contentType: 'application/json', data: JSON.stringify(payload), timeout: 600000 })
    .done(function (data) {
        clearInterval(timerInterval);
        var elapsed = Math.floor((Date.now() - startTime) / 1000);
        var min = Math.floor(elapsed / 60); var sec = elapsed % 60;
        var timeStr = min > 0 ? min + 'm ' + sec + 's' : sec + 's';

        $('#aiLoading').addClass('d-none');
        $('#aiReport').removeClass('d-none');
        $('#aiReportScope').text('📊 ' + scopeLabel + ' | ⏱ ' + timeStr);

        var reportText = data.report || 'No report generated.';
        renderAiReport(reportText);

        addToHistory({
            mode: mode, scope: scopeLabel,
            pn: mode === 'current' ? currentPN : null,
            station: mode === 'current' ? currentEqpid : null,
            dateFrom: getDateFrom() || null, dateTo: getDateTo() || null,
            duration: timeStr, report: reportText,
            tableName: data.tableName || (mode === 'current' ? currentPN + '_' + currentEqpid + '_result' : 'all_tables')
        });

        $('html, body').animate({ scrollTop: $('#aiReport').offset().top - 80 }, 400);
    })
    .fail(function (xhr) {
        clearInterval(timerInterval);
        $('#aiLoading').addClass('d-none');
        var errMsg = 'AI analysis failed.';
        if (xhr.responseJSON && xhr.responseJSON.error) errMsg = xhr.responseJSON.error;
        else if (xhr.status === 502) errMsg = 'Cannot connect to AI API server.';
        else if (xhr.status === 504) errMsg = 'AI analysis timed out.';
        else if (xhr.status === 0) errMsg = 'Network error.';

        $('#aiReport').removeClass('d-none');
        $('#aiReportScope').text('❌ Error');
        $('#aiReportContent').html('<div class="alert alert-danger mb-0"><i class="bi bi-exclamation-triangle-fill me-2"></i><strong>Analysis Failed</strong><br>' + escapeHtml(errMsg) + '</div>');
        showToast('❌ ' + errMsg, 'error');
    })
    .always(function () {
        aiAnalysisInProgress = false;
        $('#btnAiCurrent').prop('disabled', false);
        $('#btnAiAll').prop('disabled', false);
    });
}

function renderAiReport(reportText) {
    var $container = $('#aiReportContent');
    try {
        if (typeof marked !== 'undefined') {
            if (typeof marked.setOptions === 'function') marked.setOptions({ breaks: true, gfm: true });
            var parseFunc = (typeof marked.parse === 'function') ? marked.parse : marked;
            $container.html(postProcessAiReport(parseFunc(reportText)));
        } else {
            $container.html('<pre style="white-space:pre-wrap;font-family:inherit;">' + escapeHtml(reportText) + '</pre>');
        }
    } catch (e) {
        $container.html('<pre style="white-space:pre-wrap;font-family:inherit;">' + escapeHtml(reportText) + '</pre>');
    }
}

function renderMarkdownToHtml(reportText) {
    try {
        if (typeof marked !== 'undefined') {
            if (typeof marked.setOptions === 'function') marked.setOptions({ breaks: true, gfm: true });
            var parseFunc = (typeof marked.parse === 'function') ? marked.parse : marked;
            return postProcessAiReport(parseFunc(reportText));
        }
    } catch (e) { }
    return '<pre style="white-space:pre-wrap;font-family:inherit;">' + escapeHtml(reportText) + '</pre>';
}

function postProcessAiReport(html) {
    html = html.replace(/🔥\s*(Root Cause:)/gi, '<span style="color:#da3633;font-weight:bold;">🔥 $1</span>');
    html = html.replace(/⚠️?\s*(Spike Detected:)/gi, '<span style="color:#f0883e;font-weight:bold;">⚠️ $1</span>');
    html = html.replace(/📊\s*(Pattern:)/gi, '<span style="color:#1f6feb;font-weight:bold;">📊 $1</span>');
    html = html.replace(/<table>/g, '<table class="table table-sm table-bordered table-striped" style="font-size:0.85rem;">');
    html = html.replace(/(\d+\.?\d*%)/g, '<span style="font-weight:bold;color:#f0883e;">$1</span>');
    return html;
}

// ============================================================
// HISTORY MODAL
// ============================================================
function renderHistoryModal() {
    var history = getHistory();
    var $list = $('#historyList');
    var $stats = $('#historyStats');
    $stats.text(history.length + ' record(s)');

    if (history.length === 0) {
        $list.html('<div class="text-center text-muted py-5"><i class="bi bi-inbox" style="font-size:3rem;"></i><p class="mt-2">No analysis history yet.<br>Run an AI analysis to see results here.</p></div>');
        return;
    }

    var html = '';
    history.forEach(function (item, idx) {
        var modeIcon = item.mode === 'current' ? '🔍' : '🌐';
        var modeBadge = item.mode === 'current' ? '<span class="badge bg-primary">Single</span>' : '<span class="badge bg-danger">All</span>';
        var dateRange = '';
        if (item.dateFrom || item.dateTo) dateRange = ' | 📅 ' + (item.dateFrom || '∞') + ' → ' + (item.dateTo || '∞');
        var preview = truncateText(item.report, 150);

        html += '<div class="history-item" data-history-id="' + item.id + '" data-mode="' + item.mode + '">';
        html += '  <div class="d-flex justify-content-between align-items-start">';
        html += '    <div class="flex-grow-1">';
        html += '      <div class="d-flex align-items-center gap-2 mb-1 flex-wrap">';
        html += '        <span class="history-title">' + modeIcon + ' ' + escapeHtml(item.scope || 'Unknown') + '</span>';
        html += '        ' + modeBadge;
        html += '        <span class="badge bg-secondary">⏱ ' + escapeHtml(item.duration || '?') + '</span>';
        html += '        <span class="badge bg-dark">' + timeAgo(item.timestamp) + '</span>';
        html += '      </div>';
        html += '      <div class="history-meta">🕐 ' + formatDateTime(item.timestamp) + ' | 📋 ' + escapeHtml(item.tableName || '') + dateRange + '</div>';
        html += '      <div class="history-preview">' + escapeHtml(preview) + '</div>';
        html += '    </div>';
        html += '    <div class="history-actions d-flex gap-1 ms-2">';
        html += '      <button class="btn btn-sm btn-outline-primary btn-history-view" data-idx="' + idx + '" title="View"><i class="bi bi-eye"></i></button>';
        html += '      <button class="btn btn-sm btn-outline-danger btn-history-delete" data-id="' + item.id + '" title="Delete"><i class="bi bi-trash"></i></button>';
        html += '    </div>';
        html += '  </div>';
        html += '</div>';
    });

    $list.html(html);

    $list.find('.btn-history-view').off('click').on('click', function (e) {
        e.stopPropagation();
        var item = getHistory()[parseInt($(this).data('idx'))];
        if (item) showHistoryReport(item);
    });
    $list.find('.btn-history-delete').off('click').on('click', function (e) {
        e.stopPropagation();
        if (confirm('Delete this record?')) { deleteHistoryItem($(this).data('id')); renderHistoryModal(); showToast('🗑️ Record deleted', 'info'); }
    });
    $list.find('.history-item').off('click').on('click', function () {
        var id = $(this).data('history-id');
        var item = getHistory().find(function (h) { return h.id === id; });
        if (item) showHistoryReport(item);
    });
}

function showHistoryReport(item) {
    var historyModal = bootstrap.Modal.getInstance(document.getElementById('historyModal'));
    if (historyModal) historyModal.hide();

    setTimeout(function () {
        $('#aiSection').removeClass('d-none');
        $('#aiLoading').addClass('d-none');
        $('#aiReport').removeClass('d-none');
        $('#aiReportScope').text('📊 ' + (item.scope || '') + ' | ⏱ ' + (item.duration || '') + ' | 🕐 ' + formatDateTime(item.timestamp));
        renderAiReport(item.report || 'No report content.');
        $('html, body').animate({ scrollTop: $('#aiReport').offset().top - 80 }, 400);
    }, 300);
}

function filterHistoryList() {
    var searchText = ($('#historySearch').val() || '').toLowerCase();
    var filterMode = $('#historyFilter').val();
    $('#historyList .history-item').each(function () {
        var $item = $(this);
        var matchSearch = !searchText || $item.text().toLowerCase().indexOf(searchText) >= 0;
        var matchFilter = filterMode === 'all' || $item.data('mode') === filterMode || (filterMode === 'all_tables' && $item.data('mode') === 'all');
        $item.toggle(matchSearch && matchFilter);
    });
}

function exportHistory() {
    var history = getHistory();
    if (history.length === 0) { showToast('📭 No history to export', 'info'); return; }
    var blob = new Blob([JSON.stringify(history.map(function (item) {
        return { timestamp: item.timestamp, mode: item.mode, scope: item.scope, table: item.tableName, dateFrom: item.dateFrom, dateTo: item.dateTo, duration: item.duration, report: item.report };
    }), null, 2)], { type: 'application/json' });
    var link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = 'ai_history_' + new Date().toISOString().slice(0, 10) + '.json';
    document.body.appendChild(link); link.click(); document.body.removeChild(link);
    showToast('📥 History exported!', 'success');
}

// ============================================================
// COMPARE MODAL
// ============================================================
function populateCompareSelectors() {
    var history = getHistory();
    var $selA = $('#compareSelectA'), $selB = $('#compareSelectB');
    $selA.empty().append('<option value="">-- Select Report A --</option>');
    $selB.empty().append('<option value="">-- Select Report B --</option>');
    history.forEach(function (item, idx) {
        var modeIcon = item.mode === 'current' ? '🔍' : '🌐';
        var label = modeIcon + ' ' + (item.scope || 'Unknown') + ' — ' + timeAgo(item.timestamp) + ' — ' + formatDateTime(item.timestamp);
        $selA.append($('<option>').val(idx).text(label));
        $selB.append($('<option>').val(idx).text(label));
    });
    $('#compareHeaderA').text('Report A');
    $('#compareHeaderB').text('Report B');
    $('#compareBodyA').html('<div class="text-center text-muted py-5"><i class="bi bi-arrow-up" style="font-size:2rem;"></i><p class="mt-2">Select Report A above</p></div>');
    $('#compareBodyB').html('<div class="text-center text-muted py-5"><i class="bi bi-arrow-up" style="font-size:2rem;"></i><p class="mt-2">Select Report B above</p></div>');
}

function loadCompareReport(side) {
    var idx = parseInt($('#compareSelect' + side).val());
    if (isNaN(idx)) return;
    var item = getHistory()[idx];
    if (!item) return;
    var modeIcon = item.mode === 'current' ? '🔍' : '🌐';
    $('#compareHeader' + side).text(modeIcon + ' ' + (item.scope || '') + ' (' + formatDateTime(item.timestamp) + ')');
    $('#compareBody' + side).html(renderMarkdownToHtml(item.report || 'No report content.'));
}

// ============================================================
// QUICK STATS (NEW in V8)
// ============================================================
function loadQuickStats() {
    if (!currentPN || !currentEqpid) { showToast('⚠️ Select PN and Eqpid first', 'warning'); return; }

    $('#quickStatsSection').removeClass('d-none');
    $('#quickStatsContent').html('<div class="text-center py-3"><div class="spinner-border spinner-border-sm text-primary"></div> Loading statistics...</div>');
    $('html, body').animate({ scrollTop: $('#quickStatsSection').offset().top - 80 }, 400);

    var params = getFilterParams();

    $.when(
        $.getJSON('/api/charts/summary', params),
        $.getJSON('/api/charts/daily-ng', getChartFilterParams()),
        $.getJSON('/api/charts/top-errors', getChartFilterParams()),
        $.getJSON('/api/charts/hourly-trend', getChartFilterParams())
    ).done(function (summaryRes, dailyRes, errorsRes, hourlyRes) {
        var summary = summaryRes[0] || {};
        var daily = dailyRes[0] || [];
        var errors = errorsRes[0] || [];
        var hourly = hourlyRes[0] || [];

        // Calculate additional stats
        var peakHour = '-', peakHourCount = 0;
        hourly.forEach(function (h) {
            if ((h.total_count || 0) > peakHourCount) { peakHourCount = h.total_count; peakHour = h.test_hour + ':00'; }
        });

        var worstDay = '-', worstDayRate = 0;
        daily.forEach(function (d) {
            if ((d.ng_rate || 0) > worstDayRate) { worstDayRate = d.ng_rate; worstDay = formatDate(d.test_date); }
        });

        var bestDay = '-', bestDayRate = 100;
        daily.forEach(function (d) {
            if ((d.ng_rate || 0) < bestDayRate) { bestDayRate = d.ng_rate; bestDay = formatDate(d.test_date); }
        });

        var topError = errors.length > 0 ? (errors[0].ERROR_CODE || errors[0].error_code || '-') : '-';
        var topErrorCount = errors.length > 0 ? (errors[0].ng_count || 0) : 0;

        var avgDuration = summary.avg_test_duration_sec ? parseFloat(summary.avg_test_duration_sec).toFixed(1) + 's' : '-';

        var html = '<div class="row g-3">';

        // Row 1: Main stats
        html += '<div class="col-md-2 col-4"><div class="stat-mini-card"><div class="stat-value text-primary">' + (summary.total_count || 0).toLocaleString() + '</div><div class="stat-label">Total Tests</div></div></div>';
        html += '<div class="col-md-2 col-4"><div class="stat-mini-card"><div class="stat-value text-success">' + (summary.ok_count || 0).toLocaleString() + '</div><div class="stat-label">OK Count</div></div></div>';
        html += '<div class="col-md-2 col-4"><div class="stat-mini-card"><div class="stat-value text-danger">' + (summary.ng_count || 0).toLocaleString() + '</div><div class="stat-label">NG Count</div></div></div>';
        html += '<div class="col-md-2 col-4"><div class="stat-mini-card"><div class="stat-value" style="color:#f0883e;">' + (summary.ng_rate || 0) + '%</div><div class="stat-label">NG Rate</div></div></div>';
        html += '<div class="col-md-2 col-4"><div class="stat-mini-card"><div class="stat-value" style="color:#0dcaf0;">' + avgDuration + '</div><div class="stat-label">Avg Duration</div></div></div>';
        html += '<div class="col-md-2 col-4"><div class="stat-mini-card"><div class="stat-value" style="color:#8957e5;">' + daily.length + '</div><div class="stat-label">Active Days</div></div></div>';

        html += '</div>';

        // Row 2: Insights
        html += '<div class="row g-3 mt-2">';
        html += '<div class="col-md-3 col-6"><div class="stat-mini-card"><div class="stat-value text-danger" style="font-size:1rem;">' + escapeHtml(topError) + '</div><div class="stat-label">Top Error (' + topErrorCount.toLocaleString() + ' times)</div></div></div>';
        html += '<div class="col-md-3 col-6"><div class="stat-mini-card"><div class="stat-value" style="font-size:1rem;color:#1f6feb;">' + peakHour + '</div><div class="stat-label">Peak Hour (' + peakHourCount.toLocaleString() + ' tests)</div></div></div>';
        html += '<div class="col-md-3 col-6"><div class="stat-mini-card"><div class="stat-value text-danger" style="font-size:1rem;">' + worstDay + '</div><div class="stat-label">Worst Day (' + worstDayRate + '% NG)</div></div></div>';
        html += '<div class="col-md-3 col-6"><div class="stat-mini-card"><div class="stat-value text-success" style="font-size:1rem;">' + bestDay + '</div><div class="stat-label">Best Day (' + bestDayRate + '% NG)</div></div></div>';
        html += '</div>';

        // Row 3: Date range
        if (summary.first_test || summary.last_test) {
            html += '<div class="row mt-3"><div class="col-12"><div class="text-muted small text-center">';
            html += '<i class="bi bi-calendar3 me-1"></i>Data range: <strong>' + (summary.first_test || '-') + '</strong> → <strong>' + (summary.last_test || '-') + '</strong>';
            html += '</div></div></div>';
        }

        $('#quickStatsContent').html(html);
    }).fail(function () {
        $('#quickStatsContent').html('<div class="alert alert-danger mb-0">Failed to load statistics.</div>');
    });
}

// ============================================================
// MULTI-STATION COMPARISON (NEW in V8)
// ============================================================
function loadMultiStation() {
    if (!currentPN) { showToast('⚠️ Select a PN first', 'warning'); return; }

    var stations = stationsByPn[currentPN] || [];
    if (stations.length === 0) { showToast('⚠️ No stations found for this PN', 'warning'); return; }

    // Show modal
    var modal = new bootstrap.Modal(document.getElementById('multiStationModal'));
    modal.show();

    $('#multiStationModalLabel').html('<i class="bi bi-diagram-3 me-2"></i>🔀 Multi-Eqpid: <strong>' + escapeHtml(currentPN) + '</strong> (' + stations.length + ' eqpids)');
    $('#multiStationModalBody').html('<div class="text-center py-5"><div class="spinner-border text-primary"></div><p class="mt-2 text-muted">Loading data for ' + stations.length + ' eqpids...</p></div>');

    // Load summary for each station
    var requests = stations.map(function (station) {
        var params = { pn: currentPN, station: station };
        var df = getDateFrom(); if (df) params.dateFrom = df;
        var dt = getDateTo(); if (dt) params.dateTo = dt;
        return $.getJSON('/api/charts/summary', params).then(
            function (data) { return { station: station, data: data, error: null }; },
            function () { return { station: station, data: null, error: 'Failed to load' }; }
        );
    });

    $.when.apply($, requests).done(function () {
        var results = stations.length === 1 ? [arguments] : Array.prototype.slice.call(arguments);
        if (stations.length === 1) results = [arguments[0] || { station: stations[0], data: null, error: 'No data' }];

        // Sort by NG rate descending
        results.sort(function (a, b) {
            var rateA = a.data ? (a.data.ng_rate || 0) : 0;
            var rateB = b.data ? (b.data.ng_rate || 0) : 0;
            return rateB - rateA;
        });

        var html = '<div class="table-responsive"><table class="table table-hover table-bordered table-sm mb-0">';
        html += '<thead><tr>';
        html += '<th class="text-center">#</th>';
        html += '<th>Eqpid</th>';
        html += '<th class="text-center">Total</th>';
        html += '<th class="text-center">OK</th>';
        html += '<th class="text-center">NG</th>';
        html += '<th class="text-center">NG Rate</th>';
        html += '<th class="text-center">Avg Duration</th>';
        html += '<th class="text-center">Status</th>';
        html += '</tr></thead><tbody>';

        results.forEach(function (r, idx) {
            if (r.error || !r.data) {
                html += '<tr><td class="text-center">' + (idx + 1) + '</td><td><strong>' + escapeHtml(r.station) + '</strong></td>';
                html += '<td colspan="6" class="text-center text-muted">' + (r.error || 'No data') + '</td></tr>';
                return;
            }
            var d = r.data;
            var ngRate = d.ng_rate || 0;
            var rateColor = ngRate > 5 ? '#da3633' : ngRate > 2 ? '#f0883e' : ngRate > 0 ? '#d29922' : '#238636';
            var statusBadge = ngRate > 5 ? '<span class="badge bg-danger">⚠️ High</span>'
                : ngRate > 2 ? '<span class="badge bg-warning text-dark">⚡ Medium</span>'
                : '<span class="badge bg-success">✅ Good</span>';

            html += '<tr>';
            html += '<td class="text-center">' + (idx + 1) + '</td>';
            html += '<td><strong>' + escapeHtml(r.station) + '</strong></td>';
            html += '<td class="text-center">' + (d.total_count || 0).toLocaleString() + '</td>';
            html += '<td class="text-center text-success">' + (d.ok_count || 0).toLocaleString() + '</td>';
            html += '<td class="text-center text-danger">' + (d.ng_count || 0).toLocaleString() + '</td>';
            html += '<td class="text-center"><strong style="color:' + rateColor + ';">' + ngRate + '%</strong></td>';
            html += '<td class="text-center">' + (d.avg_test_duration_sec ? parseFloat(d.avg_test_duration_sec).toFixed(1) + 's' : '-') + '</td>';
            html += '<td class="text-center">' + statusBadge + '</td>';
            html += '</tr>';
        });

        html += '</tbody></table></div>';

        // Summary bar
        var totalAll = 0, ngAll = 0;
        results.forEach(function (r) {
            if (r.data) { totalAll += (r.data.total_count || 0); ngAll += (r.data.ng_count || 0); }
        });
        var overallRate = totalAll > 0 ? ((ngAll / totalAll) * 100).toFixed(2) : 0;

        html += '<div class="mt-3 p-3 rounded" style="background:var(--bg-card-header);border:1px solid var(--border-color);">';
        html += '<div class="row text-center">';
        html += '<div class="col-md-3"><strong class="text-primary">' + stations.length + '</strong><br><small class="text-muted">Eqpids</small></div>';
        html += '<div class="col-md-3"><strong class="text-primary">' + totalAll.toLocaleString() + '</strong><br><small class="text-muted">Total Tests</small></div>';
        html += '<div class="col-md-3"><strong class="text-danger">' + ngAll.toLocaleString() + '</strong><br><small class="text-muted">Total NG</small></div>';
        html += '<div class="col-md-3"><strong style="color:#f0883e;">' + overallRate + '%</strong><br><small class="text-muted">Overall NG Rate</small></div>';
        html += '</div></div>';

        $('#multiStationModalBody').html(html);
    });
}

// ============================================================
// SN DETAIL MODAL
// ============================================================
function loadSnDetail(sn, startTime) {
    $('#detailSN').text(sn);
    $('#detailTimeInfo').text('Start_Time: ' + (startTime || '-'));

    var $thead = $('#tableDetailResult thead');
    var $tbody = $('#tableDetailResult tbody');
    $thead.html('<tr><td colspan="20" class="text-center py-3"><div class="spinner-border spinner-border-sm text-primary me-2"></div>Đang tải dữ liệu...</td></tr>');
    $tbody.empty();

    var modal = new bootstrap.Modal(document.getElementById('detailModal'));
    modal.show();

    $.getJSON('/api/detail', { pn: currentPN, station: currentEqpid, sn: sn, startTime: startTime })
        .done(function (data) {
            var cols = data.columns || [];
            var rows = data.rows || [];

            if (cols.length === 0) {
                $thead.html('<tr><th>Thông báo</th></tr>');
                $tbody.html('<tr><td class="text-center text-muted py-4">Không tìm thấy bảng <strong>' + escapeHtml(data.tableName || '') + '</strong> hoặc không có dữ liệu.</td></tr>');
                return;
            }

            var headHtml = '<tr>';
            cols.forEach(function (col) { headHtml += '<th>' + escapeHtml(col) + '</th>'; });
            headHtml += '</tr>';
            $thead.html(headHtml);

            if (rows.length === 0) {
                $tbody.html('<tr><td colspan="' + cols.length + '" class="text-center text-muted py-4">Không có dữ liệu chi tiết cho SN này.</td></tr>');
                return;
            }

            var bodyHtml = '';
            rows.forEach(function (row) {
                bodyHtml += '<tr>';
                cols.forEach(function (col) {
                    var val = row[col];
                    if (val === null || val === undefined) {
                        bodyHtml += '<td class="text-muted">-</td>';
                    } else {
                        bodyHtml += '<td>' + escapeHtml(formatCellValue(val)) + '</td>';
                    }
                });
                bodyHtml += '</tr>';
            });
            $tbody.html(bodyHtml);
            $('#detailTimeInfo').text('Bảng: ' + escapeHtml(data.tableName || '') + ' | SN: ' + escapeHtml(sn) + ' | Start_Time: ' + escapeHtml(startTime || '-') + ' | ' + rows.length + ' screw(s)');
        })
        .fail(function (xhr) {
            var msg = 'Lỗi tải dữ liệu.';
            if (xhr.responseJSON && xhr.responseJSON.error) msg = xhr.responseJSON.error;
            $thead.html('<tr><th>Lỗi</th></tr>');
            $tbody.html('<tr><td class="text-center text-danger py-4">' + escapeHtml(msg) + '</td></tr>');
        });
}
