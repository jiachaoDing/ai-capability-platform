require('dotenv').config();
process.env.MONGO_AUTO_INDEX = 'false';
process.env.MONGO_AUTO_CREATE = 'false';
const mongoose = require('mongoose');
const { migrateMCPPublicationIndex } = require('@librechat/data-schemas');

(async () => {
  const dryRun = process.argv.includes('--dry-run');
  if (!dryRun && !process.argv.includes('--writers-upgraded')) {
    console.error(
      'Upgrade or stop all publication writers, then pass --writers-upgraded. See UPGRADING.md.',
    );
    process.exitCode = 1;
    return;
  }
  try {
    await require('./connect')();
    const result = await migrateMCPPublicationIndex(mongoose.connection, { dryRun });
    console.log({ dryRun, ...result });
  } catch (error) {
    console.error('MCP publication index migration failed:', error);
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
})();
