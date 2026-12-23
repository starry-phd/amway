import { useMemo } from 'react';
import { useLocation, useSearch } from 'wouter';

/** 搜尋與篩選條件放在網址（?q=…）：返回、重新整理、傳給別人都會保留。 */
export function useQueryParams(): [URLSearchParams, (next: URLSearchParams) => void] {
  const search = useSearch();
  const [path, navigate] = useLocation();
  // wouter 會先解碼一次，內容有 % 或 & 時會讀錯，所以直接讀 location
  const params = useMemo(() => new URLSearchParams(location.search), [search]);
  return [params, next => navigate(next.size ? `${path}?${next}` : path, { replace: true })];
}

/** 視窗會占一格瀏覽紀錄；等它退掉再換頁或改網址，返回鍵才會回到對的地方。 */
export function afterSheet(run: () => void) {
  if (history.state?.sheet) addEventListener('popstate', run, { once: true });
  else run();
}
