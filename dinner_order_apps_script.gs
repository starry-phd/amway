// 新竹PGC試營運 球敘晚餐交流：點餐表單後端（Google Apps Script）
// 加速重點：把整份點餐清單放進 CacheService 快取，
// 讀取時不必每次都打開試算表，寫入後立即更新快取。

const DISH_MAP = {
  '三杯杏鮑菇': 'dish-1',
  '小卷米粉湯': 'dish-2',
  '素紅燒牛肉麵': 'dish-3',
  '西京燒鮭魚': 'dish-4',
  // 舊名稱，相容改名前的資料
  '紅燒牛肉麵': 'dish-3',
  '素紅燒牛肉麵(五辛)': 'dish-3',
  '西京燒鮭魚(健管可)': 'dish-4'
};

const CACHE_KEY = 'orders_json_v3';
const API_VERSION = 3; // 打開網頁應用程式網址時會看到 "version":3，代表已是新版
const ADMIN_PASSWORD = '122'; // 關閉／開放點餐用的密碼

// 試算表欄位：A 編號｜B 裝置｜C 用餐人｜D 介紹人｜E 餐點｜F 價格｜G 升級套餐｜H 服務費｜I 合計｜J 時間｜K 飲品｜L 葷素
const COL_DRINK = 11;
const COL_MEAT = 12;
const NUM_COLS = 12;
const CACHE_SECONDS = 600; // 10 分鐘；有人直接改試算表時，最多 10 分鐘後也會自動更新

function getSheet() {
  return SpreadsheetApp.getActiveSpreadsheet().getSheets()[0];
}

function readAllOrdersFromSheet() {
  const sheet = getSheet();
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];
  const width = Math.min(NUM_COLS, sheet.getMaxColumns());
  const rows = sheet.getRange(2, 1, lastRow - 1, width).getValues();
  return rows
    .filter((r) => r[0])
    .map((r) => ({
      id: String(r[0]),
      ownerId: String(r[1]),
      name: String(r[2]),
      referrer: String(r[3]),
      dishName: String(r[4]),
      dishId: DISH_MAP[String(r[4])] || 'dish-1',
      price: Number(r[5]) || 0,
      upgrade: String(r[6]).indexOf('是') === 0,
      drink: String(r[COL_DRINK - 1] || ''),
      meatType: String(r[COL_MEAT - 1] || '')
    }));
}

// 點餐開放狀態與公告文字（存在指令碼屬性，所有人共用）
function getStatus() {
  const p = PropertiesService.getScriptProperties();
  return { closed: p.getProperty('closed') === '1', notice: p.getProperty('notice') || '' };
}

// 從試算表重新讀取，並寫回快取
function refreshCache() {
  const json = JSON.stringify({ version: API_VERSION, status: getStatus(), orders: readAllOrdersFromSheet() });
  try {
    CacheService.getScriptCache().put(CACHE_KEY, json, CACHE_SECONDS);
  } catch (err) {
    // 資料超過快取上限（100KB）時直接略過，不影響功能
  }
  return json;
}

// 先讀快取，沒有才讀試算表
function getOrdersJson() {
  const cached = CacheService.getScriptCache().get(CACHE_KEY);
  return cached || refreshCache();
}

function clearCache() {
  CacheService.getScriptCache().remove(CACHE_KEY);
}

// 第一列標題補上「飲品」「葷素」
function ensureHeaders(sheet) {
  if (sheet.getMaxColumns() < NUM_COLS) {
    sheet.insertColumnsAfter(sheet.getMaxColumns(), NUM_COLS - sheet.getMaxColumns());
  }
  const head = sheet.getRange(1, COL_DRINK, 1, 2);
  const v = head.getValues()[0];
  if (!v[0] || !v[1]) head.setValues([['飲品', '葷素']]);
}

function textOut(json) {
  return ContentService
    .createTextOutput(json)
    .setMimeType(ContentService.MimeType.JSON);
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
    const isAdmin = String(body.adminKey || '') === ADMIN_PASSWORD;

    // 關閉／開放點餐、更新公告（需要密碼）
    if (action === 'setStatus') {
      if (String(body.password || '') !== ADMIN_PASSWORD) {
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

// 有人直接在試算表裡手動修改儲存格時，自動清掉快取
function onEdit() {
  clearCache();
}
