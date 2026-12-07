import React, { useState, useEffect, useRef } from 'react';
import {
  MessageCircle,
  X,
  ArrowRight,
  Compass,
  HelpCircle,
  SearchCheck,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { openWhatsApp } from '../utils/whatsapp';

interface FloatingConciergeWidgetProps {
  onNavigateToConciergerie?: () => void;
  onNavigateToTrack?: () => void;
}

export const FloatingConciergeWidget: React.FC<FloatingConciergeWidgetProps> = ({
  onNavigateToConciergerie,
  onNavigateToTrack,
}) => {
  const { contactSettings } = useApp();
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    window.addEventListener('mousedown', handleOutside);
    return () => window.removeEventListener('mousedown', handleOutside);
  }, [isOpen]);

  const rawWhatsApp = (
    contactSettings?.supportWhatsApp ||
    contactSettings?.vipConcierge?.whatsapp ||
    '+243845294616'
  ).replace(/[^0-9]/g, '');

  const supportMsg =
    contactSettings?.vipConcierge?.defaultMessage ||
    'Bonjour Support Kinimmo, j’ai besoin d’aide pour mon projet immobilier à Kinshasa.';

  const handleConciergerie = () => {
    setIsOpen(false);
    if (onNavigateToConciergerie) {
      onNavigateToConciergerie();
    } else {
      window.location.href = '/conciergerie';
    }
  };

  const handleTrack = () => {
    setIsOpen(false);
    if (onNavigateToTrack) {
      onNavigateToTrack();
    } else {
      window.location.href = '/conciergerie?tab=suivi';
    }
  };

  const handleWhatsAppSupport = () => {
    openWhatsApp(rawWhatsApp, supportMsg);
    setIsOpen(false);
  };

  return (
    <div
      ref={containerRef}
      className="fixed bottom-[72px] right-3 lg:bottom-6 lg:right-5 z-40 flex flex-col items-end gap-2 select-none print:hidden"
    >
      {isOpen && (
        <div
          role="dialog"
          aria-label="Aide et Conciergerie Kinimmo"
          className="w-[295px] sm:w-[325px] rounded-2xl bg-white border border-slate-200 p-4 shadow-2xl text-slate-900 space-y-3 animate-in slide-in-from-bottom-2 duration-150"
        >
          <div className="flex items-start justify-between gap-2 pb-2.5 border-b border-slate-100">
            <div>
              <h4 className="text-sm font-bold text-slate-900 tracking-tight">
                Besoin d’aide ?
              </h4>
              <p className="text-xs text-slate-500 mt-0.5">
                Choisissez comment contacter notre équipe à Kinshasa.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setIsOpen(false)}
              className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-500 hover:text-slate-800 flex items-center justify-center transition-colors cursor-pointer shrink-0"
              aria-label="Fermer l’aide"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="space-y-2">
            <button
              type="button"
              onClick={handleConciergerie}
              className="w-full min-h-[48px] p-3 rounded-xl bg-blue-50/70 hover:bg-blue-50 border border-blue-200/80 text-left transition-colors cursor-pointer group flex items-center justify-between gap-2.5"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-lg bg-[#1D4ED8] text-white flex items-center justify-center shrink-0">
                  <Compass className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <span className="text-xs font-bold text-slate-900 block truncate">
                    Conciergerie Kinimmo
                  </span>
                  <span className="text-[11px] text-slate-600 block truncate">
                    Recherche sur mesure, visite, vérification
                  </span>
                </div>
              </div>
              <ArrowRight className="w-4 h-4 text-[#1D4ED8] group-hover:translate-x-0.5 transition-transform shrink-0" />
            </button>

            <button
              type="button"
              onClick={handleWhatsAppSupport}
              className="w-full min-h-[48px] p-3 rounded-xl bg-emerald-50/70 hover:bg-emerald-50 border border-emerald-200/80 text-left transition-colors cursor-pointer group flex items-center justify-between gap-2.5"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-lg bg-emerald-600 text-white flex items-center justify-center shrink-0">
                  <MessageCircle className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <span className="text-xs font-bold text-slate-900 block truncate">
                    WhatsApp du support
                  </span>
                  <span className="text-[11px] text-slate-600 block truncate">
                    Discussion directe avec un conseiller
                  </span>
                </div>
              </div>
              <ArrowRight className="w-4 h-4 text-emerald-700 group-hover:translate-x-0.5 transition-transform shrink-0" />
            </button>
          </div>

          <div className="pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={handleTrack}
              className="w-full py-1.5 text-xs font-semibold text-slate-600 hover:text-[#1D4ED8] flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              <SearchCheck className="w-3.5 h-3.5" />
              <span>Suivre une demande avec mon numéro</span>
            </button>
          </div>
        </div>
      )}

      <button
        type="button"
        onClick={() => setIsOpen((v) => !v)}
        aria-expanded={isOpen}
        aria-label="Besoin d'aide ? Conciergerie ou Support WhatsApp"
        className="flex items-center gap-2 h-11 px-3.5 sm:px-4 rounded-full bg-slate-900 hover:bg-slate-800 text-white border border-slate-700/80 shadow-lg shadow-slate-900/20 transition-all active:scale-95 cursor-pointer"
      >
        {isOpen ? (
          <X className="w-4 h-4 text-white shrink-0" />
        ) : (
          <HelpCircle className="w-4 h-4 text-emerald-400 shrink-0" />
        )}
        <span className="text-xs font-bold whitespace-nowrap tracking-tight">
          Besoin d’aide ?
        </span>
      </button>
    </div>
  );
};
