'use strict';

const { validationResult } = require('express-validator');

function validate(chains) {
  return [
    ...chains,
    (req, res, next) => {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({
          error: 'Validation failed',
          details: errors.array().map(e => ({ field: e.path, msg: e.msg })),
        });
      }
      next();
    },
  ];
}

module.exports = { validate };
