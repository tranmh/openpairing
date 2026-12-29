import { describe, it, expect, beforeEach, vi } from "vitest";

// s3-provider.ts had ZERO tests before this file. We mock the AWS SDK client
// entirely: each Command class just records its constructor input so tests
// can assert exactly which command (and with what params) was sent, and a
// single `sendMock` per S3Client instance controls the simulated response.
const {
  sendMock,
  S3ClientMock,
  GetObjectCommand,
  PutObjectCommand,
  DeleteObjectCommand,
  DeleteObjectsCommand,
  HeadObjectCommand,
  HeadBucketCommand,
  CreateBucketCommand,
  ListObjectsV2Command,
} = vi.hoisted(() => {
  const sendMock = vi.fn();
  // Must be a regular function (not an arrow) so it can be invoked with `new`.
  const S3ClientMock = vi.fn().mockImplementation(function (this: unknown, config: unknown) {
    return { send: sendMock, __config: config };
  });

  class FakeCommand {
    input: Record<string, unknown>;
    constructor(input: Record<string, unknown>) {
      this.input = input;
    }
  }
  class GetObjectCommand extends FakeCommand {}
  class PutObjectCommand extends FakeCommand {}
  class DeleteObjectCommand extends FakeCommand {}
  class DeleteObjectsCommand extends FakeCommand {}
  class HeadObjectCommand extends FakeCommand {}
  class HeadBucketCommand extends FakeCommand {}
  class CreateBucketCommand extends FakeCommand {}
  class ListObjectsV2Command extends FakeCommand {}

  return {
    sendMock,
    S3ClientMock,
    GetObjectCommand,
    PutObjectCommand,
    DeleteObjectCommand,
    DeleteObjectsCommand,
    HeadObjectCommand,
    HeadBucketCommand,
    CreateBucketCommand,
    ListObjectsV2Command,
  };
});

type FakeCommandInstance = { input: Record<string, unknown>; constructor: { name: string } };

vi.mock("@aws-sdk/client-s3", () => ({
  S3Client: S3ClientMock,
  GetObjectCommand,
  PutObjectCommand,
  DeleteObjectCommand,
  DeleteObjectsCommand,
  HeadObjectCommand,
  HeadBucketCommand,
  CreateBucketCommand,
  ListObjectsV2Command,
}));

import { S3StorageProvider } from "../s3-provider";

const baseConfig = {
  region: "us-east-1",
  accessKeyId: "AKIA",
  secretAccessKey: "secret",
  bucket: "my-bucket",
};

beforeEach(() => {
  sendMock.mockReset();
  S3ClientMock.mockClear();
});

describe("S3StorageProvider constructor / config wiring", () => {
  it("forces path-style addressing by default when a custom endpoint is set (MinIO)", () => {
    new S3StorageProvider({ ...baseConfig, endpoint: "http://minio:9000" });
    const config = S3ClientMock.mock.calls[0][0] as { forcePathStyle: boolean };
    expect(config.forcePathStyle).toBe(true);
  });

  it("does not force path-style addressing when no endpoint is set (real AWS)", () => {
    new S3StorageProvider(baseConfig);
    const config = S3ClientMock.mock.calls[0][0] as { forcePathStyle: boolean };
    expect(config.forcePathStyle).toBe(false);
  });

  it("honors an explicit forcePathStyle override even without an endpoint", () => {
    new S3StorageProvider({ ...baseConfig, forcePathStyle: true });
    const config = S3ClientMock.mock.calls[0][0] as { forcePathStyle: boolean };
    expect(config.forcePathStyle).toBe(true);
  });

  it("reports driver as 's3'", () => {
    const store = new S3StorageProvider(baseConfig);
    expect(store.driver).toBe("s3");
  });
});

describe("S3StorageProvider.put — lazy bucket creation", () => {
  it("creates the bucket when HeadBucket fails, then proceeds with PutObject", async () => {
    sendMock.mockImplementation(async (cmd: FakeCommandInstance) => {
      if (cmd instanceof HeadBucketCommand) throw new Error("NotFound");
      if (cmd instanceof CreateBucketCommand) return {};
      if (cmd instanceof PutObjectCommand) return {};
      throw new Error("unexpected command");
    });
    const store = new S3StorageProvider(baseConfig);
    await store.put("a/b.webp", Buffer.from("x"), "image/webp");

    const kinds = sendMock.mock.calls.map((c) => c[0].constructor.name);
    expect(kinds).toEqual(["HeadBucketCommand", "CreateBucketCommand", "PutObjectCommand"]);
  });

  it("skips CreateBucket when HeadBucket already succeeds", async () => {
    sendMock.mockImplementation(async (cmd: FakeCommandInstance) => {
      if (cmd instanceof HeadBucketCommand) return {};
      if (cmd instanceof PutObjectCommand) return {};
      throw new Error("unexpected command: " + cmd.constructor.name);
    });
    const store = new S3StorageProvider(baseConfig);
    await store.put("a/b.webp", Buffer.from("x"), "image/webp");

    const kinds = sendMock.mock.calls.map((c) => c[0].constructor.name);
    expect(kinds).toEqual(["HeadBucketCommand", "PutObjectCommand"]);
  });

  it("swallows BucketAlreadyOwnedByYou (race with another worker)", async () => {
    sendMock.mockImplementation(async (cmd: FakeCommandInstance) => {
      if (cmd instanceof HeadBucketCommand) throw new Error("NotFound");
      if (cmd instanceof CreateBucketCommand) {
        const err = new Error("owned") as Error & { name: string };
        err.name = "BucketAlreadyOwnedByYou";
        throw err;
      }
      if (cmd instanceof PutObjectCommand) return {};
      throw new Error("unexpected command");
    });
    const store = new S3StorageProvider(baseConfig);
    await expect(
      store.put("a/b.webp", Buffer.from("x"), "image/webp"),
    ).resolves.toBeUndefined();
  });

  it("swallows BucketAlreadyExists (race with another worker)", async () => {
    sendMock.mockImplementation(async (cmd: FakeCommandInstance) => {
      if (cmd instanceof HeadBucketCommand) throw new Error("NotFound");
      if (cmd instanceof CreateBucketCommand) {
        const err = new Error("exists") as Error & { name: string };
        err.name = "BucketAlreadyExists";
        throw err;
      }
      if (cmd instanceof PutObjectCommand) return {};
      throw new Error("unexpected command");
    });
    const store = new S3StorageProvider(baseConfig);
    await expect(
      store.put("a/b.webp", Buffer.from("x"), "image/webp"),
    ).resolves.toBeUndefined();
  });

  it("propagates an unrelated CreateBucket failure (e.g. AccessDenied) and allows retry on the next call", async () => {
    let createAttempts = 0;
    sendMock.mockImplementation(async (cmd: FakeCommandInstance) => {
      if (cmd instanceof HeadBucketCommand) throw new Error("NotFound");
      if (cmd instanceof CreateBucketCommand) {
        createAttempts++;
        const err = new Error("denied") as Error & { name: string };
        err.name = "AccessDenied";
        throw err;
      }
      if (cmd instanceof PutObjectCommand) return {};
      throw new Error("unexpected command");
    });
    const store = new S3StorageProvider(baseConfig);
    await expect(
      store.put("a/b.webp", Buffer.from("x"), "image/webp"),
    ).rejects.toMatchObject({ name: "AccessDenied" });
    expect(createAttempts).toBe(1);

    // bucketReady was reset to null on the unrelated failure, so a second
    // call retries HeadBucket/CreateBucket instead of permanently wedging.
    await expect(
      store.put("a/b.webp", Buffer.from("x"), "image/webp"),
    ).rejects.toMatchObject({ name: "AccessDenied" });
    expect(createAttempts).toBe(2);
  });

  it("memoizes bucket-readiness across concurrent put() calls (single HeadBucket for a burst)", async () => {
    let headCalls = 0;
    sendMock.mockImplementation(async (cmd: FakeCommandInstance) => {
      if (cmd instanceof HeadBucketCommand) {
        headCalls++;
        return {};
      }
      if (cmd instanceof PutObjectCommand) return {};
      throw new Error("unexpected command");
    });
    const store = new S3StorageProvider(baseConfig);
    await Promise.all([
      store.put("a.webp", Buffer.from("1"), "image/webp"),
      store.put("b.webp", Buffer.from("2"), "image/webp"),
      store.put("c.webp", Buffer.from("3"), "image/webp"),
    ]);
    expect(headCalls).toBe(1);
  });

  it("sends PutObject with the exact bucket, key, body and content type", async () => {
    sendMock.mockImplementation(async (cmd: FakeCommandInstance) => {
      if (cmd instanceof HeadBucketCommand) return {};
      return {};
    });
    const store = new S3StorageProvider(baseConfig);
    const body = Buffer.from("payload");
    await store.put("tournaments/t1/i1/full.webp", body, "image/webp");

    const putCall = sendMock.mock.calls.find((c) => c[0] instanceof PutObjectCommand)!;
    expect((putCall[0] as FakeCommandInstance).input).toEqual({
      Bucket: "my-bucket",
      Key: "tournaments/t1/i1/full.webp",
      Body: body,
      ContentType: "image/webp",
    });
  });
});

describe("S3StorageProvider.get", () => {
  it("returns the object body and content type on success", async () => {
    sendMock.mockImplementation(async (cmd: FakeCommandInstance) => {
      if (cmd instanceof GetObjectCommand) {
        return {
          ContentType: "image/webp",
          Body: { transformToByteArray: async () => new Uint8Array([1, 2, 3]) },
        };
      }
      throw new Error("unexpected command");
    });
    const store = new S3StorageProvider(baseConfig);
    const result = await store.get("a/b.webp");
    expect(result).not.toBeNull();
    expect(result!.contentType).toBe("image/webp");
    expect(Buffer.compare(result!.body, Buffer.from([1, 2, 3]))).toBe(0);
  });

  it("defaults content type to application/octet-stream when S3 omits it", async () => {
    sendMock.mockImplementation(async () => ({
      ContentType: undefined,
      Body: { transformToByteArray: async () => new Uint8Array([9]) },
    }));
    const store = new S3StorageProvider(baseConfig);
    const result = await store.get("a/b.webp");
    expect(result!.contentType).toBe("application/octet-stream");
  });

  it("returns null for NoSuchKey", async () => {
    sendMock.mockImplementation(async () => {
      const err = new Error("missing") as Error & { name: string };
      err.name = "NoSuchKey";
      throw err;
    });
    const store = new S3StorageProvider(baseConfig);
    expect(await store.get("missing.webp")).toBeNull();
  });

  it("returns null for NotFound", async () => {
    sendMock.mockImplementation(async () => {
      const err = new Error("missing") as Error & { name: string };
      err.name = "NotFound";
      throw err;
    });
    const store = new S3StorageProvider(baseConfig);
    expect(await store.get("missing.webp")).toBeNull();
  });

  it("re-throws any other error (e.g. 403 AccessDenied, 500)", async () => {
    sendMock.mockImplementation(async () => {
      const err = new Error("denied") as Error & { name: string };
      err.name = "AccessDenied";
      throw err;
    });
    const store = new S3StorageProvider(baseConfig);
    await expect(store.get("secret.webp")).rejects.toMatchObject({ name: "AccessDenied" });
  });

  it("sends GetObject with the exact bucket and key", async () => {
    sendMock.mockImplementation(async () => ({
      ContentType: "image/webp",
      Body: { transformToByteArray: async () => new Uint8Array([]) },
    }));
    const store = new S3StorageProvider(baseConfig);
    await store.get("tournaments/t1/i1/full.webp");
    const call = sendMock.mock.calls[0][0] as FakeCommandInstance;
    expect(call.input).toEqual({ Bucket: "my-bucket", Key: "tournaments/t1/i1/full.webp" });
  });
});

describe("S3StorageProvider.delete", () => {
  it("sends DeleteObject with the exact bucket and key", async () => {
    sendMock.mockResolvedValue({});
    const store = new S3StorageProvider(baseConfig);
    await store.delete("a/b.webp");
    const call = sendMock.mock.calls[0][0] as FakeCommandInstance;
    expect(call).toBeInstanceOf(DeleteObjectCommand);
    expect(call.input).toEqual({ Bucket: "my-bucket", Key: "a/b.webp" });
  });
});

describe("S3StorageProvider.exists", () => {
  it("returns true when HeadObject succeeds", async () => {
    sendMock.mockResolvedValue({});
    const store = new S3StorageProvider(baseConfig);
    expect(await store.exists("a/b.webp")).toBe(true);
  });

  it("returns false when HeadObject throws for any reason (404, 403, network error)", async () => {
    sendMock.mockRejectedValue(new Error("boom"));
    const store = new S3StorageProvider(baseConfig);
    expect(await store.exists("a/b.webp")).toBe(false);
  });
});

describe("S3StorageProvider.deletePrefix", () => {
  it("does nothing when the prefix has no objects (Contents undefined)", async () => {
    sendMock.mockImplementation(async (cmd: FakeCommandInstance) => {
      if (cmd instanceof ListObjectsV2Command) return { Contents: undefined, IsTruncated: false };
      throw new Error("should not call DeleteObjects when nothing listed");
    });
    const store = new S3StorageProvider(baseConfig);
    await store.deletePrefix("tournaments/t1/");
    expect(sendMock).toHaveBeenCalledTimes(1);
  });

  it("deletes every listed object in a single page", async () => {
    sendMock.mockImplementation(async (cmd: FakeCommandInstance) => {
      if (cmd instanceof ListObjectsV2Command) {
        return {
          Contents: [{ Key: "tournaments/t1/i1/full.webp" }, { Key: "tournaments/t1/i1/thumb.webp" }],
          IsTruncated: false,
        };
      }
      if (cmd instanceof DeleteObjectsCommand) return {};
      throw new Error("unexpected command");
    });
    const store = new S3StorageProvider(baseConfig);
    await store.deletePrefix("tournaments/t1/");

    const deleteCall = sendMock.mock.calls.find((c) => c[0] instanceof DeleteObjectsCommand)!;
    expect((deleteCall[0] as FakeCommandInstance).input).toEqual({
      Bucket: "my-bucket",
      Delete: {
        Objects: [
          { Key: "tournaments/t1/i1/full.webp" },
          { Key: "tournaments/t1/i1/thumb.webp" },
        ],
      },
    });
  });

  it("paginates using ContinuationToken until IsTruncated is false", async () => {
    let call = 0;
    sendMock.mockImplementation(async (cmd: FakeCommandInstance) => {
      if (cmd instanceof ListObjectsV2Command) {
        call++;
        if (call === 1) {
          expect(cmd.input.ContinuationToken).toBeUndefined();
          return { Contents: [{ Key: "p/1" }], IsTruncated: true, NextContinuationToken: "tok-2" };
        }
        expect(cmd.input.ContinuationToken).toBe("tok-2");
        return { Contents: [{ Key: "p/2" }], IsTruncated: false };
      }
      if (cmd instanceof DeleteObjectsCommand) return {};
      throw new Error("unexpected command");
    });
    const store = new S3StorageProvider(baseConfig);
    await store.deletePrefix("p/");

    const listCalls = sendMock.mock.calls.filter((c) => c[0] instanceof ListObjectsV2Command);
    expect(listCalls).toHaveLength(2);
    const deleteCalls = sendMock.mock.calls.filter((c) => c[0] instanceof DeleteObjectsCommand);
    expect(deleteCalls).toHaveLength(2);
  });

  it("filters out entries with no Key before building the delete batch", async () => {
    sendMock.mockImplementation(async (cmd: FakeCommandInstance) => {
      if (cmd instanceof ListObjectsV2Command) {
        return { Contents: [{ Key: "p/1" }, {}], IsTruncated: false };
      }
      if (cmd instanceof DeleteObjectsCommand) return {};
      throw new Error("unexpected command");
    });
    const store = new S3StorageProvider(baseConfig);
    await store.deletePrefix("p/");
    const deleteCall = sendMock.mock.calls.find((c) => c[0] instanceof DeleteObjectsCommand)!;
    expect((deleteCall[0] as FakeCommandInstance).input).toEqual({
      Bucket: "my-bucket",
      Delete: { Objects: [{ Key: "p/1" }] },
    });
  });
});
