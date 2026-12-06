import React, { useState, useEffect, useRef } from 'react';
import ReactDOM from 'react-dom';

function Portal({ children }) {
  return ReactDOM.createPortal(children, document.body);
}

function LocalityPicker({
  city,
  knownLocalities,
  hasKnown,
  selected,
  onChange,
  darkMode,
  inputBorder,
  inputBg,
  textColor,
  subText,
  labelStyle,
  mutedIcon,
  autoOpen,
  attempted,
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [activeZone, setActiveZone] = useState(null); // null = zone grid view
  const searchRef = useRef(null);

  useEffect(() => {
    if (autoOpen) {
      setOpen(true);
    }
  }, [autoOpen]);

  const pick = (loc) => {
    onChange([loc]);
    setOpen(false);
    setSearch('');
    setActiveZone(null);
  };

  const close = () => {
    setOpen(false);
    setSearch('');
    setActiveZone(null);
  };

  const accent = '#6366f1';
  const current = selected[0] ?? null;
  const empty = !current;
  const hairline = darkMode ? 'rgba(255,255,255,0.09)' : 'rgba(30,27,75,0.08)';
  const cardBase = darkMode ? '#1b1b33' : '#ffffff';

  const zones = Object.keys(knownLocalities);
  const allLocalities = zones.flatMap((z) => knownLocalities[z]);
  const totalCount = allLocalities.length;

  // When searching, flatten all zones and filter
  const searchResults = search.trim()
    ? allLocalities.filter((l) => l.toLowerCase().includes(search.toLowerCase()))
    : null;

  const isSearching = !!search.trim();
  const zoneLocalities = activeZone ? knownLocalities[activeZone] || [] : [];

  useEffect(() => {
    if (open) setTimeout(() => searchRef.current?.focus(), 80);
  }, [open]);

  // Reset zone view when search is cleared
  useEffect(() => {
    if (!search.trim()) setActiveZone(null);
  }, [search]);

  useEffect(() => {
    if (!open) return;

    const onKey = (e) => {
      if (e.key === 'Escape') {
        if (activeZone && !search) setActiveZone(null);
        else close();
      }
    };

    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, activeZone, search]);

  if (!hasKnown) return null;

  const errLocality = attempted && empty;
  const triggerBorder = errLocality ? 'rgba(239,68,68,0.6)' : inputBorder;

  // Zone colour palette
  const zoneColors = ['#6366f1', '#f59e0b', '#10b981', '#ef4444', '#8b5cf6', '#06b6d4', '#f97316'];
  const zoneColor = (i) => zoneColors[i % zoneColors.length];

  return (
    <div style={{ marginBottom: 14 }}>
      <style>{`
        .loc-card {
          position: relative; overflow: hidden;
          padding: 12px 10px 10px; border-radius: 14px;
          cursor: pointer; transition: all 0.18s cubic-bezier(0.22,1,0.36,1);
          display: flex; flex-direction: column; align-items: center; gap: 6px;
          font-family: inherit; -webkit-tap-highlight-color: transparent;
          text-align: center; border: none; outline: none;
        }
        .loc-card:active { transform: scale(0.96) !important; }
        .loc-card.loc-sel {
          background: linear-gradient(135deg, #6366f1, #4f46e5) !important;
          border-color: transparent !important;
          box-shadow: 0 6px 20px rgba(99,102,241,0.5), inset 0 1px 0 rgba(255,255,255,0.18) !important;
        }
        .zone-card {
          position: relative; overflow: hidden; border-radius: 16px;
          cursor: pointer; transition: all 0.18s cubic-bezier(0.22,1,0.36,1);
          display: flex; flex-direction: column; gap: 6px;
          padding: 14px 12px 12px; font-family: inherit;
          text-align: left;
          -webkit-tap-highlight-color: transparent; border: none; outline: none;
        }
        .zone-card:active { transform: scale(0.97) !important; }
        .zone-card:hover, .loc-tile:hover { transform: translateY(-2px); }
        .loc-tile:active { transform: scale(0.97); }
        .loc-search:focus {
          border-color: #6366f1 !important;
          box-shadow: 0 0 0 4px rgba(99,102,241, 0.15);
        }
        @media (hover: none) { .zone-card:hover, .loc-tile:hover { transform: none; } }
        @keyframes loc-pop {
          from { opacity: 0; transform: scale(0.96) translateY(8px); }
          to { opacity: 1; transform: scale(1) translateY(0); }
        }
        @keyframes loc-slide-in {
          from { opacity: 0; transform: translateX(18px); }
          to { opacity: 1; transform: translateX(0); }
        }
      `}</style>

      <label style={{ ...labelStyle, marginBottom: 6 }}>Area in {city}</label>
      <button
        type="button"
        onClick={() => setOpen(true)}
        style={{
          width: '100%',
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          padding: '13px 14px',
          borderRadius: 12,
          cursor: 'pointer',
          border: `1.5px solid ${triggerBorder}`,
          background: inputBg,
          fontFamily: 'inherit',
          transition: 'border-color 0.2s',
          boxSizing: 'border-box',
          boxShadow: errLocality ? '0 0 0 3px rgba(239,68,68,0.10)' : undefined,
        }}
      >
        <svg
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke={errLocality ? 'rgba(239,68,68,0.6)' : accent}
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          style={{ flexShrink: 0 }}
        >
          <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
          <polyline points="9 22 9 12 15 12 15 22" />
        </svg>

        <span
          style={{
            flex: 1,
            textAlign: 'left',
            fontSize: 15,
            color: empty ? subText : textColor,
            fontWeight: empty ? 400 : 600,
          }}
        >
          {empty ? 'Select your area...' : current}
        </span>

        {!empty && (
          <svg
            width="13"
            height="13"
            viewBox="0 0 24 24"
            fill="none"
            stroke={accent}
            strokeWidth="3"
            strokeLinecap="round"
          >
            <polyline points="20 6 9 17 4 12" />
          </svg>
        )}

        <svg
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke={mutedIcon}
          strokeWidth="2.5"
          strokeLinecap="round"
        >
          <polyline points="6 9 12 15 18 9" />
        </svg>
      </button>

      {errLocality && (
        <p
          style={{
            fontSize: 12,
            color: 'rgba(239,68,68,0.75)',
            marginTop: 6,
            marginBottom: 0,
            fontWeight: 500,
          }}
        >
          Pick the area in {city} you'd like to meet in.
        </p>
      )}

      {open && (
        <Portal>
          <div
            onPointerDown={close}
            style={{
              position: 'fixed',
              inset: 0,
              zIndex: 99998,
              background: darkMode ? 'rgba(4,4,14,0.66)' : 'rgba(20,18,50,0.42)',
              backdropFilter: 'blur(10px) saturate(1.1)',
              WebkitBackdropFilter: 'blur(10px) saturate(1.1)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: 16,
            }}
          >
            <div
              onPointerDown={(e) => e.stopPropagation()}
              style={{
                position: 'relative',
                overflow: 'hidden',
                width: '100%',
                maxWidth: 420,
                background: darkMode
                  ? 'linear-gradient(180deg, #1c1c38 0%, #12121f 46%)'
                  : 'linear-gradient(180deg, #f6f5ff 0%, #ffffff 44%)',
                borderRadius: 30,
                padding: '24px 20px 20px',
                boxShadow: darkMode
                  ? '0 40px 100px rgba(0,0,0,0.65), inset 0 1px 0 rgba(255,255,255,0.08)'
                  : '0 40px 100px rgba(30,27,75,0.30), inset 0 1px 0 rgba(255,255,255,0.9)',
                border: darkMode
                  ? '1px solid rgba(255,255,255,0.08)'
                  : '1px solid rgba(99,102,241,0.14)',
                fontFamily: 'inherit',
                zIndex: 99999,
                animation: 'loc-pop 0.26s cubic-bezier(0.22,1,0.36,1) both',
                maxHeight: 'calc(100dvh - 32px)',
                display: 'flex',
                flexDirection: 'column',
              }}
            >
              <div
                aria-hidden
                style={{
                  position: 'absolute',
                  top: -90,
                  left: '50%',
                  transform: 'translateX(-50%)',
                  width: 340,
                  height: 200,
                  pointerEvents: 'none',
                  background: `radial-gradient(closest-side, ${accent}${darkMode ? '40' : '26'}, transparent)`,
                }}
              />

              {/* Header */}
              <div
                style={{
                  position: 'relative',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 12,
                  marginBottom: 18,
                  flexShrink: 0,
                }}
              >
                {activeZone && !isSearching && (
                  <button
                    type="button"
                    aria-label="Back"
                    onClick={() => setActiveZone(null)}
                    style={{
                      width: 36,
                      height: 36,
                      borderRadius: '50%',
                      border: `1px solid ${hairline}`,
                      background: darkMode ? 'rgba(255,255,255,0.06)' : '#fff',
                      boxShadow: darkMode ? 'none' : '0 2px 8px rgba(30,27,75,0.08)',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      color: textColor,
                      flexShrink: 0,
                    }}
                  >
                    <svg
                      width="14"
                      height="14"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <polyline points="15 18 9 12 15 6" />
                    </svg>
                  </button>
                )}

                <div style={{ flex: 1, minWidth: 0 }}>
                  <div
                    style={{
                      fontSize: 10.5,
                      fontWeight: 700,
                      letterSpacing: '0.16em',
                      textTransform: 'uppercase',
                      color: accent,
                      marginBottom: 5,
                    }}
                  >
                    {city}
                  </div>
                  <div
                    style={{
                      fontSize: 21,
                      fontWeight: 800,
                      color: textColor,
                      letterSpacing: '-0.035em',
                      lineHeight: 1.12,
                    }}
                  >
                    {isSearching
                      ? 'Search results'
                      : activeZone === 'Nearby'
                      ? `Towns near ${city}`
                      : activeZone
                      ? `${activeZone} ${city}`
                      : 'Choose your area'}
                  </div>
                  <div style={{ fontSize: 12, color: subText, marginTop: 4 }}>
                    {isSearching
                      ? `${searchResults.length} match${searchResults.length !== 1 ? 'es' : ''}`
                      : activeZone
                      ? `${zoneLocalities.length} ${activeZone === 'Nearby' ? 'places' : 'neighbourhoods'}`
                      : `${zones.filter((z) => z !== 'Nearby').length} zones · ${totalCount} areas`}
                  </div>
                </div>

                <button
                  type="button"
                  aria-label="Close"
                  onClick={close}
                  style={{
                    width: 36,
                    height: 36,
                    borderRadius: '50%',
                    border: `1px solid ${hairline}`,
                    background: darkMode ? 'rgba(255,255,255,0.06)' : 'rgba(30,27,75,0.04)',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: subText,
                    flexShrink: 0,
                    alignSelf: 'flex-start',
                  }}
                >
                  <svg
                    width="13"
                    height="13"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                  >
                    <line x1="18" y1="6" x2="6" y2="18" />
                    <line x1="6" y1="6" x2="18" y2="18" />
                  </svg>
                </button>
              </div>

              {/* Search box */}
              <div style={{ position: 'relative', marginBottom: 16, flexShrink: 0 }}>
                <span
                  style={{
                    position: 'absolute',
                    left: 15,
                    top: '50%',
                    transform: 'translateY(-50%)',
                    pointerEvents: 'none',
                    display: 'flex',
                  }}
                >
                  <svg
                    width="15"
                    height="15"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke={mutedIcon}
                    strokeWidth="2"
                    strokeLinecap="round"
                  >
                    <circle cx="11" cy="11" r="8" />
                    <line x1="21" y1="21" x2="16.65" y2="16.65" />
                  </svg>
                </span>
                <input
                  ref={searchRef}
                  className="loc-search"
                  type="text"
                  placeholder="Search all areas..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  style={{
                    width: '100%',
                    boxSizing: 'border-box',
                    padding: '13px 40px 13px 42px',
                    fontSize: 14,
                    borderRadius: 16,
                    border: `1px solid ${hairline}`,
                    background: darkMode ? 'rgba(255,255,255,0.05)' : 'rgba(30,27,75,0.035)',
                    color: textColor,
                    outline: 'none',
                    fontFamily: 'inherit',
                    transition: 'border-color 0.15s, box-shadow 0.15s',
                  }}
                />
                {search && (
                  <button
                    type="button"
                    onPointerDown={(e) => {
                      e.preventDefault();
                      setSearch('');
                    }}
                    style={{
                      position: 'absolute',
                      right: 12,
                      top: '50%',
                      transform: 'translateY(-50%)',
                      background: 'none',
                      border: 'none',
                      cursor: 'pointer',
                      padding: 2,
                      color: mutedIcon,
                      display: 'flex',
                    }}
                  >
                    <svg
                      width="12"
                      height="12"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.5"
                      strokeLinecap="round"
                    >
                      <line x1="18" y1="6" x2="6" y2="18" />
                      <line x1="6" y1="6" x2="18" y2="18" />
                    </svg>
                  </button>
                )}
              </div>

              {/* Content scrollable */}
              <div
                style={{
                  position: 'relative',
                  overflowY: 'auto',
                  flex: 1,
                  overscrollBehavior: 'contain',
                  padding: '4px 8px 12px',
                  margin: '0 -8px',
                }}
              >
                {/* Search mode — flat list across all zones */}
                {isSearching && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                    {searchResults.length === 0 ? (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 12, padding: '8px 2px' }}>
                        <div
                          style={{
                            fontSize: 13,
                            color: subText,
                            textAlign: 'center',
                            padding: '8px 0',
                          }}
                        >
                          No areas match "{search}"
                        </div>
                        <button
                          type="button"
                          onPointerDown={(e) => {
                            e.preventDefault();
                            pick(search.trim());
                          }}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 10,
                            padding: '13px 14px',
                            borderRadius: 12,
                            cursor: 'pointer',
                            border: `1.5px solid ${accent}44`,
                            background: darkMode ? 'rgba(99,102,241,0.10)' : 'rgba(99,102,241,0.06)',
                            fontFamily: 'inherit',
                            textAlign: 'left',
                          }}
                        >
                          <svg
                            width="14"
                            height="14"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke={accent}
                            strokeWidth="2.2"
                            strokeLinecap="round"
                          >
                            <circle cx="12" cy="12" r="10" />
                            <line x1="12" y1="8" x2="12" y2="16" />
                            <line x1="8" y1="12" x2="16" y2="12" />
                          </svg>
                          <span style={{ fontSize: 14, color: accent, fontWeight: 600 }}>
                            Use "{search.trim()}" as my area
                          </span>
                        </button>
                      </div>
                    ) : (
                      searchResults.map((loc) => {
                        const sel = loc === current;
                        // Find which zone this loc belongs to
                        const zone = zones.find((z) => knownLocalities[z].includes(loc));
                        return (
                          <button
                            key={loc}
                            type="button"
                            onClick={() => pick(loc)}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: 10,
                              padding: '12px 14px',
                              borderRadius: 12,
                              cursor: 'pointer',
                              border: `1.5px solid ${sel ? accent : hairline}`,
                              background: sel ? `${accent}18` : 'transparent',
                              fontFamily: 'inherit',
                              textAlign: 'left',
                              marginBottom: 4,
                            }}
                          >
                            <svg
                              width="13"
                              height="13"
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke={sel ? accent : mutedIcon}
                              strokeWidth="2.2"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              style={{ flexShrink: 0 }}
                            >
                              <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
                              <polyline points="9 22 9 12 15 12 15 22" />
                            </svg>
                            <span
                              style={{
                                flex: 1,
                                fontSize: 14,
                                fontWeight: sel ? 700 : 500,
                                color: sel ? accent : textColor,
                              }}
                            >
                              {loc}
                            </span>
                            {zone && (
                              <span
                                style={{
                                  fontSize: 10,
                                  color: subText,
                                  fontWeight: 600,
                                  padding: '2px 7px',
                                  borderRadius: 6,
                                  background: darkMode ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.05)',
                                }}
                              >
                                {zone}
                              </span>
                            )}
                            {sel && (
                              <svg
                                width="13"
                                height="13"
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke={accent}
                                strokeWidth="3"
                                strokeLinecap="round"
                              >
                                <polyline points="20 6 9 17 4 12" />
                              </svg>
                            )}
                          </button>
                        );
                      })
                    )}
                  </div>
                )}

                {/* Zone compass — shown when not searching and no active zone */}
                {!isSearching &&
                  !activeZone &&
                  (() => {
                    // Fixed compass: N top-center, W mid-left, Central mid-center, E mid-right, S bottom-center
                    const COMPASS_POS = {
                      North: '1 / 2',
                      South: '3 / 2',
                      East: '2 / 3',
                      West: '2 / 1',
                      Central: '2 / 2',
                    };
                    const DIR_ICONS = {
                      // Mountain peak — cool northern highlands
                      North: (
                        <>
                          <polyline points="2 20 8 8 12 14 16 8 22 20" />
                          <line x1="2" y1="20" x2="22" y2="20" />
                        </>
                      ),
                      // Waves — warm coastal south
                      South: (
                        <>
                          <path d="M2 16c2-2 4-2 6 0s4 2 6 0 4-2 6 0" />
                          <path d="M2 20c2-2 4-2 6 0s4 2 6 0 4-2 6 0" />
                          <path d="M12 3v6" />
                          <circle cx="12" cy="2" r="1" fill="currentColor" />
                        </>
                      ),
                      // Rising sun on horizon — east
                      East: (
                        <>
                          <path d="M12 8a4 4 0 1 1 0 8 4 4 0 0 1 0-8z" />
                          <line x1="12" y1="2" x2="12" y2="4" />
                          <line x1="20.07" y1="5.93" x2="18.66" y2="7.34" />
                          <line x1="3.93" y1="5.93" x2="5.34" y2="7.34" />
                          <line x1="2" y1="12" x2="4" y2="12" />
                          <line x1="22" y1="12" x2="20" y2="12" />
                          <line x1="6.34" y1="16.66" x2="5.34" y2="17.66" />
                          <line x1="17.66" y1="16.66" x2="18.66" y2="17.66" />
                          <line x1="12" y1="20" x2="12" y2="22" />
                        </>
                      ),
                      // Horizon sunset — west
                      West: (
                        <>
                          <path d="M17 12a5 5 0 0 0-10 0" />
                          <line x1="12" y1="2" x2="12" y2="4" />
                          <line x1="4.22" y1="4.22" x2="5.64" y2="5.64" />
                          <line x1="2" y1="12" x2="4" y2="12" />
                          <line x1="20" y1="12" x2="22" y2="12" />
                          <line x1="18.36" y1="5.64" x2="19.78" y2="4.22" />
                          <line x1="2" y1="17" x2="22" y2="17" />
                        </>
                      ),
                      // City skyline — central urban hub
                      Central: (
                        <>
                          <rect x="3" y="10" width="4" height="11" />
                          <rect x="10" y="6" width="4" height="15" />
                          <rect x="17" y="13" width="4" height="8" />
                          <path d="M1 21h22" />
                          <line x1="12" y1="2" x2="12" y2="6" />
                          <line x1="10" y1="4" x2="14" y2="4" />
                        </>
                      ),
                    };
                    const ZONE_COLORS = {
                      North: '#6366f1',
                      South: '#10b981',
                      East: '#f59e0b',
                      West: '#8b5cf6',
                      Central: '#ef4444',
                    };
                    const nearbyLocs = knownLocalities['Nearby'];
                    const nearbySelected = nearbyLocs?.includes(current);
                    const ringColor = darkMode
                      ? 'rgba(165,160,255,0.18)'
                      : 'rgba(99,102,241,0.17)';
                    const notSureVal = `Near ${city}`;
                    const notSureSel = current === notSureVal;

                    const compassCard = (zone, i) => {
                      const locs = knownLocalities[zone];
                      if (!locs) return null;
                      const color = ZONE_COLORS[zone];
                      const hasSelected = locs.includes(current);
                      const isHub = zone === 'Central';
                      const [row, col] = COMPASS_POS[zone].split('/');

                      return (
                        <button
                          key={zone}
                          type="button"
                          className="zone-card"
                          onClick={() => setActiveZone(zone)}
                          style={{
                            gridRow: row,
                            gridColumn: col,
                            zIndex: 1,
                            alignItems: 'center',
                            justifyContent: 'center',
                            textAlign: 'center',
                            gap: 0,
                            minHeight: 100,
                            padding: '14px 6px 12px',
                            borderRadius: 22,
                            border: `1px solid ${hasSelected ? 'transparent' : isHub ? `${color}59` : hairline}`,
                            background: hasSelected
                              ? `linear-gradient(150deg, ${color}, ${color}cc)`
                              : `linear-gradient(180deg, ${color}${darkMode ? '24' : '14'} 0%, ${color}06 100%), ${cardBase}`,
                            boxShadow: hasSelected
                              ? `0 12px 26px ${color}55, inset 0 1px 0 rgba(255,255,255,0.3)`
                              : isHub
                              ? `0 0 0 5px ${color}12, 0 10px 26px ${color}2a`
                              : darkMode
                              ? '0 8px 20px rgba(0,0,0,0.38)'
                              : '0 8px 22px rgba(30,27,75,0.08)',
                            animation: `loc-pop 0.36s cubic-bezier(0.22,1,0.36,1) ${i * 55}ms backwards`,
                          }}
                        >
                          <span
                            style={{
                              width: 38,
                              height: 38,
                              borderRadius: 13,
                              marginBottom: 9,
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              background: hasSelected ? 'rgba(255,255,255,0.22)' : `${color}1f`,
                              boxShadow: hasSelected ? 'none' : `inset 0 0 0 1px ${color}26`,
                            }}
                          >
                            <svg
                              width="18"
                              height="18"
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke={hasSelected ? '#fff' : color}
                              strokeWidth="1.8"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              style={{ color: hasSelected ? '#fff' : color }}
                            >
                              {DIR_ICONS[zone]}
                            </svg>
                          </span>
                          <div
                            style={{
                              fontSize: 13.5,
                              fontWeight: 700,
                              color: hasSelected ? '#fff' : textColor,
                              letterSpacing: '-0.02em',
                              lineHeight: 1.15,
                            }}
                          >
                            {zone}
                          </div>
                          <div
                            style={{
                              fontSize: 10.5,
                              fontWeight: 500,
                              marginTop: 3,
                              maxWidth: '100%',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                              color: hasSelected ? 'rgba(255,255,255,0.88)' : subText,
                            }}
                          >
                            {hasSelected ? current : `${locs.length} areas`}
                          </div>
                          {hasSelected && (
                            <span
                              style={{
                                position: 'absolute',
                                top: 9,
                                right: 9,
                                width: 17,
                                height: 17,
                                borderRadius: '50%',
                                background: '#fff',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                              }}
                            >
                              <svg
                                width="9"
                                height="9"
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke={color}
                                strokeWidth="3.4"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                              >
                                <polyline points="20 6 9 17 4 12" />
                              </svg>
                            </span>
                          )}
                        </button>
                      );
                    };

                    return (
                      <div>
                        <div style={{ position: 'relative' }}>
                          {/* Compass rose backdrop rings and crosshair behind the cards */}
                          <div aria-hidden style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}>
                            <div
                              style={{
                                position: 'absolute',
                                left: '50%',
                                top: '50%',
                                height: '100%',
                                aspectRatio: '1/1',
                                transform: 'translate(-50%, -50%)',
                                borderRadius: '50%',
                                border: `1px dashed ${ringColor}`,
                              }}
                            />
                            <div
                              style={{
                                position: 'absolute',
                                left: '50%',
                                top: '50%',
                                height: '62%',
                                aspectRatio: '1/1',
                                transform: 'translate(-50%, -50%)',
                                borderRadius: '50%',
                                border: `1px solid ${ringColor}`,
                              }}
                            />
                            <div
                              style={{
                                position: 'absolute',
                                left: '50%',
                                top: 0,
                                bottom: 0,
                                width: 1,
                                background: `linear-gradient(180deg, transparent, ${ringColor} 18%, ${ringColor} 82%, transparent)`,
                              }}
                            />
                            <div
                              style={{
                                position: 'absolute',
                                top: '50%',
                                left: 0,
                                right: 0,
                                height: 1,
                                background: `linear-gradient(90deg, transparent, ${ringColor} 14%, ${ringColor} 86%, transparent)`,
                              }}
                            />
                          </div>

                          <div
                            style={{
                              position: 'relative',
                              display: 'grid',
                              gridTemplateColumns: 'repeat(3, 1fr)',
                              gridTemplateRows: 'repeat(3, auto)',
                              gap: 10,
                            }}
                          >
                            {['North', 'West', 'Central', 'East', 'South'].map(compassCard)}
                          </div>
                        </div>

                        {/* Nearby — full-width banner below compass */}
                        {nearbyLocs && (
                          <button
                            type="button"
                            className="zone-card"
                            onClick={() => setActiveZone('Nearby')}
                            style={{
                              width: '100%',
                              marginTop: 14,
                              flexDirection: 'row',
                              alignItems: 'center',
                              gap: 14,
                              padding: '16px 18px',
                              borderRadius: 22,
                              border: '1px solid rgba(34,211,238,0.40)',
                              background: nearbySelected
                                ? 'linear-gradient(120deg, #0e7490, #22d3ee)'
                                : 'radial-gradient(120% 160% at 0% 0%, rgba(34,211,238,0.30) 0%, transparent 55%), linear-gradient(120deg, #0f172a 0%, #12394a 100%)',
                              boxShadow: nearbySelected
                                ? '0 14px 30px rgba(8,47,73,0.32), inset 0 1px 0 rgba(255,255,255,0.10)'
                                : '0 14px 30px rgba(8,47,73,0.32), inset 0 1px 0 rgba(255,255,255,0.08)',
                              animation: 'loc-pop 0.36s cubic-bezier(0.22,1,0.36,1) 300ms backwards',
                            }}
                          >
                            <span
                              style={{
                                width: 42,
                                height: 42,
                                borderRadius: 14,
                                flexShrink: 0,
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                background: 'rgba(255,255,255,0.12)',
                                boxShadow: 'inset 0 0 0 1px rgba(255,255,255,0.14)',
                              }}
                            >
                              <svg
                                width="18"
                                height="18"
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke={nearbySelected ? '#fff' : '#67e8f9'}
                                strokeWidth="2"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                              >
                                <polygon points="3 11 22 2 13 21 11 13 3 11" />
                              </svg>
                            </span>
                            <div style={{ flex: 1, textAlign: 'left', minWidth: 0 }}>
                              <div
                                style={{
                                  fontSize: 14,
                                  fontWeight: 800,
                                  color: '#fff',
                                  letterSpacing: '-0.02em',
                                }}
                              >
                                Towns near {city}
                              </div>
                              <div
                                style={{
                                  fontSize: 11,
                                  color: 'rgba(255,255,255,0.7)',
                                  fontWeight: 500,
                                  marginTop: 3,
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                  whiteSpace: 'nowrap',
                                }}
                              >
                                {nearbySelected
                                  ? current
                                  : `${nearbyLocs.length} places outside ${city}`}
                              </div>
                            </div>
                            <span
                              style={{
                                width: 28,
                                height: 28,
                                borderRadius: '50%',
                                flexShrink: 0,
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                background: 'rgba(255,255,255,0.14)',
                              }}
                            >
                              {nearbySelected ? (
                                <svg
                                  width="13"
                                  height="13"
                                  viewBox="0 0 24 24"
                                  fill="none"
                                  stroke="#fff"
                                  strokeWidth="3"
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                >
                                  <polyline points="20 6 9 17 4 12" />
                                </svg>
                              ) : (
                                <svg
                                  width="13"
                                  height="13"
                                  viewBox="0 0 24 24"
                                  fill="none"
                                  stroke="#fff"
                                  strokeWidth="2.5"
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                >
                                  <polyline points="9 18 15 12 9 6" />
                                </svg>
                              )}
                            </span>
                          </button>
                        )}

                        {/* My locality isn't listed — compass view */}
                        <div style={{ marginTop: 20, display: 'flex', alignItems: 'center', gap: 12 }}>
                          <span style={{ flex: 1, height: 1, background: hairline }} />
                          <span style={{ fontSize: 11.5, color: subText, fontWeight: 500 }}>
                            Can't find your locality?
                          </span>
                          <span style={{ flex: 1, height: 1, background: hairline }} />
                        </div>
                        <button
                          type="button"
                          onClick={() => pick(notSureVal)}
                          style={{
                            width: '100%',
                            marginTop: 12,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: 8,
                            padding: '12px 16px',
                            borderRadius: 14,
                            cursor: 'pointer',
                            fontFamily: 'inherit',
                            border: `1px solid ${notSureSel ? accent : hairline}`,
                            background: notSureSel ? `${accent}18` : 'transparent',
                            transition: 'all 0.15s cubic-bezier(0.22,1,0.36,1)',
                          }}
                        >
                          <svg
                            width="13"
                            height="13"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke={notSureSel ? accent : subText}
                            strokeWidth="2.2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          >
                            <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
                            <circle cx="12" cy="10" r="3" />
                          </svg>
                          <span
                            style={{
                              fontSize: 12.5,
                              fontWeight: 700,
                              color: notSureSel ? accent : textColor,
                              letterSpacing: '-0.01em',
                            }}
                          >
                            {notSureSel ? `Saved as "Near ${city}"` : "My locality isn't listed"}
                          </span>
                          {notSureSel && (
                            <svg
                              width="12"
                              height="12"
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke={accent}
                              strokeWidth="3"
                              strokeLinecap="round"
                            >
                              <polyline points="20 6 9 17 4 12" />
                            </svg>
                          )}
                        </button>
                      </div>
                    );
                  })()}

                {/* Locality grid — shown when a zone is active and not searching */}
                {!isSearching &&
                  activeZone &&
                  (() => {
                    const zoneColor = {
                      North: '#6366f1',
                      South: '#10b981',
                      East: '#f59e0b',
                      West: '#8b5cf6',
                      Central: '#ef4444',
                      Nearby: '#06b6d4',
                    }[activeZone] || accent;
                    const notSureVal = `Near ${city}`;
                    const notSureSel = current === notSureVal;

                    return (
                      <>
                        <div
                          style={{
                            display: 'grid',
                            gridTemplateColumns: 'repeat(2, 1fr)',
                            gap: 10,
                          }}
                        >
                          {zoneLocalities.map((loc, i) => {
                            const sel = loc === current;
                            return (
                              <button
                                key={loc}
                                type="button"
                                className="loc-tile"
                                onClick={() => pick(loc)}
                                style={{
                                  position: 'relative',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'space-between',
                                  gap: 8,
                                  minHeight: 54,
                                  padding: '12px 14px',
                                  borderRadius: 16,
                                  cursor: 'pointer',
                                  border: `1px solid ${sel ? 'transparent' : hairline}`,
                                  background: sel
                                    ? `linear-gradient(150deg, ${zoneColor}, ${zoneColor}cc)`
                                    : `linear-gradient(180deg, ${zoneColor}${darkMode ? '16' : '0d'} 0%, transparent 100%), ${cardBase}`,
                                  boxShadow: sel
                                    ? `0 10px 22px ${zoneColor}50, inset 0 1px 0 rgba(255,255,255,0.28)`
                                    : darkMode
                                    ? '0 4px 12px rgba(0,0,0,0.3)'
                                    : '0 4px 14px rgba(30,27,75,0.06)',
                                  fontFamily: 'inherit',
                                  textAlign: 'left',
                                  transition: 'transform 0.18s cubic-bezier(0.22,1,0.36,1), box-shadow 0.18s',
                                  animation: `loc-pop 0.3s cubic-bezier(0.22,1,0.36,1) ${Math.min(i, 10) * 28}ms backwards`,
                                }}
                              >
                                <span
                                  style={{
                                    fontSize: 13,
                                    fontWeight: 600,
                                    color: sel ? '#fff' : textColor,
                                    lineHeight: 1.3,
                                    letterSpacing: '-0.01em',
                                  }}
                                >
                                  {loc}
                                </span>
                                {sel ? (
                                  <span
                                    style={{
                                      width: 18,
                                      height: 18,
                                      borderRadius: '50%',
                                      background: '#fff',
                                      display: 'flex',
                                      alignItems: 'center',
                                      justifyContent: 'center',
                                      flexShrink: 0,
                                    }}
                                  >
                                    <svg
                                      width="10"
                                      height="10"
                                      viewBox="0 0 24 24"
                                      fill="none"
                                      stroke={zoneColor}
                                      strokeWidth="3.4"
                                      strokeLinecap="round"
                                      strokeLinejoin="round"
                                    >
                                      <polyline points="20 6 9 17 4 12" />
                                    </svg>
                                  </span>
                                ) : (
                                  <span
                                    style={{
                                      width: 6,
                                      height: 6,
                                      borderRadius: '50%',
                                      background: zoneColor,
                                      opacity: 0.5,
                                      flexShrink: 0,
                                    }}
                                  />
                                )}
                              </button>
                            );
                          })}
                        </div>

                        {/* My locality isn't listed — zone drill-down view */}
                        <div style={{ marginTop: 20, display: 'flex', alignItems: 'center', gap: 12 }}>
                          <span style={{ flex: 1, height: 1, background: hairline }} />
                          <span style={{ fontSize: 11.5, color: subText, fontWeight: 500 }}>
                            Can't find your locality?
                          </span>
                          <span style={{ flex: 1, height: 1, background: hairline }} />
                        </div>
                        <button
                          type="button"
                          onClick={() => pick(notSureVal)}
                          style={{
                            width: '100%',
                            marginTop: 12,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: 8,
                            padding: '12px 16px',
                            borderRadius: 14,
                            cursor: 'pointer',
                            fontFamily: 'inherit',
                            border: `1px solid ${notSureSel ? zoneColor : hairline}`,
                            background: notSureSel ? `${zoneColor}18` : 'transparent',
                            transition: 'all 0.15s cubic-bezier(0.22,1,0.36,1)',
                          }}
                        >
                          <svg
                            width="13"
                            height="13"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke={notSureSel ? zoneColor : subText}
                            strokeWidth="2.2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          >
                            <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
                            <circle cx="12" cy="10" r="3" />
                          </svg>
                          <span
                            style={{
                              fontSize: 12.5,
                              fontWeight: 700,
                              color: notSureSel ? zoneColor : textColor,
                              letterSpacing: '-0.01em',
                            }}
                          >
                            {notSureSel ? `Saved as "Near ${city}"` : "My locality isn't listed"}
                          </span>
                          {notSureSel && (
                            <svg
                              width="12"
                              height="12"
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke={zoneColor}
                              strokeWidth="3"
                              strokeLinecap="round"
                            >
                              <polyline points="20 6 9 17 4 12" />
                            </svg>
                          )}
                        </button>
                      </>
                    );
                  })()}
              </div>
            </div>
          </div>
        </Portal>
      )}
    </div>
  );
}

export default LocalityPicker;
