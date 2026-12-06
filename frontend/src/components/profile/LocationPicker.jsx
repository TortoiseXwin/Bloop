import React, { useEffect, useMemo, useRef, useState } from 'react';
import ReactDOM from 'react-dom';
import { useTranslation } from 'react-i18next';
import ReactCountryFlag from 'react-country-flag';
import { ChevronDown, MapPin, Search, X, Check } from 'lucide-react';
import COUNTRIES, { getCountryCode } from '../../utils/countries';
import { searchCities } from '../../utils/cities';
import { CITY_LOCALITIES } from '../../config/matchPrefs';
import { localityAPI } from '../../api';
import styles from './LocationPicker.module.css';

/**
 * Country / city / area picker. Uses the same data as the onboarding wizard:
 * utils/countries, utils/cities, GET /localities?city= (falls back to CITY_LOCALITIES).
 * value: { country, city, locality }; onChange(nextValue).
 */
export default function LocationPicker({ value, onChange, disabled = false, idPrefix = 'location' }) {
  const { t } = useTranslation();
  const { country = '', city = '', locality = '' } = value || {};
  const [sheet, setSheet] = useState(null); // 'country' | 'city' | 'locality'
  const [query, setQuery] = useState('');
  const [localities, setLocalities] = useState([]);

  // Areas for the chosen city (flat list)
  useEffect(() => {
    if (!city) { setLocalities([]); return undefined; }
    let alive = true;
    const fallback = () => Object.values(CITY_LOCALITIES[city] || {}).flat();
    localityAPI.getLocalities(city)
      .then(r => {
        const names = (r.data?.localities || []).map(l => l.name).filter(Boolean);
        if (alive) setLocalities(names.length ? names : fallback());
      })
      .catch(() => { if (alive) setLocalities(fallback()); });
    return () => { alive = false; };
  }, [city]);

  const open = (which) => { if (!disabled) { setQuery(''); setSheet(which); } };
  const close = () => setSheet(null);

  const items = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (sheet === 'country') {
      return COUNTRIES.filter(c => c.code && (!q || c.name.toLowerCase().includes(q)))
        .map(c => ({ value: c.name, label: c.name, code: c.code }));
    }
    if (sheet === 'city') {
      const list = searchCities(country, query);
      const out = list.map(c => ({ value: c, label: c }));
      // Allow a city that isn't in the list (small towns)
      const typed = query.trim();
      if (typed && !list.some(c => c.toLowerCase() === typed.toLowerCase())) {
        out.push({ value: typed, label: t('profile.location.useTyped', { city: typed }), custom: true });
      }
      return out;
    }
    if (sheet === 'locality') {
      return localities.filter(l => !q || l.toLowerCase().includes(q)).map(l => ({ value: l, label: l }));
    }
    return [];
  }, [sheet, query, country, localities, t]);

  const pick = (v) => {
    if (sheet === 'country') onChange({ country: v, city: v === country ? city : '', locality: v === country ? locality : '' });
    else if (sheet === 'city') onChange({ country, city: v, locality: v === city ? locality : '' });
    else if (sheet === 'locality') onChange({ country, city, locality: v });
    close();
  };

  const countryCode = getCountryCode(country);

  const titles = {
    country: t('profile.location.pickCountry'),
    city: t('profile.location.pickCity'),
    locality: t('profile.location.pickArea'),
  };

  const selected = sheet === 'country' ? country : sheet === 'city' ? city : locality;

  return (
    <div className={styles.grid}>
      <div>
        <span className={styles.label} id={`${idPrefix}-country-label`}>{t('profile.location.country')}</span>
        <button type="button" className={styles.field} onClick={() => open('country')} disabled={disabled}
          aria-labelledby={`${idPrefix}-country-label`} aria-haspopup="dialog">
          {countryCode
            ? <ReactCountryFlag countryCode={countryCode} svg style={{ width: 20, height: 14, borderRadius: 2 }} aria-hidden="true" />
            : <Search size={15} aria-hidden="true" />}
          <span className={country ? styles.value : styles.placeholder}>{country || t('profile.location.selectCountry')}</span>
          <ChevronDown size={15} aria-hidden="true" />
        </button>
      </div>

      <div>
        <span className={styles.label} id={`${idPrefix}-city-label`}>{t('profile.location.city')}</span>
        <button type="button" className={styles.field} onClick={() => open('city')} disabled={disabled || !country}
          aria-labelledby={`${idPrefix}-city-label`} aria-haspopup="dialog">
          <MapPin size={15} aria-hidden="true" />
          <span className={city ? styles.value : styles.placeholder}>
            {city || (country ? t('profile.location.selectCity') : t('profile.location.countryFirst'))}
          </span>
          <ChevronDown size={15} aria-hidden="true" />
        </button>
      </div>

      {city && localities.length > 0 && (
        <div className={styles.wide}>
          <span className={styles.label} id={`${idPrefix}-area-label`}>{t('profile.location.area')}</span>
          <div className={styles.areaRow}>
            <button type="button" className={styles.field} onClick={() => open('locality')} disabled={disabled}
              aria-labelledby={`${idPrefix}-area-label`} aria-haspopup="dialog">
              <MapPin size={15} aria-hidden="true" />
              <span className={locality ? styles.value : styles.placeholder}>{locality || t('profile.location.selectArea')}</span>
              <ChevronDown size={15} aria-hidden="true" />
            </button>
            {locality && (
              <button type="button" className={styles.clear} onClick={() => onChange({ country, city, locality: '' })}
                disabled={disabled} aria-label={t('profile.location.clearArea')}>
                <X size={15} aria-hidden="true" />
              </button>
            )}
          </div>
          <p className={styles.hint}>{t('profile.location.areaHint')}</p>
        </div>
      )}

      {sheet && ReactDOM.createPortal(
        <PickerSheet title={titles[sheet]} onClose={close} query={query} onQuery={setQuery}
          searchLabel={t('profile.location.search')}>
          {items.length === 0 ? (
            <p className={styles.empty}>{t('profile.location.noResults')}</p>
          ) : (
            <ul className={styles.list} role="listbox" aria-label={titles[sheet]}>
              {items.map(it => (
                <li key={`${it.value}${it.custom ? '-custom' : ''}`}>
                  <button type="button" role="option" aria-selected={it.value === selected}
                    className={styles.option} onClick={() => pick(it.value)}>
                    {it.code && <ReactCountryFlag countryCode={it.code} svg style={{ width: 20, height: 14, borderRadius: 2 }} aria-hidden="true" />}
                    <span>{it.label}</span>
                    {it.value === selected && <Check size={16} aria-hidden="true" />}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </PickerSheet>,
        document.body
      )}
    </div>
  );
}

function PickerSheet({ title, onClose, query, onQuery, searchLabel, children }) {
  const { t } = useTranslation();
  const inputRef = useRef(null);

  useEffect(() => {
    const id = setTimeout(() => inputRef.current?.focus(), 60);
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => { clearTimeout(id); document.removeEventListener('keydown', onKey); };
  }, [onClose]);

  return (
    <div className={styles.backdrop} onClick={onClose}>
      <div className={styles.sheet} role="dialog" aria-modal="true" aria-label={title} onClick={e => e.stopPropagation()}>
        <div className={styles.sheetHead}>
          <h2>{title}</h2>
          <button type="button" className={styles.clear} onClick={onClose} aria-label={t('common.close')}><X size={18} aria-hidden="true" /></button>
        </div>
        <div className={styles.searchWrap}>
          <Search size={15} aria-hidden="true" />
          <input ref={inputRef} type="search" value={query} onChange={e => onQuery(e.target.value)}
            placeholder={searchLabel} aria-label={searchLabel} />
        </div>
        <div className={styles.sheetBody}>{children}</div>
      </div>
    </div>
  );
}
