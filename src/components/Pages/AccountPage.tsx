import React, { useEffect, useState } from 'react';
import { useApp } from '../../context/AppContext';
import { EmptyState, PageHeaderBar } from '../StateFeedback';
import { getAccountRoleLabel } from '../../utils/authValidation';
import { AvatarMedia } from '../Profile/AvatarMedia';
import { ImageFileField } from '../Profile/ImageFileField';
import { ProfileCompletenessChecklist } from '../Profile/ProfileCompletenessChecklist';
import {
  computeProfileCompleteness,
  isRealPhoneValue,
  normalizeNotificationPreferences,
} from '../../utils/profileHelpers';
import { KINSHASA_COMMUNES_LIST } from '../../data/kinshasaLocations';
import { NotificationPreferences } from '../../types';
import {
  User as UserIcon,
  Briefcase,
  Plus,
  Heart,
  Bell,
  ShieldCheck,
  Building2,
  Users,
  Film,
  Sparkles,
  BookOpen,
  HelpCircle,
  CreditCard,
  LogOut,
  ChevronRight,
  Lock,
  Mail,
  CheckCircle2,
  AlertCircle,
  SlidersHorizontal,
} from 'lucide-react';

interface AccountPageProps {
  accountSection?: 'overview' | 'profile';
  onNavigatePath: (path: string) => void;
}

const DEFAULT_NOTIFICATION_FORM: NotificationPreferences = {
  configured: true,
  emailAlerts: false,
  whatsappAlerts: false,
  inAppAlerts: true,
  instantAlerts: true,
  dailyDigest: false,
  favoriteUpdates: true,
};

export const AccountPage: React.FC<AccountPageProps> = ({
  accountSection = 'overview',
  onNavigatePath,
}) => {
  const {
    user,
    agents,
    agencies,
    wishlist,
    savedSearches,
    logOut,
    requestConfirm,
    saveUserProfile,
  } = useApp();

  const [name, setName] = useState('');
  const [avatar, setAvatar] = useState('');
  const [phone, setPhone] = useState('');
  const [whatsapp, setWhatsapp] = useState('');
  const [preferredCommune, setPreferredCommune] = useState('');
  const [notifPrefs, setNotifPrefs] = useState<NotificationPreferences>(DEFAULT_NOTIFICATION_FORM);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    if (!user) return;
    setName(user.name || '');
    setAvatar(user.avatar || '');
    setPhone(isRealPhoneValue(user.phone) ? String(user.phone) : '');
    setWhatsapp(isRealPhoneValue(user.whatsapp) ? String(user.whatsapp) : '');
    setPreferredCommune(user.preferredCommune || '');
    const existingNotifs = normalizeNotificationPreferences(user.notificationPreferences);
    setNotifPrefs(existingNotifs ? { ...DEFAULT_NOTIFICATION_FORM, ...existingNotifs, configured: true } : DEFAULT_NOTIFICATION_FORM);
  }, [user]);

  if (!user) {
    return (
      <div className="space-y-4 max-w-2xl mx-auto">
        <PageHeaderBar title="Mon compte" fallbackPath="/" />
        <EmptyState
          icon={UserIcon}
          title="Connectez-vous à votre compte Kinimmo"
          description="Retrouvez vos favoris, vos alertes, publiez une annonce ou accédez à votre espace professionnel."
          actionLabel="Se connecter / Créer un compte"
          onAction={() => onNavigatePath('/connexion')}
          secondaryLabel="Parcourir les biens"
          onSecondaryAction={() => onNavigatePath('/rechercher')}
        />
      </div>
    );
  }

  const isPro = user.role === 'agent' || user.role === 'agency';
  const roleLabel = getAccountRoleLabel(user.role);
  const needsEmailConfirmation = user.role !== 'admin' && (!user.email || !user.emailVerified);

  const matchingAgent =
    user.role === 'agent'
      ? agents.find((a) => a.id === user.id || a.userId === user.id || a.id === user.agentId)
      : undefined;
  const matchingAgency =
    user.role === 'agency'
      ? agencies.find((ag) => ag.id === user.agencyId || ag.id === user.id || (ag as any).userId === user.id)
      : undefined;

  const completenessSource =
    user.role === 'agency'
      ? {
          name: matchingAgency?.name || user.agencyName || user.name,
          logo: matchingAgency?.logo || user.avatar,
          coverImage: matchingAgency?.coverImage,
          address: matchingAgency?.address || user.address,
          communes: matchingAgency?.communes,
          commune: matchingAgency?.commune,
          phone: matchingAgency?.phone || user.phone,
          whatsapp: matchingAgency?.whatsapp || user.whatsapp,
          email: matchingAgency?.email || user.email,
          rccm: matchingAgency?.rccm || user.rccmOrNif,
          nif: matchingAgency?.nif,
          website: matchingAgency?.website || user.website,
          socialLinks: matchingAgency?.socialLinks,
          description: matchingAgency?.description,
          openingHours: matchingAgency?.openingHours,
        }
      : {
          ...user,
          ...matchingAgent,
          name: matchingAgent?.name || user.name,
          avatar: matchingAgent?.avatar || user.avatar,
          phone: matchingAgent?.phone || user.phone,
          whatsapp: matchingAgent?.whatsapp || user.whatsapp,
          preferredCommune: matchingAgent?.preferredCommune || user.preferredCommune,
          notificationPreferences:
            matchingAgent?.notificationPreferences || user.notificationPreferences,
          agencyId: matchingAgent?.agencyId || user.agencyId,
          agencyName: matchingAgent?.agencyName || user.agencyName,
        };

  const completeness = computeProfileCompleteness(user.role, completenessSource);

  const handleLogoutClick = () => {
    requestConfirm({
      title: 'Se déconnecter ?',
      message: 'Voulez-vous fermer votre session sur cet appareil ?',
      confirmText: 'Se déconnecter',
      cancelText: 'Rester connecté',
      onConfirm: async () => {
        await logOut();
        onNavigatePath('/');
      },
    });
  };

  const handleSubmitProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (!name.trim()) {
      setFeedback({ type: 'error', text: 'Veuillez saisir votre nom complet.' });
      return;
    }
    setSaving(true);
    try {
      const result = await saveUserProfile({
        name: name.trim(),
        avatar: avatar.trim(),
        phone: phone.trim(),
        whatsapp: whatsapp.trim(),
        preferredCommune: preferredCommune.trim(),
        notificationPreferences: { ...notifPrefs, configured: true },
      });
      if (result.success) {
        setFeedback({ type: 'success', text: 'Votre profil a été enregistré.' });
      } else {
        setFeedback({
          type: 'error',
          text: result.message || 'Impossible d’enregistrer les modifications.',
        });
      }
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || 'Erreur réseau lors de l’enregistrement.',
      });
    } finally {
      setSaving(false);
    }
  };

  const toggleNotif = (key: keyof NotificationPreferences) => {
    setNotifPrefs((prev) => ({
      ...prev,
      configured: true,
      [key]: !prev[key],
    }));
  };

  if (accountSection === 'profile') {
    return (
      <div className="space-y-4 sm:space-y-6 max-w-3xl mx-auto">
        <PageHeaderBar
          title="Mon profil"
          subtitle="Informations personnelles et préférences de notification"
          fallbackPath="/compte"
          onBack={() => onNavigatePath('/compte')}
        />

        {isPro && (
          <div className="p-4 rounded-2xl bg-blue-50 border border-blue-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-0.5">
              <p className="text-xs font-bold text-slate-900">
                Vous gérez un compte {user.role === 'agency' ? 'Agence' : 'Agent immobilier'}
              </p>
              <p className="text-xs text-slate-600">
                Complétez aussi votre vitrine professionnelle (bio, spécialités, horaires ou coordonnées légales) dans votre Espace Pro.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigatePath('/pro/plus/profil')}
              className="px-3.5 py-2 rounded-xl bg-[#1D4ED8] hover:bg-[#0B3EA8] text-white text-xs font-bold shrink-0 cursor-pointer"
            >
              Profil Pro →
            </button>
          </div>
        )}

        <form
          onSubmit={handleSubmitProfile}
          className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-5 shadow-2xs"
        >
          {feedback && (
            <div
              className={`p-3.5 rounded-xl border text-xs font-semibold flex items-center gap-2 ${
                feedback.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-rose-50 border-rose-200 text-rose-800'
              }`}
            >
              {feedback.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0" />
              )}
              <span>{feedback.text}</span>
            </div>
          )}

          <ImageFileField
            label="Photo de profil"
            helperText="Utilisée sur votre compte et vos messages. Facultatif."
            value={avatar}
            onChange={setAvatar}
            name={name || user.name}
            variant="avatar"
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-bold text-slate-800 mb-1.5">
                Nom complet
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ex : Patrick Mutombo"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 placeholder-slate-400 focus:outline-none focus:border-[#1D4ED8]"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-800 mb-1.5">
                Numéro de téléphone
              </label>
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="Ex : +243 81 234 56 78"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 placeholder-slate-400 focus:outline-none focus:border-[#1D4ED8] tabular-nums"
              />
              {!isPro && (
                <p className="text-[11px] text-slate-500 mt-1">
                  Votre numéro personnel n’est jamais affiché publiquement sur vos annonces.
                </p>
              )}
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-800 mb-1.5">
                Numéro WhatsApp
              </label>
              <input
                type="tel"
                value={whatsapp}
                onChange={(e) => setWhatsapp(e.target.value)}
                placeholder="Ex : +243 99 123 45 67"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 placeholder-slate-400 focus:outline-none focus:border-[#1D4ED8] tabular-nums"
              />
              {!isPro && (
                <p className="text-[11px] text-slate-500 mt-1">
                  Sert uniquement à activer le bouton WhatsApp privé sans exposer votre numéro brut.
                </p>
              )}
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-bold text-slate-800 mb-1.5">
                Commune préférée à Kinshasa
              </label>
              <select
                value={preferredCommune}
                onChange={(e) => setPreferredCommune(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:border-[#1D4ED8]"
              >
                <option value="">Sélectionner votre commune préférée (facultatif)</option>
                {KINSHASA_COMMUNES_LIST.map((commune) => (
                  <option key={commune} value={commune}>
                    {commune}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="pt-4 border-t border-slate-100 space-y-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900">Préférences de notification</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Choisissez comment vous souhaitez recevoir vos alertes et suivis d’annonces.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {[
                {
                  key: 'inAppAlerts' as const,
                  label: 'Notifications dans Kinimmo',
                  desc: 'Alertes en temps réel dans votre espace',
                },
                {
                  key: 'emailAlerts' as const,
                  label: 'Alertes par e-mail',
                  desc: 'Nouveaux biens et confirmations par courriel',
                },
                {
                  key: 'whatsappAlerts' as const,
                  label: 'Alertes sur WhatsApp',
                  desc: 'Rappels importants sur votre WhatsApp',
                },
                {
                  key: 'instantAlerts' as const,
                  label: 'Alertes immédiates',
                  desc: 'Dès qu’un bien correspond à vos critères',
                },
                {
                  key: 'dailyDigest' as const,
                  label: 'Résumé quotidien',
                  desc: 'Synthèse groupée une fois par jour',
                },
                {
                  key: 'favoriteUpdates' as const,
                  label: 'Suivi de mes favoris',
                  desc: 'Changements de prix ou de disponibilité',
                },
              ].map((item) => {
                const checked = Boolean(notifPrefs[item.key]);
                return (
                  <label
                    key={item.key}
                    className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer transition-colors ${
                      checked
                        ? 'border-emerald-200 bg-emerald-50/40'
                        : 'border-slate-200 bg-white hover:border-slate-300'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleNotif(item.key)}
                      className="mt-0.5 w-4 h-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                    />
                    <span className="min-w-0">
                      <span className="text-xs font-bold text-slate-900 block">{item.label}</span>
                      <span className="text-[11px] text-slate-500 block">{item.desc}</span>
                    </span>
                  </label>
                );
              })}
            </div>
          </div>

          <div className="pt-2 flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => onNavigatePath('/compte')}
              className="px-4 py-2.5 rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-50 text-xs font-bold cursor-pointer"
            >
              Retour à Mon compte
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs shadow-xs cursor-pointer disabled:opacity-50"
            >
              {saving ? 'Enregistrement...' : 'Enregistrer mon profil'}
            </button>
          </div>
        </form>
      </div>
    );
  }

  return (
    <div className="space-y-4 sm:space-y-6 max-w-3xl mx-auto">
      <PageHeaderBar title="Mon compte" subtitle={roleLabel} fallbackPath="/" />

      {/* Carte Profil + Action principale unique */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-6 space-y-4 shadow-2xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3.5">
          <div className="flex items-center gap-3.5 min-w-0">
            <AvatarMedia
              src={user.avatar}
              name={user.name}
              alt={user.name}
              shape="rounded"
              className="w-14 h-14 ring-2 ring-[#1D4ED8]/20"
              textClassName="text-base font-extrabold"
            />
            <div className="min-w-0 flex-1">
              <h2 className="text-base sm:text-lg font-extrabold text-slate-900 truncate">
                {user.name}
              </h2>
              <p className="text-xs sm:text-sm text-slate-600 truncate">
                {user.email ? user.email : 'Aucun e-mail enregistré'}
              </p>
              {isRealPhoneValue(user.phone) && (
                <p className="text-xs text-slate-500 font-medium truncate tabular-nums">
                  {user.phone}
                </p>
              )}
              <div className="flex flex-wrap items-center gap-2 mt-1.5">
                <span className="text-[11px] font-bold text-[#1D4ED8]">{roleLabel}</span>
                {user.preferredCommune && (
                  <span className="text-[11px] text-slate-500">• {user.preferredCommune}</span>
                )}
                {user.email && user.emailVerified && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700">
                    <ShieldCheck className="w-3 h-3" /> E-mail confirmé
                  </span>
                )}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onNavigatePath('/compte/profil')}
            className="min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-200 hover:border-[#1D4ED8] hover:bg-blue-50/40 text-slate-800 text-xs font-bold inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer transition-colors"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-[#1D4ED8]" />
            <span>Modifier mon profil</span>
          </button>
        </div>

        {needsEmailConfirmation && (
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-3">
            <div className="flex items-start gap-2.5 text-xs text-slate-700 min-w-0">
              <Mail className="w-4 h-4 text-[#1D4ED8] shrink-0 mt-0.5" />
              <div className="space-y-0.5 min-w-0">
                <p className="font-bold text-slate-900">
                  {user.email ? 'E-mail non confirmé (facultatif)' : 'Ajouter un e-mail (facultatif)'}
                </p>
                <p className="text-slate-600 leading-relaxed">
                  Utile pour récupérer votre mot de passe ou recevoir des notifications par courriel.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigatePath('/compte/securite')}
              className="min-h-[40px] px-3 py-1.5 rounded-xl bg-white hover:bg-slate-100 border border-slate-200 text-[#1D4ED8] font-bold text-xs inline-flex items-center justify-center shrink-0 cursor-pointer transition-colors"
            >
              {user.email ? 'Confirmer' : 'Ajouter'}
            </button>
          </div>
        )}

        {/* Action principale selon rôle */}
        {isPro ? (
          <button
            type="button"
            onClick={() => onNavigatePath('/pro')}
            className="w-full min-h-[46px] px-4 py-3 rounded-xl bg-[#1D4ED8] hover:bg-[#0B3EA8] text-white font-bold text-sm flex items-center justify-center gap-2 cursor-pointer transition-colors"
          >
            <Briefcase className="w-4 h-4" />
            <span>Ouvrir mon Espace pro</span>
          </button>
        ) : user.role === 'admin' ? (
          <button
            type="button"
            onClick={() => onNavigatePath('/admin')}
            className="w-full min-h-[46px] px-4 py-3 rounded-xl bg-[#0B3EA8] hover:bg-slate-900 text-white font-bold text-sm flex items-center justify-center gap-2 cursor-pointer transition-colors"
          >
            <Lock className="w-4 h-4 text-[#FACC15]" />
            <span>Ouvrir l'administration</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => onNavigatePath('/publier')}
            className="w-full min-h-[46px] px-4 py-3 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] text-slate-950 font-extrabold text-sm flex items-center justify-center gap-2 cursor-pointer transition-colors"
          >
            <Plus className="w-4 h-4 stroke-[2.5]" />
            <span>Publier une annonce</span>
          </button>
        )}
      </div>

      {/* Checklist de démarrage et taux de complétude du profil */}
      {user.role !== 'admin' && (
        <ProfileCompletenessChecklist
          result={completeness}
          onNavigate={onNavigatePath}
          actionLabel={isPro ? 'Compléter mon profil Pro' : 'Compléter mon profil'}
        />
      )}

      {/* Mon activité */}
      <div className="bg-white border border-slate-200 rounded-2xl divide-y divide-slate-100 overflow-hidden">
        <button
          type="button"
          onClick={() => onNavigatePath('/compte/profil')}
          className="w-full min-h-[52px] px-4 py-3 flex items-center justify-between hover:bg-slate-50 transition-colors cursor-pointer text-left"
        >
          <div className="flex items-center gap-3">
            <UserIcon className="w-5 h-5 text-[#1D4ED8]" />
            <span className="text-sm font-bold text-slate-800">Mon profil & notifications</span>
          </div>
          <div className="flex items-center gap-2 text-xs font-bold text-emerald-700 tabular-nums">
            <span>{completeness.percentage}%</span>
            <ChevronRight className="w-4 h-4 text-slate-400" />
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigatePath('/compte/favoris')}
          className="w-full min-h-[52px] px-4 py-3 flex items-center justify-between hover:bg-slate-50 transition-colors cursor-pointer text-left"
        >
          <div className="flex items-center gap-3">
            <Heart className="w-5 h-5 text-rose-500" />
            <span className="text-sm font-bold text-slate-800">Mes favoris</span>
          </div>
          <div className="flex items-center gap-2 text-xs font-bold text-slate-500 tabular-nums">
            <span>{wishlist.length}</span>
            <ChevronRight className="w-4 h-4" />
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigatePath('/alertes')}
          className="w-full min-h-[52px] px-4 py-3 flex items-center justify-between hover:bg-slate-50 transition-colors cursor-pointer text-left"
        >
          <div className="flex items-center gap-3">
            <Bell className="w-5 h-5 text-[#1D4ED8]" />
            <span className="text-sm font-bold text-slate-800">Mes alertes</span>
          </div>
          <div className="flex items-center gap-2 text-xs font-bold text-slate-500 tabular-nums">
            <span>{savedSearches.length}</span>
            <ChevronRight className="w-4 h-4" />
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigatePath('/publier')}
          className="w-full min-h-[52px] px-4 py-3 flex items-center justify-between hover:bg-slate-50 transition-colors cursor-pointer text-left"
        >
          <div className="flex items-center gap-3">
            <Plus className="w-5 h-5 text-[#1D4ED8]" />
            <span className="text-sm font-bold text-slate-800">Publier un bien</span>
          </div>
          <ChevronRight className="w-4 h-4 text-slate-400" />
        </button>

        <button
          type="button"
          onClick={() => onNavigatePath('/compte/securite')}
          className="w-full min-h-[52px] px-4 py-3 flex items-center justify-between hover:bg-slate-50 transition-colors cursor-pointer text-left"
        >
          <div className="flex items-center gap-3">
            <ShieldCheck className="w-5 h-5 text-[#1D4ED8]" />
            <span className="text-sm font-bold text-slate-800">E-mail, sécurité et mot de passe</span>
          </div>
          <ChevronRight className="w-4 h-4 text-slate-400" />
        </button>
      </div>

      {/* Accès secondaires regroupés */}
      <div className="bg-white border border-slate-200 rounded-2xl divide-y divide-slate-100 overflow-hidden">
        <div className="px-4 py-2.5 bg-slate-50 text-xs font-extrabold uppercase tracking-wider text-slate-500">
          Découvrir & Services
        </div>
        {[
          { label: 'Agences immobilières', path: '/agences', icon: Building2 },
          { label: 'Agents certifiés', path: '/agents', icon: Users },
          { label: 'Visites vidéo', path: '/visites', icon: Film },
          { label: 'Conciergerie immobilière', path: '/conciergerie', icon: Sparkles },
          { label: 'Tarifs & abonnements', path: '/tarifs', icon: CreditCard },
          { label: 'Guides immobiliers', path: '/blog', icon: BookOpen },
          { label: "Centre d'aide", path: '/aide', icon: HelpCircle },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.path}
              type="button"
              onClick={() => onNavigatePath(item.path)}
              className="w-full min-h-[50px] px-4 py-3 flex items-center justify-between hover:bg-slate-50 transition-colors cursor-pointer text-left"
            >
              <div className="flex items-center gap-3">
                <Icon className="w-4.5 h-4.5 text-[#1D4ED8]" />
                <span className="text-sm font-semibold text-slate-800">{item.label}</span>
              </div>
              <ChevronRight className="w-4 h-4 text-slate-400" />
            </button>
          );
        })}
      </div>

      <button
        type="button"
        onClick={handleLogoutClick}
        className="w-full min-h-[46px] px-4 py-3 rounded-xl bg-white border border-rose-200 hover:bg-rose-50 text-rose-700 font-bold text-sm flex items-center justify-center gap-2 cursor-pointer transition-colors"
      >
        <LogOut className="w-4 h-4" />
        <span>Se déconnecter</span>
      </button>
    </div>
  );
};
