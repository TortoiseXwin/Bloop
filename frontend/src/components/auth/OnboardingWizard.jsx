import React, { useState, useEffect, useRef } from 'react';
import { useTheme } from '../../context/ThemeContext';
import BottomSheet from '../shared/BottomSheet';
import LocalityPicker from './onboarding/LocalityPicker';
import VibeGrid from './onboarding/VibeGrid';
import { profileAPI, localityAPI } from '../../api';
import COUNTRIES, { getCountryCode, detectCountry } from '../../utils/countries';
import { searchCities } from '../../utils/cities';
import AGES from '../../utils/countries';
import ReactCountryFlag from 'react-country-flag';
import { CITY_LOCALITIES, PREF_PURPOSE_OPTS, PREF_MOOD_OPTS } from '../../config/matchPrefs';
import VoiceRecorder from '../profile/VoiceRecorder';
import useDraftAutosave from '../../hooks/useDraftAutosave';
import usePublicConfig from '../../hooks/usePublicConfig';

const INDIA_LANGUAGES = [
  { code: 'hi', label: 'Hindi', script: 'हिन्दी' },
  { code: 'ta', label: 'Tamil', script: 'தமிழ்' },
  { code: 'te', label: 'Telugu', script: 'తెలుగు' },
  { code: 'kn', label: 'Kannada', script: 'ಕನ್ನಡ' },
  { code: 'ml', label: 'Malayalam', script: 'മലയാളം' },
  { code: 'bn', label: 'Bengali', script: 'বাংলা' },
  { code: 'mr', label: 'Marathi', script: 'मराठी' },
  { code: 'gu', label: 'Gujarati', script: 'ગુજરાતી' },
];

const OTHER_LANGUAGES = [
  'English', 'Spanish', 'French', 'Arabic', 'Portuguese',
  'German', 'Chinese', 'Japanese', 'Korean', 'Russian',
  'Italian', 'Turkish', 'Dutch', 'Urdu', 'Swahili',
];

export default function OnboardingWizard({ user, onComplete }) {
  const { darkMode } = useTheme();
  const { config: pubConfig } = usePublicConfig();
  const promoCoins = pubConfig?.referee_reward?.PROMO_COINS ?? 50;
  const [step, setStep] = useState(1);
  const [loading, setLoading] = useState(false);
  const [voiceIntro, setVoiceIntro] = useState(
    user?.voice_intro_url
      ? { voice_intro_url: user.voice_intro_url, voice_intro_duration_sec: user.voice_intro_duration_sec }
      : null
  );
  const voiceRef = useRef(null);
  const [voiceUi, setVoiceUi] = useState({ phase: user?.voice_intro_url ? 'saved' : 'compose', failed: false });
  const [error, setError] = useState('');

  useEffect(() => {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = 'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap';
    document.head.appendChild(link);
    return () => {
      try {
        document.head.removeChild(link);
      } catch {}
    };
  }, []);

  const [attempted, setAttempted] = useState(false);

  const calcAge = (dobStr) => {
    if (!dobStr) return '';
    const today = new Date();
    const birth = new Date(dobStr);
    let a = today.getFullYear() - birth.getFullYear();
    const m = today.getMonth() - birth.getMonth();
    if (m < 0 || (m === 0 && today.getDate() < birth.getDate())) a--;
    return String(a);
  };

  const handleDobChange = (val) => {
    setDob(val);
    setAge(calcAge(val));
  };

  // Step 1
  const [gender, setGender] = useState('');
  const [dob, setDob] = useState('');
  const [age, setAge] = useState('');

  // Step 2
  const [country, setCountry] = useState('');
  const [countrySearch, setCountrySearch] = useState('');
  const [showCountryDd, setShowCountryDd] = useState(false);
  const [city, setCity] = useState('');
  const [citySearch, setCitySearch] = useState('');
  const [showCityDd, setShowCityDd] = useState(false);
  const [citySheetSearch, setCitySheetSearch] = useState('');
  const [showLocalitySheet, setShowLocalitySheet] = useState(false);
  const [localities, setLocalities] = useState([]);
  const [knownLocalities, setKnownLocalities] = useState({});
  const [referralCode, setReferralCode] = useState('');
  const [noReferral, setNoReferral] = useState(false);

  const openLocalityOnLoad = useRef(false);

  useEffect(() => {
    if (!city) {
      setKnownLocalities({});
      return;
    }
    localityAPI
      .getLocalities(city)
      .then((r) => {
        const rawLocs = r.data?.localities || [];
        // Group by zone name so the compass UI shows North/South/East/West/Central
        const grouped = {};
        rawLocs.forEach((l) => {
          const z = l.zone || 'Other';
          (grouped[z] = grouped[z] || []).push(l.name);
        });
        const COMPASS_ZONES = ['North', 'South', 'East', 'West', 'Central'];
        const hasCompassZones = COMPASS_ZONES.some((z) => grouped[z]?.length > 0);
        const zoned = hasCompassZones ? grouped : CITY_LOCALITIES[city] || {};
        setKnownLocalities(zoned);
        if (openLocalityOnLoad.current && Object.keys(zoned).length > 0) {
          openLocalityOnLoad.current = false;
          setTimeout(() => {
            setShowLocalitySheet(true);
            setTimeout(() => setShowLocalitySheet(false), 100);
          }, 2000);
        }
      })
      .catch(() => {
        const zoned = CITY_LOCALITIES[city] || {};
        setKnownLocalities(zoned);
        if (openLocalityOnLoad.current && Object.keys(zoned).length > 0) {
          openLocalityOnLoad.current = false;
          setTimeout(() => {
            setShowLocalitySheet(true);
            setTimeout(() => setShowLocalitySheet(false), 100);
          }, 2000);
        }
      });
  }, [city]);

  // Step 3 two-phase: mother tongue first, then extra languages
  const [primaryLang, setPrimaryLang] = useState('');
  const [extraLangs, setExtraLangs] = useState([]);
  const [langPhase, setLangPhase] = useState(1); // 1 = mother tongue, 2 = other langs
  const languages = primaryLang ? [primaryLang, ...extraLangs] : [];
  const toggleExtra = (l) =>
    setExtraLangs((prev) => (prev.includes(l) ? prev.filter((x) => x !== l) : [...prev, l]));

  // Step 4
  const [purpose, setPurpose] = useState('Exploring');
  const [mood, setMood] = useState('Exploring');

  // Dropdown trigger refs
  const countryDdRef = useRef(null);

  // Theme
  const bg = darkMode ? '#09090f' : '#faf9f6';
  const cardBg = darkMode ? 'rgba(255,255,255,0.04)' : 'rgba(255,255,255,0.72)';
  const textColor = darkMode ? '#f1f5f9' : '#0f172a';
  const subText = darkMode ? 'rgba(200,196,255,0.55)' : 'rgba(60,50,120,0.5)';
  const inputBg = darkMode ? 'rgba(255,255,255,0.07)' : 'rgba(255,255,255,0.7)';
  const inputBorder = darkMode ? 'rgba(255,255,255,0.12)' : 'rgba(99,102,241,0.2)';
  const mutedIcon = darkMode ? 'rgba(255,255,255,0.3)' : 'rgba(0,0,0,0.3)';
  const ddBg = darkMode ? '#0f172a' : '#fff';

  const ff = '"Inter", system-ui, -apple-system, sans-serif';
  const inputStyle = {
    width: '100%',
    padding: '13px 14px',
    fontSize: '15px',
    borderRadius: '12px',
    border: `1.5px solid ${inputBorder}`,
    background: inputBg,
    color: textColor,
    outline: 'none',
    transition: 'border-color 0.2s',
    boxSizing: 'border-box',
    fontFamily: ff,
    WebkitAppearance: 'none',
  };
  const labelStyle = {
    fontSize: '13px',
    fontWeight: '600',
    color: subText,
    marginBottom: '6px',
    display: 'block',
    letterSpacing: '-0.01em',
  };
  const genderColor = { male: '#3B82F6', female: '#EC4899' };
  const genderShadow = { male: 'rgba(59,130,246,0.3)', female: 'rgba(236,72,153,0.3)' };
  const ddRowStyle = {
    padding: '13px 14px',
    fontSize: '15px',
    cursor: 'pointer',
    color: textColor,
    display: 'flex',
    alignItems: 'center',
    gap: 10,
  };

  const TOTAL_STEPS = 7;
  const stepNames = ['About you', 'Location', 'Language', 'Purpose', 'Vibe', 'Voice', 'Referral'];
  const stepTitles = [
    'Tell us about yourself',
    'Where do you live?',
    langPhase === 1 ? "What's your mother tongue?" : 'Any other languages?',
    'What brings you here?',
    "What's your vibe?",
    'Let them hear you',
    'One last thing',
  ];
  const stepSubs = [
    "We'll use this to find your best matches.",
    "We'll connect you with people nearby.",
    langPhase === 1
      ? 'Pick the language you grew up speaking.'
      : 'Select any other languages you chat in. You can skip this.',
    'This helps us match you with the right people.',
    'How are you feeling right now?',
    'Record a short intro so people hear the real you. It shows on your profile and card.',
    "A friend's code gives you both 50 free coins to start.",
  ];

  // Dropdown open helpers
  const openCountryDd = () => setShowCountryDd(true);

  // Country/city now use BottomSheet which handles its own close — no pointer listener needed.
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    let cancelled = false;
    profileAPI
      .getOnboardingDraft()
      .then(({ data }) => {
        const d = data?.draft;
        if (cancelled || !d) return d;
        setGender(d.gender || '');
        if (d.dob) {
          setDob(d.dob);
          setAge(calcAge(d.dob));
        } else if (d.age) setAge(d.age);
        if (d.country) {
          setCountry(d.country);
          setCountrySearch(d.country);
        }
        if (d.city) {
          setCity(d.city);
          setCitySearch(d.city);
        }
        setLocalities(d.localities || []);
        setPrimaryLang(d.primaryLang || '');
        setExtraLangs(d.extraLangs || []);
        if (d.purpose) setPurpose(d.purpose);
        if (d.mood) setMood(d.mood);
        setReferralCode(d.referralCode || '');
        setNoReferral(!!d.noReferral);
        setLangPhase(d.langPhase === 2 ? 2 : 1);
        setStep(d.step || 1);
        return d;
      })
      .catch(() => null)
      .then((d) => {
        if (cancelled) return;
        setHydrated(true);
        if (!d?.country) {
          detectCountry()
            .then((c) => {
              if (c && !cancelled) {
                setCountry((prev) => prev || c);
                setCountrySearch((prev) => prev || c);
              }
            })
            .catch(() => {});
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Save progress as you go (not just on Next/Back), so leaving mid-step resumes exactly here.
  useDraftAutosave(
    {
      step,
      langPhase,
      gender,
      dob,
      age,
      country,
      city,
      localities,
      primaryLang,
      extraLangs,
      purpose,
      mood,
      referralCode,
      noReferral,
    },
    (draft) => {
      profileAPI.saveOnboardingDraft(draft).catch(() => {});
    },
    hydrated
  );

  const filteredCountries = COUNTRIES.filter((c) =>
    c.name.toLowerCase().includes(countrySearch.toLowerCase())
  );

  // Step handlers
  const handleStep1 = () => {
    const n = Number(age);
    const invalid = !gender || !age || !Number.isInteger(n) || n < 18 || n > 120;
    if (invalid) {
      setAttempted(true);
      if (!gender) setError('Please select your gender.');
      else setError('Please enter your date of birth (must be 18 or older).');
      return;
    }
    setAttempted(false);
    setError('');
    setStep(2);
  };

  const handleStep2 = () => {
    if (!country || !city || (Object.keys(knownLocalities).length > 0 && localities.length === 0)) {
      setAttempted(true);
      if (!country) setError('Please select your country.');
      else if (!city) setError('Please select a city.');
      else setError('Please select your area in ' + city + '.');
      return;
    }
    setAttempted(false);
    setError('');
    setStep(3);
  };

  const handleComplete = async () => {
    setLoading(true);
    setError('');
    try {
      const ref = noReferral ? '' : referralCode.trim();
      const { data } = await profileAPI.completeOnboarding({
        gender,
        age: parseInt(age),
        ...(dob ? { dob } : {}),
        country,
        city,
        language: primaryLang,
        languages,
        ...(localities.length > 0 ? { locality: localities[0] } : {}),
        ...(ref && ref.length === 6 ? { referralCode: ref } : {}),
        ...(mood ? { match_mood: mood } : {}),
        ...(purpose ? { match_purpose: purpose } : {}),
      });
      try {
        const existing = JSON.parse(localStorage.getItem('matchPrefs') || '{}');
        localStorage.setItem(
          'matchPrefs',
          JSON.stringify({
            ...existing,
            purpose,
            mood,
            city,
            ...(localities.length > 0 ? { localities } : {}),
          })
        );
      } catch {}
      onComplete({ ...data.user, ...(voiceIntro || {}) });
    } catch (err) {
      const missing = err.response?.data?.missing;
      setError(
        missing?.length
          ? `Please fill in: ${missing.join(', ')}.`
          : err.response?.data?.error || 'Could not save profile. Try again.'
      );
    } finally {
      setLoading(false);
    }
  };

  // Unified footer navigation
  const [dir, setDir] = useState(1); // 1 = forward, -1 = backward
  const goBack = () => {
    setDir(-1);
    setError('');
    setAttempted(false);
    if (step === 3 && langPhase === 2) {
      setLangPhase(1);
    } else setStep((s) => s - 1);
  };

  const goNext = () => {
    setDir(1);
    if (step === 1) handleStep1();
    else if (step === 2) handleStep2();
    else if (step === 3 && langPhase === 1) {
      if (!primaryLang) {
        setError('Please pick your mother tongue.');
        return;
      }
      setError('');
      setLangPhase(2);
    } else if (step === 3 && langPhase === 2) {
      setError('');
      setLangPhase(1);
      setStep(4);
    } else if (step === 4) {
      setError('');
      setStep(5);
    } else if (step === 5) {
      setError('');
      setStep(6);
    } else if (step === 6) {
      if (!voiceIntro && !voiceUi.failed) {
        setError('Record your voice intro to continue.');
        return;
      }
      setError('');
      setStep(7);
    } else handleComplete();
  };

  // Step 6 needs a recording: until one is saved the footer button starts recording instead of moving on.
  // If recording can't start or saving fails, people may skip and add it later, so a technical problem never traps them.
  const voiceFailed = step === 6 && !voiceIntro && voiceUi.failed;
  const voiceGate = step === 6 && voiceUi.phase !== 'saved' && !voiceFailed;
  const voiceLabels = {
    recording: 'Recording...',
    review: 'Save your recording to continue',
    uploading: 'Saving...',
  };
  const ctaLabel =
    step === 1
      ? 'Next: Location'
      : step === 2
      ? 'Next: Language'
      : step === 3 && langPhase === 1
      ? 'Next: Other languages'
      : step === 3 && langPhase === 2
      ? 'Next: Purpose'
      : step === 4
      ? 'Next: Vibe'
      : step === 5
      ? 'Next: Voice intro'
      : step === 6
      ? 'Next: Referral'
      : loading
      ? 'Saving...'
      : 'Start matching';

  // Shared option-card style for gender / purpose / mood chips
  const optCard = (sel, color = '#6366f1', shadow = 'rgba(99,102,241,0.3)') => ({
    padding: '16px 10px',
    borderRadius: 14,
    cursor: 'pointer',
    minHeight: 110,
    border: sel ? `2px solid ${color}` : `1.5px solid ${inputBorder}`,
    background: sel ? (darkMode ? 'rgba(99,102,241,0.18)' : 'rgba(99,102,241,0.08)') : inputBg,
    color: sel ? color : textColor,
    transition: 'all 0.18s',
    boxShadow: sel ? `0 0 0 1px ${shadow}, 0 4px 16px ${shadow}` : 'none',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    gap: 6,
    transform: sel ? 'scale(1.03)' : 'scale(1)',
    fontWeight: 700,
    fontSize: 13,
    fontFamily: ff,
    WebkitTapHighlightColor: 'transparent',
  });

  if (!hydrated) return null;

  return (
    <>
      <style>{`
        .ob-outer { font-family: "Inter", system-ui, -apple-system, sans-serif; }
        /* Card uses flex-column: header (shrink 0) + body (flex 1, scrollable) + footer (shrink 0) */
        .ob-card { display: flex; flex-direction: column; max-height: calc(100dvh - 40px); }
        .ob-hdr { flex-shrink: 0; padding: 28px 28px 0; }
        .ob-body {
          flex: 1; overflow-y: auto; overflow-x: hidden;
          -webkit-overflow-scrolling: touch;
          overscroll-behavior: contain;
          padding: 14px 28px 4px;
        }
        .ob-body::-webkit-scrollbar { width: 3px; }
        .ob-body::-webkit-scrollbar-thumb { background: rgba(99,102,241,0.25); border-radius: 3px; }
        .ob-ftr { flex-shrink: 0; padding: 18px 28px 24px; }
        .ob-prof { flex-shrink: 0; margin: 14px 28px 0; padding: 0; }
        .ob-prof-head { display: flex; align-items: center; gap: 10px; margin-bottom: 10px; }
        .ob-prof-head::after { content: ''; flex: 1; height: 1px; background: linear-gradient(90deg, rgba(99,102,241,0.24), transparent); }
        .ob-prof-title { font-size: 10px; font-weight: 700; letter-spacing: 0.14em; text-transform: uppercase; }
        .ob-chips { display: flex; flex-wrap: wrap; gap: 6px; }
        .ob-chip {
          display: inline-flex; align-items: center; gap: 6px;
          height: 26px; padding: 0 11px 0 9px; border-radius: 999px;
          font-size: 11.5px; font-weight: 600; letter-spacing: -0.01em; white-space: nowrap;
        }
        .ob-chip svg { flex-shrink: 0; width: 12px; height: 12px; }
        .ob-chip b { font-weight: 500; opacity: 0.55; }

        /* Mobile: bottom sheet */
        @media (max-width: 480px) {
          .ob-outer {
            padding: 0 !important;
            align-items: stretch !important;
            justify-content: stretch !important;
          }
          .ob-card {
            max-width: 100% !important;
            width: 100% !important;
            border-radius: 0 !important;
            height: 100dvh !important;
            max-height: 100dvh !important;
            box-shadow: none !important;
            margin: 0 !important;
          }
          .ob-hdr { padding: max(22px, env(safe-area-inset-top, 22px)) 20px 0 !important; }
          .ob-body { padding: 10px 20px 4px !important; }
          .ob-prof { margin: 12px 20px 0 !important; }
          .ob-ftr {
            padding: 12px 20px max(20px, env(safe-area-inset-bottom)) !important;
          }
        }
        /* Very short screens */
        @media (max-height: 680px) {
          .ob-hdr { padding-top: 16px !important; }
        }
        /* Dropdown row tap state */
        .ob-dr:active { background: rgba(99,102,241,0.07) !important; }

        /* Step transition animations */
        @keyframes ob-in-fwd { from { opacity: 0; transform: translateX(28px); } to { opacity: 1; transform: translateX(0); } }
        @keyframes ob-in-back { from { opacity: 0; transform: translateX(-28px); } to { opacity: 1; transform: translateX(0); } }
        .ob-step-fwd { animation: ob-in-fwd 0.22s cubic-bezier(0.22,1,0.36,1) both; }
        .ob-step-back { animation: ob-in-back 0.22s cubic-bezier(0.22,1,0.36,1) both; }

        /* Focus rings for keyboard users */
        .ob-btn-back:focus-visible {
          outline: 2px solid #6366f1; outline-offset: 2px;
        }
        .ob-btn-next:focus-visible {
          outline: 2px solid #fff; outline-offset: 2px;
        }
        button:focus-visible {
          outline: 2px solid #6366f1; outline-offset: 2px; border-radius: 4px;
        }

        /* Nav buttons */
        .ob-btn-back {
          flex-shrink: 0; width: 54px; height: 54px; padding: 0; border-radius: 999px;
          display: flex; align-items: center; justify-content: center;
          border: 1px solid var(--ob-back-border);
          background: var(--ob-back-bg);
          color: var(--ob-back-color);
          cursor: pointer; font-family: inherit;
          -webkit-tap-highlight-color: transparent;
          position: relative; overflow: hidden;
          transition: background 0.2s, border-color 0.2s, color 0.2s, transform 0.18s;
        }
        .ob-btn-back:hover { background: var(--ob-back-bg-hover); color: var(--ob-back-color-hover); border-color: var(--ob-back-border-hover); }
        .ob-btn-back:not(:disabled):hover .ob-back-arrow { animation: ob-arrow-back 0.55s ease infinite; }
        .ob-btn-back:active { transform: scale(0.96); }
        .ob-back-arrow { display: inline-flex; }
        @keyframes ob-arrow-back {
          0% { transform: translateX(0); opacity: 1; }
          45% { transform: translateX(-7px); opacity: 0; }
          46% { transform: translateX(5px); opacity: 0; }
          100% { transform: translateX(0); opacity: 1; }
        }

        .ob-btn-next {
          flex: 1; min-width: 0; position: relative; overflow: hidden;
          display: flex; align-items: center; justify-content: space-between; gap: 10px;
          padding: 8px 8px 8px 24px; height: 54px; border-radius: 999px;
          border: none;
          background: linear-gradient(135deg, #6366f1 0%, #4f46e5 60%, #4338ca 100%);
          color: #fff; text-align: left;
          font-size: 14.5px; font-weight: 700; letter-spacing: -0.015em;
          cursor: pointer; font-family: inherit;
          -webkit-tap-highlight-color: transparent;
          box-shadow: 0 14px 28px -10px rgba(79,70,229,0.65), inset 0 1px 0 rgba(255,255,255,0.3);
          transition: box-shadow 0.22s, transform 0.18s cubic-bezier(0.34,1.56,0.64,1), filter 0.2s;
        }
        .ob-btn-next::after {
          content: ''; position: absolute; inset: 0; pointer-events: none;
          background: linear-gradient(105deg, transparent 40%, rgba(255,255,255,0.18) 50%, transparent 60%);
          transform: translateX(-100%);
          transition: transform 0s;
        }
        .ob-btn-next:not(:disabled):hover::after {
          transform: translateX(100%);
          transition: transform 0.55s ease;
        }
        .ob-btn-next:not(:disabled):hover {
          filter: brightness(1.07); transform: translateY(-1px);
          box-shadow: 0 18px 32px -10px rgba(79,70,229,0.75), inset 0 1px 0 rgba(255,255,255,0.32);
        }
        .ob-btn-next:not(:disabled):hover .ob-next-arrow svg { animation: ob-arrow-next 0.55s ease infinite; }
        .ob-btn-next:not(:disabled):active {
          transform: scale(0.97);
          box-shadow: 0 6px 14px -6px rgba(79,70,229,0.55), inset 0 1px 0 rgba(255,255,255,0.2);
        }
        .ob-btn-next:disabled {
          opacity: 0.6; box-shadow: none; filter: saturate(0.7);
          cursor: not-allowed; transform: none;
        }
        .ob-next-arrow {
          flex-shrink: 0; width: 38px; height: 38px; border-radius: 50%;
          display: inline-flex; align-items: center; justify-content: center;
          background: rgba(255,255,255,0.2); box-shadow: inset 0 0 0 1px rgba(255,255,255,0.18);
        }
        .ob-load { display: inline-flex; align-items: center; gap: 8px; margin: 0 auto; padding-right: 14px; }
        @keyframes ob-arrow-next {
          0% { transform: translateX(0); opacity: 1; }
          45% { transform: translateX(7px); opacity: 0; }
          46% { transform: translateX(-5px); opacity: 0; }
          100% { transform: translateX(0); opacity: 1; }
        }
        @keyframes ob-spin { to { transform: rotate(360deg); } }
      `}</style>

      <div
        className="ob-outer"
        style={{
          position: 'fixed',
          inset: 0,
          background: bg,
          zIndex: 1200,
          display: 'flex',
          alignItems: 'flex-start',
          justifyContent: 'center',
          '--ob-back-bg': darkMode ? 'rgba(255,255,255,0.04)' : 'rgba(255,255,255,0.75)',
          '--ob-back-bg-hover': darkMode ? 'rgba(255,255,255,0.08)' : 'rgba(99,102,241,0.07)',
          '--ob-back-border': darkMode ? 'rgba(255,255,255,0.12)' : 'rgba(30,27,75,0.10)',
          '--ob-back-border-hover': darkMode ? 'rgba(255,255,255,0.28)' : 'rgba(99,102,241,0.38)',
          '--ob-back-color': darkMode ? 'rgba(255,255,255,0.62)' : 'rgba(30,27,75,0.62)',
          '--ob-back-color-hover': darkMode ? 'rgba(255,255,255,0.92)' : '#312e81',
          overflowY: 'auto',
          padding: '20px 20px',
          paddingTop: 'max(20px, env(safe-area-inset-top))',
        }}
      >
        {/* Ambient glow — fixed so it stays put when the scroll container scrolls */}
        <div style={{ position: 'fixed', inset: 0, pointerEvents: 'none', overflow: 'hidden', zIndex: 0 }}>
          <div
            style={{
              position: 'absolute',
              width: 'min(700px, 100vw)',
              height: 'min(700px, 100vw)',
              borderRadius: '50%',
              top: '50%',
              left: '50%',
              transform: 'translate(-50%,-55%)',
              background: darkMode
                ? 'radial-gradient(ellipse, rgba(99,102,241,0.13) 0%, transparent 65%)'
                : 'radial-gradient(ellipse, rgba(99,102,241,0.09) 0%, transparent 65%)',
            }}
          />
        </div>

        {/* Card */}
        <div
          className="ob-card"
          style={{
            width: '100%',
            maxWidth: 420,
            background: cardBg,
            borderRadius: 28,
            backdropFilter: 'blur(24px)',
            WebkitBackdropFilter: 'blur(24px)',
            border: darkMode ? '1px solid rgba(255,255,255,0.08)' : '1px solid rgba(99,102,241,0.18)',
            boxShadow: darkMode ? '0 24px 80px rgba(0,0,0,0.5)' : '0 12px 48px rgba(99,102,241,0.12)',
            position: 'relative',
            zIndex: 1,
            fontFamily: ff,
            margin: 'auto 0',
            flexShrink: 0,
          }}
        >
          {/* Header: progress + title + subtitle + error */}
          <div className="ob-hdr">
            {/* Progress */}
            <div style={{ marginBottom: 18 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                <span
                  style={{
                    fontSize: 11,
                    fontWeight: 700,
                    color: subText,
                    letterSpacing: '0.07em',
                    textTransform: 'uppercase',
                  }}
                >
                  Step {step} of {TOTAL_STEPS}
                </span>
                <span style={{ fontSize: 11, fontWeight: 600, color: subText }}>{stepNames[step - 1]}</span>
              </div>
              <div
                style={{
                  height: 3,
                  borderRadius: 2,
                  background: darkMode ? 'rgba(255,255,255,0.08)' : 'rgba(99,102,241,0.12)',
                  overflow: 'hidden',
                }}
              >
                <div
                  style={{
                    height: '100%',
                    borderRadius: 2,
                    background: 'linear-gradient(90deg, #6366f1, #4f46e5)',
                    width: `${(step / TOTAL_STEPS) * 100}%`,
                    transition: 'width 0.4s cubic-bezier(0.4,0,0.2,1)',
                  }}
                />
              </div>
            </div>

            <h2
              style={{
                margin: '0 0 6px',
                fontWeight: 800,
                fontSize: 22,
                color: textColor,
                letterSpacing: '-0.03em',
                lineHeight: 1.2,
              }}
            >
              {stepTitles[step - 1]}
            </h2>
            <p style={{ margin: '0 0 14px', fontSize: 14, color: subText, lineHeight: 1.5 }}>
              {stepSubs[step - 1]}
            </p>

            {error && (
              <div
                style={{
                  padding: '11px 14px',
                  borderRadius: 12,
                  marginBottom: 10,
                  background: 'rgba(239,68,68,0.1)',
                  color: '#ef4444',
                  fontSize: 13,
                  fontWeight: 600,
                  border: '1px solid rgba(239,68,68,0.2)',
                }}
              >
                {error}
              </div>
            )}
          </div>

          {/* Scrollable body */}
          <div className={`ob-body ${dir === 1 ? 'ob-step-fwd' : 'ob-step-back'}`} key={step}>
            {/* Step 1: Gender + Age */}
            {step === 1 && (
              <>
                <div style={{ marginBottom: 16 }}>
                  <label style={labelStyle}>Gender</label>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                    {[
                      {
                        g: 'male',
                        label: 'Male',
                        sub: 'He / Him',
                        color: '#3B82F6',
                        shadow: 'rgba(59,130,246,0.28)',
                        gradSel: 'linear-gradient(135deg, #3B82F6, #1d4ed8)',
                        gradHov: darkMode ? 'rgba(59,130,246,0.12)' : 'rgba(59,130,246,0.06)',
                        icon: (sel) => (
                          <svg
                            width="28"
                            height="28"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke={sel ? '#fff' : '#3B82F6'}
                            strokeWidth="1.9"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          >
                            <circle cx="10" cy="14" r="5.2" />
                            <line x1="19" y1="5" x2="14.14" y2="9.86" />
                            <polyline points="15 5 19 5 19 9" />
                          </svg>
                        ),
                      },
                      {
                        g: 'female',
                        label: 'Female',
                        sub: 'She / Her',
                        color: '#EC4899',
                        shadow: 'rgba(236,72,153,0.28)',
                        gradSel: 'linear-gradient(135deg, #EC4899, #be185d)',
                        gradHov: darkMode ? 'rgba(236,72,153,0.12)' : 'rgba(236,72,153,0.06)',
                        icon: (sel) => (
                          <svg
                            width="28"
                            height="28"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke={sel ? '#fff' : '#EC4899'}
                            strokeWidth="1.9"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          >
                            <circle cx="12" cy="9.5" r="5.2" />
                            <line x1="12" y1="14.7" x2="12" y2="21" />
                            <line x1="9" y1="18.5" x2="15" y2="18.5" />
                          </svg>
                        ),
                      },
                    ].map(({ g, label, sub, color, shadow, gradSel, gradHov, icon }) => {
                      const sel = gender === g;
                      const errBorder = attempted && !gender;
                      return (
                        <button
                          key={g}
                          type="button"
                          onClick={() => {
                            setGender(g);
                            setAttempted(false);
                          }}
                          style={{
                            position: 'relative',
                            overflow: 'hidden',
                            display: 'flex',
                            flexDirection: 'column',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: 8,
                            padding: '20px 12px 18px',
                            borderRadius: 18,
                            cursor: 'pointer',
                            fontFamily: ff,
                            WebkitTapHighlightColor: 'transparent',
                            transition: 'all 0.2s cubic-bezier(0.22,1,0.36,1)',
                            border: sel
                              ? 'none'
                              : `1.5px solid ${
                                  errBorder
                                    ? 'rgba(239,68,68,0.6)'
                                    : darkMode
                                    ? 'rgba(255,255,255,0.09)'
                                    : `${color}28`
                                }`,
                            background: sel
                              ? gradSel
                              : errBorder
                              ? darkMode
                                ? 'rgba(239,68,68,0.07)'
                                : 'rgba(239,68,68,0.04)'
                              : darkMode
                              ? 'rgba(255,255,255,0.04)'
                              : gradHov,
                            boxShadow: sel
                              ? `0 8px 28px ${shadow}, inset 0 1px 0 rgba(255,255,255,0.18)`
                              : errBorder
                              ? '0 0 0 3px rgba(239,68,68,0.12)'
                              : darkMode
                              ? '0 2px 8px rgba(0,0,0,0.2)'
                              : `0 2px 12px ${color}14`,
                            transform: sel ? 'scale(1.03)' : 'scale(1)',
                          }}
                        >
                          {/* Icon circle */}
                          <span
                            style={{
                              width: 52,
                              height: 52,
                              borderRadius: 16,
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              background: sel
                                ? 'rgba(255,255,255,0.2)'
                                : darkMode
                                ? `${color}22`
                                : `${color}14`,
                              transition: 'background 0.2s',
                            }}
                          >
                            {icon(sel)}
                          </span>
                          {/* Label */}
                          <span
                            style={{
                              fontSize: 15,
                              fontWeight: 800,
                              color: sel ? '#fff' : textColor,
                              letterSpacing: '-0.02em',
                              lineHeight: 1,
                            }}
                          >
                            {label}
                          </span>
                          {/* Pronoun sub-label */}
                          <span
                            style={{
                              fontSize: 11,
                              fontWeight: 500,
                              color: sel ? 'rgba(255,255,255,0.7)' : subText,
                              letterSpacing: '0.01em',
                            }}
                          >
                            {sub}
                          </span>
                          {/* Selected checkmark */}
                          {sel && (
                            <span
                              style={{
                                position: 'absolute',
                                top: 10,
                                right: 10,
                                width: 20,
                                height: 20,
                                borderRadius: 10,
                                background: 'rgba(255,255,255,0.25)',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                              }}
                            >
                              <svg
                                width="10"
                                height="10"
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="#fff"
                                strokeWidth="3"
                                strokeLinecap="round"
                              >
                                <polyline points="20 6 9 17 4 12" />
                              </svg>
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <div style={{ marginBottom: 8 }}>
                  <label style={labelStyle}>Date of Birth</label>
                  <div style={{ position: 'relative' }}>
                    <input
                      type="date"
                      value={dob}
                      onChange={(e) => handleDobChange(e.target.value)}
                      max={(() => {
                        const d = new Date();
                        d.setFullYear(d.getFullYear() - 18);
                        return d.toISOString().split('T')[0];
                      })()}
                      min={(() => {
                        const d = new Date();
                        d.setFullYear(d.getFullYear() - 120);
                        return d.toISOString().split('T')[0];
                      })()}
                      style={{
                        ...inputStyle,
                        colorScheme: darkMode ? 'dark' : 'light',
                        borderColor: attempted && !age ? 'rgba(239,68,68,0.6)' : undefined,
                        boxShadow: attempted && !age ? '0 0 0 3px rgba(239,68,68,0.10)' : undefined,
                      }}
                    />
                    {age && (
                      <span
                        style={{
                          position: 'absolute',
                          right: 14,
                          top: '50%',
                          transform: 'translateY(-50%)',
                          fontSize: 12,
                          opacity: 0.55,
                          pointerEvents: 'none',
                        }}
                      >
                        {age} yrs
                      </span>
                    )}
                  </div>
                </div>
              </>
            )}

            {/* Step 2: Location + Referral */}
            {step === 2 && (
              <>
                {/* Country */}
                <div style={{ marginBottom: 12 }}>
                  <label style={labelStyle}>Country</label>
                  <button
                    type="button"
                    onPointerDown={() => {
                      setCountrySearch('');
                      setShowCountryDd(true);
                    }}
                    style={{
                      ...inputStyle,
                      width: '100%',
                      textAlign: 'left',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: 8,
                      paddingLeft: 14,
                      paddingRight: 14,
                      borderColor: attempted && !country ? 'rgba(239,68,68,0.6)' : undefined,
                      boxShadow: attempted && !country ? '0 0 0 3px rgba(239,68,68,0.10)' : undefined,
                    }}
                  >
                    {country && getCountryCode(country) ? (
                      <ReactCountryFlag
                        countryCode={getCountryCode(country)}
                        svg
                        style={{ width: 20, height: 14, borderRadius: 2, flexShrink: 0 }}
                      />
                    ) : (
                      <svg
                        width="14"
                        height="14"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke={mutedIcon}
                        strokeWidth="2"
                        strokeLinecap="round"
                        style={{ flexShrink: 0 }}
                      >
                        <circle cx="11" cy="11" r="8" />
                        <line x1="21" y1="21" x2="16.65" y2="16.65" />
                      </svg>
                    )}
                    <span
                      style={{
                        flex: 1,
                        fontSize: 15,
                        color: country
                          ? textColor
                          : darkMode
                          ? 'rgba(255,255,255,0.3)'
                          : 'rgba(0,0,0,0.3)',
                        fontWeight: country ? 600 : 400,
                      }}
                    >
                      {country || 'Select your country'}
                    </span>
                    {country && (
                      <svg
                        width="13"
                        height="13"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="#6366f1"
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
                </div>

                {/* Country bottom sheet */}
                <BottomSheet
                  open={showCountryDd}
                  onClose={() => setShowCountryDd(false)}
                  title="Select Country"
                  darkMode={darkMode}
                >
                  <div style={{ padding: '0 16px 10px', position: 'relative' }}>
                    <span
                      style={{
                        position: 'absolute',
                        left: 28,
                        top: '50%',
                        transform: 'translateY(-50%)',
                        display: 'flex',
                        pointerEvents: 'none',
                      }}
                    >
                      <svg
                        width="14"
                        height="14"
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
                      autoFocus
                      type="text"
                      placeholder="Search countries..."
                      value={countrySearch}
                      onChange={(e) => setCountrySearch(e.target.value)}
                      style={{ ...inputStyle, paddingLeft: 36 }}
                    />
                  </div>
                  <div style={{ overflowY: 'auto', flex: 1, overscrollBehavior: 'contain' }}>
                    {filteredCountries.length === 0 ? (
                      <div style={{ padding: 20, fontSize: 14, color: mutedIcon, textAlign: 'center' }}>
                        No countries found
                      </div>
                    ) : (
                      filteredCountries.map((c) => (
                        <div
                          key={c.name}
                          className="ob-dr"
                          onPointerDown={() => {
                            setCountry(c.name);
                            setCountrySearch(c.name);
                            setShowCountryDd(false);
                            setCity('');
                            setCitySearch('');
                          }}
                          style={{
                            ...ddRowStyle,
                            padding: '14px 20px',
                            borderBottom: `1px solid ${
                              darkMode ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.05)'
                            }`,
                          }}
                        >
                          {c.code && (
                            <ReactCountryFlag
                              countryCode={c.code}
                              svg
                              style={{ width: 20, height: 14, borderRadius: 2, flexShrink: 0 }}
                            />
                          )}
                          <span>{c.name}</span>
                        </div>
                      ))
                    )}
                  </div>
                </BottomSheet>

                {/* City — tappable field opens bottom sheet */}
                <div style={{ marginBottom: 12 }}>
                  <label style={labelStyle}>City</label>
                  <button
                    type="button"
                    disabled={!country}
                    onPointerDown={() => {
                      if (country) {
                        setCitySheetSearch('');
                        setShowCityDd(true);
                      }
                    }}
                    style={{
                      ...inputStyle,
                      width: '100%',
                      textAlign: 'left',
                      cursor: country ? 'pointer' : 'not-allowed',
                      display: 'flex',
                      alignItems: 'center',
                      gap: 8,
                      opacity: country ? 1 : 0.55,
                      paddingLeft: 14,
                      paddingRight: 14,
                      position: 'relative',
                      borderColor: attempted && country && !city ? 'rgba(239,68,68,0.6)' : undefined,
                      boxShadow:
                        attempted && country && !city ? '0 0 0 3px rgba(239,68,68,0.10)' : undefined,
                    }}
                  >
                    <svg
                      width="14"
                      height="14"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke={city ? '#6366f1' : mutedIcon}
                      strokeWidth="2"
                      strokeLinecap="round"
                      style={{ flexShrink: 0 }}
                    >
                      <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
                      <circle cx="12" cy="10" r="3" />
                    </svg>
                    <span
                      style={{
                        color: city
                          ? textColor
                          : darkMode
                          ? 'rgba(255,255,255,0.3)'
                          : 'rgba(0,0,0,0.3)',
                        fontSize: 15,
                        flex: 1,
                      }}
                    >
                      {city || (country ? 'Select your city' : 'Select a country first')}
                    </span>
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
                </div>

                {/* City bottom sheet */}
                <BottomSheet
                  open={showCityDd}
                  onClose={() => setShowCityDd(false)}
                  title="Select City"
                  darkMode={darkMode}
                >
                  <div style={{ padding: '0 16px 10px', position: 'relative' }}>
                    <span
                      style={{
                        position: 'absolute',
                        left: 28,
                        top: '50%',
                        transform: 'translateY(-50%)',
                        display: 'flex',
                        pointerEvents: 'none',
                      }}
                    >
                      <svg
                        width="14"
                        height="14"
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
                      autoFocus
                      type="text"
                      placeholder="Search cities..."
                      value={citySheetSearch}
                      onChange={(e) => setCitySheetSearch(e.target.value)}
                      style={{ ...inputStyle, paddingLeft: 36 }}
                    />
                  </div>
                  <div style={{ overflowY: 'auto', flex: 1, overscrollBehavior: 'contain' }}>
                    {(citySheetSearch.trim()
                      ? searchCities(country, citySheetSearch)
                      : searchCities(country, citySheetSearch).slice(0, 10)
                    ).map((c) => (
                      <div
                        key={c}
                        className="ob-dr"
                        onPointerDown={() => {
                          setCity(c);
                          setCitySearch(c);
                          setShowCityDd(false);
                          setLocalities([]);
                          openLocalityOnLoad.current = true;
                        }}
                        style={{
                          ...ddRowStyle,
                          padding: '14px 20px',
                          borderBottom: `1px solid ${
                            darkMode ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.05)'
                          }`,
                        }}
                      >
                        <svg
                          width="13"
                          height="13"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke={mutedIcon}
                          strokeWidth="2"
                          strokeLinecap="round"
                        >
                          <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
                          <circle cx="12" cy="10" r="3" />
                        </svg>
                        {c}
                      </div>
                    ))}
                    {searchCities(country, citySheetSearch).length === 0 && (
                      <div style={{ padding: 20, fontSize: 14, color: mutedIcon, textAlign: 'center' }}>
                        No cities found
                      </div>
                    )}
                  </div>
                </BottomSheet>

                {/* Locality picker manages its own portal popup */}
                {city && (
                  <LocalityPicker
                    city={city}
                    knownLocalities={knownLocalities}
                    hasKnown={Object.keys(knownLocalities).length > 0}
                    selected={localities}
                    onChange={setLocalities}
                    darkMode={darkMode}
                    inputStyle={inputStyle}
                    inputBorder={inputBorder}
                    inputBg={inputBg}
                    textColor={textColor}
                    subText={subText}
                    labelStyle={labelStyle}
                    mutedIcon={mutedIcon}
                    autoOpen={showLocalitySheet}
                    attempted={attempted}
                  />
                )}
              </>
            )}

            {/* Step 3: Languages — phase 1: mother tongue, phase 2: other languages */}
            {step === 3 &&
              (() => {
                const ALL_LANGS = [{ label: 'English', script: 'Aa' }, ...INDIA_LANGUAGES];
                const langCard = (l, sel, onTap) => (
                  <button
                    key={l.label}
                    type="button"
                    onClick={onTap}
                    style={{
                      position: 'relative',
                      padding: '14px 12px',
                      borderRadius: 16,
                      cursor: 'pointer',
                      minHeight: 76,
                      border: sel ? '2px solid #6366f1' : `1.5px solid ${inputBorder}`,
                      background: sel
                        ? darkMode
                          ? 'rgba(99,102,241,0.16)'
                          : 'rgba(99,102,241,0.07)'
                        : inputBg,
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 5,
                      transform: sel ? 'scale(1.02)' : 'scale(1)',
                      fontFamily: ff,
                      WebkitTapHighlightColor: 'transparent',
                      transition: 'all 0.18s',
                      boxShadow: sel
                        ? '0 0 0 1px rgba(99,102,241,0.25), 0 4px 14px rgba(99,102,241,0.14)'
                        : '0 1px 4px rgba(0,0,0,0.06)',
                    }}
                  >
                    <div
                      style={{
                        position: 'absolute',
                        top: 9,
                        right: 9,
                        width: 18,
                        height: 18,
                        borderRadius: '50%',
                        border: sel ? 'none' : `1.5px solid ${inputBorder}`,
                        background: sel ? '#6366f1' : 'transparent',
                        transition: 'all 0.15s',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      {sel && (
                        <svg
                          width="10"
                          height="10"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="#fff"
                          strokeWidth="3.5"
                          strokeLinecap="round"
                        >
                          <polyline points="20 6 9 17 4 12" />
                        </svg>
                      )}
                    </div>
                    <span
                      style={{
                        fontSize: l.label === 'English' ? 20 : 22,
                        fontWeight: 700,
                        color: sel ? '#6366f1' : textColor,
                        lineHeight: 1,
                      }}
                    >
                      {l.script}
                    </span>
                    <span
                      style={{
                        fontSize: 12,
                        fontWeight: 600,
                        color: sel ? '#6366f1' : subText,
                        letterSpacing: '-0.01em',
                      }}
                    >
                      {l.label}
                    </span>
                  </button>
                );

                if (langPhase === 1) {
                  return (
                    <div style={{ marginBottom: 8 }}>
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                        {ALL_LANGS.map((l) =>
                          langCard(l, primaryLang === l.label, () => setPrimaryLang(l.label))
                        )}
                      </div>
                    </div>
                  );
                }

                // Phase 2: other languages (exclude mother tongue)
                const others = ALL_LANGS.filter((l) => l.label !== primaryLang);
                return (
                  <div style={{ marginBottom: 8 }}>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                      {others.map((l) =>
                        langCard(l, extraLangs.includes(l.label), () => toggleExtra(l.label))
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setExtraLangs([]);
                        setLangPhase(1);
                        setStep(4);
                      }}
                      style={{
                        marginTop: 14,
                        width: '100%',
                        background: 'none',
                        border: 'none',
                        cursor: 'pointer',
                        fontSize: 13,
                        color: subText,
                        fontFamily: ff,
                        padding: '4px 0',
                      }}
                    >
                      Skip — I only speak {primaryLang}
                    </button>
                  </div>
                );
              })()}

            {/* Step 6: Voice intro (required) */}
            {step === 6 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 14, padding: '4px 0 8px' }}>
                <VoiceRecorder
                  ref={voiceRef}
                  hideStart
                  onStateChange={setVoiceUi}
                  initialUrl={voiceIntro?.voice_intro_url || null}
                  initialDuration={voiceIntro?.voice_intro_duration_sec || null}
                  onChange={(v) => setVoiceIntro(v.voice_intro_url ? v : null)}
                  scriptContext={{
                    name: user?.name,
                    city,
                    languages: [primaryLang, ...extraLangs],
                    purpose,
                    vibe: mood,
                    interests: user?.interests,
                    isEarner: gender === 'female',
                  }}
                />
              </div>
            )}

            {/* Step 7: Referral code */}
            {step === 7 &&
              (() => {
                const digits = referralCode.padEnd(6, ' ').split('').slice(0, 6);
                const isComplete = referralCode.length === 6 && !/^0+$/.test(referralCode);
                return (
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', padding: '4px 8px' }}>
                    <style>{`
                      @keyframes ob-badge-pop { 0%{transform: scale(0.7); opacity:0} 70%{transform: scale(1.12)} 100%{transform: scale(1); opacity:1} }
                      @keyframes ob-shine { 0% {transform: translateX(-100%) skewX(-15deg)} 100% {transform: translateX(220%) skewX(-15deg)} }
                      @keyframes ob-success-in { 0%{opacity:0;transform: translateY(6px)} 100%{opacity:1; transform: translateY(0)} }
                    `}</style>

                    {/* Reward card */}
                    <div
                      style={{
                        position: 'relative',
                        overflow: 'hidden',
                        width: '100%',
                        borderRadius: 18,
                        marginBottom: 28,
                        padding: '20px 20px',
                        background: isComplete
                          ? darkMode
                            ? 'linear-gradient(135deg, rgba(245,158,11,0.18), rgba(251,191,36,0.10))'
                            : 'linear-gradient(135deg, rgba(245,158,11,0.12), rgba(251,191,36,0.07))'
                          : darkMode
                          ? 'rgba(255,255,255,0.03)'
                          : 'rgba(0,0,0,0.02)',
                        border: `1.5px solid ${
                          isComplete
                            ? darkMode
                              ? 'rgba(245,158,11,0.35)'
                              : 'rgba(245,158,11,0.28)'
                            : darkMode
                            ? 'rgba(255,255,255,0.07)'
                            : 'rgba(0,0,0,0.07)'
                        }`,
                        transition: 'all 0.4s cubic-bezier(0.22,1,0.36,1)',
                        display: 'flex',
                        alignItems: 'center',
                        gap: 16,
                      }}
                    >
                      {/* Shine sweep on complete */}
                      {isComplete && (
                        <div
                          style={{
                            position: 'absolute',
                            inset: 0,
                            pointerEvents: 'none',
                            background: 'linear-gradient(105deg, transparent 35%, rgba(255,255,255,0.12) 50%, transparent 65%)',
                            animation: 'ob-shine 1.8s ease-in-out 0.1s 2',
                          }}
                        />
                      )}
                      {/* Text */}
                      <div>
                        <div style={{ fontSize: 13.5, fontWeight: 700, color: textColor, marginBottom: 3 }}>
                          {isComplete ? `${promoCoins} coins incoming!` : 'Enter a referral code'}
                        </div>
                        <div style={{ fontSize: 12, color: subText, lineHeight: 1.5 }}>
                          {isComplete ? (
                            `Your friend gets ${promoCoins} coins too.`
                          ) : (
                            <>
                              You & your friend both get{' '}
                              <span style={{ color: darkMode ? '#f59e0b' : '#d97706', fontWeight: 700 }}>
                                {promoCoins} free coins
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Label */}
                    <div style={{ fontSize: 13, fontWeight: 600, color: subText, marginBottom: 12, alignSelf: 'flex-start' }}>
                      6-digit code
                    </div>

                    {/* OTP boxes */}
                    <div style={{ position: 'relative', width: '100%', marginBottom: 20 }}>
                      <div style={{ display: 'flex', gap: 8, justifyContent: 'center' }}>
                        {[0, 1, 2, 3, 4, 5].map((i) => {
                          const active = referralCode.length === i;
                          const filled = i < referralCode.length;
                          return (
                            <div
                              key={i}
                              style={{
                                flex: 1,
                                height: 56,
                                borderRadius: 14,
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                border: `2px solid ${
                                  isComplete
                                    ? darkMode
                                      ? 'rgba(245,158,11,0.50)'
                                      : 'rgba(245,158,11,0.40)'
                                    : active
                                    ? '#818cf8'
                                    : filled
                                    ? darkMode
                                      ? 'rgba(129, 140, 248, 0.40)'
                                      : 'rgba(129,140,248,0.32)'
                                    : inputBorder
                                }`,
                                background: isComplete
                                  ? darkMode
                                    ? 'rgba(245,158,11,0.10)'
                                    : 'rgba(245,158,11,0.06)'
                                  : filled
                                  ? darkMode
                                    ? 'rgba(129,140,248,0.10)'
                                    : 'rgba(129,140,248,0.05)'
                                  : inputBg,
                                boxShadow: active
                                  ? '0 0 0 3px rgba(129,140,248,0.18)'
                                  : isComplete
                                  ? '0 0 0 3px rgba(245,158,11,0.10)'
                                  : 'none',
                                transition: 'all 0.18s cubic-bezier(0.22,1,0.36,1)',
                              }}
                            >
                              <span
                                style={{
                                  fontSize: 22,
                                  fontWeight: 800,
                                  lineHeight: 1,
                                  color: isComplete
                                    ? darkMode
                                      ? '#f59e0b'
                                      : '#d97706'
                                    : filled
                                    ? darkMode
                                      ? '#a5b4fc'
                                      : '#4f46e5'
                                    : subText,
                                  transition: 'color 0.18s',
                                }}
                              >
                                {digits[i] !== ' ' ? digits[i] : active ? '·' : ''}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                      <input
                        type="text"
                        inputMode="numeric"
                        autoFocus
                        value={referralCode}
                        onChange={(e) => setReferralCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                        maxLength={6}
                        style={{
                          position: 'absolute',
                          inset: 0,
                          opacity: 0,
                          cursor: 'text',
                          width: '100%',
                          height: '100%',
                          fontSize: 0,
                          border: 'none',
                          background: 'transparent',
                        }}
                      />
                    </div>

                    <button
                      onClick={() => {
                        setNoReferral(true);
                        setReferralCode('');
                        handleComplete();
                      }}
                      style={{
                        background: 'none',
                        border: 'none',
                        cursor: 'pointer',
                        fontSize: 13,
                        color: subText,
                        fontFamily: 'inherit',
                        padding: '6px 8px',
                        marginTop: 2,
                        textDecoration: 'underline',
                        textDecorationColor: 'transparent',
                        transition: 'color 0.15s',
                      }}
                      onMouseEnter={(e) => {
                        e.currentTarget.style.color = textColor;
                        e.currentTarget.style.textDecorationColor = 'currentColor';
                      }}
                      onMouseLeave={(e) => {
                        e.currentTarget.style.color = subText;
                        e.currentTarget.style.textDecorationColor = 'transparent';
                      }}
                    >
                      Skip — I don't have a code
                    </button>
                  </div>
                );
              })()}

            {/* Step 4: Purpose */}
            {step === 4 && (
              <VibeGrid
                opts={PREF_PURPOSE_OPTS}
                value={purpose}
                onChange={setPurpose}
                darkMode={darkMode}
                subText={subText}
                inputBg={inputBg}
                inputBorder={inputBorder}
                ff={ff}
              />
            )}

            {/* Step 5: Vibe */}
            {step === 5 && (
              <VibeGrid
                opts={PREF_MOOD_OPTS}
                value={mood}
                onChange={setMood}
                darkMode={darkMode}
                subText={subText}
                inputBg={inputBg}
                inputBorder={inputBorder}
                ff={ff}
              />
            )}
          </div>
          {/* /ob-body */}

          {/* Profile preview strip */}
          {(gender || age || country || city || primaryLang || purpose || mood || voiceIntro) &&
            (() => {
              const I = {
                gender: (
                  <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="12" cy="8" r="4" />
                    <path d="M4 20c0-4 3.6-7 8-7s8 3 8 7" />
                  </svg>
                ),
                age: (
                  <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
                    <circle cx="12" cy="12" r="10" />
                    <polyline points="12 6 12 12 16 14" />
                  </svg>
                ),
                globe: (
                  <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
                    <circle cx="12" cy="12" r="10" />
                    <line x1="2" y1="12" x2="22" y2="12" />
                    <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
                  </svg>
                ),
                pin: (
                  <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
                    <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
                    <circle cx="12" cy="10" r="3" />
                  </svg>
                ),
                lang: (
                  <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
                    <path d="M5 8l6 6" />
                    <path d="M4 14l6-6 2-3" />
                    <path d="M2 5h12" />
                    <path d="M7 2h1" />
                    <path d="M22 22l-5-10-5 10" />
                    <path d="M14 18h6" />
                  </svg>
                ),
                purpose: (
                  <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
                    <circle cx="12" cy="12" r="10" />
                    <line x1="12" y1="8" x2="12" y2="16" />
                    <line x1="8" y1="12" x2="16" y2="12" />
                  </svg>
                ),
                vibe: (
                  <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
                    <path d="M9 18V5l12-2v13" />
                    <circle cx="6" cy="18" r="3" />
                    <circle cx="18" cy="16" r="3" />
                  </svg>
                ),
              };
              const chips = [
                gender && {
                  label: gender === 'male' ? 'Male' : 'Female',
                  icon: I.gender,
                  color: gender === 'male' ? '#3B82F6' : '#EC4899',
                  bg: gender === 'male' ? 'rgba(59,130,246,0.10)' : 'rgba(236,72,153,0.10)',
                },
                age && { label: `${age} yrs`, icon: I.age, color: '#6366f1', bg: 'rgba(99,102,241,0.10)' },
                country && { label: country, icon: I.globe, color: '#6366f1', bg: 'rgba(99,102,241,0.08)' },
                city && { label: city, icon: I.pin, color: '#6366f1', bg: 'rgba(99,102,241,0.08)' },
                localities[0] && { label: localities[0], icon: I.pin, color: '#6366f1', bg: 'rgba(99,102,241,0.08)' },
                primaryLang && { label: primaryLang, icon: I.lang, color: '#10b981', bg: 'rgba(16,185,129,0.09)' },
                ...extraLangs.map((l) => ({ label: l, icon: I.lang, color: '#10b981', bg: 'rgba(16,185,129,0.09)' })),
                purpose && {
                  label: purpose,
                  icon: I.purpose,
                  prefix: 'Purpose',
                  prefixColor: '#0d9488',
                  color: '#4f46e5',
                  bg: 'rgba(79,70,229,0.09)',
                },
                mood && {
                  label: mood,
                  icon: I.vibe,
                  prefix: 'Vibe',
                  prefixColor: '#e11d48',
                  color: '#f59e0b',
                  bg: 'rgba(245,158,11,0.09)',
                },
                voiceIntro && {
                  label: `Voice intro · ${voiceIntro.voice_intro_duration_sec}s`,
                  icon: I.vibe,
                  color: '#6366f1',
                  bg: 'rgba(99,102,241,0.09)',
                },
              ].filter(Boolean);

              return (
                <div className="ob-prof">
                  <div className="ob-prof-head">
                    <span className="ob-prof-title" style={{ color: subText }}>
                      Your profile so far
                    </span>
                  </div>
                  <div className="ob-chips">
                    {chips.map((c, i) => (
                      <span
                        key={i}
                        className="ob-chip"
                        style={{
                          color: textColor,
                          background: darkMode ? 'rgba(255,255,255,0.07)' : 'rgba(30,27,75,0.045)',
                        }}
                      >
                        <span style={{ display: 'inline-flex', color: c.prefixColor || c.color }}>{c.icon}</span>
                        {c.prefix && <b>{c.prefix}</b>}
                        {c.label}
                      </span>
                    ))}
                  </div>
                </div>
              );
            })()}

          {/* Sticky footer: nav buttons */}
          <div className="ob-ftr">
            <div style={{ display: 'flex', gap: 10 }}>
              {step > 1 && (
                <button className="ob-btn-back" aria-label="Back" onClick={goBack}>
                  <span className="ob-back-arrow">
                    <svg
                      width="18"
                      height="18"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <polyline points="15 18 9 12 15 6" />
                    </svg>
                  </span>
                </button>
              )}
              <button
                className="ob-btn-next"
                onClick={voiceGate ? () => voiceRef.current?.start() : goNext}
                disabled={loading || (voiceGate && voiceUi.phase !== 'compose')}
              >
                {loading ? (
                  <span className="ob-load">
                    <svg
                      width="15"
                      height="15"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      style={{ animation: 'ob-spin 0.8s linear infinite' }}
                    >
                      <path d="M21 12a9 9 0 1 1-6.22-8.56" />
                    </svg>{' '}
                    Saving...
                  </span>
                ) : (
                  <>
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {voiceFailed
                        ? 'Skip for now'
                        : voiceGate
                        ? voiceLabels[voiceUi.phase] || 'Start recording'
                        : ctaLabel}
                    </span>
                    <span className="ob-next-arrow">
                      {voiceGate ? (
                        <svg
                          width="16"
                          height="16"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.4"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <rect x="9" y="2" width="6" height="12" rx="3" />
                          <path d="M19 10v1a7 7 0 0 1-14 0v-1" />
                          <line x1="12" y1="18" x2="12" y2="22" />
                        </svg>
                      ) : step === 7 ? (
                        <svg
                          width="16"
                          height="16"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.6"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <polyline points="20 6 9 17 4 12" />
                        </svg>
                      ) : (
                        <svg
                          width="16"
                          height="16"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.6"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <polyline points="9 18 15 12 9 6" />
                        </svg>
                      )}
                    </span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
        {/* /card */}
      </div>
      {/* /outer */}
    </>
  );
}
