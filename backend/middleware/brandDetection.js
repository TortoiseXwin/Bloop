// DEAD FILE - no live imports found, safe to delete after confirming nothing requires this at runtime (dynamic imports, eval, etc.)
// Detail: no file in backend/ requires middleware/brandDetection.js; app.js never mounts brandDetectionMiddleware.
/**
 * Brand Detection Middleware for Express/Node Backend
 *
 * Usage in Express app:
 * app.use(brandDetectionMiddleware);
 *
 * Then in routes:
 * router.get('/data', (req, res) => {
 *   console.log(req.brand);       // 'bloop', 'frends', etc
 *   console.log(req.brandConfig); // full config object
 * });
 */

const BRAND_CONFIG = {
  bloop: {
    id: 'bloop',
    name: 'Bloop',
    region: 'global',
    supportEmail: 'support@bloop.com',
  },
  frends: {
    id: 'frends',
    name: 'Frends',
    region: 'global',
    supportEmail: 'support@frends.bybloop.com',
  },
  dating: {
    id: 'dating',
    name: 'Dating',
    region: 'global',
    supportEmail: 'support@dating.bybloop.com',
  },
  social: {
    id: 'social',
    name: 'Social',
    region: 'global',
    supportEmail: 'support@social.bybloop.com',
  },
};

/**
 * Middleware to detect brand from hostname
 */
function brandDetectionMiddleware(req, res, next) {
  try {
    // Get hostname from request
    const hostname = req.hostname || req.get('host');

    // Remove port number if present
    const cleanHostname = hostname.split(':')[0];

    // Map hostname to brand
    const brandMap = {
      'localhost': 'bloop',
      'bloop.com': 'bloop',
      'www.bloop.com': 'bloop',
      'api.bloop.com': 'bloop',
      'frends.bybloop.com': 'frends',
      'www.frendsbybloop.com': 'frends',
      'api.frendsbybloop.com': 'frends',
      'dating.bloop.com': 'dating',
      'api.dating.bloop.com': 'dating',
      'social.bloop.com': 'social',
      'api.social.bloop.com': 'social',
    };

    const detectedBrand = brandMap[cleanHostname] || 'bloop';
    const brandConfig = BRAND_CONFIG[detectedBrand];

    req.brand = detectedBrand;
    req.brandConfig = brandConfig;

    console.log(`[Brand Detection] ${detectedBrand} from ${cleanHostname}`);

    // Add brand to response headers (useful for debugging)
    res.setHeader('X-Brand', detectedBrand);

    next();
  } catch (error) {
    console.error('[Brand Detection Error]', error);
    req.brand = 'bloop'; // fallback
    req.brandConfig = BRAND_CONFIG.bloop;
    next();
  }
}

/**
 * Middleware to track brand usage in user document
 * Requires authenticated user in req.user
 */
async function trackBrandUsage(req, res, next) {
  try {
    if (req.user && req.brand) {
      // update user's brand tracking in DB
      // This would update the User model with entry brand info
      const userId = req.user.id;
      const brand = req.brand;

      // Example (you'd implement this with your actual DB):
      // await User.updateOne(
      //   { id: userId },
      //   {
      //     $set: { lastEntryBrand: brand },
      //     $inc: { brandSwitchCount: lastBrand !== brand ? 1 : 0 },
      //     $push: {
      //       'metadata.ipAddresses': req.ip,
      //       'metadata.userAgents': req.get('user-agent')
      //     }
      //   }
      // );

      // Store in request for downstream use
      req.userBrandSession = {
        userId,
        brand,
        timestamp: new Date(),
        ip: req.ip,
        userAgent: req.get('user-agent'),
      };
    }
    next();
  } catch (error) {
    console.error('[Track Brand Usage Error]', error);
    next();
  }
}

/**
 * Middleware to enforce brand restrictions
 * Only allows access to certain endpoints from specific brands
 *
 * Usage:
 * router.get('/premium', restrictBrand(['frends', 'dating']), handler);
 */
function restrictBrand(allowedBrands) {
  return (req, res, next) => {
    if (!allowedBrands.includes(req.brand)) {
      return res.status(403).json({
        error: 'This feature is not available on your platform',
        required_brand: allowedBrands,
        current_brand: req.brand,
      });
    }
    next();
  };
}

/**
 * Helper to add brand-specific data to API responses
 */
function attachBrandContext(data, req) {
  return {
    ...data,
    _meta: {
      brand: req.brand,
      brandName: req.brandConfig.name,
      timestamp: new Date().toISOString(),
    },
  };
}

/**
 * Get brand analytics query
 * Returns aggregation pipeline for brand-based analytics
 */
function getBrandAnalyticsPipeline(brand, startDate, endDate) {
  return [
    {
      $match: {
        brand,
        timestamp: {
          $gte: startDate,
          $lte: endDate,
        },
      },
    },
    {
      $group: {
        _id: '$brand',
        totalEvents: { $sum: 1 },
        uniqueUsers: { $addToSet: '$userId' },
        actions: { $push: '$action' },
      },
    },
    {
      $project: {
        _id: 0,
        brand: '$_id',
        totalEvents: 1,
        uniqueUsers: { $size: '$uniqueUsers' },
        actions: 1,
      },
    },
  ];
}

module.exports = {
  brandDetectionMiddleware,
  trackBrandUsage,
  restrictBrand,
  attachBrandContext,
  getBrandAnalyticsPipeline,
  BRAND_CONFIG,
};