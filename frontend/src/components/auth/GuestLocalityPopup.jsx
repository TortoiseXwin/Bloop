import React, { useState, useEffect } from 'react';
import { useTheme } from '../../context/ThemeContext';
import { PREF_CITIES, CITY_LOCALITIES } from '../../config/matchPrefs';
import { profileAPI, localityAPI } from '../../api';
import { refreshUser } from '../../utils/user';

const CITIES = PREF_CITIES.filter((c) => c !== 'Anywhere');
const NULL_CITY = '_other_city_';
const NULL_LOCALITY = '_other_area_';

export default function GuestLocalityPopup({ city: preselectedCity, onComplete }) {
  const { darkMode: dm } = useTheme();
  const [city, setCity] = useState(preselectedCity || '');
  const [locality, setLocality] = useState('');
  const [localities, setLocalities] = useState([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!city || city === NULL_CITY) {
      setLocalities([]);
      return;
    }

    localityAPI
      .getLocalities(city)
      .then((r) => setLocalities(r.data?.localities || []))
      .catch(() => setLocalities(CITY_LOCALITIES[city]?.map((n) => ({ name: n })) || []));
  }, [city]);

  useEffect(() => {
    setLocality('');
  }, [city]);

  const canConfirm = city !== '' && locality !== '';

  const handleConfirm = async () => {
    if (!canConfirm || saving) return;
    setSaving(true);
    setError('');

    const cityVal = city === NULL_CITY ? null : city;
    const localityVal = locality === NULL_LOCALITY ? null : locality;

    try {
      await profileAPI.updateProfile({ city: cityVal, locality: localityVal });
      try {
        const existing = JSON.parse(localStorage.getItem('matchPrefs') || '{}');
        localStorage.setItem(
          'matchPrefs',
          JSON.stringify({
            ...existing,
            city: cityVal,
            locality: localityVal,
          })
        );
      } catch (err) {
        console.error('[guest-locality] could not persist matchPrefs:', err?.message || err);
      }
      await refreshUser();
      onComplete();
    } catch {
      setError('Could not save. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  /* tokens */
  const cardBg = dm ? '#111118' : '#ffffff';
  const text = dm ? '#f1f5f9' : '#0f172a';
  const sub = dm ? 'rgba(226,232,240,0.62)' : '#64748b';
  const danger = dm ? '#f87171' : '#dc2626';
  const bdr = dm ? 'rgba(255,255,255,0.10)' : '#e2e8f0';
  const inputBg = dm ? 'rgba(255,255,255,0.07)' : '#ffffff';

  const selectStyle = {
    width: '100%',
    padding: '12px 14px',
    borderRadius: 12,
    border: `1.5px solid ${bdr}`,
    background: inputBg,
    color: text,
    fontSize: 14,
    fontWeight: 600,
    fontFamily: 'inherit',
    outline: 'none',
    cursor: 'pointer',
    appearance: 'none',
    WebkitAppearance: 'none',
    backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='${dm ? '%23888' : '%2364748b'}' stroke-width='2.5' stroke-linecap='round'%3E%3Cpolyline points='6 9 12 15 18 9'/%3E%3C/svg%3E")`,
    backgroundRepeat: 'no-repeat',
    backgroundPosition: 'right 14px center',
    paddingRight: 38,
  };

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 9998,
        background: dm ? 'rgba(0,0,0,0.72)' : 'rgba(0,0,0,0.48)',
        display: 'flex',
        alignItems: 'flex-end',
        justifyContent: 'center',
        backdropFilter: 'blur(6px)',
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: 480,
          background: cardBg,
          borderRadius: '24px 24px 0 0',
          padding: '0 0 max(env(safe-area-inset-bottom, 0px), 24px)',
          boxShadow: dm
            ? '0 -12px 48px rgba(0,0,0,0.70), 0 0 0 1px rgba(255,255,255,0.06)'
            : '0 -4px 32px rgba(0,0,0,0.12)',
        }}
      >
        {/* Handle */}
        <div style={{ display: 'flex', justifyContent: 'center', padding: '12px 0 4px' }}>
          <div
            style={{
              width: 36,
              height: 4,
              borderRadius: 2,
              background: dm ? 'rgba(255,255,255,0.14)' : 'rgba(0,0,0,0.10)',
            }}
          />
        </div>

        {/* Header */}
        <div style={{ padding: '16px 24px 0', textAlign: 'center' }}>
          <div style={{ fontSize: 18, fontWeight: 800, color: text, marginBottom: 4 }}>
            Where are you based?
          </div>
          <p style={{ margin: '0 0 18px', fontSize: 13, color: sub }}>
            Pick your city and area to discover people nearby.
          </p>
        </div>

        {/* Fields */}
        <div style={{ padding: '0 24px', display: 'flex', flexDirection: 'column', gap: 12 }}>
          {/* City */}
          <div>
            <label
              style={{
                display: 'block',
                fontSize: 11,
                fontWeight: 700,
                color: sub,
                textTransform: 'uppercase',
                letterSpacing: '0.07em',
                marginBottom: 6,
              }}
            >
              City
            </label>
            <div style={{ position: 'relative' }}>
              <select value={city} onChange={(e) => setCity(e.target.value)} style={selectStyle}>
                <option value="" disabled>
                  Select your city
                </option>
                {CITIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
                <option value={NULL_CITY}>My city isn't listed</option>
              </select>
            </div>
          </div>

          {/* Locality — shown once city is picked */}
          {city !== '' && (
            <div>
              <label
                style={{
                  display: 'block',
                  fontSize: 11,
                  fontWeight: 700,
                  color: sub,
                  textTransform: 'uppercase',
                  letterSpacing: '0.07em',
                  marginBottom: 6,
                }}
              >
                Area / Locality
              </label>
              <div style={{ position: 'relative' }}>
                <select
                  value={locality}
                  onChange={(e) => setLocality(e.target.value)}
                  style={selectStyle}
                >
                  <option value="" disabled>
                    Select your area
                  </option>
                  {localities.map((l) => (
                    <option key={l.id ?? l.name} value={l.name}>
                      {l.name}
                    </option>
                  ))}
                  <option value={NULL_LOCALITY}>Other / Not sure</option>
                </select>
              </div>
            </div>
          )}

          {/* Error */}
          {error && (
            <p style={{ margin: 0, fontSize: 12, color: danger, fontWeight: 600 }}>{error}</p>
          )}

          {/* Confirm */}
          <button
            onClick={handleConfirm}
            disabled={!canConfirm || saving}
            style={{
              marginTop: 4,
              width: '100%',
              padding: 16,
              border: 'none',
              borderRadius: 14,
              background: canConfirm
                ? 'linear-gradient(180deg, #6366f1 0%, #4f46e5 100%)'
                : dm
                ? 'rgba(255,255,255,0.08)'
                : 'rgba(0,0,0,0.07)',
              color: canConfirm ? '#fff' : sub,
              fontSize: 15,
              fontWeight: 700,
              cursor: canConfirm ? 'pointer' : 'not-allowed',
              boxShadow: canConfirm ? '0 4px 16px rgba(79,70,229,0.38)' : 'none',
              transition: 'all 0.18s',
              opacity: saving ? 0.7 : 1,
            }}
          >
            {saving
              ? 'Saving...'
              : canConfirm
              ? 'Confirm location'
              : 'Pick your city and area first'}
          </button>

          <p
            style={{
              margin: '4px 0 0',
              fontSize: 11.5,
              color: sub,
              textAlign: 'center',
              lineHeight: 1.5,
            }}
          >
            Your location is only used to show nearby people — never shared publicly.
          </p>
        </div>
      </div>
    </div>
  );
}
