'use strict';

const swaggerUi = require('swagger-ui-express');

const swaggerSpec = {
  openapi: '3.0.3',
  info: {
    title: 'Bloop API',
    version: require('./package.json').version,
  },
  paths: {},
};

module.exports = { swaggerUi, swaggerSpec };
