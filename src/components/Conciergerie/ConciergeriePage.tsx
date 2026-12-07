import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Building2,
  Calculator,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Compass,
  Copy,
  FileCheck2,
  HelpCircle,
  History,
  Lock,
  MapPin,
  MessageSquare,
  RefreshCw,
  Scale,
  Search,
  Send,
  ThumbsDown,
  ThumbsUp,
  UserCheck,
  Users,
} from 'lucide-react';
import {
  ConciergeProposalRecord,
  ConciergerieProjet,
  ConciergerieService,
  ConciergerieTypeBien,
  ConciergerieRequest,
} from '../../types';
import {
  CONCIERGE_P2_STATUSES,
  CONCIERGE_SERVICES_P2,
  CONCIERGERIE_PROJETS,
  CONCIERGERIE_TYPES_BIEN,
  KINSHASA_COMMUNES,
  getConciergeStatusMeta,
  isCustomSearchService,
  normalizeConciergeStatusP2,
  validateConciergerieRequest,
} from '../../utils/conciergerieValidation';
import {
  fetchMyConciergeRequests,
  respondToConciergeProposal,
  sendClientConciergeMessage,
  submitConciergerieRequest,
  trackConciergeRequest,
} from '../../services/conciergerieApi';
import { useApp } from '../../context/AppContext';
import { useAuth } from '../../context/AuthContext';
import { buildConnexionRedirectPath, dispatchAppNavigate } from '../../utils/navigation';
import { getPropertySlug } from '../../utils/shareUtils';

interface ConciergeriePageProps {
  onReturnHome?: () => void;
  onExploreProperties?: () => void;
  onNavigatePath?: (path: string) => void;
  initialCriteria?: {
    projet?: ConciergerieProjet;
    typeBien?: ConciergerieTypeBien;
    commune?: string;
    quartier?: string;
  };
}

const SERVICE_ICONS: Record<string, React.ReactNode> = {
  custom_search: <Search className="w-4 h-4" />,
  accompanied_visit: <Users className="w-4 h-4" />,
  document_verification: <FileCheck2 className="w-4 h-4" />,
  legal_notary: <Scale className="w-4 h-4" />,
  quote_estimate: <Calculator className="w-4 h-4" />,
  other: <HelpCircle className="w-4 h-4" />,
};

export const ConciergeriePage: React.FC<ConciergeriePageProps> = ({
  onReturnHome,
  onExploreProperties,
  onNavigatePath,
  initialCriteria,
}) => {
  const { user: currentUser, contactSettings } = useApp();
  const { pendingAction, queuePendingAction, consumePendingAction } = useAuth();

  const [activeTab, setActiveTab] = useState<'create' | 'track'>('create');

  // Formulaire simplifié P2 (5 champs essentiels + service + critères optionnels si recherche)
  const [selectedService, setSelectedService] = useState<ConciergerieService>('Recherche de bien sur mesure');
  const [fullName, setFullName] = useState<string>('');
  const [phone, setPhone] = useState<string>('');
  const [commune, setCommune] = useState<string>(initialCriteria?.commune || 'Gombe');
  const [budgetMax, setBudgetMax] = useState<string>('');
  const [currency, setCurrency] = useState<'USD' | 'CDF'>('USD');
  const [description, setDescription] = useState<string>('');

  // Critères optionnels (affichés si Recherche de bien sur mesure)
  const [showOptionalCriteria, setShowOptionalCriteria] = useState<boolean>(false);
  const [projet, setProjet] = useState<ConciergerieProjet | ''>(initialCriteria?.projet || '');
  const [typeBien, setTypeBien] = useState<ConciergerieTypeBien | ''>(initialCriteria?.typeBien || '');
  const [chambres, setChambres] = useState<string>('');
  const [quartier, setQuartier] = useState<string>(initialCriteria?.quartier || '');
  const [email, setEmail] = useState<string>('');

  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submittedDossier, setSubmittedDossier] = useState<ConciergerieRequest | null>(null);
  const [copiedRef, setCopiedRef] = useState<boolean>(false);

  // Onglet Suivi de dossier
  const [trackRef, setTrackRef] = useState<string>('');
  const [trackPhone, setTrackPhone] = useState<string>('');
  const [isTracking, setIsTracking] = useState<boolean>(false);
  const [trackError, setTrackError] = useState<string | null>(null);
  const [trackedDossier, setTrackedDossier] = useState<ConciergerieRequest | null>(null);
  const [myRequests, setMyRequests] = useState<ConciergerieRequest[]>([]);

  // Messages & Réponses aux propositions
  const [clientMessage, setClientMessage] = useState<string>('');
  const [isSendingMsg, setIsSendingMsg] = useState<boolean>(false);
  const [msgError, setMsgError] = useState<string | null>(null);

  const [proposalComments, setProposalComments] = useState<Record<string, string>>({});
  const [respondingPropId, setRespondingPropId] = useState<string | null>(null);
  const [proposalError, setProposalError] = useState<string | null>(null);

  // Pré-remplissage utilisateur connecté & URL (?tab=suivi&ref=...)
  useEffect(() => {
    if (currentUser) {
      setFullName((prev) => prev || currentUser.name || '');
      setPhone((prev) => prev || currentUser.phone || '');
      setEmail((prev) => prev || currentUser.email || '');
      setTrackPhone((prev) => prev || currentUser.phone || '');
    }
  }, [currentUser]);

  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const tabParam = params.get('tab');
      const refParam = params.get('ref');
      const cParam = params.get('commune') || initialCriteria?.commune;
      const pParam = (params.get('projet') || initialCriteria?.projet) as ConciergerieProjet | undefined;
      const tParam = (params.get('type') || params.get('typeBien') || initialCriteria?.typeBien) as
        | ConciergerieTypeBien
        | undefined;
      const bMaxParam = params.get('budgetMax');
      const svcParam = (params.get('service') || '').toLowerCase();

      if (svcParam === 'devis' || svcParam === 'estimation') {
        setSelectedService('Estimation ou demande de devis sur mesure');
      }
      if (tabParam === 'suivi' || tabParam === 'track' || refParam) {
        setActiveTab('track');
      }
      if (refParam) {
        setTrackRef(refParam.toUpperCase());
      }
      if (cParam && KINSHASA_COMMUNES.includes(cParam)) setCommune(cParam);
      if (pParam && CONCIERGERIE_PROJETS.includes(pParam)) {
        setProjet(pParam);
        setShowOptionalCriteria(true);
      }
      if (tParam && CONCIERGERIE_TYPES_BIEN.includes(tParam)) {
        setTypeBien(tParam);
        setShowOptionalCriteria(true);
      }
      if (bMaxParam) setBudgetMax(bMaxParam);
    } catch {}
  }, [initialCriteria]);

  useEffect(() => {
    if (!currentUser) {
      setMyRequests([]);
      return;
    }
    let active = true;
    fetchMyConciergeRequests().then((list) => {
      if (active) setMyRequests(list);
    });
    return () => {
      active = false;
    };
  }, [currentUser, submittedDossier]);

  const isMountedRef = useRef(true);
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  // Exécution automatique de la demande de devis mise en attente après retour de /connexion
  useEffect(() => {
    if (!currentUser?.id || pendingAction?.type !== 'quote') return;
    const action = consumePendingAction('quote');
    if (!action) return;

    const p = action.payload || {};
    if (p.service_type) setSelectedService(p.service_type);
    if (p.full_name) setFullName(String(p.full_name));
    if (p.phone) setPhone(String(p.phone));
    if (p.commune) setCommune(String(p.commune));
    if (p.budget_max !== undefined && p.budget_max !== null) setBudgetMax(String(p.budget_max));
    if (p.currency === 'USD' || p.currency === 'CDF') setCurrency(p.currency);
    if (p.description) setDescription(String(p.description));

    setSubmitError(null);
    setIsSubmitting(true);
    submitConciergerieRequest({
      ...p,
      user_id: currentUser.id,
    })
      .then((res) => {
        if (!isMountedRef.current) return;
        if (res.success && res.data) {
          setSubmittedDossier(res.data);
          setTrackRef(res.data.reference || '');
          setTrackPhone(String(p.phone || currentUser.phone || ''));
        } else {
          if (res.errors) setFieldErrors(res.errors);
          setSubmitError(res.error || 'L’envoi du devis a échoué. Veuillez réessayer.');
        }
      })
      .finally(() => {
        if (isMountedRef.current) setIsSubmitting(false);
      });
  }, [currentUser?.id, currentUser?.phone, pendingAction, consumePendingAction]);

  const activeServiceOption =
    CONCIERGE_SERVICES_P2.find((s) => s.label === selectedService) || CONCIERGE_SERVICES_P2[0];
  const isSearchService = isCustomSearchService(selectedService);

  const buildPayload = () => ({
    service_type: selectedService,
    services: [selectedService],
    full_name: fullName,
    phone,
    whatsapp: phone,
    email: email.trim() || undefined,
    commune,
    quartier: isSearchService && quartier.trim() ? quartier.trim() : undefined,
    budget_max: budgetMax,
    currency,
    description,
    project_type: isSearchService && projet ? projet : undefined,
    property_type: isSearchService && typeBien ? typeBien : undefined,
    bedrooms: isSearchService && chambres ? Number(chambres) : undefined,
    user_id: currentUser?.id || undefined,
  });

  const executeSubmit = async () => {
    setSubmitError(null);
    const payload = buildPayload();
    const validation = validateConciergerieRequest(payload);
    if (!validation.isValid) {
      setFieldErrors(validation.errors);
      setSubmitError('Merci de vérifier les champs indiqués ci-dessous.');
      return;
    }

    setFieldErrors({});
    if (!currentUser?.id && selectedService === 'Estimation ou demande de devis sur mesure') {
      queuePendingAction({
        type: 'quote',
        returnPath: '/conciergerie',
        notice: 'Connectez-vous pour envoyer votre demande de devis conciergerie sur mesure et la suivre dans votre espace.',
        payload,
      });
      const targetConnexion = buildConnexionRedirectPath('/conciergerie');
      if (onNavigatePath) {
        onNavigatePath(targetConnexion);
      } else {
        dispatchAppNavigate(targetConnexion);
      }
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await submitConciergerieRequest(payload);
      if (res.success && res.data) {
        setSubmittedDossier(res.data);
        setTrackRef(res.data.reference || '');
        setTrackPhone(phone);
      } else {
        if (res.errors) setFieldErrors(res.errors);
        setSubmitError(
          res.error || 'L’envoi a échoué. Aucune donnée n’a été enregistrée localement. Veuillez réessayer.'
        );
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await executeSubmit();
  };

  const executeTrackLookup = async (refValue = trackRef, phoneValue = trackPhone) => {
    setTrackError(null);
    if (!refValue.trim() || !phoneValue.trim()) {
      setTrackError('Veuillez saisir votre numéro de suivi et votre numéro de téléphone.');
      return;
    }
    setIsTracking(true);
    try {
      const res = await trackConciergeRequest(refValue, phoneValue);
      if (res.success && res.data) {
        setTrackedDossier(res.data);
        setTrackRef(res.data.reference || refValue.trim().toUpperCase());
        setTrackPhone(phoneValue.trim());
      } else {
        setTrackedDossier(null);
        setTrackError(res.error || 'Impossible de charger ce dossier. Veuillez réessayer.');
      }
    } finally {
      setIsTracking(false);
    }
  };

  const handleTrackSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await executeTrackLookup();
  };

  const handleCopyReference = async (refText: string) => {
    try {
      await navigator.clipboard.writeText(refText);
      setCopiedRef(true);
      setTimeout(() => setCopiedRef(false), 2000);
    } catch {}
  };

  const handleOpenTrackedFromConfirmation = async () => {
    if (!submittedDossier) return;
    const refVal = submittedDossier.reference || '';
    const phoneVal = submittedDossier.phone || phone;
    setActiveTab('track');
    setTrackRef(refVal);
    setTrackPhone(phoneVal);
    await executeTrackLookup(refVal, phoneVal);
  };

  const executeSendClientMessage = async () => {
    if (!trackedDossier || !clientMessage.trim()) return;
    setMsgError(null);
    setIsSendingMsg(true);
    try {
      const res = await sendClientConciergeMessage(
        trackedDossier.reference || trackRef,
        trackPhone,
        clientMessage.trim()
      );
      if (res.success && res.data) {
        setTrackedDossier((prev) =>
          prev
            ? {
                ...prev,
                proposals: res.data!.proposals,
                messages: res.data!.messages,
                history: res.data!.history,
              }
            : prev
        );
        setClientMessage('');
      } else {
        setMsgError(res.error || 'Échec de l’envoi du message. Veuillez réessayer.');
      }
    } finally {
      setIsSendingMsg(false);
    }
  };

  const handleRespondProposal = async (
    proposal: ConciergeProposalRecord,
    decision: 'accepted' | 'rejected'
  ) => {
    if (!trackedDossier) return;
    setProposalError(null);
    setRespondingPropId(proposal.property_id);
    try {
      const res = await respondToConciergeProposal(proposal.property_id, {
        reference: trackedDossier.reference || trackRef,
        phone: trackPhone,
        decision,
        comment: proposalComments[proposal.property_id]?.trim() || undefined,
      });
      if (res.success && res.data) {
        setTrackedDossier((prev) =>
          prev
            ? {
                ...prev,
                proposals: res.data!.proposals,
                messages: res.data!.messages,
                history: res.data!.history,
              }
            : prev
        );
      } else {
        setProposalError(res.error || 'Impossible d’enregistrer votre réponse. Veuillez réessayer.');
      }
    } finally {
      setRespondingPropId(null);
    }
  };

  const openPropertyPage = (prop: ConciergeProposalRecord['property']) => {
    if (!prop?.id) return;
    const slug = getPropertySlug(prop as any);
    const targetPath = `/annonces/${encodeURIComponent(slug)}`;
    if (onNavigatePath) {
      onNavigatePath(targetPath);
    } else {
      window.location.href = targetPath;
    }
  };

  const statusSteps = CONCIERGE_P2_STATUSES.filter((s) => s.key !== 'annulee');
  const currentTrackedStatus = trackedDossier ? normalizeConciergeStatusP2(trackedDossier.status) : 'nouvelle';
  const currentTrackedMeta = getConciergeStatusMeta(currentTrackedStatus);

  const supportWhatsApp = (
    contactSettings?.supportWhatsApp ||
    contactSettings?.vipConcierge?.whatsapp ||
    '+243845294616'
  ).replace(/[^0-9]/g, '');

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 pb-24">
      {/* En-tête éditorial sobre */}
      <div className="bg-white border-b border-slate-200">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 sm:py-8">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            {onReturnHome && (
              <button
                type="button"
                onClick={onReturnHome}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900 transition-colors cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Retour à l’accueil</span>
              </button>
            )}
            <a
              href={`https://wa.me/${supportWhatsApp}?text=${encodeURIComponent(
                'Bonjour Kinimmo Conciergerie, j’ai besoin d’aide pour ma demande.'
              )}`}
              target="_blank"
              rel="noopener noreferrer"
              className="text-xs font-semibold text-emerald-700 hover:text-emerald-800 inline-flex items-center gap-1.5"
            >
              <span>WhatsApp direct</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </a>
          </div>

          <div className="flex flex-col md:flex-row md:items-end justify-between gap-5">
            <div className="space-y-2 max-w-2xl">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#1D4ED8]">
                <Compass className="w-4 h-4" />
                <span>Conciergerie Kinimmo · Kinshasa</span>
              </div>
              <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
                Accompagnement immobilier simple et suivi en direct
              </h1>
              <p className="text-sm text-slate-600">
                Décrivez votre demande en 1 minute, recevez votre numéro de suivi et échangez avec votre conseiller.
              </p>
            </div>

            {/* 2 onglets principaux */}
            <div className="inline-flex p-1 rounded-xl bg-slate-100 border border-slate-200 self-start md:self-auto">
              <button
                type="button"
                onClick={() => setActiveTab('create')}
                className={`min-h-[40px] px-4 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                  activeTab === 'create'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Nouvelle demande
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('track')}
                className={`min-h-[40px] px-4 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                  activeTab === 'track'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Suivre un dossier
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Contenu principal */}
      <div className="max-w-5xl mx-auto px-4 sm:px-6 pt-6 sm:pt-8">
        {/* ============================================================ */}
        {/* ONGLET 1 : NOUVELLE DEMANDE                                  */}
        {/* ============================================================ */}
        {activeTab === 'create' && (
          <div className="space-y-6">
            {submittedDossier ? (
              /* Écran de confirmation serveur réelle */
              <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-6 sm:p-8 max-w-2xl mx-auto space-y-6">
                <div className="flex items-start gap-3">
                  <div className="w-11 h-11 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                    <CheckCircle2 className="w-6 h-6" />
                  </div>
                  <div>
                    <h2 className="text-xl font-extrabold text-slate-900">
                      Demande enregistrée avec succès
                    </h2>
                    <p className="text-sm text-slate-600 mt-1">
                      Conservez votre numéro de suivi pour consulter l’avancement et valider les biens proposés.
                    </p>
                  </div>
                </div>

                <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block">
                      Numéro de suivi
                    </span>
                    <span className="text-xl sm:text-2xl font-mono font-extrabold text-slate-900 tabular-nums">
                      {submittedDossier.reference}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleCopyReference(submittedDossier.reference || '')}
                    className="min-h-[40px] px-3.5 py-2 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-xs font-bold text-slate-800 inline-flex items-center gap-1.5 cursor-pointer self-start sm:self-auto"
                  >
                    {copiedRef ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedRef ? 'Copié' : 'Copier le numéro'}</span>
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs text-slate-600 bg-slate-50/70 rounded-xl p-4 border border-slate-200/80">
                  <div>
                    <span className="text-slate-500 block">Service demandé</span>
                    <strong className="text-slate-900">{submittedDossier.service_type}</strong>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Téléphone associé</span>
                    <strong className="text-slate-900 tabular-nums">{submittedDossier.phone}</strong>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Commune</span>
                    <strong className="text-slate-900">{submittedDossier.commune}</strong>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Budget indiqué</span>
                    <strong className="text-slate-900 tabular-nums">
                      {Number(submittedDossier.budget_max || 0).toLocaleString('fr-FR')} {submittedDossier.currency}
                    </strong>
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row gap-3 pt-1">
                  <button
                    type="button"
                    onClick={handleOpenTrackedFromConfirmation}
                    className="flex-1 min-h-[46px] px-5 py-3 rounded-xl bg-[#1D4ED8] hover:bg-blue-800 text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <span>Suivre ma demande maintenant</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSubmittedDossier(null);
                      setDescription('');
                      setBudgetMax('');
                    }}
                    className="min-h-[46px] px-4 py-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold cursor-pointer"
                  >
                    Nouvelle demande
                  </button>
                </div>
              </div>
            ) : (
              /* Formulaire progressif simple */
              <form onSubmit={handleFormSubmit} noValidate className="space-y-6">
                {/* Étape 1 : Choix du service (5 services officiels) */}
                <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-5 sm:p-6 space-y-4">
                  <div>
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                      Étape 1 sur 2
                    </span>
                    <h2 className="text-base sm:text-lg font-bold text-slate-900 mt-0.5">
                      Quel service souhaitez-vous ?
                    </h2>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                    {CONCIERGE_SERVICES_P2.map((svc) => {
                      const isSelected = selectedService === svc.label;
                      return (
                        <button
                          key={svc.id}
                          type="button"
                          onClick={() => setSelectedService(svc.label)}
                          className={`p-3.5 rounded-xl border text-left transition-all cursor-pointer flex items-start gap-3 ${
                            isSelected
                              ? 'border-[#1D4ED8] bg-blue-50/70 ring-1 ring-[#1D4ED8]/30'
                              : 'border-slate-200 bg-white hover:bg-slate-50'
                          }`}
                        >
                          <div
                            className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                              isSelected ? 'bg-[#1D4ED8] text-white' : 'bg-slate-100 text-slate-700'
                            }`}
                          >
                            {SERVICE_ICONS[svc.id]}
                          </div>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-xs font-bold text-slate-900 leading-snug">
                                {svc.label}
                              </span>
                              {svc.requiresAccount && !currentUser && (
                                <span className="inline-flex items-center gap-1 text-[10px] font-bold text-[#1D4ED8] bg-blue-50 px-1.5 py-0.5 rounded">
                                  <Lock className="w-2.5 h-2.5" />
                                  Compte
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-slate-500 mt-0.5 leading-snug">
                              {svc.description}
                            </p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Étape 2 : Formulaire simple 5 champs */}
                <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-5 sm:p-6 space-y-5">
                  <div>
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                      Étape 2 sur 2
                    </span>
                    <h2 className="text-base sm:text-lg font-bold text-slate-900 mt-0.5">
                      Vos informations essentielles
                    </h2>
                  </div>

                  {submitError && (
                    <div
                      role="alert"
                      className="rounded-xl bg-rose-50 border border-rose-200 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="flex items-start gap-2.5 text-xs text-rose-900">
                        <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                        <span>{submitError}</span>
                      </div>
                      <button
                        type="button"
                        onClick={executeSubmit}
                        disabled={isSubmitting}
                        className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-rose-700 hover:bg-rose-800 text-white text-xs font-bold inline-flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-60"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${isSubmitting ? 'animate-spin' : ''}`} />
                        <span>Réessayer</span>
                      </button>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {/* 1. Nom complet */}
                    <div>
                      <label htmlFor="ccg-fullname" className="block text-xs font-bold text-slate-800 mb-1.5">
                        Nom complet *
                      </label>
                      <input
                        id="ccg-fullname"
                        type="text"
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder="Ex : Patrick Kabongo"
                        className={`w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border text-sm bg-white focus:outline-none focus:ring-2 ${
                          fieldErrors.nomComplet
                            ? 'border-rose-400 focus:ring-rose-200'
                            : 'border-slate-300 focus:border-[#1D4ED8] focus:ring-blue-100'
                        }`}
                      />
                      {fieldErrors.nomComplet && (
                        <p className="text-[11px] text-rose-600 mt-1">{fieldErrors.nomComplet}</p>
                      )}
                    </div>

                    {/* 2. Téléphone */}
                    <div>
                      <label htmlFor="ccg-phone" className="block text-xs font-bold text-slate-800 mb-1.5">
                        Téléphone / WhatsApp *
                      </label>
                      <input
                        id="ccg-phone"
                        type="tel"
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        placeholder="Ex : +243 81 234 5678"
                        className={`w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border text-sm bg-white focus:outline-none focus:ring-2 tabular-nums ${
                          fieldErrors.telephone
                            ? 'border-rose-400 focus:ring-rose-200'
                            : 'border-slate-300 focus:border-[#1D4ED8] focus:ring-blue-100'
                        }`}
                      />
                      <p className="text-[11px] text-slate-500 mt-1">
                        Utilisé pour consulter votre suivi en toute confidentialité.
                      </p>
                      {fieldErrors.telephone && (
                        <p className="text-[11px] text-rose-600 mt-1">{fieldErrors.telephone}</p>
                      )}
                    </div>

                    {/* 3. Commune */}
                    <div>
                      <label htmlFor="ccg-commune" className="block text-xs font-bold text-slate-800 mb-1.5">
                        Commune concernée *
                      </label>
                      <select
                        id="ccg-commune"
                        value={commune}
                        onChange={(e) => setCommune(e.target.value)}
                        className={`w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border text-sm bg-white focus:outline-none focus:ring-2 ${
                          fieldErrors.commune
                            ? 'border-rose-400 focus:ring-rose-200'
                            : 'border-slate-300 focus:border-[#1D4ED8] focus:ring-blue-100'
                        }`}
                      >
                        {KINSHASA_COMMUNES.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                      {fieldErrors.commune && (
                        <p className="text-[11px] text-rose-600 mt-1">{fieldErrors.commune}</p>
                      )}
                    </div>

                    {/* 4. Budget + Devise */}
                    <div>
                      <label htmlFor="ccg-budget" className="block text-xs font-bold text-slate-800 mb-1.5">
                        Budget ({currency}) *
                      </label>
                      <div className="flex gap-2">
                        <input
                          id="ccg-budget"
                          type="number"
                          min="1"
                          value={budgetMax}
                          onChange={(e) => setBudgetMax(e.target.value)}
                          placeholder={activeServiceOption.budgetHintUsd}
                          className={`flex-1 min-h-[44px] px-3.5 py-2.5 rounded-xl border text-sm bg-white focus:outline-none focus:ring-2 tabular-nums ${
                            fieldErrors.budgetMax
                              ? 'border-rose-400 focus:ring-rose-200'
                              : 'border-slate-300 focus:border-[#1D4ED8] focus:ring-blue-100'
                          }`}
                        />
                        <div className="inline-flex rounded-xl border border-slate-300 bg-slate-50 p-1 shrink-0">
                          {(['USD', 'CDF'] as const).map((curr) => (
                            <button
                              key={curr}
                              type="button"
                              onClick={() => setCurrency(curr)}
                              className={`px-3 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                                currency === curr ? 'bg-[#1D4ED8] text-white' : 'text-slate-700 hover:bg-slate-200/70'
                              }`}
                            >
                              {curr}
                            </button>
                          ))}
                        </div>
                      </div>
                      {fieldErrors.budgetMax && (
                        <p className="text-[11px] text-rose-600 mt-1">{fieldErrors.budgetMax}</p>
                      )}
                    </div>
                  </div>

                  {/* 5. Description */}
                  <div>
                    <label htmlFor="ccg-description" className="block text-xs font-bold text-slate-800 mb-1.5">
                      Description de votre besoin *
                    </label>
                    <textarea
                      id="ccg-description"
                      rows={3}
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      placeholder={
                        isSearchService
                          ? 'Ex : Je cherche un appartement meublé de 3 chambres à louer à Gombe avec groupe électrogène et parking.'
                          : 'Précisez le bien, la date souhaitée ou les documents à vérifier...'
                      }
                      className={`w-full px-3.5 py-2.5 rounded-xl border text-sm bg-white focus:outline-none focus:ring-2 ${
                        fieldErrors.message
                          ? 'border-rose-400 focus:ring-rose-200'
                          : 'border-slate-300 focus:border-[#1D4ED8] focus:ring-blue-100'
                      }`}
                    />
                    {fieldErrors.message && (
                      <p className="text-[11px] text-rose-600 mt-1">{fieldErrors.message}</p>
                    )}
                  </div>

                  {/* Critères optionnels uniquement pour Recherche de bien sur mesure */}
                  {isSearchService && (
                    <div className="pt-2 border-t border-slate-100">
                      <button
                        type="button"
                        onClick={() => setShowOptionalCriteria((v) => !v)}
                        className="inline-flex items-center gap-1.5 text-xs font-bold text-[#1D4ED8] hover:text-blue-800 cursor-pointer"
                      >
                        {showOptionalCriteria ? (
                          <ChevronUp className="w-4 h-4" />
                        ) : (
                          <ChevronDown className="w-4 h-4" />
                        )}
                        <span>
                          {showOptionalCriteria
                            ? 'Masquer les critères optionnels'
                            : 'Ajouter des critères optionnels (projet, type, chambres, quartier)'}
                        </span>
                      </button>

                      {showOptionalCriteria && (
                        <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 bg-slate-50 rounded-xl p-4 border border-slate-200/80">
                          <div>
                            <label className="block text-[11px] font-bold text-slate-700 mb-1">
                              Projet (optionnel)
                            </label>
                            <select
                              value={projet}
                              onChange={(e) => setProjet(e.target.value as any)}
                              className="w-full min-h-[40px] px-3 rounded-lg border border-slate-300 bg-white text-xs"
                            >
                              <option value="">Déduit de la description</option>
                              {CONCIERGERIE_PROJETS.map((p) => (
                                <option key={p} value={p}>
                                  {p}
                                </option>
                              ))}
                            </select>
                          </div>

                          <div>
                            <label className="block text-[11px] font-bold text-slate-700 mb-1">
                              Type de bien (optionnel)
                            </label>
                            <select
                              value={typeBien}
                              onChange={(e) => setTypeBien(e.target.value as any)}
                              className="w-full min-h-[40px] px-3 rounded-lg border border-slate-300 bg-white text-xs"
                            >
                              <option value="">Déduit de la description</option>
                              {CONCIERGERIE_TYPES_BIEN.map((t) => (
                                <option key={t} value={t}>
                                  {t}
                                </option>
                              ))}
                            </select>
                          </div>

                          <div>
                            <label className="block text-[11px] font-bold text-slate-700 mb-1">
                              Chambres min. (optionnel)
                            </label>
                            <input
                              type="number"
                              min="0"
                              max="20"
                              value={chambres}
                              onChange={(e) => setChambres(e.target.value)}
                              placeholder="Ex : 3"
                              className="w-full min-h-[40px] px-3 rounded-lg border border-slate-300 bg-white text-xs tabular-nums"
                            />
                          </div>

                          <div>
                            <label className="block text-[11px] font-bold text-slate-700 mb-1">
                              Quartier (optionnel)
                            </label>
                            <input
                              type="text"
                              value={quartier}
                              onChange={(e) => setQuartier(e.target.value)}
                              placeholder="Ex : Socimat, Macampagne"
                              className="w-full min-h-[40px] px-3 rounded-lg border border-slate-300 bg-white text-xs"
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-slate-100">
                    <p className="text-xs text-slate-500">
                      {!currentUser && selectedService === 'Estimation ou demande de devis sur mesure'
                        ? 'La demande de devis ouvre la connexion puis envoie automatiquement votre dossier au retour.'
                        : 'Demande et essai d’accompagnement accessibles sans compte — numéro de suivi remis immédiatement.'}
                    </p>
                    <button
                      type="submit"
                      disabled={isSubmitting}
                      className="min-h-[46px] px-6 py-3 rounded-xl bg-[#1D4ED8] hover:bg-blue-800 text-white text-xs font-bold tracking-wide inline-flex items-center justify-center gap-2 shadow-sm cursor-pointer disabled:opacity-60 shrink-0"
                    >
                      {isSubmitting ? (
                        <RefreshCw className="w-4 h-4 animate-spin" />
                      ) : (
                        <Send className="w-4 h-4" />
                      )}
                      <span>
                        {isSubmitting
                          ? 'Envoi en cours...'
                          : !currentUser && selectedService === 'Estimation ou demande de devis sur mesure'
                          ? 'Continuer et demander le devis'
                          : 'Envoyer ma demande'}
                      </span>
                    </button>
                  </div>
                </div>
              </form>
            )}
          </div>
        )}

        {/* ============================================================ */}
        {/* ONGLET 2 : SUIVI PAR NUMÉRO + TÉLÉPHONE                      */}
        {/* ============================================================ */}
        {activeTab === 'track' && (
          <div className="space-y-6">
            {/* Formulaire d'identification du dossier */}
            <form
              onSubmit={handleTrackSubmit}
              className="bg-white rounded-2xl border border-slate-200 shadow-xs p-5 sm:p-6 space-y-4"
            >
              <div>
                <h2 className="text-base sm:text-lg font-bold text-slate-900">
                  Consulter le suivi de ma demande
                </h2>
                <p className="text-xs text-slate-600 mt-0.5">
                  Entrez votre numéro de suivi (ex : KIN-CCG-2026-1234) et le téléphone utilisé lors de la demande.
                </p>
              </div>

              {myRequests.length > 0 && (
                <div className="bg-slate-50 rounded-xl p-3 border border-slate-200/80 space-y-2">
                  <span className="text-[11px] font-bold text-slate-600 block">
                    Vos demandes récentes
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {myRequests.slice(0, 4).map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          const refVal = item.reference || '';
                          const phoneVal = item.phone || trackPhone || '';
                          setTrackRef(refVal);
                          setTrackPhone(phoneVal);
                          executeTrackLookup(refVal, phoneVal);
                        }}
                        className="px-3 py-1.5 rounded-lg bg-white hover:bg-blue-50 border border-slate-200 text-xs font-semibold text-slate-800 cursor-pointer inline-flex items-center gap-1.5"
                      >
                        <span className="font-mono font-bold text-[#1D4ED8]">{item.reference}</span>
                        <span className="text-slate-400">·</span>
                        <span>{getConciergeStatusMeta(item.status).label}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label htmlFor="track-ref" className="block text-xs font-bold text-slate-700 mb-1">
                    Numéro de suivi *
                  </label>
                  <input
                    id="track-ref"
                    type="text"
                    value={trackRef}
                    onChange={(e) => setTrackRef(e.target.value.toUpperCase())}
                    placeholder="KIN-CCG-2026-XXXX"
                    className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 text-sm font-mono uppercase bg-white focus:outline-none focus:border-[#1D4ED8]"
                  />
                </div>

                <div>
                  <label htmlFor="track-phone" className="block text-xs font-bold text-slate-700 mb-1">
                    Téléphone *
                  </label>
                  <input
                    id="track-phone"
                    type="tel"
                    value={trackPhone}
                    onChange={(e) => setTrackPhone(e.target.value)}
                    placeholder="+243 81 234 5678"
                    className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 text-sm tabular-nums bg-white focus:outline-none focus:border-[#1D4ED8]"
                  />
                </div>

                <div className="flex items-end">
                  <button
                    type="submit"
                    disabled={isTracking}
                    className="w-full min-h-[44px] px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                  >
                    {isTracking ? (
                      <RefreshCw className="w-4 h-4 animate-spin" />
                    ) : (
                      <Search className="w-4 h-4" />
                    )}
                    <span>{isTracking ? 'Recherche...' : 'Consulter'}</span>
                  </button>
                </div>
              </div>

              {trackError && (
                <div
                  role="alert"
                  className="rounded-xl bg-rose-50 border border-rose-200 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-rose-900"
                >
                  <div className="flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                    <span>{trackError}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => executeTrackLookup()}
                    className="px-3 py-1.5 rounded-lg bg-rose-700 text-white font-bold text-xs cursor-pointer self-start sm:self-auto"
                  >
                    Réessayer
                  </button>
                </div>
              )}
            </form>

            {/* Vue dossier chargé */}
            {trackedDossier && (
              <div className="space-y-6">
                {/* En-tête & Stepper des 5 statuts */}
                <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-5 sm:p-6 space-y-5">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
                    <div>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                        <span className="font-mono font-bold text-slate-900">
                          {trackedDossier.reference}
                        </span>
                        <span>·</span>
                        <span>{trackedDossier.service_type}</span>
                        <span>·</span>
                        <span className="tabular-nums">
                          {new Date(trackedDossier.created_at || Date.now()).toLocaleDateString('fr-FR')}
                        </span>
                      </div>
                      <h3 className="text-lg font-extrabold text-slate-900 mt-1">
                        {trackedDossier.commune} · Budget{' '}
                        <span className="tabular-nums">
                          {Number(trackedDossier.budget_max || 0).toLocaleString('fr-FR')} {trackedDossier.currency}
                        </span>
                      </h3>
                    </div>

                    <div className="flex flex-col sm:items-end gap-1">
                      <span
                        className={`inline-flex items-center px-3 py-1 rounded-lg border text-xs font-bold ${currentTrackedMeta.badgeClass}`}
                      >
                        {currentTrackedMeta.label}
                      </span>
                      {trackedDossier.assigned_agent_name && (
                        <span className="text-xs text-slate-600 inline-flex items-center gap-1">
                          <UserCheck className="w-3.5 h-3.5 text-emerald-600" />
                          <span>Conseiller : {trackedDossier.assigned_agent_name}</span>
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Barre de progression des statuts */}
                  {currentTrackedStatus === 'annulee' ? (
                    <div className="rounded-xl bg-slate-100 border border-slate-200 p-3.5 text-xs text-slate-700">
                      Cette demande est actuellement marquée comme <strong>Annulée</strong>. Vous pouvez créer une nouvelle demande à tout moment.
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {statusSteps.map((step) => {
                        const isReached = currentTrackedMeta.stepIndex >= step.stepIndex;
                        const isCurrent = currentTrackedMeta.key === step.key;
                        return (
                          <div
                            key={step.key}
                            className={`rounded-xl p-3 border text-xs transition-colors ${
                              isCurrent
                                ? 'bg-blue-50 border-[#1D4ED8] text-slate-900'
                                : isReached
                                ? 'bg-emerald-50/70 border-emerald-200 text-emerald-900'
                                : 'bg-slate-50 border-slate-200 text-slate-500'
                            }`}
                          >
                            <div className="flex items-center justify-between font-bold">
                              <span>{step.label}</span>
                              {isReached && <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />}
                            </div>
                            <p className="text-[11px] opacity-80 mt-0.5 leading-snug">{step.description}</p>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {trackedDossier.description && (
                    <div className="text-xs text-slate-600 bg-slate-50 rounded-xl p-3.5 border border-slate-200/70">
                      <span className="font-bold text-slate-800 block mb-0.5">Votre description initiale</span>
                      {trackedDossier.description}
                    </div>
                  )}
                </div>

                {/* Section Propositions de biens */}
                <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-5 sm:p-6 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                        <Building2 className="w-4 h-4 text-[#1D4ED8]" />
                        <span>Biens proposés par votre conseiller</span>
                      </h3>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Acceptez les biens qui vous intéressent pour organiser une visite, ou refusez ceux qui ne conviennent pas.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => executeTrackLookup()}
                      className="text-xs font-semibold text-slate-600 hover:text-slate-900 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${isTracking ? 'animate-spin' : ''}`} />
                      <span>Actualiser</span>
                    </button>
                  </div>

                  {proposalError && (
                    <div className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-xs text-rose-900 flex items-center gap-2">
                      <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                      <span>{proposalError}</span>
                    </div>
                  )}

                  {!trackedDossier.proposals || trackedDossier.proposals.length === 0 ? (
                    <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-5 text-center space-y-2">
                      <p className="text-xs text-slate-600">
                        Aucune proposition envoyée pour le moment. Notre équipe sélectionne et vérifie les options adaptées avant de vous les transmettre.
                      </p>
                      {onExploreProperties && (
                        <button
                          type="button"
                          onClick={onExploreProperties}
                          className="text-xs font-bold text-[#1D4ED8] hover:underline cursor-pointer"
                        >
                          Parcourir le catalogue public en attendant
                        </button>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {trackedDossier.proposals.map((proposal) => {
                        const prop = proposal.property;
                        const thumb =
                          (prop && Array.isArray(prop.images) && prop.images[0]) ||
                          'https://images.unsplash.com/photo-1600585154340-be6161a56a0c?w=400';
                        const isPending = proposal.client_status === 'pending';
                        const isAccepted = proposal.client_status === 'accepted';
                        const isBusy = respondingPropId === proposal.property_id;

                        return (
                          <div
                            key={proposal.id || proposal.property_id}
                            className={`rounded-xl border p-4 space-y-3 ${
                              isAccepted
                                ? 'border-emerald-300 bg-emerald-50/40'
                                : proposal.client_status === 'rejected'
                                ? 'border-slate-200 bg-slate-50/70'
                                : 'border-slate-200 bg-white'
                            }`}
                          >
                            <div className="flex flex-col sm:flex-row gap-3.5">
                              <img
                                src={thumb}
                                alt={prop?.title || 'Bien proposé'}
                                className="w-full sm:w-28 h-36 sm:h-24 rounded-lg object-cover shrink-0 bg-slate-100"
                              />
                              <div className="flex-1 min-w-0 space-y-1.5">
                                <div className="flex flex-wrap items-start justify-between gap-2">
                                  <div>
                                    <h4 className="text-sm font-bold text-slate-900 leading-snug">
                                      {prop?.title || `Bien #${proposal.property_id}`}
                                    </h4>
                                    <div className="text-xs text-slate-600 flex flex-wrap items-center gap-2 mt-0.5">
                                      <span className="font-bold text-slate-900 tabular-nums">
                                        {Number(prop?.price || 0).toLocaleString('fr-FR')} {prop?.currency || 'USD'}
                                      </span>
                                      <span>·</span>
                                      <span className="inline-flex items-center gap-1">
                                        <MapPin className="w-3 h-3 text-slate-400" />
                                        {prop?.commune || 'Kinshasa'}
                                        {prop?.quartier ? `, ${prop.quartier}` : ''}
                                      </span>
                                      {proposal.match_score > 0 && (
                                        <>
                                          <span>·</span>
                                          <span className="font-bold text-[#1D4ED8] tabular-nums">
                                            {proposal.match_score}% compatible
                                          </span>
                                        </>
                                      )}
                                    </div>
                                  </div>

                                  <span
                                    className={`text-[11px] font-bold px-2.5 py-1 rounded-md border ${
                                      isAccepted
                                        ? 'bg-emerald-100 text-emerald-900 border-emerald-200'
                                        : proposal.client_status === 'rejected'
                                        ? 'bg-slate-200 text-slate-700 border-slate-300'
                                        : 'bg-blue-50 text-blue-800 border-blue-200'
                                    }`}
                                  >
                                    {isAccepted
                                      ? 'Accepté'
                                      : proposal.client_status === 'rejected'
                                      ? 'Refusé'
                                      : 'En attente de votre avis'}
                                  </span>
                                </div>

                                {proposal.match_reasons.length > 0 && (
                                  <p className="text-[11px] text-slate-500">
                                    {proposal.match_reasons.join(' · ')}
                                  </p>
                                )}

                                {proposal.team_note && (
                                  <p className="text-xs text-slate-700 bg-slate-50 rounded-lg px-2.5 py-1.5 border border-slate-200/70">
                                    Note du conseiller : {proposal.team_note}
                                  </p>
                                )}

                                {prop && (
                                  <button
                                    type="button"
                                    onClick={() => openPropertyPage(prop)}
                                    className="text-xs font-bold text-[#1D4ED8] hover:underline cursor-pointer inline-flex items-center gap-1"
                                  >
                                    <span>Voir la fiche complète du bien</span>
                                    <ArrowRight className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            </div>

                            {/* Actions Accepter / Refuser */}
                            <div className="pt-2 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center gap-2">
                              <input
                                type="text"
                                value={proposalComments[proposal.property_id] ?? proposal.client_comment ?? ''}
                                onChange={(e) =>
                                  setProposalComments((prev) => ({
                                    ...prev,
                                    [proposal.property_id]: e.target.value,
                                  }))
                                }
                                placeholder="Commentaire optionnel (ex : disponible samedi matin, trop éloigné...)"
                                className="flex-1 min-h-[40px] px-3 rounded-lg border border-slate-300 text-xs bg-white focus:outline-none focus:border-[#1D4ED8]"
                              />
                              <div className="flex items-center gap-2 shrink-0">
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => handleRespondProposal(proposal, 'accepted')}
                                  className={`min-h-[40px] px-3.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 ${
                                    isAccepted
                                      ? 'bg-emerald-700 text-white'
                                      : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                                  }`}
                                >
                                  <ThumbsUp className="w-3.5 h-3.5" />
                                  <span>{isAccepted ? 'Accepté' : 'Accepter'}</span>
                                </button>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => handleRespondProposal(proposal, 'rejected')}
                                  className={`min-h-[40px] px-3.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 border ${
                                    proposal.client_status === 'rejected'
                                      ? 'bg-slate-800 text-white border-slate-800'
                                      : 'bg-white hover:bg-rose-50 text-slate-700 hover:text-rose-700 border-slate-300'
                                  }`}
                                >
                                  <ThumbsDown className="w-3.5 h-3.5" />
                                  <span>{isPending ? 'Refuser' : proposal.client_status === 'rejected' ? 'Refusé' : 'Refuser'}</span>
                                </button>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Messages & Historique côte à côte */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  {/* Messages */}
                  <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-5 sm:p-6 flex flex-col justify-between space-y-4">
                    <div className="space-y-3">
                      <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                        <MessageSquare className="w-4 h-4 text-[#1D4ED8]" />
                        <span>Messages avec l’équipe</span>
                      </h3>

                      <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
                        {!trackedDossier.messages || trackedDossier.messages.length === 0 ? (
                          <p className="text-xs text-slate-500 py-4 text-center bg-slate-50 rounded-xl">
                            Aucun message pour le moment. Écrivez à votre conseiller ci-dessous.
                          </p>
                        ) : (
                          trackedDossier.messages.map((msg) => {
                            const isClient = msg.sender_role === 'client';
                            return (
                              <div
                                key={msg.id}
                                className={`rounded-xl p-3 text-xs ${
                                  isClient
                                    ? 'bg-blue-50 border border-blue-200/80 ml-6'
                                    : 'bg-slate-50 border border-slate-200 mr-6'
                                }`}
                              >
                                <div className="flex items-center justify-between gap-2 mb-1">
                                  <strong className="text-slate-900">{msg.sender_name}</strong>
                                  <span className="text-[10px] text-slate-500 tabular-nums">
                                    {new Date(msg.created_at).toLocaleString('fr-FR', {
                                      day: '2-digit',
                                      month: '2-digit',
                                      hour: '2-digit',
                                      minute: '2-digit',
                                    })}
                                  </span>
                                </div>
                                <p className="text-slate-700 leading-relaxed">{msg.message}</p>
                              </div>
                            );
                          })
                        )}
                      </div>
                    </div>

                    <div className="space-y-2 pt-2 border-t border-slate-100">
                      {msgError && (
                        <div className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2 flex items-center justify-between gap-2">
                          <span>{msgError}</span>
                          <button
                            type="button"
                            onClick={executeSendClientMessage}
                            className="font-bold underline cursor-pointer shrink-0"
                          >
                            Réessayer
                          </button>
                        </div>
                      )}

                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={clientMessage}
                          onChange={(e) => setClientMessage(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && !e.shiftKey) {
                              e.preventDefault();
                              executeSendClientMessage();
                            }
                          }}
                          placeholder="Écrire un message à votre conseiller..."
                          className="flex-1 min-h-[42px] px-3.5 rounded-xl border border-slate-300 text-xs bg-white focus:outline-none focus:border-[#1D4ED8]"
                        />
                        <button
                          type="button"
                          disabled={isSendingMsg || !clientMessage.trim()}
                          onClick={executeSendClientMessage}
                          className="min-h-[42px] px-4 rounded-xl bg-[#1D4ED8] hover:bg-blue-800 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                          <Send className="w-3.5 h-3.5" />
                          <span>Envoyer</span>
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Historique chronologique */}
                  <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-5 sm:p-6 space-y-3">
                    <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                      <History className="w-4 h-4 text-slate-700" />
                      <span>Historique du dossier</span>
                    </h3>

                    {!trackedDossier.history || trackedDossier.history.length === 0 ? (
                      <p className="text-xs text-slate-500 py-4 text-center bg-slate-50 rounded-xl">
                        Création enregistrée le{' '}
                        {new Date(trackedDossier.created_at || Date.now()).toLocaleDateString('fr-FR')}.
                      </p>
                    ) : (
                      <div className="space-y-3 max-h-80 overflow-y-auto pr-1">
                        {trackedDossier.history.map((item) => (
                          <div
                            key={item.id}
                            className="flex items-start justify-between gap-3 pb-2.5 border-b border-slate-100 last:border-b-0 text-xs"
                          >
                            <div>
                              <div className="font-bold text-slate-900">{item.label}</div>
                              {item.details && <p className="text-slate-600 mt-0.5">{item.details}</p>}
                              {item.actor_name && (
                                <span className="text-[11px] text-slate-400">{item.actor_name}</span>
                              )}
                            </div>
                            <span className="text-[11px] text-slate-400 shrink-0 tabular-nums">
                              {new Date(item.created_at).toLocaleString('fr-FR', {
                                day: '2-digit',
                                month: '2-digit',
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
