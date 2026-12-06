import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate, useParams, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Phone, Video, Heart, ArrowLeft, MessageCircle, Pencil, Share2, Users, UserCheck, HeartHandshake } from 'lucide-react';

import { profileAPI, messagesAPI, safetyAPI } from '../../api';
import { refreshUser } from '../../utils/user';
import { getSocket } from '../../utils/socketManager';
import { useProfileQuery } from '../../hooks/useProfileQuery';
import { useTheme } from '../../context/ThemeContext';
import { useFollow } from '../../context/FollowContext';
import { useCall } from '../../context/CallContext';
import { useToast } from '../../context/ToastContext';
import { getGenderAccent, isEarnerGender } from '../../utils/genderAccent';
import { PAYER_RATES } from '../../config/callConfig';

import AvatarStylePicker from './AvatarStylePicker';
import RateModalComponent from '../shared/RateModal';
import VoiceIntroPlayer from '../shared/VoiceIntroPlayer';
import VoicePlayButton from '../shared/VoicePlayButton';
import VoiceRecorder, { MAX_SEC as VOICE_MAX_SEC } from './VoiceRecorder';
import useVerificationSync from '../verification/useVerificationSync';

import ProfileHero from './ProfileHero';
import ProfileCompletenessCard from './ProfileCompletenessCard';
import { MenuGroup, MenuRow } from './ProfileMenu';
import { OwnGallery, PublicGallery, DEFAULT_UNLOCK_COST } from './ProfileGallery';
import { InterestsPersonalityCard, ConversationVibeCard } from './PublicProfileSections';
import {
  ProfileOverflowMenu, ConfirmDialog, ReportDialog, BlockAndReportDialog, PROFILE_REPORT_REASONS, VOICE_REPORT_REASONS,
} from './ProfileActions';

import styles from './ProfileLayout.module.css';

const DEFAULT_PRIVACY = { showProfilePic: true };

const NEUTRAL_ACCENT = { '--accent': 'var(--color-primary)', '--accent-rgb': '99,102,241' };

// Raw pick limit; photos are shrunk below the server's 5 MB cap before upload (utils/imageCompress).
const MAX_PHOTO_BYTES = 25 * 1024 * 1024;

/* Menu icons (module scope so they don't remount) */
const svgProps = { width: 18, height: 18, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true };
const RecentsIcon = () => <svg {...svgProps}><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>;
const TxIcon      = () => <svg {...svgProps}><line x1="12" y1="1" x2="12" y2="23"/><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/></svg>;
const ShieldIcon  = () => <svg {...svgProps}><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>;
const RateIcon    = () => <svg {...svgProps}><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>;
const ShareIcon   = () => <svg {...svgProps}><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/></svg>;
const ContactIcon = () => <svg {...svgProps}><path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/><polyline points="22,6 12,13 2,6"/></svg>;
const SettingsIcon = () => <svg {...svgProps}><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>;

function ProfileSkeleton() {
  return (
    <div className={styles.page} style={NEUTRAL_ACCENT} aria-busy="true">
      <div className={styles.card}>
        <div className={styles.skel} style={{ height: 116, borderRadius: 0 }} />
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10, marginTop: -52, padding: '0 20px 22px' }}>
          <div className={styles.skel} style={{ width: 104, height: 104, borderRadius: '50%' }} />
          <div className={styles.skel} style={{ width: '45%', height: 20 }} />
          <div className={styles.skel} style={{ width: '60%', height: 14 }} />
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gap: 8, width: '100%', marginTop: 8 }}>
            {[0, 1, 2].map(i => <div key={i} className={styles.skel} style={{ height: 58, borderRadius: 16 }} />)}
          </div>
          <div className={styles.skel} style={{ width: '100%', height: 46, borderRadius: 50 }} />
        </div>
      </div>
      {[0, 1].map(i => <div key={i} className={styles.skel} style={{ height: 150, borderRadius: 22 }} />)}
    </div>
  );
}

export default function Profile({ onUserUpdate }) {
  const { t } = useTranslation();
  const { darkMode } = useTheme();
  const navigate = useNavigate();
  const location = useLocation();
  const { userId } = useParams();
  const isPublicView = !!userId;
  const toast = useToast();
  const { isFollowing, toggleFollow } = useFollow();
  const { initiateCall, activeCall } = useCall();

  // Always enabled (served from cache) so a public view can detect "this is me"
  const { data: ownProfile, refetch: refetchOwnProfile } = useProfileQuery();
  const { verification } = useVerificationSync(ownProfile);

  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null); // { status, message }
  const [verificationGate, setVerificationGate] = useState(null);
  const [privacy, setPrivacy] = useState(DEFAULT_PRIVACY);
  const [lightboxImg, setLightboxImg] = useState(null);

  const [showAvatarPicker, setShowAvatarPicker] = useState(false);
  const [showRateModal, setShowRateModal] = useState(false);
  const [showVoiceModal, setShowVoiceModal] = useState(false);
  const fileInputRef = useRef(null);

  // Public view actions
  const [followBusy, setFollowBusy] = useState(false);
  const [messageLoading, setMessageLoading] = useState(false);
  const [liked, setLiked] = useState(false);
  const [dialog, setDialog] = useState(null); // 'block' | 'report' | 'voiceReport' | 'unlock' | 'deletePhoto'
  const [deletePhotoId, setDeletePhotoId] = useState(null);
  const [dialogBusy, setDialogBusy] = useState(false);
  const [dialogError, setDialogError] = useState('');

  // Gallery
  const [gallery, setGallery] = useState({ photos: [], count: 0, unlocked: false, expiresAt: null, cost: DEFAULT_UNLOCK_COST });
  const [galleryLoading, setGalleryLoading] = useState(false);
  const [uploadingGallery, setUploadingGallery] = useState(false);
  const galleryInputRef = useRef(null);

  // Live photo request (payer side)
  const [photoRequestPending, setPhotoRequestPending] = useState(false);
  const [photoDelivered, setPhotoDelivered] = useState(null); // { signedUrl, expiresAt }

  const goBack = useCallback(() => {
    if (window.history.length > 1) navigate(-1);
    else navigate('/');
  }, [navigate]);

  // Data
  const fetchProfile = async () => {
    setError(null);
    setLoading(true);
    try {
      let p;
      if (isPublicView) {
        const response = await profileAPI.getUser(userId);
        if (response.data.gated) {
          setVerificationGate(response.data.verification || {});
          p = response.data.profile || {};
        } else {
          setVerificationGate(null);
          p = response.data.profile || response.data.user || response.data;
        }
      } else {
        const result = await refetchOwnProfile();
        setVerificationGate(null);
        p = result.data;
      }
      if (!p) throw new Error('empty');
      setProfile(p);
      setPrivacy({ ...DEFAULT_PRIVACY, ...(p.privacy_settings || {}) });
    } catch (err) {
      const status = err?.response?.status;
      const isNetworkError = !err?.response && (err?.code === 'ERR_NETWORK' || err?.code === 'ECONNREFUSED' || err?.message === 'Network Error');
      const message = status === 404
        ? t('profile.errors.notFound')
        : isNetworkError
          ? "We're having trouble connecting to our servers. Please try again in a moment."
          : (err?.response?.data?.error || t('profile.errors.loadFailed'));
      setError({ status, message, isNetworkError });
      setVerificationGate(null);
    }
    setLoading(false);
  };

  // Viewing your own uuid at /profile/:userId -> show the own-profile view
  useEffect(() => {
    if (isPublicView && ownProfile?.uuid && ownProfile.uuid === userId) navigate('/profile', { replace: true });
  }, [isPublicView, ownProfile?.uuid, userId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    // Reset per-profile state so /profile/A -> /profile/B never flashes A's data
    setProfile(null);
    setLiked(false);
    setDialog(null);
    setGallery({ photos: [], count: 0, unlocked: false, expiresAt: null, cost: DEFAULT_UNLOCK_COST });
    setPhotoRequestPending(false); setPhotoDelivered(null);
    fetchProfile();
  }, [userId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (location.state?.startVerify) navigate('/verify', { replace: true });
  }, [location.state]); // eslint-disable-line react-hooks/exhaustive-deps

  const fetchGallery = async (targetUserId) => {
    setGalleryLoading(true);
    try {
      const d = (await profileAPI.getGallery(targetUserId)).data;
      setGallery({ count: d.count || 0, unlocked: !!d.unlocked, expiresAt: d.expiresAt || null, photos: d.photos || [], cost: d.cost || DEFAULT_UNLOCK_COST });
    } catch { /* non-fatal */ }
    setGalleryLoading(false);
  };

  const isEarner = !!profile?.is_earner || isEarnerGender(profile?.gender);
  const viewerIsPayer = !!ownProfile && !isEarnerGender(ownProfile.gender) && !ownProfile.is_earner;
  const viewerIsGuest = ownProfile?.account_type === 'guest';
  const targetId = profile?.uuid || userId;

  useEffect(() => {
    if (!profile?.uuid && !profile?.id) return;
    if (verificationGate) return;
    // Own view only needs the gallery for earners; public view always checks
    if (!isPublicView && !isEarner) return;
    fetchGallery(isPublicView ? userId : (profile.uuid || profile.id));
  }, [profile?.uuid, isEarner, !!verificationGate]); // eslint-disable-line react-hooks/exhaustive-deps

  // Socket (payer side): delivered / expired / declined. The earner-side photo:request
  // listener lives in the app-level PhotoRequestHost so requests arrive on every page.
  useEffect(() => {
    const sock = getSocket();
    if (!sock) return undefined;
    const onPhotoDelivered = (data) => { setPhotoRequestPending(false); setPhotoDelivered(data); };
    const onPhotoExpired   = () => { setPhotoRequestPending(false); toast.error(t('profile.gallery.liveExpired')); };
    const onPhotoDeclined  = () => { setPhotoRequestPending(false); toast.error(t('profile.gallery.liveDeclined')); };
    sock.on('photo:delivered', onPhotoDelivered);
    sock.on('photo:expired', onPhotoExpired);
    sock.on('photo:declined', onPhotoDeclined);
    return () => {
      sock.off('photo:delivered', onPhotoDelivered);
      sock.off('photo:expired', onPhotoExpired);
      sock.off('photo:declined', onPhotoDeclined);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // D35: in-call, per-photo unlock payer side. Earner's approval prompt is handled
  // in CallOverlay (she's on the call screen, not necessarily viewing this profile).
  const [pendingUnlockId, setPendingUnlockId] = useState(null);
  const inCallWithEarner = isPublicView && activeCall?.peerId === targetId && activeCall?.status !== 'reconnecting';

  useEffect(() => {
    const sock = getSocket();
    if (!sock) return undefined;
    const onGranted = ({ photoId, signedUrl } = {}) => {
      setPendingUnlockId(null);
      setGallery(g => ({ ...g, photos: g.photos.map(p => p.id === photoId ? { ...p, blurred: false, signedUrl, photo_url: signedUrl } : p) }));
      toast.success('Photo unlocked');
    };
    const onDeclined = () => { setPendingUnlockId(null); toast.error('They said not right now'); };
    const onFailed = () => { setPendingUnlockId(null); toast.error(t('profile.gallery.notEnoughCoins')); };
    sock.on('photo:unlock_granted', onGranted);
    sock.on('photo:unlock_declined', onDeclined);
    sock.on('photo:unlock_failed', onFailed);
    return () => {
      sock.off('photo:unlock_granted', onGranted);
      sock.off('photo:unlock_declined', onDeclined);
      sock.off('photo:unlock_failed', onFailed);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const requestPhotoUnlock = (photoId) => {
    if (!inCallWithEarner) return;
    setPendingUnlockId(photoId);
    getSocket()?.emit('photo:unlock_request', { callId: activeCall.callId, photoId });
  };

  const togglePhotoPrivacy = async (photoId, nextPrivate) => {
    try {
      await profileAPI.setPhotoPrivacy(photoId, nextPrivate);
      setGallery(g => ({ ...g, photos: g.photos.map(p => p.id === photoId ? { ...p, isPrivate: nextPrivate } : p) }));
    } catch { toast.error('Could not update photo privacy'); }
  };

  useEffect(() => {
    if (!showVoiceModal) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') setShowVoiceModal(false); };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    document.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener('keydown', onKey);
    };
  }, [showVoiceModal]);

  // Handlers
  const handleVoiceSaved = (data) => {
    setProfile(p => ({
      ...p,
      voice_intro_url: data?.voice_intro_url ?? null,
      voice_intro_duration_sec: data?.voice_intro_duration_sec ?? null,
    }));
    setShowVoiceModal(false);
  };

  const applyPicture = (url, msg) => {
    setProfile(p => ({ ...p, profile_picture: url }));
    // Navbar and other views read the app-level user and its stored copy: optimistic tweak, then reconcile.
    onUserUpdate?.(u => (u ? { ...u, profile_picture: url } : u));
    void refreshUser();
    refetchOwnProfile();
    toast.success(msg);
  };

  const handleImageUpload = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type?.startsWith('image/')) { toast.error(t('editProfile.photo.badType')); return; }
    if (file.size > MAX_PHOTO_BYTES) { toast.error(t('editProfile.photo.tooBig')); return; }
    try {
      const res = await profileAPI.uploadPhoto(file);
      const url = res.data?.photoUrl || res.data?.url || res.data?.profile_picture;
      if (!url) throw new Error('no url');
      applyPicture(url, t('profile.toast.photoUpdated'));
    } catch {
      toast.error(t('editProfile.photo.failed'));
    }
  };

  const share = (url, title) => async () => {
    try {
      if (navigator.share) { await navigator.share({ title, url }); return; }
      await navigator.clipboard.writeText(url);
      toast.success(t('profile.toast.linkCopied'));
    } catch (err) {
      if (err?.name !== 'AbortError') toast.error(t('profile.toast.shareFailed'));
    }
  };

  const openEdit = (section) => navigate('/edit-profile', section ? { state: { focus: section } } : undefined);

  const handleFollow = async () => {
    if (followBusy || !targetId) return;
    const was = isFollowing(targetId);
    setFollowBusy(true);
    const now = await toggleFollow(targetId);
    setFollowBusy(false);
    if (now === was) { toast.error(t('profile.toast.followFailed')); return; }
    setProfile(p => ({ ...p, follower_count: Math.max(0, (p.follower_count || 0) + (now ? 1 : -1)) }));
  };

  const handleMessage = async () => {
    if (messageLoading) return;
    setMessageLoading(true);
    try {
      const res = await messagesAPI.getOrCreateConversation(targetId);
      navigate('/chat-with-strangers/messages', { state: { conversationId: res.data.conversation?.id || res.data.conversation_id } });
    } catch (err) {
      toast.error(err?.response?.data?.error || t('profile.toast.chatFailed'));
      setMessageLoading(false);
    }
  };

  const handleCall = (callType) => {
    if (!profile) return;
    initiateCall({ id: targetId, name: profile.name, profile_picture: profile.profile_picture }, callType, 'normal');
  };

  const handleLike = async () => {
    if (liked) return;
    setLiked(true);
    try {
      const res = await profileAPI.likeUser(targetId);
      setProfile(p => ({ ...p, likes_count: res.data?.likeCount ?? (p.likes_count || 0) + 1 }));
      toast.success(t('profile.toast.liked', { name: profile?.name?.split(' ')[0] || '' }));
    } catch (err) {
      // 400 already liked: keep the filled heart
      if (err?.response?.status !== 400) { setLiked(false); toast.error(t('profile.toast.likeFailed')); }
    }
  };

  const closeDialog = () => { if (!dialogBusy) { setDialog(null); setDialogError(''); } };

  const confirmBlock = async () => {
    setDialogBusy(true); setDialogError('');
    try {
      await safetyAPI.block(targetId);
      setDialogBusy(false);
      setDialog(null);
      toast.success(t('profile.block.done', { name: profile?.name || '' }));
      goBack();
    } catch (err) {
      setDialogBusy(false);
      setDialogError(err?.response?.data?.error || t('profile.block.failed'));
    }
  };

  const submitReport = async (reason, details) => {
    setDialogBusy(true); setDialogError('');
    try {
      await profileAPI.flagUser(targetId, reason, details);
      setDialogBusy(false); setDialog(null);
      toast.success(t('profile.report.sent'));
    } catch (err) {
      setDialogBusy(false);
      setDialogError(err?.response?.status === 400 && /already/i.test(err?.response?.data?.error || '')
        ? t('profile.report.already')
        : t('profile.report.failed'));
    }
  };

  const submitVoiceReport = async (reason) => {
    setDialogBusy(true); setDialogError('');
    try {
      await profileAPI.reportVoiceIntro(targetId, reason);
      setDialogBusy(false); setDialog(null);
      toast.success(t('profile.voice.reportSent'));
    } catch (err) {
      setDialogBusy(false);
      setDialogError(err?.response?.data?.code === 'ALREADY_REPORTED' ? t('profile.voice.alreadyReported') : t('profile.voice.reportFailed'));
    }
  };

  const submitBlockAndReport = async (reason, details) => {
    setDialogBusy(true); setDialogError('');
    try {
      await Promise.all([
        safetyAPI.block(targetId),
        profileAPI.flagUser(targetId, reason, details),
      ]);
      setDialogBusy(false); setDialog(null);
      toast.success(t('profile.block.done', { name: profile?.name || '' }));
      goBack();
    } catch (err) {
      setDialogBusy(false);
      const msg = err?.response?.data?.error || '';
      if (/already blocked/i.test(msg)) {
        setDialogError(t('profile.block.failed'));
      } else if (/already reported/i.test(msg)) {
        setDialogError(t('profile.report.already'));
      } else {
        setDialogError(t('profile.block.failed'));
      }
    }
  };

  const handleGalleryUpload = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type?.startsWith('image/')) { toast.error(t('editProfile.photo.badType')); return; }
    if (file.size > MAX_PHOTO_BYTES) { toast.error(t('editProfile.photo.tooBig')); return; }
    setUploadingGallery(true);
    try {
      await profileAPI.uploadGalleryPhoto(file);
      await fetchGallery(profile.uuid || profile.id);
      toast.success(t('profile.gallery.added'));
    } catch (err) {
      toast.error(err.response?.data?.error || t('profile.gallery.uploadFailed'));
    }
    setUploadingGallery(false);
  };

  const handleDeleteGalleryPhoto = (photoId) => {
    setDeletePhotoId(photoId);
    setDialogError('');
    setDialog('deletePhoto');
  };

  const confirmDeletePhoto = async () => {
    setDialogBusy(true); setDialogError('');
    try {
      await profileAPI.deleteGalleryPhoto(deletePhotoId);
      setGallery(g => ({ ...g, photos: g.photos.filter(p => p.id !== deletePhotoId), count: Math.max(0, g.count - 1) }));
      setDialogBusy(false); setDialog(null); setDeletePhotoId(null);
      toast.success(t('profile.gallery.removed'));
    } catch {
      setDialogBusy(false);
      setDialogError(t('profile.gallery.deleteFailed'));
    }
  };

  const handleSetPhotoPrimary = async (photoId) => {
    try {
      await profileAPI.setPhotoPrimary(photoId);
      const primary = gallery.photos.find(p => p.id === photoId);
      setGallery(g => ({ ...g, photos: g.photos.map(p => ({ ...p, isPrimary: p.id === photoId })) }));
      applyPicture(primary?.photo_url || primary?.signedUrl || profile.profile_picture, t('profile.gallery.primarySet'));
    } catch { toast.error(t('profile.gallery.primaryFailed')); }
  };

  const handleRequestLivePhoto = async () => {
    if (photoRequestPending) return;
    try {
      await profileAPI.requestLivePhoto(targetId);
      setPhotoRequestPending(true);
      toast.info(t('profile.gallery.liveRequested'));
    } catch (err) {
      toast.error(err.response?.data?.error || t('profile.gallery.liveFailed'));
    }
  };

  // Render
  if (loading && !profile) return <ProfileSkeleton />;
  if (!profile) return (
    <div className={styles.page} style={NEUTRAL_ACCENT}>
      <section className={`${styles.card} ${styles.errorState}`}>
        <div style={{ fontSize: 40, marginBottom: 12 }} aria-hidden="true">{error?.isNetworkError ? '🔌' : '😕'}</div>
        {error?.isNetworkError && (
          <p style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: '#f59e0b', marginBottom: 6 }}>Service Unavailable</p>
        )}
        <p className={styles.errorTitle}>{error?.message || t('profile.errors.loadFailed')}</p>
        {error?.isNetworkError && (
          <p style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: -8, marginBottom: 16, lineHeight: 1.5 }}>
            Our team has been notified. This is usually resolved quickly.
          </p>
        )}
        <div className={styles.errorActions}>
          {isPublicView && <button type="button" className={styles.secondaryBtn} onClick={goBack}>{t('common.back')}</button>}
          {error?.status !== 404 && <button type="button" className={styles.primaryBtn} onClick={fetchProfile}>{t('common.retry')}</button>}
        </div>
      </section>
    </div>
  );

  const theme = getGenderAccent(profile.gender, darkMode);
  const pageStyle = { '--accent': theme.accent, '--accent-rgb': theme.accentRgb };
  // Share route looks users up by uuid; own profile's `id` is the integer PK
  const profileLink = `${window.location.origin}/share/profile/${profile.uuid || profile.id}`;
  // Blue tick = phone OR email verified (server rule); gender verification is a separate mark
  const ownVerified = verification
    ? verification.status === 'verified'
    : !!(profile.is_verified || profile.verification_status === 'verified');
  const isVerified = isPublicView ? !!(profile.is_verified || profile.verification_status === 'verified') : ownVerified;
  const firstName = profile.name?.split(' ')[0] || '';
  // Viewers see the profile through its owner's privacy settings
  const publicProfile = { ...profile, profile_picture: privacy.showProfilePic ? profile.profile_picture : null };
  const following = isFollowing(targetId);
  const showPaidActions = isPublicView && isEarner && viewerIsPayer && !viewerIsGuest;
  // Calls charge the platform rate, not the earner's coins_per_min
  const audioRate = PAYER_RATES.AUDIO_PER_MIN;
  const videoRate = PAYER_RATES.VIDEO_PER_MIN;
  const publicVoice = profile.voice_intro_url ? (
    <VoiceIntroPlayer
      src={profile.voice_intro_url}
      durationSec={profile.voice_intro_duration_sec}
      label={t('profile.voice.hearName', { name: firstName || profile.name || '' })}
      onReport={viewerIsGuest ? undefined : () => setDialog('voiceReport')}
    />
  ) : null;

  const dialogs = (
    <>
      {dialog === 'block' && (
        <ConfirmDialog
          title={t('profile.block.title', { name: profile.name || '' })}
          text={t('profile.block.text')}
          confirmLabel={t('profile.block.confirm')}
          danger busy={dialogBusy} error={dialogError}
          onConfirm={confirmBlock} onCancel={closeDialog}
        />
      )}
      {dialog === 'report' && (
        <ReportDialog
          title={t('profile.report.title', { name: profile.name || '' })}
          text={t('profile.report.text')}
          reasons={PROFILE_REPORT_REASONS} i18nPrefix="profile.report.reasons"
          busy={dialogBusy} error={dialogError}
          onSubmit={submitReport} onCancel={closeDialog}
        />
      )}
      {dialog === 'voiceReport' && (
        <ReportDialog
          title={t('profile.voice.reportTitle')}
          reasons={VOICE_REPORT_REASONS} i18nPrefix="profile.voice.reasons" withDetails={false}
          busy={dialogBusy} error={dialogError}
          onSubmit={submitVoiceReport} onCancel={closeDialog}
        />
      )}
      {dialog === 'blockAndReport' && (
        <BlockAndReportDialog
          name={profile?.name || ''}
          busy={dialogBusy} error={dialogError}
          onSubmit={submitBlockAndReport} onCancel={closeDialog}
        />
      )}
      {dialog === 'deletePhoto' && (
        <ConfirmDialog
          title={t('profile.gallery.deleteConfirm')}
          text={t('profile.gallery.deleteText')}
          confirmLabel={t('profile.gallery.deleteAction')}
          danger busy={dialogBusy} error={dialogError}
          onConfirm={confirmDeletePhoto} onCancel={closeDialog}
        />
      )}
    </>
  );

  return (
    <div className={styles.page} style={pageStyle}>
      {lightboxImg && (
        <div className={styles.lightbox} onClick={() => setLightboxImg(null)} role="dialog" aria-label={t('profile.gallery.preview')}>
          <img src={lightboxImg} alt="" draggable={false} onContextMenu={e => e.preventDefault()} />
        </div>
      )}
      {dialogs}

      {isPublicView ? (
        /* PUBLIC PROFILE */
        <>
          {verificationGate && (
            <div className={styles.gate} role="dialog" aria-modal="true" aria-labelledby="gate-title">
              <button type="button" className={styles.gateClose} onClick={goBack}>
                <ArrowLeft size={16} aria-hidden="true" /> {t('common.back')}
              </button>
              <div style={{ fontSize: 44, marginBottom: 14 }} aria-hidden="true">🔒</div>
              <p id="gate-title" className={styles.gateTitle}>{t('profile.gate.title')}</p>
              {publicVoice && <div className={styles.gateVoice}>{publicVoice}</div>}
              <p className={styles.gateText}>{t('profile.gate.text')}</p>
              <button type="button" className={styles.primaryBtn} onClick={() => navigate('/verify')}>
                {t('profile.verifyNow')}
              </button>
            </div>
          )}

          <ProfileHero
            profile={publicProfile}
            theme={theme}
            mode="public"
            onBack={goBack}
            verified={isVerified}
            voice={verificationGate ? null : publicVoice}
            topRight={!viewerIsGuest && (
              <ProfileOverflowMenu
                onShare={share(profileLink, t('profile.shareTitle', { name: profile.name || '' }))}
                onReport={() => setDialog('report')}
                onBlock={() => setDialog('block')}
                onBlockAndReport={() => setDialog('blockAndReport')}
              />
            )}
            // Counts only: other people's follower lists stay private
            stats={[
              { label: t('profile.stats.followers'), value: profile.follower_count, icon: <Users size={15} /> },
              { label: t('profile.stats.following'), value: profile.following_count, icon: <UserCheck size={15} /> },
              { label: t('profile.stats.friends'),   value: profile.friends_count ?? 0, icon: <HeartHandshake size={15} /> },
            ]}
            actions={
              <div className={styles.actionsCol}>
                <div className={styles.actionsRow}>
                  <button
                    type="button"
                    className={following ? styles.secondaryBtn : styles.primaryBtn}
                    onClick={handleFollow}
                    disabled={followBusy || viewerIsGuest}
                    aria-pressed={following}
                  >
                    {following ? t('profile.actions.following') : t('profile.actions.follow')}
                  </button>
                  <button type="button" className={styles.secondaryBtn} onClick={handleMessage} disabled={messageLoading}>
                    <MessageCircle size={16} aria-hidden="true" /> {messageLoading ? t('profile.actions.opening') : t('profile.actions.message')}
                  </button>
                  <button type="button" className={`${styles.iconBtn} ${liked ? styles.iconBtnOn : ''}`} onClick={handleLike}
                    aria-pressed={liked} aria-label={t('profile.actions.like')} title={t('profile.actions.like')} disabled={viewerIsGuest}>
                    <Heart size={18} fill={liked ? 'currentColor' : 'none'} aria-hidden="true" />
                  </button>
                </div>

                {showPaidActions && (
                  <div className={styles.callRow}>
                    <button type="button" className={styles.callBtn} onClick={() => handleCall('audio')}
                      disabled={profile.audio_available === false}>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><Phone size={16} aria-hidden="true" /> {t('profile.actions.audioCall')}</span>
                      <span className={styles.callRate}>
                        {profile.audio_available === false ? t('profile.actions.unavailable') : t('profile.actions.rate', { rate: audioRate })}
                      </span>
                    </button>
                    <button type="button" className={styles.callBtn} onClick={() => handleCall('video')}
                      disabled={profile.video_available === false}>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><Video size={16} aria-hidden="true" /> {t('profile.actions.videoCall')}</span>
                      <span className={styles.callRate}>
                        {profile.video_available === false ? t('profile.actions.unavailable') : t('profile.actions.rate', { rate: videoRate })}
                      </span>
                    </button>
                  </div>
                )}
              </div>
            }
          />

          <ConversationVibeCard profile={profile} />
          <InterestsPersonalityCard profile={profile} />
          <PublicGallery
            count={gallery.count}
            photos={gallery.photos}
            loading={galleryLoading}
            onOpen={setLightboxImg}
            canRequestLive={showPaidActions && !!(profile.audio_available || profile.video_available)}
            requestPending={photoRequestPending}
            delivered={photoDelivered}
            onRequestLive={handleRequestLivePhoto}
            inCallWithEarner={inCallWithEarner}
            onRequestUnlock={requestPhotoUnlock}
            pendingUnlockId={pendingUnlockId}
          />
        </>
      ) : (
        /* OWN PROFILE */
        <>
          <input ref={fileInputRef} type="file" accept="image/*" onChange={handleImageUpload} hidden />
          <input ref={galleryInputRef} type="file" accept="image/*" onChange={handleGalleryUpload} hidden />

          {showAvatarPicker && (
            <AvatarStylePicker
              userId={profile.id}
              currentPicture={profile.profile_picture}
              gender={profile.gender}
              onSave={url => { setShowAvatarPicker(false); applyPicture(url, t('profile.toast.avatarUpdated')); }}
              onClose={() => setShowAvatarPicker(false)}
              onUploadPhoto={() => { setShowAvatarPicker(false); fileInputRef.current?.click(); }}
            />
          )}

          {showRateModal && <RateModalComponent onClose={() => setShowRateModal(false)} />}

          {showVoiceModal && (
            <div
              role="dialog"
              aria-modal="true"
              aria-label={t('profile.voice.title')}
              onClick={(e) => { if (e.target === e.currentTarget) setShowVoiceModal(false); }}
              style={{
                position: 'fixed', inset: 0, zIndex: 1000,
                background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(6px)',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                padding: 16,
              }}
            >
              <div style={{
                width: '100%', maxWidth: 500,
                background: 'var(--bg-card)', borderRadius: 24,
                boxShadow: '0 24px 64px rgba(0,0,0,0.35)',
                overflow: 'hidden',
                maxHeight: '90dvh', display: 'flex', flexDirection: 'column',
              }}>
                {/* header */}
                <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '20px 20px 16px', borderBottom: '1px solid var(--border-color)' }}>
                  <span style={{
                    width: 38, height: 38, borderRadius: 11, flexShrink: 0,
                    background: 'linear-gradient(135deg, var(--accent) 0%, #8b5cf6 100%)',
                    display: 'grid', placeItems: 'center',
                    boxShadow: '0 3px 10px rgba(var(--accent-rgb), 0.35)',
                  }}>
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <rect x="9" y="2" width="6" height="12" rx="3"/>
                      <path d="M5 10a7 7 0 0 0 14 0"/>
                      <line x1="12" y1="17" x2="12" y2="22"/>
                    </svg>
                  </span>
                  <div style={{ flex: 1 }}>
                    <h2 style={{ margin: 0, fontSize: 16, fontWeight: 800, fontFamily: 'var(--font-heading)', color: 'var(--text-primary)', letterSpacing: -0.2 }}>
                      {t('profile.voice.title')}
                    </h2>
                    <p style={{ margin: '2px 0 0', fontSize: 12, color: 'var(--text-secondary)' }}>
                      {isEarner ? t('profile.voice.ownEarnerHint') : t('profile.voice.ownHint')}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowVoiceModal(false)}
                    aria-label={t('common.close')}
                    style={{ width: 32, height: 32, borderRadius: '50%', border: 'none', background: 'var(--bg-input)',
                      cursor: 'pointer', display: 'grid', placeItems: 'center', color: 'var(--text-secondary)', flexShrink: 0 }}
                  >
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                  </button>
                </div>

                {/* recorder body */}
                <div style={{ overflowY: 'auto', padding: '18px 20px 28px', flex: 1 }}>
                  <VoiceRecorder
                    initialUrl={profile.voice_intro_url || null}
                    initialDuration={profile.voice_intro_duration_sec || null}
                    scriptContext={{
                      name: profile.name,
                      city: profile.city,
                      languages: profile.languages,
                      purpose: profile.match_purpose,
                      vibe: profile.match_mood,
                      interests: profile.interests,
                      isEarner,
                    }}
                    onChange={handleVoiceSaved}
                  />
                </div>
              </div>
            </div>
          )}

          <ProfileHero
            profile={profile}
            theme={theme}
            mode="own"
            onAvatarClick={() => setShowAvatarPicker(true)}
            onVerify={() => navigate('/verify')}
            verified={ownVerified}
            stats={[
              { label: t('profile.stats.followers'), value: profile.follower_count, icon: <Users size={15} />, onClick: () => navigate('/friends', { state: { followTab: 'followers' } }) },
              { label: t('profile.stats.following'), value: profile.following_count, icon: <UserCheck size={15} />, onClick: () => navigate('/friends', { state: { followTab: 'following' } }) },
              { label: t('profile.stats.friends'),   value: profile.friends_count ?? 0, icon: <HeartHandshake size={15} />, onClick: () => navigate('/friends') },
            ]}
            actions={
              <>
                <button type="button" className={styles.primaryBtn} onClick={() => openEdit()}>
                  <Pencil size={15} aria-hidden="true" /> {t('profile.editProfile')}
                </button>
                <button type="button" className={styles.iconBtn} onClick={share(profileLink, t('profile.shareTitle', { name: profile.name || '' }))}
                  aria-label={t('profile.shareMine')} title={t('profile.shareMine')}>
                  <Share2 size={18} aria-hidden="true" />
                </button>
              </>
            }
          />

          <ProfileCompletenessCard
            profile={profile.account_type === 'guest' ? { ...profile, voice_intro_url: 'n/a' } : profile}
            onAction={(section, key) => (key === 'voice_intro_url' ? setShowVoiceModal(true) : openEdit(section))}
          />

          {profile.account_type !== 'guest' && (
            <section className={`${styles.card}`} style={{
              padding: 0, overflow: 'hidden',
              border: '1.5px solid transparent',
              backgroundClip: 'padding-box',
              position: 'relative',
            }}>
              {/* gradient border via pseudo-like inner overlay */}
              <div style={{
                position: 'absolute', inset: 0, borderRadius: 22, zIndex: 0, pointerEvents: 'none',
                background: 'linear-gradient(var(--bg-card), var(--bg-card)) padding-box, linear-gradient(135deg, rgba(var(--accent-rgb),0.7), rgba(139,92,246,0.5)) border-box',
                border: '1.5px solid transparent',
              }} />
              {/* top accent strip */}
              <div style={{
                height: 3, width: '100%',
                background: 'linear-gradient(90deg, var(--accent), #8b5cf6, #a78bfa)',
                borderRadius: '22px 22px 0 0',
              }} />
              <div style={{ padding: '18px 20px 20px', position: 'relative', zIndex: 1 }}>
                {/* header row */}
                <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 12 }}>
                  <span style={{
                    flexShrink: 0, width: 46, height: 46, borderRadius: 14,
                    background: 'linear-gradient(135deg, var(--accent) 0%, #8b5cf6 100%)',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    boxShadow: '0 4px 14px rgba(var(--accent-rgb),0.4)',
                  }}>
                    {/* mic icon */}
                    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <rect x="9" y="2" width="6" height="12" rx="3"/>
                      <path d="M5 10a7 7 0 0 0 14 0"/>
                      <line x1="12" y1="17" x2="12" y2="22"/>
                    </svg>
                  </span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <h2 className={styles.cardTitle} style={{ margin: 0, fontSize: 15 }}>{t('profile.voice.title')}</h2>
                    <p style={{ margin: '3px 0 0', fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.4 }}>
                      {isEarner ? t('profile.voice.ownEarnerHint') : t('profile.voice.ownHint')}
                    </p>
                  </div>
                </div>

                {/* player / placeholder */}
                {profile.voice_intro_url ? (
                  <div style={{ marginBottom: 14 }}>
                    <VoicePlayButton
                      url={profile.voice_intro_url}
                      duration={profile.voice_intro_duration_sec}
                      variant="bar"
                      label={t('profile.voice.title')}
                    />
                  </div>
                ) : (
                  <div style={{
                    display: 'flex', alignItems: 'center', gap: 12, marginBottom: 14,
                    padding: '10px 14px 10px 10px', borderRadius: 16,
                    background: 'var(--bg-input)', border: '1px solid var(--border-color)',
                    opacity: 0.5, pointerEvents: 'none',
                  }}>
                    <span style={{
                      flexShrink: 0, width: 40, height: 40, borderRadius: '50%',
                      background: 'var(--border-color)',
                      display: 'grid', placeItems: 'center',
                    }}>
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--text-muted)" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z"/>
                      </svg>
                    </span>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: 6 }}>
                        {t('profile.voice.noRecording')}
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 3, height: 22 }} aria-hidden="true">
                        {[0.3,0.55,0.8,0.65,0.4,0.9,0.7,0.45,0.85,0.6,0.35,0.75,0.5,0.65,0.8,0.4,0.9,0.55,0.7,0.45,0.3,0.6,0.85,0.5,0.7,0.4,0.65,0.8,0.35,0.55,0.75,0.9,0.45,0.6,0.5,0.8].map((h, i) => (
                          <span key={i} style={{ flex: 1, height: `${h * 100}%`, borderRadius: 2, background: 'var(--border-color)' }} />
                        ))}
                      </div>
                    </div>
                    <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-muted)', fontVariantNumeric: 'tabular-nums' }}>0:00</span>
                  </div>
                )}

                {/* benefit chips */}
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 16 }}>
                  {[
                    {
                      label: isEarner ? t('profile.voice.benefitHeardEarner') : t('profile.voice.benefitHeard'),
                      svg: <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14M15.54 8.46a5 5 0 0 1 0 7.07"/></svg>,
                    },
                    {
                      label: t('profile.voice.benefitShort', { sec: VOICE_MAX_SEC }),
                      svg: <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>,
                    },
                    {
                      label: t('profile.voice.benefitVisits'),
                      svg: <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <polyline points="23 6 13.5 15.5 8.5 10.5 1 18"/><polyline points="17 6 23 6 23 12"/></svg>,
                    },
                  ].map(b => (
                    <span key={b.label} style={{
                      display: 'inline-flex', alignItems: 'center', gap: 5,
                      padding: '5px 10px', borderRadius: 20,
                      background: 'rgba(var(--accent-rgb),0.08)',
                      color: 'var(--accent)', fontSize: 11, fontWeight: 600,
                    }}>
                      {b.svg} {b.label}
                    </span>
                  ))}
                </div>

                {/* CTA button */}
                <button
                  type="button"
                  onClick={() => setShowVoiceModal(true)}
                  style={{
                    width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 9,
                    padding: '13px 0', borderRadius: 14, border: 'none', cursor: 'pointer',
                    background: 'linear-gradient(135deg, var(--accent) 0%, #8b5cf6 100%)',
                    color: '#fff', fontWeight: 800, fontSize: 15,
                    fontFamily: 'var(--font-heading)',
                    boxShadow: '0 4px 18px rgba(var(--accent-rgb),0.45)',
                    letterSpacing: -0.1,
                  }}
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <rect x="9" y="2" width="6" height="12" rx="3"/>
                    <path d="M5 10a7 7 0 0 0 14 0"/>
                    <line x1="12" y1="17" x2="12" y2="22"/>
                  </svg>
                  {profile.voice_intro_url ? t('profile.voice.recordAgain') : t('profile.voice.recordNew')}
                </button>
              </div>
            </section>
          )}

          {profile.account_type !== 'guest' && (
            <>
              <ConversationVibeCard profile={profile} own onEdit={() => openEdit('vibe')} />
              <InterestsPersonalityCard profile={profile} own onEdit={openEdit} />
            </>
          )}

          {isEarner && (
            <OwnGallery
              photos={gallery.photos}
              loading={galleryLoading}
              uploading={uploadingGallery}
              onAdd={() => galleryInputRef.current?.click()}
              onDelete={handleDeleteGalleryPhoto}
              onSetPrimary={handleSetPhotoPrimary}
              onTogglePrivacy={togglePhotoPrivacy}
              onOpen={setLightboxImg}
            />
          )}

          <MenuGroup label={t('profile.menu.account')}>
            <MenuRow icon={<TxIcon />}      label={t('profile.menu.transactions')} onClick={() => navigate('/coins')} color="#10b981" />
            <MenuRow icon={<RecentsIcon />} label={t('profile.menu.recentCalls')}  onClick={() => navigate('/recents')} color="#6366f1" />
            <MenuRow
              icon={<ShieldIcon />}
              label={t('profile.menu.verification')}
              desc={isVerified ? t('profile.menu.verifiedDesc') : t('profile.menu.unverifiedDesc')}
              color={isVerified ? '#22c55e' : '#f59e0b'}
              onClick={() => navigate('/verify')}
              right={
                <span className={styles.rowBadge} style={isVerified
                  ? { background: 'rgba(34,197,94,0.12)', color: 'var(--color-success)' }
                  : { background: 'rgba(245,158,11,0.12)', color: 'var(--color-warning)' }}>
                  {isVerified ? t('profile.verified') : t('profile.verifyNow')}
                </span>
              }
            />
            <MenuRow icon={<SettingsIcon />} label={t('profile.menu.settings')} desc={t('profile.menu.settingsDesc')} onClick={() => navigate('/settings')} color="#64748b" />
          </MenuGroup>

          <MenuGroup label={t('profile.menu.app')}>
            <MenuRow icon={<ShareIcon />}   label={t('profile.menu.shareBloop')} onClick={share(window.location.origin, t('profile.menu.shareBloopTitle'))} color="#8b5cf6" />
            <MenuRow icon={<RateIcon />}    label={t('profile.menu.rate')}       onClick={() => setShowRateModal(true)} color="#f59e0b" />
            <MenuRow icon={<ContactIcon />} label={t('profile.menu.contact')}    onClick={() => navigate('/contact')} color="#3b82f6" />
          </MenuGroup>

          <footer className={styles.footer}>
            <span>Bloop</span>
            <span style={{ fontSize: 10.5, fontWeight: 500, opacity: 0.6 }}>
              {t('profile.footer', { version: import.meta.env.VITE_APP_VERSION || '1.0' })}
            </span>
          </footer>
        </>
      )}
    </div>
  );
}
