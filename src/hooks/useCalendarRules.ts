import { useCallback, useEffect, useState } from 'react';
import { buildRules, EMPTY_RULES, type CalendarRules } from '@/lib/calendarRules';
import { fetchFixedSlots, fetchHolidayDecisions, fetchHolidays } from '@/services/calendarRulesService';
import type { Holiday } from '@/types/futgiro';

// Holidays and what each court owner answered for them, used to hide closed days from bookings.
export function useCalendarRules() {
  const [rules, setRules] = useState<CalendarRules>(EMPTY_RULES);
  const [holidays, setHolidays] = useState<Holiday[]>([]);

  const reload = useCallback(async () => {
    try {
      const [holidayList, decisions, fixed] = await Promise.all([fetchHolidays(), fetchHolidayDecisions(), fetchFixedSlots()]);
      setHolidays(holidayList);
      setRules(buildRules(holidayList, decisions, fixed));
    } catch {
      // Keeps the previous rules; the database still refuses closed days.
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { rules, holidays, reload };
}