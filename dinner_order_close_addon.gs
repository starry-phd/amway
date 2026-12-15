// 追加功能：關閉／開放點餐＋公告、復原（v3）
// 用法：在 Apps Script 左側按「＋ → 指令碼」新增檔案，貼上本檔全部內容。
// 原本的「程式碼.gs」不用改：本檔放在後面，同名函式會以本檔為準。

const ADDON_ADMIN_PASSWORD = '122';
const ADDON_CACHE_KEY = 'orders_json_v3';
const ADDON_API_VERSION = 3;

function getStatus() {
  const p = PropertiesService.getScriptProperties();
  return { closed: p.getProperty('closed') === '1', notice: p.getProperty('notice') || '' };
}

function refreshCache() {
  const json = JSON.stringify({ version: ADDON_API_VERSION, status: getStatus(), orders: readAllOrdersFromSheet() });
  try {
    CacheService.getScriptCache().put(ADDON_CACHE_KEY, json, CACHE_SECONDS);
  } catch (err) {}
  return json;
}

function getOrdersJson() {
  const cached = CacheService.getScriptCache().get(ADDON_CACHE_KEY);
  return cached || refreshCache();
}

function clearCache() {
  CacheService.getScriptCache().remove(ADDON_CACHE_KEY);
}

function doGet() {
  return textOut(getOrdersJson());
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const body = JSON.parse(e.postData.contents);
    const sheet = getSheet();
    const action = body.action;
    ensureHeaders(sheet);
    const isAdmin = String(body.adminKey || '') === ADDON_ADMIN_PASSWORD;

    // 關閉／開放點餐、更新公告（需要密碼）
    if (action === 'setStatus') {
      if (String(body.password || '') !== ADDON_ADMIN_PASSWORD) {
        const bad = JSON.parse(getOrdersJson());
        bad.ok = false;
        bad.error = 'bad_password';
        return textOut(JSON.stringify(bad));
      }
      const p = PropertiesService.getScriptProperties();
      p.setProperty('closed', body.closed ? '1' : '0');
      p.setProperty('notice', String(body.notice || '').slice(0, 2000));
      const out = JSON.parse(refreshCache());
      out.ok = true;
      return textOut(JSON.stringify(out));
    }

    // 點餐已關閉：一般使用者不能新增、修改或刪除
    if (getStatus().closed && !isAdmin) {
      const closedOut = JSON.parse(getOrdersJson());
      closedOut.ok = false;
      closedOut.error = 'closed';
      return textOut(JSON.stringify(closedOut));
    }

    if (action === 'add' && body.order) {
      const o = body.order;
      const base = Number(o.price) + (o.upgrade ? 120 : 0);
      const fee = Math.round(base * 0.1);
      sheet.appendRow([
        o.id, o.ownerId, o.name, o.referrer || '',
        o.dishName, o.price, o.upgrade ? '是 (+$120)' : '否',
        fee, base + fee, new Date(),
        o.upgrade ? (o.drink || '') : '', o.meatType || ''
      ]);
    } else if (action === 'update' && body.order) {
      const o = body.order;
      const lastRow = sheet.getLastRow();
      if (lastRow >= 2) {
        const ids = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
        for (let i = 0; i < ids.length; i++) {
          if (String(ids[i][0]) === String(o.id)) {
            const base = Number(o.price) + (o.upgrade ? 120 : 0);
            const fee = Math.round(base * 0.1);
            sheet.getRange(i + 2, 3, 1, 7).setValues([[
              o.name, o.referrer || '', o.dishName, o.price,
              o.upgrade ? '是 (+$120)' : '否', fee, base + fee
            ]]);
            sheet.getRange(i + 2, COL_DRINK, 1, 2).setValues([[
              o.upgrade ? (o.drink || '') : '', o.meatType || ''
            ]]);
            break;
          }
        }
      }
    } else if (action === 'delete' && body.id) {
      const lastRow = sheet.getLastRow();
      if (lastRow >= 2) {
        const ids = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
        for (let i = ids.length - 1; i >= 0; i--) {
          if (String(ids[i][0]) === String(body.id)) {
            sheet.deleteRow(i + 2);
          }
        }
      }
    } else if (action === 'restore' && Array.isArray(body.orders)) {
      // 復原誤刪的餐點：一次加回多筆（已存在的 id 略過）
      const lastRow = sheet.getLastRow();
      const have = {};
      if (lastRow >= 2) {
        sheet.getRange(2, 1, lastRow - 1, 1).getValues().forEach((r) => { have[String(r[0])] = true; });
      }
      const rows = body.orders.filter((o) => o && o.id && !have[String(o.id)]).map((o) => {
        const base = Number(o.price) + (o.upgrade ? 120 : 0);
        const fee = Math.round(base * 0.1);
        return [
          o.id, o.ownerId || '', o.name, o.referrer || '',
          o.dishName, o.price, o.upgrade ? '是 (+$120)' : '否',
          fee, base + fee, new Date(),
          o.upgrade ? (o.drink || '') : '', o.meatType || ''
        ];
      });
      if (rows.length) {
        sheet.getRange(sheet.getLastRow() + 1, 1, rows.length, NUM_COLS).setValues(rows);
      }
    } else if (action === 'clear') {
      const lastRow = sheet.getLastRow();
      if (lastRow >= 2) {
        sheet.deleteRows(2, lastRow - 1);
      }
    }

    SpreadsheetApp.flush();
    const json = refreshCache(); // 寫入後立即更新快取
    const data = JSON.parse(json);
    data.ok = true;
    return textOut(JSON.stringify(data));
  } finally {
    lock.releaseLock();
  }
}
