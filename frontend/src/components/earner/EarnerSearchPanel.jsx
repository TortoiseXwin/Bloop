import React from 'react';

// Mocking the missing imports that were cut off in the PDF
const useLocalStorage = () => [false, () => {}]; 
const useSignalingStrength = () => 'good';
const useUserAvatar = () => 'https://via.placeholder.com/150';

export default function SettingsPanel() {
  const [safeMode, setSafeMode] = useLocalStorage('safeMode', false);
  const signalingStrength = useSignalingStrength();
  const avatar = useUserAvatar();

  const handleToggleSafeMode = () => {
    setSafeMode(!safeMode);
  };

  return (
    <div style={{
      display: 'flex',
      flexDirection: 'column',
      gap: 20,
      padding: '20px',
      background: '#1a1a1a', // Dark mode assumption based on text
      color: '#fff',
      minHeight: '100vh',
      fontFamily: 'sans-serif'
    }}>
      {/* 1. Search Preference Section */}
      <div>
        <h3 style={{ margin: '0 0 10px 0', fontSize: 16 }}>Search Preferences</h3>
        <p style={{ margin: '0 0 5px 0', fontSize: 13, color: '#aaa' }}>
          Each preference opens the same centered picker.
        </p>
        <p style={{ margin: 0, fontSize: 13, color: '#aaa' }}>
          You can select multiple options at once.
        </p>
      </div>

      {/* 2. Safe Mode Section */}
      <div style={{
        padding: 12,
        background: '#222',
        borderRadius: 8,
        border: '1px solid #333'
      }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{ fontSize: 14, fontWeight: 600 }}>Safe Mode</span>
          <button 
            onClick={handleToggleSafeMode}
            style={{
              padding: '4px 8px',
              background: safeMode ? '#10b981' : '#444',
              color: '#fff',
              border: 'none',
              borderRadius: 4,
              cursor: 'pointer'
            }}
          >
            {safeMode ? 'ON' : 'OFF'}
          </button>
        </div>
        <p style={{ margin: '8px 0 0 0', fontSize: 12, color: '#aaa' }}>
          "Keep every call, respectful and genuine." "Turn on Safe Mode, explicit or sexual content is prohibited in every mode."
        </p>
      </div>

      {/* 3. Connection / Signaling Strength Section */}
      <div>
        <h3 style={{ margin: '0 0 10px 0', fontSize: 16 }}>Connection Status</h3>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ fontSize: 14 }}>Signaling:</span>
          <span style={{ 
            color: signalingStrength === 'good' ? '#10b981' : '#f59e0b',
            fontSize: 14,
            fontWeight: 600
          }}>
            {signalingStrength || 'Connecting...'}
          </span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 8 }}>
           <img 
             src={avatar} 
             alt="User Avatar" 
             style={{ width: 32, height: 32, borderRadius: '50%' }} 
           />
           <span style={{ fontSize: 14 }}>User Profile</span>
        </div>
      </div>

      {/* 4. Bottom Sheet / Toggle List (From Page 3) */}
      <div style={{
        background: '#222',
        borderRadius: 12,
        padding: 16,
        marginTop: 10
      }}>
        <h4 style={{ margin: '0 0 12px 0', fontSize: 14 }}>Privacy & Safety</h4>
        
        <div style={{ display: 'flex', justifyContent: 'space-between', padding: '10px 0', borderBottom: '1px solid #333' }}>
          <span style={{ fontSize: 13 }}>Hide my profile from search</span>
          <input type="checkbox" style={{ accentColor: '#10b981' }} />
        </div>
        
        <div style={{ display: 'flex', justifyContent: 'space-between', padding: '10px 0', borderBottom: '1px solid #333' }}>
          <span style={{ fontSize: 13 }}>Allow messages from non-friends</span>
          <input type="checkbox" style={{ accentColor: '#10b981' }} />
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', padding: '10px 0' }}>
          <span style={{ fontSize: 13 }}>Show my online status</span>
          <input type="checkbox" style={{ accentColor: '#10b981' }} />
        </div>
      </div>
      
      <div style={{ textAlign: 'center', marginTop: 20 }}>
        <button style={{
          padding: '10px 20px',
          background: '#444',
          color: '#fff',
          border: 'none',
          borderRadius: 8,
          fontSize: 14
        }}>
          Close Settings
        </button>
      </div>
    </div>
  );
}