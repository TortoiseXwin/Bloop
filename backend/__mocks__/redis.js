const redisMock = require('../tests/mocks/redisMock');
module.exports = {
createClient: () => redisMock,
};