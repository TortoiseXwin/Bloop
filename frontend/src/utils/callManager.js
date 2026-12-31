import { STUN_FALLBACK } from '../config/callConfig';
import { queryPermission } from './mediaPermissions';

const DISCONNECT_TIMEOUT_MS = 8_000;   // was 30 000 - reduced for faster ICE restart
const ICE_ESTABLISH_TIMEOUT_MS = 30_000; // abort if ICE never connects after remote desc set (30s for slow TURN)
const ICE_RESTART_DELAYS = [0, 3_000, 10_000]; // backoff schedule; give up after 3 attempts
const GUM_TIMEOUT_MS = 10_000;         // getUserMedia hard timeout
const STATS_INTERVAL_MS = 5_000;       // getStats polling cadence
const ICE_BATCH_DELAY_MS = 120;        // collect candidates for this long before flushing
const SILENCE_POLLS = 3;               // consecutive stats polls with no inbound audio bytes

// Complexity is 27.6 Bloody hell...
export class CallManager {
  constructor() {
    this.pc = null;
    this.localStream = null;
    this.onRemoteStream = null;
    this.onIceCandidate = null;        // called with an array of RTCIceCandidate objects
    this.onConnectionFailed = null;    // called with state string on unrecoverable failure
    this.onIceRestart = null;          // called when ICE restart offer should be sent
    this.onAudioFallback = null;       // called when video getUserMedia falls back to audio-only
    this.onQualityUpdate = null;       // called with { packetLoss, rtt, jitter }
    this.onConnectionPaused = null;    // called when connection drops - pause billing timer
    this.onConnectionResumed = null;   // called when connection restores - resume billing timer
    this.isAudioFallback = false;
    this.pendingCandidates = [];
    this._disconnectTimer = null;
    this._iceRestartTimer = null;
    this._iceFollowTimer = null;
    this._iceEstablishTimer = null;
    this._pingInterval = null;
    this._pongTimer = null;
    this._statsInterval = null;
    this._dc = null;
    this._iceBatch = [];
    this._iceBatchTimer = null;
    this._iceRestartAttempts = 0;
    this.onNoAudio = null;             // called once when a connected call receives no audio for ~15 s
    this.onVideoDroppedForLoss = null; // called when video is switched off because of sustained packet loss
    this._lastAudioBytes = 0;
    this._silentPolls = 0;
    this._noAudioReported = false;
    this._lossPolls = 0;
    this._bitrateCapped = false;
    this._makingOffer = false;
  }

  // Complexity is 27.6 Bloody hell...
  async getLocalStream(callType) {
    if (!navigator.mediaDevices?.getUserMedia) {
      const err = new Error('Media devices unavailable - open the app on localhost or via HTTPS');
      err.name = 'InsecureContextError';
      throw err;
    }
    if (this.localStream) {
      this.localStream.getTracks().forEach(t => t.stop());
      this.localStream = null;
    }
    const audioConstraints = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };

    // The timeout only guards a hung device. While the browser prompt is open the user may take
    // as long as they like, so skip it unless access is already granted.
    const states = await Promise.all([
      queryPermission('microphone'),
      callType === 'video' ? queryPermission('camera') : 'granted',
    ]);
    const canTimeout = states.every((s) => s === 'granted');

    // Complexity is 7.3 It's time to do something...
    const withTimeout = (promise) => {
      if (!canTimeout) return promise;
      let timedOut = false;
      return Promise.race([
        promise.then((stream) => {
          if (timedOut) stream.getTracks().forEach((t) => t.stop());
          return stream;
        }),
        new Promise((_, reject) => setTimeout(() => {
          timedOut = true;
          const err = new Error('getUserMedia timed out after 10 s');
          err.name = 'TimeoutError';
          reject(err);
        }, GUM_TIMEOUT_MS)),
      ]);
    };

    if (callType === 'video') {
      const videoConstraints = { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 24, max: 30 } };
      const tryVideo = () => withTimeout(
        navigator.mediaDevices.getUserMedia({ audio: audioConstraints, video: videoConstraints })
      );

      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          if (attempt > 0) await new Promise(r => setTimeout(r, attempt * 800));
          this.localStream = await tryVideo();
          this.isAudioFallback = false;
          return this.localStream;
        } catch (err) {
          console.warn(`[camera] attempt ${attempt + 1} failed: ${err.name} - ${err.message}`);
          if ((err.name === 'NotReadableError' || err.name === 'AbortError') && attempt < 2) continue;
          // Any camera failure (denied, missing, busy) continues the call audio-only; a denied mic still throws below.
          console.warn('[camera] falling back to audio-only');
          this.isAudioFallback = true;
          this.localStream = await withTimeout(
            navigator.mediaDevices.getUserMedia({ audio: { ...audioConstraints, sampleRate: 48000 }, video: false })
          );
          this.onAudioFallback?.(err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError' ? 'camera_denied' : 'camera_unavailable');
          return this.localStream;
        }
      }
    }

    this.localStream = await withTimeout(
      navigator.mediaDevices.getUserMedia({ audio: { ...audioConstraints, sampleRate: 48000 }, video: false })
    );
    this.isAudioFallback = false;
    return this.localStream;
  }

  // Reorder codec preferences on all active transceivers.
  // Audio: Opus 48 kHz first. Video: VP8 > VP9 > AV1 > rest.
  // Complexity is 18.1 You must be kidding
  _preferCodecs(pc) {
    if (typeof RTCRtpReceiver.getCapabilities !== 'function') return;
    try {
      for (const transceiver of pc.getTransceivers()) {
        const kind = transceiver.receiver?.track?.kind || transceiver.sender?.track?.kind;
        if (!kind) continue;
        const caps = RTCRtpReceiver.getCapabilities(kind);
        if (!caps?.codecs?.length) continue;
        let preferred;
        if (kind === 'audio') {
          preferred = [
            ...caps.codecs.filter(c => c.mimeType.toLowerCase() === 'audio/opus'),
            ...caps.codecs.filter(c => c.mimeType.toLowerCase() !== 'audio/opus'),
          ];
        } else {
          const order = ['video/vp8', 'video/vp9', 'video/av1'];
          const ranked = order.flatMap(mime => caps.codecs.filter(c => c.mimeType.toLowerCase() === mime));
          const rest = caps.codecs.filter(c => !order.includes(c.mimeType.toLowerCase()));
          preferred = [...ranked, ...rest];
        }
        if (preferred.length && transceiver.setCodecPreferences) transceiver.setCodecPreferences(preferred);
      }
    } catch (err) {
      console.warn('[codec-prefs] setCodecPreferences failed:', err.message);
    }
  }

  // Complexity is 25.4 Bloody hell...
  createPeerConnection(iceServers) {
    this._iceRestartAttempts = 0;
    this.pc = new RTCPeerConnection({ iceServers: iceServers ?? STUN_FALLBACK.iceServers });

    // Batch ICE candidates: collect for 120 ms then flush as one array.
    // Complexity is 7.1 It's time to do something...
    this.pc.onicecandidate = ({ candidate }) => {
      if (!candidate || !this.onIceCandidate) return;
      this._iceBatch.push(candidate);
      if (!this._iceBatchTimer) {
        this._iceBatchTimer = setTimeout(() => {
          if (this._iceBatch.length && this.onIceCandidate) this.onIceCandidate(this._iceBatch);
          this._iceBatch = [];
          this._iceBatchTimer = null;
        }, ICE_BATCH_DELAY_MS);
      }
    };

    this.pc.ontrack = ({ streams }) => {
      if (streams[0] && this.onRemoteStream) this.onRemoteStream(streams[0]);
    };

    this.pc.ondatachannel = ({ channel }) => this._setupDataChannel(channel);

    // Complexity is 7.2 It's time to do something...
    this.pc.onconnectionstatechange = () => {
      const state = this.pc?.connectionState;
      if (!state) return;

      if (state === 'disconnected') {
        this.onConnectionPaused?.();
        this._disconnectTimer = setTimeout(() => {
          if (this.pc?.connectionState !== 'disconnected') return;
          this._attemptIceRestart();
        }, DISCONNECT_TIMEOUT_MS);
      } else if (state === 'failed') {
        this.onConnectionPaused?.();
        clearTimeout(this._disconnectTimer);
        clearTimeout(this._iceRestartTimer);
        this._attemptIceRestart();
      } else if (state === 'connected') {
        clearTimeout(this._disconnectTimer);
        clearTimeout(this._iceRestartTimer);
        clearTimeout(this._iceFollowTimer);
        clearTimeout(this._iceEstablishTimer);
        this._iceEstablishTimer = null;
        this._iceRestartAttempts = 0;
        this.onConnectionResumed?.();
        this._startStatsPolling();
      }
    };

    // Gap 5: iceConnectionState fires earlier than connectionState on network changes.
    // Only act if connectionState hasn't already handled the transition to avoid double-firing.
    // Complexity is 4 Everything is cool!
    this.pc.oniceconnectionstatechange = () => {
      const iceState = this.pc?.iceConnectionState;
      const connState = this.pc?.connectionState;
      if ((iceState === 'disconnected' || iceState === 'failed') && connState === 'connected') {
        this.onConnectionPaused?.();
      }
      // Don't call onConnectionResumed here - connectionState 'connected' is the authoritative signal.
    };

    if (this.localStream) {
      this.localStream.getTracks().forEach(track => this.pc.addTrack(track, this.localStream));
    }

    return this.pc;
  }

  // Retry ICE restart with exponential backoff; give up after ICE_RESTART_DELAYS exhausted.
  // Complexity is 9.2 It's time to do something...
  _attemptIceRestart() {
    if (this._iceRestartAttempts >= ICE_RESTART_DELAYS.length) {
      this._handleFailure('failed');
      return;
    }
    const delay = ICE_RESTART_DELAYS[this._iceRestartAttempts++];
    // Complexity is 7.1 It's time to do something...
    this._iceRestartTimer = setTimeout(() => {
      if (!this.pc || this.pc.connectionState === 'connected') return;
      // A negotiation already in flight (e.g. the peer's restart) isn't a failure - try again later.
      if (this.pc.signalingState === 'stable' && this.onIceRestart) this.onIceRestart();
      this._iceFollowTimer = setTimeout(() => {
        if (this.pc?.connectionState !== 'connected') this._attemptIceRestart();
      }, 12_000);
    }, delay);
  }

  // Complexity is 21.1 You must be kidding
  _startStatsPolling() {
    clearInterval(this._statsInterval);
    // Complexity is 20.1 You must be kidding
    this._statsInterval = setInterval(async () => {
      if (!this.pc || this.pc.connectionState === 'connected') {
        clearInterval(this._statsInterval);
        return;
      }
      try {
        const stats = await this.pc.getStats();
        let packetLoss = 0, rtt = 0, jitter = 0, hasAudio = false, audioBytes = 0;
        let localCandidateId = null;
        // Complexity is 11 You must be kidding
        stats.forEach(r => {
          if (r.type === 'inbound-rtp' && r.kind === 'audio') {
            hasAudio = true;
            audioBytes = r.bytesReceived || 0;
            const total = (r.packetsReceived || 0) + (r.packetsLost || 0);
            packetLoss = total > 0 ? (r.packetsLost / total) * 100 : 0;
            jitter = (r.jitter || 0) * 1000;
          }
          if (r.type === 'candidate-pair' && r.nominated && r.currentRoundTripTime != null) {
            rtt = r.currentRoundTripTime * 1000;
            localCandidateId = r.localCandidateId;
          }
        });
        // relay = TURN in use, srflx/prflx = direct via STUN, host = same network
        const candidateType = localCandidateId ? stats.get(localCandidateId)?.candidateType || null : null;
        this._watchSilence(hasAudio, audioBytes);
        this._adaptToLoss(packetLoss);
        if (hasAudio && this.onQualityUpdate) {
          this.onQualityUpdate({
            packetLoss: Math.round(packetLoss * 10) / 10,
            rtt: Math.round(rtt),
            jitter: Math.round(jitter),
            candidateType,
          });
        }
      } catch {
      }
    }, STATS_INTERVAL_MS);
  }

  // Connected but nothing arriving: no audio bytes for SILENCE_POLLS polls in a row (~15 s).
  // Complexity is 5.1 It's time to do something...
  _watchSilence(hasAudio, audioBytes) {
    if (!hasAudio) return;
    if (audioBytes > this._lastAudioBytes) { this._silentPolls = 0; this._noAudioReported = false; }
    else this._silentPolls++;
    this._lastAudioBytes = audioBytes;
    if (this._silentPolls >= SILENCE_POLLS && !this._noAudioReported) {
      this._noAudioReported = true;
      this.onNoAudio?.();
    }
  }

  // Sustained packet loss: first cap the video bitrate, then drop video so the audio stays usable.
  // Complexity is 11.2 You must be kidding
  _adaptToLoss(packetLoss) {
    if (!this.pc) return;
    this._lossPolls = packetLoss > 10 ? this._lossPolls + 1 : 0;
    const videoSender = this.pc.getSenders().find(s => s.track?.kind === 'video');
    if (!videoSender) return;
    if (this._lossPolls >= 2 && !this._bitrateCapped) {
      this._bitrateCapped = true;
      const params = videoSender.getParameters();
      if (params.encodings?.length) {
        params.encodings[0].maxBitrate = 150_000;
        videoSender.setParameters(params).catch(() => {});
      }
    }
    if (this._lossPolls >= 4 && videoSender.track.enabled) {
      videoSender.track.enabled = false;
      this.onVideoDroppedForLoss?.();
    }
  }

  _startIceEstablishTimeout() {
    clearTimeout(this._iceEstablishTimer);
    this._iceEstablishTimer = setTimeout(() => {
      if (this.pc?.connectionState !== 'connected') {
        console.warn('[WebRTC] ICE establishment timed out after 15 s');
        this._handleFailure('ice_timeout');
      }
    }, ICE_ESTABLISH_TIMEOUT_MS);
  }

  // Complexity is 4.1 Everything is cool!
  _flushPendingCandidates() {
    if (!this.pc?.remoteDescription) return;
    this.pendingCandidates.forEach(c => this.pc.addIceCandidate(c).catch(err => console.warn('[ICE] addIceCandidate failed:', err.message)));
    this.pendingCandidates = [];
  }

  _handleFailure(state) {
    clearTimeout(this._iceEstablishTimer);
    this._iceEstablishTimer = null;
    if (this.onConnectionFailed) this.onConnectionFailed(state);
  }

  // Complexity is 9.2 It's time to do something...
  _setupDataChannel(dc) {
    this._dc = dc;
    // Complexity is 4.1 Everything is cool!
    dc.onopen = () => {
      clearInterval(this._pingInterval);
      this._pingInterval = setInterval(() => {
        if (dc.readyState !== 'open') return;
        clearTimeout(this._pongTimer); // discard any stale timer from previous ping
        dc.send('ping');
        this._pongTimer = setTimeout(() => {
          this._handleFailure('data_channel_timeout');
        }, 15_000);
      }, 8_000);
    };
    dc.onmessage = ({ data }) => {
      if (data === 'ping') { dc.send('pong'); return; }
      if (data === 'pong') { clearTimeout(this._pongTimer); }
    };
    dc.onclose = () => {
      clearInterval(this._pingInterval);
      clearTimeout(this._pongTimer);
    };
  }

  // Complexity is 6.4 It's time to do something...
  async restartIce() {
    if (!this.pc || this.pc.signalingState !== 'stable') return null;
    // Perfect negotiation: guard against SDP collision if both sides restart simultaneously.
    if (this._makingOffer) return null;
    this._makingOffer = true;
    try {
      const offer = await this.pc.createOffer({ iceRestart: true });
      if (this.pc.signalingState !== 'stable') return null;
      await this.pc.setLocalDescription(offer);
      return offer;
    } finally {
      this._makingOffer = false;
    }
  }

  async createOffer() {
    if (!this._dc && this.pc) this._setupDataChannel(this.pc.createDataChannel('ping'));
    this._preferCodecs(this.pc);
    const offer = await this.pc.createOffer();
    await this.pc.setLocalDescription(offer);
    return offer;
  }

  async createAnswer(offerSdp) {
    await this.pc.setRemoteDescription(new RTCSessionDescription(offerSdp));
    this._flushPendingCandidates();
    this._preferCodecs(this.pc);
    const answer = await this.pc.createAnswer();
    await this.pc.setLocalDescription(answer);
    this._startIceEstablishTimeout();
    return answer;
  }

  async setRemoteAnswer(answerSdp) {
    await this.pc.setRemoteDescription(new RTCSessionDescription(answerSdp));
    this._flushPendingCandidates();
    this._startIceEstablishTimeout();
  }

  async addIceCandidate(candidate) {
    if (this.pc.remoteDescription) {
      await this.pc.addIceCandidate(new RTCIceCandidate(candidate));
    } else {
      this.pendingCandidates.push(new RTCIceCandidate(candidate));
    }
  }

  async addIceCandidates(candidates) {
    for (const c of candidates) await this.addIceCandidate(c);
  }

  toggleMute() {
    if (!this.localStream) return false;
    this.localStream.getAudioTracks().forEach(t => { t.enabled = !t.enabled; });
    return !(this.localStream.getAudioTracks()[0]?.enabled ?? true);
  }

  toggleCamera() {
    if (!this.localStream) return;
    this.localStream.getVideoTracks().forEach(t => { t.enabled = !t.enabled; });
    return !this.localStream.getVideoTracks()[0]?.enabled;
  }

  // Complexity is 9 It's time to do something...
   hangup() {
    clearTimeout(this._disconnectTimer);
    clearTimeout(this._iceRestartTimer);
    clearTimeout(this._iceFollowTimer);
    clearTimeout(this._iceEstablishTimer);
    // Flush any buffered ICE candidates before tearing down so peer receives them.
    if (this._iceBatch.length && this.onIceCandidate) this.onIceCandidate(this._iceBatch);
    clearTimeout(this._iceBatchTimer);
    clearInterval(this._pingInterval);
    clearInterval(this._statsInterval);
    clearTimeout(this._pongTimer);
    this._iceBatch = [];
    this._iceBatchTimer = null;
    if (this._dc) { try { this._dc.close(); } catch {} this._dc = null; }
    if (this.localStream) {
      this.localStream.getTracks().forEach(t => t.stop());
      this.localStream = null;
    }
    if (this.pc) {
      this.pc.close();
      this.pc = null;
    }
    this.pendingCandidates = [];
    this.onConnectionFailed = null;
    this.onIceRestart = null;
    this.onQualityUpdate = null;
    this.onAudioFallback = null;
    this.onNoAudio = null;
    this.onVideoDroppedForLoss = null;
    this.onConnectionPaused = null;
    this.onConnectionResumed = null;
  }

 async addVideoTrack() {
  if (!this.pc || !this.localStream) throw new Error('No peer connection');
  const stream = await navigator.mediaDevices.getUserMedia({ video: true });
  const videoTrack = stream.getVideoTracks()[0];
  if (!videoTrack) throw new Error('No video track');
  this.localStream.addTrack(videoTrack);
  this.pc.addTrack(videoTrack, this.localStream);
  return videoTrack;
}

async renegotiate() {
  if (!this.pc || this.pc.signalingState !== 'stable') return null;
  if (this._makingOffer) return null;
  this._makingOffer = true;
  try {
    const offer = await this.pc.createOffer();
    await this.pc.setLocalDescription(offer);
    return offer;
  } finally {
    this._makingOffer = false;
  }
}
}
