'use strict';

/**
 * guestGuard - blocks guest (unauthenticated / account_type='guest') users from
 * any action beyond reading public content.
 *
 * Returns 401 with { error, code: 'GUEST_UPGRADE_REQUIRED' } so the frontend can
 * intercept this specific code and show the seamless sign-up modal instead of a
 * generic error screen.
 */
const guestGuard = (req, res, next) => {
  // isGuest is set by authenticate / optionalAuthenticate middleware.
  if (req.isGuest) {
    return res.status(401).json({
      error: 'Sign up to continue',
      code: 'GUEST_UPGRADE_REQUIRED',
    });
  }
  next();
};

module.exports = { guestGuard };
