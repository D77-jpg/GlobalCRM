'use strict';
/**
 * Helper run under ELECTRON_RUN_AS_NODE=1 using server/node_modules/mongodb
 * to initialize or cleanly shut down the local standalone single-node rs0 MongoDB.
 */
const { MongoClient } = require('mongodb');

async function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function initReplicaSet(port) {
  const uri = `mongodb://127.0.0.1:${port}/admin?directConnection=true&serverSelectionTimeoutMS=5000`;
  const client = new MongoClient(uri);
  const host = `127.0.0.1:${port}`;
  try {
    await client.connect();
    const admin = client.db('admin');
    const deadline = Date.now() + 35_000;
    let initiated = false;
    let reconfigured = false;

    while (Date.now() < deadline) {
      const hello = await admin.command({ hello: 1 }).catch(() => null);
      if (hello && hello.setName === 'rs0' && hello.isWritablePrimary) {
        console.log(JSON.stringify({ ok: true, host, primary: true }));
        return;
      }

      if (!initiated) {
        initiated = true;
        try {
          await admin.command({
            replSetInitiate: {
              _id: 'rs0',
              members: [{ _id: 0, host }],
            },
          });
        } catch (err) {
          const codeName = err && err.codeName ? String(err.codeName) : '';
          const msg = err && err.message ? String(err.message) : '';
          if (
            codeName !== 'AlreadyInitialized' &&
            !msg.includes('already initialized') &&
            !msg.includes('already exists')
          ) {
            // Try reconfig below if rs0 existed on a different port
            initiated = true;
          }
        }
      } else if (!reconfigured) {
        try {
          const res = await admin.command({ replSetGetConfig: 1 });
          const cfg = res && res.config;
          if (cfg && Array.isArray(cfg.members) && cfg.members.length === 1 && cfg.members[0].host !== host) {
            reconfigured = true;
            cfg.version = (cfg.version || 1) + 1;
            cfg.members[0].host = host;
            await admin.command({ replSetReconfig: cfg, force: true });
          }
        } catch {
          // Wait for election to finish
        }
      }

      await sleep(400);
    }

    throw new Error('Timed out waiting for local MongoDB rs0 primary');
  } finally {
    await client.close().catch(() => {});
  }
}

async function shutdownMongo(port) {
  const uri = `mongodb://127.0.0.1:${port}/admin?directConnection=true&serverSelectionTimeoutMS=2500`;
  const client = new MongoClient(uri);
  try {
    await client.connect();
    await client.db('admin').command({ shutdown: 1, timeoutSecs: 5 });
  } catch {
    // Connection closes immediately during shutdown — expected
  } finally {
    await client.close().catch(() => {});
  }
}

async function main() {
  const cmd = process.argv[2];
  const port = Number(process.argv[3]);
  if (!Number.isInteger(port) || port <= 0) {
    throw new Error(`Invalid port: ${process.argv[3]}`);
  }
  if (cmd === 'init-rs') {
    await initReplicaSet(port);
  } else if (cmd === 'shutdown') {
    await shutdownMongo(port);
  } else {
    throw new Error(`Unknown command: ${cmd}`);
  }
}

main().catch((err) => {
  console.error(err && err.message ? err.message : String(err));
  process.exit(1);
});
