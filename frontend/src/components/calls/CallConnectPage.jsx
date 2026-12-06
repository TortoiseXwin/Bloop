import React, { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTheme } from '../../context/ThemeContext';
import { isEarnerUser } from './callConnectUtils';
import EarnerSearchPanel from '../earner/EarnerSearchPanel';
import PayerView from './PayerView';

export default function CallConnectPage({ user }) {
  const { darkMode } = useTheme();
  const navigate = useNavigate();
  const currentUser = useMemo(() => { try { return JSON.parse(localStorage.getItem('user') || '{}'); } catch { return {}; } }, []);
  const canEarn = isEarnerUser(user?.gender ? user : currentUser);

  return (
    <div style={{ position: 'relative', zIndex: 1, minHeight: '100vh' }}>
      <div style={{ position: 'relative', zIndex: 1 }}>
        <style>{`
          @keyframes ccPulse { 0%, 100% { opacity: 1; transform: scale(1); } 50% { opacity: 0.6; transform: scale(1.3); } }
          @keyframes ccSheetUp { from { transform: translateY(100%); } to { transform: translateY(0); } }
          @keyframes ccModalIn { from { opacity: 0; transform: scale(0.92) translateY(10px); } to { opacity: 1; transform: scale(1) translateY(0); } }
          @keyframes ccFilterIn { from { opacity: 0; transform: translateY(-8px) scale(0.98); } to { opacity: 1; transform: translateY(0) scale(1); } }
          @keyframes connectBreath { 0%, 100% { box-shadow: 0 1px 4px rgba(0,0,0,0.10); } 50% { box-shadow: 0 2px 10px rgba(5,150,105,0.22); } }
        `}</style>
        {canEarn ? <EarnerSearchPanel embedded /> : <PayerView darkMode={darkMode} navigate={navigate} />}
      </div>
    </div>
  );
}
