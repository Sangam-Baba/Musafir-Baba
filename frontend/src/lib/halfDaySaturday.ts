// Half-day Saturdays: the 2nd and 4th Saturday of every month.
// DISPLAY ONLY — used to show a "Half-day Saturday" tag and the shorter office
// time. It does not change attendance status, Late rule, leave balances or the
// monthly report (Present = full day, Absent = full-day deduction, as before).

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const HHMM_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

// dateStr: "YYYY-MM-DD" (a calendar date, no timezone involved)
export function isHalfDaySaturday(dateStr?: string | null): boolean {
  const m = DATE_RE.exec(dateStr ?? "");
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (new Date(Date.UTC(y, mo - 1, d)).getUTCDay() !== 6) return false;
  // 2nd Saturday falls on the 8th–14th, 4th Saturday on the 22nd–28th
  return (d >= 8 && d <= 14) || (d >= 22 && d <= 28);
}

// Calendar date in IST ("YYYY-MM-DD") of a timestamp; today when omitted.
// Works for attendance records (stored at IST midnight) and plain date strings.
export function istDateStr(value?: string | number | Date | null): string {
  const t = value == null ? Date.now() : new Date(value).getTime();
  if (Number.isNaN(t)) return "";
  if (typeof value === "string" && DATE_RE.test(value)) return value;
  return new Date(t + 5.5 * 3600000).toISOString().slice(0, 10);
}

// First half of a shift: same start, end = start + half the shift length
// (10:00–19:00 → 14:30). Returns the original end when times are invalid.
export function halfDayEndTime(startTime?: string, endTime?: string): string | undefined {
  const s = HHMM_RE.exec(startTime ?? "");
  const e = HHMM_RE.exec(endTime ?? "");
  if (!s || !e) return endTime;
  const start = Number(s[1]) * 60 + Number(s[2]);
  const end = Number(e[1]) * 60 + Number(e[2]);
  if (end <= start) return endTime;
  const half = start + Math.floor((end - start) / 2);
  return `${String(Math.floor(half / 60)).padStart(2, "0")}:${String(half % 60).padStart(2, "0")}`;
}
