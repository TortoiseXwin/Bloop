import React, { useMemo } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import SearchStatusPill, { useSearchPillSlot } from '../calls/SearchStatusPill';
import { useEarnerAvailability, EARNER_SEARCH_PATH } from './useEarnerAvailability';
import { useEarnerSearchStatus } from './useEarnerSearchStatus';

// The Calls page shows the search status expanded in place, so the pill stays out of the way there.
const HIDDEN_ROUTES = [EARNER_SEARCH_PATH, '/call-connect', '/payer-chat-search', '/random-audio', '/random-video', '/chat-queue', '/chat-with-strangers/messages'];

export const LIVE_ICON = <><circle cx="12" cy="12" r="2"/><path d="M16.24 7.76a6 6 0 0 1 0 8.49M7.76 16.24a6 6 0 0 1 0-8.49M19.07 4.93a10 10 0 0 1 0 14.14M4.93 19.07a10 10 0 0 1 0-14.14"/></>;
export const PAUSE_ICON = <><line x1="10" y1="6" x2="10" y2="18"/><line x1="14" y1="6" x2="14" y2="18"/></>;

/* Global earner search status - shown on every page while the earner is live. */
export default function EarnerSearchPill({ left = 0, right = 0, placement = 'above-nav' }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const av = useEarnerAvailability();
  const status = useEarnerSearchStatus(av);
  const user = useMemo(() => { try { return JSON.parse(localStorage.getItem('user')) || {}; } catch { return {}; } }, []);

  const visible = av.anyOn && !HIDDEN_ROUTES.some(route => pathname.startsWith(route));
  useSearchPillSlot(visible);

  if (!visible) return null;

  const expand = () => navigate(EARNER_SEARCH_PATH, { state: { from: pathname } });
  const { phase } = status;
  const needsResume = phase === 'paused' || phase === 'expired';

  const sub =
    phase === 'searching'
      ? <><span style={{ color: '#43f5e', fontVariantNumeric: 'tabular-nums' }}>{status.clock}</span> · {t('earnerSearch.tapForDetails')}</>
      : phase === 'paused' ? t('earnerSearch.tapToResume')
      : phase === 'expired' ? t('earnerSearch.tapToRejoin')
      : status.stage;

  return (
    <SearchStatusPill
      left={left} right={right} placement={placement}
      tone={phase === 'ringing' ? 'matched' : needsResume ? 'paused' : 'searching'}
      user={user} icon={needsResume ? PAUSE_ICON : LIVE_ICON}
      title={status.title} sub={sub}
      onClick={phase === 'ringing' ? undefined : needsResume ? status.resume : expand}
      ariaLabel={needsResume ? t(phase === 'paused' ? 'earnerSearch.resume' : 'earnerSearch.rejoin') : t('earnerSearch.showDetails')}
      action={needsResume
        ? { label: t(phase === 'paused' ? 'earnerSearch.resume' : 'earnerSearch.rejoin'), onClick: status.resume, variant: 'primary' }
        : phase === 'searching'
          ? { label: t('earnerSearch.stopShort'), onClick: av.goOffline, variant: 'outline', ariaLabel: t('earnerSearch.stopAria') }
          : null}
    />
  );
}