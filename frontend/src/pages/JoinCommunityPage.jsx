import React, { useState } from 'react';
import { useTheme } from '../context/ThemeContext';
import { ExternalLink, X } from 'lucide-react';

const WA_ICON = () => (
  <svg width="28" height="28" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
    <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z" />
  </svg>
);

const TG_ICON = () => (
  <svg width="28" height="28" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
    <path d="M11.944 0A12 12 0 0 0 0 12a12 12 0 0 0 12 12 12 12 0 0 0 12-12A12 12 0 0 0 12 0a12 12 0 0 0-.056 0zm4.962 7.224c.1-.002.321.023.465.14a.506.506 0 0 1 .171.325c.016.093.036.306.02.472-.18 1.898-.962 6.502-1.36 8.627-.168.9-.499 1.201-.82 1.23-.696.065-1.225-.46-1.9-.902-1.056-.693-1.653-1.124-2.678-1.8-1.185-.78-.417-1.21.258-1.91.177-.184 3.247-2.977 3.307-3.23.007-.032.014-.15-.056-.212s-.174-.041-.249-.024c-.106.024-1.793 1.14-5.061 3.345-.48.33-.913.49-1.302.48-.428-.008-1.252-.241-1.865-.44-.752-.245-1.349-.374-1.297-.789.027-.216.325-.437.893-.663 3.498-1.524 5.83-2.529 6.998-3.014 3.332-1.386 4.025-1.627 4.476-1.635z" />
  </svg>
);

const LANGUAGES = [
  { code: 'en', label: 'English', flag: '🇬🇧' },
  { code: 'te', label: 'Telugu', flag: '🇮🇳' },
  { code: 'ta', label: 'Tamil', flag: '🇮🇳' },
  { code: 'kn', label: 'Kannada', flag: '🇮🇳' },
  { code: 'hi', label: 'Hindi', flag: '🇮🇳' },
];

const COMMUNITIES = [
  {
    id: 'wa',
    color: '#25d366',
    gfrom: '#25d366',
    gto: '#128c7e',
    Icon: WA_ICON,
    label: 'WhatsApp',
    desc: 'Exchange tips with other Companions, ask questions and grow together.',
    urls: {
      en: 'https://chat.whatsapp.com/example-en',
      te: 'https://chat.whatsapp.com/example-te',
      ta: 'https://chat.whatsapp.com/example-ta',
      kn: 'https://chat.whatsapp.com/example-kn',
      hi: 'https://chat.whatsapp.com/example-hi',
    },
  },
  {
    id: 'tg',
    color: '#229ED9',
    gfrom: '#229ED9',
    gto: '#1c8fdb',
    Icon: TG_ICON,
    label: 'Telegram',
    desc: 'Get notified first when rates, features or rules change.',
    urls: {
      en: 'https://t.me/example-en',
      te: 'https://t.me/example-te',
      ta: 'https://t.me/example-ta',
      kn: 'https://t.me/example-kn',
      hi: 'https://t.me/example-hi',
    },
  },
];

export default function JoinCommunityPage() {
  const { darkMode: dm } = useTheme();
  const [picker, setPicker] = useState(null); // community id being picked

  const bg     = dm ? '#07070e' : '#f0f2f8';
  const card   = dm ? 'rgba(255,255,255,0.038)' : '#ffffff';
  const head   = dm ? '#eef2ff' : '#0f172a';
  const muted  = dm ? 'rgba(255,255,255,0.38)' : '#64748b';
  const border = dm ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.065)';

  const activeCommunity = COMMUNITIES.find(c => c.id === picker);

  const openLink = (url) => {
    window.open(url, '_blank', 'noopener,noreferrer');
    setPicker(null);
  };

  return (
    <div style={{
      minHeight: '100dvh',
      background: bg,
      fontFamily: '"Inter","SF Pro Text",sans-serif',
      position: 'relative',
      overflow: 'hidden',
    }}>
      {/* Top glow */}
      <div aria-hidden style={{
        position: 'fixed', top: -180, left: '50%', transform: 'translateX(-50%)',
        width: 500, height: 360,
        background: dm
          ? 'radial-gradient(ellipse, rgba(99,102,241,0.15) 0%, transparent 68%)'
          : 'radial-gradient(ellipse, rgba(99,102,241,0.09) 0%, transparent 68%)',
        pointerEvents: 'none', zIndex: 0,
      }} />

      <div style={{ position: 'relative', zIndex: 1, maxWidth: 460, margin: '0 auto', padding: '0 18px 56px' }}>
        
        {/* Purpose banner */}
        <div style={{
          marginTop: 24, marginBottom: 24,
          borderRadius: 20,
          padding: '24px 22px',
          background: dm
            ? 'linear-gradient(145deg, rgba(99,102,241,0.13), rgba(139,92,246,0.07))'
            : 'linear-gradient(145deg, rgba(99,102,241,0.08), rgba(139,92,246,0.04))',
          border: '1px solid ' + (dm ? 'rgba(99,102,241,0.18)' : 'rgba(99,102,241,0.11)'),
        }}>
          <div style={{ fontSize: 28, marginBottom: 12 }}>👥</div>
          <div style={{ fontSize: 17, fontWeight: 800, color: head, letterSpacing: '-.025em', marginBottom: 8, lineHeight: 1.3 }}>
            Built for Bloop Companions
          </div>
          <div style={{ fontSize: 13.5, color: muted, lineHeight: 1.7 }}>
            A space for Companions to swap tips, ask questions and hear about rate or feature changes before anyone else.
          </div>
        </div>

        {/* Cards */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {COMMUNITIES.map(c => (
            <div
              key={c.id}
              onClick={() => setPicker(c.id)}
              style={{
                borderRadius: 20, overflow: 'hidden',
                background: card, border: '1px solid ' + border,
                boxShadow: dm ? '0 4px 24px rgba(0,0,0,0.5)' : '0 2px 16px rgba(0,0,0,0.055)',
                cursor: 'pointer',
                transition: 'transform 0.15s ease, box-shadow 0.15s ease',
              }}
              onMouseEnter={e => { e.currentTarget.style.transform = 'translateY(-2px)'; e.currentTarget.style.boxShadow = dm ? '0 12px 40px rgba(0,0,0,0.6)' : '0 6px 28px rgba(0,0,0,0.09)'; }}
              onMouseLeave={e => { e.currentTarget.style.transform = 'translateY(0)'; e.currentTarget.style.boxShadow = dm ? '0 4px 24px rgba(0,0,0,0.5)' : '0 2px 16px rgba(0,0,0,0.055)'; }}
            >
              <div style={{ height: 2.5, background: `linear-gradient(90deg,${c.gfrom},${c.gto})` }} />
              
              <div style={{ padding: '20px 20px 0', display: 'flex', alignItems: 'center', gap: 16 }}>
                <div style={{
                  width: 60, height: 60, borderRadius: 18, flexShrink: 0,
                  background: `linear-gradient(135deg,${c.gfrom}20,${c.gto}20)`,
                  border: '1.5px solid ' + `${c.color}28`,
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  color: c.color, boxShadow: `0 6px 18px ${c.color}1a`,
                }}>
                  <c.Icon />
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 15.5, fontWeight: 800, color: head, letterSpacing: '-.02em', marginBottom: 2 }}>{c.label}</div>
                  <div style={{ fontSize: 11.5, color: muted, fontWeight: 500 }}>{LANGUAGES.length} languages available</div>
                </div>
              </div>
              
              <div style={{ padding: '10px 20px 0', fontSize: 13, color: dm ? 'rgba(255,255,255,0.5)' : '#475569', lineHeight: 1.6 }}>
                {c.desc}
              </div>
              
              <div style={{ padding: '16px 20px 20px' }}>
                <div style={{
                  display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 7,
                  background: `linear-gradient(135deg,${c.gfrom},${c.gto})`,
                  borderRadius: 13, padding: '13px 20px',
                  fontSize: 13.5, fontWeight: 800, color: '#fff', letterSpacing: '-.01em',
                  boxShadow: `0 4px 16px ${c.color}3a`,
                }}>
                  Join <ExternalLink size={13} strokeWidth={2.5} />
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Language picker modal */}
      {picker && (
        <>
          {/* Backdrop */}
          <div
            onClick={() => setPicker(null)}
            style={{
              position: 'fixed', inset: 0, zIndex: 100,
              background: 'rgba(0,0,0,0.6)',
              backdropFilter: 'blur(6px)',
              WebkitBackdropFilter: 'blur(6px)',
            }}
          />
          
          {/* Modal */}
          <div style={{
            position: 'fixed', top: '50%', left: '50%',
            transform: 'translate(-50%,-50%)',
            zIndex: 101,
            width: 'calc(100% - 40px)', maxWidth: 360,
            background: dm ? '#13131e' : '#ffffff',
            borderRadius: 24,
            padding: '24px 20px 20px',
            boxShadow: '0 24px 64px rgba(0,0,0,0.4)',
            border: '1px solid ' + border,
          }}>
            {/* Modal header */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 20 }}>
              <div>
                <div style={{ fontSize: 16, fontWeight: 800, color: head, letterSpacing: '-.02em' }}>
                  Choose your language
                </div>
                <div style={{ fontSize: 12, color: muted, marginTop: 2 }}>
                  {activeCommunity?.label} community
                </div>
              </div>
              <button
                onClick={() => setPicker(null)}
                style={{
                  background: dm ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.05)',
                  border: '1px solid ' + border,
                  borderRadius: 10, width: 32, height: 32,
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  cursor: 'pointer', color: muted, flexShrink: 0,
                }}
              >
                <X size={15} />
              </button>
            </div>

            {/* Language list */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {LANGUAGES.map(lang => (
                <button
                  key={lang.code}
                  onClick={() => openLink(activeCommunity.urls[lang.code])}
                  style={{
                    display: 'flex', alignItems: 'center', gap: 12,
                    background: dm ? 'rgba(255,255,255,0.04)' : '#f8fafc',
                    border: '1px solid ' + border,
                    borderRadius: 14, padding: '12px 14px',
                    cursor: 'pointer', textAlign: 'left', width: '100%',
                    transition: 'background 0.15s',
                  }}
                  onMouseEnter={e => e.currentTarget.style.background = dm ? 'rgba(255,255,255,0.08)' : '#f1f5f9'}
                  onMouseLeave={e => e.currentTarget.style.background = dm ? 'rgba(255,255,255,0.04)' : '#f8fafc'}
                >
                  <div style={{
                    width: 36, height: 36, borderRadius: 10, flexShrink: 0,
                    background: `linear-gradient(135deg,${activeCommunity.gfrom}20,${activeCommunity.gto}20)`,
                    border: '1px solid ' + `${activeCommunity.color}25`,
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    color: activeCommunity.color,
                  }}>
                    <div style={{ transform: 'scale(0.65)', transformOrigin: 'center' }}>
                      <activeCommunity.Icon />
                    </div>
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 14, fontWeight: 800, color: head, letterSpacing: '-.01em' }}>
                      {lang.label}
                    </div>
                    <div style={{ fontSize: 11, color: muted, marginTop: 1 }}>{lang.flag} {activeCommunity.label}</div>
                  </div>
                  <ExternalLink size={14} strokeWidth={2} color={muted} />
                </button>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  );
}