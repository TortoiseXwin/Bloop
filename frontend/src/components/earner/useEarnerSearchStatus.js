import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useMatchmaking } from '../../context/MatchmakingContext';
import { useCall } from '../../context/CallContext';
import { useLiveSeconds } from './useEarnerAvailability';

const HEADLINE_SECS = 10;

export function formatLiveClock(secs) {
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = String(secs % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

/* Everything the earner search pill and full page show, derived from one place.
   phase: 'offline' | 'searching' | 'ringing' | 'paused' | 'expired' */
export function useEarnerSearchStatus(av) {
  const { t, i18n } = useTranslation();
  const mm = useMatchmaking();
  const { incomingCall, activeCall } = useCall();
  const elapsed = useLiveSeconds(av.anyOn ? av.liveSince : null);

  const phase = !av.anyOn ? 'offline'
    : (incomingCall || mm.mmPhase === 'ringing') ? 'ringing'
    : mm.featureEnabled && mm.mmPhase === 'paused' ? 'paused'
    : mm.featureEnabled && mm.mmPhase === 'idle' && mm.mmReason === 'go_live_expired' ? 'expired'
    : 'searching';

  const payerCount = mm.featureEnabled ? mm.payerCount : 0;
  const missCount = mm.featureEnabled ? mm.missCount : 0;

  const modesList = useMemo(() => {
    const names = ['audio', 'video', 'chat'].filter(k => av.avail[k]).map(k => t(`earnerSearch.list.${k}`));
    try { return new Intl.ListFormat(i18n.language, { type: 'conjunction' }).format(names); }
    catch { return names.join(', '); }
  }, [av.avail, t, i18n.language]);

  const headlines = [t('earnerSearch.headline.live')];
  if (modesList) headlines.push(t('earnerSearch.headline.modes', { modes: modesList }));
  if (payerCount > 0) headlines.push(t('earnerSearch.headline.payers', { count: payerCount }));
  const headline = headlines[Math.floor(elapsed / HEADLINE_SECS) % headlines.length];

  const caller = incomingCall && !incomingCall.isAnonymous ? incomingCall.callerName : null;

  let title = null;
  let stage = null;
  if (phase === 'ringing') {
    title = t('earnerSearch.matched.title');
    stage = caller ? t('earnerSearch.matched.from', { name: caller }) : t('earnerSearch.matched.sub');
  } else if (phase === 'paused') {
    title = t('earnerSearch.paused.title');
    stage = t('earnerSearch.paused.sub');
  } else if (phase === 'expired') {
    title = t('earnerSearch.expired.title');
    stage = t('earnerSearch.expired.sub');
  } else if (phase === 'searching') {
    title = headline;
    stage = missCount > 0 ? t('earnerSearch.stage.missed', { count: missCount })
      : elapsed < 6 ? t('earnerSearch.stage.starting')
      : elapsed < 60 ? t('earnerSearch.stage.waiting')
      : t('earnerSearch.stage.long');
  }

  const resume = phase === 'paused' ? mm.resumeQueue
    : phase === 'expired' ? () => mm.joinQueue({ video: av.avail.video })
    : null;

  return {
    phase, title, stage, elapsed, clock: formatLiveClock(elapsed),
    payerCount, missCount, caller, callerName: incomingCall?.callerName || null,
    callerPicture: incomingCall?.isAnonymous ? null : incomingCall?.callerPicture,
    inCall: !!activeCall, resume,
  };
}
