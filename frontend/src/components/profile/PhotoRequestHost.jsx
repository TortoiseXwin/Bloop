import React, { useEffect, useRef, useState } from 'react';
import { profileAPI } from '../../api';
import { getSocket } from '../../utils/socketManager';
import { useToast } from '../../context/ToastContext';
import { getGenderAccent } from '../../utils/genderAccent';
import PhotoRequestSheet from './PhotoRequestSheet';

/* App-level earner listener for paid live-photo requests. Mounted once at the root so a
   request is never missed just because the earner isn't on their Profile page. */
export default function PhotoRequestHost() {
  const toast = useToast();
  const [request, setRequest] = useState(null);
  const [countdown, setCountdown] = useState(0);
  const [socketGen, setSocketGen] = useState(0);
  const timerRef = useRef(null);
  const inputRef = useRef(null);

  useEffect(() => {
    // The socket is created after login; re-attach whenever it (re)connects
    const bump = () => setSocketGen(g => g + 1);
    window.addEventListener('bloop:socket-connected', bump);
    return () => window.removeEventListener('bloop:socket-connected', bump);
  }, []);

  useEffect(() => {
    const sock = getSocket();
    if (!sock) return;
    const onRequest = (data) => { setRequest(data); setCountdown(data.timeoutSecs || 60); };
    sock.on('photo:request', onRequest);
    return () => sock.off('photo:request', onRequest);
  }, [socketGen]);

  useEffect(() => {
    if (!request) { clearInterval(timerRef.current); return; }
    timerRef.current = setInterval(() => {
      setCountdown(c => {
        if (c <= 1) { clearInterval(timerRef.current); setRequest(null); return 0; }
        return c - 1;
      });
    }, 1000);
    return () => clearInterval(timerRef.current);
  }, [request]);

  const handleFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !request) return;
    try {
      await profileAPI.fulfillPhotoRequest(request.requestId, file);
      setRequest(null);
      toast.success('Photo delivered! Coins earned.');
    } catch (err) {
      toast.error(err.response?.data?.error || 'Upload failed');
    }
  };

  const handleDecline = async () => {
    if (!request) return;
    try { await profileAPI.declinePhotoRequest(request.requestId); } catch { /* best-effort */ }
    setRequest(null);
  };

  if (!request) return null;

  // The sheet's buttons read --accent from the Profile page wrapper; supply the earner accent here
  const { accent, accentRgb } = getGenderAccent('female');
  return (
    <div style={{ '--accent': accent, '--accent-rgb': accentRgb }}>
      <PhotoRequestSheet
        request={request}
        countdown={countdown}
        onDecline={handleDecline}
        onAccept={() => inputRef.current?.click()}
      />
      <input ref={inputRef} type="file" accept="image/*" capture="environment" style={{ display: 'none' }} onChange={handleFile} />
    </div>
  );
}
