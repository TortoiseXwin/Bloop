import { useE2EEKeyNotice } from '../social/messages/useE2EE';

/* Shown when the device's encryption key was lost/reset, or the browser can't save it. */
export default function E2EEKeyNotice() {
  const { lost, unsaved, dismiss } = useE2EEKeyNotice();
  if (!lost && !unsaved) return null;

  let text;
  if (lost && unsaved) {
    text = 'Your encryption key was reset and this browser can\'t save the new one. Older messages can\'t be read, and new ones stay readable only until you close this tab.';
  } else if (lost) {
    text = 'Your encryption key was reset on this device, so messages sent before now can\'t be read here. New messages use a fresh key.';
  } else {
    text = 'This browser can\'t save your encryption key (private browsing or blocked storage). Your messages stay readable only until you close this tab.';
  }

  return (
    <div role="alert" style={{
      display: 'flex', alignItems: 'flex-start', gap: 10, padding: '8px 12px',
      background: 'rgba(245,158,11,0.12)', borderBottom: '1px solid rgba(245,158,11,0.3)',
      borderLeft: '3px solid #f59e0b', flexShrink: 0,
    }}>
      <span style={{ fontSize: 12, lineHeight: 1.45, flex: 1, color: 'inherit' }}>
        <strong>Encryption key notice.</strong> {text}
      </span>
      <button onClick={dismiss} aria-label="Dismiss" style={{
        background: 'transparent', border: '1px solid rgba(245,158,11,0.4)', borderRadius: 6,
        cursor: 'pointer', color: 'inherit', padding: '3px 8px', fontSize: 11, flexShrink: 0,
      }}>
        Got it
      </button>
    </div>
  );
}
