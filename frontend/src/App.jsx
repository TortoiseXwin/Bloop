import React, { useState, useEffect, useRef, lazy, Suspense } from 'react';
import { BrowserRouter as Router, Routes, Route, Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { ThemeProvider, useTheme } from './context/ThemeContext';
import { CallProvider } from './context/CallContext';
import { BadgeProvider } from './context/BadgeContext';
import { FollowProvider } from './context/FollowContext';
import { MatchmakingProvider } from './context/MatchmakingContext';
import AppProviders from './app/AppProviders';
import { useSessionRestore } from './hooks/useSessionRestore';
import { usePresenceHeartbeat } from './hooks/usePresenceHeartbeat';
import './i18n'; // initialise i18next (must be imported before any useTranslation call)
import BloopLogo from './components/shared/BloopLogo';
import BloopLoader from './components/shared/BloopLoader';
import AccessGateModal from './components/shared/AccessGateModal';
import GuestSignupModal from './components/shared/GuestSignupModal';
import ErrorBoundary from './components/shared/ErrorBoundary';
import OfflineBanner from './components/shared/OfflineBanner';
// import PayerSearchPill from './components/calls/PayerSearchPill';
// import EarnerSearchPill from './components/earner/EarnerSearchPill';
// import AudioBanner from './components/earner/AudioBanner';
// import MediaPermissionHost from './components/shared/MediaPermissionHost';
// import VoiceIntroNudge from './components/profile/VoiceIntroNudge';
const PayerSearchPill = lazy(() =>  import('./components/calls/PayerSearchPill'));
const EarnerSearchPill = lazy(() =>  import('./components/earner/EarnerSearchPill'));
const AudioBanner = lazy(() =>  import('./components/earner/AudioBanner'));
const MediaPermissionHost = lazy(() =>  import('./components/shared/MediaPermissionHost'));
const VoiceIntroNudge = lazy(() =>  import('./components/profile/VoiceIntroNudge'));
import StrangerRequestAlert from './components/shared/StrangerRequestAlert';
import PhotoRequestHost from './components/profile/PhotoRequestHost';
import CallFeedbackModal from './components/shared/CallFeedbackModal';

// Layout components (extracted from App for maintainability)
import Navbar from './components/layout/Navbar';
import MobileBottomBar from './components/layout/MobileBottomBar';
import DesktopAdBanner from './components/layout/DesktopAdBanner';

// --- Lazy route components ◆ loaded only when the route is first visited ---
const Welcome = lazy(() => import('./components/auth/Welcome'));
const SignIn = lazy(() => import('./components/auth/SignIn'));
const OnboardingWizard = lazy(() => import('./components/auth/OnboardingWizard'));
const GuestLocalityPopup = lazy(() => import('./components/auth/GuestLocalityPopup'));

const Browse = lazy(() => import('./components/sections/Browse'));
const Blog = lazy(() => import('./components/sections/Blog'));
const Confessions = lazy(() => import('./components/sections/Confessions'));
const MyTierPage = lazy(() => import('./components/calls/MyTierPage'));

const Friends = lazy(() => import('./components/social/Friends'));
const Messages = lazy(() => import('./components/social/Messages'));
const FriendsSection = lazy(() => import('./components/social/FriendsSection'));

const Profile = lazy(() => import('./components/profile/Profile'));
const SharedProfile = lazy(() => import('./components/profile/SharedProfile'));
const VerificationPage = lazy(() => import('./components/profile/VerificationPage'));
const VerifyEmailPage = lazy(() => import('./components/verification/VerifyEmailPage'));
const ResetPasswordPage = lazy(() => import('./components/auth/ResetPasswordPage'));
const EditProfilePage = lazy(() => import('./components/profile/EditProfilePage'));

const Safety = lazy(() => import('./components/shared/Safety'));
const CommunityRulesPage = lazy(() => import('./pages/CommunityRulesPage'));
const AnnouncementsPage = lazy(() => import('./pages/AnnouncementsPage'));
const JoinCommunityPage = lazy(() => import('./pages/JoinCommunityPage'));

import CookieConsent from './components/shared/CookieConsent';

const Discover = lazy(() => import('./components/discovery/Discover'));
const DiscoverShell = lazy(() => import('./components/discovery/DiscoverShell'));
const CallConnectPage = lazy(() => import('./components/calls/CallConnectPage'));
const ChatConnectPage = lazy(() => import('./components/calls/chatcalls/ChatConnectPage'));
const EarnerStandbyPage = lazy(() => import('./components/calls/EarnerStandbyPage'));
const PayerChatSearchPage = lazy(() => import('./components/calls/PayerChatSearchPage'));
const RandomAudioCallPage = lazy(() => import('./components/calls/audiocalls/RandomAudioCallPage'));
const RandomVideoCallPage = lazy(() => import('./components/calls/videocalls/RandomVideoCallPage'));
const WeeklyEarningsDashboard = lazy(() => import('./components/coins/WeeklyEarningsDashboard'));
const EarnerTransactionsPage = lazy(() => import('./components/coins/EarnerTransactionsPage'));

const CoinsShop = lazy(() => import('./components/coins/CoinsShop'));
const BuyCoinsPage = lazy(() => import('./components/coins/BuyCoinsPage'));
const ReferEarnPage = lazy(() => import('./components/coins/ReferEarnPage'));
const PayPerUse = lazy(() => import('./components/coins/PayPerUse'));
const TransactionsPage = lazy(() => import('./components/coins/TransactionsPage'));
const CallOverlay = lazy(() => import('./components/social/CallOverlay'));

const TermsOfUse = lazy(() => import('./components/legal').then(m => ({ default: m.TermsOfUse })));
const PrivacyPolicy = lazy(() => import('./components/legal').then(m => ({ default: m.PrivacyPolicy })));
const CookiePolicy = lazy(() => import('./components/legal').then(m => ({ default: m.CookiePolicy })));
const Contact = lazy(() => import('./components/legal').then(m => ({ default: m.Contact })));
const HomePage = lazy(() => import('./components/home/HomePage'));
const PremiumChatPage = lazy(() => import('./components/chat/PremiumChatPage'));
const PremiumChatThreadPage = lazy(() => import('./components/chat/PremiumChatThreadPage'));
const SettingsPage = lazy(() => import('./components/settings/SettingsPage'));
const LanguagePage = lazy(() => import('./components/settings/LanguagePage'));
const RecentsPage = lazy(() => import('./components/recents/RecentsPage'));

import VerificationBanner from './components/verification/VerificationBanner';
import { useAuthFlow } from './hooks/useAuthFlow';
import { needsOnboarding } from './utils/user';
import { useCall } from './context/CallContext';
import { useCoins } from './context/CoinsContext';
import { useToast } from './context/ToastContext';
import { isEarnerGender } from './utils/genderAccent';
import { isPayerSearching } from './utils/mmState';
import { useWindowWidth, MOBILE_BREAKPOINT } from './hooks/useWindowWidth';

/* Shows a toast when the user returns from the email verification magic link */
function EmailVerifiedHandler() {
    const toast = useToast();
    useEffect(() => {
        const params = new URLSearchParams(window.location.search);
        const status = params.get('email_verified');
        if (!status) return;
        // Remove the param from the URL without a reload
        params.delete('email_verified');
        const newUrl = window.location.pathname + (params.toString() ? `?${params}` : '');
        window.history.replaceState({}, '', newUrl);
        if (status === 'success') toast.success('Email verified – your account is secure ✓');
        else if (status === 'expired') toast.error('Verification link expired. Please request a new one.');
        else if (status === 'invalid') toast.error('Invalid verification link.');
    }, []);
    return null;
}

/* Shows a toast once if the coin balance could not be loaded */
function CoinsErrorReporter() {
    const { balanceError, retryBalance } = useCoins();
    const toast = useToast();
    const reported = useRef(false);
    useEffect(() => {
        if (balanceError && !reported.current) {
            reported.current = true;
            toast.error('Could not load your coin balance. Check your connection.');
        }
        if (!balanceError) reported.current = false;
    }, [balanceError]); // eslint-disable-line react-hooks/exhaustive-deps
    if (!balanceError) return null;
    return (
        <div role="alert" style={{ position: 'fixed', left: 16, right: 16, bottom: 72, zIndex: 9000, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: '10px 14px', borderRadius: 12, background: '#1f2937', color: '#fff', fontSize: 14 }}>
            <span>Coin balance unavailable</span>
            <button type="button" onClick={retryBalance} style={{ background: '#f59e0b', color: '#111', border: 0, borderRadius: 8, padding: '6px 12px', fontWeight: 600, cursor: 'pointer' }}>Retry</button>
        </div>
    );
}

/* Scroll to top on every route change */
function ScrollToTop() {
    const { pathname } = useLocation();
    useEffect(() => { window.scrollTo(0, 0); }, [pathname]);
    return null;
}

/* Navigate away after a call ends – payers see a rating/retry feedback modal first; earners get no feedback page and go straight back. */
function CallFeedbackRouter() {
    const { endedCallMeta, clearEndedCallMeta, initiateCall } = useCall();
    const navigate = useNavigate();
    const currentUser = (() => { try { return JSON.parse(localStorage.getItem('user') || '{}'); } catch { return {}; } })();
    const isEarner = isEarnerGender(currentUser.gender);

    useEffect(() => {
        if (!endedCallMeta || !isEarner) return;
        clearEndedCallMeta();
        navigate('/home', { replace: true });
    }, [endedCallMeta]); // eslint-disable-line react-hooks/exhaustive-deps

    if (isEarner || !endedCallMeta) return null;

    const close = () => {
        clearEndedCallMeta();
        navigate('/call-connect', { replace: true });
    };

    const retry = () => {
        const peer = { id: endedCallMeta.peerId, name: endedCallMeta.peerName, profile_picture: endedCallMeta.peerPicture };
        clearEndedCallMeta();
        navigate('/call-connect', { replace: true });
        initiateCall(peer, endedCallMeta.mode === 'video' ? 'video' : 'audio');
    };

    const addCoins = () => {
        clearEndedCallMeta();
        navigate('/buy-coins', { replace: true });
    };

    return <CallFeedbackModal key={endedCallMeta.callId} meta={endedCallMeta} onClose={close} onRetry={retry} onAddCoins={addCoins} />;
}

/* App Content (authenticated) */
function AppContent({ user, onLogout, onUserUpdate }) {
    const { darkMode } = useTheme();
    const location = useLocation();
    const navigate = useNavigate();
    const windowWidth = useWindowWidth();
    const [routeTransitioning, setRouteTransitioning] = useState(false);
    const [isChatOpen, setIsChatOpen] = useState(false);

    useEffect(() => {
        const handler = (e) => setIsChatOpen(e.detail);
        window.addEventListener('bloop:chat-open', handler);
        return () => window.removeEventListener('bloop:chat-open', handler);
    }, []);

    // On fresh login/signup, guests go to /discover, everyone else to /home.
    useEffect(() => {
        const justAuthed = sessionStorage.getItem('just_authenticated');
        if (justAuthed) {
            sessionStorage.removeItem('just_authenticated');
            navigate(justAuthed === 'guest' ? '/discover' : '/home', { replace: true });
        }
    }, []); // eslint-disable-line react-hooks/exhaustive-deps

    const [payerSearching, setPayerSearching] = useState(() => isPayerSearching());
    useEffect(() => {
        const handler = () => setPayerSearching(isPayerSearching());
        window.addEventListener('bloop:mm-change', handler);
        return () => window.removeEventListener('bloop:mm-change', handler);
    }, []);

    const [chatThreadOpen, setChatThreadOpen] = useState(() => document.documentElement.dataset.chatThread === '1');
    useEffect(() => {
        const mo = new MutationObserver(() => setChatThreadOpen(document.documentElement.dataset.chatThread === '1'));
        mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-chat-thread'] });
        return () => mo.disconnect();
    }, []);

    // True whenever the user is on the Strangers or Messages tab
    const isDiscoverRoute =
        location.pathname.startsWith('/chat-with-strangers') ||
        location.pathname === '/friends/discover';

    // Full-screen purchase/onboarding routes that manage their own header
    // Pages with no top navbar at all
    const isNoTopNavRoute =
        location.pathname === '/buy-coins' ||
        location.pathname === '/earner-standby' ||
        location.pathname === '/recents' ||
        location.pathname === '/confessions' ||
        location.pathname === '/earner-earnings' ||
        location.pathname === '/earner-transactions' ||
        location.pathname === '/friends/discover' ||
        location.pathname === '/wallet' ||
        location.pathname === '/coins' ||
        location.pathname === '/profile' ||
        location.pathname === '/edit-profile' ||
        location.pathname.startsWith('/profile/') ||
        location.pathname.startsWith('/confessions/') ||
        location.pathname.startsWith('/premium-chat') ||
        location.pathname.startsWith('/chat/thread/') ||
        location.pathname.startsWith('/chat-with-strangers') ||
        location.pathname === '/referrals' ||
        location.pathname === '/my-tier' ||
        location.pathname === '/transactions' ||
        location.pathname === '/join-community' ||
        location.pathname === '/community-rules' ||
        location.pathname === '/announcements' ||
        location.pathname === '/random-video' ||
        location.pathname === '/random-audio';

    // Keep isNoNavRoute as alias for routes that hide BOTH bars (buy-coins, standby, premium-chat)
    const isNoNavRoute = isNoTopNavRoute;

    const isEarnerUser = isEarnerGender(user?.gender);

    // Pages that hide the bottom bar
    const isNoBottomBarRoute =
        location.pathname === '/buy-coins' ||
        (location.pathname === '/call-connect' && !isEarnerUser) ||
        location.pathname === '/recents' ||
        location.pathname === '/edit-profile' ||
        location.pathname === '/confessions' ||
        location.pathname.startsWith('/confessions/') ||
        location.pathname.startsWith('/premium-chat') ||
        location.pathname.startsWith('/chat/thread/') ||
        location.pathname.startsWith('/chat-with-strangers/messages') ||
        location.pathname === '/join-community' ||
        location.pathname === '/community-rules' ||
        location.pathname === '/announcements' ||
        location.pathname === '/random-video' ||
        location.pathname === '/random-audio' ||
        (location.pathname === '/home' && !isEarnerUser);

    // Routes where MobileBottomBar renders in normal document flow (scrolls with content)
    // instead of pinned to the viewport – no reserved bottom padding needed there, since
    // the nav isn't floating over anything.
    const isScrollableNavRoute =
        location.pathname === '/earner-standby' ||
        (location.pathname === '/call-connect' && isEarnerUser);

    // Routes where the right-side ad banner would be intrusive (calls, standby, feedback)
    const isNoBannerRoute =
        isNoNavRoute ||
        location.pathname === '/home' ||
        location.pathname.startsWith('/call-connect') ||
        location.pathname.startsWith('/chat-queue') ||
        location.pathname.startsWith('/earner-standby') ||
        location.pathname.startsWith('/random-video') ||
        location.pathname.startsWith('/random-audio');

    // Mount the shell on first visit to a discover route; never unmount after
    const [discoverMounted, setDiscoverMounted] = useState(isDiscoverRoute);
    useEffect(() => {
        if (isDiscoverRoute) setDiscoverMounted(true);
    }, [isDiscoverRoute]);

    // Top-level route key for page-enter animation; ignore the dynamic
    // segment of /confessions/:id and /profile/:userId so navigating between
    // detail views doesn't re-trigger the animation on every id change.
    // Strangers + Messages share a key so no splash fires when switching tabs.
    const routeKey = (() => {
        const p = location.pathname;
        if (p.startsWith('/confessions/')) return '/confessions/:id';
        if (p.startsWith('/profile/')) return '/profile/:userId';
        if (p.startsWith('/chat-with-strangers') || p === '/friends/discover') return '/discover-shell';
        if (p.startsWith('/friends')) return '/friends';
        return p;
    })();

    // Brief branded splash on route change ◆ skip within the discover shell
    const prevRouteKey = useRef(routeKey);
    useEffect(() => {
        if (prevRouteKey.current === routeKey) return;
        prevRouteKey.current = routeKey;
        if (routeKey === '/discover-shell') {
            setRouteTransitioning(false);
            return;
        }
        setRouteTransitioning(true);
        const t = setTimeout(() => setRouteTransitioning(false), 150);
        return () => clearTimeout(t);
    }, [routeKey]);

    const isMobile = windowWidth < MOBILE_BREAKPOINT;
    const isDesktop = windowWidth >= 1024;
    const hasDesktopNav = isDesktop && !['/buy-coins', '/earner-standby', '/random-audio', '/random-video', '/payer-chat-search'].includes(location.pathname);
    const desktopTopNavOffset = 72; // toolbar (54px) + gap; mirrors paddingLeft pattern
    const desktopSideNavOffset = hasDesktopNav ? 240 : 190;

    return (
        <div data-app-root="" className={hasDesktopNav ? 'desktop-app-shell' : undefined} style={{
            minHeight: '100vh',
            background: 'var(--bg-page)',
            transition: 'background 0.3s',
            position: 'relative',
            '--nav-top-offset': isNoNavRoute ? '0px' : (isMobile ? '64px' : `${desktopTopNavOffset}px`),
            // Exact edges of the route content area, for panels pinned between the navs.
            '--nav-bottom-offset': !isMobile && !isNoBottomBarRoute ? '68px' : '0px',
            '--content-left': isNoNavRoute || isMobile ? '0px' : `${desktopSideNavOffset}px`,
            '--content-right': !isMobile && !isNoBannerRoute ? '234px' : '0px',
        }}>
            {/* Global offline banner */}
            <OfflineBanner />
            {/* Search status – payer random search, or earner live search; visible on all pages */}
            {location.pathname !== '/buy-coins' && !chatThreadOpen && !location.pathname.startsWith('/chat/thread') && (() => {
                const SearchPill = isEarnerUser ? EarnerSearchPill : PayerSearchPill;
                return <SearchPill left={isMobile ? 0 : desktopSideNavOffset} right={isDesktop ? 24 : (isMobile && !isNoBannerRoute ? 234 : 0)} placement={location.pathname.startsWith('/premium-chat') ? 'above-composer' : isMobile || location.pathname.startsWith('/recents') ? 'bottom' : isNoBottomBarRoute ? 'bottom' : 'above-nav'} />;
            })()}
            {/* Audio unlock banner – shown until earner taps to unlock call sound */}
            <AudioBanner />
            <MediaPermissionHost />
            <VoiceIntroNudge />
            <StrangerRequestAlert />
            {/* Fires a toast if the user just verified their email via magic link */}
            <EmailVerifiedHandler />
            {/* Fires a toast if the coin balance could not be loaded */}
            <CoinsErrorReporter />
            {/* Global access-gate upsell modal ◆ rendered once at root */}
            <AccessGateModal />
            <GuestSignupModal />
            {/* Global call overlay ◆ renders incoming ring + active call UI */}
            <CallOverlay />
            {/* Earner live-photo requests – global so they arrive on every page */}
            <PhotoRequestHost />
            {/* Navigates to feedback page after every billable call */}
            <CallFeedbackRouter />
            <ScrollToTop />

            {(!isNoNavRoute || hasDesktopNav) && <Navbar user={user} onLogout={onLogout} />}
            {!isMobile && !isDesktop && !isNoBannerRoute && <DesktopAdBanner user={user} />}
            
            {/* Watermark – responsive, non-interactive */}
            <div aria-hidden style={{
                position: 'fixed',
                bottom: isMobile ? 84 : 20,
                right: 16,
                zIndex: 1,
                pointerEvents: 'none',
                userSelect: 'none',
                opacity: darkMode ? 0.07 : 0.055,
            }}>
                <BloopLogo size={Math.min(Math.max(windowWidth * 0.04, 22), 38)} darkMode={darkMode} withText />
            </div>

            {/* Route-change splash overlay */}
            {routeTransitioning && (
                <div style={{
                    position: 'fixed',
                    top: isMobile ? 64 : 0,
                    left: isMobile ? 0 : desktopSideNavOffset,
                    right: 0,
                    bottom: (isMobile && !isNoBottomBarRoute) ? 72 : 0,
                    zIndex: 800,
                    background: 'var(--bg-overlay)',
                    backdropFilter: 'blur(8px)',
                    WebkitBackdropFilter: 'blur(8px)',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    animation: 'fadeIn 0.16s ease',
                    pointerEvents: 'none',
                }}>
                    <BloopLoader compact darkMode={darkMode} message={null} />
                </div>
            )}

            {/* Main content */}
            {/* Persistent discover+messages shell ◆ both tabs stay mounted once visited */}
            {discoverMounted && (
                <div
                    className="discover-shell-wrapper"
                    style={{
                        display: isDiscoverRoute ? 'flex' : 'none',
                        visibility: isDiscoverRoute ? 'visible' : 'hidden',
                        pointerEvents: isDiscoverRoute ? 'auto' : 'none',
                        paddingTop: isNoNavRoute ? '0' : (isMobile ? '64px' : `${desktopTopNavOffset}px`),
                        paddingLeft: isNoNavRoute ? '0' : (isMobile ? '0' : `${desktopSideNavOffset}px`),
                        paddingRight: '0',
                        paddingBottom: isMobile && !isNoBottomBarRoute ? '72px' : '0',
                    }}
                >
                    <Suspense fallback={<BloopLoader compact darkMode={darkMode} message={null} />}>
                        <DiscoverShell user={user} />
                    </Suspense>
                </div>
            )}

            <div
                key={routeKey}
                className="app-route-content"
                style={{
                    paddingTop: isNoNavRoute ? '0' : (isMobile ? '64px' : `${desktopTopNavOffset}px`),
                    paddingLeft: isNoNavRoute ? '0' : (isMobile ? '0' : `${desktopSideNavOffset}px`),
                    paddingRight: (!isMobile && !isNoBannerRoute) ? '234px' : '0',
                    paddingBottom: isMobile && !isNoBottomBarRoute && !isScrollableNavRoute ? '72px' : '0',
                    animation: 'pageEnter 0.28s cubic-bezier(0.34,1.56,0.64,1)',
                    display: isDiscoverRoute ? 'none' : 'block',
                }}
            >
                <Suspense fallback={<BloopLoader compact darkMode={darkMode} message={null} />}>
                    <Routes>
                        <Route path="/" element={<Navigate to={(user?.account_type === 'guest' || user?.is_guest) ? '/discover' : '/home'} replace />} />
                        <Route path="/home" element={<HomePage user={user} />} />
                        <Route path="/premium-chat" element={<PremiumChatPage />} />
                        <Route path="/browse" element={<Browse user={user} />} />
                        {/* Discover routes are handled by DiscoverShell above */}
                        <Route path="/chat-with-strangers" element={null} />
                        <Route path="/chat-with-strangers/*" element={null} />
                        <Route path="/call-connect" element={<CallConnectPage user={user} />} />
                        <Route path="/random-audio" element={<RandomAudioCallPage darkMode={darkMode} />} />
                        <Route path="/random-video" element={<RandomVideoCallPage darkMode={darkMode} />} />
                        <Route path="/chat-queue" element={<ChatConnectPage />} />
                        <Route path="/chat-connect" element={<Navigate to="/chat-queue" replace />} />
                        <Route path="/payer-chat-search" element={<PayerChatSearchPage />} />
                        <Route path="/chat-searching" element={<Navigate to="/payer-chat-search" replace />} />
                        {/* Friends routes ◆ specific paths before wildcard */}
                        <Route path="/friends" element={<Friends />} />
                        <Route path="/friends/discover" element={null} />
                        <Route path="/chat-with-strangers/messages" element={null} />
                        <Route path="/friends/*" element={<FriendsSection user={user} />} />
                        <Route path="/premium" element={<Navigate to="/coins" replace />} />
                        <Route path="/coins" element={(user?.account_type === 'guest' || user?.is_guest) ? <GuestWalletRedirect /> : isEarnerGender(user?.gender) ? <Navigate to="/earner-earnings" replace /> : <CoinsShop />} />
                        <Route path="/wallet" element={(user?.account_type === 'guest' || user?.is_guest) ? <GuestWalletRedirect /> : isEarnerGender(user?.gender) ? <Navigate to="/earner-earnings" replace /> : <CoinsShop />} />
                        <Route path="/buy-coins" element={<BuyCoinsPage />} />
                        <Route path="/referrals" element={<ReferEarnPage />} />
                        <Route path="/refer-earn" element={<Navigate to="/referrals" replace />} />
                        <Route path="/transactions" element={<TransactionsPage />} />
                        <Route path="/coins/unlock" element={<div className="container"><PayPerUse /></div>} />
                        <Route path="/verify" element={<VerificationPage user={user} onUserUpdate={onUserUpdate} />} />
                        <Route path="/verify-email" element={<VerifyEmailPage loggedIn />} />
                        <Route path="/reset-password" element={<ResetPasswordPage />} />
                        <Route path="/confessions" element={<Confessions user={user} />} />
                        <Route path="/confessions/:id" element={<Confessions user={user} />} />
                        <Route path="/my-tier" element={<MyTierPage />} />
                        <Route path="/blog" element={<Blog />} />
                        <Route path="/profile" element={<Profile user={user} onUserUpdate={onUserUpdate} />} />
                        <Route path="/profile/:userId" element={<Profile user={user} onUserUpdate={onUserUpdate} />} />
                        <Route path="/edit-profile" element={<EditProfilePage onUserUpdate={onUserUpdate} />} />
                        <Route path="/share/profile/:userId" element={<SharedProfile />} />
                        <Route path="/safety" element={<Safety user={user} />} />
                        <Route path="/community-rules" element={<CommunityRulesPage />} />
                        <Route path="/announcements" element={<AnnouncementsPage />} />
                        <Route path="/join-community" element={<JoinCommunityPage />} />
                        {/* Legal pages */}
                        <Route path="/terms" element={<TermsOfUse onBack={() => window.history.back()} />} />
                        <Route path="/privacy" element={<PrivacyPolicy onBack={() => window.history.back()} />} />
                        <Route path="/cookies" element={<CookiePolicy onBack={() => window.history.back()} />} />
                        <Route path="/contact" element={<Contact onBack={() => window.history.back()} />} />
                        {/* Backward compat redirects */}
                        <Route path="/notifications" element={<Navigate to="/settings" replace />} />
                        <Route path="/talk-to-strangers" element={<Navigate to="/chat-with-strangers" replace />} />
                        <Route path="/talk-to-strangers/*" element={<Navigate to="/chat-with-strangers" replace />} />
                        <Route path="/discover" element={<Navigate to="/chat-with-strangers" replace />} />
                        <Route path="/messages" element={<Navigate to="/chat-with-strangers/messages" replace />} />
                        {/* Settings & new pages */}
                        <Route path="/settings" element={<SettingsPage onLogout={onLogout} />} />
                        <Route path="/language" element={<LanguagePage />} />
                        <Route path="/recents" element={<RecentsPage />} />
                        <Route path="/earner-earnings" element={<WeeklyEarningsDashboard />} />
                        <Route path="/earner-transactions" element={<EarnerTransactionsPage />} />
                        <Route path="/earner-dashboard" element={<EarnerTransactionsPage />} />
                        <Route path="/earnings" element={<Navigate to="/earner-earnings" replace />} />
                        <Route path="/earner-standby" element={<EarnerStandbyPage />} />
                        <Route path="/standby" element={<Navigate to="/earner-standby" replace />} />
                        <Route path="/chat/thread/:threadId" element={<PremiumChatThreadPage />} />
                        {/* Catch-all: proper 404 page */}
                        <Route path="*" element={<NotFoundPage />} />
                    </Routes>
                </Suspense>
            </div>

            {/* Rendered after route content (not before): on routes where MobileBottomBar becomes
          non-fixed (scrollableNav in MobileBottomBar itself), its DOM position must follow the
          page content so scrolling past that content is what reveals it. position:fixed on every
          other route makes this placement irrelevant there – only stacking/z-index matters then. */}
            {isMobile && !isNoBottomBarRoute && <MobileBottomBar user={user} onLogout={onLogout} />}
        </div>
    );
}

function _SessionSplash() {
    const { darkMode } = useTheme();
    return (
        <div style={{
            minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center',
            background: darkMode ? '#0f0f1a' : '#faf9f6',
        }}>
            <BloopLoader fullPage darkMode={darkMode} size={44} />
        </div>
    );
}

function GuestWalletRedirect() {
    const navigate = useNavigate();
    React.useEffect(() => {
        navigate('/', { replace: true });
        window.dispatchEvent(new CustomEvent('bloop:guest-upgrade-required'));
    }, [navigate]);
    return null;
}

/* --- Main App --- */
function App() {
    const { user, setUser, sessionLoading } = useSessionRestore();
    const {
        currentView,
        selectedCategory,
        initialSignInMode,
        handleSelectCategory,
        handleSignIn,
        handleAuth,
        handleBackToWelcome,
        handleLogout,
        handleOnboardingComplete,
        needsGuestLocality,
        handleGuestLocalityComplete,
    } = useAuthFlow(setUser);

    usePresenceHeartbeat(user);

    // Stamp current app view on <html> so GuestSignupModal can read it for restore-after-conversion
    useEffect(() => {
        if (currentView !== undefined) {
            document.documentElement.dataset.appView = currentView ?? '';
        }
    }, [currentView]);

    useEffect(() => {
        const onGuestLogout = () => handleLogout();
        const onGuestLogin = () => handleSignIn();
        const onGuestConverted = (e) => handleAuth(e.detail.user, null, e.detail.opts || {});
        window.addEventListener('bloop:guest-logout', onGuestLogout);
        window.addEventListener('bloop:guest-login', onGuestLogin);
        window.addEventListener('bloop:guest-converted', onGuestConverted);
        return () => {
            window.removeEventListener('bloop:guest-logout', onGuestLogout);
            window.removeEventListener('bloop:guest-login', onGuestLogin);
            window.removeEventListener('bloop:guest-converted', onGuestConverted);
        };
    }, []);

    /* -- Not authenticated -- */
    if (sessionLoading) {
        // Show animated branded loading state while verifying the session cookie
        return (
            <ThemeProvider>
                <_SessionSplash />
            </ThemeProvider>
        );
    }

    if (!user) {
        // The emailed verification link must work even when opened in a browser that isn't signed in
        if (window.location.pathname === '/verify-email' || window.location.pathname === '/reset-password') {
            return (
                <ThemeProvider>
                    <ErrorBoundary>
                        <Router>
                            <Suspense fallback={null}>
                                <Routes>
                                    <Route path="/verify-email" element={<VerifyEmailPage />} />
                                    <Route path="/reset-password" element={<ResetPasswordPage />} />
                                    <Route path="*" element={<Navigate to="/" replace />} />
                                </Routes>
                            </Suspense>
                        </Router>
                    </ErrorBoundary>
                </ThemeProvider>
            );
        }
        // Allow shared profile pages without auth
        if (window.location.pathname.startsWith('/share/profile/')) {
            return (
                <ThemeProvider>
                    <ErrorBoundary>
                        <Router>
                            <div style={{ minHeight: '100vh' }}>
                                <OfflineBanner />
                                <Suspense fallback={null}>
                                    <Routes>
                                        <Route path="/share/profile/:userId" element={<SharedProfile />} />
                                        <Route path="*" element={<Navigate to="/" replace />} />
                                    </Routes>
                                </Suspense>
                            </div>
                        </Router>
                    </ErrorBoundary>
                </ThemeProvider>
            );
        }
        // Allow confessions page as landing ◆ check URL
        if (window.location.pathname.startsWith('/confessions')) {
            return (
                <ThemeProvider>
                    <ErrorBoundary>
                        <Router>
                            <div style={{ minHeight: '100vh' }}>
                                <OfflineBanner />
                                <Suspense fallback={null}>
                                    <Routes>
                                        <Route path="/confessions" element={
                                            <Confessions user={null} darkMode={false} onSignIn={() => { window.history.pushState({}, '', '/'); setCurrentView('signin'); }} />
                                        } />
                                        <Route path="/confessions/:id" element={
                                            <Confessions user={null} darkMode={false} onSignIn={() => { window.history.pushState({}, '', '/'); setCurrentView('signin'); }} />
                                        } />
                                        <Route path="*" element={<Navigate to="/confessions" replace />} />
                                    </Routes>
                                </Suspense>
                            </div>
                        </Router>
                    </ErrorBoundary>
                </ThemeProvider>
            );
        }
        if (currentView === 'welcome') {
            return (
                <ThemeProvider>
                    <ErrorBoundary>
                        <OfflineBanner />
                        <Suspense fallback={null}>
                            <Welcome onSelectCategory={handleSelectCategory} onAuth={handleAuth} onSignIn={handleSignIn} />
                        </Suspense>
                    </ErrorBoundary>
                </ThemeProvider>
            );
        }
        if (currentView === 'signin') {
            return (
                <ThemeProvider>
                    <ErrorBoundary>
                        <OfflineBanner />
                        <Suspense fallback={null}>
                            <SignIn
                                onAuth={handleAuth}
                                selectedCategory={selectedCategory}
                                onBack={handleBackToWelcome}
                                initialMode={initialSignInMode}
                            />
                        </Suspense>
                    </ErrorBoundary>
                </ThemeProvider>
            );
        }
    }

    /* -- Authenticated -- main app -- */
    return (
        <ErrorBoundary>
            <AppProviders>
                <Router>
                    <MatchmakingProvider>
                        <CallProvider>
                            <BadgeProvider>
                                <FollowProvider>
                                    <AppContent user={user} onLogout={handleLogout} onUserUpdate={setUser} />
                                </FollowProvider>
                            </BadgeProvider>
                        </CallProvider>
                    </MatchmakingProvider>
                </Router>
                <CookieConsent />
                {needsOnboarding(user) && (
                    <Suspense fallback={null}>
                        <OnboardingWizard user={user} onComplete={handleOnboardingComplete} />
                    </Suspense>
                )}
                {/* Locality popup – shown on every guest login */}
                {needsGuestLocality && user && (
                    <Suspense fallback={null}>
                        <GuestLocalityPopup city={user.city} onComplete={handleGuestLocalityComplete} />
                    </Suspense>
                )}
            </AppProviders>
        </ErrorBoundary>
    );
}

function NotFoundPage() {
    const navigate = useNavigate();
    const { darkMode } = useTheme();

    const ink = darkMode ? 'rgba(240,240,250,0.92)' : '#0d1a26';
    const sub = darkMode ? 'rgba(240,240,250,0.42)' : 'rgba(13,26,38,0.6)';
    const card = darkMode ? 'rgba(255,255,255,0.04)' : '#ffffff';
    const bdr = darkMode ? 'rgba(255,255,255,0.08)' : 'rgba(13,26,38,0.12)';
    const page = darkMode ? '#0d0d1a' : '#f5f4f9';

    const DESTINATIONS = [
        {
            label: 'Discover',
            desc: 'Meet new people',
            path: '/chat-with-strangers',
            icon: (
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                    <circle cx="9" cy="7" r="4" />
                    <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
                    <path d="M16 3.13a4 4 0 0 1 0 7.75" />
                </svg>
            ),
        },
        {
            label: 'Messages',
            desc: 'Your conversations',
            path: '/chat-with-strangers/messages',
            icon: (
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                </svg>
            ),
        },
        {
            label: 'Calls',
            desc: 'Connect live',
            path: '/call-connect',
            icon: (
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07A19.5 19.5 0 0 1 4.89 12 19.79 19.79 0 0 1 1.89 3.43 2 2 0 0 1 3.89 2H6.9a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 22 16.92z" />
                </svg>
            ),
        },
    ];

      return (
    <div style={{
      minHeight: 'calc(100vh - 64px)',
      background: page,
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      padding: '40px 24px', boxSizing: 'border-box',
      position: 'relative', overflow: 'hidden',
      fontFamily: '"Inter","SF Pro Display",system-ui,sans-serif',
    }}>
      {/* Ambient glow */}
      <div style={{
        position: 'absolute', width: 560, height: 560, borderRadius: '50%',
        background: darkMode
          ? 'radial-gradient(circle, rgba(99,102,241,0.11) 0%, transparent 65%)'
          : 'radial-gradient(circle, rgba(99,102,241,0.07) 0%, transparent 65%)',
        top: '50%', left: '50%',
        transform: 'translate(-50%, -60%)',
        pointerEvents: 'none',
      }} />

      <div style={{ textAlign: 'center', maxWidth: 420, position: 'relative', zIndex: 1, width: '100%' }}>

        {/* Code badge */}
        <div style={{
          display: 'inline-flex', alignItems: 'center', gap: 6,
          padding: '5px 14px', borderRadius: 999,
          background: darkMode ? 'rgba(99,102,241,0.12)' : 'rgba(99,102,241,0.08)',
          border: `1px solid ${darkMode ? 'rgba(99,102,241,0.28)' : 'rgba(99,102,241,0.2)'}`,
          marginBottom: 28,
        }}>
          <span style={{ fontSize: 11, fontWeight: 800, color: '#6366f1', letterSpacing: '0.12em', textTransform: 'uppercase' }}>Error 404</span>
        </div>

        {/* Heading */}
        <h1 style={{
          fontSize: 'clamp(28px, 7vw, 40px)', fontWeight: 800,
          color: ink, margin: '0 0 14px',
          letterSpacing: '-0.8px', lineHeight: 1.15,
        }}>
          This page doesn't exist
        </h1>

        <p style={{
          fontSize: 15, color: sub, margin: '0 0 40px',
          lineHeight: 1.7, maxWidth: 320, marginLeft: 'auto', marginRight: 'auto',
        }}>
          The link may be broken or the page may have moved. Jump back to something real.
        </p>

        {/* Quick-nav cards */}
        <div style={{
          display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)',
          gap: 10, marginBottom: 32,
        }}>
          {DESTINATIONS.map(({ label, desc, path, icon }) => (
            <button
              key={path}
              onClick={() => navigate(path)}
              style={{
                display: 'flex', flexDirection: 'column', alignItems: 'center',
                gap: 8, padding: '16px 10px',
                borderRadius: 14,
                border: `1px solid ${bdr}`,
                background: card,
                backdropFilter: 'blur(12px)',
                cursor: 'pointer', fontFamily: 'inherit',
                transition: 'transform 0.12s, box-shadow 0.12s',
                boxShadow: darkMode ? 'none' : '0 1px 6px rgba(0,0,0,0.06)',
              }}
              onMouseEnter={e => { e.currentTarget.style.transform = 'translateY(-2px)'; e.currentTarget.style.boxShadow = darkMode ? '0 6px 24px rgba(0,0,0,0.24)' : '0 6px 20px rgba(0,0,0,0.1)'; }}
              onMouseLeave={e => { e.currentTarget.style.transform = ''; e.currentTarget.style.boxShadow = darkMode ? 'none' : '0 1px 6px rgba(0,0,0,0.06)'; }}
            >
              <span style={{ color: '#6366f1' }}>{icon}</span>
              <div style={{ fontSize: 12.5, fontWeight: 700, color: ink, marginBottom: 2 }}>{label}</div>
              <div style={{ fontSize: 11, color: sub }}>{desc}</div>
            </button>
          ))}
        </div>

        {/* Back link */}
        <button
          onClick={() => navigate(-1)}
          style={{
            background: 'none', border: 'none', cursor: 'pointer',
            fontSize: 13, color: sub, fontFamily: 'inherit',
            display: 'inline-flex', alignItems: 'center', gap: 5,
            padding: '6px 0',
          }}
        >
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <line x1="19" y1="12" x2="5" y2="12" />
            <polyline points="12 19 5 12 12 5" />
          </svg>
          Go back
        </button>

      </div>
    </div>
  );
}

export default App;