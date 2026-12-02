import React from 'react';
import { CheckCircle2, Circle, ArrowRight } from 'lucide-react';
import { ProfileCompletenessResult } from '../../utils/profileHelpers';

interface ProfileCompletenessChecklistProps {
  result: ProfileCompletenessResult;
  title?: string;
  subtitle?: string;
  onNavigate?: (path: string) => void;
  actionLabel?: string;
}

export const ProfileCompletenessChecklist: React.FC<ProfileCompletenessChecklistProps> = ({
  result,
  title = 'Checklist de démarrage du profil',
  subtitle = 'Complétez vos informations pour inspirer confiance et activer tous vos outils.',
  onNavigate,
  actionLabel = 'Compléter mon profil',
}) => {
  const { percentage, completedCount, totalCount, items } = result;
  const incompleteItems = items.filter((item) => !item.completed);
  const targetPath = items[0]?.targetPath || '/compte/profil';

  return (
    <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-100">
        <div>
          <h3 className="text-base font-bold text-slate-900">{title}</h3>
          <p className="text-xs text-slate-500 mt-1">{subtitle}</p>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <div className="text-right">
            <div className="text-2xl font-extrabold text-slate-900 tabular-nums leading-none">
              {percentage}%
            </div>
            <div className="text-[11px] font-medium text-slate-500 tabular-nums mt-1">
              {completedCount} / {totalCount} complétés
            </div>
          </div>
          {onNavigate && (
            <button
              type="button"
              onClick={() => onNavigate(targetPath)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition-colors"
            >
              {actionLabel}
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      <div className="mt-4">
        <div
          className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden"
          role="progressbar"
          aria-valuenow={percentage}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <div
            className="h-full bg-emerald-600 transition-all duration-300 rounded-full"
            style={{ width: `${percentage}%` }}
          />
        </div>
      </div>

      <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
        {items.map((item) => {
          const Content = (
            <div
              className={`flex items-center justify-between gap-2 px-3 py-2 rounded-xl border text-left transition-colors ${
                item.completed
                  ? 'border-emerald-100 bg-emerald-50/40 text-slate-700'
                  : 'border-slate-200 bg-white hover:border-emerald-300 text-slate-800'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                {item.completed ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                ) : (
                  <Circle className="w-4 h-4 text-slate-300 shrink-0" />
                )}
                <span className={`text-xs truncate ${item.completed ? 'font-medium text-slate-600' : 'font-semibold text-slate-900'}`}>
                  {item.label}
                </span>
              </div>
              {item.optional && !item.completed && (
                <span className="text-[10px] font-medium text-slate-400 shrink-0">Optionnel</span>
              )}
            </div>
          );

          if (onNavigate && !item.completed) {
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => onNavigate(item.targetPath)}
                className="w-full text-left"
              >
                {Content}
              </button>
            );
          }

          return <div key={item.key}>{Content}</div>;
        })}
      </div>

      {incompleteItems.length === 0 && (
        <p className="mt-3 text-xs font-medium text-emerald-700">
          Profil complété à 100 % — toutes les informations essentielles sont renseignées.
        </p>
      )}
    </section>
  );
};
