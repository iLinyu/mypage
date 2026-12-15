const TIME_ZONE = 'Asia/Shanghai';

function parts(date: Date): Record<string, string> {
  const formatter = new Intl.DateTimeFormat('zh-CN', {
    timeZone: TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return Object.fromEntries(
    formatter
      .formatToParts(date)
      .filter((part) => part.type !== 'literal')
      .map((part) => [part.type, part.value]),
  );
}

/** 列表用：2026.12.08 */
export function formatDotDate(date: Date): string {
  const p = parts(date);
  return `${p.year}.${p.month}.${p.day}`;
}

/** 月日：12.08 */
export function formatMonthDay(date: Date): string {
  const p = parts(date);
  return `${p.month}.${p.day}`;
}

/** 文章页用：2026 年 12 月 8 日 */
export function formatChineseDate(date: Date): string {
  const p = parts(date);
  return `${p.year} 年 ${Number(p.month)} 月 ${Number(p.day)} 日`;
}

/** 按上海时区取年份，避免构建机 UTC 时区导致跨年错位 */
export function getYear(date: Date): string {
  return parts(date).year;
}
