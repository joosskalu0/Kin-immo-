import React, { useState, useEffect } from 'react';
import { useApp } from '../../context/AppContext';
import { Property, ListingLifecycleStatus, LeadRequest, VisibilityOption, Invoice, AvailabilitySchedule, NotificationPreferences } from '../../types';
import { mysqlApi } from '../../services/mysqlApi';
import { buildBoostPath, dispatchAppNavigate } from '../../utils/navigation';
import { KINSHASA_COMMUNES_LIST } from '../../data/kinshasaLocations';
import {
  AGENT_LANGUAGE_OPTIONS,
  AGENT_SPECIALTY_OPTIONS,
  createEmptyAvailabilitySchedule,
  evaluateAgentAvailability,
  isRealPhoneValue,
  normalizeAvailabilitySchedule,
  normalizeNotificationPreferences,
  parseStringArray,
} from '../../utils/profileHelpers';
import {
  DEFAULT_FEATURED_SLOTS_LIMIT,
  evaluateBoostRequestStatus,
  getActiveBoostDisplay,
  parseFeaturedSlotsLimit,
  resolveBoostPrimaryLabel,
} from '../../utils/boostHelpers';
import {
  LISTING_STATUS_CONFIG,
  getListingLifecycleStatus,
  canUserEditProperty,
  canBoostProperty,
} from '../../utils/propertyStatusHelpers';
import { AgentVideoPublishManager } from './AgentVideoPublishManager';
import { TrustBadge } from '../Trust/TrustBadge';
import { TrustVerificationModal } from '../Trust/TrustVerificationModal';
import { AgentTrustSpace } from '../Trust/AgentTrustSpace';
import { AccountBillingPortal } from './AccountBillingPortal';
import { PaymentReminderBanner } from './PaymentReminderBanner';
import { ImageFileField } from '../Profile/ImageFileField';
import { AvailabilityScheduleEditor } from '../Profile/AvailabilityScheduleEditor';
import {
  Building2,
  Plus,
  Edit,
  Eye,
  Trash2,
  Camera,
  Film,
  Users,
  Calendar,
  BarChart3,
  Sparkles,
  CreditCard,
  User as UserIcon,
  Bell,
  Phone,
  ShieldCheck,
  CheckCircle2,
  AlertTriangle,
  ArrowUpRight,
  Check,
  X,
  Clock,
  MapPin,
  Search,
  Filter,
  Ban,
  Crown,
  Zap,
  Send,
  HelpCircle,
  Lock,
  ExternalLink,
  MessageCircle,
  FileText,
  BadgeCheck,
  TrendingUp,
  Receipt,
  Layers,
  RefreshCw
} from 'lucide-react';

export type AgentSectionId =
  | 'overview'
  | 'my_properties'
  | 'kinimmo_trust'
  | 'media_manager'
  | 'leads'
  | 'visits_calendar'
  | 'analytics'
  | 'boosts'
  | 'billing_subscription'
  | 'profile_whatsapp'
  | 'notifications_settings';

interface AgentDashboardViewProps {
  onOpenSubmitProperty?: () => void;
  onOpenSecurityModal?: () => void;
  forcedSection?: AgentSectionId;
  hideTopNav?: boolean;
}

export const AgentDashboardView: React.FC<AgentDashboardViewProps> = ({
  onOpenSubmitProperty,
  onOpenSecurityModal,
  forcedSection,
  hideTopNav = false,
}) => {
  const {
    user,
    setUser,
    properties,
    updatePropertyListingStatus,
    setEditingProperty,
    setIsSubmitPropertyOpen,
    setActivePropertyModalId,
    leads,
    updateLeadStatus,
    deleteLead,
    invoices,
    addInvoice,
    agents,
    agencies,
    saveAgentProfile,
    subscriptionPlans,
    cdfExchangeRate,
    propertyVideos,
    contactSettings,
    requestConfirm,
  } = useApp();

  const [activeSection, setActiveSection] = useState<AgentSectionId>(forcedSection || 'overview');
  const [statusErrorMsg, setStatusErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (forcedSection) {
      setActiveSection(forcedSection);
    }
  }, [forcedSection]);
  const [propertyFilter, setPropertyFilter] = useState<'ALL' | ListingLifecycleStatus>('ALL');
  const [propertySearch, setPropertySearch] = useState('');

  // Status Change Modal State
  const [statusModalProperty, setStatusModalProperty] = useState<Property | null>(null);
  const [targetStatus, setTargetStatus] = useState<ListingLifecycleStatus>('SOLD');
  const [statusChangeNote, setStatusChangeNote] = useState('');
  const [isSubmittingStatus, setIsSubmittingStatus] = useState(false);
  const [statusHistoryViewProperty, setStatusHistoryViewProperty] = useState<Property | null>(null);

  // Agent's Personal Boost Requests & Configurable Options
  const [agentBoostRequests, setAgentBoostRequests] = useState<any[]>([]);
  const [visibilityOptions, setVisibilityOptions] = useState<VisibilityOption[]>([]);
  const [featuredSlotsLimit, setFeaturedSlotsLimit] = useState<number>(() =>
    parseFeaturedSlotsLimit(contactSettings?.featuredSlotsLimit ?? DEFAULT_FEATURED_SLOTS_LIMIT)
  );
  const [activeSlotsCount, setActiveSlotsCount] = useState<number>(0);
  const [isLoadingAgentBoosts, setIsLoadingAgentBoosts] = useState(false);
  const [extendingBoostId, setExtendingBoostId] = useState<string | null>(null);
  const [boostActionError, setBoostActionError] = useState<string | null>(null);

  const loadAgentBoosts = async () => {
    setIsLoadingAgentBoosts(true);
    try {
      const [res, optRes] = await Promise.all([
        mysqlApi.getMyBoosts().catch(() => null),
        mysqlApi.getVisibilityOptions().catch(() => null),
      ]);
      if (res && Array.isArray(res.boosts)) {
        setAgentBoostRequests(res.boosts);
      }
      if (res?.featured_slots_limit) {
        setFeaturedSlotsLimit(parseFeaturedSlotsLimit(res.featured_slots_limit));
      }
      if (typeof res?.active_slots_count === 'number') {
        setActiveSlotsCount(res.active_slots_count);
      }
      if (optRes?.success && Array.isArray(optRes.options)) {
        setVisibilityOptions(optRes.options.filter((o: any) => o.is_active !== false));
      }
    } catch (e) {
      console.warn('Erreur chargement des boosts agent:', e);
    } finally {
      setIsLoadingAgentBoosts(false);
    }
  };

  useEffect(() => {
    loadAgentBoosts();
  }, [user?.id]);

  const handleOneTapExtendBoost = async (boost: any) => {
    if (!boost?.property_id) {
      dispatchAppNavigate('/pro/boost');
      return;
    }
    const targetOptionId = boost.option_id || 'opt_featured_7d';
    setExtendingBoostId(boost.id);
    setBoostActionError(null);
    try {
      const res = await mysqlApi.createBoostOrder(
        boost.property_id,
        targetOptionId,
        boost.payment_method_id || undefined,
        'manual_mobile_money',
        boost.id
      );

      if (res?.success && res?.invoice) {
        const inv = res.invoice;
        const matchedOpt = visibilityOptions.find((o) => o.id === targetOptionId);
        const amountUsd = Number(inv.amount ?? inv.total_amount ?? matchedOpt?.price_usd ?? 10);
        const amountCdf = Number(inv.amount_cdf ?? inv.total_amount_cdf ?? Math.round(amountUsd * cdfExchangeRate));
        const renewalInvoice: Invoice = {
          id: inv.id,
          invoiceNumber: inv.invoice_number || `INV-${Date.now()}`,
          targetType: 'property',
          targetId: boost.property_id,
          targetName: user?.name || 'Annonceur Kinshasa',
          targetEmail: user?.email || '',
          targetPhone: user?.phone || '',
          invoiceType: 'boost',
          propertyId: boost.property_id,
          propertyTitle: inv.property_title || boost.property_title || 'Bien immobilier',
          optionId: targetOptionId,
          optionName: inv.option_name || boost.option_name || matchedOpt?.name,
          boost_type: inv.boost_type || boost.boost_type,
          boost_label: inv.boost_label || boost.boost_label,
          extends_boost_id: boost.id,
          totalAmount: amountUsd,
          subtotalAmount: amountUsd,
          taxAmount: 0,
          totalAmountCDF: amountCdf,
          currency: 'USD',
          status: 'pending',
          paymentMethod: 'mpesa',
          dueDate: new Date(Date.now() + 7 * 86400000).toISOString().split('T')[0],
          createdAt: new Date().toISOString(),
          items: [
            {
              id: `item_${Date.now()}`,
              description: `Prolongation boost : ${inv.option_name || boost.option_name || 'Mise en avant'} (${inv.property_title || boost.property_title})`,
              quantity: 1,
              amount: amountUsd,
            },
          ],
        };
        addInvoice(renewalInvoice);
        dispatchAppNavigate(
          buildBoostPath(boost.property_id, {
            invoiceId: inv.id,
            optionId: targetOptionId,
          })
        );
      } else {
        setBoostActionError(res?.message || res?.error || 'Impossible de créer la facture de prolongation.');
      }
    } catch (err: any) {
      setBoostActionError(err?.message || 'Erreur réseau lors de la prolongation.');
    } finally {
      setExtendingBoostId(null);
    }
  };

  // Kinimmo Trust Application Modal
  const [isTrustModalOpen, setIsTrustModalOpen] = useState(false);

  // Profile Form State (aucune valeur de démonstration par défaut)
  const matchingAgent = agents.find(
    (a) => a.id === user?.id || a.userId === user?.id || (user?.agentId && a.id === user.agentId)
  );
  const [profileName, setProfileName] = useState('');
  const [profileAvatar, setProfileAvatar] = useState('');
  const [profileTitle, setProfileTitle] = useState('');
  const [profilePhone, setProfilePhone] = useState('');
  const [profileWhatsapp, setProfileWhatsapp] = useState('');
  const [profilePreferredCommune, setProfilePreferredCommune] = useState('');
  const [profileNotifPrefs, setProfileNotifPrefs] = useState<NotificationPreferences>({
    configured: true,
    emailAlerts: false,
    whatsappAlerts: false,
    inAppAlerts: true,
    instantAlerts: true,
    dailyDigest: false,
    favoriteUpdates: true,
  });
  const [profileBio, setProfileBio] = useState('');
  const [profileSpecialties, setProfileSpecialties] = useState<string[]>([]);
  const [profileOperatingCommunes, setProfileOperatingCommunes] = useState<string[]>([]);
  const [profileLanguages, setProfileLanguages] = useState<string[]>([]);
  const [profileExperienceYears, setProfileExperienceYears] = useState<string>('');
  const [profileCardNumber, setProfileCardNumber] = useState('');
  const [agencyMode, setAgencyMode] = useState<'registered' | 'custom' | 'independent'>('independent');
  const [selectedAgencyId, setSelectedAgencyId] = useState('');
  const [customAgencyName, setCustomAgencyName] = useState('');
  const [profileSchedule, setProfileSchedule] = useState<AvailabilitySchedule>(() =>
    createEmptyAvailabilitySchedule()
  );
  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [profileSuccessMsg, setProfileSuccessMsg] = useState<string | null>(null);
  const [profileErrorMsg, setProfileErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    setProfileName(matchingAgent?.name || user.name || '');
    setProfileAvatar(matchingAgent?.avatar || user.avatar || '');
    setProfileTitle(matchingAgent?.title || '');
    setProfilePhone(
      isRealPhoneValue(matchingAgent?.phone)
        ? String(matchingAgent?.phone)
        : isRealPhoneValue(user.phone)
        ? String(user.phone)
        : ''
    );
    setProfileWhatsapp(
      isRealPhoneValue(matchingAgent?.whatsapp)
        ? String(matchingAgent?.whatsapp)
        : isRealPhoneValue(user.whatsapp)
        ? String(user.whatsapp)
        : ''
    );
    setProfilePreferredCommune(matchingAgent?.preferredCommune || user.preferredCommune || '');
    const mergedNotif = normalizeNotificationPreferences(
      matchingAgent?.notificationPreferences || user.notificationPreferences
    );
    setProfileNotifPrefs(
      mergedNotif
        ? {
            emailAlerts: false,
            whatsappAlerts: false,
            inAppAlerts: true,
            instantAlerts: true,
            dailyDigest: false,
            favoriteUpdates: true,
            ...mergedNotif,
            configured: true,
          }
        : {
            configured: true,
            emailAlerts: false,
            whatsappAlerts: false,
            inAppAlerts: true,
            instantAlerts: true,
            dailyDigest: false,
            favoriteUpdates: true,
          }
    );
    setProfileBio(matchingAgent?.bio || '');
    setProfileSpecialties(parseStringArray(matchingAgent?.specialties));
    setProfileOperatingCommunes(parseStringArray(matchingAgent?.operatingCommunes));
    setProfileLanguages(parseStringArray(matchingAgent?.languages));
    setProfileExperienceYears(
      matchingAgent?.experienceYears !== undefined &&
        matchingAgent?.experienceYears !== null &&
        String(matchingAgent.experienceYears) !== ''
        ? String(matchingAgent.experienceYears)
        : ''
    );
    setProfileCardNumber(matchingAgent?.professionalCardNumber || '');
    setProfileSchedule(normalizeAvailabilitySchedule(matchingAgent?.availabilitySchedule || user.availabilitySchedule));

    const effAgencyId = matchingAgent?.agencyId || user.agencyId || '';
    const effAgencyName = matchingAgent?.agencyName || user.agencyName || '';
    if (effAgencyId && agencies.some((ag) => ag.id === effAgencyId)) {
      setAgencyMode('registered');
      setSelectedAgencyId(effAgencyId);
      setCustomAgencyName('');
    } else if (effAgencyName && effAgencyName.toLowerCase() !== 'indépendant') {
      const matchedByName = agencies.find(
        (ag) => ag.name.toLowerCase().trim() === effAgencyName.toLowerCase().trim()
      );
      if (matchedByName) {
        setAgencyMode('registered');
        setSelectedAgencyId(matchedByName.id);
        setCustomAgencyName('');
      } else {
        setAgencyMode('custom');
        setSelectedAgencyId('');
        setCustomAgencyName(effAgencyName);
      }
    } else if (effAgencyName.toLowerCase() === 'indépendant') {
      setAgencyMode('independent');
      setSelectedAgencyId('');
      setCustomAgencyName('');
    } else {
      setAgencyMode('registered');
      setSelectedAgencyId('');
      setCustomAgencyName('');
    }
  }, [user, matchingAgent, agencies]);

  // Lead quick note / contact state
  const [selectedLead, setSelectedLead] = useState<LeadRequest | null>(null);
  const [leadFollowupNote, setLeadFollowupNote] = useState('');

  // Properties belonging to this agent (or assigned to them, or admin)
  const myProperties = properties.filter((p) => {
    if (user?.role === 'admin') return true;
    const uid = user?.id;
    const uemail = user?.email?.toLowerCase();
    const uagentId = user?.agentId;
    return (
      p.agentId === uid ||
      p.agentId === uagentId ||
      p.userId === uid ||
      p.assignedAgentId === uid ||
      p.assignedAgentId === uagentId ||
      (uemail && p.contactEmail?.toLowerCase() === uemail) ||
      (uemail && p.agentId?.toLowerCase() === uemail)
    );
  });

  // Filtered properties
  const filteredProperties = myProperties.filter((p) => {
    const lifecycle = getListingLifecycleStatus(p);
    if (propertyFilter !== 'ALL' && lifecycle !== propertyFilter) return false;
    if (propertySearch.trim()) {
      const q = propertySearch.toLowerCase().trim();
      return (
        p.title.toLowerCase().includes(q) ||
        (p.commune && p.commune.toLowerCase().includes(q)) ||
        (p.quartier && p.quartier.toLowerCase().includes(q)) ||
        p.price.toString().includes(q)
      );
    }
    return true;
  });

  // KPIs
  const totalListings = myProperties.length;
  const publishedListings = myProperties.filter((p) => getListingLifecycleStatus(p) === 'PUBLISHED').length;
  const rentedListings = myProperties.filter((p) => getListingLifecycleStatus(p) === 'RENTED').length;
  const soldListings = myProperties.filter((p) => getListingLifecycleStatus(p) === 'SOLD').length;
  const totalViews = myProperties.reduce((sum, p) => sum + (p.viewsCount || 0), 0);
  const totalWhatsappClicks = myProperties.reduce((sum, p) => sum + (p.whatsappClicks || 0), 0);

  // Invoices
  const myInvoices = invoices.filter(
    (inv) =>
      inv.targetEmail?.toLowerCase() === user?.email?.toLowerCase() ||
      inv.targetId === user?.id ||
      (inv as any).user_id === user?.id ||
      (inv as any).userId === user?.id
  );

  // Active boosts (évalués à la lecture sans tâche planifiée)
  const activeBoostedProps = myProperties.filter((p) => getActiveBoostDisplay(p).isActive);

  // Status Change Handler
  const handleConfirmStatusChange = async () => {
    if (!statusModalProperty) return;
    setIsSubmittingStatus(true);
    setStatusErrorMsg(null);
    try {
      await updatePropertyListingStatus(statusModalProperty.id, targetStatus, statusChangeNote);
      setStatusModalProperty(null);
      setStatusChangeNote('');
    } catch (err: any) {
      setStatusErrorMsg(err?.message || 'Impossible de mettre à jour le statut. Réessayez dans un instant.');
    } finally {
      setIsSubmittingStatus(false);
    }
  };

  const handleToggleArrayItem = (
    setter: React.Dispatch<React.SetStateAction<string[]>>,
    item: string
  ) => {
    setter((prev) =>
      prev.includes(item) ? prev.filter((x) => x !== item) : [...prev, item]
    );
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setProfileSuccessMsg(null);
    setProfileErrorMsg(null);

    if (!profileName.trim()) {
      setProfileErrorMsg('Veuillez saisir votre nom complet.');
      return;
    }

    let resolvedAgencyId = '';
    let resolvedAgencyName = '';
    if (agencyMode === 'registered' && selectedAgencyId) {
      const foundAg = agencies.find((ag) => ag.id === selectedAgencyId);
      resolvedAgencyId = foundAg?.id || selectedAgencyId;
      resolvedAgencyName = foundAg?.name || '';
    } else if (agencyMode === 'custom') {
      resolvedAgencyName = customAgencyName.trim();
    } else if (agencyMode === 'independent') {
      resolvedAgencyName = 'Indépendant';
    }

    const parsedExp =
      profileExperienceYears.trim() !== ''
        ? Math.max(0, Math.min(80, Math.trunc(Number(profileExperienceYears))))
        : null;

    setIsSavingProfile(true);
    try {
      const result = await saveAgentProfile({
        name: profileName.trim(),
        avatar: profileAvatar.trim(),
        title: profileTitle.trim(),
        phone: profilePhone.trim(),
        whatsapp: profileWhatsapp.trim(),
        preferredCommune: profilePreferredCommune.trim(),
        notificationPreferences: { ...profileNotifPrefs, configured: true },
        bio: profileBio.trim(),
        specialties: profileSpecialties,
        operatingCommunes: profileOperatingCommunes,
        languages: profileLanguages,
        experienceYears: Number.isFinite(parsedExp as any) ? parsedExp : null,
        professionalCardNumber: profileCardNumber.trim(),
        agencyId: resolvedAgencyId,
        agencyName: resolvedAgencyName,
        availabilitySchedule: profileSchedule,
      });

      if (result.success) {
        setProfileSuccessMsg('Profil professionnel agent enregistré en base de données.');
        setTimeout(() => setProfileSuccessMsg(null), 5000);
      } else {
        setProfileErrorMsg(
          result.message || 'Impossible d’enregistrer votre profil professionnel.'
        );
      }
    } catch (err: any) {
      setProfileErrorMsg(err?.message || 'Erreur réseau lors de l’enregistrement.');
    } finally {
      setIsSavingProfile(false);
    }
  };

  return (
    <div className="space-y-6">
      <PaymentReminderBanner onOpenBilling={() => setActiveSection('billing_subscription')} />
      {/* Navigation Sub-Tabs pour le tableau de bord Agent */}
      {!hideTopNav && (
        <div className="flex border-b border-slate-800 gap-1.5 overflow-x-auto text-xs font-semibold pb-1">
          {[
            { id: 'overview', label: 'Vue d’ensemble', icon: BarChart3 },
            { id: 'my_properties', label: `Mes Biens (${totalListings})`, icon: Building2 },
            { id: 'kinimmo_trust', label: 'Kinimmo Trust', icon: ShieldCheck },
            { id: 'media_manager', label: 'Photos & Vidéos', icon: Film },
            { id: 'leads', label: `Prospects & CRM (${leads.length})`, icon: Users },
            { id: 'visits_calendar', label: 'Visites & Calendrier', icon: Calendar },
            { id: 'analytics', label: 'Statistiques Annonces', icon: TrendingUp },
            { id: 'boosts', label: `Boosts (${activeBoostedProps.length})`, icon: Sparkles },
            { id: 'billing_subscription', label: 'Abonnement & Factures', icon: CreditCard },
            { id: 'profile_whatsapp', label: 'Profil & WhatsApp Pro', icon: UserIcon },
            { id: 'notifications_settings', label: 'Assistance & Paramètres', icon: Bell }
          ].map((tab) => {
            const Icon = tab.icon;
            const isActive = activeSection === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveSection(tab.id as AgentSectionId)}
                className={`py-2.5 px-3.5 rounded-xl transition-all flex items-center gap-2 whitespace-nowrap ${
                  isActive
                    ? 'bg-emerald-500 text-slate-950 font-bold shadow-md shadow-emerald-500/20'
                    : 'bg-slate-900/60 text-slate-300 hover:bg-slate-800 hover:text-white border border-slate-800/80'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* ======================================================== */}
      {/* 1. VUE D'ENSEMBLE */}
      {/* ======================================================== */}
      {activeSection === 'overview' && (
        <div className="space-y-6">
          {/* Grille des KPIs */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-slate-900 border border-slate-800 p-5 rounded-2xl relative overflow-hidden shadow-lg">
              <div className="flex items-center justify-between text-slate-400 mb-2">
                <span className="text-xs font-bold uppercase tracking-wider">Biens Actifs (Publiés)</span>
                <Building2 className="w-5 h-5 text-emerald-400" />
              </div>
              <div className="text-2xl sm:text-3xl font-black text-white">{publishedListings}</div>
              <span className="text-[11px] text-slate-400 mt-1 block">
                sur {totalListings} bien{totalListings > 1 ? 's' : ''} au catalogue
              </span>
            </div>

            <div className="bg-slate-900 border border-slate-800 p-5 rounded-2xl relative overflow-hidden shadow-lg">
              <div className="flex items-center justify-between text-slate-400 mb-2">
                <span className="text-xs font-bold uppercase tracking-wider">Biens Clôturés</span>
                <CheckCircle2 className="w-5 h-5 text-blue-400" />
              </div>
              <div className="text-2xl sm:text-3xl font-black text-white">
                {soldListings + rentedListings}
              </div>
              <span className="text-[11px] text-slate-400 mt-1 block">
                {soldListings} vendu{soldListings > 1 ? 's' : ''} • {rentedListings} loué{rentedListings > 1 ? 's' : ''}
              </span>
            </div>

            <div className="bg-slate-900 border border-slate-800 p-5 rounded-2xl relative overflow-hidden shadow-lg">
              <div className="flex items-center justify-between text-slate-400 mb-2">
                <span className="text-xs font-bold uppercase tracking-wider">Vues Cumulées</span>
                <Eye className="w-5 h-5 text-amber-400" />
              </div>
              <div className="text-2xl sm:text-3xl font-black text-white">{totalViews.toLocaleString()}</div>
              <span className="text-[11px] text-emerald-400 mt-1 flex items-center gap-1 font-semibold">
                <TrendingUp className="w-3.5 h-3.5" /> Forte visibilité Kinshasa
              </span>
            </div>

            <div className="bg-slate-900 border border-slate-800 p-5 rounded-2xl relative overflow-hidden shadow-lg">
              <div className="flex items-center justify-between text-slate-400 mb-2">
                <span className="text-xs font-bold uppercase tracking-wider">Contacts WhatsApp</span>
                <MessageCircle className="w-5 h-5 text-emerald-400" />
              </div>
              <div className="text-2xl sm:text-3xl font-black text-white">{totalWhatsappClicks}</div>
              <span className="text-[11px] text-slate-400 mt-1 block">
                {leads.length} prospect{leads.length > 1 ? 's' : ''} enregistrés
              </span>
            </div>
          </div>

          {/* Alertes d'action & Raccourcis Rapides */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="p-5 rounded-2xl bg-gradient-to-br from-emerald-950/40 to-slate-900 border border-emerald-500/30 flex flex-col justify-between space-y-3">
              <div>
                <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-400 text-[10px] font-black uppercase tracking-wider">
                  Action Rapide
                </span>
                <h4 className="text-base font-bold text-white mt-2">Publier un Nouveau Bien</h4>
                <p className="text-xs text-slate-300 mt-1 leading-relaxed">
                  Ajoutez une villa, appartement ou concession avec localisation exacte à Kinshasa.
                </p>
              </div>
              <button
                onClick={() => {
                  setEditingProperty(null);
                  setIsSubmitPropertyOpen(true);
                }}
                className="w-full py-2.5 px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs flex items-center justify-center gap-2 shadow-lg shadow-emerald-500/20"
              >
                <Plus className="w-4 h-4" />
                <span>Nouveau bien immobilier</span>
              </button>
            </div>

            <div className="p-5 rounded-2xl bg-gradient-to-br from-sky-950/40 to-slate-900 border border-sky-500/30 flex flex-col justify-between space-y-3">
              <div>
                <span className="px-2.5 py-0.5 rounded-full bg-sky-500/20 text-sky-400 text-[10px] font-black uppercase tracking-wider">
                  Visites Virtuelles
                </span>
                <h4 className="text-base font-bold text-white mt-2">Vidéos & Reels Immersifs</h4>
                <p className="text-xs text-slate-300 mt-1 leading-relaxed">
                  Téléversez des vidéos verticales courtes hébergées et optimisées sur Cloudinary.
                </p>
              </div>
              <button
                onClick={() => setActiveSection('media_manager')}
                className="w-full py-2.5 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-sky-400 border border-sky-500/30 font-bold text-xs flex items-center justify-center gap-2"
              >
                <Film className="w-4 h-4" />
                <span>Gérer les vidéos Cloudinary</span>
              </button>
            </div>

            <div className="p-5 rounded-2xl bg-gradient-to-br from-amber-950/40 to-slate-900 border border-amber-500/30 flex flex-col justify-between space-y-3">
              <div>
                <span className="px-2.5 py-0.5 rounded-full bg-amber-500/20 text-amber-400 text-[10px] font-black uppercase tracking-wider">
                  Visibilité Maximale
                </span>
                <h4 className="text-base font-bold text-white mt-2">Booster vos annonces</h4>
                <p className="text-xs text-slate-300 mt-1 leading-relaxed">
                  Propulsez vos annonces en tête d'affiche, avec badge Urgent ou statut Premium.
                </p>
              </div>
              <button
                onClick={() => setActiveSection('boosts')}
                className="w-full py-2.5 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-amber-400 border border-amber-500/30 font-bold text-xs flex items-center justify-center gap-2"
              >
                <Sparkles className="w-4 h-4" />
                <span>Voir les packs de visibilité</span>
              </button>
            </div>
          </div>

          {/* Module Kinimmo Trust : Statut de Confiance Agent */}
          <div className="p-5 rounded-3xl bg-gradient-to-r from-slate-900 via-emerald-950/30 to-slate-900 border border-emerald-500/30 shadow-xl flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <div className="w-12 h-12 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center shrink-0">
                <ShieldCheck className="w-6 h-6 text-emerald-400" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded-full border border-emerald-500/20">
                    Kinimmo Trust Pro
                  </span>
                  <TrustBadge
                    status={user?.trust_status || 'unverified'}
                    level={user?.trust_level}
                    score={user?.trust_score}
                    verifiedAt={user?.trust_verified_at}
                    expiresAt={user?.trust_expires_at}
                    targetType="agent"
                    targetTitle={user?.name}
                    showUnverified={true}
                  />
                </div>
                <h3 className="text-base font-bold text-white mt-1">
                  Certification & Badges de Confiance Kinimmo Trust
                </h3>
                <p className="text-xs text-slate-300 mt-0.5">
                  Faites vérifier votre carte d’agent immobilier, votre identité et vos mandats légaux pour afficher le badge vert vérifié auprès de vos acheteurs.
                </p>
              </div>
            </div>

            <button
              onClick={() => setIsTrustModalOpen(true)}
              className="px-5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-slate-950 font-bold text-xs transition-colors shadow-lg shadow-emerald-500/20 flex items-center justify-center gap-2 shrink-0 cursor-pointer"
            >
              <ShieldCheck className="w-4 h-4" />
              <span>Déposer mes pièces justificatives</span>
            </button>
          </div>

          {/* Liste rapide des derniers biens */}
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-white">Dernières annonces publiées</h3>
                <p className="text-xs text-slate-400">Statut en direct et actions rapides</p>
              </div>
              <button
                onClick={() => setActiveSection('my_properties')}
                className="text-xs font-bold text-emerald-400 hover:text-emerald-300 flex items-center gap-1"
              >
                <span>Tout afficher ({myProperties.length})</span>
                <ArrowUpRight className="w-4 h-4" />
              </button>
            </div>

            <div className="divide-y divide-slate-800">
              {myProperties.slice(0, 4).map((p) => {
                const status = getListingLifecycleStatus(p);
                const cfg = LISTING_STATUS_CONFIG[status];
                return (
                  <div key={p.id} className="py-3 flex items-center justify-between gap-4">
                    <div className="flex items-center gap-3 min-w-0">
                      <img
                        src={p.images[0] || 'https://images.unsplash.com/photo-1600596542815-ffad4c1539a9?w=300&auto=format&fit=crop&q=80'}
                        alt={p.title}
                        className="w-12 h-12 rounded-xl object-cover border border-slate-700 shrink-0"
                      />
                      <div className="min-w-0">
                        <h4 className="text-xs font-bold text-white truncate">{p.title}</h4>
                        <div className="flex items-center gap-2 text-[11px] text-slate-400 mt-0.5">
                          <span>{p.commune || 'Kinshasa'}</span>
                          <span>•</span>
                          <span className="font-semibold text-emerald-400">{p.price.toLocaleString()} {p.currency}</span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <span className={`px-2.5 py-1 rounded-lg text-[10px] font-bold border ${cfg.bg} ${cfg.color} ${cfg.border}`}>
                        {cfg.label}
                      </span>
                      <button
                        onClick={() => {
                          setStatusModalProperty(p);
                          setTargetStatus(status === 'SOLD' ? 'PUBLISHED' : 'SOLD');
                        }}
                        className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-[11px] font-semibold border border-slate-700"
                      >
                        Changer statut
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* ESPACE KINIMMO TRUST : VÉRIFICATION ET CONFIANCE          */}
      {/* ======================================================== */}
      {activeSection === 'kinimmo_trust' && (
        <AgentTrustSpace />
      )}

      {/* ======================================================== */}
      {/* 2. MES BIENS IMMOBILIERS (AVEC RÈGLES DES ANNONCES) */}
      {/* ======================================================== */}
      {activeSection === 'my_properties' && (
        <div className="space-y-4">
          {/* Header & Filtres */}
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 bg-slate-900 border border-slate-800 p-4 rounded-2xl">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-bold text-slate-400 mr-2 flex items-center gap-1">
                <Filter className="w-3.5 h-3.5" /> Filtrer :
              </span>
              {[
                { id: 'ALL', label: 'Tous' },
                { id: 'PUBLISHED', label: 'Publiés' },
                { id: 'PENDING_REVIEW', label: 'En attente' },
                { id: 'SOLD', label: 'Vendus' },
                { id: 'RENTED', label: 'Loués' },
                { id: 'DRAFT', label: 'Brouillons' },
                { id: 'ARCHIVED', label: 'Archivés' }
              ].map((f) => (
                <button
                  key={f.id}
                  onClick={() => setPropertyFilter(f.id as any)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${
                    propertyFilter === f.id
                      ? 'bg-emerald-500 text-slate-950 shadow-md shadow-emerald-500/20'
                      : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <div className="w-full sm:w-64 relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                value={propertySearch}
                onChange={(e) => setPropertySearch(e.target.value)}
                placeholder="Rechercher par titre, commune..."
                className="w-full pl-9 pr-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500"
              />
            </div>
          </div>

          {/* Liste des cartes de propriétés */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredProperties.map((p) => {
              const status = getListingLifecycleStatus(p);
              const cfg = LISTING_STATUS_CONFIG[status];
              const boostCheck = canBoostProperty(p);
              const canEdit = canUserEditProperty(user, p);

              return (
                <div
                  key={p.id}
                  className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-xl flex flex-col justify-between"
                >
                  <div>
                    {/* Image & Status Badge */}
                    <div className="relative h-44 w-full">
                      <img
                        src={p.images[0] || 'https://images.unsplash.com/photo-1600596542815-ffad4c1539a9?w=600&auto=format&fit=crop&q=80'}
                        alt={p.title}
                        className="w-full h-full object-cover"
                      />
                      <div className="absolute top-2.5 left-2.5 flex flex-wrap gap-1.5">
                        <span className={`px-2.5 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider border shadow-md ${cfg.bg} ${cfg.color} ${cfg.border}`}>
                          {cfg.label}
                        </span>
                        {!cfg.isAvailable && (
                          <span className="px-2 py-0.5 rounded-lg text-[9px] font-black uppercase tracking-wider bg-slate-950/80 text-rose-400 border border-rose-500/30">
                            Indisponible
                          </span>
                        )}
                      </div>

                      <div className="absolute bottom-2.5 right-2.5 px-2.5 py-1 rounded-lg bg-slate-950/85 backdrop-blur-md text-emerald-400 text-xs font-black border border-emerald-500/30 shadow-lg">
                        {p.price.toLocaleString()} {p.currency}
                      </div>
                    </div>

                    {/* Descriptif */}
                    <div className="p-4 space-y-2">
                      <h4 className="text-xs font-bold text-white line-clamp-1">{p.title}</h4>
                      <p className="text-[11px] text-slate-400 flex items-center gap-1">
                        <MapPin className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                        <span>{p.commune || 'Kinshasa'} • {p.quartier || 'Centre'}</span>
                      </p>

                      {p.assignedAgentName && (
                        <p className="text-[10px] text-amber-300 bg-amber-500/10 border border-amber-500/20 px-2 py-0.5 rounded-md inline-block">
                          Attribué à : <strong>{p.assignedAgentName}</strong>
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Boutons d'actions */}
                  <div className="p-3 border-t border-slate-800 bg-slate-950/40 space-y-2">
                    <div className="grid grid-cols-2 gap-1.5">
                      {/* Bouton Modifier (vérification stricte de permission) */}
                      <button
                        onClick={() => {
                          if (!canEdit) {
                            requestConfirm({
                              title: 'Modification non autorisée',
                              message: "Vous n'êtes pas autorisé à modifier cette annonce.",
                              confirmText: 'Compris',
                              cancelText: 'Fermer',
                              onConfirm: () => {},
                            });
                            return;
                          }
                          setEditingProperty(p);
                          if (onOpenSubmitProperty) {
                            onOpenSubmitProperty();
                          } else {
                            dispatchAppNavigate(`/publier/${encodeURIComponent(p.id)}`);
                          }
                        }}
                        disabled={!canEdit}
                        className={`py-1.5 px-2.5 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 border transition-all ${
                          canEdit
                            ? 'bg-slate-800 hover:bg-slate-700 text-white border-slate-700'
                            : 'bg-slate-900 text-slate-600 border-slate-800 cursor-not-allowed'
                        }`}
                        title={canEdit ? 'Modifier cette annonce' : 'Non autorisé à modifier ce bien'}
                      >
                        <Edit className="w-3.5 h-3.5" />
                        <span>Modifier</span>
                      </button>

                      {/* Changer Statut (Vendu / Loué / Publié) */}
                      <button
                        onClick={() => {
                          setStatusModalProperty(p);
                          setTargetStatus(status === 'SOLD' ? 'PUBLISHED' : 'SOLD');
                        }}
                        className="py-1.5 px-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-amber-400 border border-slate-700 text-xs font-bold flex items-center justify-center gap-1.5"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Changer statut</span>
                      </button>
                    </div>

                    <div className="grid grid-cols-2 gap-1.5">
                      {/* Bouton Booster (Page dédiée /pro/boost/:id, désactivé si indisponible) */}
                      <button
                        type="button"
                        onClick={() => dispatchAppNavigate(buildBoostPath(p.id))}
                        disabled={!boostCheck.allowed}
                        className={`py-1.5 px-2.5 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 border transition-all ${
                          boostCheck.allowed
                            ? 'bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 border-amber-500/30 cursor-pointer'
                            : 'bg-slate-900 text-slate-600 border-slate-800 cursor-not-allowed opacity-60'
                        }`}
                        title={boostCheck.reason || 'Mettre ce bien en avant'}
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>{boostCheck.allowed ? 'Booster' : 'Boost interdit'}</span>
                      </button>

                      {/* Historique des statuts */}
                      <button
                        onClick={() => setStatusHistoryViewProperty(p)}
                        className="py-1.5 px-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 text-xs font-bold flex items-center justify-center gap-1.5"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        <span>Historique</span>
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {filteredProperties.length === 0 && (
            <div className="text-center py-12 bg-slate-900 border border-slate-800 rounded-3xl p-8 space-y-3">
              <Building2 className="w-10 h-10 text-slate-600 mx-auto" />
              <h4 className="text-base font-bold text-white">Aucun bien trouvé pour ce filtre</h4>
              <p className="text-xs text-slate-400">Modifiez vos critères ou ajoutez une nouvelle annonce.</p>
            </div>
          )}
        </div>
      )}

      {/* ======================================================== */}
      {/* 4. GESTION DES PHOTOS ET VIDÉOS (CLOUDINARY) */}
      {/* ======================================================== */}
      {activeSection === 'media_manager' && (
        <div className="space-y-6">
          <div className="bg-slate-900 border border-slate-800 p-6 rounded-3xl shadow-xl">
            <div className="flex items-center gap-3 mb-4">
              <div className="p-3 rounded-2xl bg-sky-500/10 border border-sky-500/30 text-sky-400">
                <Film className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-lg font-black text-white">Gestion des Médias, Photos & Vidéos Cloudinary</h3>
                <p className="text-xs text-slate-400">
                  Hébergement haute fidélité pour vos visites virtuelles avec streaming optimisé et génération automatique des miniatures.
                </p>
              </div>
            </div>

            {/* Réutilisation du composant de téléversement Cloudinary complet */}
            <AgentVideoPublishManager
              myProperties={myProperties}
              onOpenPropertyModal={setActivePropertyModalId}
            />
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* 5. PROSPECTS ET SUIVI COMMERCIAL */}
      {/* ======================================================== */}
      {activeSection === 'leads' && (
        <div className="bg-slate-900 border border-slate-800 p-6 rounded-3xl space-y-6 shadow-xl">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div>
              <h3 className="text-lg font-black text-white">Prospects & Suivi Commercial (CRM)</h3>
              <p className="text-xs text-slate-400">
                Gérez vos demandes de contact, relancez les clients et concluez vos transactions.
              </p>
            </div>
            <span className="px-3 py-1 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-xs font-bold">
              {leads.length} prospect{leads.length > 1 ? 's' : ''} au total
            </span>
          </div>

          <div className="divide-y divide-slate-800">
            {leads.map((lead) => (
              <div key={lead.id} className="py-4 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <h4 className="text-xs font-bold text-white">{lead.userName}</h4>
                    <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider ${
                      lead.status === 'new'
                        ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30'
                        : lead.status === 'contacted'
                        ? 'bg-sky-500/20 text-sky-400 border border-sky-500/30'
                        : lead.status === 'viewing'
                        ? 'bg-amber-500/20 text-amber-400 border border-amber-500/30'
                        : 'bg-slate-800 text-slate-300'
                    }`}>
                      {lead.status === 'new' ? 'Nouveau' : lead.status === 'contacted' ? 'Contacté' : lead.status === 'viewing' ? 'Visite' : 'Clôturé'}
                    </span>
                  </div>
                  <p className="text-xs text-slate-400 font-semibold">{lead.propertyTitle}</p>
                  <p className="text-xs text-slate-300 italic">« {lead.message} »</p>
                  <div className="flex items-center gap-3 text-[11px] text-slate-400 pt-1">
                    <span>{lead.userPhone}</span>
                    <span>•</span>
                    <span>{lead.userEmail}</span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {/* Bouton WhatsApp direct */}
                  {lead.userPhone && (
                    <a
                      href={`https://wa.me/${lead.userPhone.replace(/[^0-9]/g, '')}?text=${encodeURIComponent(`Bonjour ${lead.userName}, je suis votre agent Kinimmo concernant le bien « ${lead.propertyTitle} ».`)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      <span>WhatsApp Direct</span>
                    </a>
                  )}

                  {/* Sélecteur de statut lead */}
                  <select
                    value={lead.status}
                    onChange={(e) => updateLeadStatus(lead.id, e.target.value as any)}
                    className="px-2.5 py-1.5 rounded-xl bg-slate-950 border border-slate-700 text-xs text-slate-200 focus:outline-none"
                  >
                    <option value="new">Nouveau</option>
                    <option value="contacted">Contacté</option>
                    <option value="viewing">Visite planifiée</option>
                    <option value="closed">Clôturé / Transaction</option>
                  </select>

                  <button
                    onClick={() => deleteLead(lead.id)}
                    className="p-1.5 text-slate-500 hover:text-rose-400 rounded-lg"
                    title="Supprimer ce lead"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}

            {leads.length === 0 && (
              <div className="text-center py-8 text-slate-400 text-xs">
                Aucun prospect pour le moment. Vos demandes apparaîtront ici dès que des visiteurs vous contacteront.
              </div>
            )}
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* 6. DEMANDES DE VISITE ET CALENDRIER */}
      {/* ======================================================== */}
      {activeSection === 'visits_calendar' && (
        <div className="bg-slate-900 border border-slate-800 p-6 rounded-3xl space-y-6 shadow-xl">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-lg font-black text-white">Demandes de Visite & Calendrier</h3>
              <p className="text-xs text-slate-400">
                Planification des visites en présentiel et virtuelles guidées à Kinshasa.
              </p>
            </div>
            <span className="px-3 py-1 rounded-xl bg-sky-500/10 border border-sky-500/30 text-sky-400 text-xs font-bold">
              Visites programmées
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {leads.filter(l => l.requestType === 'tour' || l.tourDate).map((visit) => (
              <div key={visit.id} className="p-4 rounded-2xl bg-slate-950/60 border border-slate-800 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-white">{visit.propertyTitle}</span>
                  <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-sky-500/20 text-sky-400 border border-sky-500/30">
                    Visite client
                  </span>
                </div>

                <div className="flex items-center gap-3 text-xs text-slate-300">
                  <Calendar className="w-4 h-4 text-emerald-400" />
                  <span>Date : <strong>{visit.tourDate || 'À convenir'}</strong> à <strong>{visit.tourTime || '10:00'}</strong></span>
                </div>

                <div className="text-xs text-slate-400">
                  Client : <strong className="text-white">{visit.userName}</strong> ({visit.userPhone})
                </div>

                <div className="pt-2 border-t border-slate-800 flex items-center justify-between">
                  <a
                    href={`https://wa.me/${visit.userPhone.replace(/[^0-9]/g, '')}?text=${encodeURIComponent(`Bonjour ${visit.userName}, je confirme notre rendez-vous de visite pour ${visit.propertyTitle} le ${visit.tourDate || 'ce week-end'}.`)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs text-emerald-400 font-bold hover:underline flex items-center gap-1"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    <span>Confirmer sur WhatsApp</span>
                  </a>

                  <button
                    onClick={() => updateLeadStatus(visit.id, 'closed')}
                    className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-[11px] font-semibold"
                  >
                    Marquer effectuée
                  </button>
                </div>
              </div>
            ))}

            {leads.filter(l => l.requestType === 'tour' || l.tourDate).length === 0 && (
              <div className="col-span-2 text-center py-10 text-slate-400 text-xs space-y-2">
                <Calendar className="w-8 h-8 text-slate-600 mx-auto" />
                <p>Aucune visite planifiée pour le moment.</p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* 7. STATISTIQUES DES ANNONCES */}
      {/* ======================================================== */}
      {activeSection === 'analytics' && (
        <div className="bg-slate-900 border border-slate-800 p-6 rounded-3xl space-y-6 shadow-xl">
          <div>
            <h3 className="text-lg font-black text-white">Statistiques Détaillées de vos Biens</h3>
            <p className="text-xs text-slate-400">
              Performances, clics WhatsApp et volume d'engagement des acquéreurs et locataires.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="p-4 rounded-2xl bg-slate-950/60 border border-slate-800">
              <span className="text-xs text-slate-400 font-bold">Vues par bien (Moyenne)</span>
              <div className="text-2xl font-black text-white mt-1">
                {totalListings > 0 ? Math.round(totalViews / totalListings) : 0}
              </div>
            </div>
            <div className="p-4 rounded-2xl bg-slate-950/60 border border-slate-800">
              <span className="text-xs text-slate-400 font-bold">Taux de Contact</span>
              <div className="text-2xl font-black text-emerald-400 mt-1">
                {totalViews > 0 ? ((totalWhatsappClicks / totalViews) * 100).toFixed(1) : 0} %
              </div>
            </div>
            <div className="p-4 rounded-2xl bg-slate-950/60 border border-slate-800">
              <span className="text-xs text-slate-400 font-bold">Taux de Clôture (Vendu / Loué)</span>
              <div className="text-2xl font-black text-blue-400 mt-1">
                {totalListings > 0 ? (((soldListings + rentedListings) / totalListings) * 100).toFixed(0) : 0} %
              </div>
            </div>
          </div>

          {/* Tableau des meilleures annonces */}
          <div className="space-y-3 pt-2">
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-300">Classement de vos annonces</h4>
            <div className="divide-y divide-slate-800">
              {myProperties.slice().sort((a, b) => (b.viewsCount || 0) - (a.viewsCount || 0)).map((prop, idx) => (
                <div key={prop.id} className="py-3 flex items-center justify-between text-xs">
                  <div className="flex items-center gap-3">
                    <span className="w-6 h-6 rounded-full bg-slate-800 text-slate-300 flex items-center justify-center font-bold text-[11px]">
                      {idx + 1}
                    </span>
                    <span className="font-bold text-white truncate max-w-xs">{prop.title}</span>
                  </div>
                  <div className="flex items-center gap-4 text-slate-400">
                    <span>{prop.viewsCount || 0} vues</span>
                    <span className="text-emerald-400 font-bold">{prop.whatsappClicks || 0} clics WA</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* 8. BOOSTS ET ANNONCES SPONSORISÉES / MES MISES EN AVANT */}
      {/* ======================================================== */}
      {activeSection === 'boosts' && (
        <div className="bg-slate-900 border border-slate-800 p-5 sm:p-6 rounded-3xl space-y-6 shadow-xl">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 border-b border-slate-800 pb-4">
            <div className="space-y-1">
              <span className="text-[10px] font-black uppercase tracking-wider text-amber-400 block">
                Mise en avant & Vitrine Kinimmo • {activeSlotsCount} / {featuredSlotsLimit} places actives en tête
              </span>
              <h3 className="text-xl font-black text-white flex items-center gap-2">
                <Sparkles className="w-5 h-5 text-amber-400" />
                <span>Mes Mises en Avant & Historique</span>
              </h3>
              <p className="text-xs text-slate-400">
                Consultez vos vues et contacts avant et pendant chaque boost, et prolongez en un appui.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => dispatchAppNavigate('/pro/boost')}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-black flex items-center gap-1.5 cursor-pointer transition-colors"
              >
                <Zap className="w-3.5 h-3.5" />
                <span>Mettre une annonce en avant</span>
              </button>
              <button
                type="button"
                onClick={loadAgentBoosts}
                disabled={isLoadingAgentBoosts}
                className="min-h-[40px] px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold border border-slate-700 flex items-center gap-2 cursor-pointer transition-all disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isLoadingAgentBoosts ? 'animate-spin' : ''}`} />
                <span>Actualiser</span>
              </button>
            </div>
          </div>

          {boostActionError && (
            <div className="p-3.5 rounded-2xl bg-rose-500/15 border border-rose-500/40 text-rose-200 text-xs font-semibold flex items-center justify-between gap-2">
              <span>{boostActionError}</span>
              <button
                type="button"
                onClick={() => setBoostActionError(null)}
                className="text-rose-300 hover:text-white font-bold px-2"
              >
                ✕
              </button>
            </div>
          )}

          {/* Formules paramétrables disponibles */}
          <div className="space-y-3">
            <h4 className="text-xs font-black uppercase tracking-wider text-slate-300">
              Options de Mise en Avant Paramétrées
            </h4>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
              {visibilityOptions.map((opt) => {
                const badge =
                  opt.boost_type === 'urgent'
                    ? 'Urgent'
                    : resolveBoostPrimaryLabel(opt.boost_type, opt.badge_text, opt.label_type);
                const priceUsd = Number(opt.price_usd ?? opt.price ?? 0);
                const priceCdf = Number(opt.price_cdf ?? opt.priceCDF ?? Math.round(priceUsd * cdfExchangeRate));
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => dispatchAppNavigate(buildBoostPath(undefined, { optionId: opt.id }))}
                    className="p-4 rounded-2xl bg-slate-950/70 hover:bg-slate-950 border border-slate-800 hover:border-amber-400/50 text-left space-y-2.5 transition-all cursor-pointer flex flex-col justify-between"
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-white text-xs truncate">{opt.name}</span>
                        <span
                          className={`px-2 py-0.5 rounded-lg text-[10px] font-black shrink-0 ${
                            badge === 'Urgent'
                              ? 'bg-rose-600 text-white'
                              : badge === 'Sponsorisé'
                              ? 'bg-blue-600 text-white'
                              : 'bg-amber-400 text-slate-950'
                          }`}
                        >
                          {badge}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-400 leading-relaxed line-clamp-2">
                        {opt.description}
                      </p>
                    </div>
                    <div className="pt-2 border-t border-slate-800/80 flex items-center justify-between text-xs tabular-nums">
                      <span className="text-slate-400 font-semibold">{opt.duration_days} jours</span>
                      <span className="text-amber-400 font-black">
                        {priceUsd} $ <span className="text-[10px] text-slate-500 font-normal">({priceCdf.toLocaleString('fr-FR')} CDF)</span>
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Historique des boosts avec vues/contacts avant & pendant + Prolonger en 1 appui */}
          <div className="space-y-3 pt-2">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-black uppercase tracking-wider text-slate-300">
                Historique de vos Demandes & Performances ({agentBoostRequests.length})
              </h4>
            </div>

            {agentBoostRequests.length === 0 ? (
              <div className="p-8 text-center rounded-2xl bg-slate-950/60 border border-slate-800 space-y-3">
                <Sparkles className="w-8 h-8 text-amber-500/60 mx-auto" />
                <p className="text-xs font-bold text-slate-300">
                  Vous n'avez aucune demande de mise en avant pour le moment.
                </p>
                <p className="text-[11px] text-slate-500 max-w-md mx-auto">
                  Choisissez l'une de vos annonces publiées et activez « À la une », « Sponsorisé » ou « Urgent » pour apparaître en tête.
                </p>
                <button
                  type="button"
                  onClick={() => dispatchAppNavigate('/pro/boost')}
                  className="min-h-[42px] px-4 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-xs inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Building2 className="w-4 h-4" />
                  <span>Choisir un bien à mettre en avant</span>
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                {agentBoostRequests.map((boost) => {
                  const matchedProp = properties.find((p) => p.id === boost.property_id);
                  const status = boost.computed_status || evaluateBoostRequestStatus(boost, matchedProp);
                  const isPending = status === 'pending';
                  const isAwaiting = status === 'awaiting_validation';
                  const isActive = status === 'active';
                  const isRejected = status === 'rejected';
                  const isSuspended = status === 'suspended';
                  const isRefunded = status === 'refunded';
                  const isExpired = status === 'expired';

                  const viewsBefore = Number(boost.views_before ?? 0);
                  const contactsBefore = Number(boost.contacts_before ?? 0);
                  const viewsDuring = Number(boost.views_during ?? 0);
                  const contactsDuring = Number(boost.contacts_during ?? 0);
                  const boostBadgeLabel =
                    boost.boost_label ||
                    (boost.boost_type === 'urgent'
                      ? 'Urgent'
                      : resolveBoostPrimaryLabel(boost.boost_type, boost.badge_text));
                  const canExtend = Boolean(boost.property_id) && canBoostProperty(matchedProp || { published: true } as any).allowed;

                  return (
                    <div
                      key={boost.id}
                      className={`p-4 rounded-2xl border transition-all space-y-3 ${
                        isPending || isAwaiting
                          ? 'bg-amber-950/20 border-amber-500/40'
                          : isActive
                          ? 'bg-slate-950/80 border-emerald-500/40'
                          : isSuspended
                          ? 'bg-purple-950/20 border-purple-500/40'
                          : isRejected
                          ? 'bg-rose-950/20 border-rose-500/40'
                          : 'bg-slate-950/50 border-slate-800'
                      }`}
                    >
                      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                        <div className="space-y-1.5 flex-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider ${
                                isPending
                                  ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                                  : isAwaiting
                                  ? 'bg-sky-500/20 text-sky-300 border border-sky-500/40'
                                  : isActive
                                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                                  : isSuspended
                                  ? 'bg-purple-500/20 text-purple-300 border border-purple-500/40'
                                  : isRejected
                                  ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                                  : isRefunded
                                  ? 'bg-slate-700 text-slate-300 border border-slate-600'
                                  : 'bg-slate-800 text-slate-400 border border-slate-700'
                              }`}
                            >
                              {isPending
                                ? 'Facture à payer'
                                : isAwaiting
                                ? 'Preuve envoyée · Validation admin'
                                : isActive
                                ? 'Active en vitrine'
                                : isSuspended
                                ? 'Suspendue'
                                : isRejected
                                ? 'Demande refusée'
                                : isRefunded
                                ? 'Remboursée'
                                : 'Expirée'}
                            </span>

                            <span
                              className={`px-2 py-0.5 rounded-md text-[10px] font-black ${
                                boostBadgeLabel === 'Urgent'
                                  ? 'bg-rose-600 text-white'
                                  : boostBadgeLabel === 'Sponsorisé'
                                  ? 'bg-blue-600 text-white'
                                  : 'bg-amber-400 text-slate-950'
                              }`}
                            >
                              {boostBadgeLabel}
                            </span>

                            <span className="px-2 py-0.5 rounded-md bg-slate-800 text-slate-300 text-[10px] font-bold tabular-nums">
                              {boost.option_name || 'Mise en avant'} ({boost.duration_days || 7} j)
                            </span>
                          </div>

                          <h4 className="text-sm font-bold text-white truncate">
                            {boost.property_title || matchedProp?.title || 'Bien immobilier'}
                          </h4>

                          <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-400 tabular-nums">
                            {boost.starts_at && (
                              <span>Début : {new Date(boost.starts_at).toLocaleDateString('fr-FR')}</span>
                            )}
                            {boost.expires_at && (
                              <span className={isActive ? 'text-emerald-400 font-semibold' : ''}>
                                Fin : {new Date(boost.expires_at).toLocaleDateString('fr-FR')}
                              </span>
                            )}
                            {boost.created_at && !boost.starts_at && (
                              <span>Facture du {new Date(boost.created_at).toLocaleDateString('fr-FR')}</span>
                            )}
                          </div>
                        </div>

                        {/* Statistiques Avant Boost vs Pendant Boost */}
                        <div className="grid grid-cols-2 gap-2 shrink-0 min-w-[230px] text-[11px] tabular-nums">
                          <div className="p-2.5 rounded-xl bg-slate-900 border border-slate-800">
                            <span className="text-[10px] text-slate-400 block uppercase font-bold">
                              Avant boost
                            </span>
                            <div className="text-slate-200 font-bold mt-0.5">
                              {viewsBefore.toLocaleString('fr-FR')} vues · {contactsBefore.toLocaleString('fr-FR')} contacts
                            </div>
                          </div>
                          <div className="p-2.5 rounded-xl bg-emerald-950/30 border border-emerald-500/30">
                            <span className="text-[10px] text-emerald-400 block uppercase font-bold">
                              Pendant boost
                            </span>
                            <div className="text-emerald-300 font-black mt-0.5">
                              +{viewsDuring.toLocaleString('fr-FR')} vues · +{contactsDuring.toLocaleString('fr-FR')} contacts
                            </div>
                          </div>
                        </div>

                        {/* Actions directes : Payer (si pending) ou Prolonger en 1 appui */}
                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          {isPending && (
                            <button
                              type="button"
                              onClick={() =>
                                dispatchAppNavigate(
                                  buildBoostPath(boost.property_id, {
                                    invoiceId: boost.id,
                                    optionId: boost.option_id,
                                  })
                                )
                              }
                              className="min-h-[40px] px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-black cursor-pointer transition-colors"
                            >
                              Payer la facture
                            </button>
                          )}

                          {(isActive || isExpired || isRejected) && (
                            <button
                              type="button"
                              disabled={!canExtend || extendingBoostId === boost.id}
                              onClick={() => handleOneTapExtendBoost(boost)}
                              className="min-h-[40px] px-4 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-black inline-flex items-center gap-1.5 transition-colors disabled:opacity-50 cursor-pointer"
                            >
                              <Zap className="w-3.5 h-3.5" />
                              <span>
                                {extendingBoostId === boost.id ? 'Création facture...' : 'Prolonger'}
                              </span>
                            </button>
                          )}
                        </div>
                      </div>

                      {isRejected && boost.rejection_reason && (
                        <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs">
                          <strong>Motif du refus :</strong> {boost.rejection_reason}
                        </div>
                      )}

                      {isSuspended && (
                        <div className="p-2.5 rounded-xl bg-purple-500/10 border border-purple-500/30 text-purple-300 text-xs">
                          Mise en avant suspendue (annonce masquée ou suspendue).
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* 9. ABONNEMENT ET FACTURES (PORTAIL P2 REEL) */}
      {/* ======================================================== */}
      {activeSection === 'billing_subscription' && (
        <AccountBillingPortal />
      )}

      {/* ======================================================== */}
      {/* 10. PROFIL PROFESSIONNEL AGENT (P1 COMPLET)              */}
      {/* ======================================================== */}
      {activeSection === 'profile_whatsapp' && (() => {
        const liveAvailability = evaluateAgentAvailability(
          profileSchedule,
          matchingAgent?.lastActiveAt || user?.lastActiveAt || new Date().toISOString()
        );
        return (
          <div className="bg-white border border-slate-200 text-slate-900 p-5 sm:p-6 rounded-2xl space-y-6 shadow-xs">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
              <div>
                <h3 className="text-lg font-extrabold text-slate-900">
                  Profil professionnel & disponibilité
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Complétez vos informations publiques pour l’annuaire, les fiches de biens et les pages agence.
                </p>
              </div>
              <div
                className={`px-3 py-1.5 rounded-xl border text-xs font-bold shrink-0 ${
                  liveAvailability.isAvailableNow
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                    : 'bg-slate-50 border-slate-200 text-slate-600'
                }`}
              >
                {liveAvailability.isAvailableNow
                  ? 'Statut actuel : Disponible maintenant'
                  : 'Hors ligne ou hors horaires'}
              </div>
            </div>

            {profileSuccessMsg && (
              <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{profileSuccessMsg}</span>
              </div>
            )}

            {profileErrorMsg && (
              <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-bold flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{profileErrorMsg}</span>
              </div>
            )}

            <form onSubmit={handleSaveProfile} className="space-y-6">
              <ImageFileField
                label="Photo de profil professionnelle"
                helperText="Affichée dans l’annuaire des agents et sur chacune de vos annonces."
                value={profileAvatar}
                onChange={setProfileAvatar}
                name={profileName || user?.name}
                variant="avatar"
              />

              {/* Identité & coordonnées */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-800 mb-1.5">
                    Nom complet
                  </label>
                  <input
                    type="text"
                    required
                    value={profileName}
                    onChange={(e) => setProfileName(e.target.value)}
                    placeholder="Ex : Jean-Paul Kabasele"
                    className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-sm text-slate-900 placeholder-slate-400 focus:outline-none focus:border-[#1D4ED8]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-800 mb-1.5">
                    Fonction / Titre affiché
                  </label>
                  <input
                    type="text"
                    value={profileTitle}
                    onChange={(e) => setProfileTitle(e.target.value)}
                    placeholder="Ex : Conseiller immobilier résidentiel & commercial"
                    className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-sm text-slate-900 placeholder-slate-400 focus:outline-none focus:border-[#1D4ED8]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-800 mb-1.5">
                    Téléphone d’appel
                  </label>
                  <input
                    type="tel"
                    value={profilePhone}
                    onChange={(e) => setProfilePhone(e.target.value)}
                    placeholder="Ex : +243 81 234 56 78"
                    className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-sm text-slate-900 placeholder-slate-400 focus:outline-none focus:border-[#1D4ED8] tabular-nums"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-800 mb-1.5">
                    Numéro WhatsApp direct (RDC)
                  </label>
                  <input
                    type="tel"
                    value={profileWhatsapp}
                    onChange={(e) => setProfileWhatsapp(e.target.value)}
                    placeholder="Ex : +243 99 123 45 67"
                    className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-sm text-slate-900 placeholder-slate-400 focus:outline-none focus:border-emerald-600 tabular-nums"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-800 mb-1.5">
                    Commune préférée / base principale
                  </label>
                  <select
                    value={profilePreferredCommune}
                    onChange={(e) => setProfilePreferredCommune(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-sm text-slate-900 focus:outline-none focus:border-[#1D4ED8]"
                  >
                    <option value="">Sélectionner une commune</option>
                    {KINSHASA_COMMUNES_LIST.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-800 mb-1.5">
                      Années d’expérience
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={80}
                      value={profileExperienceYears}
                      onChange={(e) => setProfileExperienceYears(e.target.value)}
                      placeholder="Ex : 5"
                      className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-sm text-slate-900 placeholder-slate-400 focus:outline-none focus:border-[#1D4ED8] tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-800 mb-1.5">
                      Carte pro (facultatif)
                    </label>
                    <input
                      type="text"
                      value={profileCardNumber}
                      onChange={(e) => setProfileCardNumber(e.target.value)}
                      placeholder="Ex : CP-KIN-2026"
                      className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-sm text-slate-900 placeholder-slate-400 focus:outline-none focus:border-[#1D4ED8]"
                    />
                  </div>
                </div>
              </div>

              {/* Bio */}
              <div>
                <label className="block text-xs font-bold text-slate-800 mb-1.5">
                  Présentation / Bio professionnelle
                </label>
                <textarea
                  rows={3}
                  value={profileBio}
                  onChange={(e) => setProfileBio(e.target.value)}
                  placeholder="Décrivez votre expérience, votre approche terrain à Kinshasa et les types de biens que vous accompagnez..."
                  className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-sm text-slate-900 placeholder-slate-400 focus:outline-none focus:border-[#1D4ED8]"
                />
              </div>

              {/* Spécialités & Langues */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5 pt-2 border-t border-slate-100">
                <div className="space-y-2">
                  <label className="block text-xs font-bold text-slate-800">
                    Spécialités immobilières
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    {AGENT_SPECIALTY_OPTIONS.map((spec) => {
                      const active = profileSpecialties.includes(spec);
                      return (
                        <button
                          key={spec}
                          type="button"
                          onClick={() => handleToggleArrayItem(setProfileSpecialties, spec)}
                          className={`px-3 py-2 rounded-xl border text-xs font-bold text-left flex items-center justify-between cursor-pointer transition-colors ${
                            active
                              ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                              : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
                          }`}
                        >
                          <span>{spec}</span>
                          {active && <Check className="w-3.5 h-3.5" />}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-2">
                  <label className="block text-xs font-bold text-slate-800">
                    Langues parlées
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    {AGENT_LANGUAGE_OPTIONS.map((lang) => {
                      const active = profileLanguages.includes(lang);
                      return (
                        <button
                          key={lang}
                          type="button"
                          onClick={() => handleToggleArrayItem(setProfileLanguages, lang)}
                          className={`px-3 py-2 rounded-xl border text-xs font-bold text-left flex items-center justify-between cursor-pointer transition-colors ${
                            active
                              ? 'border-[#1D4ED8] bg-blue-50 text-[#1D4ED8]'
                              : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
                          }`}
                        >
                          <span>{lang}</span>
                          {active && <Check className="w-3.5 h-3.5" />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Communes d'activité */}
              <div className="space-y-2 pt-2 border-t border-slate-100">
                <div className="flex items-center justify-between">
                  <label className="block text-xs font-bold text-slate-800">
                    Communes d’activité à Kinshasa ({profileOperatingCommunes.length} sélectionnée{profileOperatingCommunes.length > 1 ? 's' : ''})
                  </label>
                  {profileOperatingCommunes.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setProfileOperatingCommunes([])}
                      className="text-xs font-semibold text-slate-500 hover:text-slate-800 cursor-pointer"
                    >
                      Tout effacer
                    </button>
                  )}
                </div>
                <div className="max-h-44 overflow-y-auto p-3 rounded-xl border border-slate-200 bg-slate-50 grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                  {KINSHASA_COMMUNES_LIST.map((commune) => {
                    const checked = profileOperatingCommunes.includes(commune);
                    return (
                      <label
                        key={commune}
                        className={`flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs cursor-pointer transition-colors ${
                          checked
                            ? 'bg-emerald-600 text-white font-bold'
                            : 'bg-white border border-slate-200 text-slate-700 hover:border-slate-300'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            handleToggleArrayItem(setProfileOperatingCommunes, commune)
                          }
                          className="sr-only"
                        />
                        <span className="truncate">{commune}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              {/* Agence de rattachement */}
              <div className="space-y-3 pt-2 border-t border-slate-100">
                <label className="block text-xs font-bold text-slate-800">
                  Agence de rattachement
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {[
                    {
                      id: 'registered' as const,
                      label: 'Agence inscrite sur Kinimmo',
                    },
                    {
                      id: 'custom' as const,
                      label: 'Saisie libre (autre agence)',
                    },
                    {
                      id: 'independent' as const,
                      label: 'Agent indépendant',
                    },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setAgencyMode(opt.id)}
                      className={`px-3 py-2.5 rounded-xl border text-xs font-bold text-left cursor-pointer transition-colors ${
                        agencyMode === opt.id
                          ? 'border-[#1D4ED8] bg-blue-50 text-[#1D4ED8]'
                          : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                {agencyMode === 'registered' && (
                  <select
                    value={selectedAgencyId}
                    onChange={(e) => setSelectedAgencyId(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-sm text-slate-900 focus:outline-none focus:border-[#1D4ED8]"
                  >
                    <option value="">Sélectionner une agence inscrite...</option>
                    {agencies.map((ag) => (
                      <option key={ag.id} value={ag.id}>
                        {ag.name}
                        {ag.commune ? ` (${ag.commune})` : ''}
                      </option>
                    ))}
                  </select>
                )}

                {agencyMode === 'custom' && (
                  <input
                    type="text"
                    value={customAgencyName}
                    onChange={(e) => setCustomAgencyName(e.target.value)}
                    placeholder="Ex : Cabinet Immobilier du Fleuve SARL"
                    className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-sm text-slate-900 placeholder-slate-400 focus:outline-none focus:border-[#1D4ED8]"
                  />
                )}
              </div>

              {/* Horaires de disponibilité */}
              <div className="pt-2 border-t border-slate-100">
                <AvailabilityScheduleEditor
                  value={profileSchedule}
                  onChange={setProfileSchedule}
                  title="Horaires de disponibilité (Kinshasa)"
                  helperText="Votre badge « Disponible maintenant » s’affiche automatiquement sur l’annuaire, vos fiches de biens et votre page agence pendant vos plages horaires lorsque vous avez été actif il y a moins de 30 minutes."
                />
              </div>

              {/* Préférences de notification */}
              <div className="pt-2 border-t border-slate-100 space-y-2.5">
                <h4 className="text-sm font-semibold text-slate-900">
                  Préférences de notification
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {[
                    { key: 'inAppAlerts' as const, label: 'Notifications Kinimmo' },
                    { key: 'emailAlerts' as const, label: 'Alertes par e-mail' },
                    { key: 'whatsappAlerts' as const, label: 'Rappels WhatsApp' },
                  ].map((item) => {
                    const checked = Boolean(profileNotifPrefs[item.key]);
                    return (
                      <label
                        key={item.key}
                        className={`flex items-center gap-2.5 px-3 py-2.5 rounded-xl border text-xs font-semibold cursor-pointer ${
                          checked
                            ? 'border-emerald-200 bg-emerald-50/40 text-slate-900'
                            : 'border-slate-200 bg-white text-slate-600'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setProfileNotifPrefs((prev) => ({
                              ...prev,
                              configured: true,
                              [item.key]: !prev[item.key],
                            }))
                          }
                          className="w-4 h-4 rounded border-slate-300 text-emerald-600"
                        />
                        <span>{item.label}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className="pt-2 flex justify-end">
                <button
                  type="submit"
                  disabled={isSavingProfile}
                  className="px-6 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs shadow-xs cursor-pointer disabled:opacity-50"
                >
                  {isSavingProfile ? 'Enregistrement...' : 'Enregistrer mon profil agent'}
                </button>
              </div>
            </form>
          </div>
        );
      })()}

      {/* ======================================================== */}
      {/* 11. NOTIFICATIONS, ASSISTANCE ET PARAMÈTRES */}
      {/* ======================================================== */}
      {activeSection === 'notifications_settings' && (
        <div className="bg-slate-900 border border-slate-800 p-6 rounded-3xl space-y-6 shadow-xl">
          <div>
            <h3 className="text-lg font-black text-white">Notifications, Assistance & Sécurité</h3>
            <p className="text-xs text-slate-400">
              Assistance VIP Kinimmo et protection de votre compte professionnel.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="p-5 rounded-2xl bg-slate-950/60 border border-slate-800 space-y-3">
              <div className="flex items-center gap-2 text-emerald-400 font-bold text-sm">
                <HelpCircle className="w-5 h-5" />
                <span>Assistance VIP Kinimmo</span>
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">
                Une question sur la publication de vos annonces ou sur vos factures ? L'équipe technique Kinimmo est à votre service.
              </p>
              <div className="pt-2">
                <a
                  href={`https://wa.me/${(contactSettings.supportWhatsApp || '243845294616').replace(/[^0-9]/g, '')}?text=${encodeURIComponent('Bonjour Support Kinimmo, je suis un agent partenaire et j\'ai besoin d\'assistance.')}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shadow-md"
                >
                  <MessageCircle className="w-4 h-4" />
                  <span>Contacter le support sur WhatsApp</span>
                </a>
              </div>
            </div>

            <div className="p-5 rounded-2xl bg-slate-950/60 border border-slate-800 space-y-3">
              <div className="flex items-center gap-2 text-amber-400 font-bold text-sm">
                <Lock className="w-5 h-5" />
                <span>Sécurité & Double Authentification (2FA)</span>
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">
                Protégez l'accès à vos mandats et coordonnées avec l'authentification à deux facteurs et le contrôle d'accès.
              </p>
              <div className="pt-2">
                <button
                  onClick={onOpenSecurityModal}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-bold shadow-md"
                >
                  <ShieldCheck className="w-4 h-4 text-emerald-400" />
                  <span>Gérer la sécurité du compte</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* MODAL CHANGEMENT DE STATUT (VENDU / LOUÉ / PUBLIÉ / ETC.) */}
      {/* ======================================================== */}
      {statusModalProperty && (
        <div className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-md flex items-center justify-center p-4 animate-fadeIn">
          <div className="bg-slate-900 border border-slate-800 rounded-3xl w-full max-w-md p-6 space-y-5 shadow-2xl relative text-left">
            <button
              onClick={() => setStatusModalProperty(null)}
              className="absolute top-4 right-4 p-2 text-slate-400 hover:text-white rounded-xl hover:bg-slate-800"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="space-y-1">
              <h3 className="text-base font-black text-white">Changer le statut de l'annonce</h3>
              <p className="text-xs text-slate-400 truncate">{statusModalProperty.title}</p>
            </div>

            <div className="space-y-3">
              <label className="block text-xs font-bold text-slate-300">
                Sélectionnez le nouveau statut :
              </label>
              <div className="grid grid-cols-2 gap-2">
                {(['PUBLISHED', 'RENTED', 'SOLD', 'DRAFT', 'PENDING_REVIEW', 'ARCHIVED'] as ListingLifecycleStatus[]).map((st) => {
                  const cfg = LISTING_STATUS_CONFIG[st];
                  const isSelected = targetStatus === st;
                  return (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setTargetStatus(st)}
                      className={`p-3 rounded-xl border text-left transition-all ${
                        isSelected
                          ? 'border-emerald-500 bg-emerald-500/10 shadow-md'
                          : 'border-slate-800 bg-slate-950/60 hover:border-slate-700'
                      }`}
                    >
                      <span className={`text-xs font-bold block ${cfg.color}`}>{cfg.label}</span>
                      <span className="text-[10px] text-slate-500 line-clamp-1 mt-0.5">{cfg.description}</span>
                    </button>
                  );
                })}
              </div>

              {(targetStatus === 'SOLD' || targetStatus === 'RENTED') && (
                <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs">
                  ⚠️ <strong>Attention :</strong> En marquant ce bien comme {targetStatus === 'SOLD' ? 'VENDU' : 'LOUÉ'}, il ne sera plus présenté comme disponible au public et tous les boosts de visibilité seront désactivés.
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1">
                  Commentaire / Note d'historique (facultatif)
                </label>
                <input
                  type="text"
                  value={statusChangeNote}
                  onChange={(e) => setStatusChangeNote(e.target.value)}
                  placeholder="Ex: Vente conclue au notaire, loué pour 1 an..."
                  className="w-full px-3.5 py-2 bg-slate-950 border border-slate-700 rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500"
                />
              </div>
              {statusErrorMsg && (
                <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs font-semibold">
                  {statusErrorMsg}
                </div>
              )}
            </div>

            <div className="flex items-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => {
                  setStatusErrorMsg(null);
                  setStatusModalProperty(null);
                }}
                className="flex-1 py-2.5 rounded-xl border border-slate-700 text-slate-300 font-bold text-xs hover:bg-slate-800"
              >
                Annuler
              </button>
              <button
                type="button"
                onClick={handleConfirmStatusChange}
                disabled={isSubmittingStatus}
                className="flex-1 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs shadow-lg shadow-emerald-500/20 disabled:opacity-50"
              >
                {isSubmittingStatus ? 'Enregistrement...' : 'Confirmer le statut'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* MODAL HISTORIQUE DU BIEN */}
      {/* ======================================================== */}
      {statusHistoryViewProperty && (
        <div className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-md flex items-center justify-center p-4 animate-fadeIn">
          <div className="bg-slate-900 border border-slate-800 rounded-3xl w-full max-w-lg p-6 space-y-4 shadow-2xl relative text-left">
            <button
              onClick={() => setStatusHistoryViewProperty(null)}
              className="absolute top-4 right-4 p-2 text-slate-400 hover:text-white rounded-xl hover:bg-slate-800"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="flex items-center gap-2">
              <FileText className="w-5 h-5 text-emerald-400" />
              <h3 className="text-base font-black text-white">Historique de l'annonce</h3>
            </div>
            <p className="text-xs text-slate-400 truncate">{statusHistoryViewProperty.title}</p>

            <div className="space-y-3 max-h-80 overflow-y-auto divide-y divide-slate-800 pt-2">
              {(statusHistoryViewProperty.statusHistory || []).map((hist) => (
                <div key={hist.id} className="pt-3 first:pt-0 space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-emerald-400">
                      {hist.fromStatus} ➔ {hist.toStatus}
                    </span>
                    <span className="text-[10px] text-slate-500">
                      {new Date(hist.changedAt).toLocaleString('fr-FR')}
                    </span>
                  </div>
                  <p className="text-xs text-slate-300">{hist.note}</p>
                  <span className="text-[10px] text-slate-500 block">Modifié par : {hist.changedByName}</span>
                </div>
              ))}

              {(!statusHistoryViewProperty.statusHistory || statusHistoryViewProperty.statusHistory.length === 0) && (
                <p className="text-xs text-slate-400 text-center py-4">
                  Aucun historique antérieur enregistré.
                </p>
              )}
            </div>

            <div className="pt-3 border-t border-slate-800 text-right">
              <button
                onClick={() => setStatusHistoryViewProperty(null)}
                className="px-5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-bold text-xs"
              >
                Fermer
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Demande Kinimmo Trust Agent */}
      <TrustVerificationModal
        isOpen={isTrustModalOpen}
        onClose={() => setIsTrustModalOpen(false)}
        targetType="agent"
        targetId={user?.agentId || user?.id || 'agent_current'}
        targetName={user?.name || 'Agent PRO'}
        onSuccess={() => {
          setIsTrustModalOpen(false);
        }}
      />
    </div>
  );
};
