/**
 * Content filter middleware using leo-profanity.
 * Checks specified fields in req.body for offensive content
 * and rejects the request with 400 before it hits the route handler.
 *
 * Usage:
 *   router.post('/send', authenticate, filterContent(['messageText']), handler);
 *   router.post('/', authenticate, filterContent(['content', 'title']), handler);
 */

const filter = require('leo-profanity');

// Load the full English dictionary
filter.loadDictionary('en');

/**
 * @param {string[]} fields - req.body fields to check
 */
function filterContent(fields = []) {
  return (req, res, next) => {
    for (const field of fields) {
      const value = req.body?.[field];
      if (typeof value !== 'string') continue;

      // Also test the NFKC-folded, zero-width-stripped form so full-width / invisible-char tricks don't pass
      const folded = value.normalize('NFKC').replace(/[\u200B-\u200D\uFEFF]/g, '');
      if (filter.check(value) || filter.check(folded)) {
        return res.status(400).json({
          error: 'Your message contains content that violates our community guidelines.',
          field,
        });
      }
    }

    next();
  };
}

module.exports = filterContent;
