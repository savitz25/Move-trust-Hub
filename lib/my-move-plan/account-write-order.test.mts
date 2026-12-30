import assert from "node:assert/strict";
import test from "node:test";

import {
  archiveDevicePlanAfterAccount,
  deleteDevicePlanAfterAccount,
  renameDevicePlanAfterAccount,
  saveDevicePlanAfterAccount,
} from "./account-write-order.ts";

type DevicePlan = {
  id: string;
  name: string;
  archived: boolean;
  cloudId: string | null;
  notes: string;
};

function plan(): DevicePlan {
  return { id: "device-1", name: "Spring move", archived: false, cloudId: "cloud-1", notes: "private" };
}

function snapshot(row: DevicePlan): DevicePlan {
  return { ...row };
}

test("a failed account delete leaves the device plan unchanged", async () => {
  const device = plan();
  const before = snapshot(device);
  let deviceWrites = 0;
  const outcome = await deleteDevicePlanAfterAccount({
    cloudId: device.cloudId,
    signedIn: true,
    deleteAccount: async () => ({ success: false }),
    deleteDevice: () => {
      deviceWrites += 1;
      device.name = "gone";
    },
  });
  assert.equal(outcome, "kept");
  assert.equal(deviceWrites, 0);
  assert.deepEqual(device, before);
});

test("a thrown account delete leaves the device plan unchanged", async () => {
  const device = plan();
  const before = snapshot(device);
  const outcome = await deleteDevicePlanAfterAccount({
    cloudId: device.cloudId,
    signedIn: true,
    deleteAccount: async () => {
      throw new Error("write failed");
    },
    deleteDevice: () => {
      device.name = "gone";
    },
  });
  assert.equal(outcome, "kept");
  assert.deepEqual(device, before);
});

test("a failed account archive leaves the device plan unchanged", async () => {
  const device = plan();
  const before = snapshot(device);
  const outcome = await archiveDevicePlanAfterAccount({
    cloudId: device.cloudId,
    signedIn: true,
    archived: true,
    archiveAccount: async () => ({ success: false }),
    archiveDevice: () => {
      device.archived = true;
    },
  });
  assert.equal(outcome, "kept");
  assert.deepEqual(device, before);
});

test("a failed account rename leaves the device plan unchanged", async () => {
  const device = plan();
  const before = snapshot(device);
  const outcome = await renameDevicePlanAfterAccount({
    cloudId: device.cloudId,
    signedIn: true,
    name: "Renamed",
    plan: { fromPlace: "A" },
    archived: false,
    renameAccount: async () => ({ success: false }),
    renameDevice: () => {
      device.name = "Renamed";
    },
  });
  assert.equal(outcome, "kept");
  assert.deepEqual(device, before);
});

test("a failed account save does not write device research", async () => {
  const device = plan();
  const before = snapshot(device);
  let writes = 0;
  const outcome = await saveDevicePlanAfterAccount({
    saveAccount: async () => ({ success: false }),
    writeDevice: () => {
      writes += 1;
      device.notes = "changed";
      return true;
    },
  });
  assert.equal(outcome, "kept");
  assert.equal(writes, 0);
  assert.deepEqual(device, before);
});

test("a thrown account save does not write device research", async () => {
  const device = plan();
  const before = snapshot(device);
  const outcome = await saveDevicePlanAfterAccount({
    saveAccount: async () => {
      throw new Error("write failed");
    },
    writeDevice: () => {
      device.notes = "changed";
      return true;
    },
  });
  assert.equal(outcome, "kept");
  assert.deepEqual(device, before);
});

test("a successful account write is the only path that changes device research", async () => {
  const device = plan();
  const deleted = await deleteDevicePlanAfterAccount({
    cloudId: device.cloudId,
    signedIn: true,
    deleteAccount: async () => ({ success: true }),
    deleteDevice: () => {
      device.name = "deleted";
    },
  });
  assert.equal(deleted, "deleted");
  assert.equal(device.name, "deleted");

  const archived = plan();
  const archiveOutcome = await archiveDevicePlanAfterAccount({
    cloudId: archived.cloudId,
    signedIn: true,
    archived: true,
    archiveAccount: async () => ({ success: true }),
    archiveDevice: () => {
      archived.archived = true;
    },
  });
  assert.equal(archiveOutcome, "archived");
  assert.equal(archived.archived, true);

  const renamed = plan();
  const renameOutcome = await renameDevicePlanAfterAccount({
    cloudId: renamed.cloudId,
    signedIn: true,
    name: "Fall move",
    plan: { fromPlace: "A" },
    archived: false,
    renameAccount: async () => ({ success: true, cloudId: "cloud-1" }),
    renameDevice: () => {
      renamed.name = "Fall move";
    },
  });
  assert.equal(renameOutcome, "renamed");
  assert.equal(renamed.name, "Fall move");

  const saved = plan();
  const saveOutcome = await saveDevicePlanAfterAccount({
    saveAccount: async () => ({ success: true, cloudId: "cloud-9" }),
    writeDevice: (cloudId) => {
      saved.cloudId = cloudId;
      return true;
    },
  });
  assert.equal(saveOutcome, "saved");
  assert.equal(saved.cloudId, "cloud-9");
});

test("device-only delete and rename do not call the account", async () => {
  let accountCalls = 0;
  const device = plan();
  device.cloudId = null;
  const deleted = await deleteDevicePlanAfterAccount({
    cloudId: null,
    signedIn: true,
    deleteAccount: async () => {
      accountCalls += 1;
      return { success: false };
    },
    deleteDevice: () => {
      device.name = "deleted";
    },
  });
  assert.equal(deleted, "deleted");
  assert.equal(accountCalls, 0);

  const renamed = await renameDevicePlanAfterAccount({
    cloudId: null,
    signedIn: false,
    name: "Local only",
    plan: {},
    archived: false,
    renameAccount: async () => {
      accountCalls += 1;
      return { success: false };
    },
    renameDevice: () => {
      device.name = "Local only";
    },
  });
  assert.equal(renamed, "renamed");
  assert.equal(accountCalls, 0);
  assert.equal(device.name, "Local only");
});
