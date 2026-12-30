(() => {
  const K = 'jm_monthly_totals_v5';
  const LK = 'jm_monthly_ledger_v1';
  const META_K = 'jm_ledger_meta_v1';
  const B = 'tm-monthly-totals-box';

  const TARGET_WEEK_HOURS = 40;
  const WORKING_DAYS_PER_WEEK = 5;
  const DAILY_TARGET_HOURS = 8;
  const CUTOFF_BEFORE_TODAY = true; // true = Up to Last Recorded uses last full working day before today
  const SCALE_PARTIAL_WEEKS = false;
  const LIVE_REFRESH_MS = 60000; // 60 seconds

  // Republic of Mauritius Public Holidays (General Notice No. 611 of 2026 & No. 1088 of 2026 + Nov 9 Divali observation)
  const HOLIDAYS = {
    // 2026
    '2026-01-01': 'New Year',
    '2026-01-02': 'New Year',
    '2026-02-01': 'Abolition of Slavery & Thaipoosam Cavadee',
    '2026-02-15': 'Maha Shivaratree',
    '2026-02-17': 'Chinese Spring Festival',
    '2026-03-12': 'Independence Day and Republic Day',
    '2026-03-19': 'Ugaadi',
    '2026-03-21': 'Eid-Ul-Fitr*',
    '2026-05-01': 'Labour Day',
    '2026-08-15': 'Assumption of the Blessed Virgin Mary',
    '2026-09-15': 'Ganesh Chaturthi**',
    '2026-11-02': 'Arrival of Indentured Labourers',
    '2026-11-08': 'Divali',
    '2026-11-09': 'Divali (Public Holiday - Sunday observance)',
    '2026-12-25': 'Christmas',

    // 2027
    '2027-01-01': 'New Year',
    '2027-01-02': 'New Year',
    '2027-01-22': 'Thaipoosam Cavadee',
    '2027-02-01': 'Abolition of Slavery',
    '2027-02-06': 'Chinese Spring Festival',
    '2027-03-06': 'Maha Shivaratree',
    '2027-03-10': 'Eid-Ul-Fitr*',
    '2027-03-12': 'Independence Day and Republic Day',
    '2027-04-07': 'Ougadi',
    '2027-05-01': 'Labour Day',
    '2027-09-05': 'Ganesh Chaturthi',
    '2027-09-06': 'Ganesh Chaturthi**',
    '2027-10-29': 'Divali',
    '2027-11-01': 'All Saints Day',
    '2027-11-02': 'Arrival of Indentured Labourers',
    '2027-12-25': 'Christmas',
  };

  let scanning = false;
  let liveTimer = null;

  const pad2 = n => String(n).padStart(2, '0');

  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[c]));

  const getTodayStr = () => {
    const now = new Date();
    return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
  };

  const getCurrentMonth = () => getTodayStr().slice(0, 7);

  const isLastDayOfMonth = () => {
    const now = new Date();
    const lastDay = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
    return now.getDate() === lastDay;
  };

  const isWeekday = dt => {
    const parts = String(dt || '').split('-').map(Number);
    if (parts.length !== 3) return false;
    const dow = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2])).getUTCDay();
    return dow >= 1 && dow <= 5; // Mon=1 .. Fri=5
  };

  // Parses durations like "1h 29m", "7hrs 16mins", "01:29:30", "90m", "1.5", "1h30"
  const pM = t => {
    if (!t) return 0;
    const s = String(t).trim().toLowerCase();
    if (!s || s === '0' || s === '-' || s === '00:00' || s === '00:00:00') return 0;

    // HH:MM or HH:MM:SS
    const colon = s.match(/^(\d{1,3}):(\d{2})(?::(\d{2}(?:\.\d+)?))?$/);
    if (colon) {
      const hh = parseInt(colon[1], 10) || 0;
      const mm = parseInt(colon[2], 10) || 0;
      const ss = parseFloat(colon[3] || '0');
      return hh * 60 + mm + Math.round(ss / 60);
    }

    let m = 0;
    const h = s.match(/(\d+(?:\.\d+)?)\s*h(?:r|rs|our|ours)?\b/);
    const mn = s.match(/(\d+(?:\.\d+)?)\s*m(?:in|ins|inute|minutes)?\b/);
    const sc = s.match(/(\d+(?:\.\d+)?)\s*s(?:ec|ecs|econd|seconds)?\b/);
    if (h) m += Math.round(parseFloat(h[1]) * 60);
    if (mn) m += Math.round(parseFloat(mn[1]));
    if (sc) m += Math.round(parseFloat(sc[1]) / 60);
    // Support shorthand like "1h30" (no trailing unit on minutes)
    if (h && !mn && !sc) {
      const rest = s.replace(h[0], ' ');
      const trailingMin = rest.match(/\b(\d{1,2})\b/);
      if (trailingMin) m += parseInt(trailingMin[1], 10);
    }
    if (!h && !mn && !sc && /^\d+(\.\d+)?$/.test(s)) {
      m += Math.round(parseFloat(s) * 60);
    }
    return m;
  };

  const fM = m => {
    const x = Math.max(0, Math.round(m || 0)), h = Math.floor(x / 60), mn = x % 60;
    return h === 0 ? `${mn}mins` : mn === 0 ? `${h}hrs` : `${h}hrs ${mn}mins`;
  };

  const fDelta = deltaMin => {
    const rounded = Math.round(deltaMin || 0);
    if (rounded === 0) return 'On target (0)';
    const absLabel = fM(Math.abs(rounded));
    return rounded < 0 ? `Missing ${absLabel}` : `Over ${absLabel}`;
  };

  const fRemainingToTarget = (workedMin, targetMin) => {
    const diff = Math.round((targetMin || 0) - (workedMin || 0));
    if (diff > 0) return `${fM(diff)} left`;
    if (diff === 0) return 'Target reached (0mins left)';
    return `Over by ${fM(Math.abs(diff))}`;
  };

  const normalizeDateStr = raw => {
    if (!raw) return null;
    const txt = String(raw).trim();
    const iso = txt.match(/\b(\d{4}-\d{2}-\d{2})\b/);
    if (iso) return iso[1];
    const dmy = txt.match(/\b(\d{2})\/(\d{2})\/(\d{4})\b/);
    if (dmy) return `${dmy[3]}-${dmy[2]}-${dmy[1]}`;
    return null;
  };

  const getCellVal = el => {
    if (!el) return '';
    const inp = el.querySelector('input, textarea, select');
    if (inp) {
      if (inp.type === 'checkbox' || inp.type === 'radio') {
        return inp.checked ? String(inp.value || '1') : '';
      }
      const v = (inp.value || '').trim();
      if (v) return v;
    }
    return (el.innerText || el.textContent || '').trim();
  };

  const parseClockSec = raw => {
    if (!raw) return null;
    const m = String(raw).trim().match(/^(\d{1,2}):(\d{2})(?::(\d{2}(?:\.\d+)?))?\s*(am|pm)?$/i);
    if (!m) return null;
    let hh = parseInt(m[1], 10);
    const mm = parseInt(m[2], 10);
    const ss = parseFloat(m[3] || '0');
    const mer = (m[4] || '').toLowerCase();
    if (mer === 'pm' && hh < 12) hh += 12;
    if (mer === 'am' && hh === 12) hh = 0;
    return hh * 3600 + mm * 60 + ss;
  };

  const getNowSecOfDay = () => {
    const now = new Date();
    return now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds() + now.getMilliseconds() / 1000;
  };

  const getSel = () => document.querySelector('.journal-management select');
  const getWk = () => {
    const sel = getSel();
    return (sel && sel.options[sel.selectedIndex]) ? sel.options[sel.selectedIndex].textContent.trim() : 'current-week';
  };

  const getOptionRange = opt => {
    if (!opt) return null;
    const dates = (opt.textContent || '').match(/\d{4}-\d{2}-\d{2}/g);
    if (dates && dates.length >= 2) return [dates[0], dates[dates.length - 1]];
    return null;
  };

  const loadJson = (key, fallback) => {
    try { return JSON.parse(localStorage.getItem(key) || JSON.stringify(fallback)); }
    catch { return fallback; }
  };
  const saveJson = (key, val) => localStorage.setItem(key, JSON.stringify(val));
  const sleep = ms => new Promise(r => setTimeout(r, ms));

  function getMonthHolidays(ym) {
    const map = {};
    Object.entries(HOLIDAYS).forEach(([dt, name]) => {
      if (dt.startsWith(ym + '-') && name) {
        map[dt] = name;
      }
    });
    return map;
  }

  const getReportRows = () => Array.from(document.querySelectorAll('table.report-table tbody tr.report-table__row'));

  const waitForReportRange = async (range, timeoutMs = 4000) => {
    if (!range) {
      await sleep(500);
      return true;
    }
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const rows = getReportRows();
      if (rows.length) {
        const dates = rows.map(r => {
          const c = r.querySelectorAll('td.report-table__data');
          if (c.length < 5) return null;
          return normalizeDateStr(c[1].textContent);
        }).filter(Boolean);
        if (dates.length && dates.every(dt => dt >= range[0] && dt <= range[1])) return true;
      }
      await sleep(120);
    }
    return false;
  };

  // Reads today's journal lines from the "Journal lines" tab, including any currently running timer
  function readTodayJournalLines(todayStr = getTodayStr()) {
    const nowSec = getNowSecOfDay();
    const lines = [];
    let totalMin = 0;
    let runningCount = 0;

    const tables = Array.from(document.querySelectorAll('table'));
    tables.forEach(table => {
      if (table.classList.contains('report-table')) return;
      if (table.querySelector('tr.report-table__row')) return;

      const rows = Array.from(table.querySelectorAll('tbody tr'))
        .filter(tr => !tr.matches('tr.report-table__row') && !tr.classList.contains('report-table__row'));
      if (!rows.length) return;

      const headers = Array.from(table.querySelectorAll('thead th')).map(th => (th.innerText || th.textContent || '').trim().toLowerCase());
      const idxDate = headers.findIndex(h => h.includes('posting date') || h === 'date' || h.startsWith('date'));
      const idxDesc = headers.findIndex(h => h.includes('description') || h === 'desc');
      const idxHours = headers.findIndex(h => h === 'hours' || h.includes('hour') || h === 'duration');
      const idxStart = headers.findIndex(h => h.includes('start'));
      const idxEnd = headers.findIndex(h => h.includes('end'));

      rows.forEach(tr => {
        const tds = Array.from(tr.querySelectorAll('td'));
        if (tds.length < 4) return;

        const vals = tds.map(getCellVal);
        const dateVal = normalizeDateStr(idxDate >= 0 ? vals[idxDate] : vals[0]) || vals.map(normalizeDateStr).find(Boolean);
        if (dateVal !== todayStr) return;

        const descVal = (idxDesc >= 0 ? vals[idxDesc] : (vals[2] || '')).trim();
        const hoursVal = (idxHours >= 0 ? vals[idxHours] : '').trim();
        const startVal = (idxStart >= 0 ? vals[idxStart] : '').trim();
        const endVal = (idxEnd >= 0 ? vals[idxEnd] : '').trim();

        const startSec = parseClockSec(startVal);
        const endSec = parseClockSec(endVal);

        let rowMin = 0;
        if (hoursVal) rowMin = pM(hoursVal);

        if (rowMin === 0) {
          for (let i = 0; i < vals.length; i++) {
            if (i === idxDate || i === idxStart || i === idxEnd) continue;
            const parsed = pM(vals[i]);
            if (parsed > 0 && parsed <= 24 * 60) {
              rowMin = Math.max(rowMin, parsed);
            }
          }
        }

        // If Start and End are both available but Hours is blank, derive duration.
        if (rowMin === 0 && startSec !== null && endSec !== null) {
          let diff = endSec - startSec;
          if (diff < 0) diff += 24 * 3600;
          rowMin = Math.round(diff / 60);
        }

        // Only treat as a running timer when End is missing and no completed hours are present.
        const endMissing = !endVal || endVal === '-' || endSec === null;
        const isRunning = startSec !== null && endMissing && rowMin === 0;

        if (isRunning && startSec !== null) {
          let elapsedSec = nowSec - startSec;
          if (elapsedSec < 0) elapsedSec += 24 * 3600;
          const runningMin = Math.round(elapsedSec / 60);
          rowMin = Math.max(rowMin, runningMin);
          runningCount += 1;
        }

        if (rowMin > 0 || isRunning || descVal) {
          totalMin += rowMin;
          lines.push({
            text: descVal || `Line (${startVal || 'no start'})`,
            min: rowMin,
            running: isRunning,
            startVal
          });
        }
      });
    });

    return {
      date: todayStr,
      totalMin,
      runningCount,
      lines
    };
  }

  const capture = ym => {
    const rows = getReportRows();
    if (!rows.length) return false;

    const sel = getSel();
    const opt = (sel && sel.selectedIndex >= 0) ? sel.options[sel.selectedIndex] : null;
    const range = getOptionRange(opt);
    const wk = getWk();

    const parsedRows = [];
    let rangeMismatch = false;

    rows.forEach(r => {
      const c = r.querySelectorAll('td.report-table__data');
      if (c.length < 5) return;

      const dateStr = normalizeDateStr(c[1].textContent);
      if (range && dateStr && (dateStr < range[0] || dateStr > range[1])) {
        rangeMismatch = true;
        return;
      }
      if (dateStr) parsedRows.push({ dateStr, c });
    });

    // The table is still showing a different week than the dropdown selection.
    if (rangeMismatch) return false;
    if (!parsedRows.length) return false;

    let matchedRows = 0;
    const bucket = {
      journal: 0,
      postedMin: 0,
      totalMin: 0,
      days: 0,
      dates: [],
      entries: [],
      seen: false
    };

    parsedRows.forEach(({ dateStr, c }) => {
      const mm = dateStr.match(/^(\d{4}-\d{2})-\d{2}$/);
      if (!mm || mm[1] !== ym) return;

      const jVal = parseFloat(c[2].textContent.trim()) || 0;
      const pVal = pM(c[3].textContent);
      const tVal = pM(c[4].textContent);

      // Ignore empty weekend rows (Sat/Sun with 0 hours)
      if (!isWeekday(dateStr) && jVal === 0 && pVal === 0 && tVal === 0) return;

      matchedRows += 1;
      bucket.journal += jVal;
      bucket.postedMin += pVal;
      bucket.totalMin += tVal;
      bucket.days += 1;
      bucket.dates.push(dateStr);
      bucket.entries.push({ date: dateStr, journal: jVal, postedMin: pVal, totalMin: tVal });
      bucket.seen = true;
    });

    if (!matchedRows) return false;

    const st = loadJson(K, { weeks: {} });
    if (!st.weeks) st.weeks = {};
    const prevWeek = st.weeks[wk] || {};
    const prevBucket = prevWeek.byMonth?.[ym] || {};

    st.weeks[wk] = {
      ...prevWeek,
      updatedAt: Date.now(),
      byMonth: {
        ...(prevWeek.byMonth || {}),
        [ym]: {
          ...bucket,
          sickDays: Number(prevBucket.sickDays) || 0,
          annualDays: Number(prevBucket.annualDays) || 0
        }
      }
    };
    saveJson(K, st);
    return true;
  };

  const setLeaveDays = (ym, wkLabel, field, value) => {
    const num = Math.max(0, Math.min(7, parseFloat(value) || 0));
    const st = loadJson(K, { weeks: {} });
    if (!st.weeks) st.weeks = {};
    if (!st.weeks[wkLabel]) st.weeks[wkLabel] = { updatedAt: Date.now(), byMonth: {} };
    const existing = st.weeks[wkLabel].byMonth[ym] || {
      journal: 0, postedMin: 0, totalMin: 0, days: 0, dates: [], entries: [], seen: true, sickDays: 0, annualDays: 0
    };
    existing[field] = num;
    existing.seen = true;
    st.weeks[wkLabel].byMonth[ym] = existing;
    st.weeks[wkLabel].updatedAt = Date.now();
    saveJson(K, st);
  };

  const getMatchIdx = (sel, ym) => {
    const out = [];
    Array.from(sel.options || []).forEach((opt, i) => {
      const dates = (opt.textContent || '').match(/\d{4}-\d{2}-\d{2}/g);
      if (dates && dates.length >= 2) {
        if (ym >= dates[0].slice(0, 7) && ym <= dates[dates.length - 1].slice(0, 7)) out.push(i);
      } else if ((opt.textContent || '').includes(ym)) out.push(i);
    });
    return out;
  };

  const baseTargetMin = TARGET_WEEK_HOURS * 60;
  const dailyTargetMin = baseTargetMin / Math.max(1, WORKING_DAYS_PER_WEEK);

  function computeMonthBreakdown(ym, todayStr = getTodayStr(), holidayMapOverride = null, storeOverride = null) {
    const holidayMap = holidayMapOverride || getMonthHolidays(ym);
    const st = storeOverride || loadJson(K, { weeks: {} });

    const inMonth = dt => typeof dt === 'string' && dt.startsWith(ym + '-');

    let cutoffDate = null;
    Object.values(st.weeks || {}).forEach(e => {
      const d = e?.byMonth?.[ym];
      if (!d) return;
      const entries = Array.isArray(d.entries) ? d.entries : [];
      entries.forEach(ent => {
        if (!ent || !inMonth(ent.date)) return;
        const hasActivity = (ent.journal || 0) > 0 || (ent.postedMin || 0) > 0 || (ent.totalMin || 0) > 0;
        const isEligibleDay = isWeekday(ent.date) && (!CUTOFF_BEFORE_TODAY || ent.date < todayStr);
        if (hasActivity && isEligibleDay) {
          if (!cutoffDate || ent.date > cutoffDate) {
            cutoffDate = ent.date;
          }
        }
      });
    });

    const weeksData = [];
    let monthJournal = 0, monthPostedMin = 0, monthTotalMin = 0, monthTargetMin = 0, monthDeltaMin = 0;
    let monthHolidayDays = 0, monthSickDays = 0, monthAnnualDays = 0;
    let upToLastWorkedMin = 0, upToLastTargetMin = 0;
    const monthWaivedHolidayNames = [];

    Object.entries(st.weeks || {}).forEach(([w, e]) => {
      const d = e?.byMonth?.[ym];
      if (!d) return;

      const sickDays = Math.max(0, Number(d.sickDays) || 0);
      const annualDays = Math.max(0, Number(d.annualDays) || 0);
      const wMin = d.totalMin || 0;
      const wDays = d.days || 0;
      const weekDates = Array.isArray(d.dates) ? d.dates.filter(inMonth) : [];
      const entries = Array.isArray(d.entries) ? d.entries.filter(ent => ent && inMonth(ent.date)) : [];

      // Only dates that actually belong to this month count toward the monthly target.
      const weekdayDates = Array.from(new Set(weekDates.filter(dt => inMonth(dt) && isWeekday(dt)))).sort();
      const hasWeekdayRow = weekdayDates.length > 0;

      if (wMin === 0 && !hasWeekdayRow && sickDays === 0 && annualDays === 0) return;

      const hasAnyData = d.seen || d.journal || d.postedMin || wMin || sickDays || annualDays;
      if (!hasAnyData) return;

      const waivedHolidays = weekdayDates
        .filter(dt => Boolean(holidayMap[dt]))
        .map(dt => `${holidayMap[dt]} (${dt})`);

      const holCount = waivedHolidays.length;
      const weekdayCount = weekdayDates.length;
      const nonHolidayWeekdays = Math.max(0, weekdayCount - holCount);
      const leaveDays = sickDays + annualDays;
      const effectiveLeaveDays = Math.min(nonHolidayWeekdays, leaveDays);
      const effectiveTargetDays = Math.max(0, nonHolidayWeekdays - effectiveLeaveDays);

      // Prorate split weeks to the number of weekdays that fall in this month.
      const rawTargetMin = SCALE_PARTIAL_WEEKS && weekdayCount > 0 && weekdayCount < 7
        ? Math.round((baseTargetMin / 7) * effectiveTargetDays)
        : effectiveTargetDays * dailyTargetMin;

      const deltaMin = wMin - rawTargetMin;

      if (cutoffDate) {
        const workedInWeekUpToCutoff = entries.length
          ? entries.filter(ent => ent.date <= cutoffDate).reduce((acc, ent) => acc + (ent.totalMin || 0), 0)
          : wMin;

        const sourceDates = entries.length ? entries.map(ent => ent.date) : weekDates;
        const eligibleDates = Array.from(new Set(sourceDates))
          .filter(dt => inMonth(dt) && dt <= cutoffDate && isWeekday(dt));

        const eligibleWeekdaysCount = eligibleDates.length;
        const eligibleHolCount = eligibleDates.filter(dt => Boolean(holidayMap[dt])).length;

        if (eligibleWeekdaysCount > 0 || workedInWeekUpToCutoff > 0) {
          const eligibleNonHoliday = Math.max(0, eligibleWeekdaysCount - eligibleHolCount);
          const cappedLeaveDays = Math.min(eligibleNonHoliday, leaveDays);
          const effectiveTargetDaysUpToCutoff = Math.max(0, eligibleNonHoliday - cappedLeaveDays);
          upToLastWorkedMin += workedInWeekUpToCutoff;
          upToLastTargetMin += effectiveTargetDaysUpToCutoff * dailyTargetMin;
        }
      }

      monthJournal += d.journal || 0;
      monthPostedMin += d.postedMin || 0;
      monthTotalMin += wMin;
      monthTargetMin += rawTargetMin;
      monthDeltaMin += deltaMin;
      monthHolidayDays += holCount;
      monthSickDays += sickDays;
      monthAnnualDays += annualDays;
      monthWaivedHolidayNames.push(...waivedHolidays);

      weeksData.push({
        label: w,
        min: wMin,
        days: wDays,
        weekdayCount,
        targetMin: rawTargetMin,
        holCount,
        waivedHolidays,
        sickDays,
        annualDays,
        deltaMin
      });
    });

    return {
      ym,
      lastRecordedDate: cutoffDate,
      weeksData,
      monthJournal,
      monthPostedMin,
      monthTotalMin,
      monthTargetMin,
      monthDeltaMin,
      monthHolidayDays,
      monthSickDays,
      monthAnnualDays,
      upToLastWorkedMin,
      upToLastTargetMin,
      monthWaivedHolidayNames: Array.from(new Set(monthWaivedHolidayNames))
    };
  }

  function saveMonthToLedger(ym, reason = 'manual') {
    const snap = computeMonthBreakdown(ym);
    if (!snap.weeksData.length && snap.monthTotalMin === 0 && snap.monthHolidayDays === 0 && snap.monthSickDays === 0 && snap.monthAnnualDays === 0) {
      return false;
    }

    const ledger = loadJson(LK, {});
    ledger[ym] = {
      month: ym,
      reason,
      savedAt: new Date().toISOString(),
      workedMin: snap.monthTotalMin,
      targetMin: snap.monthTargetMin,
      deltaMin: snap.monthDeltaMin,
      holidayDays: snap.monthHolidayDays,
      sickDays: snap.monthSickDays,
      annualDays: snap.monthAnnualDays,
      waivedHolidays: snap.monthWaivedHolidayNames
    };
    saveJson(LK, ledger);
    return true;
  }

  let currentToday = getTodayStr();
  let curM = currentToday.slice(0, 7);
  let autoMsg = '';
  let lastDayArchivedDate = null;

  function syncMonthState() {
    const newToday = getTodayStr();
    const newMonth = newToday.slice(0, 7);
    const dayChanged = newToday !== currentToday;
    const monthChanged = newMonth !== curM;
    currentToday = newToday;
    curM = newMonth;

    let msg = '';
    const meta = loadJson(META_K, { lastMonth: curM });
    if (meta.lastMonth && meta.lastMonth !== curM) {
      if (saveMonthToLedger(meta.lastMonth, 'month-rollover')) {
        msg = `Auto-archived previous month ${meta.lastMonth} to ledger.`;
      }
      meta.lastMonth = curM;
    } else if (!meta.lastMonth) {
      meta.lastMonth = curM;
    }
    saveJson(META_K, { lastMonth: curM });

    if (isLastDayOfMonth() && lastDayArchivedDate !== curM) {
      if (saveMonthToLedger(curM, 'last-day')) {
        msg = `Last-day snapshot saved for ${curM}.`;
        lastDayArchivedDate = curM;
      }
    }

    if (msg) autoMsg = msg;
    return { dayChanged, monthChanged };
  }

  syncMonthState();
  capture(curM);

  let box = document.getElementById(B);
  if (!box) {
    box = document.createElement('div');
    box.id = B;
    box.dataset.minimized = 'false';
    box.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:99999;padding:12px 16px;border:1px solid #cbd5e1;border-radius:8px;background:#f8fafc;color:#0f172a;box-shadow:0 6px 20px rgba(0,0,0,.15);font-family:system-ui,sans-serif;font-size:13px;min-width:350px;max-width:530px;max-height:85vh;overflow:auto;';
    document.body.appendChild(box);
  }

  const draw = (statusText = null) => {
    syncMonthState();
    const msg = statusText !== null ? statusText : autoMsg;
    autoMsg = '';

    const todayStr = currentToday;
    const isMin = box.dataset.minimized === 'true';
    const holidayMap = getMonthHolidays(curM);
    const monthHolidays = Object.entries(holidayMap).sort((a, b) => a[0].localeCompare(b[0]));
    const todayLinesInfo = readTodayJournalLines(todayStr);

    const snap = computeMonthBreakdown(curM, todayStr, holidayMap);
    const {
      lastRecordedDate,
      weeksData,
      monthJournal,
      monthPostedMin,
      monthTotalMin,
      monthDeltaMin,
      monthHolidayDays,
      monthSickDays,
      monthAnnualDays,
      upToLastWorkedMin,
      upToLastTargetMin,
      monthWaivedHolidayNames: uniqueMonthWaivedHolidays
    } = snap;

    const totalMonthLeaveDays = monthHolidayDays + monthSickDays + monthAnnualDays;
    const upToLastDeltaMin = upToLastWorkedMin - upToLastTargetMin;
    const upToLastColor = upToLastDeltaMin < 0 ? '#b91c1c' : (upToLastDeltaMin > 0 ? '#15803d' : '#334155');
    const deltaColor = monthDeltaMin < 0 ? '#b91c1c' : (monthDeltaMin > 0 ? '#15803d' : '#334155');

    const todayTargetMin = (isWeekday(todayStr) && !holidayMap[todayStr]) ? DAILY_TARGET_HOURS * 60 : 0;
    const todaysRemText = todayTargetMin === 0
      ? (todayLinesInfo.totalMin > 0 ? `Over by ${fM(todayLinesInfo.totalMin)}` : 'Non-working day (0 target)')
      : fRemainingToTarget(todayLinesInfo.totalMin, todayTargetMin);
    const todayRemColor = todayTargetMin === 0
      ? (todayLinesInfo.totalMin > 0 ? '#15803d' : '#475569')
      : (todayLinesInfo.totalMin >= todayTargetMin ? '#15803d' : '#b91c1c');

    const upToLastText = lastRecordedDate
      ? `${fDelta(upToLastDeltaMin)} (thru ${lastRecordedDate})`
      : 'No prior working day recorded';

    const headerControls = `
      <div style="display:flex;align-items:center;gap:4px;">
        <button type="button" id="bm-min" title="${isMin ? 'Expand' : 'Minimize'}" style="border:1px solid #cbd5e1;background:#fff;border-radius:4px;cursor:pointer;font-size:13px;line-height:1;padding:1px 6px;">${isMin ? '+' : '&minus;'}</button>
        <button type="button" id="bm-x" title="Close" style="border:none;background:transparent;cursor:pointer;font-size:15px;line-height:1;padding:0 2px;">&times;</button>
      </div>`;

    if (isMin) {
      box.style.minWidth = '270px';
      box.innerHTML = `
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
          <strong>${curM}</strong>
          <span style="font-size:11px;color:${todayRemColor};font-weight:600;">Today: ${esc(todaysRemText)}</span>
          ${headerControls}
        </div>
        <div style="margin-top:4px;display:flex;justify-content:space-between;font-size:11px;color:#475569;">
          <span>Last Workday: <strong style="color:${upToLastColor};">${esc(fDelta(upToLastDeltaMin))}</strong></span>
          <span>Month Net: <strong style="color:${deltaColor};">${esc(fDelta(monthDeltaMin))}</strong></span>
        </div>`;

      box.querySelector('#bm-min').onclick = () => {
        box.dataset.minimized = 'false';
        draw();
      };
      box.querySelector('#bm-x').onclick = () => {
        if (liveTimer) clearInterval(liveTimer);
        box.remove();
      };
      return;
    }

    box.style.minWidth = '350px';

    const upToLastLabel = lastRecordedDate
      ? `<strong style="color:${upToLastColor};">${esc(fDelta(upToLastDeltaMin))}</strong> <span style="font-size:11px;color:#64748b;">(thru ${lastRecordedDate} &middot; worked ${fM(upToLastWorkedMin)} / target ${fM(upToLastTargetMin)})</span>`
      : '<span style="color:#64748b;">No prior working day recorded</span>';

    const todayBoxHtml = `
      <div style="margin-top:8px;padding:8px;background:#ecfeff;border:1px solid #bae6fd;border-radius:6px;font-size:11px;color:#0f172a;">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
          <strong>Today Journal Lines (${todayStr})</strong>
          <span style="color:${todayRemColor};font-weight:700;">${esc(todaysRemText)}</span>
        </div>
        <div style="margin-top:4px;display:flex;justify-content:space-between;gap:8px;">
          <span>Total incl. running (${todayLinesInfo.lines.length} lines${todayLinesInfo.runningCount ? `, ${todayLinesInfo.runningCount} running` : ''}):</span>
          <strong>${fM(todayLinesInfo.totalMin)} / ${todayTargetMin > 0 ? `${DAILY_TARGET_HOURS}hrs` : '0hrs'}</strong>
        </div>
        ${
          todayLinesInfo.lines.length
            ? `<div style="margin-top:4px;max-height:76px;overflow:auto;color:#334155;">${
                todayLinesInfo.lines.map(l => `<div>&bull; ${l.running ? '<strong style="color:#0369a1;">[RUNNING]</strong> ' : ''}${fM(l.min)} &mdash; ${esc(l.text)}</div>`).join('')
              }</div>`
            : '<div style="margin-top:3px;color:#64748b;">Open the <strong>Journal lines</strong> tab and click <strong>Today Lines</strong> to read today\'s lines.</div>'
        }
      </div>`;

    const holidaysHtml = monthHolidays.length
      ? `<div style="margin-top:8px;padding:6px 8px;background:#eef2ff;border-radius:6px;font-size:11px;color:#1e293b;">
          <strong>Public Holidays (${curM}, MU):</strong><br>
          ${monthHolidays.map(([dt, nm]) => `&bull; <strong>${dt}</strong>: ${esc(nm)}${isWeekday(dt) ? '' : ' <em>(weekend)</em>'}`).join('<br>')}
        </div>`
      : '';

    const waivedSummaryHtml = uniqueMonthWaivedHolidays.length
      ? `<div style="margin-top:6px;font-size:11px;color:#3730a3;">
          <strong>Waived Holidays:</strong> ${esc(uniqueMonthWaivedHolidays.join(', '))}
        </div>`
      : '';

    const weekRowsHtml = weeksData.length
      ? weeksData.map((wk, idx) => {
          const c = wk.deltaMin < 0 ? '#b91c1c' : (wk.deltaMin > 0 ? '#15803d' : '#475569');
          const holDetail = wk.waivedHolidays.length
            ? `<div style="margin-top:3px;font-size:10px;color:#4338ca;">Waived holiday: ${esc(wk.waivedHolidays.join(', '))}</div>`
            : '';

          return `<div style="padding:6px 0;border-top:1px solid #e2e8f0;">
            <div style="display:flex;justify-content:space-between;gap:8px;">
              <span style="font-size:11px;color:#334155;">${esc(wk.label)} (${wk.days}d)</span>
              <span style="font-size:11px;text-align:right;">
                <strong>${fM(wk.min)}</strong> &middot; <span style="color:${c};font-weight:600;">${esc(fDelta(wk.deltaMin))}</span>
              </span>
            </div>
            ${holDetail}
            <div style="margin-top:4px;display:flex;align-items:center;gap:10px;flex-wrap:wrap;font-size:11px;color:#475569;">
              <label style="display:inline-flex;align-items:center;gap:4px;">
                Sick (d):
                <input type="number" step="0.5" min="0" max="7" data-wk-idx="${idx}" data-leave-type="sickDays" value="${wk.sickDays}" style="width:46px;padding:1px 4px;border:1px solid #cbd5e1;border-radius:4px;background:#fff;font-size:11px;">
              </label>
              <label style="display:inline-flex;align-items:center;gap:4px;">
                Annual (d):
                <input type="number" step="0.5" min="0" max="7" data-wk-idx="${idx}" data-leave-type="annualDays" value="${wk.annualDays}" style="width:46px;padding:1px 4px;border:1px solid #cbd5e1;border-radius:4px;background:#fff;font-size:11px;">
              </label>
            </div>
          </div>`;
        }).join('')
      : '<div style="font-size:11px;color:#64748b;">No weeks captured yet.</div>';

    const ledger = loadJson(LK, {});
    const ledgerEntries = Object.values(ledger).sort((a, b) => b.month.localeCompare(a.month));
    const cumulativeLedgerDeltaMin = ledgerEntries.reduce((acc, item) => acc + (Number(item.deltaMin) || 0), 0);
    const cumColor = cumulativeLedgerDeltaMin < 0 ? '#b91c1c' : (cumulativeLedgerDeltaMin > 0 ? '#15803d' : '#334155');

    const ledgerHtml = `
      <div style="margin-top:10px;padding:8px;background:#f1f5f9;border-radius:6px;border:1px solid #e2e8f0;">
        <div style="display:flex;justify-content:space-between;align-items:center;font-size:11px;margin-bottom:4px;">
          <strong>Saved Monthly Ledger (${ledgerEntries.length})</strong>
          <span style="color:${cumColor};font-weight:600;">Ledger Net: ${esc(fDelta(cumulativeLedgerDeltaMin))}</span>
        </div>
        ${
          ledgerEntries.length
            ? ledgerEntries.map(item => {
                const ic = (item.deltaMin || 0) < 0 ? '#b91c1c' : ((item.deltaMin || 0) > 0 ? '#15803d' : '#475569');
                return `<div style="display:flex;justify-content:space-between;gap:8px;padding:3px 0;border-top:1px solid #e2e8f0;font-size:11px;">
                  <span><strong>${esc(item.month)}</strong> (${fM(item.workedMin || 0)})</span>
                  <span style="color:${ic};font-weight:600;">${esc(fDelta(item.deltaMin || 0))}</span>
                </div>`;
              }).join('')
            : '<div style="font-size:11px;color:#64748b;">No archived months yet. Auto-saves on last day or month rollover, or click Archive Month.</div>'
        }
      </div>`;

    box.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px;">
        <strong>Current Month (${curM}) &middot; Target ${TARGET_WEEK_HOURS}h/wk</strong>
        ${headerControls}
      </div>
      <div style="display:grid;grid-template-columns:1fr auto;row-gap:4px;column-gap:14px;">
        <span>Journal:</span><strong>${monthJournal}</strong>
        <span>Posted:</span><strong>${fM(monthPostedMin)}</strong>
        <span>Total Worked:</span><strong>${fM(monthTotalMin)}</strong>
        <span>Leave / Holiday Waived:</span><strong>${totalMonthLeaveDays}d (${fM(totalMonthLeaveDays * dailyTargetMin)}) &mdash; ${monthHolidayDays} hol, ${monthSickDays} sick, ${monthAnnualDays} annual</strong>
        <span>Up to Last Recorded:</span><div>${upToLastLabel}</div>
        <span>Month Target:</span><strong>${fM(snap.monthTargetMin)}</strong>
        <span>Month Net:</span><strong style="color:${deltaColor};">${esc(fDelta(monthDeltaMin))}</strong>
      </div>
      ${todayBoxHtml}
      ${waivedSummaryHtml}
      ${holidaysHtml}
      <div style="margin-top:8px;">${weekRowsHtml}</div>
      ${ledgerHtml}
      <div id="bm-st" style="margin-top:8px;font-size:11px;color:#475569;">${esc(msg || '')}</div>
      <div style="margin-top:6px;display:flex;gap:6px;flex-wrap:wrap;">
        <button type="button" id="bm-today" ${scanning ? 'disabled' : ''} style="padding:3px 8px;font-size:11px;cursor:pointer;border:1px solid #0284c7;border-radius:4px;background:#e0f2fe;color:#0369a1;font-weight:600;">Today Lines</button>
        <button type="button" id="bm-scan" ${scanning ? 'disabled' : ''} style="padding:3px 8px;font-size:11px;cursor:pointer;border:1px solid #94a3b8;border-radius:4px;background:#e2e8f0;font-weight:600;">Scan ${curM}</button>
        <button type="button" id="bm-save-ledger" ${scanning ? 'disabled' : ''} style="padding:3px 8px;font-size:11px;cursor:pointer;border:1px solid #94a3b8;border-radius:4px;background:#fff;font-weight:600;">Archive ${curM}</button>
        <button type="button" id="bm-clr" ${scanning ? 'disabled' : ''} style="padding:3px 8px;font-size:11px;cursor:pointer;border:1px solid #cbd5e1;border-radius:4px;background:#fff;">Clear ${curM}</button>
      </div>`;

    box.querySelectorAll('input[data-leave-type]').forEach(inp => {
      inp.addEventListener('change', e => {
        const idx = Number(e.target.dataset.wkIdx);
        const field = e.target.dataset.leaveType;
        const wkObj = weeksData[idx];
        if (!wkObj) return;
        setLeaveDays(curM, wkObj.label, field, e.target.value);
        draw();
      });
    });

    box.querySelector('#bm-min').onclick = () => {
      box.dataset.minimized = 'true';
      draw();
    };
    box.querySelector('#bm-x').onclick = () => {
      if (liveTimer) clearInterval(liveTimer);
      box.remove();
    };

    box.querySelector('#bm-today').onclick = () => {
      const info = readTodayJournalLines(currentToday);
      draw(`Read ${info.lines.length} line(s) for ${currentToday} (${fM(info.totalMin)} total).`);
    };

    box.querySelector('#bm-save-ledger').onclick = () => {
      const ok = saveMonthToLedger(curM, 'manual');
      draw(ok ? `Archived ${curM} to ledger.` : `Nothing to archive yet for ${curM}.`);
    };

    box.querySelector('#bm-scan').onclick = async () => {
      const sel = getSel();
      if (!sel || scanning) return;
      const idxs = getMatchIdx(sel, curM);
      if (!idxs.length) {
        draw(`No weeks found for ${curM}.`);
        return;
      }

      scanning = true;
      const orig = sel.selectedIndex;
      let failed = 0;
      try {
        for (let i = 0; i < idxs.length; i++) {
          const idx = idxs[i];
          const opt = sel.options[idx];
          const lbl = opt?.textContent?.trim() || `Week ${idx + 1}`;
          const range = getOptionRange(opt);

          sel.selectedIndex = idx;
          sel.dispatchEvent(new Event('input', { bubbles: true }));
          sel.dispatchEvent(new Event('change', { bubbles: true }));
          draw(`Scanning ${i + 1}/${idxs.length}: ${lbl}...`);

          if (range) {
            const ready = await waitForReportRange(range);
            if (!ready) { failed += 1; continue; }
          } else {
            await sleep(600);
          }
          if (!capture(curM)) failed += 1;
        }
      } finally {
        if (orig >= 0 && orig < sel.options.length) {
          const origOpt = sel.options[orig];
          const origRange = getOptionRange(origOpt);
          sel.selectedIndex = orig;
          sel.dispatchEvent(new Event('input', { bubbles: true }));
          sel.dispatchEvent(new Event('change', { bubbles: true }));
          if (origRange) await waitForReportRange(origRange);
          else await sleep(300);
          capture(curM);
        }
        scanning = false;
        draw(failed ? `Scan complete (${failed} week(s) not captured).` : 'Scan complete.');
      }
    };

    box.querySelector('#bm-clr').onclick = () => {
      const cur = loadJson(K, { weeks: {} });
      Object.keys(cur.weeks || {}).forEach(w => {
        if (cur.weeks[w]?.byMonth?.[curM]) delete cur.weeks[w].byMonth[curM];
      });
      saveJson(K, cur);
      draw(`Cleared ${curM} week cache (ledger preserved).`);
    };
  };

  // Clear any prior interval if re-pasting the snippet in the same tab
  if (window.__jmLiveTimerId) clearInterval(window.__jmLiveTimerId);
  liveTimer = setInterval(() => {
    const currentBox = document.getElementById(B);
    if (!currentBox || currentBox !== box) {
      clearInterval(liveTimer);
      return;
    }
    if (scanning) return;
    const activeEl = document.activeElement;
    if (activeEl && box.contains(activeEl) && activeEl.tagName === 'INPUT') return;
    syncMonthState();
    capture(curM);
    draw();
  }, LIVE_REFRESH_MS);
  window.__jmLiveTimerId = liveTimer;

  draw();
})();
