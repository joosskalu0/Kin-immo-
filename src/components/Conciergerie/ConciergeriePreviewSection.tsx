import React from 'react';
import { ArrowRight, Compass, MessageCircle } from 'lucide-react';
import { ConciergerieProjet, ConciergerieTypeBien } from '../../types';
import { useApp } from '../../context/AppContext';

interface ConciergeriePreviewSectionProps {
  onNavigateToConciergerie: (params?: {
    projet?: ConciergerieProjet;
    typeBien?: ConciergerieTypeBien;
    commune?: string;
  }) => void;
}

export const ConciergeriePreviewSection: React.FC<ConciergeriePreviewSectionProps> = ({
  onNavigateToConciergerie,
}) => {
  const { contactSettings } = useApp();

  const conciergeWhatsAppNumber = (
    contactSettings?.supportWhatsApp ||
    contactSettings?.vipConcierge?.whatsapp ||
    '243845294616'
  ).replace(/[^0-9]/g, '');

  return (
    <section className="rounded-3xl bg-white text-slate-900 border border-slate-200 shadow-xs p-5 sm:p-7 lg:p-8 my-2">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
        <div className="max-w-3xl space-y-2.5">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#1D4ED8]">
            <Compass className="w-4 h-4" />
            <span>Conciergerie Kinimmo · Kinshasa</span>
          </div>

          <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight leading-snug">
            Un conseiller dédié pour trouver, visiter ou sécuriser votre bien
          </h2>

          <p className="text-sm text-slate-600 leading-relaxed">
            Décrivez votre besoin en moins d’une minute et recevez un numéro de suivi personnel.
          </p>

          <p className="text-xs font-medium text-slate-500 pt-0.5">
            Recherche sur mesure · Visite accompagnée · Vérification de documents · Juriste ou notaire
          </p>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => onNavigateToConciergerie()}
            className="min-h-[44px] px-5 py-3 rounded-xl bg-[#1D4ED8] hover:bg-blue-800 text-white font-bold text-xs tracking-wide shadow-sm transition-colors flex items-center justify-center gap-2 active:scale-[0.98] cursor-pointer whitespace-nowrap"
          >
            <span>Faire une demande</span>
            <ArrowRight className="w-4 h-4" />
          </button>

          <a
            href={`https://wa.me/${conciergeWhatsAppNumber}?text=${encodeURIComponent(
              'Bonjour Conciergerie Kinimmo, je souhaite un accompagnement pour mon projet immobilier à Kinshasa.'
            )}`}
            target="_blank"
            rel="noopener noreferrer"
            className="min-h-[44px] px-4 py-3 rounded-xl bg-slate-50 hover:bg-slate-100 text-slate-800 border border-slate-200 text-xs font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
          >
            <MessageCircle className="w-4 h-4 text-emerald-600" />
            <span>WhatsApp Support</span>
          </a>
        </div>
      </div>
    </section>
  );
};
