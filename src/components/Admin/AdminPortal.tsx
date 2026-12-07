import React from 'react';
import { AdminLogin } from './AdminLogin';
import { AdminDashboard } from './AdminDashboard';
import { useAuth } from '../../context/AuthContext';
import { useApp } from '../../context/AppContext';

interface AdminPortalProps {
  onReturnHome: () => void;
}

export const AdminPortal: React.FC<AdminPortalProps> = ({ onReturnHome }) => {
  const { status, user, setAuthenticatedUser } = useAuth();
  const { logOut } = useApp();

  const handleLoginSuccess = (authenticatedAdmin: any) => {
    setAuthenticatedUser(authenticatedAdmin);
  };

  const handleLogout = async () => {
    await logOut();
  };

  if (status === 'loading') {
    return (
      <div className="min-h-screen bg-slate-50 text-slate-900 flex items-center justify-center p-4">
        <div className="flex flex-col items-center gap-3">
          <div className="w-10 h-10 border-2 border-emerald-600 border-t-transparent rounded-full animate-spin" />
          <span className="text-xs font-bold text-slate-600">Chargement de l'environnement sécurisé Kinimmo...</span>
        </div>
      </div>
    );
  }

  if (user && user.role === 'admin') {
    return (
      <AdminDashboard
        adminUser={user}
        onLogout={handleLogout}
        onReturnHome={onReturnHome}
      />
    );
  }

  return (
    <AdminLogin
      onLoginSuccess={handleLoginSuccess}
      onReturnHome={onReturnHome}
    />
  );
};
