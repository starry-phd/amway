import type { ProfileField } from '../../shared/members';
import { parseBirthday } from '../../shared/numerology';
import { CENTERS, JOIN_REASONS, RESIDENCES, STAY_REASONS } from '../../shared/options';
import { RANKS } from '../../shared/ranks';
import type { Env } from '../core/env';
import { HttpError } from '../core/http';

type Field = ProfileField & { /** 存在 profile_extension_values，不是 profiles 的欄位。 */ extra: boolean; minDate: string; pattern: string };
const field = (key: string, label: string, type: Field['type'], maxLength: number, placeholder = '', options: readonly string[] = [], required = false): Field =>
  ({ key, label, type, maxLength, placeholder, options: [...options], required, extra: false, minDate: type === 'date' ? '1900-01-01' : '', pattern: '' });

/** 中央資料庫還沒有欄位設定時的後備；也代表回聲認得的欄位。 */
const DEFAULTS: Field[] = [
  field('name', '姓名或暱稱', 'text', 50, '大家會看到的名字', [], true),
  field('amwayId', '直銷商編號', 'text', 32, '例：12345678'),
  field('phone', '手機', 'tel', 30, '例：0912345678'),
  field('residence', '居住地', 'select', 40, '請選擇居住地', RESIDENCES),
  field('center', '直銷商中心', 'select', 60, '請選擇中心', CENTERS),
  field('rank', '最高獎銜', 'select', 60, '請選擇獎銜', RANKS),
  field('joinReason', '初次如何認識安麗？', 'select', 80, '請選擇', JOIN_REASONS),
  field('stayReason', '什麼原因留在安麗？', 'select', 100, '請選擇', STAY_REASONS),
  field('sponsor', '推薦人', 'relation', 80, '輸入推薦人姓名'),
  field('platinumUpline', '上手白金', 'relation', 80, '輸入或選擇姓名'),
  field('diamondUpline', '上手鑽石', 'relation', 80, '輸入或選擇姓名'),
  field('birthday', '西元生日', 'date', 10),
  field('motto', '座右銘', 'textarea', 200, '寫下你的座右銘')
];
const KNOWN = new Map(DEFAULTS.map(item => [item.key, item]));

export async function profileFields(env: Env): Promise<Field[]> {
  const db = env.STARRY_ID_DB;
  const [fields, options] = (await db.batch([
    db.prepare('SELECT * FROM profile_field_schema WHERE isActive=1 AND userEditable=1 ORDER BY sortOrder,fieldKey'),
    db.prepare('SELECT category,value FROM profile_option_values WHERE isActive=1 ORDER BY category,sortOrder,value')
  ])).map((result: any) => result.results);
  if (!fields.length) return DEFAULTS;
  return fields.flatMap((row: any): Field[] => {
    const known = KNOWN.get(row.fieldKey);
    if (!known && row.storageMode !== 'extension') return [];
    let rules: Record<string, unknown> = {};
    try { rules = JSON.parse(row.validationJson || '{}') || {}; } catch { /* 後台填錯格式時當作沒有額外規則 */ }
    const central = options.filter((option: any) => row.optionCategory && option.category === row.optionCategory).map((option: any) => String(option.value));
    return [{
      key: row.fieldKey, label: row.label, type: row.inputType, required: Boolean(row.required), maxLength: row.maxLength ?? null,
      options: central.length ? central : known?.options || [], placeholder: known?.placeholder || row.placeholder || '',
      extra: !known, minDate: String(rules.dateMin || ''), pattern: String(rules.pattern || '')
    }];
  });
}

/** 檢查一個要改的值；沒改的欄位不會進來，所以很久以前存的舊選項不會擋住存檔。 */
export function checkField({ label, type, required, maxLength, options, minDate, pattern }: Field, value: string) {
  const bad = (message: string) => { throw new HttpError(400, message, 'INVALID_INPUT'); };
  if (!value) return required ? bad(`請填寫${label}`) : undefined;
  if (maxLength && [...value].length > maxLength) bad(`${label}最多 ${maxLength} 個字`);
  if (type === 'select' && options.length && !options.includes(value)) bad(`${label}請從選單裡選擇`);
  if (type === 'date' && (parseBirthday(value) !== value || value < minDate || Date.parse(value) > Date.now())) bad(`${label}的日期不正確`);
  let expression: RegExp | null = null;
  try { expression = pattern ? new RegExp(pattern, 'u') : null; } catch { /* 後台填錯規則時不擋會員 */ }
  if (expression && !expression.test(value)) bad(`${label}的格式不正確`);
}
