import React, { useEffect, useRef, useState } from 'react';
import Modal from '../ui/Modal';
import Button from '../ui/Button';
import { registerMediaPermissionHost, detectPlatform, queryPermission } from '../../utils/mediaPermissions';

const deviceLabel = (audio, video) =>
  audio && video ? 'microphone and camera' : video ? 'camera' : 'microphone';

const EXPLAIN = {
  call: {
    title: 'Allow your microphone',
    body: 'Bloop needs your microphone so the other person can hear you.',
  },
  search: {
    title: 'Quick check before we search',
    body: "We check your microphone now so you're ready the moment someone picks up.",
  },
  video: {
    title: 'Allow camera and microphone',
    body: 'Video calls need your camera and microphone. You can turn your camera off any time during the call.',
  },
  online: {
    title: 'Get ready for calls',
    body: 'Allow access now so you can pick up instantly when someone calls — no prompts mid-ring.',
  },
  voice: {
    title: 'Record your voice intro',
    body: "Allow your microphone to record a short intro. You'll hear it back before anything is shared.",
  },
};

export function unblockSteps({ audio, video }) {
  const { ios, android, browser } = detectPlatform();
  const what = audio && video ? 'Microphone and Camera' : video ? 'Camera' : 'Microphone';
  if (ios && browser === 'safari') {
    return [
      'Tap "aA" in the address bar',
      'Tap Website Settings',
      `Set ${what} to Allow`,
      'Come back and tap Try again',
    ];
  }
  if (ios) {
    return [
      `Open iPhone Settings → ${browser === 'chrome' ? 'Chrome' : 'your browser'}`,
      `Turn on ${what}`,
      'Come back to Bloop and tap Try again',
    ];
  }
  if (android) {
    return [
      'Tap the icon left of the web address',
      'Tap Permissions',
      `Set ${what} to Allow`,
      'Still blocked? Phone Settings → Apps → your browser → Permissions',
    ];
  }
  if (browser === 'firefox') {
    return [
      'Click the icon left of the web address',
      `Clear "Blocked" next to ${what}`,
      'Reload the page, then try again',
    ];
  }
  if (browser === 'safari') {
    return [
      `In the menu bar choose Safari → Settings for This Website → Set ${what} to Allow`,
      'Come back and click Try again',
    ];
  }
  return [
    'Click the icon left of the web address',
    `Set ${what} to Allow`,
    'Come back and click Try again',
  ];
}

function Steps({ steps }) {
  return (
    <ol
      style={{
        listStyle: 'none',
        margin: '0 0 18px',
        padding: '14px 16px',
        background: 'var(--bg-input)',
        borderRadius: 14,
        display: 'flex',
        flexDirection: 'column',
        gap: 10,
      }}
    >
      {steps.map((s, i) => (
        <li key={i} style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
          <span
            style={{
              flexShrink: 0,
              width: 22,
              height: 22,
              borderRadius: '50%',
              background: 'var(--color-primary, #6366f1)',
              color: '#fff',
              display: 'grid',
              placeItems: 'center',
              fontSize: 11,
              fontWeight: 800,
            }}
          >
            {i + 1}
          </span>
          <span style={{ fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.5, fontWeight: 500 }}>
            {s}
          </span>
        </li>
      ))}
    </ol>
  );
}

const Icon = ({ video, tone = 'var(--color-primary, #6366f1)', bg = 'rgba(99,102,241,0.1)' }) => (
  <div
    style={{
      width: 64,
      height: 64,
      borderRadius: '50%',
      background: bg,
      display: 'grid',
      placeItems: 'center',
      margin: '0 auto 14px',
      color: tone,
    }}
  >
    {video ? (
      <svg
        width="28"
        height="28"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <polygon points="23 7 16 12 23 17 23 7" />
        <rect x="1" y="5" width="15" height="14" rx="2" />
      </svg>
    ) : (
      <svg
        width="28"
        height="28"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <rect x="9" y="2" width="6" height="12" rx="3" />
        <path d="M19 10v1a7 7 0 0 1-14 0v-1" />
        <line x1="12" y1="18" x2="12" y2="22" />
      </svg>
    )}
  </div>
);

const P = ({ children }) => (
  <p
    style={{
      color: 'var(--text-secondary)',
      fontSize: 13.5,
      lineHeight: 1.55,
      margin: '0 0 16px',
      textAlign: 'center',
    }}
  >
    {children}
  </p>
);

export default function MediaPermissionHost() {
  const [req, setReq] = useState(null);
  const [stillBlocked, setStillBlocked] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [copied, setCopied] = useState(false);
  const resolveRef = useRef(null);

  useEffect(
    () =>
      registerMediaPermissionHost({
        show: (r) =>
          new Promise((resolve) => {
            resolveRef.current?.(false);
            resolveRef.current = resolve;
            setStillBlocked(false);
            setCopied(false);
            setReq(r);
          }),
      }),
    []
  );

  if (!req) return null;

  const close = (value) => {
    const r = resolveRef.current;
    resolveRef.current = null;
    setReq(null);
    r?.(value);
  };

  const retry = async () => {
    setRetrying(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: !!req.audio,
        video: !!req.video,
      });
      stream.getTracks().forEach((t) => t.stop());
      close(true);
    } catch {
      const states = await Promise.all([
        req.audio ? queryPermission('microphone') : 'granted',
        req.video ? queryPermission('camera') : 'granted',
      ]);
      if (states.every((s) => s === 'granted')) close(true);
      else setStillBlocked(true);
    } finally {
      setRetrying(false);
    }
  };

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  const label = deviceLabel(req.audio, req.video);
  const { ios } = detectPlatform();

  if (req.type === 'explain') {
    const copy = EXPLAIN[req.reason] || EXPLAIN.call;
    return (
      <Modal isOpen title={copy.title} onClose={() => close(false)} size="sm" zIndex={100000}>
        <Icon video={req.video} />
        <P>{copy.body}</P>
        <P>
          Your browser will ask next — tap <strong>Allow</strong>.
        </P>
        <Button variant="primary" size="lg" fullWidth onClick={() => close(true)} style={{ marginBottom: 8 }}>
          Continue
        </Button>
        <Button variant="ghost" size="lg" fullWidth onClick={() => close(false)}>
          Not now
        </Button>
      </Modal>
    );
  }

  if (req.type === 'inapp' || req.type === 'unsupported') {
    return (
      <Modal isOpen title="Open Bloop in your browser" onClose={() => close(false)} size="sm" zIndex={100000}>
        <Icon video={req.video} tone="#f59e0b" bg="rgba(245,158,11,0.12)" />
        <P>
          {req.type === 'inapp'
            ? `This app's built-in browser doesn't allow ${label} access, so calls and voice intros can't work here.`
            : `This browser doesn't support ${label} access. Calls and voice intros need a recent Chrome, Safari, Edge or Firefox.`}
        </P>
        <Steps
          steps={
            req.type === 'inapp'
              ? [
                  'Tap ⋯ or the share icon at the top',
                  ios ? 'Choose "Open in Safari"' : 'Choose "Open in Chrome" or "Open in browser"',
                  'Sign in there — your account carries over',
                ]
              : ['Copy the link below', 'Open it in Chrome, Safari, Edge or Firefox']
          }
        />
        <Button variant="primary" size="lg" fullWidth onClick={copyLink} style={{ marginBottom: 8 }}>
          {copied ? 'Link copied' : 'Copy link'}
        </Button>
        <Button variant="ghost" size="lg" fullWidth onClick={() => close(false)}>
          Close
        </Button>
      </Modal>
    );
  }

  if (req.type === 'device') {
    const msg =
      req.error === 'NotFoundError'
        ? `No ${label} was found. Plug one in or check your device settings.`
        : req.error === 'NotReadableError'
          ? `Your ${label} is being used by another app. Close it and try again.`
          : `We couldn't start your ${label}. Try again, or restart your browser.`;
    return (
      <Modal isOpen title={`Can't use your ${label}`} onClose={() => close(false)} size="sm" zIndex={100000}>
        <Icon video={req.video} tone="var(--color-danger, #ef4444)" bg="rgba(239,68,68,0.1)" />
        <P>{msg}</P>
        <Button variant="primary" size="lg" fullWidth onClick={retry} loading={retrying} style={{ marginBottom: 8 }}>
          Try again
        </Button>
        <Button variant="ghost" size="lg" fullWidth onClick={() => close(false)}>
          Not now
        </Button>
      </Modal>
    );
  }

  return (
    <Modal
      isOpen
      title={`${label[0].toUpperCase()}${label.slice(1)} blocked`}
      onClose={() => close(false)}
      size="sm"
      zIndex={100000}
    >
      <Icon video={req.video} tone="var(--color-danger, #ef4444)" bg="rgba(239,68,68,0.1)" />
      <P>
        {stillBlocked
          ? 'Still blocked. After changing the setting, reload the page so the browser picks it up.'
          : `Bloop can't use your ${label}. Your browser only asks once, so you'll need to allow it in settings:`}
      </P>
      <Steps steps={unblockSteps(req)} />
      {stillBlocked ? (
        <Button
          variant="primary"
          size="lg"
          fullWidth
          onClick={() => window.location.reload()}
          style={{ marginBottom: 8 }}
        >
          Reload page
        </Button>
      ) : (
        <Button variant="primary" size="lg" fullWidth onClick={retry} loading={retrying} style={{ marginBottom: 8 }}>
          Try again
        </Button>
      )}
      <Button variant="ghost" size="lg" fullWidth onClick={() => close(false)}>
        Not now
      </Button>
    </Modal>
  );
}
