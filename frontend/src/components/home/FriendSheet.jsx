import { motion } from 'framer-motion';
import { Phone, Video, MessageCircle, X } from 'lucide-react';
import UserAvatar from '../shared/UserAvatar';
import s from './HomePage.module.css';

function formatLastSeen(isoString) {
  if (!isoString) return null;
  const diff = Date.now() - new Date(isoString).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 2) return 'Last seen just now';
  if (mins < 60) return `Last seen ${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `Last seen ${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return days === 1 ? 'Last seen yesterday' : `Last seen ${days}d ago`;
}

export default function FriendSheet({ friend, isEarner, isGhost, onClose, onMsg, onCall, onVideo, onInvite }) {
  const uid = friend.id || friend.friend_id;
  const friendIsOnline = !isGhost && !!friend.is_online;
  const lastSeenText = !isGhost && !friendIsOnline ? formatLastSeen(friend.last_active) : null;

  const actions = [
    { label: 'Message', color: '#6366f1', bg: 'rgba(99,102,241,0.11)', Icon: MessageCircle, fn: onMsg },
    friendIsOnline
      ? { label: 'Call Now', color: '#10b981', bg: 'rgba(16,185,129,0.11)', Icon: Phone, fn: onCall }
      : { label: 'Invite for Call', color: '#6366f1', bg: 'rgba(99,102,241,0.07)', Icon: Phone, fn: onInvite },
    friendIsOnline
      ? { label: 'Video Now', color: '#7c3aed', bg: 'rgba(124,58,237,0.11)', Icon: Video, fn: onVideo }
      : { label: 'Video Invite', color: '#7c3aed', bg: 'rgba(124,58,237,0.07)', Icon: Video, fn: onInvite },
  ];

  return (
    <motion.div
      className={s.overlay}
      style={{ animation: 'none' }}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.18 }}
      onClick={onClose}
    >
      <motion.div
        className={s.sheetCard}
        style={{ animation: 'none', touchAction: 'none' }}
        drag="y"
        dragConstraints={{ top: 0 }}
        dragElastic={0.25}
        onDragEnd={(_, info) => {
          if (info.velocity.y > 300 || info.offset.y > 160) onClose();
        }}
        initial={{ y: '100%', opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        exit={{ y: '100%', opacity: 0 }}
        transition={{ type: 'spring', damping: 28, stiffness: 300 }}
        onClick={e => e.stopPropagation()}
      >
        <div className={s.sheetHandle} />

        <div className={s.sheetUser}>
          <motion.div layoutId={`friend-av-${uid}`} style={{ borderRadius: '50%', flexShrink: 0 }}>
            <UserAvatar user={friend} size={42} />
          </motion.div>
          <div>
            <span className={s.sheetName}>{friend.name}</span>
            {friendIsOnline && <span className={s.sheetOnlineLbl}>Online now</span>}
            {lastSeenText && (
              <span style={{ fontSize: '0.67rem', fontWeight: 600, color: 'var(--text-secondary)', display: 'block', marginTop: 2 }}>
                {lastSeenText}
              </span>
            )}
          </div>
        </div>

        <div className={s.sheetActions}>
          {actions.map(({ label, color, bg, Icon, fn }) => (
            <button
              key={label}
              className={s.sheetBtn}
              style={{ '--sc': color, '--sb': bg }}
              onClick={fn}
            >
              <span className={s.sheetBtnIco}><Icon size={17} /></span>
              {label}
            </button>
          ))}
        </div>

        <button className={s.sheetClose} onClick={onClose} aria-label="Close">
          <X size={12} />
        </button>
      </motion.div>
    </motion.div>
  );
}
