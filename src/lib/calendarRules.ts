import type { Court, Holiday, HolidayDecision } from '@/types/futgiro';

// Sundays and holidays that close courts. The database enforces the same rules when a match is created.
export type CalendarRules = {
  holidays: Map<string, string>;
  decisions: Map<string, HolidayDecision>;
  // Fixed weekly bookings: "courtId|weekday|HH:MM". They are never offered as available.
  fixedSlots: Set<string>;
};

// A calendar date has the same weekday everywhere, so UTC avoids browser time zone shifts.
const weekdayOf = (date: string) => {
  const [year, month, day] = date.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
};

export const EMPTY_RULES: CalendarRules = { holidays: new Map(), decisions: new Map(), fixedSlots: new Set() };

export const buildRules = (holidays: Holiday[], decisions: HolidayDecision[], fixedSlots: string[] = []): CalendarRules => ({
  holidays: new Map(holidays.map((holiday) => [holiday.date, holiday.name])),
  decisions: new Map(decisions.map((decision) => [`${decision.courtId}|${decision.date}`, decision])),
  fixedSlots: new Set(fixedSlots),
});

export const isFixedSlot = (court: Court, date: string, time: string, rules: CalendarRules) =>
  rules.fixedSlots.has(`${court.id}|${weekdayOf(date)}|${time}`);

// Can the court take a booking at this date (yyyy-mm-dd) and time (HH:MM)?
export function isCourtOpen(court: Court, date: string, time: string, rules: CalendarRules): boolean {
  if (weekdayOf(date) === 0 && !court.opensOnSundays) return false;
  if (rules.holidays.has(date)) {
    const decision = rules.decisions.get(`${court.id}|${date}`);
    if (!decision || !decision.isOpen) return false;
    return decision.times === null || decision.times.includes(time);
  }
  return true;
}