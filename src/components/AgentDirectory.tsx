import React, { useState } from 'react';
import { useApp } from '../context/AppContext';
import { Agent, Agency } from '../types';
import { AgentVerificationSubmitModal } from './Dashboard/AgentVerificationSubmitModal';
import { AgencyRegistrationModal } from './AgencyRegistrationModal';
import { AvatarMedia } from './Profile/AvatarMedia';
import { mysqlApi } from '../services/mysqlApi';
import {
  evaluateAgentAvailability,
  formatScheduleSummary,
  isRealMediaUrl,
  isRealPhoneValue,
  normalizeAvailabilitySchedule,
  normalizeSocialLinks,
  parseStringArray,
  sanitizeExternalUrl,
} from '../utils/profileHelpers';
import {
  buildWhatsAppUrl,
  cleanPhoneNumberForTel,
} from '../utils/whatsapp';
import {
  Home,
  Search,
  Star,
  Phone,
  Mail,
  MessageSquare,
  Building2,
  ShieldCheck,
  Check,
  Trash2,
  Info,
  BadgeCheck,
  FileCheck,
  UserCheck,
  Award,
  X,
  Lock,
  Clock,
  Eye,
  EyeOff,
  UserPlus,
  Globe,
  MapPin,
} from 'lucide-react';

interface AgentDirectoryProps {
  initialTab?: 'agents' | 'agencies';
  onReturnHome?: () => void;
}

export const AgentDirectory: React.FC<AgentDirectoryProps> = ({ initialTab = 'agents', onReturnHome }) => {
  const {
    agents,
    agencies,
    properties,
    allUsers,
    deleteAgent,
    deleteAgency,
    toggleAgentVisibility,
    toggleAgencyVisibility,
    user,
    requestConfirm,
    setActivePropertyModalId,
    setIsInviteModalOpen,
  } = useApp();

  const isAdmin = user?.role === 'admin' || (user as any)?.isAdmin;

  const [activeTab, setActiveTab] = useState<'agents' | 'agencies'>(initialTab);

  React.useEffect(() => {
    if (initialTab) {
      setActiveTab(initialTab);
    }
  }, [initialTab]);
  const [verificationFilter, setVerificationFilter] = useState<'all' | 'verified_only' | 'pending_only' | 'hidden_only'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [contactAgentModal, setContactAgentModal] = useState<Agent | null>(null);
  const [selectedAgencyModal, setSelectedAgencyModal] = useState<Agency | null>(null);
  const [agencyModalAgents, setAgencyModalAgents] = useState<Agent[] | null>(null);
  const [loadingAgencyDetail, setLoadingAgencyDetail] = useState(false);
  const [messageSent, setMessageSent] = useState(false);
  const [verificationModalAgent, setVerificationModalAgent] = useState<Agent | null>(null);
  const [showGeneralVerificationInfo, setShowGeneralVerificationInfo] = useState(false);
  const [showSubmitVerificationModal, setShowSubmitVerificationModal] = useState(false);
  const [showAgencyRegistrationModal, setShowAgencyRegistrationModal] = useState(false);

  const openAgencyDetail = async (agency: Agency) => {
    setSelectedAgencyModal(agency);
    setAgencyModalAgents(null);
    setLoadingAgencyDetail(true);
    try {
      const res = await mysqlApi.getAgencyById(agency.id);
      if (res?.success && res?.agency) {
        setSelectedAgencyModal((prev) =>
          prev && prev.id === agency.id ? { ...prev, ...res.agency } : prev
        );
        if (Array.isArray(res.agents)) {
          setAgencyModalAgents(res.agents);
        }
      }
    } catch {
      // Fallback to local context
    } finally {
      setLoadingAgencyDetail(false);
    }
  };

  // Combiner les agents enregistrés avec les profils certifiés de la base de données (hors administrateurs)
  const combinedAgentsList = React.useMemo(() => {
    const map = new Map<string, Agent>();

    const isAdministrator = (email?: string, name?: string, role?: string, id?: string) => {
      const roleLower = (role || '').toLowerCase();
      return roleLower === 'admin';
    };

    // 1. Add explicitly created agents (excluding any admin)
    agents.forEach((a) => {
      if (isAdministrator(a.email, a.name, (a as any).role, a.id)) {
        return;
      }
      const cleanAgent: Agent = {
        ...a,
        phone: isRealPhoneValue(a.phone) ? a.phone : '',
        whatsapp: isRealPhoneValue(a.whatsapp) ? a.whatsapp : '',
        avatar: isRealMediaUrl(a.avatar) ? a.avatar : '',
        specialties: parseStringArray(a.specialties),
        operatingCommunes: parseStringArray(a.operatingCommunes),
        languages: parseStringArray(a.languages),
        availabilitySchedule: normalizeAvailabilitySchedule(a.availabilitySchedule),
      };
      map.set(cleanAgent.id, cleanAgent);
      if (cleanAgent.email) map.set(cleanAgent.email.toLowerCase(), cleanAgent);
    });

    // 2. Add registered agent users from database (strictly excluding administrators and non-pro users unless flagged)
    (allUsers || []).forEach((u) => {
      if (isAdministrator(u.email, u.name, u.role, u.id) || (u as any).isAdmin) {
        return;
      }
      const isAgentUser = u.role === 'agent' || !!u.agentId;
      if (isAgentUser) {
        const primaryKey = u.agentId || u.id;
        const emailKey = u.email ? u.email.toLowerCase() : '';
        const existing = map.get(primaryKey) || (emailKey ? map.get(emailKey) : undefined);

        const realPhone = isRealPhoneValue(u.phone) ? String(u.phone) : '';
        const realWhatsapp = isRealPhoneValue(u.whatsapp) ? String(u.whatsapp) : realPhone;
        const realAvatar = isRealMediaUrl(u.avatar) ? String(u.avatar) : '';

        if (!existing) {
          const isVer = Boolean(u.isVerified || u.kinshasaBadgeVerified);
          const newAgentObj: Agent = {
            id: primaryKey,
            userId: u.id,
            name: u.name || '',
            title: (u as any).title || '',
            email: u.email && !u.email.toLowerCase().endsWith('@phone.kinimmo.cd') ? u.email : '',
            phone: realPhone,
            whatsapp: realWhatsapp,
            avatar: realAvatar,
            preferredCommune: u.preferredCommune || '',
            agencyId: u.agencyId || '',
            agencyName: u.agencyName || '',
            rating: 0,
            reviewCount: 0,
            listingsCount: 0,
            bio: (u as any).bio || '',
            specialties: parseStringArray((u as any).specialties),
            operatingCommunes: parseStringArray((u as any).operatingCommunes),
            languages: parseStringArray((u as any).languages),
            experienceYears: (u as any).experienceYears ?? null,
            professionalCardNumber: (u as any).professionalCardNumber || '',
            availabilitySchedule: normalizeAvailabilitySchedule(u.availabilitySchedule),
            lastActiveAt: u.lastActiveAt,
            isVerified: isVer,
            verificationStatus: (u.verificationStatus as any) || (isVer ? 'verified' : 'unverified'),
            verificationDocuments: u.verificationDocuments || [],
            rccmOrNif: u.rccmOrNif,
            identityDocNumber: u.identityDocNumber,
          };
          map.set(primaryKey, newAgentObj);
          if (emailKey) map.set(emailKey, newAgentObj);
        } else {
          if (!existing.phone && realPhone) existing.phone = realPhone;
          if (!existing.whatsapp && realWhatsapp) existing.whatsapp = realWhatsapp;
          if (!existing.avatar && realAvatar) existing.avatar = realAvatar;
          if (!existing.email && u.email && !u.email.toLowerCase().endsWith('@phone.kinimmo.cd')) {
            existing.email = u.email;
          }
          if (!existing.agencyName && u.agencyName) existing.agencyName = u.agencyName;
          if (!existing.agencyId && u.agencyId) existing.agencyId = u.agencyId;
          if (!existing.lastActiveAt && u.lastActiveAt) existing.lastActiveAt = u.lastActiveAt;
          if (u.isVerified !== undefined) {
            existing.isVerified = u.isVerified;
            existing.verificationStatus = (u.verificationStatus as any) || (u.isVerified ? 'verified' : 'unverified');
          }
        }
      }
    });

    // Return unique values (strictly omitting any administrator)
    const uniqueList: Agent[] = [];
    const seenIds = new Set<string>();
    for (const item of map.values()) {
      if (!isAdministrator(item.email, item.name, (item as any).role, item.id) && !seenIds.has(item.id)) {
        seenIds.add(item.id);
        uniqueList.push(item);
      }
    }
    return uniqueList;
  }, [agents, allUsers]);

  const getAgentListingsCount = (agent: Agent) => {
    const activeProps = properties.filter(
      (p) => p.agentId === agent.id || (agent.email && p.agentId === agent.email)
    ).length;
    return Math.max(activeProps, agent.listingsCount || 0);
  };

  const filteredAgents = combinedAgentsList.filter((a) => {
    // Regular users do not see hidden agents
    if (!isAdmin && a.isHidden) return false;

    if (verificationFilter === 'hidden_only' && !a.isHidden) return false;
    const isVer = a.isVerified === true || a.verificationStatus === 'verified';
    if (verificationFilter === 'verified_only' && !isVer) return false;
    if (verificationFilter === 'pending_only' && (isVer || a.verificationStatus !== 'pending')) return false;

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const matchName = (a.name || '').toLowerCase().includes(q);
      const matchEmail = Boolean(a.email && a.email.toLowerCase().includes(q));
      const matchSpec = Array.isArray(a.specialties) && a.specialties.some((s) => String(s).toLowerCase().includes(q));
      const matchAgency = Boolean(a.agencyName && a.agencyName.toLowerCase().includes(q));
      return matchName || matchEmail || matchSpec || matchAgency;
    }
    return true;
  });

  const sortedAgents = [...filteredAgents].sort(
    (a, b) => getAgentListingsCount(b) - getAgentListingsCount(a)
  );

  const verifiedAgentsCount = combinedAgentsList.filter(
    (a) => a.isVerified === true || a.verificationStatus === 'verified'
  ).length;

  const hiddenAgentsCount = combinedAgentsList.filter((a) => a.isHidden).length;

  const getAgencyListingsCount = (agency: Agency) => {
    const agencyAgents = combinedAgentsList.filter(
      (a) => a.agencyId === agency.id || (a.agencyName && a.agencyName.toLowerCase().includes(agency.name.toLowerCase()))
    );
    const agencyAgentIds = new Set(agencyAgents.map((a) => a.id));
    agencyAgents.forEach((a) => {
      if (a.email) agencyAgentIds.add(a.email);
    });

    const activePropsCount = properties.filter(
      (p) => p.agencyId === agency.id || (p.agentId && agencyAgentIds.has(p.agentId))
    ).length;
    return activePropsCount;
  };

  const combinedAgenciesList = React.useMemo(() => {
    const map = new Map<string, Agency>();

    // 1. Ajouter toutes les agences de la base de données (sans données factices)
    agencies.forEach((ag) => {
      if (ag && ag.name) {
        const cleanAgency: Agency = {
          ...ag,
          logo: isRealMediaUrl(ag.logo) ? ag.logo : '',
          coverImage: isRealMediaUrl(ag.coverImage) ? ag.coverImage : '',
          phone: isRealPhoneValue(ag.phone) ? ag.phone : '',
          whatsapp: isRealPhoneValue(ag.whatsapp) ? ag.whatsapp : '',
          website: sanitizeExternalUrl(ag.website),
          communes: parseStringArray(ag.communes),
          socialLinks: normalizeSocialLinks(ag.socialLinks),
          openingHours: normalizeAvailabilitySchedule(ag.openingHours),
        };
        map.set(cleanAgency.id, cleanAgency);
        map.set(cleanAgency.name.toLowerCase().trim(), cleanAgency);
      }
    });

    // 2. Add users whose role is 'agency'
    (allUsers || []).forEach((u) => {
      if (u.role === 'agency' && u.name) {
        const agencyName = u.agencyName || u.name;
        const key = agencyName.toLowerCase().trim();
        if (!map.has(key)) {
          const newAgency: Agency = {
            id: u.agencyId || u.id,
            name: agencyName,
            logo: isRealMediaUrl(u.avatar) ? String(u.avatar) : '',
            coverImage: '',
            address: (u as any).address || '',
            city: 'Kinshasa',
            commune: (u as any).commune || '',
            communes: parseStringArray((u as any).communes),
            phone: isRealPhoneValue(u.phone) ? String(u.phone) : '',
            whatsapp: isRealPhoneValue(u.whatsapp) ? String(u.whatsapp) : '',
            email: u.email && !u.email.toLowerCase().endsWith('@phone.kinimmo.cd') ? u.email : '',
            website: sanitizeExternalUrl((u as any).website),
            socialLinks: {},
            openingHours: normalizeAvailabilitySchedule(u.availabilitySchedule),
            managerName: u.name,
            rccm: u.rccmOrNif || '',
            nif: '',
            agentsCount: 1,
            description: '',
            specialties: [],
            isVerified: Boolean(u.isVerified || u.kinshasaBadgeVerified),
            verificationStatus: (u.verificationStatus as any) || (u.isVerified ? 'verified' : 'unverified'),
            subscriptionStatus: 'Active',
            planId: 'agency',
            createdAt: u.createdAt || new Date().toISOString(),
          };
          map.set(newAgency.id, newAgency);
          map.set(key, newAgency);
        }
      }
    });

    const uniqueAgencies: Agency[] = [];
    const seenAgencyIds = new Set<string>();
    for (const ag of map.values()) {
      if (!seenAgencyIds.has(ag.id)) {
        seenAgencyIds.add(ag.id);
        const realCount = combinedAgentsList.filter(
          (a) =>
            a.agencyId === ag.id ||
            (a.agencyName && a.agencyName.toLowerCase().trim() === ag.name.toLowerCase().trim())
        ).length;
        uniqueAgencies.push({
          ...ag,
          agentsCount: Math.max(ag.agentsCount || 0, realCount),
        });
      }
    }
    return uniqueAgencies;
  }, [agencies, allUsers, combinedAgentsList]);

  const filteredAgencies = combinedAgenciesList.filter((agency) => {
    // Regular users do not see hidden agencies
    if (!isAdmin && agency.isHidden) return false;
    if (verificationFilter === 'hidden_only' && !agency.isHidden) return false;

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      return (
        (agency.name || '').toLowerCase().includes(q) ||
        (agency.city || '').toLowerCase().includes(q) ||
        (agency.address || '').toLowerCase().includes(q) ||
        (agency.description || '').toLowerCase().includes(q)
      );
    }
    return true;
  });

  const sortedAgencies = [...filteredAgencies].sort(
    (a, b) => getAgencyListingsCount(b) - getAgencyListingsCount(a)
  );

  const handleSendMessage = (e: React.FormEvent) => {
    e.preventDefault();
    setMessageSent(true);
    setTimeout(() => {
      setMessageSent(false);
      setContactAgentModal(null);
    }, 2500);
  };

  return (
    <div className="space-y-8">
      {/* Directory Banner */}
      <div className="bg-gradient-to-r from-slate-900 via-slate-900 to-slate-950 border border-slate-800 rounded-3xl p-6 sm:p-8 text-slate-100 shadow-2xl relative overflow-hidden">
        <div className="max-w-2xl space-y-3 relative z-10">
          <span className="px-3 py-1 rounded-full text-xs font-semibold bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 uppercase tracking-wider">
            Annuaire PRO Agents & Agences Kinshasa
          </span>
          <h2 className="text-2xl sm:text-3xl font-bold text-white tracking-tight">
            Des Experts Immobiliers & Foncier à votre Service
          </h2>
          <p className="text-xs sm:text-sm text-slate-400 leading-relaxed">
            Consultez les profils des agents immobiliers de Kinshasa certifiés par la direction Immocraft (CNI, RCCM, NIF et audit de bureau).
          </p>

          {/* Search Bar & Verification Guarantee Banner */}
          <div className="pt-2 flex flex-col sm:flex-row gap-3 items-start sm:items-center justify-between">
            <div className="relative flex-1 w-full max-w-md">
              <Search className="w-4 h-4 text-slate-500 absolute left-3 top-3" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Rechercher par nom d'agent, commune ou spécialité..."
                className="w-full bg-slate-950 border border-slate-800 rounded-xl pl-9 pr-3 py-2.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500"
              />
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              {onReturnHome && (
                <button
                  onClick={onReturnHome}
                  className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-bold text-xs border border-slate-700 transition-all flex items-center gap-1.5 cursor-pointer shrink-0"
                  title="Retourner à la page d'accueil"
                >
                  <Home className="w-4 h-4 text-emerald-400" />
                  <span>Accueil</span>
                </button>
              )}

              <button
                onClick={() => setShowAgencyRegistrationModal(true)}
                className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:opacity-95 text-slate-950 font-black text-xs transition-all shadow-md shadow-emerald-500/20 flex items-center gap-1.5 cursor-pointer shrink-0"
              >
                <Building2 className="w-4 h-4 text-slate-950" />
                <span>Inscrire une Agence (1 Mois Offert)</span>
              </button>

              <button
                onClick={() => setIsInviteModalOpen(true)}
                className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-emerald-400 font-bold text-xs border border-emerald-500/40 transition-all flex items-center gap-1.5 cursor-pointer shrink-0 shadow-sm"
                title="Inviter un agent ou une agence à s'inscrire sur Immocraft"
              >
                <UserPlus className="w-4 h-4 text-emerald-400" />
                <span>Inviter un Partenaire</span>
              </button>

              <button
                onClick={() => setShowGeneralVerificationInfo(true)}
                className="px-3.5 py-2 rounded-xl bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/30 text-emerald-400 text-xs font-bold transition-all flex items-center gap-2 group cursor-pointer shrink-0"
              >
                <ShieldCheck className="w-4 h-4 text-emerald-400 group-hover:scale-110 transition-transform" />
                <span>Garantie « Vérifié »</span>
                <Info className="w-3.5 h-3.5 opacity-70" />
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Agent Call to Action: Submit ID for Verification */}
      {user && (user.role === 'agent' || user.role === 'owner') && (
        <div className="bg-gradient-to-r from-emerald-950/40 via-slate-900 to-slate-900 border border-emerald-500/30 rounded-3xl p-5 sm:p-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 shadow-xl">
          <div className="flex items-center gap-3.5">
            <div className="p-3 bg-emerald-500/15 border border-emerald-500/30 rounded-2xl text-emerald-400 shrink-0">
              <ShieldCheck className="w-7 h-7" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-bold text-white text-sm sm:text-base">Vous êtes agent immobilier ou propriétaire ?</h3>
                <span className="px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/30 text-[10px] font-black">
                  Badge Officiel
                </span>
              </div>
              <p className="text-xs text-slate-300 mt-0.5 max-w-xl">
                Faites vérifier votre identité (<strong>Passeport Biométrique RDC</strong> ou <strong>Carte d'Électeur CENI</strong> / RCCM) pour afficher le badge <strong>« Agent Vérifié »</strong> sur l'annuaire et booster vos demandes clients.
              </p>
            </div>
          </div>

          <button
            onClick={() => setShowSubmitVerificationModal(true)}
            className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:opacity-95 text-slate-950 font-black text-xs transition-all shadow-lg shadow-emerald-500/20 flex items-center justify-center gap-2 shrink-0"
          >
            <ShieldCheck className="w-4 h-4 text-slate-950" />
            <span>Faire Vérifier mon Compte</span>
          </button>
        </div>
      )}

      {/* Tabs Switcher & Verification Filters */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between border-b border-slate-800 gap-4">
        <div className="flex gap-4 text-xs font-semibold">
          <button
            onClick={() => setActiveTab('agents')}
            className={`py-3 px-4 border-b-2 transition-all ${
              activeTab === 'agents'
                ? 'border-emerald-500 text-emerald-400 font-bold'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            Agents Immobiliers ({sortedAgents.length})
          </button>
          <button
            onClick={() => setActiveTab('agencies')}
            className={`py-3 px-4 border-b-2 transition-all ${
              activeTab === 'agencies'
                ? 'border-emerald-500 text-emerald-400 font-bold'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            Agences Partenaires ({sortedAgencies.length})
          </button>
        </div>

        {/* Verification Filter Chips (for agents tab) */}
        {activeTab === 'agents' && (
          <div className="flex items-center gap-1.5 pb-2 sm:pb-0 text-xs font-bold flex-wrap">
            <button
              onClick={() => setVerificationFilter('all')}
              className={`px-3 py-1.5 rounded-xl transition-all ${
                verificationFilter === 'all'
                  ? 'bg-slate-800 text-white border border-slate-700'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Tous
            </button>
            <button
              onClick={() => setVerificationFilter('verified_only')}
              className={`px-3 py-1.5 rounded-xl transition-all flex items-center gap-1.5 ${
                verificationFilter === 'verified_only'
                  ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/40'
                  : 'text-slate-400 hover:text-emerald-400'
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>Agents Vérifiés ({verifiedAgentsCount})</span>
            </button>
            <button
              onClick={() => setVerificationFilter('pending_only')}
              className={`px-3 py-1.5 rounded-xl transition-all flex items-center gap-1.5 ${
                verificationFilter === 'pending_only'
                  ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                  : 'text-slate-400 hover:text-amber-300'
              }`}
            >
              <Clock className="w-3.5 h-3.5" />
              <span>En Attente</span>
            </button>

            {isAdmin && (
              <button
                onClick={() => setVerificationFilter(verificationFilter === 'hidden_only' ? 'all' : 'hidden_only')}
                className={`px-3 py-1.5 rounded-xl transition-all flex items-center gap-1.5 ${
                  verificationFilter === 'hidden_only'
                    ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                    : 'text-slate-400 hover:text-rose-300'
                }`}
                title="Afficher uniquement les agents masqués du public"
              >
                <EyeOff className="w-3.5 h-3.5" />
                <span>Masqués ({hiddenAgentsCount})</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* Agents Cards Grid */}
      {activeTab === 'agents' && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {sortedAgents.map((agent) => {
            const agentListings = getAgentListingsCount(agent);
            const isVerified = agent.isVerified === true || agent.verificationStatus === 'verified';
            const isPending = !isVerified && agent.verificationStatus === 'pending';
            const isRejected = agent.verificationStatus === 'rejected';
            const availability = evaluateAgentAvailability(agent.availabilitySchedule, agent.lastActiveAt);
            const whatsappTarget = isRealPhoneValue(agent.whatsapp)
              ? String(agent.whatsapp)
              : isRealPhoneValue(agent.phone)
              ? String(agent.phone)
              : '';
            const specialtiesList = parseStringArray(agent.specialties);
            const communesList = parseStringArray(agent.operatingCommunes);
            const languagesList = parseStringArray(agent.languages);

            return (
              <div
                key={agent.id}
                className={`bg-slate-900 border rounded-3xl p-6 transition-all duration-300 hover:shadow-2xl flex flex-col justify-between space-y-4 relative ${
                  isVerified
                    ? 'border-slate-800 hover:border-emerald-500/50'
                    : isPending
                    ? 'border-amber-500/30'
                    : 'border-slate-800/80'
                }`}
              >
                <div className="space-y-4">
                  {/* Top Profile */}
                  <div className="flex items-start gap-4">
                    <div className="relative shrink-0">
                      <AvatarMedia
                        src={agent.avatar}
                        name={agent.name}
                        alt={agent.name || 'Agent immobilier'}
                        shape="rounded"
                        className={`w-16 h-16 ring-2 ${
                          isVerified
                            ? 'ring-emerald-500/60'
                            : isPending
                            ? 'ring-amber-500/50'
                            : 'ring-slate-700'
                        }`}
                        textClassName="text-lg font-extrabold"
                      />
                      {/* Avatar Shield Badge: Display ONLY if verified */}
                      {isVerified ? (
                        <span
                          className="absolute -bottom-1 -right-1 p-1 bg-slate-950 rounded-full border border-emerald-500 text-emerald-400 shadow-md"
                          title="Agent Vérifié Kinimmo"
                        >
                          <ShieldCheck className="w-3.5 h-3.5 fill-emerald-500/20 text-emerald-400" />
                        </span>
                      ) : isPending ? (
                        <span
                          className="absolute -bottom-1 -right-1 p-1 bg-slate-950 rounded-full border border-amber-500 text-amber-400 shadow-md"
                          title="Dossier de vérification en cours d'audit"
                        >
                          <Clock className="w-3.5 h-3.5" />
                        </span>
                      ) : null}
                    </div>

                    <div className="space-y-1 min-w-0 flex-1">
                      {(agent.reviewCount ?? 0) > 0 && (
                        <div className="flex items-center gap-1 text-amber-400 text-xs font-bold tabular-nums">
                          <Star className="w-3.5 h-3.5 fill-amber-400" />
                          <span>{agent.rating}</span>
                          <span className="text-slate-500 font-normal">({agent.reviewCount} avis)</span>
                        </div>
                      )}

                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="font-bold text-white text-base truncate">{agent.name}</h3>

                        {availability.isAvailableNow && (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-lg bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 text-[10px] font-bold">
                            Disponible maintenant
                          </span>
                        )}

                        {agent.isHidden && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-rose-500/15 border border-rose-500/30 text-rose-400 text-[10px] font-bold">
                            <EyeOff className="w-3 h-3" /> Masqué
                          </span>
                        )}

                        {/* Verified Badge: Rendered ONLY if isVerified is true */}
                        {isVerified ? (
                          <button
                            type="button"
                            onClick={() => setVerificationModalAgent(agent)}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-emerald-500/15 border border-emerald-500/40 text-emerald-400 text-[10px] font-bold hover:bg-emerald-500/25 transition-all cursor-pointer"
                          >
                            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                            <span>Vérifié</span>
                          </button>
                        ) : isPending ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-amber-500/15 border border-amber-500/30 text-amber-300 text-[10px] font-bold">
                            <Clock className="w-3 h-3" />
                            <span>En vérification</span>
                          </span>
                        ) : isRejected ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-rose-500/10 border border-rose-500/20 text-rose-400 text-[10px] font-bold">
                            <span>Dossier incomplet</span>
                          </span>
                        ) : null}
                      </div>

                      {agent.title && (
                        <p className="text-xs text-emerald-400 font-medium">{agent.title}</p>
                      )}
                      {agent.agencyName && (
                        <p className="text-[11px] text-slate-400 flex items-center gap-1 mt-0.5">
                          <Building2 className="w-3 h-3 text-slate-500 shrink-0" />
                          <span className="truncate">{agent.agencyName}</span>
                        </p>
                      )}
                      {(agent.experienceYears !== undefined && agent.experienceYears !== null) || languagesList.length > 0 ? (
                        <p className="text-[11px] text-slate-400 tabular-nums">
                          {agent.experienceYears !== undefined && agent.experienceYears !== null
                            ? `${agent.experienceYears} an${agent.experienceYears > 1 ? 's' : ''} d'exp.`
                            : ''}
                          {agent.experienceYears !== undefined && agent.experienceYears !== null && languagesList.length > 0
                            ? ' • '
                            : ''}
                          {languagesList.join(', ')}
                        </p>
                      ) : null}
                    </div>
                  </div>

                  {agent.bio ? (
                    <p className="text-xs text-slate-300 leading-relaxed line-clamp-3 bg-slate-950/60 p-3 rounded-2xl border border-slate-800/60">
                      {agent.bio}
                    </p>
                  ) : (
                    <p className="text-xs text-slate-500 italic bg-slate-950/40 p-3 rounded-2xl border border-slate-800/50">
                      Profil professionnel en cours de rédaction.
                    </p>
                  )}

                  {/* Specialties & Operating Communes */}
                  {(specialtiesList.length > 0 || communesList.length > 0) && (
                    <div className="space-y-1.5">
                      {specialtiesList.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {specialtiesList.map((s) => (
                            <span
                              key={s}
                              className="px-2.5 py-1 rounded-lg bg-slate-950 border border-slate-800 text-[10px] text-slate-300 font-medium"
                            >
                              {s}
                            </span>
                          ))}
                        </div>
                      )}
                      {communesList.length > 0 && (
                        <p className="text-[11px] text-slate-400 flex items-center gap-1 truncate">
                          <MapPin className="w-3 h-3 text-emerald-400 shrink-0" />
                          <span className="truncate">{communesList.slice(0, 4).join(', ')}{communesList.length > 4 ? ` +${communesList.length - 4}` : ''}</span>
                        </p>
                      )}
                    </div>
                  )}
                </div>

                {/* Footer Stats & Contact */}
                <div className="pt-4 border-t border-slate-800/80 flex items-center justify-between text-xs gap-2">
                  <span className="text-slate-400 font-semibold tabular-nums">
                    <strong className="text-white font-bold">{agentListings}</strong> annonce{agentListings > 1 ? 's' : ''}
                  </span>

                  <div className="flex items-center gap-2">
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={() => toggleAgentVisibility(agent.id)}
                        className={`p-2 rounded-xl border text-xs font-bold transition-all flex items-center gap-1.5 ${
                          agent.isHidden
                            ? 'bg-rose-500/20 text-rose-300 border-rose-500/40 hover:bg-rose-500/30'
                            : 'bg-slate-800 text-slate-300 border-slate-700 hover:bg-slate-700 hover:text-white'
                        }`}
                        title={agent.isHidden ? "Rendre cet agent visible au public" : "Masquer cet agent du public"}
                      >
                        {agent.isHidden ? (
                          <EyeOff className="w-3.5 h-3.5 text-rose-400" />
                        ) : (
                          <Eye className="w-3.5 h-3.5 text-slate-400" />
                        )}
                      </button>
                    )}

                    {user?.role === 'admin' && (
                      <button
                        onClick={() => {
                          requestConfirm({
                            title: "Suppression de l'agent",
                            message: `Voulez-vous vraiment supprimer définitivement l'agent "${agent.name}" ?`,
                            onConfirm: () => deleteAgent(agent.id)
                          });
                        }}
                        className="p-2 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 border border-rose-500/30 transition-all"
                        title="Supprimer cet agent"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}

                    {whatsappTarget && (
                      <a
                        href={buildWhatsAppUrl(whatsappTarget, `Bonjour ${agent.name}, je vous contacte depuis Kinimmo.`)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-3 py-2 rounded-xl bg-[#25D366] hover:bg-[#20ba5a] text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer shrink-0"
                        title={`Échanger avec ${agent.name} sur WhatsApp`}
                      >
                        <MessageSquare className="w-4 h-4 fill-white" />
                        <span>WhatsApp</span>
                      </a>
                    )}

                    <button
                      onClick={() => setContactAgentModal(agent)}
                      className="px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs flex items-center gap-1.5 cursor-pointer"
                    >
                      <MessageSquare className="w-4 h-4" /> Contacter
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Agencies Tab */}
      {activeTab === 'agencies' && (
        <div className="space-y-6">
          {/* Agency Onboarding Banner */}
          <div className="bg-gradient-to-r from-slate-900 via-emerald-950/40 to-slate-900 border border-emerald-500/30 rounded-3xl p-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 shadow-xl">
            <div className="flex items-center gap-3.5">
              <div className="p-3.5 bg-emerald-500/20 border border-emerald-500/40 rounded-2xl text-emerald-400 shrink-0">
                <Building2 className="w-8 h-8" />
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="font-black text-white text-base sm:text-lg">Vous dirigez une Agence ou un Cabinet Immobilier à Kinshasa ?</h3>
                  <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 text-[10px] font-black uppercase">
                    1er Mois Offert
                  </span>
                </div>
                <p className="text-xs text-slate-300 mt-1 max-w-2xl leading-relaxed">
                  Inscrivez votre cabinet (SARL/SAS/Ets), certifiez vos courtiers avec leurs documents officiels (RCCM & Passeport / Carte d'Électeur CENI) et recevez des leads qualifiés à Gombe, Ngaliema, Limete et partout en RDC.
                </p>
              </div>
            </div>

            <button
              onClick={() => setShowAgencyRegistrationModal(true)}
              className="w-full sm:w-auto px-6 py-3 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:opacity-95 text-slate-950 font-black text-xs transition-all shadow-lg shadow-emerald-500/25 flex items-center justify-center gap-2 shrink-0"
            >
              <Building2 className="w-4 h-4 text-slate-950" />
              <span>Inscrire mon Agence Immobilière</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {sortedAgencies.map((agency) => {
              const agencyListingsCount = getAgencyListingsCount(agency);
              const agencyPhone = isRealPhoneValue(agency.phone) ? String(agency.phone) : '';
              const agencyWhatsapp = isRealPhoneValue(agency.whatsapp)
                ? String(agency.whatsapp)
                : agencyPhone;
              const agencyCommunesList = parseStringArray(agency.communes);

              return (
                <div
                  key={agency.id}
                  className="bg-slate-900 border border-slate-800 rounded-3xl p-6 flex flex-col sm:flex-row gap-6 items-start relative group hover:border-slate-700 transition-all shadow-lg"
                >
                  <AvatarMedia
                    src={agency.logo || (agency as any).avatar}
                    name={agency.name}
                    alt={agency.name}
                    shape="rounded"
                    className="w-24 h-24 ring-1 ring-slate-700"
                    textClassName="text-xl font-extrabold"
                  />
                  <div className="space-y-2 text-xs flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 flex-wrap">
                        <button
                          type="button"
                          onClick={() => openAgencyDetail(agency)}
                          className="font-bold text-white hover:text-emerald-400 text-base text-left cursor-pointer transition-colors"
                        >
                          {agency.name}
                        </button>
                        {agency.isHidden && (
                          <span className="px-2 py-0.5 rounded-lg bg-rose-500/20 text-rose-300 border border-rose-500/30 text-[10px] font-bold flex items-center gap-1">
                            <EyeOff className="w-3 h-3" /> Masquée
                          </span>
                        )}
                        {(agency.isVerified || agency.verificationStatus === 'verified') && (
                          <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-400 text-[10px] font-bold">
                            Partenaire certifié
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {isAdmin && (
                          <button
                            type="button"
                            onClick={() => toggleAgencyVisibility(agency.id)}
                            className={`p-1.5 rounded-xl border text-xs font-bold transition-all flex items-center gap-1 ${
                              agency.isHidden
                                ? 'bg-rose-500/20 text-rose-300 border-rose-500/40 hover:bg-rose-500/30'
                                : 'bg-slate-800 text-slate-300 border-slate-700 hover:bg-slate-700'
                            }`}
                            title={agency.isHidden ? "Rendre cette agence visible au public" : "Masquer cette agence du public"}
                          >
                            {agency.isHidden ? <EyeOff className="w-3.5 h-3.5 text-rose-400" /> : <Eye className="w-3.5 h-3.5 text-slate-400" />}
                          </button>
                        )}

                        {user?.role === 'admin' && (
                          <button
                            onClick={() => {
                              requestConfirm({
                                title: "Suppression de l'agence",
                                message: `Voulez-vous vraiment supprimer définitivement l'agence "${agency.name}" ?`,
                                onConfirm: () => deleteAgency(agency.id)
                              });
                            }}
                            className="p-1.5 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 border border-rose-500/30 transition-all"
                            title="Supprimer cette agence"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    {(agency.address || agencyCommunesList.length > 0) && (
                      <p className="text-slate-400">
                        {agency.address || agencyCommunesList.join(', ')}
                      </p>
                    )}

                    {(agency.rccm || agency.nif || (agency as any).rccmOrNif) && (
                      <p className="text-[11px] font-mono text-emerald-400">
                        {agency.rccm || (agency as any).rccmOrNif ? `RCCM : ${agency.rccm || (agency as any).rccmOrNif}` : ''}
                        {agency.nif ? `${agency.rccm ? ' • ' : ''}NIF : ${agency.nif}` : ''}
                      </p>
                    )}

                    {agency.description && (
                      <p className="text-slate-300 leading-relaxed line-clamp-2">{agency.description}</p>
                    )}

                    <div className="pt-2 text-slate-400 flex flex-wrap items-center gap-2">
                      {agencyPhone && (
                        <a
                          href={`tel:${cleanPhoneNumberForTel(agencyPhone)}`}
                          target="_top"
                          className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-emerald-400 font-bold text-xs border border-slate-700 transition-colors flex items-center gap-1.5 cursor-pointer tabular-nums"
                        >
                          <Phone className="w-3.5 h-3.5 text-emerald-400" />
                          <span>{agencyPhone}</span>
                        </a>
                      )}
                      {agencyWhatsapp && (
                        <a
                          href={buildWhatsAppUrl(agencyWhatsapp, `Bonjour l'équipe ${agency.name}, je vous contacte depuis Kinimmo.`)}
                          target="_top"
                          className="px-3 py-1.5 rounded-xl bg-[#25D366] hover:bg-[#20ba5a] text-white font-bold text-xs transition-colors flex items-center gap-1.5 cursor-pointer"
                          title={`Contacter l'agence ${agency.name} sur WhatsApp`}
                        >
                          <MessageSquare className="w-3.5 h-3.5 fill-white" />
                          <span>WhatsApp</span>
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={() => openAgencyDetail(agency)}
                        className="px-3 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs cursor-pointer transition-colors"
                      >
                        Voir l’agence
                      </button>
                      <span className="text-xs text-slate-400 tabular-nums">
                        {agency.agentsCount ?? 0} agent{(agency.agentsCount ?? 0) > 1 ? 's' : ''}
                      </span>
                      <span className="px-2.5 py-1 rounded-xl bg-slate-800 text-slate-200 font-semibold border border-slate-700 text-xs tabular-nums">
                        <strong className="text-white">{agencyListingsCount}</strong> annonce{agencyListingsCount > 1 ? 's' : ''}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Contact Agent Modal */}
      {contactAgentModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-3xl w-full max-w-md p-6 relative shadow-2xl text-slate-100 space-y-4">
            <button
              onClick={() => setContactAgentModal(null)}
              className="absolute top-4 right-4 p-2 text-slate-400 hover:text-white rounded-xl hover:bg-slate-800"
            >
              ✕
            </button>

            <div className="flex items-center gap-3">
              <AvatarMedia
                src={contactAgentModal.avatar}
                name={contactAgentModal.name}
                alt={contactAgentModal.name}
                shape="rounded"
                className="w-12 h-12 ring-2 ring-emerald-500/40"
              />
              <div>
                <h4 className="font-bold text-white flex items-center gap-2 flex-wrap">
                  <span>{contactAgentModal.name}</span>
                  {evaluateAgentAvailability(
                    contactAgentModal.availabilitySchedule,
                    contactAgentModal.lastActiveAt
                  ).isAvailableNow && (
                    <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-[10px] font-bold">
                      Disponible maintenant
                    </span>
                  )}
                </h4>
                {contactAgentModal.title && (
                  <p className="text-xs text-emerald-400 font-medium">{contactAgentModal.title}</p>
                )}
                {isRealPhoneValue(contactAgentModal.phone) && (
                  <p className="text-[11px] text-slate-400 tabular-nums">{contactAgentModal.phone}</p>
                )}
              </div>
            </div>

            {/* Quick WhatsApp & Call Buttons */}
            {(isRealPhoneValue(contactAgentModal.whatsapp) || isRealPhoneValue(contactAgentModal.phone)) && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                {isRealPhoneValue(contactAgentModal.whatsapp || contactAgentModal.phone) && (
                  <a
                    href={buildWhatsAppUrl(
                      contactAgentModal.whatsapp || contactAgentModal.phone,
                      `Bonjour ${contactAgentModal.name}, je vous contacte depuis Kinimmo pour une recherche de propriété.`
                    )}
                    target="_top"
                    className="py-2.5 px-3 rounded-xl bg-[#25D366] hover:bg-[#20ba5a] text-white font-bold text-xs flex items-center justify-center gap-1.5 transition-all cursor-pointer"
                  >
                    <MessageSquare className="w-4 h-4 fill-white" />
                    <span>WhatsApp Direct</span>
                  </a>
                )}

                {isRealPhoneValue(contactAgentModal.phone) && (
                  <a
                    href={`tel:${cleanPhoneNumberForTel(contactAgentModal.phone)}`}
                    target="_top"
                    className="py-2.5 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-bold text-xs flex items-center justify-center gap-1.5 border border-slate-700 transition-all cursor-pointer tabular-nums"
                  >
                    <Phone className="w-4 h-4 text-emerald-400" />
                    <span>Appeler ({contactAgentModal.phone})</span>
                  </a>
                )}
              </div>
            )}

            {messageSent ? (
              <div className="p-4 rounded-xl bg-emerald-500/20 border border-emerald-500 text-emerald-400 text-center font-bold text-xs">
                ✓ Message transmis directement à {contactAgentModal.name} !
              </div>
            ) : (
              <form onSubmit={handleSendMessage} className="space-y-3 text-xs">
                <input
                  type="text"
                  required
                  placeholder="Votre nom complet"
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500"
                />
                <input
                  type="email"
                  required
                  placeholder="Votre e-mail"
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500"
                />
                <textarea
                  rows={4}
                  required
                  placeholder="Bonjour, je cherche une propriété à acheter/louer..."
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl p-3 text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500"
                />
                <button
                  type="submit"
                  className="w-full py-2.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 text-slate-950 font-bold text-xs hover:scale-[1.02] transition-transform"
                >
                  Envoyer le Message Direct
                </button>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Bottom Return to Home Bar */}
      {onReturnHome && (
        <div className="pt-6 border-t border-slate-800 flex flex-col sm:flex-row items-center justify-between gap-4">
          <button
            onClick={onReturnHome}
            className="w-full sm:w-auto px-6 py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs shadow-lg shadow-emerald-600/20 flex items-center justify-center gap-2 transition-all active:scale-95 cursor-pointer"
          >
            <Home className="w-4 h-4" />
            <span>← Retourner à la liste de toutes les annonces (Accueil)</span>
          </button>
          <span className="text-xs text-slate-400">
            Annuaire officiel des professionnels immobiliers certifiés à Kinshasa
          </span>
        </div>
      )}

      {/* Verification Details Modal (Agent specific or General) */}
      {(verificationModalAgent || showGeneralVerificationInfo) && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-md flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-slate-900 border border-slate-800 rounded-3xl w-full max-w-lg p-6 sm:p-7 relative shadow-2xl text-slate-100 space-y-6 animate-in fade-in zoom-in duration-200">
            <button
              onClick={() => {
                setVerificationModalAgent(null);
                setShowGeneralVerificationInfo(false);
              }}
              className="absolute top-4 right-4 p-2 text-slate-400 hover:text-white rounded-xl hover:bg-slate-800 transition-all"
            >
              <X className="w-5 h-5" />
            </button>

            {/* Header Badge & Title */}
            <div className="flex items-start gap-4">
              <div className="p-3 bg-emerald-500/10 border border-emerald-500/30 rounded-2xl text-emerald-400 shrink-0">
                <ShieldCheck className="w-8 h-8" />
              </div>
              <div className="space-y-1">
                <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 text-[10px] font-bold uppercase tracking-wider">
                  <BadgeCheck className="w-3 h-3" /> Certification Officielle
                </div>
                <h3 className="text-lg sm:text-xl font-bold text-white tracking-tight">
                  Processus de Vérification Immocraft
                </h3>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Notre protocole strict de contrôle pour garantir la sécurité et la transparence de vos transactions immobilières en RDC.
                </p>
              </div>
            </div>

            {/* Agent Context (if clicking specific agent) */}
            {verificationModalAgent && (
              <div className="bg-slate-950/80 border border-slate-800/80 rounded-2xl p-4 flex items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <AvatarMedia
                    src={verificationModalAgent.avatar}
                    name={verificationModalAgent.name}
                    alt={verificationModalAgent.name}
                    shape="rounded"
                    className="w-12 h-12 ring-2 ring-emerald-500/40"
                  />
                  <div>
                    <h4 className="font-bold text-white text-sm flex items-center gap-1.5">
                      {verificationModalAgent.name}
                      <ShieldCheck className="w-4 h-4 text-emerald-400 fill-emerald-500/20" />
                    </h4>
                    <p className="text-xs text-emerald-400 font-medium">{verificationModalAgent.title}</p>
                    <p className="text-[11px] text-slate-400">{verificationModalAgent.agencyName}</p>
                  </div>
                </div>
                <span className="px-2.5 py-1 rounded-xl bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 text-[10px] font-bold shrink-0">
                  Agréé & Validé
                </span>
              </div>
            )}

            {/* 4 Pillars of Verification */}
            <div className="space-y-3">
              <h4 className="text-xs font-bold text-slate-300 uppercase tracking-wider flex items-center gap-2">
                <Award className="w-4 h-4 text-emerald-400" /> Les 4 Étapes de Contrôle Qualité
              </h4>

              <div className="grid grid-cols-1 gap-2.5 text-xs">
                <div className="bg-slate-950 p-3.5 rounded-2xl border border-slate-800/80 flex items-start gap-3">
                  <div className="p-2 rounded-xl bg-slate-900 text-emerald-400 border border-slate-800 shrink-0">
                    <UserCheck className="w-4 h-4" />
                  </div>
                  <div>
                    <h5 className="font-bold text-white text-xs">1. Audit d'Identité Biométrique (Passeport ou Carte d'Électeur)</h5>
                    <p className="text-slate-400 text-[11px] mt-0.5 leading-relaxed">
                      Vérification manuelle des pièces d'identité officielles de la RD Congo (<strong>Passeport Biométrique</strong> ou <strong>Carte d'Électeur CENI</strong>) du gestionnaire ou de l'agent.
                    </p>
                  </div>
                </div>

                <div className="bg-slate-950 p-3.5 rounded-2xl border border-slate-800/80 flex items-start gap-3">
                  <div className="p-2 rounded-xl bg-slate-900 text-emerald-400 border border-slate-800 shrink-0">
                    <FileCheck className="w-4 h-4" />
                  </div>
                  <div>
                    <h5 className="font-bold text-white text-xs">2. Immatriculation Légal RDC (RCCM & NIF)</h5>
                    <p className="text-slate-400 text-[11px] mt-0.5 leading-relaxed">
                      Contrôle du Registre du Commerce et du Crédit Mobilier ainsi que du Numéro d'Identification Fiscale de l'agence.
                    </p>
                  </div>
                </div>

                <div className="bg-slate-950 p-3.5 rounded-2xl border border-slate-800/80 flex items-start gap-3">
                  <div className="p-2 rounded-xl bg-slate-900 text-emerald-400 border border-slate-800 shrink-0">
                    <Building2 className="w-4 h-4" />
                  </div>
                  <div>
                    <h5 className="font-bold text-white text-xs">3. Audit du Bureau Physique & Téléphones</h5>
                    <p className="text-slate-400 text-[11px] mt-0.5 leading-relaxed">
                      Validation de la localisation physique de l'agence à Kinshasa et vérification des lignes d'appel directes et WhatsApp.
                    </p>
                  </div>
                </div>

                <div className="bg-slate-950 p-3.5 rounded-2xl border border-slate-800/80 flex items-start gap-3">
                  <div className="p-2 rounded-xl bg-slate-900 text-emerald-400 border border-slate-800 shrink-0">
                    <Lock className="w-4 h-4" />
                  </div>
                  <div>
                    <h5 className="font-bold text-white text-xs">4. Signature de la Charte Anti-Fraude Immocraft</h5>
                    <p className="text-slate-400 text-[11px] mt-0.5 leading-relaxed">
                      Engagement légal sur la transparence des frais de commission, la conformité des contrats et l'interdiction des surcoûts cachés.
                    </p>
                  </div>
                </div>
              </div>
            </div>

            {/* Bottom guarantee footer */}
            <div className="p-3.5 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-300 text-xs flex items-center gap-3">
              <ShieldCheck className="w-5 h-5 text-emerald-400 shrink-0" />
              <p className="text-[11px] leading-relaxed">
                <strong>Sérénité Garantie :</strong> Toutes les annonces publiées par nos agents certifiés bénéficient du contrôle préalable des titres de propriété.
              </p>
            </div>

            <div className="pt-2 flex gap-3 justify-end">
              {verificationModalAgent && (
                <button
                  onClick={() => {
                    const target = verificationModalAgent;
                    setVerificationModalAgent(null);
                    setContactAgentModal(target);
                  }}
                  className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs transition-all flex items-center justify-center gap-2 shadow-lg shadow-emerald-500/20"
                >
                  <MessageSquare className="w-4 h-4" /> Contacter cet Agent
                </button>
              )}
              <button
                onClick={() => {
                  setVerificationModalAgent(null);
                  setShowGeneralVerificationInfo(false);
                }}
                className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-bold text-xs transition-all"
              >
                Fermer
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Agent Verification Submission Modal */}
      <AgentVerificationSubmitModal
        isOpen={showSubmitVerificationModal}
        onClose={() => setShowSubmitVerificationModal(false)}
      />

      {/* Agency Registration Modal */}
      <AgencyRegistrationModal
        isOpen={showAgencyRegistrationModal}
        onClose={() => setShowAgencyRegistrationModal(false)}
      />

      {/* Agency Public Detail Modal (page agence + équipe + horaires) */}
      {selectedAgencyModal && (() => {
        const detailAgency = selectedAgencyModal;
        const safeWebsite = sanitizeExternalUrl(detailAgency.website);
        const socials = normalizeSocialLinks(detailAgency.socialLinks);
        const openingSummary = formatScheduleSummary(detailAgency.openingHours);
        const communesList = parseStringArray(detailAgency.communes);
        const detailPhone = isRealPhoneValue(detailAgency.phone) ? String(detailAgency.phone) : '';
        const detailWhatsapp = isRealPhoneValue(detailAgency.whatsapp)
          ? String(detailAgency.whatsapp)
          : detailPhone;

        const fallbackTeam = combinedAgentsList.filter(
          (ag) =>
            ag.agencyId === detailAgency.id ||
            (ag.agencyName &&
              ag.agencyName.toLowerCase().trim() === detailAgency.name.toLowerCase().trim())
        );
        const teamAgents = agencyModalAgents && agencyModalAgents.length > 0 ? agencyModalAgents : fallbackTeam;

        return (
          <div
            className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto"
            onClick={() => setSelectedAgencyModal(null)}
          >
            <div
              className="bg-white border border-slate-200 rounded-3xl w-full max-w-3xl overflow-hidden shadow-2xl text-slate-900 my-6"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Cover image */}
              {isRealMediaUrl(detailAgency.coverImage) && (
                <div className="relative h-44 sm:h-52 w-full bg-slate-100">
                  <img
                    src={String(detailAgency.coverImage)}
                    alt={`Couverture ${detailAgency.name}`}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                </div>
              )}

              <div className="p-5 sm:p-6 space-y-6">
                <div className="flex items-start justify-between gap-4">
                  <div className="flex items-center gap-4 min-w-0">
                    <AvatarMedia
                      src={detailAgency.logo}
                      name={detailAgency.name}
                      alt={detailAgency.name}
                      shape="rounded"
                      className="w-16 h-16 border border-slate-200"
                      textClassName="text-lg font-extrabold"
                    />
                    <div className="min-w-0">
                      <h3 className="text-xl font-extrabold text-slate-900 truncate">
                        {detailAgency.name}
                      </h3>
                      {detailAgency.address && (
                        <p className="text-xs text-slate-600 mt-0.5 flex items-center gap-1">
                          <MapPin className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                          <span>{detailAgency.address}</span>
                        </p>
                      )}
                      {(detailAgency.rccm || detailAgency.nif) && (
                        <p className="text-[11px] font-mono text-slate-500 mt-1">
                          {detailAgency.rccm ? `RCCM : ${detailAgency.rccm}` : ''}
                          {detailAgency.rccm && detailAgency.nif ? ' • ' : ''}
                          {detailAgency.nif ? `NIF : ${detailAgency.nif}` : ''}
                        </p>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedAgencyModal(null)}
                    className="p-2 rounded-xl hover:bg-slate-100 text-slate-500 hover:text-slate-900 cursor-pointer shrink-0"
                    aria-label="Fermer"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                {detailAgency.description && (
                  <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-line">
                    {detailAgency.description}
                  </p>
                )}

                {communesList.length > 0 && (
                  <div className="space-y-1.5">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                      Communes desservies
                    </h4>
                    <div className="flex flex-wrap gap-1.5">
                      {communesList.map((c) => (
                        <span
                          key={c}
                          className="px-2.5 py-1 rounded-lg bg-slate-100 border border-slate-200 text-xs font-semibold text-slate-700"
                        >
                          {c}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {/* Coordonnées, site web, réseaux & horaires */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-2.5 text-xs">
                    <h4 className="font-bold text-slate-900">Contact & liens officiels</h4>
                    <div className="flex flex-wrap gap-2">
                      {detailPhone && (
                        <a
                          href={`tel:${cleanPhoneNumberForTel(detailPhone)}`}
                          target="_top"
                          className="px-3 py-2 rounded-xl bg-white border border-slate-300 text-slate-900 font-bold inline-flex items-center gap-1.5 tabular-nums"
                        >
                          <Phone className="w-3.5 h-3.5 text-emerald-600" />
                          <span>{detailPhone}</span>
                        </a>
                      )}
                      {detailWhatsapp && (
                        <a
                          href={buildWhatsAppUrl(
                            detailWhatsapp,
                            `Bonjour l'équipe ${detailAgency.name}, je vous contacte depuis Kinimmo.`
                          )}
                          target="_top"
                          className="px-3 py-2 rounded-xl bg-[#25D366] hover:bg-[#20ba5a] text-white font-bold inline-flex items-center gap-1.5"
                        >
                          <MessageSquare className="w-3.5 h-3.5" />
                          <span>WhatsApp</span>
                        </a>
                      )}
                    </div>
                    {detailAgency.email && (
                      <p className="text-slate-600 flex items-center gap-1.5">
                        <Mail className="w-3.5 h-3.5 text-slate-400" />
                        <span>{detailAgency.email}</span>
                      </p>
                    )}
                    {safeWebsite && (
                      <p className="flex items-center gap-1.5">
                        <Globe className="w-3.5 h-3.5 text-slate-400" />
                        <a
                          href={safeWebsite}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-[#1D4ED8] hover:underline font-semibold truncate"
                        >
                          {safeWebsite}
                        </a>
                      </p>
                    )}
                    {Object.entries(socials).length > 0 && (
                      <div className="flex flex-wrap gap-2 pt-1">
                        {Object.entries(socials).map(([net, url]) =>
                          url ? (
                            <a
                              key={net}
                              href={url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-slate-700 hover:border-[#1D4ED8] text-[11px] font-bold capitalize"
                            >
                              {net}
                            </a>
                          ) : null
                        )}
                      </div>
                    )}
                  </div>

                  <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-2 text-xs">
                    <h4 className="font-bold text-slate-900">Horaires d’ouverture (Kinshasa)</h4>
                    {openingSummary.length > 0 ? (
                      <ul className="space-y-1 text-slate-700 tabular-nums">
                        {openingSummary.map((line) => (
                          <li key={line}>{line}</li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-slate-500">Horaires non renseignés pour le moment.</p>
                    )}
                  </div>
                </div>

                {/* Équipe d'agents rattachés avec badge Disponible maintenant */}
                <div className="space-y-3 pt-2 border-t border-slate-100">
                  <div className="flex items-center justify-between">
                    <h4 className="text-sm font-bold text-slate-900">
                      Agents de l’agence ({teamAgents.length})
                    </h4>
                    {loadingAgencyDetail && (
                      <span className="text-xs text-slate-400">Actualisation...</span>
                    )}
                  </div>

                  {teamAgents.length === 0 ? (
                    <p className="text-xs text-slate-500">
                      Aucun agent rattaché affiché publiquement pour cette agence.
                    </p>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {teamAgents.map((teamAgent) => {
                        const teamAvail = evaluateAgentAvailability(
                          teamAgent.availabilitySchedule,
                          teamAgent.lastActiveAt
                        );
                        return (
                          <div
                            key={teamAgent.id}
                            className="p-3.5 rounded-2xl border border-slate-200 bg-white flex items-center justify-between gap-3"
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <AvatarMedia
                                src={teamAgent.avatar}
                                name={teamAgent.name}
                                shape="rounded"
                                className="w-11 h-11 border border-slate-200"
                              />
                              <div className="min-w-0">
                                <p className="text-xs font-bold text-slate-900 truncate">
                                  {teamAgent.name}
                                </p>
                                {teamAgent.title && (
                                  <p className="text-[11px] text-slate-500 truncate">
                                    {teamAgent.title}
                                  </p>
                                )}
                                {teamAvail.isAvailableNow && (
                                  <span className="inline-block mt-1 px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-700 text-[10px] font-bold">
                                    Disponible maintenant
                                  </span>
                                )}
                              </div>
                            </div>

                            <button
                              type="button"
                              onClick={() => {
                                setSelectedAgencyModal(null);
                                setContactAgentModal(teamAgent);
                              }}
                              className="px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold shrink-0 cursor-pointer"
                            >
                              Contacter
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
