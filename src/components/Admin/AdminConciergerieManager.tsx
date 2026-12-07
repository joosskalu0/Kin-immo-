import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Calendar,
  Check,
  CheckCircle2,
  CheckSquare,
  Clock,
  Compass,
  Edit3,
  Eye,
  FileText,
  History,
  MapPin,
  MessageCircle,
  MessageSquare,
  Phone,
  Plus,
  RefreshCw,
  Save,
  Search,
  Send,
  Sparkles,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import {
  ConciergeCanonicalStatus,
  ConciergeRequest,
  ConciergeTeamMember,
  PropertyVisit,
  PropertyVisitStatus,
} from '../../types';
import {
  CONCIERGE_P2_STATUSES,
  CONCIERGE_SERVICES_P2,
  KINSHASA_COMMUNES,
  getConciergeStatusMeta,
  normalizeConciergeStatusP2,
  normalizeServiceLabel,
} from '../../utils/conciergerieValidation';
import { findMatchingProperties } from '../../utils/propertyMatching';
import {
  ConciergeMatchCandidate,
  deletePropertyVisit,
  fetchConciergeMatches,
  fetchConciergeRequestDetail,
  fetchConciergeTeamMembers,
  fetchConciergerieRequests,
  fetchPropertyVisits,
  schedulePropertyVisit,
  sendConciergeProposals,
  sendStaffConciergeMessage,
  updateConciergeRequestFull,
  updateConciergeRequestStatus,
  updatePropertyVisitStatus,
} from '../../services/conciergerieApi';
import { useApp } from '../../context/AppContext';

export const AdminConciergerieManager: React.FC = () => {
  const { agents, properties } = useApp();

  const [activeTab, setActiveTab] = useState<'requests' | 'visits'>('requests');

  const [requests, setRequests] = useState<ConciergeRequest[]>([]);
  const [teamMembers, setTeamMembers] = useState<ConciergeTeamMember[]>([]);
  const [loadingRequests, setLoadingRequests] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Filtres P2
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | ConciergeCanonicalStatus>('all');
  const [serviceFilter, setServiceFilter] = useState<string>('all');
  const [communeFilter, setCommuneFilter] = useState<string>('all');
  const [agentFilter, setAgentFilter] = useState<string>('all');

  const [visits, setVisits] = useState<PropertyVisit[]>([]);
  const [loadingVisits, setLoadingVisits] = useState(true);

  const [actionNotification, setActionNotification] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const notify = (type: 'success' | 'error', message: string) => {
    setActionNotification({ type, message });
    setTimeout(() => setActionNotification(null), 4000);
  };

  // Modales P2
  const [viewingRequest, setViewingRequest] = useState<ConciergeRequest | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [staffMessage, setStaffMessage] = useState('');
  const [sendingStaffMessage, setSendingStaffMessage] = useState(false);

  const [editingRequest, setEditingRequest] = useState<ConciergeRequest | null>(null);
  const [editForm, setEditForm] = useState({
    full_name: '',
    phone: '',
    email: '',
    service_type: 'Recherche de bien sur mesure',
    project_type: 'Acheter',
    property_type: 'Villa',
    commune: 'Gombe',
    quartier: '',
    budget_min: 0,
    budget_max: 0,
    currency: 'USD',
    bedrooms: 0,
    bathrooms: 0,
    notes: '',
  });
  const [isSavingEdit, setIsSavingEdit] = useState(false);

  const [assigningRequest, setAssigningRequest] = useState<ConciergeRequest | null>(null);
  const [selectedAgentId, setSelectedAgentId] = useState<string>('');
  const [isSavingAssign, setIsSavingAssign] = useState(false);

  // Matching pré-scoré + Validation & Envoi au client
  const [matchingModalRequest, setMatchingModalRequest] = useState<ConciergeRequest | null>(null);
  const [matchCandidates, setMatchCandidates] = useState<ConciergeMatchCandidate[]>([]);
  const [loadingMatches, setLoadingMatches] = useState(false);
  const [selectedPropIds, setSelectedPropIds] = useState<string[]>([]);
  const [proposalTeamNote, setProposalTeamNote] = useState('');
  const [sendingProposals, setSendingProposals] = useState(false);

  const [isScheduleModalOpen, setIsScheduleModalOpen] = useState(false);
  const [scheduleForm, setScheduleForm] = useState({
    request_id: '',
    property_id: '',
    property_title: '',
    agent_id: '',
    visit_date: new Date().toISOString().split('T')[0],
    visit_time: '14:00',
    status: 'scheduled' as PropertyVisitStatus,
    notes: '',
  });
  const [scheduleError, setScheduleError] = useState<string | null>(null);
  const [isSavingVisit, setIsSavingVisit] = useState(false);

  const [statusChangingRequest, setStatusChangingRequest] = useState<ConciergeRequest | null>(null);

  const [notingRequest, setNotingRequest] = useState<ConciergeRequest | null>(null);
  const [noteContent, setNoteContent] = useState('');
  const [isSavingNote, setIsSavingNote] = useState(false);

  const loadAllData = async () => {
    setLoadingRequests(true);
    setLoadingVisits(true);
    setLoadError(null);
    try {
      const [reqData, visitData, memberData] = await Promise.all([
        fetchConciergerieRequests(),
        fetchPropertyVisits(),
        fetchConciergeTeamMembers(),
      ]);
      setRequests(reqData);
      setVisits(visitData);
      setTeamMembers(memberData);
    } catch (e: any) {
      const msg = e?.message || 'Impossible de charger les dossiers de conciergerie.';
      setLoadError(msg);
      notify('error', msg);
    } finally {
      setLoadingRequests(false);
      setLoadingVisits(false);
    }
  };

  useEffect(() => {
    loadAllData();
  }, []);

  // Fusion des membres d'équipe (Admin/Agent users + agents répertoire) sans doublons
  const assignableMembers = useMemo(() => {
    const map = new Map<string, { id: string; name: string; role: string; info: string }>();
    for (const m of teamMembers) {
      map.set(m.id, {
        id: m.id,
        name: m.name,
        role: m.role === 'admin' ? 'Admin' : 'Conseiller',
        info: m.phone || m.email || '',
      });
    }
    for (const a of agents) {
      const key = a.userId || a.id;
      if (!map.has(key)) {
        map.set(key, {
          id: key,
          name: a.name,
          role: 'Agent',
          info: a.phone || a.email || '',
        });
      }
    }
    return Array.from(map.values());
  }, [teamMembers, agents]);

  const kpiStats = useMemo(() => {
    const nouvelles = requests.filter((r) => normalizeConciergeStatusP2(r.status) === 'nouvelle').length;
    const enCours = requests.filter((r) => normalizeConciergeStatusP2(r.status) === 'en_cours').length;
    const propositions = requests.filter(
      (r) => normalizeConciergeStatusP2(r.status) === 'proposition_envoyee'
    ).length;
    const terminees = requests.filter((r) => normalizeConciergeStatusP2(r.status) === 'terminee').length;
    return {
      nouvelles,
      enCours,
      propositions,
      terminees,
      total: requests.length,
    };
  }, [requests]);

  const filteredRequests = useMemo(() => {
    return requests.filter((req) => {
      const currentStatus = normalizeConciergeStatusP2(req.status);
      if (statusFilter !== 'all' && currentStatus !== statusFilter) return false;

      if (serviceFilter !== 'all') {
        const svc = normalizeServiceLabel(req.service_type || req.services?.[0]);
        if (svc !== serviceFilter) return false;
      }

      if (communeFilter !== 'all') {
        const c = (req.commune || req.localisation?.commune || '').toLowerCase();
        if (c !== communeFilter.toLowerCase()) return false;
      }

      if (agentFilter !== 'all') {
        if (agentFilter === 'unassigned') {
          if (req.assigned_agent_id) return false;
        } else if (req.assigned_agent_id !== agentFilter) {
          return false;
        }
      }

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const clientName = (req.full_name || req.client?.nomComplet || '').toLowerCase();
        const clientPhone = (req.phone || req.client?.telephone || '').toLowerCase();
        const commune = (req.commune || req.localisation?.commune || '').toLowerCase();
        const ref = (req.reference || req.id || '').toLowerCase();
        const svc = (req.service_type || '').toLowerCase();
        return (
          clientName.includes(q) ||
          clientPhone.includes(q) ||
          commune.includes(q) ||
          ref.includes(q) ||
          svc.includes(q)
        );
      }

      return true;
    });
  }, [requests, statusFilter, serviceFilter, communeFilter, agentFilter, searchQuery]);

  // Action 1 : Ouvrir le dossier complet (propositions, messages, historique)
  const handleOpenView = async (req: ConciergeRequest) => {
    setViewingRequest(req);
    setStaffMessage('');
    setLoadingDetail(true);
    try {
      const res = await fetchConciergeRequestDetail(req.id);
      if (res.success && res.data) {
        setViewingRequest(res.data);
      }
    } finally {
      setLoadingDetail(false);
    }
  };

  const handleSendStaffMessage = async () => {
    if (!viewingRequest || !staffMessage.trim()) return;
    setSendingStaffMessage(true);
    try {
      const res = await sendStaffConciergeMessage(viewingRequest.id, staffMessage.trim());
      if (res.success && res.data) {
        setViewingRequest((prev) =>
          prev
            ? {
                ...prev,
                proposals: res.data!.proposals,
                messages: res.data!.messages,
                history: res.data!.history,
              }
            : prev
        );
        setStaffMessage('');
        notify('success', 'Message envoyé au client.');
      } else {
        notify('error', res.error || 'Échec de l’envoi du message.');
      }
    } finally {
      setSendingStaffMessage(false);
    }
  };

  // Action 2 : Modifier
  const handleOpenEdit = (req: ConciergeRequest) => {
    setEditingRequest(req);
    setEditForm({
      full_name: req.full_name || req.client?.nomComplet || '',
      phone: req.phone || req.client?.telephone || '',
      email: req.email || req.client?.email || '',
      service_type: normalizeServiceLabel(req.service_type || req.services?.[0]),
      project_type: req.project_type || req.projet || 'Acheter',
      property_type: req.property_type || req.typeBien || 'Villa',
      commune: req.commune || req.localisation?.commune || 'Gombe',
      quartier: req.quartier || req.localisation?.quartier || '',
      budget_min: req.budget_min ?? req.budget?.min ?? 0,
      budget_max: req.budget_max || req.budget?.max || 0,
      currency: req.currency || req.budget?.devise || 'USD',
      bedrooms: req.bedrooms ?? req.caracteristiques?.chambres ?? 0,
      bathrooms: req.bathrooms ?? req.caracteristiques?.sallesDeBain ?? 0,
      notes: req.description || req.notes || req.client?.message || '',
    });
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingRequest) return;
    setIsSavingEdit(true);
    try {
      const updatePayload: Partial<ConciergeRequest> = {
        full_name: editForm.full_name,
        phone: editForm.phone,
        email: editForm.email,
        service_type: editForm.service_type as any,
        project_type: editForm.project_type,
        property_type: editForm.property_type,
        commune: editForm.commune,
        quartier: editForm.quartier,
        budget_min: Number(editForm.budget_min) || 0,
        budget_max: Number(editForm.budget_max) || 0,
        currency: editForm.currency,
        bedrooms: Number(editForm.bedrooms) || 0,
        bathrooms: Number(editForm.bathrooms) || 0,
        description: editForm.notes,
        notes: editForm.notes,
      };
      const res = await updateConciergeRequestFull(editingRequest.id, updatePayload);
      if (!res.success) {
        notify('error', res.error || 'Erreur lors de la modification.');
        return;
      }
      setRequests((prev) =>
        prev.map((r) => (r.id === editingRequest.id ? { ...r, ...(res.data || updatePayload) } : r))
      );
      notify('success', 'Dossier mis à jour.');
      setEditingRequest(null);
    } finally {
      setIsSavingEdit(false);
    }
  };

  // Action 3 : Attribuer à un membre de l'équipe
  const handleOpenAssign = (req: ConciergeRequest) => {
    setAssigningRequest(req);
    setSelectedAgentId(req.assigned_agent_id || '');
  };

  const handleSaveAssign = async () => {
    if (!assigningRequest) return;
    setIsSavingAssign(true);
    try {
      const targetMember = assignableMembers.find((m) => m.id === selectedAgentId);
      const memberName = targetMember ? targetMember.name : null;

      const res = await updateConciergeRequestFull(assigningRequest.id, {
        assigned_agent_id: selectedAgentId || null,
        assigned_agent_name: memberName,
      });

      if (!res.success) {
        notify('error', res.error || 'Erreur lors de l’attribution.');
        return;
      }

      setRequests((prev) =>
        prev.map((r) =>
          r.id === assigningRequest.id
            ? {
                ...r,
                ...(res.data || {}),
                assigned_agent_id: res.data?.assigned_agent_id ?? (selectedAgentId || null),
                assigned_agent_name: res.data?.assigned_agent_name ?? memberName,
              }
            : r
        )
      );

      notify(
        'success',
        selectedAgentId ? `Dossier attribué à ${memberName}.` : 'Attribution retirée.'
      );
      setAssigningRequest(null);
    } finally {
      setIsSavingAssign(false);
    }
  };

  // Action 4 : Correspondance de biens (Pré-scoring + Validation équipe & Envoi client)
  const handleOpenMatching = async (req: ConciergeRequest) => {
    setMatchingModalRequest(req);
    setLoadingMatches(true);
    setSelectedPropIds([]);
    setProposalTeamNote('');
    try {
      const serverRes = await fetchConciergeMatches(req.id);
      if (serverRes.success && serverRes.data.length > 0) {
        setMatchCandidates(serverRes.data);
      } else {
        const localFallback = findMatchingProperties(
          req,
          Array.isArray(properties) ? properties : [],
          { minScore: 15, limit: 20 }
        );
        setMatchCandidates(localFallback);
      }
    } finally {
      setLoadingMatches(false);
    }
  };

  const togglePropSelection = (propId: string) => {
    setSelectedPropIds((prev) =>
      prev.includes(propId) ? prev.filter((id) => id !== propId) : [...prev, propId]
    );
  };

  const handleSendSelectedProposals = async () => {
    if (!matchingModalRequest || selectedPropIds.length === 0) return;
    setSendingProposals(true);
    try {
      const payloadItems = selectedPropIds.map((pid) => {
        const candidate = matchCandidates.find((m) => m.property.id === pid);
        return {
          propertyId: pid,
          score: candidate?.score || 0,
          reasons: candidate?.breakdown?.reasons || [],
        };
      });

      const res = await sendConciergeProposals(matchingModalRequest.id, {
        proposals: payloadItems,
        teamNote: proposalTeamNote.trim() || undefined,
      });

      if (!res.success) {
        notify('error', res.error || 'Impossible d’envoyer la proposition au client.');
        return;
      }

      setRequests((prev) =>
        prev.map((r) =>
          r.id === matchingModalRequest.id
            ? {
                ...r,
                status: (res.status as any) || 'proposition_envoyee',
                proposals: res.data?.proposals || r.proposals,
                proposals_summary: res.data?.proposals
                  ? {
                      total: res.data.proposals.length,
                      pending: res.data.proposals.filter((p) => p.client_status === 'pending').length,
                      accepted: res.data.proposals.filter((p) => p.client_status === 'accepted').length,
                      rejected: res.data.proposals.filter((p) => p.client_status === 'rejected').length,
                    }
                  : r.proposals_summary,
              }
            : r
        )
      );

      notify('success', res.message || `${payloadItems.length} bien(s) envoyé(s) au client.`);
      setMatchingModalRequest(null);
    } finally {
      setSendingProposals(false);
    }
  };

  // Action 5 : Programmer une visite
  const handleOpenSchedule = (req: ConciergeRequest, defaultProperty?: any) => {
    setScheduleForm({
      request_id: req.id,
      property_id: defaultProperty?.id || '',
      property_title:
        defaultProperty?.title ||
        `${req.property_type || req.typeBien || 'Bien'} à ${req.commune || 'Kinshasa'}`,
      agent_id: req.assigned_agent_id || assignableMembers[0]?.id || '',
      visit_date: new Date(Date.now() + 86400000).toISOString().split('T')[0],
      visit_time: '14:00',
      status: 'scheduled',
      notes: `Visite pour ${req.full_name || req.client?.nomComplet} (${req.phone})`,
    });
    setScheduleError(null);
    setIsScheduleModalOpen(true);
  };

  const handleSaveScheduleVisit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!scheduleForm.visit_date) {
      setScheduleError('Veuillez indiquer une date.');
      return;
    }
    setIsSavingVisit(true);
    setScheduleError(null);
    try {
      const selectedReq = requests.find((r) => r.id === scheduleForm.request_id);
      const selectedMember = assignableMembers.find((m) => m.id === scheduleForm.agent_id);
      const res = await schedulePropertyVisit({
        request_id: scheduleForm.request_id,
        property_id: scheduleForm.property_id || null,
        property_title: scheduleForm.property_title || null,
        agent_id: scheduleForm.agent_id || null,
        agent_name: selectedMember ? selectedMember.name : null,
        client_name: selectedReq ? selectedReq.full_name || selectedReq.client?.nomComplet : null,
        visit_date: scheduleForm.visit_date,
        visit_time: scheduleForm.visit_time || null,
        status: scheduleForm.status,
        notes: scheduleForm.notes || null,
      });

      if (res.success && res.data) {
        setVisits((prev) => [res.data!, ...prev.filter((v) => v.id !== res.data!.id)]);
        notify('success', 'Visite enregistrée.');
        setIsScheduleModalOpen(false);
      } else {
        setScheduleError(res.error || 'Impossible de programmer la visite.');
      }
    } finally {
      setIsSavingVisit(false);
    }
  };

  // Action 6 : Modifier le statut (5 statuts canoniques P2)
  const handleUpdateStatus = async (id: string, newStatus: ConciergeCanonicalStatus) => {
    const ok = await updateConciergeRequestStatus(id, newStatus);
    if (!ok) {
      notify('error', 'Impossible de mettre à jour le statut.');
      return;
    }
    setRequests((prev) =>
      prev.map((r) => (r.id === id ? { ...r, status: newStatus, updated_at: new Date().toISOString() } : r))
    );
    if (viewingRequest?.id === id) {
      const refreshed = await fetchConciergeRequestDetail(id);
      if (refreshed.success && refreshed.data) setViewingRequest(refreshed.data);
    }
    notify('success', `Statut mis à jour : ${getConciergeStatusMeta(newStatus).label}`);
    setStatusChangingRequest(null);
  };

  // Action 7 : Note administrative interne
  const handleOpenAddNote = (req: ConciergeRequest) => {
    setNotingRequest(req);
    setNoteContent(req.notesAdmin || (req as any).notes_admin || '');
  };

  const handleSaveNote = async () => {
    if (!notingRequest) return;
    setIsSavingNote(true);
    try {
      const ok = await updateConciergeRequestStatus(notingRequest.id, undefined, noteContent);
      if (!ok) {
        notify('error', 'Erreur lors de l’enregistrement de la note.');
        return;
      }
      setRequests((prev) =>
        prev.map((r) => (r.id === notingRequest.id ? { ...r, notesAdmin: noteContent } : r))
      );
      notify('success', 'Note interne enregistrée.');
      setNotingRequest(null);
    } finally {
      setIsSavingNote(false);
    }
  };

  return (
    <div className="space-y-6">
      {actionNotification && (
        <div className="fixed top-6 right-6 z-50 animate-in fade-in slide-in-from-top-3 duration-200">
          <div
            className={`px-4 py-3 rounded-2xl shadow-xl border flex items-center gap-2.5 text-xs font-bold ${
              actionNotification.type === 'success'
                ? 'bg-emerald-950/95 text-emerald-300 border-emerald-700/80'
                : 'bg-rose-950/95 text-rose-300 border-rose-700/80'
            }`}
          >
            {actionNotification.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
            )}
            <span>{actionNotification.message}</span>
          </div>
        </div>
      )}

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-800">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-emerald-500/10 text-emerald-400 flex items-center justify-center">
            <Compass className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-xl font-black text-white uppercase tracking-tight">
              Conciergerie Kinimmo
            </h2>
            <p className="text-xs text-slate-400">
              Suivi des dossiers, attribution d’équipe & propositions de biens pré-scorées
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={loadAllData}
            disabled={loadingRequests}
            className="p-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-300 hover:text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingRequests ? 'animate-spin text-emerald-400' : ''}`} />
            <span className="hidden sm:inline">Actualiser</span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (requests.length > 0) handleOpenSchedule(requests[0]);
              else setIsScheduleModalOpen(true);
            }}
            className="px-3.5 py-2.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white font-bold text-xs flex items-center gap-2 cursor-pointer"
          >
            <Calendar className="w-3.5 h-3.5" />
            <span>Programmer une visite</span>
          </button>
        </div>
      </div>

      {/* 4 KPI P2 */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <button
          type="button"
          onClick={() => setStatusFilter(statusFilter === 'nouvelle' ? 'all' : 'nouvelle')}
          className={`p-4 rounded-2xl border text-left transition-all cursor-pointer ${
            statusFilter === 'nouvelle'
              ? 'bg-amber-500 text-slate-950 border-amber-400'
              : 'bg-slate-900 border-slate-800 hover:border-amber-500/50 text-white'
          }`}
        >
          <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider">
            <span>Nouvelles</span>
            <Clock className="w-4 h-4" />
          </div>
          <div className="text-3xl font-black mt-2 tabular-nums">{kpiStats.nouvelles}</div>
          <div className="text-[11px] opacity-75 mt-1">À attribuer ou traiter</div>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter(statusFilter === 'en_cours' ? 'all' : 'en_cours')}
          className={`p-4 rounded-2xl border text-left transition-all cursor-pointer ${
            statusFilter === 'en_cours'
              ? 'bg-blue-600 text-white border-blue-400'
              : 'bg-slate-900 border-slate-800 hover:border-blue-500/50 text-white'
          }`}
        >
          <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider">
            <span>En cours</span>
            <Search className="w-4 h-4" />
          </div>
          <div className="text-3xl font-black mt-2 tabular-nums">{kpiStats.enCours}</div>
          <div className="text-[11px] opacity-75 mt-1">Analyse en cours</div>
        </button>

        <button
          type="button"
          onClick={() =>
            setStatusFilter(statusFilter === 'proposition_envoyee' ? 'all' : 'proposition_envoyee')
          }
          className={`p-4 rounded-2xl border text-left transition-all cursor-pointer ${
            statusFilter === 'proposition_envoyee'
              ? 'bg-indigo-600 text-white border-indigo-400'
              : 'bg-slate-900 border-slate-800 hover:border-indigo-500/50 text-white'
          }`}
        >
          <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider">
            <span>Propositions envoyées</span>
            <Sparkles className="w-4 h-4" />
          </div>
          <div className="text-3xl font-black mt-2 tabular-nums">{kpiStats.propositions}</div>
          <div className="text-[11px] opacity-75 mt-1">En attente de validation client</div>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter(statusFilter === 'terminee' ? 'all' : 'terminee')}
          className={`p-4 rounded-2xl border text-left transition-all cursor-pointer ${
            statusFilter === 'terminee'
              ? 'bg-emerald-600 text-white border-emerald-400'
              : 'bg-slate-900 border-slate-800 hover:border-emerald-500/50 text-white'
          }`}
        >
          <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider">
            <span>Terminées</span>
            <CheckCircle2 className="w-4 h-4" />
          </div>
          <div className="text-3xl font-black mt-2 tabular-nums">{kpiStats.terminees}</div>
          <div className="text-[11px] opacity-75 mt-1">Dossiers clôturés</div>
        </button>
      </div>

      {/* Sous-onglets */}
      <div className="flex items-center gap-2 border-b border-slate-800 pb-2">
        <button
          type="button"
          onClick={() => setActiveTab('requests')}
          className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 cursor-pointer ${
            activeTab === 'requests'
              ? 'bg-emerald-600 text-white'
              : 'text-slate-400 hover:text-white hover:bg-slate-800'
          }`}
        >
          <Compass className="w-3.5 h-3.5" />
          <span>Dossiers ({filteredRequests.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('visits')}
          className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 cursor-pointer ${
            activeTab === 'visits'
              ? 'bg-cyan-600 text-white'
              : 'text-slate-400 hover:text-white hover:bg-slate-800'
          }`}
        >
          <Calendar className="w-3.5 h-3.5" />
          <span>Visites ({visits.length})</span>
        </button>
      </div>

      {activeTab === 'requests' && (
        <div className="space-y-4">
          {loadError && (
            <div className="p-4 rounded-2xl bg-rose-950/60 border border-rose-700/70 text-rose-200 text-xs flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
                <span>{loadError}</span>
              </div>
              <button
                type="button"
                onClick={loadAllData}
                className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-bold cursor-pointer shrink-0"
              >
                Réessayer
              </button>
            </div>
          )}

          {/* Barre de filtres complète P2 */}
          <div className="p-3.5 rounded-2xl bg-slate-900 border border-slate-800 flex flex-wrap items-center gap-2.5 text-xs">
            <div className="flex items-center gap-2 flex-1 min-w-[200px] bg-slate-950 px-3 py-2 rounded-xl border border-slate-800">
              <Search className="w-4 h-4 text-slate-400 shrink-0" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Rechercher référence, client, téléphone, commune..."
                className="w-full bg-transparent text-white placeholder-slate-500 focus:outline-none text-xs"
              />
            </div>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as any)}
              className="px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-slate-200 font-semibold"
            >
              <option value="all">Tous statuts ({requests.length})</option>
              {CONCIERGE_P2_STATUSES.map((s) => (
                <option key={s.key} value={s.key}>
                  {s.label}
                </option>
              ))}
            </select>

            <select
              value={serviceFilter}
              onChange={(e) => setServiceFilter(e.target.value)}
              className="px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-slate-200 font-semibold max-w-[210px]"
            >
              <option value="all">Tous les services</option>
              {CONCIERGE_SERVICES_P2.map((svc) => (
                <option key={svc.id} value={svc.label}>
                  {svc.shortLabel}
                </option>
              ))}
            </select>

            <select
              value={communeFilter}
              onChange={(e) => setCommuneFilter(e.target.value)}
              className="px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-slate-200 font-semibold"
            >
              <option value="all">Toutes communes</option>
              {KINSHASA_COMMUNES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>

            <select
              value={agentFilter}
              onChange={(e) => setAgentFilter(e.target.value)}
              className="px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-slate-200 font-semibold"
            >
              <option value="all">Toute l’équipe</option>
              <option value="unassigned">Non attribué</option>
              {assignableMembers.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>

            {(statusFilter !== 'all' ||
              serviceFilter !== 'all' ||
              communeFilter !== 'all' ||
              agentFilter !== 'all' ||
              searchQuery) && (
              <button
                type="button"
                onClick={() => {
                  setStatusFilter('all');
                  setServiceFilter('all');
                  setCommuneFilter('all');
                  setAgentFilter('all');
                  setSearchQuery('');
                }}
                className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-semibold cursor-pointer"
              >
                Réinitialiser
              </button>
            )}
          </div>

          {loadingRequests ? (
            <div className="p-12 text-center text-slate-400 space-y-2 bg-slate-900 rounded-3xl border border-slate-800">
              <div className="w-8 h-8 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin mx-auto" />
              <p className="text-xs">Chargement des dossiers de conciergerie...</p>
            </div>
          ) : filteredRequests.length === 0 ? (
            <div className="p-12 rounded-3xl bg-slate-900 border border-slate-800 text-center space-y-3">
              <Compass className="w-10 h-10 text-slate-600 mx-auto" />
              <h3 className="text-sm font-bold text-white">Aucun dossier trouvé</h3>
              <p className="text-xs text-slate-400">
                Ajustez vos filtres ou actualisez pour consulter les demandes entrantes.
              </p>
            </div>
          ) : (
            <div className="bg-slate-900 border border-slate-800 rounded-3xl overflow-hidden shadow-xl">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-950/80 text-slate-400 font-bold uppercase tracking-wider text-[10px] border-b border-slate-800">
                      <th className="py-3.5 px-3">Suivi</th>
                      <th className="py-3.5 px-3">Client</th>
                      <th className="py-3.5 px-3">Service</th>
                      <th className="py-3.5 px-3">Commune</th>
                      <th className="py-3.5 px-3">Budget</th>
                      <th className="py-3.5 px-3">Propositions</th>
                      <th className="py-3.5 px-3">Responsable</th>
                      <th className="py-3.5 px-3">Statut</th>
                      <th className="py-3.5 px-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/80">
                    {filteredRequests.map((req) => {
                      const statusMeta = getConciergeStatusMeta(req.status);
                      const clientName = req.full_name || req.client?.nomComplet || 'Client';
                      const clientPhone = req.phone || req.client?.telephone || '';
                      const rawPhone = clientPhone.replace(/[^0-9]/g, '');
                      const serviceLabel = normalizeServiceLabel(req.service_type || req.services?.[0]);
                      const commune = req.commune || req.localisation?.commune || 'Kinshasa';
                      const maxBudget = req.budget_max || req.budget?.max || 0;
                      const currency = req.currency || req.budget?.devise || 'USD';
                      const assignedMember = assignableMembers.find((m) => m.id === req.assigned_agent_id);
                      const summary = req.proposals_summary;

                      return (
                        <tr key={req.id} className="hover:bg-slate-800/40 transition-colors">
                          <td className="py-3 px-3 align-middle whitespace-nowrap">
                            <div className="font-mono font-bold text-emerald-400 text-[11px]">
                              {req.reference || req.id.slice(-6)}
                            </div>
                            <div className="text-[10px] text-slate-500 tabular-nums">
                              {new Date(req.created_at || Date.now()).toLocaleDateString('fr-FR')}
                            </div>
                          </td>

                          <td className="py-3 px-3 align-middle">
                            <div className="font-bold text-white whitespace-nowrap">{clientName}</div>
                            <div className="flex items-center gap-2 text-[11px] text-slate-400 mt-0.5">
                              {clientPhone && (
                                <a href={`tel:${clientPhone}`} className="hover:text-emerald-400 tabular-nums">
                                  {clientPhone}
                                </a>
                              )}
                              {rawPhone && (
                                <a
                                  href={`https://wa.me/${rawPhone}`}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="text-emerald-400 hover:text-emerald-300"
                                  title="WhatsApp"
                                >
                                  <MessageCircle className="w-3.5 h-3.5" />
                                </a>
                              )}
                            </div>
                          </td>

                          <td className="py-3 px-3 align-middle text-slate-200 max-w-[180px]">
                            <div className="font-semibold truncate" title={serviceLabel}>
                              {serviceLabel}
                            </div>
                            {req.property_type && req.property_type !== 'Autre' && (
                              <div className="text-[10px] text-slate-500">
                                {req.project_type} · {req.property_type}
                              </div>
                            )}
                          </td>

                          <td className="py-3 px-3 align-middle whitespace-nowrap text-slate-200">
                            <span className="inline-flex items-center gap-1">
                              <MapPin className="w-3 h-3 text-emerald-400" />
                              {commune}
                            </span>
                          </td>

                          <td className="py-3 px-3 align-middle whitespace-nowrap font-mono font-bold text-slate-200 tabular-nums">
                            {maxBudget > 0 ? `${Number(maxBudget).toLocaleString('fr-FR')} ${currency}` : '-'}
                          </td>

                          <td className="py-3 px-3 align-middle whitespace-nowrap text-[11px]">
                            {summary && summary.total > 0 ? (
                              <div className="text-slate-300 tabular-nums">
                                <span>{summary.total} envoyée{summary.total > 1 ? 's' : ''}</span>
                                {summary.accepted > 0 && (
                                  <span className="text-emerald-400 font-bold ml-1.5">
                                    · {summary.accepted} acceptée{summary.accepted > 1 ? 's' : ''}
                                  </span>
                                )}
                                {summary.rejected > 0 && (
                                  <span className="text-rose-400 ml-1.5">
                                    · {summary.rejected} refusée{summary.rejected > 1 ? 's' : ''}
                                  </span>
                                )}
                              </div>
                            ) : (
                              <span className="text-slate-500">Aucune</span>
                            )}
                          </td>

                          <td className="py-3 px-3 align-middle whitespace-nowrap">
                            {assignedMember || req.assigned_agent_name ? (
                              <button
                                type="button"
                                onClick={() => handleOpenAssign(req)}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-950 border border-slate-800 hover:border-emerald-500 text-slate-200 text-[11px] cursor-pointer"
                              >
                                <UserCheck className="w-3 h-3 text-emerald-400" />
                                <span>{assignedMember?.name || req.assigned_agent_name}</span>
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleOpenAssign(req)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-500/10 hover:bg-amber-500/20 text-amber-400 border border-amber-500/30 text-[10px] font-bold cursor-pointer"
                              >
                                <Plus className="w-3 h-3" />
                                <span>Attribuer</span>
                              </button>
                            )}
                          </td>

                          <td className="py-3 px-3 align-middle whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => setStatusChangingRequest(req)}
                              className={`px-2.5 py-1 rounded-lg text-[10px] font-bold border cursor-pointer ${statusMeta.darkBadgeClass}`}
                            >
                              {statusMeta.label}
                            </button>
                          </td>

                          <td className="py-3 px-3 align-middle text-right whitespace-nowrap">
                            <div className="flex items-center justify-end gap-1">
                              <button
                                type="button"
                                onClick={() => handleOpenView(req)}
                                className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
                                title="Dossier, historique & messages"
                              >
                                <Eye className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleOpenMatching(req)}
                                className="p-1.5 rounded-lg bg-purple-600/20 hover:bg-purple-600/30 text-purple-300 cursor-pointer"
                                title="Pré-scorer et proposer des biens"
                              >
                                <Sparkles className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleOpenAssign(req)}
                                className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-amber-400 cursor-pointer"
                                title="Attribuer à un membre"
                              >
                                <UserCheck className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleOpenEdit(req)}
                                className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-blue-400 cursor-pointer"
                                title="Modifier"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleOpenSchedule(req)}
                                className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-cyan-400 cursor-pointer"
                                title="Programmer visite"
                              >
                                <Calendar className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleOpenAddNote(req)}
                                className={`p-1.5 rounded-lg cursor-pointer ${
                                  req.notesAdmin
                                    ? 'bg-emerald-500/20 text-emerald-300'
                                    : 'bg-slate-800 hover:bg-slate-700 text-slate-300'
                                }`}
                                title="Note interne"
                              >
                                <FileText className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {activeTab === 'visits' && (
        <div className="space-y-4">
          {loadingVisits ? (
            <div className="p-12 text-center text-slate-400 bg-slate-900 rounded-3xl border border-slate-800">
              <div className="w-8 h-8 border-2 border-cyan-500 border-t-transparent rounded-full animate-spin mx-auto" />
            </div>
          ) : visits.length === 0 ? (
            <div className="p-12 rounded-3xl bg-slate-900 border border-slate-800 text-center space-y-2">
              <Calendar className="w-10 h-10 text-slate-600 mx-auto" />
              <h4 className="text-sm font-bold text-white">Aucune visite programmée</h4>
            </div>
          ) : (
            <div className="bg-slate-900 border border-slate-800 rounded-3xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-950/80 text-slate-400 font-bold uppercase text-[10px] border-b border-slate-800">
                      <th className="py-3 px-3">Date & Heure</th>
                      <th className="py-3 px-3">Client</th>
                      <th className="py-3 px-3">Bien</th>
                      <th className="py-3 px-3">Conseiller</th>
                      <th className="py-3 px-3">Statut</th>
                      <th className="py-3 px-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/80">
                    {visits.map((v) => (
                      <tr key={v.id} className="hover:bg-slate-800/40">
                        <td className="py-3 px-3 font-mono text-cyan-400 tabular-nums">
                          {String(v.visit_date || '').slice(0, 10)} {v.visit_time || ''}
                        </td>
                        <td className="py-3 px-3 text-white font-bold">{v.client_name || 'Client'}</td>
                        <td className="py-3 px-3 text-slate-300">{v.property_title || '-'}</td>
                        <td className="py-3 px-3 text-slate-300">{v.agent_name || '-'}</td>
                        <td className="py-3 px-3">{v.status}</td>
                        <td className="py-3 px-3 text-right">
                          <div className="flex items-center justify-end gap-1">
                            {v.status !== 'completed' && (
                              <button
                                type="button"
                                onClick={async () => {
                                  if (await updatePropertyVisitStatus(v.id, 'completed')) {
                                    setVisits((prev) =>
                                      prev.map((item) =>
                                        item.id === v.id ? { ...item, status: 'completed' } : item
                                      )
                                    );
                                  }
                                }}
                                className="px-2 py-1 rounded bg-emerald-600/20 text-emerald-400 text-[10px] font-bold cursor-pointer"
                              >
                                Clôturer
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={async () => {
                                if (await deletePropertyVisit(v.id)) {
                                  setVisits((prev) => prev.filter((item) => item.id !== v.id));
                                }
                              }}
                              className="p-1 text-slate-400 hover:text-rose-400 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* MODALE DOSSIER COMPLET (Propositions, Messages, Historique) */}
      {viewingRequest && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/85 backdrop-blur-sm">
          <div className="bg-slate-900 border border-slate-800 rounded-3xl max-w-3xl w-full max-h-[90vh] overflow-y-auto p-6 space-y-5 text-xs text-slate-200 shadow-2xl">
            <div className="flex items-start justify-between pb-3.5 border-b border-slate-800">
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-mono font-bold text-emerald-400">
                    {viewingRequest.reference}
                  </span>
                  <span
                    className={`px-2.5 py-0.5 rounded-md border text-[10px] font-bold ${
                      getConciergeStatusMeta(viewingRequest.status).darkBadgeClass
                    }`}
                  >
                    {getConciergeStatusMeta(viewingRequest.status).label}
                  </span>
                </div>
                <h3 className="text-base font-black text-white mt-1">
                  {viewingRequest.full_name} · {normalizeServiceLabel(viewingRequest.service_type)}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setViewingRequest(null)}
                className="p-1.5 rounded-xl bg-slate-800 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {loadingDetail ? (
              <div className="py-8 text-center text-slate-400">Chargement complet du dossier...</div>
            ) : (
              <>
                {/* Infos client + besoin */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-slate-950/70 border border-slate-800 rounded-2xl p-4">
                  <div>
                    <span className="text-[10px] text-slate-500 block">Téléphone</span>
                    <strong className="text-white tabular-nums">{viewingRequest.phone}</strong>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-500 block">Commune</span>
                    <strong className="text-white">{viewingRequest.commune}</strong>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-500 block">Budget</span>
                    <strong className="text-emerald-400 tabular-nums">
                      {Number(viewingRequest.budget_max || 0).toLocaleString('fr-FR')}{' '}
                      {viewingRequest.currency}
                    </strong>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-500 block">Responsable</span>
                    <strong className="text-white">
                      {viewingRequest.assigned_agent_name || 'Non attribué'}
                    </strong>
                  </div>
                  <div className="col-span-2 sm:col-span-4 pt-2 border-t border-slate-800/70">
                    <span className="text-[10px] text-slate-500 block">Description</span>
                    <p className="text-slate-300 mt-0.5">
                      {viewingRequest.description || viewingRequest.notes || '-'}
                    </p>
                  </div>
                </div>

                {/* Propositions envoyées & réponses client */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <h4 className="font-bold text-white flex items-center gap-1.5">
                      <Sparkles className="w-4 h-4 text-purple-400" />
                      <span>Biens proposés ({viewingRequest.proposals?.length || 0})</span>
                    </h4>
                    <button
                      type="button"
                      onClick={() => {
                        const target = viewingRequest;
                        setViewingRequest(null);
                        handleOpenMatching(target);
                      }}
                      className="px-3 py-1.5 rounded-xl bg-purple-600 hover:bg-purple-500 text-white font-bold text-[11px] cursor-pointer"
                    >
                      + Sélectionner / Proposer des biens
                    </button>
                  </div>

                  {!viewingRequest.proposals || viewingRequest.proposals.length === 0 ? (
                    <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 text-slate-400 text-center">
                      Aucune proposition envoyée pour l’instant.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {viewingRequest.proposals.map((p) => (
                        <div
                          key={p.id || p.property_id}
                          className="p-3 rounded-xl bg-slate-950 border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                        >
                          <div>
                            <div className="font-bold text-white">
                              {p.property?.title || p.property_id}{' '}
                              <span className="text-purple-300 font-mono ml-1">({p.match_score}%)</span>
                            </div>
                            <div className="text-[11px] text-slate-400">
                              {p.property?.commune} ·{' '}
                              {Number(p.property?.price || 0).toLocaleString('fr-FR')}{' '}
                              {p.property?.currency || 'USD'}
                            </div>
                            {p.client_comment && (
                              <div className="text-[11px] text-amber-300 mt-1">
                                Commentaire client : « {p.client_comment} »
                              </div>
                            )}
                          </div>
                          <span
                            className={`px-2.5 py-1 rounded-md text-[10px] font-bold border self-start sm:self-center ${
                              p.client_status === 'accepted'
                                ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                                : p.client_status === 'rejected'
                                ? 'bg-rose-500/20 text-rose-300 border-rose-500/40'
                                : 'bg-slate-800 text-slate-300 border-slate-700'
                            }`}
                          >
                            {p.client_status === 'accepted'
                              ? 'Accepté par client'
                              : p.client_status === 'rejected'
                              ? 'Refusé par client'
                              : 'En attente client'}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Messagerie & Historique */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="bg-slate-950/70 border border-slate-800 rounded-2xl p-4 space-y-3">
                    <h4 className="font-bold text-white flex items-center gap-1.5">
                      <MessageSquare className="w-4 h-4 text-blue-400" />
                      <span>Messages</span>
                    </h4>
                    <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                      {!viewingRequest.messages || viewingRequest.messages.length === 0 ? (
                        <p className="text-slate-500 text-[11px]">Aucun message échangé.</p>
                      ) : (
                        viewingRequest.messages.map((m) => (
                          <div
                            key={m.id}
                            className={`p-2.5 rounded-xl border text-[11px] ${
                              m.sender_role === 'client'
                                ? 'bg-slate-900 border-slate-700'
                                : 'bg-blue-950/50 border-blue-800/60'
                            }`}
                          >
                            <div className="flex justify-between text-[10px] text-slate-400 mb-0.5">
                              <strong className="text-slate-200">{m.sender_name}</strong>
                              <span className="tabular-nums">
                                {new Date(m.created_at).toLocaleDateString('fr-FR')}
                              </span>
                            </div>
                            <p className="text-slate-200">{m.message}</p>
                          </div>
                        ))
                      )}
                    </div>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={staffMessage}
                        onChange={(e) => setStaffMessage(e.target.value)}
                        placeholder="Répondre au client..."
                        className="flex-1 px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-white text-xs"
                      />
                      <button
                        type="button"
                        disabled={sendingStaffMessage || !staffMessage.trim()}
                        onClick={handleSendStaffMessage}
                        className="px-3 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold cursor-pointer disabled:opacity-50"
                      >
                        <Send className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="bg-slate-950/70 border border-slate-800 rounded-2xl p-4 space-y-3">
                    <h4 className="font-bold text-white flex items-center gap-1.5">
                      <History className="w-4 h-4 text-emerald-400" />
                      <span>Historique</span>
                    </h4>
                    <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                      {!viewingRequest.history || viewingRequest.history.length === 0 ? (
                        <p className="text-slate-500 text-[11px]">Aucun événement enregistré.</p>
                      ) : (
                        viewingRequest.history.map((h) => (
                          <div key={h.id} className="pb-2 border-b border-slate-800/70 last:border-b-0">
                            <div className="flex justify-between text-[11px]">
                              <strong className="text-slate-200">{h.label}</strong>
                              <span className="text-slate-500 tabular-nums">
                                {new Date(h.created_at).toLocaleDateString('fr-FR')}
                              </span>
                            </div>
                            {h.details && <p className="text-[10px] text-slate-400 mt-0.5">{h.details}</p>}
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* MODALE MATCHING PRÉ-SCORÉ + ENVOI SELECTION AU CLIENT */}
      {matchingModalRequest && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/85 backdrop-blur-md">
          <div className="bg-slate-900 border border-slate-800 rounded-3xl max-w-3xl w-full max-h-[90vh] overflow-y-auto p-6 space-y-4 text-xs text-slate-200 shadow-2xl">
            <div className="flex items-start justify-between pb-3 border-b border-slate-800">
              <div>
                <h3 className="text-base font-black text-white flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-purple-400" />
                  <span>Correspondance pré-scorée · {matchingModalRequest.reference}</span>
                </h3>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Cochez les annonces validées par l’équipe puis envoyez-les au client (statut → Proposition envoyée).
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMatchingModalRequest(null)}
                className="p-1.5 rounded-xl bg-slate-800 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {loadingMatches ? (
              <div className="py-10 text-center text-slate-400">Calcul des correspondances...</div>
            ) : matchCandidates.length === 0 ? (
              <div className="p-8 text-center bg-slate-950 rounded-2xl border border-slate-800 text-slate-400">
                Aucun bien publié ne correspond à ce dossier pour le moment.
              </div>
            ) : (
              <div className="space-y-2.5 max-h-[45vh] overflow-y-auto pr-1">
                {matchCandidates.map((match) => {
                  const checked = selectedPropIds.includes(match.property.id);
                  const thumb =
                    (Array.isArray(match.property.images) && match.property.images[0]) ||
                    'https://images.unsplash.com/photo-1600585154340-be6161a56a0c?w=400';

                  return (
                    <div
                      key={match.property.id}
                      onClick={() => togglePropSelection(match.property.id)}
                      className={`p-3 rounded-2xl border flex items-center justify-between gap-3 cursor-pointer transition-all ${
                        checked
                          ? 'bg-purple-950/40 border-purple-500'
                          : 'bg-slate-950 border-slate-800 hover:border-slate-700'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => {}}
                          className="w-4 h-4 accent-purple-500 shrink-0"
                        />
                        <img
                          src={thumb}
                          alt={match.property.title}
                          className="w-14 h-14 rounded-xl object-cover shrink-0"
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-bold text-white truncate">{match.property.title}</span>
                            <span className="text-[10px] font-bold text-purple-300 tabular-nums">
                              {match.score}/100
                            </span>
                            {match.alreadyProposed && (
                              <span className="text-[10px] font-bold text-emerald-400">
                                Déjà proposé ({match.proposalStatus})
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-400 mt-0.5">
                            {Number(match.property.price || 0).toLocaleString('fr-FR')}{' '}
                            {match.property.currency || 'USD'} · {match.property.commune}
                          </div>
                          <div className="text-[10px] text-slate-500 mt-0.5 truncate">
                            {(match.breakdown?.reasons || []).join(' · ')}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="space-y-2 pt-2 border-t border-slate-800">
              <label className="block text-[11px] font-bold text-slate-300">
                Mot pour le client (optionnel)
              </label>
              <input
                type="text"
                value={proposalTeamNote}
                onChange={(e) => setProposalTeamNote(e.target.value)}
                placeholder="Ex : Voici 3 biens visitables dès cette semaine selon vos critères."
                className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-white text-xs"
              />
            </div>

            <div className="flex items-center justify-between pt-2">
              <span className="text-slate-400">
                {selectedPropIds.length} bien{selectedPropIds.length > 1 ? 's sélectionnés' : ' sélectionné'}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setMatchingModalRequest(null)}
                  className="px-4 py-2 rounded-xl bg-slate-800 text-slate-300 font-bold cursor-pointer"
                >
                  Fermer
                </button>
                <button
                  type="button"
                  disabled={sendingProposals || selectedPropIds.length === 0}
                  onClick={handleSendSelectedProposals}
                  className="px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-500 text-white font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>
                    {sendingProposals ? 'Envoi...' : 'Envoyer la proposition au client'}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODALE ATTRIBUTION ÉQUIPE */}
      {assigningRequest && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm">
          <div className="bg-slate-900 border border-slate-800 rounded-3xl max-w-md w-full p-6 space-y-4 text-xs text-slate-200 shadow-2xl">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <h3 className="text-sm font-black text-white">
                Attribuer le dossier {assigningRequest.reference}
              </h3>
              <button
                type="button"
                onClick={() => setAssigningRequest(null)}
                className="p-1 rounded-lg bg-slate-800 text-slate-400 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-1.5 max-h-64 overflow-y-auto">
              <div
                onClick={() => setSelectedAgentId('')}
                className={`p-3 rounded-xl border cursor-pointer flex justify-between items-center ${
                  selectedAgentId === ''
                    ? 'bg-amber-500/10 border-amber-500/40 text-amber-300'
                    : 'bg-slate-950 border-slate-800 text-slate-400'
                }`}
              >
                <span>Non assigné</span>
                {selectedAgentId === '' && <CheckSquare className="w-4 h-4" />}
              </div>

              {assignableMembers.map((m) => (
                <div
                  key={m.id}
                  onClick={() => setSelectedAgentId(m.id)}
                  className={`p-3 rounded-xl border cursor-pointer flex justify-between items-center ${
                    selectedAgentId === m.id
                      ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-300'
                      : 'bg-slate-950 border-slate-800 text-slate-200'
                  }`}
                >
                  <div>
                    <div className="font-bold">
                      {m.name} <span className="text-[10px] text-slate-400">({m.role})</span>
                    </div>
                    {m.info && <div className="text-[10px] text-slate-400">{m.info}</div>}
                  </div>
                  {selectedAgentId === m.id && <CheckCircle2 className="w-4 h-4 text-emerald-400" />}
                </div>
              ))}
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-800">
              <button
                type="button"
                onClick={() => setAssigningRequest(null)}
                className="px-3 py-2 rounded-xl bg-slate-800 text-slate-300 font-bold cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="button"
                disabled={isSavingAssign}
                onClick={handleSaveAssign}
                className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black cursor-pointer disabled:opacity-50"
              >
                {isSavingAssign ? 'Attribution...' : 'Confirmer'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODALE MODIFICATION */}
      {editingRequest && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm">
          <form
            onSubmit={handleSaveEdit}
            className="bg-slate-900 border border-slate-800 rounded-3xl max-w-xl w-full max-h-[90vh] overflow-y-auto p-6 space-y-4 text-xs text-slate-200"
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <h3 className="text-sm font-black text-white">
                Modifier le dossier {editingRequest.reference}
              </h3>
              <button
                type="button"
                onClick={() => setEditingRequest(null)}
                className="p-1 rounded-lg bg-slate-800 text-slate-400 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-bold mb-1">Client</label>
                <input
                  type="text"
                  required
                  value={editForm.full_name}
                  onChange={(e) => setEditForm({ ...editForm, full_name: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-white"
                />
              </div>
              <div>
                <label className="block font-bold mb-1">Téléphone</label>
                <input
                  type="text"
                  required
                  value={editForm.phone}
                  onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-white"
                />
              </div>
              <div>
                <label className="block font-bold mb-1">Service</label>
                <select
                  value={editForm.service_type}
                  onChange={(e) => setEditForm({ ...editForm, service_type: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-white"
                >
                  {CONCIERGE_SERVICES_P2.map((s) => (
                    <option key={s.id} value={s.label}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-bold mb-1">Commune</label>
                <select
                  value={editForm.commune}
                  onChange={(e) => setEditForm({ ...editForm, commune: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-white"
                >
                  {KINSHASA_COMMUNES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-bold mb-1">Budget ({editForm.currency})</label>
                <input
                  type="number"
                  value={editForm.budget_max}
                  onChange={(e) => setEditForm({ ...editForm, budget_max: Number(e.target.value) })}
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-white"
                />
              </div>
              <div>
                <label className="block font-bold mb-1">Devise</label>
                <select
                  value={editForm.currency}
                  onChange={(e) => setEditForm({ ...editForm, currency: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-white"
                >
                  <option value="USD">USD</option>
                  <option value="CDF">CDF</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block font-bold mb-1">Description</label>
              <textarea
                rows={3}
                value={editForm.notes}
                onChange={(e) => setEditForm({ ...editForm, notes: e.target.value })}
                className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-white"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-800">
              <button
                type="button"
                onClick={() => setEditingRequest(null)}
                className="px-4 py-2 rounded-xl bg-slate-800 text-slate-300 font-bold cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="submit"
                disabled={isSavingEdit}
                className="px-4 py-2 rounded-xl bg-blue-600 text-white font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{isSavingEdit ? 'Enregistrement...' : 'Enregistrer'}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODALE STATUT (5 statuts canoniques P2) */}
      {statusChangingRequest && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm">
          <div className="bg-slate-900 border border-slate-800 rounded-3xl max-w-md w-full p-6 space-y-4 text-xs text-slate-200">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <h3 className="text-sm font-black text-white">
                Statut · {statusChangingRequest.reference}
              </h3>
              <button
                type="button"
                onClick={() => setStatusChangingRequest(null)}
                className="p-1 rounded-lg bg-slate-800 text-slate-400 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-1.5">
              {CONCIERGE_P2_STATUSES.map((st) => {
                const isSelected = normalizeConciergeStatusP2(statusChangingRequest.status) === st.key;
                return (
                  <button
                    key={st.key}
                    type="button"
                    onClick={() => handleUpdateStatus(statusChangingRequest.id, st.key)}
                    className={`w-full p-3 rounded-xl border text-left flex items-center justify-between cursor-pointer ${
                      isSelected
                        ? 'bg-emerald-500/20 border-emerald-500/50 text-emerald-300 font-bold'
                        : 'bg-slate-950 border-slate-800 hover:bg-slate-800 text-slate-300'
                    }`}
                  >
                    <div>
                      <div>{st.label}</div>
                      <div className="text-[10px] opacity-70">{st.description}</div>
                    </div>
                    {isSelected && <Check className="w-4 h-4 text-emerald-400 shrink-0" />}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* MODALE VISITE */}
      {isScheduleModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm">
          <form
            onSubmit={handleSaveScheduleVisit}
            className="bg-slate-900 border border-slate-800 rounded-3xl max-w-md w-full p-6 space-y-4 text-xs text-slate-200"
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <h3 className="text-sm font-black text-white">Programmer une visite</h3>
              <button
                type="button"
                onClick={() => setIsScheduleModalOpen(false)}
                className="p-1 rounded-lg bg-slate-800 text-slate-400 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {scheduleError && (
              <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300">
                {scheduleError}
              </div>
            )}

            <div className="space-y-3">
              <div>
                <label className="block font-bold mb-1">Bien à visiter</label>
                <input
                  type="text"
                  required
                  value={scheduleForm.property_title}
                  onChange={(e) => setScheduleForm({ ...scheduleForm, property_title: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-white"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold mb-1">Date</label>
                  <input
                    type="date"
                    required
                    value={scheduleForm.visit_date}
                    onChange={(e) => setScheduleForm({ ...scheduleForm, visit_date: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-white"
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">Heure</label>
                  <input
                    type="time"
                    value={scheduleForm.visit_time}
                    onChange={(e) => setScheduleForm({ ...scheduleForm, visit_time: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-white"
                  />
                </div>
              </div>
              <div>
                <label className="block font-bold mb-1">Accompagnateur</label>
                <select
                  value={scheduleForm.agent_id}
                  onChange={(e) => setScheduleForm({ ...scheduleForm, agent_id: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-white"
                >
                  <option value="">Sélectionner...</option>
                  {assignableMembers.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-800">
              <button
                type="button"
                onClick={() => setIsScheduleModalOpen(false)}
                className="px-3 py-2 rounded-xl bg-slate-800 text-slate-300 font-bold cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="submit"
                disabled={isSavingVisit}
                className="px-4 py-2 rounded-xl bg-cyan-600 text-white font-bold cursor-pointer"
              >
                {isSavingVisit ? 'Validation...' : 'Valider la visite'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODALE NOTE INTERNE */}
      {notingRequest && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm">
          <div className="bg-slate-900 border border-slate-800 rounded-3xl max-w-md w-full p-6 space-y-4 text-xs text-slate-200">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <h3 className="text-sm font-black text-white">
                Note interne · {notingRequest.reference}
              </h3>
              <button
                type="button"
                onClick={() => setNotingRequest(null)}
                className="p-1 rounded-lg bg-slate-800 text-slate-400 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <textarea
              rows={4}
              value={noteContent}
              onChange={(e) => setNoteContent(e.target.value)}
              placeholder="Notes confidentielles réservées à l’équipe Kinimmo..."
              className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-white"
            />

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-800">
              <button
                type="button"
                onClick={() => setNotingRequest(null)}
                className="px-3 py-2 rounded-xl bg-slate-800 text-slate-300 font-bold cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="button"
                disabled={isSavingNote}
                onClick={handleSaveNote}
                className="px-4 py-2 rounded-xl bg-emerald-600 text-white font-bold cursor-pointer"
              >
                {isSavingNote ? 'Enregistrement...' : 'Enregistrer'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
