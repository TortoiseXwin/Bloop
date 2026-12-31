import axios from 'axios';
import { disconnectSocket } from './utils/socketManager';
import { compressImage } from './utils/imageCompress';

export const randomUUID = () =>
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
        const r = Math.random() * 16 | 0;
        return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16);
      });

const API_BASE_URL = (import.meta.env.VITE_API_URL || '') + '/api';

// Create axios instance with credentials enabled
const api = axios.create({
  baseURL: API_BASE_URL,
  headers: { 'Content-Type': 'application/json' },
  withCredentials: true,
  timeout: 15000, // 15s - prevents requests hanging forever
});

// Multipart uploads (photos, voice intro) on mobile networks routinely exceed 15s.
const UPLOAD_TIMEOUT_MS = 60000;

function encryptedPayload(ciphertext, nonce) {
  if (typeof ciphertext !== 'string' || typeof nonce !== 'string' || !nonce) {
    const error = new Error('Encryption is required. Your message was not sent. Reopen the chat and retry.');
    error.code = 'ENCRYPTION_REQUIRED';
    throw error;
  }
  return { ciphertext, nonce };
}

// -- Request interceptor: attach request ID + CSRF token --
// CSRF: reads the csrf_token cookie (set by the server as non-httpOnly) and echoes it
// as X-CSRF-Token so the server can validate the double-submit pair.
api.interceptors.request.use((config) => {
  config.headers['X-Request-ID'] = Math.random().toString(36).slice(2) + Date.now().toString(36);
  const csrf = document.cookie.split(';').find(r => r.startsWith('csrf_token='))?.split('=')[1];
  if (csrf) config.headers['X-CSRF-Token'] = decodeURIComponent(csrf);
  return config;
});

// -- Response interceptor: session expiry + timeout handling --
api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.code === 'ECONNABORTED') {
      // Request timed out
      return Promise.reject(new Error('Request timed out. Check your connection.'));
    }
    if (error.response?.status === 401) {
      const url = error.config?.url || '';
      const code = error.response?.data?.code;

      // Guest trying to do something - show inline sign-up modal, never redirect.
      if (code === 'GUEST_UPGRADE_REQUIRED') {
        window.dispatchEvent(new CustomEvent('bloop:guest-upgrade-required'));
        return Promise.reject(error);
      }

      // Never redirect for login/register/verify/heartbeat - let the form handle its own errors
      const isAuthFlow = url.includes('/auth/login') || url.includes('/auth/register') ||
        url.includes('/auth/verify') || url.includes('/auth/heartbeat') ||
        url.includes('/auth/guest') || url.includes('/auth/logout') ||
        // These re-check the user's password and answer a wrong one with 401 - that is a
        // form error, not an expired session (it must not log the user out).
        url.includes('/auth/change-password') ||
        // /profile is polled during session restore before login exists; a 401 there
        // just means "not logged in yet" and must not force-reload the page.
        (url === '/profile' && (error.config?.method === 'delete' || error.config?.method === 'get'));

      if (!isAuthFlow) {
        localStorage.removeItem('token');
        localStorage.removeItem('user');
        localStorage.removeItem('loginTime');
        localStorage.removeItem('bloop:liveStart');
        localStorage.removeItem('earner_online');
        sessionStorage.setItem('authMsg', 'Your session has expired. Please sign in again.');
        try { disconnectSocket(); } catch {}
        window.location.href = '/';
      }
    }

    if (error.response?.status === 429) {
      const serverMsg = error.response.data?.error;
      error.message = typeof serverMsg === 'string' && serverMsg ? serverMsg : 'Too many requests. Please slow down.';
      return Promise.reject(error);
    }

    if (error.response?.status >= 500) {
      const friendly = 'Something went wrong on our end. Please try again shortly.';
      error.message = friendly;
      if (error.response.data) error.response.data.error = friendly;
      return Promise.reject(error);
    }
    if (!error.response && error.message === 'Network Error') {
      error.message = 'Could not reach the server. Check your connection.';
    }
    return Promise.reject(error);
  }
);

// Auth API
export const authAPI = {
  getOnlineCount: () => api.get('/auth/online-count'),
  register: (userData) => api.post('/auth/register', userData),
  login: (credentials) => api.post('/auth/login', credentials),
  verifyLoginOtp: ({ email, otp }) => api.post('/auth/login/verify-otp', { email, otp }),
  resendOtp: ({ email }) => api.post('/auth/login/resend-otp', { email }),
  forgotPassword: ({ email, cfTurnstileToken }) => api.post('/auth/forgot-password', { email, cfTurnstileToken }),
  resetPassword: ({ token, newPassword }) => api.post('/auth/reset-password', { token, newPassword }),
  phoneLoginSend: ({ phone_number, country, cfTurnstileToken }) => api.post('/auth/login/phone/send', { phone_number, country, cfTurnstileToken }),
  phoneLoginVerify: ({ phone_number, country, otp }) => api.post('/auth/login/phone/verify', { phone_number, country, otp }),
  guest: (data) => api.post('/auth/guest', data || {}),
  logout: () => api.post('/auth/logout'), // No token needed - read from cookie
  changePassword: (currentPassword, newPassword) => api.post('/auth/change-password', { currentPassword, newPassword }),
  convertGuest: (guestId) => api.post('/auth/convert-guest', { guestId }),
  verify: () => api.get('/auth/verify'),
  sendGenderOtp: () => api.post('/auth/gender-verify/send-otp'),
  verifyGenderOtp: (code) => api.post('/auth/gender-verify/verify-otp', { code }),
  sendEmailVerification: () => api.post('/auth/verify-email/send'),
  confirmEmailToken: (token) => api.post('/auth/verify-email/confirm', { token }),
  sendPhoneOtp: (phone_number, country) => api.post('/auth/verify-phone/send', phone_number ? { phone_number, country } : {}),
  confirmPhoneOtp: (otp) => api.post('/auth/verify-phone/confirm', { otp }),
  getVerificationStatus: () => api.get('/auth/verification-status'),
};

// Profile API
export const profileAPI = {
  getProfile: () => api.get('/profile'),
  updateProfile: (data) => api.put('/profile', data),
  completeOnboarding: (data) => api.post('/profile/onboarding-complete', data),
  getOnboardingDraft: () => api.get('/profile/onboarding-draft'),
  saveOnboardingDraft: (draft) => api.put('/profile/onboarding-draft', draft),
  getUser: (userId) => api.get(`/profile/${userId}`),
  getPublicProfile: (userId) => api.get(`/profile/share/${userId}`),
  // Passwordless (Google) accounts send confirm: 'DELETE' instead of a password
  deleteAccount: (password, confirm, acknowledgeForfeit = false) =>
    api.delete('/profile', { data: { password, confirm, acknowledgeForfeit } }),
  // What deleting the account forfeits (coins, promo, unpaid earnings, referral, pending payout)
  deletionPreview: () => api.get('/profile/deletion-preview'),
  // Multipart file upload only - the server rejects a photoUrl string (400).
  uploadPhoto: async (file) => {
    const form = new FormData();
    form.append('photo', await compressImage(file));
    return api.post('/profile/upload-photo', form, { headers: { 'Content-Type': 'multipart/form-data' }, timeout: UPLOAD_TIMEOUT_MS });
  },
  getMatches: (limit = 50, scope = {}) => api.get(`/profile/matches/suggestions?limit=${limit}${scope ? `&scope=${scope}` : ''}`),
  getLocations: () => api.get('/profile/locations'),
  flagUser: (userId, reason, description) => api.post(`/profile/flag/${userId}`, { reason, description }),
  likeUser: (userId) => api.post(`/profile/like/${userId}`),
  getStats: () => api.get('/profile/stats'),
  getRoomStats: () => api.get('/profile/room-stats'),
  heartbeat: () => api.post('/auth/heartbeat'),
  updatePublicKey: (publicKey) => api.put('/profile/public-key', { publicKey }),
  getPublicKey: (userId) => api.get(`/profile/public-key/${userId}`, { validateStatus: s => s === 200 || s === 404 }),
  updateAvailability: (data) => api.patch('/profile/availability', data),
  
  // Photo gallery (earner uploads; payer views/unlocks)
  uploadGalleryPhoto: async (file) => {
    const form = new FormData();
    form.append('photo', await compressImage(file));
    return api.post('/profile/photos', form, { headers: { 'Content-Type': 'multipart/form-data' }, timeout: UPLOAD_TIMEOUT_MS });
  },
  deleteGalleryPhoto: (photoId) => api.delete(`/profile/photos/${photoId}`),
  setPhotoPrimary: (photoId) => api.patch(`/profile/photos/${photoId}/primary`),
  setPhotoPrivacy: (photoId, isPrivate) => api.patch(`/profile/photos/${photoId}/privacy`, { is_private: isPrivate }),
  getGallery: (userId) => api.get(`/profile/${userId}/photos`),

  uploadVoiceIntro: (blob) => {
    const ext = (blob.type || '').includes('mp4') ? 'm4a' : (blob.type || '').includes('ogg') ? 'ogg' : 'webm';
    const form = new FormData();
    form.append('audio', blob, `voice.${ext}`);
    return api.post('/profile/voice-intro', form, { headers: { 'Content-Type': 'multipart/form-data' }, timeout: UPLOAD_TIMEOUT_MS });
  },
  deleteVoiceIntro: () => api.delete('/profile/voice-intro'),

  // Live photo requests
  requestLivePhoto: (earnerId) => api.post('/profile/photo-requests', { earnerId }),
  fulfillPhotoRequest: async (requestId, file) => {
    const form = new FormData();
    form.append('photo', await compressImage(file));
    return api.post(`/profile/photo-requests/${requestId}/fulfill`, form, {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: UPLOAD_TIMEOUT_MS,
    });
  },
  declinePhotoRequest: (requestId) => api.post(`/profile/photo-requests/${requestId}/decline`),
  // Voice intro report: reason ∈ inappropriate | harassment | spam | not_their_voice | other
  reportVoiceIntro: (userId, reason) => api.post(`/profile/${userId}/voice-intro/report`, { reason }),
};

// Safety API
export const safetyAPI = {
  report: (data) => api.post('/safety/report', data),
  block: (blockedUserId) => api.post('/safety/block', { blockedUserId }),
  getTips: () => api.get('/safety/tips'),
  getResources: () => api.get('/safety/resources'),
};

// Friends API
export const friendsAPI = {
  sendRequest: (receiverId, message) => api.post('/friends/request', {
    receiverId,
    message
  }),
  getReceivedRequests: () => api.get('/friends/requests/received'),
  getSentRequests: () => api.get('/friends/requests/sent'),
  acceptRequest: (requestId) => api.put(`/friends/request/${requestId}/accept`, {}),
  rejectRequest: (requestId) => api.put(`/friends/request/${requestId}/reject`, {}),
  cancelRequest: (requestId) => api.delete(`/friends/request/${requestId}`),
  getFriends: () => api.get('/friends'),
  removeFriend: (friendId) => api.delete(`/friends/${friendId}`),
};

// Messages API
export const messagesAPI = {
  getConversations: () => api.get('/messages/conversations'),
  getOrCreateConversation: (otherUserId) => api.get(`/messages/conversation/${otherUserId}`),
  getMessages: (conversationId, limit = 50, offset = 0) =>
    api.get(`/messages/${conversationId}?limit=${limit}&offset=${offset}`),
  sendMessage: (conversationId, receiverId, messageText, messageType = 'text', ciphertext = null, nonce = null) =>
    api.post('/messages/send', {
      conversationId, receiverId,
      messageType, ...encryptedPayload(ciphertext, nonce),
    }),
  markAsRead: (messageId) => api.put(`/messages/${messageId}/read`),
  buyVipPack: (conversationId) => api.post('/messages/vip-pack', { conversationId }),
  deleteConversation: (conversationId) => api.delete(`/messages/conversations/${conversationId}`),
};

export const randomChatAPI = {
  start: () => api.post('/chat/random'),
  graduation: () => api.get('/chat/random/graduation'),
};

// Confessions API
export const confessionsAPI = {
  getAll: (params = {}) => api.get('/confessions', { params }),
  getStats: () => api.get('/confessions/stats/overview'),
  create: (data) => api.post('/confessions', data),
  vote: (id, voteType) => {
    // Normalize UI aliases ('real'/'fake') to the canonical API values ('up'/'down')
    const normalized = voteType === 'real' ? 'up' : voteType === 'fake' ? 'down' : voteType;
    return api.post(`/confessions/${id}/vote`, { voteType: normalized });
  },
  react: (id, reactionType) => api.post(`/confessions/${id}/react`, { reactionType }),
  comment: (id, content) => api.post(`/confessions/${id}/comment`, { content }),
  getComments: (id, page = 1) => api.get(`/confessions/${id}/comments?page=${page}`),
  share: (id, platform = 'link') => api.post(`/confessions/${id}/share`, { platform }),
  report: (id, reason, description, commentId) =>
    api.post(`/confessions/${id}/report`, { reason, description, commentId }),
};

// Payments API
export const paymentsAPI = {
  getStatus: () => api.get('/payments/status'),
  // Razorpay (India)
  razorpayHistory: (page = 1) => api.get(`/payments/razorpay/history?page=${page}&limit=20`),
  // Paddle (International)
};

// Coins API
export const coinsAPI = {
  getBalance: () => api.get('/coins/balance'),
  getDailyStatus: () => api.get('/coins/earn/daily/status'),
  earnDaily: () => api.post('/coins/earn/daily'),
  earn: (reason) => api.post('/coins/earn', { reason }),
  spend: (amount, reason) => api.post('/coins/spend', { amount, reason }),
  getHistory: (limit = 30, offset = 0) => api.get(`/coins/history?limit=${limit}&offset=${offset}`),
  getPacks: () => api.get('/payments/coins/packs'),
  purchaseRazorpayOrder: (packId, flashSale) => api.post('/payments/coins/razorpay/create-order', { packId, flashSale }),
  purchaseRazorpayVerify: (data) => api.post('/payments/coins/razorpay/verify', data),
  purchasePaddleCheckout: (packId) => api.post('/payments/coins/paddle/create-checkout', { packId }),
};

export const walletAPI = {
  getBalance: () => api.get('/wallet/balance'),
  getSummary: (days) => api.get(`/wallet/summary?days=${days ?? ''}`),
  getPayoutStatus: () => api.get('/wallet/payout-status'),
  withdraw: (data, idempotencyKey) => api.post('/wallet/withdraw', data, idempotencyKey ? { headers: { 'Idempotency-Key': idempotencyKey } } : undefined),
  // amount_paise is no longer a parameter - the backend always derives the preview from the
  // earner's current unpaid minutes valued at her current tier rate.
  getWithdrawPreview: (payoutType) => api.get(`/wallet/withdraw-preview?payout_type=${payoutType}`),
  reauthSend: () => api.post('/wallet/reauth/send'),
  reauthVerify: (otp) => api.post('/wallet/reauth/verify', { otp }),
  submitKyc: (data) => api.post('/wallet/kyc', data),
  savePayoutMethod: (data) => api.put('/wallet/payout-method', data),
  updatePayoutPreference: (pref) => api.patch('/wallet/payout-preference', { payout_preference: pref }),
  cancelWithdrawal: () => api.delete('/wallet/payout'),
  getWithdrawalHistory: (limit = 20, offset = 0) => api.get(`/wallet/withdrawals?limit=${limit}&offset=${offset}`),
  getHistory: (limit = 30, offset = 0) => api.get(`/wallet/history?limit=${limit}&offset=${offset}`),
  savePan: (pan_number) => api.put('/wallet/pan', { pan_number }),
};

export const earnerAPI = {
  getDashboard: () => api.get('/earner/dashboard'),
  getRateCard: () => api.get('/earner/rate-card'),
  getAppConfig: () => api.get('/earner/app-config'),
  convertMinutes: () => api.post('/wallet/convert-minutes'),
  getSeasons: () => api.get('/earner/seasons'),
  getSeasonData: (seasonId) => api.get(`/earner/season-data?season_id=${seasonId}`),
};

export const announcementsAPI = {
  getAll: () => api.get('/announcements'),
};

export const callsAPI = {
  create: (data) => api.post('/calls/create', data),
  // keepalive: the hang-up must reach the server even if the page reloads or closes right after.
end: async (data) => {
  const r = await fetch(`${API_BASE_URL}/calls/end`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    keepalive: true,
    body: JSON.stringify(data),
  });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(body.error || `HTTP ${r.status}`), { response: { status: r.status, data: body } });
  return { data: body };
},
  getHistory: (limit = 50, offset = 0) => api.get(`/calls/history?limit=${limit}&offset=${offset}`),
  getMissedCount: (since = 0) => api.get(`/calls/missed-count?since=${since}`),
  invitePayer: (receiverId) => api.post('/calls/invite', { receiverId }),
  getTurnCredentials: () => api.get('/calls/turn-credentials'),
  getTopEarners: (section = 'all') => api.get(`/calls/top-earners?section=${section}`),
  // What a new audio/video call costs right now, including any scheduled peak pricing.
  getPricing: () => api.get('/calls/pricing'),
  rate: (callId, rateId, rating, feedback) => api.post('/calls/rate', { callId, rateId, rating, feedback }),
  // Block the other participant from inside a call (any role); optional report reason.
  block: (callId, blockedUserId, reason, description) => api.post('/calls/block', { callId, blockedUserId, reason, description }),
};

export const premiumChatAPI = {
  getThreads: () => api.get('/premium-chat/threads'),
  getMessages: (threadId, limit = 50, offset = 0) =>
    api.get(`/premium-chat/threads/${threadId}/messages?limit=${limit}&offset=${offset}`),
  sendMessage: (earnerId, body, source, clientMsgId, ciphertext = null, nonce = null) =>
    api.post('/premium-chat/threads/${earnerId}/messages', {
      body: 'E2EE', client_message_id: clientMsgId || randomUUID(), ...(source ? { source } : {}), ...encryptedPayload(ciphertext, nonce)
    }),
  sendReply: (threadId, body, clientMsgId, ciphertext = null, nonce = null) =>
    api.post(`/premium-chat/threads/${threadId}/reply`, {
      body: 'E2EE', client_message_id: clientMsgId || randomUUID(), ...encryptedPayload(ciphertext, nonce)
    }),
  markAsRead: (threadId) => api.post(`/premium-chat/threads/${threadId}/read`),
  getPricing: (threadId) => api.get(`/premium-chat/threads/${threadId}/pricing`),
  getConfig: () => api.get('/premium-chat/config'),
  getThread: (threadId) => api.get(`/premium-chat/threads/${threadId}`),
  sendReplyById: (threadId, body, clientMsgId, ciphertext = null, nonce = null) =>
    api.post(`/premium-chat/threads/${threadId}/reply`, {
      body: 'E2EE', client_message_id: clientMsgId || randomUUID(), ...encryptedPayload(ciphertext, nonce)
    }),
  retainMessages: (threadId) => api.post(`/premium-chat/threads/${threadId}/retain`),
  deleteMessage: (messageId) => api.delete(`/premium-chat/messages/${messageId}`),
  deleteThread: (threadId) => api.delete(`/premium-chat/threads/${threadId}`),
  clearThread: (threadId) => api.post(`/premium-chat/threads/${threadId}/clear`),
  editMessage: (messageId, body, ciphertext, nonce) =>
    api.patch(`/premium-chat/messages/${messageId}`, { body: 'E2EE', ...encryptedPayload(ciphertext, nonce) }),
  muteThread: (threadId) => api.post(`/premium-chat/threads/${threadId}/mute`),
  toggleReadReceipts: () => api.post('/premium-chat/me/read-receipts'),
  ensureThread: (earnerId) => api.post(`/premium-chat/threads/${earnerId}/ensure`),
};

export const ratingsAPI = {
  submit: (rating, feedback) => api.post('/ratings', { rating, feedback }),
};

export const followAPI = {
  follow: (userId) => api.post(`/follow/${userId}`),
  unfollow: (userId) => api.delete(`/follow/${userId}`),
  getFollowers: () => api.get('/follow/followers'),
  getFollowing: () => api.get('/follow/following'),
  // uuids the current user follows - seeds FollowContext
  getIds: () => api.get('/follow/ids'),
};

export const notificationsAPI = {
  getAll: () => api.get('/notifications'),
  readAll: () => api.put('/notifications/read-all'),
  read: (id) => api.put(`/notifications/${id}/read`),
  getVapidPublicKey: () => api.get('/notifications/vapid-public-key'),
  saveDeviceToken: (token, platform) => api.post('/notifications/device-token', { token, platform }),
  removeDeviceToken: (platform) => api.delete('/notifications/device-token', { data: { platform } }),
  registerHostAlert: () => api.post('/notifications/host-online-alert'),
  cancelHostAlert: () => api.delete('/notifications/host-online-alert'),
};

export const referralAPI = {
  getMyCode: () => api.get('/referral/my-code'),
  getNetworkEarnings: () => api.get('/referral/network-earnings'),
  getNetworkDetail: (page = 1) => api.get(`/referral/network/detail?page=${page}&limit=20`),
  getCommissionHistory: (page = 1, limit = 100) => api.get(`/referral/commission/history?page=${page}&limit=${limit}`),
  withdrawCommission: (data) => api.post('/referral/commission/withdraw', data),
  // Payer referral wallet
  getPayerBalance: () => api.get('/referral/payer/balance'),
  payerWithdraw: (data) => api.post('/referral/payer/withdraw', data),
  // Pays the selected coin pack's full price from the payer referral wallet.
  payerConvertToCoins: (packId) => api.post('/referral/payer/convert-to-coins', { packId }),
};

export const localityAPI = {
  getLocalities: (city) => api.get(`/localities?city=${encodeURIComponent(city)}`),
};

export default api;