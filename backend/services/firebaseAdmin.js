'use strict';

// Shared Firebase Admin init for verifying Firebase ID tokens (Phone Auth).
// Reuses the same service-account credentials as pushService.js; initializeApp is guarded
// so whichever module loads first wins and the other reuses the default app.
//
// Requires one of:
//   FCM_SERVICE_ACCOUNT_JSON      - service-account JSON as a string, OR
//   GOOGLE_APPLICATION_CREDENTIALS - path to the service-account JSON file

let admin;
let initialised = false;

// Complexity is 7.4 It's time to do something..
function init() { // 🟨
  if (initialised) return admin;
  try {
    admin = require('firebase-admin');
    if (admin.apps.length === 0) {
      let credential;
      if (process.env.FCM_SERVICE_ACCOUNT_JSON) {
        credential = admin.credential.cert(JSON.parse(process.env.FCM_SERVICE_ACCOUNT_JSON));
      } else if (process.env.GOOGLE_APPLICATION_CREDENTIALS) {
        credential = admin.credential.applicationDefault();
      } else {
        return null; // not configured
      }
      admin.initializeApp({ credential });
    }
    initialised = true;
    return admin;
  } catch (err) {
    console.warn('[firebaseAdmin] init failed:', err.message);
    return null;
  }
}

function isConfigured() {
  return !!(process.env.FCM_SERVICE_ACCOUNT_JSON || process.env.GOOGLE_APPLICATION_CREDENTIALS);
}

// Verifies a Firebase ID token and resolves the decoded token, or throws.
async function verifyIdToken(idToken) {
  const a = init();
  if (!a) {
    const e = new Error('Firebase is not configured');
    e.code = 'FIREBASE_NOT_CONFIGURED';
    e.status = 503;
    throw e;
  }
  return a.auth().verifyIdToken(idToken);
}

module.exports = { isConfigured, verifyIdToken };