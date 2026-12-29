// Working-day maths for calendar dates.
//
// Every date in the app is a "YYYY-MM-DD" string. We always parse it as UTC
// midnight, so the machine's local timezone can never shift a date by a day.

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function parseDate(date: string): Date {
  if (!DATE_PATTERN.test(date)) {
    throw new Error(`Expected a YYYY-MM-DD date, got "${date}"`);
  }
  const [year, month, day] = date.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day));
}

function formatDate(date: Date): string {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

// Monday to Friday are working days. No holidays in this task.
export function isWorkingDay(date: string): boolean {
  const dayOfWeek = parseDate(date).getUTCDay(); // 0 = Sunday, 6 = Saturday
  return dayOfWeek >= 1 && dayOfWeek <= 5;
}

// Move forward (or backward, if days is negative) counting only working
// days landed on. Examples:
//   addWorkingDays("2027-01-08", 1)  -> "2027-01-11"  Friday -> Monday
//   addWorkingDays("2027-01-02", 1)  -> "2027-01-04"  Saturday -> Monday
//   addWorkingDays("2027-01-02", 10) -> "2027-01-15"  PT-1006's due date
export function addWorkingDays(date: string, days: number): string {
  if (!Number.isInteger(days)) {
    throw new Error(`days must be a whole number, got ${days}`);
  }
  parseDate(date); // validate even when nothing moves
  if (days === 0) {
    return date;
  }

  const step: 1 | -1 = days > 0 ? 1 : -1;
  let remaining = Math.abs(days);
  const current = parseDate(date);

  while (remaining > 0) {
    current.setUTCDate(current.getUTCDate() + step);
    if (isWorkingDay(formatDate(current))) {
      remaining -= 1;
    }
  }
  return formatDate(current);
}

// Working days from `from` to `to`: same day is 0, the next working day is
// 1, and dates in the past are negative. Weekend endpoints count the
// working days around them, e.g. Monday -> previous Friday is -1.
export function workingDaysBetween(from: string, to: string): number {
  parseDate(from);
  parseDate(to);
  if (from === to) {
    return 0;
  }
  if (to < from) {
    return -workingDaysBetween(to, from);
  }

  // "YYYY-MM-DD" strings compare correctly as text, so < works as dates.
  let count = 0;
  const current = parseDate(from);
  while (formatDate(current) < to) {
    current.setUTCDate(current.getUTCDate() + 1);
    if (isWorkingDay(formatDate(current))) {
      count += 1;
    }
  }
  return count;
}
