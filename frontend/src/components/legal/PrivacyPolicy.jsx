import React from 'react';
import { useTheme } from '../../context/ThemeContext';

// PARTIAL: reconstructed from cropped screenshots.
// Sections 1-5 and 17 are included. Sections 6-16 were not visible (see TODO).
export default function PrivacyPolicy({ onBack }) {
  const { darkMode } = useTheme();
  const bg = darkMode ? '#0f0f1a' : '#f8f9fa';
  const cardBg = darkMode ? 'rgba(255,255,255,0.06)' : '#fff';
  const text = darkMode ? '#e0e0e0' : '#333';
  const heading = darkMode ? '#fff' : '#1a1a2e';
  const accent = '#667eea';
  const border = darkMode ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.06)';

  return (
    <div style={{ minHeight: '100vh', background: bg, padding: '20px', display: 'flex', justifyContent: 'center' }}>
      <div style={{ maxWidth: 800, width: '100%' }}>
        {onBack && (
          <button onClick={onBack} style={{ background: 'none', border: 'none', color: accent, cursor: 'pointer', fontSize: 15, fontWeight: 600, marginBottom: 16, padding: 0 }}>
            ← Back
          </button>
        )}
        <div style={{ background: cardBg, borderRadius: 20, padding: 'clamp(24px,5vw,48px)', border: `1px solid ${border}`, boxShadow: '0 4px 24px rgba(0,0,0,0.06)' }}>
          <h1 style={{ fontSize: 28, fontWeight: 800, color: heading, marginBottom: 4 }}>Privacy Policy</h1>
          <p style={{ fontSize: 13, color: darkMode ? 'rgba(255,255,255,0.5)' : '#999', marginBottom: 16 }}>Review draft v0.2: November 1, 2026. Not approved for publication.</p>
          <p role="note" style={{ fontSize: 14, lineHeight: 1.75, color: text, marginBottom: 16 }}>
            Operator identity, postal address, privacy and grievance contacts, provider locations, retention schedules and applicable legal requirements must be confirmed before this notice takes effect.
          </p>
          <p role="note" style={{ fontSize: 14, lineHeight: 1.75, color: text, marginBottom: 32 }}>
            This draft distinguishes source-observed behavior from requirements that have not been verified. It is not an effective collection notice. Unverified safeguards are publication blockers, not exceptions to privacy obligations or permission to continue unlawful processing. Disclaimers do not waive your statutory rights or Bloop's responsibilities.
          </p>

          <Section title="1. Introduction" color={heading} textColor={text}>
            <p>
              Bloop ("we", "us" or "our") is an adult conversation marketplace offering discovery, messaging, confessions and paid audio/video and chat services. This notice describes personal information handling for registered users, earners, payers, guests and visitors. It is not a request for blanket consent: where consent is required, it must be obtained separately for the relevant purpose.
            </p>
          </Section>

          <Section title="2. Who Is Responsible" color={heading} textColor={text}>
            <p>The Bloop operator is responsible for deciding why and how personal information is processed (the data controller or, under applicable Indian law, Data Fiduciary).</p>
            <p><strong>Publication pending:</strong> Legal entity name, registered postal address and country, verified privacy contact, and designated grievance contact. An EU/UK representative or data protection officer must be identified if legally required. Bloop is a product name, not a confirmed legal entity.</p>
          </Section>

          <Section title="3. Information We Collect and Its Sources" color={heading} textColor={text}>
            Information depends on the features you use. We receive it from you, your device and interactions, other users, and the providers described below.
            <ul style={{ margin: '8px 0', paddingLeft: 20, lineHeight: 1.8 }}>
              <li><strong>Account and identifiers:</strong> display name, email, phone number when provided, age, gender, country, account ID, password hash, login and verification status, and a messaging public key where encrypted messaging is configured. Google sign-in can supply a Google identifier, name, email and profile image. Guests also have server-side account identifiers and profile data; guest access is not anonymous to Bloop.</li>
              <li><strong>Profile and preferences:</strong> bio, photos or image URLs, avatar, voice introduction, city/locality, languages, interests, relationship or conversation preferences, selected vibe, availability and privacy settings.</li>
              <li><strong>Communications and social activity:</strong> messages or encrypted message payloads, participants, timestamps, delivery/read state where enabled, confessions, comments, reactions, friendships, follows, favorites, referrals, blocks, ratings, reports and profile-view records. Opening another user's profile can generate a record linking the viewer and viewed account; guest exclusions and actual execution vary by route.</li>
              <li><strong>Calls and paid sessions:</strong> participant identifiers, signaling and connection information, session type, start/end times, duration, status, billing rates, coin use and earnings. Audio/video content is transmitted to the participant through WebRTC; this is distinct from stored call metadata.</li>
              <li><strong>Payments and payouts:</strong> purchases, subscriptions, balances, ledgers, amounts, fees, tax deductions, transaction and provider references, payout preferences, UPI ID or bank account/IFSC/account-holder details, and payout status. The earner KYC form collects PAN and the last four Aadhaar digits, plus review status and submission/review dates.</li>
              <li><strong>Safety and support:</strong> report reasons, reported user/content references, moderation decisions, support correspondence and emergency-contact details you choose to provide. Other users may supply information about you in reports, messages or referrals.</li>
              <li><strong>Technical and usage information:</strong> network/IP information, browser/device information available in requests, session cookies, local storage, connection errors, online status, reply timing, feature interactions and anti-abuse signals. This does not mean every page view or device attribute is collected by an active analytics service.</li>
              <li><strong>Notifications:</strong> notification preferences, push tokens or browser subscription endpoints/keys and delivery information when you enable push notifications.</li>
            </ul>
            <p>Provide only information needed for the feature. Do not submit full Aadhaar numbers, identity-document copies, passwords, OTPs or card security codes through chat or support email. The inspected KYC form asks for only the last four Aadhaar digits; this is not a claim about every payment provider's own requirements.</p>
            <p>For each category, the final notice must distinguish information actually received or stored from information merely available to the browser, and identify whether processing is local, server-side or provider-side. The ability to obtain a device attribute is not evidence that Bloop stores it.</p>
          </Section>

          <Section title="4. Purposes and Legal Bases" color={heading} textColor={text}>
            The following is the proposed purpose-to-basis mapping for EU/UK processing, subject to approval before offering services there. A contract basis applies only where processing is objectively necessary for your requested service.
            <ul style={{ margin: '8px 0', paddingLeft: 20, lineHeight: 1.8 }}>
              <li><strong>Account access, requested discovery, messaging and calls:</strong> account, profile, preferences and session data to perform the service contract.</li>
              <li><strong>Purchases, earnings and payouts:</strong> financial, session and payout data to perform the contract; tax/accounting records under specific legal obligations where those obligations apply.</li>
              <li><strong>Security, abuse prevention, service reliability and dispute handling:</strong> technical information, reports and transaction patterns for legitimate interests in protecting users, preventing fraud and maintaining a reliable service, subject to a necessity and rights-balancing assessment; legal obligations where a specific law requires action.</li>
              <li><strong>Service notifications and support:</strong> contact details and relevant account/transaction information for contractual communications or legitimate interests in resolving requests. Marketing must be distinguished from these messages.</li>
              <li><strong>Non-essential tracking and marketing:</strong> separate, informed consent where required; refusal must not prevent unrelated core services.</li>
            </ul>
            <p>For India, collection and use must rely on consent for specified purposes or a particular permitted legitimate use under the applicable DPDP provisions in force. EU/UK legitimate interests are not an Indian-law substitute for consent. Before publication, each purpose and any statutory KYC obligation must be confirmed against the applicable notified law and provider requirements.</p>
            <p>Required sign-up fields depend on the chosen access method. Without required account information, an account cannot be created; without microphone/camera permission, the corresponding media feature cannot operate; without required payout details and approved KYC, payouts cannot be processed. Optional profile enrichment is a separate choice.</p>
            <p>Accepting terms, selecting a feature or granting browser camera/microphone permission is not, by itself, consent to every associated use, disclosure or retention of personal information. Where privacy consent is the legal basis, the collection notice must identify the specific data, purpose and recipients before processing, provide a genuine choice and an equally accessible withdrawal method, and record the choice. A notice or permission prompt does not implement these safeguards.</p>
            <p>Profiles or conversations can reveal health, religion, sexual orientation or other sensitive information. Do not include these details unless you want the intended audience to receive them. Public posting is not blanket consent for unrelated use. Any processing requiring a special-category or biometric legal condition needs a separate lawful condition and notice, not merely an ordinary contract or legitimate-interest basis.</p>
            <p>Do not provide another person's emergency-contact details, images or private information without appropriate authority. Bloop remains responsible for an applicable legal basis, minimization and any notice owed to that person; asking you to obtain permission does not transfer those duties to you. Where information comes from someone else, the final notice must identify its categories and source and meet applicable indirect-collection notice requirements.</p>
          </Section>

          <Section title="5. Visibility, Messaging and Live Media" color={heading} textColor={text}>
            <ul style={{ margin: '8px 0', paddingLeft: 20, lineHeight: 1.8 }}>
              <li><strong>Discovery and profiles:</strong> other users may see your display name, age, gender, country/city/locality where displayed, languages, photo/avatar, bio, verification badge, voice introduction, availability and selected matching information. Visibility varies by feature and settings; a setting does not necessarily hide every field on every surface.</li>
              <li><strong>Posts and confessions:</strong> the audience for the relevant surface can see the content and associated activity. An anonymous-looking post or avatar does not mean Bloop cannot associate it with an account.</li>
              <li><strong>Messages:</strong> recipients receive your content and relevant delivery information. Some paths accept encrypted payloads, while others accept readable text. The inspected message-encryption helper falls back to plaintext when a shared key is unavailable. Encryption does not conceal participants, timestamps, billing or other associated metadata. We do not claim that all messaging is end-to-end encrypted or that Bloop can never access readable content or user-submitted evidence.</li>
              <li><strong>Calls:</strong> your microphone/camera stream goes to the other participant, directly or through a TURN relay. Connection signaling and relay operation can expose network information to peers or infrastructure providers. This notice does not guarantee IP anonymity or establish a Bloop call-recording service.</li>
              <li><strong>Copies outside Bloop:</strong> participants may capture, record or redistribute what they receive. Blocking or deleting an account cannot retrieve such copies. A blurred video, badge or guest name is not a guarantee of identity, confidentiality or safety.</li>
            </ul>
            <p>Contact details, KYC and bank information are not intended as public profile fields. Review your profile before sharing sensitive information, and use available blocking, reporting and visibility controls.</p>
            <p>Intended visibility is not proof of enforced access control. Before publication, the operator must verify profile, viewer-history, photo, message and report audiences across API, socket, guest and signed-in paths, including error/fallback cases. A blur or client-side toggle alone is not a server-side restriction. Any profile-viewer disclosure to the viewed person needs an accurate collection notice and privacy-control explanation.</p>
          </Section>

          {/* TODO: sections 6-16 were not visible in the screenshots (lines ~88-183) */}

          <Section title="17. Contacts and Complaints" color={heading} textColor={text}>
            <ul style={{ margin: '8px 0', paddingLeft: 20, lineHeight: 1.8 }}>
              <li><strong>Operator and postal address:</strong> not yet supplied; required before publication.</li>
              <li><strong>Proposed privacy mailbox:</strong> <a href="mailto:privacy@bloop.chat" style={{ color: accent }}>privacy@bloop.chat</a>; delivery and monitoring must be confirmed.</li>
              <li><strong>Proposed safety mailbox:</strong> <a href="mailto:safety@bloop.chat" style={{ color: accent }}>safety@bloop.chat</a>; delivery and escalation must be confirmed.</li>
              <li><strong>Grievance officer/contact, DPO and regional representatives:</strong> names and contact details must be supplied where required; no appointment is implied.</li>
            </ul>
            <p>The final notice must give a working complaint and escalation route. You retain the right to contact the competent privacy regulator where applicable; a complaint to Bloop does not remove that right. Review status and contact limitations must be resolved before this draft is presented as an effective policy.</p>
          </Section>
        </div>
      </div>
    </div>
  );
}

function Section({ title, children, color, textColor }) {
  return (
    <div style={{ marginBottom: 28 }}>
      <h2 style={{ fontSize: 18, fontWeight: 700, color, marginBottom: 8 }}>{title}</h2>
      <div style={{ fontSize: 14, lineHeight: 1.75, color: textColor }}>{children}</div>
    </div>
  );
}
