import assert from "node:assert/strict";
import { after, before, describe, it, mock } from "node:test";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";

import { connectDatabase, disconnectDatabase } from "./database.js";
import { config } from "./env.js";
import { ensureDatabase } from "../middlewares/ensure-database.js";

let mongod: MongoMemoryServer;

before(async () => {
  mongod = await MongoMemoryServer.create();
});

after(async () => {
  await disconnectDatabase();
  await mongod.stop();
});

describe("cached MongoDB connection", () => {
  it("reuses one connection across concurrent requests", async () => {
    await disconnectDatabase();
    const originalConnect = mongoose.connect;
    // Route the test connection to the local memory server, never to .env's URI.
    const spy = mock.method(mongoose, "connect", () =>
      originalConnect.call(mongoose, mongod.getUri(), { dbName: config.dbName }),
    );
    try {
      const connections = await Promise.all([
        connectDatabase(),
        connectDatabase(),
        connectDatabase(),
        connectDatabase(),
      ]);
      assert.equal(spy.mock.calls.length, 1);
      for (const connection of connections) assert.equal(connection, mongoose);
      assert.equal(mongoose.connection.readyState, 1);
      assert.equal(mongoose.connection.name, config.dbName);

      // Subsequent calls on an already-connected process do not reconnect.
      await connectDatabase();
      assert.equal(spy.mock.calls.length, 1);
    } finally {
      spy.mock.restore();
    }
  });

  it("resets the cached promise on failure and lets the next request retry", async () => {
    await disconnectDatabase();
    const originalConnect = mongoose.connect;
    let calls = 0;
    const stub = mock.method(mongoose, "connect", async () => {
      calls += 1;
      if (calls === 1) throw new Error("simulated connection failure");
      return originalConnect.call(mongoose, mongod.getUri(), { dbName: config.dbName });
    });

    try {
      await assert.rejects(connectDatabase(), /simulated connection failure/);
      // No process.exit(): the failure is thrown to the caller.
      const connection = await connectDatabase();
      assert.equal(connection, mongoose);
      assert.equal(calls, 2);
    } finally {
      stub.mock.restore();
    }
  });

  it("ensureDatabase forwards a 503 error when the database is unavailable", async () => {
    await disconnectDatabase();
    const stub = mock.method(mongoose, "connect", async () => {
      throw new Error("simulated outage");
    });
    const previousEnv = config.nodeEnv;
    config.nodeEnv = "development";

    try {
      const error = await new Promise<unknown>((resolve) => {
        ensureDatabase({} as never, {} as never, (cause?: unknown) => resolve(cause));
      });
      assert.ok(error instanceof Error);
      assert.equal((error as { statusCode?: number }).statusCode, 503);
    } finally {
      config.nodeEnv = previousEnv;
      stub.mock.restore();
    }
  });
});
