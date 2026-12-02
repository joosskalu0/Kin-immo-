import React from 'react';
import { AvailabilitySchedule, WeekdayKey } from '../../types';
import { WEEKDAYS, normalizeAvailabilitySchedule } from '../../utils/profileHelpers';

interface AvailabilityScheduleEditorProps {
  value?: AvailabilitySchedule | null;
  onChange: (next: AvailabilitySchedule) => void;
  title?: string;
  helperText?: string;
}

export const AvailabilityScheduleEditor: React.FC<AvailabilityScheduleEditorProps> = ({
  value,
  onChange,
  title = 'Horaires de disponibilité (heure de Kinshasa)',
  helperText = 'Activez uniquement les jours où vous êtes joignable et indiquez vos plages horaires.',
}) => {
  const schedule = normalizeAvailabilitySchedule(value);

  const updateDay = (
    dayKey: WeekdayKey,
    patch: Partial<{ enabled: boolean; start: string; end: string }>
  ) => {
    const current = schedule[dayKey] || { enabled: false, start: '', end: '' };
    const nextSlot = { ...current, ...patch };
    onChange({
      ...schedule,
      [dayKey]: nextSlot,
    });
  };

  return (
    <div className="space-y-3">
      <div>
        <h4 className="text-sm font-semibold text-slate-900">{title}</h4>
        <p className="text-xs text-slate-500 mt-0.5">{helperText}</p>
      </div>

      <div className="border border-slate-200 rounded-xl divide-y divide-slate-100 bg-white overflow-hidden">
        {WEEKDAYS.map((day) => {
          const slot = schedule[day.key] || { enabled: false, start: '', end: '' };
          return (
            <div
              key={day.key}
              className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3"
            >
              <label className="flex items-center gap-3 cursor-pointer min-w-[140px]">
                <input
                  type="checkbox"
                  checked={Boolean(slot.enabled)}
                  onChange={(e) => updateDay(day.key, { enabled: e.target.checked })}
                  className="w-4 h-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                />
                <span className={`text-sm font-medium ${slot.enabled ? 'text-slate-900' : 'text-slate-500'}`}>
                  {day.label}
                </span>
              </label>

              {slot.enabled ? (
                <div className="flex items-center gap-2 sm:gap-3">
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs text-slate-500">De</span>
                    <input
                      type="time"
                      value={slot.start || ''}
                      onChange={(e) => updateDay(day.key, { start: e.target.value })}
                      className="px-2.5 py-1.5 text-sm border border-slate-200 rounded-lg bg-slate-50 focus:bg-white focus:border-emerald-500 focus:outline-none tabular-nums"
                    />
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs text-slate-500">à</span>
                    <input
                      type="time"
                      value={slot.end || ''}
                      onChange={(e) => updateDay(day.key, { end: e.target.value })}
                      className="px-2.5 py-1.5 text-sm border border-slate-200 rounded-lg bg-slate-50 focus:bg-white focus:border-emerald-500 focus:outline-none tabular-nums"
                    />
                  </div>
                </div>
              ) : (
                <span className="text-xs text-slate-400">Non configuré</span>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
