/** Quick-add parsing for the subtraction concept. Pure: no DOM, no storage. */

const PREFIX = /^(明天|今天)[\s,，、]*/;

export function localDate(date) {
  const pad = (value) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function addDays(date, days) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

export function parseQuickAdd(text, now = new Date()) {
  const trimmed = String(text ?? '').trim();
  if (!trimmed) return null;
  const match = trimmed.match(PREFIX);
  const rest = match ? trimmed.slice(match[0].length).trim() : '';
  // A bare 「明天」 is kept as the task text rather than becoming an empty task.
  const content = rest || trimmed;
  const when = rest && match[1] === '明天' ? 'tomorrow' : 'today';
  return { content, when, date: localDate(addDays(now, when === 'tomorrow' ? 1 : 0)) };
}
