const SPREADSHEET_ID = '1Cd6Idg28taG3iwl2gypZeYHj8RM2b2T9ZLu-CYBe4pI';
const TZ = 'Asia/Calcutta';
const SESSION_HOURS = 12;

const SHEETS = {
  DASH: 'OWNER DASHBOARD',
  SP_PERF: 'SALESPERSON PERFORMANCE',
  CUSTOMERS: 'MASTER CUSTOMER DATABASE',
  LEADS: 'LEAD MANAGEMENT',
  TXNS: 'SALES TRANSACTIONS',
  FOLLOWUPS: 'FOLLOW-UP TRACKER',
  REPEAT: 'REPEAT CUSTOMERS',
  VIP: 'VIP CUSTOMERS',
  VIP_INACT: 'VIP INACTIVE CUSTOMERS',
  CAT_SALES: 'CATEGORY-WISE SALES',
  SETTINGS: 'SETTINGS & CONFIGURATION',
  USERS: 'USER ACCOUNTS',
  DEVICES: 'DEVICE APPROVALS',
  LOGS: 'ACTIVITY LOGS',
  SESSIONS: 'ACTIVE SESSIONS'
};

function doGet() {
  return HtmlService.createTemplateFromFile('Index')
    .evaluate()
    .setTitle('Wholesale Printing & Machinery CRM')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function ss_() {
  try {
    return SpreadsheetApp.getActiveSpreadsheet() || SpreadsheetApp.openById(SPREADSHEET_ID);
  } catch (e) {
    return SpreadsheetApp.openById(SPREADSHEET_ID);
  }
}

function sha256Hex_(input) {
  const digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, input, Utilities.Charset.UTF_8);
  return digest.map(b => ('0' + (b & 0xff).toString(16)).slice(-2)).join('');
}

function genSalt_() {
  return Utilities.getUuid().replace(/-/g, '').substring(0, 16);
}

function nowStr_() {
  return Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm:ss');
}

function todayStr_() {
  return Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd');
}

function fmtDateISO_(val) {
  if (!val) return '';
  if (val instanceof Date) {
    if (isNaN(val.getTime())) return '';
    return Utilities.formatDate(val, TZ, 'yyyy-MM-dd');
  }
  const s = String(val).trim();
  if (s === '1899-12-30' || s === '') return '';
  return s;
}

function cleanRow_(row) {
  return row.map(cell => (cell instanceof Date ? Utilities.formatDate(cell, TZ, 'yyyy-MM-dd') : cell));
}

function logActivity_(userId, username, role, eventType, actionStatus, targetSheet, recordId, fp, browserOs, sessionId, details, prevVal, newVal) {
  const sh = ss_().getSheetByName(SHEETS.LOGS);
  if (!sh) return;
  const logId = 'LOG-' + String(sh.getLastRow()).padStart(4, '0');
  sh.appendRow([
    logId,
    nowStr_(),
    userId || 'UNKNOWN',
    username || 'UNKNOWN',
    role || 'Unknown',
    eventType,
    actionStatus,
    targetSheet || '',
    recordId || '',
    fp || '',
    browserOs || '',
    sessionId || '',
    details || '',
    prevVal || '',
    newVal || '',
    'Web App'
  ]);
}

function validateSession_(token, fp) {
  if (!token || !fp) return { valid: false };
  const sh = ss_().getSheetByName(SHEETS.SESSIONS);
  const rows = sh.getDataRange().getValues();
  const now = new Date();
  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][0]) === String(token) && String(rows[i][3]) === String(fp)) {
      const exp = new Date(rows[i][5]);
      if (!isNaN(exp.getTime()) && exp > now) {
        const users = ss_().getSheetByName(SHEETS.USERS).getDataRange().getValues();
        const u = users.slice(1).find(r => String(r[0]) === String(rows[i][1]));
        if (!u || String(u[7]) !== 'Active') return { valid: false };
        return {
          valid: true,
          rowIndex: i + 1,
          user: {
            userId: String(u[0]),
            username: String(u[1]),
            fullName: String(u[2]),
            role: String(u[3]),
            monthlyTarget: Number(u[8]) || 0
          }
        };
      }
      sh.deleteRow(i + 1);
      return { valid: false };
    }
  }
  return { valid: false };
}

function loginUser(username, password, deviceInfo) {
  const ss = ss_();
  const userSheet = ss.getSheetByName(SHEETS.USERS);
  const users = userSheet.getDataRange().getValues();
  const fp = (deviceInfo && deviceInfo.fingerprint) || 'UNKNOWN';
  const browserOs = `${(deviceInfo && deviceInfo.browser) || ''} / ${(deviceInfo && deviceInfo.os) || ''}`;

  let userRow = -1;
  let user = null;
  for (let i = 1; i < users.length; i++) {
    if (String(users[i][1]).trim().toLowerCase() === String(username || '').trim().toLowerCase()) {
      userRow = i + 1;
      user = users[i];
      break;
    }
  }

  if (!user) {
    logActivity_('UNKNOWN', username, 'Unknown', 'LOGIN_FAILED', 'Failed', SHEETS.USERS, 'N/A', fp, browserOs, '', 'Invalid username');
    return { success: false, message: 'Invalid username or password.' };
  }

  if (String(user[7]) !== 'Active') {
    logActivity_(user[0], user[1], user[3], 'LOGIN_FAILED', 'Blocked', SHEETS.USERS, user[0], fp, browserOs, '', 'Account disabled');
    return { success: false, message: 'Account is disabled. Contact Super Admin or Manager.' };
  }

  const expectedHash = sha256Hex_(String(user[4]) + String(password || ''));
  if (expectedHash !== String(user[5])) {
    logActivity_(user[0], user[1], user[3], 'LOGIN_FAILED', 'Failed', SHEETS.USERS, user[0], fp, browserOs, '', 'Incorrect password');
    return { success: false, message: 'Invalid username or password.' };
  }

  const mustChange = user[6] === true || String(user[6]).toUpperCase() === 'TRUE';
  if (mustChange) {
    const tempToken = 'PW-' + genSalt_().toUpperCase();
    const exp = Utilities.formatDate(new Date(Date.now() + 1800 * 1000), TZ, 'yyyy-MM-dd HH:mm:ss');
    ss.getSheetByName(SHEETS.SESSIONS).appendRow([tempToken, user[0], user[3], fp, nowStr_(), exp]);
    return {
      success: true,
      mustChangePassword: true,
      token: tempToken,
      user: { userId: String(user[0]), username: String(user[1]), fullName: String(user[2]), role: String(user[3]) }
    };
  }

  return completeDeviceAndSession_(ss, userSheet, userRow, user, deviceInfo);
}

function completeDeviceAndSession_(ss, userSheet, userRow, user, deviceInfo) {
  const fp = (deviceInfo && deviceInfo.fingerprint) || 'UNKNOWN';
  const browserOs = `${(deviceInfo && deviceInfo.browser) || ''} / ${(deviceInfo && deviceInfo.os) || ''}`;
  const devSheet = ss.getSheetByName(SHEETS.DEVICES);
  const devs = devSheet.getDataRange().getValues();
  let devStatus = null;
  let devId = '';

  for (let i = 1; i < devs.length; i++) {
    if (String(devs[i][1]) === String(user[0]) && String(devs[i][3]) === String(fp)) {
      devId = String(devs[i][0]);
      devStatus = String(devs[i][8]);
      break;
    }
  }

  if (!devStatus) {
    const appId = 'DEV-' + String(devSheet.getLastRow()).padStart(4, '0');
    const now = nowStr_();
    const initialStatus = String(user[3]) === 'Super Admin' ? 'Approved' : 'Pending';
    devSheet.appendRow([
      appId,
      user[0],
      user[1],
      fp,
      (deviceInfo && deviceInfo.deviceName) || 'Web Browser',
      (deviceInfo && deviceInfo.browser) || '',
      (deviceInfo && deviceInfo.os) || '',
      'Web Client',
      initialStatus,
      now,
      initialStatus === 'Approved' ? 'AUTO (Super Admin)' : '',
      initialStatus === 'Approved' ? now : ''
    ]);
    logActivity_(user[0], user[1], user[3], 'DEVICE_REQUEST', initialStatus, SHEETS.DEVICES, appId, fp, browserOs, '', 'New device login attempt');
    if (initialStatus !== 'Approved') {
      return {
        success: false,
        pendingDevice: true,
        message: 'New device detected. Your login request has been sent to the Super Admin. Please wait for approval.'
      };
    }
  } else if (devStatus !== 'Approved') {
    logActivity_(user[0], user[1], user[3], 'DEVICE_BLOCKED', 'Blocked', SHEETS.DEVICES, devId, fp, browserOs, '', `Device status: ${devStatus}`);
    return {
      success: false,
      pendingDevice: true,
      message: devStatus === 'Pending'
        ? 'New device detected. Your login request has been sent to the Super Admin. Please wait for approval.'
        : `Device access was ${devStatus}. Contact Super Admin.`
    };
  }

  const token = 'SES-' + genSalt_().toUpperCase();
  const now = nowStr_();
  const exp = Utilities.formatDate(new Date(Date.now() + SESSION_HOURS * 3600 * 1000), TZ, 'yyyy-MM-dd HH:mm:ss');
  ss.getSheetByName(SHEETS.SESSIONS).appendRow([token, user[0], user[3], fp, now, exp]);
  userSheet.getRange(userRow, 10).setValue(now);
  logActivity_(user[0], user[1], user[3], 'LOGIN', 'Success', SHEETS.SESSIONS, token, fp, browserOs, token, 'User logged in', '', 'Active');

  return {
    success: true,
    mustChangePassword: false,
    token: token,
    user: {
      userId: String(user[0]),
      username: String(user[1]),
      fullName: String(user[2]),
      role: String(user[3]),
      monthlyTarget: Number(user[8]) || 0
    }
  };
}

function changePassword(token, fp, newPassword, deviceInfo) {
  const sess = validateSession_(token, fp);
  if (!sess.valid) return { success: false, message: 'Session expired. Please sign in again.' };
  if (!newPassword || newPassword.length < 6) return { success: false, message: 'Password must be at least 6 characters.' };

  const ss = ss_();
  const userSheet = ss.getSheetByName(SHEETS.USERS);
  const users = userSheet.getDataRange().getValues();
  for (let i = 1; i < users.length; i++) {
    if (String(users[i][0]) === sess.user.userId) {
      const salt = genSalt_();
      const hash = sha256Hex_(salt + newPassword);
      userSheet.getRange(i + 1, 5, 1, 3).setValues([[salt, hash, false]]);
      logActivity_(users[i][0], users[i][1], users[i][3], 'PASSWORD_CHANGE', 'Success', SHEETS.USERS, users[i][0], fp, '', token, 'User updated initial password');
      // Remove temporary PW session
      ss.getSheetByName(SHEETS.SESSIONS).deleteRow(sess.rowIndex);
      return completeDeviceAndSession_(ss, userSheet, i + 1, users[i], deviceInfo);
    }
  }
  return { success: false, message: 'User not found.' };
}

function logoutUser(token, fp) {
  const sess = validateSession_(token, fp);
  if (sess.valid) {
    ss_().getSheetByName(SHEETS.SESSIONS).deleteRow(sess.rowIndex);
    logActivity_(sess.user.userId, sess.user.username, sess.user.role, 'LOGOUT', 'Success', SHEETS.SESSIONS, token, fp, '', token, 'User logged out');
  }
  return { success: true };
}

function getCrmData(token, fp) {
  const sess = validateSession_(token, fp);
  if (!sess.valid) return { success: false, code: 'UNAUTHORIZED' };

  const ss = ss_();
  const user = sess.user;
  const isSalesperson = user.role === 'Salesperson';
  const myName = (user.fullName || user.username).trim().toLowerCase();

  const readRange = (name, a1) => {
    const sh = ss.getSheetByName(name);
    return sh ? sh.getRange(a1).getValues().map(cleanRow_) : [];
  };

  // Settings
  const settingsRaw = readRange(SHEETS.SETTINGS, 'A1:L28');
  const salespeopleList = [];
  const categories = [];
  const leadSources = [];
  for (let r = 4; r <= 15; r++) {
    const spName = settingsRaw[r] && settingsRaw[r][0] ? String(settingsRaw[r][0]).trim() : '';
    if (spName && !spName.toUpperCase().includes('BUSINESS RULES')) {
      salespeopleList.push({
        rowIndex: r + 1,
        name: spName,
        target: Number(settingsRaw[r][1]) || 0
      });
    }
  }
  for (let r = 4; r <= 15; r++) {
    if (settingsRaw[r] && settingsRaw[r][5]) categories.push(String(settingsRaw[r][5]));
    if (settingsRaw[r] && settingsRaw[r][4]) leadSources.push(String(settingsRaw[r][4]));
  }
  const spCfgMatch = salespeopleList.find(

  s => s.name.toLowerCase() === (user.fullName || '').toLowerCase() || s.name.toLowerCase() === (user.username || '').toLowerCase()
);
if (spCfgMatch && spCfgMatch.target > 0) {
  user.monthlyTarget = spCfgMatch.target;
}

  // Dashboard (filter dates always readable; KPIs/Team Revenue hidden for Salesperson)
  const dashRaw = readRange(SHEETS.DASH, 'B2:N29');
  const filterRow = dashRaw[2] || [];
  const kpiRow = dashRaw[5] || [];
  const monthly = [];
  const segments = [];
  if (!isSalesperson) {
    for (let r = 22; r <= 27; r++) {
      if (dashRaw[r] && dashRaw[r][4]) {
        monthly.push({ month: fmtDateISO_(dashRaw[r][4]), revenue: Number(dashRaw[r][5]) || 0, orders: Number(dashRaw[r][6]) || 0 });
      }
    }
    for (let r = 22; r <= 23; r++) {
      if (dashRaw[r] && dashRaw[r][0]) {
        segments.push({ segment: String(dashRaw[r][0]), revenue: Number(dashRaw[r][1]) || 0, customers: Number(dashRaw[r][2]) || 0 });
      }
    }
  }

  const ownerDash = {
    dateFilter: filterRow[1] || 'Last 30 Days',
    customStart: fmtDateISO_(filterRow[3]) || '2026-12-01',
    customEnd: fmtDateISO_(filterRow[5]) || '2026-12-09',
    activeStart: fmtDateISO_(filterRow[7]),
    activeEnd: fmtDateISO_(filterRow[9]),
    kpis: isSalesperson ? [] : [
      { label: 'Total Revenue (Filtered)', value: kpiRow[0] || 0, isCurrency: true },
      { label: "Today's Revenue", value: kpiRow[2] || 0, isCurrency: true },
      { label: "This Week's Revenue", value: kpiRow[4] || 0, isCurrency: true },
      { label: "This Month's Revenue", value: kpiRow[6] || 0, isCurrency: true },
      { label: 'Total Orders (Filtered)', value: kpiRow[8] || 0, isCurrency: false },
      { label: 'Total Customers', value: kpiRow[10] || 0, isCurrency: false },
      { label: 'New Customers (Filtered)', value: kpiRow[12] || 0, isCurrency: false }
    ],
    monthly,
    segments
  };

  // Customers (server-side filtered for Salesperson)
  const custRaw = readRange(SHEETS.CUSTOMERS, 'A1:Q100');
  const customers = [];
  for (let r = 1; r < custRaw.length; r++) {
    const row = custRaw[r];
    if (row && row[0] && String(row[0]).startsWith('CUST-')) {
      const sp = String(row[5] || '').trim();
      if (isSalesperson && sp.toLowerCase() !== myName) continue;
      customers.push({
        rowIndex: r + 1,
        id: String(row[0]),
        name: String(row[1] || ''),
        mobile: row[2] ? String(Math.round(Number(row[2]))) : '',
        firstPurchase: fmtDateISO_(row[3]),
        lastPurchase: fmtDateISO_(row[4]),
        salesperson: sp,
        type: String(row[6] || ''),
        source: String(row[7] || ''),
        totalOrders: Number(row[8]) || 0,
        ltv: Number(row[9]) || 0,
        aov: Number(row[10]) || 0,
        topCategory: String(row[11] || ''),
        lastProduct: String(row[12] || ''),
        daysSinceLast: Number(row[13]) || 0,
        status: String(row[14] || ''),
        lastContacted: fmtDateISO_(row[15]),
        nextFollowUp: fmtDateISO_(row[16])
      });
    }
  }

  // Leads (server-side filtered for Salesperson)
  const leadRaw = readRange(SHEETS.LEADS, 'A1:V101');
  const leads = [];
  for (let r = 1; r < leadRaw.length; r++) {
    const row = leadRaw[r];
    if (row && row[0] && String(row[0]).startsWith('LEAD-')) {
      const sp = String(row[4] || '').trim();
      if (isSalesperson && sp.toLowerCase() !== myName) continue;
      leads.push({
        rowIndex: r + 1,
        id: String(row[0]),
        dateReceived: fmtDateISO_(row[1]),
        customerName: String(row[2] || ''),
        mobile: row[3] ? String(Math.round(Number(row[3]))) : '',
        salesperson: sp,
        source: String(row[5] || ''),
        category: String(row[6] || ''),
        product: String(row[7] || ''),
        estValue: Number(row[8]) || 0,
        temperature: String(row[9] || ''),
        stage: String(row[10] || 'New Enquiry'),
        lastContacted: fmtDateISO_(row[11]),
        nextFollowUp: fmtDateISO_(row[12]),
        followUpCount: Number(row[13]) || 0,
        remarks: String(row[14] || ''),
        conversionStatus: String(row[15] || ''),
        daysOpen: Number(row[16]) || 0
      });
    }
  }

  const funnelSummary = [];
  if (!isSalesperson) {
    for (let r = 2; r <= 10; r++) {
      const row = leadRaw[r];
      if (row && row[18]) {
        funnelSummary.push({
          stage: String(row[18]),
          count: Number(row[19]) || 0,
          value: Number(row[20]) || 0,
          pct: Number(row[21]) || 0
        });
      }
    }
  }

  // Transactions (server-side filtered for Salesperson)
  const txnRaw = readRange(SHEETS.TXNS, 'A1:Q100');
  const transactions = [];
  for (let r = 1; r < txnRaw.length; r++) {
    const row = txnRaw[r];
    if (row && row[0] && String(row[0]).startsWith('TXN-')) {
      const sp = String(row[12] || '').trim();
      if (isSalesperson && sp.toLowerCase() !== myName) continue;
      transactions.push({
        rowIndex: r + 1,
        id: String(row[0]),
        date: fmtDateISO_(row[1]),
        customerId: String(row[2] || ''),
        mobile: row[3] ? String(Math.round(Number(row[3]))) : '',
        customerName: String(row[4] || ''),
        category: String(row[5] || ''),
        product: String(row[6] || ''),
        qty: Number(row[7]) || 0,
        orderValue: Number(row[8]) || 0,
        paymentStatus: String(row[9] || ''),
        amountPaid: Number(row[10]) || 0,
        orderStatus: String(row[11] || ''),
        salesperson: sp,
        pendingAmount: Number(row[15]) || 0,
        remarks: String(row[16] || '')
      });
    }
  }

  // Follow-ups (server-side filtered for Salesperson)
  const fuRaw = readRange(SHEETS.FOLLOWUPS, 'A1:M100');
  const followUps = [];
  for (let r = 1; r < fuRaw.length; r++) {
    const row = fuRaw[r];
    if (row && row[0] && String(row[0]).startsWith('FU-')) {
      const sp = String(row[5] || '').trim();
      if (isSalesperson && sp.toLowerCase() !== myName) continue;
      followUps.push({
        rowIndex: r + 1,
        id: String(row[0]),
        customerName: String(row[1] || ''),
        mobile: row[2] ? String(Math.round(Number(row[2]))) : '',
        date: fmtDateISO_(row[3]),
        time: String(row[4] || ''),
        salesperson: sp,
        method: String(row[6] || ''),
        outcome: String(row[7] || ''),
        nextDate: fmtDateISO_(row[8]),
        nextAction: String(row[9] || ''),
        feedback: String(row[10] || ''),
        status: String(row[11] || 'Upcoming')
      });
    }
  }

  // Repeat & VIP (server-side filtered for Salesperson)
  const repRaw = readRange(SHEETS.REPEAT, 'A1:M60');
  const repeatCustomers = [];
  for (let r = 4; r < repRaw.length; r++) {
    const row = repRaw[r];
    if (row && row[0] && String(row[0]).startsWith('CUST-')) {
      const sp = String(row[3] || '').trim();
      if (isSalesperson && sp.toLowerCase() !== myName) continue;
      repeatCustomers.push({
        rowIndex: r + 1,
        id: String(row[0]),
        name: String(row[1] || ''),
        mobile: row[2] ? String(Math.round(Number(row[2]))) : '',
        salesperson: sp,
        lastPurchase: fmtDateISO_(row[4]),
        totalOrders: Number(row[5]) || 0,
        ltv: Number(row[6]) || 0,
        avgGap: Number(row[7]) || 0,
        expectedNext: fmtDateISO_(row[8]),
        frequency: String(row[9] || ''),
        lastCategory: String(row[10] || ''),
        classification: String(row[11] || ''),
        alert: String(row[12] || '')
      });
    }
  }

  const vipRaw = readRange(SHEETS.VIP, 'A1:M55');
  const vipCustomers = [];
  for (let r = 4; r < vipRaw.length; r++) {
    const row = vipRaw[r];
    if (row && row[0] && String(row[0]).startsWith('CUST-')) {
      const sp = String(row[3] || '').trim();
      if (isSalesperson && sp.toLowerCase() !== myName) continue;
      vipCustomers.push({
        rowIndex: r + 1,
        id: String(row[0]),
        name: String(row[1] || ''),
        mobile: row[2] ? String(Math.round(Number(row[2]))) : '',
        salesperson: sp,
        highestOrder: Number(row[4]) || 0,
        ltv: Number(row[5]) || 0,
        totalOrders: Number(row[6]) || 0,
        lastPurchase: fmtDateISO_(row[7]),
        topCategory: String(row[8] || ''),
        aov: Number(row[9]) || 0,
        daysSince: Number(row[10]) || 0,
        relStatus: String(row[11] || ''),
        qualification: String(row[12] || '')
      });
    }
  }

  const vipInactRaw = readRange(SHEETS.VIP_INACT, 'A1:L60');
  const vipInactive = [];
  for (let r = 4; r < vipInactRaw.length; r++) {
    const row = vipInactRaw[r];
    if (row && row[0] && String(row[0]).startsWith('CUST-')) {
      const sp = String(row[3] || '').trim();
      if (isSalesperson && sp.toLowerCase() !== myName) continue;
      vipInactive.push({
        rowIndex: r + 1,
        id: String(row[0]),
        name: String(row[1] || ''),
        mobile: row[2] ? String(Math.round(Number(row[2]))) : '',
        salesperson: sp,
        ltv: Number(row[4]) || 0,
        lastPurchase: fmtDateISO_(row[5]),
        daysSince: Number(row[6]) || 0,
        tier: String(row[7] || ''),
        lastFollowUp: fmtDateISO_(row[8]),
        nextFollowUp: fmtDateISO_(row[9]),
        feedback: String(row[10] || ''),
        status: String(row[11] || '')
      });
    }
  }

  // Category Sales & Salesperson Performance (Manager & Super Admin only)
  const categorySales = [];
  const salespeoplePerf = [];
  let adminData = null;

  if (!isSalesperson) {
    const catRaw = readRange(SHEETS.CAT_SALES, 'A1:J22');
    for (let r = 4; r <= 7; r++) {
      const row = catRaw[r];
      if (row && row[0] && row[0] !== 'TOTAL') {
        categorySales.push({
          category: String(row[0]),
          revenue: Number(row[1]) || 0,
          share: Number(row[2]) || 0,
          orders: Number(row[3]) || 0,
          aov: Number(row[5]) || 0
        });
      }
    }

    const spRaw = readRange(SHEETS.SP_PERF, 'B2:S19');
    const perfMap = {};
    for (let r = 10; r <= 16; r++) {
      const row = spRaw[r];
      if (row && row[0] && row[0] !== 'TOTAL') {
        perfMap[String(row[0]).trim()] = {
          name: String(row[0]).trim(),
          revenue: Number(row[1]) || 0,
          orders: Number(row[2]) || 0,
          newCust: Number(row[3]) || 0,
          repeatCust: Number(row[4]) || 0,
          vips: Number(row[5]) || 0,
          leadsAssigned: Number(row[6]) || 0,
          hotLeads: Number(row[8]) || 0,
          followUpsDone: Number(row[11]) || 0,
          overdueFollowUps: Number(row[12]) || 0,
          leadsConverted: Number(row[13]) || 0,
          conversionPct: Number(row[15]) || 0,
          aov: Number(row[16]) || 0
        };
      }
    }
    salespeopleList.forEach(cfg => {
      salespeoplePerf.push(perfMap[cfg.name] || {
        name: cfg.name, revenue: 0, orders: 0, newCust: 0, repeatCust: 0, vips: 0,
        leadsAssigned: 0, hotLeads: 0, followUpsDone: 0, overdueFollowUps: 0, leadsConverted: 0, conversionPct: 0, aov: 0
      });
    });

    // Merge Won / Converted leads (not yet in SALES TRANSACTIONS) into Executive KPIs, Team, & Category Sales
    const wonExtraLeads = leads.filter(l => {
      const isWon = l.stage === 'Won / Converted' || l.conversionStatus === 'Converted';
      if (!isWon) return false;
      return !transactions.some(t =>
        t.orderStatus !== 'Cancelled' &&
        ((l.mobile && t.mobile === l.mobile) ||
         (l.customerName && t.customerName.toLowerCase() === l.customerName.toLowerCase()))
      );
    });

    if (wonExtraLeads.length > 0) {
      const todayD = todayStr_();
      const monthPref = todayD.slice(0, 7);
      let extraTotalRev = 0, extraTodayRev = 0, extraMonthRev = 0, extraOrders = 0;

      wonExtraLeads.forEach(l => {
        const val = Number(l.estValue) || 0;
        const dStr = l.dateReceived || todayD;
        const inRange = (!ownerDash.activeStart || dStr >= ownerDash.activeStart) &&
                        (!ownerDash.activeEnd || dStr <= ownerDash.activeEnd);
        if (inRange) {
          extraTotalRev += val;
          extraOrders += 1;
        }
        if (dStr === todayD) extraTodayRev += val;
        if (dStr.startsWith(monthPref)) extraMonthRev += val;

        // Add to Salesperson Performance
        const spObj = salespeoplePerf.find(s => s.name.toLowerCase() === (l.salesperson || '').toLowerCase());
        if (spObj) {
          spObj.revenue += val;
          spObj.orders += 1;
          spObj.aov = spObj.orders > 0 ? Math.round(spObj.revenue / spObj.orders) : 0;
        }

        // Add to Category Sales
        const catObj = categorySales.find(c => c.category.toLowerCase() === (l.category || '').toLowerCase());
        if (catObj) {
          catObj.revenue += val;
          catObj.orders += 1;
        }

        // Add to Monthly Trajectory
        const mPref = dStr.slice(0, 7);
        const mObj = ownerDash.monthly.find(m => (m.month || '').startsWith(mPref));
        if (mObj) {
          mObj.revenue += val;
          mObj.orders += 1;
        }
      });

      // Update Executive KPI cards
      if (ownerDash.kpis.length >= 5) {
        ownerDash.kpis[0].value = (Number(ownerDash.kpis[0].value) || 0) + extraTotalRev;
        ownerDash.kpis[1].value = (Number(ownerDash.kpis[1].value) || 0) + extraTodayRev;
        ownerDash.kpis[2].value = (Number(ownerDash.kpis[2].value) || 0) + extraTodayRev;
        ownerDash.kpis[3].value = (Number(ownerDash.kpis[3].value) || 0) + extraMonthRev;
        ownerDash.kpis[4].value = (Number(ownerDash.kpis[4].value) || 0) + extraOrders;
      }

      // Recalculate Category Share %
      const totalCatRev = categorySales.reduce((s, c) => s + c.revenue, 0);
      if (totalCatRev > 0) {
        categorySales.forEach(c => { c.share = c.revenue / totalCatRev; });
      }
    }

    // User Accounts (never send salt or passwordHash!)
    const uRaw = readRange(SHEETS.USERS, 'A1:K25');
    const userAccounts = [];
    for (let r = 1; r < uRaw.length; r++) {
      const row = uRaw[r];
      if (row && row[0] && String(row[0]).startsWith('USR-')) {
        userAccounts.push({
          rowIndex: r + 1,
          userId: String(row[0]),
          username: String(row[1]),
          fullName: String(row[2]),
          role: String(row[3]),
          status: String(row[7]),
          monthlyTarget: Number(row[8]) || 0,
          lastLogin: String(row[9] || ''),
          createdDate: fmtDateISO_(row[10])
        });
      }
    }

    const logRaw = readRange(SHEETS.LOGS, 'A1:P200');
    const activityLogs = [];
    for (let r = 1; r < logRaw.length; r++) {
      const row = logRaw[r];
      if (row && row[0]) {
        activityLogs.push({
          logId: String(row[0]),
          timestamp: String(row[1]),
          userId: String(row[2]),
          username: String(row[3]),
          role: String(row[4]),
          eventType: String(row[5]),
          actionStatus: String(row[6]),
          targetSheet: String(row[7]),
          recordId: String(row[8]),
          fingerprint: String(row[9]),
          browserOs: String(row[10]),
          sessionId: String(row[11]),
          details: String(row[12]),
          prevVal: String(row[13]),
          newVal: String(row[14]),
          source: String(row[15])
        });
      }
    }
    activityLogs.reverse();

    const sesRaw = readRange(SHEETS.SESSIONS, 'A1:F50');
    const activeSessions = [];
    for (let r = 1; r < sesRaw.length; r++) {
      const row = sesRaw[r];
      if (row && row[0]) {
        activeSessions.push({
          tokenMask: String(row[0]).slice(0, 10) + '…',
          userId: String(row[1]),
          role: String(row[2]),
          fingerprint: String(row[3]),
          loginTime: String(row[4]),
          expiresAt: String(row[5])
        });
      }
    }

    let deviceApprovals = [];
    if (user.role === 'Super Admin') {
      const devRaw = readRange(SHEETS.DEVICES, 'A1:L60');
      for (let r = 1; r < devRaw.length; r++) {
        const row = devRaw[r];
        if (row && row[0]) {
          deviceApprovals.push({
            rowIndex: r + 1,
            approvalId: String(row[0]),
            userId: String(row[1]),
            username: String(row[2]),
            fingerprint: String(row[3]),
            deviceName: String(row[4]),
            browser: String(row[5]),
            os: String(row[6]),
            networkHint: String(row[7]),
            status: String(row[8]),
            requestedAt: String(row[9]),
            approvedBy: String(row[10]),
            approvedAt: String(row[11])
          });
        }
      }
    }

    adminData = { userAccounts, deviceApprovals, activityLogs, activeSessions };
  }

  return {
    success: true,
    user,
    settings: {
      salespeopleList,
      salespeople: salespeopleList.map(s => s.name),
      categories: categories.length ? categories : ['Raw Material', 'Machine', 'DTF Printer', 'Sublimation Printer'],
      leadSources: leadSources.length ? leadSources : ['Instagram', 'Website', 'YouTube', 'Old Customer'],
      datePresets: ['Today', 'Yesterday', 'Last 7 Days', 'Last 30 Days', 'This Month', 'Last Month', 'Custom Date Range']
    },
    ownerDash,
    salespeoplePerf,
    categorySales,
    customers,
    leads,
    funnelSummary,
    transactions,
    followUps,
    repeatCustomers,
    vipCustomers,
    vipInactive,
    adminData
  };
}

function updateDateFilter(token, fp, preset, customStart, customEnd) {
  const sess = validateSession_(token, fp);
  if (!sess.valid) return { success: false, code: 'UNAUTHORIZED' };
  if (sess.user.role === 'Salesperson') return { success: false, message: 'Forbidden' };
  const sh = ss_().getSheetByName(SHEETS.DASH);
  sh.getRange('C4').setValue(preset);
  if (preset === 'Custom Date Range' && customStart && customEnd) {
    sh.getRange('E4').setValue(new Date(customStart));
    sh.getRange('G4').setValue(new Date(customEnd));
  }
  SpreadsheetApp.flush();
  return getCrmData(token, fp);
}

function moveLeadStage(token, fp, rowIndex, newStage) {
  const sess = validateSession_(token, fp);
  if (!sess.valid) return { success: false, code: 'UNAUTHORIZED' };
  const sh = ss_().getSheetByName(SHEETS.LEADS);
  const owner = String(sh.getRange(rowIndex, 5).getValue()).trim();
  const myName = (sess.user.fullName || sess.user.username).trim();
  if (sess.user.role === 'Salesperson' && owner.toLowerCase() !== myName.toLowerCase()) {
    return { success: false, message: 'Forbidden: Not your lead.' };
  }
  const prev = sh.getRange(rowIndex, 11).getValue();
  sh.getRange(rowIndex, 11).setValue(newStage);
  sh.getRange(rowIndex, 26, 1, 2).setValues([[sess.user.username, todayStr_()]]);
  logActivity_(sess.user.userId, sess.user.username, sess.user.role, 'LEAD_STAGE_CHANGE', 'Success', SHEETS.LEADS, sh.getRange(rowIndex, 1).getValue(), fp, '', token, 'Moved lead stage', prev, newStage);
  SpreadsheetApp.flush();
  return getCrmData(token, fp);
}

function saveLead(token, fp, payload, isEdit, rowIndex) {
  const sess = validateSession_(token, fp);
  if (!sess.valid) return { success: false, code: 'UNAUTHORIZED' };
  const ss = ss_();
  const sh = ss.getSheetByName(SHEETS.LEADS);
  const myName = (sess.user.fullName || sess.user.username).trim();
  const assignedSp = sess.user.role === 'Salesperson' ? myName : (payload.salesperson || myName);
  const today = new Date();

  if (isEdit && rowIndex) {
    const owner = String(sh.getRange(rowIndex, 5).getValue()).trim();
    if (sess.user.role === 'Salesperson' && owner.toLowerCase() !== myName.toLowerCase()) {
      return { success: false, message: 'Forbidden: Not your lead.' };
    }
    sh.getRange(rowIndex, 3).setValue(payload.customerName);
    sh.getRange(rowIndex, 4).setValue(payload.mobile ? Number(payload.mobile) : '');
    sh.getRange(rowIndex, 5).setValue(assignedSp);
    sh.getRange(rowIndex, 6).setValue(payload.source);
    sh.getRange(rowIndex, 7).setValue(payload.category);
    sh.getRange(rowIndex, 8).setValue(payload.product);
    sh.getRange(rowIndex, 9).setValue(Number(payload.estValue) || 0);
    sh.getRange(rowIndex, 10).setValue(payload.temperature);
    sh.getRange(rowIndex, 11).setValue(payload.stage);
    sh.getRange(rowIndex, 13).setValue(payload.nextFollowUp ? new Date(payload.nextFollowUp) : '');
    sh.getRange(rowIndex, 15).setValue(payload.remarks || '');
    sh.getRange(rowIndex, 26, 1, 2).setValues([[sess.user.username, todayStr_()]]);
  } else {
    const colA = sh.getRange('A1:A100').getValues();
    let nextRow = 2, maxNum = 0;
    for (let i = 1; i < colA.length; i++) {
      const v = String(colA[i][0] || '');
      if (v.startsWith('LEAD-')) {
        nextRow = i + 2;
        const n = parseInt(v.replace('LEAD-', ''), 10);
        if (!isNaN(n) && n > maxNum) maxNum = n;
      }
    }
    const leadId = 'LEAD-' + String(maxNum + 1).padStart(4, '0');
    sh.getRange(nextRow, 1, 1, 15).setValues([[
      leadId, today, payload.customerName, payload.mobile ? Number(payload.mobile) : '',
      assignedSp, payload.source, payload.category, payload.product,
      Number(payload.estValue) || 0, payload.temperature, payload.stage, today,
      payload.nextFollowUp ? new Date(payload.nextFollowUp) : '', 0, payload.remarks || ''
    ]]);
    sh.getRange(nextRow, 23, 1, 5).setValues([[sess.user.userId, sess.user.username, todayStr_(), sess.user.username, todayStr_()]]);

    // Sync to Master Customer Database if new mobile
    const custSh = ss.getSheetByName(SHEETS.CUSTOMERS);
    const custData = custSh.getRange('A1:C100').getValues();
    let custNext = 2, custMax = 0, exists = false;
    const mobStr = payload.mobile ? String(Math.round(Number(payload.mobile))) : '';
    for (let i = 1; i < custData.length; i++) {
      const cid = String(custData[i][0] || '');
      if (cid.startsWith('CUST-')) {
        custNext = i + 2;
        const cn = parseInt(cid.replace('CUST-', ''), 10);
        if (!isNaN(cn) && cn > custMax) custMax = cn;
        const cmob = custData[i][2] ? String(Math.round(Number(custData[i][2]))) : '';
        if ((mobStr && cmob === mobStr) || String(custData[i][1]).toLowerCase() === String(payload.customerName).toLowerCase()) {
          exists = true;
        }
      }
    }
    if (!exists && payload.customerName) {
      const newCid = 'CUST-' + String(custMax + 1).padStart(4, '0');
      custSh.getRange(custNext, 1, 1, 8).setValues([[newCid, payload.customerName, payload.mobile ? Number(payload.mobile) : '', '', '', assignedSp, 'Online', payload.source]]);
      custSh.getRange(custNext, 18, 1, 5).setValues([[sess.user.userId, sess.user.username, todayStr_(), sess.user.username, todayStr_()]]);
    }

    // Sync to Follow-up Tracker if nextFollowUp is set
    if (payload.nextFollowUp) {
      const fuSh = ss.getSheetByName(SHEETS.FOLLOWUPS);
      const fuA = fuSh.getRange('A1:A100').getValues();
      let fuNext = 2, fuMax = 0;
      for (let i = 1; i < fuA.length; i++) {
        const fid = String(fuA[i][0] || '');
        if (fid.startsWith('FU-')) {
          fuNext = i + 2;
          const fn = parseInt(fid.replace('FU-', ''), 10);
          if (!isNaN(fn) && fn > fuMax) fuMax = fn;
        }
      }
      const newFid = 'FU-' + String(fuMax + 1).padStart(4, '0');
      fuSh.getRange(fuNext, 1, 1, 10).setValues([[
        newFid, payload.customerName, payload.mobile ? Number(payload.mobile) : '', today,
        Utilities.formatDate(today, TZ, 'HH:mm:ss'), assignedSp, 'Call', 'Interested',
        new Date(payload.nextFollowUp), `Follow up on ${payload.product || payload.category || 'lead'}`
      ]]);
      fuSh.getRange(fuNext, 22, 1, 5).setValues([[sess.user.userId, sess.user.username, todayStr_(), sess.user.username, todayStr_()]]);
    }
  }
  SpreadsheetApp.flush();
  return getCrmData(token, fp);
}

function deleteLead(token, fp, rowIndex) {
  const sess = validateSession_(token, fp);
  if (!sess.valid) return { success: false, code: 'UNAUTHORIZED' };
  const sh = ss_().getSheetByName(SHEETS.LEADS);
  const owner = String(sh.getRange(rowIndex, 5).getValue()).trim();
  const myName = (sess.user.fullName || sess.user.username).trim();
  if (sess.user.role === 'Salesperson' && owner.toLowerCase() !== myName.toLowerCase()) {
    return { success: false, message: 'Forbidden' };
  }
  sh.deleteRow(rowIndex);
  SpreadsheetApp.flush();
  return getCrmData(token, fp);
}

function saveFollowUp(token, fp, payload, isEdit, rowIndex) {
  const sess = validateSession_(token, fp);
  if (!sess.valid) return { success: false, code: 'UNAUTHORIZED' };
  const sh = ss_().getSheetByName(SHEETS.FOLLOWUPS);
  const myName = (sess.user.fullName || sess.user.username).trim();
  const assignedSp = sess.user.role === 'Salesperson' ? myName : (payload.salesperson || myName);
  const today = new Date();

  if (isEdit && rowIndex) {
    const owner = String(sh.getRange(rowIndex, 6).getValue()).trim();
    if (sess.user.role === 'Salesperson' && owner.toLowerCase() !== myName.toLowerCase()) {
      return { success: false, message: 'Forbidden' };
    }
    sh.getRange(rowIndex, 2).setValue(payload.customerName);
    sh.getRange(rowIndex, 3).setValue(payload.mobile ? Number(payload.mobile) : '');
    sh.getRange(rowIndex, 6).setValue(assignedSp);
    sh.getRange(rowIndex, 7).setValue(payload.method);
    sh.getRange(rowIndex, 9).setValue(payload.nextDate ? new Date(payload.nextDate) : today);
    sh.getRange(rowIndex, 10).setValue(payload.nextAction);
    sh.getRange(rowIndex, 25, 1, 2).setValues([[sess.user.username, todayStr_()]]);
  } else {
    const colA = sh.getRange('A1:A100').getValues();
    let nextRow = 2, maxNum = 0;
    for (let i = 1; i < colA.length; i++) {
      const v = String(colA[i][0] || '');
      if (v.startsWith('FU-')) {
        nextRow = i + 2;
        const n = parseInt(v.replace('FU-', ''), 10);
        if (!isNaN(n) && n > maxNum) maxNum = n;
      }
    }
    const fuId = 'FU-' + String(maxNum + 1).padStart(4, '0');
    sh.getRange(nextRow, 1, 1, 10).setValues([[
      fuId, payload.customerName, payload.mobile ? Number(payload.mobile) : '', today,
      Utilities.formatDate(today, TZ, 'HH:mm:ss'), assignedSp, payload.method, 'Interested',
      payload.nextDate ? new Date(payload.nextDate) : today, payload.nextAction
    ]]);
    sh.getRange(nextRow, 22, 1, 5).setValues([[sess.user.userId, sess.user.username, todayStr_(), sess.user.username, todayStr_()]]);
  }
  SpreadsheetApp.flush();
  return getCrmData(token, fp);
}

function updateFollowUpLeadOutcome(token, fp, rowIndex, outcome, targetLeadStage) {
  const sess = validateSession_(token, fp);
  if (!sess.valid) return { success: false, code: 'UNAUTHORIZED' };
  const ss = ss_();
  const fuSh = ss.getSheetByName(SHEETS.FOLLOWUPS);
  const owner = String(fuSh.getRange(rowIndex, 6).getValue()).trim();
  const myName = (sess.user.fullName || sess.user.username).trim();
  if (sess.user.role === 'Salesperson' && owner.toLowerCase() !== myName.toLowerCase()) {
    return { success: false, message: 'Forbidden' };
  }
  const custName = String(fuSh.getRange(rowIndex, 2).getValue()).trim().toLowerCase();
  const mobVal = fuSh.getRange(rowIndex, 3).getValue();
  const mobStr = mobVal ? String(Math.round(Number(mobVal))) : '';

  fuSh.getRange(rowIndex, 8).setValue(outcome);
  fuSh.getRange(rowIndex, 25, 1, 2).setValues([[sess.user.username, todayStr_()]]);

  if (targetLeadStage) {
    const leadSh = ss.getSheetByName(SHEETS.LEADS);
    const lRows = leadSh.getRange('A1:E100').getValues();
    for (let i = 1; i < lRows.length; i++) {
      const lName = String(lRows[i][2] || '').trim().toLowerCase();
      const lMob = lRows[i][3] ? String(Math.round(Number(lRows[i][3]))) : '';
      if ((mobStr && lMob === mobStr) || (custName && lName === custName)) {
        leadSh.getRange(i + 1, 11).setValue(targetLeadStage);
        leadSh.getRange(i + 1, 26, 1, 2).setValues([[sess.user.username, todayStr_()]]);
        break;
      }
    }
  }
  SpreadsheetApp.flush();
  return getCrmData(token, fp);
}

function deleteFollowUp(token, fp, rowIndex) {
  const sess = validateSession_(token, fp);
  if (!sess.valid) return { success: false, code: 'UNAUTHORIZED' };
  const sh = ss_().getSheetByName(SHEETS.FOLLOWUPS);
  const owner = String(sh.getRange(rowIndex, 6).getValue()).trim();
  const myName = (sess.user.fullName || sess.user.username).trim();
  if (sess.user.role === 'Salesperson' && owner.toLowerCase() !== myName.toLowerCase()) {
    return { success: false, message: 'Forbidden' };
  }
  sh.deleteRow(rowIndex);
  SpreadsheetApp.flush();
  return getCrmData(token, fp);
}

function saveTransaction(token, fp, payload) {
  const sess = validateSession_(token, fp);
  if (!sess.valid) return { success: false, code: 'UNAUTHORIZED' };
  const txnSh = ss_().getSheetByName(SHEETS.TXNS);
  const myName = (sess.user.fullName || sess.user.username).trim();
  const assignedSp = sess.user.role === 'Salesperson' ? myName : (payload.salesperson || myName);

  const colA = txnSh.getRange('A1:A100').getValues();
  let nextRow = 2, maxNum = 0;
  for (let i = 1; i < colA.length; i++) {
    const v = String(colA[i][0] || '');
    if (v.startsWith('TXN-')) {
      nextRow = i + 2;
      const n = parseInt(v.replace('TXN-', ''), 10);
      if (!isNaN(n) && n > maxNum) maxNum = n;
    }
  }
  const txnId = 'TXN-' + String(maxNum + 1).padStart(4, '0');
  const today = new Date();
  const val = Number(payload.orderValue) || 0;

  txnSh.getRange(nextRow, 1).setValue(txnId);
  txnSh.getRange(nextRow, 2).setValue(today);
  txnSh.getRange(nextRow, 4).setValue(payload.mobile ? Number(payload.mobile) : '');
  txnSh.getRange(nextRow, 6).setValue(payload.category);
  txnSh.getRange(nextRow, 7).setValue(payload.product);
  txnSh.getRange(nextRow, 8).setValue(Number(payload.qty) || 1);
  txnSh.getRange(nextRow, 9).setValue(val);
  txnSh.getRange(nextRow, 10).setValue('Paid');
  txnSh.getRange(nextRow, 11).setValue(val);
  txnSh.getRange(nextRow, 12).setValue('Confirmed');
  txnSh.getRange(nextRow, 13).setValue(assignedSp);
  txnSh.getRange(nextRow, 14).setValue('Online');
  txnSh.getRange(nextRow, 15).setValue('Old Customer');
  txnSh.getRange(nextRow, 18, 1, 5).setValues([[sess.user.userId, sess.user.username, todayStr_(), sess.user.username, todayStr_()]]);

  SpreadsheetApp.flush();
  return getCrmData(token, fp);
}

function saveSalespersonSetting(token, fp, name, target, isEdit, rowIndex) {
  const sess = validateSession_(token, fp);
  if (!sess.valid || sess.user.role === 'Salesperson') return { success: false, message: 'Forbidden' };

  const ss = ss_();
  const sh = ss.getSheetByName(SHEETS.SETTINGS);
  const numTarget = Number(target) || 0;

  if (isEdit && rowIndex) {
    sh.getRange(rowIndex, 1, 1, 2).setValues([[name, numTarget]]);
  } else {
    const vals = sh.getRange('A5:A16').getValues();
    let targetRow = 12;
    for (let i = 0; i < vals.length; i++) {
      if (!vals[i][0] || String(vals[i][0]).trim() === '') {
        targetRow = i + 5;
        break;
      }
    }
    sh.getRange(targetRow, 1, 1, 2).setValues([[name, numTarget]]);
  }

  // Also sync Monthly Target (Col I) into USER ACCOUNTS
  const uSh = ss.getSheetByName(SHEETS.USERS);
  const uRows = uSh.getDataRange().getValues();
  const cleanName = String(name || '').trim().toLowerCase();
  for (let i = 1; i < uRows.length; i++) {
    const uname = String(uRows[i][1] || '').trim().toLowerCase();
    const fname = String(uRows[i][2] || '').trim().toLowerCase();
    if (uname === cleanName || fname === cleanName) {
      uSh.getRange(i + 1, 9).setValue(numTarget);
      break;
    }
  }

  SpreadsheetApp.flush();
  return getCrmData(token, fp);
} 

function removeSalespersonSetting(token, fp, rowIndex) {
  const sess = validateSession_(token, fp);
  if (!sess.valid || sess.user.role === 'Salesperson') return { success: false, message: 'Forbidden' };
  ss_().getSheetByName(SHEETS.SETTINGS).getRange(rowIndex, 1, 1, 3).setValues([['', '', '']]);
  SpreadsheetApp.flush();
  return getCrmData(token, fp);
}

function saveEmployee(token, fp, payload, isEdit, rowIndex) {
  const sess = validateSession_(token, fp);
  if (!sess.valid || sess.user.role === 'Salesperson') return { success: false, message: 'Forbidden' };
  if (sess.user.role === 'Manager' && payload.role !== 'Salesperson') {
    return { success: false, message: 'Managers can only manage Salesperson accounts.' };
  }

  const ss = ss_();
  const sh = ss.getSheetByName(SHEETS.USERS);
  const numTarget = Number(payload.monthlyTarget) || 0;

  if (isEdit && rowIndex) {
    const existingRole = String(sh.getRange(rowIndex, 4).getValue());
    if (sess.user.role === 'Manager' && existingRole !== 'Salesperson') {
      return { success: false, message: 'Forbidden' };
    }
    sh.getRange(rowIndex, 2, 1, 3).setValues([[payload.username, payload.fullName, payload.role]]);
    sh.getRange(rowIndex, 9).setValue(numTarget);
    if (payload.password) {
      const s = genSalt_();
      sh.getRange(rowIndex, 5, 1, 3).setValues([[s, sha256Hex_(s + payload.password), true]]);
    }
    logActivity_(sess.user.userId, sess.user.username, sess.user.role, 'USER_UPDATED', 'Success', SHEETS.USERS, payload.userId, fp, '', token, `Updated ${payload.username}`);
  } else {
    const colA = sh.getRange('A1:A30').getValues();
    let maxNum = 0;
    for (let i = 1; i < colA.length; i++) {
      const v = String(colA[i][0] || '');
      if (v.startsWith('USR-')) {
        const n = parseInt(v.replace('USR-', ''), 10);
        if (!isNaN(n) && n > maxNum) maxNum = n;
      }
    }
    const uid = 'USR-' + String(maxNum + 1).padStart(3, '0');
    const s = genSalt_();
    const h = sha256Hex_(s + (payload.password || 'Welcome123'));
    sh.appendRow([uid, payload.username, payload.fullName, payload.role, s, h, true, 'Active', numTarget, '', todayStr_()]);
    logActivity_(sess.user.userId, sess.user.username, sess.user.role, 'USER_CREATED', 'Success', SHEETS.USERS, uid, fp, '', token, `Created ${payload.role} ${payload.username}`);
  }

  // Also sync Monthly Target (Col B) into SETTINGS & CONFIGURATION
  const setSh = ss.getSheetByName(SHEETS.SETTINGS);
  const spVals = setSh.getRange('A5:A16').getValues();
  const uNameLow = String(payload.username || '').trim().toLowerCase();
  const fNameLow = String(payload.fullName || '').trim().toLowerCase();
  for (let i = 0; i < spVals.length; i++) {
    const spLow = String(spVals[i][0] || '').trim().toLowerCase();
    if (spLow && (spLow === uNameLow || spLow === fNameLow)) {
      setSh.getRange(i + 5, 2).setValue(numTarget);
      break;
    }
  }

  SpreadsheetApp.flush();
  return getCrmData(token, fp);
} 

function toggleEmployeeStatus(token, fp, rowIndex, nextStatus) {
  const sess = validateSession_(token, fp);
  if (!sess.valid || sess.user.role === 'Salesperson') return { success: false, message: 'Forbidden' };
  const sh = ss_().getSheetByName(SHEETS.USERS);
  const existingRole = String(sh.getRange(rowIndex, 4).getValue());
  if (sess.user.role === 'Manager' && existingRole !== 'Salesperson') return { success: false, message: 'Forbidden' };
  const prev = sh.getRange(rowIndex, 8).getValue();
  const uid = sh.getRange(rowIndex, 1).getValue();
  sh.getRange(rowIndex, 8).setValue(nextStatus);
  logActivity_(sess.user.userId, sess.user.username, sess.user.role, 'USER_STATUS_CHANGE', 'Success', SHEETS.USERS, uid, fp, '', token, `Changed status to ${nextStatus}`, prev, nextStatus);
  SpreadsheetApp.flush();
  return getCrmData(token, fp);
}

function deleteEmployee(token, fp, rowIndex) {
  const sess = validateSession_(token, fp);
  if (!sess.valid || sess.user.role === 'Salesperson') return { success: false, message: 'Forbidden' };
  const sh = ss_().getSheetByName(SHEETS.USERS);
  const existingRole = String(sh.getRange(rowIndex, 4).getValue());
  if (sess.user.role === 'Manager' && existingRole !== 'Salesperson') return { success: false, message: 'Forbidden' };
  const uid = sh.getRange(rowIndex, 1).getValue();
  sh.deleteRow(rowIndex);
  logActivity_(sess.user.userId, sess.user.username, sess.user.role, 'USER_DELETED', 'Success', SHEETS.USERS, uid, fp, '', token, `Removed user ${uid}`);
  SpreadsheetApp.flush();
  return getCrmData(token, fp);
}

function updateDeviceStatus(token, fp, rowIndex, newStatus) {
  const sess = validateSession_(token, fp);
  if (!sess.valid || sess.user.role !== 'Super Admin') return { success: false, message: 'Forbidden' };
  const sh = ss_().getSheetByName(SHEETS.DEVICES);
  const appId = sh.getRange(rowIndex, 1).getValue();
  const prev = sh.getRange(rowIndex, 9).getValue();
  sh.getRange(rowIndex, 9).setValue(newStatus);
  if (newStatus === 'Approved') {
    sh.getRange(rowIndex, 11, 1, 2).setValues([[sess.user.username, nowStr_()]]);
  }
  logActivity_(sess.user.userId, sess.user.username, sess.user.role, 'DEVICE_' + newStatus.toUpperCase(), 'Success', SHEETS.DEVICES, appId, fp, '', token, `Device ${newStatus}`, prev, newStatus);
  SpreadsheetApp.flush();
  return getCrmData(token, fp);
}