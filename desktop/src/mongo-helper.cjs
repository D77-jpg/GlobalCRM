'use strict';
/**
 * Helper run under ELECTRON_RUN_AS_NODE=1 using server/node_modules/mongodb
 * to initialize, restore BSON bundles into, or cleanly shut down the local
 * standalone single-node rs0 MongoDB.
 */
const fs = require('node:fs');
const path = require('node:path');
const { BSON, MongoClient } = require('mongodb');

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

async function restoreBsonDirectory(port, dumpDir) {
  if (!dumpDir || !fs.existsSync(dumpDir)) {
    throw new Error(`BSON dump directory not found: ${dumpDir}`);
  }
  const uri = `mongodb://127.0.0.1:${port}/cdlm?directConnection=true&serverSelectionTimeoutMS=15000`;
  const client = new MongoClient(uri);
  try {
    await client.connect();
    const db = client.db('cdlm');
    await db.dropDatabase();

    const bsonFiles = fs
      .readdirSync(dumpDir)
      .filter((name) => name.endsWith('.bson'))
      .sort();

    if (bsonFiles.length === 0) {
      throw new Error('No .bson files found in bundle dump directory');
    }

    const collectionCounts = {};
    let totalDocs = 0;
    let indexesCreated = 0;

    for (const fileName of bsonFiles) {
      const collName = fileName.slice(0, -'.bson'.length);
      const bsonPath = path.join(dumpDir, fileName);
      const coll = db.collection(collName);

      const fd = fs.openSync(bsonPath, 'r');
      let count = 0;
      let batch = [];
      let batchBytes = 0;
      const MAX_BATCH_DOCS = 200;
      const MAX_BATCH_BYTES = 8 * 1024 * 1024;
      try {
        const fileSize = fs.fstatSync(fd).size;
        let offset = 0;
        const header = Buffer.allocUnsafe(4);
        while (offset < fileSize) {
          const readHdr = fs.readSync(fd, header, 0, 4, offset);
          if (readHdr !== 4) {
            throw new Error(`Truncated BSON header in ${collName}`);
          }
          const docSize = header.readInt32LE(0);
          if (docSize < 5 || offset + docSize > fileSize) {
            throw new Error(`Invalid BSON document size (${docSize}) in ${collName}`);
          }
          const docBuf = Buffer.allocUnsafe(docSize);
          const readDoc = fs.readSync(fd, docBuf, 0, docSize, offset);
          if (readDoc !== docSize) {
            throw new Error(`Truncated BSON body in ${collName}`);
          }
          offset += docSize;
          if (batch.length > 0 && (batch.length >= MAX_BATCH_DOCS || batchBytes + docSize > MAX_BATCH_BYTES)) {
            await coll.insertMany(batch, { ordered: true });
            batch = [];
            batchBytes = 0;
          }
          batch.push(BSON.deserialize(docBuf));
          batchBytes += docSize;
          count += 1;
        }
        if (batch.length > 0) {
          await coll.insertMany(batch, { ordered: true });
          batch = [];
          batchBytes = 0;
        }
      } finally {
        fs.closeSync(fd);
      }

      collectionCounts[collName] = count;
      totalDocs += count;

      const metaPath = path.join(dumpDir, `${collName}.metadata.json`);
      if (fs.existsSync(metaPath)) {
        const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
        const rawIndexes = Array.isArray(meta && meta.indexes) ? meta.indexes : [];
        const customIndexes = rawIndexes
          .filter((idx) => idx && idx.name !== '_id_' && idx.key)
          .map((idx) => {
            const clean = { ...idx };
            delete clean.ns;
            delete clean.background;
            return clean;
          });
        if (customIndexes.length > 0) {
          await db.command({ createIndexes: collName, indexes: customIndexes });
          indexesCreated += customIndexes.length;
        }
      }
    }

    console.log(
      JSON.stringify({
        ok: true,
        collections: Object.keys(collectionCounts).length,
        totalDocs,
        indexesCreated,
        collectionCounts,
      }),
    );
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
  } else if (cmd === 'restore-bson') {
    await restoreBsonDirectory(port, process.argv[4]);
  } else {
    throw new Error(`Unknown command: ${cmd}`);
  }
}

main().catch((err) => {
  console.error(err && err.message ? err.message : String(err));
  process.exit(1);
});
