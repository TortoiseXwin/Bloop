import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTheme } from '../context/ThemeContext';
import { Megaphone } from 'lucide-react';
import { announcementsAPI } from '../api';

const CAT = {
  announcement: { color: '#6366f1', label: 'Announcement' },
  festival:     { color: '#f59e0b', label: 'Festival' },
  update:       { color: '#10b981', label: 'Update' },
  maintenance:  { color: '#ef4444', label: 'Maintenance' },
  milestone:    { color: '#ec4899', label: 'Milestone' },
  nudge:        { color: '#f59e0b', label: 'For you' },
};

function timeAgo(iso) {
  if (!iso) return null;
  const diff = Date.now() - new Date(iso).getTime();
  const m = Math.floor(diff / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  return d === 1 ? 'yesterday' : `${d}d ago`;
}

export default function AnnouncementsPage() {
  const { darkMode: dm } = useTheme();
  const navigate = useNavigate();
  const [notices, setNotices] = useState([]);
  const [status, setStatus] = useState('loading');

  useEffect(() => {
    announcementsAPI.getAll()
      .then(r => {
        const live = r.data?.announcements || [];
        setNotices([...live].sort((a, b) => (b.priority || 0) - (a.priority || 0)));
        setStatus('ready');
      })
      .catch(() => setStatus('error'));
  }, []);

  const bg     = dm ? '#080810' : '#f0f0f8';
  const head   = dm ? '#f0eeff' : '#1a1744';
  const sub    = dm ? 'rgba(210,210,230,0.5)' : 'rgba(40,36,100,0.5)';

  return (
    <div style={{ minHeight: '100dvh', background: bg, fontFamily: '"Inter","SF Pro Text",sans-serif' }}>
      <style>{`
        @keyframes annFadeUp { from { opacity: 0; transform: translateY(16px); } to { opacity: 1; transform: none; } }
        @keyframes annHeroIn { from { opacity: 0; transform: translateY(-8px); } to { opacity: 1; transform: none; } }
      `}</style>
      <div style={{ maxWidth: 480, margin: '0 auto' }}>
        
        {/* — Hero — */}
        <div style={{
          position: 'relative', overflow: 'hidden',
          borderRadius: '0 0 36px 36px',
          padding: '20px 20px 40px',
          marginBottom: 20,
          background: dm
            ? 'linear-gradient(165deg,#1b1960 0%,#100f2e 45%,#080810 100%)'
            : 'linear-gradient(165deg,#ddd8ff 0%,#edeaff 50%,#f4f2ff 100%)',
          animation: 'annHeroIn 0.45s cubic-bezier(0.22,1,0.36,1) both',
        }}>
          <div style={{ position: 'absolute', top:-80, right:-60, width:280, height:280, borderRadius:'50%', background: dm ? 'rgba(129,140,248,0.22)' : 'rgba(99,102,241,0.14)', filter:'blur(70px)', pointerEvents:'none' }} />
          <div style={{ position: 'absolute', bottom:-40, left:-30, width:200, height:180, borderRadius:'50%', background: dm ? 'rgba(167,139,250,0.12)' : 'rgba(167,139,250,0.1)', filter:'blur(50px)', pointerEvents:'none' }} />

          <button
            onClick={() => navigate(-1)}
            style={{
              position: 'relative', display: 'inline-flex', alignItems: 'center', gap: 6,
              background: dm ? 'rgba(255,255,255,0.08)' : 'rgba(79,70,229,0.1)',
              border: '1px solid ' + (dm ? 'rgba(255,255,255,0.12)' : 'rgba(79,70,229,0.18)'),
              borderRadius: 99, padding: '7px 14px 7px 10px', marginBottom: 24,
              cursor: 'pointer', backdropFilter: 'blur(8px)',
            }}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke={dm ? '#a5b4fc' : '#4f46e5'} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <polyline points="15 18 9 12 15 6"/>
            </svg>
            <span style={{ fontSize: 12, fontWeight: 700, color: dm ? '#a5b4fc' : '#4f46e5' }}>Back</span>
          </button>

          <div style={{ position: 'relative' }}>
            <div style={{
              display: 'inline-flex', alignItems: 'center', gap: 6,
              borderRadius: 99, padding: '5px 13px', marginBottom: 18,
              background: dm ? 'rgba(129,140,248,0.15)' : 'rgba(99,102,241,0.1)',
              border: '1px solid ' + (dm ? 'rgba(165,180,252,0.22)' : 'rgba(99,102,241,0.22)'),
              backdropFilter: 'blur(8px)',
            }}>
              <Megaphone size={10} color={dm ? '#a5b4fc' : '#4f46e5'} aria-hidden />
              <span style={{ fontSize: 10, fontWeight: 800, letterSpacing: '0.1em', textTransform: 'uppercase', color: dm ? '#a5b4fc' : '#4f46e5' }}>Platform Updates</span>
            </div>

            <div style={{ fontSize:32, fontWeight:900, color:head, letterSpacing:'-0.04em', lineHeight:1.1, marginBottom:12, fontFamily:'"Poppins","SF Pro Display",sans-serif' }}>
              Announcements
            </div>
            <div style={{ fontSize:13.5, color:sub, lineHeight:1.8, maxWidth:300 }}>
              Updates, events, and notices from the Bloop team.
            </div>
          </div>

          {status === 'ready' && notices.length > 0 && (
            <div style={{
              display: 'inline-flex', alignItems: 'center', gap: 5, marginTop: 18,
              background: dm ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)',
              borderRadius: 99, padding: '4px 12px',
            }}>
              <span style={{ fontSize: 11, fontWeight: 700, color: sub }}>{notices.length} notice{notices.length !== 1 ? 's' : ''}</span>
            </div>
          )}
        </div>

        {/* — List — */}
        <div style={{ padding: '0 14px 80px', display: 'flex', flexDirection: 'column', gap: 10 }}>

          {status === 'loading' && (
            [1,2,3].map(i => (
              <div key={i} style={{
                height: 72, borderRadius: 18,
                background: dm ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.05)',
                animation: `annFadeUp 0.3s ease ${i * 0.06}s both`,
              }} />
            ))
          )}

          {status === 'error' && (
            <div style={{
              borderRadius: 18, padding: '20px 18px', textAlign: 'center',
              background: dm ? 'rgba(239,68,68,0.08)' : 'rgba(239,68,68,0.06)',
              border: '1px solid ' + (dm ? 'rgba(239,68,68,0.2)' : 'rgba(239,68,68,0.15)'),
            }}>
              <p style={{ margin: '0 0 10px', fontSize: 13, color: sub }}>Couldn't load announcements.</p>
              <button
                onClick={() => { setStatus('loading'); announcementsAPI.getAll().then(r => { setNotices([...(r.data?.announcements || [])].sort((a,b) => (b.priority||0)-(a.priority||0))); setStatus('ready'); }).catch(() => setStatus('error')); }}
                style={{ fontSize: 12, fontWeight: 700, color: dm ? '#a5b4fc' : '#4f46e5', background: 'none', border: 'none', cursor: 'pointer' }}
              >
                Try again
              </button>
            </div>
          )}

          {status === 'ready' && notices.length === 0 && (
            <div style={{
              borderRadius: 18, padding: '32px 18px', textAlign: 'center',
              background: dm ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.03)',
            }}>
              <Megaphone size={32} color={sub} style={{ marginBottom: 10 }} aria-hidden />
              <p style={{ margin: 0, fontSize: 13, color: sub }}>No announcements right now.</p>
            </div>
          )}

          {status === 'ready' && notices.map((notice, i) => {
            const cat = { ...(CAT[notice.category] ?? CAT.announcement), ...(notice.color ? { color: notice.color } : {}) };
            const ago = timeAgo(notice.created_at || notice.createdAt);
            return (
              <div
                key={notice.id}
                style={{
                  borderRadius: 18, overflow: 'hidden',
                  background: dm ? '#0d0d14' : '#ffffff',
                  border: '1px solid ' + (dm ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.06)'),
                  boxShadow: dm
                    ? '0 4px 20px rgba(0,0,0,0.3), 0 0 1px ' + `${cat.color}0d`
                    : '0 2px 16px rgba(0,0,0,0.05)',
                  animation: `annFadeUp 0.4s cubic-bezier(0.34,1.4,0.64,1) ${i * 0.06}s both`,
                }}
              >
                {/* Coloured header row */}
                <div style={{
                  padding: '14px 16px',
                  background: dm
                    ? `linear-gradient(135deg, ${cat.color}22 0%, ${cat.color}08 100%)`
                    : `linear-gradient(135deg, ${cat.color}18 0%, ${cat.color}06 100%)`,
                  display: 'flex', alignItems: 'center', gap: 12,
                  position: 'relative', overflow: 'hidden',
                }}>
                  <div style={{ position: 'absolute', top: -30, right: -30, width: 110, height: 110, borderRadius: '50%', background: `${cat.color}25`, filter: 'blur(36px)', pointerEvents: 'none' }} />

                  {/* Number badge */}
                  <div style={{
                    width: 22, height: 22, borderRadius: 7, flexShrink: 0,
                    background: dm ? `${cat.color}22` : `${cat.color}18`,
                    border: '1px solid ' + (dm ? `${cat.color}35` : `${cat.color}28`),
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    fontSize: 10, fontWeight: 900, color: cat.color,
                  }}>
                    {i + 1}
                  </div>

                  {/* Icon */}
                  <div style={{
                    width: 40, height: 40, borderRadius: 13, flexShrink: 0,
                    background: dm ? `${cat.color}20` : `${cat.color}16`,
                    border: '1.5px solid ' + (dm ? `${cat.color}38` : `${cat.color}28`),
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    color: cat.color, boxShadow: `0 3px 12px ${cat.color}28`,
                  }}>
                    <Megaphone size={18} aria-hidden />
                  </div>

                  {/* Title + category */}
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 9.5, fontWeight: 800, letterSpacing: '0.1em', textTransform: 'uppercase', color: cat.color, marginBottom: 3 }}>
                      {cat.label}
                    </div>
                    <div style={{ fontSize: 14.5, fontWeight: 800, color: dm ? '#ffffff' : '#0a0820', letterSpacing: '-0.02em', lineHeight: 1.3, fontFamily: '"Poppins","SF Pro Display",sans-serif' }}>
                      {notice.title}
                    </div>
                  </div>

                  {ago && (
                    <span style={{ fontSize: 10, color: sub, flexShrink: 0, whiteSpace: 'nowrap' }}>{ago}</span>
                  )}
                </div>

                {/* Body */}
                {notice.body && (
                  <div style={{ padding: '12px 16px 14px' }}>
                    <div style={{ fontSize: 13, color: sub, lineHeight: 1.75 }}>{notice.body}</div>
                    {notice.cta && notice.ctaPath?.startsWith('/') && (
                      <button
                        onClick={() => navigate(notice.ctaPath)}
                        style={{
                          display: 'inline-flex', alignItems: 'center', gap: 4,
                          marginTop: 10, fontSize: 12, fontWeight: 700,
                          color: cat.color, background: 'none', border: 'none',
                          cursor: 'pointer', padding: 0,
                        }}
                      >
                        {notice.cta}
                        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden><polyline points="9 18 15 12 9 6"/></svg>
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}