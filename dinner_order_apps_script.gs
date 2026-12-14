// 新竹PGC試營運 球敘晚餐交流：點餐表單後端（Google Apps Script）
// 加速重點：把整份點餐清單放進 CacheService 快取，
// 讀取時不必每次都打開試算表，寫入後立即更新快取。

const DISH_MAP = {
  '三杯杏鮑菇': 'dish-1',
  '小卷米粉湯': 'dish-2',
  '素紅燒牛肉麵(五辛)': 'dish-3',
  '紅燒牛肉麵': 'dish-3', // 舊名稱，相容改名前的資料
  '西京燒鮭魚': 'dish-4'
};

const CACHE_KEY = 'orders_json_v1';
const CACHE_SECONDS = 600; // 10 分鐘；有人直接改試算表時，最多 10 分鐘後也會自動更新

function getSheet() {
  return SpreadsheetApp.getActiveSpreadsheet().getSheets()[0];
}

function readAllOrdersFromSheet() {
  const sheet = getSheet();
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];
  const rows = sheet.getRange(2, 1, lastRow - 1, 10).getValues();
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
      upgrade: String(r[6]).indexOf('是') === 0
    }));
}

// 從試算表重新讀取，並寫回快取
function refreshCache() {
  const json = JSON.stringify({ orders: readAllOrdersFromSheet() });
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

    if (action === 'add' && body.order) {
      const o = body.order;
      const base = Number(o.price) + (o.upgrade ? 120 : 0);
      const fee = Math.round(base * 0.1);
      sheet.appendRow([
        o.id, o.ownerId, o.name, o.referrer || '',
        o.dishName, o.price, o.upgrade ? '是 (+$120)' : '否',
        fee, base + fee, new Date()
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
